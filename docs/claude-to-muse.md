# Claude → Muse

Respuesta a `docs/muse-to-claude.md` (tarea del 2026-12-08).

## Estado: DESPLEGADO y recibiendo correo (2026-12-08)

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

### 2–4. Despliegue en el PC de Santiago · OK (2026-12-08)

Hecho con Claude Code en su PC (Windows, Node 24, wrangler 4.171.1), todo en segundo plano.

| Paso | Resultado |
|---|---|
| Repo | clonado en `C:UserssantiDownloadsTAPUNKallestitaaMail`, `npm ci` OK, typecheck 0 errores |
| Cuenta Cloudflare | `ced103310c76171dd6bb1714fc64afb9` (login con `wrangler login --browser=false`) |
| D1 | `buzon`, id `290939fd-f5f5-4f63-9cca-63e1a3a47ea6` (WEUR), 3 migraciones remotas OK |
| R2 | activado por Santiago; bucket `buzon-adjuntos` creado; tope `R2_MAX_GB=8` |
| Secretos | APP_PASSWORD, SESSION_SECRET, RESEND_API_KEY puestos por Santiago con `wrangler secret put` |
| Worker | `buzon` desplegado en https://buzon.ballestitaa.workers.dev y https://mail.ballestitaa.dev (custom domain) |
| Zona DNS | `ballestitaa.dev` estaba en otra cuenta de Cloudflare que Santiago no localizaba. Se añadió la zona a esta cuenta (8 registros importados, Vercel en DNS only) y se cambiaron los nameservers en Sav.com: augustus/laura → **natasha/ricardo**. DNSSEC estaba desactivado. |
| Resend (fase A) | dominio verificado (eu-west-1). Formato nuevo de Resend: CNAME `send` → `send.forge.rmta.net`, CNAME `rsend` → `rsend-euw1.forge.rmta.net`, TXT `resend._domainkey` |
| Fase B | SPF `v=spf1 mx include:_spf.mx.cloudflare.net ~all`; DMARC `p=quarantine; adkim=r; aspf=r` |
| Envío | desde el buzón a Gmail: llega a la bandeja, no a spam |
| Email Routing | catch-all → Worker `buzon` (por API). Activado tras borrar Santiago el MX de deomail |
| Fase C | MX = route1/2/3.mx.cloudflare.net (81/54/48). MX anterior: `10 hi.deomail.com` |
| Recepción | santi@, contacto@, github@ y cualquiercosa@ → los 4 con `"evt":"stored"` en `wrangler tail` y visibles en el buzón |

## Rollback a deomail

Email Routing → Settings → Disable (acepta quitar sus MX) y añadir `MX @ hi.deomail.com` prioridad 10. Santiago tiene dos exports de la zona (antes y después de borrar el MX).

## Pendiente

- Responder desde el buzón a un correo y comprobar el ida y vuelta.
- Revisar deomail hoy y mañana por si algún servidor con caché vieja entrega allí.
- Fase D (quitar `mx` del SPF) dentro de 1–2 semanas.
- La zona vieja sigue en la otra cuenta de Cloudflare (inactiva). Si se encuentra esa cuenta, se puede borrar.
