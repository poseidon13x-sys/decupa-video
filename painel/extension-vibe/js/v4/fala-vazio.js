/* DECUPA.VIDEO v4 — fala-vazio.js
   Honestidade da aba Fala: tela vazia tem que dizer POR QUE está vazia.
   A Fala tinha duas frases genéricas — "Nenhum arquivo marcado." e "Nenhum
   bloco bate com estes filtros." — e quatro causas bem diferentes por trás
   delas: nunca marquei arquivo, marquei e ainda não transcrevi, transcrevi e
   não havia voz, ou é só um filtro ligado. A frase errada mandava o editor
   procurar o problema no lugar errado (o mesmo defeito que o bloco 2 achou na
   aba Takes).

   Módulo PURO: recebe o retrato da tela e devolve o que dizer — o que está
   vazio, por quê e qual o próximo gesto. Devolve null quando há o que mostrar:
   painel calado é o certo aí. Só oferece limpar filtro quando limpar resolve. */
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

  function plural(n, um, muitos) { return n === 1 ? um : muitos; }

  // A lista de "Arquivos marcados como fala".
  //   ctx.fontes — quantos arquivos estão marcados agora
  //   ctx.blocos — quantos blocos de transcrição já existem no projeto
  function decidirFontes(ctx) {
    ctx = ctx || {};
    if (conta(ctx.fontes) > 0) { return null; }
    var blocos = conta(ctx.blocos);
    if (blocos) {
      // Rede de segurança: a lista de fontes normalmente se reconstrói sozinha
      // a partir do manifesto (fala-ui::lerFontes), então este estado só
      // aparece quando o manifesto não sabe mais de onde veio o áudio. Ainda
      // assim ele existe: lista vazia aqui NÃO quer dizer material perdido, e é
      // isso que o editor precisa ler em vez de "Nenhum arquivo marcado".
      return { tipo: "sem-arquivo-com-transcricao",
        texto: "Nenhum arquivo marcado agora. A transcrição que está abaixo (" +
          blocos + plural(blocos, " bloco", " blocos") + ") continua valendo — " +
          "marcar arquivo aqui serve para transcrever mais." };
    }
    return { tipo: "sem-arquivo",
      texto: "Nenhum arquivo marcado ainda. Use «+ Arquivos» para escolher no " +
        "disco, ou «Usar seleção da timeline» para pegar o que está selecionado " +
        "no Premiere." };
  }

  // A lista de blocos transcritos.
  //   ctx.visiveis   — quantos passaram pelos filtros
  //   ctx.blocos     — quantos existem na transcrição
  //   ctx.fontes     — quantos arquivos estão marcados
  //   ctx.transcrito — já rodou uma transcrição neste projeto?
  //   ctx.filtros    — nomes dos filtros ligados agora
  function decidirBlocos(ctx) {
    ctx = ctx || {};
    if (conta(ctx.visiveis) > 0) { return null; }
    var blocos = conta(ctx.blocos), fontes = conta(ctx.fontes);
    var nomes = nomesLimpos(ctx.filtros);

    if (!blocos) {
      // três causas que a frase única escondia, em ordem de quem chegou mais longe
      if (ctx.transcrito) {
        return { tipo: "sem-fala", limpar: false, filtros: nomes,
          texto: "A transcrição rodou, mas não achei fala nenhuma nestes " +
            "arquivos. Confira se o áudio tem voz (e não só música ou ambiente); " +
            "se tiver, marque outro arquivo e transcreva de novo." };
      }
      if (fontes) {
        return { tipo: "nao-transcrito", limpar: false, filtros: nomes,
          texto: fontes + plural(fontes, " arquivo marcado", " arquivos marcados") +
            " esperando. Clique em «Transcrever " + fontes +
            plural(fontes, " arquivo", " arquivos") + "» aqui em cima — pode " +
            "levar vários minutos." };
      }
      return { tipo: "sem-arquivo", limpar: false, filtros: nomes,
        texto: "Ainda não há transcrição. Marque os arquivos acima e transcreva." };
    }
    if (nomes.length) {
      return { tipo: "filtro", limpar: true, filtros: nomes,
        texto: "Nenhum bloco passou pelos filtros ligados agora: " +
          nomes.join(" · ") + ". Os " + blocos +
          plural(blocos, " bloco continua guardado", " blocos continuam guardados") +
          " — é só o filtro escondendo." };
    }
    return { tipo: "sem-visiveis", limpar: false, filtros: nomes,
      texto: "Nenhum bloco para mostrar agora." };
  }

  // A biblioteca de trechos ouro dentro do Diretor IA. Aqui a frase antiga não
  // mentia (o Diretor só desenha a biblioteca quando existe fala ouro, então a
  // busca era mesmo a única causa) — ela só não ensinava nada: não dizia o que
  // foi procurado, nem que o material continua guardado, nem como desfazer.
  // O ramo "sem-ouro" é guarda: se um dia a biblioteca passar a ser desenhada
  // sem fala ouro nenhuma, a frase certa já existe em vez de culpar a busca.
  //   ctx.visiveis — quantos trechos passaram pela busca
  //   ctx.total    — quantos trechos ouro existem
  //   ctx.busca    — o que está digitado agora
  function decidirBiblioteca(ctx) {
    ctx = ctx || {};
    if (conta(ctx.visiveis) > 0) { return null; }
    var total = conta(ctx.total);
    var termo = String(ctx.busca == null ? "" : ctx.busca).replace(/^\s+|\s+$/g, "");
    if (!total) {
      return { tipo: "sem-ouro", limpar: false, busca: termo,
        texto: "Este projeto ainda não tem fala ouro. Use «Decupar fala agora» " +
          "nas opções do Diretor, ou decupe a fala em Produzir ▸ Decupagem." };
    }
    if (termo) {
      return { tipo: "busca", limpar: true, busca: termo,
        texto: "Nenhum trecho ouro tem «" + termo + "». Os " + total +
          plural(total, " trecho continua", " trechos continuam") +
          " na biblioteca — é só a busca escondendo." };
    }
    return { tipo: "sem-visiveis", limpar: false, busca: termo,
      texto: "Nenhum trecho para mostrar agora." };
  }

  VIBE.falaVazio = { decidirFontes: decidirFontes, decidirBlocos: decidirBlocos,
    decidirBiblioteca: decidirBiblioteca };
})();
