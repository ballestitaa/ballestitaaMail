/**
 * =====================================================================
 *  FILTROS DEL BUZÓN · edita este archivo para cambiar el comportamiento
 * =====================================================================
 *
 * Cada regla es { name, when, then, stop? }:
 *   - when: condición (ver tipo Condition). Todas las claves de un mismo
 *           objeto deben cumplirse (AND). Usa any/all/not para combinar.
 *   - then: una acción o lista de acciones:
 *       { action: 'guardar' }                       (no hace nada extra; por defecto se guarda)
 *       { action: 'etiquetar', label: 'contacto' }  (la última etiqueta aplicada gana)
 *       { action: 'categorizar', category: 'compras' } (la PRIMERA categoría que coincida gana)
 *       { action: 'archivar' }                      (se guarda pero fuera de la bandeja)
 *       { action: 'leido' }                         (se guarda marcado como leído)
 *       { action: 'sospechoso' }                    (se guarda con aviso, nunca se borra)
 *       { action: 'rechazar', reason: '...' }       (SMTP 5xx, NO se guarda)
 *       { action: 'reenviar', to: 'x@gmail.com' }   (además de guardar; el destino debe
 *                                                    estar verificado en Email Routing)
 *   - stop: true -> no se evalúan más reglas después de esta.
 *
 * Las reglas se evalúan en orden. La etiqueta inicial es la de la dirección de destino
 * (configurada en el buzón, menú "Gestionar direcciones"), o 'inbox' si no tiene.
 * Si ninguna lo categoriza, su categoría es 'otros'.
 *
 * Etiqueta  = a qué dirección llegó (contacto, github, dmarc…) -> carpetas de la izquierda.
 * Categoría = de qué va (trabajo, clase, verificaciones, compras, facturas, otros)
 *             -> filtros rápidos encima de la lista. Se puede cambiar a mano.
 *
 * Formatos para remitente/destinatario:
 *   'alguien@dominio.com'   dirección exacta (se ignora el +etiqueta)
 *   '@dominio.com'          ese dominio y sus subdominios
 *   '*@dominio.com'         comodines con *
 *   /regex/i                expresión regular
 * Para asunto/cuerpo: texto (contiene, sin distinguir mayúsculas) o /regex/.
 */

import type { AuthResults } from './util';
import { domainOf, stripPlus } from './util';

// ---------------------------------------------------------------------
// LISTAS (lo que más vas a tocar)
// ---------------------------------------------------------------------

/** Remitentes/dominios bloqueados: se rechazan con 550 antes de parsear. */
export const BLOCKLIST: Matcher[] = [
  // '@spam-ejemplo.com',
  // 'pesado@ejemplo.com',
];

/** Remitentes de confianza: nunca se marcan como sospechosos ni se rechazan por palabras clave. */
export const ALLOWLIST: Matcher[] = [
  '@github.com',
  '@resend.com',
  '@cloudflare.com',
];

/** Tamaño máximo de mensaje entrante (límite de Email Routing: 25 MiB). */
export const MAX_SIZE_BYTES = 25 * 1024 * 1024;

// ---------------------------------------------------------------------
// REGLAS
// ---------------------------------------------------------------------

