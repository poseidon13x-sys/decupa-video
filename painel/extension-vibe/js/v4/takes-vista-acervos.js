/* DECUPA.VIDEO v4 — takes-vista-acervos.js
   Como os ACERVOS se arrumam na tela da aba Takes. Dois pedidos do editor de
   02/09/2026, com 5 acervos marcados e 5.255 takes na grade:

   1) "deixar cada acervo minimizável" — o cabeçalho de cada acervo fecha e
      abre; fechado, nenhum take dele ocupa a tela (nem o aviso de vazio).
   2) "um botão pra ver todos os acervos juntos, sem separar por grupo, todos
      misturados como um acervo só" — as seções de acervo viram UMA seção, e a
      ordem passa a ser a GLOBAL (a que o editor escolheu em Ordenar), não a
      dos acervos emendados um atrás do outro.

   Módulo PURO, no mesmo contrato do takes-familias.js: recebe as seções que o
   eventosSecoes() da aba montou (mais a lista já filtrada e ordenada) e
   devolve seções ou linhas do grid. Sem DOM, sem ponte, sem estado.

   Duas regras que NÃO se negociam aqui:
   - FALA não entra na mistura. Take de fala é classe própria (ele só entra pela
     ponte de fala e tem filtro próprio); misturar fala no bolo de imagem seria
     exatamente o que o produto proíbe. A seção "Fala" sobrevive intacta e
     continua por último.
   - Nenhum take some. O balde "Fora de evento" entra na mistura como qualquer
     outro acervo — ele existe justamente para ser a rede de segurança. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var ID_TODOS = "__todos__";
  var ID_FALA = "fala";

  // ------------------------------------------------------------- misturar
  /* Junta as seções de acervo numa só.
     lista é a lista JÁ filtrada e ordenada da aba: é dela que sai a ordem do
     misturado, senão "misturar" seria só emendar um acervo atrás do outro — que
     é exatamente o que o editor quer deixar de ver. A partição usada aqui é a
     mesma do eventosSecoes(): tudo que não é origem === "fala" pertence a
     alguma seção de acervo.
     Com menos de 2 acervos não há mistura: devolve as seções como vieram. */
  function misturar(secoes, lista) {
    secoes = secoes || [];
    lista = lista || [];
    var acervos = [], fala = [], i;
    for (i = 0; i < secoes.length; i++) {
      if (!secoes[i]) { continue; }
      if (secoes[i].id === ID_FALA) { fala.push(secoes[i]); }
      else { acervos.push(secoes[i]); }
    }
    if (acervos.length < 2) { return secoes; }

    var itens = [];
    for (i = 0; i < lista.length; i++) {
      if (lista[i] && lista[i].origem === "fala") { continue; }
      itens.push(lista[i]);
    }
    var nomes = [];
    for (i = 0; i < acervos.length; i++) { nomes.push(String(acervos[i].nome || "")); }

    var junto = {
      id: ID_TODOS,
      nome: "Todos os acervos juntos",
      status: "ok",
      contagem: itens.length,
      seqNome: "",
      itens: itens,
      ativo: false,
      misturado: true,
      acervos: nomes,
      procedencia: {
        tipo: "misto",
        rotulo: acervos.length + " acervos misturados",
        detalhe: nomes.join(" · ")
      }
    };
    return [junto].concat(fala);
  }

  // ------------------------------------------------------------- minimizar
  // Estado persistido: lista de ids de seção fechada. Só texto, sem repetir —
  // o snapshot volta do disco e pode vir com qualquer coisa dentro.
  function normalizarFechadas(bruto) {
    var out = [], visto = {}, i, id;
    // Array.isArray e não instanceof Array: o snapshot volta do estado (outro
    // realm no harness de teste, e JSON puro no produto) e instanceof mente.
    if (!Array.isArray(bruto)) { return out; }
    for (i = 0; i < bruto.length; i++) {
      if (bruto[i] === null || bruto[i] === undefined || bruto[i] === "") { continue; }
      id = String(bruto[i]);
      if (visto[id]) { continue; }
      visto[id] = 1;
      out.push(id);
    }
    return out;
  }

  function estaFechada(fechadas, id) {
    return normalizarFechadas(fechadas).indexOf(String(id)) >= 0;
  }

  // devolve uma lista NOVA (o chamador guarda a nova; nada muda embaixo dele)
  function alternarFechada(fechadas, id) {
    var atual = normalizarFechadas(fechadas), alvo = String(id), i = atual.indexOf(alvo);
    if (i >= 0) { atual.splice(i, 1); } else { atual.push(alvo); }
    return atual;
  }

  function idsDeSecoes(secoes) {
    var out = [], i;
    secoes = secoes || [];
    for (i = 0; i < secoes.length; i++) {
      if (secoes[i] && secoes[i].id != null) { out.push(String(secoes[i].id)); }
    }
    return out;
  }

  function todasFechadas(secoes, fechadas) {
    var ids = idsDeSecoes(secoes), i;
    if (!ids.length) { return false; }
    for (i = 0; i < ids.length; i++) {
      if (!estaFechada(fechadas, ids[i])) { return false; }
    }
    return true;
  }

  // ---------------------------------------------------------- linhas do grid
  /* As seções já no formato de LINHA do grid virtual da aba.
     opts.fechadas — ids fechados: a seção entra só com o cabeçalho.
     opts.familias — função opcional (itens) -> linhas, para o modo "agrupar por
                     cena". Só é chamada em seção ABERTA e com itens.
     O cabeçalho sempre sai, aberto ou fechado: é ele que o editor clica pra
     reabrir, e é ele que conta quantos takes estão guardados ali dentro. */
  function linhas(secoes, opts) {
    secoes = secoes || [];
    opts = opts || {};
    var out = [], i, j, sec, fechada;
    for (i = 0; i < secoes.length; i++) {
      sec = secoes[i];
      if (!sec) { continue; }
      fechada = estaFechada(opts.fechadas, sec.id);
      out.push({ tipo: "cabecalho", secao: sec, fechada: fechada });
      if (fechada) { continue; }
      if (!sec.itens || !sec.itens.length) {
        out.push({ tipo: "aviso", secao: sec });
        continue;
      }
      if (opts.familias) {
        out = out.concat(opts.familias(sec.itens));
        continue;
      }
      for (j = 0; j < sec.itens.length; j++) {
        out.push({ tipo: "take", take: sec.itens[j] });
      }
    }
    return out;
  }

  VIBE.takesVistaAcervos = {
    ID_TODOS: ID_TODOS,
    misturar: misturar,
    normalizarFechadas: normalizarFechadas,
    estaFechada: estaFechada,
    alternarFechada: alternarFechada,
    idsDeSecoes: idsDeSecoes,
    todasFechadas: todasFechadas,
    linhas: linhas
  };
})();
