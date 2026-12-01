# Reserva do Deck · Edifício Mônaco

Agendamento do deck (sábados, domingos e feriados nacionais + Ceará) com **acesso restrito a moradores aprovados**.

- Site: https://pedrosindeaux-dot.github.io/reservadeckmonaco/
- Administração: https://pedrosindeaux-dot.github.io/reservadeckmonaco/admin.html
- API: https://reservadeckmonaco-api.pedrosindeaux.workers.dev (Cloudflare Worker + D1)

## Como funciona
1. O morador se **cadastra** (nome, apartamento, telefone e senha). Só existe **1 cadastro por apartamento**.
2. O cadastro fica **pendente** até o administrador **aprovar** no painel.
3. Aprovado, o morador entra com **apartamento + senha** e reserva/cancela **apenas em nome do próprio apartamento**.
4. O **administrador** só gerencia cadastros (aprovar, recusar, bloquear, reativar, excluir) — **não faz reservas**.

Senha esquecida ou mudança de morador: o administrador **exclui** o cadastro do apartamento e o morador se cadastra de novo.

## Arquivos
| Arquivo | Função |
|---|---|
| `index.html` / `script.js` | Login, cadastro e calendário do morador |
| `admin.html` / `admin.js` | Painel do administrador |
| `api.js` | Cliente da API (URL do Worker, tokens de sessão) |
| `ui.js` | Avisos, máscaras e validações compartilhadas |
| `feriados.js` | Feriados fixos e móveis (Páscoa) para qualquer ano |
| `style.css` | Visual responsivo |
| `backend/` | Worker (API), esquema do banco e configuração |

## Segurança
- Senhas guardadas só como hash (PBKDF2-SHA256 com sal); o telefone só aparece para o administrador.
- Período de reservas (mês atual até +12 meses) definido pelo administrador no painel.
- Sessões por token aleatório (morador: 30 dias; administrador: 12 horas).
- 5 senhas erradas seguidas travam o login daquela conta por 15 minutos.
- Todas as regras (dias liberados, 15 dias, 1 reserva por data, dono da reserva) são conferidas no servidor.

Publicação automática: cada `push` na `main` atualiza o GitHub Pages (site) e a Cloudflare (pasta `backend/`).
