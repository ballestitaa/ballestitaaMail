-- Categorías para filtrar: trabajo, clase, verificaciones, compras, facturas, otros
ALTER TABLE emails ADD COLUMN category TEXT NOT NULL DEFAULT 'otros';
CREATE INDEX IF NOT EXISTS idx_emails_category ON emails(category, received_at DESC);
