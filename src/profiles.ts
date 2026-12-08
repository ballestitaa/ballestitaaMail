/**
 * Perfiles (tabla `profiles`): varias personas entran con la misma contraseña
 * y eligen quién son, como los perfiles de Google o Netflix. Cada perfil tiene
 * su foto, su nombre al enviar, su firma, su remitente por defecto y, si se
 * quiere, solo un grupo de direcciones a la vista.
 *
 * No es un control de acceso: con la contraseña se puede entrar en cualquier
 * perfil. Sirve para separar y ordenar, no para esconder.
 */
import type { Env } from './env';
import { escapeHtml, json } from './util';

export interface Profile {
  id: string;
  name: string;
  color: string;
  avatar: string | null;
  display_name: string | null;
  default_from: string | null;
  addresses: string[];
  signature: string | null;
  sort: number;
}

interface ProfileRow extends Omit<Profile, 'addresses'> {
  addresses: string;
}

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR = 200 * 1024; // la foto ya llega reducida a 160x160 desde el navegador
const ID_RE = /^[a-z0-9-]{1,40}$/;

function parse(row: ProfileRow): Profile {
  let addresses: string[] = [];
  try {
    const a = JSON.parse(row.addresses || '[]');
    if (Array.isArray(a)) addresses = a.map(String);
  } catch {}
  return { ...row, addresses };
}

export async function listProfiles(env: Env): Promise<Profile[]> {
  const { results } = await env.DB.prepare(
    'SELECT id, name, color, avatar, display_name, default_from, addresses, signature, sort FROM profiles ORDER BY sort, created_at',
  ).all<ProfileRow>();
  return results.map(parse);
}

/** Perfil activo según la cabecera X-Profile que manda el frontend (o null). */
export async function profileFromRequest(req: Request, env: Env): Promise<Profile | null> {
  const id = req.headers.get('x-profile');
  if (!id || !ID_RE.test(id)) return null;
  const row = await env.DB.prepare(
    'SELECT id, name, color, avatar, display_name, default_from, addresses, signature, sort FROM profiles WHERE id = ?',
  ).bind(id).first<ProfileRow>();
  return row ? parse(row) : null;
}

/**
 * Condición SQL para ver solo lo de las direcciones del perfil:
 * recibidos en ellas (también con +etiqueta) y enviados desde ellas.
 * Devuelve null si el perfil ve todo.
 */
export function profileScope(p: Profile | null): { sql: string; args: unknown[] } | null {
  if (!p || !p.addresses.length) return null;
  const parts: string[] = [];
  const args: unknown[] = [];
  for (const addr of p.addresses) {
    const [local, dom] = addr.split('@');
    parts.push(`(direction = 'in' AND (envelope_to = ? OR envelope_to LIKE ?))`, `(direction = 'out' AND from_addr = ?)`);
    args.push(addr, `${local}+%@${dom}`, addr);
  }
  return { sql: `(${parts.join(' OR ')})`, args };
}

/** Firma propia del perfil en texto y HTML (o null si no tiene). */
export function profileSignature(p: Profile | null, email: string): { text: string; html: string } | null {
  const raw = p?.signature?.trim();
  if (!raw) return null;
  const text = raw.replaceAll('{{email}}', email);
  const html =
    `<div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.45;color:#444">` +
    escapeHtml(text).split('\n').join('<br>') +
    `</div>`;
  return { text, html };
}

/** POST /api/profiles  { id?, name, color, avatar, display_name, default_from, addresses, signature, sort } */
export async function saveProfile(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(b.name ?? '').trim().slice(0, 40);
  if (!name) return json({ error: 'Ponle un nombre al perfil' }, 400);

  let id = String(b.id ?? '').trim().toLowerCase();
  const isNew = !id;
  if (isNew) {
    const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'perfil';
    id = `${slug}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0, 4)}`;
  }
  if (!ID_RE.test(id)) return json({ error: 'Perfil no válido' }, 400);

  const color = COLOR_RE.test(String(b.color ?? '')) ? String(b.color) : '#8fb4ff';

  let avatar: string | null = b.avatar == null || b.avatar === '' ? null : String(b.avatar);
  if (avatar && (!AVATAR_RE.test(avatar) || avatar.length > MAX_AVATAR)) {
    return json({ error: 'La foto no es válida o es demasiado grande' }, 400);
  }

  const domain = env.MAIL_DOMAIN.toLowerCase();
  const inDomain = (a: unknown) => {
    const s = String(a ?? '').trim().toLowerCase();
    return s.endsWith('@' + domain) && !s.includes('+') ? s : null;
  };
  const addresses = Array.isArray(b.addresses) ? [...new Set(b.addresses.map(inDomain).filter((x): x is string => !!x))] : [];
  const defaultFrom = inDomain(b.default_from);
  const displayName = String(b.display_name ?? '').replace(/["<>\r\n]/g, '').trim().slice(0, 80) || null;
  const signature = String(b.signature ?? '').trim().slice(0, 2000) || null;
  const sort = Number.isFinite(Number(b.sort)) ? Number(b.sort) : 100;

  if (isNew) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM profiles').first<{ n: number }>();
    if ((n?.n ?? 0) >= 20) return json({ error: 'Máximo 20 perfiles' }, 400);
  }

  await env.DB.prepare(
    `INSERT INTO profiles (id, name, color, avatar, display_name, default_from, addresses, signature, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, avatar = excluded.avatar,
       display_name = excluded.display_name, default_from = excluded.default_from, addresses = excluded.addresses,
       signature = excluded.signature, sort = excluded.sort`,
  ).bind(id, name, color, avatar, displayName, defaultFrom, JSON.stringify(addresses), signature, sort).run();
  return json({ ok: true, id });
}

/** POST /api/profiles/delete { id }  (no borra correos; siempre queda al menos un perfil) */
export async function deleteProfile(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { id?: string };
  const id = String(b.id ?? '');
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM profiles').first<{ n: number }>();
  if ((n?.n ?? 0) <= 1) return json({ error: 'Tiene que quedar al menos un perfil' }, 400);
  const r = await env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(id).run();
  if (!r.meta.changes) return json({ error: 'No encontrado' }, 404);
  return json({ ok: true });
}