export const RULES: Rule[] = [
  {
    name: 'tamaño máximo',
    when: { sizeOver: MAX_SIZE_BYTES },
    then: { action: 'rechazar', reason: 'Mensaje demasiado grande (máximo 25 MiB)' },
    stop: true,
  },
  {
    name: 'lista de bloqueo',
    when: { from: BLOCKLIST, trusted: false },
    then: { action: 'rechazar', reason: 'Remitente bloqueado' },
    stop: true,
  },

  // --- Por destinatario --------------------------------------------
  // La etiqueta de cada dirección (santi@, contacto@, github@…) se gestiona desde el
  // buzón, en "Gestionar direcciones", y llega aquí como etiqueta inicial. Estas
  // reglas pueden cambiarla. Lo que llega a direcciones que no están en la lista
  // (catch-all) empieza con la etiqueta 'inbox'.
  {
    name: 'informes DMARC',
    when: { to: 'dmarc@ballestitaa.dev' },
    then: [{ action: 'archivar' }, { action: 'leido' }],
  },
  // Resto (catch-all) -> 'inbox' por defecto, no hace falta regla.

  // --- Por asunto / cuerpo -----------------------------------------
  {
    name: 'newsletters',
    when: { header: { name: 'list-unsubscribe', match: /./ }, trusted: false },
    then: { action: 'etiquetar', label: 'newsletters' },
  },
  // --- Categorías (la primera que coincida gana; el orden importa) -----
  {
    name: 'cat: facturas',
    when: { subject: [/\bfactura/i, /\binvoice/i, /\breceipt\b/i, /\brecibo\b/i, /pago (recibido|realizado|confirmado)/i, /payment (received|confirmation)/i, /suscripci[oó]n renovada/i] },
    then: { action: 'categorizar', category: 'facturas' },
  },
  {
    name: 'cat: clase',
    when: {
      any: [
        { from: [/\.edu(\.[a-z]{2})?$/i, '@gva.es', '@edu.gva.es', '@classroom.google.com', '@moodle.org', '@instructure.com'] },
        { subject: [/\bclase\b/i, /\btarea\b/i, /\bex[aá]men/i, /\bpr[aá]ctica\b/i, /\bDAM\b/, /\baules\b/i, /\bmoodle\b/i, /\bclassroom\b/i, /\bFCT\b/, /\bm[oó]dulo\b/i, /\bmatr[ií]cula\b/i] },
      ],
    },
    then: { action: 'categorizar', category: 'clase' },
  },
  {
    name: 'cat: compras',
    when: {
      any: [
        { subject: [/\bpedido\b/i, /\border\b/i, /\benv[ií]o\b/i, /\bshipped\b/i, /\bshipping\b/i, /\bentrega\b/i, /\bdelivery\b/i,
                    /\btu compra\b/i, /\bpurchase\b/i, /\bseguimiento\b/i, /\btracking\b/i] },
        { from: ['@amazon.es', '@amazon.com', '@aliexpress.com', '@shein.com', '@zalando.es', '@pccomponentes.com', '@wallapop.com', '@vinted.es', '@ebay.es', '@ebay.com', '@temu.com'] },
      ],
    },
    then: { action: 'categorizar', category: 'compras' },
  },
  {
    name: 'cat: verificaciones',
    when: {
      any: [
        { subject: [/c[oó]digo/i, /\bcode\b/i, /verifi/i, /confirm/i, /\bOTP\b/, /contrase[nñ]a/i, /password/i,
                    /inicio de sesi[oó]n/i, /sign[- ]?in/i, /\blog ?in\b/i, /\b2FA\b/i, /alerta de seguridad/i, /security alert/i,
                    /activa tu cuenta/i, /activate your account/i, /SSH key/i] },
        { header: { name: 'otp-token', match: /./ } },
      ],
    },
    then: { action: 'categorizar', category: 'verificaciones' },
  },
  {
    name: 'cat: trabajo',
    when: {
      any: [
        { to: 'contacto@ballestitaa.dev' }, // dirección pensada para contactos profesionales
        { subject: [/\boferta\b/i, /\bentrevista/i, /\bpropuesta\b/i, /\bpresupuesto\b/i, /\bproyecto\b/i, /\bfreelance\b/i, /\bcolaboraci[oó]n\b/i,
                    /\bjob\b/i, /\binterview\b/i, /\bproposal\b/i, /\bcandidatura\b/i, /\bvacante\b/i, /\bcliente\b/i] },
      ],
    },
    then: { action: 'categorizar', category: 'trabajo' },
  },
  // Lo que no coincida con nada -> 'otros'

  {
    name: 'spam claro',
    when: {
      trusted: false,
      text: [/\bviagra\b/i, /\bcasino online\b/i, /\bcrypto giveaway\b/i, /\bweight loss pills\b/i],
    },
    then: { action: 'rechazar', reason: 'Mensaje identificado como spam' },
    stop: true,
  },

  // --- Por autenticación -------------------------------------------
  {
    name: 'autenticación fallida',
    when: { authFailed: true, trusted: false },
    then: { action: 'sospechoso' },
  },

  // --- Ejemplo de reenvío (desactivado) ------------------------------
  // {
  //   name: 'copia de urgentes',
  //   when: { subject: /urgente/i, to: 'contacto@ballestitaa.dev' },
  //   then: { action: 'reenviar', to: 'otra-direccion-verificada@ejemplo.com' },
  // },
];

