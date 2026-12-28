/* DECUPA.VIDEO v4 - largada-ui.js
   A tela da LARGADA da Preparacao automatica (spec 2026-07-26 §6): dois modos
   (cartao / pasta) na MESMA tela, escolha do material, caixas do que fazer,
   preset de proxy, resumo vivo e um unico botao.

   ESCOLHA DO MATERIAL: a janela do Explorer e o lugar de ver o material — ela
   ja abre em mosaico com as miniaturas do proprio Windows e faz multi-selecao
   por Shift, sem custo nenhum. A lista daqui e so a CONFERENCIA do que foi
   escolhido: nomes e tamanhos, sem imagem. Duplo clique abre o video no player.
   Escolher no Explorer SOMA a lista; o mesmo take escolhido de novo nao duplica.

   "Origem" define o material que sera copiado e processado. A Preparacao pode
   transcrever o lote inteiro; a marcacao por arquivo mora somente em Montar > Fala.

   Toda a logica pura mora em largada.js; aqui e so DOM. */
// ÓRFÃO CARREGADO desde o cutover F6 (B1/B2): morreu a superfície da largada —
// VIBE.largadaUI.render (e os ajudantes novoForm/cartaoRelatorio) só é alcançado
// por fluxo.js::renderPreparacao, que mora dentro de VIBE.estacoes.comecar, e a
// casca plana não hospeda mais essa estação (nav.js só monta «finalizar»); as 2
// citações que sobram no fluxo.js são código sem porta, não host · substituto
// vivo: a etapa 1 «Brutos» (produzir-brutos.js) e a etapa 2 «Proxies»
// (produzir-proxies.js) · continua vivo no arquivo: nomeDaPasta (chamado por
// produzir-brutos.js e produzir-decupagem.js) e narrativaDisponivelAgora
// (produzir-decupagem.js e produzir-fila.js). Nada aqui é apagado sem o dono ver
// a lista: ela mora em brain/tests/test_orfaos_declarados.py e no roteiro
// docs/ux-produzir/ROTEIRO-ACEITE-CUTOVER-F6.md.
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ui = VIBE.ui, h = ui.h, icons = VIBE.icons, ponte = VIBE.ponte, L = VIBE.largada;
  // No Mac a janela de escolher arquivos é o Finder, não o Explorer.
  var NAVEGADOR = (VIBE.env && VIBE.env.isMac) ? "Finder" : "Explorer";

  // Porta única (2026-08-16): "Já está no projeto" só liga quando a bin dos
  // brutos já está configurada (VIBE.estacoes.decupar leria a mesma verdade).
  // fluxo.js carrega DEPOIS deste arquivo (index4.html) — nunca cachear
  // VIBE.fluxoDecupagem num var de topo, só ler na hora do clique/render.
  function temOrigemBinNoProjeto() {
    try {
      return !!(VIBE.fluxoDecupagem && VIBE.fluxoDecupagem.temOrigemBin &&
        VIBE.fluxoDecupagem.temOrigemBin());
    } catch (e) { return false; }
  }

  // config.js resolve o contrato compartilhado de caminhos. O gate confere
  // exatamente o interpretador que o motor usará, sem reconstruir caminhos.
  function narrativaLocalDisponivel() {
    try {
      var env = VIBE.env, cfg = VIBE.config;
      if (!env || !env.isCEP || !env.fs || !cfg || !cfg.VENV_PY) { return null; }
      return !!env.fs.existsSync(cfg.VENV_PY);
    } catch (e) { return null; }
  }

  function narrativaDisponivelAgora() {
    var viaRemoto = VIBE.componentesRemotos ? VIBE.componentesRemotos.narrativaDisponivel() : undefined;
    var viaLocal = narrativaLocalDisponivel();
    if (viaLocal !== null) { return viaLocal; }
    return viaRemoto;   // undefined: nenhuma fonte sabe dizer — não bloqueia sozinho
  }

  var CSS_ID = "vibe-largada-css";

  function injetarCss() {
    if (document.getElementById(CSS_ID)) { return; }
    var s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = [
      ".lg-lista{max-height:260px;overflow:auto;border-radius:var(--raio);",
      "  border:1px solid var(--bd);background:var(--fundo2);margin:6px 0}",
      ".lg-row{display:flex;gap:8px;align-items:center;padding:4px 9px;cursor:pointer;",
      "  font-size:11px;border-bottom:1px solid var(--bd-fraco,rgba(255,255,255,.05))}",
      ".lg-row:last-child{border-bottom:none}",
      ".lg-row.on{background:var(--sel,rgba(120,170,255,.18))}",
      ".lg-row .cx{flex:0 0 auto;margin:0;cursor:pointer}",
      ".lg-fala{display:flex;gap:4px;align-items:center;flex:0 0 auto;cursor:pointer;",
      "  color:var(--mut);font-size:10px;padding:1px 5px;border-radius:9px;",
      "  border:1px solid var(--bd)}",
      ".lg-fala input{margin:0;cursor:pointer}",
      ".lg-row .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".lg-row .tam{color:var(--mut);font-family:var(--mono);font-size:10px}",
      ".lg-bar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0}",
      ".lg-cont{color:var(--mut);font-size:10.5px;margin-left:auto}",
      ".lg-vazio{padding:14px;color:var(--mut);font-size:11px;text-align:center}",
      ".lg-sub{margin:4px 0 4px 22px}",
      ".lg-path{font-family:var(--mono);font-size:10px;color:var(--mut);",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:left}",
      ".lg-rel{margin:6px 0;font-size:11px;line-height:1.6}",
      ".lg-rel .ok::before{content:'\\2713  ';color:var(--ok,#5cd6a0)}",
      ".lg-rel .aviso::before{content:'\\26A0  ';color:var(--avi,#e2b04a)}",
      ".lg-rel .erro::before{content:'\\2715  ';color:var(--err,#e56b6b)}",
      // card-checkbox ÚNICO do "O que fazer" (decisão do dono, 16/ago/2026):
      // os 4 itens (Backup, Gerar proxies, Decupar movimento, Decupar fala)
      // usam a MESMA anatomia do .fx-big de fluxo.js (tile de ícone, título,
      // descrição, glow na cor da família) mais o indicador de check.
      // Injetado aqui de propósito pra largada-ui.js carregar e testável
      // sozinho, sem depender da ordem de carga com fluxo.js.
      // Desmarcado = apagado/neutro; marcado (.on) = glow aceso + check cheio.
      ".fx-chk{display:flex;align-items:center;gap:12px;width:100%;text-align:left;cursor:pointer;",
      "  padding:13px 14px;margin-bottom:10px;border-radius:var(--raio);font:inherit;",
      "  background:var(--bg2,#101013);border:1px solid var(--linha2,#2c2c30);",
      "  transition:border-color .15s ease,box-shadow .15s ease,background .15s ease}",
      ".fx-chk .fx-chk-ic{flex:none;box-sizing:content-box;padding:10px;border-radius:11px;",
      "  background:rgba(255,255,255,.05);color:var(--mut2,#8a8a8f);",
      "  transition:background .15s ease,box-shadow .15s ease,color .15s ease}",
      // min-width:0 deixa a descrição quebrar linha quando o painel está estreito
      ".fx-chk .fx-chk-txt{flex:1;min-width:0}",
      ".fx-chk b{display:block;color:var(--mut2,#8a8a8f);font-size:14px}",
      ".fx-chk small{display:block;color:var(--mut,#777);font-size:11px;line-height:1.35}",
      ".fx-chk .fx-chk-mark{flex:none;width:22px;height:22px;border-radius:50%;",
      "  border:1.5px solid var(--linha2,#2c2c30);display:flex;align-items:center;justify-content:center;",
      "  color:transparent;transition:background .15s ease,border-color .15s ease,color .15s ease}",
      ".fx-chk:hover:not([disabled]){border-color:rgba(var(--c-rgb),.55)}",
      // "on" = esta etapa está marcada (multi-seleção, não é rádio)
      ".fx-chk.on{background:linear-gradient(160deg,rgba(var(--c-rgb),.12),rgba(var(--c-rgb),.05));",
      "  border-color:rgba(var(--c-rgb),.9);box-shadow:0 0 24px rgba(var(--c-rgb),.32)}",
      ".fx-chk.on:hover{filter:brightness(1.08);box-shadow:0 0 28px rgba(var(--c-rgb),.42)}",
      ".fx-chk.on .fx-chk-ic{background:rgba(var(--c-rgb),.14);box-shadow:0 0 18px rgba(var(--c-rgb),.4);color:var(--c2)}",
      ".fx-chk.on b{color:var(--txt-tit,#eee)}",
      ".fx-chk.on small{color:var(--mut2,#8a8a8f)}",
      ".fx-chk.on .fx-chk-mark{background:var(--c);border-color:var(--c);color:#141414}",
      ".fx-chk[disabled]{opacity:.5;cursor:default}",
      ".fx-segbtn[disabled]{opacity:.45;cursor:default}"
    ].join("");
    document.head.appendChild(s);
  }

  // ---------------------------------------------------------------- estado
  function novoForm(modoInicial) {
    var lembrado = {};
    try { lembrado = JSON.parse(localStorage.getItem("v4.largada") || "{}"); } catch (e) {}
    var modo = modoInicial === "pasta" ? "pasta" : "cartao";
    return {
      modo: modo,
      origem: "", destino: lembrado.destinoBase || "",
      idLote: "lote-" + Date.now() + "-" + Math.floor(Math.random() * 100000),
      nomeLote: "",
      lista: [], sel: L.nenhum(), selFala: L.nenhum(),
      etapas: { backup: modo === "cartao", proxies: true, movimento: true, fala: false },
      falaModo: "todos",
      codec: lembrado.codec || "prores",
      escala: lembrado.escala || "adaptativa",
      presetNome: lembrado.presetNome || "",
      _els: [],
      lendo: false, erro: "", disparando: false
    };
  }

  function lembrar(form) {
    try {
      localStorage.setItem("v4.largada", JSON.stringify({
        destinoBase: form.destino || "", codec: form.codec,
        escala: form.escala, presetNome: form.presetNome
      }));
    } catch (e) {}
  }

  function escolherPasta(titulo, atual) {
    try {
      if (window.cep && window.cep.fs && window.cep.fs.showOpenDialogEx) {
        var r = window.cep.fs.showOpenDialogEx(false, true, titulo, atual || "");
        // WP6 (RC14): a janela nativa rouba o foco do painel — pedir de volta
        try { window.focus(); } catch (eFoco) {}
        if (r && r.data && r.data.length) { return String(r.data[0]); }
        return "";
      }
    } catch (e) {}
    var digitado = window.prompt(titulo, atual || "");
    return digitado ? String(digitado) : "";
  }

  // Janela nativa do Windows: abre em mosaico com as miniaturas do sistema e
  // faz multi-selecao com Shift. E onde o material se ve.
  //
  // Usa <input type="file" multiple> — o MESMO mecanismo do wizard
  // (fluxo.js:1617), que e o comprovado nesta base: o CEF expoe `File.path`
  // com o caminho absoluto. O cep.fs.showOpenDialogEx devolvia vazio com
  // multi-selecao + filtro de tipos, e a falha ficava invisivel.
  // Assincrono (o dialogo responde por evento), entao entrega por callback:
  //   aoEscolher(lista)  -> pelo menos 1 arquivo
  //   aoFalhar(motivo)   -> nada veio, COM motivo (nunca silencioso)
  function escolherArquivos(titulo, atual, aoEscolher, aoFalhar) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.multiple = true;
    inp.accept = "video/*,.mov,.mp4,.m4v,.mts,.m2ts,.mxf,.avi,.mkv,.MOV,.MP4,.MTS";
    inp.style.display = "none";
    try { if (atual) { inp.setAttribute("nwworkingdir", atual); } } catch (e) {}
    inp.addEventListener("change", function () {
      var arquivos = inp.files || [];
      if (!arquivos.length) { return aoFalhar("Nenhum arquivo foi selecionado."); }
      var caminhos = [], semCaminho = 0;
      for (var i = 0; i < arquivos.length; i++) {
        var p = arquivos[i].path || arquivos[i].name;
        // sem `path` o arquivo e inutil pra nos: nao da pra copiar nem analisar
        if (!arquivos[i].path) { semCaminho++; continue; }
        caminhos.push(String(p));
      }
      if (!caminhos.length) {
        return aoFalhar("Não consegui ler o caminho dos arquivos escolhidos (" +
          semCaminho + "). Use “Pasta inteira…” e desmarque o que não quiser.");
      }
      aoEscolher(caminhos, semCaminho);
    });
    document.body.appendChild(inp);
    inp.click();
    setTimeout(function () { if (inp.parentNode) { inp.parentNode.removeChild(inp); } }, 60000);
  }

  function nomeDaPasta(caminho) {
    var p = String(caminho || "").replace(/[\\/]+$/, "");
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix >= 0 ? p.slice(ix + 1) : p;
  }

  function pastaDe(caminho) {
    var p = String(caminho || "");
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix > 0 ? p.slice(0, ix) : p;
  }

  // ---------------------------------------------------------------- render
  function render(host, form, aoDisparar) {
    injetarCss();
    host.innerHTML = "";
    form._els = [];

    var card = h("div", "fx-estim " + ui.famClass("blu"));
    card.appendChild(h("div", null, "<b>Preparação automática</b>"));
    card.appendChild(h("div", "fx-leigo",
      "Aponte o material, marque o que deve ser feito e o sistema executa tudo em sequência. " +
      "O processamento continua mesmo com o painel ou o Premiere fechados."));
    host.appendChild(card);

    var origemProjetoOk = temOrigemBinNoProjeto();
    var idxModo = form.modo === "pasta" ? 1 : (form.modo === "projeto" ? 2 : 0);
    var seg = fxSeg([
      { t: "Cartão / pasta de origem", v: "cartao" },
      { t: "Pasta já no computador", v: "pasta" },
      { t: "Já está no projeto", v: "projeto", desabilitado: !origemProjetoOk,
        motivo: "Termine a etapa Material (bin dos brutos configurada) para habilitar." }
    ], idxModo, function (v) {
      form.modo = v; form.origem = ""; form.lista = [];
      form.etapas.backup = v === "cartao";
      form.nomeLote = "";
      form.sel = L.nenhum(); form.selFala = L.nenhum(); form.erro = "";
      render(host, form, aoDisparar);
    });
    host.appendChild(fld("<b>Começar por</b>", seg.el,
      form.modo === "cartao"
        ? "Os arquivos são copiados para a pasta escolhida antes de qualquer processamento."
        : form.modo === "pasta"
        ? "O material já está no computador; nada é copiado."
        : "O material já foi importado no projeto; a decupagem lê direto da bin configurada, sem copiar nada."));
    if (!origemProjetoOk) {
      // R2/porta única: a opção fica desabilitada COM explicação — nunca some
      // em silêncio (senão vira o mesmo beco que a Fase 1 quer fechar).
      host.appendChild(h("div", "fx-leigo",
        "“Já está no projeto”: termine a etapa Material (a bin dos brutos configurada) para habilitar."));
    }

    if (form.modo !== "projeto") {
      // ---- origem: escolha visual no Explorer, ou a pasta inteira
      var linhaOrigem = h("div", "lg-bar");
      linhaOrigem.appendChild(ui.botao("Escolher no " + NAVEGADOR, {
        familia: "blu", cta: true, icone: "pasta",
        onClick: function () {
          escolherArquivos("Selecione os arquivos do evento",
            form.origem || pastaDe((form.lista[0] || {}).caminho || ""),
            function (escolhidos, ignorados) {
              var r = adotarEscolha(form, escolhidos);
              render(host, form, aoDisparar);
              ui.toast(r.novos + " arquivo(s) somados à lista" +
                (r.jaTinha ? " · " + r.jaTinha + " já estavam" : "") +
                (ignorados ? " · " + ignorados + " sem caminho legível" : "") + ".", "ok");
            },
            function (motivo) {
              form.erro = motivo;
              render(host, form, aoDisparar);
              ui.toast(motivo, "info");
            });
        }
      }));
      linhaOrigem.appendChild(ui.botao(form.modo === "cartao" ? "Pasta inteira…" : "Escolher pasta…", {
        classe: "sec",
        onClick: function () {
          var p = escolherPasta("Selecione a pasta com o material", form.origem);
          if (!p) { return; }
          form.origem = p; form.erro = ""; form.lendo = true;
          form.lista = []; form.sel = L.nenhum(); form.selFala = L.nenhum();
          render(host, form, aoDisparar);
          ponte.corrente.listarOrigem(p).then(function (itens) {
            form.lista = itens || [];
            if (!form.nomeLote) { form.nomeLote = nomeDaPasta(p); }
            form.sel = L.todos(form.lista.length);
            form.lendo = false;
            render(host, form, aoDisparar);
          }, function (e) {
            form.lendo = false;
            form.erro = String((e && e.message) || e);
            render(host, form, aoDisparar);
          });
        }
      }));
      host.appendChild(fld("<b>Origem</b>", linhaOrigem,
        "No " + NAVEGADOR + " você vê as miniaturas e seleciona com Shift; " +
        "os arquivos escolhidos entram na lista abaixo."));
      if (form.origem) { host.appendChild(h("div", "lg-path", form.origem)); }

      // ---- material escolhido (conferência: nomes e tamanhos)
      if (form.lendo) {
        host.appendChild(h("div", "lg-vazio", "Lendo a pasta…"));
      } else if (form.origem && !form.lista.length) {
        host.appendChild(h("div", "lg-vazio",
          "Nenhum arquivo de vídeo encontrado nesta pasta. " +
          "Escolha outra pasta acima ou confira se os vídeos estão em uma subpasta."));
      } else if (form.lista.length) {
        host.appendChild(painelArquivos(host, form, aoDisparar));
      }

      if (form.modo === "cartao") {
        var linhaDest = h("div", "lg-bar");
        linhaDest.appendChild(ui.botao("Escolher destino…", {
          classe: "sec", icone: "pasta",
          onClick: function () {
            var p = escolherPasta("Selecione a pasta de destino", form.destino);
            if (!p) { return; }
            form.destino = p; lembrar(form); render(host, form, aoDisparar);
          }
        }));
        if (form.destino) { linhaDest.appendChild(h("div", "lg-path", form.destino)); }
        host.appendChild(fld("<b>Destino</b>", linhaDest,
          "Os arquivos são copiados e conferidos byte a byte antes do processamento."));
      }

      var nomeLote = document.createElement("input");
      nomeLote.type = "text"; nomeLote.className = "fx-input";
      nomeLote.placeholder = "Ex.: CARTÃO A ou DRONE";
      nomeLote.value = form.nomeLote || nomeDaPasta(form.origem);
      nomeLote.addEventListener("input", function () {
        form.nomeLote = nomeLote.value;
        if (form._atualizarResumo) { form._atualizarResumo(); }
      });
      host.appendChild(fld("<b>Nome do lote</b>", nomeLote,
        "Este nome mantém cartão e pasta separados no projeto e na recuperação."));
    }

    // ---- o que fazer
    // Fluxo único = família única (decisão do dono, 16/ago): os 4 itens usam o
    // MESMO card-checkbox (.fx-chk) — mesma anatomia, só ícone/cor/textos
    // mudam. Checkbox de verdade: card inteiro clicável, multi-seleção
    // independente, marcado = glow aceso + check visível. O contrato que o
    // pipeline lê (form.etapas, codec/escala, falaModo) não muda.
    var caixas = h("div", null);
    if (form.modo !== "projeto") {
      caixas.appendChild(cardCaixa({ icone: "backup", familia: "blu", titulo: "IMPORTAR VÍDEOS",
        subtitulo: "Importa os vídeos que você irá usar com o plugin.",
        ativo: form.etapas.backup, desabilitado: form.modo === "pasta",
        motivoDesabilitado: "Neste modo nada é copiado — o material já está no computador.",
        onToggle: function (v) { form.etapas.backup = v; render(host, form, aoDisparar); } }));
      caixas.appendChild(cardCaixa({ icone: "proxy", familia: "vio", titulo: "PROXY",
        subtitulo: "Versões leves dos vídeos pra edição responder rápido.",
        ativo: form.etapas.proxies,
        onToggle: function (v) { form.etapas.proxies = v; render(host, form, aoDisparar); } }));
      if (form.etapas.proxies) {
        var subP = h("div", "lg-sub");
        var idxC = form.codec === "h264" ? 1 : 0;
        subP.appendChild(fxSeg(L.CODECS.map(function (c) { return { t: c.nome, v: c.id }; }),
          idxC, function (v) { form.codec = v; lembrar(form); render(host, form, aoDisparar); }, "blu").el);
        subP.appendChild(h("div", "fx-leigo", form.codec === "h264"
          ? "Compacto (H.264): gera mais rápido, ocupa menos e usa a placa de vídeo quando ela existe; pode responder pior ao navegar pelos cortes."
          : "Edição fluida (ProRes): montagem mais fluida; no Windows é gerado só pelo processador (mais lento) e ocupa mais espaço."));
        var idxE = 0;
        for (var i = 0; i < L.ESCALAS.length; i++) {
          if (L.ESCALAS[i].id === form.escala) { idxE = i; }
        }
        subP.appendChild(fxSeg(L.ESCALAS.map(function (e) { return { t: e.nome, v: e.id }; }),
          idxE, function (v) { form.escala = v; lembrar(form); render(host, form, aoDisparar); }, "blu").el);
        caixas.appendChild(subP);
      }
    }
    caixas.appendChild(cardCaixa({ icone: "decupar", familia: "lar", titulo: "Decupar movimento",
      subtitulo: "B-roll: separa os melhores trechos em ouro / variações / dúvida",
      ativo: form.etapas.movimento,
      onToggle: function (v) { form.etapas.movimento = v; render(host, form, aoDisparar); } }));
    caixas.appendChild(cardCaixa({ icone: "fala", familia: "tea", titulo: "Decupar fala",
      subtitulo: "Transcrição completa por arquivo, busca, prévia e escolha manual",
      ativo: form.etapas.fala,
      onToggle: function (v) { form.etapas.fala = v; form.falaModo = "todos"; render(host, form, aoDisparar); } }));
    if (form.etapas.fala && form.modo !== "projeto") {
      var subF = h("div", "lg-sub");
      subF.appendChild(h("div", "fx-leigo", "Aqui o lote inteiro é transcrito. Para escolher arquivos específicos:"));
      subF.appendChild(ui.botao("Abrir Montar ▸ Fala", { familia: "tea", classe: "sec btn-mini",
        onClick: function () {
          if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); }
          else { ui.toast("Abra Montar ▸ Fala para escolher os arquivos.", "info"); }
        }
      }));
      caixas.appendChild(subF);
    }
    host.appendChild(fld("<b>O que fazer</b>", caixas, null));

    // ---- resumo + disparo (atualizados sem re-render da lista)
    var resumoEl = h("div", "fx-estim " + ui.famClass("lar"));
    host.appendChild(resumoEl);
    if (form.erro) { host.appendChild(h("div", "fx-warn", form.erro)); }
    var btn = ui.botao("Disparar este lote", { familia: "lar", cta: true, icone: "decupar" });
    var aviso = h("div", "fx-leigo", "");
    var avisoCta = h("div", null);
    host.appendChild(btn); host.appendChild(aviso); host.appendChild(avisoCta);

    function dados() {
      return {
        modo: form.modo, origem: form.origem, destino: form.destino,
        nomeLote: String(form.nomeLote || nomeDaPasta(form.origem) || "").replace(/^\s+|\s+$/g, ""),
        nomesEmUso: (form.nomesEmUso || []).slice(),
        selecionados: L.indicesMarcados(form.sel).length,
        bytes: L.bytesMarcados(form.lista, form.sel),
        etapas: form.etapas, codec: form.codec, escala: form.escala, falaModo: form.falaModo,
        falaSelecionados: L.indicesMarcados(form.selFala).length,
        temProxiesProntos: false,
        // remoto (VIBE.componentesRemotos) OU local (.venv-narrativa no repo,
        // o que brain/corrente.py realmente checa) — ver narrativaDisponivelAgora().
        // Sem nenhuma fonte carregada (harness/dev), não bloqueia — undefined
        // é tratado por L.validar como "não sei", nunca como recusa.
        narrativaDisponivel: narrativaDisponivelAgora()
      };
    }
    // Origem "projeto" não passa pelo pipeline de cópia/proxy (L.validar/
    // L.montarPlano são sobre ISSO); ela só decide qual dos dois modos
    // delegar pro caminho já existente decuparFluxo, um de cada vez — rodar
    // os dois junto exigiria orquestrar decuparFluxo("fala") (que hoje só
    // NAVEGA pra Montar▸Fala, não roda nada inline) depois do movimento
    // terminar, o que tocaria fluxo.js além do que a Fase 1 pediu. Decisão
    // registrada em docs/ux-redesign/porta-unica-decupagem-2026-08-16.md.
    function motivoProjetoBloqueado() {
      if (!origemProjetoOk) { return "Termine a etapa Material antes de decupar direto do projeto."; }
      var mov = !!form.etapas.movimento, fal = !!form.etapas.fala;
      if (!mov && !fal) { return "Marque Decupar movimento ou Decupar fala."; }
      if (mov && fal) { return "Escolha só um modo por vez para “Já está no projeto”: movimento ou fala."; }
      return "";
    }
    form._atualizarResumo = function () {
      if (form.modo === "projeto") {
        resumoEl.innerHTML = ""; resumoEl.style.display = "none";
        var motivo = motivoProjetoBloqueado();
        btn.disabled = !!motivo || !!form.disparando;
        btn.querySelector("span").textContent = form.disparando ? "Abrindo…" : "Começar a decupar";
        aviso.textContent = motivo;
        return;
      }
      var d = dados(), faltas = L.validar(d);
      resumoEl.innerHTML = "";
      if (d.selecionados) {
        resumoEl.appendChild(h("div", null, "<b>Resumo</b>"));
        resumoEl.appendChild(h("div", "fx-leigo", L.resumo(d)));
        resumoEl.style.display = "";
      } else { resumoEl.style.display = "none"; }
      btn.disabled = !!faltas.length || !!form.disparando;
      btn.querySelector("span").textContent = form.disparando ? "Iniciando…" : "Disparar este lote";
      aviso.textContent = faltas.length ? faltas[0] : "";
      // "informar + oferecer instalar" — não só um texto sem saída: quando a
      // recusa é por falta da Narrativa, o botão de baixar fica bem aqui,
      // sem obrigar o editor a caçar Ajustes ▸ Componentes remotos sozinho.
      avisoCta.innerHTML = "";
      if (d.etapas.fala && d.narrativaDisponivel === false && VIBE.componentesRemotos) {
        avisoCta.appendChild(ui.botao("Como instalar a Narrativa", {
          familia: "tea", classe: "sec btn-mini",
          onClick: function () {
            VIBE.componentesRemotos.buscar(VIBE.componentesRemotos.ID_NARRATIVA);
          }
        }));
      }
    };
    btn.addEventListener("click", function () {
      if (form.modo === "projeto") {
        if (motivoProjetoBloqueado()) { return; }
        form.erro = "";
        var tipoEscolhido = form.etapas.movimento ? "movimento" : "fala";
        if (VIBE.fluxoDecupagem && VIBE.fluxoDecupagem.dispararOrigemProjeto) {
          VIBE.fluxoDecupagem.dispararOrigemProjeto(tipoEscolhido);
        }
        return;
      }
      var d = dados();
      if (L.validar(d).length || form.disparando) { return; }
      form.disparando = true; form.erro = ""; form._atualizarResumo();
      var plano = L.montarPlano({
        modo: form.modo, origem: form.origem, destino: form.destino,
        idLote: form.idLote, nomeLote: d.nomeLote, nomeBin: d.nomeLote,
        selecao: L.arquivosMarcados(form.lista, form.sel).map(function (a) { return a.caminho; }),
        etapas: form.etapas, falaModo: form.falaModo,
        falaArquivos: L.arquivosMarcados(form.lista, form.selFala).map(function (a) { return a.caminho; }),
        codec: form.codec, escala: form.escala, encoder: "auto", presetNome: form.presetNome,
        criadoEm: new Date().toISOString()
      });
      lembrar(form);
      ponte.corrente.disparar(plano).then(function () {
        form.disparando = false;
        if (aoDisparar) { aoDisparar(plano); }
      }, function (e) {
        form.disparando = false;
        form.erro = String((e && e.message) || e);
        render(host, form, aoDisparar);
      });
    });
    form._atualizarResumo();
  }

  // O card-checkbox ÚNICO do "O que fazer" (mesma anatomia do .fx-big de
  // fluxo.js: tile de ícone + título + descrição), mais o indicador de check
  // (.fx-chk-mark). MULTI-SELEÇÃO: cada card alterna sozinho, vários ficam
  // "on" ao mesmo tempo. Marcado = classe "on" + aria-pressed=true + glow
  // aceso; desmarcado = neutro. Os filhos vão por appendChild (não innerHTML)
  // pra estrutura sobreviver aos testes de DOM fake.
  function cardCaixa(opts) {
    var b = h("button", "fx-chk " + ui.famClass(opts.familia) + (opts.ativo ? " on" : ""));
    b.type = "button";
    b.setAttribute("aria-pressed", opts.ativo ? "true" : "false");
    if (opts.desabilitado) {
      b.disabled = true;
      if (opts.motivoDesabilitado) { b.title = opts.motivoDesabilitado; }
    }
    var ic = h("span", "fx-chk-ic");
    ic.innerHTML = icons.svg(opts.icone, 22);
    b.appendChild(ic);
    var txt = h("span", "fx-chk-txt");
    txt.appendChild(h("b", null, opts.titulo));
    txt.appendChild(h("small", null, opts.subtitulo));
    b.appendChild(txt);
    var mark = h("span", "fx-chk-mark");
    mark.innerHTML = icons.svg("check", 13);
    b.appendChild(mark);
    b.addEventListener("click", function () {
      if (b.disabled) { return; }   // desabilitado com explicação no title, nunca oculto
      opts.onToggle(!opts.ativo);
    });
    return b;
  }

  function itensDe(caminhos) {
    return (caminhos || []).map(function (c) {
      return { nome: nomeDaPasta(c), caminho: c, bytes: 0, mtime: "" };
    });
  }

  // MATERIAL: o que se escolhe no Explorer SOMA à lista e entra marcado.
  // Escolher o mesmo take de novo nao duplica — e reconhecido pelo caminho.
  // Substituir a lista seria destrutivo: a segunda escolha apagaria a primeira.
  function adotarEscolha(form, caminhos) {
    var r = L.somar(form.lista, itensDe(caminhos));
    form.sel = L.remarcar(form.lista, form.sel, r.lista);
    form.selFala = L.remarcar(form.lista, form.selFala, r.lista);
    form.sel = L.marcar(form.sel, L.indicesDe(r.lista, caminhos));
    form.lista = r.lista;
    form.origem = form.origem || pastaDe(caminhos[0]);
    if (!form.nomeLote) { form.nomeLote = nomeDaPasta(form.origem); }
    form.erro = "";
    return r;
  }

  // FALA: funcao SEPARADA. Marca quais takes tem fala sem NUNCA reduzir o que
  // vai ser copiado — o conflito antigo fazia a escolha do take de fala virar a
  // lista inteira, e so aquele arquivo era copiado e proxado. Take marcado como
  // fala tambem entra na copia: e o mesmo material, decupado nos dois eixos.
  function adotarFala(form, caminhos) {
    var r = L.somar(form.lista, itensDe(caminhos));
    form.sel = L.remarcar(form.lista, form.sel, r.lista);
    form.selFala = L.remarcar(form.lista, form.selFala, r.lista);
    var idx = L.indicesDe(r.lista, caminhos);
    form.selFala = L.marcar(form.selFala, idx);
    form.sel = L.marcar(form.sel, idx);
    form.lista = r.lista;
    form.erro = "";
    return r;
  }

  // ---------------------------------------------------------------- material
  // Lista de conferência: nome e tamanho. Sem imagem — quem mostra o material
  // é o Explorer, e o duplo clique abre o vídeo de verdade.
  function painelArquivos(host, form, aoDisparar) {
    var wrap = h("div", null);
    var barra = h("div", "lg-bar");

    barra.appendChild(ui.botao("Marcar todos", { classe: "sec btn-mini", onClick: function () {
      form.sel = L.todos(form.lista.length); pintarSelecao(form); contar();
    } }));
    barra.appendChild(ui.botao("Desmarcar", { classe: "sec btn-mini", onClick: function () {
      form.sel = L.nenhum(); pintarSelecao(form); contar();
    } }));
    // a escolha no Explorer soma; sem isto nao havia como tirar da lista o que
    // entrou por engano — so desmarcar, o que deixava a tela suja
    barra.appendChild(ui.botao("Esvaziar lista", { classe: "sec btn-mini", onClick: function () {
      form.lista = []; form.sel = L.nenhum(); form.selFala = L.nenhum(); form.origem = "";
      render(host, form, aoDisparar);
    } }));
    barra.appendChild(ui.botao("Ver no " + NAVEGADOR, { classe: "sec btn-mini", onClick: function () {
      var idx = L.indicesMarcados(form.sel);
      var alvo = form.lista[idx.length ? idx[0] : 0];
      if (alvo) { ponte.corrente.mostrarNaPasta(alvo.caminho); }
    } }));
    var cont = h("div", "lg-cont", "");
    barra.appendChild(cont);
    wrap.appendChild(barra);

    function contar() {
      var n = L.indicesMarcados(form.sel).length;
      var txt = n + " de " + form.lista.length + " marcados · " +
        L.fmtBytes(L.bytesMarcados(form.lista, form.sel));
      cont.textContent = txt;
      if (form._atualizarResumo) { form._atualizarResumo(); }
    }

    var container = h("div", "lg-lista");
    form.lista.forEach(function (item, i) {
      var el = h("div", "lg-row");
      var reg = { el: el, caminho: item.caminho };

      // a caixinha e o estado visivel da linha; clicar em QUALQUER lugar da
      // linha alterna essa caixinha — exigir o acerto no quadradinho e ruim
      var cx = document.createElement("input");
      cx.type = "checkbox"; cx.className = "cx";
      cx.checked = !!form.sel.marcados[i];
      cx.title = "incluir na preparação";
      cx.addEventListener("click", function (ev) { ev.stopPropagation(); });
      cx.addEventListener("change", function () {
        form.sel = L.alternar(form.sel, i, {});
        pintarSelecao(form); contar();
      });
      el.appendChild(cx); reg.cx = cx;

      var nm = h("div", "nm"); nm.textContent = item.nome; el.appendChild(nm);
      var tam = h("div", "tam"); tam.textContent = item.bytes ? L.fmtBytes(item.bytes) : "";
      el.appendChild(tam);

      el.addEventListener("click", function (ev) {
        form.sel = L.alternar(form.sel, i, { shift: ev.shiftKey });
        pintarSelecao(form); contar();
      });
      el.addEventListener("dblclick", function () {
        ponte.corrente.abrirArquivo(item.caminho);   // preview real, custo zero
      });
      el.title = item.nome + "  —  duplo clique abre o vídeo";
      form._els.push(reg);
      container.appendChild(el);
    });

    wrap.appendChild(container);
    wrap.appendChild(h("div", "fx-leigo",
      "Clique na linha para marcar ou desmarcar, Shift marca um intervalo, " +
      "duplo clique abre o vídeo."));

    pintarSelecao(form);
    contar();
    return wrap;
  }

  function pintarSelecao(form) {
    for (var i = 0; i < form._els.length; i++) {
      var reg = form._els[i];
      if (!reg || !reg.el) { continue; }
      var on = !!form.sel.marcados[i];
      reg.el.classList.toggle("on", on);
      if (reg.cx) { reg.cx.checked = on; }              // caixinha e linha nunca divergem
      if (reg.cxFala) { reg.cxFala.checked = !!form.selFala.marcados[i]; }
    }
  }

  // ---------------------------------------------------------------- helpers DOM
  function fld(labelHtml, control, leigo) {
    var f = h("div", "fx-fld");
    if (labelHtml) { f.appendChild(h("div", "fx-fld-lbl", labelHtml)); }
    if (control) { f.appendChild(control); }
    if (leigo) { f.appendChild(h("div", "fx-leigo", leigo)); }
    return f;
  }

  function fxSeg(opcoes, selIdx, onChange, familia) {
    var wrap = h("div", "fx-seg " + ui.famClass(familia || "lar"));
    var val = selIdx || 0, btns = [];
    opcoes.forEach(function (o, i) {
      var b = h("button", "fx-segbtn" + (i === val ? " on" : ""), o.t);
      b.type = "button";
      b.disabled = !!o.desabilitado;
      if (o.motivo) { b.title = o.motivo; }
      b.addEventListener("click", function () {
        if (b.disabled) { return; }   // desabilitado com explicação, nunca oculto — só não navega
        val = i;
        btns.forEach(function (x, j) { x.classList.toggle("on", j === val); });
        if (onChange) { onChange(o.v, i); }
      });
      btns.push(b); wrap.appendChild(b);
    });
    return { el: wrap, valor: function () { return opcoes[val].v; } };
  }

  // ---------------------------------------------------------------- relatorio
  function cartaoRelatorio(plano, opts) {
    injetarCss();
    opts = opts || {};
    var card = h("div", "fx-estim " + ui.famClass("blu"));
    card.appendChild(h("div", null, "<b>Resultado da preparação</b>"));
    var lista = h("div", "lg-rel");
    L.linhasRelatorio(plano).forEach(function (l) {
      var linha = h("div", l.tom);
      linha.textContent = l.texto;
      lista.appendChild(linha);
    });
    card.appendChild(lista);
    if (opts.acoes) { card.appendChild(opts.acoes); }
    return card;
  }

  VIBE.largadaUI = {
    novoForm: novoForm, render: render, cartaoRelatorio: cartaoRelatorio,
    nomeDaPasta: nomeDaPasta, adotarEscolha: adotarEscolha, adotarFala: adotarFala,
    narrativaDisponivelAgora: narrativaDisponivelAgora
  };
})();
