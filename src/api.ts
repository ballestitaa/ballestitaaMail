import { deleteAddress, getAddressesWithCounts, saveAddress, senders } from './addresses';
import type { Env } from './env';
import { CATEGORIES } from './filters';
import { deleteProfile, listProfiles, profileFromRequest, profileScope, saveProfile } from './profiles';
import { getQuota, handleSend } from './resend';
import { SIGNATURES } from './signatures';
import { json } from './util';

const LIST_COLS = `id, direction, from_addr, from_name, to_addr, subject, snippet, date, received_at,
  is_read, is_archived, is_deleted, is_suspicious, label, category, has_attachments, profile_id`;

type Folder = 'inbox' | 'archived' | 'sent' | 'trash' | 'suspicious' | 'all' | 'address';

function folderWhere(folder: Folder): string {
  switch (folder) {
    case 'archived': return `is_deleted = 0 AND is_archived = 1`;
    case 'sent': return `is_deleted = 0 AND direction = 'out'`;
    case 'trash': return `is_deleted = 1`;
    case 'suspicious': return `is_deleted = 0 AND is_suspicious = 1`;
    case 'all': return `is_deleted = 0`;
    default: return `is_deleted = 0 AND is_archived = 0 AND direction = 'in'`;
  }
}

/** GET /api/emails?folder=&label=&from=&q=&unread=1&cursor=&limit= */
type Scope = { sql: string; args: unknown[] } | null;

async function listEmails(url: URL, env: Env, scope: Scope): Promise<Response> {
  const p = url.searchParams;
  const folder = (p.get('folder') || 'inbox') as Folder;
  const where: string[] = [];
  const args: unknown[] = [];
  if (folder === 'address') {
    // Vista por dirección: recibidos en ella (también con +etiqueta) y enviados desde ella
    const addr = (p.get('address') || '').toLowerCase();
    where.push('is_deleted = 0');
    if (addr === '*') {
      // "Otras": recibidos en direcciones que no están en la lista
      where.push(`direction = 'in' AND is_archived = 0 AND envelope_to NOT IN (SELECT address FROM addresses)
        AND NOT EXISTS (SELECT 1 FROM addresses a WHERE envelope_to LIKE substr(a.address, 1, instr(a.address, '@') - 1) || '+%' || substr(a.address, instr(a.address, '@')))`);
    } else {
      const [local, dom] = addr.split('@');
      where.push(`((direction = 'in' AND is_archived = 0 AND (envelope_to = ? OR envelope_to LIKE ?)) OR (direction = 'out' AND from_addr = ?))`);
      args.push(addr, `${local}+%@${dom}`, addr);
    }
  } else where.push(folderWhere(folder));
  // Perfil con direcciones propias: solo ve lo suyo
  if (scope) { where.push(scope.sql); args.push(...scope.args); }

  const label = p.get('label');
  if (label) { where.push('label = ?'); args.push(label); }
  const category = p.get('category');
  if (category) { where.push('category = ?'); args.push(category); }
  const from = p.get('from');
  if (from) { where.push('(from_addr LIKE ? OR from_name LIKE ?)'); args.push(`%${from}%`, `%${from}%`); }
  const unread = p.get('unread');
  if (unread === '1') where.push('is_read = 0');
  if (unread === '0') where.push('is_read = 1');
  const q = p.get('q')?.trim();
  if (q) {
    where.push('(subject LIKE ? OR body_text LIKE ? OR from_addr LIKE ? OR from_name LIKE ?)');
    const like = `%${q.replace(/[%_]/g, (c) => '\\' + c)}%`;
    args.push(like, like, like, like);
  }
  // Paginación por cursor "received_at:id" (estable y barata en lecturas)
  const cursor = p.get('cursor');
  if (cursor) {
    const [ts, id] = cursor.split(':');
    where.push('(received_at < ? OR (received_at = ? AND id < ?))');
    args.push(Number(ts), Number(ts), id);
  }
  const limit = Math.min(Math.max(Number(p.get('limit')) || 40, 1), 100);

  const sql = `SELECT ${LIST_COLS} FROM emails WHERE ${where.join(' AND ')}
               ORDER BY received_at DESC, id DESC LIMIT ?`;
  const { results } = await env.DB.prepare(sql.replace(/LIKE \?/g, "LIKE ? ESCAPE '\\'")).bind(...args, limit + 1).all();
  const more = results.length > limit;
  const items = more ? results.slice(0, limit) : results;
  const last = items[items.length - 1] as { received_at: number; id: string } | undefined;
  return json({ items, next_cursor: more && last ? `${last.received_at}:${last.id}` : null });
}

