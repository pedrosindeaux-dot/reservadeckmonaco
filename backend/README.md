# Backend · Cloudflare Worker + D1

O banco **`reservadeckmonaco-db`** já foi criado na sua conta Cloudflare, com a tabela `reservas`
(ID `cf2f23a7-3e3a-4343-82a6-ee373191a7fd`). Falta só publicar o Worker.

## Opção A — pelo painel (sem instalar nada)
1. **Workers & Pages → Create → Create Worker** → nome `reservadeckmonaco-api` → **Deploy**.
2. **Edit code** → apague tudo, cole o conteúdo de `worker.js` → **Deploy**.
3. **Settings → Bindings → Add → D1 database**: nome da variável `DB`, banco `reservadeckmonaco-db`.
4. **Settings → Variables and Secrets → Add**: `ALLOWED_ORIGINS` = `https://pedrosindeaux-dot.github.io`.
5. Copie a URL do Worker (ex.: `https://reservadeckmonaco-api.SEU-SUBDOMINIO.workers.dev`)
   e abra-a no navegador: deve aparecer `{"ok":true,"servico":"reservadeckmonaco"}`.

## Opção B — pelo terminal
```bash
cd backend
# edite ALLOWED_ORIGINS em wrangler.toml
npx wrangler deploy
```

## Ligar o site ao backend
Em `script.js`, no topo:
```js
apiUrl: 'https://reservadeckmonaco-api.SEU-SUBDOMINIO.workers.dev',
```
Faça o commit no GitHub. O rodapé do site passa a dizer “Reservas compartilhadas entre todos os moradores”.

## O que o servidor garante
- Apartamento na lista dos 30 válidos.
- Data no formato certo, não passada, até 12 meses à frente, e sábado/domingo/feriado (nacional + CE).
- 1 reserva por dia (`UNIQUE` no banco).
- Regra dos 15 dias verificada **na mesma instrução do INSERT** — dois pedidos simultâneos não furam a regra.
- Cancelamento só com a credencial (hash de apto + telefone) igual à da reserva; reservas passadas não se cancelam.
- O `GET` nunca devolve a credencial.

## Consultas úteis (Cloudflare → D1 → Console)
```sql
SELECT data, apartamento, criado_em FROM reservas ORDER BY data;      -- todas
DELETE FROM reservas WHERE data = '2026-12-05';                       -- síndico remove uma reserva
```
