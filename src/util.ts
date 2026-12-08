/** Id ordenable por tiempo: 11 chars de timestamp base36 + 10 aleatorios. */
export function newId(now = Date.now()): string {
  const rand = crypto.getRandomValues(new Uint8Array(8));
  let r = '';
  for (const b of rand) r += (b % 36).toString(36);
  return now.toString(36).padStart(11, '0') + r.slice(0, 8);
}

/** "Nombre <a@b.com>" o "a@b.com" -> "a@b.com" en minúsculas */
export function bareAddress(addr: string | null | undefined): string {
  if (!addr) return '';
  const m = addr.match(/<([^>]+)>/);
  return (m ? m[1] : addr).trim().toLowerCase();
}

/** contacto+lo-que-sea@dominio -> contacto@dominio */
export function stripPlus(addr: string): string {
  return addr.replace(/\+[^@]*@/, '@');
}

export function domainOf(addr: string): string {
  const i = addr.lastIndexOf('@');
  return i >= 0 ? addr.slice(i + 1).toLowerCase() : '';
}

/** Quita etiquetas HTML de forma barata (solo para snippets/búsqueda). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

export function makeSnippet(text: string, len = 180): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > len ? s.slice(0, len - 1) + '…' : s;
}

export interface AuthResults {
  spf: string;
  dkim: string;
  dmarc: string;
  /** Política DMARC publicada por el dominio remitente si aparece (reject/quarantine/none) */
  dmarcPolicy: string;
}

/**
 * Parsea SOLO la primera cabecera Authentication-Results (la que añade el MTA
 * receptor, Cloudflare). Las de más abajo puede haberlas escrito el remitente.
 */
export function parseAuthResults(value: string | undefined): AuthResults {
  const out: AuthResults = { spf: 'none', dkim: 'none', dmarc: 'none', dmarcPolicy: '' };
  if (!value) return out;
  const spf = value.match(/\bspf=([a-z]+)/i);
  if (spf) out.spf = spf[1].toLowerCase();
  // Puede haber varias firmas DKIM: basta con que una pase.
  const dkims = [...value.matchAll(/\bdkim=([a-z]+)/gi)].map((m) => m[1].toLowerCase());
  if (dkims.length) out.dkim = dkims.includes('pass') ? 'pass' : dkims[0];
  const dmarc = value.match(/\bdmarc=([a-z]+)([^;]*)/i);
  if (dmarc) {
    out.dmarc = dmarc[1].toLowerCase();
    const p = dmarc[2].match(/\bp=([a-z]+)/i);
    if (p) out.dmarcPolicy = p[1].toLowerCase();
  }
  return out;
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function toUint8(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (typeof content === 'string') return new TextEncoder().encode(content);
  return content instanceof Uint8Array ? content : new Uint8Array(content);
}

export function base64FromBytes(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