async function getEmail(id: string, env: Env): Promise<Response> {
  const email = await env.DB.prepare(
    `SELECT id, message_id, in_reply_to, references_hdr, direction, envelope_from, envelope_to, from_addr, from_name,
       to_addr, cc_addr, reply_to_addr, subject, date, received_at, body_text, body_html, body_r2_key,
       is_read, is_archived, is_deleted, is_suspicious, label, category, spf, dkim, dmarc, size_bytes, has_attachments, filter_log, profile_id
     FROM emails WHERE id = ?`,
  ).bind(id).first<Record<string, unknown>>();
  if (!email) return json({ error: 'No encontrado' }, 404);

  if (!email.body_html && email.body_r2_key && env.ATTACHMENTS) {
    const obj = await env.ATTACHMENTS.get(String(email.body_r2_key));
    if (obj) email.body_html = await obj.text();
  }
  const { results: attachments } = await env.DB.prepare(
    'SELECT id, filename, content_type, size_bytes, content_id, (r2_key IS NOT NULL OR content IS NOT NULL) AS available FROM attachments WHERE email_id = ?',
  ).bind(id).all();
  return json({ ...email, attachments });
}

async function getAttachment(id: string, env: Env): Promise<Response> {
  const att = await env.DB.prepare('SELECT filename, content_type, r2_key, content FROM attachments WHERE id = ?')
    .bind(id)
    .first<{ filename: string; content_type: string; r2_key: string | null; content: ArrayBuffer | number[] | null }>();
  if (!att) return json({ error: 'No encontrado' }, 404);

  let body: BodyInit | null = null;
  if (att.r2_key && env.ATTACHMENTS) {
    const obj = await env.ATTACHMENTS.get(att.r2_key);
    body = obj?.body ?? null;
  } else if (att.content) {
    body = att.content instanceof ArrayBuffer ? att.content : new Uint8Array(att.content);
  }
  if (!body) return json({ error: 'El adjunto no está disponible (demasiado grande y sin R2)' }, 410);

  const name = (att.filename || 'adjunto').replace(/["\r\n]/g, '_');
  const inlineOk = /^image\/(png|jpe?g|gif|webp)$/i.test(att.content_type);
  return new Response(body, {
    headers: {
      'content-type': att.content_type || 'application/octet-stream',
      'content-disposition': `${inlineOk ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': 'private, max-age=3600',
    },
  });
}

async function readBool(req: Request, key: string, dflt: boolean): Promise<boolean> {
  try {
    const b = (await req.json()) as Record<string, unknown>;
    return typeof b[key] === 'boolean' ? (b[key] as boolean) : dflt;
  } catch {
    return dflt;
  }
}

async function deleteEmail(id: string, env: Env): Promise<Response> {
  const row = await env.DB.prepare('SELECT is_deleted, body_r2_key FROM emails WHERE id = ?').bind(id).first<{ is_deleted: number; body_r2_key: string | null }>();
  if (!row) return json({ error: 'No encontrado' }, 404);
  if (!row.is_deleted) {
    // 1er borrado: a la papelera
    await env.DB.prepare('UPDATE emails SET is_deleted = 1 WHERE id = ?').bind(id).run();
    return json({ ok: true, trashed: true });
  }
  // 2º borrado (desde la papelera): definitivo, incluidos los objetos de R2
  const { results } = await env.DB.prepare('SELECT r2_key FROM attachments WHERE email_id = ? AND r2_key IS NOT NULL').bind(id).all<{ r2_key: string }>();
  const keys = results.map((r) => r.r2_key);
  if (row.body_r2_key) keys.push(row.body_r2_key);
  if (keys.length && env.ATTACHMENTS) await env.ATTACHMENTS.delete(keys);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM attachments WHERE email_id = ?').bind(id),
    env.DB.prepare('DELETE FROM emails WHERE id = ?').bind(id),
  ]);
  return json({ ok: true, deleted: true });
}

async function stats(env: Env, scope: Scope): Promise<Response> {
  const sw = scope ? ` AND ${scope.sql}` : '';
  const sa = scope ? scope.args : [];
  const [counts, labels, categories, quota] = await Promise.all([
    env.DB.prepare(
      `SELECT
         SUM(CASE WHEN is_deleted=0 AND is_archived=0 AND direction='in' AND is_read=0 THEN 1 ELSE 0 END) AS inbox_unread,
         SUM(CASE WHEN is_deleted=0 AND is_suspicious=1 AND is_read=0 THEN 1 ELSE 0 END) AS suspicious_unread,
         SUM(CASE WHEN is_deleted=1 THEN 1 ELSE 0 END) AS trash
       FROM emails WHERE 1=1${sw}`,
    ).bind(...sa).first(),
    env.DB.prepare(
      `SELECT label, COUNT(*) AS total, SUM(CASE WHEN is_read=0 THEN 1 ELSE 0 END) AS unread
       FROM emails WHERE is_deleted=0 AND direction='in'${sw} GROUP BY label ORDER BY label`,
    ).bind(...sa).all(),
    env.DB.prepare(
      `SELECT category, COUNT(*) AS total, SUM(CASE WHEN is_read=0 THEN 1 ELSE 0 END) AS unread
       FROM emails WHERE is_deleted=0 AND is_archived=0 AND direction='in'${sw} GROUP BY category`,
    ).bind(...sa).all(),
    getQuota(env),
  ]);
  return json({ counts, labels: labels.results, categories: categories.results, quota });
}

async function config(env: Env): Promise<Response> {
  const { list, def } = await senders(env);
  return json({
    domain: env.MAIL_DOMAIN,
    fromName: env.FROM_NAME,
    defaultFrom: def.address,
    allowedFrom: list.map((a) => a.address),
    senders: list.map((a) => ({ address: a.address, name: a.display_name || env.FROM_NAME })),
    categories: CATEGORIES,
    signatures: SIGNATURES.map(({ id, name, html }) => ({ id, name, html: html.replaceAll('{{email}}', def.address) })),
  });
}

/** Router de /api/* (ya autenticado). */
export async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method;

  if (m === 'GET' && path === '/api/profiles') return json({ profiles: await listProfiles(env) });
  if (m === 'POST' && path === '/api/profiles') return saveProfile(req, env);
  if (m === 'POST' && path === '/api/profiles/delete') return deleteProfile(req, env);
  if (m === 'GET' && path === '/api/emails') return listEmails(url, env, profileScope(await profileFromRequest(req, env)));
  if (m === 'GET' && path === '/api/stats') return stats(env, profileScope(await profileFromRequest(req, env)));
  if (m === 'GET' && path === '/api/config') return config(env);
  if (m === 'POST' && path === '/api/send') return handleSend(req, env, await profileFromRequest(req, env));
  if (m === 'GET' && path === '/api/addresses') return getAddressesWithCounts(env);
  if (m === 'POST' && path === '/api/addresses') return saveAddress(req, env);
  if (m === 'POST' && path === '/api/addresses/delete') return deleteAddress(req, env);

  let mm = path.match(/^\/api\/attachments\/([\w-]+)$/);
  if (m === 'GET' && mm) return getAttachment(mm[1], env);

  mm = path.match(/^\/api\/emails\/([\w-]+)(?:\/(read|archive|delete|restore|label|category|suspicious))?$/);
  if (mm) {
    const [, id, action] = mm;
    if (m === 'GET' && !action) return getEmail(id, env);
    if (m === 'POST' && action) {
      let sql: string;
      let arg: unknown;
      switch (action) {
        case 'read': sql = 'UPDATE emails SET is_read = ? WHERE id = ?'; arg = (await readBool(req, 'read', true)) ? 1 : 0; break;
        case 'archive': sql = 'UPDATE emails SET is_archived = ? WHERE id = ?'; arg = (await readBool(req, 'archived', true)) ? 1 : 0; break;
        case 'suspicious': sql = 'UPDATE emails SET is_suspicious = ? WHERE id = ?'; arg = (await readBool(req, 'suspicious', false)) ? 1 : 0; break;
        case 'restore': sql = 'UPDATE emails SET is_deleted = ?, is_archived = 0 WHERE id = ?'; arg = 0; break;
        case 'label': {
          const b = (await req.json().catch(() => ({}))) as { label?: string };
          const label = String(b.label ?? '').trim().toLowerCase().slice(0, 40);
          if (!/^[\p{L}\p{N}_-]+$/u.test(label)) return json({ error: 'Etiqueta no válida' }, 400);
          sql = 'UPDATE emails SET label = ? WHERE id = ?'; arg = label; break;
        }
        case 'category': {
          const b = (await req.json().catch(() => ({}))) as { category?: string };
          if (!(CATEGORIES as readonly string[]).includes(String(b.category))) return json({ error: 'Categoría no válida' }, 400);
          sql = 'UPDATE emails SET category = ? WHERE id = ?'; arg = b.category; break;
        }
        case 'delete': return deleteEmail(id, env);
        default: return json({ error: 'Acción no válida' }, 400);
      }
      const r = await env.DB.prepare(sql).bind(arg, id).run();
      if (!r.meta.changes) return json({ error: 'No encontrado' }, 404);
      return json({ ok: true });
    }
  }
  return json({ error: 'Ruta no encontrada' }, 404);
}
