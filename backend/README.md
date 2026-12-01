# Backend · Cloudflare Worker + D1

- Worker: `reservadeckmonaco-api` → https://reservadeckmonaco-api.pedrosindeaux.workers.dev
- Banco D1: `reservadeckmonaco-db` (ID `cf2f23a7-3e3a-4343-82a6-ee373191a7fd`)
- Deploy automático: Cloudflare Workers Builds, raiz `/backend`, a cada push na `main`.

## Tabelas
`moradores` (cadastros e status) · `admins` · `sessoes` · `reservas` — ver `schema.sql`.

## Rotas
Veja o cabeçalho de `worker.js`.

## Consultas úteis (Cloudflare → D1 → Console)
```sql
SELECT apartamento, nome, status FROM moradores ORDER BY status, apartamento;
SELECT data, apartamento FROM reservas ORDER BY data;
DELETE FROM reservas WHERE data = '2026-12-05';   -- remover uma reserva manualmente
```

## Senha do administrador esquecida
Gere um novo hash PBKDF2 (formato `pbkdf2$10000$<sal-hex>$<hash-hex>`) e rode no console do D1:
```sql
UPDATE admins SET senha_hash = '<novo hash>', falhas = 0, travado_ate = NULL WHERE usuario = 'adminmonaco';
```
