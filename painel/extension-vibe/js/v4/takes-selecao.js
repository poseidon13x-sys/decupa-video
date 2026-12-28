/* Seleção de takes publicada pela aba Takes e consumida por outras abas
   (calibrador na aba Configurações, 24/jul). Só RAM: a verdade durável
   continua sendo o snapshot nav.takes.selecionados no estado.

   Além dos takes viajam dois extras que a aba Configurações não tem como
   redescobrir sozinha:
   - `descritores`: os acervos marcados na aba Takes — o controle do calibrador
     precisa deles pra dizer "Esta decupagem: …";
   - `faltantes`: quantos cards marcados NÃO foram achados na aba Takes. Publicar
     mesmo assim é de propósito (o que dá pra calibrar, calibra), mas quem
     consome tem que avisar — nada de sumir com take em silêncio. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var _takes = [], _descritores = [], _faltantes = 0, _projetoId = "", _pronto = false, _subs = [];
  function avisar() {
    for (var i = 0; i < _subs.length; i++) {
      try { _subs[i](); } catch (e) {}
    }
  }
  function ler() {
    return { takes: _takes.slice(), descritores: _descritores.slice(),
      faltantes: _faltantes, projetoId: _projetoId, pronto: _pronto };
  }
  function vazio() {
    return { takes: [], descritores: [], faltantes: 0, projetoId: _projetoId, pronto: false };
  }
  function lerDoProjeto(id) {
    // Guarda de dono: publicação de outro projeto não vaza (regra de ouro 24/jul)
    if (!_pronto || String(id || "") !== _projetoId) { return vazio(); }
    return ler();
  }
  function publicar(takes, projetoId, extra) {
    extra = extra || {};
    _takes = (takes instanceof Array) ? takes.slice() : [];
    _descritores = (extra.descritores instanceof Array) ? extra.descritores.slice() : [];
    _faltantes = Math.max(0, Number(extra.faltantes) || 0);
    _projetoId = String(projetoId || "");
    _pronto = true;
    avisar();
  }
  function limpar() {
    _takes = []; _descritores = []; _faltantes = 0; _projetoId = ""; _pronto = false;
    avisar();
  }
  function assinar(fn) { if (typeof fn === "function") { _subs.push(fn); } return fn; }
  VIBE.takesSelecao = { ler: ler, lerDoProjeto: lerDoProjeto, publicar: publicar,
    limpar: limpar, assinar: assinar };
})();
