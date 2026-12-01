-- Edifício Mônaco · Reserva do Deck — esquema do banco D1 (v2: login de moradores + administrador)

CREATE TABLE IF NOT EXISTS moradores (
  id           TEXT PRIMARY KEY,
  nome         TEXT NOT NULL,
  apartamento  TEXT NOT NULL UNIQUE,                 -- 1 cadastro por apartamento
  telefone     TEXT NOT NULL,
  senha_hash   TEXT NOT NULL,                        -- PBKDF2-SHA256 com sal
  status       TEXT NOT NULL DEFAULT 'pendente'
               CHECK (status IN ('pendente', 'aprovado', 'bloqueado')),
  criado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  aprovado_em  TEXT,
  falhas       INTEGER NOT NULL DEFAULT 0,           -- tentativas de login erradas
  travado_ate  TEXT                                  -- bloqueio temporário após 5 erros
);

CREATE TABLE IF NOT EXISTS admins (
  usuario      TEXT PRIMARY KEY,
  senha_hash   TEXT NOT NULL,
  falhas       INTEGER NOT NULL DEFAULT 0,
  travado_ate  TEXT
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash   TEXT PRIMARY KEY,                     -- sha256 do token (o token em si nunca é salvo)
  tipo         TEXT NOT NULL CHECK (tipo IN ('morador', 'admin')),
  ref          TEXT NOT NULL,                        -- id do morador ou usuário do admin
  expira_em    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessoes_ref ON sessoes (tipo, ref);

CREATE TABLE IF NOT EXISTS reservas (
  id           TEXT PRIMARY KEY,
  data         TEXT NOT NULL UNIQUE,                 -- 'AAAA-MM-DD' (1 reserva por dia)
  apartamento  TEXT NOT NULL,
  morador_id   TEXT NOT NULL,
  criado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_reservas_apto ON reservas (apartamento, data);

-- Configurações ajustáveis pelo administrador (ex.: meses_antecedencia = 0..12)
CREATE TABLE IF NOT EXISTS config (
  chave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL
);
INSERT OR IGNORE INTO config (chave, valor) VALUES ('meses_antecedencia', '12');

-- O administrador inicial é inserido à parte (hash gerado fora do repositório público).
