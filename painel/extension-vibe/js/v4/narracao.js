/* DECUPA.VIDEO v4 — narracao.js
   Ferramenta Narração da Livre.

   EXCEÇÃO APROVADA À LEI “clique roda”: não existe geração válida sem texto.
   Por isso popupDireto abre este formulário no clique do tile/favorito; só o
   botão “Gerar e inserir no cursor” chama a ElevenLabs. Sem CEP, catálogo,
   geração e inserção são simulados e nenhum arquivo é escrito.

   Persistência por projeto: livre_ajustes.narracao, pelo runtime do dock.
   Favoritas de voz adicionais: localStorage global; a voz de fábrica nunca sai
   do topo. CSS próprio .nar- injetado uma única vez; v4.css não é tocado. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ui = VIBE.ui, icons = VIBE.icons, ponte = VIBE.ponte, eleven = VIBE.eleven;
  var h = ui.h;
  var VOZ_PADRAO = "ZhvtNfP4fmeLOJnPNYAk";
  var MODELO_PADRAO = "eleven_multilingual_v2";
  var FORMATO_PADRAO = "pcm_44100";
  var LINGUA_PADRAO = "pt";
  var FAV_VOZES_KEY = "v4.narracao.vozesFavoritas";
  var LINGUAS = [
    { id: "pt", nome: "Português" },
    { id: "en", nome: "Inglês" },
    { id: "es", nome: "Espanhol" },
    { id: "fr", nome: "Francês" },
    { id: "de", nome: "Alemão" },
    { id: "it", nome: "Italiano" }
  ];
  var FORMATOS = [
    { id: "pcm_44100", nome: "WAV 44.1 kHz" },
    { id: "pcm_24000", nome: "WAV 24 kHz" },
    { id: "mp3_44100_192", nome: "MP3 192 kbps" },
    { id: "mp3_44100_128", nome: "MP3 128 kbps" }
  ];

  function injetarCss() {
    if (document.getElementById("nar-css")) { return; }
    var s = document.createElement("style");
    s.id = "nar-css";
    s.textContent = [
      ".nar-root{color:#ccc}",
      ".nar-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}",
      ".nar-dot{width:8px;height:8px;border-radius:50%;background:var(--c,#DB2777);box-shadow:0 0 8px rgba(var(--c-rgb,219,39,119),.65)}",
      ".nar-title{flex:1;color:#eee;font-size:13px;font-weight:600}",
      ".nar-close,.nar-refresh,.nar-star{border:1px solid var(--linha2);border-radius:6px;background:#151518;color:var(--mut2);font-family:inherit;font-size:10.5px;cursor:pointer;padding:4px 7px}",
      ".nar-close:hover,.nar-refresh:hover,.nar-star:hover{color:var(--c2,#ff9ecb);border-color:var(--c,#DB2777)}",
      ".nar-label{font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#8a8a8f;margin:8px 0 4px}",
      ".nar-texto{width:100%;height:72px;resize:vertical;background:#101013;border:1px solid #2c2c30;border-radius:7px;color:#ddd;font-family:inherit;font-size:11px;line-height:1.45;padding:7px}",
      ".nar-contagem{text-align:right;color:#777;font-family:var(--mono);font-size:10px;margin-top:2px}",
      ".nar-voz-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:5px}",
      ".nar-grade{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px}",
      ".nar-select{width:100%;min-width:0;background:#101013;border:1px solid #2c2c30;border-radius:7px;color:#ccc;font-family:inherit;font-size:10.5px;padding:6px 4px}",
      ".nar-select:disabled{opacity:.68}",
      ".nar-ajustes{margin-top:6px}",
      ".nar-ajustes .sl{margin-bottom:8px}",
      ".nar-tri{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px}",
      ".nar-chip{border:1px solid #2c2c30;border-radius:7px;background:#101013;color:#777;font-family:inherit;font-size:10px;padding:6px 2px;cursor:pointer}",
      ".nar-chip.on{border-color:var(--c,#DB2777);color:var(--c2,#ff9ecb);background:rgba(var(--c-rgb,219,39,119),.1)}",
      ".nar-dica{color:#777;font-size:10px;line-height:1.35;margin-top:5px}",
      ".nar-cta{width:100%;margin-top:10px;border:1px solid var(--c,#DB2777);border-radius:7px;background:linear-gradient(135deg,rgba(var(--c-rgb,219,39,119),.25),rgba(var(--c-rgb,219,39,119),.12));color:var(--c2,#ff9ecb);font-family:inherit;font-size:11.5px;font-weight:600;padding:9px;cursor:pointer}",
      ".nar-cta[disabled]{opacity:.55;cursor:default}",
      ".nar-status{min-height:14px;text-align:center;color:var(--mut2);font-size:10px;margin-top:5px}",
      ".nar-obs{color:#777;font-size:10px;line-height:1.35;margin-top:5px}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function favoritasVozes() {
    try {
      var arr = JSON.parse(localStorage.getItem(FAV_VOZES_KEY) || "[]");
      return arr instanceof Array ? arr : [];
    } catch (e) { return []; }
  }
  function salvarFavoritas(lista) {
    try { localStorage.setItem(FAV_VOZES_KEY, JSON.stringify(lista || [])); } catch (e) {}
  }
  function ordenarVozes(vozes, favoritas) {
    var todas = (vozes || []).slice();
    var temPadrao = false, vistas = {}, unicas = [];
    todas.forEach(function (voz) {
      var id = String((voz && voz.voice_id) || "");
      if (!id || vistas[id]) { return; }
      vistas[id] = true;
      if (id === VOZ_PADRAO) { temPadrao = true; }
      unicas.push(voz);
    });
    if (!temPadrao) {
      unicas.push({ voice_id: VOZ_PADRAO, name: "Minha voz padrão" });
    }
    var ordemFav = [VOZ_PADRAO].concat(favoritas || []);
    function pos(id) {
      for (var i = 0; i < ordemFav.length; i++) {
        if (ordemFav[i] === id) { return i; }
      }
      return 9999;
    }
    unicas.sort(function (a, b) {
      var pa = pos(String(a.voice_id)), pb = pos(String(b.voice_id));
      if (pa !== pb) { return pa - pb; }
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    return unicas;
  }
  function selectCom(lista, valor) {
    var sel = document.createElement("select");
    sel.className = "nar-select";
    (lista || []).forEach(function (item) {
      var op = document.createElement("option");
      op.value = item.id;
      op.textContent = item.nome;
      if (String(item.id) === String(valor)) { op.selected = true; }
      sel.appendChild(op);
    });
    return sel;
  }
  function preencherVozes(sel, vozes, valor) {
    while (sel.firstChild) { sel.removeChild(sel.firstChild); }
    vozes.forEach(function (voz) {
      var op = document.createElement("option");
      op.value = String(voz.voice_id || "");
      op.textContent = (op.value === VOZ_PADRAO ? "★ " : "") +
        String(voz.name || "Voz sem nome");
      if (op.value === String(valor || "")) { op.selected = true; }
      sel.appendChild(op);
    });
    if (!sel.value && vozes.length) { sel.value = String(vozes[0].voice_id); }
  }
  function proximoCaminho(pasta, ext, existe) {
    var base = String(pasta || "").replace(/\\/g, "/").replace(/\/+$/, "") + "/narracao";
    for (var n = 1; n <= 9999; n++) {
      var numero = String(n);
      while (numero.length < 3) { numero = "0" + numero; }
      var candidato = base + "/narr_" + numero + "." + ext;
      if (!existe(candidato)) { return candidato; }
    }
    throw new Error("A pasta de narração chegou a 9.999 arquivos. Mova os antigos e tente de novo.");
  }
  function salvarAudio(audio, formatoId, pasta) {
    var info = eleven.formatoInfo(formatoId);
    var fs = VIBE.env && VIBE.env.fs;
    var existe = function (p) {
      try { return !!(fs && fs.existsSync && fs.existsSync(p)); } catch (e) { return false; }
    };
    var caminho = proximoCaminho(pasta, info.ext, existe);
    if (audio.mock || !VIBE.env || !VIBE.env.isCEP) { return caminho; }
    if (!fs) { throw new Error("Não consegui acessar a pasta de trabalho."); }
    var dir = caminho.replace(/\/[^\/]*$/, "");
    if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); }
    var dados = info.pcm ? eleven.pcmParaWav(audio.buffer, info.sampleRate) : audio.buffer;
    fs.writeFileSync(caminho, dados);
    return caminho;
  }
  function conferirRespostaJsx(resposta) {
    var bruto = String(resposta == null ? "" : resposta);
    if (bruto.indexOf("OK") !== 0) {
      throw new Error(bruto || "O Premiere não confirmou a inserção.");
    }
    try { return JSON.parse(bruto.replace(/^OK:?\s?/, "")); }
    catch (e) { throw new Error("O Premiere respondeu sem confirmar faixa e início."); }
  }
  /* Regra única: o que a tela conta é exatamente o que vai ser enviado e cobrado. */
  function textoCobravel(valor) {
    return String(valor == null ? "" : valor).trim();
  }
  function contarCobraveis(valor) {
    return textoCobravel(valor).length;
  }
  function rotuloContagem(valor) {
    var n = contarCobraveis(valor);
    return n + " caractere" + (n === 1 ? "" : "s") +
      " ≈ " + n + " crédito" + (n === 1 ? "" : "s");
  }
  function registrarCusto(aj, texto) {
    if (window.VIBE && VIBE.custos && VIBE.custos.registrar) {
      VIBE.custos.registrar({
        ferramenta: "narracao",
        modelo: aj.modelId,
        unidade: "chars",
        valor: texto.length,
        detalhe: aj.formato,
        estimado: false
      });
    }
  }
  function executar(aj, texto) {
    var pasta = ponte && ponte.pastaTrabalho ? ponte.pastaTrabalho() : "";
    if (!pasta) {
      return Promise.reject(new Error("Traga o material do projeto em Produzir ▸ Brutos primeiro."));
    }
    return eleven.gerar({
      voiceId: aj.voiceId,
      modelId: aj.modelId,
      formato: aj.formato,
      texto: texto,
      languageCode: aj.languageCode,
      ajustes: {
        stability: aj.stability,
        similarity_boost: aj.similarity_boost,
        style: aj.style
      }
    }).then(function (audio) {
      var caminho = salvarAudio(audio, aj.formato, pasta);
      return ponte.evalJsx("editarInserirNarracao",
        [caminho.replace(/\\/g, "/")]).then(function (resposta) {
          var insercao = conferirRespostaJsx(resposta);
          ui.toast("Narração no cursor — Ctrl+Z desfaz", "ok");
          registrarCusto(aj, texto);
          return { caminho: caminho, insercao: insercao, simulado: !!audio.mock };
        });
    });
  }
  function modeloPorId(modelos, id) {
    for (var i = 0; i < modelos.length; i++) {
      if (String(modelos[i].model_id) === String(id)) { return modelos[i]; }
    }
    return modelos.length ? modelos[0] : null;
  }
  function erroDeChave(e) {
    return !!(e && (e.code === "SEM_KEY" || Number(e.status) === 401));
  }
  function botaoConfiguracoes(api) {
    var b = h("button", "nar-refresh", "Abrir Configurações");
    b.type = "button";
    b.addEventListener("click", function () {
      api.fechar();
      if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("config"); }
    });
    return b;
  }
  function montarPopup(host, api, vozesRecebidas, modelos) {
    host.innerHTML = "";
    if (!modelos.length) {
      throw new Error("A ElevenLabs não devolveu nenhum modelo de narração disponível.");
    }
    var aj = api.ajustes || {};
    var favoritas = favoritasVozes();
    var vozes = ordenarVozes(vozesRecebidas, favoritas);
    var modeloInicial = modeloPorId(modelos, aj.modelId || MODELO_PADRAO);
    var raiz = h("div", "nar-root fam-ia");

    var cab = h("div", "nar-head");
    cab.appendChild(h("span", "nar-dot"));
    var tit = h("span", "nar-title");
    tit.textContent = "Narração";
    cab.appendChild(tit);
    var fechar = h("button", "nar-close", icons.svg("fechar", 14));
    fechar.type = "button";
    fechar.setAttribute("aria-label", "Fechar narração");
    fechar.addEventListener("click", api.fechar);
    cab.appendChild(fechar);
    raiz.appendChild(cab);

    raiz.appendChild(h("div", "nar-label", "Texto"));
    var texto = document.createElement("textarea");
    texto.className = "nar-texto";
    texto.setAttribute("placeholder", "Escreva a narração que vai entrar no cursor…");
    raiz.appendChild(texto);
    var contagem = h("div", "nar-contagem", rotuloContagem(""));
    raiz.appendChild(contagem);
    function contar() {
      contagem.textContent = rotuloContagem(texto.value);
    }
    texto.addEventListener("input", contar);

    raiz.appendChild(h("div", "nar-label", "Voz"));
    var vozRow = h("div", "nar-voz-row");
    var vozSel = selectCom([], "");
    preencherVozes(vozSel, vozes, aj.voiceId || VOZ_PADRAO);
    vozRow.appendChild(vozSel);
    var estrela = h("button", "nar-star", "★");
    estrela.type = "button";
    estrela.setAttribute("title", "Marcar ou desmarcar esta voz como favorita");
    estrela.addEventListener("click", function () {
      var id = String(vozSel.value || "");
      if (!id || id === VOZ_PADRAO) { return; }
      var i = favoritas.indexOf(id);
      if (i >= 0) { favoritas.splice(i, 1); } else { favoritas.push(id); }
      salvarFavoritas(favoritas);
      var manter = vozSel.value;
      vozes = ordenarVozes(vozesRecebidas, favoritas);
      preencherVozes(vozSel, vozes, manter);
    });
    vozRow.appendChild(estrela);
    var atualizar = h("button", "nar-refresh", "Atualizar");
    atualizar.type = "button";
    atualizar.setAttribute("title", "Buscar novamente a biblioteca de vozes");
    vozRow.appendChild(atualizar);
    raiz.appendChild(vozRow);

    raiz.appendChild(h("div", "nar-label", "Modelo · Língua · Formato"));
    var grade = h("div", "nar-grade");
    var modelosOp = modelos.map(function (m) {
      return { id: m.model_id, nome: m.nomeLeigo || m.name || m.model_id };
    });
    var modeloSel = selectCom(modelosOp, modeloInicial.model_id);
    var linguaSel = selectCom(LINGUAS, aj.languageCode || LINGUA_PADRAO);
    var formatoSel = selectCom(FORMATOS, aj.formato || FORMATO_PADRAO);
    grade.appendChild(modeloSel);
    grade.appendChild(linguaSel);
    grade.appendChild(formatoSel);
    raiz.appendChild(grade);
    var linguaDica = h("div", "nar-dica");
    raiz.appendChild(linguaDica);

    var ajustesHost = h("div", "nar-ajustes");
    raiz.appendChild(ajustesHost);
    var v3Stability = Number(aj.stability);
    if (v3Stability !== 0 && v3Stability !== 0.5 && v3Stability !== 1) {
      v3Stability = 0.5;
    }
    var slStability = null, slSimilarity = null, slStyle = null;

    function renderAjustes() {
      ajustesHost.innerHTML = "";
      var modelo = modeloPorId(modelos, modeloSel.value);
      var aceita = eleven.aceitaLanguageCode(modelo);
      linguaSel.disabled = !aceita;
      linguaDica.textContent = aceita ?
        "Português será enviado para a ElevenLabs junto com o texto." :
        "Este modelo detecta a língua sozinho; Português é só a referência do painel.";
      if (String(modelo.model_id) === "eleven_v3") {
        ajustesHost.appendChild(h("div", "nar-label", "Criatividade (v3)"));
        var tri = h("div", "nar-tri");
        [
          { nome: "Criativa", valor: 0 },
          { nome: "Natural", valor: 0.5 },
          { nome: "Robusta", valor: 1 }
        ].forEach(function (op) {
          var b = h("button", "nar-chip" + (v3Stability === op.valor ? " on" : ""), op.nome);
          b.type = "button";
          b.addEventListener("click", function () {
            v3Stability = op.valor;
            renderAjustes();
          });
          tri.appendChild(b);
        });
        ajustesHost.appendChild(tri);
        ajustesHost.appendChild(h("div", "nar-dica",
          "Dirija a emoção no texto com [excited], [whispers] e [laughs]."));
        return;
      }
      ajustesHost.appendChild(h("div", "nar-label", "Voz — ajustes"));
      slStability = ui.sliderVivo("Estabilidade", 0, 100,
        Math.round(Number(aj.stability == null ? 0.5 : aj.stability) * 100),
        function (v) { return Math.round(v) + "%"; });
      slSimilarity = ui.sliderVivo("Fidelidade à voz", 0, 100,
        Math.round(Number(aj.similarity_boost == null ? 0.75 : aj.similarity_boost) * 100),
        function (v) { return Math.round(v) + "%"; });
      slStyle = ui.sliderVivo("Exagero de estilo", 0, 100,
        Math.round(Number(aj.style == null ? 0 : aj.style) * 100),
        function (v) { return Math.round(v) + "%"; });
      ajustesHost.appendChild(slStability.el);
      ajustesHost.appendChild(slSimilarity.el);
      ajustesHost.appendChild(slStyle.el);
    }
    modeloSel.addEventListener("change", renderAjustes);
    renderAjustes();

    var status = h("div", "nar-status");
    var cta = h("button", "nar-cta", "Gerar e inserir no cursor");
    cta.type = "button";
    cta.addEventListener("click", function () {
      var textoFinal = textoCobravel(texto.value);
      if (!textoFinal) {
        ui.toast(eleven.erroLeigo(new Error("Escreva o texto da narração.")), "erro");
        texto.focus();
        return;
      }
      var modelo = modeloPorId(modelos, modeloSel.value);
      var ehV3 = String(modelo.model_id) === "eleven_v3";
      var finalAjustes = {
        voiceId: vozSel.value || VOZ_PADRAO,
        modelId: modelo.model_id,
        languageCode: linguaSel.value || LINGUA_PADRAO,
        formato: formatoSel.value || FORMATO_PADRAO,
        stability: ehV3 ? v3Stability : slStability.valor() / 100,
        similarity_boost: ehV3 ? 0.75 : slSimilarity.valor() / 100,
        style: ehV3 ? 0 : slStyle.valor() / 100
      };
      api.salvar(finalAjustes);
      cta.setAttribute("disabled", "1");
      status.textContent = VIBE.env && VIBE.env.isCEP ?
        "Gerando a voz e colocando no cursor…" : "Simulando geração e inserção…";
      executar(finalAjustes, textoFinal).then(function () {
        api.fechar();
      }, function (e) {
        status.textContent = "";
        cta.removeAttribute("disabled");
        ui.toast(eleven.erroLeigo(e, finalAjustes.formato), "erro");
        if (erroDeChave(e)) { status.appendChild(botaoConfiguracoes(api)); }
      });
    });
    raiz.appendChild(cta);
    raiz.appendChild(status);
    raiz.appendChild(h("div", "nar-obs",
      "Cai na primeira faixa de áudio livre, no bin DECUPA.VIDEO ▸ NARRAÇÃO — Ctrl+Z desfaz."));

    atualizar.addEventListener("click", function () {
      atualizar.setAttribute("disabled", "1");
      status.textContent = "Atualizando vozes…";
      eleven.listarVozes(true).then(function (novas) {
        var manter = vozSel.value;
        vozesRecebidas = novas;
        vozes = ordenarVozes(novas, favoritas);
        preencherVozes(vozSel, vozes, manter);
        status.textContent = "Vozes atualizadas.";
        atualizar.removeAttribute("disabled");
      }, function (e) {
        status.textContent = "";
        atualizar.removeAttribute("disabled");
        ui.toast(eleven.erroLeigo(e), "erro");
      });
    });

    host.appendChild(raiz);
    texto.focus();
  }
  function popup(host, api) {
    injetarCss();
    host.innerHTML = "";
    var carregando = h("div", "nar-status", "Carregando vozes e modelos…");
    host.appendChild(carregando);
    Promise.all([eleven.listarVozes(false), eleven.listarModelos()]).then(function (rs) {
      try { montarPopup(host, api, rs[0], rs[1]); }
      catch (eMontar) { host.innerHTML = ""; ui.toast(eleven.erroLeigo(eMontar), "erro"); }
    }, function (e) {
      host.innerHTML = "";
      var falha = h("div", "nar-obs");
      falha.textContent = eleven.erroLeigo(e);
      host.appendChild(falha);
      if (erroDeChave(e)) { host.appendChild(botaoConfiguracoes(api)); }
      var tentar = h("button", "nar-cta", "Tentar carregar de novo");
      tentar.type = "button";
      tentar.addEventListener("click", function () { popup(host, api); });
      host.appendChild(tentar);
    });
  }

  VIBE.acoes = VIBE.acoes || {};
  VIBE.acoes.narracao = {
    id: "narracao",
    nome: "Narração",
    familia: "ia",
    icone: "narracao",
    popupDireto: true,
    semCabecalhoPopup: true,
    semRodapePopup: true,
    padrao: {
      voiceId: VOZ_PADRAO,
      modelId: MODELO_PADRAO,
      languageCode: LINGUA_PADRAO,
      formato: FORMATO_PADRAO,
      stability: 0.5,
      similarity_boost: 0.75,
      style: 0
    },
    popup: popup,
    rodar: function () { return Promise.resolve(null); }
  };
  VIBE.narracao = {
    VOZ_PADRAO: VOZ_PADRAO,
    MODELO_PADRAO: MODELO_PADRAO,
    ordenarVozes: ordenarVozes,
    textoCobravel: textoCobravel,
    contarCobraveis: contarCobraveis,
    rotuloContagem: rotuloContagem,
    proximoCaminho: proximoCaminho,
    executar: executar
  };
})();
