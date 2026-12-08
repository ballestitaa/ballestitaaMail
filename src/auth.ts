import type { Env } from './env';
import { json } from './util';

const COOKIE = 'buzon_session';
const SESSION_TTL_S = 7 * 24 * 3600; // 7 días
const MAX_FAILURES = 8; // por IP
const FAILURE_WINDOW_MS = 15 * 60 * 1000; // en 15 minutos

const enc = new TextEncoder();

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function b64url(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

// La clave incluye APP_PASSWORD: si cambias la contraseña, se cierran todas las sesiones.
async function sign(env: Env, payload: string): Promise<string> {
  return b64url(await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET + "|" + env.APP_PASSWORD), enc.encode(payload)));
}

/** Compara en tiempo constante (hasheando primero para igualar longitudes). */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

function getCookie(req: Request, name: string): string | undefined {
  const h = req.headers.get('cookie');
  if (!h) return;
  for (const part of h.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (part.slice(0, i) === name) return part.slice(i + 1);
  }
}

export async function isAuthenticated(req: Request, env: Env): Promise<boolean> {
  if (!env.SESSION_SECRET || !env.APP_PASSWORD) return false;
  const token = getCookie(req, COOKIE);
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(env.SESSION_SECRET + "|" + env.APP_PASSWORD), fromB64url(sig), enc.encode(`v1:${exp}`));
  } catch {
    return false;
  }
}

function cookieHeader(value: string, maxAge: number, secure: boolean): string {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export async function login(req: Request, env: Env): Promise<Response> {
  if (!env.APP_PASSWORD || !env.SESSION_SECRET) {
    return json({ error: 'Faltan los secretos APP_PASSWORD / SESSION_SECRET' }, 500);
  }
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  const since = Date.now() - FAILURE_WINDOW_MS;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE ip = ? AND ts > ?').bind(ip, since).first<{ n: number }>();
  if ((row?.n ?? 0) >= MAX_FAILURES) {
    return json({ error: 'Demasiados intentos. Espera 15 minutos.' }, 429);
  }

  let password = '';
  try {
    password = String(((await req.json()) as { password?: string }).password ?? '');
  } catch {}

  if (!(await safeEqual(password, env.APP_PASSWORD))) {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO auth_failures (ip, ts) VALUES (?, ?)').bind(ip, Date.now()),
      env.DB.prepare('DELETE FROM auth_failures WHERE ts < ?').bind(since),
    ]);
    return json({ error: 'Contraseña incorrecta' }, 401);
  }

  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_S;
  const token = `${exp}.${await sign(env, `v1:${exp}`)}`;
  const secure = new URL(req.url).protocol === 'https:';
  return json({ ok: true }, 200, { 'set-cookie': cookieHeader(token, SESSION_TTL_S, secure) });
}

export function logout(req: Request): Response {
  const secure = new URL(req.url).protocol === 'https:';
  return json({ ok: true }, 200, { 'set-cookie': cookieHeader('', 0, secure) });
}

/**
 * Protección CSRF para peticiones que modifican datos: además de SameSite=Strict,
 * exigimos que el Origin (si viene) sea el propio host.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  return origin === new URL(req.url).origin;
}
