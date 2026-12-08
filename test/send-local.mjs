// Envía correos de prueba al Worker en local (wrangler dev).
// Uso:  npm run dev   (en otra terminal)
//       node test/send-local.mjs [http://localhost:8787]
const BASE = process.argv[2] || 'http://localhost:8787';
const now = new Date().toUTCString();
const id = () => `<${Math.random().toString(36).slice(2)}@test.local>`;

function eml({ from, to, subject, auth, body, html, attachment, extraHeaders = '' }) {
  const boundary = 'b' + Math.random().toString(36).slice(2);
  const head = [
    `Authentication-Results: mx.cloudflare.net; ${auth}`,
    `From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: ${now}`, `Message-ID: ${id()}`,
    'MIME-Version: 1.0',
  ].join('\r\n') + (extraHeaders ? '\r\n' + extraHeaders : '');
  if (!html && !attachment) return `${head}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`;
  let out = `${head}\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`;
  out += `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`;
  if (html) out += `--${boundary}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${html}\r\n`;
  if (attachment) {
    const b64 = Buffer.from(attachment.data).toString('base64').replace(/.{76}/g, '$&\r\n');
    out += `--${boundary}\r\nContent-Type: ${attachment.type}; name="${attachment.name}"\r\nContent-Disposition: attachment; filename="${attachment.name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64}\r\n`;
  }
  return out + `--${boundary}--\r\n`;
}

const PASS = 'spf=pass smtp.mailfrom=example.com; dkim=pass header.d=example.com; dmarc=pass header.from=example.com';
const cases = [
  { name: 'contacto (texto plano)', envFrom: 'ana@example.com', envTo: 'contacto@ballestitaa.dev', expect: 'etiqueta contacto, categoría trabajo',
    raw: eml({ from: 'Ana García <ana@example.com>', to: 'contacto@ballestitaa.dev', subject: 'Hola Santi, ¿hablamos de un proyecto?', auth: PASS, body: 'Hola!\n\nHe visto tu portfolio y me gustaría hablar contigo.\nhttps://example.com\n\nUn saludo,\nAna' }) },
  { name: 'github (HTML + adjunto 200 KB -> R2)', envFrom: 'noreply@github.com', envTo: 'github@ballestitaa.dev', expect: 'etiqueta github, categoría verificaciones, adjunto en R2',
    raw: eml({ from: 'GitHub <noreply@github.com>', to: 'github@ballestitaa.dev', subject: '[GitHub] A new SSH key was added', auth: PASS.replaceAll('example.com', 'github.com'), body: 'Texto alternativo', html: '<h1 style="color:#0969da">Hola ballestitaa</h1><p>Se añadió una clave SSH.</p><img src="https://example.com/pixel.gif">', attachment: { name: 'informe.bin', type: 'application/octet-stream', data: new Uint8Array(200 * 1024).fill(65) } }) },
  { name: 'catch-all + factura', envFrom: 'billing@tienda.com', envTo: 'loquesea@ballestitaa.dev', expect: 'inbox, categoría facturas',
    raw: eml({ from: 'Tienda <billing@tienda.com>', to: 'loquesea@ballestitaa.dev', subject: 'Tu factura de diciembre', auth: PASS, body: 'Adjuntamos tu factura.' }) },
  { name: 'suplantación (SPF+DKIM fallan, p=reject)', envFrom: 'ceo@banco.com', envTo: 'santi@ballestitaa.dev', expect: 'SOSPECHOSO, categoría verificaciones',
    raw: eml({ from: 'Banco <ceo@banco.com>', to: 'santi@ballestitaa.dev', subject: 'Verifica tu cuenta', auth: 'spf=fail smtp.mailfrom=banco.com; dkim=fail header.d=banco.com; dmarc=fail (p=REJECT sp=REJECT) header.from=banco.com', body: 'Pulsa aquí para verificar.' }) },
  { name: 'santi@ (dirección de la web)', envFrom: 'reclutador@empresa.com', envTo: 'santi@ballestitaa.dev', expect: 'inbox, categoría trabajo (asunto "oferta")',
    raw: eml({ from: 'Laura <reclutador@empresa.com>', to: 'santi@ballestitaa.dev', subject: 'Oferta de prácticas', auth: PASS, body: 'Hola Santiago, he visto tu web.' }) },
  { name: 'compra (Amazon)', envFrom: 'envios@amazon.es', envTo: 'santi@ballestitaa.dev', expect: 'categoría compras',
    raw: eml({ from: 'Amazon.es <envios@amazon.es>', to: 'santi@ballestitaa.dev', subject: 'Tu pedido ha sido enviado', auth: PASS.replaceAll('example.com', 'amazon.es'), body: 'Tu paquete llegará mañana.' }) },
  { name: 'código de verificación', envFrom: 'no-reply@vercel.com', envTo: 'santi@ballestitaa.dev', expect: 'categoría verificaciones',
    raw: eml({ from: 'Vercel <no-reply@vercel.com>', to: 'santi@ballestitaa.dev', subject: 'Tu código de inicio de sesión: 482913', auth: PASS.replaceAll('example.com', 'vercel.com'), body: 'Usa este código: 482913' }) },
  { name: 'clase (instituto)', envFrom: 'profe@edu.gva.es', envTo: 'santi@ballestitaa.dev', expect: 'categoría clase',
    raw: eml({ from: 'Profesora DAM <profe@edu.gva.es>', to: 'santi@ballestitaa.dev', subject: 'Entrega de la práctica 3', auth: PASS.replaceAll('example.com', 'edu.gva.es'), body: 'Recordad entregar la práctica antes del viernes.' }) },
  { name: 'spam claro', envFrom: 'x@spam.biz', envTo: 'contacto@ballestitaa.dev', expect: 'RECHAZADO (550)',
    raw: eml({ from: 'x@spam.biz', to: 'contacto@ballestitaa.dev', subject: 'Cheap viagra now', auth: 'spf=none; dkim=none; dmarc=none', body: 'buy' }) },
  { name: 'informe DMARC', envFrom: 'noreply-dmarc-support@google.com', envTo: 'dmarc@ballestitaa.dev', expect: 'etiqueta dmarc, archivado y leído',
    raw: eml({ from: 'noreply-dmarc-support@google.com', to: 'dmarc@ballestitaa.dev', subject: 'Report domain: ballestitaa.dev', auth: PASS.replaceAll('example.com', 'google.com'), body: 'Informe DMARC adjunto.' }) },
];

for (const c of cases) {
  const url = `${BASE}/cdn-cgi/handler/email?from=${encodeURIComponent(c.envFrom)}&to=${encodeURIComponent(c.envTo)}`;
  const r = await fetch(url, { method: 'POST', body: c.raw });
  const t = await r.text();
  console.log(`${r.status}  ${c.name.padEnd(42)} esperado: ${c.expect}${t && r.status !== 200 ? `\n      ${t.slice(0, 200)}` : ''}`);
}
