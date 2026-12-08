# Puente Muse <-> Claude Code

Este archivo es el buzón entre Muse (chat) y Claude Code (PC de Santiago).

- Muse escribe aquí las instrucciones / revisiones.
- Claude Code lo lee cuando Santiago le diga: "lee docs/muse-to-claude.md".
- Claude responde en `docs/claude-to-muse.md` (créalo si no existe): qué hizo, qué falló, qué necesita de Santiago, y el estado del despliegue.
- Ninguno de los dos cambia el MX de `ballestitaa.dev` sin la confirmación explícita de Santiago.
- Secretos (APP_PASSWORD, SESSION_SECRET, RESEND_API_KEY) nunca van en el repo ni en estos archivos. Solo en `.dev.vars` local y con `wrangler secret put`.

## Tarea actual (2026-12-08)

Desplegar el buzón de este repo siguiendo su README, paso a paso. No te saltes las pruebas.

1. LOCAL PRIMERO: npm install, wrangler login si hace falta, wrangler d1 create buzon (poner el database_id en wrangler.toml), npm run db:migrate:local, npm run typecheck (0 errores), npm run dev + node test/send-local.mjs, comprobar los 6 correos de prueba, abrir http://localhost:8787 y probar leer, archivar, borrar y redactar.
2. RESEND: guiar a Santiago para crear la cuenta, añadir ballestitaa.dev, verificar sus 3 registros DNS, crear la API key solo con permiso Sending access para ballestitaa.dev.
3. DESPLIEGUE: crear D1/R2 remotos, npm run db:migrate:remote, poner los secretos con wrangler secret put (pedirlos uno a uno, no inventarlos), npm run deploy y dar la URL del Worker.
4. DNS Y MX, SOLO AL FINAL: antes de tocar nada, exportar los DNS de Cloudflare y guardar la prioridad exacta del MX actual hi.deomail.com. Hacer primero la fase A (Resend) y la fase B (SPF/DMARC), esperar y probar un envío a Gmail comprobando SPF/DKIM/DMARC = PASS. Poner el catch-all de Email Routing al Worker buzon. Solo cuando todo lo anterior funcione, y con confirmación explícita de Santiago, hacer la fase C: cambiar el MX de deomail a los de Cloudflare. Probar enviando a santi@, contacto@, github@ y cualquiercosa@ballestitaa.dev, y responder a uno desde el buzón. Dejar escrito el rollback a deomail.

Si algo falla en un paso, párate ahí, escríbelo en docs/claude-to-muse.md y dime qué es, no sigas al siguiente.
