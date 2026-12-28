/* DECUPA.VIDEO v4 — takes-familias.js
   Famílias de cena na aba Takes, como MODO DE VISUALIZAÇÃO OPCIONAL.

   A decupagem já grava, em cada take, de qual CENA ele veio (campo "grupo" do
   manifesto — o cena_uid da análise de imagem). O painel recebia e jogava fora.
   Aqui esse campo vira agrupamento visível: os takes da mesma cena aparecem
   juntos, com um cabeçalho dizendo quantos são. Só quando o editor liga — o
   padrão da aba continua sendo a grade de sempre.

   Módulo PURO: recebe a lista de takes JÁ filtrada e ordenada pela aba e
   devolve as seções (ou as linhas do grid). Sem DOM, sem ponte, sem estado.

   Duas honestidades medidas nos acervos reais (8.023 takes):
   1) 44% dos takes não têm família — decupagem antiga, ou take descartado. Eles
      NÃO somem: vão para um balde no fim, com nome que diz o que são.
   2) o id da cena às vezes traz um nome vindo da análise ("palco-banda@1054892")
      e às vezes é só um número antigo ("131") ou um id de solitário. O rótulo
      numera sempre ("Cena 1", "Cena 2") e só mostra nome quando o dado TEM
      nome — nada de inventar rótulo bonito para id opaco. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var SEM = "__sem__";
  var ROTULO_SEM = "Sem família de cena";
  var AVISO_SEM_NENHUMA =
    "Nenhum destes takes tem família de cena. A família vem da análise de imagem " +
    "da decupagem, e material decupado antes disso não tem. Decupe de novo em " +
    "Produzir ▸ Decupagem para ganhar as famílias — ou desligue o agrupamento por cena e " +
    "volte para a grade de sempre.";

  // id da família do take. null = não tem (nulo, vazio, ou campo ausente).
  // Número e texto do MESMO id são a mesma família: manifesto antigo grava
  // inteiro ("131") e o novo grava texto.
  function idDe(take) {
    var g = take ? take.grupo : null;
    if (g === null || g === undefined) { return null; }
    var s = String(g).replace(/^\s+|\s+$/g, "");
    return s ? s : null;
  }

  // nome legível DENTRO do id, quando existe. "palco-banda@1054892" -> "palco
  // banda". Número puro e id de solitário não têm nome: devolve null e o rótulo
  // fica só com a numeração.
  function nomeDe(id) {
    var base = String(id).split("@")[0].replace(/^\s+|\s+$/g, "");
    if (!base || /^\d+$/.test(base) || base.indexOf("solo-") === 0) { return null; }
    var nome = base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    return nome ? nome : null;
  }

  function rotuloDe(id, ordem) {
    var nome = nomeDe(id);
    return "Cena " + ordem + (nome ? " · " + nome : "");
  }

  /* Agrupa a lista por família de cena.
     Devolve { secoes, comFamilia, semFamilia, aviso }:
       secoes  — famílias na ordem em que APARECERAM na lista (a ordenação que o
                 editor escolheu continua mandando dentro de cada família), e o
                 balde "sem família" sempre por último, quando existe;
       aviso   — texto só quando o modo está ligado e NENHUM take tem família
                 (tela que ensina em vez de tela muda). */
  function agrupar(itens) {
    itens = itens || [];
    var secoes = [], porId = {}, sem = [], i, id, sec;
    for (i = 0; i < itens.length; i++) {
      id = idDe(itens[i]);
      if (id === null) { sem.push(itens[i]); continue; }
      sec = porId[id];
      if (!sec) {
        sec = { id: id, rotulo: rotuloDe(id, secoes.length + 1), nome: nomeDe(id),
          ordem: secoes.length + 1, itens: [], n: 0 };
        porId[id] = sec;
        secoes.push(sec);
      }
      sec.itens.push(itens[i]);
      sec.n = sec.itens.length;
    }
    var comFamilia = itens.length - sem.length;
    if (sem.length) {
      secoes.push({ id: SEM, rotulo: ROTULO_SEM, nome: null, ordem: 0,
        itens: sem, n: sem.length });
    }
    return { secoes: secoes, comFamilia: comFamilia, semFamilia: sem.length,
      aviso: (itens.length && !comFamilia) ? AVISO_SEM_NENHUMA : null };
  }

  /* As mesmas seções já no formato de LINHA do grid virtual da aba — a aba só
     concatena. Nenhum take se perde: toda linha de take sai daqui. */
  function linhas(itens) {
    var r = agrupar(itens), out = [], i, j, sec;
    if (r.aviso) { out.push({ tipo: "aviso-familias", texto: r.aviso }); }
    for (i = 0; i < r.secoes.length; i++) {
      sec = r.secoes[i];
      out.push({ tipo: "familia", familia: sec });
      for (j = 0; j < sec.itens.length; j++) {
        out.push({ tipo: "take", take: sec.itens[j] });
      }
    }
    return out;
  }

  VIBE.takesFamilias = { agrupar: agrupar, linhas: linhas, idDe: idDe, nomeDe: nomeDe };
})();
