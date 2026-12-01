/* ==========================================================================
   worker.js — API do deck · Edifício Mônaco  (v2: login + administrador)
   Cloudflare Worker + D1 (binding: DB)

   Autenticação: header "Authorization: Bearer <token>"

   Moradores
     POST   /auth/cadastro        { nome, apartamento, telefone, senha } -> 201 (fica "pendente")
     POST   /auth/login           { apartamento, senha } -> { token, morador }
   Administrador
     POST   /auth/admin/login     { usuario, senha } -> { token, usuario }
   Ambos
     GET    /auth/sessao          -> { tipo, morador? , usuario? }
     POST   /auth/logout
   Reservas (somente morador aprovado)
     GET    /reservas
     POST   /reservas             { data }
     DELETE /reservas/:id         (só o apartamento que reservou)
   Painel (somente administrador — não reserva)
     GET    /admin/moradores
     POST   /admin/moradores/:id/status   { status: 'aprovado' | 'bloqueado' }
     DELETE /admin/moradores/:id          (exclui cadastro e reservas futuras do apto)
     POST   /admin/senha                  { atual, nova }
     GET    /admin/config                 -> { mesesAntecedencia, limite }
     POST   /admin/config                 { mesesAntecedencia: 0..12 }  (0 = só o mês atual)

   Variáveis: ALLOWED_ORIGINS (wrangler.toml)
   ========================================================================== */

const INTERVALO_DIAS = 15;
const MESES_ANTECEDENCIA = 12;   // padrão e valor máximo; o administrador ajusta de 0 a 12
const DIAS_HISTORICO = 30;
const FUSO_FORTALEZA_MIN = -180;
const SESSAO_MORADOR_DIAS = 30;
const SESSAO_ADMIN_HORAS = 12;
const MAX_FALHAS = 5;
const TRAVA_MINUTOS = 15;
const PBKDF2_ITER = 10000;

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
const agoraISO = () => new Date().toISOString();
const emISO = (ms) => new Date(Date.now() + ms).toISOString();
const hojeFortaleza = () => chaveUTC(new Date(Date.now() + FUSO_FORTALEZA_MIN * 60000));
/** Último dia reservável: fim do mês atual + N meses (N = 0 → só o mês atual) */
const limiteAntecedencia = (meses) => {
  const h = deChave(hojeFortaleza());
  return chaveUTC(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() + meses + 1, 0)));
};
const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesAno = (k) => `${MESES_PT[Number(k.slice(5, 7)) - 1]} de ${k.slice(0, 4)}`;

/** Meses de antecedência definidos pelo administrador (tabela config) */
async function lerMeses(env) {
  const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'meses_antecedencia'").first();
  const n = r ? Number(r.valor) : MESES_ANTECEDENCIA;
  return Number.isInteger(n) && n >= 0 && n <= MESES_ANTECEDENCIA ? n : MESES_ANTECEDENCIA;
}
const dataValida = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && chaveUTC(deChave(k)) === k;

/* ---------- Feriados (mesma lógica de feriados.js) ---------- */
const FIXOS = ['01-01', '03-19', '03-25', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'];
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
function ehReservavel(k) {
  const dow = deChave(k).getUTCDay();
  if (dow === 0 || dow === 6) return true;
  const md = k.slice(5);
  if (FIXOS.includes(md)) return true;
  if (Number(k.slice(0, 4)) >= 2024 && md === '11-20') return true;
  const p = pascoa(Number(k.slice(0, 4)));
  return MOVEIS.some((off) => somarDias(p, off) === k);
}

/* ---------- Validações ---------- */
const digitos = (v) => String(v || '').replace(/\D/g, '');
const normalizarApto = (v) => digitos(v).replace(/^0+/, '');
function telefoneValido(d) {
  if (d.length !== 10 && d.length !== 11) return false;
  if (!/^[1-9]{2}/.test(d)) return false;
  if (d.length === 11 && d[2] !== '9') return false;
  if (d.length === 10 && !/[2-5]/.test(d[2])) return false;
  return !/^(\d)\1+$/.test(d.slice(2));
}

/* ---------- Criptografia ---------- */
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const deHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
const sha256 = async (t) => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));

