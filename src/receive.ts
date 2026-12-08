import PostalMime from 'postal-mime';
import type { Address } from 'postal-mime';
import { labelFor } from './addresses';
import type { Env } from './env';
import { applyFilters, preFilter, type FilterContext } from './filters';
import { bareAddress, htmlToText, makeSnippet, newId, parseAuthResults, toUint8 } from './util';

/** Adjuntos mayores que esto van a R2; los menores, inline en D1. */
const R2_THRESHOLD = 100 * 1024;
/**
 * Tope de seguridad para R2 (el plan gratis incluye 10 GB/mes; por encima Cloudflare cobra).
 * Se configura en wrangler.toml (R2_MAX_GB, por defecto 8). Si se alcanza, los adjuntos
 * grandes nuevos se guardan solo como metadatos y el correo se recibe igual.
 */
export async function r2HasRoom(env: Env, bytes: number): Promise<boolean> {
  const maxBytes = Number(env.R2_MAX_GB || 8) * 1024 ** 3;
  // Adjuntos en R2 + HTML grandes en R2 (contados de forma conservadora a 1 MiB cada uno)
  const row = await env.DB.prepare(
    `SELECT COALESCE((SELECT SUM(size_bytes) FROM attachments WHERE r2_key IS NOT NULL), 0)
          + (SELECT COUNT(*) FROM emails WHERE body_r2_key IS NOT NULL) * 1048576 AS used`,
  ).first<{ used: number }>();
  return (row?.used ?? 0) + bytes <= maxBytes;
}

/** Sin R2, máximo que guardamos inline en D1 (una fila de D1 admite ~2 MB). */
const D1_MAX_INLINE_NO_R2 = 1.5 * 1024 * 1024;
/** HTML mayor que esto va a R2 (o se descarta si no hay R2, quedándonos con el texto). */
const HTML_INLINE_MAX = 512 * 1024;
const TEXT_MAX = 512 * 1024;

function flatten(list: Address[] | Address | undefined): { name: string; address: string }[] {
  if (!list) return [];
  const arr = Array.isArray(list) ? list : [list];
  const out: { name: string; address: string }[] = [];
  for (const a of arr) {
    if (a.group) out.push(...a.group.map((m) => ({ name: m.name, address: m.address })));
    else if (a.address) out.push({ name: a.name, address: a.address });
  }
  return out;
}

const joinAddrs = (l: { address: string }[]) => l.map((a) => a.address.toLowerCase()).join(', ');

