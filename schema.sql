-- =====================================================================
-- Buzón ballestitaa.dev · schema D1 (SQLite)
-- Este archivo es la referencia completa. Las migraciones aplicables
-- están en migrations/ (wrangler d1 migrations apply).
-- =====================================================================

CREATE TABLE IF NOT EXISTS emails (
  id              TEXT PRIMARY KEY,            -- id propio (ordenable por tiempo)
  message_id      TEXT,                        -- cabecera Message-ID
  in_reply_to     TEXT,                        -- cabecera In-Reply-To (hilos)
  references_hdr  TEXT,                        -- cabecera References (hilos)
  direction       TEXT NOT NULL DEFAULT 'in',  -- 'in' recibido | 'out' enviado
  envelope_from   TEXT,                        -- MAIL FROM (SMTP)
  envelope_to     TEXT,                        -- RCPT TO (SMTP)
  from_addr       TEXT NOT NULL,               -- dirección del From
  from_name       TEXT,                        -- nombre visible del From
  to_addr         TEXT NOT NULL,               -- destinatarios To (separados por coma)
  cc_addr         TEXT,
  reply_to_addr   TEXT,
  subject         TEXT,
  date            TEXT,                        -- cabecera Date (ISO 8601), puede mentir
  received_at     INTEGER NOT NULL,            -- epoch ms en que llegó / se envió (orden)
  body_text       TEXT,
  body_html       TEXT,                        -- NULL si está en R2 (body_r2_key)
  body_r2_key     TEXT,                        -- HTML muy grande guardado en R2
  snippet         TEXT,
  is_read         INTEGER NOT NULL DEFAULT 0,
  is_archived     INTEGER NOT NULL DEFAULT 0,
  is_deleted      INTEGER NOT NULL DEFAULT 0,  -- 1 = en papelera
  is_suspicious   INTEGER NOT NULL DEFAULT 0,  -- marcado por filtros de autenticación
  label           TEXT NOT NULL DEFAULT 'inbox',   -- según destinatario (contacto, github…)
  category        TEXT NOT NULL DEFAULT 'otros',   -- trabajo|clase|verificaciones|compras|facturas|otros
  spf             TEXT,                        -- pass | fail | softfail | none | ...
  dkim            TEXT,
  dmarc           TEXT,
  size_bytes      INTEGER,
  has_attachments INTEGER NOT NULL DEFAULT 0,
  filter_log      TEXT,                        -- reglas que se aplicaron (debug)
  resend_id       TEXT,                        -- id de Resend para enviados
  profile_id      TEXT                         -- perfil que lo envió (migración 0004)
);

CREATE TABLE IF NOT EXISTS attachments (
  id            TEXT PRIMARY KEY,
  email_id      TEXT NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  filename      TEXT,
  content_type  TEXT,
  size_bytes    INTEGER,
  r2_key        TEXT,          -- adjuntos > 100 KB: solo la referencia a R2
  content       BLOB,          -- adjuntos pequeños (<= 100 KB) van inline en D1
  content_id    TEXT           -- Content-ID para imágenes inline (cid:)
);

-- Intentos de login fallidos (rate limit básico)
CREATE TABLE IF NOT EXISTS auth_failures (
  ip  TEXT NOT NULL,
  ts  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_emails_from      ON emails(from_addr);
CREATE INDEX IF NOT EXISTS idx_emails_to        ON emails(to_addr);
CREATE INDEX IF NOT EXISTS idx_emails_date      ON emails(date);
CREATE INDEX IF NOT EXISTS idx_emails_label     ON emails(label);
CREATE INDEX IF NOT EXISTS idx_emails_category  ON emails(category, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_received  ON emails(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_folder    ON emails(is_deleted, is_archived, direction, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_msgid     ON emails(message_id);
CREATE INDEX IF NOT EXISTS idx_att_email        ON attachments(email_id);
CREATE INDEX IF NOT EXISTS idx_auth_fail        ON auth_failures(ip, ts);

-- Registro de envíos (para respetar los límites de Resend Free: 100/día, 3.000/mes)
CREATE TABLE IF NOT EXISTS send_log (
  ts         INTEGER NOT NULL,
  resend_id  TEXT
);
CREATE INDEX IF NOT EXISTS idx_send_log_ts ON send_log(ts);

-- Direcciones gestionables desde el buzón (migración 0003)
CREATE TABLE IF NOT EXISTS addresses (
  address       TEXT PRIMARY KEY,
  display_name  TEXT,
  label         TEXT,
  can_send      INTEGER NOT NULL DEFAULT 1,
  is_default    INTEGER NOT NULL DEFAULT 0,
  sort          INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS idx_emails_envto ON emails(envelope_to, received_at DESC);

-- Perfiles (migración 0004_perfiles.sql)
CREATE TABLE IF NOT EXISTS profiles (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  color         TEXT NOT NULL DEFAULT '#8fb4ff',
  avatar        TEXT,                           -- data URL JPEG 160x160
  display_name  TEXT,
  default_from  TEXT,
  addresses     TEXT NOT NULL DEFAULT '[]',     -- JSON ([] = todas)
  signature     TEXT,
  sort          INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
