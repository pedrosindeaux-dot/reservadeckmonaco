/* ==========================================================================
   admin.js — Painel do administrador (somente gestão de cadastros)
   Depende de: api.js, ui.js
   ========================================================================== */
(function () {
  'use strict';

  const { Admin, ErroApi } = DeckApi;
  const { APARTAMENTOS, escapar, mascararTelefone, toast, erroCampo, limparForm, alerta, carregando, ligarModais } = UI;

  const $ = (s) => document.querySelector(s);
  const el = {
    carregandoTela: $('#tela-carregando'),
    acesso: $('#tela-acesso'),
    app: $('#app'),
    usuario: $('#usuario'),
    usuarioNome: $('#usuario-nome'),
    sair: $('#btn-sair'),
    trocarSenha: $('#btn-trocar-senha'),

    formLogin: $('#form-login'),
    loginUsuario: $('#login-usuario'),
    loginSenha: $('#login-senha'),
    loginAlerta: $('#login-alerta'),
    loginBtn: $('#login-btn'),

    lista: $('#lista'),
    busca: $('#busca'),
    atualizar: $('#btn-atualizar'),
    cont: {
      pendente: $('#cont-pendente'),
      aprovado: $('#cont-aprovado'),
      bloqueado: $('#cont-bloqueado'),
      sem: $('#cont-sem'),
    },

    modalConfirmar: $('#modal-confirmar'),
    formConfirmar: $('#form-confirmar'),
    confirmarTopo: $('#confirmar-topo'),
    confirmarTitulo: $('#confirmar-titulo'),
    confirmarTexto: $('#confirmar-texto'),
    confirmarAlerta: $('#confirmar-alerta'),
    confirmarBtn: $('#confirmar-btn'),

    modalSenha: $('#modal-senha'),
    formSenha: $('#form-senha'),
    senhaAtual: $('#senha-atual'),
    senhaNova: $('#senha-nova'),
    senhaNova2: $('#senha-nova2'),
    senhaAlerta: $('#senha-alerta'),
    senhaBtn: $('#senha-btn'),

    formPeriodo: $('#form-periodo'),
    selMeses: $('#sel-meses'),
    salvarPeriodo: $('#btn-salvar-periodo'),
    previaPeriodo: $('#previa-periodo'),
  };

  const estado = { moradores: [], filtro: 'todos', busca: '', acaoPendente: null, config: null };

  /* ---------- Telas ---------- */
  function mostrarTela(qual) {
    document.body.classList.remove('carregando-app');
    el.carregandoTela.hidden = qual !== 'carregando';
    el.acesso.hidden = qual !== 'acesso';
    el.app.hidden = qual !== 'app';
    el.usuario.hidden = qual !== 'app';
  }

  async function entrarNoPainel(usuario) {
    el.usuarioNome.textContent = usuario;
    mostrarTela('app');
    await Promise.all([carregar(), carregarConfig()]);
  }

  /* ---------- Login ---------- */
  async function aoEntrar(ev) {
    ev.preventDefault();
    limparForm(el.formLogin);
    alerta(el.loginAlerta, null);
    const usuario = el.loginUsuario.value.trim();
    const senha = el.loginSenha.value;
    if (!usuario) { erroCampo(el.loginUsuario, 'Informe o usuário.'); return; }
    if (!senha) { erroCampo(el.loginSenha, 'Informe a senha.'); return; }
    carregando(el.loginBtn, true);
    try {
      const u = await Admin.entrar(usuario, senha);
      el.formLogin.reset();
      await entrarNoPainel(u);
    } catch (e) {
      alerta(el.loginAlerta, e.message, 'erro');
    } finally {
      carregando(el.loginBtn, false);
    }
  }

  async function aoSair() {
    await Admin.sair();
    mostrarTela('acesso');
    toast('Sessão administrativa encerrada.', 'info');
  }

  /* ---------- Dados ---------- */
  async function carregar() {
    el.atualizar.classList.add('girando');
    try {
      estado.moradores = await Admin.listar();
      render();
    } catch (e) {
      if (e.status !== 401) toast(e.message, 'erro');
    } finally {
      el.atualizar.classList.remove('girando');
    }
  }

  const dataHora = (iso) => iso
    ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';

  const ROTULO = { pendente: 'Pendente', aprovado: 'Aprovado', bloqueado: 'Bloqueado' };

  function itemMorador(m) {
    const tel = mascararTelefone(m.telefone);
    const zap = `https://wa.me/55${m.telefone}`;
    const acoes = {
      pendente: `
        <button class="btn btn--sucesso btn--peq" data-acao="aprovar" data-id="${m.id}" type="button">Aprovar</button>
        <button class="btn btn--perigo-suave btn--peq" data-acao="recusar" data-id="${m.id}" type="button">Recusar</button>`,
      aprovado: `
        <button class="btn btn--aviso-suave btn--peq" data-acao="bloquear" data-id="${m.id}" type="button">Bloquear</button>
        <button class="btn btn--perigo-suave btn--peq" data-acao="excluir" data-id="${m.id}" type="button">Excluir</button>`,
      bloqueado: `
        <button class="btn btn--sucesso btn--peq" data-acao="reativar" data-id="${m.id}" type="button">Reativar</button>
        <button class="btn btn--perigo-suave btn--peq" data-acao="excluir" data-id="${m.id}" type="button">Excluir</button>`,
    }[m.status];

    return `
      <li class="morador morador--${m.status}">
        <div class="morador__apto"><small>Apto</small><strong>${escapar(m.apartamento)}</strong></div>
        <div class="morador__dados">
          <div class="morador__linha1">
            <strong class="morador__nome">${escapar(m.nome)}</strong>
            <span class="status status--${m.status}">${ROTULO[m.status]}</span>
          </div>
          <div class="morador__linha2">
            <a href="${zap}" target="_blank" rel="noopener" class="morador__tel" title="Abrir no WhatsApp">${escapar(tel)}</a>
            <span>· Cadastro em ${dataHora(m.criadoEm)}</span>
            ${m.aprovadoEm ? `<span>· Aprovado em ${dataHora(m.aprovadoEm)}</span>` : ''}
          </div>
        </div>
        <div class="morador__acoes">${acoes}</div>
      </li>`;
  }

  function render() {
    const cont = { pendente: 0, aprovado: 0, bloqueado: 0 };
    estado.moradores.forEach((m) => { cont[m.status]++; });
    const cadastrados = new Set(estado.moradores.map((m) => m.apartamento));
    const semCadastro = APARTAMENTOS.filter((a) => !cadastrados.has(a)).sort((a, b) => Number(a) - Number(b));

    el.cont.pendente.textContent = cont.pendente;
    el.cont.aprovado.textContent = cont.aprovado;
    el.cont.bloqueado.textContent = cont.bloqueado;
    el.cont.sem.textContent = semCadastro.length;
    document.title = cont.pendente ? `(${cont.pendente}) Administração · Deck` : 'Administração · Deck do Edifício Mônaco';

    document.querySelectorAll('.filtro').forEach((b) => b.classList.toggle('filtro--ativo', b.dataset.filtro === estado.filtro));

    const termo = estado.busca.toLowerCase();

    if (estado.filtro === 'sem') {
      const aptos = semCadastro.filter((a) => a.includes(termo));
      el.lista.innerHTML = aptos.length
        ? `<li class="aptos-livres">${aptos.map((a) => `<span class="apto-chip">${a}</span>`).join('')}</li>`
        : '<li class="vazio vazio--grande">Todos os apartamentos já têm cadastro.</li>';
      return;
    }

    const lista = estado.moradores.filter((m) =>
      (estado.filtro === 'todos' || m.status === estado.filtro) &&
      (!termo || m.nome.toLowerCase().includes(termo) || m.apartamento.includes(termo)));

    if (!lista.length) {
      const msg = estado.moradores.length === 0
        ? 'Nenhum morador se cadastrou ainda. Divulgue o link do site no grupo do condomínio.'
        : estado.filtro === 'pendente' ? 'Nenhum cadastro aguardando aprovação. 🎉' : 'Nenhum cadastro encontrado.';
      el.lista.innerHTML = `<li class="vazio vazio--grande">${msg}</li>`;
      return;
    }
    el.lista.innerHTML = lista.map(itemMorador).join('');
  }

  /* ---------- Ações ---------- */
  const ACOES = {
    aprovar: {
      titulo: (m) => `Aprovar Apto ${m.apartamento}`,
      texto: (m) => `${m.nome} poderá entrar no site e reservar o deck em nome do apto ${m.apartamento}.`,
      botao: 'Aprovar', classe: 'btn--sucesso', topo: '',
      fazer: (m) => Admin.definirStatus(m.id, 'aprovado'),
      ok: (m) => `Cadastro do apto ${m.apartamento} aprovado.`,
      direto: true,
    },
    reativar: {
      titulo: (m) => `Reativar Apto ${m.apartamento}`,
      texto: (m) => `${m.nome} voltará a ter acesso ao site.`,
      botao: 'Reativar', classe: 'btn--sucesso', topo: '',
      fazer: (m) => Admin.definirStatus(m.id, 'aprovado'),
      ok: (m) => `Acesso do apto ${m.apartamento} reativado.`,
      direto: true,
    },
    bloquear: {
      titulo: (m) => `Bloquear Apto ${m.apartamento}`,
      texto: (m) => `${m.nome} será desconectado e não poderá mais entrar nem reservar. As reservas já feitas continuam no calendário. Você pode reativar depois.`,
      botao: 'Bloquear', classe: 'btn--aviso', topo: 'modal__topo--aviso',
      fazer: (m) => Admin.definirStatus(m.id, 'bloqueado'),
      ok: (m) => `Apto ${m.apartamento} bloqueado.`,
    },
    recusar: {
      titulo: (m) => `Recusar cadastro do Apto ${m.apartamento}`,
      texto: (m) => `O cadastro de ${m.nome} será apagado e o apto ${m.apartamento} ficará livre para um novo cadastro.`,
      botao: 'Recusar e apagar', classe: 'btn--perigo', topo: 'modal__topo--ocupado',
      fazer: (m) => Admin.excluir(m.id),
      ok: (m) => `Cadastro do apto ${m.apartamento} recusado.`,
    },
    excluir: {
      titulo: (m) => `Excluir cadastro do Apto ${m.apartamento}`,
      texto: (m) => `O cadastro de ${m.nome} será apagado, as reservas futuras do apto ${m.apartamento} serão canceladas e o apartamento ficará livre para um novo cadastro (ex.: mudança de morador ou senha esquecida).`,
      botao: 'Excluir', classe: 'btn--perigo', topo: 'modal__topo--ocupado',
      fazer: (m) => Admin.excluir(m.id),
      ok: (m) => `Cadastro do apto ${m.apartamento} excluído.`,
    },
  };

  async function executar(acao, m, botao) {
    carregando(botao, true);
    try {
      await acao.fazer(m);
      toast(acao.ok(m), 'sucesso');
      await carregar();
      return true;
    } catch (e) {
      toast(e.message, 'erro');
      return false;
    } finally {
      carregando(botao, false);
    }
  }

  function aoClicarLista(ev) {
    const b = ev.target.closest('[data-acao]');
    if (!b) return;
    const m = estado.moradores.find((x) => x.id === b.dataset.id);
    const acao = ACOES[b.dataset.acao];
    if (!m || !acao) return;

    if (acao.direto) { executar(acao, m, b); return; }

    estado.acaoPendente = { acao, m };
    alerta(el.confirmarAlerta, null);
    el.confirmarTitulo.textContent = acao.titulo(m);
    el.confirmarTexto.textContent = acao.texto(m);
    el.confirmarBtn.textContent = acao.botao;
    el.confirmarBtn.className = `btn ${acao.classe}`;
    el.confirmarTopo.className = `modal__topo ${acao.topo}`;
    el.modalConfirmar.showModal();
  }

  async function aoConfirmar(ev) {
    ev.preventDefault();
    const p = estado.acaoPendente;
    if (!p) return;
    if (await executar(p.acao, p.m, el.confirmarBtn)) el.modalConfirmar.close();
  }

  /* ---------- Período de reservas ---------- */
  const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  /** Mês/ano final para N meses à frente, a partir de 'hoje' (AAAA-MM-DD do servidor) */
  function mesFinal(hoje, n) {
    const [a, m] = hoje.split('-').map(Number);
    const idx = (m - 1) + n;
    return `${MESES_PT[idx % 12]} de ${a + Math.floor(idx / 12)}`;
  }
  const rotuloMeses = (n) => n === 0 ? 'Somente o mês atual' : `Mês atual + ${n} ${n === 1 ? 'mês' : 'meses'}`;

  function renderConfig() {
    const c = estado.config;
    if (!c) return;
    el.selMeses.innerHTML = Array.from({ length: c.maximo + 1 }, (_, n) =>
      `<option value="${n}"${n === c.mesesAntecedencia ? ' selected' : ''}>${rotuloMeses(n)} (até ${mesFinal(c.hoje, n)})</option>`).join('');
    atualizarPrevia();
  }

  function atualizarPrevia() {
    const c = estado.config;
    const n = Number(el.selMeses.value);
    const mudou = n !== c.mesesAntecedencia;
    el.salvarPeriodo.disabled = !mudou;
    el.previaPeriodo.classList.toggle('config-periodo__previa--mudou', mudou);
    el.previaPeriodo.textContent = mudou
      ? `Ao salvar, os moradores poderão reservar até ${mesFinal(c.hoje, n)}.` +
        (n < c.mesesAntecedencia ? ' Reservas já feitas depois desse mês continuam valendo.' : '')
      : `Hoje os moradores podem reservar até ${mesFinal(c.hoje, c.mesesAntecedencia)}.`;
  }

  async function carregarConfig() {
    try {
      estado.config = await Admin.lerConfig();
      renderConfig();
    } catch (e) {
      if (e.status !== 401) toast(e.message, 'erro');
    }
  }

  async function aoSalvarPeriodo(ev) {
    ev.preventDefault();
    const n = Number(el.selMeses.value);
    carregando(el.salvarPeriodo, true);
    try {
      await Admin.salvarConfig(n);
      estado.config.mesesAntecedencia = n;
      atualizarPrevia();
      toast(`Período atualizado: reservas abertas até ${mesFinal(estado.config.hoje, n)}.`, 'sucesso');
    } catch (e) {
      toast(e.message, 'erro');
    } finally {
      carregando(el.salvarPeriodo, false);
      atualizarPrevia();
    }
  }

  /* ---------- Trocar senha ---------- */
  function abrirSenha() {
    el.formSenha.reset();
    limparForm(el.formSenha);
    alerta(el.senhaAlerta, null);
    el.modalSenha.showModal();
  }
  async function aoTrocarSenha(ev) {
    ev.preventDefault();
    limparForm(el.formSenha);
    alerta(el.senhaAlerta, null);
    if (!el.senhaAtual.value) { erroCampo(el.senhaAtual, 'Informe a senha atual.'); return; }
    if (el.senhaNova.value.length < 8) { erroCampo(el.senhaNova, 'Mínimo de 8 caracteres.'); return; }
    if (el.senhaNova.value !== el.senhaNova2.value) { erroCampo(el.senhaNova2, 'As senhas não conferem.'); return; }
    carregando(el.senhaBtn, true);
    try {
      await Admin.trocarSenha(el.senhaAtual.value, el.senhaNova.value);
      el.modalSenha.close();
      toast('Senha alterada. Outras sessões do administrador foram encerradas.', 'sucesso');
    } catch (e) {
      if (e.codigo === 'SENHA_ATUAL_ERRADA') erroCampo(el.senhaAtual, e.message);
      alerta(el.senhaAlerta, e.message, 'erro');
    } finally {
      carregando(el.senhaBtn, false);
    }
  }

  /* ---------- Início ---------- */
  function ligarEventos() {
    ligarModais();
    el.formLogin.addEventListener('submit', aoEntrar);
    el.sair.addEventListener('click', aoSair);
    el.trocarSenha.addEventListener('click', abrirSenha);
    el.formSenha.addEventListener('submit', aoTrocarSenha);
    el.formConfirmar.addEventListener('submit', aoConfirmar);
    el.lista.addEventListener('click', aoClicarLista);
    el.selMeses.addEventListener('change', atualizarPrevia);
    el.formPeriodo.addEventListener('submit', aoSalvarPeriodo);
    el.atualizar.addEventListener('click', carregar);
    el.busca.addEventListener('input', () => { estado.busca = el.busca.value.trim(); render(); });
    document.querySelectorAll('[data-filtro]').forEach((b) =>
      b.addEventListener('click', () => { estado.filtro = b.dataset.filtro; render(); }));

    window.addEventListener('sessao-expirada', () => {
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      mostrarTela('acesso');
      toast('Sessão administrativa expirada. Entre novamente.', 'aviso');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !el.app.hidden) carregar();
    });
  }

  async function iniciar() {
    ligarEventos();
    if (!Admin.logado()) { mostrarTela('acesso'); return; }
    mostrarTela('carregando');
    try {
      const s = await Admin.sessao();
      if (s.tipo === 'admin') return entrarNoPainel(s.usuario);
    } catch (e) {
      if (!(e instanceof ErroApi) || e.status !== 401) toast(e.message, 'erro');
    }
    mostrarTela('acesso');
  }

  document.addEventListener('DOMContentLoaded', iniciar);
})();
