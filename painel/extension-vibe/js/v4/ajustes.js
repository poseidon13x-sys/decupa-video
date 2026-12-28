/* DECUPA.VIDEO v4 — ajustes.js (Fase G)
   A view real do ⚙ (Ajustes). Registra VIBE.ajustes.render(container, ctx); o nav.js
   delega pra cá quando a aba é "config". Traz de volta TUDO que o v3 tinha, revestido
   no design system (família azul):
     - Parâmetros da grade (horizonte, teto de markers, passo/duração padrão, avisar pra trás)
     - Ducking (dB + rampa) como sliders vivos com fala leiga
     - Chaves de IA (OpenRouter/ElevenLabs/HuggingFace) no .env do projeto, status ●
     - Memória: carregar arquivo + caminho atual
     - Pasta de trabalho (No projeto / Personalizada) e Ordem na timeline
   Persistência: parâmetros na memória do projeto (vibe_projeto.json, seção config
   ADITIVA via ponte.salvarMemoria); chaves no .env (PROJECT/.env). Em dev, mocks
   (localStorage). Estilos próprios prefixados .ajt- (v4.css não é tocado além do .tgl). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ui = VIBE.ui, icons = VIBE.icons, est = VIBE.estado;
  var h = function () { return ui.h.apply(ui, arguments); };

  // defaults IGUAIS aos do fluxo.js memoriaDefaults().config
  var CFG_DEF = {
    horizonteMin: 5, tetoMarkers: 4000, padraoPasso: 1, padraoDuracao: "proxima",
    avisos: true, ordem: "cronologica", ducking: { reducao_db: -12, rampa_s: 2.5 },
    proxyAuto: true, proxyPreset: "", proxyDestino: "", perfilOrcamento: ""
  };

  // id do campo -> chave no .env + validação leve + rótulos
  var CHAVES = [
    { id: "openrouter", env: "OPENROUTER_API_KEY", obrig: true, prefixo: "sk-or-",
      lbl: "OpenRouter", dica: "cérebro de IA — Diretor, Narrativa e visão" },
    { id: "openrouter_gen", env: "OPENROUTER_GEN_API_KEY", obrig: false, prefixo: "sk-or-",
      lbl: "OpenRouter — geração de vídeo",
      dica: "key separada só pro vídeo — gasto independente do Diretor" },
    { id: "eleven", env: "ELEVENLABS_API_KEY", obrig: false, prefixo: "",
      lbl: "ElevenLabs", dica: "opcional — só a narração (voz)" },
    { id: "hf", env: "HF_TOKEN", obrig: false, prefixo: "hf_",
      lbl: "HuggingFace", dica: "opcional — separar vozes na fala" }
  ];

  function ponte() { return VIBE.ponte; }
  function env() { return VIBE.env; }
  function isCEP() { return !!(env() && env().isCEP); }

  // ---------------------------------------------------------------- CSS .ajt-
  function injetarCss() {
    if (document.getElementById("ajt-css")) { return; }
    var s = document.createElement("style"); s.id = "ajt-css";
    s.textContent = [
      ".ajt-root{padding-bottom:8px}",
      ".ajt-sec{display:flex;align-items:center;gap:8px;margin:20px 0 10px;color:var(--txt-tit);font-size:12px;font-weight:600}",
      ".ajt-sec .ic{color:var(--c2,var(--cor-blu2));flex:none}",
      ".ajt-sec .ajt-line{flex:1;height:1px;background:var(--linha)}",
      ".ajt-fld{margin-bottom:11px}",
      ".ajt-lbl{color:var(--mut2);font-size:11px;margin-bottom:5px}",
      ".ajt-lbl b{color:var(--txt-tit)}",
      ".ajt-help{color:var(--mut);font-size:10.5px;margin-top:4px;line-height:1.5}",
      ".ajt-help b{color:var(--mut2)}",
      ".ajt-row{display:flex;gap:8px}",
      ".ajt-row>*{flex:1}",
      ".ajt-input,.ajt-select{width:100%;padding:7px 9px;background:var(--bg2);color:var(--txt);",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);font:inherit;font-size:12px}",
      ".ajt-input:focus,.ajt-select:focus{outline:none;border-color:var(--c,var(--cor-blu))}",
      ".ajt-input.num{font-family:var(--mono)}",
      ".ajt-key{width:100%;padding:7px 9px;background:var(--bg2);color:var(--txt);border:1px solid var(--linha2);",
      "  border-radius:var(--raio-sm);font:inherit;font-size:12px;font-family:var(--mono)}",
      ".ajt-key:focus{outline:none;border-color:var(--c,var(--cor-blu))}",
      ".ajt-keyhead{display:flex;align-items:baseline;gap:6px;margin-bottom:4px}",
      ".ajt-keyhead b{color:var(--txt-tit);font-size:11.5px}",
      ".ajt-keyhead small{color:var(--mut);font-size:10px}",
      ".ajt-keyst{margin:4px 0 10px;font-size:10.5px;color:var(--mut2);display:flex;align-items:center;gap:5px}",
      ".ajt-keyst .dot{font-size:10px;line-height:1}",
      ".ajt-keyst.ok{color:var(--cor-tea2)} .ajt-keyst.ok .dot{color:var(--cor-tea)}",
      ".ajt-keyst.falta{color:#ff9c8a} .ajt-keyst.falta .dot{color:#ff6a55}",
      // lista da biblioteca de acervos: uma linha por acervo, com o que ela é
      // (takes, descartados, quando foi guardado) sem precisar abrir a pasta.
      ".ajt-bib{display:flex;flex-direction:column;gap:2px;max-height:190px;overflow-y:auto;",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);padding:6px 8px;background:var(--bg2)}",
      ".bib-item{display:flex;align-items:flex-start;gap:7px;padding:3px 3px;border-radius:4px;",
      "  font-size:11.5px;color:var(--txt);cursor:pointer}",
      ".bib-item:hover{background:rgba(255,255,255,.045)}",
      ".bib-item input{margin:2px 0 0;flex:none;accent-color:var(--c2,var(--cor-blu2))}",
      ".bib-txt{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}",
      ".bib-nome{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".bib-sub{color:var(--mut);font-size:10px}",
      ".bib-n{color:var(--mut2);font-size:10.5px;margin-left:auto;font-family:var(--mono);flex:none}",
      ".ajt-radio{display:flex;align-items:center;gap:8px;margin-bottom:7px;color:var(--txt);font-size:12px;cursor:pointer}",
      ".ajt-radio input{accent-color:var(--c,var(--cor-blu));flex:none}",
      ".ajt-radio .mut{color:var(--mut);font-size:10.5px}",
      ".ajt-path{margin-top:5px;padding:6px 9px;background:rgba(0,0,0,.28);border-radius:var(--raio-sm);",
      "  font-family:var(--mono);font-size:10px;color:var(--mut2);word-break:break-all;line-height:1.5}",
      ".ajt-link-dev{width:100%;margin-top:20px;padding:8px;cursor:pointer;background:transparent;color:var(--mut2);",
      "  border:1px dashed var(--linha2);border-radius:var(--raio-sm);font:inherit}",
      ".ajt-link-dev:hover{color:var(--txt);border-color:var(--mut)}",
      // calibrar decupagem: contagem + bloco recolhido com as miniaturas dos
      // marcados. --tk-thumb-h reaproveita a .tk-strip da aba Takes em tamanho
      // de miniatura (o mosaico e o background-position são os mesmos de lá).
      ".ajt-cal{display:flex;flex-direction:column;gap:6px;margin-bottom:11px}",
      ".ajt-cal-conta{color:var(--mut2);font-size:11px;line-height:1.5}",
      ".ajt-cal-conta b{color:var(--txt-tit)}",
      ".ajt-cal-toggle{align-self:flex-start}",
      ".ajt-cal-grade{--tk-thumb-h:62px;display:grid;gap:6px;max-height:236px;overflow-y:auto;",
      "  grid-template-columns:repeat(auto-fill,minmax(86px,1fr));padding:6px;background:var(--bg2);",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm)}",
      ".ajt-cal-thumb{background:#0c0c0f;border:1px solid var(--linha2);border-radius:6px;overflow:hidden}",
      ".ajt-cal-nome{padding:3px 5px;color:var(--mut);font-size:9px;font-family:var(--mono);",
      "  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".ajt-cal-mais{grid-column:1 / -1;padding:4px 3px;color:var(--mut2);font-size:10.5px}"
    ].join("");
    document.head.appendChild(s);
  }

  function injetarCssCustos() {
    if (document.getElementById("cst-css")) { return; }
    var s = document.createElement("style"); s.id = "cst-css";
    s.textContent = [
      ".cst-root{padding:1px 0 4px}",
      ".cst-filtros{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 11px}",
      ".cst-chip{border:1px solid var(--linha2);border-radius:18px;padding:4px 10px;background:transparent;color:var(--mut);font:inherit;font-size:10px;cursor:pointer}",
      ".cst-chip:hover{color:var(--txt);border-color:var(--mut)}",
      ".cst-chip.on{border-color:rgba(255,215,0,.5);color:var(--cor-gld);background:rgba(255,215,0,.08)}",
      ".cst-hero{padding:12px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio)}",
      ".cst-total{font:24px var(--mono);color:var(--cor-gld)}",
      ".cst-leg{margin-top:2px;color:var(--mut);font-size:10px}",
      ".cst-titulo{margin:10px 0 6px;color:var(--mut);font-size:10px;text-transform:uppercase;letter-spacing:.08em}",
      ".cst-vazio{padding:7px 0;color:var(--mut);font-size:10.5px}",
      ".cst-barra{margin-bottom:8px}",
      ".cst-barra-head{display:flex;justify-content:space-between;gap:8px;margin-bottom:3px;color:var(--txt);font-size:11px}",
      ".cst-barra-rotulo{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".cst-barra-valor{font-family:var(--mono);color:var(--txt-tit);white-space:nowrap;flex:0 0 auto}",
      ".cst-barra-trilho{height:10px;background:#101013;border-radius:3px;overflow:hidden}",
      ".cst-barra-fill{height:8px;margin-top:1px;background:rgba(255,215,0,.75);border-radius:2px 3px 3px 2px}",
      ".cst-eleven{padding:10px;margin-top:10px;background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio)}",
      ".cst-eleven-top{display:flex;justify-content:space-between;gap:8px;color:var(--txt);font-size:11px}",
      ".cst-eleven-rotulo{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".cst-eleven-valor{font-family:var(--mono);color:var(--txt-tit);text-align:right;white-space:nowrap;flex:0 0 auto}",
      ".cst-quota{height:6px;margin-top:6px;background:#101013;border-radius:3px;overflow:hidden}",
      ".cst-quota-fill{height:100%;background:rgba(219,39,119,.7);border-radius:3px}",
      ".cst-sub{margin-top:4px;color:var(--mut);font-size:10px}",
      ".cst-detalhe-btn{width:100%;margin-top:10px;padding:6px;border:1px solid var(--linha2);border-radius:7px;background:transparent;color:var(--mut2);font:inherit;font-size:11px;cursor:pointer}",
      ".cst-detalhe-btn:hover{color:var(--txt);border-color:var(--mut)}",
      ".cst-extrato{width:100%;margin-top:8px;border-collapse:collapse;font-size:10px}",
      ".cst-extrato td{padding:4px;border-top:1px solid var(--linha);color:var(--mut2);vertical-align:top}",
      ".cst-extrato .cst-extrato-valor{font-family:var(--mono);color:var(--txt);text-align:right;white-space:nowrap}"
    ].join("\n");
    document.head.appendChild(s);
  }

  // ---------------------------------------------------------------- config na memória
  function lerConfig() {
    var m = {};
    try { m = ponte().lerMemoria() || {}; } catch (e) {}
    var c = { ducking: { reducao_db: CFG_DEF.ducking.reducao_db, rampa_s: CFG_DEF.ducking.rampa_s } };
    for (var k in CFG_DEF) { if (k !== "ducking") { c[k] = CFG_DEF[k]; } }
    var d = m.config || {};
    for (var j in d) { if (d.hasOwnProperty(j) && j !== "ducking") { c[j] = d[j]; } }
    if (d.ducking) {
      if (d.ducking.reducao_db != null) { c.ducking.reducao_db = d.ducking.reducao_db; }
      if (d.ducking.rampa_s != null) { c.ducking.rampa_s = d.ducking.rampa_s; }
    }
    return c;
  }
  var _avisouSalvarConfig = false;   // catch vazio anulava o contrato novo; toast leigo, 1 vez só (evita spam em sliders)
  function projetoAtualAjustes() {
    try {
      var atual = ponte().projetoAtual ? ponte().projetoAtual() : null;
      return atual && atual.id ? String(atual.id) : "";
    } catch (e) { return ""; }
  }
  function salvarConfig(patch) {
    try { ponte().salvarMemoria({ config: patch }); }
    catch (e) {
      if (!_avisouSalvarConfig) {
        _avisouSalvarConfig = true;
        ui.toast("não consegui salvar os ajustes — confira espaço em disco.", "erro");
      }
    }
  }
  var _debPorProjeto = {};
  function salvarConfigDeb(patch) {
    var dono = projetoAtualAjustes();
    var chave = dono || "__sem_projeto__";
    var pendente = _debPorProjeto[chave];
    if (!pendente) { pendente = _debPorProjeto[chave] = { dono: dono, patch: patch, timer: null }; }
    pendente.patch = patch;
    if (pendente.timer) { clearTimeout(pendente.timer); }
    pendente.timer = setTimeout(function () {
      delete _debPorProjeto[chave];
      if (pendente.dono && projetoAtualAjustes() !== pendente.dono) { return; }
      salvarConfig(pendente.patch);
    }, 300);
  }

  // ---------------------------------------------------------------- .env (chaves)
  function envPath() { return VIBE.config.PROJECT + "/.env"; }
  function fsMod() { var e = env(); return e ? e.fs : null; }
  function lerEnv() {
    var fs = fsMod();
    if (isCEP() && fs) {
      var out = {};
      try {
        if (!fs.existsSync(envPath())) { return out; }
        fs.readFileSync(envPath(), "utf8").split(/\r?\n/).forEach(function (l) {
          var i = l.indexOf("=");
          if (i > 0 && l.charAt(0) !== "#") { out[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
        });
      } catch (e) {}
      return out;
    }
    try { return JSON.parse(localStorage.getItem("v4.env.mock") || "{}"); } catch (e2) { return {}; }
  }
  function salvarEnv(pares) {
    var fs = fsMod();
    if (isCEP() && fs) {
      var linhas = [];
      try { if (fs.existsSync(envPath())) { linhas = fs.readFileSync(envPath(), "utf8").split(/\r?\n/); } } catch (e) {}
      Object.keys(pares).forEach(function (nome) {
        var val = pares[nome], achou = false;
        for (var i = 0; i < linhas.length; i++) {
          if (linhas[i].indexOf(nome + "=") === 0) {
            linhas[i] = val ? (nome + "=" + val) : "";
            achou = true; break;
          }
        }
        if (!achou && val) { linhas.push(nome + "=" + val); }
      });
      linhas = linhas.filter(function (l, i) { return l !== "" || i < linhas.length - 1; });
      fs.writeFileSync(envPath(), linhas.join("\n").replace(/\n+$/, "\n"), "utf8");
      return;
    }
    var atual = lerEnv();
    Object.keys(pares).forEach(function (nome) { if (pares[nome]) { atual[nome] = pares[nome]; } else { delete atual[nome]; } });
    try { localStorage.setItem("v4.env.mock", JSON.stringify(atual)); } catch (e) {}
  }

  // ---------------------------------------------------------------- custos de IA
  var ROTULOS_CUSTO = {
    transicao_ia: "Vídeo — transição IA",
    prompt_automatico: "Prompt automático",
    diretor: "Diretor IA",
    visao: "Visão (juiz / triagem)",
    narrativa: "Narrativa / roteiro",
    narracao: "Narração",
    transcricao_fala: "Transcrição de fala (nuvem)",
    falas_melhores: "Falas — melhores",
    falas_resumo: "Falas — resumo",
    falas_narrativa: "Falas — montar narrativa",
    narrativa_juiz: "Falas — juiz (Jev)",
    falas_grupos: "Falas — agrupar retakes",
    falas_limpeza: "Falas — limpeza (juiz)",
    falas_variantes: "Falas — retakes (juiz)",
    bancada_fala: "Bancada de fala",
    resumo_evento: "Resumo do evento"
  };

  function rotuloCusto(nome) {
    if (ROTULOS_CUSTO[nome]) { return ROTULOS_CUSTO[nome]; }
    return String(nome || "outra ferramenta").replace(/_/g, " ");
  }

  function numeroDisponivel(obj, nomes) {
    for (var i = 0; obj && i < nomes.length; i++) {
      var v = Number(obj[nomes[i]]);
      if (isFinite(v) && v >= 0) { return v; }
    }
    return null;
  }

  function normalizarAssinatura(assinatura, charsPeriodo) {
    if (!assinatura || typeof assinatura !== "object") { return null; }
    var limite = numeroDisponivel(assinatura, ["character_limit"]);
    var usados = numeroDisponivel(assinatura, ["character_count"]);
    var preco = numeroDisponivel(assinatura, ["monthly_price", "plan_price", "price"]);
    if (preco === null && assinatura.plan) {
      preco = numeroDisponivel(assinatura.plan, ["monthly_price", "price"]);
    }
    var percentual = limite && usados !== null ? Math.round(usados / limite * 100) : null;
    if (percentual !== null) { percentual = Math.max(0, Math.min(100, percentual)); }
    var usd = limite && preco !== null ? Number(charsPeriodo || 0) / limite * preco : null;
    return { limite: limite, usados: usados, preco: preco,
      percentual: percentual, usdEstimado: usd };
  }

  function modeloCustos(entradas, assinatura) {
    entradas = (entradas || []).slice().sort(function (a, b) {
      return Date.parse(b.ts || "") - Date.parse(a.ts || "");
    });
    var agregado = VIBE.custos.agregar(entradas), barras = [];
    var ordem = ["transicao_ia", "diretor", "visao", "prompt_automatico", "narrativa"];
    for (var extra in agregado.porFerramenta) {
      if (agregado.porFerramenta.hasOwnProperty(extra) && ordem.indexOf(extra) < 0 &&
          Number(agregado.porFerramenta[extra].usd) > 0) { ordem.push(extra); }
    }
    ordem.forEach(function (nome) {
      var item = agregado.porFerramenta[nome], usd = item ? Number(item.usd) || 0 : 0;
      if (!(usd > 0)) { return; }
      barras.push({ ferramenta: nome, rotulo: rotuloCusto(nome), usd: usd,
        percentual: agregado.totalUsd > 0 ?
          Math.round(usd / agregado.totalUsd * 100) : 0 });
    });
    var nar = agregado.porFerramenta.narracao || { chars: 0, chamadas: 0 };
    return {
      totalUsd: agregado.totalUsd,
      chamadasUsd: agregado.chamadasUsd,
      barras: barras,
      narracao: { chars: Number(nar.chars) || 0,
        chamadas: nar.chamadas || 0,
        assinatura: normalizarAssinatura(assinatura, Number(nar.chars) || 0) },
      extrato: entradas.slice(0, 20)
    };
  }

  function lerAssinaturaEleven(key) {
    if (!key) { return Promise.resolve(null); }
    if (!isCEP()) {
      return Promise.resolve({ character_count: 31000,
        character_limit: 100000, monthly_price: 22 });
    }
    if (typeof XMLHttpRequest === "undefined") { return Promise.resolve(null); }
    return new Promise(function (resolve) {
      var terminou = false;
      function fim(valor) { if (!terminou) { terminou = true; resolve(valor); } }
      try {
        var req = new XMLHttpRequest();
        req.open("GET", "https://api.elevenlabs.io/v1/user/subscription", true);
        req.setRequestHeader("xi-api-key", key);
        req.timeout = 10000;
        req.onreadystatechange = function () {
          if (req.readyState !== 4) { return; }
          if (req.status >= 200 && req.status < 300) {
            try { fim(JSON.parse(req.responseText || "{}")); }
            catch (eParse) { fim(null); }
          } else { fim(null); }
        };
        req.onerror = function () { fim(null); };
        req.ontimeout = function () { fim(null); };
        req.send();
      } catch (e) { fim(null); }
    });
  }

  VIBE.ajustesCustos = {
    modelo: modeloCustos,
    normalizarAssinatura: normalizarAssinatura,
    rotulo: rotuloCusto,
    lerAssinaturaEleven: lerAssinaturaEleven,
    montar: montarCustos
  };

  function textoSeguro(tag, classe, texto) {
    var el = h(tag, classe);
    el.textContent = texto == null ? "" : String(texto);
    return el;
  }

  function periodoLeigo(periodo) {
    if (periodo === "7d") { return "nos últimos 7 dias"; }
    if (periodo === "tudo") { return "em todo o histórico"; }
    return "nos últimos 30 dias";
  }

  function quandoCusto(ts) {
    var d = new Date(ts), agora = new Date();
    if (!isFinite(d.getTime())) { return "data desconhecida"; }
    function dois(n) { return n < 10 ? "0" + n : String(n); }
    var hora = dois(d.getHours()) + ":" + dois(d.getMinutes());
    if (d.toDateString() === agora.toDateString()) { return "hoje " + hora; }
    var ontem = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1);
    if (d.toDateString() === ontem.toDateString()) { return "ontem " + hora; }
    return dois(d.getDate()) + "/" + dois(d.getMonth() + 1) + " " + hora;
  }

  function montarCustos(wrap) {
    if (!VIBE.custos || !VIBE.custos.ler) { return; }
    wrap.appendChild(ajtSec("minidiretor", "Custos de IA"));
    var raiz = h("div", "cst-root"); wrap.appendChild(raiz);
    var estado = { periodo: "30d", soProjeto: false, projeto: "?",
      detalhado: false, assinatura: null };

    function botaoFiltro(rotulo, ativo, aoClicar) {
      var b = textoSeguro("button", "cst-chip" + (ativo ? " on" : ""), rotulo);
      b.type = "button"; b.addEventListener("click", aoClicar); return b;
    }

    function desenhar() {
      raiz.innerHTML = "";
      var filtros = h("div", "cst-filtros");
      [
        { id: "7d", nome: "7 dias" }, { id: "30d", nome: "30 dias" },
        { id: "tudo", nome: "tudo" }
      ].forEach(function (item) {
        filtros.appendChild(botaoFiltro(item.nome, estado.periodo === item.id, function () {
          estado.periodo = item.id; desenhar();
        }));
      });
      filtros.appendChild(botaoFiltro("este projeto", estado.soProjeto, function () {
        estado.soProjeto = !estado.soProjeto; desenhar();
      }));
      raiz.appendChild(filtros);

      var leitura = VIBE.custos.ler({ periodo: estado.periodo,
        projeto: estado.soProjeto ? estado.projeto : null });
      var modelo = modeloCustos(leitura.entradas, estado.assinatura);
      var hero = h("div", "cst-hero");
      hero.appendChild(textoSeguro("div", "cst-total",
        VIBE.custos.formatarUsd(modelo.totalUsd, false)));
      var recorte = periodoLeigo(estado.periodo) + (estado.soProjeto ? " · neste projeto" : "");
      hero.appendChild(textoSeguro("div", "cst-leg", "gasto no OpenRouter " + recorte +
        " · " + modelo.chamadasUsd + " chamada" + (modelo.chamadasUsd === 1 ? "" : "s")));
      raiz.appendChild(hero);

      raiz.appendChild(textoSeguro("div", "cst-titulo", "Por ferramenta (US$)"));
      if (!modelo.barras.length) {
        var proximoVazio = estado.soProjeto ?
          "Desligue «este projeto» acima para conferir os outros projetos." :
          "Troque o período acima para procurar registros mais antigos.";
        raiz.appendChild(textoSeguro("div", "cst-vazio",
          "Nenhum gasto no recorte «" + recorte + "». " + proximoVazio));
      }
      modelo.barras.forEach(function (barra) {
        var linha = h("div", "cst-barra"), head = h("div", "cst-barra-head");
        head.appendChild(textoSeguro("span", "cst-barra-rotulo", barra.rotulo));
        head.appendChild(textoSeguro("span", "cst-barra-valor",
          VIBE.custos.formatarUsd(barra.usd, true).replace("US$ ", "")));
        linha.appendChild(head);
        var trilho = h("div", "cst-barra-trilho"), fill = h("div", "cst-barra-fill");
        fill.style.width = Math.max(0, Math.min(100, barra.percentual)) + "%";
        trilho.appendChild(fill); linha.appendChild(trilho); raiz.appendChild(linha);
      });

      var eleven = h("div", "cst-eleven"), top = h("div", "cst-eleven-top");
      top.appendChild(textoSeguro("span", "cst-eleven-rotulo", "Narração (ElevenLabs)"));
      top.appendChild(textoSeguro("span", "cst-eleven-valor",
        VIBE.custos.formatarInteiro(modelo.narracao.chars) + " caracteres"));
      eleven.appendChild(top);
      var assinatura = modelo.narracao.assinatura;
      if (assinatura) {
        if (assinatura.percentual !== null) {
          var quota = h("div", "cst-quota"), qf = h("div", "cst-quota-fill");
          qf.style.width = assinatura.percentual + "%"; quota.appendChild(qf); eleven.appendChild(quota);
        }
        var partes = [];
        if (assinatura.percentual !== null) { partes.push(assinatura.percentual + "% da cota do mês"); }
        partes.push(modelo.narracao.chamadas + " geraç" + (modelo.narracao.chamadas === 1 ? "ão" : "ões"));
        if (assinatura.usdEstimado !== null) {
          partes.push("≈ " + VIBE.custos.formatarUsd(assinatura.usdEstimado, false) + " do plano");
        }
        eleven.appendChild(textoSeguro("div", "cst-sub", partes.join(" · ")));
      }
      raiz.appendChild(eleven);

      var detalhe = botaoFiltro(estado.detalhado ? "ocultar detalhado ▴" : "ver detalhado ▾",
        false, function () { estado.detalhado = !estado.detalhado; desenhar(); });
      detalhe.className = "cst-detalhe-btn"; raiz.appendChild(detalhe);
      if (estado.detalhado) {
        var tabela = h("table", "cst-extrato");
        modelo.extrato.forEach(function (entrada) {
          var tr = document.createElement("tr");
          tr.appendChild(textoSeguro("td", null, quandoCusto(entrada.ts)));
          tr.appendChild(textoSeguro("td", null, rotuloCusto(entrada.ferramenta) +
            " · " + String(entrada.modelo || "modelo não informado")));
          var valor = entrada.unidade === "chars" ?
            VIBE.custos.formatarInteiro(entrada.valor) + " cr" :
            VIBE.custos.formatarUsd(entrada.valor, true);
          tr.appendChild(textoSeguro("td", "cst-extrato-valor", valor)); tabela.appendChild(tr);
        });
        if (!modelo.extrato.length) {
          var vazio = document.createElement("tr");
          vazio.appendChild(textoSeguro("td", null, "Nenhuma chamada neste período."));
          tabela.appendChild(vazio);
        }
        raiz.appendChild(tabela);
      }
    }

    desenhar();
    try {
      Promise.resolve(ponte().projetoInfo()).then(function (info) {
        estado.projeto = info && info.nome ? String(info.nome) : "?";
        if (estado.soProjeto) { desenhar(); }
      }, function () { estado.projeto = "?"; });
    } catch (eProjeto) { estado.projeto = "?"; }

    var chave = lerEnv().ELEVENLABS_API_KEY || "";
    lerAssinaturaEleven(chave).then(function (assinatura) {
      estado.assinatura = assinatura; desenhar();
    });
  }

  // ---------------------------------------------------------------- componentes
  function ajtSec(icone, titulo) {
    var s = h("div", "ajt-sec");
    if (icone) { s.appendChild(icons.el(icone, 15)); }
    s.appendChild(h("span", null, titulo));
    s.appendChild(h("span", "ajt-line"));
    return s;
  }
  function ajtField(labelHtml, control, help) {
    var f = h("div", "ajt-fld");
    if (labelHtml) { f.appendChild(h("div", "ajt-lbl", labelHtml)); }
    if (control) { f.appendChild(control); }
    if (help) { f.appendChild(h("div", "ajt-help", help)); }
    return f;
  }
  function ajtInput(value, cls) {
    var i = document.createElement("input");
    i.type = "text"; i.className = "ajt-input " + (cls || ""); i.value = (value == null ? "" : value);
    return i;
  }
  function ajtSelect(opts, sel) {
    var s = document.createElement("select"); s.className = "ajt-select";
    opts.forEach(function (o) {
      var op = document.createElement("option");
      op.value = o.v; op.textContent = o.t;
      if (String(sel) === String(o.v)) { op.selected = true; }
      s.appendChild(op);
    });
    return s;
  }

  // ---------------------------------------------------------------- calibrar decupagem
  // (24/jul) O calibrador morava no rodapé da aba Takes. A SELEÇÃO continua
  // sendo feita lá; o controle, a contagem e a prévia dos marcados vivem aqui.
  // Lei da casa: o calibrador nunca opera às cegas — a prévia é requisito.
  var CAL_LIMITE = 24;      // grade não vira mural; o resto vira "e mais N…"
  var _calGeracao = 0;      // mesmo guard da aba Takes: render velho não mexe em DOM morto
  var _calViva = null;      // { geracao: n, atualizar: fn } da montagem atual
  var _calAberto = false;   // recolhido por padrão (o editor pediu assim)
  var _ajustesLifecycleAtual = null;

  function calSelecao() {
    var store = VIBE.takesSelecao;
    if (!store || !store.lerDoProjeto) { return { takes: [], descritores: [], faltantes: 0 }; }
    return store.lerDoProjeto(est.projetoAtual ? est.projetoAtual() : "");
  }
  // Mesma leitura do projetoAindaAtual da aba Takes: compara o projeto aberto no
  // Premiere com o dono da seleção. Vazio dos dois lados = ainda não dá pra
  // saber, e aí não é motivo pra bloquear.
  function calProjetoAindaAtual(dono) {
    var atual = null;
    try { atual = VIBE.ponte && VIBE.ponte.projetoAtual ? VIBE.ponte.projetoAtual() : null; }
    catch (eProj) {}
    var idAtual = (atual && (atual.id || atual.path)) || "";
    return !dono || !idAtual || idAtual === dono;
  }
  function calNomeDoTake(take) {
    var src = String((take && take.src) || "");
    var base = src.replace(/\\/g, "/").split("/").pop() || src || "take";
    return base + " · take " + ((take && take._idx) || 1);
  }

  // A miniatura é a MESMA da aba Takes: mosaico 4×3 desenhado por
  // background-image + background-position (VIBE.takesPreviaUI), não um render novo.
  function calMiniatura(take) {
    var cel = h("div", "ajt-cal-thumb");
    var strip = h("div", "tk-strip");
    var film = h("div", "tk-film");
    var previa = VIBE.takesPreviaUI, mock = true;
    if (previa && previa.filme) {
      mock = previa.filme(strip, film, take);
      strip.appendChild(film);
      if (previa.frame) {
        var k = Math.round((Number(take && take.peak_frac) || 0) * 11);
        previa.frame(film, Math.max(0, Math.min(11, k)), mock);
      }
    }
    // Com sprite, o próprio mecanismo da aba Takes já pôs o aviso de prévia
    // indisponível (e o liga sozinho se o arquivo sumiu). Sem sprite, o aviso é
    // nosso: no Premiere um degradê bonito fingindo prévia é pior que a verdade.
    if (mock) {
      var sem = h("div", "tk-fallback tk-sprite-fallback");
      sem.appendChild(h("span", null, "prévia indisponível"));
      strip.appendChild(sem);
      if (isCEP()) { strip.className = strip.className + " tk-sem-previa"; }
    }
    var nome = calNomeDoTake(take);
    strip.title = (take && take.spriteAbs) ? nome : (nome + " — prévia indisponível");
    cel.appendChild(strip);
    var rot = h("div", "ajt-cal-nome");
    rot.textContent = nome;
    cel.appendChild(rot);
    return cel;
  }

  function calMontarGrade(grade, takes) {
    grade.innerHTML = "";
    if (!takes.length) {
      grade.appendChild(h("div", "ajt-cal-mais",
        "Nenhum take marcado ainda. Marque pelo botão + nos cards da aba Takes."));
      return;
    }
    var previa = VIBE.takesPreviaUI;
    if (previa && previa.css) { previa.css(); }   // o CSS .tk- pode não ter sido injetado ainda
    var mostrados = Math.min(takes.length, CAL_LIMITE);
    for (var i = 0; i < mostrados; i++) { grade.appendChild(calMiniatura(takes[i])); }
    if (takes.length > mostrados) {
      grade.appendChild(h("div", "ajt-cal-mais",
        "e mais " + (takes.length - mostrados) + " take(s) marcado(s) — todos entram na calibração."));
    }
    // as miniaturas só sabem a proporção real depois de estarem na tela
    if (VIBE.takesZoomUI && VIBE.takesZoomUI.recalcular) { VIBE.takesZoomUI.recalcular(grade); }
  }

  function calAbrirCalibrador() {
    var dados = calSelecao();
    if (!dados.takes.length) {
      VIBE.recusa.avisar("Marque um ou mais cards pelo botão + na aba Takes antes de calibrar.",
        { tipo: "info", destino: "takes" });
      return;
    }
    if (dados.faltantes) {
      ui.toast(dados.faltantes + (dados.faltantes === 1 ?
        " take marcado não está mais na aba Takes e ficou de fora. " :
        " takes marcados não estão mais na aba Takes e ficaram de fora. ") +
        "Mostre o acervo de origem lá se quiser incluir.", "info");
    }
    var movimentos = [], i;
    for (i = 0; i < dados.takes.length; i++) {
      if (dados.takes[i].origem === "movimento") { movimentos.push(dados.takes[i]); }
    }
    var falas = dados.takes.length - movimentos.length;
    if (!movimentos.length) {
      ui.toast("A calibração usa takes de movimento. As falas marcadas ficaram de fora e nada foi comparado.", "info");
      return;
    }
    if (falas) {
      ui.toast(falas + (falas === 1 ? " fala ficou" : " falas ficaram") +
        " de fora — a calibração usa takes de movimento.", "info");
    }
    if (!VIBE.calibradorDecupagem || !VIBE.calibradorDecupagem.abrir) {
      ui.toast("O calibrador não carregou. Nada foi alterado.", "erro");
      return;
    }
    var projeto = null;
    try { projeto = VIBE.projectStore && VIBE.projectStore.lerProjeto ? VIBE.projectStore.lerProjeto() : null; }
    catch (eProjeto) {}
    var projetoId = String(projeto && projeto.identidade && projeto.identidade.id || dados.projetoId || "");
    if (isCEP() && !projetoId) {
      ui.toast("Salve o projeto antes de calibrar a decupagem.", "erro");
      return;
    }
    var minha = _calGeracao, dono = dados.projetoId;
    VIBE.calibradorDecupagem.abrir(movimentos, {
      projetoId: projetoId,
      // ESTA montagem ainda é a viva E o projeto não trocou enquanto o editor
      // mexia nos controles do calibrador
      estaAtual: function () {
        return minha === _calGeracao && calProjetoAindaAtual(dono);
      },
      aoMudarPerfil: function () {
        if (_calViva && _calViva.geracao === _calGeracao) { _calViva.atualizar(); }
      }
    });
  }

  function calSecao() {
    var minha = ++_calGeracao;
    var donoMontagem = est.projetoAtual ? est.projetoAtual() : "";
    var caixa = h("div", "ajt-cal");
    var conta = h("div", "ajt-cal-conta");
    var grade = h("div", "ajt-cal-grade");
    var toggle = h("button", "btn-mini ajt-cal-toggle");
    toggle.type = "button";

    var controle = null;
    if (VIBE.calibradorDecupagem && VIBE.calibradorDecupagem.criarControle) {
      controle = VIBE.calibradorDecupagem.criarControle({
        quantidade: function () { return calSelecao().takes.length; },
        manifestos: calSelecao().descritores,
        estaAtual: function () {
          return minha === _calGeracao && calProjetoAindaAtual(donoMontagem);
        },
        aoCalibrar: calAbrirCalibrador,
        aoMudarPerfil: function () { atualizar(); }
      });
      controle.el.setAttribute("aria-label", "Calibrar decupagem com estes takes");
      caixa.appendChild(controle.el);
    }
    caixa.appendChild(conta);
    caixa.appendChild(toggle);
    caixa.appendChild(grade);

    function atualizar() {
      if (minha !== _calGeracao) { return; }
      var dados = calSelecao(), n = dados.takes.length;
      if (controle && VIBE.calibradorDecupagem.atualizarControle) {
        VIBE.calibradorDecupagem.atualizarControle(controle, n, dados.descritores);
      }
      var texto = n ? ("<b>" + n + "</b> " + (n === 1 ? "take marcado" : "takes marcados") +
          " na aba Takes")
        : "nenhum take marcado — marque pelo botão + na aba Takes";
      if (dados.faltantes) {
        texto += " · " + dados.faltantes + " marcado(s) não aparecem mais lá (o acervo de origem está escondido)";
      }
      conta.innerHTML = texto;
      toggle.textContent = (_calAberto ? "▾ esconder " : "▸ ver ") +
        (n === 1 ? "o take marcado" : ("os " + n + " takes marcados"));
      toggle.style.display = n ? "" : "none";
      grade.style.display = (_calAberto && n) ? "" : "none";
      if (_calAberto && n) { calMontarGrade(grade, dados.takes); }
    }

    toggle.addEventListener("click", function () {
      _calAberto = !_calAberto;
      atualizar();
    });

    _calViva = { geracao: minha, atualizar: atualizar, host: caixa };
    atualizar();
    return caixa;
  }

  // uma assinatura só, no módulo: marcar/desmarcar card na aba Takes redesenha
  // a contagem e a prévia daqui sem o editor ter que reabrir a aba.
  try {
    if (VIBE.takesSelecao && VIBE.takesSelecao.assinar) {
      VIBE.takesSelecao.assinar(function () {
        if (_calViva && _calViva.geracao === _calGeracao &&
            (!_calViva.host || _calViva.host.isConnected)) { _calViva.atualizar(); }
      });
    }
  } catch (eAssinar) {}

  // ================================================================ RENDER
  VIBE.ajustes = {
    lerEnv: lerEnv,
    lerChave: function (nome) { return lerEnv()[nome] || ""; },
    render: function (container, ctx) {
      ctx = ctx || {};
      var ciclo = ctx._ajustesLifecycle || {};
      ctx._ajustesLifecycle = ciclo;
      _calGeracao += 1;
      _calViva = null;
      _ajustesLifecycleAtual = ciclo;
      injetarCss();
      injetarCssCustos();
      container.innerHTML = "";   // suporta re-render (ex.: após carregar memória)
      var cfg = lerConfig();
      var wrap = h("div", "ajt-root fam-blu");

      // ---- cabeçalho + "?" ----
      var head = h("div", "tool-head fam-blu");
      head.appendChild(icons.el("config", 20));
      head.appendChild(h("b", "tool-name", "Ajustes"));
      head.appendChild(ui.ajudaBtn(
        "Tudo que o plugin lembra do projeto: como a grade nasce, quanto a música abaixa na fala,\n" +
        "as chaves de IA (guardadas só aqui, no .env) e onde ficam os arquivos de trabalho."));
      wrap.appendChild(head);

      // ---- info do ambiente/caminhos ----
      var kv = h("div", "kv");
      kv.innerHTML =
        '<div><span>Ambiente</span><b>' + (isCEP() ? "Premiere (CEP)" : "Navegador (dev)") + "</b></div>" +
        '<div><span>Projeto</span><b class="mono">' + VIBE.config.PROJECT + "</b></div>" +
        '<div><span>Origem do caminho</span><b>' + VIBE.config.source + "</b></div>";
      wrap.appendChild(kv);

      // Estado da Narrativa e das transições nesta instalação.
      if (VIBE.componentesRemotos && VIBE.componentesRemotos.render) {
        VIBE.componentesRemotos.render(wrap, ctx);
      }

      // ---- GRADE ----
      wrap.appendChild(ajtSec("montar", "Grade na batida"));

      var inHoriz = ajtInput(cfg.horizonteMin, "num");
      inHoriz.addEventListener("change", function () {
        var v = parseFloat((inHoriz.value || "").replace(",", ".")) || 5;
        // valor digitado à mão = escolha do usuário: a migração 1x não re-clampa
        cfg.horizonteMin = v; salvarConfig({ horizonteMin: v, horizonteMigrado: true });
      });
      var inTeto = ajtInput(cfg.tetoMarkers, "num");
      inTeto.addEventListener("change", function () {
        var v = parseInt(inTeto.value, 10) || 4000;
        cfg.tetoMarkers = v; salvarConfig({ tetoMarkers: v });
      });
      var rowGrade = h("div", "ajt-row");
      rowGrade.appendChild(ajtField("<b>Até onde vai a última grade</b>", inHoriz, "em minutos — quando não há outra grade depois dela"));
      rowGrade.appendChild(ajtField("<b>Máx. de markers</b>", inTeto, "trava de segurança pra não encher a timeline"));
      wrap.appendChild(rowGrade);

      var selPasso = ajtSelect([
        { v: "4", t: "compasso (4 batidas)" }, { v: "1", t: "batida" },
        { v: "0.5", t: "meia batida" }, { v: "0.25", t: "1/4 de batida" }
      ], cfg.padraoPasso);
      selPasso.addEventListener("change", function () {
        cfg.padraoPasso = parseFloat(selPasso.value); salvarConfig({ padraoPasso: cfg.padraoPasso });
      });
      var selDur = ajtSelect([
        { v: "proxima", t: "até a próxima grade" }, { v: "musica", t: "duração da música" },
        { v: "digitada", t: "digitada" }
      ], cfg.padraoDuracao);
      selDur.addEventListener("change", function () {
        cfg.padraoDuracao = selDur.value; salvarConfig({ padraoDuracao: cfg.padraoDuracao });
      });
      var rowP = h("div", "ajt-row");
      rowP.appendChild(ajtField("<b>Marcar a cada</b> (grade nova)", selPasso));
      rowP.appendChild(ajtField("<b>Duração padrão</b>", selDur));
      wrap.appendChild(rowP);

      var tglAvisar = ui.toggle("Avisar quando eu adicionar uma grade que começa mais cedo", cfg.avisos !== false);
      var tin = tglAvisar.querySelector("input");
      if (tin) { tin.addEventListener("change", function () { cfg.avisos = tglAvisar.valor(); salvarConfig({ avisos: cfg.avisos }); }); }
      wrap.appendChild(tglAvisar);
      wrap.appendChild(h("div", "ajt-help",
        "Desligado = o aviso não aparece mais (é a mesma opção do “não avisar de novo” daquele pop-up)."));

      // ---- DUCKING ----
      wrap.appendChild(ajtSec("finalizar", "Música abaixa na fala"));
      var db0 = Math.round(Math.abs(cfg.ducking.reducao_db));
      var slDb = ui.sliderVivo("Quanto a música abaixa", 0, 30, db0, function (v) { return v + " dB"; });
      var capDb = h("div", "ajt-help", "");
      function updDb(v) { capDb.textContent = v > 0 ? ("a trilha fica " + v + " dB mais baixa enquanto alguém fala") : "a música não abaixa (0 dB)"; }
      updDb(db0);
      function salvarDucking() { salvarConfigDeb({ ducking: { reducao_db: cfg.ducking.reducao_db, rampa_s: cfg.ducking.rampa_s } }); }
      slDb.aoMudar(function (v) { updDb(v); cfg.ducking.reducao_db = -Math.abs(v); salvarDucking(); });
      var boxDb = h("div", "ajt-fld"); boxDb.appendChild(slDb.el); boxDb.appendChild(capDb); wrap.appendChild(boxDb);

      var r0 = Math.round((cfg.ducking.rampa_s || 2.5) * 10);
      var slR = ui.sliderVivo("Suavidade da descida", 5, 60, r0, function (v) { return (v / 10).toFixed(1).replace(".", ",") + "s"; });
      var capR = h("div", "ajt-help", "");
      function updR(v) { capR.textContent = "leva " + (v / 10).toFixed(1).replace(".", ",") + "s pra abaixar e voltar — mais longo = mais suave"; }
      updR(r0);
      slR.aoMudar(function (v) { updR(v); cfg.ducking.rampa_s = v / 10; salvarDucking(); });
      var boxR = h("div", "ajt-fld"); boxR.appendChild(slR.el); boxR.appendChild(capR); wrap.appendChild(boxR);

      // ---- CHAVES DE IA ----
      var secKeys = ajtSec("minidiretor", "Chaves de IA");
      secKeys.appendChild(ui.ajudaBtn(
        "Ficam só no .env do projeto — nunca saem daqui, nunca vão pro git.\n" +
        "Onde pegar: openrouter.ai/keys · elevenlabs.io · huggingface.co/settings/tokens.\n" +
        "OpenRouter é agregador: a mesma chave dá DeepSeek, Qwen, Gemini e outros. A transcrição da fala é local (sem chave)."));
      wrap.appendChild(secKeys);
      wrap.appendChild(h("div", "ajt-help", "Guardadas no <b>.env</b> do projeto (fora do git). Toque no “?” acima pra saber onde pegar cada uma."));

      var envAtual = lerEnv();
      var inputs = {}, stEls = {};
      CHAVES.forEach(function (c) {
        var hd = h("div", "ajt-keyhead");
        hd.innerHTML = "<b>" + c.lbl + "</b><small>" + c.dica + "</small>";
        wrap.appendChild(hd);
        var inp = document.createElement("input");
        inp.type = "password"; inp.className = "ajt-key";
        inp.value = envAtual[c.env] || "";
        inp.setAttribute("placeholder", c.prefixo ? (c.prefixo + "…") : (c.obrig ? "" : "(vazio se não usa)"));
        wrap.appendChild(inp);
        inputs[c.id] = inp;
        var st = h("div", "ajt-keyst");
        wrap.appendChild(st);
        stEls[c.id] = st;
        marcarStatus(c, st, inp.value);
      });
      var btnSalvar = ui.botao("Salvar chaves no .env", {
        familia: "blu", icone: "check",
        onClick: function () {
          var pares = {}, aviso = "";
          CHAVES.forEach(function (c) {
            var val = (inputs[c.id].value || "").trim();
            if (val && c.prefixo && val.indexOf(c.prefixo) !== 0) {
              aviso += (aviso ? " · " : "") + c.lbl + " não começa com “" + c.prefixo + "”";
            }
            pares[c.env] = val;
            marcarStatus(c, stEls[c.id], val);
          });
          try {
            salvarEnv(pares);
            ui.toast(isCEP() ? "Chaves salvas no .env do projeto" : "Chaves salvas (dev, no navegador)", "ok");
            if (aviso) { ui.toast("Confira: " + aviso, "info"); }
            est.acao("chaves salvas");
          } catch (e) { ui.toast("Não consegui gravar o .env — confira se o projeto está salvo.", "erro"); }
        }
      });
      wrap.appendChild(btnSalvar);

      montarCustos(wrap);

      // IA da fala (Fala 2.0): modelos por papel, perfil de limpeza e a frase
      // de privacidade. O módulo desenha a própria seção; sem ele, nada muda.
      if (VIBE.falasIA && VIBE.falasIA.renderAjustes) {
        try { VIBE.falasIA.renderAjustes(wrap); } catch (eFalasIA) {}
      }

      // ---- PASTA DE TRABALHO ----
      // POR PROJETO (estado v4.estado::<id>, seção decupar — B2/R3): mudar aqui
      // não muda mais a base de TODOS os projetos; o global legado é só semente.
      wrap.appendChild(ajtSec("pasta", "Pasta de trabalho"));
      var cfgDec = {};
      try { cfgDec = ponte().decuparConfig ? (ponte().decuparConfig() || {}) : {}; } catch (e) { cfgDec = {}; }
      var usaCustom = !!cfgDec.usaCustom, customPath = String(cfgDec.pastaCustom || "");
      var rProj = radio("pasta-modo", !usaCustom, "No projeto", "ao lado do .prproj, em _decupar");
      var rCust = radio("pasta-modo", usaCustom, "Personalizada", "aponte uma pasta específica");
      var inCustom = ajtInput(customPath);
      inCustom.setAttribute("placeholder", "D:\\decupagens\\evento-x");
      inCustom.disabled = !usaCustom;
      var pathHint = h("div", "ajt-path", "");
      function refreshPasta() {
        var p = null; try { p = ponte().pastaTrabalho(); } catch (e) {}
        pathHint.textContent = p ? p : "salve o projeto (ou escolha uma pasta personalizada)";
      }
      function setModo(custom) {
        est.patch({ decupar: { usaCustom: !!custom, pastaCustom: inCustom.value || "", semeadoDoGlobal: true } });
        inCustom.disabled = !custom;
        refreshPasta();
      }
      rProj.input.addEventListener("change", function () { if (rProj.input.checked) { setModo(false); } });
      rCust.input.addEventListener("change", function () { if (rCust.input.checked) { setModo(true); } });
      inCustom.addEventListener("change", function () {
        est.patch({ decupar: { pastaCustom: inCustom.value || "", semeadoDoGlobal: true } });
        refreshPasta();
      });
      wrap.appendChild(rProj.el);
      wrap.appendChild(rCust.el);
      wrap.appendChild(inCustom);
      wrap.appendChild(h("div", "ajt-lbl", "onde os arquivos de trabalho estão indo agora:"));
      wrap.appendChild(pathHint);
      refreshPasta();

      // Trazer acervo fica em Takes. Ajustes conserva somente configuração e
      // arquivamento; importar e recuperar _decupar usam a implementação única.
      function irParaTakes() {
        if (ctx.irAba) { ctx.irAba("takes"); return; }
        if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("takes"); }
      }
      wrap.appendChild(h("div", "ajt-lbl", "Trazer acervo fica em Takes:"));
      wrap.appendChild(ui.botao("Abrir Takes para trazer acervo", {
        classe: "sec", icone: "acervos", onClick: irParaTakes
      }));

      // ---- BIBLIOTECA DE ACERVOS ----
      // Decupagem pronta guardada fora do projeto, pra ser reusada em qualquer
      // projeto futuro. Fica ao lado do "Recuperar decupagem" porque é a mesma
      // família de gesto: trazer trabalho já feito pra cá.
      wrap.appendChild(ajtSec("acervos", "Biblioteca de acervos"));
      var bibRaizInp = ajtInput("");
      bibRaizInp.setAttribute("placeholder", "padrão: Documentos\\DECUPA.VIDEO Acervos");
      // a raiz é GLOBAL (uma biblioteca por máquina), então não sai da memória do
      // projeto: campo vazio = está usando a pasta padrão em Documentos.
      try {
        var bibAtual = ponte().bibliotecaRaiz();
        bibRaizInp.value = (bibAtual === ponte().bibliotecaRaizPadrao()) ? "" : bibAtual;
      } catch (eBR) {}
      var bibPath = h("div", "ajt-path", "");
      var bibLista = h("div", "ajt-bib");

      // "guardado em 20/07/2026" — data legível; sem data, some da linha.
      function bibQuando(ms) {
        if (!ms) { return ""; }
        var d = new Date(ms);
        function dois(n) { return (n < 10 ? "0" : "") + n; }
        return dois(d.getDate()) + "/" + dois(d.getMonth() + 1) + "/" + d.getFullYear();
      }

      // a linha tem que contar o que aquele acervo É sem ele abrir a pasta:
      // quanto material tem, quanto foi descartado e de quando é.
      function bibResumo(a) {
        // "não consegui ler" e "acervo com 0 takes" são coisas diferentes: um
        // acervo recém-guardado (ou cuja decupagem ainda não rodou) tem JSON
        // perfeito e 0 takes — chamá-lo de corrompido assusta à toa. Quem sabe
        // a diferença é a ponte (a.ilegivel), não a contagem.
        if (a.ilegivel) {
          return "não consegui ler esse arquivo — o acervo pode estar corrompido";
        }
        var semConteudo = !a.takes && !a.lixo;
        if (semConteudo) {
          return "acervo ainda sem takes (a decupagem não rodou, ou foi recém-guardado)";
        }
        var partes = [a.lixo + " descartados"];
        var quando = bibQuando(a.atualizado);
        if (quando) { partes.push("guardado em " + quando); }
        return partes.join(" · ");
      }

      function bibRefresh() {
        var estBib = {};
        try { estBib = ponte().bibliotecaEstado() || {}; } catch (e) { estBib = {}; }
        bibPath.textContent = estBib.raiz || "(sem biblioteca)";
        bibLista.innerHTML = "";
        if (!estBib.acessivel) {
          bibLista.appendChild(h("div", "ajt-help",
            "Não consegui abrir essa pasta — confira se o HD está ligado."));
          return;
        }
        var acs = estBib.acervos || [];
        if (!acs.length) {
          bibLista.appendChild(h("div", "ajt-help",
            "Vazia por enquanto. Use “Guardar na biblioteca” pra pôr a decupagem deste projeto aqui."));
          return;
        }
        acs.forEach(function (a) {
          var lin = h("div", "bib-item");
          lin.title = a.pasta || "";
          var txt = h("div", "bib-txt");
          txt.appendChild(h("div", "bib-nome", ""));
          txt.lastChild.textContent = a.nome;
          txt.appendChild(h("div", "bib-sub", ""));
          txt.lastChild.textContent = bibResumo(a);
          lin.appendChild(txt);
          lin.appendChild(h("span", "bib-n", a.takes + " takes"));
          bibLista.appendChild(lin);
        });
      }

      wrap.appendChild(h("div", "ajt-lbl", "onde a biblioteca está:"));
      wrap.appendChild(bibRaizInp);
      wrap.appendChild(bibPath);
      wrap.appendChild(h("div", "ajt-lbl", "seus acervos guardados:"));
      wrap.appendChild(bibLista);

      // trocar a pasta da biblioteca (ex.: HD externo). Vazio = volta pro padrão.
      // Vale pra TODOS os projetos: a biblioteca é uma só por máquina, e por isso
      // não passa pela memória do projeto (que exigiria projeto salvo e daria uma
      // biblioteca diferente por projeto).
      bibRaizInp.addEventListener("change", function () {
        var novo = (bibRaizInp.value || "").replace(/^\s+|\s+$/g, "");
        // o toast anuncia o que a ponte REALMENTE gravou, não o texto cru do
        // campo: digitar só espaços (ou um caminho que virou outra coisa) mostrava
        // "Biblioteca agora em: <cru>" enquanto a raiz real continuava no padrão.
        var efetiva = ponte().definirBibliotecaRaiz(novo);
        var padrao = ponte().bibliotecaRaizPadrao();
        ui.toast(efetiva && efetiva !== padrao
                   ? "Biblioteca agora em: " + efetiva + " (vale pra todos os projetos)"
                   : "Biblioteca de volta na pasta padrão, em Documentos.", "ok");
        bibRefresh();
      });

      // guardar: exporta a decupagem de uma pasta de trabalho pra biblioteca
      var guardarInp = document.createElement("input");
      guardarInp.type = "file"; guardarInp.style.display = "none";
      try { guardarInp.setAttribute("nwdirectory", ""); } catch (eG1) {}
      try { guardarInp.setAttribute("webkitdirectory", ""); } catch (eG2) {}
      guardarInp.addEventListener("change", function () {
        var f = guardarInp.files && guardarInp.files[0];
        var pasta = (f && f.path) ? f.path : "";
        if (pasta && /\.[a-z0-9]+$/i.test(pasta)) { try { pasta = env().dirname(pasta); } catch (eD) {} }
        if (pasta) { bibGuardarDe(pasta); }
      });

      // pergunta o nome e manda pro Python (que é quem sabe virar nome em arquivo)
      function bibGuardarDe(pasta) {
        var manifestos = [];
        try { manifestos = ponte().manifestosDeMovimento(pasta) || []; } catch (e) { manifestos = []; }
        if (!manifestos.length) {
          VIBE.recusa.avisar("Essa pasta não tem uma decupagem de movimento.",
            { tipo: "erro", rotulo: "Escolher outra pasta",
              aoAgir: function () { guardarInp.click(); } });
          return;
        }
        // `modo` vem da pergunta — era fixo em "refazer", e por isso guardar com
        // um nome que já existia substituía o acervo inteiro (item 1.1, 20/jul)
        function guardar(nome, modo) {
          est.acao("guardando na biblioteca…");
          ponte().guardarNaBiblioteca(pasta, manifestos[manifestos.length - 1], nome, modo,
            function (k, n) { est.acao("copiando " + k + "/" + n); })
            .then(function (r) {
              ui.toast("Guardei “" + r.nome + "” · " + r.takes + " takes e " +
                r.sprites + " miniaturas.", "ok");
              if (r.sprites_faltando && r.sprites_faltando.length) {
                ui.toast(r.sprites_faltando.length +
                  " miniatura(s) não estavam mais no disco de origem.", "info");
              }
              // o backup só vira notícia quando FALHOU: no caminho normal ele é
              // uma rede que o editor não precisa administrar
              if (r.substituiu && r.backup_erro) {
                ui.toast("Substituí o acervo, mas não consegui guardar uma cópia do " +
                  "anterior: " + r.backup_erro, "erro");
              }
              est.acao("acervo guardado");
              bibRefresh();
            }, function (e) {
              ui.toast((e && e.message) ? e.message : "Não consegui guardar.", "erro");
            });
        }

        // confere ANTES de escrever; "incerto" (não deu pra conferir) também
        // pergunta, porque assumir "livre" é escolher refazer pelo editor
        function comNome(nome) {
          ponte().conferirNaBiblioteca(nome).then(function (info) {
            if (!info || (info.existe !== true && info.incerto !== true)) {
              guardar(nome, "refazer");             // nome livre: refazer == criar
              return;
            }
            ui.perguntarAcervoExistente(nome, info).then(function (escolha) {
              if (!escolha) { est.acao("guardar cancelado"); return; }
              if (escolha === "outro") { pedirNome(nome); return; }
              guardar(nome, escolha);
            });
          });
        }

        // `valor` volta preenchido no "usar outro nome": reabrir vazio faria ele
        // digitar tudo de novo
        function pedirNome(valor) {
          var campo = ajtInput(valor || ""), nomeEscolhido = "";
          campo.setAttribute("placeholder", "MEU EVENTO");
          ui.modal({
            titulo: "Guardar na biblioteca", familia: "blu",
            corpoHtml: "Que nome esse acervo vai ter? É por ele que você vai reconhecer essa " +
              "decupagem nos próximos projetos.<div class='ajt-help'>Vou copiar só a decupagem " +
              "e as miniaturas — nunca o vídeo, nunca as configurações do outro projeto.</div>",
            corpoEl: campo, ok: "guardar", cancelar: "cancelar",
            validarOk: function () {
              nomeEscolhido = (campo.value || "").replace(/^\s+|\s+$/g, "");
              if (!nomeEscolhido) { ui.toast("Preciso de um nome pro acervo.", "erro"); return false; }
              return true;
            },
            aoOk: function () { comNome(nomeEscolhido); }
          });
        }
        pedirNome("");
      }

      var bibRow = h("div", "ajt-row");
      bibRow.appendChild(ui.botao("Guardar na biblioteca…", {
        classe: "sec", icone: "pasta",
        onClick: function () {
          var minha = null;
          try { minha = ponte().pastaTrabalho(); } catch (e) {}
          if (minha) { bibGuardarDe(minha); } else { guardarInp.click(); }
        }
      }));
      bibRow.appendChild(ui.botao("Guardar de outra pasta…", {
        classe: "sec", icone: "pasta", onClick: function () { guardarInp.click(); }
      }));
      wrap.appendChild(bibRow);
      wrap.appendChild(guardarInp);
      wrap.appendChild(h("div", "ajt-help",
        "A biblioteca guarda a decupagem e a classificação — <b>nunca o vídeo</b>. " +
        "Os projetos apontam pra ela; reclassificar um take melhora o acervo pros próximos vídeos."));
      bibRefresh();

      // ---- CALIBRAGEM FIXA ----
      // O perfil personalizado deixou de participar do pipeline. O histórico
      // antigo continua preservado no projeto, mas novas decupagens usam o padrão.
      wrap.appendChild(ajtSec("takes", "Calibragem"));
      wrap.appendChild(h("div", "ajt-card",
        "<b>Calibragem padrão ativa</b><br><span class='mut'>As próximas decupagens usam " +
        "o preset padrão do DECUPA.VIDEO.</span>"));
      wrap.appendChild(h("div", "ajt-help",
        "Reclassificar Ouro, Variação ou Lixo na aba <b>Takes</b> continua corrigindo " +
        "o Acervo deste projeto — isso não altera a calibragem das próximas decupagens."));

      // ---- ENQUADRAR: cache opcional e portátil de resolução ----
      wrap.appendChild(ajtSec("enquadrar", "Enquadrar"));
      var enqMem = {};
      try { enqMem = (ponte().lerMemoria() || {}).enquadrar || {}; } catch (eEnq) {}
      var enqPath = h("div", "ajt-path", enqMem.filedefs ||
        "Automático: cache local ou metadados do clipe");
      var enqInput = document.createElement("input");
      enqInput.type = "file"; enqInput.accept = ".json,application/json"; enqInput.style.display = "none";
      enqInput.addEventListener("change", function () {
        var f = enqInput.files && enqInput.files[0];
        var escolhido = f && f.path ? String(f.path) : "";
        if (!escolhido) { return; }
        try { ponte().salvarMemoria({ enquadrar: { filedefs: escolhido } }); }
        catch (eSalvar) { ui.toast("não consegui salvar — confira se o projeto está salvo.", "erro"); return; }
        enqPath.textContent = escolhido;
        ui.toast("Cache de resolução escolhido", "ok");
      });
      var enqRow = h("div", "ajt-row");
      enqRow.appendChild(ui.botao("Escolher cache…", {
        classe: "sec", icone: "pasta", onClick: function () { enqInput.click(); }
      }));
      enqRow.appendChild(ui.botao("Usar automático", {
        classe: "sec", icone: "fechar", onClick: function () {
          try { ponte().salvarMemoria({ enquadrar: { filedefs: "" } }); }
          catch (eSalvar) { ui.toast("não consegui salvar — confira se o projeto está salvo.", "erro"); return; }
          enqPath.textContent = "Automático: cache local ou metadados do clipe";
          ui.toast("Enquadrar voltou ao modo automático", "ok");
        }
      }));
      wrap.appendChild(enqRow);
      wrap.appendChild(enqInput);
      wrap.appendChild(enqPath);

      // Ferramentas experimentais e o fluxo legado de proxy/AME ficam fora da
      // interface normal. O gate explicito preserva acesso diagnostico sem
      // expor controles sem contrato de produto em Ajustes.
      if (ctx.mostrarLegado === true) {
      // ---- PROXIES (AME nativo) ----
      wrap.appendChild(ajtSec("finalizar", "Proxies (Media Encoder)"));
      var tglProxAuto = ui.toggle("Criar proxies automaticamente ao importar os brutos", cfg.proxyAuto !== false);
      wrap.appendChild(tglProxAuto);
      (function () {
        var tin = tglProxAuto.querySelector("input");
        if (tin) { tin.addEventListener("change", function () { cfg.proxyAuto = tglProxAuto.valor(); salvarConfig({ proxyAuto: cfg.proxyAuto }); }); }
      })();
      wrap.appendChild(h("div", "ajt-help",
        "Ligado = quando você aponta a bin/pasta dos brutos, eu já enfileiro os proxies no Media Encoder e anexo cada um quando fica pronto. Desligado = só quando você pedir."));

      // preset: dropdown com os presets de proxy achados no disco (+ opção custom)
      var selPreset = ajtSelect([{ v: "auto", t: "Automático (o plugin escolhe um preset de proxy)" }],
        cfg.proxyPreset ? "__cur__" : "auto");
      var presetHelp = h("div", "ajt-help", "carregando presets do Media Encoder…");
      if (cfg.proxyPreset) {
        var opCur = document.createElement("option");
        opCur.value = "__cur__"; opCur.textContent = "Atual: " + cfg.proxyPreset.replace(/^.*[\\\/]/, "");
        opCur.selected = true; selPreset.insertBefore(opCur, selPreset.firstChild);
      }
      selPreset.addEventListener("change", function () {
        var v = selPreset.value;
        if (v === "auto") { cfg.proxyPreset = ""; salvarConfig({ proxyPreset: "" }); presetHelp.textContent = "O plugin escolhe um preset de proxy (.mov de preferência) na 1ª geração."; }
        else if (v !== "__cur__") { cfg.proxyPreset = v; salvarConfig({ proxyPreset: v }); presetHelp.textContent = "Preset: " + v; }
      });
      wrap.appendChild(ajtField("<b>Preset de proxy</b>", selPreset, null));
      wrap.appendChild(presetHelp);
      if (isCEP()) {
        try {
          ponte().proxies.presets().then(function (r) {
            var cand = (r && r.candidatos) || [];
            if (!cand.length) { presetHelp.textContent = "Não achei presets de proxy no disco — crie um no Media Encoder (Export Preset…) e escolha o .epr, ou deixe no Automático."; return; }
            for (var i = 0; i < cand.length; i++) {
              var op = document.createElement("option"); op.value = cand[i].path; op.textContent = cand[i].nome; selPreset.appendChild(op);
            }
            presetHelp.textContent = cand.length + " preset(s) de proxy encontrados. .mov (ProRes) evita erro de canais de áudio.";
          }, function () { presetHelp.textContent = "Não consegui ler os presets agora."; });
        } catch (e) { presetHelp.textContent = ""; }
      } else { presetHelp.textContent = "No Premiere, aqui listo os presets de proxy do seu Media Encoder."; }

      // destino dos proxies
      var inDest = ajtInput(cfg.proxyDestino || "", "");
      inDest.setAttribute("placeholder", "pasta “Proxies” ao lado de cada original (padrão)");
      inDest.addEventListener("change", function () { cfg.proxyDestino = inDest.value.trim(); salvarConfig({ proxyDestino: cfg.proxyDestino }); });
      wrap.appendChild(ajtField("<b>Onde salvar os proxies</b>", inDest,
        "vazio = subpasta “Proxies” ao lado de cada arquivo original (convenção do Premiere)."));
      }

      // ---- TIPO DE VÍDEO (quanto material vira ouro) ----
      // O motor sempre soube separar menos material pra pílula/aftermovie e mais
      // pra institucional; o painel nunca dava acesso. A escolha é do editor e a
      // primeira opção é continuar como sempre — quem não escolher nada decupa
      // exatamente como decupava antes.
      wrap.appendChild(ajtSec("takes", "Tipo de vídeo que você vai montar"));
      var perfilApi = VIBE.decupagemPerfil || null;
      var sugPerfil = { perfil: "", tipo: "" };
      try { if (perfilApi) { sugPerfil = perfilApi.sugestao() || sugPerfil; } } catch (ePs) {}
      var perfilSugerido = sugPerfil.perfil || "";
      var sufSug = function (v) { return v && v === perfilSugerido ? "  (sugerido pelo seu briefing)" : ""; };
      var selPerfilOrc = ajtSelect([
        { v: "", t: "Como sempre (não escolhi)" },
        { v: "institucional", t: "Institucional — guardo bastante material" + sufSug("institucional") },
        { v: "pilula", t: "Pílula / aftermovie — guardo só o mais forte" + sufSug("pilula") }
      ], cfg.perfilOrcamento || "");
      selPerfilOrc.addEventListener("change", function () {
        cfg.perfilOrcamento = selPerfilOrc.value;
        salvarConfig({ perfilOrcamento: cfg.perfilOrcamento });
      });
      wrap.appendChild(ajtField(null, selPerfilOrc,
        "Isto muda só o tamanho da peneira da decupagem, quando você não digita " +
        "uma duração fixa de ouro em “Avançado”. De cada hora de material bruto, o " +
        "institucional separa cerca de 22 minutos de ouro; a pílula, cerca de 10 " +
        "minutos — mais exigente, sobra menos. Enquanto você ficar em “como sempre”, " +
        "nada muda: a decupagem sai igual à de antes."));
      if (perfilSugerido && !cfg.perfilOrcamento) {
        var comoTipo = { institucional: "um institucional", casamento: "um casamento",
          formatura: "uma formatura", festa: "uma festa" }[sugPerfil.tipo] ||
          ("um projeto de " + sugPerfil.tipo);
        wrap.appendChild(h("div", "ajt-help",
          "Pelo briefing, este projeto é " + comoTipo + " — isso normalmente pede " +
          (perfilSugerido === "institucional" ? "o institucional" : "a pílula") +
          ". É só sugestão: enquanto você não escolher, eu não mudo nada."));
      }

      // ---- ORDEM NA TIMELINE ----
      wrap.appendChild(ajtSec("takes", "Ordem na timeline"));
      var selOrdem = ajtSelect([
        { v: "cronologica", t: "Cronológica (na ordem em que foi gravado)" },
        { v: "tema", t: "Por tema (agrupa cenas parecidas)" }
      ], cfg.ordem || "cronologica");
      selOrdem.addEventListener("change", function () { cfg.ordem = selOrdem.value; salvarConfig({ ordem: cfg.ordem }); });
      wrap.appendChild(ajtField(null, selOrdem, "como os takes são dispostos ao decupar e ao reorganizar"));

      // ---- MEMÓRIA ----
      wrap.appendChild(ajtSec("comecar", "Memória do projeto"));
      var memInfo = h("div", "ajt-path", "");
      function refreshMem() {
        var mp = null; try { mp = ponte().caminhoMemoria(); } catch (e) {}
        if (!mp) { memInfo.textContent = "— (salve o projeto ou defina a pasta de trabalho)"; return; }
        var existe = false; try { existe = isCEP() && fsMod() && fsMod().existsSync(mp); } catch (e2) {}
        memInfo.textContent = mp + (existe ? "  (carregada)" : "  (será criada ao mexer)");
      }
      var fileInp = document.createElement("input");
      fileInp.type = "file"; fileInp.accept = ".json"; fileInp.style.display = "none";
      fileInp.addEventListener("change", function () {
        var f = fileInp.files && fileInp.files[0];
        if (!f) { return; }
        var aplicar = function (txt) {
          // 2 falhas distintas viviam no mesmo catch: arquivo ilegível (não é um
          // .json de memória) x gravação falhou (projeto não salvo, disco cheio).
          // A mensagem errada mandava o usuário procurar o arquivo errado.
          var o;
          try { o = JSON.parse(txt); }
          catch (eParse) {
            VIBE.recusa.avisar("Não consegui ler esse arquivo — ele precisa ser um .json de memória.",
              { tipo: "erro", rotulo: "Escolher outro arquivo",
                aoAgir: function () { fileInp.click(); } });
            return;
          }
          try { ponte().salvarMemoria(o); }
          catch (eSalvar) { ui.toast("O arquivo é válido, mas não consegui salvar — confira se o projeto está salvo.", "erro"); return; }
          ui.toast("Memória carregada", "ok"); est.acao("memória carregada");
          VIBE.ajustes.render(container, ctx);  // recarrega a view com os novos valores
        };
        var fs = fsMod();
        // as duas rotas de leitura falham por motivos diferentes (disco x
        // navegador) e se resolvem pelo mesmo gesto: apontar outro arquivo.
        function outroArquivo() {
          VIBE.recusa.avisar("Não consegui abrir o arquivo.",
            { tipo: "erro", rotulo: "Escolher outro arquivo",
              aoAgir: function () { fileInp.click(); } });
        }
        if (isCEP() && fs && f.path) {
          try { aplicar(fs.readFileSync(f.path, "utf8")); } catch (e) { outroArquivo(); }
        } else {
          var rd = new FileReader();
          rd.onload = function () { aplicar(String(rd.result || "")); };
          rd.onerror = outroArquivo;
          rd.readAsText(f);
        }
      });
      var btnCarregar = ui.botao("Carregar arquivo de memória…", {
        classe: "sec", icone: "pasta", onClick: function () { fileInp.click(); }
      });
      wrap.appendChild(btnCarregar);
      wrap.appendChild(fileInp);
      wrap.appendChild(h("div", "ajt-lbl", "arquivo de memória em uso:"));
      wrap.appendChild(memInfo);
      refreshMem();

      // Sobre e privacidade: o que sai (e o que não sai) deste computador.
      if (VIBE.legal && VIBE.legal.render) {
        VIBE.legal.render(wrap);
      }

      container.appendChild(wrap);
      ui.balaoPrimeiraVisita("config.ajustes",
        "Aqui mora o que o plugin lembra do projeto: grade, ducking, chaves de IA e as pastas. Tudo salva sozinho.", wrap);
      return function () {
        if (_ajustesLifecycleAtual === ciclo) {
          _ajustesLifecycleAtual = null;
          _calGeracao += 1;
          _calViva = null;
        }
      };
    }
  };

  // ---------------------------------------------------------------- helpers de UI
  function radio(name, checked, titulo, dica) {
    var el = h("label", "ajt-radio");
    var inp = document.createElement("input");
    inp.type = "radio"; inp.name = name; inp.checked = !!checked;
    el.appendChild(inp);
    el.appendChild(h("span", null, titulo + (dica ? ' <span class="mut">— ' + dica + "</span>" : "")));
    return { el: el, input: inp };
  }
  function marcarStatus(c, st, val) {
    if (val) { st.className = "ajt-keyst ok"; st.innerHTML = '<span class="dot">●</span> conectada'; }
    else if (c.obrig) { st.className = "ajt-keyst falta"; st.innerHTML = '<span class="dot">●</span> opcional — sem ela só a IA fica desligada'; }
    else { st.className = "ajt-keyst"; st.innerHTML = '<span class="dot">●</span> não usada'; }
  }
})();