async function hashSenha(senha, saltHex, iter = PBKDF2_ITER) {
  const salt = saltHex ? deHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const chave = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, chave, 256);
  return `pbkdf2$${iter}$${hex(salt)}$${hex(bits)}`;
}
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function conferirSenha(senha, armazenado) {
  const [, iter, salt] = String(armazenado).split('$');
  if (!iter || !salt) return false;
  return iguais(await hashSenha(senha, salt, Number(iter)), armazenado);
}
const novoToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/* ---------- HTTP ---------- */
class ErroHttp extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.status = status; this.codigo = codigo; }
}
const falha = (status, codigo, mensagem) => { throw new ErroHttp(status, codigo, mensagem); };

function cabecalhosCors(request, env) {
  const origem = request.headers.get('Origin') || '';
  const permitidas = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (!permitidas.length) h['Access-Control-Allow-Origin'] = '*';
  else if (permitidas.includes(origem)) h['Access-Control-Allow-Origin'] = origem;
  return h;
}
const json = (corpo, status, cors) => new Response(JSON.stringify(corpo), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
});
async function lerCorpo(request) {
  if (Number(request.headers.get('Content-Length') || 0) > 4096) falha(413, 'CORPO_GRANDE', 'Requisição muito grande.');
  try { return (await request.json()) || {}; } catch { return {}; }
}

/* ---------- Sessão ---------- */
async function obterSessao(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer ([a-f0-9]{64})$/);
  if (!m) return null;
  const th = await sha256(m[1]);
  const s = await env.DB.prepare('SELECT tipo, ref, expira_em FROM sessoes WHERE token_hash = ?1').bind(th).first();
  if (!s || s.expira_em < agoraISO()) return null;
  if (s.tipo === 'morador') {
    const mo = await env.DB.prepare('SELECT id, nome, apartamento, status FROM moradores WHERE id = ?1').bind(s.ref).first();
    if (!mo || mo.status !== 'aprovado') return null;
    return { tipo: 'morador', th, morador: mo };
  }
  return { tipo: 'admin', th, usuario: s.ref };
}
async function exigirMorador(request, env) {
  const s = await obterSessao(request, env);
  if (!s) falha(401, 'NAO_AUTENTICADO', 'Faça login para continuar.');
  if (s.tipo !== 'morador') falha(403, 'SOMENTE_MORADOR', 'O acesso administrativo não pode fazer reservas.');
  return s;
}
async function exigirAdmin(request, env) {
  const s = await obterSessao(request, env);
  if (!s || s.tipo !== 'admin') falha(401, 'NAO_AUTENTICADO', 'Faça login como administrador.');
  return s;
}
async function criarSessao(env, tipo, ref) {
  const token = novoToken();
  const validade = tipo === 'admin' ? SESSAO_ADMIN_HORAS * 3600e3 : SESSAO_MORADOR_DIAS * 86400e3;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessoes WHERE expira_em < ?1').bind(agoraISO()),
    env.DB.prepare('INSERT INTO sessoes (token_hash, tipo, ref, expira_em) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256(token), tipo, ref, emISO(validade)),
  ]);
  return token;
}