// =====================================================================
//  Motor de filtros (normalmente no hace falta tocar nada de aquí abajo)
// =====================================================================

export const CATEGORIES = ['trabajo', 'clase', 'verificaciones', 'compras', 'facturas', 'otros'] as const;
export type Category = (typeof CATEGORIES)[number];

export type Matcher = string | RegExp;
type Matchers = Matcher | Matcher[];

export interface Condition {
  /** Destinatario real del sobre SMTP (RCPT TO) */
  to?: Matchers;
  /** Remitente (From de cabecera y MAIL FROM del sobre) */
  from?: Matchers;
  subject?: Matchers;
  body?: Matchers;
  /** Asunto O cuerpo */
  text?: Matchers;
  header?: { name: string; match: Matchers };
  sizeOver?: number;
  /** true si SPF y DKIM fallan y el DMARC del remitente es reject/quarantine (o falla) */
  authFailed?: boolean;
  /** Remitente en ALLOWLIST */
  trusted?: boolean;
  all?: Condition[];
  any?: Condition[];
  not?: Condition;
  custom?: (ctx: FilterContext) => boolean;
}

export type Action =
  | { action: 'guardar' }
  | { action: 'etiquetar'; label: string }
  | { action: 'categorizar'; category: Category }
  | { action: 'archivar' }
  | { action: 'leido' }
  | { action: 'sospechoso' }
  | { action: 'rechazar'; reason?: string }
  | { action: 'reenviar'; to: string };

export interface Rule {
  name: string;
  when: Condition;
  then: Action | Action[];
  stop?: boolean;
}

export interface FilterContext {
  envelopeFrom: string;
  envelopeTo: string;
  fromAddr: string;
  subject: string;
  /** undefined en la fase previa al parseo */
  body?: string;
  sizeBytes: number;
  auth: AuthResults;
  header: (name: string) => string | undefined;
}

export interface FilterResult {
  label: string;
  category: Category;
  archived: boolean;
  read: boolean;
  suspicious: boolean;
  reject?: string;
  forwardTo: string[];
  applied: string[];
}

function toList(m: Matchers | undefined): Matcher[] {
  return m === undefined ? [] : Array.isArray(m) ? m : [m];
}

function matchAddress(addr: string, m: Matcher): boolean {
  if (!addr) return false;
  if (m instanceof RegExp) return m.test(addr);
  const pat = m.toLowerCase();
  const a = stripPlus(addr.toLowerCase());
  if (pat.startsWith('@')) {
    const d = domainOf(a);
    const want = pat.slice(1);
    return d === want || d.endsWith('.' + want);
  }
  if (pat.includes('*')) {
    const re = new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
    return re.test(a);
  }
  return a === stripPlus(pat);
}

function matchText(text: string | undefined, m: Matcher): boolean {
  if (!text) return false;
  return m instanceof RegExp ? m.test(text) : text.toLowerCase().includes(m.toLowerCase());
}

export function isTrusted(ctx: FilterContext): boolean {
  return ALLOWLIST.some((m) => matchAddress(ctx.fromAddr, m) || matchAddress(ctx.envelopeFrom, m));
}

export function authFailed(a: AuthResults): boolean {
  const spfBad = a.spf !== 'pass';
  const dkimBad = a.dkim !== 'pass';
  const strictPolicy = a.dmarcPolicy === 'reject' || a.dmarcPolicy === 'quarantine';
  return spfBad && dkimBad && (a.dmarc === 'fail' || strictPolicy);
}

