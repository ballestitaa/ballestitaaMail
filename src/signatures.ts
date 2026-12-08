/**
 * =====================================================================
 *  FIRMAS · edita o añade firmas aquí
 * =====================================================================
 * Cada firma tiene versión HTML (la que se ve en Gmail/Outlook) y versión
 * de texto plano. {{email}} se sustituye por la dirección desde la que envías.
 *
 * El HTML de correo tiene que ser "a la antigua": tablas y estilos inline.
 * Las fuentes web no cargan en la mayoría de clientes, por eso se usa
 * Helvetica/Arial (la misma pila de reserva que usa el portfolio).
 */

export interface Signature {
  id: string;
  name: string; // nombre en el menú
  text: string;
  html: string;
}

const WEB = 'https://ballestitaa.dev';
const GH = 'https://github.com/ballestitaa';
const LI = 'https://www.linkedin.com/in/santiago-ballesta-carmona/';
const FONT = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif";
const ACCENT = '#5b8def'; // azul del portfolio (#8fb4ff) oscurecido para que se lea sobre fondo blanco

export const SIGNATURES: Signature[] = [
  {
    id: 'minimal',
    name: 'Minimal',
    text: `Santiago Ballesta\nDesarrollador fullstack · Alicante\nballestitaa.dev`,
    html: `<table cellpadding="0" cellspacing="0" border="0" style="${FONT};font-size:14px;line-height:1.45;color:#111">
<tr><td style="font-weight:600;font-size:15px">Santiago Ballesta</td></tr>
<tr><td style="color:#666">Desarrollador fullstack · Alicante</td></tr>
<tr><td><a href="${WEB}" style="color:${ACCENT};text-decoration:none">ballestitaa.dev</a></td></tr>
</table>`,
  },
  {
    id: 'linea',
    name: 'Línea azul',
    text: `Santiago Ballesta\nDesarrollador fullstack\n{{email}} · ballestitaa.dev\nGitHub: ${GH}\nLinkedIn: ${LI}`,
    html: `<table cellpadding="0" cellspacing="0" border="0" style="${FONT};font-size:14px;line-height:1.5;color:#111">
<tr><td style="border-left:3px solid ${ACCENT};padding:2px 0 2px 14px">
<div style="font-weight:700;font-size:16px;letter-spacing:-.2px">Santiago Ballesta</div>
<div style="color:#666">Desarrollador fullstack</div>
<div style="margin-top:6px"><a href="mailto:{{email}}" style="color:#111;text-decoration:none">{{email}}</a> · <a href="${WEB}" style="color:${ACCENT};text-decoration:none">ballestitaa.dev</a></div>
<div style="margin-top:2px;font-size:13px"><a href="${GH}" style="color:#666;text-decoration:none">GitHub</a> &nbsp;·&nbsp; <a href="${LI}" style="color:#666;text-decoration:none">LinkedIn</a></div>
</td></tr></table>`,
  },
  {
    id: 'tarjeta',
    name: 'Tarjeta con monograma',
    text: `— SB —\nSantiago Ballesta · Desarrollador fullstack en Alicante\n{{email}} · ballestitaa.dev`,
    html: `<table cellpadding="0" cellspacing="0" border="0" style="${FONT};font-size:14px;line-height:1.45;color:#111">
<tr>
<td style="padding-right:14px;vertical-align:middle"><div style="width:48px;height:48px;border-radius:24px;background:#000;color:#f5f5f2;font-weight:800;font-size:17px;line-height:48px;text-align:center;letter-spacing:-.5px">SB</div></td>
<td style="border-left:1px solid #e2e2dc;padding-left:14px;vertical-align:middle">
<div style="font-weight:700;font-size:16px">Santiago Ballesta</div>
<div style="color:#666">Desarrollador fullstack en Alicante</div>
<div style="margin-top:4px;font-size:13px"><a href="${WEB}" style="color:${ACCENT};text-decoration:none">ballestitaa.dev</a> &nbsp;·&nbsp; <a href="${GH}" style="color:#666;text-decoration:none">GitHub</a> &nbsp;·&nbsp; <a href="${LI}" style="color:#666;text-decoration:none">LinkedIn</a></div>
</td></tr></table>`,
  },
  {
    id: 'oscura',
    name: 'Portfolio oscuro',
    text: `Santiago Ballesta\nDel sistema al píxel.\nballestitaa.dev`,
    html: `<table cellpadding="0" cellspacing="0" border="0" style="${FONT};background:#000;border-radius:14px">
<tr><td style="padding:16px 20px">
<div style="color:#f5f5f2;font-weight:800;font-size:20px;letter-spacing:-.6px;line-height:1">Santiago Ballesta</div>
<div style="color:#5c5c5c;font-weight:700;font-size:20px;letter-spacing:-.6px;line-height:1.1">Del sistema al píxel.</div>
<div style="margin-top:12px;font-size:13px"><a href="${WEB}" style="color:#8fb4ff;text-decoration:none">ballestitaa.dev</a> <span style="color:#5c5c5c">·</span> <a href="${GH}" style="color:#9a9a96;text-decoration:none">GitHub</a> <span style="color:#5c5c5c">·</span> <a href="${LI}" style="color:#9a9a96;text-decoration:none">LinkedIn</a></div>
</td></tr></table>`,
  },
  {
    id: 'formal',
    name: 'Formal',
    text: `Un saludo,\n\nSantiago Ballesta Carmona\nDesarrollador fullstack\n{{email}}\nhttps://ballestitaa.dev`,
    html: `<table cellpadding="0" cellspacing="0" border="0" style="${FONT};font-size:14px;line-height:1.5;color:#111">
<tr><td style="padding-bottom:10px;color:#444">Un saludo,</td></tr>
<tr><td style="font-weight:600">Santiago Ballesta Carmona</td></tr>
<tr><td style="color:#666">Desarrollador fullstack</td></tr>
<tr><td style="padding-top:8px;border-top:1px solid #e2e2dc;font-size:13px"><a href="mailto:{{email}}" style="color:#111;text-decoration:none">{{email}}</a> &nbsp;|&nbsp; <a href="${WEB}" style="color:${ACCENT};text-decoration:none">ballestitaa.dev</a></td></tr>
</table>`,
  },
];

export function getSignature(id: string | undefined, email: string): { text: string; html: string } | null {
  const s = SIGNATURES.find((x) => x.id === id);
  if (!s) return null;
  return { text: s.text.replaceAll('{{email}}', email), html: s.html.replaceAll('{{email}}', email) };
}
