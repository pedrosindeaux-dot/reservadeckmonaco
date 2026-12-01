/* ==========================================================================
   script.js — Área do morador (login, cadastro e calendário)
   Edifício Mônaco · Reserva do Deck
   Depende de: feriados.js, api.js, ui.js
   ========================================================================== */
(function () {
  'use strict';

  const CONFIG = {
    intervaloDias: 15,   // o período de reservas (meses à frente) vem do servidor, definido pelo administrador
  };

  const { Morador, ErroApi } = DeckApi;
  const {
    escapar, validarApto, validarTelefone, toast, erroCampo, okCampo,
    limparForm, alerta, carregando, aplicarMascaras, ligarModais,
  } = UI;

  /* ------------------------------------------------------------------------
   * Datas (chaves 'AAAA-MM-DD', horário local)
   * ---------------------------------------------------------------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const chave = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const deChave = (k) => { const [a, m, d] = k.split('-').map(Number); return new Date(a, m - 1, d); };
  const diaAbs = (k) => { const [a, m, d] = k.split('-').map(Number); return Date.UTC(a, m - 1, d) / 86400000; };
  const somarDias = (k, n) => { const d = deChave(k); d.setDate(d.getDate() + n); return chave(d); };
  const hojeKey = () => chave(new Date());
  const formatar = (k) => deChave(k).toLocaleDateString('pt-BR');
  const formatarLongo = (k) =>
    deChave(k).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const fimDoMes = (k) => { const d = deChave(k); return chave(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  /** Último dia reservável — definido pelo administrador (padrão: fim do mês atual até carregar) */
  const limiteKey = () => estado.limite || fimDoMes(hojeKey());
  const mesAnoTexto = (k) => deChave(k).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  /* ------------------------------------------------------------------------
   * Estado
   * ---------------------------------------------------------------------- */
  const estado = {
    morador: null,            // { nome, apartamento }
    reservas: [],
    porData: new Map(),
    limite: null,             // 'AAAA-MM-DD' vindo do servidor
    ano: 0,
    mes: 0,
    dataSelecionada: null,
    reservaSelecionada: null,
  };

  const $ = (s) => document.querySelector(s);
  const el = {
    carregandoTela: $('#tela-carregando'),
    acesso: $('#tela-acesso'),
    app: $('#app'),
    usuario: $('#usuario'),
    usuarioNome: $('#usuario-nome'),
    usuarioApto: $('#usuario-apto'),
    sair: $('#btn-sair'),

    formEntrar: $('#form-entrar'),
    entrarApto: $('#entrar-apto'),
    entrarSenha: $('#entrar-senha'),
    entrarAlerta: $('#entrar-alerta'),
    entrarBtn: $('#entrar-btn'),

    formCadastrar: $('#form-cadastrar'),
    cadNome: $('#cad-nome'),
    cadApto: $('#cad-apto'),
    cadTel: $('#cad-tel'),
    cadSenha: $('#cad-senha'),
    cadSenha2: $('#cad-senha2'),
    cadAlerta: $('#cadastrar-alerta'),
    cadBtn: $('#cadastrar-btn'),
    cadEnviado: $('#cadastro-enviado'),

    grade: $('#grade'),
    titulo: $('#titulo-mes'),
    anterior: $('#btn-anterior'),
    proximo: $('#btn-proximo'),
    hoje: $('#btn-hoje'),
    proximas: $('#lista-proximas'),
    feriadosMes: $('#lista-feriados'),
    avisoLimite: $('#aviso-limite'),

    modalReserva: $('#modal-reserva'),
    formReserva: $('#form-reserva'),
    reservaData: $('#reserva-data'),
    reservaTag: $('#reserva-tag'),
    reservaApto: $('#reserva-apto'),
    reservaAlerta: $('#reserva-alerta'),
    reservaBtn: $('#reserva-confirmar'),

    modalDetalhe: $('#modal-detalhe'),
    formDetalhe: $('#form-detalhe'),
    detalheTopo: $('#detalhe-topo'),
    detalheTitulo: $('#detalhe-titulo'),
    detalheData: $('#detalhe-data'),
    detalheApto: $('#detalhe-apto'),
    detalheInfo: $('#detalhe-info'),
    detalheAlerta: $('#detalhe-alerta'),
    detalheCancelar: $('#detalhe-cancelar'),
  };

  /* ------------------------------------------------------------------------
   * Telas
   * ---------------------------------------------------------------------- */
  function mostrarTela(qual) {
    document.body.classList.remove('carregando-app');
    el.carregandoTela.hidden = qual !== 'carregando';
    el.acesso.hidden = qual !== 'acesso';
    el.app.hidden = qual !== 'app';
    el.usuario.hidden = qual !== 'app';
  }

  function trocarAba(aba) {
    document.querySelectorAll('.aba').forEach((b) => {
      const ativa = b.dataset.aba === aba;
      b.classList.toggle('aba--ativa', ativa);
      b.setAttribute('aria-selected', String(ativa));
    });
    el.formEntrar.hidden = aba !== 'entrar';
    el.formCadastrar.hidden = aba !== 'cadastrar';
    el.cadEnviado.hidden = true;
    document.querySelector('.abas').hidden = false;
    alerta(el.entrarAlerta, null);
    alerta(el.cadAlerta, null);
  }

  async function entrarNoApp(morador) {
    estado.morador = morador;
    el.usuarioNome.textContent = morador.nome.split(' ')[0];
    el.usuarioApto.textContent = `Apto ${morador.apartamento}`;
    const h = new Date();
    estado.ano = h.getFullYear();
    estado.mes = h.getMonth();
    mostrarTela('app');
    await recarregar();
    renderTudo();
  }

  /* ------------------------------------------------------------------------
   * Login e cadastro
   * ---------------------------------------------------------------------- */
  async function aoEntrar(ev) {
    ev.preventDefault();
    limparForm(el.formEntrar);
    alerta(el.entrarAlerta, null);
    const vApto = validarApto(el.entrarApto.value);
    if (!vApto.ok) { erroCampo(el.entrarApto, vApto.msg); return; }
    if (!el.entrarSenha.value) { erroCampo(el.entrarSenha, 'Informe sua senha.'); return; }

    carregando(el.entrarBtn, true);
    try {
      const morador = await Morador.entrar(vApto.valor, el.entrarSenha.value);
      el.formEntrar.reset();
      await entrarNoApp(morador);
      toast(`Bem-vindo(a), ${morador.nome.split(' ')[0]}!`, 'sucesso');
    } catch (e) {
      const tipo = e.codigo === 'CADASTRO_PENDENTE' ? 'aviso' : 'erro';
      alerta(el.entrarAlerta, e.message, tipo);
    } finally {
      carregando(el.entrarBtn, false);
    }
  }

  async function aoCadastrar(ev) {
    ev.preventDefault();
    limparForm(el.formCadastrar);
    alerta(el.cadAlerta, null);

    const nome = el.cadNome.value.trim().replace(/\s+/g, ' ');
    const vApto = validarApto(el.cadApto.value);
    const vTel = validarTelefone(el.cadTel.value);
    const senha = el.cadSenha.value;
    let ok = true;

    if (nome.length < 3) { erroCampo(el.cadNome, 'Informe seu nome completo.'); ok = false; }
    if (!vApto.ok) { erroCampo(el.cadApto, vApto.msg); ok = false; }
    if (!vTel.ok) { erroCampo(el.cadTel, vTel.msg); ok = false; }
    if (senha.length < 6) { erroCampo(el.cadSenha, 'Mínimo de 6 caracteres.'); ok = false; }
    else if (senha !== el.cadSenha2.value) { erroCampo(el.cadSenha2, 'As senhas não conferem.'); ok = false; }
    if (!ok) return;

    carregando(el.cadBtn, true);
    try {
      await Morador.cadastrar({ nome, apartamento: vApto.valor, telefone: vTel.valor, senha });
      el.formCadastrar.reset();
      el.formCadastrar.hidden = true;
      document.querySelector('.abas').hidden = true;
      el.cadEnviado.hidden = false;
      el.entrarApto.value = vApto.valor;
    } catch (e) {
      if (e.codigo === 'APTO_JA_CADASTRADO' || e.codigo === 'APTO_INVALIDO') erroCampo(el.cadApto, 'Verifique o apartamento.');
      if (e.codigo === 'TELEFONE_INVALIDO') erroCampo(el.cadTel, e.message);
      if (e.codigo === 'NOME_INVALIDO') erroCampo(el.cadNome, e.message);
      if (e.codigo === 'SENHA_FRACA') erroCampo(el.cadSenha, e.message);
      alerta(el.cadAlerta, e.message, 'erro');
    } finally {
      carregando(el.cadBtn, false);
    }
  }

  async function aoSair() {
    await Morador.sair();
    estado.morador = null;
    estado.reservas = [];
    trocarAba('entrar');
    mostrarTela('acesso');
    toast('Você saiu da sua conta.', 'info');
  }

  /* ------------------------------------------------------------------------
   * Reservas
   * ---------------------------------------------------------------------- */
  async function recarregar() {
    try {
      const r = await Morador.listarReservas();
      estado.reservas = r.reservas || [];
      estado.limite = r.limite || null;
      // Se o administrador reduziu o período, volta para o último mês permitido
      const lim = deChave(limiteKey());
      if (estado.ano > lim.getFullYear() || (estado.ano === lim.getFullYear() && estado.mes > lim.getMonth())) {
        estado.ano = lim.getFullYear();
        estado.mes = lim.getMonth();
      }
    } catch (e) {
      if (e.status !== 401) toast(e.message, 'erro');
      estado.reservas = [];
    }
    estado.porData = new Map(estado.reservas.map((r) => [r.data, r]));
  }

  const ehMinha = (r) => estado.morador && r.apartamento === estado.morador.apartamento;

  function statusData(k) {
    const hoje = hojeKey();
    const feriado = Feriados.obter(k);
    const dow = deChave(k).getDay();
    const reserva = estado.porData.get(k);
    if (reserva) return { tipo: 'reservada', reserva, feriado, passada: k < hoje, minha: ehMinha(reserva) };
    if (k < hoje) return { tipo: 'passada', feriado };
    if (dow !== 0 && dow !== 6 && !feriado) return { tipo: 'bloqueada' };
    if (k > limiteKey()) return { tipo: 'fora', feriado };
    return { tipo: 'livre', feriado };
  }

  /** Regra dos 15 dias (prévia no navegador; o servidor confere de novo) */
  function conflitoIntervalo(apto, k) {
    const alvo = diaAbs(k);
    return estado.reservas
      .filter((r) => r.apartamento === apto && r.data !== k)
      .sort((a, b) => Math.abs(diaAbs(a.data) - alvo) - Math.abs(diaAbs(b.data) - alvo))
      .find((r) => Math.abs(diaAbs(r.data) - alvo) < CONFIG.intervaloDias) || null;
  }
  function mensagemIntervalo(apto, conflito, k) {
    const n = CONFIG.intervaloDias;
    const base = `O apto ${apto} já tem reserva em ${formatar(conflito.data)}. Cada apartamento pode reservar 1 vez a cada ${n} dias`;
    const depois = formatar(somarDias(conflito.data, n));
    return k < conflito.data
      ? `${base}: escolha uma data até ${formatar(somarDias(conflito.data, -n))} ou a partir de ${depois}.`
      : `${base}: a próxima reserva só é possível a partir de ${depois}.`;
  }

  const MOTIVO_BLOQUEIO = {
    passada: 'Data passada — não é possível reservar.',
    bloqueada: 'Dia útil bloqueado: o deck só pode ser reservado aos sábados, domingos e feriados.',
    get fora() { return `As reservas estão abertas somente até ${formatar(limiteKey())} (${mesAnoTexto(limiteKey())}).`; },
  };

  /* ------------------------------------------------------------------------
   * Renderização
   * ---------------------------------------------------------------------- */
  function descrever(k, st) {
    const base = capital(formatarLongo(k));
    const fer = st.feriado ? ` — ${st.feriado.nome}` : '';
    switch (st.tipo) {
      case 'reservada': return `${base}${fer}. ${st.minha ? 'Sua reserva.' : `Reservado pelo apartamento ${st.reserva.apartamento}.`}`;
      case 'livre': return `${base}${fer}. Disponível para reserva.`;
      case 'passada': return `${base}. Data passada.`;
      case 'fora': return `${base}. Fora do prazo de antecedência.`;
      default: return `${base}. Dia útil, indisponível.`;
    }
  }

  function renderCalendario() {
    const { ano, mes } = estado;
    el.titulo.textContent = capital(new Date(ano, mes, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
    const hoje = hojeKey();
    const primeiroDow = new Date(ano, mes, 1).getDay();
    const diasNoMes = new Date(ano, mes + 1, 0).getDate();
    const frag = document.createDocumentFragment();

    for (let i = 0; i < primeiroDow; i++) {
      const v = document.createElement('div');
      v.className = 'dia dia--vazio';
      v.setAttribute('aria-hidden', 'true');
      frag.append(v);
    }

    for (let d = 1; d <= diasNoMes; d++) {
      const k = `${ano}-${pad(mes + 1)}-${pad(d)}`;
      const st = statusData(k);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dia dia--${st.tipo}`;
      if (st.feriado) btn.classList.add('dia--feriado');
      if (st.minha) btn.classList.add('dia--minha');
      if (st.passada) btn.classList.add('dia--passada-reservada');
      if (k === hoje) btn.classList.add('dia--hoje');
      btn.dataset.data = k;

      let html = `<span class="dia__num">${d}</span>`;
      if (st.tipo === 'reservada') {
        html += st.minha
          ? '<span class="dia__info dia__info--apto">Sua<span class="so-largo"> reserva</span></span>'
          : `<span class="dia__info dia__info--apto"><span class="so-largo">Apto </span>${escapar(st.reserva.apartamento)}</span>`;
      } else if (st.feriado) {
        html += `<span class="dia__info dia__info--feriado" title="${escapar(st.feriado.nome)}">${escapar(st.feriado.nome)}</span>`;
      }
      btn.innerHTML = html;
      btn.setAttribute('aria-label', descrever(k, st));
      if (['bloqueada', 'passada', 'fora'].includes(st.tipo)) btn.setAttribute('aria-disabled', 'true');
      frag.append(btn);
    }
    el.grade.replaceChildren(frag);

    const h = new Date();
    el.anterior.disabled = ano < h.getFullYear() || (ano === h.getFullYear() && mes <= h.getMonth());
    const lim = deChave(limiteKey());
    el.proximo.disabled = ano > lim.getFullYear() || (ano === lim.getFullYear() && mes >= lim.getMonth());
    el.hoje.hidden = ano === h.getFullYear() && mes === h.getMonth();
  }

  function renderProximas() {
    const hoje = hojeKey();
    const prox = estado.reservas.filter((r) => r.data >= hoje).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 8);
    if (!prox.length) {
      el.proximas.innerHTML = '<li class="vazio">Nenhuma reserva agendada. O deck está livre!</li>';
      return;
    }
    el.proximas.innerHTML = prox.map((r) => {
      const d = deChave(r.data);
      const sem = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      const fer = Feriados.obter(r.data);
      const minha = ehMinha(r);
      return `<li>
        <button type="button" class="proxima${minha ? ' proxima--minha' : ''}" data-data="${r.data}">
          <span class="proxima__data"><strong>${pad(d.getDate())}</strong><small>${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small></span>
          <span class="proxima__texto"><strong>${minha ? 'Sua reserva' : `Apto ${escapar(r.apartamento)}`}</strong><small>${capital(sem)}${fer ? ' · ' + escapar(fer.nome) : ''}</small></span>
        </button>
      </li>`;
    }).join('');
  }

  function renderFeriadosMes() {
    const lista = Feriados.listarMes(estado.ano, estado.mes);
    if (!lista.length) { el.feriadosMes.innerHTML = '<li class="vazio">Sem feriados neste mês.</li>'; return; }
    const rotulo = { nacional: 'Nacional', estadual: 'Ceará', movel: 'Móvel', extra: 'Extra' };
    el.feriadosMes.innerHTML = lista.map((f) => `
      <li>
        <span class="feriado__dia">${formatar(f.data).slice(0, 5)}</span>
        <span class="feriado__nome">${escapar(f.nome)}</span>
        <span class="selo selo--${f.tipo}">${rotulo[f.tipo] || f.tipo}</span>
      </li>`).join('');
  }

  function renderLimite() {
    const lim = limiteKey();
    const soEsteMes = fimDoMes(hojeKey()) === lim;
    el.avisoLimite.innerHTML = soEsteMes
      ? 'Reservas abertas somente para <strong>este mês</strong>.'
      : `Reservas abertas até <strong>${escapar(mesAnoTexto(lim))}</strong>.`;
  }

  function renderTudo() {
    renderLimite();
    renderCalendario();
    renderProximas();
    renderFeriadosMes();
  }

  function irParaMes(k) {
    const d = deChave(k);
    estado.ano = d.getFullYear();
    estado.mes = d.getMonth();
    renderTudo();
  }
  function destacar(k) {
    const cel = el.grade.querySelector(`[data-data="${k}"]`);
    if (!cel) return;
    cel.classList.add('dia--pulso');
    setTimeout(() => cel.classList.remove('dia--pulso'), 1600);
  }

  /* ------------------------------------------------------------------------
   * Modais
   * ---------------------------------------------------------------------- */
  function abrirReserva(k, st) {
    estado.dataSelecionada = k;
    alerta(el.reservaAlerta, null);
    el.reservaData.textContent = capital(formatarLongo(k));
    el.reservaTag.textContent = st.feriado ? `Feriado · ${st.feriado.nome}` : 'Fim de semana';
    el.reservaTag.className = `tag ${st.feriado ? 'tag--feriado' : 'tag--fds'}`;
    el.reservaApto.textContent = `Apto ${estado.morador.apartamento}`;

    const c = conflitoIntervalo(estado.morador.apartamento, k);
    el.reservaBtn.disabled = !!c;
    if (c) alerta(el.reservaAlerta, mensagemIntervalo(estado.morador.apartamento, c, k), 'aviso');
    el.modalReserva.showModal();
  }

  async function confirmarReserva(ev) {
    ev.preventDefault();
    const k = estado.dataSelecionada;
    alerta(el.reservaAlerta, null);
    carregando(el.reservaBtn, true);
    try {
      await Morador.reservar(k);
      await recarregar();
      el.modalReserva.close();
      renderTudo();
      destacar(k);
      toast(`Reserva confirmada para ${formatar(k)}!`, 'sucesso');
    } catch (e) {
      alerta(el.reservaAlerta, e.message, e.codigo === 'INTERVALO_15_DIAS' ? 'aviso' : 'erro');
      if (e.codigo === 'DATA_OCUPADA') { await recarregar(); renderTudo(); }
    } finally {
      carregando(el.reservaBtn, false);
    }
  }

  function abrirDetalhe(k, st) {
    estado.reservaSelecionada = st.reserva;
    alerta(el.detalheAlerta, null);
    el.detalheData.textContent = capital(formatarLongo(k));
    el.detalheTopo.classList.toggle('modal__topo--minha', st.minha);
    el.detalheTitulo.textContent = st.minha ? 'Sua reserva' : 'Data reservada';
    el.detalheApto.textContent = `Apto ${st.reserva.apartamento}`;

    const podeCancelar = st.minha && !st.passada;
    el.detalheCancelar.hidden = !podeCancelar;
    el.detalheInfo.textContent = st.minha
      ? (st.passada ? 'Esta reserva já aconteceu.' : 'Não vai mais usar o deck neste dia? Cancele para liberar a data para os vizinhos.')
      : 'Esta data já está reservada por outro apartamento. Somente quem reservou pode cancelar.';
    el.modalDetalhe.showModal();
  }

  async function confirmarCancelamento(ev) {
    ev.preventDefault();
    const r = estado.reservaSelecionada;
    if (!r) return;
    carregando(el.detalheCancelar, true);
    try {
      await Morador.cancelar(r.id);
      await recarregar();
      el.modalDetalhe.close();
      renderTudo();
      destacar(r.data);
      toast(`Reserva cancelada. O dia ${formatar(r.data)} está livre novamente.`, 'sucesso');
    } catch (e) {
      alerta(el.detalheAlerta, e.message, 'erro');
    } finally {
      carregando(el.detalheCancelar, false);
    }
  }

  function aoClicarData(k) {
    const st = statusData(k);
    if (st.tipo === 'reservada') return abrirDetalhe(k, st);
    if (st.tipo === 'livre') return abrirReserva(k, st);
    toast(MOTIVO_BLOQUEIO[st.tipo], 'info');
    const cel = el.grade.querySelector(`[data-data="${k}"]`);
    if (cel) { cel.classList.remove('dia--negado'); void cel.offsetWidth; cel.classList.add('dia--negado'); }
  }

  function mudarMes(delta) {
    const d = new Date(estado.ano, estado.mes + delta, 1);
    estado.ano = d.getFullYear();
    estado.mes = d.getMonth();
    renderTudo();
  }

  /* ------------------------------------------------------------------------
   * Eventos e início
   * ---------------------------------------------------------------------- */
  function ligarEventos() {
    aplicarMascaras();
    ligarModais();

    document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => trocarAba(b.dataset.aba)));
    document.querySelectorAll('[data-ir-aba]').forEach((b) => b.addEventListener('click', () => trocarAba(b.dataset.irAba)));
    el.formEntrar.addEventListener('submit', aoEntrar);
    el.formCadastrar.addEventListener('submit', aoCadastrar);
    el.sair.addEventListener('click', aoSair);

    // Valida enquanto digita (assim a mensagem não some no instante do clique e o botão não “pula”)
    const vivo = (input, validar) => input.addEventListener('input', () => {
      const v = validar(input.value);
      if (v.ok) okCampo(input);
      else if (input.closest('.campo').classList.contains('campo--ok')) input.closest('.campo').classList.remove('campo--ok');
    });
    vivo(el.cadApto, validarApto);
    vivo(el.cadTel, validarTelefone);
    el.cadApto.addEventListener('blur', () => {
      if (!el.cadApto.value) return;
      const v = validarApto(el.cadApto.value);
      if (!v.ok) erroCampo(el.cadApto, v.msg);
    });
    el.cadTel.addEventListener('blur', () => {
      if (!el.cadTel.value) return;
      const v = validarTelefone(el.cadTel.value);
      if (!v.ok) erroCampo(el.cadTel, v.msg);
    });

    el.grade.addEventListener('click', (e) => {
      const b = e.target.closest('.dia[data-data]');
      if (b) aoClicarData(b.dataset.data);
    });
    el.proximas.addEventListener('click', (e) => {
      const b = e.target.closest('[data-data]');
      if (!b) return;
      irParaMes(b.dataset.data);
      destacar(b.dataset.data);
    });
    el.anterior.addEventListener('click', () => mudarMes(-1));
    el.proximo.addEventListener('click', () => mudarMes(1));
    el.hoje.addEventListener('click', () => irParaMes(hojeKey()));

    el.formReserva.addEventListener('submit', confirmarReserva);
    el.formDetalhe.addEventListener('submit', confirmarCancelamento);

    window.addEventListener('sessao-expirada', () => {
      if (!estado.morador) return;
      estado.morador = null;
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      trocarAba('entrar');
      mostrarTela('acesso');
      toast('Sua sessão terminou. Entre novamente.', 'aviso');
    });

    // Atualiza ao voltar para a aba e a cada 60 s
    const atualizar = async () => { if (estado.morador && !document.querySelector('dialog[open]')) { await recarregar(); renderTudo(); } };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizar(); });
    setInterval(atualizar, 60000);
  }

  async function iniciar() {
    ligarEventos();
    if (!Morador.logado()) { mostrarTela('acesso'); return; }
    mostrarTela('carregando');
    try {
      const s = await Morador.sessao();
      if (s.tipo === 'morador') return entrarNoApp(s.morador);
    } catch (e) {
      if (!(e instanceof ErroApi) || e.status !== 401) toast(e.message, 'erro');
    }
    mostrarTela('acesso');
  }

  document.addEventListener('DOMContentLoaded', iniciar);
})();
