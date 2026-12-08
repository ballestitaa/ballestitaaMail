# ballestitaaMail · buzón propio para ballestitaa.dev

Buzón de correo DIY, 100 % en planes gratuitos:

```
Remitente ──SMTP──▶ Cloudflare Email Routing ──▶ Worker email()  ──▶ filtros (src/filters.ts)
                                                     │                    │
                                                     │          rechazar 5xx │ guardar
                                                     ▼                    ▼
                                                 R2 (adjuntos >100 KB)   D1 (correos)
                                                                          ▲
Navegador ──HTTPS──▶ Worker fetch() ──▶ login ──▶ API JSON + frontend ────┘
                                         │
                                         └──▶ POST /api/send ──▶ Resend API ──▶ destinatario
```

- **Recibir**: Cloudflare Email Routing (catch-all) → Email Worker → D1 (+ R2 para adjuntos grandes).
- **Leer / responder**: frontend propio servido por el mismo Worker, con la identidad visual de ballestitaa.dev, protegido con contraseña.
- **Enviar**: Resend (`fetch` a `https://api.resend.com/emails`), por defecto como `santi@ballestitaa.dev` (la dirección que publica el portfolio) o desde `contacto@` / `github@`.

### Direcciones

| Dirección | Dónde aparece | En el buzón |
|---|---|---|
| `santi@ballestitaa.dev` | ballestitaa.dev → Contacto (web en Vercel, ES y EN) | Dirección **principal**: remitente por defecto, llega a Entrada |
| `contacto@ballestitaa.dev` | (la pediste para contactos profesionales) | Etiqueta `contacto`, categoría trabajo |
| `github@ballestitaa.dev` | (para notificaciones de GitHub) | Etiqueta `github` |
| `dmarc@ballestitaa.dev` | registro DMARC (`rua=`) | Etiqueta `dmarc`, archivado |
| `hola@ballestitaa.dev` | solo en el repo antiguo `ballestitaa.github.io` (no en la web publicada) | Entra por el catch-all a Entrada |
| `santi@ballesta.com.es` | ballestitaa.dev → Contacto | **Otro dominio**: este buzón no lo recibe (necesitaría `ballesta.com.es` en Cloudflare) |
| cualquier otra `@ballestitaa.dev` | — | Catch-all → Entrada (y en "Otras") |

- Nada se mezcla con tu Gmail: es una bandeja separada.

#### Dividir y gestionar direcciones

En la barra lateral, bajo **Direcciones**, cada dirección tiene su propia vista: lo que llega a ella (también con `+etiqueta`, p. ej. `santi+web@`) y lo que envías desde ella. **Otras** agrupa lo que llega a direcciones que no están en la lista. En el móvil están en el mismo desplegable que las carpetas.

El icono ⚙ (en el móvil, "Gestionar direcciones…" en el desplegable) abre el menú para:
- **Añadir** una dirección: escribe solo la parte de antes de la `@`.
- **Editar** el nombre que verán al recibir tus correos, la **etiqueta** que se pone a lo que llega, si se puede **enviar desde ella** (aparece en "De" al redactar) y cuál es la **de por defecto**. Los cambios se guardan solos.
- **Quitar** una dirección de la lista: los correos ya recibidos no se borran, y lo que siga llegando irá a "Otras".

No hace falta tocar DNS para nada de esto: Email Routing ya manda todo el dominio al Worker (catch-all) y Resend permite enviar desde cualquier dirección del dominio verificado. Se guarda en la tabla `addresses` de D1 (migración `0003_direcciones.sql`), que viene con `santi@` (por defecto), `contacto@`, `github@` y `dmarc@` (solo recibir).

### Perfiles

Varias personas pueden usar el buzón con la misma contraseña, cada una con su perfil (como en Google o Netflix). Al entrar sale **¿Quién eres?**; luego se cambia desde la foto de arriba a la derecha.

Cada perfil tiene:
- **Foto** (se recorta y reduce a 160×160 en el navegador) o, si no hay, su inicial sobre un **color**.
- **Nombre al enviar**: lo que ven los destinatarios. Manda sobre el nombre de la dirección.
- **Remitente por defecto** al redactar.
- **Direcciones que ve**: si marcas alguna, ese perfil solo ve lo que llega a ellas (y lo que se envía desde ellas), con sus propios contadores. Sin ninguna marcada, ve todo.
- **Firma** propia en texto (`{{email}}` pone la dirección desde la que envías). Aparece en el redactor como "Firma de …" y se elige sola.

