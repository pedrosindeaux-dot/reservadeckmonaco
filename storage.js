/* ==========================================================================
   storage.js — Camada de dados desacoplada
   Edifício Mônaco · Reserva do Deck

   A interface (script.js) só conhece estes 4 métodos:
     listar()                      -> Promise<Reserva[]>
     criar(reserva)                -> Promise<Reserva>
     remover(id, credencial)       -> Promise<void>
     observar(callback)            -> avisa quando os dados mudarem

   Formato de uma Reserva:
     {
       id:          'uuid',
       data:        'AAAA-MM-DD',
       apartamento: '101',
       credencial:  'sha256:…'   // hash de apto + telefone (o telefone NÃO é salvo em texto)
       criadoEm:    ISO string
     }

   Hoje: LocalStorageAdapter (dados ficam no navegador de cada aparelho).
   Amanhã: basta definir CONFIG.apiUrl em script.js para usar o ApiAdapter,
   apontando para um backend (Cloudflare Worker + D1, Supabase, Firebase,
   Apps Script etc.). As regras (data livre, 15 dias, credencial) DEVEM ser
   repetidas no servidor — validação no navegador é só conveniência.
   ========================================================================== */
(function (global) {
  'use strict';

  const CHAVE_PADRAO = 'reservadeckmonaco:reservas:v1';
  const VERSAO_SCHEMA = 1;

  class ErroReserva extends Error {
    constructor(codigo, mensagem) {
      super(mensagem);
      this.name = 'ErroReserva';
      this.codigo = codigo;
    }
  }

  const formatoValido = (r) =>
    r && typeof r.id === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.data) &&
    typeof r.apartamento === 'string';

  /* ---------------------------------------------------------------------- */
  /* Adapter 1 — localStorage                                                */
  /* ---------------------------------------------------------------------- */
  class LocalStorageAdapter {
    constructor(chave = CHAVE_PADRAO) {
      this.chave = chave;
    }

    _ler() {
      try {
        const bruto = localStorage.getItem(this.chave);
        if (!bruto) return [];
        const dados = JSON.parse(bruto);
        const lista = Array.isArray(dados) ? dados : dados && dados.reservas;
        return Array.isArray(lista) ? lista.filter(formatoValido) : [];
      } catch (e) {
        console.warn('[storage] Dados corrompidos ignorados:', e);
        return [];
      }
    }

    _gravar(reservas) {
      try {
        localStorage.setItem(this.chave, JSON.stringify({
          versao: VERSAO_SCHEMA,
          atualizadoEm: new Date().toISOString(),
          reservas,
        }));
      } catch (e) {
        throw new ErroReserva('ARMAZENAMENTO', 'Não foi possível salvar neste navegador (armazenamento cheio ou bloqueado).');
      }
    }

    async listar() {
      return this._ler();
    }

    async criar(reserva) {
      const reservas = this._ler();
      // Garantia final de unicidade da data (ler-checar-gravar no mesmo passo)
      const ocupada = reservas.find((r) => r.data === reserva.data);
      if (ocupada) {
        throw new ErroReserva('DATA_OCUPADA', `Esta data acabou de ser reservada pelo apto ${ocupada.apartamento}.`);
      }
      reservas.push(reserva);
      this._gravar(reservas);
      return reserva;
    }

    async remover(id /* , credencial */) {
      const reservas = this._ler();
      const i = reservas.findIndex((r) => r.id === id);
      if (i < 0) throw new ErroReserva('NAO_ENCONTRADA', 'Reserva não encontrada (talvez já tenha sido cancelada).');
      reservas.splice(i, 1);
      this._gravar(reservas);
    }

    /** Sincroniza entre abas abertas no mesmo navegador */
    observar(callback) {
      global.addEventListener('storage', (e) => {
        if (e.key === this.chave) callback();
      });
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Adapter 2 — API REST (para compartilhar entre moradores)               */
  /*   GET    {url}/reservas            -> { reservas: [...] } (sem credencial)
   *   POST   {url}/reservas            body: Reserva  -> { reserva }
   *   DELETE {url}/reservas/{id}       body: { credencial }
   *   Erros: status 4xx + { codigo, mensagem }
   *   Obs.: o servidor NÃO deve devolver o campo "credencial" no GET;
   *   a conferência do telefone no cancelamento fica a cargo dele.        */
  /* ---------------------------------------------------------------------- */
  class ApiAdapter {
    constructor(url) {
      this.url = url.replace(/\/+$/, '');
    }

    async _req(caminho, opcoes = {}) {
      let resp;
      try {
        resp = await fetch(this.url + caminho, {
          headers: { 'Content-Type': 'application/json' },
          ...opcoes,
        });
      } catch (e) {
        throw new ErroReserva('REDE', 'Sem conexão com o servidor de reservas. Tente novamente.');
      }
      const corpo = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new ErroReserva(corpo.codigo || 'ERRO_API', corpo.mensagem || `Erro ${resp.status} no servidor.`);
      }
      return corpo;
    }

    async listar() {
      const c = await this._req('/reservas');
      return (c.reservas || []).filter(formatoValido);
    }

    async criar(reserva) {
      const c = await this._req('/reservas', { method: 'POST', body: JSON.stringify(reserva) });
      return c.reserva || reserva;
    }

    async remover(id, credencial) {
      await this._req(`/reservas/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: JSON.stringify({ credencial }),
      });
    }

    observar(callback) {
      // Atualiza a cada 60 s e quando o morador volta para a aba
      setInterval(callback, 60000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') callback();
      });
    }
  }

  global.DeckStore = {
    ErroReserva,
    LocalStorageAdapter,
    ApiAdapter,
    criar({ apiUrl } = {}) {
      return apiUrl ? new ApiAdapter(apiUrl) : new LocalStorageAdapter();
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
