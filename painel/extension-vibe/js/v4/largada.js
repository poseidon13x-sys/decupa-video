/* DECUPA.VIDEO v4 - largada.js
   Logica pura da tela de LARGADA da Preparacao automatica (spec 2026-07-26 §6).
   Sem DOM e sem ponte: selecao por intervalo, validacao, montagem do plano e
   textos de resumo/progresso. Tudo aqui e testavel em node. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var ESCALAS = [
    { id: "quarto", nome: "Um quarto (recomendado)" },
    { id: "metade", nome: "Metade da resolucao" },
    { id: "adaptativa", nome: "Automatica" },
    { id: "original", nome: "Resolucao original" }
  ];
  var CODECS = [
    { id: "prores", nome: "Edição fluida" },
    { id: "h264", nome: "Compacto" }
  ];

  // Flags CONGELADAS do contrato do plano da fila (elo Gerar ideia, F5b).
  // Cada uma existe literalmente em diretor-args.js — o gerador ÚNICO que o
  // Manual (fluxo.js) e a Fila chamam; um guardião pytest pina o conjunto.
  // "--fps-timeline" é lido do host na armação (decisão 9); "--roteiro-fala"
  // só entra com a fala ligada e pronta. "--acervo <nomeLote>" NÃO é congelado:
  // a corrente acrescenta em runtime, depois de registrar o acervo fresco.
  var FLAGS_IDEIA = ["--modo", "--fonte", "--multibpm", "--camadas", "--opcoes",
    "--estilo", "--narrativa", "--cpm", "--generativo", "--motor-criativo",
    "--receita-criativa", "--ousadia-criativa", "--cronologico", "--efeitos",
    "--efeitos-permitidos", "--corte", "--fps-timeline", "--roteiro-fala"];

  // ---------------------------------------------------------------- selecao
  // Semantica de LISTA DE CONFERENCIA, nao de explorador: clicar em qualquer
  // lugar da linha alterna aquele item e mantem o resto; Shift marca o intervalo
  // do ancora ate o indice. Clique simples NAO zera a selecao — numa lista do
  // que vai ser copiado, perder as outras marcacoes por um clique e destrutivo.
  // Devolve SEMPRE um objeto novo {marcados: {indice: true}, ancora: n}.
  function alternar(sel, indice, mods) {
    sel = sel || { marcados: {}, ancora: -1 };
    mods = mods || {};
    var marcados = {}, k;
    for (k in sel.marcados) { if (sel.marcados[k]) { marcados[k] = true; } }
    if (mods.shift && sel.ancora >= 0) {
      var ini = Math.min(sel.ancora, indice), fim = Math.max(sel.ancora, indice);
      for (var i = ini; i <= fim; i++) { marcados[i] = true; }
      return { marcados: marcados, ancora: sel.ancora };
    }
    if (marcados[indice]) { delete marcados[indice]; } else { marcados[indice] = true; }
    return { marcados: marcados, ancora: indice };
  }

  // ------------------------------------------------------- soma sem duplicar
  // O mesmo take escolhido de novo no Explorer e reconhecido pelo caminho e
  // apenas somado. Nada e substituido: a lista so cresce, ate o editor limpar.
  function normalizarCaminho(c) {
    var s = String(c || "").replace(/\//g, "\\");
    // O Explorer/Node pode devolver a mesma mídia com o namespace estendido
    // do Windows. \\?\C:\x == C:\x e \\?\UNC\srv\x == \\srv\x.
    if (/^\\\\\?\\UNC\\/i.test(s)) { s = "\\\\" + s.slice(8); }
    else if (/^\\\\\?\\/i.test(s)) { s = s.slice(4); }
    return s.toLowerCase();
  }

  function somar(lista, novos) {
    var out = (lista || []).slice(), vistos = {}, i;
    for (i = 0; i < out.length; i++) { vistos[normalizarCaminho(out[i].caminho)] = true; }
    var entraram = 0;
    for (i = 0; i < (novos || []).length; i++) {
      var k = normalizarCaminho(novos[i].caminho);
      if (vistos[k]) { continue; }
      vistos[k] = true;
      out.push(novos[i]);
      entraram++;
    }
    out.sort(function (a, b) {
      var x = normalizarCaminho(a.caminho), y = normalizarCaminho(b.caminho);
      return x < y ? -1 : (x > y ? 1 : 0);
    });
    return { lista: out, novos: entraram, jaTinha: (novos || []).length - entraram };
  }

  // Indices dos caminhos dentro da lista. A lista reordena ao somar, entao toda
  // marcacao tem que ser refeita por CAMINHO — indice guardado vira lixo.
  function indicesDe(lista, caminhos) {
    var onde = {}, out = [], i;
    for (i = 0; i < (lista || []).length; i++) { onde[normalizarCaminho(lista[i].caminho)] = i; }
    for (i = 0; i < (caminhos || []).length; i++) {
      var ix = onde[normalizarCaminho(caminhos[i])];
      if (ix !== undefined) { out.push(ix); }
    }
    return out;
  }

  // Soma indices a uma selecao existente — nunca desmarca o que ja estava.
  function marcar(sel, indices) {
    var marcados = {}, k;
    for (k in ((sel && sel.marcados) || {})) { if (sel.marcados[k]) { marcados[k] = true; } }
    for (var i = 0; i < (indices || []).length; i++) { marcados[indices[i]] = true; }
    var ancora = (indices && indices.length) ? indices[indices.length - 1]
                                             : ((sel && sel.ancora) || -1);
    return { marcados: marcados, ancora: ancora };
  }

  // Depois que a lista reordena, o que estava marcado continua marcado — pelos
  // caminhos, nos indices novos.
  function remarcar(listaAntiga, sel, listaNova) {
    var caminhos = arquivosMarcados(listaAntiga, sel).map(function (a) { return a.caminho; });
    return marcar(nenhum(), indicesDe(listaNova, caminhos));
  }

  function todos(n) {
    var marcados = {};
    for (var i = 0; i < n; i++) { marcados[i] = true; }
    return { marcados: marcados, ancora: n > 0 ? 0 : -1 };
  }

  function nenhum() { return { marcados: {}, ancora: -1 }; }

  function indicesMarcados(sel) {
    var out = [];
    for (var k in (sel && sel.marcados) || {}) {
      if (sel.marcados[k]) { out.push(Number(k)); }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function arquivosMarcados(lista, sel) {
    var idx = indicesMarcados(sel), out = [];
    for (var i = 0; i < idx.length; i++) {
      if (lista[idx[i]]) { out.push(lista[idx[i]]); }
    }
    return out;
  }

  function bytesMarcados(lista, sel) {
    var itens = arquivosMarcados(lista, sel), soma = 0;
    for (var i = 0; i < itens.length; i++) { soma += Number(itens[i].bytes || 0); }
    return soma;
  }

  // Contrato único que a fila desenha. O disparo manual e a corrente em
  // segundo plano produzem exatamente estes três campos; fila-ui.js continua
  // sendo o único lugar que decide cor, contagem e aparência.
  function itensProgresso(manifest) {
    var vistos = {}, itens = [];
    ((manifest && manifest.clipes) || []).forEach(function (c) {
      var nome = String(c.nome || c.original || "").replace(/\\/g, "/").split("/").pop();
      var id = nome.replace(/\.[^.]+$/, "");
      if (!id || vistos[id]) { return; }
      vistos[id] = true;
      itens.push({ id: id, nome: nome || id, estado: "aguardando" });
    });
    return itens;
  }

  function idLote(form) {
    if (form.idLote) { return String(form.idLote); }
    var base = String(form.criadoEm || Date.now()).replace(/[^0-9]/g, "");
    return "lote-" + (base || String(Date.now())) + "-" + Math.floor(Math.random() * 100000);
  }

  // ---------------------------------------------------------------- validacao
  // Devolve [] quando pode disparar; senao a lista de pendencias em linguagem
  // do produto (o botao mostra a primeira).
  function validar(form) {
    form = form || {};
    var faltas = [];
    var fonte = form.fonte || ((form.ideia || {}).fonte) || {};
    if (String(fonte.tipo || "") === "selecao_timeline" && Number(fonte.timelineTotal) > 0) {
      form.selecionados = Number(fonte.timelineTotal);
    }
    // WP4b-2: a fila sem lote (resumo/ideia sobre acervo existente ou seleção)
    // não tem origem nem arquivos próprios — a régua do material não vale
    if (form.semLote !== true) {
      if (!form.origem) { faltas.push("Escolha a pasta de origem."); }
      if (!(form.selecionados > 0)) { faltas.push("Selecione ao menos um arquivo."); }
    }
    if (form.modo === "cartao" && !form.destino) { faltas.push("Escolha a pasta de destino."); }
    var nomeLote = String(form.nomeLote || "").replace(/^\s+|\s+$/g, "");
    if (!nomeLote) { faltas.push("Dê um nome para este lote."); }
    var chaveNome = nomeLote.toLowerCase();
    if ((form.nomesEmUso || []).some(function (nome) {
      return String(nome || "").replace(/^\s+|\s+$/g, "").toLowerCase() === chaveNome;
    })) {
      if (String(fonte.tipo || "") === "selecao_timeline") {
        faltas.push("Já existe um acervo chamado «" + nomeLote +
          "». Dê outro nome — ou deixe a sugestão.");
      } else {
        faltas.push("Já existe um lote com este nome. Escolha outro nome.");
      }
    }
    var e = form.etapas || {};
    // resumo/ideia também contam: um disparo só de resumo é válido (a corrente
    // pula as etapas desligadas e roda o elo sozinho).
    if (!e.backup && !e.proxies && !e.movimento && !e.fala && !e.resumo && !e.ideia) {
      faltas.push("Marque ao menos uma etapa.");
    }
    if (form.modo === "cartao" && !e.backup && (e.proxies || e.movimento || e.fala)) {
      faltas.push("Marque Backup antes de processar um cartão. Se ele já foi copiado, escolha Pasta já no computador.");
    }
    if (e.fala && form.falaModo === "selecao" && !(form.falaSelecionados > 0)) {
      faltas.push("Marque quais arquivos tem fala.");
    }
    // wp9: «Seguir sem proxy — avisado» é a ÚNICA exceção, e só por clique
    // do editor (form.semProxyAvisado === true); nunca padrão.
    if (e.movimento && !e.proxies && !form.temProxiesProntos && form.semProxyAvisado !== true) {
      faltas.push("A decupagem de movimento precisa de proxies: marque PROXY.");
    }
    // Mesmo gate que a estação manual de decupar já aplica
    // (VIBE.componentesRemotos.exigirNarrativa(), fluxo.js:rodarDecupagem) —
    // sem isto a porta única deixava disparar o lote inteiro (cópia, import,
    // sequência) só pra reportar "Fala: falhou" no fim. form.narrativaDisponivel
    // é preenchido por largada-ui.js:dados() a partir de
    // VIBE.componentesRemotos.narrativaDisponivel(); === false é EXPLÍCITO
    // (indisponível de verdade) — undefined (caller que não sabe) não bloqueia.
    if (e.fala && form.narrativaDisponivel === false) {
      faltas.push("A decupagem de fala precisa do componente Narrativa: baixe em Ajustes ▸ Componentes remotos.");
    }
    // FILA (F5b): a ideia depende de movimento novo OU de movimento já verde
    // herdado do lote (form.temMovimentoPronto, molde do temProxiesProntos).
    var fonteIdeia = (form.ideia || {}).fonte || { tipo: "fila_decupagem" };
    var tipoFonteIdeia = String(fonteIdeia.tipo || "fila_decupagem");
    if (e.ideia && tipoFonteIdeia === "fila_decupagem" &&
        !e.movimento && !form.temMovimentoPronto) {
      faltas.push("A ideia precisa da decupagem de movimento: marque Decupar movimento.");
    }
    if (e.ideia && tipoFonteIdeia === "acervo_existente" && !String(fonteIdeia.acervo || "")) {
      faltas.push("Escolha qual acervo existente vai fornecer os vídeos da montagem.");
    }
    if (e.ideia && tipoFonteIdeia === "selecao_timeline" &&
        (!String(fonteIdeia.timelinePath || "") || !(Number(fonteIdeia.timelineTotal) > 0))) {
      faltas.push("Capture a seleção da timeline antes de disparar a fila.");
    }
    // «nunca gerar às cegas» (decisão 8): sem a armação da ideia (args do
    // Diretor congelados pela mini-config), a fila não dispara.
    if (e.ideia && !((form.ideia || {}).args || []).length) {
      faltas.push("Configure a música, o estilo e a fala da ideia — sem isso a fila nunca gera às cegas: ela para e espera você.");
    }
    if (e.ideia && ((form.ideia || {}).falaDaFila || {}).usar && !e.fala) {
      faltas.push("A ideia espera a fala desta fila, mas «Decupar fala» não está marcada.");
    }
    // D27: com a seleção da timeline como origem, o movimento roda nos trechos selecionados
    // mesmo com a fala para todos (corrente.py) — a regra não se aplica.
    if (e.ideia && e.movimento && e.fala && form.falaModo !== "selecao" &&
        tipoFonteIdeia !== "selecao_timeline" &&
        !form.temMovimentoPronto) {
      faltas.push("Com a fala marcada para todos os arquivos não sobra material para decupar movimento, e a ideia ficaria esperando: escolha os arquivos de fala ou desmarque a ideia.");
    }
    return faltas;
  }

  // ---------------------------------------------------------------- plano
  function montarPlano(form) {
    form = form || {};
    var etapas = form.etapas || {};
    var fonte = form.fonte || ((form.ideia || {}).fonte) || {};
    var destino = form.modo === "cartao" ? form.destino : form.origem;
    var ident = idLote(form);
    // trim espelha o .strip() do Python (acervos.registrar): sem ele a chave
    // do acervo registrada pelo headless divergiria da usada na aterrissagem.
    var nomeLote = String(form.nomeLote || form.nomeBin || "Lote sem nome")
      .replace(/^\s+|\s+$/g, "") || "Lote sem nome";
    return {
      versao: 1,
      criadoEm: form.criadoEm || "",
      idLote: ident,
      filaId: "preparacao-" + ident,
      nomeLote: nomeLote,
      modo: form.modo === "cartao" ? "cartao" : "pasta",
      origem: String(form.origem || ""),
      destino: String(destino || ""),
      nomeBin: String(form.nomeBin || ""),
      selecao: (form.selecao || []).slice(),
      fonte: {
        tipo: String(fonte.tipo || "fila_decupagem"),
        acervo: String(fonte.acervo || ""),
        timelinePath: String(fonte.timelinePath || form.timelinePath || ""),
        timelineTotal: Number(fonte.timelineTotal) || 0,
        sequenceId: String(fonte.sequenceId || ""),
        sequenceName: String(fonte.sequenceName || "")
      },
      timelinePath: String(fonte.timelinePath || form.timelinePath || ""),
      // WP4b: a bin do Premiere como material — a identidade fica no plano
      // (o pouso não reimporta o que já está no projeto)
      bin: form.bin && form.bin.nodeId ? { nodeId: String(form.bin.nodeId),
        nome: String(form.bin.nome || ""), caminho: String(form.bin.caminho || "") } : null,
      semLote: form.semLote === true,     // WP4b-2: só resumo/ideia, sem material próprio
      acervo: form.acervo && form.acervo.nome ? { nome: String(form.acervo.nome),
        manifesto: String(form.acervo.manifesto || "") } : null,   // WP4b-2: material = acervo já decupado
      proxyPares: (form.proxyPares || []).map(function (par) {
        return { original: String((par || {}).original || ""),
          proxy: String((par || {}).proxy || "") };
      }),
      // wp9: a decisão explícita de decupar sem proxy viaja no plano — o
      // motor (corrente.py) só analisa o bruto quando isto é true.
      semProxyAvisado: form.semProxyAvisado === true,
      etapas: {
        // Plano legado de cartão não tinha este campo e sempre fazia backup.
        backup: form.modo === "cartao" ? etapas.backup !== false : false,
        proxies: !!etapas.proxies,
        movimento: !!etapas.movimento,
        fala: !!etapas.fala,
        // FILA (F5b): elos novos nascem desligados; plano antigo continua igual.
        resumo: !!etapas.resumo,
        ideia: !!etapas.ideia
      },
      fala: {
        modo: form.falaModo === "selecao" ? "selecao" : "todos",
        arquivos: (form.falaArquivos || []).slice()
      },
      // pasta de trabalho do projeto (_decupar/<projetoId>) — é onde o
      // resumo_evento_cli lê os takes decupados e grava o resumo.
      resumo: {
        pasta: String((form.resumo || {}).pasta || "")
      },
      // Fotografia editorial da timeline aberta no disparo. O material pode
      // ter resolução maior; isso não autoriza mudar o formato da entrega.
      sequencia: {
        w: Number((form.sequencia || {}).w) || 0,
        h: Number((form.sequencia || {}).h) || 0,
        fps: Number((form.sequencia || {}).fps) || 0
      },
      // armação congelada do elo Gerar ideia: os args host-free do Diretor
      // (subconjunto FLAGS_IDEIA do rodarDiretor) + o alvo da aterrissagem.
      // nomeNovo fica vazio de propósito: só nasce NA aterrissagem (F5c).
      ideia: {
        args: (((form.ideia || {}).args) || []).slice(),
        sequenceId: String((form.ideia || {}).sequenceId || ""),
        sequenceName: String((form.ideia || {}).sequenceName || ""),
        nomeNovo: "",
        camadaId: String((form.ideia || {}).camadaId || ""),
        fonte: {
          tipo: String((((form.ideia || {}).fonte || {}).tipo) || "fila_decupagem"),
          acervo: String((((form.ideia || {}).fonte || {}).acervo) || ""),
          timelinePath: String((((form.ideia || {}).fonte || {}).timelinePath) || ""),
          timelineTotal: Number((((form.ideia || {}).fonte || {}).timelineTotal)) || 0,
          sequenceId: String((((form.ideia || {}).fonte || {}).sequenceId) || ""),
          sequenceName: String((((form.ideia || {}).fonte || {}).sequenceName) || "")
        },
        falaDaFila: {
          usar: ((form.ideia || {}).falaDaFila || {}).usar === true,
          tetoS: Number(((form.ideia || {}).falaDaFila || {}).tetoS) || 30,
          papel: String(((form.ideia || {}).falaDaFila || {}).papel || ""),
          seed: Number(((form.ideia || {}).falaDaFila || {}).seed) || 0
        }
      },
      preset: {
        escala: form.escala || "adaptativa",
        codec: form.codec === "h264" ? "h264" : "prores",
        encoder: form.encoder || "auto",
        nome: form.presetNome || ""
      },
      mapa: {},
      estado: { fase: "criado", erro: null, porArquivo: {} },
      saidas: {},
      aterrissagem: { estado: "pendente" },
      pid: 0,
      heartbeat: ""
    };
  }

  // ---------------------------------------------------------------- textos
  function fmtBytes(n) {
    n = Number(n || 0);
    if (n >= 1099511627776) { return (n / 1099511627776).toFixed(1) + " TB"; }
    if (n >= 1073741824) { return (n / 1073741824).toFixed(1) + " GB"; }
    if (n >= 1048576) { return Math.round(n / 1048576) + " MB"; }
    return Math.max(1, Math.round(n / 1024)) + " KB";
  }

  function nomeEscala(id) {
    for (var i = 0; i < ESCALAS.length; i++) {
      if (ESCALAS[i].id === id) { return ESCALAS[i].nome; }
    }
    return "Metade da resolucao";
  }

  function nomeCodec(id) {
    return id === "h264" ? "H.264 compacto" : "ProRes Proxy";
  }

  // Resumo do que vai acontecer, em linguagem do produto.
  function resumo(form) {
    form = form || {};
    var e = form.etapas || {}, passos = [];
    if (form.modo === "cartao") {
      passos.push("copiar " + (form.selecionados || 0) + " arquivos (" +
        fmtBytes(form.bytes) + ") com verificacao");
    } else {
      passos.push("preparar " + (form.selecionados || 0) + " arquivos (" + fmtBytes(form.bytes) + ")");
    }
    if (e.proxies) {
      passos.push("gerar proxies " + nomeCodec(form.codec).toLowerCase() +
        " em " + nomeEscala(form.escala).toLowerCase());
    }
    if (e.movimento) { passos.push("decupar movimento"); }
    if (e.fala) {
      passos.push("decupar fala (" + (form.falaModo === "selecao"
        ? (form.falaSelecionados || 0) + " arquivos marcados" : "todos os arquivos") + ")");
    }
    if (e.resumo) { passos.push("resumir o evento"); }
    if (e.ideia) { passos.push("gerar a ideia"); }
    passos.push("importar e vincular no projeto");
    return passos.join(" → ");
  }

  // ------------------------------------------------- tempos medidos (dono)
  // Os carimbos `inicio`/`fim` por elo e o `iniciadoEm` global vêm do plano
  // em disco (a corrente carimba) — aqui só se SOMA e se FORMATA. Sempre
  // tempo PASSADO, medido; nunca estimativa (a regra «SEM ETA» continua).
  // Plano velho sem carimbos devolve tudo vazio e a tela simplesmente omite.
  function segundosDoCarimbo(t) {
    if (!t || !t.inicio || !t.fim) { return null; }
    var a = Date.parse(String(t.inicio)), b = Date.parse(String(t.fim));
    if (isNaN(a) || isNaN(b) || b < a) { return null; }
    return Math.round((b - a) / 1000);
  }

  function temposDoPlano(plano) {
    plano = plano || {};
    var tempos = plano.tempos || {};
    var etapas = plano.etapas || {};
    var saidas = plano.saidas || {};
    // elo armado mas PULADO (movimento sem proxy, resumo sem pasta, fala sem
    // venv) não conta pro display: «levou menos de 1 min» seria número falso
    // — o motivo do pulo já aparece na linha própria do relatório.
    function pulada(s) { s = s || {}; return !!(s.pulado || s.indisponivel); }
    var puladas = {
      movimento: pulada(saidas.resumo_movimento),
      fala: pulada(saidas.resumo_fala),
      resumo: pulada(saidas.resumo_evento),
      ideia: pulada(saidas.ideia)
    };
    function soma(chaves) {
      var total = null, i, s;
      for (i = 0; i < chaves.length; i++) {
        if (puladas[chaves[i]]) { continue; }   // soma só quem trabalhou
        s = segundosDoCarimbo(tempos[chaves[i]]);
        if (s !== null) { total = (total === null ? 0 : total) + s; }
      }
      return total;
    }
    var todosElos = ["copiar", "manifesto", "proxies", "movimento", "fala",
      "resumo", "ideia"];
    var fim = "", fimMs = 0, i, t, ms;
    for (i = 0; i < todosElos.length; i++) {
      t = tempos[todosElos[i]] || {};
      ms = t.fim ? Date.parse(String(t.fim)) : NaN;
      if (!isNaN(ms) && ms >= fimMs) { fimMs = ms; fim = String(t.fim); }
    }
    return {
      // grupo só existe com a etapa ARMADA: elo pulado carimba duração ~zero,
      // e mostrar «backup levou 0 min» num plano sem backup seria mentira.
      backup: etapas.backup ? soma(["copiar", "manifesto"]) : null,
      proxies: etapas.proxies ? soma(["proxies"]) : null,
      // a decupagem que o dono compara com o tempo dele: movimento + fala —
      // o backup NUNCA entra nesta soma.
      decupagem: (etapas.movimento || etapas.fala)
        ? soma(["movimento", "fala"]) : null,
      resumo: etapas.resumo ? soma(["resumo"]) : null,
      ideia: etapas.ideia ? soma(["ideia"]) : null,
      total: soma(todosElos),
      iniciadoEm: String(plano.iniciadoEm || ""),
      terminouEm: fim
    };
  }

  // «47 min», «1h 12min», «menos de 1 min» — PT-BR leigo, sem segundos exatos
  // acima de 1 min (discrição > precisão).
  function fmtDuracao(segundos) {
    if (segundos === null || segundos === undefined) { return ""; }
    var s = Number(segundos);
    if (isNaN(s) || s < 0) { return ""; }
    if (s < 60) { return "menos de 1 min"; }
    var min = Math.round(s / 60);
    if (min < 60) { return min + " min"; }
    var h = Math.floor(min / 60), m = min % 60;
    return h + "h" + (m ? " " + m + "min" : "");
  }

  // wp7e/E2+E3: o mesmo tempo, com o SEGUNDO de volta. «menos de 1 min» é
  // discrição boa pra um relatório da manhã e ruim pro que o dono pediu: ele
  // quer comparar «11 s» de proxy com «16 min 51 s» de material — e «menos de
  // 1 min» apaga exatamente a parte que impressiona. Acima de 1 h o segundo
  // vira ruído e sai de cena.
  function fmtDuracaoExata(segundos) {
    if (segundos === null || segundos === undefined) { return ""; }
    var s = Math.round(Number(segundos));
    if (isNaN(s) || s < 0) { return ""; }
    if (s < 60) { return s + " s"; }
    if (s < 3600) {
      var min = Math.floor(s / 60), resto = s % 60;
      return min + " min" + (resto ? " " + resto + " s" : "");
    }
    var h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    if (m === 60) { h += 1; m = 0; }
    return h + " h" + (m ? " " + m + " min" : "");
  }

  // "HH:MM" no relógio da máquina do editor — pro «começou às HH:MM».
  function horaLocal(iso) {
    if (!iso) { return ""; }
    var d = new Date(String(iso));
    if (isNaN(d.getTime())) { return ""; }
    function dois(n) { return (n < 10 ? "0" : "") + n; }
    return dois(d.getHours()) + ":" + dois(d.getMinutes());
  }

  var ROTULO_FASE = {
    criado: "Preparando",
    // wp7a/A8: a retomada é uma fase de verdade (ponte.js a grava antes de
    // repartir) — chamá-la de «Preparando» dizia a coisa errada pro editor
    // que acabou de clicar «retomar a fila».
    retomando: "Retomando",
    copiar: "Copiando e verificando",
    manifesto: "Lendo os arquivos",
    proxies: "Gerando proxies",
    movimento: "Decupando movimento",
    fala: "Decupando fala",
    resumo: "Resumindo o evento",
    ideia: "Gerando a ideia",
    concluida: "Concluída",
    cancelada: "Cancelada",
    erro: "Interrompida"
  };

  // wp7b/B2: a UNIDADE do que está sendo contado. «4 de 62» solto não diz
  // nada; «4 de 62 fontes» diz. O DETALHE manda (é ele que sabe o que conta);
  // a fase é só o fallback de quem ainda não publica detalhe. Sub-etapa
  // desconhecida devolve "" — a régua fica sem unidade em vez de inventar uma.
  var UNIDADE_DETALHE = {
    "copiando": "arquivos",
    "verificando": "arquivos",
    "conferindo o backup": "arquivos",
    "lendo metadados": "arquivos",
    "gerando proxy": "arquivos",
    "analisando fontes": "fontes",
    "pontuando candidatos": "candidatos",
    "analisando takes com IA": "takes",
    "gerando miniaturas": "takes",
    "montando entrega": "takes",
    "classificando takes": "passos",
    "gravando resultado": "passos"
  };
  var UNIDADE_FASE = {
    copiar: "arquivos", manifesto: "arquivos", proxies: "arquivos",
    resumo: "passos", ideia: "passos"
  };
  function unidadeDoProgresso(fase, detalhe) {
    var d = String(detalhe || "");
    if (UNIDADE_DETALHE.hasOwnProperty(d)) { return UNIDADE_DETALHE[d]; }
    return UNIDADE_FASE[String(fase || "")] || "";
  }
  // «Decupando movimento · movimento (14/62)»: nas fases do pipeline o campo
  // atual trazia o nome do ELO, não o do arquivo — e o cartão repetia a fase
  // como se fosse um take. Só nome de ARQUIVO entra no rótulo; o resto some.
  function arquivoDoProgresso(atual, fase, rotulo) {
    var a = String(atual || "").replace(/^\s+|\s+$/g, "");
    if (!a) { return ""; }
    var chave = a.toLowerCase();
    if (chave === String(fase || "").toLowerCase()) { return ""; }
    if (chave === String(rotulo || "").toLowerCase()) { return ""; }
    if (ROTULO_FASE.hasOwnProperty(chave)) { return ""; }
    return a;
  }

  // Le o plano em disco e devolve o que a fila precisa mostrar.
  function progressoDoPlano(plano) {
    plano = plano || {};
    var est = plano.estado || {};
    var pr = est.progresso || {};
    var fase = String(est.fase || "criado");
    var rotulo = ROTULO_FASE[fase] || "Preparando";
    var terminou = fase === "concluida" || fase === "cancelada" || fase === "erro";
    // Terminal vence qualquer fotografia anterior: não sobra percentual,
    // estimativa, arquivo ou etapa de quando o trabalho ainda rodava.
    if (terminou) {
      return { fase: fase, rotulo: rotulo, feito: 0, total: 0, etapa: "", itens: [],
        atual: "", unidade: "", passo: 0, passos: 0,
        bytesFeitos: 0, bytesTotal: 0, mbps: 0, percentual: null,
        bytesFeitosLote: 0, bytesTotalLote: 0, etaSeg: null, decorridoSeg: 0,
        terminou: true, erro: est.erro || null };
    }
    var detalhe = String(pr.detalhe || "");
    var arquivo = arquivoDoProgresso(pr.atual, fase, rotulo);
    var itens = est.itens instanceof Array ? est.itens.map(function (item) {
      return { id: String(item.id || ""), nome: String(item.nome || item.id || ""),
        estado: String(item.estado || "aguardando") };
    }) : [];
    return {
      fase: fase,
      rotulo: rotulo + (arquivo ? " · " + arquivo : ""),
      atual: arquivo,
      feito: Number(pr.feitos || 0),
      total: Number(pr.total || 0),
      etapa: detalhe,
      unidade: unidadeDoProgresso(fase, detalhe),
      // B2: o backup roda em DOIS passes (copiar+verificar e depois conferir o
      // destino). Sem dizer em qual deles está, a régua parecia voltar do zero
      // no meio do caminho — «conferindo o backup 0%» depois de 100% copiado.
      passo: Math.max(0, Number(pr.passo || 0)),
      passos: Math.max(0, Number(pr.passos || 0)),
      bytesFeitos: Math.max(0, Number(pr.bytesFeitos || 0)),
      bytesTotal: Math.max(0, Number(pr.bytesTotal || 0)),
      // bytes do ELO INTEIRO (não do arquivo da vez): é essa a régua que o
      // editor lê pra saber quanto falta do lote.
      bytesFeitosLote: Math.max(0, Number(pr.bytesFeitosLote || 0)),
      bytesTotalLote: Math.max(0, Number(pr.bytesTotalLote || 0)),
      mbps: Math.max(0, Number(pr.mbps || 0)),
      percentual: pr.percentual == null ? null :
        Math.max(0, Math.min(100, Number(pr.percentual || 0))),
      // B4: ETA só existe onde o brain MEDIU (cópia/conferência/proxies, e só
      // depois da amostra). Ausente = null — a tela mostra o DECORRIDO, nunca
      // uma extrapolação (era daí que saía o «faltam 6 h» da conferência).
      etaSeg: pr.etaSeg == null ? null : Math.max(0, Number(pr.etaSeg) || 0),
      decorridoSeg: Math.max(0, Number(pr.decorridoSeg || 0)),
      itens: itens,
      terminou: false,
      erro: est.erro || null
    };
  }

  // wp7b/B7: numa fila que PAROU (cancelada ou interrompida), o elo armado que
  // nunca chegou a rodar não «falhou» — ele NÃO RODOU. Dizer «Movimento:
  // falhou — a preparação foi cancelada antes de confirmar resultado» de uma
  // etapa que o laço sequer alcançou é acusar um erro que não houve.
  // O discriminador é o carimbo que a corrente deixa ao ENTRAR no elo
  // (tempos[elo].inicio): sem ele, o laço parou antes. Plano antigo — sem a
  // seção tempos inteira — não sabe dizer e mantém a frase de antes: nada
  // finge saber o que não sabe.
  var NAO_RODOU = "não rodou";
  var NAO_RODOU_CAUSA = "a fila parou antes";
  function planoParou(plano) {
    var fase = String(((plano || {}).estado || {}).fase || "");
    return fase === "cancelada" || fase === "erro";
  }
  function eloNaoComecou(plano, elo) {
    if (!planoParou(plano)) { return false; }
    var tempos = (plano || {}).tempos;
    if (!tempos) { return false; }
    var algum = false, k;
    for (k in tempos) {
      if (tempos.hasOwnProperty(k)) { algum = true; break; }
    }
    if (!algum) { return false; }
    return !((tempos[elo] || {}).inicio);
  }

  // Os três terminais de uma etapa são literais. Encerrar o plano não basta:
  // a tela consulta o resultado da própria etapa antes de escrever a frase.
  function estadoEtapa(plano, tipo) {
    plano = plano || {};
    var etapas = plano.etapas || {}, saidas = plano.saidas || {};
    if (!etapas[tipo]) { return null; }
    var resumo = saidas[tipo === "movimento" ? "resumo_movimento" : "resumo_fala"] || {};
    var causa = String(resumo.erro || resumo.indisponivel || resumo.pulado || "");
    var falasPuladas = tipo === "movimento" ? (saidas.movimento_fala_pulados || []) : [];
    var fasePlano = String((plano.estado || {}).fase || "");
    var base = { estado: "em andamento", causa: "", detalhe: "", acao: "" };
    if (resumo.pulado) {
      base.estado = "pulado"; base.causa = causa;
      if (tipo === "movimento") {
        if (falasPuladas.length) {
          base.detalhe = "Se você escolher analisar, esses takes vão para o acervo, ainda separados como Fala.";
          base.acao = "Analisar movimento neles também";
          return base;
        }
        var proxies = Number((plano.relatorio || {}).proxies || 0);
        var faltando = (saidas.movimento_sem_proxy || []).length;
        base.detalhe = proxies > 0 && !faltando
          ? ("Os " + proxies + " proxies estão aqui — a análise não rodou.")
          : "Gere ou vincule os proxies que faltam.";
        base.acao = "Analisar movimento agora";
      }
      return base;
    }
    // B7: a fila parou ANTES desta etapa — o elo não errou, ele não rodou.
    if (!Object.keys(resumo).length && eloNaoComecou(plano, tipo)) {
      base.estado = NAO_RODOU;
      base.causa = NAO_RODOU_CAUSA;
      return base;
    }
    if (resumo.erro || resumo.indisponivel ||
        ((fasePlano === "erro" || fasePlano === "cancelada") && !Object.keys(resumo).length)) {
      base.estado = "falhou";
      base.causa = causa || (fasePlano === "cancelada"
        ? "a preparação foi cancelada antes de confirmar resultado"
        : String((plano.estado || {}).erro || "não houve resultado confirmado"));
      base.acao = tipo === "movimento" ? "Analisar movimento agora" : "Tentar a fala de novo";
      return base;
    }
    // Só existe conclusão quando a própria etapa deixou um resultado. O fim
    // global do plano, sozinho, não autoriza a palavra "concluído".
    if (Object.keys(resumo).length) {
      base.estado = "concluído";
      if (falasPuladas.length) {
        base.detalhe = "Se você escolher analisar, esses takes vão para o acervo, ainda separados como Fala.";
        base.acao = "Analisar movimento neles também";
      }
      return base;
    }
    if (fasePlano === "concluida") {
      base.estado = "falhou";
      base.causa = "a etapa terminou sem confirmar resultado";
      base.acao = tipo === "movimento" ? "Analisar movimento agora" : "Tentar a fala de novo";
      return base;
    }
    return base;
  }

  // Terminal honesto dos elos da FILA (resumo/ideia), no molde do estadoEtapa:
  // o fim global do plano, sozinho, nunca autoriza a palavra "pronto".
  function estadoElo(plano, saida, elo) {
    saida = saida || {};
    var fase = String(((plano || {}).estado || {}).fase || "");
    if (saida.pulado) { return { estado: "pulado", causa: String(saida.pulado) }; }
    if (saida.erro) { return { estado: "falhou", causa: String(saida.erro) }; }
    if (saida.ok) { return { estado: "pronto", causa: "" }; }
    // B7: mesmo critério do estadoEtapa — a fila parou ANTES deste elo.
    if (elo && eloNaoComecou(plano, elo)) {
      return { estado: NAO_RODOU, causa: NAO_RODOU_CAUSA };
    }
    if (fase === "cancelada") {
      return { estado: "falhou",
        causa: "a fila foi cancelada antes de esta etapa confirmar resultado" };
    }
    if (fase === "erro" || fase === "concluida") {
      return { estado: "falhou", causa: "a etapa terminou sem confirmar resultado" };
    }
    return { estado: "em andamento", causa: "" };
  }

  function tomDoElo(e) {
    return e.estado === "pronto" ? "ok" : (e.estado === "falhou" ? "erro" : "aviso");
  }

  // Cartao-relatorio da manha: linhas prontas, sempre honestas.
  function motivoFalaPulada(n) {
    return n + (n === 1
      ? " arquivo pulado — é fala. Analisá-lo encheria o acervo de takes de gente falando."
      : " arquivos pulados — são fala. Analisá-los encheria o acervo de takes de gente falando.");
  }
  function falhaProxyTransitoria(motivo) {
    motivo = String(motivo || "");
    return /rename final falhou/i.test(motivo) &&
      /(WinError\s*32|sendo usado por outro processo)/i.test(motivo) &&
      /(Proxies|_Proxy)/i.test(motivo);
  }
  // wp7b/B1+B6: o QUE a fila processou, medido. O manifesto já sonda a duração
  // de cada arquivo; ela era descartada e o editor via «8 min de movimento»
  // sem saber sobre quanto material. Plano antigo (sem saidas.material) ou
  // duração zero simplesmente OMITE a linha.
  // wp7e/E2: a duração passa a ser a informação PRINCIPAL da linha (é ela que
  // dá sentido ao «levou 6 min»), com o segundo de volta e o peso do lote
  // junto. Lote antigo sem a duração medida mostra o que sabe — sem a seção
  // inteira, nada nasce (o wp7b já não fingia medida que não tem).
  function linhaMaterial(plano) {
    var mat = ((plano || {}).saidas || {}).material;
    if (!mat) { return ""; }
    var pedacos = [];
    var n = Number(mat.arquivos) || 0;
    if (n > 0) { pedacos.push(n + (n === 1 ? " vídeo" : " vídeos")); }
    var dur = fmtDuracaoExata(Number(mat.duracaoSeg) || 0);
    if ((Number(mat.duracaoSeg) || 0) > 0 && dur) {
      pedacos.push(dur + " de material");
    }
    var bytes = Number(mat.bytes) || 0;
    if (bytes > 0) { pedacos.push(fmtBytes(bytes)); }
    return pedacos.join(" · ");
  }

  // wp7e/E3: «6 min 35 s» sozinho não diz se foi rápido. Ao lado de «16 min
  // 51 s de material» ele vira a única régua que o editor tem do quanto o
  // plugin adiantou o dia dele. Só as etapas que ATRAVESSAM o material inteiro
  // entram: o backup é tempo de bytes e o resumo/ideia é tempo de IA —
  // compará-los com a duração do vídeo seria número bonito e falso.
  // Quem CONTA em cada etapa: só o arquivo que ela realmente tocou. Proxy que
  // já existia não foi convertido; arquivo pulado por ser fala, ou recusado
  // por falta de proxy, não foi analisado; take que veio do cache não custou
  // análise nenhuma. Somar o lote inteiro faria um número a favor do plugin —
  // e número a favor do plugin é número falso.
  var COMPARAVEIS = [
    { chave: "proxies", rotulo: "proxies", verbo: "convertidos",
      tocou: function (fa) { return String(fa.proxy || "") === "ok"; } },
    { chave: "decupagem", rotulo: "decupagem", verbo: "analisados",
      tocou: function (fa) {
        return String(fa.movimento || "") === "ritmo_ok" ||
          String(fa.fala || "") === "ok";
      } }
  ];
  // A duração por arquivo é do wp7e (o manifesto passou a gravá-la). Plano
  // anterior a ela não sabe dizer o que cada elo tocou — e aí a comparação
  // simplesmente não nasce, em vez de usar o total e mentir.
  function duracaoTocada(plano, tocou) {
    var por = ((plano || {}).estado || {}).porArquivo || {};
    var total = 0, k, fa, seg;
    for (k in por) {
      if (!por.hasOwnProperty(k)) { continue; }
      fa = por[k] || {};
      seg = Number(fa.duracaoSeg) || 0;
      if (seg > 0 && tocou(fa)) { total += seg; }
    }
    return total;
  }
  function umaCasa(n) {
    return (Math.round(Number(n) * 10) / 10).toFixed(1).replace(".", ",");
  }
  // O dono quer SENTIR o ganho: o multiplicador vale nos dois sentidos, e a
  // zona morta em volta de 1× evita anunciar «1,0× mais rápido» como se fosse
  // notícia.
  function comoFoi(seg, material) {
    var r = seg / material;
    if (r >= 0.95 && r <= 1.05) { return "no ritmo do tempo real"; }
    return r < 1 ? umaCasa(material / seg) + "× mais rápido que o tempo real"
                 : umaCasa(r) + "× mais lento que o tempo real";
  }
  function comparacoesComOMaterial(plano, apenas) {
    plano = plano || {};
    var t = temposDoPlano(plano), out = [], i, seg, material;
    // `apenas` é a lista das etapas que a tela SABE terem fechado. Numa
    // retomada o carimbo de um elo da rodada anterior ainda está no plano —
    // sem esse filtro, o cartão anunciaria «analisados em 1 s» de uma
    // decupagem que vai começar de novo daqui a pouco.
    function liberado(chave) {
      if (!apenas || typeof apenas.length !== "number") { return true; }
      for (var j = 0; j < apenas.length; j++) {
        if (String(apenas[j]) === chave) { return true; }
      }
      return false;
    }
    for (i = 0; i < COMPARAVEIS.length; i++) {
      if (!liberado(COMPARAVEIS[i].chave)) { continue; }
      seg = t[COMPARAVEIS[i].chave];
      if (seg === null || seg === undefined || seg <= 0) { continue; }
      material = duracaoTocada(plano, COMPARAVEIS[i].tocou);
      if (material <= 0) { continue; }
      out.push(COMPARAVEIS[i].rotulo + ": " + fmtDuracaoExata(material) +
        " de material " + COMPARAVEIS[i].verbo + " em " + fmtDuracaoExata(seg) +
        " (" + comoFoi(seg, material) + ")");
    }
    return out;
  }

  // wp7e/E1: a lista que o dono quer ver PREENCHENDO. Cada arquivo do lote
  // vira uma linha com a frase do que está acontecendo com ELE — o que a
  // régua de cima, que só sabe contar, nunca disse. Fonte única: o
  // corrente.json (porArquivo + progresso da vez). Nenhum estado é inventado
  // aqui: o que o brain não gravou fica «esperando».
  var DETALHE_EM_VOO = {
    "copiando": "copiando…",
    "copiando proxy": "copiando o proxy…",
    "verificando": "conferindo…",
    "conferindo o backup": "conferindo…",
    "lendo metadados": "lendo…",
    "gerando proxy": "gerando o proxy…"
  };
  // fato mais recente ganha: a fala é o último elo a tocar o arquivo, a cópia
  // é o primeiro. Cada entrada diz a frase leiga e o tom da linha.
  var FATO_FALA = {
    "ok": ["fala lida", "feito"],
    "erro": ["erro: não consegui ler a fala", "erro"],
    "na_fila": ["esperando a fala", "esperando"]
  };
  var FATO_MOVIMENTO = {
    "ritmo_ok": ["analisado", "feito"],
    "cache": ["analisado (já estava)", "feito"],
    "movimento_ok": ["analisando movimento…", "andando"],
    "aguardando": ["esperando a análise", "esperando"],
    "erro": ["erro: não consegui analisar", "erro"],
    "pulado_fala": ["pulado: só fala", "pulado"],
    "sem_proxy": ["pulado: sem proxy", "pulado"],
    "no_original": ["analisando no original (sem proxy, por decisão sua)", "andando"]
  };
  var FATO_PROXY = {
    "ok": ["proxy gerado", "feito"],
    "ja_existia": ["proxy pronto (já existia)", "feito"],
    "dispensado_fala": ["pulado: só fala", "pulado"],
    "cancelado": ["proxy cancelado", "pulado"],
    "contingencia": ["proxy esperando o Media Encoder", "esperando"],
    "falha": ["erro: não consegui gerar o proxy", "erro"],
    "divergente": ["erro: não consegui gerar o proxy", "erro"]
  };
  var FATO_COPIA = {
    "ok": ["copiado", "feito"],
    "ja_existia": ["já estava copiado", "feito"],
    "conflito": ["copiado com outro nome", "feito"],
    "falha": ["erro: não consegui copiar", "erro"]
  };
  function fatoDoArquivo(fa) {
    fa = fa || {};
    if (FATO_FALA.hasOwnProperty(String(fa.fala || ""))) {
      return FATO_FALA[String(fa.fala)];
    }
    if (FATO_MOVIMENTO.hasOwnProperty(String(fa.movimento || ""))) {
      return FATO_MOVIMENTO[String(fa.movimento)];
    }
    if (FATO_PROXY.hasOwnProperty(String(fa.proxy || ""))) {
      return FATO_PROXY[String(fa.proxy)];
    }
    if (String(fa.leitura || "") === "ilegivel") {
      return ["erro: não consegui ler o arquivo", "erro"];
    }
    if (FATO_COPIA.hasOwnProperty(String(fa.copia || ""))) {
      return FATO_COPIA[String(fa.copia)];
    }
    return ["esperando", "esperando"];
  }
  function nomeCurto(caminho) {
    var c = String(caminho || "").replace(/\\/g, "/");
    var i = c.lastIndexOf("/");
    return i >= 0 ? c.slice(i + 1) : c;
  }
  function listaPorArquivo(plano) {
    plano = plano || {};
    var est = plano.estado || {};
    var fase = String(est.fase || "");
    // terminou: a lista do que está acontecendo AGORA não tem mais assunto —
    // o que ficou pendente é papel do relatório, que já o diz por inteiro.
    if (fase === "concluida" || fase === "cancelada" || fase === "erro") { return []; }
    var por = est.porArquivo || {};
    var pr = est.progresso || {};
    var emVoo = nomeCurto(pr.atual);
    var fraseEmVoo = DETALHE_EM_VOO[String(pr.detalhe || "")] || "";
    var nomes = [], vistos = {}, i, nome, k;
    var selecao = plano.selecao instanceof Array ? plano.selecao : [];
    for (i = 0; i < selecao.length; i++) {
      nome = nomeCurto(selecao[i]);
      if (!nome || vistos[nome]) { continue; }
      vistos[nome] = true; nomes.push(nome);
    }
    for (k in por) {
      if (por.hasOwnProperty(k) && k && !vistos[k]) { vistos[k] = true; nomes.push(k); }
    }
    var out = [];
    for (i = 0; i < nomes.length; i++) {
      var fato = fatoDoArquivo(por[nomes[i]]);
      var texto = fato[0], estadoLinha = fato[1];
      if (fraseEmVoo && nomes[i] === emVoo) {
        texto = fraseEmVoo; estadoLinha = "andando";
      }
      out.push({ nome: nomes[i], texto: texto, estado: estadoLinha });
    }
    return out;
  }
  var BACKUP_2_PASSES = "Backup conferido em 2 passes: cópia verificada + " +
    "conferência do destino";

  // ---------------------------------------------------- wp5g · o Diretor da fila
  // As três pilhas de reserva (ouro já É o elenco da fila — G1). O rótulo é o
  // mesmo que o cartão mostra: o relatório não inventa vocabulário novo.
  var PILHAS_RESERVA = [
    { id: "duvida", rot: "Dúvida" },
    { id: "variacao", rot: "Variação" },
    { id: "descartado", rot: "Descartados" }
  ];
  var ORDEM_LEIGA = { ia: "a IA decide", cronologica: "cronológica", minha: "a minha" };
  function valorDaFlag(args, flag) {
    var lista = Array.isArray(args) ? args : [], i;
    for (i = 0; i < lista.length - 1; i++) {
      if (String(lista[i]) === flag) { return String(lista[i + 1]); }
    }
    return "";
  }
  function temFlag(args, flag) {
    var lista = Array.isArray(args) ? args : [], i;
    for (i = 0; i < lista.length; i++) { if (String(lista[i]) === flag) { return true; } }
    return false;
  }
  function semFlagComValor(args, flag) {
    var lista = Array.isArray(args) ? args : [], out = [], pular = false, i;
    for (i = 0; i < lista.length; i++) {
      if (pular) { pular = false; continue; }
      if (String(lista[i]) === flag) { pular = true; continue; }
      out.push(String(lista[i]));
    }
    return out;
  }
  function rotuloDaPilha(id) {
    for (var i = 0; i < PILHAS_RESERVA.length; i++) {
      if (PILHAS_RESERVA[i].id === String(id)) { return PILHAS_RESERVA[i].rot; }
    }
    return String(id);
  }
  function pilhasDeReserva(pedidas) {
    var lista = Array.isArray(pedidas) ? pedidas : [], out = [], i, id;
    for (i = 0; i < lista.length; i++) {
      id = String(lista[i] || "");
      if (rotuloDaPilha(id) !== id && out.indexOf(id) < 0) { out.push(id); }
    }
    return out;
  }
  // wp5g/G5: o recibo do que o motor RECEBEU — lido do argv congelado, nunca de
  // um segundo estado do painel. Plano antigo (sem --pilhas) diz a verdade dele.
  function linhaDoDiretor(plano) {
    var args = ((plano || {}).ideia || {}).args;
    if (!(Array.isArray(args)) || !args.length) { return ""; }
    var pilhas = valorDaFlag(args, "--pilhas").split(",").filter(function (x) { return !!x; });
    var elenco = !pilhas.length ? "a decupagem inteira"
      : (pilhas.length === 1 && pilhas[0] === "ouro" ? "só ouro"
        : pilhas.map(rotuloDaPilha).join(", "));
    var completar = valorDaFlag(args, "--completar-com").split(",").filter(function (x) { return !!x; });
    var ordem = valorDaFlag(args, "--ordem");
    if (!ORDEM_LEIGA[ordem]) { ordem = temFlag(args, "--cronologico") ? "cronologica" : "ia"; }
    return "Diretor: " + elenco +
      (completar.length ? " · completar com " + completar.map(rotuloDaPilha).join(", ")
        : " · sem completar") +
      " · ordem: " + ORDEM_LEIGA[ordem] +
      " · repetir: " + (valorDaFlag(args, "--repetir") === "1" ? "sim" : "não") +
      (valorDaFlag(args, "--resumir") === "1" ? " · resumido para caber nos cortes" : "");
  }
  // wp5g/G2: a ordem que o Diretor RECEBEU, lida do argv congelado. É o que diz
  // se «resumir para caber nos cortes» faz sentido quando não há balanço (a
  // ideia nem chegou a sair) — o painel não guarda um segundo estado disso.
  function ordemDoDiretor(plano) {
    var args = ((plano || {}).ideia || {}).args;
    if (!Array.isArray(args) || !args.length) { return "ia"; }
    var ordem = valorDaFlag(args, "--ordem");
    if (ORDEM_LEIGA[ordem]) { return ordem; }
    return temFlag(args, "--cronologico") ? "cronologica" : "ia";
  }

  // wp5g/G2: «completar e refazer a ideia» e «resumir para caber nos cortes».
  // O MESMO plano volta a rodar com o filtro do wp7c/C3 (só o elo `ideia`) e o
  // argv congelado ganha o gesto que o editor pediu: --completar-com (de onde
  // podem vir os takes que faltaram) ou --resumir (o Diretor escolhe quais dos
  // MEUS takes cabem nos cortes, mantendo a minha ordem). Aqui mora o CONTEÚDO
  // do plano (como em montarPlano); gravar e disparar é trabalho da ponte.
  function planoRefazendoIdeia(plano, opcoes) {
    var args = ((plano || {}).ideia || {}).args;
    if (!plano || !Array.isArray(args) || !args.length) { return null; }
    var pilhas = pilhasDeReserva((opcoes || {}).completarCom);
    var resumir = (opcoes || {}).resumir === true;
    if (!pilhas.length && !resumir) { return null; }
    var novos = semFlagComValor(args, "--resumir");
    if (pilhas.length) {
      novos = semFlagComValor(novos, "--completar-com")
        .concat(["--completar-com", pilhas.join(",")]);
    }
    if (resumir) { novos = novos.concat(["--resumir", "1"]); }
    plano.ideia.args = novos;
    plano.retomada = { elos: ["ideia"] };
    plano.filaId = "producao-" + String(plano.idLote || "legado") + "-ideia-" + Date.now();
    plano.estado = plano.estado || {};
    plano.estado.fase = "retomando";
    plano.estado.erro = null;
    plano.pid = 0;
    plano.heartbeat = "";
    return plano;
  }
  function linhasRelatorio(plano) {
    plano = plano || {};
    var r = plano.relatorio || {}, etapas = plano.etapas || {}, saidas = plano.saidas || {};
    var linhas = [];
    var material = linhaMaterial(plano);
    if (material) { linhas.push({ tom: "ok", texto: material }); }
    if (plano.modo === "cartao" && (!plano.etapas || plano.etapas.backup !== false)) {
      var b = saidas.backup;
      if (b) {
        // a auditoria independente do lote: é ela que autoriza esvaziar o cartão
        var okBackup = b.veredito === "ok" || b.veredito === "ok_sem_origem";
        linhas.push({
          tom: okBackup ? "ok" : "aviso",
          texto: "Backup conferido: " + (b.conferidos || 0) + " de " + (b.total || 0) +
            " arquivos íntegros" +
            (okBackup ? " — o cartão pode ser esvaziado com segurança"
                      : " — MANTENHA o cartão até resolver")
        });
        // B6: o backup NÃO relê o cartão duas vezes por capricho — são dois
        // passes com papéis diferentes, e dizer isso é o que separa «demorou»
        // de «demorou à toa» na cabeça de quem esperou.
        linhas.push({ tom: "ok", texto: BACKUP_2_PASSES });
        (b.divergentes || []).forEach(function (d) {
          linhas.push({ tom: "aviso", texto: "Divergente: " + d.nome + " — " + d.motivo });
        });
        (b.faltando || []).forEach(function (d) {
          linhas.push({ tom: "aviso", texto: "Não chegou ao destino: " + d.nome });
        });
        (b.conflitos || []).forEach(function (c) {
          linhas.push({ tom: "aviso", texto: "Nome já ocupado: " + c.nome + " — " + c.motivo });
        });
      } else {
        linhas.push({ tom: "ok", texto: "Backup: " + (r.copiados || 0) + " de " +
          (plano.selecao || []).length + " arquivos copiados e verificados" });
      }
    }
    if (etapas.proxies) {
      var pend = (r.contingencia || []).length;
      var locksProxy = 0, nomeFalha;
      for (nomeFalha in (r.falhas || {})) {
        if (r.falhas.hasOwnProperty(nomeFalha) &&
            falhaProxyTransitoria(r.falhas[nomeFalha])) { locksProxy++; }
      }
      if (locksProxy > pend) { pend = locksProxy; }
      linhas.push({
        tom: pend ? "aviso" : "ok",
        texto: "Proxies: " + (r.proxies || 0) + " prontos" +
          (pend ? " · " + pend + " aguardando o Media Encoder liberar os arquivos; " +
            "tente os proxies de novo quando ele terminar" : "")
      });
      // metadado cosmético (cor, proporção) não reprova mais o proxy — mas
      // também não fica em silêncio: quem edita fica sabendo.
      var difs = Object.keys(r.avisos_proxy || {}).length;
      if (difs) {
        linhas.push({
          tom: "aviso",
          texto: difs + (difs === 1
            ? " proxy tem metadado diferente do original (cor ou proporção) — serve para editar assim mesmo; a cor da prévia pode variar um pouco."
            : " proxies têm metadado diferente do original (cor ou proporção) — servem para editar assim mesmo; a cor da prévia pode variar um pouco.")
        });
      }
    }
    if (etapas.movimento && plano.semProxyAvisado === true) {
      var noOriginal = (saidas.movimento_no_original || []).length;
      linhas.push({
        tom: "aviso",
        texto: "Decupagem de movimento feita sem proxy, por decisão sua" +
          (noOriginal ? " — " + noOriginal + (noOriginal === 1 ? " arquivo analisado" : " arquivos analisados") +
            " no original (mais lento e mais pesado)" : " — mais lento e mais pesado")
      });
    }
    if (etapas.movimento) {
      var em = estadoEtapa(plano, "movimento");
      var falaPulada = (saidas.movimento_fala_pulados || []).length;
      linhas.push({
        tom: em && em.estado === "concluído" ? "ok" :
          (em && em.estado === "falhou" ? "erro" : "aviso"),
        texto: falaPulada && em && em.estado === "pulado"
          ? ("Movimento: " + em.causa)
          : ("Movimento: " + (em ? em.estado : "falhou") +
            (em && em.causa ? " — " + em.causa : "") +
            (falaPulada ? " · " + motivoFalaPulada(falaPulada) : ""))
      });
    }
    if (etapas.fala) {
      var ef = estadoEtapa(plano, "fala");
      linhas.push({
        tom: ef && ef.estado === "concluído" ? "ok" :
          (ef && ef.estado === "falhou" ? "erro" : "aviso"),
        texto: "Fala: " + (ef ? ef.estado : "falhou") +
          (ef && ef.causa ? " — " + ef.causa : "")
      });
    }
    // FILA (F5b): os dois elos novos, sempre honestos (pronto/falhou/pulado).
    // M2: quando o registro do lote fresco falhou, dizer com todas as letras —
    // senão o relatório mostraria "Movimento: concluído" ao lado de "Ideia:
    // pulada" sem explicar a contradição, e um resumo "pronto" que rodou cego.
    var acervoFresco = saidas.acervo_fresco || {};
    if (acervoFresco.erro) {
      linhas.push({
        tom: "erro",
        texto: "O registro do lote novo falhou: " + acervoFresco.erro +
          " — a ideia esperou e o resumo saiu sem este lote"
      });
    }
    if (etapas.resumo) {
      var sr = saidas.resumo_evento || {};
      var er = estadoElo(plano, sr, "resumo");
      if (er.estado === "pronto" && sr.sem_transcricoes) {
        linhas.push({
          tom: "aviso",
          texto: "Resumo parcial — ficou sem as transcrições deste lote" +
            (acervoFresco.erro ? " e sem o lote novo — o registro falhou" : "")
        });
      } else {
        linhas.push({
          tom: tomDoElo(er),
          texto: "Resumo do evento: " + er.estado +
            (er.causa ? " — " + er.causa : "") +
            (er.estado === "pronto" && acervoFresco.erro
              ? " · saiu sem o lote novo — o registro falhou" : "")
        });
      }
    }
    if (etapas.ideia) {
      // wp5g/G5: o que o Diretor recebeu, antes do veredito — pool, reserva,
      // ordem e repetição. Sem argv congelado (plano velho) a linha não aparece.
      var recibo = linhaDoDiretor(plano);
      if (recibo) { linhas.push({ tom: "ok", texto: recibo }); }
      var ei = estadoElo(plano, saidas.ideia, "ideia");
      if (ei.estado === "pronto" && (plano.aterrissagem || {}).ideia === "pendente") {
        linhas.push({ tom: "aviso", texto: "Ideia gerada — entrada no projeto pendente" });
      } else {
        var rotuloIdeia = ei.estado === "pronto" ? "pronta"
          : (ei.estado === "pulado" ? "pulada" : ei.estado);
        linhas.push({
          tom: tomDoElo(ei),
          texto: "Ideia: " + rotuloIdeia + (ei.causa ? " — " + ei.causa : "")
        });
      }
    }
    var ileg = r.ilegiveis || [];
    if (ileg.length) {
      linhas.push({
        tom: "aviso",
        texto: ileg.length + " arquivo(s) nao puderam ser lidos: " +
          ileg.map(function (x) { return x.nome; }).join(", ")
      });
    }
    for (var nome in (r.falhas || {})) {
      if (r.falhas.hasOwnProperty(nome)) {
        if (etapas.proxies && falhaProxyTransitoria(r.falhas[nome])) { continue; }
        linhas.push({ tom: "aviso", texto: nome + ": " + r.falhas[nome] });
      }
    }

    // ONDE ficou, no projeto — sem isto o editor via "concluída" e não sabia
    // em que bin procurar nem que a sequência tinha entrado.
    var a = (plano.aterrissagem && plano.aterrissagem.resultado) || null;
    if (a) {
      var entraram = (a.importados || 0) + (a.jaEstavam || 0);
      // o nome da bin vem do PLANO quando o registro é anterior a este campo —
      // chutar "BRUTOS" mandava o editor procurar uma bin que não existe
      var bin = a.bin || plano.nomeBin || "BRUTOS";
      if (a.importados !== undefined || a.jaEstavam !== undefined) {
        linhas.push({
          tom: entraram ? "ok" : "aviso",
          texto: entraram
            ? ("No projeto: " + entraram + " arquivos na bin “" + bin + "”" +
               // WP6: «N com proxy vinculado» contava o projeto inteiro (395, 747…);
               // o que é DESTA fila é o que ela anexou agora — e, quando nada foi
               // anexado porque já estava, dizer só isso, sem número do projeto
               (a.anexados ? " · " + a.anexados + (a.anexados === 1 ? " proxy anexado agora" : " proxies anexados agora")
                 : (a.comProxy ? " · proxies já vinculados" : "")))
            : "Nenhum arquivo entrou no projeto — abra o projeto do evento e use Ver o que foi feito"
        });
      }
      if (a.xmls) {
        var nomes = a.nomesXml && a.nomesXml.length ? a.nomesXml
          : ((saidas.xmls || []).map(function (p) {
              return String(p).replace(/\\/g, "/").split("/").pop();
            }));
        var quais = nomes.join(", ").replace(/\.xml/gi, "");
        linhas.push({ tom: "ok", texto: "Sequência de decupagem no projeto" +
          (quais ? ": " + quais : "") });
      }
      if (a.decupagens) {
        // "importado" e "decupado" sao coisas diferentes: o material pode estar
        // no projeto e a decupagem continuar invisivel se nao for registrada
        var registrou = a.decupagens.indexOf("não registrada") !== 0;
        linhas.push({
          tom: registrou ? "ok" : "aviso",
          texto: registrou ? "Decupagem registrada no projeto: " + a.decupagens
                           : "Decupagem " + a.decupagens
        });
      }
      if (a.setup) {
        var configurou = a.setup === "projeto configurado";
        linhas.push({
          tom: configurou || a.setup === "projeto já estava configurado" ? "ok" : "aviso",
          texto: configurou
            ? ("Projeto configurado: " + (a.formato || "") +
               " · sequência de edição " + (a.seqEdicao || ""))
            : ("Configuração do projeto: " + a.setup)
        });
      }
    } else if ((plano.aterrissagem || {}).estado === "pendente") {
      linhas.push({ tom: "aviso",
        texto: "Ainda não entrou no projeto — abra o projeto do evento no Premiere" });
    }
    return linhas;
  }

  function planoMovimentoNasFalas(plano, agora) {
    plano = plano || {};
    var arquivos = (((plano.saidas || {}).movimento_fala_pulados) || []).slice();
    if (!arquivos.length) { return null; }
    agora = Number(agora) || Date.now();
    var baseId = String(plano.idLote || plano.nomeLote || "lote")
      .toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "lote";
    var nomeBase = String(plano.nomeLote || plano.nomeBin || "Lote");
    return {
      versao: Number(plano.versao) || 1,
      criadoEm: new Date(agora).toISOString(),
      modo: "pasta", origem: String(plano.destino || ""), destino: String(plano.destino || ""),
      nomeLote: nomeBase + " · fala com movimento", nomeBin: plano.nomeBin || nomeBase,
      idLote: baseId + "-fala-movimento-" + agora,
      selecao: arquivos,
      etapas: { backup: false, proxies: false, movimento: true, fala: false },
      fala: { modo: "selecao", arquivos: arquivos.slice() },
      preset: plano.preset || { escala: "metade", encoder: "auto" },
      movimento_nas_falas: true,
      avisoConsequencia: "Esses takes vão para o acervo, ainda separados como Fala.",
      mapa: {}, estado: { fase: "criado", erro: null, porArquivo: {} },
      saidas: {}, aterrissagem: { estado: "pendente" }, pid: 0, heartbeat: ""
    };
  }

  VIBE.largada = {
    ESCALAS: ESCALAS, CODECS: CODECS, FLAGS_IDEIA: FLAGS_IDEIA,
    alternar: alternar, todos: todos, nenhum: nenhum,
    somar: somar, indicesDe: indicesDe, marcar: marcar, remarcar: remarcar,
    normalizarCaminho: normalizarCaminho,
    indicesMarcados: indicesMarcados, arquivosMarcados: arquivosMarcados,
    bytesMarcados: bytesMarcados,
    itensProgresso: itensProgresso,
    validar: validar, montarPlano: montarPlano,
    resumo: resumo, fmtBytes: fmtBytes, nomeEscala: nomeEscala, nomeCodec: nomeCodec,
    ROTULO_FASE: ROTULO_FASE,
    progressoDoPlano: progressoDoPlano, estadoEtapa: estadoEtapa,
    estadoElo: estadoElo,
    temposDoPlano: temposDoPlano, fmtDuracao: fmtDuracao, horaLocal: horaLocal,
    fmtDuracaoExata: fmtDuracaoExata,
    listaPorArquivo: listaPorArquivo,
    comparacoesComOMaterial: comparacoesComOMaterial,
    linhasRelatorio: linhasRelatorio, linhaMaterial: linhaMaterial,
    linhaDoDiretor: linhaDoDiretor, ordemDoDiretor: ordemDoDiretor,
    planoRefazendoIdeia: planoRefazendoIdeia,
    PILHAS_RESERVA: PILHAS_RESERVA,
    planoMovimentoNasFalas: planoMovimentoNasFalas
  };
})();
