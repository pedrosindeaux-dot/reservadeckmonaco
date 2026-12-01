/* ==========================================================================
   ui.js — Utilitários compartilhados (morador e administrador)
   ========================================================================== */
(function (global) {
  'use strict';

  /* Apartamentos válidos — 6 colunas × 5 pisos (1N, 10N, 20N, 30N, 40N) */
  const APARTAMENTOS = (() => {
    const l = [];
    for (let col = 1; col <= 6; col++) {
      l.push(`1${col}`);
      for (let andar = 1; andar <= 4; andar++) l.push(`${andar}0${col}`);
    }
    return l;
  })();
  const APTOS_VALIDOS = new Set(APARTAMENTOS);

  const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const somenteDigitos = (v) => String(v || '').replace(/\D/g, '');

  function validarApto(valor) {
    const bruto = String(valor || '').trim();
    const apto = somenteDigitos(bruto).replace(/^0+/, '');
    if (!bruto) return { ok: false, msg: 'Informe o número do apartamento.' };
    if (!/^\d+$/.test(bruto) || !APTOS_VALIDOS.has(apto)) {
      return { ok: false, msg: `O apartamento "${bruto}" não existe no Edifício Mônaco. Ex.: 11, 101, 205, 406.` };
    }
    return { ok: true, valor: apto };
  }

  function mascararTelefone(valor) {
    const d = somenteDigitos(valor).slice(0, 11);
    if (!d) return '';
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

  /* ---------- Toasts ---------- */
  const ICONES = { sucesso: '✓', erro: '!', aviso: '⚠', info: 'i' };
  function toast(mensagem, tipo = 'info') {
    let caixa = document.getElementById('toasts');
    if (!caixa) { caixa = document.createElement('div'); caixa.id = 'toasts'; caixa.className = 'toasts'; document.body.append(caixa); }
    const t = document.createElement('div');
    t.className = `toast toast--${tipo}`;
    t.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    t.innerHTML = `<span class="toast__icone" aria-hidden="true">${ICONES[tipo]}</span><p>${escapar(mensagem)}</p>`;
    caixa.append(t);
    requestAnimationFrame(() => t.classList.add('toast--visivel'));
    setTimeout(() => {
      t.classList.remove('toast--visivel');
      setTimeout(() => t.remove(), 400);
    }, tipo === 'erro' || tipo === 'aviso' ? 6000 : 4500);
  }

  /* ---------- Campos de formulário ---------- */
  function erroCampo(input, mensagem) {
    const campo = input.closest('.campo');
    campo.classList.add('campo--erro');
    campo.classList.remove('campo--ok');
    input.setAttribute('aria-invalid', 'true');
    campo.querySelector('.campo__msg').textContent = mensagem;
  }
  function okCampo(input, mensagem = '') {
    const campo = input.closest('.campo');
    campo.classList.remove('campo--erro');
    campo.classList.add('campo--ok');
    input.removeAttribute('aria-invalid');
    campo.querySelector('.campo__msg').textContent = mensagem;
  }
  function limparForm(form) {
    form.querySelectorAll('.campo').forEach((c) => {
      c.classList.remove('campo--erro', 'campo--ok');
      const msg = c.querySelector('.campo__msg');
      if (msg) msg.textContent = '';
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

  /* Máscaras automáticas */
  function aplicarMascaras(raiz = document) {
    raiz.querySelectorAll('input[type="tel"]').forEach((i) =>
      i.addEventListener('input', () => { i.value = mascararTelefone(i.value); }));
    raiz.querySelectorAll('input[list="lista-aptos"]').forEach((i) =>
      i.addEventListener('input', () => { i.value = somenteDigitos(i.value).slice(0, 3); }));
    const dl = raiz.querySelector('#lista-aptos');
    if (dl) dl.innerHTML = APARTAMENTOS.map((a) => `<option value="${a}">`).join('');
  }

  /* Fechar modais: botões [data-fechar] e clique fora */
  function ligarModais() {
    document.querySelectorAll('[data-fechar]').forEach((b) =>
      b.addEventListener('click', () => b.closest('dialog').close()));
    document.querySelectorAll('dialog.modal').forEach((d) =>
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
  }

  global.UI = {
    APARTAMENTOS, escapar, somenteDigitos, validarApto, mascararTelefone, validarTelefone,
    toast, erroCampo, okCampo, limparForm, alerta, carregando, aplicarMascaras, ligarModais,
  };
})(window);
