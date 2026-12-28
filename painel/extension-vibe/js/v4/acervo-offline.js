/* Detecção de mídia offline nos takes (acervo que mudou de lugar: letra de HD
   trocada, pasta movida, HD diferente). Puro: sem DOM, sem ponte — recebe a
   lista de takes já carregada e uma função existe(caminho); devolve flags por
   take + resumo por evento (contagem, último local conhecido, um exemplo pra
   ancorar o relink). A varredura anda em LOTES via agendador injetável pra não
   travar a UI com acervos grandes (ACERVO LEGADO = 1693 takes).
   Regra da casa: offline é o ORIGINAL fora do lugar — proxy vivo não disfarça
   (nunca linkar proxy como original). Caso real 30/07: D: virou I:. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function canon(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }

  /* Tem cara de caminho? (traz pasta ou letra de unidade). "F:/EV/x.MOV" sim;
     "jorge e mateus 4K" não. Serve pra não mostrar NOME DE CLIPE no lugar do
     "último local conhecido" da faixa. */
  function ehCaminho(p) {
    var s = String(p || "").replace(/\\/g, "/");
    if (!s) { return false; }
    return s.indexOf("/") >= 0 || /^[A-Za-z]:/.test(s);
  }

  function partes(p) {
    var out = [], bruto = canon(p).split("/");
    for (var i = 0; i < bruto.length; i++) { if (bruto[i]) { out.push(bruto[i]); } }
    return out;
  }

  /* Maior prefixo de componentes comum a todos (comparação canônica), devolvido
     na forma do primeiro caminho — é o "último local conhecido" da faixa. */
  function prefixoComum(paths) {
    if (!paths || !paths.length) { return ""; }
    var listas = [], i;
    for (i = 0; i < paths.length; i++) { listas.push(partes(paths[i])); }
    var n = 0, vale = true;
    while (vale) {
      if (listas[0].length <= n) { break; }
      var ref = listas[0][n];
      for (i = 1; i < listas.length; i++) {
        if (listas[i].length <= n || listas[i][n] !== ref) { vale = false; break; }
      }
      if (vale) { n++; }
    }
    if (!n) { return ""; }
    var bruto = String(paths[0] || "").replace(/\\/g, "/").split("/");
    var out = [];
    for (i = 0; i < bruto.length && out.length < n; i++) {
      if (bruto[i]) { out.push(bruto[i]); }
    }
    return out.join("/");
  }

  /* varrer(takes, existe, opts) -> anda em lotes e chama opts.aoFim(flags, res).
     flags[i] = true quando o take i está com o original offline.
     res = { total, offline, porEvento: { eventoId: { total, offline, nome,
             manifesto, prefixo, exemplo } } }.
     opts: { lote (250), agendar (setTimeout), aindaVale() — aborta calado
     quando a abertura/projeto mudou (padrão da aba Takes). */
  function varrer(takes, existe, opts) {
    opts = opts || {};
    var lote = opts.lote || 250;
    var agendar = opts.agendar || function (fn) { setTimeout(fn, 0); };
    var lista = takes || [];
    var flags = new Array(lista.length);
    // wp9: o PROXY também pode estar fora do lugar (apagado/movido fora do
    // painel). Não é offline — o original está lá — mas o take vai tocar
    // pesado e o Diretor não analisa: conta à parte (proxyFlags/proxyOffline).
    var proxyFlags = new Array(lista.length);
    var res = { total: 0, offline: 0, proxyOffline: 0, porEvento: {} };
    var i = 0;

    function passo() {
      if (opts.aindaVale && !opts.aindaVale()) { return; }
      var fim = Math.min(i + lote, lista.length);
      for (; i < fim; i++) {
        var t = lista[i] || {};
        var orig = t.origAbs || t.videoRaw || null;
        var off = false;
        if (orig) {
          try { off = !existe(orig); } catch (e) { off = true; }
        }
        flags[i] = off;
        var prox = t.proxyAbs || null, proxOff = false;
        if (prox) {
          try { proxOff = !existe(prox); } catch (e2) { proxOff = true; }
        }
        proxyFlags[i] = proxOff;
        res.total += 1;
        var ev = String(t.eventoId || t.evento || "");
        var reg = res.porEvento[ev];
        if (!reg) {
          reg = res.porEvento[ev] = { total: 0, offline: 0, proxyOffline: 0,
            nome: String(t.evento || ""), manifesto: t.eventoManifesto || "",
            origs: [], prefixo: "", exemplo: "",
            origens: { acervo: { total: 0, offline: 0 }, fala: { total: 0, offline: 0 } } };
        }
        reg.total += 1;
        if (proxOff) { reg.proxyOffline += 1; res.proxyOffline += 1; }
        var origem = t.origem === "fala" ? "fala" : "acervo";
        reg.origens[origem].total += 1;
        if (off) {
          reg.offline += 1;
          res.offline += 1;
          reg.origens[origem].offline += 1;
          // "Último local conhecido" só serve se for CAMINHO. Take vindo do
          // acervo legado sem entrada em originais cai no src cru, que às
          // vezes é só o NOME do clipe ("jorge e mateus 4K") — aí a faixa
          // mostrava o nome como se fosse pasta. O caminho de verdade mora em
          // legado.path_v6; ele entra AQUI, na exibição, e nunca no teste de
          // existência acima: memória de onde a mídia morava não é prova de
          // que ela está lá.
          var paraMostrar = orig;
          if (!ehCaminho(orig) && t.legado && ehCaminho(t.legado.path_v6)) {
            paraMostrar = t.legado.path_v6;
          }
          // teto: o prefixo estabiliza com poucos exemplos; guardar 1693 caminhos
          // por evento só pra isso seria memória jogada fora
          if (paraMostrar && reg.origs.length < 200) { reg.origs.push(paraMostrar); }
        }
      }
      if (i < lista.length) { agendar(passo); return; }
      for (var k in res.porEvento) {
        if (res.porEvento.hasOwnProperty(k)) {
          var r = res.porEvento[k];
          r.prefixo = prefixoComum(r.origs);
          r.exemplo = r.origs.length ? r.origs[0] : "";
          delete r.origs;
        }
      }
      if (opts.aoFim) { opts.aoFim(flags, res, proxyFlags); }
    }

    passo();
  }

  VIBE.acervoOffline = { varrer: varrer, prefixoComum: prefixoComum, canon: canon };
})();
