-- Edifício Mônaco · Reserva do Deck — esquema do banco D1
CREATE TABLE IF NOT EXISTS reservas (
  id           TEXT PRIMARY KEY,
  data         TEXT NOT NULL UNIQUE,          -- 'AAAA-MM-DD' (1 reserva por dia)
  apartamento  TEXT NOT NULL,
  credencial   TEXT NOT NULL,                 -- sha256(apto + telefone), nunca devolvida no GET
  criado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_reservas_apto ON reservas (apartamento, data);
