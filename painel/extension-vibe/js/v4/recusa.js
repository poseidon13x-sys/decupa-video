/* DECUPA.VIDEO v4 — recusa.js
   RECUSA COM AÇÃO. Quando o painel barra um gesto do editor, ele não pode só
   dizer o que deu errado e sumir em 3,2s: precisa oferecer o gesto que
   destrava. A aba Livre já faz isso desde a Fatia 7 (o quadro que aparece em
   cima do tile, com o motivo e um botão). Este módulo é aquele mecanismo
   tirado de dentro da Livre para que qualquer tela use — a Livre continua
   lendo a recusa por aqui, letra por letra igual antes.

   Duas leis, herdadas da tela vazia da aba Takes:
   1) só oferece botão quando o botão RESOLVE. Sem destino de verdade e sem
      ação do chamador, o aviso sai igual ao de hoje, seco e curto.
   2) o aviso que traz botão espera o editor: não evapora sozinho.

   Núcleo puro (resolver/plano) roda em Node; ir/avisar tocam a tela. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // A leitura que a Livre sempre fez: da frase da recusa para o gesto que
  // destrava. Ordem importa — a primeira que casar ganha.
  var REGRAS = [
    // Grading sem o look registrado: a frase já sai leiga de lá (o nome do look
    // muda), então `texto` fica vazio de propósito — o botão abre o lápis, onde
    // mora a lista de looks, o estado de cada um e o botão de registrar.
    // As quatro primeiras frases nasceram com a auto-cura (26/08): «registrei o
    // look…», «não consegui registrar o look…», «não encontrei o look…». Sem
    // reconhecê-las, o quadro caía no genérico «Tentar de novo», que não
    // destrava nada — clicar de novo daria exatamente a mesma recusa.
    { re: /(?:registrei|registrar|encontrei) o look «|looks do DECUPA\.VIDEO|look «[^»]*» ainda não está/i,
      destino: "ajustes-ferramenta", rotulo: "Ver os looks", texto: "" },
    { re: /escolha.*overlay|overlay.*primeiro|abra.*transi/i,
      destino: "ajustes-ferramenta", rotulo: "Escolher overlay",
      texto: "Escolha um overlay para usar nas transições." },
    { re: /mídia.*não encontrada|mídia\(s\).*projeto|caminho conferido|offline/i,
      destino: "localizar-arquivo", rotulo: "Localizar arquivo",
      texto: "O arquivo deste take não foi confirmado no caminho salvo." },
    { re: /grade.*batida|batida.*grade|crie a grade/i,
      destino: "produzir-musica", rotulo: "Criar a grade da música",
      texto: "Esta sequência ainda não tem grade." },
    { re: /proxy|originais? pesad/i,
      destino: "produzir-proxies", rotulo: "Criar proxies",
      texto: "Faltam proxies para proteger os originais." },
    { re: /pool|outro take|take compat.vel/i,
      destino: "escolher-pool", rotulo: "Escolher pool",
      texto: "Falta um take que sirva para esta troca." },
    { re: /sem sequ|abra uma sequ|selecione|selecionado|playhead|corte sob|clipe sob/i,
      destino: "reler-selecao", rotulo: "Ler seleção",
      texto: "A seleção ainda não serve para esta ferramenta." },
    // a frase mudou com o cutover F6, e as duas antigas continuam sendo lidas:
    // recado de erro é texto solto (pode vir do motor em python, de um projeto
    // velho, de um log) — parar de reconhecer o de ontem só tiraria o botão
    { re: /configure o projeto|no Preparar primeiro|traga o material do projeto/i,
      destino: "produzir-brutos", rotulo: "Abrir Produzir ▸ Brutos",
      texto: "Falta trazer o material deste projeto." }
  ];

  // Destinos que o painel sabe abrir sozinho. Quem não está aqui (ler seleção,
  // escolher pool, localizar arquivo, tentar de novo) só vira botão quando o
  // chamador entrega a ação — são gestos que só existem dentro de uma tela.
  //
  // Cutover F6: as telas «Preparar» e «Montar» não existem mais — o trabalho
  // delas virou ETAPA da linha única da aba Produzir. O rótulo nomeia a etapa
  // como ela aparece na linha, pra o editor reconhecer onde vai cair.
  var TELAS = {
    "produzir-brutos":    "Abrir Produzir ▸ Brutos",
    "produzir-proxies":   "Abrir Produzir ▸ Proxies",
    "produzir-decupagem": "Abrir Produzir ▸ Decupagem",
    "produzir-musica":    "Abrir Produzir ▸ Música e batida",
    "produzir-fala":      "Abrir Produzir ▸ Fala",
    "produzir-resumo":    "Abrir Produzir ▸ Resumo do evento",
    "produzir-ideia":     "Abrir Produzir ▸ Gerar ideia",
    "takes":              "Abrir Takes",
    "livre":              "Abrir Livre",
    "config":             "Abrir Ajustes"
  };

  // Os nomes de ontem continuam entrando por aqui: mais de uma dúzia de
  // chamadas espalhadas pelo painel dizem «preparar», «montar-som»,
  // «montar-fala». Renomear uma a uma seria mexer em doze arquivos pra dizer a
  // mesma coisa; a tradução mora num lugar só.
  var ALIAS = {
    "preparar":       "produzir-brutos",
    "montar-som":     "produzir-musica",
    "montar-fala":    "produzir-fala",
    "montar-diretor": "produzir-ideia"
  };
  // O campo `foco` já carregava a SUB-etapa muito antes de existir a linha:
  // «.modulo-comecar» apontava o bloco dos brutos e «.modulo-decupar» o da
  // decupagem — os dois blocos do antigo Preparar. Sem esta leitura, as oito
  // recusas que dizem «preparar» aterrissariam todas na etapa 1, e metade
  // delas fala justamente de decupagem.
  var FOCO_ETAPA = {
    ".modulo-comecar": "produzir-brutos",
    ".modulo-decupar": "produzir-decupagem"
  };
  // tela -> etapa da linha (o registro é o produzir.js::ETAPAS). O id da
  // decupagem é «decup»: escrever «decupagem» aqui viraria no-op silencioso.
  var ETAPA_DE = {
    "produzir-brutos":    "brutos",
    "produzir-proxies":   "proxies",
    "produzir-decupagem": "decup",
    "produzir-musica":    "musica",
    "produzir-fala":      "fala",
    "produzir-resumo":    "resumo",
    "produzir-ideia":     "ideia"
  };
  var ANCORA_ETAPA = '[data-etapa="';

  function texto(v) { return String(v == null ? "" : v); }

  // A tradução acontece numa porta só, e é idempotente: destino que já é da
  // linha nova atravessa sem mudar. O `foco` manda mais que o destino porque é
  // mais específico — ele sempre soube de qual dos dois blocos se tratava.
  function destinoReal(destino, foco) {
    var alvo = texto(destino);
    if (alvo === "preparar" && FOCO_ETAPA[texto(foco)]) { return FOCO_ETAPA[texto(foco)]; }
    return ALIAS[alvo] || alvo;
  }

  // ---------- núcleo puro ----------
  function resolver(mensagem) {
    var m = texto(mensagem), i;
    for (i = 0; i < REGRAS.length; i++) {
      if (REGRAS[i].re.test(m)) {
        // regra sem texto próprio = a mensagem que veio já fala com o editor
        return { destino: REGRAS[i].destino, rotulo: REGRAS[i].rotulo,
          texto: REGRAS[i].texto || m };
      }
    }
    return { destino: "tentar-de-novo", rotulo: "Tentar de novo",
      texto: m || "Não deu para concluir." };
  }

  // Decide o que a tela vai mostrar. `opcoes`:
  //   tipo    — "erro" (padrão) | "info" | "ok", igual ao toast de hoje
  //   destino — tela que resolve (ver TELAS)
  //   foco    — seletor do bloco que deve entrar em cena ao chegar lá
  //   rotulo  — nome do botão (quando o padrão da tela não serve)
  //   aoAgir  — ação própria do chamador; exige rotulo
  function plano(mensagem, opcoes) {
    opcoes = opcoes || {};
    var frase = texto(mensagem);
    var foco = texto(opcoes.foco);
    var destino = destinoReal(opcoes.destino, foco);
    var rotulo = texto(opcoes.rotulo);
    var proprio = typeof opcoes.aoAgir === "function";
    if (!destino && !proprio) {
      var lido = resolver(frase);
      destino = lido.destino;
      if (!rotulo) { rotulo = lido.rotulo; }
    }
    if (!rotulo && TELAS[destino]) { rotulo = TELAS[destino]; }
    return {
      texto: frase,
      tipo: texto(opcoes.tipo) || "erro",
      destino: destino,
      foco: foco,
      rotulo: rotulo,
      temAcao: !!(rotulo && (proprio || TELAS[destino]))
    };
  }

  // ---------- toca a tela ----------
  // Rolagem das telas que NÃO são etapa da linha (os Ajustes, por exemplo).
  // Quando o destino é uma etapa, quem rola é a porta da aba Produzir, pela
  // âncora [data-etapa] — os seletores de foco legados («.modulo-comecar»,
  // «.modulo-decupar») não existem no DOM desde o cutover, e chamá-los aqui
  // era um no-op silencioso.
  function focar(seletor) {
    if (!seletor || !document.querySelector) { return; }
    var alvo = null;
    try { alvo = document.querySelector(seletor); } catch (e) { alvo = null; }
    if (alvo && alvo.scrollIntoView) {
      try { alvo.scrollIntoView({ block: "start" }); } catch (eRolar) {}
    }
  }

  function ir(destino, extras) {
    extras = extras || {};
    var nav = VIBE.nav || {};
    var foco = texto(extras.foco);
    var alvo = destinoReal(destino, foco);
    if (!TELAS[alvo] || !nav.irAba) { return false; }
    var etapa = ETAPA_DE[alvo];
    if (etapa) {
      // a porta da aba faz o pouso inteiro: abre a etapa (sem fechá-la se ela
      // já estiver aberta), leva o editor até a aba e ROLA a tela até o bloco.
      // Ela devolve false quando a aba está ausente (o interruptor de
      // emergência) — aí quem aterrissa o editor é a rede de migração do
      // nav.js, que sempre cai numa tela que existe.
      if (!nav.irProduzir || !nav.irProduzir(etapa, ANCORA_ETAPA + etapa + '"]')) {
        nav.irAba("produzir");
      }
      return true;
    }
    nav.irAba(alvo);
    focar(foco);
    return true;
  }

  // O jeito de recusar fora da Livre: o mesmo toast de sempre, com o botão que
  // destrava quando existe um. Sem ação real, é o toast de hoje sem mudança.
  function avisar(mensagem, opcoes) {
    opcoes = opcoes || {};
    var p = plano(mensagem, opcoes);
    var toast = (VIBE.ui && VIBE.ui.toast) ? VIBE.ui.toast : null;
    if (!toast) { return null; }
    if (!p.temAcao) { return toast(p.texto, p.tipo); }
    return toast(p.texto, p.tipo, {
      acao: {
        rotulo: p.rotulo,
        aoClicar: function () {
          if (typeof opcoes.aoAgir === "function") { opcoes.aoAgir(); return; }
          ir(p.destino, p);
        }
      }
    });
  }

  VIBE.recusa = {
    resolver: resolver,
    plano: plano,
    ir: ir,
    avisar: avisar,
    telas: function () {
      var copia = {}, k;
      for (k in TELAS) { if (Object.prototype.hasOwnProperty.call(TELAS, k)) { copia[k] = TELAS[k]; } }
      return copia;
    }
  };
})();
