# Reserva do Deck · Edifício Mônaco

Sistema estático de agendamento do deck (sábados, domingos e feriados nacionais + Ceará).

## Arquivos
| Arquivo | Função |
|---|---|
| `index.html` | Estrutura da página e modais |
| `style.css` | Visual responsivo (mobile e desktop) |
| `feriados.js` | Cálculo de feriados fixos e móveis (Páscoa) para qualquer ano |
| `storage.js` | Camada de dados: `localStorage` hoje, API REST amanhã |
| `script.js` | Regras (apartamentos, 15 dias, cancelamento) e interface |

## Publicar no GitHub Pages
1. Envie os arquivos para a raiz do repositório `reservadeckmonaco`.
2. *Settings → Pages → Deploy from a branch → `main` / `(root)`*.
3. Acesse `https://SEU-USUARIO.github.io/reservadeckmonaco/`.

## Ajustes rápidos
- **Intervalo / antecedência:** `CONFIG` no topo de `script.js`.
- **Carnaval e Cinzas:** `Feriados.configurar({ incluirCarnaval: false })`.
- **Data extra (ponto facultativo):** `Feriados.adicionarExtra('2026-12-24', 'Véspera de Natal')`.

## Importante: dados compartilhados
Com `localStorage`, cada reserva fica salva **só no navegador de quem reservou**.
Para todos os moradores verem as mesmas reservas, defina `CONFIG.apiUrl` em `script.js`
apontando para um backend que implemente o contrato descrito em `storage.js`
(GET/POST/DELETE `/reservas`), repetindo no servidor as regras de data livre,
15 dias e conferência da credencial no cancelamento.
