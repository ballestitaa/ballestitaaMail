import type { Env } from './env';
import { senders } from './addresses';
import { r2HasRoom } from './receive';
import { type Profile, profileSignature } from './profiles';
import { getSignature } from './signatures';
import { escapeHtml, json, makeSnippet, newId } from './util';

const RESEND_URL = 'https://api.resend.com/emails';
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const MAX_RECIPIENTS = 50; // límite de Resend por envío
const MAX_ATTACH_TOTAL = 20 * 1024 * 1024; // un poco por debajo del límite de Resend (40 MB tras base64)

export interface ResendAttachment {
  filename: string;
  content: string; // base64
  content_type?: string;
}

export interface ResendPayload {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  reply_to?: string | string[];
  headers?: Record<string, string>;
  attachments?: ResendAttachment[];
}

export class ResendError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Llamada mínima a la API de Resend con fetch. La API key solo vive en el secreto RESEND_API_KEY. */
export async function resendSend(env: Env, payload: ResendPayload, idempotencyKey?: string): Promise<{ id: string }> {
  if (!env.RESEND_API_KEY) throw new ResendError(500, 'Falta el secreto RESEND_API_KEY');
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.RESEND_API_KEY}`,
    'Content-Type': 'application/json',
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey.slice(0, 256);
  const res = await fetch(env.RESEND_API_URL || RESEND_URL, { method: 'POST', headers, body: JSON.stringify(payload) });
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
  if (!res.ok || !data.id) {
    throw new ResendError(res.status, data.message || data.name || `Resend respondió ${res.status}`);
  }
  return { id: data.id };
}

// ---------------------------------------------------------------------
// POST /api/send
// ---------------------------------------------------------------------

interface SendBody {
  from?: string;
  to?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject?: string;
  text?: string;
  reply_to_id?: string;
  idempotency_key?: string;
  /** id de una firma de src/signatures.ts, o "profile" para la firma del perfil activo */
  signature?: string;
  attachments?: { filename: string; content_type?: string; content: string }[];
}

function addrList(v: string | string[] | undefined): string[] {
  if (!v) return [];
  const arr = Array.isArray(v) ? v : v.split(/[,;]/);
  return arr.map((s) => s.trim()).filter(Boolean);
}

function textToHtml(text: string): string {
  // Las líneas que empiezan por ">" (cita del mensaje original) van en un blockquote.
  const lines = escapeHtml(text).split('\n');
  let html = '';
  let inQuote = false;
  for (const line of lines) {
    const q = line.startsWith('&gt;');
    if (q && !inQuote) { html += '<blockquote style="margin:0 0 0 .8ex;border-left:2px solid #ccc;padding-left:1ex;color:#555">'; inQuote = true; }
    if (!q && inQuote) { html += '</blockquote>'; inQuote = false; }
    html += (q ? line.replace(/^&gt; ?/, '') : line) + '<br>';
  }
  if (inQuote) html += '</blockquote>';
  return html;
}

const wrapHtml = (inner: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">${inner}</div>`;

/** Separa lo que escribes de la cita del mensaje original (la firma va entre medias). */
const QUOTE_START = /^(El .+ escribió:|-{5,} Mensaje reenviado -{5,})$/m;
function splitQuote(text: string): [string, string] {
  const m = QUOTE_START.exec(text);
  if (!m) return [text.replace(/\s+$/, ''), ''];
  return [text.slice(0, m.index).replace(/\s+$/, ''), text.slice(m.index)];
}

async function quotaUsed(env: Env): Promise<{ day: number; month: number }> {
  const now = new Date();
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const r = await env.DB.prepare(
    'SELECT SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS day, COUNT(*) AS month FROM send_log WHERE ts >= ?',
  ).bind(dayStart, monthStart).first<{ day: number | null; month: number }>();
  return { day: r?.day ?? 0, month: r?.month ?? 0 };
}

export async function getQuota(env: Env) {
  const used = await quotaUsed(env);
  return { ...used, dayLimit: Number(env.DAILY_SEND_LIMIT || 100), monthLimit: Number(env.MONTHLY_SEND_LIMIT || 3000) };
}

