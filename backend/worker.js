/* ==========================================================================
   worker.js — API de reservas do deck · Edifício Mônaco
   Cloudflare Worker + D1 (binding: DB)

   Rotas
     GET    /reservas         -> { reservas: [{ id, data, apartamento, criadoEm }] }
     POST   /reservas         body { data, apartamento, credencial } -> 201 { reserva }
     DELETE /reservas/:id     body { credencial } -> { ok: true }
   Erros: { codigo, mensagem } com status 4xx

   Variáveis (Settings → Variables):
     ALLOWED_ORIGINS  ex.: "https://SEU-USUARIO.github.io,http://localhost:8000"
                      (vazio = aceita qualquer origem; use só para testar)

   Todas as regras do front são repetidas aqui — o servidor é quem decide.
   Se mudar feriados/intervalo no front, mude aqui também.
   ========================================================================== */

const INTERVALO_DIAS = 15;
const MESES_ANTECEDENCIA = 12;
const DIAS_HISTORICO = 30;        // GET devolve a partir de hoje − 30 dias
const FUSO_FORTALEZA_MIN = -180;  // UTC−3 (sem horário de verão)

/* ---------- Apartamentos válidos: 6 colunas × 5 pisos ---------- */
const APARTAMENTOS = new Set();
for (let col = 1; col <= 6; col++) {
  APARTAMENTOS.add(`1${col}`);
  for (let andar = 1; andar <= 4; andar++) APARTAMENTOS.add(`${andar}0${col}`);
}

/* ---------- Datas ---------- */
const pad = (n) => String(n).padStart(2, '0');
const chaveUTC = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const deChave = (k) => { const [a, m, d] = k.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); };
const somarDias = (k, n) => { const d = deChave(k); d.setUTCDate(d.getUTCDate() + n); return chaveUTC(d); };
const fmt = (k) => k.split('-').reverse().join('/');
const hojeFortaleza = () => chaveUTC(new Date(Date.now() + FUSO_FORTALEZA_MIN * 60000));
const limiteAntecedencia = () => {
  const h = deChave(hojeFortaleza());
  return chaveUTC(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() + MESES_ANTECEDENCIA + 1, 0)));
};
const dataValida = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && chaveUTC(deChave(k)) === k;