export async function handleEmail(message: ForwardableEmailMessage, env: Env, _ctx: ExecutionContext): Promise<void> {
  const envelopeFrom = bareAddress(message.from);
  const envelopeTo = bareAddress(message.to);
  const headerFrom = bareAddress(message.headers.get('from')) || envelopeFrom;

  // ---- 1. Filtros baratos ANTES de leer/parsear el MIME (tamaño, bloqueos) ----
  const preCtx: FilterContext = {
    envelopeFrom,
    envelopeTo,
    fromAddr: headerFrom,
    subject: message.headers.get('subject') ?? '',
    sizeBytes: message.rawSize,
    auth: parseAuthResults(message.headers.get('authentication-results') ?? undefined),
    header: (n) => message.headers.get(n) ?? undefined,
  };
  const early = preFilter(preCtx);
  if (early) {
    console.log(JSON.stringify({ evt: 'reject', phase: 'pre', from: envelopeFrom, to: envelopeTo, reason: early }));
    message.setReject(early);
    return;
  }

  // ---- 2. Parseo MIME (el stream raw solo se puede leer una vez) ----
  const raw = await new Response(message.raw).arrayBuffer();
  const parsed = await PostalMime.parse(raw, { attachmentEncoding: 'arraybuffer' });

  // Solo la PRIMERA Authentication-Results (la escribe Cloudflare al recibir).
  const firstAR = parsed.headers.find((h) => h.key === 'authentication-results')?.value;
  const auth = parseAuthResults(firstAR);

  const from = flatten(parsed.from)[0];
  const fromAddr = from?.address?.toLowerCase() || headerFrom;
  const subject = parsed.subject ?? '';
  const bodyText = parsed.text?.trim() || (parsed.html ? htmlToText(parsed.html) : '');

  const fctx: FilterContext = {
    envelopeFrom,
    envelopeTo,
    fromAddr,
    subject,
    body: bodyText,
    sizeBytes: message.rawSize,
    auth,
    header: (n) => parsed.headers.find((h) => h.key === n.toLowerCase())?.value,
  };

  // ---- 3. Filtros completos ----
  const result = applyFilters(fctx, undefined, (await labelFor(env, envelopeTo)) ?? 'inbox');
  if (result.reject) {
    console.log(JSON.stringify({ evt: 'reject', phase: 'full', from: fromAddr, to: envelopeTo, reason: result.reject, rules: result.applied }));
    message.setReject(result.reject);
    return;
  }

  // ---- 4. Guardar ----
  const id = newId();
  const now = Date.now();
  const r2 = env.ATTACHMENTS;
  const r2Written: string[] = [];

  let bodyHtml: string | null = parsed.html ?? null;
  let bodyR2Key: string | null = null;
  if (bodyHtml && bodyHtml.length > HTML_INLINE_MAX) {
    if (r2 && (await r2HasRoom(env, 1048576))) {
      bodyR2Key = `body/${id}.html`;
      await r2.put(bodyR2Key, bodyHtml, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
      r2Written.push(bodyR2Key);
    }
    bodyHtml = null; // sin R2: nos quedamos con el texto plano
  }

  const attStmts: D1PreparedStatement[] = [];
  for (const att of parsed.attachments) {
    const bytes = toUint8(att.content);
    const attId = newId();
    let r2Key: string | null = null;
    let inline: Uint8Array | null = null;
    if (bytes.byteLength > R2_THRESHOLD && r2 && (await r2HasRoom(env, bytes.byteLength))) {
      r2Key = `att/${id}/${attId}`;
      await r2.put(r2Key, bytes, {
        httpMetadata: { contentType: att.mimeType || 'application/octet-stream' },
        customMetadata: { filename: att.filename ?? 'adjunto', emailId: id },
      });
      r2Written.push(r2Key);
    } else if (bytes.byteLength <= (r2 ? R2_THRESHOLD : D1_MAX_INLINE_NO_R2)) {
      // pequeño: inline en D1
      inline = bytes;
    } // else: grande y (sin R2 o R2 lleno) -> solo metadatos
    attStmts.push(
      env.DB.prepare(
        `INSERT INTO attachments (id, email_id, filename, content_type, size_bytes, r2_key, content, content_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(attId, id, att.filename ?? 'adjunto', att.mimeType || 'application/octet-stream', bytes.byteLength, r2Key, inline, att.contentId ?? null),
    );
  }

  const text = bodyText.length > TEXT_MAX ? bodyText.slice(0, TEXT_MAX) : bodyText;
  const emailStmt = env.DB.prepare(
    `INSERT INTO emails (id, message_id, in_reply_to, references_hdr, direction, envelope_from, envelope_to,
       from_addr, from_name, to_addr, cc_addr, reply_to_addr, subject, date, received_at,
       body_text, body_html, body_r2_key, snippet, is_read, is_archived, is_suspicious, label, category,
       spf, dkim, dmarc, size_bytes, has_attachments, filter_log)
     VALUES (?, ?, ?, ?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id,
    parsed.messageId ?? null,
    parsed.inReplyTo ?? null,
    parsed.references ?? null,
    envelopeFrom,
    envelopeTo,
    fromAddr,
    from?.name || null,
    joinAddrs(flatten(parsed.to)) || envelopeTo,
    joinAddrs(flatten(parsed.cc)) || null,
    joinAddrs(flatten(parsed.replyTo)) || null,
    subject,
    parsed.date ?? null,
    now,
    text,
    bodyHtml,
    bodyR2Key,
    makeSnippet(text),
    result.read ? 1 : 0,
    result.archived ? 1 : 0,
    result.suspicious ? 1 : 0,
    result.label,
    result.category,
    auth.spf,
    auth.dkim,
    auth.dmarc + (auth.dmarcPolicy ? ` (p=${auth.dmarcPolicy})` : ''),
    message.rawSize,
    parsed.attachments.length ? 1 : 0,
    result.applied.join(', ') || null,
  );

  try {
    // batch = transacción: o se guarda todo o nada.
    await env.DB.batch([emailStmt, ...attStmts]);
  } catch (err) {
    // Limpia lo subido a R2 y deja que el error se propague: Cloudflare
    // responde con un error temporal (4xx) y el remitente reintentará.
    if (r2 && r2Written.length) await r2.delete(r2Written).catch(() => {});
    throw err;
  }

  console.log(JSON.stringify({ evt: 'stored', id, from: fromAddr, to: envelopeTo, label: result.label, category: result.category, rules: result.applied, size: message.rawSize }));

  // ---- 5. Reenvíos opcionales ----
  for (const dest of result.forwardTo) {
    try {
      await message.forward(dest);
    } catch (e) {
      console.log(JSON.stringify({ evt: 'forward_error', id, dest, error: String(e) }));
    }
  }
}
