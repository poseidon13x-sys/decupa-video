/* DECUPA.VIDEO v4 — briefing.js
   Memória das três respostas de entrada do projeto. Este módulo não desenha
   nada: só mantém o contrato aditivo da seção briefing e entrega as
   respostas aos fluxos que já existem. A marcação de falas continua tendo
   uma única fonte de verdade, na seção raiz falas_marcadas. */
(function () {
  'use strict';
  var VIBE = window.VIBE = window.VIBE || {};
  var ponte = VIBE.ponte;
  var PERGUNTAS = { tipoEvento: true, musica: true, falasMarcadas: true };
  var RECEITAS = {
    formatura: 'formatura',
    festa: 'festa_eletronica',
    casamento: 'emocional',
    institucional: 'institucional'
  };
  function copiar(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function tem(obj, chave) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, chave);
  }
  function temFalasMarcadas(mapa) {
    if (!mapa || typeof mapa !== 'object') { return false; }
    for (var k in mapa) {
      if (mapa.hasOwnProperty(k) && mapa[k]) { return true; }
    }
    return false;
  }
  function falasSemFalas(resposta) {
    return resposta === true || (resposta && typeof resposta === 'object' &&
      (resposta.semFalas === true || resposta.estado === 'projeto_sem_falas' ||
       resposta.referencia === 'projeto_sem_falas'));
  }
  function validarPergunta(pergunta) {
    if (!PERGUNTAS[pergunta]) { throw new Error('Essa pergunta não pertence ao briefing.'); }
    return pergunta;
  }
  function memoria() {
    try { return ponte && ponte.lerMemoria ? (ponte.lerMemoria() || {}) : {}; }
    catch (e) { return {}; }
  }
  function puloNormal(raw) {
    if (!raw || typeof raw !== 'object') { return null; }
    var n = Number(raw.reaparicoes);
    return { reaparicoes: isFinite(n) && n > 0 ? Math.floor(n) : 0 };
  }
  function normalizar(mem) {
    mem = mem || {};
    var raw = mem.briefing || {};
    var puladas = {}, consumidas = {};
    for (var p in PERGUNTAS) {
      if (!PERGUNTAS.hasOwnProperty(p)) { continue; }
      var pp = puloNormal(raw.puladas && raw.puladas[p]);
      if (pp) { puladas[p] = pp; }
      if (raw.consumidas && raw.consumidas[p]) { consumidas[p] = true; }
    }
    var tipo = RECEITAS[raw.tipoEvento] ? raw.tipoEvento : null;
    var refFalas = raw.falasMarcadas;
    // Memoria antiga so vale quando existe ao menos uma fala marcada.
    if ((!refFalas || refFalas.referencia !== 'falas_marcadas') &&
        tem(mem, 'falas_marcadas') && temFalasMarcadas(mem.falas_marcadas)) {
      refFalas = { referencia: 'falas_marcadas' };
    }
    if (refFalas && refFalas.referencia === 'projeto_sem_falas') {
      refFalas = { referencia: 'projeto_sem_falas' };
    } else if (!temFalasMarcadas(mem.falas_marcadas)) { refFalas = null; }
    return {
      versao: 1,
      tipoEvento: tipo,
      receita: tipo ? RECEITAS[tipo] : null,
      musica: raw.musica && typeof raw.musica === 'object' ? copiar(raw.musica) : null,
      falasMarcadas: refFalas && (refFalas.referencia === 'falas_marcadas' ||
        refFalas.referencia === 'projeto_sem_falas')
        ? { referencia: refFalas.referencia } : null,
      puladas: puladas,
      consumidas: consumidas,
      adiado: raw.adiado === true
    };
  }
  function secao() { return normalizar(memoria()); }
  function salvar(patch, extra) {
    if (!ponte || !ponte.salvarMemoria) { return secao(); }
    var out = { briefing: patch || {} };
    if (extra) {
      for (var k in extra) { if (extra.hasOwnProperty(k)) { out[k] = extra[k]; } }
    }
    try { ponte.salvarMemoria(out); }
    catch (e) {
      throw new Error('Não consegui salvar o briefing. Salve o projeto e tente de novo.');
    }
    return secao();
  }
  function valor(pergunta, b, mem) {
    if (pergunta === 'tipoEvento') { return b.tipoEvento; }
    if (pergunta === 'musica') { return copiar(b.musica); }
    if (pergunta === 'falasMarcadas') {
      if (!b.falasMarcadas) { return null; }
      if (b.falasMarcadas.referencia === 'projeto_sem_falas') { return { semFalas: true }; }
      return copiar((mem || memoria()).falas_marcadas || {});
    }
    return null;
  }

  function ler(pergunta) {
    var mem = memoria(), b = normalizar(mem);
    if (pergunta == null) { return b; }
    validarPergunta(pergunta);
    return valor(pergunta, b, mem);
  }

  function responder(pergunta, resposta) {
    validarPergunta(pergunta);
    var patch = { adiado: false, puladas: {} }, extra = null;
    patch.puladas[pergunta] = null;
    if (pergunta === 'tipoEvento') {
      var tipo = String(resposta || '').toLowerCase();
      if (!RECEITAS[tipo]) { throw new Error('Escolha formatura, festa, casamento ou institucional.'); }
      patch.tipoEvento = tipo;
      patch.receita = RECEITAS[tipo];
    } else if (pergunta === 'musica') {
      if (!resposta || typeof resposta !== 'object') {
        throw new Error('Informe a referência do arquivo ou clipe da música.');
      }
      var caminho = resposta.path || resposta.caminho;
      if (!caminho) { throw new Error('A referência da música precisa ter o caminho do arquivo.'); }
      patch.musica = copiar(resposta);
      patch.musica.estado = patch.musica.tipo === 'timeline' ? 'timeline' : 'arquivo';
    } else {
      if (!resposta || typeof resposta !== 'object') {
        throw new Error('Informe as marcações de fala por arquivo.');
      }
      if (falasSemFalas(resposta)) {
        patch.falasMarcadas = { referencia: 'projeto_sem_falas' };
        extra = { falas_marcadas: {} };
      } else {
        patch.falasMarcadas = temFalasMarcadas(resposta) ? { referencia: 'falas_marcadas' } : null;
        extra = { falas_marcadas: copiar(resposta) };
      }
    }
    return salvar(patch, extra);
  }
  function pular(pergunta) {
    validarPergunta(pergunta);
    var b = secao();
    if (valor(pergunta, b) != null) { return b; }
    var atual = b.puladas[pergunta] || { reaparicoes: 0 };
    var patch = { puladas: {} };
    patch.puladas[pergunta] = { reaparicoes: atual.reaparicoes };
    return salvar(patch);
  }

  function adiar(valorAdiado) {
    return salvar({ adiado: valorAdiado !== false });
  }

  function estadoMusicaAtual(b) {
    var m = b && b.musica;
    if (!m) { return null; }
    if (m.estado === 'aplicada') { return 'aplicada'; }
    if (m.tipo === 'timeline') { return 'timeline'; }
    return 'arquivo';
  }

  function marcarMusicaAplicada() {
    var atual = secao();
    if (!atual.musica) { return atual; }
    return salvar({ musica: { estado: 'aplicada' } });
  }

  function faltam() {
    var b = secao(), out = [];
    for (var p in PERGUNTAS) {
      if (PERGUNTAS.hasOwnProperty(p) && valor(p, b) == null) { out.push(p); }
    }
    return out;
  }
  function completo() { return faltam().length === 0; }

  function consumir(pergunta) {
    validarPergunta(pergunta);
    var mem = memoria(), b = normalizar(mem), v = valor(pergunta, b, mem);
    if (v != null) {
      if (!b.consumidas[pergunta]) {
        var pc = { consumidas: {} }; pc.consumidas[pergunta] = true;
        salvar(pc);
      }
      return { valor: copiar(v), origem: 'briefing', reaparecer: false };
    }
    var pulada = b.puladas[pergunta];
    if (pulada && pulada.reaparicoes < 1) {
      var pp = { puladas: {} };
      pp.puladas[pergunta] = { reaparicoes: pulada.reaparicoes + 1 };
      salvar(pp);
      return { valor: null, origem: null, reaparecer: true };
    }
    return { valor: null, origem: null, reaparecer: false };
  }

  // F8: o briefing deixa de ser dono das decisões e vira um importador de
  // projetos antigos. A absorção acontece numa ação explícita da Grade; os
  // leitores e writers acima continuam intactos durante os dois ciclos de
  // compatibilidade.
  function absorver(fatosConhecidos) {
    var store = VIBE.projectStore;
    if (!store || typeof store.absorverBriefing !== 'function') {
      return { ok: false, motivo: 'A memória nova do projeto ainda não carregou.' };
    }
    return store.absorverBriefing(fatosConhecidos || {});
  }

  VIBE.briefing = {
    ler: ler,
    responder: responder,
    pular: pular,
    adiar: adiar,
    semFalas: function () { return responder('falasMarcadas', { semFalas: true }); },
    estadoMusica: function () { return estadoMusicaAtual(secao()); },
    marcarMusicaAplicada: marcarMusicaAplicada,
    completo: completo,
    faltam: faltam,
    oQueFalta: faltam,
    consumir: consumir,
    absorver: absorver
  };
})();