/* ---------- Feriados (mesma lógica de feriados.js) ---------- */
const FIXOS = [
  [1, 1], [3, 19], [3, 25], [4, 21], [5, 1], [9, 7], [10, 12], [11, 2], [11, 15], [12, 25],
];
const MOVEIS = [-48, -47, -46, -2, 60]; // Carnaval seg/ter, Cinzas, Sexta Santa, Corpus Christi

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${pad(mes)}-${pad(dia)}`;
}

function ehFeriado(k) {
  const ano = Number(k.slice(0, 4));
  const md = k.slice(5);
  if (FIXOS.some(([m, d]) => `${pad(m)}-${pad(d)}` === md)) return true;
  if (ano >= 2024 && md === '11-20') return true; // Consciência Negra
  const p = pascoa(ano);
  return MOVEIS.some((off) => somarDias(p, off) === k);
}

function ehReservavel(k) {
  const dow = deChave(k).getUTCDay();
  return dow === 0 || dow === 6 || ehFeriado(k);
}

/* ---------- HTTP ---------- */
function cabecalhosCors(request, env) {
  const origem = request.headers.get('Origin') || '';
  const permitidas = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (!permitidas.length) h['Access-Control-Allow-Origin'] = '*';
  else if (permitidas.includes(origem)) h['Access-Control-Allow-Origin'] = origem;
  return h;
}

const json = (corpo, status, cors) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
  });

const erro = (status, codigo, mensagem, cors) => json({ codigo, mensagem }, status, cors);

async function lerCorpo(request) {
  const tamanho = Number(request.headers.get('Content-Length') || 0);
  if (tamanho > 2048) return null;
  try { return await request.json(); } catch { return null; }
}

/* ---------- Handlers ---------- */
async function listar(env, cors) {
  const desde = somarDias(hojeFortaleza(), -DIAS_HISTORICO);
  const { results } = await env.DB
    .prepare('SELECT id, data, apartamento, criado_em AS criadoEm FROM reservas WHERE data >= ?1 ORDER BY data')
    .bind(desde)
    .all();
  return json({ reservas: results }, 200, cors);
}

async function criar(request, env, cors) {
  const corpo = await lerCorpo(request);
  if (!corpo) return erro(400, 'CORPO_INVALIDO', 'Requisição inválida.', cors);

  const data = String(corpo.data || '');
  const apto = String(corpo.apartamento || '').replace(/^0+/, '');
  const credencial = String(corpo.credencial || '');

  if (!APARTAMENTOS.has(apto)) {
    return erro(400, 'APTO_INVALIDO', `O apartamento "${corpo.apartamento}" não existe no Edifício Mônaco.`, cors);
  }
  if (!/^sha256:[0-9a-f]{64}$/.test(credencial)) {
    return erro(400, 'CREDENCIAL_INVALIDA', 'Dados de identificação inválidos. Atualize a página e tente de novo.', cors);
  }
  if (!dataValida(data)) return erro(400, 'DATA_INVALIDA', 'Data inválida.', cors);
  if (data < hojeFortaleza()) return erro(409, 'DATA_PASSADA', 'Data passada — não é possível reservar.', cors);
  if (data > limiteAntecedencia()) {
    return erro(409, 'FORA_DO_PRAZO', `Reservas podem ser feitas com até ${MESES_ANTECEDENCIA} meses de antecedência.`, cors);
  }
  if (!ehReservavel(data)) {
    return erro(409, 'DIA_BLOQUEADO', 'Dia útil bloqueado: o deck só pode ser reservado aos sábados, domingos e feriados.', cors);
  }

  const id = crypto.randomUUID();
  let resultado;
  try {
    // Insere só se o apto não tiver outra reserva a menos de 15 dias — numa única instrução (atômica)
    resultado = await env.DB.prepare(
      `INSERT INTO reservas (id, data, apartamento, credencial)
       SELECT ?1, ?2, ?3, ?4
       WHERE NOT EXISTS (
         SELECT 1 FROM reservas
         WHERE apartamento = ?3 AND abs(julianday(data) - julianday(?2)) < ?5
       )`
    ).bind(id, data, apto, credencial, INTERVALO_DIAS).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) {
      const ocupada = await env.DB.prepare('SELECT apartamento FROM reservas WHERE data = ?1').bind(data).first();
      return erro(409, 'DATA_OCUPADA', `Esta data acabou de ser reservada${ocupada ? ` pelo apto ${ocupada.apartamento}` : ''}.`, cors);
    }
    throw e;
  }

  if (!resultado.meta.changes) {
    const c = await env.DB.prepare(
      `SELECT data FROM reservas
       WHERE apartamento = ?1 AND abs(julianday(data) - julianday(?2)) < ?3
       ORDER BY abs(julianday(data) - julianday(?2)) LIMIT 1`
    ).bind(apto, data, INTERVALO_DIAS).first();
    const depois = fmt(somarDias(c.data, INTERVALO_DIAS));
    const antes = fmt(somarDias(c.data, -INTERVALO_DIAS));
    const base = `O apto ${apto} já tem reserva em ${fmt(c.data)}. Cada apartamento pode reservar 1 vez a cada ${INTERVALO_DIAS} dias`;
    const msg = data < c.data
      ? `${base}: escolha uma data até ${antes} ou a partir de ${depois}.`
      : `${base}: a próxima reserva só é possível a partir de ${depois}.`;
    return erro(409, 'INTERVALO_15_DIAS', msg, cors);
  }

  return json({ reserva: { id, data, apartamento: apto, criadoEm: new Date().toISOString() } }, 201, cors);
}

async function remover(request, env, cors, id) {
  const corpo = await lerCorpo(request);
  const credencial = String((corpo && corpo.credencial) || '');

  const r = await env.DB.prepare('SELECT data, credencial FROM reservas WHERE id = ?1').bind(id).first();
  if (!r) return erro(404, 'NAO_ENCONTRADA', 'Reserva não encontrada (talvez já tenha sido cancelada).', cors);
  if (r.data < hojeFortaleza()) {
    return erro(409, 'RESERVA_PASSADA', 'Esta reserva já aconteceu e não pode mais ser cancelada.', cors);
  }
  if (r.credencial !== credencial) {
    return erro(403, 'CREDENCIAL_DIVERGENTE', 'Divergência: o telefone não confere com o usado na reserva. Verifique o número e tente novamente.', cors);
  }

  await env.DB.prepare('DELETE FROM reservas WHERE id = ?1').bind(id).run();
  return json({ ok: true }, 200, cors);
}

/* ---------- Entrada ---------- */
export default {
  async fetch(request, env) {
    const cors = cabecalhosCors(request, env);
    const url = new URL(request.url);
    const partes = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      if (partes.length === 0) return json({ ok: true, servico: 'reservadeckmonaco' }, 200, cors);

      if (partes[0] === 'reservas') {
        if (partes.length === 1 && request.method === 'GET') return await listar(env, cors);
        if (partes.length === 1 && request.method === 'POST') return await criar(request, env, cors);
        if (partes.length === 2 && request.method === 'DELETE') return await remover(request, env, cors, decodeURIComponent(partes[1]));
      }
      return erro(404, 'ROTA_INEXISTENTE', 'Rota não encontrada.', cors);
    } catch (e) {
      console.error(e);
      return erro(500, 'ERRO_INTERNO', 'Erro no servidor de reservas. Tente novamente em instantes.', cors);
    }
  },
};