En "Enviados" se ve qué perfil mandó cada correo. Los perfiles se gestionan en **Gestionar perfiles** (menú de la foto) y se guardan en la tabla `profiles` (migración `0004_perfiles.sql`, que crea el perfil "Santiago"). Ojo: no es control de acceso, cualquiera con la contraseña puede entrar en cualquier perfil.

## Guía rápida: de cero a funcionando

Lo que se monta, todo en planes gratuitos y sin Google Workspace ni planes de pago de Cloudflare:
1. **Cloudflare Email Routing + Email Worker** para recibir.
2. **D1** para guardar los correos (y **R2** para los adjuntos de más de 100 KB).
3. **Frontend propio** en el mismo Worker, con contraseña, para leer y responder.
4. **Resend** para enviar como `@ballestitaa.dev`.

Orden recomendado. Cada paso está detallado más abajo.

| # | Qué | Dónde | Sección |
|---|---|---|---|
| 1 | `npm install`, `wrangler login`, crear D1 y migraciones locales | terminal | [Paso 1](#paso-1--proyecto-y-base-de-datos-en-local) |
| 2 | Probar la recepción y los filtros en local con `test/send-local.mjs` | terminal | [Paso 2](#paso-2--recepción-email-worker--filtros) |
| 3 | Probar el buzón en <http://localhost:8787> | navegador | [Paso 3](#paso-3--api-y-frontend) |
| 4 | Crear la cuenta de Resend, añadir el dominio y la API key | resend.com | [Paso 4](#paso-4--envío-con-resend) |
| 5 | Crear D1/R2 remotos, migraciones, secretos y `npm run deploy` | terminal | [Despliegue](#despliegue-a-cloudflare) |
| 6 | DNS fase A (Resend) y fase B (SPF/DMARC) | Cloudflare → DNS | [Registros DNS](#registros-dns-aplícalos-tú-en-este-orden) |
| 7 | Email Routing: catch-all → Worker `buzon` | Cloudflare → Email | [Plan de migración](#plan-de-migración) |
| 8 | DNS fase C: cambiar el MX de deomail a Cloudflare | Cloudflare → DNS | [Plan de migración](#plan-de-migración) |
| 9 | Si algo falla: volver a deomail | Cloudflare | [Rollback](#rollback-a-deomail) |

Secretos que necesitas (nunca en el repo; en local en `.dev.vars`, copiado de `.dev.vars.example`; en producción con `wrangler secret put`): `APP_PASSWORD`, `SESSION_SECRET`, `RESEND_API_KEY`.

---

## Archivos

| Archivo | Qué hace |
|---|---|
| `wrangler.toml` | Worker, bindings D1 (`DB`), R2 (`ATTACHMENTS`), assets (`public/`), variables |
| `src/index.ts` | Punto de entrada: `email()` y `fetch()` (router, login, cabeceras de seguridad) |
| `src/receive.ts` | Recepción: filtros previos, parseo MIME (`postal-mime`), guardado en D1/R2, reenvíos |
| `src/filters.ts` | **Reglas editables**: listas de bloqueo/permitidos, etiquetas, archivado, sospechosos, rechazos |
| `src/api.ts` | API REST (`/api/emails`, `/api/attachments`, `/api/stats`…) |
| `src/resend.ts` | Cliente de Resend + `POST /api/send` (hilos, firmas, cuotas, copia en Enviados) |
| `src/signatures.ts` | **Firmas** de correo (5 estilos), editables |
| `src/auth.ts` | Login por contraseña, cookie firmada HMAC, rate limit, CSRF |
| `src/util.ts`, `src/env.ts` | Utilidades y tipos |
| `schema.sql` | Schema completo de D1 (referencia) |
| `migrations/0001_init.sql`, `0002_categorias.sql`, `0003_direcciones.sql` | Migraciones (las aplica `wrangler d1 migrations apply`) |
| `src/addresses.ts` | Direcciones gestionables (vista por dirección, remitentes, etiqueta por dirección) |
| `docs/categorias-con-ia.md` | Investigación: asignar categorías con Workers AI (no implementado) |
| `public/` | Frontend: `index.html`, `app.js`, `app.css`, `login.html`, `login.js` |
| `test/send-local.mjs` | Envía 6 correos de prueba al Worker en local |
| `.dev.vars.example` | Plantilla de secretos para desarrollo (sin valores reales) |

### Base de datos (D1)

- `emails.category`: trabajo, clase, verificaciones, compras, facturas u otros (migración `0002_categorias.sql`).
- `emails`: las columnas pedidas (`id, message_id, from_addr, to_addr, subject, date, body_text, body_html, snippet, is_read, is_archived, label, spf, dkim, dmarc, size_bytes, has_attachments`) más algunas necesarias para que el buzón funcione bien:
  - `received_at` (orden fiable; la cabecera `Date` la pone el remitente y puede mentir)
  - `direction` (`in`/`out`, para la carpeta Enviados), `is_deleted` (papelera), `is_suspicious`
  - `in_reply_to`, `references_hdr` (para responder en el mismo hilo)
  - `envelope_from`, `envelope_to`, `from_name`, `cc_addr`, `reply_to_addr`, `body_r2_key`, `filter_log`, `resend_id`
- `attachments`: `id, email_id → emails, filename, content_type, size_bytes, r2_key` + `content` (BLOB para adjuntos ≤ 100 KB, así no gastas R2 en cosas pequeñas) + `content_id` (imágenes inline `cid:`).
- `send_log`: un registro por envío, para no pasar los límites de Resend.
- `auth_failures`: intentos de login fallidos (rate limit).
- Índices en `from_addr`, `to_addr`, `date`, `label`, `received_at` y uno compuesto para las carpetas.

---

## Requisitos

- Node 20+ y una cuenta de Cloudflare con `ballestitaa.dev` (ya la tienes).
- Cuenta gratuita en [Resend](https://resend.com).
- `npm install` instala Wrangler, TypeScript y `postal-mime` (el parser MIME que recomienda Cloudflare).

> **R2:** el plan gratis incluye 10 GB, pero Cloudflare puede pedirte añadir un método de pago para activar R2 aunque no te cobre nada. Si no quieres, borra el bloque `[[r2_buckets]]` de `wrangler.toml`: el Worker funciona igual, guarda en D1 los adjuntos de hasta ~1,5 MB y de los más grandes solo los metadatos (nombre y tamaño).

---

## Paso 1 · Proyecto y base de datos (en local)

```bash
npm install
cp .dev.vars.example .dev.vars        # y pon tus valores locales
npx wrangler login                    # abre el navegador
npx wrangler d1 create buzon          # copia el database_id que imprime en wrangler.toml
npm run db:migrate:local              # crea las tablas en la D1 local
npm run typecheck                     # debe terminar sin errores
```

**Qué probar**
- `npm run typecheck` sin errores.
- `npx wrangler d1 execute buzon --local --command "SELECT name FROM sqlite_master WHERE type='table'"` muestra `emails`, `attachments`, `send_log`, `auth_failures`.

## Paso 2 · Recepción (Email Worker + filtros)

`email()` hace, en este orden:
1. **Filtro previo sin parsear** (ahorra CPU): tamaño > 25 MiB y lista de bloqueo → `setReject()` (SMTP 5xx).
2. Lee el MIME una sola vez y lo parsea con `postal-mime` (texto, HTML, adjuntos).
3. Lee SPF/DKIM/DMARC de la **primera** cabecera `Authentication-Results` (la que añade Cloudflare; las de abajo podría haberlas escrito el remitente).
4. Aplica todas las reglas de `src/filters.ts`.
5. Guarda en D1 en una sola transacción (`batch`); adjuntos > 100 KB a R2 con solo la referencia en D1.
6. Si falla D1, borra lo subido a R2 y deja que el error se propague → Cloudflare devuelve un error **temporal** y el remitente reintenta (no se pierde el correo).

### Editar filtros

Todo está en `src/filters.ts`, arriba del todo:

```ts
export const BLOCKLIST = ['@spam-ejemplo.com', 'pesado@ejemplo.com'];
export const ALLOWLIST = ['@github.com', '@resend.com', '@cloudflare.com'];

export const RULES: Rule[] = [
  { name: 'urgente', when: { subject: /urgente/i }, then: { action: 'etiquetar', label: 'urgente' } },
  { name: 'facturas', when: { subject: [/factura/i, /invoice/i] }, then: { action: 'etiquetar', label: 'facturas' } },
  { name: 'copia', when: { from: '@cliente.com' }, then: [{ action: 'etiquetar', label: 'clientes' }, { action: 'reenviar', to: 'x@verificada.com' }] },
  // acciones: guardar | etiquetar | archivar | leido | sospechoso | rechazar | reenviar
];
```

La etiqueta inicial de cada correo es la de su dirección de destino (menú "Gestionar direcciones"); las reglas pueden cambiarla. Reglas incluidas: tamaño máximo, lista de bloqueo, `dmarc@` (archivado y leído), newsletters (`List-Unsubscribe`), categorías (ver abajo), spam claro (rechazo, solo con palabras muy obvias) y autenticación fallida (SPF y DKIM fallan + DMARC falla o el dominio pide `p=reject/quarantine`) → **sospechoso, nunca se borra**. Todo lo demás → `inbox` (catch-all).

### Categorías

Además de la etiqueta (a qué dirección llegó, que se ve en las carpetas de la izquierda), cada correo tiene una **categoría**: `trabajo`, `clase`, `verificaciones`, `compras`, `facturas` u `otros`. Encima de la lista hay unos botones para filtrar por categoría, con el número de correos sin leer. Al abrir un correo puedes cambiarle la categoría con el desplegable "Categoría".

Las asignan las reglas `cat: …` de `src/filters.ts`, con la acción `{ action: 'categorizar', category: 'compras' }`. Gana la **primera** que coincide, en este orden:

| Orden | Categoría | Se asigna si… |
|---|---|---|
| 1 | facturas | el asunto contiene factura, invoice, receipt, recibo, pago recibido… |
| 2 | clase | el remitente es `.edu`, `gva.es`, Classroom o Moodle, o el asunto contiene clase, tarea, examen, práctica, DAM, Aules, FCT… |
| 3 | compras | el asunto contiene pedido, order, envío, shipped, entrega, tracking…, o el remitente es Amazon, AliExpress, Shein, Zalando, PcComponentes, Wallapop, Vinted, eBay o Temu |
| 4 | verificaciones | el asunto contiene código, code, verifica, confirm, contraseña, inicio de sesión, 2FA, alerta de seguridad… |
| 5 | trabajo | el correo llega a `contacto@`, o el asunto contiene oferta, entrevista, propuesta, presupuesto, proyecto, freelance… |
| — | otros | todo lo demás |

Para añadir una tienda, un dominio de tu centro de estudios o una palabra, edita la lista de esa regla y ejecuta `npm run deploy`.

¿Y con IA? Mira [docs/categorias-con-ia.md](docs/categorias-con-ia.md): se puede hacer gratis con Workers AI, pero todavía no está implementado.

**Qué probar (local)**

```bash
npm run dev                     # terminal 1
node test/send-local.mjs        # terminal 2
```

Salida esperada:

```
200  contacto (texto plano)                     esperado: etiqueta contacto, categoría trabajo
200  github (HTML + adjunto 200 KB -> R2)       esperado: etiqueta github, categoría verificaciones, adjunto en R2
200  catch-all + factura                        esperado: inbox, categoría facturas
200  suplantación (SPF+DKIM fallan, p=reject)   esperado: SOSPECHOSO, categoría verificaciones
200  santi@ (dirección de la web)               esperado: inbox, categoría trabajo (asunto "oferta")
200  compra (Amazon)                            esperado: categoría compras
200  código de verificación                     esperado: categoría verificaciones
200  clase (instituto)                          esperado: categoría clase
400  spam claro                                 esperado: RECHAZADO (550)
200  informe DMARC                              esperado: etiqueta dmarc, archivado y leído
```

(En local el rechazo aparece como 400; en producción Cloudflare responde 5xx al servidor remitente.)

Comprueba lo guardado:

```bash
npx wrangler d1 execute buzon --local --command "SELECT subject, label, category, is_archived, is_suspicious, spf, dkim, dmarc, filter_log FROM emails"
```

También puedes mandar un `.eml` real: `curl -X POST 'http://localhost:8787/cdn-cgi/handler/email?from=a@b.com&to=contacto@ballestitaa.dev' --data-binary @mensaje.eml`

## Paso 3 · API y frontend

Con `npm run dev` abierto, ve a <http://localhost:8787> → te redirige a `/login` → contraseña de `APP_PASSWORD`.

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/login` / `/api/logout` | `{password}` → cookie `HttpOnly; Secure; SameSite=Strict` firmada (7 días) |
| GET | `/api/emails` | `?folder=inbox\|archived\|sent\|trash\|suspicious\|all&label=&category=&from=&q=&unread=1\|0&limit=&cursor=` |
| GET | `/api/emails/:id` | detalle + lista de adjuntos |
| POST | `/api/emails/:id/read` | `{read: true\|false}` |
| POST | `/api/emails/:id/archive` | `{archived: true\|false}` |
| POST | `/api/emails/:id/delete` | 1ª vez → papelera; desde la papelera → borrado definitivo (también en R2) |
| POST | `/api/emails/:id/category` | `{category: 'trabajo'\|'clase'\|'verificaciones'\|'compras'\|'facturas'\|'otros'}` |
| POST | `/api/emails/:id/restore` · `/label` · `/suspicious` | restaurar, cambiar etiqueta, quitar aviso |
| GET | `/api/attachments/:id` | descarga (desde D1 o R2) |
| GET | `/api/stats` · `/api/config` | contadores, cuota de envíos, remitentes permitidos |
| GET | `/api/emails?folder=address&address=santi@ballestitaa.dev` | vista por dirección (`address=*` → "Otras") |
| GET/POST | `/api/addresses` | listar con contadores / crear o editar `{local\|address, display_name, label, can_send, is_default}` |
| POST | `/api/addresses/delete` | `{address}` quita de la lista (no borra correos) |
| POST | `/api/send` | enviar con Resend (paso 4) |

Seguridad: sin sesión, cualquier ruta redirige a `/login` y la API devuelve 401 (`run_worker_first = true` hace que hasta el HTML estático pase por el Worker). Contraseña comparada en tiempo constante, máx. 8 intentos fallidos por IP cada 15 min, comprobación de `Origin` en peticiones POST, CSP estricta, el HTML de los correos se pinta en un `iframe` sandbox **sin scripts** y con las **imágenes remotas bloqueadas** (anti-rastreo) hasta que pulses "Mostrar". Si cambias `APP_PASSWORD`, se cierran todas las sesiones.

Diseño: un cliente de correo de tres columnas (carpetas · lista · lectura) con la identidad del portfolio: sus variables (`--bg:#000`, `--fg:#f5f5f2`, `--accent:#8fb4ff`…), Bricolage Grotesque + Instrument Sans y botones píldora. En pantallas medianas las carpetas pasan a un desplegable; en el móvil ves la lista a pantalla completa, un botón flotante para redactar y, al abrir un correo, una barra con volver, responder, archivar y borrar. El portfolio solo tiene modo oscuro; el icono de luna cambia a un modo claro con la misma paleta (se recuerda en el navegador). Los detalles técnicos (SPF/DKIM/DMARC, filtros aplicados) quedan plegados en "Detalles".

Atajos: `c` redactar · `/` buscar · `j`/`k` siguiente/anterior · `r` responder · `e` archivar · `#` borrar · `Esc` cerrar · `Ctrl/⌘+Enter` enviar.

**Qué probar**
- Sin login: `/` redirige a `/login`; `curl localhost:8787/api/emails` → 401.
- Contraseña mala → "Contraseña incorrecta"; 9 intentos seguidos → 429.
- Carpetas Entrada / Contacto / GitHub / Archivados / Sospechosos / Enviados / Papelera, buscador, botón "No leídos", "Cargar más".
- Abrir el correo de GitHub: ves el HTML, el aviso de imágenes bloqueadas y el adjunto `informe.bin` descargable.
- Abrir el sospechoso: aviso amarillo de posible suplantación (los resultados SPF/DKIM/DMARC están en "Detalles").
- Archivar, marcar no leído, borrar (→ papelera), restaurar, borrar para siempre.
- En el móvil (o DevTools a 390 px): lista a pantalla completa, botón flotante de redactar y flecha de volver al abrir un correo.

## Paso 4 · Envío con Resend

1. En Resend → **Domains → Add domain** → `ballestitaa.dev` (elige la región, p. ej. `eu-west-1`).
2. Resend te mostrará 3 registros (ver tabla DNS, fase A). Añádelos en Cloudflare **tú** y pulsa *Verify*.
3. Resend → **API Keys → Create** con permiso *Sending access* y solo para `ballestitaa.dev`.
4. En local: pon la key en `.dev.vars` (`RESEND_API_KEY=re_...`). En producción: `npx wrangler secret put RESEND_API_KEY`.

`POST /api/send` (lo usa el botón Redactar/Responder):

```json
{ "from": "santi@ballestitaa.dev", "to": "alguien@ejemplo.com", "cc": "", "subject": "Hola",
  "text": "Cuerpo", "signature": "tarjeta", "reply_to_id": "<id del correo al que respondes>", "idempotency_key": "uuid",
  "attachments": [{ "filename": "a.pdf", "content_type": "application/pdf", "content": "<base64>" }] }
```

- Solo deja enviar desde las direcciones marcadas con "Enviar desde aquí" en el menú de direcciones, con el nombre configurado para cada una.
- Si es respuesta: añade `In-Reply-To` y `References` del original (se agrupa en el mismo hilo en Gmail/Outlook) y `Reply-To` = tu dirección, así la respuesta vuelve a tu buzón.
- Cuenta los envíos en `send_log` y se niega a pasar de 100/día y 3.000/mes (configurable en `wrangler.toml`).
- `Idempotency-Key`: si pulsas Enviar dos veces, Resend no lo manda dos veces.
- Guarda una copia en **Enviados**.

### Firmas

En la ventana de redactar, junto a "Enviar", hay un desplegable **Firma** con 5 estilos y una vista previa. El navegador recuerda la última firma que elegiste. Al responder o reenviar, la firma se coloca **entre tu texto y el mensaje citado**, como en Gmail.

| Firma | Estilo |
|---|---|
| Minimal | nombre, rol y web en tres líneas |
| Línea azul | barra lateral con el azul del portfolio, email, web, GitHub y LinkedIn |
| Tarjeta con monograma | círculo negro "SB" + datos y enlaces |
| Portfolio oscuro | bloque negro con "Del sistema al píxel." como en la web |
| Formal | "Un saludo," + nombre completo, rol, email y web |

Están en `src/signatures.ts`, en HTML de correo (tablas y estilos inline, para que se vean igual en Gmail y Outlook) y en una versión de texto plano. `{{email}}` se sustituye por la dirección desde la que envías. Para añadir una firma, copia un bloque, cambia `id` y `name`, y ejecuta `npm run deploy`.

**Qué probar**
- Elige cada firma, envíate un correo a Gmail y comprueba cómo se ve (también en el móvil y en modo oscuro de Gmail).
- Envía desde el buzón a tu Gmail. En Gmail → "Mostrar original": `SPF: PASS`, `DKIM: PASS` con `ballestitaa.dev`, `DMARC: PASS`.
- Responde desde Gmail → la respuesta debe llegar al buzón (solo cuando el MX ya apunte a Cloudflare, fase C).
- Intenta enviar desde una dirección no permitida (p. ej. `dmarc@`) → error "No puedes enviar desde…".
- Añade `hola@` en el menú de direcciones, márcala como remitente y comprueba que aparece en "De"; quítala y comprueba que sus correos siguen en Entrada/"Otras".
- Abajo en la barra lateral: "Envíos hoy: 1 de 100".

---

## Despliegue a Cloudflare

Estos comandos crean recursos en tu cuenta. Ejecútalos tú:

```bash
npx wrangler d1 create buzon                 # si no lo hiciste en el paso 1 (pega el id en wrangler.toml)
npx wrangler r2 bucket create buzon-adjuntos # opcional (ver nota de R2)
npm run db:migrate:remote                    # aplica 0001, 0002 y 0003 (y las futuras)
npx wrangler secret put APP_PASSWORD
npx wrangler secret put SESSION_SECRET       # openssl rand -base64 32
npx wrangler secret put RESEND_API_KEY
npm run deploy                               # → https://buzon.<tu-subdominio>.workers.dev
```

Para servirlo en `mail.ballestitaa.dev`, descomenta `routes` en `wrangler.toml` y vuelve a desplegar. Wrangler crea **solo** el registro de `mail.ballestitaa.dev`; `@` y `www` (Vercel) no se tocan. Opcional: añade Cloudflare Access (Zero Trust, gratis hasta 50 usuarios) delante de `mail.ballestitaa.dev` como segunda capa sobre la contraseña.

Logs en vivo: `npx wrangler tail` (cada correo deja una línea `{"evt":"stored",...}` o `{"evt":"reject",...}`).

---

## Registros DNS (aplícalos tú, en este orden)

No toques los registros de Vercel (`@` A/ALIAS/CNAME y `www`). Antes de empezar: **Cloudflare → DNS → Records → Export** y guarda el archivo (es tu copia para el rollback). Apunta la prioridad exacta del MX actual `hi.deomail.com`.

> **La zona `ballestitaa.dev` tiene que estar en la misma cuenta de Cloudflare que el Worker** (Email Routing y los dominios personalizados lo exigen). Si el dominio está en otra cuenta, añade la zona a la cuenta del Worker (*Add a domain*, plan Free), comprueba que se copian todos los registros (A de Vercel, `www`, MX, SPF, DKIM de deomail, DMARC, verificación de Google), pon los registros de Vercel en **DNS only** (nube gris), confirma que DNSSEC está apagado en el registrador y cambia allí los nameservers (en Sav.com: pestaña *Overview*, no *Hosts*).

### Fase A · Envío con Resend (se puede hacer ya, no afecta a la recepción)

| Tipo | Nombre | Contenido | Prioridad | Proxy |
|---|---|---|---|---|
| CNAME | `send` | `send.forge.rmta.net` | — | DNS only |
| CNAME | `rsend` | `rsend-euw1.forge.rmta.net` | — | DNS only |
| TXT | `resend._domainkey` | `p=MIGfMA0…` (clave DKIM que te dé Resend) | — | DNS only |

> Resend cambió su formato: ya no pide el MX/TXT de `amazonses.com` en `send`. Copia siempre los registros exactos que muestre **Resend → Domains** (pestaña *Manual setup*; no uses *Auto configure* si la zona está en otra cuenta de Cloudflare). Deja **Enable receiving** apagado en Resend: la recepción la hace Email Routing. Los CNAME **deben** ir en nube gris o Resend no los verifica.

Estos registros van en `send`, `rsend` y el selector `resend`, así que no chocan con el MX de deomail ni con tu SPF raíz.

### Fase B · Transición (antes del cambio de MX)

| Tipo | Nombre | Contenido |
|---|---|---|
| TXT | `@` (SPF) | `v=spf1 mx include:_spf.mx.cloudflare.net ~all` |
| TXT | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:dmarc@ballestitaa.dev; adkim=r; aspf=r` |

Debe haber **un solo** TXT que empiece por `v=spf1` en `@`: edita el actual, no añadas otro. El DMARC sigue en `quarantine`; Resend firma con DKIM `d=ballestitaa.dev`, así que tus envíos pasan DMARC.

### Fase C · Cambio de MX (cuando el Worker, D1 y el frontend estén probados)

| Tipo | Nombre | Contenido | Prioridad |
|---|---|---|---|
| MX | `@` | `route1.mx.cloudflare.net` | la que asigne Cloudflare |
| MX | `@` | `route2.mx.cloudflare.net` | la que asigne Cloudflare |
| MX | `@` | `route3.mx.cloudflare.net` | la que asigne Cloudflare |
| TXT | `cf2024-1._domainkey` | clave DKIM que muestra Email Routing | — |
| ~~MX~~ | ~~`@`~~ | ~~`hi.deomail.com`~~ → **se borra** | |

**Orden importante:** Cloudflare no deja activar Email Routing mientras exista un MX de otro proveedor (*"Non-Cloudflare MX records exist"*). Por eso primero se prepara todo (Worker, catch-all, pruebas con `wrangler dev`), después **borras el MX de deomail** y, a los segundos, activas Email Routing (*Add records and enable*), que añade los 3 MX y el DKIM por ti. Los remitentes reintentan durante horas, así que ese hueco no pierde correo. Rollback: `MX · @ · hi.deomail.com · prioridad 10`. Las prioridades exactas las verás en **Email → Email Routing → Settings → DNS records**.

### Fase D · Limpieza (1–2 semanas después, si ya no usas deomail para nada)

| Tipo | Nombre | Contenido |
|---|---|---|
| TXT | `@` (SPF) | `v=spf1 include:_spf.mx.cloudflare.net ~all` |

Quita `mx` del SPF solo si ya no envías nada a través de deomail.

---

## Plan de migración

1. **Local (hecho en los pasos 1–4).** Todo funciona con `wrangler dev` y `test/send-local.mjs`.
2. **Desplegar** el Worker (sección *Despliegue*). Entra en `https://buzon.<subdominio>.workers.dev`, haz login y comprueba que carga (vacío).
3. **Fase A (Resend).** Añade los 3 registros, verifica el dominio y envía un correo de prueba a tu Gmail desde el buzón. Comprueba SPF/DKIM/DMARC = PASS. deomail sigue recibiendo todo.
4. **Fase B (SPF/DMARC).** Edita el SPF y el DMARC. Espera 1 h y envía/recibe un correo normal para confirmar que nada se rompió.
5. **Preparar Email Routing.** Cloudflare → `ballestitaa.dev` → **Email → Email Routing**:
   - **Routing rules → Catch-all address → Edit → Action: Send to a Worker → `buzon` → Save** (y actívalo).
   - Si el asistente inicial te ofrece añadir los registros y **borrar el MX de deomail**, ese es el cambio real: hazlo solo en el paso 6.
6. **Fase C (cambio de MX)**, mejor en un momento tranquilo:
   - Pulsa *Add records and enable* (o añade los 3 MX a mano y borra `hi.deomail.com`).
   - Desde Gmail, envía correos a `santi@` (la de la web), `contacto@`, `github@` y `cualquiercosa@ballestitaa.dev`.
   - `npx wrangler tail` debe mostrar `"evt":"stored"` y los correos deben aparecer en el buzón con la etiqueta correcta y SPF/DKIM/DMARC = pass.
   - Responde a uno desde el buzón y comprueba que llega y que la respuesta de vuelta entra en el buzón.
   - Durante unas horas algunos servidores aún pueden entregar en deomail (caché DNS). Revisa deomail un par de días.
7. **Fase D** pasadas 1–2 semanas: limpieza del SPF. Revisa los informes DMARC en la etiqueta `dmarc`.

## Rollback a deomail

Si algo falla después de la fase C:

1. **Email → Email Routing → Settings → Disable Email Routing.** Cloudflare te ofrece eliminar sus MX: acepta.
2. **DNS → Add record**: `MX @ hi.deomail.com` con la prioridad que apuntaste (o importa el export que guardaste).
3. Si borraste `mx` del SPF (fase D), vuelve a `v=spf1 mx ~all` (o déjalo como `v=spf1 mx include:_spf.mx.cloudflare.net ~all`, que también vale).
4. Los registros de Resend (`send`, `resend._domainkey`) y el DMARC pueden quedarse; no interfieren con deomail.
5. Los correos ya recibidos siguen en D1 y se pueden leer en el buzón. El Worker puede seguir desplegado: sin MX apuntando a Cloudflare, simplemente no recibe nada.

El MX tiene TTL Auto (5 min) en Cloudflare, así que el rollback surte efecto en minutos, salvo cachés de otros servidores.

---

## Límites del plan gratis y cómo se respetan

| Servicio | Límite | En este proyecto |
|---|---|---|
| Workers Free | 100.000 req/día, 10 ms CPU | El filtro de tamaño/bloqueo va antes de parsear; el MIME se lee una vez; sin dependencias pesadas en el frontend. Un correo con adjuntos enormes puede rozar el límite de CPU: si pasa, Cloudflare devuelve error temporal y el remitente reintenta. |
| D1 Free | 100.000 escrituras/día, 5M lecturas/día, 500 MB | 1 escritura por correo + 1 por adjunto. Listas paginadas por cursor (no `OFFSET`). La búsqueda usa `LIKE` (recorre la tabla): de sobra hasta decenas de miles de correos. Los adjuntos > 100 KB van a R2 para no llenar los 500 MB. |
| R2 Free | 10 GB, 1M escrituras/mes | Solo adjuntos > 100 KB y HTML > 512 KB. **Tope duro en el código: `R2_MAX_GB = "8"`** (wrangler.toml). Al llegar, no se sube nada más a R2: el correo entra igual y del adjunto se guardan nombre y tamaño. Borrar correos de la papelera libera espacio. |
| Resend Free | 100/día, 3.000/mes, 1 dominio | Contador en `send_log`; el Worker rechaza el envío n.º 101 del día. |
| Email Routing | 25 MiB por mensaje | Regla `tamaño máximo` en `filters.ts`. |

## Problemas frecuentes

- **401 en todo tras desplegar:** faltan los secretos `APP_PASSWORD`/`SESSION_SECRET` (`npx wrangler secret list`).
- **"Resend: The domain is not verified"**: falta verificar la fase A o `from` no es `@ballestitaa.dev`.
- **No llega nada tras la fase C:** revisa que el catch-all apunte al Worker `buzon` y mira `npx wrangler tail`.
- **Un correo legítimo sale como sospechoso:** añade su dominio a `ALLOWLIST` en `src/filters.ts` y `npm run deploy`.
- **Quiero bloquear a alguien:** añádelo a `BLOCKLIST` y despliega.
