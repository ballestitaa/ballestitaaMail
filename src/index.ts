/**
 * Buzón ballestitaa.dev
 *  - email(): recibe desde Cloudflare Email Routing, filtra y guarda en D1/R2
 *  - fetch(): API JSON + frontend (protegido con contraseña)
 */
import type { Env } from './env';
import { handleApi } from './api';
import { isAuthenticated, login, logout, sameOrigin } from './auth';
import { handleEmail } from './receive';
import { json } from './util';

/** Rutas que se sirven sin sesión (la pantalla de login y su CSS/JS). */
const PUBLIC_PATHS = new Set(['/login', '/login.html', '/app.css', '/login.js', '/favicon.svg', '/robots.txt']);

const SECURITY_HEADERS: Record<string, string> = {
  // 'unsafe-inline' en estilos es necesario para pintar el HTML de los correos
  // (van en un iframe sandbox sin scripts, que hereda esta política).
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "frame-src 'self' about:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow',
};

function withSecurity(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}

async function serveAsset(req: Request, env: Env, path: string): Promise<Response> {
  const url = new URL(req.url);
  url.pathname = path;
  return env.ASSETS.fetch(new Request(url.toString(), req));
}

export default {
  async email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
    await handleEmail(message, env, ctx);
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    try {
      // --- Sesión ---
      if (path === '/api/login' && req.method === 'POST') {
        if (!sameOrigin(req)) return json({ error: 'Origen no permitido' }, 403);
        return login(req, env);
      }
      if (path === '/api/logout' && req.method === 'POST') return logout(req);

      if (PUBLIC_PATHS.has(path)) {
        if (path === '/login' || path === '/login.html') {
          if (await isAuthenticated(req, env)) return Response.redirect(new URL('/', url).toString(), 302);
          return withSecurity(await serveAsset(req, env, '/login'));
        }
        return withSecurity(await serveAsset(req, env, path));
      }

      // --- Todo lo demás exige login ---
      const authed = await isAuthenticated(req, env);
      if (path.startsWith('/api/')) {
        if (!authed) return json({ error: 'No autenticado' }, 401);
        if (req.method !== 'GET' && !sameOrigin(req)) return json({ error: 'Origen no permitido' }, 403);
        return withSecurity(await handleApi(req, env, url));
      }
      if (!authed) return Response.redirect(new URL('/login', url).toString(), 302);

      // SPA: cualquier ruta que no sea un archivo devuelve index.html
      const isFile = /\.[a-z0-9]+$/i.test(path);
      const res = await serveAsset(req, env, isFile ? path : '/');
      const out = withSecurity(res);
      out.headers.set('cache-control', 'no-store');
      return out;
    } catch (err) {
      console.log(JSON.stringify({ evt: 'fetch_error', path, error: String(err) }));
      return json({ error: 'Error interno' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
