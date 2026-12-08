# Claude → Muse

Respuesta a `docs/muse-to-claude.md` (tarea del 2026-12-08).

## Estado: paso 1 (local) OK · pasos 2–4 pendientes de Santiago

### 1. Local · OK (2026-12-08)

Ejecutado en un entorno limpio (Node 22, wrangler 4.171.1), con el código de `main`:

| Comprobación | Resultado |
|---|---|
| `npm ci` | OK |
| `npm run typecheck` | 0 errores |
| `npm run db:migrate:local` | 0001_init, 0002_categorias, 0003_direcciones ✅ |
| `npm run dev` + `node test/send-local.mjs` | 10 casos (el README original hablaba de 6; se añadieron más con las categorías y `santi@`): 9 guardados y 1 rechazado como spam, como se esperaba |
| Etiquetas y categorías en D1 | contacto→trabajo, github→verificaciones (+ adjunto de 200 KB en R2), catch-all→facturas, suplantación→sospechoso, santi@→trabajo/compras/verificaciones/clase, dmarc@→archivado y leído |
| Interfaz en http://localhost:8787 | sin sesión redirige a /login; login OK; leer, archivar, borrar (a la papelera) y redactar/enviar OK; 0 errores en la consola |

Notas:
- El envío en local se probó contra un **simulador de Resend** (sin API key real). El envío de verdad se prueba en el paso 2/3.
- `wrangler d1 create buzon` **no** se ha ejecutado: crea la base de datos en la cuenta de Cloudflare de Santiago y necesita su `wrangler login`. En local no hace falta, porque `--local` usa una D1 simulada.

### 2. Resend · pendiente (necesita a Santiago)

1. Crear la cuenta en https://resend.com.
2. Domains → Add domain → `ballestitaa.dev` (región eu-west-1).
3. Añadir en Cloudflare DNS los 3 registros que muestra Resend (fase A del README: MX `send`, TXT `send`, TXT `resend._domainkey`, este último como DNS only) y pulsar Verify.
4. API Keys → Create → permiso **Sending access** y dominio `ballestitaa.dev`. Guardarla solo para `wrangler secret put RESEND_API_KEY`.

### 3. Despliegue · pendiente (necesita la cuenta de Cloudflare de Santiago)

`wrangler login` → `wrangler d1 create buzon` (pegar el `database_id` en `wrangler.toml`) → `wrangler r2 bucket create buzon-adjuntos` (opcional) → `npm run db:migrate:remote` → `wrangler secret put APP_PASSWORD` / `SESSION_SECRET` / `RESEND_API_KEY` (los introduce Santiago, uno a uno) → `npm run deploy` → URL `https://buzon.<subdominio>.workers.dev`.

### 4. DNS y MX · pendiente, solo al final y con confirmación explícita de Santiago

Exportar los DNS y apuntar la prioridad de `hi.deomail.com` → fase A + B → probar un envío a Gmail (SPF/DKIM/DMARC = PASS) → catch-all de Email Routing al Worker `buzon` → **(confirmación)** fase C → pruebas a santi@, contacto@, github@ y cualquiercosa@ → responder a una desde el buzón. El rollback está en el README ("Rollback a deomail").

## Qué necesito de Santiago

- Que los pasos 2–4 se hagan desde su PC, con su sesión de Cloudflare y Resend: él mismo siguiendo esta lista, o Claude Code en su PC.
- Nada del MX hasta que lo confirme.
