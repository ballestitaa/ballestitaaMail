-- Perfiles tipo "¿Quién eres?": varias personas con la misma contraseña,
-- cada una con su foto, su nombre al enviar, su firma y sus direcciones.
CREATE TABLE IF NOT EXISTS profiles (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,                  -- nombre en el selector
  color         TEXT NOT NULL DEFAULT '#8fb4ff',-- color del avatar si no hay foto
  avatar        TEXT,                           -- foto como data URL (JPEG 160x160, la recorta el navegador)
  display_name  TEXT,                           -- nombre que ven los destinatarios (vacío = el de la dirección)
  default_from  TEXT,                           -- remitente por defecto al redactar
  addresses     TEXT NOT NULL DEFAULT '[]',     -- JSON: direcciones que ve este perfil ([] = todas)
  signature     TEXT,                           -- firma propia en texto (vacía = sin firma propia)
  sort          INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

INSERT OR IGNORE INTO profiles (id, name, color, display_name, default_from, addresses, sort)
VALUES ('santi', 'Santiago', '#8fb4ff', 'Santiago Ballesta', 'santi@ballestitaa.dev', '[]', 0);

-- Qué perfil envió cada correo de "Enviados"
ALTER TABLE emails ADD COLUMN profile_id TEXT;
