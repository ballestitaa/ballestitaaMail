-- Direcciones de ballestitaa.dev gestionables desde el buzón (menú "Gestionar direcciones")
CREATE TABLE IF NOT EXISTS addresses (
  address       TEXT PRIMARY KEY,               -- p. ej. santi@ballestitaa.dev (en minúsculas)
  display_name  TEXT,                           -- nombre que ven los destinatarios al enviar
  label         TEXT,                           -- etiqueta que se pone a lo que llega (opcional)
  can_send      INTEGER NOT NULL DEFAULT 1,     -- 1 = aparece en "De" al redactar
  is_default    INTEGER NOT NULL DEFAULT 0,     -- 1 = remitente por defecto (solo una)
  sort          INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

INSERT OR IGNORE INTO addresses (address, display_name, label, can_send, is_default, sort) VALUES
  ('santi@ballestitaa.dev',    'Santiago Ballesta', NULL,       1, 1, 0),
  ('contacto@ballestitaa.dev', 'Santiago Ballesta', 'contacto', 1, 0, 1),
  ('github@ballestitaa.dev',   'Santiago Ballesta', 'github',   1, 0, 2),
  ('dmarc@ballestitaa.dev',    NULL,                'dmarc',    0, 0, 3);

CREATE INDEX IF NOT EXISTS idx_emails_envto ON emails(envelope_to, received_at DESC);