/* Trava após MAX_FALHAS tentativas erradas (tabela: moradores ou admins) */
function verificarTrava(reg) {
  if (reg && reg.travado_ate && reg.travado_ate > agoraISO()) {
    const min = Math.ceil((new Date(reg.travado_ate) - Date.now()) / 60000);
    falha(429, 'MUITAS_TENTATIVAS', `Muitas tentativas erradas. Tente de novo em ${min} min.`);
  }
}
async function registrarFalha(env, tabela, chave, valor, reg) {
  const falhas = (reg.falhas || 0) + 1;
  if (falhas >= MAX_FALHAS) {
    await env.DB.prepare(`UPDATE ${tabela} SET falhas = 0, travado_ate = ?1 WHERE ${chave} = ?2`)
      .bind(emISO(TRAVA_MINUTOS * 60e3), valor).run();
  } else {
    await env.DB.prepare(`UPDATE ${tabela} SET falhas = ?1 WHERE ${chave} = ?2`).bind(falhas, valor).run();
  }
}

/* ---------- Handlers: autenticação ---------- */
async function cadastro(request, env) {
  const c = await lerCorpo(request);
  const nome = String(c.nome || '').trim().replace(/\s+/g, ' ');
  const apto = normalizarApto(c.apartamento);
  const tel = digitos(c.telefone);
  const senha = String(c.senha || '');

  if (nome.length < 3 || nome.length > 60) falha(400, 'NOME_INVALIDO', 'Informe seu nome completo (3 a 60 letras).');
  if (!APARTAMENTOS.has(apto)) falha(400, 'APTO_INVALIDO', `O apartamento "${c.apartamento}" não existe no Edifício Mônaco.`);
  if (!telefoneValido(tel)) falha(400, 'TELEFONE_INVALIDO', 'Telefone inválido. Use DDD + número.');
  if (senha.length < 6 || senha.length > 72) falha(400, 'SENHA_FRACA', 'A senha precisa ter de 6 a 72 caracteres.');

  try {
    await env.DB.prepare(
      'INSERT INTO moradores (id, nome, apartamento, telefone, senha_hash) VALUES (?1, ?2, ?3, ?4, ?5)'
    ).bind(crypto.randomUUID(), nome, apto, tel, await hashSenha(senha)).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) {
      falha(409, 'APTO_JA_CADASTRADO', `O apto ${apto} já possui cadastro. Cada apartamento pode ter apenas um. Se houver engano, procure a administração.`);
    }
    throw e;
  }
  return { status: 201, corpo: { ok: true, mensagem: 'Cadastro enviado! Aguarde a aprovação da administração para entrar.' } };
}

async function loginMorador(request, env) {
  const c = await lerCorpo(request);
  const apto = normalizarApto(c.apartamento);
  const senha = String(c.senha || '');
  const mo = await env.DB.prepare(
    'SELECT id, nome, apartamento, status, senha_hash, falhas, travado_ate FROM moradores WHERE apartamento = ?1'
  ).bind(apto).first();

  if (!mo) falha(401, 'LOGIN_INVALIDO', 'Apartamento ou senha incorretos.');
  verificarTrava(mo);
  if (!(await conferirSenha(senha, mo.senha_hash))) {
    await registrarFalha(env, 'moradores', 'id', mo.id, mo);
    falha(401, 'LOGIN_INVALIDO', 'Apartamento ou senha incorretos.');
  }
  await env.DB.prepare('UPDATE moradores SET falhas = 0, travado_ate = NULL WHERE id = ?1').bind(mo.id).run();

  if (mo.status === 'pendente') falha(403, 'CADASTRO_PENDENTE', 'Seu cadastro ainda está aguardando aprovação da administração.');
  if (mo.status === 'bloqueado') falha(403, 'CADASTRO_BLOQUEADO', 'Seu acesso está bloqueado. Procure a administração do condomínio.');

  const token = await criarSessao(env, 'morador', mo.id);
  return { corpo: { token, morador: { nome: mo.nome, apartamento: mo.apartamento } } };
}

