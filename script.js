/* ==========================================================================
   script.js — Lógica e interface
   Edifício Mônaco · Reserva do Deck
   Depende de: feriados.js (window.Feriados) e storage.js (window.DeckStore)
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------------
   * Configuração
   * ---------------------------------------------------------------------- */
  const CONFIG = {
    intervaloDias: 15,      // 1 reserva por apartamento a cada 15 dias
    mesesAntecedencia: 12,  // até quantos meses à frente se pode reservar
    apiUrl: 'https://reservadeckmonaco-api.pedrosindeaux.workers.dev',         // ex.: 'https://reservas-monaco.SEU-USUARIO.workers.dev'
  };

  /* ------------------------------------------------------------------------
   * Apartamentos válidos — 6 colunas × 5 pisos
   *   Coluna N: 1N (térreo), 10N, 20N, 30N, 40N
   * ---------------------------------------------------------------------- */
  const APARTAMENTOS = (() => {
    const lista = [];
    for (let col = 1; col <= 6; col++) {
      lista.push(`1${col}`);
      for (let andar = 1; andar <= 4; andar++) lista.push(`${andar}0${col}`);
    }
    return lista;
  })();
  const APTOS_VALIDOS = new Set(APARTAMENTOS);

  /* ------------------------------------------------------------------------
   * Utilitários de data (chaves 'AAAA-MM-DD' em horário local)
   * ---------------------------------------------------------------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const chave = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const deChave = (k) => { const [a, m, d] = k.split('-').map(Number); return new Date(a, m - 1, d); };
  // Número absoluto do dia (UTC) — imune a horário de verão
  const diaAbs = (k) => { const [a, m, d] = k.split('-').map(Number); return Date.UTC(a, m - 1, d) / 86400000; };
  const somarDias = (k, n) => { const d = deChave(k); d.setDate(d.getDate() + n); return chave(d); };
  const hojeKey = () => chave(new Date());
  const formatar = (k) => deChave(k).toLocaleDateString('pt-BR');
  const formatarLongo = (k) =>
    deChave(k).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const limiteKey = () => {
    const h = new Date();
    return chave(new Date(h.getFullYear(), h.getMonth() + CONFIG.mesesAntecedencia + 1, 0));
  };

  const escapar = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ------------------------------------------------------------------------
   * Validações
   * ---------------------------------------------------------------------- */
  const somenteDigitos = (v) => String(v || '').replace(/\D/g, '');

  function validarApto(valor) {
    const bruto = String(valor || '').trim();
    const apto = somenteDigitos(bruto).replace(/^0+/, '');
    if (!bruto) return { ok: false, msg: 'Informe o número do apartamento.' };
    if (!/^\d+$/.test(bruto) || !APTOS_VALIDOS.has(apto)) {
      return { ok: false, msg: `O apartamento "${bruto}" não existe no Edifício Mônaco. Use, por exemplo: 11, 101, 205 ou 406.` };
    }
    return { ok: true, valor: apto };
  }

  function mascararTelefone(valor) {
    const d = somenteDigitos(valor).slice(0, 11);
    if (d.length === 0) return '';
    if (d.length <= 2) return `(${d}`;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  function validarTelefone(valor) {
    const d = somenteDigitos(valor);
    if (!d) return { ok: false, msg: 'Informe um telefone para contato.' };
    if (d.length !== 10 && d.length !== 11) return { ok: false, msg: 'Telefone incompleto. Use DDD + número, ex.: (85) 99999-9999.' };
    if (!/^[1-9]{2}/.test(d)) return { ok: false, msg: 'DDD inválido.' };
    if (d.length === 11 && d[2] !== '9') return { ok: false, msg: 'Celular deve começar com 9 após o DDD.' };
    if (d.length === 10 && !/[2-5]/.test(d[2])) return { ok: false, msg: 'Para celular, inclua o 9 na frente do número.' };
    if (/^(\d)\1+$/.test(d.slice(2))) return { ok: false, msg: 'Telefone inválido.' };
    return { ok: true, valor: d };
  }

  /* ------------------------------------------------------------------------
   * Credencial = hash(apto + telefone). O telefone nunca é salvo em texto.
   * Obs.: é ofuscação para não expor o número; segurança de verdade exige
   * que a conferência seja feita num backend (ver storage.js).
   * ---------------------------------------------------------------------- */
  function cyrb53(str, seed = 0) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }

  async function gerarCredencial(apto, telefone, referencia) {
    const texto = `monaco-deck|${apto}|${telefone}`;
    // Com API, sempre SHA-256 (o servidor exige; GitHub Pages é HTTPS, então crypto.subtle existe)
    const usarFallback = !CONFIG.apiUrl &&
      ((referencia && referencia.startsWith('h53:')) || !(window.crypto && crypto.subtle));
    if (usarFallback) return 'h53:' + cyrb53(texto);
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return 'sha256:' + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  const gerarId = () =>
    (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  /* ------------------------------------------------------------------------
   * Estado
   * ---------------------------------------------------------------------- */
  const store = DeckStore.criar({ apiUrl: CONFIG.apiUrl });
  const estado = {
    reservas: [],
    porData: new Map(),
    ano: 0,
    mes: 0,
    dataSelecionada: null,
    reservaSelecionada: null,
  };

  async function recarregar() {
    estado.reservas = await store.listar();
    estado.porData = new Map(estado.reservas.map((r) => [r.data, r]));
  }

  /* ------------------------------------------------------------------------
   * Regras de negócio
   * ---------------------------------------------------------------------- */

  /** Situação de uma data no calendário */
  function statusData(k) {
    const hoje = hojeKey();
    const feriado = Feriados.obter(k);
    const dow = deChave(k).getDay();
    const fimDeSemana = dow === 0 || dow === 6;
    const reserva = estado.porData.get(k);

    if (reserva) return { tipo: 'reservada', reserva, feriado, passada: k < hoje };
    if (k < hoje) return { tipo: 'passada', feriado };
    if (!fimDeSemana && !feriado) return { tipo: 'bloqueada' };
    if (k > limiteKey()) return { tipo: 'fora', feriado };
    return { tipo: 'livre', feriado, fimDeSemana };
  }

  /**
   * Regra dos 15 dias: procura outra reserva do MESMO apartamento a menos de
   * 15 dias (antes ou depois) da data desejada. Retorna a reserva conflitante.
   */
  function conflitoIntervalo(apto, k) {
    const alvo = diaAbs(k);
    return estado.reservas
      .filter((r) => r.apartamento === apto && r.data !== k)
      .sort((a, b) => Math.abs(diaAbs(a.data) - alvo) - Math.abs(diaAbs(b.data) - alvo))
      .find((r) => Math.abs(diaAbs(r.data) - alvo) < CONFIG.intervaloDias) || null;
  }

  function mensagemIntervalo(apto, conflito, k) {
    const n = CONFIG.intervaloDias;
    const depois = formatar(somarDias(conflito.data, n));
    const antes = formatar(somarDias(conflito.data, -n));
    const base = `O apto ${apto} já tem reserva em ${formatar(conflito.data)}. ` +
      `Cada apartamento pode reservar 1 vez a cada ${n} dias`;
    return k < conflito.data
      ? `${base}: escolha uma data até ${antes} ou a partir de ${depois}.`
      : `${base}: a próxima reserva só é possível a partir de ${depois}.`;
  }

  const MOTIVO_BLOQUEIO = {
    passada: 'Data passada — não é possível reservar.',
    bloqueada: 'Dia útil bloqueado: o deck só pode ser reservado aos sábados, domingos e feriados.',
    fora: `Reservas podem ser feitas com até ${CONFIG.mesesAntecedencia} meses de antecedência.`,
  };

  /* ------------------------------------------------------------------------
   * Elementos
   * ---------------------------------------------------------------------- */
  const $ = (s) => document.querySelector(s);
  const el = {
    grade: $('#grade'),
    titulo: $('#titulo-mes'),
    anterior: $('#btn-anterior'),
    proximo: $('#btn-proximo'),
    hoje: $('#btn-hoje'),
    proximas: $('#lista-proximas'),
    feriadosMes: $('#lista-feriados'),
    toasts: $('#toasts'),
    datalist: $('#lista-aptos'),

    modalReserva: $('#modal-reserva'),
    formReserva: $('#form-reserva'),
    reservaData: $('#reserva-data'),
    reservaTag: $('#reserva-tag'),
    reservaApto: $('#reserva-apto'),
    reservaTel: $('#reserva-tel'),
    reservaAlerta: $('#reserva-alerta'),
    reservaBtn: $('#reserva-confirmar'),

    modalCancelar: $('#modal-cancelar'),
    formCancelar: $('#form-cancelar'),
    cancelarData: $('#cancelar-data'),
    cancelarApto: $('#cancelar-apto-reservado'),
    cancelarInfo: $('#cancelar-info'),
    cancelarCampos: $('#cancelar-campos'),
    cancelarInputApto: $('#cancelar-apto'),
    cancelarInputTel: $('#cancelar-tel'),
    cancelarAlerta: $('#cancelar-alerta'),
    cancelarBtn: $('#cancelar-confirmar'),
  };

  /* ------------------------------------------------------------------------
   * Feedback: toasts, erros de campo e alertas
   * ---------------------------------------------------------------------- */
  const ICONES = { sucesso: '✓', erro: '!', aviso: '⚠', info: 'i' };

  function toast(mensagem, tipo = 'info') {
    const t = document.createElement('div');
    t.className = `toast toast--${tipo}`;
    t.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    t.innerHTML = `<span class="toast__icone" aria-hidden="true">${ICONES[tipo]}</span><p>${escapar(mensagem)}</p>`;
    el.toasts.append(t);
    requestAnimationFrame(() => t.classList.add('toast--visivel'));
    setTimeout(() => {
      t.classList.remove('toast--visivel');
      t.addEventListener('transitionend', () => t.remove(), { once: true });
      setTimeout(() => t.remove(), 600);
    }, tipo === 'erro' || tipo === 'aviso' ? 6000 : 4500);
  }

  function erroCampo(input, mensagem) {
    const campo = input.closest('.campo');
    campo.classList.add('campo--erro');
    campo.classList.remove('campo--aviso', 'campo--ok');
    input.setAttribute('aria-invalid', 'true');
    campo.querySelector('.campo__msg').textContent = mensagem;
  }

  function avisoCampo(input, mensagem, tipo = 'aviso') {
    const campo = input.closest('.campo');
    campo.classList.remove('campo--erro', 'campo--aviso', 'campo--ok');
    input.removeAttribute('aria-invalid');
    if (tipo) campo.classList.add(`campo--${tipo}`);
    campo.querySelector('.campo__msg').textContent = mensagem || '';
  }

  function limparForm(form) {
    form.querySelectorAll('.campo').forEach((c) => {
      c.classList.remove('campo--erro', 'campo--aviso', 'campo--ok');
      c.querySelector('.campo__msg').textContent = '';
    });
    form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  }

  function alerta(caixa, mensagem, tipo = 'erro') {
    if (!mensagem) { caixa.hidden = true; return; }
    caixa.className = `alerta alerta--${tipo}`;
    caixa.textContent = mensagem;
    caixa.hidden = false;
  }

  function carregando(botao, ativo) {
    botao.disabled = ativo;
    botao.classList.toggle('btn--carregando', ativo);
  }

  /* ------------------------------------------------------------------------
   * Renderização
   * ---------------------------------------------------------------------- */
  function descrever(k, st) {
    const base = capital(formatarLongo(k));
    const fer = st.feriado ? ` — ${st.feriado.nome}` : '';
    switch (st.tipo) {
      case 'reservada': return `${base}${fer}. Reservado pelo apartamento ${st.reserva.apartamento}.`;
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
      const vazio = document.createElement('div');
      vazio.className = 'dia dia--vazio';
      vazio.setAttribute('aria-hidden', 'true');
      frag.append(vazio);
    }

    for (let d = 1; d <= diasNoMes; d++) {
      const k = `${ano}-${pad(mes + 1)}-${pad(d)}`;
      const st = statusData(k);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dia dia--${st.tipo}`;
      if (st.feriado) btn.classList.add('dia--feriado');
      if (st.passada) btn.classList.add('dia--passada-reservada');
      if (k === hoje) btn.classList.add('dia--hoje');
      btn.dataset.data = k;

      let html = `<span class="dia__num">${d}</span>`;
      if (st.tipo === 'reservada') {
        html += `<span class="dia__info dia__info--apto"><span class="so-largo">Apto </span>${escapar(st.reserva.apartamento)}</span>`;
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
    const proximas = estado.reservas
      .filter((r) => r.data >= hoje)
      .sort((a, b) => a.data.localeCompare(b.data))
      .slice(0, 8);

    if (!proximas.length) {
      el.proximas.innerHTML = '<li class="vazio">Nenhuma reserva agendada. O deck está livre!</li>';
      return;
    }
    el.proximas.innerHTML = proximas.map((r) => {
      const d = deChave(r.data);
      const sem = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      const fer = Feriados.obter(r.data);
      return `<li>
        <button type="button" class="proxima" data-data="${r.data}">
          <span class="proxima__data"><strong>${pad(d.getDate())}</strong><small>${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small></span>
          <span class="proxima__texto"><strong>Apto ${escapar(r.apartamento)}</strong><small>${capital(sem)}${fer ? ' · ' + escapar(fer.nome) : ''}</small></span>
        </button>
      </li>`;
    }).join('');
  }

  function renderFeriadosMes() {
    const lista = Feriados.listarMes(estado.ano, estado.mes);
    if (!lista.length) {
      el.feriadosMes.innerHTML = '<li class="vazio">Sem feriados neste mês.</li>';
      return;
    }
    const rotulo = { nacional: 'Nacional', estadual: 'Ceará', movel: 'Móvel', extra: 'Extra' };
    el.feriadosMes.innerHTML = lista.map((f) => `
      <li>
        <span class="feriado__dia">${formatar(f.data).slice(0, 5)}</span>
        <span class="feriado__nome">${escapar(f.nome)}</span>
        <span class="selo selo--${f.tipo}">${rotulo[f.tipo] || f.tipo}</span>
      </li>`).join('');
  }

  function renderTudo() {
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
   * Modal de reserva
   * ---------------------------------------------------------------------- */
  function abrirReserva(k, st) {
    estado.dataSelecionada = k;
    el.formReserva.reset();
    limparForm(el.formReserva);
    alerta(el.reservaAlerta, null);
    el.reservaData.textContent = capital(formatarLongo(k));
    el.reservaTag.textContent = st.feriado ? `Feriado · ${st.feriado.nome}` : 'Fim de semana';
    el.reservaTag.className = `tag ${st.feriado ? 'tag--feriado' : 'tag--fds'}`;
    el.modalReserva.showModal();
    setTimeout(() => el.reservaApto.focus(), 60);
  }

  /** Verificação em tempo real enquanto o morador digita o apartamento */
  function checarAptoAoVivo() {
    const v = el.reservaApto.value.trim();
    if (!v) { avisoCampo(el.reservaApto, '', null); return; }
    const r = validarApto(v);
    if (!r.ok) {
      if (v.length >= 3 || !APARTAMENTOS.some((a) => a.startsWith(v))) erroCampo(el.reservaApto, r.msg);
      else avisoCampo(el.reservaApto, '', null);
      return;
    }
    const c = conflitoIntervalo(r.valor, estado.dataSelecionada);
    if (c) erroCampo(el.reservaApto, mensagemIntervalo(r.valor, c, estado.dataSelecionada));
    else avisoCampo(el.reservaApto, `Apto ${r.valor} pode reservar esta data.`, 'ok');
  }

  async function confirmarReserva(ev) {
    ev.preventDefault();
    limparForm(el.formReserva);
    alerta(el.reservaAlerta, null);
    const k = estado.dataSelecionada;

    const vApto = validarApto(el.reservaApto.value);
    const vTel = validarTelefone(el.reservaTel.value);
    if (!vApto.ok) { erroCampo(el.reservaApto, vApto.msg); toast('Apartamento inválido.', 'erro'); }
    if (!vTel.ok) erroCampo(el.reservaTel, vTel.msg);
    if (!vApto.ok || !vTel.ok) {
      (!vApto.ok ? el.reservaApto : el.reservaTel).focus();
      return;
    }

    carregando(el.reservaBtn, true);
    try {
      await recarregar(); // dados mais recentes antes de gravar
      const st = statusData(k);

      if (st.tipo === 'reservada') {
        alerta(el.reservaAlerta, `Esta data acabou de ser reservada pelo apto ${st.reserva.apartamento}.`, 'erro');
        renderTudo();
        return;
      }
      if (st.tipo !== 'livre') {
        alerta(el.reservaAlerta, MOTIVO_BLOQUEIO[st.tipo] || 'Data indisponível.', 'erro');
        return;
      }

      const conflito = conflitoIntervalo(vApto.valor, k);
      if (conflito) {
        const msg = mensagemIntervalo(vApto.valor, conflito, k);
        erroCampo(el.reservaApto, 'Limite de 1 reserva a cada 15 dias atingido.');
        alerta(el.reservaAlerta, msg, 'aviso');
        toast('Regra dos 15 dias: este apartamento já tem reserva próxima.', 'aviso');
        return;
      }

      await store.criar({
        id: gerarId(),
        data: k,
        apartamento: vApto.valor,
        credencial: await gerarCredencial(vApto.valor, vTel.valor),
        criadoEm: new Date().toISOString(),
      });

      await recarregar();
      el.modalReserva.close();
      renderTudo();
      destacar(k);
      toast(`Reserva confirmada! Deck reservado para o apto ${vApto.valor} em ${formatar(k)}. Guarde o telefone informado: ele será pedido para cancelar.`, 'sucesso');
    } catch (e) {
      console.error(e);
      const tipo = e.codigo === 'INTERVALO_15_DIAS' ? 'aviso' : 'erro';
      alerta(el.reservaAlerta, e.message || 'Não foi possível concluir a reserva.', tipo);
      if (e.codigo === 'APTO_INVALIDO') erroCampo(el.reservaApto, e.message);
      await recarregar().catch(() => {});
      renderTudo();
    } finally {
      carregando(el.reservaBtn, false);
    }
  }

  /* ------------------------------------------------------------------------
   * Modal de cancelamento
   * ---------------------------------------------------------------------- */
  function abrirCancelamento(k, st) {
    estado.reservaSelecionada = st.reserva;
    el.formCancelar.reset();
    limparForm(el.formCancelar);
    alerta(el.cancelarAlerta, null);
    el.cancelarData.textContent = capital(formatarLongo(k));
    el.cancelarApto.textContent = `Apto ${st.reserva.apartamento}`;

    if (st.passada) {
      el.cancelarInfo.textContent = 'Esta reserva já aconteceu e não pode mais ser cancelada.';
      el.cancelarCampos.hidden = true;
      el.cancelarBtn.hidden = true;
    } else {
      el.cancelarInfo.textContent = 'Só quem fez a reserva pode cancelá-la. Confirme o apartamento e o telefone usados na marcação.';
      el.cancelarCampos.hidden = false;
      el.cancelarBtn.hidden = false;
    }
    el.modalCancelar.showModal();
    if (!st.passada) setTimeout(() => el.cancelarInputApto.focus(), 60);
  }

  async function confirmarCancelamento(ev) {
    ev.preventDefault();
    limparForm(el.formCancelar);
    alerta(el.cancelarAlerta, null);
    const reserva = estado.reservaSelecionada;
    if (!reserva) return;

    const vApto = validarApto(el.cancelarInputApto.value);
    const vTel = validarTelefone(el.cancelarInputTel.value);
    if (!vApto.ok) erroCampo(el.cancelarInputApto, vApto.msg);
    if (!vTel.ok) erroCampo(el.cancelarInputTel, vTel.msg);
    if (!vApto.ok || !vTel.ok) return;

    if (vApto.valor !== reserva.apartamento) {
      erroCampo(el.cancelarInputApto, 'Este não é o apartamento que fez a reserva.');
      alerta(el.cancelarAlerta, 'Divergência: o apartamento informado não confere com o da reserva. Apenas quem marcou pode cancelar.', 'erro');
      toast('Cancelamento negado: apartamento não confere.', 'erro');
      return;
    }

    carregando(el.cancelarBtn, true);
    try {
      const cred = await gerarCredencial(vApto.valor, vTel.valor, reserva.credencial);
      // No modo localStorage a conferência é local; no modo API o servidor confere.
      if (reserva.credencial && reserva.credencial !== cred) {
        erroCampo(el.cancelarInputTel, 'Telefone diferente do informado na reserva.');
        alerta(el.cancelarAlerta, 'Divergência: o telefone não confere com o usado na reserva. Verifique o número e tente novamente.', 'erro');
        toast('Cancelamento negado: telefone não confere.', 'erro');
        return;
      }

      await store.remover(reserva.id, cred);
      await recarregar();
      el.modalCancelar.close();
      renderTudo();
      destacar(reserva.data);
      toast(`Reserva cancelada. O dia ${formatar(reserva.data)} está livre novamente.`, 'sucesso');
    } catch (e) {
      console.error(e);
      alerta(el.cancelarAlerta, e.message || 'Não foi possível cancelar.', 'erro');
    } finally {
      carregando(el.cancelarBtn, false);
    }
  }

  /* ------------------------------------------------------------------------
   * Eventos
   * ---------------------------------------------------------------------- */
  function aoClicarData(k) {
    const st = statusData(k);
    if (st.tipo === 'reservada') return abrirCancelamento(k, st);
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

  function ligarEventos() {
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

    document.addEventListener('keydown', (e) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowLeft' && !el.anterior.disabled && e.target === document.body) mudarMes(-1);
      if (e.key === 'ArrowRight' && !el.proximo.disabled && e.target === document.body) mudarMes(1);
    });

    // Máscaras
    [el.reservaTel, el.cancelarInputTel].forEach((inp) =>
      inp.addEventListener('input', () => { inp.value = mascararTelefone(inp.value); }));
    [el.reservaApto, el.cancelarInputApto].forEach((inp) =>
      inp.addEventListener('input', () => { inp.value = somenteDigitos(inp.value).slice(0, 3); }));

    el.reservaApto.addEventListener('input', checarAptoAoVivo);
    el.reservaTel.addEventListener('blur', () => {
      if (!el.reservaTel.value) return;
      const v = validarTelefone(el.reservaTel.value);
      v.ok ? avisoCampo(el.reservaTel, '', 'ok') : erroCampo(el.reservaTel, v.msg);
    });

    el.formReserva.addEventListener('submit', confirmarReserva);
    el.formCancelar.addEventListener('submit', confirmarCancelamento);

    // Fechar modais (botões e clique fora)
    document.querySelectorAll('[data-fechar]').forEach((b) =>
      b.addEventListener('click', () => b.closest('dialog').close()));
    [el.modalReserva, el.modalCancelar].forEach((dlg) =>
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }));

    store.observar(async () => {
      await recarregar();
      renderTudo();
    });
  }

  /* ------------------------------------------------------------------------
   * Início
   * ---------------------------------------------------------------------- */
  async function iniciar() {
    el.datalist.innerHTML = APARTAMENTOS.map((a) => `<option value="${a}">`).join('');
    const nota = document.querySelector('#nota-armazenamento');
    if (nota) {
      nota.textContent = CONFIG.apiUrl
        ? 'Reservas compartilhadas entre todos os moradores.'
        : 'As reservas ficam salvas neste navegador.';
    }
    const h = new Date();
    estado.ano = h.getFullYear();
    estado.mes = h.getMonth();
    ligarEventos();
    try {
      await recarregar();
    } catch (e) {
      toast(e.message || 'Não foi possível carregar as reservas.', 'erro');
    }
    renderTudo();
  }

  // Exposto só para testes/depuração no console
  window.ReservaDeck = { APARTAMENTOS, validarApto, validarTelefone, conflitoIntervalo, statusData, CONFIG };

  document.addEventListener('DOMContentLoaded', iniciar);
})();
