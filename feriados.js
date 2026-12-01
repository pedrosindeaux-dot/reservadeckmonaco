/* ==========================================================================
   feriados.js — Feriados nacionais do Brasil + estaduais do Ceará
   Edifício Mônaco · Reserva do Deck

   Tudo é calculado no navegador, para qualquer ano, sem depender de API:
   - Feriados FIXOS: lista de dia/mês.
   - Feriados MÓVEIS: derivados do Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher).
   - EXTRAS: datas avulsas que o síndico queira liberar (ponto facultativo, decreto etc.).
   ========================================================================== */
(function (global) {
  'use strict';

  /* Opções ajustáveis pelo condomínio */
  const OPCOES = {
    incluirCarnaval: true,        // segunda e terça de Carnaval
    incluirQuartaDeCinzas: true,  // quarta-feira de Cinzas
  };

  /* Fixos — nacionais (Lei 662/1949, Lei 6.802/1980, Lei 14.759/2023) e estaduais do CE */
  const FIXOS = [
    { mes: 1,  dia: 1,  nome: 'Confraternização Universal',  tipo: 'nacional' },
    { mes: 3,  dia: 19, nome: 'Dia de São José',             tipo: 'estadual' },
    { mes: 3,  dia: 25, nome: 'Data Magna do Ceará',         tipo: 'estadual' },
    { mes: 4,  dia: 21, nome: 'Tiradentes',                  tipo: 'nacional' },
    { mes: 5,  dia: 1,  nome: 'Dia do Trabalho',             tipo: 'nacional' },
    { mes: 9,  dia: 7,  nome: 'Independência do Brasil',     tipo: 'nacional' },
    { mes: 10, dia: 12, nome: 'Nossa Senhora Aparecida',     tipo: 'nacional' },
    { mes: 11, dia: 2,  nome: 'Finados',                     tipo: 'nacional' },
    { mes: 11, dia: 15, nome: 'Proclamação da República',    tipo: 'nacional' },
    { mes: 11, dia: 20, nome: 'Consciência Negra',           tipo: 'nacional', aPartirDe: 2024 },
    { mes: 12, dia: 25, nome: 'Natal',                       tipo: 'nacional' },
  ];

  /* Móveis — deslocamento em dias a partir do Domingo de Páscoa */
  const MOVEIS = [
    { offset: -48, nome: 'Carnaval (segunda)',     tipo: 'movel',    opcao: 'incluirCarnaval' },
    { offset: -47, nome: 'Carnaval (terça)',       tipo: 'movel',    opcao: 'incluirCarnaval' },
    { offset: -46, nome: 'Quarta-feira de Cinzas', tipo: 'movel',    opcao: 'incluirQuartaDeCinzas' },
    { offset: -2,  nome: 'Sexta-feira Santa',      tipo: 'nacional' },
    { offset: 60,  nome: 'Corpus Christi',         tipo: 'movel' },
  ];

  /* Datas avulsas: { data: 'AAAA-MM-DD', nome: '...' } */
  const EXTRAS = [];

  const pad = (n) => String(n).padStart(2, '0');
  const chave = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /** Domingo de Páscoa (calendário gregoriano) — algoritmo de Meeus/Jones/Butcher */
  function pascoa(ano) {
    const a = ano % 19;
    const b = Math.floor(ano / 100);
    const c = ano % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(ano, mes - 1, dia);
  }

  const cache = new Map();

  /** Map 'AAAA-MM-DD' -> { nome, tipo } com todos os feriados do ano */
  function doAno(ano) {
    if (cache.has(ano)) return cache.get(ano);
    const mapa = new Map();
    const registrar = (k, nome, tipo) => {
      // Se dois feriados caírem no mesmo dia, junta os nomes
      if (mapa.has(k)) mapa.get(k).nome += ' / ' + nome;
      else mapa.set(k, { nome, tipo });
    };

    FIXOS.forEach((f) => {
      if (f.aPartirDe && ano < f.aPartirDe) return;
      registrar(`${ano}-${pad(f.mes)}-${pad(f.dia)}`, f.nome, f.tipo);
    });

    const p = pascoa(ano);
    MOVEIS.forEach((m) => {
      if (m.opcao && !OPCOES[m.opcao]) return;
      const d = new Date(p.getFullYear(), p.getMonth(), p.getDate() + m.offset);
      registrar(chave(d), m.nome, m.tipo);
    });

    EXTRAS.forEach((x) => {
      if (x.data.startsWith(`${ano}-`)) registrar(x.data, x.nome, 'extra');
    });

    cache.set(ano, mapa);
    return mapa;
  }

  /** Feriado de uma data 'AAAA-MM-DD' (ou null) */
  function obter(k) {
    const ano = Number(k.slice(0, 4));
    return doAno(ano).get(k) || null;
  }

  /** Lista ordenada de feriados de um mês (mes: 0–11) */
  function listarMes(ano, mes) {
    const prefixo = `${ano}-${pad(mes + 1)}-`;
    return [...doAno(ano).entries()]
      .filter(([k]) => k.startsWith(prefixo))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([data, info]) => ({ data, ...info }));
  }

  function adicionarExtra(data, nome) {
    EXTRAS.push({ data, nome });
    cache.clear();
  }

  function configurar(novas) {
    Object.assign(OPCOES, novas);
    cache.clear();
  }

  const api = { pascoa, doAno, obter, listarMes, adicionarExtra, configurar, opcoes: OPCOES };
  global.Feriados = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