async function loginAdmin(request, env) {
  const c = await lerCorpo(request);
  const usuario = String(c.usuario || '').trim().toLowerCase();
  const senha = String(c.senha || '');
  const ad = await env.DB.prepare('SELECT usuario, senha_hash, falhas, travado_ate FROM admins WHERE usuario = ?1').bind(usuario).first();
  if (!ad) falha(401, 'LOGIN_INVALIDO', 'Usuário ou senha incorretos.');
  verificarTrava(ad);
  if (!(await conferirSenha(senha, ad.senha_hash))) {
    await registrarFalha(env, 'admins', 'usuario', ad.usuario, ad);
    falha(401, 'LOGIN_INVALIDO', 'Usuário ou senha incorretos.');
  }
  await env.DB.prepare('UPDATE admins SET falhas = 0, travado_ate = NULL WHERE usuario = ?1').bind(ad.usuario).run();
  return { corpo: { token: await criarSessao(env, 'admin', ad.usuario), usuario: ad.usuario } };
}

async function sessaoAtual(request, env) {
  const s = await obterSessao(request, env);
  if (!s) falha(401, 'NAO_AUTENTICADO', 'Sessão expirada. Faça login novamente.');
  return {
    corpo: s.tipo === 'morador'
      ? { tipo: 'morador', morador: { nome: s.morador.nome, apartamento: s.morador.apartamento } }
      : { tipo: 'admin', usuario: s.usuario },
  };
}

async function logout(request, env) {
  const s = await obterSessao(request, env);
  if (s) await env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?1').bind(s.th).run();
  return { corpo: { ok: true } };
}

/* ---------- Handlers: reservas ---------- */
async function listarReservas(request, env) {
  await exigirMorador(request, env);
  const { results } = await env.DB
    .prepare('SELECT id, data, apartamento, criado_em AS criadoEm FROM reservas WHERE data >= ?1 ORDER BY data')
    .bind(somarDias(hojeFortaleza(), -DIAS_HISTORICO)).all();
  const meses = await lerMeses(env);
  return { corpo: { reservas: results, mesesAntecedencia: meses, limite: limiteAntecedencia(meses), hoje: hojeFortaleza() } };
}

async function criarReserva(request, env) {
  const { morador } = await exigirMorador(request, env);
  const c = await lerCorpo(request);
  const data = String(c.data || '');
  const apto = morador.apartamento;

  if (!dataValida(data)) falha(400, 'DATA_INVALIDA', 'Data inválida.');
  if (data < hojeFortaleza()) falha(409, 'DATA_PASSADA', 'Data passada — não é possível reservar.');
  const limite = limiteAntecedencia(await lerMeses(env));
  if (data > limite) falha(409, 'FORA_DO_PRAZO', `No momento, as reservas estão abertas somente até ${fmt(limite)} (${mesAno(limite)}).`);
  if (!ehReservavel(data)) falha(409, 'DIA_BLOQUEADO', 'Dia útil bloqueado: o deck só pode ser reservado aos sábados, domingos e feriados.');

  const id = crypto.randomUUID();
  let r;
  try {
    r = await env.DB.prepare(
      `INSERT INTO reservas (id, data, apartamento, morador_id)
       SELECT ?1, ?2, ?3, ?4
       WHERE NOT EXISTS (
         SELECT 1 FROM reservas WHERE apartamento = ?3 AND abs(julianday(data) - julianday(?2)) < ?5
       )`
    ).bind(id, data, apto, morador.id, INTERVALO_DIAS).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) {
      const o = await env.DB.prepare('SELECT apartamento FROM reservas WHERE data = ?1').bind(data).first();
      falha(409, 'DATA_OCUPADA', `Esta data acabou de ser reservada${o ? ` pelo apto ${o.apartamento}` : ''}.`);
    }
    throw e;
  }
  if (!r.meta.changes) {
    const conf = await env.DB.prepare(
      `SELECT data FROM reservas WHERE apartamento = ?1 AND abs(julianday(data) - julianday(?2)) < ?3
       ORDER BY abs(julianday(data) - julianday(?2)) LIMIT 1`
    ).bind(apto, data, INTERVALO_DIAS).first();
    const base = `O apto ${apto} já tem reserva em ${fmt(conf.data)}. Cada apartamento pode reservar 1 vez a cada ${INTERVALO_DIAS} dias`;
    const depois = fmt(somarDias(conf.data, INTERVALO_DIAS));
    falha(409, 'INTERVALO_15_DIAS', data < conf.data
      ? `${base}: escolha uma data até ${fmt(somarDias(conf.data, -INTERVALO_DIAS))} ou a partir de ${depois}.`
      : `${base}: a próxima reserva só é possível a partir de ${depois}.`);
  }
  return { status: 201, corpo: { reserva: { id, data, apartamento: apto, criadoEm: agoraISO() } } };
}

