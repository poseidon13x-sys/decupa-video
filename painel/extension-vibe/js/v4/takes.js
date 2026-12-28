/* DECUPA.VIDEO v4 — takes.js (Fase D)
   Navegador de takes. Registra VIBE.views.takes = function(container, ctx).

   Fiel aos mockups aprovados (docs/ux-redesign/pool-browser.html + tags-taxonomia.html):
   grid de cards com hover-scrub (sprite 4x3 = 12 frames, playhead laranja + timecode
   monospace), badge de pilha, barra de reclassificacao no hover, filtros multi-eixo
   (E entre eixos / OU dentro do eixo, anti-poluicao), busca, contador ao vivo e rodape
   fixo (reorganizar timeline + usar como pool).

   Fonte de dados:
   - CEP: acha a pasta de trabalho via VIBE.ponte.pastaTrabalho() (_decupar/<id>, isolada
     por identidade do projeto), le vibe_projeto.json e os
     manifests de movimento (DECUPADO_OURO) e fala (DECUPADO_FALA); sprites/proxies em
     caminho absoluto. Leitura via window.cep_node fs (VIBE.env.fs). Acoes no Premiere e
     no brain/ passam SEMPRE pela VIBE.ponte (nao reimplementamos ponte aqui).
   - Dev (sem CEP): MOCK rico (~46 takes com todas as combinacoes), sprites simulados com
     gradiente CSS, pra tela ser navegavel e validavel no navegador antes do Premiere.

   Estilos proprios com prefixo .tk- (injetados 1x). Icones que faltam: SVG inline aqui. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.views = VIBE.views || {};

  var ui = VIBE.ui, icons = VIBE.icons, est = VIBE.estado, env = VIBE.env, cfg = VIBE.config;
  var fs = env && env.fs;

  // ---------------------------------------------------------------- rotulos leigos
  var PILHA_ORDEM = ["ouro", "variacao", "duvida", "lixo"];
  var PILHA = {
    ouro:     { sim: "✦", lbl: "Ouro",        curto: "ouro",       cls: "ouro", rc: "o" },
    variacao: { sim: "◆", lbl: "Variações",  curto: "variação",  cls: "var",  rc: "v" },
    duvida:   { sim: "?",      lbl: "Dúvida",       curto: "dúvida",    cls: "duv",  rc: "d" },
    lixo:     { sim: "✕", lbl: "Descartados",  curto: "descartado", cls: "desc", rc: "x" }
  };
  var TEMA_LBL = {
    pessoas: "pessoas", comida_bebida: "comida & bebida",
    ambiente_decoracao: "ambiente & decoração", objeto_detalhe: "objeto & detalhe",
    natureza_paisagem: "natureza & paisagem", arquitetura_urbano: "arquitetura & urbano",
    palco_apresentacao: "palco & apresentação", veiculos: "veículos"
  };
  var TEMA_ORDEM = ["pessoas", "comida_bebida", "ambiente_decoracao", "objeto_detalhe",
    "natureza_paisagem", "arquitetura_urbano", "palco_apresentacao", "veiculos"];
  var GENTE_LBL = { "0": "sem gente", "1": "1 pessoa", "grupo": "grupo" };
  var GENTE_ORDEM = ["0", "1", "grupo"];
  var FRAMING_LBL = { close: "close", medio: "médio", aberto: "aberto", detalhe: "detalhe" };
  var FRAMING_ORDEM = ["close", "medio", "aberto", "detalhe"];
  var MOVTAG_LBL = { estatico: "estático", suave: "suave", intenso: "intenso", orbita: "órbita" };
  var MOVTAG_ORDEM = ["estatico", "suave", "intenso", "orbita"];
  var MOTION_LBL = { pan: "pan", tilt: "tilt", dolly: "dolly", travelling: "travelling", orbital: "orbital" };
  var MOTION_ORDEM = ["pan", "tilt", "dolly", "travelling", "orbital"];
  var SUBTIPO_LBL = { drone: "drone" };
  var SUBTIPO_ORDEM = ["drone"];
  var TEC_LBL = { hero: "take-estrela", cobertura: "cobertura", motivado: "câmera com intenção", borrado: "borrado" };
  var TEC_ORDEM = ["hero", "cobertura", "motivado", "borrado"];
  var MOTIVO_LBL = { static: "parado demais", blur: "borrado", curto: "curto demais", orcamento: "fora do corte", "sem-dados": "sem dados" };
  var MOTIVO_ORDEM = ["static", "blur", "curto", "orcamento", "sem-dados"];

  // Arquivo com NOME de drone é drone (decisão do editor 05/08/2026): DJI_* etc.
  // como PREFIXO do nome. A pasta continua valendo, mas o caso real que motivou
  // isto foi K:/CLIENTE/"drone aereo" — pasta composta não casa por igualdade e 70
  // takes DJI ficavam fora do filtro. "dji" no meio do nome (ADJINHO) não conta.
  var RE_ARQUIVO_DRONE = /^(dji|mavic|phantom|inspire|avata)[ _-]/i;
  function detectarSubtipo(t) {
    t = t || {};
    var explicito = String(t.subtipo || t.captacao || "").toLowerCase();
    if (explicito === "drone" || explicito === "aereo" || explicito === "aéreo" ||
        explicito === "aerea" || explicito === "aérea") { return "drone"; }
    var caminhos = [t.origAbs, t.orig, t.videoRaw], nomes = {
      drone: 1, drones: 1, aereo: 1, "aéreo": 1, aerea: 1, "aérea": 1,
      aereos: 1, "aéreos": 1, aereas: 1, "aéreas": 1
    };
    if (RE_ARQUIVO_DRONE.test(String(t.src || ""))) { return "drone"; }
    for (var i = 0; i < caminhos.length; i++) {
      var partes = String(caminhos[i] || "").replace(/\\/g, "/").toLowerCase().split("/");
      if (partes.length && RE_ARQUIVO_DRONE.test(partes[partes.length - 1])) { return "drone"; }
      for (var j = 0; j < partes.length - 1; j++) {
        if (nomes[partes[j]]) { return "drone"; }
      }
    }
    return null;
  }
  VIBE.takesSubtipos = { detectar: detectarSubtipo };

  // eixos de filtro (id, rotulo do grupo, familia da cor, extrator de valores do take, ordem/label)
  var EIXOS = [
    { id: "pilha",  lbl: "Pilha",         fam: "lar", vals: function (t) { return [t.pilha]; },
      ordem: PILHA_ORDEM, rot: function (v) { return (PILHA[v] ? PILHA[v].sim + " " + PILHA[v].lbl : v); } },
    { id: "origem", lbl: "Origem", fam: "tea", vals: function (t) { return [t.origem]; },
      ordem: ["movimento", "fala"], rot: function (v) { return v === "movimento" ? "Imagem" : (v === "fala" ? "Fala" : v); } },
    { id: "tema",   lbl: "Tema",          fam: "vio", vals: function (t) { return [t.tema]; },
      ordem: TEMA_ORDEM, rot: function (v) { return TEMA_LBL[v] || v; } },
    { id: "gente",  lbl: "Gente",         fam: "vio", vals: function (t) { return t.gente == null ? [] : [String(t.gente)]; },
      ordem: GENTE_ORDEM, rot: function (v) { return GENTE_LBL[v] || v; } },
    { id: "framing", lbl: "Enquadramento", fam: "vio", vals: function (t) { return [t.framing]; },
      ordem: FRAMING_ORDEM, rot: function (v) { return FRAMING_LBL[v] || v; } },
    { id: "movtag", lbl: "Intensidade",     fam: "vio", vals: function (t) { return t.mov_tags || []; },
      ordem: MOVTAG_ORDEM, rot: function (v) { return MOVTAG_LBL[v] || v; } },
    { id: "motiontype", lbl: "Direção da câmera", fam: "vio", vals: function (t) { return [t.motion_type]; },
      ordem: MOTION_ORDEM, rot: function (v) { return MOTION_LBL[v] || v; } },
    { id: "local",  lbl: "Cenário",       fam: "vio", vals: function (t) { return [t.local]; },
      ordem: null, rot: function (v) { return v; } },
    { id: "subtipo", lbl: "Tipo de imagem", fam: "vio", vals: function (t) { return [detectarSubtipo(t)]; },
      ordem: SUBTIPO_ORDEM, rot: function (v) { return SUBTIPO_LBL[v] || v; } },
    { id: "tecnica", lbl: "Técnica",      fam: "vio", vals: function (t) { return t._tec || []; },
      ordem: TEC_ORDEM, rot: function (v) { return TEC_LBL[v] || v; } },
    { id: "motivo", lbl: "Motivo do descarte", fam: "vio", vals: function (t) { return [t.motivo]; },
      ordem: MOTIVO_ORDEM, rot: function (v) { return MOTIVO_LBL[v] || v; } },
    { id: "assunto", lbl: "Assunto", fam: "tea", vals: function (t) { return t.assuntos || []; },
      ordem: null, rot: function (v) { return (V._assuntoRotulos || {})[v] || v; } }
  ];

  // ---------------------------------------------------------------- estilos .tk-
  function injetarCSS() {
    if (document.getElementById("tk-css")) { return; }
    var s = document.createElement("style"); s.id = "tk-css";
    s.textContent = [
      ".tk-root{padding-bottom:6px;}",
      ".tk-srch{display:flex;align-items:center;gap:7px;margin-bottom:10px;padding:6px 10px;background:var(--bg2);border:1px solid var(--linha2);border-radius:7px;}",
      ".tk-srch .ic{color:var(--mut2);flex:none;} .tk-srch input{flex:1;background:transparent;border:none;outline:none;color:var(--txt);font:inherit;font-size:11.5px;} .tk-srch input::placeholder{color:var(--mut);}",
      ".tool-head.tk-head-takes{flex-wrap:wrap;}",
      ".tk-ancora-fluxo{position:sticky;top:0;z-index:12;display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:2px 0 10px;padding:9px 10px;border:1px solid rgba(0,229,176,.45);border-radius:8px;background:rgba(11,29,27,.97);box-shadow:0 4px 12px rgba(0,0,0,.32);}",
      ".tk-ancora-fluxo b{color:var(--cor-tea2);font-size:11px;}",
      ".tk-ancora-fluxo select{flex:1;min-width:150px;padding:5px 7px;border:1px solid var(--linha2);border-radius:6px;background:var(--bg2);color:var(--txt);font:inherit;font-size:10.5px;}",
      ".tk-ancora-status{flex-basis:100%;color:var(--mut2);font-size:9.5px;}",
      ".tk-ancora-fluxo .btn-mini{min-height:28px;}",
      ".tk-zoom{order:3;flex:1 0 100%;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px;margin-top:1px;color:var(--mut2);font-size:9.5px;}",
      ".tk-zoom input{width:100%;margin:0;accent-color:var(--cor-tea2);cursor:pointer;}",
      ".tk-zoom-val{min-width:34px;text-align:right;color:var(--cor-tea2);font:700 9.5px var(--mono);}",
      ".tk-count{background:rgba(0,229,176,.06);border:1px dashed rgba(0,229,176,.35);border-radius:8px;padding:8px 10px;text-align:center;color:var(--cor-tea2);font-size:11px;margin-bottom:12px;}",
      ".tk-count .n{font-family:var(--mono);font-weight:700;font-size:15px;color:var(--cor-tea2);} .tk-count small{display:block;color:var(--mut);font-size:9px;margin-top:2px;}",
      ".tk-sort{display:flex;gap:4px;align-items:center;margin-bottom:12px;} .tk-sort .tk-lbl{color:var(--mut);font-size:9px;text-transform:uppercase;letter-spacing:.5px;margin-right:2px;}",
      ".tk-sortc{cursor:pointer;font:inherit;font-size:9.5px;padding:3px 8px;border-radius:11px;background:var(--bg-soft);color:#999;border:1px solid var(--linha2);}",
      ".tk-sortc.on{color:var(--cor-tea2);background:rgba(0,229,176,.12);border-color:rgba(0,229,176,.5);}",
      ".tk-clear{margin-left:auto;font-size:9.5px;}",   /* affordance vem do .btn-mini (item 15) */
      ".tk-mais-toggle{margin:2px 0 8px;}",
      ".tk-mais-filtros{margin-bottom:4px;}",
      ".tk-mais-acoes{margin-top:12px;} .tk-mais-acoes summary{cursor:pointer;font-size:10.5px;color:var(--mut2);",
      "  text-transform:uppercase;letter-spacing:.5px;padding:4px 0;}",
      ".tk-mais-acoes summary:hover{color:var(--txt);}",
      ".tk-mais-acoes .tk-fbtn{margin-top:8px;}",
      ".tk-gestos{font-size:9.5px;color:var(--mut);margin:0 0 6px;}",
      /* biblioteca de acervos: as mesmas regras do Ajustes, replicadas porque o
         CSS de lá só é injetado quando aquela aba abre — e o atalho daqui tem
         que ficar apresentável mesmo em projeto que nunca passou por Ajustes. */
      ".tk-bib-btn{margin-left:auto;flex:none;}",
      ".ajt-bib{display:flex;flex-direction:column;gap:2px;max-height:190px;overflow-y:auto;",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);padding:6px 8px;background:var(--bg2)}",
      ".bib-item{display:flex;align-items:flex-start;gap:7px;padding:3px 3px;border-radius:4px;",
      "  font-size:11.5px;color:var(--txt);cursor:pointer}",
      ".bib-item:hover{background:rgba(255,255,255,.045)}",
      ".bib-item input{margin:2px 0 0;flex:none;accent-color:var(--cor-tea2)}",
      ".bib-txt{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}",
      ".bib-nome{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".bib-sub{color:var(--mut);font-size:10px}",
      ".bib-n{color:var(--mut2);font-size:10.5px;margin-left:auto;font-family:var(--mono);flex:none}",
      ".tk-bib-opcoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;}",
      ".tk-bib-fuga{align-self:flex-start;background:var(--bg-soft);border:1px solid var(--linha2);",
      "  border-radius:5px;padding:5px 8px;color:var(--cor-tea2);font:inherit;font-size:10px;cursor:pointer;}",
      ".tk-bib-fuga:hover{border-color:rgba(0,229,176,.5);background:rgba(0,229,176,.08);}",
      ".tk-bib-inp{width:100%;padding:7px 9px;background:var(--bg2);color:var(--txt);",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);font:inherit;font-size:12px}",
      ".tk-bib-inp:focus{outline:none;border-color:var(--cor-tea)}",
      ".tk-ev-bib{flex:none;margin-left:4px;padding:0 5px;font-size:10.5px;line-height:15px;border:1px solid var(--linha2);border-radius:4px;background:transparent;color:var(--mut2);cursor:pointer;}",
      ".tk-ev-bib:hover{border-color:rgba(0,229,176,.5);color:var(--cor-tea2);}",
      ".tk-ev-bib.on{color:var(--cor-tea2);border-color:rgba(0,229,176,.4);background:rgba(0,229,176,.08);cursor:default;}",
      ".tk-bib-dica{margin-top:8px;color:var(--mut2);font-size:11px;}",
      ".tk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--tk-card-min,160px)),1fr));gap:8px;}",
      ".tk-card{position:relative;background:var(--bg2);border:1px solid var(--linha2);border-radius:8px;overflow:hidden;transition:border-color .12s,box-shadow .12s;}",
      ".tk-card:hover{border-color:rgba(0,229,176,.35);box-shadow:0 0 12px rgba(0,229,176,.1);}",
      ".tk-card.tk-usado{border-color:rgba(255,84,84,.75);box-shadow:0 0 0 1px rgba(255,84,84,.3);}",
      ".tk-usado-selo{position:absolute;top:6px;left:6px;z-index:3;background:rgba(255,84,84,.88);color:#fff;font-size:10px;font-weight:700;padding:1px 6px;border-radius:4px;pointer-events:none;max-width:calc(100% - 12px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".tk-usados-grupo{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;}",
      ".tk-usados-grupo .btn-mini.ativo{color:var(--cor-tea2);background:rgba(0,229,176,.12);border-color:rgba(0,229,176,.5);}",
      // famílias de cena: mesma gramática visual do grupo "Uso" — é um modo, não uma tela
      ".tk-cenas-grupo{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;}",
      ".tk-cenas-grupo .btn-mini.ativo{color:var(--cor-tea2);background:rgba(0,229,176,.12);border-color:rgba(0,229,176,.5);}",
      ".tk-card.tk-offline{border-color:rgba(255,170,60,.7);box-shadow:0 0 0 1px rgba(255,170,60,.25);}",
      ".tk-offline-selo{position:absolute;top:22px;left:6px;z-index:3;background:rgba(255,170,60,.92);color:#141414;font-size:10px;font-weight:700;padding:1px 6px;border-radius:4px;pointer-events:none;max-width:calc(100% - 12px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".tk-proxy-off-selo{background:rgba(255,170,60,.65);}",
      ".tk-card.tk-proxy-off{border-color:rgba(255,170,60,.45);}",
      ".tk-off-faixa{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 8px;padding:8px 10px;border-radius:8px;background:rgba(255,170,60,.08);border:1px solid rgba(255,170,60,.45);}",
      ".tk-off-ic{flex:none;color:#ffb43c;}",
      ".tk-off-txt{font-size:11px;color:var(--txt);font-weight:600;}",
      ".tk-off-acao{margin-left:auto;color:#ffcf80;border-color:rgba(255,170,60,.5);}",
      ".tk-off-motivo{flex-basis:100%;color:var(--mut2);font-size:9.5px;font-family:var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".tk-off-caminho{margin:6px 0;padding:6px 8px;border-radius:6px;background:var(--bg2);color:var(--mut2);font-family:var(--mono);font-size:10px;word-break:break-all;}",
      ".tk-card.tk-selecionado{border-color:var(--cor-tea2);box-shadow:0 0 0 1px rgba(0,229,176,.25),0 0 12px rgba(0,229,176,.12);}",
      ".tk-strip{position:relative;height:var(--tk-thumb-h,90px);cursor:crosshair;overflow:hidden;background:#0c0c0f;}",
      // wp11: take gravado EM PÉ — o card fica em pé (duas linhas da grade, mesma
      // largura de coluna) e o filme aparece inteiro; o slider de miniaturas segue
      // mandando na altura (a faixa em pé = duas faixas deitadas + a linha de texto).
      ".tk-card.tk-vert{grid-row:span 2;display:flex;flex-direction:column;}",
      ".tk-card.tk-vert .tk-strip{flex:1 1 auto;height:auto;min-height:calc(var(--tk-thumb-h,90px) * 2 + 29px);}",
      ".tk-card.tk-vert .tk-meta{flex:none;}",
      ".tk-strip.tk-vert .tk-video{object-fit:contain;}",
      ".tk-preview-strip.tk-vert{height:260px;}",
      ".tk-film{position:absolute;background-repeat:no-repeat;background-position:0 0;}",
      ".tk-ph{position:absolute;top:0;bottom:0;width:2px;background:var(--cor-lar);box-shadow:0 0 8px rgba(255,122,60,.9);left:0;pointer-events:none;}",
      ".tk-tc{position:absolute;right:30px;top:4px;background:rgba(0,0,0,.72);color:var(--cor-lar2);font-family:var(--mono);font-size:9px;padding:1px 5px;border-radius:3px;pointer-events:none;}",
      ".tk-sel{position:absolute;right:5px;top:4px;z-index:3;width:20px;height:20px;padding:0;display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:50%;font:700 11px var(--mono);color:#ddd;background:rgba(0,0,0,.68);border:1px solid var(--linha2);}",
      ".tk-sel.on{color:#071612;background:var(--cor-tea2);border-color:var(--cor-tea2);}",
      ".tk-ancora{position:absolute;left:5px;bottom:5px;z-index:4;min-height:24px;padding:3px 7px;border:1px solid rgba(0,229,176,.65);border-radius:5px;background:rgba(0,0,0,.78);color:var(--cor-tea2);font:700 8.5px var(--mono);cursor:pointer;}",
      ".tk-ancora:hover,.tk-ancora.on{background:var(--cor-tea2);color:#071612;}",
      ".tk-badge{position:absolute;left:5px;top:5px;font-size:8.5px;padding:1px 6px;border-radius:8px;font-weight:700;pointer-events:none;letter-spacing:.02em;}",
      ".tk-b-ouro{background:rgba(255,180,60,.92);color:#141414;} .tk-b-var{background:rgba(124,58,237,.9);color:#fff;} .tk-b-duv{background:rgba(60,130,255,.88);color:#fff;} .tk-b-desc{background:rgba(132,132,140,.85);color:#16161a;}",
      ".tk-ver{position:absolute;right:5px;bottom:5px;z-index:3;opacity:0;width:22px;height:20px;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;background:rgba(0,0,0,.6);border:1px solid rgba(0,229,176,.4);border-radius:5px;color:var(--cor-tea2);transition:opacity .12s;}",
      ".tk-card:hover .tk-ver{opacity:1;} .tk-ver:hover{background:rgba(0,229,176,.2);}",
      ".tk-troca{position:absolute;right:31px;bottom:5px;z-index:3;opacity:0;width:22px;height:20px;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;background:rgba(0,0,0,.6);border:1px solid rgba(60,130,255,.5);border-radius:5px;color:#7aaaff;transition:opacity .12s;}",
      ".tk-card:hover .tk-troca{opacity:1;} .tk-troca:hover{background:rgba(60,130,255,.2);}",
      ".tk-reclass{position:absolute;left:0;right:0;bottom:0;z-index:2;display:none;gap:3px;padding:4px;justify-content:center;background:linear-gradient(transparent,rgba(0,0,0,.82));}",
      ".tk-card:hover .tk-reclass{display:flex;}",
      ".tk-rc{width:22px;height:17px;border-radius:4px;font-size:10px;line-height:15px;text-align:center;cursor:pointer;border:1px solid transparent;background:rgba(255,255,255,.06);color:#ccc;font:inherit;padding:0;}",
      ".tk-rc-o{background:rgba(255,180,60,.22);color:#ffcf80;border-color:rgba(255,180,60,.45);} .tk-rc-v{background:rgba(124,58,237,.22);color:#a78bfa;border-color:rgba(124,58,237,.45);}",
      ".tk-rc-d{background:rgba(60,130,255,.22);color:#7aaaff;border-color:rgba(60,130,255,.45);} .tk-rc-x{background:rgba(255,255,255,.08);color:#999;border-color:#3a3a3e;}",
      ".tk-rc.on{outline:2px solid currentColor;outline-offset:-1px;}",
      ".tk-meta{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 7px;color:var(--mut);font-size:8.5px;}",
      ".tk-meta .tk-num{font-family:var(--mono);color:var(--cor-lar2);flex:none;} .tk-src{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".tk-fala{color:var(--cor-tea2);border:1px solid rgba(0,229,176,.4);border-radius:6px;padding:0 4px;font-size:7.5px;flex:none;}",
      ".tk-subtipo{color:var(--cor-blu2);border:1px solid rgba(69,160,255,.4);border-radius:6px;padding:0 4px;font-size:7.5px;flex:none;}",
      ".tk-eventos{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 8px;padding:7px 9px;border-radius:8px;background:var(--bg-soft);border:1px solid var(--linha2);}",
      ".tk-eventos .tk-lbl{font-size:9px;text-transform:uppercase;letter-spacing:.5px;color:var(--mut);flex:none;}",
      ".tk-eventos-lista{display:flex;gap:6px;flex-wrap:wrap;}",
      ".tk-eventos-apoio{flex-basis:100%;color:var(--mut);font-size:9.5px;line-height:1.3;}",
      ".tk-ev{display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-size:10.5px;color:var(--mut2);padding:3px 8px;border-radius:14px;border:1px solid var(--linha2);background:var(--bg);}",
      ".tk-ev.on{color:var(--cor-tea2);border-color:rgba(0,229,176,.45);background:rgba(0,229,176,.08);}",
      ".tk-ev input{margin:0;accent-color:var(--cor-tea2);cursor:pointer;}",
      ".tk-ev-aviso{color:var(--cor-lar2);font-size:8.5px;}",
      ".tk-ev-retirar{margin-left:2px;border:0;background:transparent;color:var(--mut);cursor:pointer;font-size:12px;line-height:1;padding:0 2px;border-radius:8px;}",
      ".tk-ev-retirar:hover{color:var(--erro,#ff6b6b);background:rgba(255,107,107,.12);}",
      ".tk-procedencia{color:var(--mut);font-size:8px;white-space:nowrap;}",
      ".tk-procedencia.externo{color:var(--cor-gld2);}",
      // o cabeçalho do acervo é o interruptor de minimizar: cursor de clique,
      // seta de estado e realce no hover/foco (o editor precisa VER que clica)
      ".tk-evento-head{grid-column:1 / -1;display:flex;align-items:baseline;gap:8px;margin:6px 2px 2px;padding:2px 4px 4px;border-bottom:1px solid var(--linha2);cursor:pointer;border-radius:6px 6px 0 0;user-select:none;}",
      ".tk-evento-head:hover{background:var(--bg-soft);}",
      ".tk-evento-head:focus-visible{outline:1px solid var(--cor-tea2);outline-offset:1px;}",
      ".tk-evento-head b{color:var(--cor-tea2);font-size:11px;} .tk-evento-head .tk-evento-n{color:var(--mut);font-size:9px;margin-left:auto;}",
      ".tk-evento-seta{color:var(--mut);font-size:9px;flex:none;width:9px;}",
      ".tk-evento-head.fechada{border-bottom-style:dashed;}",
      ".tk-evento-head.fechada b{color:var(--mut2);}",
      ".tk-procedencia.misto{color:var(--cor-tea2);}",
      ".tk-acervos-grupo{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;}",
      // 3º estado do chip de filtro: OCULTAR (riscado, borda de alerta)
      ".tk-root .chip.exclui{color:var(--cor-lar2);border-color:var(--cor-lar);border-style:dashed;text-decoration:line-through;background:rgba(255,122,60,.08);}",
      ".tk-root .chip.exclui .chip-n{text-decoration:none;}",
      ".tk-acervos-grupo .btn-mini.ativo{color:var(--cor-tea2);background:rgba(0,229,176,.12);border-color:rgba(0,229,176,.5);}",
      ".tk-evento-vazio{grid-column:1 / -1;padding:9px 10px;border:1px dashed var(--linha2);border-radius:7px;color:var(--mut2);font-size:10.5px;}",
      // cabeçalho de família fica ABAIXO do de evento na hierarquia: mesma faixa
      // de largura, sem linha de base, cor de apoio — o evento continua mandando
      ".tk-familia-head{grid-column:1 / -1;display:flex;align-items:baseline;gap:7px;margin:5px 2px 0;}",
      ".tk-familia-head b{color:var(--mut2);font-size:10px;font-weight:600;} .tk-familia-head .tk-familia-n{color:var(--mut);font-size:9px;}",
      ".tk-evento-badge{color:var(--cor-tea2);border:1px solid rgba(0,229,176,.3);border-radius:6px;padding:0 4px;font-size:7.5px;flex:none;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".tk-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000;z-index:4;}",
      ".tk-x{position:absolute;right:4px;top:4px;z-index:6;width:20px;height:20px;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;background:rgba(0,0,0,.6);border:1px solid var(--linha2);border-radius:5px;color:#ddd;}",
      ".tk-fallback{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;background:var(--bg-float,#0a0a0e);color:var(--mut2);font-size:9.5px;text-align:center;padding:8px;}",
      ".tk-fallback button{cursor:pointer;font:inherit;font-size:9.5px;padding:5px 10px;border-radius:6px;background:rgba(0,229,176,.12);border:1px solid rgba(0,229,176,.4);color:var(--cor-tea2);}",
      ".tk-sprite-probe{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;}",
      ".tk-sprite-fallback{display:none;} .tk-strip.tk-sem-previa .tk-sprite-fallback{display:flex;}",
      ".tk-strip.tk-sem-previa .tk-film,.tk-strip.tk-sem-previa .tk-ph,.tk-strip.tk-sem-previa .tk-tc{display:none;}",
      ".tk-preview{margin:6px 0 8px;}",
      ".tk-preview-strip{height:150px;cursor:ew-resize;border:1px solid var(--linha2);border-radius:7px;}",
      ".tk-preview-play{width:100%;margin-top:5px;color:var(--cor-tea2);border-color:rgba(0,229,176,.35);}",
      ".tk-foot{position:sticky;bottom:0;display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:6px;margin-top:14px;padding:10px 0 2px;background:linear-gradient(180deg,transparent,var(--bg) 45%);}",
      ".tk-fbtn{flex:1;text-align:center;padding:10px;border-radius:7px;font-size:11px;font-weight:600;background:var(--bg-soft);border:1px solid var(--linha2);color:var(--mut2);cursor:pointer;font-family:inherit;}",
      ".tk-foot .tk-fbtn{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".tk-fbtn-desmarcar{padding-left:5px;padding-right:5px;font-size:10px;}",
      "@media(max-width:480px){.tk-foot .tk-fbtn-somar{font-size:0;}.tk-foot .tk-fbtn-somar::after{content:attr(data-curto);font-size:11px;}}",
      "@media(max-width:420px){.tk-foot{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);}.tk-foot .tk-fbtn{padding-left:6px;padding-right:6px;}}",
      "@media(max-width:340px){.tk-foot .tk-fbtn:first-child,.tk-foot .tk-fbtn:last-child{grid-column:1 / -1;}}",
      ".tk-fbtn:hover{color:var(--txt);} .tk-fbtn.hot{background:rgba(255,122,60,.1);border-color:rgba(255,122,60,.45);color:var(--cor-lar2);} .tk-fbtn[disabled]{opacity:.5;cursor:default;}",
      ".tk-empty{margin-top:10px;padding:16px;border-radius:10px;background:var(--bg-soft);border:1px dashed var(--linha2);color:var(--mut2);font-size:11.5px;line-height:1.55;text-align:center;}",
      ".tk-empty .tk-erro-resumo{display:block;margin-top:5px;color:var(--mut);font-size:9.5px;}",
      ".tk-grid .tk-empty{grid-column:1 / -1;}",
      ".tk-empty-limpar{margin-top:9px;cursor:pointer;font:inherit;font-size:10.5px;padding:6px 12px;border-radius:7px;color:var(--cor-tea2);background:rgba(0,229,176,.1);border:1px solid rgba(0,229,176,.4);}",
      ".tk-retry,.tk-more{cursor:pointer;font:inherit;color:var(--cor-tea2);background:rgba(0,229,176,.1);border:1px solid rgba(0,229,176,.4);border-radius:7px;padding:6px 10px;}",
      ".tk-retry{margin-top:10px;} .tk-more{grid-column:1 / -1;justify-self:center;}",
      ".tk-loading{padding:24px;text-align:center;color:var(--mut2);font-size:11px;}",
      ".tk-sentinel{height:1px;grid-column:1 / -1;}"
    ].join("\n");
    document.head.appendChild(s);
  }

  // ---------------------------------------------------------------- util
  function h(t, c, html) { return ui.h(t, c, html); }
  // igual ao h(), mas por textContent — pra dado CONTROLADO PELO USUÁRIO (nome de
  // evento/acervo), que não pode ir por innerHTML (XSS no CEP com Node ligado).
  function txt(t, c, s) {
    var e = document.createElement(t);
    if (c) { e.className = c; }
    e.textContent = (s == null ? "" : String(s));
    return e;
  }
  function baseName(p) {
    p = String(p || ""); var a = p.replace(/\\/g, "/").split("/");
    return a[a.length - 1].replace(/\.[^.]+$/, "");
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function fmtTC(s) {
    if (!(s > 0)) { s = 0; }
    var m = Math.floor(s / 60), sec = s - m * 60, ss = Math.floor(sec), d = Math.floor((sec - ss) * 10);
    return m + ":" + (ss < 10 ? "0" : "") + ss + "." + d;
  }
  function fmtDur(s) { return (s > 0 ? s : 0).toFixed(1).replace(".", ",") + "s"; }
  function fmtScore(v) { return (v == null || isNaN(v)) ? "—" : Number(v).toFixed(1); }
  function fileUrl(p) {
    if (!p) { return null; }
    p = String(p).replace(/\\/g, "/");
    if (!/^[a-zA-Z]:/.test(p) && p.charAt(0) !== "/") { return null; }
    return "file:///" + encodeURI(p).replace(/#/g, "%23").replace(/\?/g, "%3F");
  }
  function ponteOk() {
    try { return !!(VIBE.ponte && VIBE.ponte.disponivel && VIBE.ponte.disponivel()); }
    catch (e) { return false; }
  }
  // chamada JSX via ponte -> resolve string sem prefixo OK; rejeita em ERRO/sem ponte
  function jsx(fn, args) {
    if (!ponteOk() || !VIBE.ponte.evalJsx) { return Promise.reject(new Error("sem Premiere")); }
    return VIBE.ponte.evalJsx(fn, args || []).then(function (r) {
      var s = String(r == null ? "" : r);
      if (s.indexOf("OK_ACHADO") === 0 || s.indexOf("OK_NAO_ACHADO") === 0 || s.indexOf("OK_AVISO") === 0) { return s; }
      if (s.indexOf("OK") === 0) { return s.slice(2).replace(/^\s+/, ""); }
      throw new Error(s.replace(/^ERRO\s*/, "") || "erro no Premiere");
    });
  }
  function py(script, args, onProg) {
    if (!ponteOk() || !VIBE.ponte.rodarPython) { return Promise.reject(new Error("sem ponte")); }
    return VIBE.ponte.rodarPython(script, args, onProg);
  }
  // fila de escritas do brain/ (reclassificar/reorganizar mexem no MESMO manifest +
  // memoria) — serializa pra cliques rapidos nao se atropelarem/clobberarem.
  var fila = Promise.resolve();
  function enfileirar(fn) {
    var p = fila.then(fn, fn);
    fila = p["catch"](function () {});
    return p;
  }
  // base do manifesto de movimento ATIVO (acervo nomeado ou DECUPADO_OURO legado).
  // Nome fixo aqui seria DESTRUTIVO: o XML de reclassificação de um acervo
  // sobrescreveria o de outro, e o "ver na timeline" abriria a sequência errada.
  // GÊMEA de baseDecupagem() em fluxo.js — as duas têm que evoluir JUNTAS.
  // A consolidação em VIBE.ponte.baseAtivo(tipo) está na fila; não unificar no
  // meio da leva de acervos (mais tasks encostando nestes dois arquivos).
  function baseMovimento() {
    try {
      var mov = ((VIBE.ponte.lerMemoria() || {}).decupagens || {}).movimento;
      if (mov) { return String(mov).replace(/\\/g, "/").split("/").pop().replace(/_manifest\.json$/i, ""); }
    } catch (e) {}
    return "DECUPADO_OURO";
  }
  function lerJson(p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } }
  function existe(p) { try { return fs.existsSync(p); } catch (e) { return false; } }
  // erro leigo: tira prefixo ERRO, nomes de script .py e códigos W3-W5; encurta
  function errMsg(e) {
    var m = String((e && e.message) || e || "erro");
    m = m.replace(/^ERR(O|OR):?\s*/i, "").replace(/\(?[a-z_]+\.py[^)]*\)?/gi, "").replace(/W[3-5]/g, "").trim();
    if (m.length > 90) { m = m.slice(0, 88) + "…"; }
    return m || "erro";
  }

  function erroCarga(tipo, resumo) {
    var e = new Error(resumo || "erro ao carregar a decupagem");
    e.tipoCarga = tipo;
    e.resumoCarga = resumo || "erro ao carregar a decupagem";
    return e;
  }

  function lerJsonCarga(path, rotulo, ausenteTipo) {
    var texto;
    if (!fs || !fs.readFileSync) { throw erroCarga("leitura", "o acesso aos arquivos do projeto não está disponível"); }
    try {
      texto = fs.readFileSync(path, "utf8");
    } catch (e) {
      if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) {
        throw erroCarga(ausenteTipo || "incompleta", rotulo + " não foi encontrado");
      }
      throw erroCarga("leitura", rotulo + ": " + errMsg(e));
    }
    try { return JSON.parse(texto); }
    catch (e2) { throw erroCarga("incompleta", rotulo + ": arquivo inválido (" + errMsg(e2) + ")"); }
  }

  // ---------------------------------------------------------------- estado da view
  var V; // reinicia a cada abertura da aba
  var geracao = 0;
  var tokenLeituraProjeto = 0;

  function desmontarTakes(view) {
    if (!view || V !== view) { return; }
    V = null; geracao++;
    if (view._dispose) { try { view._dispose(); } catch (e) {} }
  }

  try {
    if (est && est.assinarProjeto) {
      est.assinarProjeto(function () { tokenLeituraProjeto++; });
    }
  } catch (eProjeto) {}

  function aberturaAtual(g, view) { return geracao === g && V === view; }
  function projetoAindaAtual(view) {
    var atual = VIBE.ponte.projetoAtual ? VIBE.ponte.projetoAtual() : null;
    var idAtual = atual && (atual.id || atual.path) || "";
    return !view._projetoIdLido || !idAtual || idAtual === view._projetoIdLido;
  }

  function copiarRefUI(ref) {
    if (!ref || typeof ref !== "object") { return null; }
    return { v: 2, eventoId: String(ref.eventoId || ""), orig: String(ref.orig || ""),
      inFrame: Math.round(Number(ref.inFrame) || 0), src: String(ref.src || "") };
  }

  function normalizarZoomMiniaturas(valor) {
    var zoom = Math.round(Number(valor) || 160);
    return Math.max(120, Math.min(320, zoom));
  }

  function normalizarSnapshotTakes(salvo) {
    salvo = salvo && typeof salvo === "object" ? salvo : {};
    var filtros = {}, origem = salvo.filtros || {};
    EIXOS.forEach(function (ax) {
      if (origem[ax.id] instanceof Array) { filtros[ax.id] = origem[ax.id].slice(); }
    });
    // 03/09: terceiro estado do chip — OCULTAR quem tem aquele valor
    var excluir = {}, origemEx = salvo.excluir || {};
    EIXOS.forEach(function (ax) {
      if (Array.isArray(origemEx[ax.id]) && origemEx[ax.id].length) { excluir[ax.id] = origemEx[ax.id].slice(); }
    });
    var selecionados = [];
    (Array.isArray(salvo.selecionados) ? salvo.selecionados : []).forEach(function (ref) {
      var copia = copiarRefUI(ref);
      if (copia) { selecionados.push(copia); }
    });
    var eventosDefinidos = Array.isArray(salvo.eventos);
    var eventosConfirmados = typeof salvo.eventosConfirmados === "boolean"
      ? salvo.eventosConfirmados
      : (eventosDefinidos && salvo.eventos.length > 0);
    return {
      filtros: filtros,
      excluir: excluir,
      busca: typeof salvo.busca === "string" ? salvo.busca : "",
      ordem: salvo.ordem === "dur" || salvo.ordem === "ordem" ? salvo.ordem : "score",
      scroll: typeof salvo.scroll === "number" && salvo.scroll > 0 ? salvo.scroll : 0,
      zoom: normalizarZoomMiniaturas(salvo.zoom),
      selecionados: selecionados,
      eventos: eventosDefinidos ? salvo.eventos.map(function (nome) { return String(nome); }) : [],
      eventosDefinidos: eventosDefinidos,
      eventosConfirmados: eventosConfirmados,
      // "Mais filtros" (item 8): recolhido por padrão, estado persistido
      maisAberto: !!salvo.maisAberto,
      // filtro "usados na sequência ativa" (tri-estado): todos · nao · sim
      usados: (salvo.usados === "sim" || salvo.usados === "nao") ? salvo.usados : "todos",
      // escopo do filtro de uso: "seq" (só a ativa) · "projeto" (todas as sequências)
      usadosEscopo: (salvo.usadosEscopo === "projeto") ? "projeto" : "seq",
      usadosVisiveis: salvo.usadosVisiveis !== false,
      // modo de visualização "famílias de cena": OPCIONAL e desligado por padrão.
      // Quem nunca ligou abre a aba exatamente como abre hoje.
      familias: salvo.familias === true,
      // vista dos acervos (02/09): "misturado" mostra todos os acervos como um
      // só; "secoesFechadas" guarda quais acervos o editor minimizou. Os dois
      // nascem desligados/vazios — quem nunca tocou abre a aba como hoje.
      misturado: salvo.misturado === true,
      secoesFechadas: VIBE.takesVistaAcervos
        ? VIBE.takesVistaAcervos.normalizarFechadas(salvo.secoesFechadas) : []
    };
  }

  function lerSnapshot() {
    var salvo = {};
    try { salvo = (((est.dados() || {}).nav || {}).takes || {}); } catch (e) {}
    return normalizarSnapshotTakes(salvo);
  }

  function serializarSnapshotTakes(view) {
    var filtros = {};
    for (var k in view.filtros) {
      if (view.filtros.hasOwnProperty(k) && view.filtros[k] instanceof Array && view.filtros[k].length) {
        filtros[k] = view.filtros[k].slice();
      }
    }
    var excluir = {};
    for (var kx in (view.excluir || {})) {
      if (view.excluir.hasOwnProperty(kx) && Array.isArray(view.excluir[kx]) && view.excluir[kx].length) {
        excluir[kx] = view.excluir[kx].slice();
      }
    }
    var refs = [];
    (view.selecionadosRefs || []).forEach(function (ref) {
      var copia = copiarRefUI(ref);
      if (copia) { refs.push(copia); }
    });
    var out = {
      busca: view.busca || "", filtros: filtros, excluir: excluir, ordem: view.ordem || "score", scroll: view.scroll || 0,
      maisAberto: !!view.maisAberto, zoom: normalizarZoomMiniaturas(view.zoom), selecionados: refs,
      usados: (view.usadosFiltro === "sim" || view.usadosFiltro === "nao") ? view.usadosFiltro : "todos",
      usadosEscopo: (view.usadosEscopoFiltro === "projeto") ? "projeto" : "seq",
      usadosVisiveis: view.usadosVisiveis !== false,
      familias: view.familiasModo === true,
      misturado: view.misturarModo === true,
      secoesFechadas: VIBE.takesVistaAcervos
        ? VIBE.takesVistaAcervos.normalizarFechadas(view.secoesFechadas) : [],
      eventosConfirmados: !!view.eventosConfirmados
    };
    if (view.eventosDefinidos) { out.eventos = (view.marcadosNomes || []).slice(); }
    return out;
  }

  function salvarSnapshot(view) {
    // Guarda de dono: render antigo (aba re-montada) ou de outro projeto não
    // grava por cima do estado do render atual (regra de ouro 24/jul).
    if (view && view._geracao != null && !aberturaAtual(view._geracao, view)) { return; }
    if (view && view._estProjetoId != null && est.projetoAtual &&
        est.projetoAtual() !== view._estProjetoId) { return; }
    var snap = serializarSnapshotTakes(view);
    // Substituição atômica: eixo desativado = chave ausente; o patch/mesclar
    // ressuscitava o valor antigo (filtro fóssil 24/jul).
    if (est.substituirNavTakes) { est.substituirNavTakes(snap); return; }
    est.patch({ nav: { takes: snap } });
  }

  function chaveRefUI(ref) {
    ref = copiarRefUI(ref) || {};
    return String(ref.eventoId || "") + "|" + String(ref.orig || "").replace(/\\/g, "/").toLowerCase() +
      "|" + String(ref.inFrame || 0) + "|" + String(ref.src || "").toLowerCase();
  }

  function eventosExplicitos(alvo, nomes, aceitarMarcados) {
    var mapa = {}, out = [];
    (nomes || []).forEach(function (nome) { mapa[String(nome)] = 1; });
    ((alvo && alvo.todos) || []).forEach(function (d) {
      if (mapa[d.nome] || (aceitarMarcados && (nomes || []).length && d.marcado)) { out.push(d); }
    });
    return out;
  }

  VIBE.takesEstadoUI = { normalizar: normalizarSnapshotTakes, serializar: serializarSnapshotTakes,
    chaveRef: chaveRefUI, eventosExplicitos: eventosExplicitos, salvarSnapshot: salvarSnapshot };

  // ---------------------------------------------------------------- resolucao de dados (CEP)
  function resolverPasta(view) {
    // Fonte única: projetoInfo() resolve o id; pastaTrabalho() devolve
    // <base>/_decupar/<id> — a MESMA pasta que decupagem/migracao usam.
    // (custom do ⚙ ja e tratado, isolado por id, dentro de baseTrabalho.)
    var token = ++tokenLeituraProjeto;
    view._projetoToken = token;
    return VIBE.ponte.projetoInfo().then(function (info) {
      if (token !== tokenLeituraProjeto || !aberturaAtual(view._geracao, view)) { throw erroCarga("troca_projeto", "a troca de projeto deixou esta leitura antiga"); }
      var atual = VIBE.ponte.projetoAtual ? VIBE.ponte.projetoAtual() : info;
      if (info && atual && info.id && atual.id && info.id !== atual.id) {
        throw erroCarga("troca_projeto", "a troca de projeto deixou esta leitura antiga");
      }
      view._projetoIdLido = (info && (info.id || info.path)) || (atual && (atual.id || atual.path)) || "";
      return VIBE.ponte.pastaTrabalho();
    }, function (e) {
      if (token !== tokenLeituraProjeto || !aberturaAtual(view._geracao, view)) { throw erroCarga("troca_projeto", "a troca de projeto deixou esta leitura antiga"); }
      throw e;
    });
  }

  // resolve o manifest preferindo a CÓPIA co-localizada na pasta de trabalho
  // (subpasta por id = auto-contida). Só cai pro caminho gravado (que pode ser
  // um absoluto legado, ex.: apontando pro _decupar antigo) se não houver cópia
  // local. Assim a decupagem migrada/adotada não depende da pasta de origem.
  // pasta onde o manifesto REALMENTE está. Acervo da biblioteca mora fora da
  // pasta de trabalho, e é ali que os sprites dele vivem — resolver a miniatura
  // contra a pasta ativa deixava a grade inteira cinza.
  function pastaDoManifest(pasta, manifestPath) {
    if (!manifestPath) { return pasta; }
    var dir = String(manifestPath).replace(/\\/g, "/").replace(/\/[^\/]+$/, "");
    return dir || pasta;
  }

  // Procedência visível, sem inventar dados que projetos antigos não guardaram.
  // O nome próprio continua vindo do lote; o caminho completo fica no title.
  function procedenciaEvento(descritor, pasta) {
    descritor = descritor || {};
    var manifesto = String(descritor.manifesto || "");
    var local = false, biblioteca = false;
    try {
      local = !!(VIBE.ponte && VIBE.ponte.caminhoDentroDe &&
        VIBE.ponte.caminhoDentroDe(manifesto, pasta));
    } catch (eLocal) { local = false; }
    try {
      biblioteca = !!(VIBE.ponte && VIBE.ponte.acervoNaBiblioteca &&
        VIBE.ponte.acervoNaBiblioteca(manifesto));
    } catch (eBib) { biblioteca = false; }
    return {
      tipo: local ? "local" : "externo",
      rotulo: local ? "deste projeto" : (biblioteca ? "externo · biblioteca" : "externo"),
      detalhe: pastaDoManifest(pasta, manifesto)
    };
  }

  // O resolvedor monta o catálogo canônico. A escolha da aba vem do estado de UI
  // e é filtrada depois: o fallback no ativo nunca vira escolha do editor.
  function eventosMarcadosDe(mem, pasta) {
    return VIBE.ponte.eventosSelecionados(mem, pasta);
  }

  function chaveAssunto(eventoId, orig, inFrame) {
    return String(eventoId || "").replace(/\\/g, "/").toLowerCase() + "|" +
      String(orig || "").replace(/\\/g, "/").toLowerCase() + "|" + String(Math.round(Number(inFrame) || 0));
  }
  function rotulosAssunto(assuntos) {
    var vistos = {}, out = [], i, base, n;
    for (i = 0; i < (assuntos || []).length; i++) {
      base = String(assuntos[i].nome || "Assunto"); n = (vistos[base] || 0) + 1; vistos[base] = n;
      out.push({ uuid: assuntos[i].uuid || assuntos[i].assunto_uuid, rotulo: base + (n > 1 ? " (" + n + ")" : "") });
    }
    return out;
  }
  function juntarAssuntos(man, eventoId, fps) {
    var assuntos = (((man || {}).anotacoes || {}).assuntos_nomeados || {}), indice = {}, orfas = [], lista = [], uid, a, occ, i, k;
    for (uid in assuntos) {
      if (!assuntos.hasOwnProperty(uid) || !assuntos[uid] || !(assuntos[uid].ocorrencias instanceof Array)) { continue; }
      a = assuntos[uid]; lista.push({uuid:uid,nome:a.nome || "Assunto"});
      for (i = 0; i < a.ocorrencias.length; i++) {
        occ = a.ocorrencias[i];
        if (!occ || occ.decisao !== "aprovado") { continue; }
        k = chaveAssunto(occ.eventoIdOrigem || eventoId, occ.orig, occ.inFrame);
        if (!indice[k]) { indice[k] = []; }
        indice[k].push(uid);
      }
    }
    return { indice: indice, assuntos: lista, orfas: orfas, fps: fps };
  }

  // lê UM evento e devolve a fonte de movimento pronta pro unificar, ou uma fonte
  // com aviso (avisoCarga) se falhar — sem derrubar os demais eventos marcados.
  function carregarEvento(pasta, descritor) {
    var memPath = env.join(pasta, "vibe_projeto.json");
    var aviso = null;
    if (descritor.status === "ausente") { aviso = "não encontrei a decupagem deste evento"; }
    if (descritor.status === "ilegivel") { aviso = "não consegui ler a decupagem deste evento"; }
    return { evento: descritor.nome, eventoId: descritor.id,
      manifesto: descritor.manifesto, memPath: memPath, man: descritor.man,
      dir: pastaDoManifest(pasta, descritor.manifesto), avisoCarga: aviso,
      status: descritor.status, contagem: descritor.contagem, seqNome: descritor.seqNome,
      procedencia: descritor.procedencia || procedenciaEvento(descritor, pasta) };
  }

  function dimensoesDoTake(man, take) {
    var originais = (man && man.originais) || {};
    var resolucoes = (man && man.resolucoes) || {};
    var original = originais[take.src] || take.orig || take.src;
    var valor = resolucoes[original], chave;
    if (!valor) {
      var alvo = String(original || "").replace(/\\/g, "/").toLowerCase();
      for (chave in resolucoes) {
        if (resolucoes.hasOwnProperty(chave) && String(chave).replace(/\\/g, "/").toLowerCase() === alvo) {
          valor = resolucoes[chave];
          break;
        }
      }
    }
    var largura = Array.isArray(valor) ? Number(valor[0]) : Number(valor && (valor.largura || valor.width));
    var altura = Array.isArray(valor) ? Number(valor[1]) : Number(valor && (valor.altura || valor.height));
    if (!(largura > 0 && altura > 0)) { return null; }
    return { largura: largura, altura: altura, vertical: altura > largura };
  }

  // wp11 (26/08): a política de encaixe do filme na faixa depende da orientação.
  //   deitado  → «preencher»: cobre a faixa (o corte é pequeno e é o de sempre);
  //   em pé / quadrado → «inteira»: o take aparece inteiro, encostado na altura,
  //   com fundo escuro dos lados — nunca mais o zoom do terço do meio.
  function orientacaoLeiga(dimensoes) {
    if (!dimensoes || !(dimensoes.largura > 0 && dimensoes.altura > 0)) { return ""; }
    if (dimensoes.altura > dimensoes.largura) { return "em pé"; }
    if (dimensoes.altura === dimensoes.largura) { return "quadrado"; }
    return "deitado";
  }

  function geometriaFilme(dimensoes, larguraBox, alturaBox) {
    if (!dimensoes || !(dimensoes.largura > 0 && dimensoes.altura > 0)) { return null; }
    var proporcao = dimensoes.largura / dimensoes.altura;
    var ajuste = proporcao <= 1 ? "inteira" : "preencher";
    var largura = Number(larguraBox) || 0, altura = Number(alturaBox) || 0;
    var caixaMaisLarga;
    if (!(largura > 0 && altura > 0)) {
      altura = 80;
      largura = altura * proporcao;
    } else {
      caixaMaisLarga = largura / altura > proporcao;
      // preencher: cresce no eixo que falta; inteira: encolhe no eixo que sobra
      if (caixaMaisLarga === (ajuste === "preencher")) {
        altura = largura / proporcao;
      } else {
        largura = altura * proporcao;
      }
    }
    return { largura: Math.max(1, Math.round(largura)),
      altura: Math.max(1, Math.round(altura)), vertical: dimensoes.altura > dimensoes.largura,
      ajuste: ajuste };
  }

  function dimensoesDoSprite(sprite) {
    var largura = Number(sprite && sprite.naturalWidth) || 0;
    var altura = Number(sprite && sprite.naturalHeight) || 0;
    if (!(largura > 0 && altura > 0)) { return null; }
    // O arquivo é um mosaico 4 colunas × 3 linhas. 3W/4H conserva exatamente
    // a proporção de UMA célula, já autorrotacionada pelo ffmpeg.
    return { largura: largura * 3, altura: altura * 4, vertical: altura * 4 > largura * 3 };
  }

  function marcarEmPe(el, ligado) {
    if (el && el.classList && el.classList.toggle) { el.classList.toggle("tk-vert", !!ligado); }
  }

  function aplicarGeometriaFilme(film, take, dimensoes) {
    var box = film && film.parentNode;
    var dims = dimensoes || { largura: take && take.larguraMidia, altura: take && take.alturaMidia };
    var emPe = !!(dims && dims.altura > dims.largura);
    // a classe vem ANTES da medida: o card em pé ocupa duas linhas da grade e a
    // faixa cresce junto — só depois disso a caixa tem o tamanho certo pra medir
    var card = box && box.parentNode;
    marcarEmPe(box, emPe);
    if (card && card.classList && card.classList.contains && card.classList.contains("tk-card")) {
      marcarEmPe(card, emPe);
    }
    var geo = geometriaFilme(dims, box && box.clientWidth, box && box.clientHeight);
    if (!geo) { return; }
    film.style.width = geo.largura + "px";
    film.style.height = Math.max(1, Math.round(geo.altura)) + "px";
    film.style.left = "50%";
    film.style.right = "auto";
    film.style.top = "50%";
    film.style.bottom = "auto";
    film.style.transform = "translate(-50%,-50%)";
    film.setAttribute("data-orientacao", geo.vertical ? "vertical" : "horizontal");
  }

  function recalcularMiniaturas(alvo) {
    if (!alvo || !alvo.querySelectorAll) { return; }
    var filmes = alvo.querySelectorAll(".tk-film");
    for (var i = 0; i < filmes.length; i++) {
      if (filmes[i]._vibeTake) {
        aplicarGeometriaFilme(filmes[i], filmes[i]._vibeTake, filmes[i]._vibeDimensoes);
      }
    }
  }

  function aplicarZoomMiniaturas(grid, valor) {
    var zoom = normalizarZoomMiniaturas(valor);
    if (grid && grid.style && grid.style.setProperty) {
      grid.style.setProperty("--tk-card-min", zoom + "px");
      grid.style.setProperty("--tk-thumb-h", Math.round(zoom * 9 / 16) + "px");
    }
    return zoom;
  }

  function observarRedimensionamento(alvo, aoMudar, janela, espera) {
    janela = janela || window;
    var timer = null, vivo = true, observer = null;
    var atraso = typeof espera === "number" ? espera : 90;
    function agendar() {
      if (timer) { clearTimeout(timer); }
      timer = setTimeout(function () {
        timer = null;
        if (vivo && aoMudar) { aoMudar(); }
      }, atraso);
    }
    if (janela && janela.ResizeObserver) {
      observer = new janela.ResizeObserver(agendar);
      observer.observe(alvo);
    } else if (janela && janela.addEventListener) {
      janela.addEventListener("resize", agendar);
    }
    return function () {
      vivo = false;
      if (timer) { clearTimeout(timer); timer = null; }
      if (observer && observer.disconnect) { observer.disconnect(); }
      else if (janela && janela.removeEventListener) { janela.removeEventListener("resize", agendar); }
    };
  }

  VIBE.takesOrientacaoUI = { dimensoes: dimensoesDoTake, dimensoesSprite: dimensoesDoSprite,
    geometria: geometriaFilme, orientacao: orientacaoLeiga, aplicar: aplicarGeometriaFilme };
  VIBE.takesZoomUI = { normalizar: normalizarZoomMiniaturas, aplicar: aplicarZoomMiniaturas,
    recalcular: recalcularMiniaturas, observar: observarRedimensionamento };

  function carregarReal(pasta, view) {
    var memPath = env.join(pasta, "vibe_projeto.json");
    var mem = lerJsonCarga(memPath, "a memória do projeto", "sem_decupagem");
    if (!mem || typeof mem !== "object" || mem instanceof Array) {
      throw erroCarga("incompleta", "a memória do projeto não tem um formato válido");
    }
    var dec = mem.decupagens || {};
    var alvo = eventosMarcadosDe(mem, pasta);
    (alvo.todos || []).forEach(function (d) { d.procedencia = procedenciaEvento(d, pasta); });
    var nomesExplicitos = view.eventosDefinidos ? view.eventosSalvos :
      (mem.eventos_marcados instanceof Array ? mem.eventos_marcados.slice() : []);
    var selecionados = eventosExplicitos(alvo, nomesExplicitos, !view.eventosDefinidos);
    // Acervo que o editor acabou de trazer entra MARCADO, somado ao que já
    // estava. Sem isto, do segundo em diante ele chegava desmarcado e a grade não
    // mudava: parecia que trazer não tinha funcionado.
    var trazidos = (view._ctx && view._ctx._acervosTrazidos) || [];
    if (trazidos.length) {
      view._ctx._acervosTrazidos = null;
      selecionados = eventosExplicitos(alvo, ordemMarcarTodos(
        selecionados.map(function (d) { return d.nome; }), trazidos), false);
    }
    // Decupagem recém-feita: ninguém marcou nada ainda, e `eventosExplicitos`
    // só honra `d.marcado` quando JÁ existe lista explícita. Sem isto a aba
    // abria com "ativo (565)" no chip e "0 takes batem com os filtros".
    // A escolha do editor continua mandando: se `eventos_marcados` existe (mesmo
    // vazio, porque ele desmarcou tudo), respeita — o padrão só vale na 1ª vez.
    var jaEscolheu = !!view.eventosConfirmados ||
      mem.eventos_marcados_confirmados === true ||
      (mem.eventos_marcados instanceof Array && mem.eventos_marcados.length > 0);
    if (!selecionados.length && !jaEscolheu && alvo.ativo) { selecionados = [alvo.ativo]; }
    if (!dec.movimento && !dec.fala && !alvo.todos.length) {
      throw erroCarga("sem_decupagem", "não há evento selecionável neste projeto");
    }
    view.marcadosNomes = selecionados.map(function (d) { return d.nome; });
    view.eventosDefinidos = true;
    view.acervosMapa = mem.acervos || {};
    view.assuntoPendente = mem.assunto_pendente || null;
    view.eventosDescritores = selecionados.slice();
    view.eventosTodosDescritores = alvo.todos.slice();
    if (trazidos.length && selecionados.length) { gravarEventosMarcados(view, view.marcadosNomes); }
    var fontesMov = [];
    view.eventos = {};
    selecionados.forEach(function (descritor) {
      var f = carregarEvento(pasta, descritor);
      f.fala = falaDoAcervo(f.man, pasta, dec,
        !!(alvo.ativo && alvo.ativo.manifesto === f.manifesto));
      fontesMov.push(f);
      view.eventos[descritor.nome] = { id: descritor.id, movPath: f.manifesto,
        memPath: f.memPath, aviso: f.avisoCarga, status: descritor.status,
        contagem: descritor.contagem, seqNome: descritor.seqNome,
        procedencia: descritor.procedencia };
    });
    // fala continua sendo a do projeto ativo (mono-evento nesta leva)
    // view.movPath/memPath apontam o ATIVO DE VERDADE (dec.movimento), NUNCA a 1ª
    // fonte marcada — senão Reorganizar (e o fallback do reclassificar) mirariam o
    // evento errado quando o ativo não é o primeiro da lista marcada.
    view.memPath = memPath;
    view.movPath = alvo.ativo ? alvo.ativo.manifesto : null;
    // Os 2 argumentos antigos ficam explícitos para manter o contrato dos
    // consumidores; a fala por acervo já viaja dentro de cada fonte.
    var falaPath = null, fala = null;
    view.falaPath = falaPath;
    var juntos = unificar(fontesMov, pastaDoManifest(pasta, falaPath), fala);
    view.assuntosOrfaos = juntos._assuntosOrfaos || [];
    view._assuntoRotulos = {};
    rotulosAssunto(juntos._assuntos || []).forEach(function (a) { view._assuntoRotulos[a.uuid] = a.rotulo; });
    return juntos;
  }

  // unifica takes + lixo de VÁRIAS fontes de movimento (uma por evento marcado)
  // + a fala do projeto ativo, numa lista com origem/evento e sprite/proxy absolutos.
  // Cada fonte traz a PASTA DELA: movimento pode vir da biblioteca de acervos
  // enquanto a fala está na pasta de trabalho do projeto.
  // fontesMov = [{ evento, manifesto, memPath, man, dir }]  (man já lido; dir = pasta do manifesto)
  function unificar(fontesMov, pastaFala, fala) {
    var out = [], orfas = [], assuntosTodos = [], assuntoVisto = {};
    // rede de segurança de LEITURA (bug de takes duplicados no acervo, pré-
    // 26c2cf0): pastas de biblioteca duplicadas viram FONTES diferentes aqui
    // dentro; sem isto o mesmo take empilha 2x na aba Takes. Acumulado pela
    // chamada de unificar() inteira — ver `normaliza` abaixo.
    var vistosConteudo = {};
    function canonMidia(caminho) {
      return String(caminho || "").replace(/\\/g, "/").toLowerCase();
    }
    function fontesFalaDoManifesto(man) {
      var mapa = {}, falaMan = (((man || {}).anotacoes || {}).fala), i, c, orig;
      function adicionar(m) {
        if (!m || typeof m !== "object") { return; }
        orig = m.originais || {};
        for (var k in orig) { if (orig.hasOwnProperty(k) && orig[k]) { mapa[canonMidia(orig[k])] = 1; } }
        for (i = 0; i < (m.clipes || []).length; i++) {
          c = m.clipes[i] || {};
          if (c.original || c.orig || c.path) { mapa[canonMidia(c.original || c.orig || c.path)] = 1; }
        }
      }
      adicionar(falaMan);
      if (String((man || {}).origem_takes || "").toLowerCase() === "fala") { adicionar(man); }
      return mapa;
    }
    function origemDoTake(man, t, padrao, original) {
      if (padrao === "fala" || String((t || {}).origem || "").toLowerCase() === "fala" ||
          String((man || {}).origem_takes || "").toLowerCase() === "fala") { return "fala"; }
      return fontesFalaDoManifesto(man)[canonMidia(original)] ? "fala" : padrao;
    }
    function addManifest(man, origem, dirMan, evento, manifesto, memPath, eventoId, seqNome, procedencia) {
      if (!man) { return; }
      var orig = man.originais || {};
      var prox = man.proxies || {};
      var fpsEvento = Number((man.sequencia || {}).fps || man.fps || 30) || 30;
      var assuntos = juntarAssuntos(man, eventoId, fpsEvento);
      assuntos.assuntos.forEach(function (a) {
        if (!assuntoVisto[a.uuid]) { assuntoVisto[a.uuid] = 1; assuntosTodos.push(a); }
      });
      function normaliza(t, isLixo) {
        var idOrigem = t._eventoIdOrigem || null, eventoIdTake = idOrigem || eventoId;
        var fpsAtual = Number(t._fpsOrigem) || fpsEvento;
        var origemMidia = orig[t.src] || t.orig || t.src;
        // chave de CONTEÚDO (mídia + entrada/saída em frames arredondados pelo
        // fps, igual chaveAssunto): mesma mídia+trecho vindo de uma fonte
        // duplicada entra UMA vez; src/eventoId diferentes não importam aqui,
        // só o que o editor de fato vê repetido no grid.
        var chaveConteudo = canonMidia(origemMidia) + "|" +
          Math.round(Number(t["in"] || 0) * fpsAtual) + "|" +
          Math.round(Number(t.out || 0) * fpsAtual);
        if (vistosConteudo[chaveConteudo]) { return; }
        vistosConteudo[chaveConteudo] = 1;

        var o = {};
        for (var k in t) { if (t.hasOwnProperty(k)) { o[k] = t[k]; } }
        o.origem = origemDoTake(man, t, origem, origemMidia);
        o.evento = evento;
        // exibição: o take aparece na seção do acervo CARREGADO; a origem fica
        // em _eventoIdOrigem (identidade/assuntos/reclassificar seguem a origem)
        o.eventoId = eventoId || eventoIdTake || null;
        o._eventoIdOrigem = idOrigem;
        o.eventoFps = Number(t._fpsOrigem) || fpsEvento;
        o.eventoSeqNome = seqNome || null;
        o.eventoManifesto = manifesto;
        if (t._manifestoOrigem) { o.eventoManifesto = t._manifestoOrigem; }
        o.eventoMemPath = memPath;
        o.procedencia = procedencia || { tipo: "local", rotulo: "deste projeto", detalhe: dirMan || "" };
        o.pilha = isLixo ? "lixo" : (t.pilha || "duvida");
        o.assuntos = assuntos.indice[chaveAssunto(eventoIdTake, orig[t.src] || t.orig || t.src,
          Math.round(Number(t["in"] || 0) * (Number(t._fpsOrigem) || fpsEvento)))] || [];
        // fonte de video: proxy > original mapeado > src cru
        var raw = t.proxy || orig[t.src] || (prox[t.src] || null) || t.src;
        o.videoRaw = raw;
        o.videoUrl = fileUrl(raw);
        o.origAbs = orig[t.src] || null;   // Source Monitor SEMPRE no original
        o.proxyAbs = t.proxy || (prox[t.src] || null);   // proxy do acervo p/ anexar no import por-take
        o.subtipo = detectarSubtipo(o);
        var dimensoes = dimensoesDoTake(man, t);
        if (dimensoes) {
          o.larguraMidia = dimensoes.largura;
          o.alturaMidia = dimensoes.altura;
        }
        o.spriteAbs = t.sprite ? fileUrl(env.join(dirMan, t.sprite)) : null;
        if (t.sprite && t._vibeDirOrigem) { o.spriteAbs = fileUrl(env.join(t._vibeDirOrigem, t.sprite)); }
        o.texto = t.texto || t.fala || null;
        out.push(o);
      }
      (man.takes || []).forEach(function (t) { normaliza(t, false); });
      (man.lixo || []).forEach(function (t) { normaliza(t, true); });
      for (var chave in assuntos.indice) {
        if (assuntos.indice.hasOwnProperty(chave) && !out.some(function (take) {
          return chaveAssunto((take._eventoIdOrigem || take.eventoId), take.origAbs || take.src, Math.round(Number(take["in"] || 0) * (take.eventoFps || 30))) === chave;
        })) { orfas.push(chave); }
      }
    }
    (fontesMov || []).forEach(function (f) {
      addManifest(f.man, "movimento", f.dir, f.evento, f.manifesto, f.memPath,
        f.eventoId, f.seqNome, f.procedencia);
      if (f.fala && f.fala.man) {
        addManifest(f.fala.man, "fala", f.fala.dir, f.evento, f.fala.manifesto,
          f.memPath, f.eventoId, "DECUPADO_FALA", f.procedencia);
      }
    });
    out._assuntosOrfaos = orfas;
    out._assuntos = assuntosTodos;
    return out;
  }

  function falaDoAcervo(man, pasta, dec, usarLegado) {
    var fala = (((man || {}).anotacoes || {}).fala);
    if (fala && typeof fala === "object" && !(fala instanceof Array)) {
      return {man: fala, manifesto: null, dir: pasta};
    }
    if (!usarLegado || !dec || !dec.fala) { return null; }
    var falaRes = VIBE.ponte.eventosSelecionados({decupagens:{movimento:dec.fala}}, pasta);
    var caminho = falaRes.ativo ? falaRes.ativo.manifesto : null;
    var legado = caminho ? lerJsonCarga(caminho, "a decupagem de fala", "incompleta") : null;
    return legado ? {man: legado, manifesto: caminho, dir: pastaDoManifest(pasta, caminho)} : null;
  }

  // ---------------------------------------------------------------- MOCK (dev)
  function mockTakes() {
    var temas = TEMA_ORDEM, framings = FRAMING_ORDEM;
    var tags = [["estatico"], ["suave"], ["intenso"], ["orbita"], ["suave", "intenso"]];
    var motion = MOTION_ORDEM, pilhas = PILHA_ORDEM, locais = ["salão", "cozinha", "mesa", "externo", "palco"];
    var gentes = ["0", "1", "grupo"], motivos = ["static", "blur", "curto", "orcamento"];
    var sujeitos = ["noiva sorrindo", "prato de entrada", "salão decorado", "aliança em detalhe",
      "céu no fim de tarde", "fachada do salão", "DJ na cabine", "carro dos noivos"];
    var out = [];
    var i;
    for (i = 0; i < 40; i++) {
      var pilha = pilhas[i % 4];
      var score = pilha === "ouro" ? 7 + (i % 20) / 10 : pilha === "variacao" ? 5.2 + (i % 18) / 10
        : pilha === "duvida" ? 4 + (i % 15) / 10 : 1.6 + (i % 22) / 10;
      var inS = 2 + i * 3.13, dur = 1.6 + (i % 5) * 0.72;
      var blur = (pilha === "lixo" && i % 4 === 1) ? 0.72 : 0.18 + (i % 3) * 0.05;
      var t = {
        src: "C10" + (i % 9), in: inS, out: inS + dur, score: Math.round(score * 10) / 10,
        pilha: pilha, origem: "movimento", grupo: i % 6,
        evento: i < 28 ? "CASAMENTO" : "DRONE",
        eventoId: i < 28 ? "mock-local" : "mock-externo",
        procedencia: i < 28
          ? {tipo:"local",rotulo:"deste projeto",detalhe:"projeto de demonstração"}
          : {tipo:"externo",rotulo:"externo · biblioteca",detalhe:"biblioteca de demonstração"},
        tema: temas[i % 8], framing: framings[i % 4], mov_tags: tags[i % 5], motion_type: motion[i % 5],
        local: locais[i % 5], gente: gentes[i % 3], sujeito: sujeitos[i % 8],
        peak_frac: (i % 10) / 10, balde: (i % 3 === 0) ? "hero" : "cobertura",
        movimento_motivado: (i % 2 === 0), mov: { blur_medio: blur },
        motivo: (pilha === "lixo") ? motivos[i % 4] : null,
        videoRaw: null, videoUrl: null, spriteAbs: null, texto: null, _mock: true,
        larguraMidia: (i % 4 === 0) ? 1080 : 1920,
        alturaMidia: (i % 4 === 0) ? 1920 : 1080
      };
      out.push(t);
    }
    // alguns takes de FALA (com transcricao pra busca textual)
    var falas = ["ah, o dia que a gente sonhou", "eu só queria agradecer a todos",
      "foi tudo perfeito, do começo ao fim", "a família toda reunida", "vou lembrar disso pra sempre", "obrigado por virem"];
    for (i = 0; i < 6; i++) {
      var inF = 5 + i * 9.2, durF = 3 + (i % 3);
      out.push({
        src: "FALA0" + i, in: inF, out: inF + durF, score: 6 + (i % 3),
        pilha: (i % 2 ? "variacao" : "ouro"), origem: "fala", grupo: 100 + i,
        evento: "CASAMENTO", eventoId: "mock-local",
        procedencia: {tipo:"local",rotulo:"deste projeto",detalhe:"projeto de demonstração"},
        tema: "pessoas", framing: "close", mov_tags: ["estatico"], motion_type: null,
        local: "salão", gente: "1", sujeito: "depoimento", peak_frac: 0.3,
        balde: "hero", movimento_motivado: false, mov: null, motivo: null,
        texto: falas[i], videoRaw: null, videoUrl: null, spriteAbs: null, _mock: true,
        larguraMidia: (i % 2 === 0) ? 1080 : 1920,
        alturaMidia: (i % 2 === 0) ? 1920 : 1080
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- pos-processo dos takes
  function preparar(lista) {
    // tokens de tecnica derivados
    lista.forEach(function (t, ordinal) {
      t._ordinal = ordinal;
      t.subtipo = detectarSubtipo(t);
      var tec = [];
      if (t.balde === "hero") { tec.push("hero"); }
      if (t.balde === "cobertura") { tec.push("cobertura"); }
      if (t.movimento_motivado === true) { tec.push("motivado"); }
      var blur = (t.mov && typeof t.mov.blur_medio === "number") ? t.mov.blur_medio : null;
      if (t.motivo === "blur" || (blur != null && blur >= 0.55)) { tec.push("borrado"); }
      t._tec = tec;
    });
    // indice do take dentro da mesma fonte (pra rotulo "take N")
    var porSrc = {};
    lista.slice().sort(function (a, b) { return a.in - b.in; }).forEach(function (t) {
      var k = t.src || "?"; porSrc[k] = (porSrc[k] || 0) + 1; t._idx = porSrc[k];
    });
    return lista;
  }

  function ordenarCandidatos(candidatos) {
    var ordem = { ouro: 0, variacao: 1, duvida: 2, descartado: 3, lixo: 3 };
    return (candidatos || []).slice().sort(function (a, b) {
      var pa = ordem[a.pilhaEfetiva] == null ? 9 : ordem[a.pilhaEfetiva];
      var pb = ordem[b.pilhaEfetiva] == null ? 9 : ordem[b.pilhaEfetiva];
      return pa - pb || Number(b.score || 0) - Number(a.score || 0) ||
        Number(b.movimentoScore || 0) - Number(a.movimentoScore || 0);
    });
  }
  function passaAssunto(t, filtros) {
    var a = filtros && filtros.assunto, p = filtros && filtros.pilha;
    return (!a || !a.length || (t.assuntos || []).some(function (u) { return a.indexOf(u) >= 0; })) &&
      (!p || !p.length || p.indexOf(t.pilha) >= 0);
  }
  function eventosParaBusca(resultado) { return (resultado && resultado.selecionados) || []; }

  // ---------------------------------------------------------------- filtros / facetas
  function matchBusca(t) {
    var q = V.busca;
    if (!q) { return true; }
    var alvo = [t.sujeito, t.texto, t.local, t.subtipo, baseName(t.src)].join(" ").toLowerCase();
    return alvo.indexOf(q) >= 0;
  }
  function passa(t, exceto) {
    // escopo "projeto" conta os dois níveis (nesta OU em outra); "seq" só a ativa.
    var usadoNoEscopo = (V.usadosEscopoFiltro === "projeto") ? (t._usado || t._usadoGeral) : t._usado;
    if (V.usadosFiltro === "nao" && usadoNoEscopo) { return false; }
    if (V.usadosFiltro === "sim" && !usadoNoEscopo) { return false; }
    for (var e = 0; e < EIXOS.length; e++) {
      var ax = EIXOS[e];
      if (ax.id === exceto) { continue; }
      // 3º estado do chip: OCULTAR — take com qualquer valor excluído sai da tela,
      // antes mesmo de olhar o "mostrar só". Vale por eixo, como o incluir.
      var exc = (V.excluir || {})[ax.id];
      if (exc && exc.length) {
        var valsEx = ax.vals(t);
        for (var ix = 0; ix < valsEx.length; ix++) {
          if (valsEx[ix] != null && exc.indexOf(String(valsEx[ix])) >= 0) { return false; }
        }
      }
      var sel = V.filtros[ax.id];
      if (!sel || !sel.length) { continue; }
      var vals = ax.vals(t), achou = false;
      for (var i = 0; i < vals.length; i++) {
        if (vals[i] != null && sel.indexOf(String(vals[i])) >= 0) { achou = true; break; }
      }
      if (!achou) { return false; }
    }
    return matchBusca(t);
  }
  function contaFiltrados() {
    var n = 0;
    for (var i = 0; i < V.takes.length; i++) { if (passa(V.takes[i], null)) { n++; } }
    return n;
  }
  function listaFiltrada() {
    var l = V.takes.filter(function (t) { return passa(t, null); });
    var cmp;
    if (V._p3 && V._p3.ativa) {
      l = l.filter(function (t) { return !!t._p3Candidato; });
      l.sort(function (a, b) {
        var aa = ordenarCandidatos([a._p3Candidato, b._p3Candidato]);
        return aa.indexOf(a._p3Candidato) - aa.indexOf(b._p3Candidato);
      });
      return l;
    }
    if (V.ordem === "score") {
      cmp = function (a, b) {
        return (b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score) || a._ordinal - b._ordinal;
      };
    } else if (V.ordem === "dur") {
      cmp = function (a, b) { return (b.out - b.in) - (a.out - a.in) || a._ordinal - b._ordinal; };
    } else {
      cmp = function (a, b) {
        if (a.src === b.src) { return a.in - b.in || a._ordinal - b._ordinal; }
        return a.src < b.src ? -1 : 1;
      };
    }
    if (V._agrupar && !V.misturarModo) {
      // agrupado por evento: evento é a chave primária (ordem dos marcados),
      // a ordenação escolhida vira secundária DENTRO de cada evento.
      // No modo "misturado" o evento SAI da chave: misturar sem isso seria só
      // emendar um acervo atrás do outro, que é o que o editor quer evitar.
      var base = cmp;
      cmp = function (a, b) { return (ordemEvento(a) - ordemEvento(b)) || base(a, b); };
    }
    l.sort(cmp);
    return l;
  }
  // facetas de um eixo: conta valores no conjunto filtrado pelos OUTROS eixos (anti-poluicao)
  function facetas(ax) {
    var base = V.takes.filter(function (t) { return passa(t, ax.id); });
    var cont = {};
    base.forEach(function (t) {
      var seen = {}, vals = ax.vals(t);
      vals.forEach(function (v) {
        if (v == null) { return; } v = String(v);
        if (seen[v]) { return; } seen[v] = 1;
        cont[v] = (cont[v] || 0) + 1;
      });
    });
    var sel = V.filtros[ax.id] || [];
    var lista = [];
    if (ax.ordem) {
      ax.ordem.forEach(function (v) {
        if (cont[v] > 0 || sel.indexOf(v) >= 0) { lista.push({ v: v, n: cont[v] || 0 }); }
      });
    } else {
      // valores dinamicos (cenario): ordena por contagem desc, depois alfabetico
      var keys = {};
      for (var k in cont) { keys[k] = 1; }
      sel.forEach(function (v) { keys[v] = 1; });
      lista = Object.keys(keys).map(function (v) { return { v: v, n: cont[v] || 0 }; });
      lista.sort(function (a, b) { return b.n - a.n || (a.v < b.v ? -1 : 1); });
    }
    return lista;
  }

  // rótulos dos eixos ligados agora, na ordem em que aparecem na tela.
  // Serve pro nome sugerido da pool E pra frase honesta do vazio (o editor
  // precisa ler QUAL filtro apagou a tela dele).
  function partesDosFiltros() {
    var partes = [];
    function push(axId, mapa) {
      (V.filtros[axId] || []).forEach(function (v) { partes.push(mapa ? (mapa[v] || v) : v); });
    }
    push("origem", { movimento: "Imagem", fala: "Fala" });
    push("tema", TEMA_LBL); push("gente", GENTE_LBL); push("framing", FRAMING_LBL);
    push("movtag", MOVTAG_LBL); push("motiontype", MOTION_LBL); push("local", null);
    push("subtipo", SUBTIPO_LBL);
    (V.filtros.pilha || []).forEach(function (v) { partes.push(PILHA[v] ? PILHA[v].curto : v); });
    push("tecnica", TEC_LBL); push("motivo", MOTIVO_LBL);
    // o que está OCULTO também nomeia a tela ("sem borrado")
    var MAPAS = { origem: { movimento: "Imagem", fala: "Fala" }, tema: TEMA_LBL, gente: GENTE_LBL, framing: FRAMING_LBL,
      movtag: MOVTAG_LBL, motiontype: MOTION_LBL, subtipo: SUBTIPO_LBL, tecnica: TEC_LBL, motivo: MOTIVO_LBL };
    for (var ex in (V.excluir || {})) {
      (V.excluir[ex] || []).forEach(function (v) {
        var nome = ex === "pilha" ? (PILHA[v] ? PILHA[v].curto : v) : ((MAPAS[ex] && MAPAS[ex][v]) || v);
        partes.push("sem " + nome);
      });
    }
    if (V.busca) { partes.push('"' + V.busca + '"'); }
    return partes;
  }
  // o filtro de usados NÃO entra no nome da pool (ele não descreve o material),
  // mas entra aqui: ele zera a tela igual aos outros e precisa se nomear.
  function rotulosFiltrosAtivos() {
    var partes = partesDosFiltros();
    if (V.usadosFiltro === "nao") { partes.push("esconder os já usados"); }
    else if (V.usadosFiltro === "sim") { partes.push("só os já usados"); }
    return partes;
  }
  // nome sugerido pra pool a partir dos filtros ativos (ex.: "pessoas · close · suave")
  function nomeDaPool() {
    var nome = partesDosFiltros().join(" · ");
    if (!nome) { nome = "todos os takes"; }
    if (nome.length > 52) { nome = nome.slice(0, 50) + "…"; }
    return nome;
  }
  function temFiltro() {
    if (V.busca) { return true; }
    for (var k in V.filtros) { if (V.filtros[k] && V.filtros[k].length) { return true; } }
    for (var kx in (V.excluir || {})) { if (V.excluir[kx] && V.excluir[kx].length) { return true; } }
    return false;
  }
  // Um gesto só, usado pelo botão do topo E pelo botão da tela vazia: apaga
  // TUDO que rotulosFiltrosAtivos() nomeia. Antes o botão do topo deixava o
  // filtro de usados ligado — dizia "limpar filtros" e mentia.
  function limparFiltros() {
    V.filtros = {};
    V.excluir = {};
    V.busca = "";
    V.usadosFiltro = "todos";
    try { if (V._buscaInput) { V._buscaInput.value = ""; } } catch (e) {}
    aplicar();
  }

  // ------------------------------------------------- biblioteca de acervos (atalho)
  // atalho pra trazer um acervo da biblioteca sem sair da aba Takes: é aqui que
  // o editor descobre que o material que ele queria não está no projeto.
  // Devolve null quando não há nada guardado — botão morto é ruído.
  // aponta a pasta de trabalho de um projeto já decupado, GUARDA na biblioteca e
  // traz pra cá. Guardar antes é de propósito: referenciar a pasta do outro
  // projeto deixaria a decupagem pendurada nela (faxina/exclusão e ela some).
  // O que REALMENTE entrou de cada acervo. "Trouxe" não é o mesmo que "apareceu
  // no Premiere": o .xml pode ter sumido da pasta (semXml), o Premiere pode ter
  // recusado a sequência (falhaXml) e o attach de proxy pode ter falhado inteiro.
  // Sem isto o editor abre o Premiere, não acha nada, e o painel jurou que deu
  // certo. Devolve textos prontos pro toast. (Gêmeo do de ajustes.js.)
  function avisosDoAcervo(r) {
    var out = [], px = (r && r.proxies) || {};
    if (r.semXml) {
      out.push("“" + r.nome + "” entrou como referência, mas a sequência NÃO veio: " +
        "o arquivo .xml sumiu da pasta do acervo. Os takes aparecem aqui na aba Takes; " +
        "no Premiere não vai ter sequência nem bin.");
    } else if (r.falhaXml) {
      out.push("O Premiere não aceitou a sequência de “" + r.nome + "” (" + r.falhaXml +
        "). Os takes aparecem aqui na aba Takes, mas nenhuma sequência foi criada.");
    }
    if (px.erro) {
      out.push("Não consegui anexar os proxies de “" + r.nome + "”: " + px.erro +
        ". Os clipes vão tocar direto nos originais (mais pesado).");
    } else if (px.tentativas && px.anexados < px.tentativas) {
      out.push("Anexei " + px.anexados + " de " + px.tentativas + " proxies de “" +
        r.nome + "”. O resto vai tocar no original — linke pela bin com o botão " +
        "direito > Anexar proxy.");
    }
    return out;
  }

  function bibDeOutraPasta(aoTrazer) {
    var inp = document.createElement("input");
    inp.type = "file"; inp.style.display = "none";
    try { inp.setAttribute("nwdirectory", ""); } catch (e) {}
    try { inp.setAttribute("webkitdirectory", ""); } catch (e2) {}
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      var pasta = (f && f.path) ? f.path : "";
      if (pasta && /\.[a-z0-9]+$/i.test(pasta)) {
        try { pasta = env.dirname(pasta); } catch (eD) {}
      }
      if (inp.parentNode) { inp.parentNode.removeChild(inp); }
      if (!pasta) { return; }
      var mans = [];
      try { mans = VIBE.ponte.manifestosDeMovimento(pasta) || []; } catch (eM) { mans = []; }
      if (!mans.length) {
        VIBE.recusa.avisar("Essa pasta não tem uma decupagem — aponte a pasta _decupar do projeto.",
          { tipo: "erro", rotulo: "Escolher outra pasta",
            aoAgir: function () { bibDeOutraPasta(aoTrazer); } });
        return;
      }
      // copia pra biblioteca e traz pro projeto, já sabendo o que fazer com um
      // nome repetido (`modo` vem da pergunta, nunca mais fixo em "refazer")
      function guardarETrazer(nome, modo) {
        ui.toast("Copiando a decupagem… isso leva alguns minutos.", "info");
        VIBE.ponte.guardarNaBiblioteca(pasta, mans[mans.length - 1], nome, modo)
          .then(function (r) {
            return VIBE.ponte.importarAcervo(r.manifesto);
          })
          .then(function (imp) {
            var avisos = avisosDoAcervo(imp);
            ui.toast("Trouxe “" + imp.nome + "” · " + imp.takes + " takes.",
              avisos.length ? "info" : "ok");
            for (var w = 0; w < avisos.length; w++) { ui.toast(avisos[w], "erro"); }
            if (imp.proxies && imp.proxies.faltando && imp.proxies.faltando.length) {
              ui.toast(imp.proxies.faltando.length + " proxy(s) não foram anexados. " +
                "Linke pela bin com o botão direito > Anexar proxy.", "info");
            }
            if (aoTrazer) { aoTrazer([imp.nome]); }
          }, function (e) {
            ui.toast((e && e.message) ? e.message : "Não consegui trazer essa decupagem.", "erro");
          });
      }

      // item 1.1 do QA de 20/jul: digitar um nome que já existe SUBSTITUÍA o
      // acervo inteiro, sem pergunta e sem volta. Confere antes de escrever.
      // "incerto" (não deu pra conferir) também pergunta: quem não sabe não
      // pode escolher refazer no lugar do editor.
      function comNome(nome) {
        VIBE.ponte.conferirNaBiblioteca(nome).then(function (info) {
          if (!info || (info.existe !== true && info.incerto !== true)) {
            guardarETrazer(nome, "refazer");        // nome livre: refazer == criar
            return;
          }
          ui.perguntarAcervoExistente(nome, info).then(function (escolha) {
            if (!escolha) { return; }               // cancelou: nada acontece
            if (escolha === "outro") { pedirNome(nome); return; }
            guardarETrazer(nome, escolha);
          });
        });
      }

      // `valor` volta preenchido quando ele escolheu "usar outro nome" — reabrir
      // o campo vazio faria ele digitar tudo de novo
      function pedirNome(valor) {
        var campo = document.createElement("input"), nomeEscolhido = "";
        campo.type = "text";
        campo.className = "tk-bib-inp";
        campo.setAttribute("placeholder", "MEU EVENTO");
        campo.value = valor || "";
        ui.modal({
          titulo: "Trazer de um projeto já decupado", familia: "tea",
          corpo: "Que nome esse acervo vai ter? Vou guardar essa decupagem na sua " +
            "biblioteca e trazer pra cá — assim ela sobrevive mesmo que o projeto antigo suma.",
          corpoEl: campo, ok: "guardar e trazer", cancelar: "cancelar",
          validarOk: function () {
            nomeEscolhido = (campo.value || "").replace(/^\s+|\s+$/g, "");
            if (!nomeEscolhido) { ui.toast("Preciso de um nome pro acervo.", "erro"); return false; }
            return true;
          },
          aoOk: function () { comNome(nomeEscolhido); }
        });
      }
      pedirNome("");
    });
    document.body.appendChild(inp);
    inp.click();
  }

  // Capacidade que antes morava em Ajustes: adota uma pasta _decupar inteira,
  // incluindo os acervos que ela já conhece. Continua dentro da porta única.
  function bibRecuperarPastaCompleta(aoTrazer) {
    var inp = document.createElement("input");
    inp.type = "file"; inp.style.display = "none";
    try { inp.setAttribute("nwdirectory", ""); } catch (e) {}
    try { inp.setAttribute("webkitdirectory", ""); } catch (e2) {}
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      var pasta = (f && f.path) ? f.path : "";
      if (pasta && /\.[a-z0-9]+$/i.test(pasta)) {
        try { pasta = env.dirname(pasta); } catch (eD) {}
      }
      if (inp.parentNode) { inp.parentNode.removeChild(inp); }
      if (!pasta) { return; }
      est.acao("recuperando decupagem…");
      VIBE.ponte.adotarDecupagem(pasta, { importar: true }).then(function (r) {
        var n = (r && r.resumo) ? Number(r.resumo.ouro || 0) : 0;
        var col = (r && r.colidiram) ? r.colidiram : [];
        est.patch({ nav: { feitas: { decupar: true, comecar: true } } });
        ui.toast("Recuperei a pasta · " + n + " take(s) ouro. Os lotes aparecem em Takes.",
          col.length ? "info" : "ok");
        if (col.length) {
          ui.toast(col.length + " acervo(s) não entraram porque já existe outro com o mesmo nome. " +
            "O que não colidiu continua disponível.", "erro");
        }
        est.acao(col.length ? "decupagem recuperada em parte" : "decupagem recuperada");
        if (aoTrazer) { aoTrazer(); }
      }, function (e) {
        ui.toast((e && e.message) ? e.message : "Não consegui recuperar essa pasta.", "erro");
        est.acao("não recuperei a decupagem");
      });
    });
    document.body.appendChild(inp);
    inp.click();
  }

  function bibAtalho(aoTrazer) {
    // Um botão só, sempre com o mesmo nome (decisão do editor 31/jul: fim das
    // "duas verdades"). Biblioteca vazia ou inacessível não troca o rótulo nem
    // esconde nada: o modal explica o estado e oferece a porta de entrada.
    return ui.botao("Trazer acervo…", { classe: "sec tk-bib-btn", icone: "acervos",
      onClick: function () { abrirBiblioteca(aoTrazer); } });
  }

  function abrirBiblioteca(aoTrazer) {
    var estBib = {};
    try { estBib = VIBE.ponte.bibliotecaEstado() || {}; } catch (e) { estBib = {}; }
    var acs = (estBib.acessivel && estBib.acervos) || [];
    var caixa = h("div", "ajt-bib"), marcados = {};
    var mdl = null;
    // porta de entrada: o acervo que ele quer pode não estar guardado ainda.
    var opcoes = h("div", "tk-bib-opcoes");
    var fuga = h("button", "tk-bib-fuga", "Trazer um acervo de outro projeto…");
    fuga.addEventListener("click", function () {
      if (mdl && mdl.escolher) {
        mdl.escolher(function () { bibDeOutraPasta(aoTrazer); });
      }
    });
    var recuperar = h("button", "tk-bib-fuga", "Recuperar pasta _decupar completa…");
    recuperar.addEventListener("click", function () {
      if (mdl && mdl.escolher) {
        mdl.escolher(function () { bibRecuperarPastaCompleta(aoTrazer); });
      }
    });
    opcoes.appendChild(fuga); opcoes.appendChild(recuperar);
    if (!acs.length) {
      caixa.appendChild(txt("div", "", !estBib.acessivel
        ? "Não consegui abrir a sua biblioteca (" + (estBib.raiz || "") +
          ") — se ela mora num HD externo, confira se está ligado."
        : "Sua biblioteca ainda está vazia. Um acervo guardado nela sobrevive " +
          "mesmo que o projeto onde nasceu suma."));
      if (estBib.acessivel) {
        caixa.appendChild(txt("div", "tk-bib-dica",
          "Pra guardar um acervo deste projeto, clique no ↥ ao lado do nome dele " +
          "em “Lotes usados”. Ou traga a decupagem de um projeto antigo:"));
      }
      caixa.appendChild(opcoes);
      mdl = ui.modal({ titulo: "Trazer acervo da biblioteca", familia: "tea",
        corpoEl: caixa, ok: "entendi", cancelar: false });
      return;
    }
    // biblioteca achada pelo nome ANTIGO (pré-rebranding VIBE -> DECUPA.VIDEO):
    // avisa de leve que ela ainda mora na pasta antiga — não é erro, só contexto.
    if (estBib.legado) {
      caixa.appendChild(txt("div", "tk-bib-dica",
        "Lendo da sua biblioteca antiga — nada precisa ser movido."));
    }
    // "já neste projeto": trazer de novo é inofensivo (importarAcervo é
    // idempotente), mas o modal avisa em vez de deixar parecer duplicação.
    var noProjeto = {};
    try {
      var mapaAc = (VIBE.ponte.lerMemoria() || {}).acervos || {};
      for (var km in mapaAc) {
        if (mapaAc.hasOwnProperty(km) && mapaAc[km]) {
          noProjeto[String(mapaAc[km]).replace(/\\/g, "/").toLowerCase()] = 1;
        }
      }
    } catch (eMapa) {}
    acs.forEach(function (a) {
      var lin = h("label", "bib-item");
      lin.title = a.pasta || "";
      var cx = document.createElement("input");
      cx.type = "checkbox";
      cx.addEventListener("change", function () {
        if (cx.checked) { marcados[a.manifesto] = 1; } else { delete marcados[a.manifesto]; }
      });
      lin.appendChild(cx);
      // `txt` local SOMBREIA o helper txt() de propósito — é o nome que o teste
      // de injeção trava (nome do acervo é dado do usuário → só textContent).
      var txt = h("div", "bib-txt");
      txt.appendChild(h("div", "bib-nome", ""));
      txt.lastChild.textContent = a.nome;
      txt.appendChild(h("div", "bib-sub", ""));
      txt.lastChild.textContent = a.lixo + " descartados" +
        (noProjeto[String(a.manifesto).replace(/\\/g, "/").toLowerCase()]
          ? " · já neste projeto" : "");
      lin.appendChild(txt);
      lin.appendChild(h("span", "bib-n", a.takes + " takes"));
      caixa.appendChild(lin);
    });
    caixa.appendChild(opcoes);
    var alvosEscolhidos = [];
    mdl = ui.modal({
          titulo: "Trazer acervo da biblioteca", familia: "tea",
           corpo: "Decupagens que você já guardou. Trazer não copia nada — o projeto " +
             "passa a apontar pra elas.",
           corpoEl: caixa, ok: "trazer", cancelar: "cancelar",
           validarOk: function () {
             alvosEscolhidos = [];
             for (var k in marcados) { if (marcados.hasOwnProperty(k)) { alvosEscolhidos.push(k); } }
             if (!alvosEscolhidos.length) { ui.toast("Marque pelo menos um acervo.", "info"); return false; }
             return true;
           },
           aoOk: function () {
             var alvos = alvosEscolhidos.slice();
            var faltaProxy = [], trazidos = 0, avisos = [], falhas = [], nomesTrazidos = [];
            function nomeDoAlvo(manifesto) {
              for (var q = 0; q < acs.length; q++) {
                if (acs[q].manifesto === manifesto) { return acs[q].nome; }
              }
              return "esse acervo";
            }
            function motivoDasFalhas(lista) {
              var t = [];
              for (var q = 0; q < lista.length; q++) {
                t.push("“" + lista[q].nome + "” falhou: " + lista[q].motivo);
              }
              return t.join(" ");
            }
            function proximo(i) {
              if (i >= alvos.length) {
                if (!trazidos) {
                  ui.toast("Não consegui trazer nenhum acervo. " + motivoDasFalhas(falhas), "erro");
                } else if (falhas.length) {
                  ui.toast("Trouxe " + trazidos + " de " + alvos.length + ". " +
                    motivoDasFalhas(falhas), "erro");
                } else {
                  ui.toast("Trouxe " + trazidos + " acervo(s).", avisos.length ? "info" : "ok");
                }
                for (var w = 0; w < avisos.length; w++) { ui.toast(avisos[w], "erro"); }
                if (faltaProxy.length) {
                  ui.toast(faltaProxy.length + " proxy(s) não foram anexados. " +
                    "Linke pela bin com o botão direito > Anexar proxy.", "info");
                }
                if (aoTrazer) { aoTrazer(nomesTrazidos); }    // recarrega a grade já com eles marcados
                return;
              }
              VIBE.ponte.importarAcervo(alvos[i]).then(function (r) {
                trazidos++;
                if (r.nome) { nomesTrazidos.push(r.nome); }
                avisos = avisos.concat(avisosDoAcervo(r));
                if (r.proxies && r.proxies.faltando) { faltaProxy = faltaProxy.concat(r.proxies.faltando); }
                proximo(i + 1);
              }, function (e) {
                // Um acervo ruim no MEIO da fila não pode abortar o resto nem deixar
                // a grade mostrando o estado ANTIGO — assim o editor conclui que nada
                // entrou, quando na verdade o primeiro entrou. Guarda o motivo,
                // recarrega a grade com o que JÁ entrou e SEGUE a fila; o resumo sai
                // no ramo terminal.
                falhas.push({ nome: nomeDoAlvo(alvos[i]),
                  motivo: (e && e.message) ? e.message : "não consegui ler esse acervo" });
                if (aoTrazer) { aoTrazer(); }
                proximo(i + 1);
              });
            }
            proximo(0);
          }
        });
  }

  function ancoraAtualDiretor(estado) {
    var drop = estado && estado.drops && estado.drops[estado.dropAtual];
    if (!drop) { return null; }
    for (var i = 0; i < (estado.ancoras || []).length; i++) {
      if (Number(estado.ancoras[i].drop) === Number(drop.indice)) { return estado.ancoras[i]; }
    }
    return null;
  }
  function mesmaAncoraDiretor(ancora, take) {
    if (!ancora || !take) { return false; }
    return String(ancora.orig || "").replace(/\\/g, "/").toLowerCase() ===
        String(take.orig || "").replace(/\\/g, "/").toLowerCase() &&
      Math.abs(Number(ancora["in"]) - Number(take["in"])) <= 0.0001 &&
      (!ancora.acervo || !take.acervo || String(ancora.acervo) === String(take.acervo));
  }
  function faixaAncorasDiretor(raiz) {
    var api = VIBE.diretorAncorasUI, faixa = h("div", "tk-ancora-fluxo");
    faixa.appendChild(h("b", null, "Escolhendo takes dos drops"));
    var seletor = document.createElement("select");
    seletor.setAttribute("aria-label", "drop que receberá o take");
    faixa.appendChild(seletor);
    var remover = h("button", "btn-mini", "Limpar drop"); remover.type = "button";
    var concluir = h("button", "btn-mini", "Concluir"); concluir.type = "button";
    var cancelar = h("button", "btn-mini", "Cancelar"); cancelar.type = "button";
    faixa.appendChild(remover); faixa.appendChild(concluir); faixa.appendChild(cancelar);
    var status = h("div", "tk-ancora-status"); faixa.appendChild(status);
    seletor.addEventListener("change", function () { api.definirDrop(Number(seletor.value)); });
    remover.addEventListener("click", function () { api.removerAtual(); });
    concluir.addEventListener("click", function () {
      try { api.concluir(); }
      catch (e) { ui.toast("Não consegui salvar os takes dos drops. Confira se o projeto está salvo.", "erro"); }
    });
    cancelar.addEventListener("click", function () { api.cancelar(); });
    function atualizar(estado) {
      if (!estado || !estado.ativo) { faixa.style.display = "none"; return; }
      faixa.style.display = "flex";
      var precisaPintar = seletor.options.length !== estado.drops.length;
      if (precisaPintar) {
        seletor.innerHTML = "";
        estado.drops.forEach(function (drop, posicao) {
          var opcao = document.createElement("option"); opcao.value = String(posicao);
          opcao.textContent = drop.rotulo; seletor.appendChild(opcao);
        });
      }
      seletor.value = String(estado.dropAtual);
      var atual = ancoraAtualDiretor(estado);
      remover.disabled = !atual;
      status.textContent = (estado.ancoras || []).length + " de " + estado.drops.length +
        " drop(s) definidos · escolha um drop e clique em «Fixar neste drop» no take.";
      Array.prototype.forEach.call(raiz.querySelectorAll(".tk-ancora"), function (botao) {
        var ligado = mesmaAncoraDiretor(atual, botao._ancoraTake);
        botao.classList.toggle("on", ligado);
        botao.textContent = ligado ? "✓ Fixado" : "Fixar neste drop";
        botao.setAttribute("aria-pressed", ligado ? "true" : "false");
      });
    }
    atualizar(api.estado());
    return { el: faixa, atualizar: atualizar };
  }

  // ---------------------------------------------------------------- render principal
  VIBE.views.takes = function (container, ctx) {
    injetarCSS();
    if (V) { desmontarTakes(V); }
    ctx = ctx || {};
    var ciclo = ctx._takesLifecycle || {};
    ctx._takesLifecycle = ciclo;
    var minhaGeracao = ++geracao;
    var salvo = lerSnapshot();
    var view = V = {
      takes: [], filtros: salvo.filtros, excluir: salvo.excluir || {}, busca: salvo.busca, ordem: salvo.ordem, zoom: salvo.zoom,
      pasta: null, memPath: null, movPath: null, falaPath: null,
      origem: env.isCEP ? "cep" : "dev", mostrados: 0, lista: [], obs: null,
      scroll: salvo.scroll, maisAberto: salvo.maisAberto, selecionadosRefs: salvo.selecionados,
      eventosSalvos: salvo.eventos, eventosDefinidos: salvo.eventosDefinidos,
      eventosConfirmados: salvo.eventosConfirmados,
      _selecionados: {}, _container: container, _root: null,
      _geracao: minhaGeracao, _scrollHandler: null, _scrollTimer: null, _buscaTimer: null,
      _resizeDispose: null,
      _projetoToken: "", _projetoIdLido: "", _ctx: ctx, _lifecycle: ciclo,
      _estProjetoId: est.projetoAtual ? est.projetoAtual() : null,
      usadosFiltro: salvo.usados || "todos", usadosEscopoFiltro: salvo.usadosEscopo || "seq",
      usadosVisiveis: salvo.usadosVisiveis !== false, _usadosIdx: null,
      familiasModo: salvo.familias === true, _ancoraDispose: null,
      misturarModo: salvo.misturado === true,
      secoesFechadas: (salvo.secoesFechadas || []).slice()
    };
    view.selecionadosRefs.forEach(function (ref) { view._selecionados[chaveRefUI(ref)] = 1; });
    view._dispose = function () {
      if (view.obs && view.obs.disconnect) { view.obs.disconnect(); }
      if (view._scrollHandler && container.removeEventListener) { container.removeEventListener("scroll", view._scrollHandler); }
      if (view._scrollTimer) { clearTimeout(view._scrollTimer); view._scrollTimer = null; }
      if (view._buscaTimer) { clearTimeout(view._buscaTimer); view._buscaTimer = null; }
      if (view._resizeDispose) { view._resizeDispose(); view._resizeDispose = null; }
      if (view._ancoraDispose) { view._ancoraDispose(); view._ancoraDispose = null; }
    };
    container.innerHTML = "";
    var root = h("div", "tk-root fam-tea");
    view._root = root;
    container.appendChild(root);

    // cabecalho (familia teal)
    var head = h("div", "tool-head fam-tea tk-head-takes");
    head.appendChild(icons.el("takes", 20));
    head.appendChild(h("b", "tool-name", "Navegador de takes"));
    head.appendChild(ui.ajudaBtn(
      "Todos os takes da decupagem num grid navegável: ouro, variações, dúvida e descartados.\n" +
      "Passe o mouse pra ver o take (o playhead segue o mouse). Clique toca o proxy, duplo-clique abre no DECUPADO.\n" +
      "Reclassifique em 1 clique; o resultado filtrado vira pool com 1 toque."));
    // atalho da biblioteca no CABEÇALHO, e não no corpo: o corpo só existe quando
    // a decupagem carregou, e é justamente o projeto SEM decupagem que precisa
    // trazer material de fora.
    var btnBib = bibAtalho(function (nomes) {
      if (nomes && nomes.length) { ctx._acervosTrazidos = (ctx._acervosTrazidos || []).concat(nomes); }
      VIBE.views.takes(container, ctx);
    });
    if (btnBib) { head.appendChild(btnBib); }
    var btnSelTl = ui.botao("Acervo da seleção da timeline…", {
      classe: "sec tk-bib-btn", icone: "takes",
      onClick: function () { criarAcervoDaTimeline(); } });
    head.appendChild(btnSelTl);
    var zoomWrap = h("label", "tk-zoom");
    zoomWrap.appendChild(txt("span", "", "miniaturas"));
    var zoomInp = document.createElement("input");
    zoomInp.type = "range"; zoomInp.min = "120"; zoomInp.max = "320"; zoomInp.step = "20";
    zoomInp.value = String(view.zoom); zoomInp.setAttribute("aria-label", "zoom das miniaturas");
    var zoomVal = txt("span", "tk-zoom-val", view.zoom + " px");
    zoomInp.addEventListener("input", function () {
      var topo = container.scrollTop;
      view.zoom = aplicarZoomMiniaturas(view._grid, zoomInp.value);
      zoomVal.textContent = view.zoom + " px";
      view.scroll = topo;
      setTimeout(function () {
        if (!aberturaAtual(minhaGeracao, view)) { return; }
        recalcularMiniaturas(view._grid);
        container.scrollTop = topo;
      }, 0);
      salvarSnapshot(view);
    });
    zoomWrap.appendChild(zoomInp); zoomWrap.appendChild(zoomVal); head.appendChild(zoomWrap);
    root.appendChild(head);

    if (VIBE.diretorAncorasUI && VIBE.diretorAncorasUI.ativo()) {
      var faixaDiretor = faixaAncorasDiretor(root);
      root.appendChild(faixaDiretor.el);
      view._ancoraDispose = VIBE.diretorAncorasUI.assinar(faixaDiretor.atualizar);
    }

    var body = h("div", "tk-body");
    root.appendChild(body);
    body.appendChild(h("div", "tk-loading", "carregando os takes…"));

    // resolve os dados (async), depois monta o corpo
    var pronto = (V.origem === "cep")
       ? resolverPasta(view).then(function (pasta) {
          if (!aberturaAtual(minhaGeracao, view)) { return null; }
          if (!pasta) {
            throw erroCarga("sem_decupagem", "não achei a pasta de trabalho do projeto salvo");
           }
           view.pasta = pasta;
           if (!projetoAindaAtual(view)) {
             throw erroCarga("troca_projeto", "a troca de projeto deixou esta leitura antiga");
           }
           return Promise.resolve(carregarReal(pasta, view)).then(function (lista) {
             if (view._projetoToken !== tokenLeituraProjeto || !aberturaAtual(view._geracao, view) || !projetoAindaAtual(view)) {
               throw erroCarga("troca_projeto", "a troca de projeto deixou esta leitura antiga");
             }
             return lista;
           });
        })
      : Promise.resolve(mockTakes());

    pronto.then(function (lista) {
      if (!aberturaAtual(minhaGeracao, view)) { return; }
      if (V.origem !== "cep") {
        var procLocal = {tipo:"local",rotulo:"deste projeto",detalhe:"projeto de demonstração"};
        var procExterna = {tipo:"externo",rotulo:"externo · biblioteca",detalhe:"biblioteca de demonstração"};
        view.eventosDescritores = [
          {id:"mock-local",nome:"CASAMENTO",status:"ok",contagem:28,ativo:true,procedencia:procLocal},
          {id:"mock-externo",nome:"DRONE",status:"ok",contagem:12,ativo:false,procedencia:procExterna}
        ];
        view.eventosTodosDescritores = view.eventosDescritores.slice();
        view.marcadosNomes = ["CASAMENTO", "DRONE"];
      }
      if ((!lista || !lista.length) && !(view.eventosTodosDescritores && view.eventosTodosDescritores.length)) {
        throw erroCarga("sem_decupagem", "os arquivos atuais não têm takes para mostrar");
      }
      view.takes = preparar(lista || []);
      montarCorpo(container, body, minhaGeracao, view);
    })["catch"](function (e) {
      if (!aberturaAtual(minhaGeracao, view)) { return; }
      body.innerHTML = "";
      montarErro(body, e, function () {
        if (aberturaAtual(minhaGeracao, view)) { VIBE.views.takes(container, ctx); }
      });
    });
    return function () {
      if (V && V._lifecycle === ciclo) { desmontarTakes(V); }
    };
  };

  // FEATURE-RESUMO-EVENTO §7.4: clicar numa citação do resumo cai na busca que
  // JÁ existe aqui — matchBusca casa por baseName(t.src), então o grid passa a
  // mostrar só o material daquele arquivo. Rótulo honesto: filtra por arquivo,
  // não pelo take exato; o editor desfaz com o "limpar filtros" de sempre.
  VIBE.views.takes.buscarPorFonte = function (src) {
    var alvo = String(src == null ? "" : src).replace(/^\s+|\s+$/g, "").toLowerCase();
    if (!V || !V._grid || !alvo) { return false; }
    V.busca = alvo;
    try { if (V._buscaInput) { V._buscaInput.value = alvo; } } catch (e) {}
    aplicar();
    return true;
  };

  if (VIBE.eventos && VIBE.eventos.assinar) {
    VIBE.eventos.assinar("decupagemAtualizada", function () {
      var view = V;
      if (!view || !view._container || !view._container.isConnected || view._container.offsetParent === null) { return; }
      VIBE.views.takes(view._container, view._ctx);
    });
  }

  function montarErro(body, erro, tentarDeNovo) {
    var titulo, resumo = (erro && erro.resumoCarga) || errMsg(erro);
    if (V.origem !== "cep") {
      titulo = "Sem takes no modo de demonstração.";
    } else if (erro && erro.tipoCarga === "leitura") {
      titulo = "Não consegui ler a decupagem.";
    } else if (erro && erro.tipoCarga === "incompleta") {
      titulo = "A decupagem está incompleta ou corrompida.";
    } else {
      titulo = "Ainda não há decupagem neste projeto.";
    }
    var box = h("div", "tk-empty");
    var forte = document.createElement("b"); forte.textContent = titulo; box.appendChild(forte);
    var detalhe = h("span", "tk-erro-resumo");
    detalhe.textContent = resumo;
    box.appendChild(detalhe);
    if (erro && erro.tipoCarga === "leitura") {
      var retry = h("button", "tk-retry", "tentar de novo");
      retry.addEventListener("click", tentarDeNovo);
      box.appendChild(retry);
    }
    if (!erro || erro.tipoCarga === "sem_decupagem") {
      var decupar = h("button", "tk-retry", "Ir para Produzir ▸ Decupagem");
      decupar.addEventListener("click", function () {
        var nav = VIBE.nav || {};
        if (nav.irProduzir && nav.irProduzir("decup", '[data-etapa="decup"]')) { return; }
        if (nav.irAba) { nav.irAba("produzir"); }
      });
      box.appendChild(decupar);
    }
    body.appendChild(box);
  }

  function montarCorpo(container, body, g, view) {
    body.innerHTML = "";
    view._agrupar = true;   // cada lote preserva sua ordem e sua seção, mesmo quando é o único

    // sub-aba «Resumo do evento» (FEATURE-RESUMO-EVENTO §7.1): o controle nasce
    // no topo do corpo, acima da busca; trocar pra «Resumo do evento» esconde
    // busca+filtros+grid. Nada aqui muda de comportamento — ganha um vizinho.
    if (VIBE.takesResumo && VIBE.takesResumo.montarSubAba) {
      try { VIBE.takesResumo.montarSubAba(body, view); } catch (eResumo) {}
    }

    // busca
    var srch = h("div", "tk-srch");
    srch.appendChild(icons.el("buscar", 14));
    var inp = document.createElement("input");
    inp.type = "text";
    inp.placeholder = "buscar… (\"noiva\", \"prato\", fala…)";
    inp.value = V.busca;
    srch.appendChild(inp);
    body.appendChild(srch);
    V._buscaInput = inp;   // o limpar de 1 clique também esvazia o campo
     var deb = null;
    inp.addEventListener("input", function () {
       if (deb) { clearTimeout(deb); }
       deb = view._buscaTimer = setTimeout(function () {
        if (!aberturaAtual(g, view)) { return; }
        view.busca = inp.value.trim().toLowerCase();
        aplicar();
      }, 130);
    });

    // seletor de eventos (multi-acervo): só aparece com 2+ acervos no projeto
    montarSeletorEventos(body, view);
    var bImagem = h("button", "tk-fbtn", "Buscar por imagem");
    bImagem.addEventListener("click", abrirBuscaPorImagem);
    body.appendChild(bImagem);
    if (view.assuntoPendente && view.assuntoPendente.estado === "revisar") {
      var bPendente = h("button", "tk-fbtn", "Revisar “" + String(view.assuntoPendente.nome || "assunto") + "”");
      bPendente.addEventListener("click", function () { revisarAssuntoPendenteP4(view); });
      body.appendChild(bPendente);
    }
    var bAprovarTodos = h("button", "tk-fbtn", "Aprovar todos");
    bAprovarTodos.addEventListener("click", function () {
      if (!V._p3 || !V._p3.ativa) { ui.toast("Faça uma busca por imagem antes de aprovar candidatos", "erro"); return; }
      aprovarTodosP3();
    });
    body.appendChild(bAprovarTodos);
    if ((view.assuntosOrfaos || []).length) {
      body.appendChild(h("div", "tk-gestos", "Há assuntos aprovados sem take correspondente neste evento; mantive essas anotações no arquivo de origem."));
    }

    // faixa de mídia offline (preenchida pela varredura assíncrona do disco)
    var offHost = h("div", "tk-off-host");
    body.appendChild(offHost);
    V._offHost = offHost;

    // filtros multi-eixo (reconstruidos a cada aplicar)
    var filtrosWrap = h("div", "tk-filtros");
    body.appendChild(filtrosWrap);
    V._filtrosWrap = filtrosWrap;

    // contador ao vivo
    var count = h("div", "tk-count");
    body.appendChild(count);
    V._count = count;

    // ordenacao
    var sort = h("div", "tk-sort");
    sort.appendChild(h("span", "tk-lbl", "ordenar"));
    [["score", "nota"], ["dur", "duração"], ["ordem", "gravação"]].forEach(function (o) {
      var b = h("button", "tk-sortc" + (V.ordem === o[0] ? " on" : ""), o[1]);
      b.addEventListener("click", function () {
        V.ordem = o[0];
        Array.prototype.forEach.call(sort.querySelectorAll(".tk-sortc"), function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        aplicar();
      });
      sort.appendChild(b);
    });
    var clear = h("button", "tk-clear btn-mini", "limpar filtros");   // interativo = botão (item 15)
    clear.addEventListener("click", function () { limparFiltros(); });
    sort.appendChild(clear);
    body.appendChild(sort);

    // legenda permanente dos gestos (item 10) — o balão de 1ª visita some depois
    // de "entendi"; esta linha fica sempre visível acima do primeiro card
    body.appendChild(h("div", "tk-gestos",
      "clique = prévia · 2 cliques = timeline · passe o mouse = reclassificar"));

    // grid
    var grid = h("div", "tk-grid");
    body.appendChild(grid);
    V._grid = grid;
    aplicarZoomMiniaturas(grid, view.zoom);
    view._resizeDispose = observarRedimensionamento(grid, function () {
      if (!aberturaAtual(g, view)) { return; }
      var topo = container.scrollTop;
      recalcularMiniaturas(grid);
      container.scrollTop = topo;
    });

    // "Mais ações" (item 9): Reorganizar timeline é um botão quente — some pro
    // dia-a-dia (usar como pool continua no rodapé fixo) e ganha pré-voo antes
    // de rodar de verdade (confirmar/cancelar em reorganizar()).
    var maisAcoes = document.createElement("details");
    maisAcoes.className = "tk-mais-acoes";
    var sumAcoes = document.createElement("summary");
    sumAcoes.textContent = "Mais ações";
    maisAcoes.appendChild(sumAcoes);
    var bReorg = h("button", "tk-fbtn hot", "Reorganizar timeline");
    bReorg.addEventListener("click", function () { reorganizar(bReorg); });
    maisAcoes.appendChild(bReorg);
    body.appendChild(maisAcoes);
    V._bReorg = bReorg;

    // rodape fixo — o calibrador de decupagem mudou pra aba Configurações
    // (24/jul): a seleção continua sendo feita aqui, mas quem calibra é lá.
    var foot = h("div", "tk-foot");
    var bAcervo = h("button", "tk-fbtn", "Criar acervo com a seleção");
    bAcervo.addEventListener("click", criarAcervoDaSelecao);
    foot.appendChild(bAcervo);
    V._bAcervoSelecao = bAcervo;
    var bSomar = h("button", "tk-fbtn tk-fbtn-somar", "Adicionar a acervo existente");
    bSomar.type = "button";
    bSomar.setAttribute("data-curto", "Adicionar a existente");
    bSomar.setAttribute("title", "Adicionar os takes marcados a um acervo existente");
    bSomar.setAttribute("aria-label", "Adicionar os takes marcados a um acervo existente");
    bSomar.addEventListener("click", adicionarAoAcervoExistente);
    foot.appendChild(bSomar);
    V._bSomarSelecao = bSomar;
    var bDesmarcar = h("button", "tk-fbtn tk-fbtn-desmarcar", "Desmarcar todos");
    bDesmarcar.type = "button";
    bDesmarcar.setAttribute("title", "Desmarcar todos os takes selecionados");
    bDesmarcar.setAttribute("aria-label", "Desmarcar todos os takes selecionados");
    bDesmarcar.addEventListener("click", function () {
      var n = desmarcarSelecao(V);
      if (!n) { return; }
      aplicar(true, true);
      atualizarBotaoAcervoSelecao();
      publicarSelecao(V);
      ui.toast(n === 1 ? "Seleção limpa: 1 take desmarcado." :
        "Seleção limpa: " + n + " takes desmarcados.", "ok");
    });
    foot.appendChild(bDesmarcar);
    V._bDesmarcarSelecao = bDesmarcar;
    atualizarBotaoAcervoSelecao();
    var bPool = h("button", "tk-fbtn", "usar como pool");
    bPool.addEventListener("click", usarComoPool);
    foot.appendChild(bPool);
    body.appendChild(foot);

    // observer de scroll pra virtualizacao (render em blocos)
    if (window.IntersectionObserver) {
      V.obs = new IntersectionObserver(function (ents) {
        if (!aberturaAtual(g, view)) { return; }
        for (var i = 0; i < ents.length; i++) {
          if (ents[i].isIntersecting) { renderChunk(); }
        }
      }, { root: container, rootMargin: "400px" });
    }

    view._scrollHandler = function () {
      if (!aberturaAtual(g, view) || !view._root || !document.documentElement.contains(view._root)) { return; }
      view.scroll = container.scrollTop;
      if (view._scrollTimer) { clearTimeout(view._scrollTimer); }
      view._scrollTimer = setTimeout(function () {
        if (aberturaAtual(g, view)) { salvarSnapshot(view); }
      }, 300);
    };
    container.addEventListener("scroll", view._scrollHandler);

    ui.balaoPrimeiraVisita("takes.navegador",
      "Cada card é um take. Passe o mouse pra ver; no hover aparecem os 4 destinos (✦◆?✕) pra reclassificar num clique. A timeline só muda no \"Reorganizar\".",
      body);

    aplicar(false, true);
    // a aba Configurações lê a seleção daqui: reabrir a aba republica (o store
    // é só RAM, some no reload) e mantém o calibrador de lá em dia.
    publicarSelecao(view);
    // fire-and-forget: lê a sequência ativa 1x ao entrar na aba e re-marca os
    // cards. Falha/ausência de sequência não trava a aba (todos ficam não-usados).
    atualizarUsados(view, function (ok) { if (ok) { aplicar(); } });
    // fire-and-forget: confere no DISCO o original de cada take (em lotes, pra
    // não travar com acervo grande) e liga selo + faixa de relink se algo sumiu.
    // Sem isso a grade fica linda (sprites são locais) e a verdade só explode
    // no clique — o caso real de 30/07 (HD D: virou I:).
    atualizarOffline(view);
    setTimeout(function () {
      if (!aberturaAtual(g, view)) { return; }
      restaurarScroll(view, view.scroll);
    }, 0);
  }

  // ---------------------------------------------------------------- eventos (multi-acervo)
  function ordemEvento(t) {
    if (t.evento == null) { return 9999; }   // fala por último
    var idx = (V.marcadosNomes || []).indexOf(t.evento);
    return idx < 0 ? 9998 : idx;
  }

  function eventosSecoes(descritores, lista) {
    var secoes = [], fala = [], casado = {};
    descritores = descritores || [];
    lista = lista || [];
    for (var i = 0; i < descritores.length; i++) {
      var d = descritores[i], itens = [];
      for (var j = 0; j < lista.length; j++) {
        var t = lista[j];
        if (t.origem === "fala") { continue; }
        if ((t.eventoId && d.id && t.eventoId === d.id) || (!t.eventoId && t.evento === d.nome)) {
          itens.push(t); casado[j] = 1;
        }
      }
      secoes.push({id:d.id,nome:d.nome,status:d.status,contagem:d.contagem,
        seqNome:d.seqNome,itens:itens,ativo:!!d.ativo,
        procedencia:d.procedencia || {tipo:"local",rotulo:"deste projeto",detalhe:""}});
    }
    var sobras = [];
    for (var k = 0; k < lista.length; k++) {
      if (lista[k].origem === "fala") { fala.push(lista[k]); }
      else if (!casado[k]) { sobras.push(lista[k]); }
    }
    if (sobras.length) {
      // rede de segurança: take nunca some em silêncio do grid
      secoes.push({id:"__fora__",nome:"Fora de evento",status:"aviso",contagem:sobras.length,
        seqNome:"",itens:sobras,ativo:false,
        procedencia:{tipo:"local",rotulo:"origem não identificada",detalhe:""}});
    }
    if (fala.length) {
      secoes.push({id:"fala",nome:"Fala",status:"ok",contagem:fala.length,
        seqNome:"DECUPADO_FALA",itens:fala,ativo:true,
        procedencia:fala[0].procedencia || {tipo:"local",rotulo:"deste projeto",detalhe:""}});
    }
    return secoes;
  }
  VIBE.eventosSecoes = eventosSecoes;
  // exposto para contrato de teste (mesmo padrão de VIBE.eventosSecoes)
  VIBE.takesDebug = { unificar: unificar, refTakeV2: refTakeV2,
    procedencia: procedenciaEvento, card: cardEl, eixos: EIXOS,
    podeArmarTroca: podeArmarTroca };

  // ------------------------------------------------- guardar acervo na biblioteca
  // Fim das "duas verdades" (decisão do editor, 31/jul): cada acervo da lista
  // mostra ali mesmo se já está guardado na biblioteca (✓) ou só neste projeto
  // (↥); um clique guarda e REAPONTA o projeto pra cópia guardada.
  function botaoBibDoEvento(view, d) {
    var salvo = false;
    try { salvo = !!VIBE.ponte.acervoNaBiblioteca(d.manifesto); } catch (e) { salvo = false; }
    var b = h("button", "tk-ev-bib" + (salvo ? " on" : ""), salvo ? "✓" : "↥");
    b.type = "button";
    b.title = salvo
      ? "Guardado na biblioteca — sobrevive fora deste projeto.\n" + d.manifesto
      : "Ainda só neste projeto. Clique pra guardar na biblioteca (Documentos › " +
        "DECUPA.VIDEO Acervos) — a decupagem sobrevive mesmo que este projeto suma.";
    b.addEventListener("click", function (ev) {
      // dentro do <label>: sem os dois, o clique também marca/desmarca o evento
      ev.preventDefault();
      ev.stopPropagation();
      if (salvo) { ui.toast("“" + d.nome + "” já está guardado na biblioteca.", "info"); return; }
      guardarAcervoDaLista(view, d, d.nome);
    });
    return b;
  }

  function guardarAcervoDaLista(view, d, nome) {
    VIBE.ponte.conferirNaBiblioteca(nome).then(function (info) {
      if (!info || (info.existe !== true && info.incerto !== true)) {
        executarGuardarEvento(view, d, nome, "refazer");   // nome livre: refazer == criar
        return;
      }
      ui.perguntarAcervoExistente(nome, info).then(function (escolha) {
        if (!escolha) { return; }                          // cancelou: nada acontece
        if (escolha === "outro") { pedirNomeGuardarEvento(view, d, nome); return; }
        executarGuardarEvento(view, d, nome, escolha);
      });
    });
  }

  function pedirNomeGuardarEvento(view, d, valor) {
    var campo = document.createElement("input"), nomeEscolhido = "";
    campo.type = "text";
    campo.className = "tk-bib-inp";
    campo.value = valor || "";
    ui.modal({
      titulo: "Guardar na biblioteca", familia: "tea",
      corpo: "Que nome esse acervo vai ter na biblioteca?",
      corpoEl: campo, ok: "guardar", cancelar: "cancelar",
      validarOk: function () {
        nomeEscolhido = String(campo.value || "").replace(/^\s+|\s+$/g, "");
        if (!nomeEscolhido) { ui.toast("Preciso de um nome pro acervo.", "erro"); return false; }
        return true;
      },
      aoOk: function () { guardarAcervoDaLista(view, d, nomeEscolhido); }
    });
  }

  function executarGuardarEvento(view, d, nome, modo) {
    var g = geracao;
    est.acao("guardando na biblioteca…");
    VIBE.ponte.guardarAcervoDoProjeto(d.manifesto, nome, {
      modo: modo, ehAtivo: !!d.ativo, nomeOriginal: d.nome,
      aoProgresso: function (k, n) { est.acao("copiando " + k + "/" + n); }
    }).then(function (r) {
      if (!aberturaAtual(g, view)) { return; }
      est.acao("acervo guardado");
      ui.toast("Guardei “" + r.nome + "” na biblioteca · " + r.takes +
        " takes. O projeto agora aponta pra cópia guardada.", "ok");
      VIBE.views.takes(view._container, view._ctx);   // o ✓ acende relendo tudo
    })["catch"](function (e) {
      if (aberturaAtual(g, view)) {
        ui.toast("Não consegui guardar na biblioteca (" + errMsg(e) + ")", "erro");
      }
    });
  }

  // seletor de eventos: caixas de marcar com contagem do descritor, inclusive
  // quando um manifesto esta vazio, ausente ou ilegivel.
  function montarSeletorEventos(body, view) {
    var descritores = view.eventosTodosDescritores || [];
    if (!descritores.length) { return; }
    var chaves = descritores.map(function (d) { return d.nome; });
    var marc = {};
    (view.marcadosNomes || []).forEach(function (n) { marc[n] = 1; });

    var wrap = h("div", "tk-eventos");
    wrap.appendChild(txt("span", "tk-lbl", "Lotes usados"));
    // wp: "marcar todos"/"desmarcar todos" — só valem a pena com 2+ lotes na
    // lista (com 1 só, o próprio checkbox já resolve). Cada botão some quando
    // a ação dele não faz mais nada (todos marcados → some "marcar"; nenhum
    // marcado → some "desmarcar").
    if (descritores.length >= 2) {
      var temMarcado = false, faltaMarcar = false;
      chaves.forEach(function (n) {
        if (marc[n]) { temMarcado = true; } else { faltaMarcar = true; }
      });
      if (faltaMarcar) {
        var bTodos = h("button", "btn-mini", "Marcar todos");
        bTodos.type = "button";
        bTodos.title = "Marca de uma vez todos os lotes desta lista.";
        bTodos.addEventListener("click", function () {
          definirEventosMarcados(view, VIBE.ordemMarcarTodos(view.marcadosNomes || [], chaves));
        });
        wrap.appendChild(bTodos);
      }
      if (temMarcado) {
        var bNenhum = h("button", "btn-mini", "Desmarcar todos");
        bNenhum.type = "button";
        bNenhum.title = "Desmarca de uma vez todos os lotes desta lista.";
        bNenhum.addEventListener("click", function () {
          definirEventosMarcados(view, []);
        });
        wrap.appendChild(bNenhum);
      }
    }
    wrap.appendChild(txt("span", "tk-eventos-apoio",
      "Cada lote mantém nome e origem; os marcados alimentam Diretor, Batida e novas pools."));
    var lista = h("div", "tk-eventos-lista");
    descritores.forEach(function (d) {
      var nome = d.nome;
      var lab = document.createElement("label");
      lab.className = "tk-ev" + (marc[nome] ? " on" : "");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!marc[nome];
      lab.appendChild(cb);
      var rot = nome + " (" + d.contagem + " takes do acervo)";
      lab.appendChild(txt("span", "tk-ev-nome", rot));   // nome do evento = dado do usuário → textContent
      var proc = d.procedencia || {tipo:"local",rotulo:"deste projeto",detalhe:""};
      var procEl = txt("span", "tk-procedencia " + proc.tipo, "· " + proc.rotulo);
      procEl.setAttribute("title", proc.detalhe || proc.rotulo);
      lab.appendChild(procEl);
      if (d.status === "ausente" || d.status === "ilegivel") {
        lab.appendChild(txt("span", "tk-ev-aviso", "· não li"));
      } else if (d.manifesto && VIBE.ponte && VIBE.ponte.acervoNaBiblioteca) {
        lab.appendChild(botaoBibDoEvento(view, d));
      }
      // retirar: só pra acervo que veio de mem.acervos (view.acervosMapa) e que
      // NÃO é o ativo do projeto — o ativo (dec.movimento) não se retira daqui.
      if (!d.ativo && view.acervosMapa && view.acervosMapa[nome]) {
        lab.appendChild(botaoRetirarEvento(view, nome));
      }
      cb.addEventListener("change", function () {
        alternarEvento(view, chaves, nome, cb.checked);
      });
      lista.appendChild(lab);
    });
    wrap.appendChild(lista);
    body.appendChild(wrap);
  }

  // Marca/desmarca um evento, guarda a escolha no estado visual e espelha a ação
  // explícita na memória para os consumidores atuais. Lista vazia continua vazia.
  function ordemEventosMarcados(atuais, nome, marcado) {
    var novos = [];
    (atuais || []).forEach(function (n) {
      if (n !== nome && novos.indexOf(n) < 0) { novos.push(n); }
    });
    if (marcado && novos.indexOf(nome) < 0) { novos.push(nome); }
    return novos;
  }
  VIBE.ordemEventosMarcados = ordemEventosMarcados;

  // "Marcar todos": preserva a ordem de quem já estava marcado e acrescenta o
  // resto na ordem em que os lotes aparecem na lista (chaves), sem repetir.
  // Pura — não mexe em view nem em disco (quem chama decide o que fazer com o
  // resultado via definirEventosMarcados).
  function ordemMarcarTodos(atuais, chaves) {
    var novos = [], vistos = {}, i;
    atuais = atuais || []; chaves = chaves || [];
    for (i = 0; i < atuais.length; i++) {
      if (!vistos[atuais[i]]) { novos.push(atuais[i]); vistos[atuais[i]] = true; }
    }
    for (i = 0; i < chaves.length; i++) {
      if (!vistos[chaves[i]]) { novos.push(chaves[i]); vistos[chaves[i]] = true; }
    }
    return novos;
  }
  VIBE.ordemMarcarTodos = ordemMarcarTodos;

  // Define de uma vez a lista completa de lotes marcados, guarda a escolha no
  // estado visual e espelha a ação explícita na memória para os consumidores
  // atuais. Lista vazia continua vazia. `alternarEvento` (1 lote por vez),
  // "Marcar todos" e "Desmarcar todos" convergem aqui — mesmo caminho de
  // persistência e re-render pros três.
  function definirEventosMarcados(view, novos) {
    gravarEventosMarcados(view, novos);
    VIBE.views.takes(view._container, view._ctx);
  }

  function gravarEventosMarcados(view, novos) {
    view.marcadosNomes = novos.slice();
    view.eventosDefinidos = true;
    view.eventosConfirmados = true;
    view.scroll = view._container ? view._container.scrollTop : view.scroll;
    salvarSnapshot(view);
    try {
      if (VIBE.projectStore && VIBE.projectStore.salvarSelecaoFontes) {
        var porNome = {}, fontes = [];
        (view.eventosTodosDescritores || []).forEach(function (d) { porNome[d.nome] = d; });
        novos.forEach(function (n) { if (porNome[n]) { fontes.push(porNome[n]); } });
        VIBE.projectStore.salvarSelecaoFontes(fontes);
      } else {
        if (!VIBE.ponte || !VIBE.ponte.salvarMemoria) { throw new Error("ponte indisponível"); }
        VIBE.ponte.salvarMemoria({
          eventos_marcados: novos, eventos_marcados_confirmados: true
        });
      }
    } catch (e) {
      ui.toast("A escolha ficou nesta aba, mas não consegui guardar para as outras ferramentas.", "erro");
    }
  }

  function alternarEvento(view, chaves, nome, marcado) {
    definirEventosMarcados(view, ordemEventosMarcados(view.marcadosNomes || [], nome, marcado));
  }

  // botão «×» dentro do label do lote: retira o acervo da lista DESTE projeto.
  // mem.acervos[nome] vira "" (string vazia) em vez de sumir — salvarMemoria é
  // mergeDeep ADITIVO (não existe "apagar chave" nele) e VIBE.ponte.eventosSelecionados
  // já pula valor falsy em `for (nome in acervos) { if (...&& acervos[nome]) {...} }`
  // (ponte.js), então "" some da lista sem exigir mudança no leitor. Nada é
  // apagado na biblioteca nem no disco — só o vínculo deste projeto com o lote.
  function botaoRetirarEvento(view, nome) {
    var b = h("button", "tk-ev-retirar", "×");
    b.type = "button";
    b.setAttribute("aria-label", "Retirar este acervo");
    b.title = "Retirar «" + nome + "» da lista deste projeto. A biblioteca não é afetada — dá pra trazer de volta em Biblioteca.";
    b.addEventListener("click", function (ev) {
      // dentro do <label>: sem os dois, o clique também marca/desmarca o checkbox
      ev.preventDefault();
      ev.stopPropagation();
      retirarAcervoDaLista(view, nome);
    });
    return b;
  }

  function retirarAcervoDaLista(view, nome) {
    try {
      if (!VIBE.ponte || !VIBE.ponte.salvarMemoria) { throw new Error("ponte indisponível"); }
      var patch = { acervos: {} };
      patch.acervos[nome] = "";
      VIBE.ponte.salvarMemoria(patch);
    } catch (e) {
      ui.toast("Não consegui retirar «" + nome + "» da lista.", "erro");
      return;
    }
    if (view.acervosMapa) { view.acervosMapa[nome] = ""; }
    view.eventosTodosDescritores = (view.eventosTodosDescritores || []).filter(function (d) {
      return d.nome !== nome;
    });
    var marcadosSemNome = (view.marcadosNomes || []).filter(function (n) { return n !== nome; });
    ui.toast("Acervo " + nome + " retirado da lista. Pra trazer de volta: Biblioteca.", "ok");
    definirEventosMarcados(view, marcadosSemNome);
  }

  function exigirAcervo(acao) {
    if (V && V.eventosDescritores && V.eventosDescritores.length) { return true; }
    ui.toast("Marque pelo menos um lote em Lotes usados antes de " + acao + ".", "info");
    return false;
  }

  // cabeçalho de seção por evento no grid (só quando há 2+ eventos marcados).
  // 02/09: o cabeçalho virou o interruptor de MINIMIZAR o acervo — clicar fecha
  // e abre, e o estado fica à vista na setinha (▾ aberto · ▸ fechado). Fechado,
  // a contagem continua ali: é ela que diz o que está guardado embaixo.
  function cabecalhoEvento(secao, fechada) {
    var n = secao.itens.length;
    var head = h("div", "tk-evento-head" + (fechada ? " fechada" : ""));
    head.appendChild(txt("span", "tk-evento-seta", fechada ? "▸" : "▾"));
    head.appendChild(txt("b", "", secao.nome));
    var proc = secao.procedencia || {tipo:"local",rotulo:"deste projeto",detalhe:""};
    var procEl = txt("span", "tk-procedencia " + proc.tipo, proc.rotulo);
    procEl.setAttribute("title", proc.detalhe || proc.rotulo);
    head.appendChild(procEl);
    head.appendChild(h("span", "tk-evento-n", n + (n === 1 ? " take" : " takes")));
    head.setAttribute("role", "button");
    head.setAttribute("tabindex", "0");
    head.setAttribute("title", (fechada ? "Abrir" : "Minimizar") + " «" + secao.nome + "»");
    head.addEventListener("click", function () { alternarSecao(secao.id); });
    head.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); alternarSecao(secao.id); }
    });
    return head;
  }

  // minimizar/abrir um acervo. Mantém o scroll: fechar uma seção lá de baixo não
  // pode jogar a tela pro topo.
  function alternarSecao(id) {
    if (!VIBE.takesVistaAcervos) { return; }
    V.secoesFechadas = VIBE.takesVistaAcervos.alternarFechada(V.secoesFechadas, id);
    aplicar(true);
    salvarSnapshot(V);
  }

  // cabeçalho de família de cena (só no modo opcional "Agrupar por cena").
  // O rótulo vem pronto do módulo puro: numeração honesta + o nome que o dado
  // realmente tem. Aqui só se decide take/takes, igual ao cabeçalho de evento.
  function cabecalhoFamilia(fam) {
    var n = (fam.itens || []).length;
    var head = h("div", "tk-familia-head");
    head.appendChild(txt("b", "", fam.rotulo));
    head.appendChild(h("span", "tk-familia-n", n + (n === 1 ? " take" : " takes")));
    return head;
  }

  function avisoSecao(secao) {
    if (secao.status === "ausente") { return "Não encontrei a decupagem deste evento. Confira o HD ou a biblioteca."; }
    if (secao.status === "ilegivel") { return "Não consegui ler a decupagem deste evento. Os outros continuam disponíveis."; }
    if (secao.status === "vazio") { return "Este evento ainda não tem takes."; }
    return "Nenhum take deste evento bate com os filtros atuais.";
  }

  // As seções que o grid vai pintar. Fica AQUI (e não só dentro do
  // reiniciarGrid) porque a barra de botões é montada ANTES do grid e precisa
  // saber quais acervos estão na tela pra decidir "Minimizar todos"×"Abrir todos".
  function secoesDaTela() {
    var secoes = eventosSecoes(V.eventosDescritores, V.lista);
    if (V.misturarModo && VIBE.takesVistaAcervos) {
      secoes = VIBE.takesVistaAcervos.misturar(secoes, V.lista);
    }
    V._secoesNaTela = secoes;
    return secoes;
  }

  // recomputa lista + contador + filtros + reinicia o grid
  function aplicar(manterScroll, manterScrollSalvo) {
    var topo = manterScroll && V._container ? V._container.scrollTop : null;
    var scrollSalvo = V.scroll;
    V.lista = listaFiltrada();
    secoesDaTela();
    atualizarContador(V.lista.length);
    construirFiltros();
    reiniciarGrid();
    if (topo !== null) { restaurarScroll(V, topo); }
    V.scroll = manterScrollSalvo ? scrollSalvo : (V._container ? V._container.scrollTop : V.scroll);
    salvarSnapshot(V);
  }

  function restaurarScroll(view, topo) {
    while (view.mostrados < (view._linhasGrid || []).length &&
           view._container.scrollHeight < topo + view._container.clientHeight) {
      renderChunk();
    }
    view._container.scrollTop = topo;
  }

  function atualizarContador(n) {
    var doAcervo = 0, deFala = 0;
    for (var iOrigem = 0; iOrigem < (V.takes || []).length; iOrigem++) {
      if (V.takes[iOrigem].origem === "fala") { deFala++; } else { doAcervo++; }
    }
    var composicao = doAcervo + " do acervo" + (deFala ? " + " + deFala + " de fala" : "");
    var apoio = temFiltro()
      ? (nomeDaPool() + " — vira pool com 1 toque")
      : "todos os takes da decupagem · filtre pelos eixos acima";
    var sub = composicao + " · " + apoio;
    V._count.innerHTML = "";
    V._count.appendChild(txt("span", "n", n));
    V._count.appendChild(txt("span", "", " take" + (n === 1 ? "" : "s") + " batem com os filtros"));
    V._count.appendChild(txt("small", "", sub));
  }

  // 1 eixo -> {label + chips} (item 8: extraído pra reusar acima/dentro da dobra)
  function fxEl(ax, vals) {
    var fx = h("div", "fx");
    fx.appendChild(h("div", "fx-lbl", ax.lbl));
    var chips = h("div", "chips");
    var sel = V.filtros[ax.id] || [];
    vals.forEach(function (o) {
      var ativo = sel.indexOf(o.v) >= 0;
      var oculto = ((V.excluir || {})[ax.id] || []).indexOf(o.v) >= 0;
      var c = ui.chip((oculto ? "⊘ " : "") + ax.rot(o.v), o.n, ativo, {
        familia: ax.fam,
        onClick: function () { alternar(ax.id, o.v); }
      });
      if (oculto) { c.className += " exclui"; }
      c.setAttribute("title", oculto ? "Ocultando estes takes · clique: volta ao normal"
        : (ativo ? "Mostrando só estes · clique: ocultar estes" : "Clique: mostrar só estes · 2º clique: ocultar estes"));
      chips.appendChild(c);
    });
    fx.appendChild(chips);
    return fx;
  }

  // ---------------------------------------------------------------- filtro "usados"
  function marcarUsados(view) {
    var idx = view._usadosIdx;
    for (var i = 0; i < (view.takes || []).length; i++) {
      var n = idx ? VIBE.takesUsados.usadoNivel(view.takes[i], idx) : null;
      view.takes[i]._usado = !!(n && n.nivel === "seq");         // na sequência ativa
      view.takes[i]._usadoGeral = !!(n && n.nivel === "projeto"); // só em outra(s)
      view.takes[i]._usadoSeqs = n ? n.seqs : [];
    }
  }
  function atualizarUsados(view, aoFim) {
    if (!env || !env.isCEP || !VIBE.takesUsados || !VIBE.ponte || !VIBE.ponte.evalJsx) {
      view._usadosIdx = null; marcarUsados(view); if (aoFim) { aoFim(false); } return;
    }
    // leitura ÚNICA do projeto inteiro: os dois níveis (nesta × geral) derivam
    // dela; trocar o escopo do filtro NÃO relê, só re-filtra (spec §F2.2/5).
    VIBE.ponte.evalJsx("editarDumpProjeto", []).then(function (res) {
      if (!aberturaAtual(view._geracao, view)) { return; }
      // mesmo tratamento do consumidor real (livre.js lerTimeline): jsonDe já
      // tira o prefixo "OK " e faz o parse; lança em resposta sem JSON.
      var dump = null;
      try { dump = VIBE.ponte.jsonDe(res); } catch (e) { dump = null; }
      view._usadosIdx = dump ? VIBE.takesUsados.indexarDumpProjeto(dump) : null;
      marcarUsados(view);
      if (aoFim) { aoFim(!!dump); }
    }, function () {
      if (!aberturaAtual(view._geracao, view)) { return; }
      view._usadosIdx = null; marcarUsados(view);
      if (aoFim) { aoFim(false); }
    });
  }

  // ---------------------------------------------------------------- mídia offline / relink
  // Detecção AUTOMÁTICA, relink MANUAL (decisão do editor 30/07): a varredura
  // marca o que sumiu; religar é sempre um gesto dele, com prévia antes de
  // gravar. O motor é brain/acervo_relink.py (regra de prefixo deduzida de um
  // exemplo OU varredura de pasta por nome; empate = ambíguo, nunca adivinha).
  function atualizarOffline(view, aoFim) {
    view._offlineInfo = null;
    if (!env || !env.isCEP || !VIBE.acervoOffline || !VIBE.ponte || !VIBE.ponte.evalJsx) {
      renderFaixaOffline(view);
      if (aoFim) { aoFim(false); }
      return;
    }
    var caminhos = [], vistos = {};
    for (var p = 0; p < (view.takes || []).length; p++) {
      var bruto = String(view.takes[p].origAbs || view.takes[p].videoRaw || "")
        .replace(/\\/g, "/");
      var chave = VIBE.acervoOffline.canon(bruto);
      if (bruto && !vistos[chave]) { vistos[chave] = true; caminhos.push(bruto); }
      // wp9: o proxy do take também é conferido no disco
      var px = String(view.takes[p].proxyAbs || "").replace(/\\/g, "/");
      var chavePx = VIBE.acervoOffline.canon(px);
      if (px && !vistos[chavePx]) { vistos[chavePx] = true; caminhos.push(px); }
    }
    VIBE.ponte.evalJsx("midiaConferirCaminhos", [JSON.stringify(caminhos)]).then(function (raw) {
      if (!aberturaAtual(view._geracao, view)) { return; }
      var resposta = VIBE.ponte.jsonDe(raw) || {}, porCaminho = {};
      (resposta.itens || []).forEach(function (item) {
        porCaminho[VIBE.acervoOffline.canon(item.pedido)] = item;
      });
      VIBE.acervoOffline.varrer(view.takes || [], function (path) {
        var item = porCaminho[VIBE.acervoOffline.canon(path)];
        return !!(item && item.existe);
      }, {
      aindaVale: function () { return aberturaAtual(view._geracao, view); },
      aoFim: function (flags, res, proxyFlags) {
        for (var i = 0; i < (view.takes || []).length; i++) {
          view.takes[i]._midiaOffline = !!flags[i];
          view.takes[i]._proxyOffline = !!(proxyFlags && proxyFlags[i]);
        }
        view._offlineInfo = res;
        renderFaixaOffline(view);
        if (res.offline || res.proxyOffline) { aplicar(true); }   // re-render liga os selos, mantém o scroll
        if (aoFim) { aoFim(true); }
      }
      });
    }, function () {
      if (!aberturaAtual(view._geracao, view)) { return; }
      renderFaixaOffline(view);
      if (aoFim) { aoFim(false); }
    });
  }

  var _avisouProxyForaDoLugar = false;   // wp9: um aviso por sessão
  function renderFaixaOffline(view) {
    var host = view._offHost;
    if (!host) { return; }
    host.innerHTML = "";
    var info = view._offlineInfo;
    if (!info || (!info.offline && !info.proxyOffline)) { return; }
    for (var k in info.porEvento) {
      if (!info.porEvento.hasOwnProperty(k)) { continue; }
      (function (chave, reg) {
        // wp9: proxies fora do lugar — o original está lá, o proxy não. O
        // take toca pesado e o Diretor não analisa; o gesto é o card PROXY.
        if (reg.proxyOffline) {
          var faixaPx = h("div", "tk-off-faixa tk-proxy-faixa");
          faixaPx.appendChild(txt("span", "tk-off-ic", "⚠"));
          faixaPx.appendChild(txt("span", "tk-off-txt",
            reg.proxyOffline + (reg.proxyOffline === 1 ? " proxy fora do lugar" : " proxies fora do lugar") +
            " em " + (reg.nome ? "«" + reg.nome + "»" : "esta decupagem") +
            " — esses takes vão tocar no original (mais pesado) e o Diretor não os analisa"));
          var bPx = h("button", "btn-mini tk-off-acao", "Gerar / localizar (PROXY)");
          bPx.addEventListener("click", function () {
            var nav = VIBE.nav || {};
            if (nav.irProduzir && nav.irProduzir("proxies", '[data-etapa="proxies"]')) { return; }
            if (nav.irAba) { nav.irAba("produzir"); }
          });
          faixaPx.appendChild(bPx);
          host.appendChild(faixaPx);
        }
        if (!reg.offline) { return; }
        reg._ev = chave;
        var faixa = h("div", "tk-off-faixa");
        faixa.appendChild(txt("span", "tk-off-ic", "⚠"));
        var rotulo = reg.nome ? "«" + reg.nome + "»" : "esta decupagem";
        var origens = reg.origens || { acervo: { total: reg.total }, fala: { total: 0 } };
        var composicao = origens.fala.total ?
          " (" + origens.acervo.total + " takes do acervo + " + origens.fala.total + " de fala)" :
          " (" + origens.acervo.total + " takes do acervo)";
        faixa.appendChild(txt("span", "tk-off-txt",
          reg.offline + " mídias offline entre " + reg.total + " carregadas de " + rotulo + composicao));
        var b = h("button", "btn-mini tk-off-acao", "Localizar arquivo");
        b.addEventListener("click", function () { abrirRelink(view, reg); });
        faixa.appendChild(b);
        faixa.appendChild(txt("small", "tk-off-motivo",
          "Último local conhecido: " + (reg.prefixo || reg.exemplo || "—") +
          " — o HD pode ter trocado de letra ou a pasta mudou."));
        host.appendChild(faixa);
      })(k, info.porEvento[k]);
    }
  }

  function stemRelink(p) {
    var b = String(p || "").replace(/\\/g, "/").split("/").pop();
    b = b.replace(/\.[^.]+$/, "").toLowerCase();
    return b.replace(/[_-]?proxy$/, "");
  }

  // o editor pode escolher QUALQUER arquivo offline do acervo — a âncora do par
  // (o caminho antigo correspondente) é achada pelo nome, com fallback no exemplo
  function ancoraDoEscolhido(view, reg, novo) {
    var alvo = stemRelink(novo);
    for (var i = 0; i < (view.takes || []).length; i++) {
      var t = view.takes[i];
      if (!t || !t._midiaOffline) { continue; }
      if (reg._ev !== undefined && String(t.eventoId || t.evento || "") !== reg._ev) { continue; }
      var o = t.origAbs || t.videoRaw;
      if (o && stemRelink(o) === alvo) { return o; }
    }
    return reg.exemplo || "";
  }

  function pedirArquivoRelink(cb) {
    // o mesmo mecanismo comprovado do wizard/largada: o CEF expõe File.path;
    // showOpenDialogEx com multi+filtro devolvia vazio (largada-ui.js:93-102)
    var inp = document.createElement("input");
    inp.type = "file";
    inp.style.display = "none";
    document.body.appendChild(inp);
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      var p = f && f.path ? String(f.path).replace(/\\/g, "/") : "";
      try { document.body.removeChild(inp); } catch (e) {}
      if (!p) {
        VIBE.recusa.avisar("Não consegui ler o caminho do arquivo escolhido.",
          { tipo: "erro", rotulo: "Escolher outro arquivo",
            aoAgir: function () { pedirArquivoRelink(cb); } });
        return;
      }
      cb(p);
    });
    inp.click();
  }

  function pedirPastaRelink(cb) {
    try {
      if (window.cep && window.cep.fs && window.cep.fs.showOpenDialogEx) {
        var r = window.cep.fs.showOpenDialogEx(false, true, "Onde está a mídia agora?", "");
        var p = r && r.data && r.data.length ? String(r.data[0]).replace(/\\/g, "/") : "";
        if (p) { cb(p); }
        return;
      }
    } catch (e) {}
    var digitado = window.prompt("Cole o caminho da pasta onde a mídia está agora", "");
    if (digitado) { cb(String(digitado).replace(/\\/g, "/")); }
  }

  function abrirRelink(view, reg) {
    var manifesto = reg.manifesto || view.movPath;
    if (!manifesto) { ui.toast("Não achei o manifesto desta decupagem pra religar.", "erro"); return; }
    var caixa = h("div", "");
    caixa.appendChild(txt("div", "", "A mídia não está mais onde este acervo gravou. " +
      "Me mostre onde ela está agora — eu descubro o resto e mostro a prévia antes de gravar qualquer coisa."));
    if (reg.prefixo || reg.exemplo) {
      caixa.appendChild(txt("div", "tk-off-caminho",
        "Último local conhecido: " + (reg.prefixo || reg.exemplo)));
    }
    var b1 = h("button", "btn cta", "Achar um dos arquivos…");
    var b2 = h("button", "btn", "Procurar numa pasta…");
    caixa.appendChild(b1);
    caixa.appendChild(b2);
    var m = ui.modal({ titulo: "Religar mídia do acervo", corpoEl: caixa,
      ok: "agora não", cancelar: false, familia: "lar" });
    b1.addEventListener("click", function () {
      m.escolher(function () {
        pedirArquivoRelink(function (novo) {
          var antigo = ancoraDoEscolhido(view, reg, novo);
          if (!antigo) { ui.toast("Não achei um take offline pra ancorar a busca.", "erro"); return; }
          planejarRelink(view, manifesto, ["--exemplo", antigo, novo]);
        });
      });
    });
    b2.addEventListener("click", function () {
      m.escolher(function () {
        pedirPastaRelink(function (pasta) {
          planejarRelink(view, manifesto, ["--pasta", pasta]);
        });
      });
    });
  }

  function planejarRelink(view, manifesto, argsBase) {
    var g = geracao;
    est.acao("procurando a mídia no lugar novo…");
    enfileirar(function () {
      return py(cfg.BRAIN + "/acervo_relink.py", ["--manifest", manifesto].concat(argsBase));
    }).then(function (ex) {
      if (!aberturaAtual(g, view)) { return; }
      var r = ex && ex.resumo;
      if (!r) { ui.toast("Não recebi resposta da busca.", "erro"); return; }
      if (r.erro) { ui.toast(r.erro, "erro"); return; }
      mostrarPreviaRelink(view, manifesto, argsBase, r);
    })["catch"](function (e) {
      if (aberturaAtual(g, view)) { ui.toast("A busca falhou (" + errMsg(e) + ")", "erro"); }
    });
  }

  function mostrarPreviaRelink(view, manifesto, argsBase, r) {
    var c = r.contagem || {};
    if (!c.achados) {
      var caixa0 = h("div", "");
      caixa0.appendChild(txt("div", "", "Não achei nenhum dos arquivos deste acervo aí."));
      if (c.ambiguos) {
        caixa0.appendChild(txt("div", "", c.ambiguos + " arquivo(s) têm mais de um candidato — " +
          "não adivinho qual é o certo. Use “Achar um dos arquivos…” e aponte o arquivo exato."));
      }
      ui.modal({ titulo: "Nada pra religar aqui", corpoEl: caixa0, ok: "entendi",
        cancelar: false, familia: "lar" });
      return;
    }
    var caixa = h("div", "");
    caixa.appendChild(txt("div", "", "Achei " + c.achados + " arquivo(s) no lugar novo. Amostra:"));
    var pares = r.pares || [];
    for (var i = 0; i < Math.min(3, pares.length); i++) {
      caixa.appendChild(txt("div", "tk-off-caminho", pares[i].de + " → " + pares[i].para));
    }
    if (pares.length > 3) { caixa.appendChild(txt("small", "", "… e mais " + (pares.length - 3) + " no mesmo padrão.")); }
    if (c.sem_candidato) {
      caixa.appendChild(txt("div", "", c.sem_candidato + " continuam sem candidato — ficam offline (dá pra repetir o gesto com outra pasta)."));
    }
    if (c.ambiguos) {
      caixa.appendChild(txt("div", "", c.ambiguos + " têm mais de um candidato — não adivinho: aponte o arquivo exato depois."));
    }
    if (c.fora_da_regra) {
      caixa.appendChild(txt("div", "", c.fora_da_regra + " estão em outro padrão de pasta — repita o gesto pra eles se precisar."));
    }
    if ((r.derivados || []).length) {
      caixa.appendChild(txt("small", "", "Acervos derivados deste também serão atualizados (" + r.derivados.length + ")."));
    }
    ui.modal({
      titulo: "Religar " + c.achados + " arquivo(s)?", corpoEl: caixa,
      ok: "Religar agora", cancelar: "cancelar", familia: "lar",
      aoOk: function () { aplicarRelink(view, manifesto, argsBase); }
    });
  }

  function aplicarRelink(view, manifesto, argsBase) {
    var g = geracao;
    est.acao("religando o acervo…");
    var args = ["--manifest", manifesto].concat(argsBase).concat(["--aplicar"]);
    if (view.memPath) { args = args.concat(["--memoria", view.memPath]); }
    enfileirar(function () { return py(cfg.BRAIN + "/acervo_relink.py", args); })
      .then(function (ex) {
        if (!aberturaAtual(g, view)) { return; }
        var r = ex && ex.resumo;
        if (!r) { ui.toast("Não recebi o resultado do relink.", "erro"); return; }
        if (r.erro) { ui.toast(r.erro, "erro"); return; }
        migrarSelecaoRelink(view, r.mapa || []);
        var st = r.status || {};
        est.acao("acervo religado");
        ui.toast("Religado: " + (r.mapa || []).length + " caminho(s) atualizado(s)" +
          (st.originais_total ? " · originais no ar: " + st.originais_vivos + "/" + st.originais_total : ""), "ok");
        // recarrega a aba (mesmo caminho do Trazer): tudo relê o manifesto novo
        VIBE.views.takes(view._container, view._ctx);
      })["catch"](function (e) {
        if (aberturaAtual(g, view)) { ui.toast("Não consegui religar (" + errMsg(e) + ")", "erro"); }
      });
  }

  // a seleção persistida guarda `orig` (identidade) — sem migrar, ela evaporava
  // em silêncio no reload (o manifesto passa a dar o caminho novo aos takes)
  function migrarSelecaoRelink(view, mapa) {
    if (!mapa || !mapa.length || !VIBE.acervoOffline) { return; }
    var tr = {}, i;
    for (i = 0; i < mapa.length; i++) { tr[VIBE.acervoOffline.canon(mapa[i].de)] = mapa[i].para; }
    var refs = view.selecionadosRefs || [];
    var n = 0;
    for (i = 0; i < refs.length; i++) {
      var novo = refs[i] && refs[i].orig ? tr[VIBE.acervoOffline.canon(refs[i].orig)] : null;
      if (novo) { refs[i].orig = novo; n++; }
    }
    if (n) { salvarSnapshot(view); }
  }

  // "ERRO offline: <caminho>" vem da JSX (guard antes do importFiles) — vira
  // conversa honesta com o último local + o gesto de relink, nunca toast genérico
  function tratarErroOffline(view, t, e) {
    var m = String((e && e.message) || e || "");
    if (m.indexOf("offline:") !== 0) { return false; }
    var caminho = m.slice(8).replace(/^\s+/, "") || (t.origAbs || t.videoRaw || t.src);
    abrirRelink(view, {
      manifesto: t.eventoManifesto || view.movPath,
      nome: String(t.evento || ""),
      prefixo: String(caminho).replace(/\\/g, "/").replace(/\/[^\/]*$/, ""),
      exemplo: caminho,
      _ev: String(t.eventoId || t.evento || "")
    });
    return true;
  }

  // acima da dobra: Pilha + Origem. Fala precisa ser uma escolha visível, não
  // um selo que o editor só descobre olhando card por card. Os outros eixos ficam atrás de
  // "Mais filtros" (expansível, estado persistido); "Motivo do descarte" só
  // aparece com a pilha Descartados ativa.
  function construirFiltros() {
    var wrap = V._filtrosWrap; wrap.innerHTML = "";

    var principais = [], outros = [];
    EIXOS.forEach(function (ax) {
      if (ax.id === "pilha" || ax.id === "origem") { principais.push(ax); }
      else { outros.push(ax); }
    });

    principais.forEach(function (ax) {
      var vals = facetas(ax);
      if (vals.length) { wrap.appendChild(fxEl(ax, vals)); }
    });

    var descartadosAtivo = (V.filtros.pilha || []).indexOf("lixo") >= 0;
    var maisWrap = h("div", "tk-mais-filtros");
    var algumOutro = false;
    outros.forEach(function (ax) {
      if (ax.id === "motivo" && !descartadosAtivo) { return; }   // só com Descartados ativo
      var vals = facetas(ax);
      if (!vals.length) { return; }   // anti-poluicao: eixo some se nao ha valor no conjunto
      maisWrap.appendChild(fxEl(ax, vals));
      algumOutro = true;
    });

    if (algumOutro) {
      var aberto = !!V.maisAberto;
      maisWrap.style.display = aberto ? "" : "none";
      var toggle = h("button", "tk-mais-toggle btn-mini", (aberto ? "▾ " : "▸ ") + "Mais filtros");
      toggle.type = "button";
      toggle.addEventListener("click", function () {
        V.maisAberto = !V.maisAberto;
        toggle.textContent = (V.maisAberto ? "▾ " : "▸ ") + "Mais filtros";
        maisWrap.style.display = V.maisAberto ? "" : "none";
        salvarSnapshot(V);
      });
      wrap.appendChild(toggle);
      wrap.appendChild(maisWrap);
    }

    // filtro "usados na sequência ativa" (tri-estado) + reler a sequência.
    // Trocar o estado só RE-FILTRA (os selos já estão marcados); reler a
    // sequência é explícito pelo ⟳ (e uma vez ao entrar na aba).
    var gU = h("div", "tk-usados-grupo");
    gU.appendChild(txt("span", "tk-lbl", "Uso"));
    var bVis = h("button", "btn-mini ativo",
      V.usadosVisiveis ? "Ocultar marcas de uso" : "Mostrar marcas de uso");
    bVis.type = "button";
    bVis.addEventListener("click", function () {
      V.usadosVisiveis = !V.usadosVisiveis;
      if (!V.usadosVisiveis) { V.usadosFiltro = "todos"; }
      aplicar();
    });
    gU.appendChild(bVis);
    if (V.usadosVisiveis) {
    // escopo: "nesta sequência" (padrão, comportamento de hoje) × "no projeto todo"
    // (conta os dois selos). Trocar o escopo NÃO relê — a leitura já é multi-seq;
    // só re-filtra (aplicar reconstrói os botões e salva o snapshot).
    [["seq", "nesta sequência"], ["projeto", "no projeto todo"]].forEach(function (par) {
      var be = h("button", "btn-mini" + (V.usadosEscopoFiltro === par[0] ? " ativo" : ""), par[1]);
      be.type = "button";
      be.addEventListener("click", function () {
        V.usadosEscopoFiltro = par[0];
        aplicar();
      });
      gU.appendChild(be);
    });
    [["todos", "Todos"], ["nao", "Não usados"], ["sim", "Usados"]].forEach(function (par) {
      var b = h("button", "btn-mini" + (V.usadosFiltro === par[0] ? " ativo" : ""), par[1]);
      b.type = "button";
      b.addEventListener("click", function () {
        V.usadosFiltro = par[0];
        aplicar();
      });
      gU.appendChild(b);
    });
    var bR = h("button", "btn-mini", "⟳");
    bR.type = "button"; bR.setAttribute("title", "Reler a sequência ativa");
    bR.addEventListener("click", function () { atualizarUsados(V, function () { aplicar(); }); });
    gU.appendChild(bR);
    }
    wrap.appendChild(gU);

    // modo de visualização "famílias de cena" (opcional). Entra pela MESMA
    // gramática dos filtros — um botão que liga e desliga, com o estado à vista.
    // Desligado, o grid é o de sempre: nada muda de tamanho, ordem ou conteúdo.
    var gC = h("div", "tk-cenas-grupo");
    gC.appendChild(txt("span", "tk-lbl", "Cenas"));
    var bC = h("button", "btn-mini" + (V.familiasModo ? " ativo" : ""),
      V.familiasModo ? "Agrupado por cena" : "Agrupar por cena");
    bC.type = "button";
    bC.setAttribute("title", "Junta na tela os takes que a decupagem reconheceu " +
      "como a mesma cena. Não muda os takes nem os filtros — só a arrumação.");
    bC.addEventListener("click", function () {
      V.familiasModo = !V.familiasModo;
      aplicar();
    });
    gC.appendChild(bC);
    wrap.appendChild(gC);

    // ---- vista dos acervos (02/09): misturar tudo · recolher tudo ----------
    // Mesma gramática dos outros: botão com estado à vista, nada muda no
    // material — só a arrumação. Só aparece com 2+ acervos na tela, porque
    // com um acervo só não há grupo pra juntar nem pra fechar em massa.
    var vista = VIBE.takesVistaAcervos;
    var secoesNaTela = V._secoesNaTela || [];
    if (vista && (V.eventosDescritores || []).length > 1) {
      var gA = h("div", "tk-acervos-grupo");
      gA.appendChild(txt("span", "tk-lbl", "Acervos"));

      var bM = h("button", "btn-mini" + (V.misturarModo ? " ativo" : ""),
        V.misturarModo ? "Misturados num só" : "Ver todos misturados");
      bM.type = "button";
      bM.setAttribute("title", V.misturarModo
        ? "Voltar a separar os takes por acervo."
        : "Junta os takes de TODOS os acervos marcados numa lista só, sem separar "
          + "por grupo, na ordem que você escolheu em Ordenar. Não muda os takes "
          + "nem os filtros — só a arrumação. (Fala continua à parte.)");
      bM.addEventListener("click", function () {
        V.misturarModo = !V.misturarModo;
        // agrupar por cena não vale entre acervos (o cena_uid vale por
        // decupagem): ligar a mistura desliga a cena, e diz por quê.
        if (V.misturarModo && V.familiasModo) {
          V.familiasModo = false;
          ui.toast("Agrupar por cena desligou: a cena só vale dentro de um acervo.", "info");
        }
        aplicar();
        salvarSnapshot(V);
      });
      gA.appendChild(bM);

      var tudoFechado = vista.todasFechadas(secoesNaTela, V.secoesFechadas);
      var bF = h("button", "btn-mini" + (tudoFechado ? " ativo" : ""),
        tudoFechado ? "Abrir todos" : "Minimizar todos");
      bF.type = "button";
      bF.setAttribute("title", tudoFechado
        ? "Reabre todos os acervos da tela."
        : "Fecha todos os acervos de uma vez — depois é só clicar no nome de um "
          + "pra abrir só ele.");
      bF.addEventListener("click", function () {
        V.secoesFechadas = tudoFechado ? [] : vista.idsDeSecoes(V._secoesNaTela || []);
        aplicar();
        salvarSnapshot(V);
      });
      gA.appendChild(bF);
      wrap.appendChild(gA);
    }
  }

  // Chip com TRÊS estados, um clique por vez (pedido de 03/09): sem seleção →
  // «mostrar só» (chip aceso) → «ocultar» (chip riscado) → sem seleção.
  function alternar(axId, v) {
    var s = V.filtros[axId] || (V.filtros[axId] = []);
    if (!V.excluir) { V.excluir = {}; }
    var x = V.excluir[axId] || (V.excluir[axId] = []);
    var i = s.indexOf(v), j = x.indexOf(v);
    if (j >= 0) { x.splice(j, 1); }                       // ocultar → sem seleção
    else if (i >= 0) { s.splice(i, 1); x.push(v); }       // mostrar só → ocultar
    else { s.push(v); }                                   // sem seleção → mostrar só
    if (axId === "pilha" && v === "lixo" && i >= 0) {
      // Motivo so faz sentido enquanto Descartados esta ligado.
      delete V.filtros.motivo;
    }
    aplicar();
  }

  // ---------------------------------------------------------------- tela vazia honesta
  // Retrato da tela pro módulo puro decidir a frase. Nada de heurística aqui.
  function ctxVazio() {
    return {
      visiveis: (V.lista || []).length,
      totalNoAcervo: (V.takes || []).length,
      acervosDisponiveis: (V.eventosTodosDescritores || []).length,
      acervosMarcados: (V.eventosDescritores || []).length,
      buscaImagem: !!(V._p3 && V._p3.ativa),
      filtros: rotulosFiltrosAtivos()
    };
  }
  function blocoVazio(vazio) {
    var caixa = h("div", "tk-empty");
    caixa.appendChild(txt("div", "tk-empty-txt", vazio.texto));
    if (vazio.limpar) {
      var b = h("button", "btn-mini tk-empty-limpar", "Limpar os filtros");
      b.type = "button";
      b.addEventListener("click", function () { limparFiltros(); });
      caixa.appendChild(b);
    }
    return caixa;
  }

  // ---------------------------------------------------------------- grid virtual (blocos)
  var CHUNK = 60;
  function reiniciarGrid() {
    var g = V._grid; g.innerHTML = ""; V.mostrados = 0; V._ultimoEvento = null;
    if (V.obs) { V.obs.disconnect(); }
    var secoes = secoesDaTela(), linhas = [];
    // vista dos acervos (02/09): misturar vira UMA seção com todos os acervos na
    // ordem global; minimizar deixa a seção só com o cabeçalho. As duas coisas
    // moram no módulo puro — aqui só se decide QUEM monta as famílias.
    var vista = VIBE.takesVistaAcervos;
    if (vista) {
      linhas = vista.linhas(secoes, {
        fechadas: V.secoesFechadas,
        // modo opcional: DENTRO do evento (o cena_uid vale por decupagem, então
        // juntar entre acervos misturaria cenas homônimas), os takes do evento
        // saem agrupados por família. Por isso ele não vale no misturado.
        familias: (V.familiasModo && !V.misturarModo && VIBE.takesFamilias)
          ? VIBE.takesFamilias.linhas : null
      });
    } else {
      for (var s = 0; s < secoes.length; s++) {
        linhas.push({tipo:"cabecalho",secao:secoes[s]});
        if (!secoes[s].itens.length) {
          linhas.push({tipo:"aviso",secao:secoes[s]});
        } else if (V.familiasModo && VIBE.takesFamilias) {
          linhas = linhas.concat(VIBE.takesFamilias.linhas(secoes[s].itens));
        } else {
          for (var ti = 0; ti < secoes[s].itens.length; ti++) {
            linhas.push({tipo:"take",take:secoes[s].itens[ti]});
          }
        }
      }
    }
    // Sem take na tela o painel se explica — inclusive quando os cabeçalhos de
    // evento estão lá e nenhum take passou (aí a explicação entra no fim).
    var vazio = null;
    try { vazio = VIBE.takesVazio ? VIBE.takesVazio.decidir(ctxVazio()) : null; }
    catch (eVazio) { vazio = null; }
    if (vazio) { linhas.push({tipo:"vazio", vazio:vazio}); }
    V._linhasGrid = linhas;
    if (!linhas.length) { return; }
    renderChunk();
  }
  function renderChunk() {
    var g = V._grid, lista = V._linhasGrid || [];
    if (V.mostrados >= lista.length) { return; }
    var sent = g.querySelector(".tk-sentinel");
    if (sent) {
      if (V.obs && V.obs.unobserve) { V.obs.unobserve(sent); }
      g.removeChild(sent);
    }
    var maisAntigo = g.querySelector(".tk-more");
    if (maisAntigo) { g.removeChild(maisAntigo); }
    var fim = Math.min(V.mostrados + CHUNK, lista.length);
    for (; V.mostrados < fim; V.mostrados++) {
      var linha = lista[V.mostrados];
      if (linha.tipo === "cabecalho") { g.appendChild(cabecalhoEvento(linha.secao, linha.fechada)); }
      else if (linha.tipo === "familia") { g.appendChild(cabecalhoFamilia(linha.familia)); }
      else if (linha.tipo === "aviso-familias") { g.appendChild(txt("div", "tk-evento-vazio", linha.texto)); }
      else if (linha.tipo === "aviso") { g.appendChild(txt("div", "tk-evento-vazio", avisoSecao(linha.secao))); }
      else if (linha.tipo === "vazio") { g.appendChild(blocoVazio(linha.vazio)); }
      else { g.appendChild(cardEl(linha.take)); }
    }
    recalcularMiniaturas(g);
    if (V.mostrados < lista.length) {
      if (V.obs) {
        sent = h("div", "tk-sentinel");
        g.appendChild(sent);
        V.obs.observe(sent);
      } else {
        var restantes = Math.min(CHUNK, lista.length - V.mostrados);
        var mais = h("button", "tk-more", "mostrar mais " + restantes);
        mais.addEventListener("click", renderChunk);
        g.appendChild(mais);
      }
    }
  }

  // ---------------------------------------------------------------- card + hover-scrub
  function frameStyle(film, k, mock) {
    if (mock) { film.style.backgroundPosition = (k * 100 / 11) + "% 0%"; return; }
    var col = k % 4, row = (k - col) / 4;         // sprite 4x3 = 12 frames
    film.style.backgroundPosition = (col * 100 / 3) + "% " + (row * 100 / 2) + "%";
  }
  function mockGradient(seed) {
    var hh = 0, s = String(seed);
    for (var i = 0; i < s.length; i++) { hh = (hh * 31 + s.charCodeAt(i)) % 360; }
    var stops = [];
    for (var f = 0; f < 12; f++) {
      var hue = (hh + f * 9) % 360, l = 20 + (f % 4) * 6, sat = 40 + (f % 3) * 8;
      stops.push("hsl(" + hue + "," + sat + "%," + l + "%) " + (f * 100 / 11) + "%");
    }
    return "linear-gradient(90deg," + stops.join(",") + ")";
  }

  function prepararFilmeSprite(strip, film, take) {
    film._vibeTake = take;
    film._vibeDimensoes = null;
    aplicarGeometriaFilme(film, take);
    var mock = !take.spriteAbs;
    if (mock) {
      film.style.backgroundImage = mockGradient(take.src + take["in"]);
      film.style.backgroundSize = "1200% 100%";
    } else {
      film.style.backgroundImage = "url('" + take.spriteAbs + "')";
      film.style.backgroundSize = "400% 300%";
      var sprite = document.createElement("img");
      sprite.className = "tk-sprite-probe";
      sprite.alt = "";
      sprite.onerror = function () { strip.classList.add("tk-sem-previa"); };
      sprite.onload = function () {
        var dimensoesSprite = dimensoesDoSprite(sprite);
        if (dimensoesSprite) {
          film._vibeDimensoes = dimensoesSprite;
          aplicarGeometriaFilme(film, take, dimensoesSprite);
        }
      };
      sprite.src = take.spriteAbs;
      strip.appendChild(sprite);
      var semPrevia = h("div", "tk-fallback tk-sprite-fallback");
      semPrevia.appendChild(h("b", "", baseName(take.src) + " · take " + (take._idx || 1)));
      semPrevia.appendChild(h("span", "", "prévia indisponível"));
      strip.appendChild(semPrevia);
    }
    return mock;
  }

  function criarPreviaSprite(take) {
    var raiz = h("div", "tk-preview");
    var strip = h("div", "tk-strip tk-preview-strip");
    var film = h("div", "tk-film");
    var mock = prepararFilmeSprite(strip, film, take);
    strip.appendChild(film);
    var ph = h("div", "tk-ph"); strip.appendChild(ph);
    var tc = h("span", "tk-tc"); strip.appendChild(tc);
    raiz.appendChild(strip);
    var play = h("button", "btn-mini tk-preview-play", "▶ reproduzir");
    play.type = "button";
    raiz.appendChild(play);
    var indice = 0, timer = null, aoMudar = null;
    var inicio = Number(take["in"]) || 0;
    var dur = Math.max(0, (Number(take.out) || 0) - inicio);
    function mostrarFracao(valor) {
      var fracao = clamp(Number(valor) || 0, 0, 1);
      indice = clamp(Math.round(fracao * 11), 0, 11);
      aplicarGeometriaFilme(film, take, film._vibeDimensoes);
      frameStyle(film, indice, mock);
      ph.style.left = (fracao * 100) + "%";
      tc.textContent = fmtTC(inicio + fracao * dur);
      if (aoMudar) { aoMudar(fracao); }
    }
    function parar() {
      if (timer) { clearInterval(timer); timer = null; }
      play.textContent = "▶ reproduzir";
    }
    function tocar() {
      if (timer) { parar(); return; }
      play.textContent = "❚❚ pausar";
      timer = setInterval(function () {
        if (!raiz.isConnected) { parar(); return; }
        indice = (indice + 1) % 12;
        mostrarFracao(indice / 11);
      }, 180);
    }
    function destruir() { parar(); aoMudar = null; }
    play.addEventListener("click", function (ev) { ev.stopPropagation(); tocar(); });
    strip.addEventListener("mousemove", function (ev) {
      if (timer) { return; }
      var r = strip.getBoundingClientRect();
      mostrarFracao(r.width ? (ev.clientX - r.left) / r.width : 0);
    });
    mostrarFracao(clamp(take.peak_frac || 0, 0, 1));
    return { el: raiz, film: film, mostrarFracao: mostrarFracao,
      recalcular: function () { mostrarFracao(indice / 11); }, tocar: tocar,
      parar: parar, destruir: destruir,
      quandoMudar: function (fn) { aoMudar = typeof fn === "function" ? fn : null; } };
  }

  // `filme` e `css` saem daqui pra aba Configurações desenhar as miniaturas da
  // seleção com ESTE mecanismo (mosaico 4x3 por background-position), sem
  // reimplementar nada — e sem depender da aba Takes já ter injetado o CSS.
  VIBE.takesPreviaUI = { criar: criarPreviaSprite, frame: frameStyle,
    filme: prepararFilmeSprite, css: injetarCSS };

  // arma ESTE take pra troca assertiva na aba Livre: guarda no estado central
  // (est.trocarAlvo) e pula pra Livre. Lá o Trocar planta exatamente este take.
  function armarTroca(t) {
    var payload = { src: t.src, orig: t.origAbs || t.videoRaw || t.src,
      proxy: t.proxyAbs || null,
      "in": t.in, out: t.out, score: t.score,
      nome: baseName(t.src) + " · take " + (t._idx || 1) };
    if (est && est.patch) { est.patch({ trocarAlvo: payload }); }
    if (est && est.acao) { est.acao("armado pra trocar: " + baseName(t.src)); }
    if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("livre"); }
    ui.toast("take armado — clique Trocar na aba Livre (✕ automático desarma)", "ok");
  }
  function podeArmarTroca(t) { return !!t && t.origem === "movimento"; }

  // `pasta` explícita para quem já sabe em que projeto está trabalhando (o
  // acervo da seleção guarda a pasta no contexto quando o modal abre): o pedido
  // não pode depender da view montada AGORA, que se re-renderiza sozinha.
  function arquivoPedidoP3(dado, pasta) {
    var alvo = pasta || (V && V.pasta);
    if (!fs || !alvo) { throw new Error("não consigo preparar a busca fora do Premiere"); }
    var caminho = env.join(alvo, "vibe_assunto_imagem_" + Date.now() + ".json");
    fs.writeFileSync(caminho, JSON.stringify(dado, null, 1), "utf8");
    return caminho;
  }
  function rodarP3(acao, dado, aoProgresso, pasta) {
    var pedido = arquivoPedidoP3(dado, pasta);
    return py(cfg.BRAIN + "/assunto_imagem_p3_cli.py", [acao, "--entrada", pedido], aoProgresso).then(function (r) {
      try { fs.unlinkSync(pedido); } catch (e) {}
      return (r && r.resumo) || r || {};
    }, function (e2) {
      try { fs.unlinkSync(pedido); } catch (e3) {}
      throw e2;
    });
  }

  function atualizarBotaoAcervoSelecao() {
    if (!V || !V._bAcervoSelecao) { return; }
    var n = (V.selecionadosRefs || []).length;
    V._bAcervoSelecao.textContent = "Criar acervo com a seleção" + (n ? " · " + n : "");
    if (V._bDesmarcarSelecao) { V._bDesmarcarSelecao.disabled = !n; }
    if (V._bSomarSelecao) { V._bSomarSelecao.disabled = !n; }
  }

  function desmarcarSelecao(view) {
    if (!view) { return 0; }
    var n = (view.selecionadosRefs || []).length;
    view.selecionadosRefs = [];
    view._selecionados = {};
    return n;
  }
  VIBE.takesDebug.selecao = { desmarcar: desmarcarSelecao };

  // A seleção é feita AQUI, mas quem calibra é a aba Configurações (24/jul).
  // Publica os takes já resolvidos (ref → take) num ponto compartilhado; a
  // outra aba não tem como refazer essa resolução (V.takes só existe aqui).
  function publicarSelecao(view) {
    var store = VIBE.takesSelecao;
    if (!store || !view || !aberturaAtual(view._geracao, view)) { return; }
    var refs = (view.selecionadosRefs || []);
    if (!refs.length) { store.limpar(); return; }
    var resolvido = resolverTakesSelecionados(refs, view.takes || []);
    // faltantes NÃO impedem a publicação: quem consome mostra o que tem e avisa
    store.publicar(resolvido.takes || [],
      (est.projetoAtual ? est.projetoAtual() : "") || "",
      { descritores: (view.eventosDescritores || []).slice(),
        faltantes: resolvido.faltantes || 0 });
  }

  function contagemAcervo(nome) {
    var descritores = (V && V.eventosTodosDescritores) || [], i;
    for (i = 0; i < descritores.length; i++) {
      if (descritores[i].nome === nome) { return Number(descritores[i].contagem) || 0; }
    }
    return 0;
  }

  // O que pode barrar a criação é o PROJETO ter mudado — nunca a aba ter se
  // re-renderizado. `V !== contexto.view` foi o gate errado do bug R6-04: a aba
  // Takes se remonta por motivos rotineiros (inclusive no fim DESTE fluxo, que
  // chama VIBE.views.takes), e o editor levava "O projeto mudou..." com o mesmo
  // projeto aberto — o modal recusava e ficava preso na tela pra sempre.
  function projetoDoContextoAindaAberto(contexto) {
    return !!(contexto && contexto.view && projetoAindaAtual(contexto.view));
  }
  // a aba que está na tela AGORA (pode não ser a que abriu o modal)
  function abaTakesNaTela() {
    return (V && V._container && aberturaAtual(V._geracao, V)) ? V : null;
  }

  function executarAcervoSelecao(nome, modo, referencias, contexto) {
    if (!projetoDoContextoAindaAberto(contexto)) {
      ui.toast("O projeto mudou enquanto você escolhia o nome. Nada foi criado; marque a seleção no projeto aberto e tente de novo.", "erro");
      return Promise.reject(new Error("o projeto mudou antes da criação"));
    }
    return rodarP3("criar-selecao", { pastaProjeto: contexto.pasta, nome: nome,
      modo: modo, referencias: referencias }, null, contexto.pasta).then(function (r) {
      var acervo = r.acervo || {}, n = Number(acervo.referencias) || referencias.length;
      var atual = projetoDoContextoAindaAberto(contexto);
      var aba = atual ? abaTakesNaTela() : null;
      if (atual && est && est.acao) { est.acao("acervo da seleção criado (" + n + ")"); }
      ui.toast("Acervo “" + nome + "” criado com " + n + (n === 1 ? " take" : " takes") +
        (atual ? ". Ele não foi colocado em uso." :
          " no projeto anterior. Ele não foi colocado em uso."), "ok");
      // quem se atualiza é a aba que o editor está vendo, não a que abriu o modal
      if (aba) { VIBE.views.takes(aba._container, aba._ctx); }
      return r;
    }, function (e) {
      ui.toast("Não criei o acervo. " + errMsg(e), "erro");
      throw e;
    });
  }

  function pedirNomeAcervoSelecao(referencias, valor, contexto) {
    var campo = document.createElement("input"), nomeEscolhido = "";
    campo.type = "text";
    campo.className = "tk-bib-inp";
    campo.placeholder = "Nome do acervo";
    campo.value = valor || "";
    ui.modal({
      titulo: "Criar acervo com a seleção", familia: "tea", unico: "acervo-selecao",
      corpo: "Vou guardar os " + referencias.length + " takes marcados, sem analisar de novo nem mexer na timeline.",
      corpoEl: campo, ok: "Criar acervo", cancelar: "cancelar",
      // aqui só entra o que o editor CONSEGUE consertar sem fechar o modal: o
      // nome. Projeto trocado é recusa do executarAcervoSelecao, com o modal já
      // fechado — segurar um modal que ele não tem como destravar foi o beco sem
      // saída do R6-04.
      validarOk: function () {
        nomeEscolhido = String(campo.value || "").replace(/^\s+|\s+$/g, "");
        if (!nomeEscolhido) { ui.toast("Escreva o nome do acervo.", "erro"); return false; }
        return true;
      },
      aoOk: function () {
        var nome = nomeEscolhido, mem = {};
        try { mem = VIBE.ponte.lerMemoria() || {}; } catch (eMem) {}
        if (mem.acervos && mem.acervos[nome] && ui.perguntarAcervoExistente) {
          ui.perguntarAcervoExistente(nome, { takes: contagemAcervo(nome) }).then(function (escolha) {
            if (!escolha) { return; }
            if (escolha === "outro") { pedirNomeAcervoSelecao(referencias, nome, contexto); return; }
            executarAcervoSelecao(nome, escolha, referencias, contexto)["catch"](function () {});
          });
          return;
        }
        executarAcervoSelecao(nome, "refazer", referencias, contexto)["catch"](function () {});
      }
    });
  }

  // ---------------------------------------- acervo da seleção da timeline
  // (spec docs/superpowers/specs/2026-08-06-acervo-da-selecao-timeline-design.md)
  function chaveDeRefSel(ref) {
    return String(ref.eventoIdOrigem || "") + "|" +
      String(ref.orig || "").replace(/\\/g, "/").toLowerCase() + "|" +
      String(ref.inFrame || 0);
  }

  function criarAcervoDaTimeline() {
    if (!ponteOk() || !fs || !V.pasta) {
      ui.toast("Criar acervo da seleção da timeline precisa do Premiere aberto e do projeto salvo.", "erro");
      return;
    }
    var viewRef = V, g = V._geracao;
    est.acao("lendo a seleção da timeline…");
    VIBE.ponte.evalJsx("livreDecupSelPreparar", []).then(function (resp) {
      var p = JSON.parse(VIBE.ponte.parseOk(resp) || "{}");
      var mem = VIBE.ponte.lerMemoria() || {};
      var eventos = VIBE.ponte.eventosSelecionados(mem, viewRef.pasta) || {};
      var r = VIBE.takesAcervoTimeline.cruzar(p.clips || [], eventos.todos || []);
      if (r.erro) { ui.toast(r.erro, "erro"); return; }
      if (V !== viewRef || !aberturaAtual(g, viewRef)) { return; }
      abrirConferenciaTimeline(r, { pasta: viewRef.pasta, view: viewRef, geracao: g });
    })["catch"](function (e) { ui.toast(errMsg(e), "erro"); });
  }

  function abrirConferenciaTimeline(r, contexto) {
    var caixa = h("div", "tk-tlsel");
    var aceitos = {};   // chave -> ref (quase-matches vinculados pelo editor)
    function jaVinculado(k) {
      for (var i = 0; i < r.vinculados.length; i++) {
        if (chaveDeRefSel(r.vinculados[i]) === k) { return true; }
      }
      return false;
    }
    function totalAtual() {
      var n = r.vinculados.length, k;
      for (k in aceitos) { if (aceitos.hasOwnProperty(k)) { n++; } }
      return n;
    }
    var totalEl = txt("div", "tk-tlsel-total", "");
    function atualizarTotal() {
      var nomes = [], k;
      for (k in r.porAcervo) { if (r.porAcervo.hasOwnProperty(k)) { nomes.push(k); } }
      var n = totalAtual();
      totalEl.textContent = n + (n === 1 ? " take vinculado" : " takes vinculados") +
        (nomes.length ? " · acervos: " + nomes.join(", ") : "");
    }
    atualizarTotal();
    caixa.appendChild(totalEl);
    caixa.appendChild(txt("small", "tk-tlsel-nota",
      "Nada é analisado de novo e a timeline não é alterada — o acervo novo só referencia takes que já existem, com as tags deles."));
    if (r.quase.length) {
      caixa.appendChild(txt("div", "tk-tlsel-sec",
        r.quase.length + " quase-casaram (in/out mexidos) — você decide:"));
      r.quase.forEach(function (q) {
        var lin = h("div", "tk-tlsel-lin");
        lin.appendChild(txt("span", "",
          baseName(q.clip.orig) + " · " + fmtTC(q.clip.t0) + " na timeline · " +
          Math.round(q.fracao * 100) + "% do take"));
        var b = h("button", "btn-mini", "vincular mesmo assim");
        b.addEventListener("click", function () {
          var k = chaveDeRefSel(q.ref);
          if (aceitos[k]) {
            delete aceitos[k];
            b.classList.remove("ativo"); b.textContent = "vincular mesmo assim";
          } else if (jaVinculado(k)) {
            ui.toast("Esse take já está vinculado por outro clipe.", "info");
          } else {
            aceitos[k] = q.ref;
            b.classList.add("ativo"); b.textContent = "✓ vinculado";
          }
          atualizarTotal();
        });
        lin.appendChild(b);
        caixa.appendChild(lin);
      });
    }
    if (r.semNada.length) {
      caixa.appendChild(txt("div", "tk-tlsel-sec",
        r.semNada.length + " sem correspondência (material nunca decupado):"));
      r.semNada.forEach(function (c) {
        caixa.appendChild(txt("div", "tk-tlsel-lin",
          baseName(c.orig) + " · " + fmtTC(c.t0) + " na timeline"));
      });
    }
    if (r.avisosFala.length) {
      caixa.appendChild(txt("div", "tk-tlsel-sec", r.avisosFala.length +
        (r.avisosFala.length === 1 ? " clipe é fala" : " clipes são fala") +
        " — fala entra pela Produzir ▸ Fala, não por acervo de imagem."));
    }
    if (r.acervosPulados.length) {
      caixa.appendChild(txt("div", "tk-tlsel-sec",
        "Não consegui ler: " + r.acervosPulados.join(", ") + "."));
    }
    var campo = document.createElement("input");
    campo.type = "text"; campo.className = "tk-bib-inp";
    campo.placeholder = "Nome do acervo";
    caixa.appendChild(campo);
    var nomeEscolhido = "", referenciasEscolhidas = [];
    ui.modal({
      titulo: "Acervo da seleção da timeline", familia: "tea", corpoEl: caixa,
      ok: "Criar acervo", cancelar: "cancelar", unico: "acervo-timeline",
      validarOk: function () {
        if (!totalAtual()) {
          ui.toast("Nenhum take vinculado — aceite um quase-match ou refaça a seleção na timeline.", "erro");
          return false;
        }
        nomeEscolhido = String(campo.value || "").replace(/^\s+|\s+$/g, "");
        if (!nomeEscolhido) { ui.toast("Escreva o nome do acervo.", "erro"); return false; }
        referenciasEscolhidas = r.vinculados.slice();
        for (var k in aceitos) { if (aceitos.hasOwnProperty(k)) { referenciasEscolhidas.push(aceitos[k]); } }
        return true;
      },
      aoOk: function () {
        var nome = nomeEscolhido, referencias = referenciasEscolhidas.slice(), mem = {};
        try { mem = VIBE.ponte.lerMemoria() || {}; } catch (eMem) {}
        if (mem.acervos && mem.acervos[nome] && ui.perguntarAcervoExistente) {
          ui.perguntarAcervoExistente(nome, { takes: contagemAcervo(nome) }).then(function (escolha) {
            if (!escolha) { return; }
            if (escolha === "outro") { pedirNomeAcervoSelecao(referencias, nome, contexto); return; }
            executarAcervoSelecao(nome, escolha, referencias, contexto)["catch"](function () {});
          });
          return;
        }
        executarAcervoSelecao(nome, "refazer", referencias, contexto)["catch"](function () {});
      }
    });
  }

  // Validações comuns a "Criar acervo com a seleção" e "Adicionar a acervo
  // existente": ponte, projeto salvo, cards que sumiram da aba e Fala fora.
  // Devolve as referências de imagem prontas ou null (o aviso já foi dado).
  function referenciasDaSelecaoParaAcervo(paraSomar) {
    var refs = (V && V.selecionadosRefs) || [];
    if (!refs.length) {
      ui.toast(paraSomar ? "Marque um ou mais cards pelo botão + antes de adicionar a um acervo." :
        "Marque um ou mais cards pelo botão + antes de criar o acervo.", "info");
      return null;
    }
    if (!ponteOk() || !fs || !V.pasta) {
      ui.toast(paraSomar ? "Adicionar a um acervo existente precisa do Premiere aberto e do projeto salvo." :
        "Criar o acervo com a seleção precisa do Premiere aberto e do projeto salvo.", "erro");
      return null;
    }
    var resolvido = resolverTakesSelecionados(refs, V.takes || []);
    if (resolvido.faltantes) {
      ui.toast(resolvido.faltantes + (resolvido.faltantes === 1 ?
        " take marcado não está disponível nesta aba. " :
        " takes marcados não estão disponíveis nesta aba. ") +
        "Marque o lote de origem em Lotes usados ou tire esses cards da seleção.", "erro");
      return null;
    }
    var referencias = referenciasAcervoSelecionado(resolvido.takes);
    var falas = resolvido.takes.filter(function (t) { return t.origem === "fala"; }).length;
    if (falas) {
      ui.toast(falas + (falas === 1 ?
        " take de Fala ficou fora. Para usar a fala, vá em Produzir ▸ Fala." :
        " takes de Fala ficaram fora. Para usar a fala, vá em Produzir ▸ Fala."), "info");
    }
    if (!referencias.length) {
      VIBE.recusa.avisar(paraSomar ?
        "A seleção só tem Fala. Use Produzir ▸ Fala; nenhum acervo de imagem foi alterado." :
        "A seleção só tem Fala. Use Produzir ▸ Fala; nenhum acervo de imagem foi criado.",
        { tipo: "erro", destino: "montar-fala" });
      return null;
    }
    if (referencias.length !== resolvido.takes.length) {
      var esperadas = resolvido.takes.length - falas;
      if (referencias.length !== esperadas) {
        ui.toast("Um ou mais takes de imagem perderam a ligação com o acervo de origem. " +
          (paraSomar ? "Nada foi alterado." : "Nada foi criado."), "erro");
        return null;
      }
    }
    return referencias;
  }

  function criarAcervoDaSelecao() {
    var referencias = referenciasDaSelecaoParaAcervo(false);
    if (!referencias) { return; }
    pedirNomeAcervoSelecao(referencias, "", {
      pasta: V.pasta, view: V, geracao: V._geracao
    });
  }

  // ------------------------------------------ adicionar a acervo existente
  // Soma os takes marcados a um acervo criado com seleção. Quem grava é o mesmo
  // brain do "Criar acervo" (criar-selecao, modo somar); aqui o painel só escolhe
  // o alvo e manda o que é NOVO. Repetido é ignorado sem erro (pedido do editor).
  //
  // Chave idêntica à do brain (acervos.registrar_derivado_selecao._chave):
  // evento em caixa dobrada, caminho por _norm_caminho (barra do Windows vira /,
  // barra final some, caixa dobrada) e o quadro de entrada inteiro. Ref que o
  // brain descartaria (quadro ilegível) devolve null.
  function dobrarCaixa(s) { return String(s).toLowerCase().replace(/ß/g, "ss"); }
  function quadroInteiroDoBrain(v) {
    if (v === undefined) { return -1; }
    if (typeof v === "boolean") { return v ? 1 : 0; }
    if (typeof v === "number") { return isFinite(v) ? (v < 0 ? Math.ceil(v) : Math.floor(v)) : null; }
    if (typeof v === "string" && /^\s*[+\-]?\d+\s*$/.test(v)) { return parseInt(v, 10); }
    return null;
  }
  function chaveRefAcervo(ref) {
    if (!ref || typeof ref !== "object" || Array.isArray(ref)) { return null; }
    var quadro = quadroInteiroDoBrain(ref.inFrame);
    if (quadro === null) { return null; }
    var evento = ref.eventoIdOrigem === undefined ? "" : ref.eventoIdOrigem;
    var orig = String(ref.orig || "").replace(/\\/g, "/").replace(/\/+$/, "");
    return dobrarCaixa(evento) + "|" + dobrarCaixa(orig) + "|" + quadro;
  }

  // existentes = referencias[] do acervo alvo; selecao = refs de imagem marcadas.
  // Repetido dentro do próprio acervo conta uma vez (o brain também deduplica).
  function separarRefsNovas(existentes, selecao) {
    var doAcervo = {}, daSelecao = {}, r = { novas: [], totalAntes: 0, jaNoAcervo: 0,
      repetidasNaSelecao: 0, invalidas: 0 };
    (Array.isArray(existentes) ? existentes : []).forEach(function (ref) {
      var k = chaveRefAcervo(ref);
      if (k === null || doAcervo.hasOwnProperty("k" + k)) { return; }
      doAcervo["k" + k] = 1;
      r.totalAntes++;
    });
    (Array.isArray(selecao) ? selecao : []).forEach(function (ref) {
      var k = chaveRefAcervo(ref);
      if (k === null) { r.invalidas++; return; }
      if (doAcervo.hasOwnProperty("k" + k)) { r.jaNoAcervo++; return; }
      if (daSelecao.hasOwnProperty("k" + k)) { r.repetidasNaSelecao++; return; }
      daSelecao["k" + k] = 1;
      r.novas.push(ref);
    });
    return r;
  }

  function manifestoAceitaSoma(man) {
    return !!(man && typeof man === "object" && !Array.isArray(man) &&
      man.derivado_assunto === true && Array.isArray(man.referencias));
  }
  // mesmo caminho que o brain abre: absoluto como está, relativo à pasta do projeto
  function caminhoManifestoDoAcervo(pasta, valor) {
    if (typeof valor !== "string" || !valor.replace(/^\s+|\s+$/g, "")) { return ""; }
    if (/^(?:[a-zA-Z]:)?[\\\/]/.test(valor)) { return valor; }
    return String(pasta || "").replace(/[\\\/]+$/, "") + "/" + valor;
  }
  // só entram os acervos criados com seleção: é o único tipo que o brain aceita somar
  function acervosCriadosComSelecao(mem, pasta, ler) {
    var mapa = mem && mem.acervos, out = [], nome, caminho, man;
    if (!mapa || typeof mapa !== "object") { return out; }
    for (nome in mapa) {
      if (!mapa.hasOwnProperty(nome)) { continue; }
      caminho = caminhoManifestoDoAcervo(pasta, mapa[nome]);
      if (!caminho) { continue; }
      man = ler(caminho);
      if (!manifestoAceitaSoma(man)) { continue; }
      out.push({ nome: nome, manifesto: caminho, total: separarRefsNovas(man.referencias, []).totalAntes });
    }
    out.sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }); });
    return out;
  }

  function takesTxt(n) { return n + (n === 1 ? " take" : " takes"); }

  function somarAoAcervo(alvo, referencias, contexto) {
    if (!projetoDoContextoAindaAberto(contexto)) {
      ui.toast("O projeto mudou enquanto você escolhia o acervo. Nada foi adicionado; marque a seleção no projeto aberto e tente de novo.", "erro");
      return Promise.reject(new Error("o projeto mudou antes de somar"));
    }
    // relê o alvo AGORA: entre abrir o modal e confirmar, o acervo pode ter mudado
    var man = lerJson(alvo.manifesto);
    if (!manifestoAceitaSoma(man)) {
      ui.toast("Não consegui abrir “" + alvo.nome + "” para adicionar. Nada mudou.", "erro");
      return Promise.reject(new Error("acervo alvo ilegível"));
    }
    var marcados = referencias.length, conta = separarRefsNovas(man.referencias, referencias);
    if (!conta.novas.length) {
      ui.toast((marcados === 1 ? "O take já está em “" + alvo.nome + "”." :
        "Os " + marcados + " takes já estão em “" + alvo.nome + "”.") + " Nada mudou.", "info");
      return Promise.resolve({ adicionados: 0, ignorados: marcados, total: conta.totalAntes });
    }
    return rodarP3("criar-selecao", { pastaProjeto: contexto.pasta, nome: alvo.nome,
      modo: "somar", referencias: conta.novas }, null, contexto.pasta).then(function (r) {
      var total = Number((r.acervo || {}).referencias);
      if (!isFinite(total)) { total = conta.totalAntes + conta.novas.length; }
      var adicionados = Math.max(0, total - conta.totalAntes);
      var ignorados = Math.max(0, marcados - adicionados);
      var atual = projetoDoContextoAindaAberto(contexto);
      var aba = atual ? abaTakesNaTela() : null;
      if (atual && est && est.acao) { est.acao("takes adicionados ao acervo (" + adicionados + ")"); }
      ui.toast("“" + alvo.nome + "”: " + (adicionados === 1 ? "1 take adicionado" : adicionados + " takes adicionados") +
        (ignorados ? " · " + (ignorados === 1 ? "1 já estava e foi ignorado" :
          ignorados + " já estavam e foram ignorados") : "") +
        (atual ? "." : " no projeto anterior."), "ok");
      // a aba na tela se refaz: se o alvo é o acervo em uso, os takes novos aparecem
      if (aba) { VIBE.views.takes(aba._container, aba._ctx); }
      return { adicionados: adicionados, ignorados: ignorados, total: total };
    }, function (e) {
      ui.toast("Não adicionei os takes. " + errMsg(e), "erro");
      throw e;
    });
  }

  function escolherAcervoParaSomar(alvos, referencias, contexto) {
    if (!alvos.length) {
      ui.modal({ titulo: "Adicionar a acervo existente", familia: "tea", unico: "acervo-somar",
        corpo: "Este projeto ainda não tem acervo criado com seleção. Use “Criar acervo com a seleção” primeiro.",
        ok: "entendi", cancelar: false });
      return;
    }
    var caixa = h("div", ""), escolhido = null, grupo = "tk-somar-" + Date.now();
    caixa.appendChild(txt("div", "tk-bib-dica", "Só aparecem os acervos criados com seleção. Takes que já estão lá são ignorados."));
    alvos.forEach(function (a) {
      var lin = h("label", "bib-item");
      var radio = document.createElement("input");
      radio.type = "radio";
      radio.name = grupo;
      radio.addEventListener("change", function () { if (radio.checked) { escolhido = a; } });
      lin.appendChild(radio);
      var nomeEl = h("div", "bib-txt");
      // nome do acervo é dado do editor: só por textContent (txt), nunca innerHTML
      nomeEl.appendChild(txt("div", "bib-nome", a.nome));
      lin.appendChild(nomeEl);
      lin.appendChild(txt("span", "bib-n", takesTxt(a.total)));
      caixa.appendChild(lin);
    });
    ui.modal({
      titulo: "Adicionar a acervo existente", familia: "tea", unico: "acervo-somar",
      corpoEl: caixa, ok: "Adicionar " + takesTxt(referencias.length), cancelar: "cancelar",
      validarOk: function () {
        if (!escolhido) { ui.toast("Escolha o acervo que vai receber os takes.", "erro"); return false; }
        return true;
      },
      aoOk: function () { somarAoAcervo(escolhido, referencias, contexto)["catch"](function () {}); }
    });
  }

  function adicionarAoAcervoExistente() {
    var referencias = referenciasDaSelecaoParaAcervo(true);
    if (!referencias) { return; }
    var contexto = { pasta: V.pasta, view: V, geracao: V._geracao }, mem = {};
    try { mem = VIBE.ponte.lerMemoria() || {}; } catch (eMem) {}
    escolherAcervoParaSomar(acervosCriadosComSelecao(mem, contexto.pasta, lerJson), referencias, contexto);
  }

  function abrirBuscaPorImagem() {
    if (!ponteOk() || !fs || !V.memPath) { ui.toast("Buscar por imagem precisa do Premiere aberto e de uma decupagem salva", "erro"); return; }
    if (!exigirAcervo("buscar por imagem")) { return; }
    var selecionados = (V.eventosDescritores || []).slice();
    var caixa = h("div", ""), buscaNome = "", buscaFotos = [];
    var nome = document.createElement("input"); nome.className = "tk-bib-inp"; nome.placeholder = "nome do assunto (ex.: Carlos ou bolo)";
    var fotos = document.createElement("input"); fotos.type = "file"; fotos.multiple = true; fotos.accept = "image/*";
    // Só existe um modo na tela: procurar por semelhança. O modo "exatamente
    // esta pessoa" tinha um botão aqui que SEMPRE recusava, porque o
    // reconhecimento de rosto depende de pesos, licença e calibração que esta
    // instalação não tem. Um botão que nunca funciona ensina o editor a
    // desconfiar do painel, então ele saiu da tela — o motor continua inteiro
    // em brain/assunto_imagem_pessoa.py e continua barrado no
    // assunto_imagem_p3_cli.py. Para trazer o botão de volta basta resolver
    // pesos + licença + calibração e devolver a escolha dos dois modos aqui.
    caixa.appendChild(txt("div", "", "Procura nas prévias dos eventos marcados algo parecido com as fotos que você escolher. Pode demorar."));
    caixa.appendChild(nome); caixa.appendChild(fotos);
    ui.modal({titulo:"Buscar por imagem", corpoEl:caixa, ok:"Buscar", cancelar:"cancelar", familia:"tea",
      validarOk:function () {
        var i;
        buscaNome = nome.value.trim(); buscaFotos = [];
        for (i = 0; i < fotos.files.length; i++) { buscaFotos.push(fotos.files[i].path); }
        if (!buscaNome || !buscaFotos.length) { ui.toast("informe o nome e escolha pelo menos uma foto", "erro"); return false; }
        return true;
      }, aoOk:function () {
      var modo = "parecido";
      rodarP3("buscar", {modo:modo, eventos:eventosParaBusca({selecionados:selecionados}), fotos:buscaFotos,
        nome:buscaNome, cache_dir:env.join(V.pasta, "cache_assunto_imagem")}, function () {})
        .then(function (r) { mostrarResultadosP3(r, buscaNome, modo, selecionados); })["catch"](function (e) {
          ui.toast("não concluí a busca por imagem (" + errMsg(e) + ")", "erro");
        });
    }});
  }
  function revisarAssuntoPendenteP4(view) {
    var p = view.assuntoPendente || {}, man = lerJson(p.manifesto), assunto, ocorrencias, candidatos = [], i, o;
    assunto = ((((man || {}).anotacoes || {}).assuntos_nomeados || {})[p.assunto_uuid]);
    ocorrencias = assunto && assunto.ocorrencias instanceof Array ? assunto.ocorrencias : [];
    for (i = 0; i < ocorrencias.length; i++) {
      o = ocorrencias[i] || {};
      if (o.decisao === "aprovado" || o.decisao === "rejeitado") { continue; }
      candidatos.push({eventoId:o.eventoIdOrigem, manifesto:p.manifesto, orig:o.orig,
        inFrame:o.inFrame, outFrame:o.outFrame, score:o.score, quadroJustificativa:o.quadro,
        janelasVisiveis:o.janelasVisiveis, metodo:o.metodo});
    }
    if (!candidatos.length) { ui.toast("Não há candidatos pendentes para este assunto.", "info"); return; }
    mostrarResultadosP3({candidatos:candidatos, referencias_sha256:assunto.referencias_sha256 || [],
      modelo:assunto.modelo || {}, assunto_uuid:p.assunto_uuid}, assunto.nome || p.nome,
      assunto.tipo || p.tipo || "parecido", view.eventosDescritores || []);
  }
  function cruzarCandidatosP3(takes, candidatos) {
    var porChave = {}, visiveis = [], vistos = {}, i, t, c, k;
    candidatos = candidatos || [];
    for (i = 0; i < candidatos.length; i++) { porChave[chaveAssunto(candidatos[i].eventoId, candidatos[i].orig, candidatos[i].inFrame)] = candidatos[i]; }
    for (i = 0; i < (takes || []).length; i++) {
      t = takes[i]; delete t._p3Candidato;
      k = chaveAssunto(t.eventoId, t.origAbs || t.src, Math.round(Number(t["in"] || 0) * (t.eventoFps || 30)));
      c = porChave[k];
      if (c) {
        c.movimentoScore = t.score || 0; c.pilhaEfetiva = c.pilhaEfetiva || t.pilha; t._p3Candidato = c;
        if (!vistos[k]) { vistos[k] = 1; visiveis.push(c); }
      }
    }
    return { candidatos: ordenarCandidatos(visiveis), orfaos: candidatos.length - visiveis.length };
  }
  function mostrarResultadosP3(resultado, nome, modo, selecionados) {
    var cruzado = cruzarCandidatosP3(V.takes, resultado.candidatos || []), candidatos = cruzado.candidatos;
    V._p3 = {ativa:true, nome:nome, tipo:modo, selecionados:selecionados, candidatos:candidatos,
      referencias_sha256:resultado.referencias_sha256 || [], modelo:resultado.modelo || {}, decisoes:{},
      assunto_uuid:resultado.assunto_uuid || null};
    V._agrupar = false;
    aplicar();
    var avisoOrfaos = cruzado.orfaos ? " · " + cruzado.orfaos + " não " + (cruzado.orfaos === 1 ? "apareceu" : "apareceram") + " porque o take de origem não está disponível" : "";
    ui.toast(candidatos.length ? candidatos.length + " candidato(s) para revisar" + avisoOrfaos :
      (cruzado.orfaos ? "Encontrei " + cruzado.orfaos + ", mas os takes de origem não estão disponíveis" : "Não encontrei candidatos nestes eventos."),
      candidatos.length ? "info" : "erro");
  }
  function decisaoP3(t, decisao) {
    var c = t._p3Candidato, p = V._p3;
    if (!c || !p) { return; }
    p.decisoes[chaveAssunto(c.eventoId, c.orig, c.inFrame)] = {eventoIdOrigem:c.eventoId,orig:c.orig,inFrame:c.inFrame,decisao:decisao,decididoEm:Date.now()};
    salvarRevisaoP3();
  }
  function salvarRevisaoP3() {
    var p = V._p3;
    if (!p) { return; }
    enfileirar(function () {
      var ds = [], k;
      for (k in p.decisoes) { if (p.decisoes.hasOwnProperty(k)) { ds.push(p.decisoes[k]); } }
      return rodarP3("decidir", {pastaProjeto:V.pasta,nome:p.nome,tipo:p.tipo,assunto_uuid:p.assunto_uuid,
        candidatos:p.candidatos,decisoes:ds,referencias_sha256:p.referencias_sha256,modelo:p.modelo})
        .then(function (r) {
          p.assunto_uuid = r.assunto_uuid;
          if (r.acervo && !p._acervoOferecido) { p._acervoOferecido = true; oferecerAcervoP3(r.acervo); }
          if (Object.keys(p.decisoes).length >= p.candidatos.length && VIBE.ponte.salvarMemoria) {
            VIBE.ponte.salvarMemoria({assunto_pendente:{estado:"concluido"}});
          }
          aplicar();
        });
    })
      ["catch"](function (e) { ui.toast("não consegui guardar esta decisão (" + errMsg(e) + ")", "erro"); });
  }
  function aprovarTodosP3() {
    var p = V._p3, confirmar = function () {
      var i, c; for (i = 0; i < p.candidatos.length; i++) { c = p.candidatos[i]; p.decisoes[chaveAssunto(c.eventoId,c.orig,c.inFrame)] = {eventoIdOrigem:c.eventoId,orig:c.orig,inFrame:c.inFrame,decisao:"aprovado",decididoEm:Date.now()}; }
      salvarRevisaoP3();
    };
    if (p && p.tipo === "pessoa") { ui.modal({titulo:"Confirmar pessoas",corpo:"Você revisou cada provável pessoa? Aprovar todos inclui todos os candidatos mostrados.",ok:"Aprovar todos",cancelar:"voltar",familia:"lar",aoOk:confirmar}); }
    else if (p) { confirmar(); }
  }
  function oferecerAcervoP3(acervo) {
    var caixa = h("div", ""); caixa.appendChild(txt("div", "", "Acervo derivado “" + acervo.nome + "” pronto com " + acervo.referencias + " referência(s). Ele ainda não está em uso."));
    var usar = h("button", "btn cta", "Usar este acervo agora"); caixa.appendChild(usar);
    usar.addEventListener("click", function () { rodarP3("ativar", {pastaProjeto:V.pasta,acervo:acervo}).then(function () { ui.toast("Este acervo agora está ativo.", "ok"); })["catch"](function (e) { ui.toast("não consegui ativar o acervo (" + errMsg(e) + ")", "erro"); }); });
    ui.modal({titulo:"Acervo derivado pronto",corpoEl:caixa,ok:"continuar revisando",cancelar:false,familia:"tea"});
  }

  function cardEl(t) {
    var card = h("div", "tk-card");
    if (V.usadosVisiveis && t._usado) {
      card.classList.add("tk-usado");
      var selo = txt("div", "tk-usado-selo", "✓ Usado nessa sequência");
      if ((t._usadoSeqs || []).length) { selo.setAttribute("title", "usado em: " + t._usadoSeqs.join(", ")); }
      card.appendChild(selo);
    }
    // "✓ Usado em outra sequência" = está em OUTRA sequência do projeto. Mesma
    // classe/cor/outline do selo de "usado" (spec §F2.1); hover lista as seqs.
    if (V.usadosVisiveis && t._usadoGeral) {
      card.classList.add("tk-usado");
      var seloG = txt("div", "tk-usado-selo", "✓ Usado em outra sequência");
      seloG.setAttribute("title", "usado em: " + (t._usadoSeqs || []).join(", "));
      card.appendChild(seloG);
    }
    // mídia offline (HD trocou de letra / pasta mudou): selo âmbar; o relink
    // fica na faixa acima da grade e no clique do próprio take
    if (t._midiaOffline) {
      card.classList.add("tk-offline");
      var seloOff = txt("div", "tk-offline-selo", "⚠ mídia offline");
      seloOff.setAttribute("title", "não achei no disco: " + (t.origAbs || t.videoRaw || t.src));
      card.appendChild(seloOff);
    } else if (t._proxyOffline) {
      // wp9: o original está lá; o proxy sumiu — toca pesado, Diretor não analisa
      card.classList.add("tk-proxy-off");
      var seloPx = txt("div", "tk-offline-selo tk-proxy-off-selo", "⚠ proxy fora do lugar");
      seloPx.setAttribute("title", "não achei o proxy no disco: " + (t.proxyAbs || ""));
      card.appendChild(seloPx);
    }
    var strip = h("div", "tk-strip");
    var film = h("div", "tk-film");
    var mock = prepararFilmeSprite(strip, film, t);
    var pf = clamp(t.peak_frac || 0, 0, 1);
    var k0 = clamp(Math.round(pf * 11), 0, 11);
    var dur = t.out - t.in;
    frameStyle(film, k0, mock);
    strip.appendChild(film);

    var badge = h("span", "tk-badge tk-b-" + PILHA[t.pilha].cls, PILHA[t.pilha].sim + " " + PILHA[t.pilha].curto);
    strip.appendChild(badge);
    var refUI = refTakeV2(t), chaveUI = chaveRefUI(refUI);
    var escolhido = !!V._selecionados[chaveUI];
    var sel = h("button", "tk-sel" + (escolhido ? " on" : ""), escolhido ? "✓" : "+");
    sel.setAttribute("title", escolhido ? "tirar take da seleção" : "selecionar este take");
    sel.setAttribute("aria-pressed", escolhido ? "true" : "false");
    if (escolhido) { card.classList.add("tk-selecionado"); }
    sel.addEventListener("click", function (ev) {
      ev.stopPropagation();
      if (V._selecionados[chaveUI]) {
        delete V._selecionados[chaveUI];
        V.selecionadosRefs = V.selecionadosRefs.filter(function (ref) { return chaveRefUI(ref) !== chaveUI; });
        escolhido = false;
      } else {
        V._selecionados[chaveUI] = 1;
        V.selecionadosRefs.push(refUI);
        escolhido = true;
      }
      card.classList.toggle("tk-selecionado", escolhido);
      sel.classList.toggle("on", escolhido);
      sel.textContent = escolhido ? "✓" : "+";
      sel.setAttribute("title", escolhido ? "tirar take da seleção" : "selecionar este take");
      sel.setAttribute("aria-pressed", escolhido ? "true" : "false");
      salvarSnapshot(V);
      atualizarBotaoAcervoSelecao();
      publicarSelecao(V);
    });
    strip.appendChild(sel);
    if (VIBE.diretorAncorasUI && VIBE.diretorAncorasUI.ativo() &&
        t.origem === "movimento" && t.pilha !== "lixo") {
      var ancoraTake = { acervo: String(t.evento || ""),
        orig: String(t.origAbs || t.videoRaw || t.src || ""), "in": Number(t["in"]) };
      if (ancoraTake.orig && isFinite(ancoraTake["in"])) {
        var ancoraBtn = h("button", "tk-ancora", "Fixar neste drop");
        ancoraBtn.type = "button"; ancoraBtn._ancoraTake = ancoraTake;
        var ancoraLigada = mesmaAncoraDiretor(
          ancoraAtualDiretor(VIBE.diretorAncorasUI.estado()), ancoraTake);
        ancoraBtn.classList.toggle("on", ancoraLigada);
        ancoraBtn.textContent = ancoraLigada ? "✓ Fixado" : "Fixar neste drop";
        ancoraBtn.setAttribute("aria-pressed", ancoraLigada ? "true" : "false");
        ancoraBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (!VIBE.diretorAncorasUI.escolher(ancoraTake)) {
            ui.toast("Não consegui identificar este take para o drop.", "erro");
          }
        });
        strip.appendChild(ancoraBtn);
      }
    }
    var ph = h("div", "tk-ph"); ph.style.left = (pf * 100) + "%"; strip.appendChild(ph);
    var tc = h("span", "tk-tc", fmtTC(pf * dur)); strip.appendChild(tc);

    // ver na timeline (hover)
    var ver = h("button", "tk-ver", icons.svg("takes", 12));
    ver.setAttribute("title", "ver na timeline (DECUPADO)");
    ver.addEventListener("click", function (ev) { ev.stopPropagation(); verNaTimeline(t); });
    strip.appendChild(ver);

    // armar troca (hover) — vai pra aba Livre pra trocar por ESTE take
    if (podeArmarTroca(t)) {
      var troca = h("button", "tk-troca", icons.svg("trocar", 12));
      troca.setAttribute("title", "trocar por este take (leva pra aba Livre)");
      troca.addEventListener("click", function (ev) { ev.stopPropagation(); armarTroca(t); });
      strip.appendChild(troca);
    }

    // reclassificacao (hover) — so pra takes de movimento (fala vem da narrativa)
    if (t.origem === "movimento") {
      var rc = h("div", "tk-reclass");
      PILHA_ORDEM.forEach(function (p) {
        var b = h("button", "tk-rc tk-rc-" + PILHA[p].rc + (t.pilha === p ? " on" : ""), PILHA[p].sim);
        b.setAttribute("title", "mandar pra " + PILHA[p].lbl);
        b.addEventListener("click", function (ev) { ev.stopPropagation(); reclassificar(t, p, card); });
        rc.appendChild(b);
      });
      strip.appendChild(rc);
      card._rc = rc;
    }
    card._badge = badge;

    // hover-scrub
    strip.addEventListener("mousemove", function (e) {
      if (strip.getAttribute("data-player")) { return; }
      var r = strip.getBoundingClientRect();
      var f = clamp((e.clientX - r.left) / r.width, 0, 1);
      var k = clamp(Math.floor(f * 12), 0, 11);
      frameStyle(film, k, mock);
      ph.style.left = (f * 100) + "%";
      tc.textContent = fmtTC(f * dur);
    });
    strip.addEventListener("mouseleave", function () {
      if (strip.getAttribute("data-player")) { return; }
      frameStyle(film, k0, mock);
      ph.style.left = (pf * 100) + "%";
      tc.textContent = fmtTC(pf * dur);
    });

    // clique = player; duplo-clique = abre no DECUPADO
    var clickT = null;
    strip.addEventListener("click", function () {
      if (clickT) { return; }
      clickT = setTimeout(function () { clickT = null; abrirPlayer(strip, t); }, 240);
    });
    strip.addEventListener("dblclick", function () {
      if (clickT) { clearTimeout(clickT); clickT = null; }
      verNaTimeline(t);
    });
    card.appendChild(strip);

    // meta
    var meta = h("div", "tk-meta");
    var esq = h("span", "tk-src", baseName(t.src) + " · take " + (t._idx || 1));
    meta.appendChild(esq);
    if (t.origem === "fala") { meta.appendChild(h("span", "tk-fala", "fala")); }
    if (detectarSubtipo(t) === "drone") { meta.appendChild(h("span", "tk-subtipo", "drone")); }
    if (t.evento) { meta.appendChild(txt("span", "tk-evento-badge", t.evento)); }   // nome do usuário → textContent
    if (t.procedencia) {
      var procTake = txt("span", "tk-procedencia " + t.procedencia.tipo, t.procedencia.rotulo);
      procTake.setAttribute("title", t.procedencia.detalhe || t.procedencia.rotulo);
      meta.appendChild(procTake);
    }
    meta.appendChild(h("span", "tk-num", fmtDur(dur) + " · " + fmtScore(t.score)));
    card.appendChild(meta);
    if (t._p3Candidato) {
      var revisao = h("div", "tk-meta");
      revisao.appendChild(h("span", "tk-src", "confiança da imagem: " + fmtScore(Number(t._p3Candidato.score || 0) * 10)));
      var aprovar = h("button", "btn-mini", "Aprovar");
      var rejeitar = h("button", "btn-mini", "Rejeitar");
      aprovar.addEventListener("click", function (ev) { ev.stopPropagation(); decisaoP3(t, "aprovado"); });
      rejeitar.addEventListener("click", function (ev) { ev.stopPropagation(); decisaoP3(t, "rejeitado"); });
      revisao.appendChild(aprovar); revisao.appendChild(rejeitar); card.appendChild(revisao);
    }
    return card;
  }

  function atualizarBadge(card, t) {
    card._badge.className = "tk-badge tk-b-" + PILHA[t.pilha].cls;
    card._badge.textContent = PILHA[t.pilha].sim + " " + PILHA[t.pilha].curto;
    if (card._rc) {
      Array.prototype.forEach.call(card._rc.querySelectorAll(".tk-rc"), function (b, i) {
        b.classList.toggle("on", PILHA_ORDEM[i] === t.pilha);
      });
    }
  }

  // ---------------------------------------------------------------- reclassificar
  function refTakeV2(t) {
    var fps = Number(t && t.eventoFps) || 30;
    return { v: 2, eventoId: (t && (t._eventoIdOrigem || t.eventoId)) || "",
      orig: (t && (t.origAbs || t.src)) || "",
      inFrame: Math.round(Number(t && t["in"] || 0) * fps),
      src: (t && t.src) || "" };
  }
  VIBE.refTakeV2 = refTakeV2;

  function resolverTakesSelecionados(refs, takes) {
    var porChave = {}, usados = {}, out = [], faltantes = 0;
    (takes || []).forEach(function (t) { porChave[chaveRefUI(refTakeV2(t))] = t; });
    (refs || []).forEach(function (ref) {
      var chave = chaveRefUI(ref), take = porChave[chave];
      if (!take) { faltantes++; return; }
      if (!usados[chave]) { usados[chave] = 1; out.push(take); }
    });
    return { takes: out, faltantes: faltantes };
  }

  function referenciasAcervoSelecionado(takes) {
    var out = [];
    (takes || []).forEach(function (t) {
      if (t.origem === "fala") { return; }
      var ref = refTakeV2(t), manifesto = String(t.eventoManifesto || "");
      if (!ref.eventoId || !ref.orig || !manifesto) { return; }
      out.push({ eventoIdOrigem: ref.eventoId, orig: ref.orig,
        inFrame: ref.inFrame, manifestoOrigem: manifesto });
    });
    return out;
  }

  VIBE.takesAcervoSelecao = {
    resolver: resolverTakesSelecionados,
    referencias: referenciasAcervoSelecionado
  };
  // exposto para contrato de teste (mesmo padrão de VIBE.takesDebug): o fluxo do
  // acervo derivado precisa ser exercitável sem montar a aba inteira, porque a
  // regra que ele protege é justamente "a aba pode ter se remontado".
  VIBE.takesDebug.acervoSelecao = {
    pedirNome: pedirNomeAcervoSelecao,
    executar: executarAcervoSelecao
  };
  VIBE.takesDebug.acervoExistente = {
    chave: chaveRefAcervo,
    separar: separarRefsNovas,
    listar: acervosCriadosComSelecao,
    somar: somarAoAcervo,
    escolher: escolherAcervoParaSomar
  };

  function reclassificar(t, nova, card) {
    if (t.pilha === nova) { return; }
    var g = geracao, view = V;
    var antiga = t.pilha;
    t.pilha = nova;                 // otimista: filtro, facetas e pool mudam na hora
    aplicar(true);

    if (!ponteOk()) {
      est.acao("reclassificou 1 take → " + PILHA[nova].lbl + " (demo)");
      ui.toast("reclassificado (demo) · no Premiere isso grava na memória", "info");
      return;
    }
    var override = refTakeV2(t);
    override.pilha = nova;
    var manifestoDoTake = t.eventoManifesto || view.movPath;
    var memoriaDoTake = t.eventoMemPath || view.memPath;
    enfileirar(function () {
      return py(cfg.BRAIN + "/reclassificar.py",
        ["--manifest", manifestoDoTake, "--memoria", memoriaDoTake,
          "--set-json", JSON.stringify(override)]);
    })
      .then(function () {
        if (!aberturaAtual(g, view)) { return; }
        est.acao("reclassificou 1 take → " + PILHA[nova].lbl);
        ui.toast("take → " + PILHA[nova].lbl + " · gravado na memória", "ok");
      })["catch"](function (e) {
        if (!aberturaAtual(g, view)) { return; }
        t.pilha = antiga;
        aplicar(true);
        ui.toast("não gravou a reclassificação (" + errMsg(e) + ")", "erro");
      });
  }

  // ---------------------------------------------------------------- playback do take
  // O player <video> do painel morreu (o CEF não decodifica ProRes/codec de
  // câmera: tela preta com áudio, proporção quebrada — reclamação do editor
  // 09/jul). Clique = abrir o take no SOURCE MONITOR do Premiere com in/out
  // já marcados: qualidade nativa, zero conversão. O hover-scrub continua
  // nos sprites dos cards.
  function abrirPlayer(strip, t) {
    if (!ponteOk()) {
      ui.toast("no Premiere: abre o take no Source Monitor com in/out marcados", "info");
      return;
    }
    var g = geracao, view = V;
    var alvo = String(t.origAbs || t.videoRaw || t.src).replace(/\\/g, "/");
    // Take de ACERVO trazido (lazy): o "Trazer" não importa nada, então
    // takesAbrirNoSource não acha projectItem e cai em openFilePath, que abre o
    // arquivo INTEIRO, SEM in/out (jsx/takes.jsx). Foi o que o editor viu no CLIENTE
    // LEGADO: sprite com o corte certo, Source com o clipe inteiro. Marcar in/out
    // exige o item no projeto, então o clique simples usa o MESMO import por-take
    // do duplo-clique (idempotente: clicar de novo não duplica).
    var deAcervo = !!t.eventoManifesto;
    // wp9: o proxy anexa em silêncio quando não existe (jsx/takes.jsx pula o
    // attach) — aqui o editor fica sabendo UMA vez por sessão, sem travar
    if (t._proxyOffline && !_avisouProxyForaDoLugar) {
      _avisouProxyForaDoLugar = true;
      ui.toast("O proxy deste take está fora do lugar — vai tocar no original (mais pesado). " +
        "Gere ou localize em Produzir › PROXY.", "info");
    }
    var fn = deAcervo ? "takesImportarEAbrirNoSource" : "takesAbrirNoSource";
    var args = [alvo, String(t.in || 0), String(t.out || 0)];
    if (deAcervo) {
      args.push(String(t.evento || "acervo"), String(t.proxyAbs || "").replace(/\\/g, "/"));
    }
    jsx(fn, args)
      .then(function (msg) {
        if (aberturaAtual(g, view)) { ui.toast("no Source Monitor — in/out do take marcados" + avisoProxy(msg), avisoProxy(msg) ? "info" : "ok"); }
      })
      ["catch"](function (e) {
        if (!aberturaAtual(g, view)) { return; }
        if (tratarErroOffline(view, t, e)) { return; }
        ui.toast("não abriu no Source (" + errMsg(e) + ")", "erro");
      });
  }

  // O jsx devolve "· proxy=ok|falhou|sumido" no fim do OK do import por-take.
  // Só o que NÃO anexou vira aviso — o editor descobre na hora, não na timeline.
  function avisoProxy(msg) {
    var m = /proxy=(\w+)/.exec(String(msg || ""));
    if (!m || m[1] === "ok") { return ""; }
    return m[1] === "sumido" ? " · proxy do acervo não está no disco — vai tocar no original"
      : " · o Premiere não aceitou o proxy — vai tocar no original";
  }

  // ---------------------------------------------------------------- ver/abrir na timeline
  function reciboTimeline(msg, prefixo) {
    var cru = String(msg || "").replace(prefixo, "").replace(/^\|/, "");
    try { return JSON.parse(cru); } catch (e) { return {}; }
  }

  function verNaTimeline(t) {
    var infoEvento = t.evento && V.eventos ? V.eventos[t.evento] : null;
    var seq = (t.origem === "fala") ? "DECUPADO_FALA" :
      (t.eventoSeqNome || (infoEvento && infoEvento.seqNome) || baseMovimento());
    if (!ponteOk()) {
      ui.toast("no Premiere isso seleciona e centra o take na sequência " + seq, "info");
      return;
    }
    var g = geracao, view = V;
    var originalBusca = String(t.origAbs || t.src || t.videoRaw).replace(/\\/g, "/");
    var proxyBusca = String(t.proxyAbs || "").replace(/\\/g, "/");
    jsx("takesVerNaTimeline", [seq, originalBusca, t.in, proxyBusca, t.out])
      .then(function (msg) {
        if (!aberturaAtual(g, view)) { return; }
        if (msg.indexOf("OK_NAO_ACHADO") === 0) {
          var naoAchado = reciboTimeline(msg, /^OK_NAO_ACHADO/);
          var aviso = naoAchado.aviso || "";
          var original = String(t.origAbs || t.videoRaw || t.src).replace(/\\/g, "/");
          // Acervo trazido (lazy): o take não está em nenhuma sequência porque
          // NADA foi importado no "Trazer". Duplo-clique importa SÓ este arquivo
          // no bin DECUPAGEM/<acervo> (com o proxy do acervo, se houver) e abre no
          // Source. Segundo duplo-clique não duplica (a JSX acha o item primeiro).
          if (t.eventoManifesto) {
            est.acao("importando o take do acervo e abrindo no Source");
            var nomeBinAcervo = String(t.evento || "acervo");
            var proxyAbs = String(t.proxyAbs || "").replace(/\\/g, "/");
            jsx("takesImportarEAbrirNoSource",
              [original, String(t.in || 0), String(t.out || 0), nomeBinAcervo, proxyAbs])
              .then(function (msg) {
                if (aberturaAtual(g, view)) { ui.toast("take importado — está no Source Monitor" + avisoProxy(msg), avisoProxy(msg) ? "info" : "ok"); }
              })
              ["catch"](function (e) {
                if (!aberturaAtual(g, view)) { return; }
                if (tratarErroOffline(view, t, e)) { return; }
                ui.toast("não consegui importar este take (" + errMsg(e) + ")", "erro");
              });
            return;
          }
          est.acao("take não está em nenhuma sequência; procurando o original");
          jsx("takesAbrirNoSource", [original, String(t.in || 0), String(t.out || 0)])
            .then(function () {
              if (aberturaAtual(g, view)) {
                ui.toast("não achei este take em nenhuma sequência — abri o original no Source Monitor" +
                  (aviso ? " · " + aviso : ""), "info");
              }
            })
            ["catch"](function () {
              if (aberturaAtual(g, view)) {
                ui.toast("não achei este take em nenhuma sequência nem consegui abrir o original no Source Monitor", "erro");
              }
            });
          return;
        }
        if (msg.indexOf("OK_ACHADO") === 0) {
          var achado = reciboTimeline(msg, /^OK_ACHADO/);
          est.acao("ver na timeline: take de " + baseName(t.src));
          ui.toast("take localizado na sequência " + (achado.sequenciaNome || seq), achado.aviso ? "info" : "ok");
          return;
        }
        if (msg.indexOf("OK_AVISO") === 0) {
          est.acao("ver na timeline: take de " + baseName(t.src));
          ui.toast(msg.replace(/^OK_AVISO\|?/, "") || "take selecionado com aviso", "info");
          return;
        }
        est.acao("ver na timeline: take de " + baseName(t.src));
        ui.toast(msg || "take na timeline", "ok");
      })
      ["catch"](function (e) {
        if (aberturaAtual(g, view)) { ui.toast("não abriu na timeline (" + errMsg(e) + ")", "erro"); }
      });
  }

  // ---------------------------------------------------------------- rodape: reorganizar
  var ORDEM_LEIGO = { cronologica: "cronológica (como foi gravado)", score: "por nota", tema: "por tema" };
  function rotuloOrdemLeigo(ordem) { return ORDEM_LEIGO[ordem] || String(ordem || "cronológica"); }
  function takesDoEventoAtivo(lista, movPath) {
    return (lista || []).filter(function (t) {
      return t.origem === "movimento" && (!t.eventoManifesto || t.eventoManifesto === movPath);
    });
  }
  VIBE.takesDoEventoAtivo = takesDoEventoAtivo;
  function evidenciasCorDaLista(lista) {
    return (lista || []).map(function (t) {
      return { orig: t.origAbs || t.videoRaw || t.src, proxy: t.proxyAbs || null,
        sprite: t.spriteAbs || null, "in": Number(t["in"] || 0), out: Number(t.out || 0),
        fps: Number(t.eventoFps || 30) || 30,
        local: t.local, sujeito: t.sujeito, cena: t.cena, framing: t.framing,
        balde: t.balde, movimento_motivado: t.movimento_motivado,
        peak_frac: t.peak_frac, tema: t.tema, subtipo: t.subtipo, gente: t.gente,
        foco: t.foco, camera: t.camera, mov_tags: t.mov_tags,
        motion_type: t.motion_type };
    });
  }
  function evidenciasCorDoDisco(pasta) {
    if (!pasta) { return []; }
    var salvo = lerSnapshot();
    var view = { eventosSalvos: salvo.eventos || [],
      eventosDefinidos: !!salvo.eventosDefinidos,
      eventosConfirmados: !!salvo.eventosConfirmados };
    try { return evidenciasCorDaLista(carregarReal(pasta, view)); }
    catch (e) { return []; }
  }
  VIBE.takesDebug.evidenciasCorDoDisco = evidenciasCorDoDisco;
  VIBE.takesEvidenciasCor = function () {
    if (V && V.takes instanceof Array && V.takes.length) {
      return evidenciasCorDaLista(V.takes);
    }
    // A correção pode ser acionada antes de o editor visitar a aba Takes. As
    // tags pertencem ao acervo, não à tela: recarregue a fonte ativa do disco.
    var pasta = VIBE.ponte && VIBE.ponte.pastaTrabalho ? VIBE.ponte.pastaTrabalho() : null;
    return evidenciasCorDoDisco(pasta);
  };

  // item 9: pré-voo leigo com confirmar/cancelar antes de tocar na timeline
  function reorganizar(btn) {
    if (!exigirAcervo("reorganizar a timeline")) { return; }
    if (!ponteOk()) {
      ui.toast("Reorganizar monta as tracks V4–V1 no Premiere com as pilhas atuais — precisa dele aberto", "info");
      return;
    }
    if (!V.movPath) { ui.toast("sem manifest de movimento pra reorganizar", "erro"); return; }
    var outXml = env.join(V.pasta, baseMovimento() + "_RECLASS.xml");
    var seqNome = String(outXml).replace(/^.*[\\/]/, "").replace(/_RECLASS\.xml$/i, "");
    var ordem = ((lerJson(V.memPath) || {}).config || {}).ordem || "cronologica";  // ⚙
    // conta SÓ o evento ativo: Reorganizar mexe na sequência do ativo (V.movPath),
    // então o pré-voo não pode prometer os takes dos outros eventos marcados.
    var n = takesDoEventoAtivo(V.takes, V.movPath).length;
    ui.modal({
      titulo: "Reorganizar timeline",
      corpoHtml: "vou reorganizar a sequência <b>" + seqNome + "</b> com <b>" + n + "</b> take" +
        (n === 1 ? "" : "s") + " na ordem <b>" + rotuloOrdemLeigo(ordem) + "</b>.",
      ok: "Reorganizar", cancelar: "cancelar", familia: "tea",
      aoOk: function () { reorganizarConfirmado(btn, outXml, ordem); }
    });
  }
  function reorganizarConfirmado(btn, outXml, ordem) {
    var g = geracao, view = V;
    btn.setAttribute("disabled", "1"); var txt = btn.textContent; btn.textContent = "reorganizando…";
    // espera as reclassificacoes pendentes escreverem antes de regerar o XML
    enfileirar(function () {
        return py(cfg.BRAIN + "/reclassificar.py",
          ["--manifest", view.movPath, "--memoria", view.memPath, "--reorganizar", "--saida", outXml, "--ordem", ordem],
          function (k, n) {
            if (aberturaAtual(g, view)) { btn.textContent = "reorganizando " + k + "/" + n; }
          });
    })
      .then(function (resumo) {
        if (!aberturaAtual(g, view)) { return null; }
        var xml = (resumo && resumo.xml) || outXml;
        return jsx("takesImportarXml", [xml]);
      })
      .then(function () {
        if (!aberturaAtual(g, view)) { return; }
        est.acao("reorganizou a timeline (DECUPADO)");
        ui.toast("timeline reorganizada · " + env.atalhoDesfazer() + " desfaz a importação", "ok");
      })["catch"](function (e) {
        if (!aberturaAtual(g, view)) { return; }
        ui.toast("não reorganizei a timeline (" + errMsg(e) + ")", "erro");
      })
      .then(function () {
        if (aberturaAtual(g, view)) { btn.removeAttribute("disabled"); btn.textContent = txt; }
      });
  }

  // ---------------------------------------------------------------- rodape: usar como pool
  function usarComoPool() {
    if (!exigirAcervo("criar a pool")) { return; }
    if (!V.lista.length) {
      // mesma lei da tela vazia: só ofereço limpar quando limpar resolve
      var ligados = rotulosFiltrosAtivos();
      VIBE.recusa.avisar("nenhum take no filtro atual pra virar pool", {
        tipo: "erro",
        rotulo: ligados.length ? "Limpar os filtros" : "",
        aoAgir: ligados.length ? function () { limparFiltros(); } : null
      });
      return;
    }
    var nome = nomeDaPool();
    // Ref v2 usa manifesto + original + frame. Nome e src ficam so para exibicao;
    // ref antiga sem evento segue valida e resolve contra o ativo na Livre.
    // a Livre usa B-roll (movimento). A fala fica FORA da pool DE PROPÓSITO (spec
    // §4.2/§13): em vez de entrar e ser descartada calada lá na frente, é excluída
    // aqui e o editor é avisado.
    var soMov = V.lista.filter(function (t) { return t.origem === "movimento"; });
    var nFala = V.lista.length - soMov.length;
    if (!soMov.length) {
      // mesma decisão do acervo da seleção: fala não vira pool, e o lugar dela
      // é a etapa 6 da linha, Produzir ▸ Fala — o aviso leva pra lá em vez de só recusar.
      VIBE.recusa.avisar("essa seleção só tem fala — a Livre usa B-roll (movimento), então não virou pool",
        { tipo: "erro", destino: "montar-fala" });
      return;
    }
    if (nFala > 0) { ui.toast(nFala + (nFala === 1 ? " fala ficou" : " falas ficaram") + " de fora — a Livre usa B-roll (movimento)", "info"); }
    var refs = soMov.map(function (t) { return refTakeV2(t); });

    // persiste na memoria do projeto (secao ADITIVA pools_usuario[])
    if (env.isCEP && fs && V.memPath) {
      try {
        var mem = lerJson(V.memPath) || {};
        if (!(mem.pools_usuario instanceof Array)) { mem.pools_usuario = []; }
        mem.pools_usuario.push({ nome: nome, criado: Date.now(), n: refs.length, filtros: snapshotFiltros(), takes: refs });
        if (!VIBE.ponte || !VIBE.ponte.salvarMemoria) { throw new Error("ponte indisponível"); }
        VIBE.ponte.salvarMemoria({ pools_usuario: mem.pools_usuario });
      } catch (e) {
        ui.toast("não consegui salvar a pool no projeto — confira espaço em disco", "erro");
        return;
      }
    }
    // publica no estado central (a aba Livre le daqui como chip)
    try {
      var pools = (est.dados().pools || []).slice();
      pools.push({ simbolo: "", nome: nome, count: refs.length });
      est.set("pools", pools);
    } catch (e2) {}
    est.patch({ pool: { simbolo: "", nome: nome, tipo: "usuario", pilha: null, count: refs.length } });
    est.acao("pool \"" + nome + "\" criada (" + refs.length + ")");
    ui.toast("pool \"" + nome + "\" salva · aparece na aba Livre", "ok");
  }
  function snapshotFiltros() {
    var o = { busca: V.busca || "" };
    for (var k in V.filtros) { if (V.filtros[k] && V.filtros[k].length) { o[k] = V.filtros[k].slice(); } }
    return o;
  }
  function juntarAssuntosP3(takes, assuntos, fps) {
    var indice = {}, usados = {}, out = [], orfas = [], i, j, a, o, t, k, copia;
    for (i = 0; i < (assuntos || []).length; i++) {
      a = assuntos[i] || {};
      for (j = 0; j < (a.ocorrencias || []).length; j++) {
        o = a.ocorrencias[j] || {};
        if (o.decisao !== "aprovado") { continue; }
        k = chaveAssunto(o.eventoIdOrigem, o.orig, o.inFrame);
        if (!indice[k]) { indice[k] = []; }
        indice[k].push(a.assunto_uuid || a.uuid);
      }
    }
    for (i = 0; i < (takes || []).length; i++) {
      t = takes[i]; copia = {}; for (k in t) { if (t.hasOwnProperty(k)) { copia[k] = t[k]; } }
      k = chaveAssunto(t.eventoId, t.orig, Math.round(Number(t["in"] || 0) * (fps || t.eventoFps || 30)));
      copia.assuntos = indice[k] || []; if (indice[k]) { usados[k] = true; } out.push(copia);
    }
    for (k in indice) { if (indice.hasOwnProperty(k) && !usados[k]) { orfas.push(k); } }
    return {takes:out,orfas:orfas};
  }
  VIBE.assuntoImagemP3 = { ordenar: ordenarCandidatos, juntar: juntarAssuntosP3,
    passaAssunto: passaAssunto, rotulos: rotulosAssunto, eventosParaBusca: eventosParaBusca,
    serializar: enfileirar, cruzar: cruzarCandidatosP3 };
})();
