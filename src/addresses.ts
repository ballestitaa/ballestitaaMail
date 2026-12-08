/**
 * Direcciones @ballestitaa.dev gestionadas desde el buzón (tabla `addresses`).
 * No hace falta tocar DNS para añadir una: Email Routing ya entrega todo el
 * dominio al Worker (catch-all) y Resend permite enviar desde cualquier
 * dirección del dominio verificado.
 */
import type { Env } from './env';
import { json, stripPlus } from './util';

export interface AddressRow {
  address: string;
  display_name: string | null;
  label: string | null;
  can_send: number;
  is_default: number;
  sort: number;
}

const LOCAL_RE = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const LABEL_RE = /^[\p{L}\p{N}_-]{1,40}$/u;

export async function listAddresses(env: Env): Promise<AddressRow[]> {
  const { results } = await env.DB.prepare(
    'SELECT address, display_name, label, can_send, is_default, sort FROM addresses ORDER BY sort, address',
  ).all<AddressRow>();
  return results;
}

/** Remitentes permitidos y el de por defecto (con respaldo en DEFAULT_FROM si la tabla está vacía). */
export async function senders(env: Env): Promise<{ list: AddressRow[]; def: AddressRow }> {
  const all = await listAddresses(env);
  const list = all.filter((a) => a.can_send);
  const fallback: AddressRow = { address: env.DEFAULT_FROM, display_name: env.FROM_NAME, label: null, can_send: 1, is_default: 1, sort: 0 };
  if (!list.length) return { list: [fallback], def: fallback };
  return { list, def: list.find((a) => a.is_default) ?? list[0] };
}

/** Etiqueta configurada para una dirección de destino (o null). */
export async function labelFor(env: Env, envelopeTo: string): Promise<string | null> {
  const row = await env.DB.prepare('SELECT label FROM addresses WHERE address = ?')
    .bind(stripPlus(envelopeTo.toLowerCase()))
    .first<{ label: string | null }>();
  return row?.label || null;
}

/** GET /api/addresses: lista + contadores por dirección */
export async function getAddressesWithCounts(env: Env): Promise<Response> {
  const [rows, counts] = await Promise.all([
    listAddresses(env),
    env.DB.prepare(
      `SELECT envelope_to AS address, COUNT(*) AS total, SUM(CASE WHEN is_read=0 THEN 1 ELSE 0 END) AS unread
       FROM emails WHERE direction='in' AND is_deleted=0 AND is_archived=0 GROUP BY envelope_to`,
    ).all<{ address: string; total: number; unread: number }>(),
  ]);
  const known = new Set(rows.map((r) => r.address));
  const byAddr = new Map<string, { total: number; unread: number }>();
  let other = { total: 0, unread: 0 };
  for (const c of counts.results) {
    const a = stripPlus((c.address || '').toLowerCase());
    if (known.has(a)) {
      const cur = byAddr.get(a) ?? { total: 0, unread: 0 };
      byAddr.set(a, { total: cur.total + c.total, unread: cur.unread + (c.unread || 0) });
    } else other = { total: other.total + c.total, unread: other.unread + (c.unread || 0) };
  }
  return json({
    domain: env.MAIL_DOMAIN,
    addresses: rows.map((r) => ({ ...r, ...(byAddr.get(r.address) ?? { total: 0, unread: 0 }) })),
    other,
  });
}

/** POST /api/addresses  { address | local, display_name, label, can_send, is_default, sort } (crear o editar) */
export async function saveAddress(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const domain = env.MAIL_DOMAIN.toLowerCase();
  let address = String(b.address ?? '').trim().toLowerCase();
  if (!address && b.local) address = `${String(b.local).trim().toLowerCase()}@${domain}`;
  const [local, dom] = address.split('@');
  if (dom !== domain || !LOCAL_RE.test(local ?? '') || local.includes('+')) {
    return json({ error: `Dirección no válida. Tiene que ser algo@${domain}` }, 400);
  }
  const label = b.label == null || b.label === '' ? null : String(b.label).trim().toLowerCase();
  if (label && !LABEL_RE.test(label)) return json({ error: 'Etiqueta no válida (letras, números, - y _)' }, 400);
  const name = b.display_name == null ? null : String(b.display_name).trim().slice(0, 80) || null;
  const canSend = b.can_send === false || b.can_send === 0 ? 0 : 1;
  const isDefault = canSend && (b.is_default === true || b.is_default === 1) ? 1 : 0;
  const sort = Number.isFinite(Number(b.sort)) ? Number(b.sort) : 100;

  const stmts = [];
  if (isDefault) stmts.push(env.DB.prepare('UPDATE addresses SET is_default = 0'));
  stmts.push(
    env.DB.prepare(
      `INSERT INTO addresses (address, display_name, label, can_send, is_default, sort) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(address) DO UPDATE SET display_name = excluded.display_name, label = excluded.label,
         can_send = excluded.can_send, is_default = excluded.is_default, sort = excluded.sort`,
    ).bind(address, name, label, canSend, isDefault, sort),
  );
  await env.DB.batch(stmts);
  await ensureDefault(env);
  return json({ ok: true, address });
}

/** POST /api/addresses/delete { address }  (los correos recibidos NO se borran) */
export async function deleteAddress(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { address?: string };
  const address = String(b.address ?? '').toLowerCase();
  const r = await env.DB.prepare('DELETE FROM addresses WHERE address = ?').bind(address).run();
  if (!r.meta.changes) return json({ error: 'No encontrada' }, 404);
  await ensureDefault(env);
  return json({ ok: true });
}

/** Garantiza que haya exactamente un remitente por defecto si hay alguno que pueda enviar. */
async function ensureDefault(env: Env) {
  const has = await env.DB.prepare('SELECT 1 FROM addresses WHERE is_default = 1 AND can_send = 1').first();
  if (!has) {
    await env.DB.batch([
      env.DB.prepare('UPDATE addresses SET is_default = 0'),
      env.DB.prepare('UPDATE addresses SET is_default = 1 WHERE address = (SELECT address FROM addresses WHERE can_send = 1 ORDER BY sort, address LIMIT 1)'),
    ]);
  }
}