export async function handleSend(req: Request, env: Env, profile: Profile | null = null): Promise<Response> {
  let body: SendBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }

  const { list: allowed, def } = await senders(env);
  const from = (body.from || def.address).trim().toLowerCase();
  const sender = allowed.find((a) => a.address === from);
  if (!sender) return json({ error: `No puedes enviar desde ${from}. Actívala en "Gestionar direcciones".` }, 400);
  // El nombre del perfil manda sobre el de la dirección (cada persona firma con su nombre)
  const fromName = profile?.display_name || sender.display_name || env.FROM_NAME;

  const to = addrList(body.to), cc = addrList(body.cc), bcc = addrList(body.bcc);
  const all = [...to, ...cc, ...bcc];
  if (!to.length) return json({ error: 'Falta el destinatario' }, 400);
  if (all.length > MAX_RECIPIENTS) return json({ error: `Máximo ${MAX_RECIPIENTS} destinatarios` }, 400);
  const bad = all.find((a) => !EMAIL_RE.test(a));
  if (bad) return json({ error: `Dirección no válida: ${bad}` }, 400);

  const rawText = String(body.text ?? '');
  let subject = String(body.subject ?? '').trim() || '(sin asunto)';

  // Límites del plan gratis
  const q = await getQuota(env);
  if (q.day >= q.dayLimit) return json({ error: `Límite diario alcanzado (${q.dayLimit} envíos)` }, 429);
  if (q.month >= q.monthLimit) return json({ error: `Límite mensual alcanzado (${q.monthLimit} envíos)` }, 429);

  // Hilo: In-Reply-To / References a partir del correo original
  const headers: Record<string, string> = {};
  let inReplyTo: string | null = null;
  let category = 'otros';
  let references: string | null = null;
  if (body.reply_to_id) {
    const orig = await env.DB.prepare('SELECT message_id, references_hdr, subject, category FROM emails WHERE id = ?')
      .bind(body.reply_to_id)
      .first<{ message_id: string | null; references_hdr: string | null; subject: string | null; category: string | null }>();
    if (orig?.category) category = orig.category;
    if (orig?.message_id) {
      inReplyTo = orig.message_id;
      references = [orig.references_hdr, orig.message_id].filter(Boolean).join(' ');
      headers['In-Reply-To'] = inReplyTo;
      headers['References'] = references;
    }
  }

  // Adjuntos (base64 desde el navegador)
  const atts = (body.attachments ?? []).filter((a) => a && a.filename && a.content);
  const attSizes = atts.map((a) => Math.floor((a.content.length * 3) / 4));
  if (attSizes.reduce((s, n) => s + n, 0) > MAX_ATTACH_TOTAL) return json({ error: 'Adjuntos demasiado grandes (máx. 20 MB en total)' }, 400);

  // Cuerpo + firma (antes de la cita) en texto y HTML
  const [mine, quoted] = splitQuote(rawText);
  const sig = body.signature === 'profile' ? profileSignature(profile, from) : getSignature(body.signature, from);
  const text = [mine, sig ? `-- \n${sig.text}` : '', quoted].filter(Boolean).join('\n\n');
  const html = wrapHtml(
    textToHtml(mine) +
      (sig ? `<br>${sig.html}` : '') +
      (quoted ? `<br><br>${textToHtml(quoted)}` : ''),
  );
  const fromHeader = `${fromName.replace(/["<>\r\n]/g, '')} <${from}>`;

  let resendId: string;
  try {
    ({ id: resendId } = await resendSend(
      env,
      {
        from: fromHeader,
        to,
        cc: cc.length ? cc : undefined,
        bcc: bcc.length ? bcc : undefined,
        subject,
        text,
        html,
        reply_to: from, // las respuestas vuelven a esta misma dirección -> llegan al buzón
        headers: Object.keys(headers).length ? headers : undefined,
        attachments: atts.length ? atts.map((a) => ({ filename: a.filename, content: a.content, content_type: a.content_type })) : undefined,
      },
      body.idempotency_key,
    ));
  } catch (e) {
    const err = e as ResendError;
    return json({ error: `Resend: ${err.message}` }, err.status === 429 ? 429 : 502);
  }

  // Guardar copia en "Enviados"
  const id = newId();
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('INSERT INTO send_log (ts, resend_id) VALUES (?, ?)').bind(now, resendId),
    env.DB.prepare(
      `INSERT INTO emails (id, message_id, in_reply_to, references_hdr, direction, from_addr, from_name, to_addr, cc_addr,
         subject, date, received_at, body_text, body_html, snippet, is_read, label, category, size_bytes, has_attachments, resend_id, profile_id)
       VALUES (?, NULL, ?, ?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'enviados', ?, ?, ?, ?, ?)`,
    ).bind(
      id, inReplyTo, references, from, fromName, to.join(', '), cc.join(', ') || null,
      subject, new Date(now).toISOString(), now, text, html, makeSnippet(mine || text), category,
      text.length + attSizes.reduce((s, n) => s + n, 0), atts.length ? 1 : 0, resendId, profile?.id ?? null,
    ),
  ];
  for (let i = 0; i < atts.length; i++) {
    const a = atts[i];
    const attId = newId();
    const bytes = Uint8Array.from(atob(a.content), (c) => c.charCodeAt(0));
    let r2Key: string | null = null;
    let inline: Uint8Array | null = null;
    if (bytes.byteLength > 100 * 1024 && env.ATTACHMENTS && (await r2HasRoom(env, bytes.byteLength))) {
      r2Key = `att/${id}/${attId}`;
      await env.ATTACHMENTS.put(r2Key, bytes, { httpMetadata: { contentType: a.content_type || 'application/octet-stream' } });
    } else if (bytes.byteLength <= 100 * 1024) inline = bytes;
    stmts.push(
      env.DB.prepare('INSERT INTO attachments (id, email_id, filename, content_type, size_bytes, r2_key, content) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(attId, id, a.filename, a.content_type || 'application/octet-stream', bytes.byteLength, r2Key, inline),
    );
  }
  await env.DB.batch(stmts);

  return json({ ok: true, id, resend_id: resendId });
}

