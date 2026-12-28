/* DECUPA.VIDEO v4 — takes-vazio.js
   Honestidade da aba Takes: tela vazia tem que dizer POR QUE está vazia.
   O editor que abre a aba e não vê nada pensa primeiro "perdi meu material".
   Quase sempre é só um filtro ligado. Módulo PURO: recebe o retrato da tela
   (quantos takes existem, quantos passaram, quais filtros estão ligados) e
   devolve a frase certa — e só oferece "limpar" quando limpar resolve.
   Devolve null quando há take na tela: painel calado é o certo aí. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function conta(v) {
    var n = Number(v);
    return (isFinite(n) && n > 0) ? Math.floor(n) : 0;
  }

  // nome em branco não vira filtro fantasma na frase
  function nomesLimpos(nomes) {
    var out = [], i, s;
    nomes = nomes || [];
    for (i = 0; i < nomes.length; i++) {
      s = String(nomes[i] == null ? "" : nomes[i]).replace(/^\s+|\s+$/g, "");
      if (s) { out.push(s); }
    }
    return out;
  }

  function decidir(ctx) {
    ctx = ctx || {};
    if (conta(ctx.visiveis) > 0) { return null; }

    var noAcervo = conta(ctx.totalNoAcervo);
    var nomes = nomesLimpos(ctx.filtros);

    // lote desmarcado vem antes: o gesto que resolve é marcar o lote
    if (conta(ctx.acervosDisponiveis) > 0 && conta(ctx.acervosMarcados) === 0) {
      return { tipo: "sem-lote", limpar: false, filtros: nomes,
        texto: "Marque um ou mais lotes em Lotes usados para ver os takes." };
    }
    if (!noAcervo) {
      return { tipo: "sem-takes", limpar: false, filtros: nomes,
        texto: "Ainda não há take nenhum neste acervo. Decupe um material em " +
          "Produzir ▸ Decupagem e os takes aparecem aqui." };
    }
    if (ctx.buscaImagem) {
      return { tipo: "busca-imagem", limpar: false, filtros: nomes,
        texto: "A busca por imagem não achou nenhum take para revisar. " +
          "Os " + noAcervo + " takes do acervo continuam guardados." };
    }
    if (nomes.length) {
      return { tipo: "filtro", limpar: true, filtros: nomes,
        texto: "Nenhum take passou pelos filtros ligados agora: " +
          nomes.join(" · ") + ". Os " + noAcervo +
          (noAcervo === 1 ? " take continua guardado" : " takes continuam guardados") +
          " — é só o filtro escondendo." };
    }
    return { tipo: "sem-visiveis", limpar: false, filtros: nomes,
      texto: "Nenhum take para mostrar agora." };
  }

  VIBE.takesVazio = { decidir: decidir };
})();
