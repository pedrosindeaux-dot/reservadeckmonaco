/* ==========================================================================
   api.js — Cliente da API do deck (usado por index.html e admin.html)
   ========================================================================== */
(function (global) {
  'use strict';

  const API_URL = 'https://reservadeckmonaco-api.pedrosindeaux.workers.dev';

  class ErroApi extends Error {
    constructor(status, codigo, mensagem) {
      super(mensagem);
      this.status = status;
      this.codigo = codigo;
    }
  }

  function guardaToken(chave) {
    return {
      ler() { try { return localStorage.getItem(chave); } catch { return null; } },
      salvar(t) { try { localStorage.setItem(chave, t); } catch { /* modo privado */ } },
      apagar() { try { localStorage.removeItem(chave); } catch { /* */ } },
    };
  }

  function criarCliente(chaveToken) {
    const token = guardaToken(chaveToken);

    async function req(metodo, caminho, corpo) {
      const headers = { 'Content-Type': 'application/json' };
      const t = token.ler();
      if (t) headers.Authorization = `Bearer ${t}`;
      let resp;
      try {
        resp = await fetch(API_URL + caminho, {
          method: metodo,
          headers,
          body: corpo === undefined ? undefined : JSON.stringify(corpo),
        });
      } catch {
        throw new ErroApi(0, 'REDE', 'Sem conexão com o servidor. Verifique sua internet e tente novamente.');
      }
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        if (resp.status === 401 && t) {
          token.apagar();
          global.dispatchEvent(new CustomEvent('sessao-expirada'));
        }
        throw new ErroApi(resp.status, dados.codigo || 'ERRO', dados.mensagem || `Erro ${resp.status}.`);
      }
      return dados;
    }

    return { req, token };
  }

  /* ---------- Morador ---------- */
  const m = criarCliente('reservadeckmonaco:token');
  const Morador = {
    logado: () => !!m.token.ler(),
    cadastrar: (dados) => m.req('POST', '/auth/cadastro', dados),
    async entrar(apartamento, senha) {
      const r = await m.req('POST', '/auth/login', { apartamento, senha });
      m.token.salvar(r.token);
      return r.morador;
    },
    sessao: () => m.req('GET', '/auth/sessao'),
    async sair() {
      try { await m.req('POST', '/auth/logout'); } catch { /* ignora */ }
      m.token.apagar();
    },
    /** -> { reservas, mesesAntecedencia, limite: 'AAAA-MM-DD', hoje } */
    listarReservas: () => m.req('GET', '/reservas'),
    reservar: (data) => m.req('POST', '/reservas', { data }),
    cancelar: (id) => m.req('DELETE', `/reservas/${encodeURIComponent(id)}`),
  };

  /* ---------- Administrador ---------- */
  const a = criarCliente('reservadeckmonaco:token-admin');
  const Admin = {
    logado: () => !!a.token.ler(),
    async entrar(usuario, senha) {
      const r = await a.req('POST', '/auth/admin/login', { usuario, senha });
      a.token.salvar(r.token);
      return r.usuario;
    },
    sessao: () => a.req('GET', '/auth/sessao'),
    async sair() {
      try { await a.req('POST', '/auth/logout'); } catch { /* ignora */ }
      a.token.apagar();
    },
    listar: async () => (await a.req('GET', '/admin/moradores')).moradores || [],
    definirStatus: (id, status) => a.req('POST', `/admin/moradores/${encodeURIComponent(id)}/status`, { status }),
    excluir: (id) => a.req('DELETE', `/admin/moradores/${encodeURIComponent(id)}`),
    trocarSenha: (atual, nova) => a.req('POST', '/admin/senha', { atual, nova }),
    lerConfig: () => a.req('GET', '/admin/config'),
    salvarConfig: (mesesAntecedencia) => a.req('POST', '/admin/config', { mesesAntecedencia }),
  };

  global.DeckApi = { API_URL, ErroApi, Morador, Admin };
})(window);