/** ¿La condición necesita el cuerpo parseado? */
function needsBody(c: Condition): boolean {
  return !!(
    c.body || c.text || c.custom ||
    c.all?.some(needsBody) || c.any?.some(needsBody) || (c.not && needsBody(c.not))
  );
}

function evalCondition(c: Condition, ctx: FilterContext, trusted: boolean): boolean {
  if (c.to !== undefined && !toList(c.to).some((m) => matchAddress(ctx.envelopeTo, m))) return false;
  if (c.from !== undefined) {
    const list = toList(c.from);
    if (!list.length) return false; // lista vacía nunca coincide
    if (!list.some((m) => matchAddress(ctx.fromAddr, m) || matchAddress(ctx.envelopeFrom, m))) return false;
  }
  if (c.subject !== undefined && !toList(c.subject).some((m) => matchText(ctx.subject, m))) return false;
  if (c.body !== undefined && !toList(c.body).some((m) => matchText(ctx.body, m))) return false;
  if (c.text !== undefined && !toList(c.text).some((m) => matchText(ctx.subject, m) || matchText(ctx.body, m))) return false;
  if (c.header && !toList(c.header.match).some((m) => matchText(ctx.header(c.header!.name), m))) return false;
  if (c.sizeOver !== undefined && !(ctx.sizeBytes > c.sizeOver)) return false;
  if (c.authFailed !== undefined && authFailed(ctx.auth) !== c.authFailed) return false;
  if (c.trusted !== undefined && trusted !== c.trusted) return false;
  if (c.all && !c.all.every((x) => evalCondition(x, ctx, trusted))) return false;
  if (c.any && !c.any.some((x) => evalCondition(x, ctx, trusted))) return false;
  if (c.not && evalCondition(c.not, ctx, trusted)) return false;
  if (c.custom && !c.custom(ctx)) return false;
  return true;
}

/**
 * Fase previa (sin parsear el MIME, para ahorrar CPU): solo evalúa reglas de
 * rechazo que no necesitan el cuerpo. Devuelve el motivo si hay que rechazar.
 */
export function preFilter(ctx: FilterContext, rules: Rule[] = RULES): string | undefined {
  const trusted = isTrusted(ctx);
  for (const rule of rules) {
    const actions = Array.isArray(rule.then) ? rule.then : [rule.then];
    const rejects = actions.find((a) => a.action === 'rechazar') as { reason?: string } | undefined;
    if (!rejects || needsBody(rule.when)) continue;
    if (evalCondition(rule.when, ctx, trusted)) return rejects.reason || `Rechazado por la regla "${rule.name}"`;
  }
  return undefined;
}

/** Evaluación completa con el correo ya parseado. */
export function applyFilters(ctx: FilterContext, rules: Rule[] = RULES, defaultLabel = 'inbox'): FilterResult {
  const trusted = isTrusted(ctx);
  let categorized = false;
  const res: FilterResult = { label: defaultLabel, category: 'otros', archived: false, read: false, suspicious: false, forwardTo: [], applied: [] };
  for (const rule of rules) {
    if (!evalCondition(rule.when, ctx, trusted)) continue;
    res.applied.push(rule.name);
    for (const a of Array.isArray(rule.then) ? rule.then : [rule.then]) {
      switch (a.action) {
        case 'etiquetar': res.label = a.label; break;
        case 'categorizar': if (!categorized) { res.category = a.category; categorized = true; } break;
        case 'archivar': res.archived = true; break;
        case 'leido': res.read = true; break;
        case 'sospechoso': res.suspicious = true; break;
        case 'reenviar': res.forwardTo.push(a.to); break;
        case 'rechazar': res.reject = a.reason || `Rechazado por la regla "${rule.name}"`; return res;
        case 'guardar': break;
      }
    }
    if (rule.stop) break;
  }
  return res;
}