async function cancelarReserva(request, env, id) {
  const { morador } = await exigirMorador(request, env);
  const r = await env.DB.prepare('SELECT data, apartamento FROM reservas WHERE id = ?1').bind(id).first();
  if (!r) falha(404, 'NAO_ENCONTRADA', 'Reserva não encontrada (talvez já tenha sido cancelada).');
  if (r.apartamento !== morador.apartamento) falha(403, 'NAO_E_SUA', 'Só o apartamento que fez a reserva pode cancelá-la.');
  if (r.data < hojeFortaleza()) falha(409, 'RESERVA_PASSADA', 'Esta reserva já aconteceu e não pode mais ser cancelada.');
  await env.DB.prepare('DELETE FROM reservas WHERE id = ?1').bind(id).run();
  return { corpo: { ok: true } };
}

/* ---------- Handlers: administrador ---------- */
async function adminListar(request, env) {
  await exigirAdmin(request, env);
  const { results } = await env.DB.prepare(
    `SELECT id, nome, apartamento, telefone, status, criado_em AS criadoEm, aprovado_em AS aprovadoEm
     FROM moradores
     ORDER BY CASE status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
              CAST(apartamento AS INTEGER)`
  ).all();
  return { corpo: { moradores: results } };
}

async function adminStatus(request, env, id) {
  await exigirAdmin(request, env);
  const c = await lerCorpo(request);
  if (!['aprovado', 'bloqueado'].includes(c.status)) falha(400, 'STATUS_INVALIDO', 'Status inválido.');
  const mo = await env.DB.prepare('SELECT id FROM moradores WHERE id = ?1').bind(id).first();
  if (!mo) falha(404, 'NAO_ENCONTRADO', 'Cadastro não encontrado.');
  const ops = [
    env.DB.prepare(
      `UPDATE moradores SET status = ?1,
         aprovado_em = CASE WHEN ?1 = 'aprovado' THEN COALESCE(aprovado_em, ?2) ELSE aprovado_em END
       WHERE id = ?3`
    ).bind(c.status, agoraISO(), id),
  ];
  if (c.status === 'bloqueado') {
    ops.push(env.DB.prepare("DELETE FROM sessoes WHERE tipo = 'morador' AND ref = ?1").bind(id));
  }
  await env.DB.batch(ops);
  return { corpo: { ok: true } };
}

async function adminExcluir(request, env, id) {
  await exigirAdmin(request, env);
  const mo = await env.DB.prepare('SELECT apartamento FROM moradores WHERE id = ?1').bind(id).first();
  if (!mo) falha(404, 'NAO_ENCONTRADO', 'Cadastro não encontrado.');
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessoes WHERE tipo = 'morador' AND ref = ?1").bind(id),
    env.DB.prepare('DELETE FROM reservas WHERE morador_id = ?1 AND data >= ?2').bind(id, hojeFortaleza()),
    env.DB.prepare('DELETE FROM moradores WHERE id = ?1').bind(id),
  ]);
  return { corpo: { ok: true } };
}

async function adminLerConfig(request, env) {
  await exigirAdmin(request, env);
  const meses = await lerMeses(env);
  return { corpo: { mesesAntecedencia: meses, limite: limiteAntecedencia(meses), maximo: MESES_ANTECEDENCIA, hoje: hojeFortaleza() } };
}

