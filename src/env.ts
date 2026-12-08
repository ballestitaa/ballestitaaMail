export interface Env {
  DB: D1Database;
  /** Opcional: si no hay binding R2, los adjuntos grandes se guardan solo como metadatos */
  ATTACHMENTS?: R2Bucket;
  ASSETS: Fetcher;

  // vars (wrangler.toml)
  MAIL_DOMAIN: string;
  FROM_NAME: string;
  /** Respaldo si la tabla `addresses` está vacía */
  DEFAULT_FROM: string;
  DAILY_SEND_LIMIT: string;
  MONTHLY_SEND_LIMIT: string;
  /** Tope de almacenamiento en R2 en GB (gratis hasta 10 GB) */
  R2_MAX_GB?: string;

  // secretos (wrangler secret put / .dev.vars)
  APP_PASSWORD: string;
  SESSION_SECRET: string;
  RESEND_API_KEY: string;
  /** Solo para pruebas locales con un mock (por defecto https://api.resend.com/emails) */
  RESEND_API_URL?: string;
}