async function adminSalvarConfig(request, env) {
  await exigirAdmin(request, env);
  const c = await lerCorpo(request);
  const meses = Number(c.mesesAntecedencia);
  if (!Number.isInteger(meses) || meses < 0 || meses > MESES_ANTECEDENCIA) {
    falha(400, 'VALOR_INVALIDO', `Escolha um valor entre 0 (só o mês atual) e ${MESES_ANTECEDENCIA} meses.`);
  }
  await env.DB.prepare(
    "INSERT INTO config (chave, valor) VALUES ('meses_antecedencia', ?1) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor"
  ).bind(String(meses)).run();
  return { corpo: { ok: true, mesesAntecedencia: meses, limite: limiteAntecedencia(meses) } };
}

async function adminTrocarSenha(request, env) {
  const s = await exigirAdmin(request, env);
  const c = await lerCorpo(request);
  const ad = await env.DB.prepare('SELECT senha_hash FROM admins WHERE usuario = ?1').bind(s.usuario).first();
  if (!ad || !(await conferirSenha(String(c.atual || ''), ad.senha_hash))) falha(403, 'SENHA_ATUAL_ERRADA', 'A senha atual não confere.');
  const nova = String(c.nova || '');
  if (nova.length < 8 || nova.length > 72) falha(400, 'SENHA_FRACA', 'A nova senha precisa ter de 8 a 72 caracteres.');
  await env.DB.batch([
    env.DB.prepare('UPDATE admins SET senha_hash = ?1 WHERE usuario = ?2').bind(await hashSenha(nova), s.usuario),
    env.DB.prepare("DELETE FROM sessoes WHERE tipo = 'admin' AND ref = ?1 AND token_hash <> ?2").bind(s.usuario, s.th),
  ]);
  return { corpo: { ok: true } };
}

/* ---------- Roteamento ---------- */
async function rotear(request, env, partes) {
  const m = request.method;
  const [a, b, c, d] = partes;

  if (!a) return { corpo: { ok: true, servico: 'reservadeckmonaco', versao: 2 } };

  if (a === 'auth') {
    if (b === 'cadastro' && m === 'POST') return cadastro(request, env);
    if (b === 'login' && m === 'POST') return loginMorador(request, env);
    if (b === 'admin' && c === 'login' && m === 'POST') return loginAdmin(request, env);
    if (b === 'sessao' && m === 'GET') return sessaoAtual(request, env);
    if (b === 'logout' && m === 'POST') return logout(request, env);
  }
  if (a === 'reservas') {
    if (!b && m === 'GET') return listarReservas(request, env);
    if (!b && m === 'POST') return criarReserva(request, env);
    if (b && !c && m === 'DELETE') return cancelarReserva(request, env, b);
  }
  if (a === 'admin') {
    if (b === 'moradores' && !c && m === 'GET') return adminListar(request, env);
    if (b === 'moradores' && c && d === 'status' && m === 'POST') return adminStatus(request, env, c);
    if (b === 'moradores' && c && !d && m === 'DELETE') return adminExcluir(request, env, c);
    if (b === 'senha' && m === 'POST') return adminTrocarSenha(request, env);
    if (b === 'config' && m === 'GET') return adminLerConfig(request, env);
    if (b === 'config' && m === 'POST') return adminSalvarConfig(request, env);
  }
  falha(404, 'ROTA_INEXISTENTE', 'Rota não encontrada.');
}

export default {
  async fetch(request, env) {
    const cors = cabecalhosCors(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const partes = new URL(request.url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    try {
      const r = await rotear(request, env, partes);
      return json(r.corpo, r.status || 200, cors);
    } catch (e) {
      if (e instanceof ErroHttp) return json({ codigo: e.codigo, mensagem: e.message }, e.status, cors);
      console.error(e);
      return json({ codigo: 'ERRO_INTERNO', mensagem: 'Erro no servidor. Tente novamente em instantes.' }, 500, cors);
    }
  },
};
