/* DECUPA.VIDEO v4 — portas.js (Fase F)
   Portas dos painéis de origem: Enquadrar e Transições. Registra VIBE.tools.enquadrar
   e VIBE.tools.transicoes (nav.js chama VIBE.tools[id](container, ferrObj)).

   Enquadrar (família lar): 3 cards glass de ação (altura c/ sub-toggle "só a
   seleção", mosaico N×1, inverter) + pan rápido ◀ ● ▶. Resultados leigos com
   "ver detalhes" e aviso do "Ajustar ao tamanho do quadro".

   Transições (família vio): grade de overlays (thumb real + hover-preview
   <video muted loop> sob demanda), filtros suspensos + sorteio dentro da vista,
   casamento overlay↔SFX por tags, SFX em cards com ▶ ouvir e ação fixa no
   playhead, blend/duração/intensidade persistidos na MEMÓRIA DO PROJETO
   (vibe_projeto.json, seção aditiva "transicoes"), favoritos & recentes.

   Ponte: VIBE.ponte.evalJsx(fn, args, file) com file explícito dos jsx desta
   fase (jsx/enquadrar.jsx e jsx/transicoes.jsx). Em dev (sem CEP) tudo resolve
   com mocks ricos — a UI é 100% navegável no navegador.
   Estilos: <style> própria prefixada .pt- (v4.css não é tocado). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.tools = VIBE.tools || {};
  var ui = VIBE.ui, icons = VIBE.icons, est = VIBE.estado,
      ponte = VIBE.ponte, env = VIBE.env, cfg = VIBE.config;
  var h = ui.h;

  var JSX_ENQ = cfg.JSX + "/enquadrar.jsx";
  var JSX_TR  = cfg.JSX + "/transicoes.jsx";

  // Catálogo distribuído com o DECUPA.VIDEO. No RC comercial, a biblioteca
  // instalada é a fonte única.
  var CAT_DEFAULT = cfg.PROJECT + "/transicoes/catalogo_transicoes.json";

  // casamento overlay↔SFX: tag do overlay -> categorias de SFX que combinam
  var TAG2CAT = {
    glitch:   ["glitch"],
    luz:      ["whoosh", "riser"],
    film:     ["click", "impacto"],
    abstrato: ["whoosh", "drop_bass", "impacto"],
    liquid:   ["whoosh"]
  };
  var TAGS_PRIORIDADE = ["film", "luz", "abstrato", "glitch", "liquid"];
  var BLENDS = ["Screen", "Add", "Overlay", "Soft Light", "Hard Light", "Lighten",
    "Darken", "Multiply", "Color Dodge", "Color Burn", "Difference", "Exclusion",
    "Subtract", "Divide", "Normal"];

  // gradientes por tag (miniaturas do modo dev — do mockup suite-completa)
  var TAG_GRAD = {
    film:     "linear-gradient(120deg,#3a2410,#8a5a20)",
    luz:      "linear-gradient(120deg,#302810,#907a30)",
    abstrato: "linear-gradient(120deg,#102030,#3a6a90)",
    glitch:   "linear-gradient(120deg,#1a1030,#5a3a90)",
    liquid:   "linear-gradient(120deg,#102a28,#2a7a70)"
  };

  // ================================================================== CSS .pt-
  (function css() {
    if (document.getElementById("pt-style")) { return; }
    var s = document.createElement("style");
    s.id = "pt-style";
    s.textContent =
      /* ---- cards de ação (Enquadrar) ---- */
      ".pt-acao{position:relative}" +
      ".pt-acao .glass-txt{flex:1}" +
      ".pt-acao.pt-busy{opacity:.55;pointer-events:none}" +
      ".pt-sub{display:flex;align-items:center;margin:-2px 0 10px 2px}" +
      ".pt-sub .tgl{margin-bottom:0;font-size:11px}" +
      ".pt-pan{margin:2px 0 12px}" +
      ".pt-pan-lbl{color:var(--mut);font-size:9px;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px}" +
      ".pt-pan-row{display:flex;gap:6px}" +
      ".pt-pan-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:4px;padding:9px 4px;" +
        "cursor:pointer;font:inherit;font-size:10.5px;color:var(--c2,#bbb);" +
        "background:rgba(var(--c-rgb,255,122,60),.05);border:1px solid rgba(var(--c-rgb,255,122,60),.3);" +
        "border-radius:var(--raio-sm);transition:background .12s,box-shadow .12s}" +
      ".pt-pan-btn:hover{background:rgba(var(--c-rgb),.12);box-shadow:0 0 12px rgba(var(--c-rgb),.2)}" +
      ".pt-pan-btn:active{transform:translateY(1px)}" +
      ".pt-pan-btn[disabled]{opacity:.45;pointer-events:none}" +
      /* ---- bloco de resultado / avisos ---- */
      ".pt-result{margin:10px 0 12px;padding:10px 12px;border-radius:var(--raio);font-size:11.5px;line-height:1.5;" +
        "background:rgba(0,229,176,.06);border:1px solid rgba(0,229,176,.28);color:var(--cor-tea2)}" +
      ".pt-result b{color:var(--txt-tit)}" +
      ".pt-result .num{font-weight:700}" +
      ".pt-aviso{margin:8px 0 12px;padding:9px 11px;border-radius:var(--raio);font-size:11.5px;line-height:1.5;" +
        "display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;" +
        "background:rgba(255,215,0,.06);border:1px solid rgba(255,215,0,.3);color:var(--cor-gld2)}" +
      ".pt-aviso>.ic{flex:none;margin-top:1px}" +
      ".pt-aviso>span{flex:1;min-width:0}" +
      ".pt-aviso .help-btn{margin-left:0}" +
      ".pt-aviso .pt-det{flex-basis:100%}" +
      ".pt-det{margin-top:6px}" +
      ".pt-det summary{cursor:pointer;color:var(--mut2);font-size:10.5px;outline:none}" +
      ".pt-det summary:hover{color:var(--txt)}" +
      ".pt-det-lista{margin:6px 0 0;padding:6px 9px;background:rgba(0,0,0,.28);border-radius:var(--raio-sm);" +
        "font-family:var(--mono);font-size:10.5px;color:var(--txt);line-height:1.7;word-break:break-all}" +
      /* viewport proprio: o pop-up para de rolar inteiro; biblioteca e rodape
         dividem a altura sem a barra cobrir o ultimo item */
      ".dk-pop.pt-pop{display:flex;flex-direction:column;box-sizing:border-box;height:calc(100% - 140px);" +
        "max-height:calc(100% - 140px);overflow:hidden}" +
      ".dk-pop.pt-pop>.dk-pop-cab,.dk-pop.pt-pop>.dk-pe{flex:none}" +
      ".dk-pop.pt-pop>.pt-host{display:flex;flex:1 1 auto;min-height:0}" +
      ".vibe-content.pt-host{display:flex;flex-direction:column;min-height:0;overflow:hidden}" +
      ".vibe-content.pt-host>.tool-head{flex:none}" +
      ".pt-transicoes{display:flex;flex:1 1 auto;flex-direction:column;min-height:0}" +
      ".pt-biblioteca{display:flex;flex:1 1 auto;flex-direction:column;gap:8px;min-height:120px;overflow:hidden;" +
        "padding:0 4px 4px 0}" +
      ".pt-painel{display:flex;flex:1 1 0;flex-direction:column;min-height:105px;overflow:hidden;" +
        "background:rgba(255,255,255,.018);border:1px solid var(--linha2);border-radius:8px}" +
      ".pt-painel.recolhido{flex:none;min-height:0}" +
      ".pt-painel-cab{display:flex;flex:none;align-items:center;gap:7px;width:100%;padding:7px 9px;cursor:pointer;" +
        "color:var(--txt);background:rgba(var(--c-rgb),.07);border:0;border-bottom:1px solid var(--linha2);" +
        "font:inherit;font-size:11px;font-weight:650;text-align:left}" +
      ".pt-painel-cab:hover{background:rgba(var(--c-rgb),.13)}" +
      ".pt-painel-cab .pt-seta{color:var(--c2);font-size:10px}" +
      ".pt-painel-cab .pt-painel-dica{margin-left:auto;color:var(--mut);font-size:9px;font-weight:400}" +
      ".pt-painel.recolhido>.pt-painel-cab{border-bottom:0}" +
      ".pt-painel-corpo{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:7px 8px 10px}" +
      ".pt-painel.recolhido>.pt-painel-corpo{display:none}" +
      /* ---- grade de overlays ---- */
      ".pt-sec{display:flex;align-items:center;gap:6px;color:var(--mut);font-size:9px;text-transform:uppercase;" +
        "letter-spacing:.5px;margin:10px 0 6px}" +
      ".pt-sec .num{color:var(--mut2)}" +
      ".pt-ovgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:6px}" +
      ".pt-ov{position:relative;aspect-ratio:16/9;border-radius:6px;overflow:hidden;cursor:pointer;" +
        "background:#000;border:2px solid transparent;outline:1px solid var(--linha2);transition:outline-color .12s}" +
      ".pt-ov:hover{outline-color:rgba(var(--c-rgb),.55)}" +
      ".pt-ov.sel{border-color:var(--c);outline-color:transparent;box-shadow:0 0 12px rgba(var(--c-rgb),.45)}" +
      ".pt-ov img,.pt-ov video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}" +
      ".pt-ov video{z-index:2}" +
      ".pt-ov::after{position:absolute;z-index:2;inset:38% 0 0;content:\"\";" +
        "background:linear-gradient(transparent,rgba(0,0,0,.94));pointer-events:none}" +
      ".pt-ov-meta{position:absolute;z-index:3;right:5px;bottom:5px;left:5px;min-width:0;pointer-events:none}" +
      ".pt-ov-nome{display:block;overflow:hidden;color:#fff;font-size:10px;font-weight:650;" +
        "text-overflow:ellipsis;white-space:nowrap;text-shadow:0 1px 4px #000}" +
      ".pt-ov-meta small{display:block;overflow:hidden;margin-top:2px;color:rgba(255,255,255,.78);" +
        "font-size:8px;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-ov-check{position:absolute;z-index:4;top:4px;left:4px;width:19px;height:19px;display:none;" +
        "align-items:center;justify-content:center;color:#fff;background:var(--c);border-radius:50%;" +
        "box-shadow:0 2px 8px rgba(0,0,0,.45);font-size:10px;font-weight:800;pointer-events:none}" +
      ".pt-ov.sel .pt-ov-check{display:flex}" +
      ".pt-star{position:absolute;z-index:4;top:2px;right:2px;width:20px;height:20px;padding:2px;" +
        "display:flex;align-items:center;justify-content:center;cursor:pointer;border:none;font:inherit;" +
        "color:rgba(255,255,255,.55);background:rgba(0,0,0,.4);border-radius:5px;opacity:0;transition:opacity .12s}" +
      ".pt-ov:hover .pt-star,.pt-star.on{opacity:1}" +
      ".pt-star.on{color:var(--cor-gld)}" +
      ".pt-star:hover{color:var(--cor-gld2)}" +
      ".pt-ov.pt-dev-anim{outline-color:rgba(var(--c-rgb),.55)}" +
      ".pt-ov .pt-dev-bg{position:absolute;inset:0;background-size:220% 220%;background-position:0% 50%}" +
      ".pt-ov.pt-dev-anim .pt-dev-bg{animation:pt-swirl 1.1s ease-in-out infinite alternate}" +
      "@keyframes pt-swirl{from{background-position:0% 40%}to{background-position:100% 60%}}" +
      /* ---- lista de SFX ---- */
      ".pt-srch{display:flex;align-items:center;gap:7px;margin-bottom:8px;padding:6px 9px;" +
        "background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio-sm)}" +
      ".pt-srch .ic{color:var(--mut2);flex:none}" +
      ".pt-srch input{flex:1;background:transparent;border:none;outline:none;color:var(--txt);" +
        "font:inherit;font-size:11.5px;min-width:0}" +
      ".pt-srch input::placeholder{color:var(--mut)}" +
      ".pt-sfxrow{display:flex;align-items:center;gap:6px;padding:3px 5px;border-radius:5px;cursor:pointer;font-size:11px;color:var(--txt)}" +
      ".pt-sfxrow:hover{background:rgba(255,255,255,.045)}" +
      ".pt-sfxrow.sel{background:rgba(var(--c-rgb),.12);outline:1px solid rgba(var(--c-rgb),.5)}" +
      ".pt-sfxrow.erro{outline:1px solid rgba(255,107,107,.55)}" +
      ".pt-sfxrow .pt-nm{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".pt-sfxrow .pt-du{color:var(--mut);font-size:10px;flex:none}" +
      ".pt-sfxrow.erro .pt-du{color:#ff9c8a}" +
      ".pt-ico-btn{width:22px;height:22px;padding:0;flex:none;display:inline-flex;align-items:center;justify-content:center;" +
        "cursor:pointer;font:inherit;color:var(--mut2);background:var(--bg-soft);border:1px solid var(--linha2);border-radius:5px}" +
      ".pt-ico-btn:hover{color:var(--c2);border-color:rgba(var(--c-rgb),.5)}" +
      ".pt-ico-btn.tocando{color:var(--c2);border-color:var(--c);background:rgba(var(--c-rgb),.16)}" +
      ".pt-ico-btn.on{color:var(--cor-gld)}" +
      ".pt-ov.erro{outline-color:#ff6b6b}" +
      ".pt-preview-erro{position:absolute;z-index:5;left:25px;right:25px;top:3px;padding:2px 4px;" +
        "overflow:hidden;color:#ffd0d0;background:rgba(70,12,12,.88);border-radius:4px;font-size:8px;" +
        "text-align:center;text-overflow:ellipsis;white-space:nowrap}" +
      /* ---- controles ---- */
      ".pt-blend .btn-mini.ativo{color:var(--c2);border-color:rgba(var(--c-rgb),.65);" +
        "background:rgba(var(--c-rgb),.16);box-shadow:0 0 0 1px rgba(var(--c-rgb),.08)}" +
      ".pt-select{max-width:170px;padding:6px 8px;font:inherit;font-size:11.5px;color:var(--c2);" +
        "background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio-sm);outline:none;cursor:pointer}" +
      ".pt-select:focus{border-color:rgba(var(--c-rgb),.55)}" +
      /* ---- Transições visual v1: par + duas bibliotecas + ações fixas ---- */
      ".pt-transicoes{overflow:hidden}" +
      ".pt-cab{display:flex;flex:none;align-items:center;gap:6px;min-height:44px;padding:4px 7px;" +
        "border-bottom:1px solid var(--linha2)}" +
      ".pt-cab-icone{width:24px;height:24px;display:flex;flex:none;align-items:center;justify-content:center;" +
        "color:var(--c2);background:rgba(var(--c-rgb),.09);border:1px solid rgba(var(--c-rgb),.35);border-radius:6px}" +
      ".pt-cab-copy{min-width:0}" +
      ".pt-cab-titulo{display:block;color:var(--txt-tit);font-size:13px;font-weight:700}" +
      ".pt-cab-apoio{display:block;margin-top:1px;overflow:hidden;color:var(--mut);font-size:9px;" +
        "text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-fechar{height:26px;display:inline-flex;flex:none;align-items:center;gap:4px;margin-left:auto;padding:0 7px;" +
        "cursor:pointer;color:var(--mut2);background:rgba(255,255,255,.03);border:1px solid var(--linha2);border-radius:6px;font:inherit;font-size:9px}" +
      ".pt-fechar:hover{color:var(--txt);border-color:var(--mut)}" +
      ".pt-par{flex:none;padding:4px 5px;border-bottom:1px solid var(--linha2);background:rgba(0,0,0,.1)}" +
      ".pt-par-lbl{margin:0 0 2px 1px;color:var(--mut);font-size:8px;font-weight:700;letter-spacing:.7px;text-transform:uppercase}" +
      ".pt-par-grid{display:grid;grid-template-columns:minmax(0,1fr) 14px minmax(0,1fr);align-items:center;gap:4px}" +
      ".pt-par-item{min-width:0;height:36px;display:flex;align-items:center;gap:4px;padding:3px 5px 3px 4px;" +
        "background:linear-gradient(145deg,rgba(var(--c-rgb),.08),rgba(var(--c-rgb),.025));" +
        "border:1px solid rgba(var(--c-rgb),.25);border-radius:6px}" +
      ".pt-par-thumb{width:44px;height:26px;display:block;flex:none;overflow:hidden;background:#050505;border-radius:4px}" +
      ".pt-par-thumb img{width:100%;height:100%;display:block;object-fit:cover}" +
      ".pt-par-audio-icone{width:26px;height:26px;display:flex;flex:none;align-items:center;justify-content:center;" +
        "color:var(--c2);background:rgba(var(--c-rgb),.13);border-radius:5px}" +
      ".pt-par-copy{min-width:0;flex:1}" +
      ".pt-par-copy small{display:block;margin-bottom:1px;color:var(--mut);font-size:7.5px;font-weight:700;text-transform:uppercase}" +
      ".pt-par-copy strong{display:block;overflow:hidden;color:var(--txt);font-size:10px;font-weight:650;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-par-mais{color:var(--mut);font-size:12px;text-align:center}" +
      ".pt-troca{width:auto;height:22px;display:inline-flex;flex:none;align-items:center;gap:2px;margin:0;padding:0 6px;cursor:pointer;" +
        "color:var(--c2);background:rgba(var(--c-rgb),.1);border:1px solid rgba(var(--c-rgb),.32);border-radius:11px;font:inherit;font-size:9px}" +
      ".pt-troca:hover{background:rgba(var(--c-rgb),.18)}" +
      ".pt-biblioteca{gap:0;min-height:0;padding:4px 5px}" +
      ".pt-painel{position:relative;overflow:visible;border-radius:7px}" +
      ".pt-painel-video{flex:1.12 1 0;min-height:110px}" +
      ".pt-painel-audio{flex:.88 1 0;min-height:110px}" +
      ".pt-painel-cab{position:relative;z-index:12;min-height:32px;display:flex;align-items:center;gap:4px;padding:3px 5px;cursor:default;" +
        "background:linear-gradient(90deg,rgba(var(--c-rgb),.1),rgba(var(--c-rgb),.025));border-bottom:1px solid var(--linha2)}" +
      ".pt-painel-cab:hover{background:linear-gradient(90deg,rgba(var(--c-rgb),.1),rgba(var(--c-rgb),.025))}" +
      ".pt-painel-titulo{display:flex;flex:none;align-items:center;gap:3px;color:var(--txt);font-size:10.5px;font-weight:700;white-space:nowrap}" +
      ".pt-contagem{padding:1px 5px;color:var(--c2);background:rgba(var(--c-rgb),.11);border-radius:9px;font-size:8.5px}" +
      ".pt-painel-dica{margin-right:auto;color:var(--mut);font-size:9px;font-weight:400;white-space:nowrap}" +
      ".pt-zoom{width:80px;height:24px;display:grid;flex:none;grid-template-columns:8px minmax(34px,1fr) 8px 14px;" +
        "align-items:center;gap:2px;padding:0 3px;color:var(--mut);background:var(--bg2);border:1px solid var(--linha2);border-radius:6px}" +
      ".pt-zoom>span{font-size:9px;text-align:center}" +
      ".pt-zoom input{min-width:0;width:100%;height:3px;margin:0;accent-color:var(--c)}" +
      ".pt-zoom output{color:var(--c2);font-size:8px;font-weight:750;text-align:center}" +
      ".pt-busca{width:112px;height:24px;display:flex;flex:none;align-items:center;gap:4px;padding:0 5px;" +
        "color:var(--mut);background:var(--bg2);border:1px solid var(--linha2);border-radius:6px}" +
      ".pt-busca input{min-width:0;width:100%;padding:0;color:var(--txt);background:transparent;border:0;outline:0;font:inherit;font-size:10px}" +
      ".pt-filtro{position:relative;flex:none}" +
      ".pt-filtro-toggle{width:auto;height:24px;min-height:24px;display:inline-flex;align-items:center;gap:3px;max-width:94px;margin:0;padding:0 6px;cursor:pointer;" +
        "color:var(--c2);background:var(--bg2);border:1px solid var(--linha2);border-radius:6px;font:inherit;font-size:9.5px}" +
      ".pt-filtro-toggle:hover,.pt-filtro.aberto .pt-filtro-toggle{background:rgba(var(--c-rgb),.14);border-color:rgba(var(--c-rgb),.5)}" +
      ".pt-filtro-rotulo{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-filtro-seta{font-size:8px;transition:transform .12s}" +
      ".pt-filtro.aberto .pt-filtro-seta{transform:rotate(180deg)}" +
      ".pt-filtro-lista{position:absolute;z-index:30;top:calc(100% + 2px);right:0;width:176px;max-height:230px;overflow-y:auto;" +
        "padding:3px;background:var(--bg2);border:1px solid rgba(var(--c-rgb),.5);border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.5)}" +
      ".pt-filtro-item{width:100%;min-height:24px;display:flex;align-items:center;justify-content:flex-start;gap:4px;margin:0;padding:3px 5px;cursor:pointer;" +
        "color:var(--txt);background:transparent;border:0;border-radius:4px;font:inherit;font-size:9.5px;text-align:left}" +
      ".pt-filtro-item:hover,.pt-filtro-item.ativo{background:rgba(var(--c-rgb),.14);color:var(--c2)}" +
      ".pt-filtro-nome{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-filtro-qtd{flex:none;color:var(--mut);font-family:var(--mono);font-size:8.5px}" +
      ".pt-painel-corpo{padding:0}" +
      ".pt-ovgrid{min-height:0;display:grid;align-content:start;gap:5px;margin:0;padding:4px}" +
      ".pt-ovgrid[data-zoom=\"1\"]{grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:76px;gap:4px}" +
      ".pt-ovgrid[data-zoom=\"2\"]{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:100px}" +
      ".pt-ovgrid[data-zoom=\"3\"]{grid-template-columns:minmax(0,1fr);grid-auto-rows:148px}" +
      ".pt-ov{min-height:0;height:100%;aspect-ratio:auto;border-width:1px}" +
      ".pt-ov:focus-visible,.pt-sfxrow:focus-visible{outline:2px solid var(--c2);outline-offset:-2px}" +
      ".pt-star{opacity:.72}" +
      ".pt-sfxlista{min-height:0;display:grid;align-content:start;gap:4px;margin:0;padding:4px}" +
      ".pt-sfxlista[data-zoom=\"1\"]{grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;padding:3px 4px}" +
      ".pt-sfxlista[data-zoom=\"2\"]{grid-template-columns:repeat(2,minmax(0,1fr))}" +
      ".pt-sfxlista[data-zoom=\"3\"]{grid-template-columns:minmax(0,1fr);gap:4px}" +
      ".pt-sfxrow{min-width:0;min-height:58px;display:grid;grid-template-columns:29px minmax(0,1fr) 32px;" +
        "grid-template-rows:minmax(22px,auto) 18px;align-items:center;gap:2px 4px;padding:3px 4px;cursor:pointer;" +
        "background:rgba(255,255,255,.018);border:1px solid transparent;border-radius:6px}" +
      ".pt-sfxrow:hover{background:rgba(255,255,255,.04)}" +
      ".pt-sfxrow.sel{background:rgba(var(--c-rgb),.1);border-color:rgba(var(--c-rgb),.58);outline:0}" +
      ".pt-play{grid-column:1;grid-row:1/3;width:28px;height:28px;border-radius:50%}" +
      ".pt-sfxcopy{min-width:0;grid-column:2;grid-row:1}" +
      ".pt-nm{display:block;overflow:hidden;color:var(--txt);font-size:10.5px;font-weight:650;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-sfxsub{display:block;margin-top:2px;overflow:hidden;color:var(--mut);font-size:8.5px;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-sfxwave{height:16px;display:flex;grid-column:2;grid-row:2;align-items:center;gap:2px;overflow:hidden;opacity:.64}" +
      ".pt-sfxwave i{height:35%;flex:1;min-width:1px;max-width:3px;background:linear-gradient(var(--c2),var(--c));border-radius:2px}" +
      ".pt-sfxrow.sel .pt-sfxwave{opacity:1}" +
      ".pt-du{grid-column:3;grid-row:2;color:var(--mut2);font-family:var(--mono);font-size:9px;text-align:right}" +
      ".pt-sfxstar{grid-column:3;grid-row:1;width:24px;height:24px;color:var(--mut)}" +
      ".pt-sfxstar.on{color:var(--cor-gld)}" +
      ".pt-sfxlista[data-zoom=\"1\"] .pt-sfxrow{min-height:34px;grid-template-columns:23px minmax(0,1fr) 28px 20px;grid-template-rows:1fr;gap:3px;padding:2px 4px}" +
      ".pt-sfxlista[data-zoom=\"1\"] .pt-play{width:22px;height:22px;grid-column:1;grid-row:1}" +
      ".pt-sfxlista[data-zoom=\"1\"] .pt-sfxcopy{grid-column:2;grid-row:1}" +
      ".pt-sfxlista[data-zoom=\"1\"] .pt-sfxsub,.pt-sfxlista[data-zoom=\"1\"] .pt-sfxwave{display:none}" +
      ".pt-sfxlista[data-zoom=\"1\"] .pt-du{grid-column:3;grid-row:1;font-size:8px}" +
      ".pt-sfxlista[data-zoom=\"1\"] .pt-sfxstar{width:20px;height:20px;grid-column:4;grid-row:1}" +
      ".pt-sfxlista[data-zoom=\"3\"] .pt-sfxrow{min-height:56px;grid-template-columns:30px minmax(115px,1fr) minmax(82px,.8fr) 34px 24px;grid-template-rows:1fr;gap:5px}" +
      ".pt-sfxlista[data-zoom=\"3\"] .pt-play{grid-column:1;grid-row:1}" +
      ".pt-sfxlista[data-zoom=\"3\"] .pt-sfxcopy{grid-column:2;grid-row:1}" +
      ".pt-sfxlista[data-zoom=\"3\"] .pt-sfxwave{grid-column:3;grid-row:1;height:24px}" +
      ".pt-sfxlista[data-zoom=\"3\"] .pt-du{grid-column:4;grid-row:1}" +
      ".pt-sfxlista[data-zoom=\"3\"] .pt-sfxstar{grid-column:5;grid-row:1}" +
      ".pt-vazio-lista{grid-column:1/-1;padding:12px 7px;color:var(--mut);font-size:10px;text-align:center}" +
      ".pt-divisor{position:relative;height:7px;flex:none;cursor:row-resize;outline:none}" +
      ".pt-divisor::before{position:absolute;top:3px;right:5px;left:5px;height:1px;content:\"\";background:rgba(var(--c-rgb),.28)}" +
      ".pt-divisor:hover::before,.pt-divisor:focus-visible::before{height:2px;background:var(--c2);box-shadow:0 0 5px rgba(var(--c-rgb),.45)}" +
      ".pt-ctl{flex:none;margin:0 5px 4px;padding:0;border:1px solid rgba(var(--c-rgb),.27);border-radius:7px;background:rgba(var(--c-rgb),.035)}" +
      ".pt-ctl-bar{min-height:34px;display:flex;align-items:center;gap:4px;padding:3px 4px}" +
      ".pt-ctl-toggle{width:auto;height:26px;min-height:26px;display:inline-flex;flex:none;align-items:center;gap:3px;margin:0;padding:0 6px;cursor:pointer;" +
        "color:var(--c2);background:rgba(var(--c-rgb),.07);border:1px solid rgba(var(--c-rgb),.25);border-radius:5px;font:inherit;font-size:9.5px;font-weight:650}" +
      ".pt-ctl-toggle:hover{background:rgba(var(--c-rgb),.13)}" +
      ".pt-ctl-chevron{font-size:9px;transition:transform .12s}" +
      ".pt-ctl.aberto .pt-ctl-chevron{transform:rotate(90deg)}" +
      ".pt-ctl-bar .pt-modo{min-width:0;display:grid;flex:1;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;margin:0}" +
      ".pt-ctl-bar .pt-modo .btn-mini{min-width:0;height:24px;overflow:hidden;padding:0 3px;font-size:8.5px;text-overflow:ellipsis;white-space:nowrap}" +
      ".pt-mistura{display:flex;flex:none;align-items:center;margin:0}" +
      ".pt-ctl-bar .pt-select{width:72px;height:24px;max-width:none;padding:0 3px;font-size:9px}" +
      ".pt-ctl-corpo{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:6px 7px 7px;border-top:1px solid var(--linha2)}" +
      ".pt-campo{min-width:0;margin:0}" +
      ".pt-acoes{display:grid;flex:none;grid-template-columns:minmax(0,1fr) 136px;gap:5px;padding:0 6px 4px}" +
      ".pt-acoes .btn{min-height:36px;margin:0;justify-content:center}" +
      "@media(max-width:500px){.pt-painel-dica{display:none}.pt-busca{width:104px}.pt-zoom{width:76px}.pt-acoes{grid-template-columns:minmax(0,1fr) 120px}.pt-acoes .sec{font-size:9px}}" +
      "@media(max-width:390px){.pt-ctl-corpo{grid-template-columns:1fr 1fr}.pt-sfxlista[data-zoom=\"3\"] .pt-sfxrow{grid-template-columns:28px minmax(80px,1fr) minmax(50px,.6fr) 30px 22px;gap:4px}}" +
      /* ---- estado vazio ---- */
      ".pt-vazio{margin-top:10px;padding:16px 14px;border-radius:var(--raio);text-align:left;font-size:12px;" +
        "line-height:1.6;color:var(--txt);background:linear-gradient(160deg,rgba(var(--c-rgb),.07),rgba(var(--c-rgb),.02));" +
        "border:1px dashed rgba(var(--c-rgb),.4)}" +
      ".pt-vazio b{color:var(--txt-tit)}" +
      ".pt-vazio .pt-path{display:block;margin:8px 0;padding:7px 9px;background:rgba(0,0,0,.3);border-radius:6px;" +
        "font-family:var(--mono);font-size:10px;color:var(--mut2);word-break:break-all}";
    document.head.appendChild(s);
  })();

  // ================================================================== helpers
  // ícones locais que faltam no set central (SVG inline, mesmo traço 1.7)
  var SVG_X = {
    estrela: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    pausa: '<path d="M8 5v14M16 5v14"/>',
    pan_esq: '<path d="M14 7l-5 5 5 5"/><path d="M5 4v16"/>',
    pan_meio: '<circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/><path d="M4 5v14M20 5v14"/>',
    pan_dir: '<path d="M10 7l5 5-5 5"/><path d="M19 4v16"/>'
  };
  function svgX(nome, size) {
    var s = size || 16;
    return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true">' + SVG_X[nome] + "</svg>";
  }

  // sufixo de toast: só promete Ctrl+Z quando é aplicação real (no dev é simulado)
  function sufOk(undoUnico) {
    if (!env.isCEP) { return " · simulado (dev)"; }
    return undoUnico === false ? "" : " · Ctrl+Z desfaz";
  }
  function norm(p) { return String(p || "").replace(/\\/g, "/"); }
  function htmlSeguro(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function fileurl(p) {
    return encodeURI("file:///" + norm(p).replace(/^\/+/, ""))
      .replace(/#/g, "%23").replace(/\?/g, "%3F");
  }
  function sorteio(arr) { return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }
  function nomeSfx(s) { return s.desc || s.src || s.id; }
  function nomeCurto(s, max) {
    s = String(s || ""); max = max || 34;
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }

  // chamada dos MEUS jsx com mock dev (a ponte devolve "OK" cru pra fn desconhecida)
  function chamarEnq(fn, args) {
    if (!env.isCEP) { return mockAtraso(mockEnq(fn, args)); }
    return ponte.evalJsx(fn, args, JSX_ENQ).then(ponte.jsonDe);
  }
  function chamarTr(fn, args) {
    if (!env.isCEP) { return mockAtraso(mockTr(fn, args)); }
    return ponte.evalJsx(fn, args, JSX_TR).then(ponte.jsonDe);
  }

  function trUXPDisponivel() {
    return !!(env && env.isCEP && env.fs && env.os && env.os.tmpdir && env.join &&
      env.fs.writeFileSync && env.fs.renameSync && typeof VIBE.rampHelperSaudavel === "function");
  }
  function trRequestId() {
    return "tr" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 0x1000000).toString(36);
  }
  function trLimparArquivos(lista) {
    (lista || []).forEach(function (p) {
      try { if (p && env.fs.existsSync(p)) { env.fs.unlinkSync(p); } } catch (e) {}
    });
  }
  function trDescartarPreparo(prep, sequenceID) {
    var recibo = prep && prep.cleanup ? prep.cleanup : {};
    return chamarTr("trDescartarPreparacao", [String(sequenceID || ""),
      String(recibo.requestId || (prep && prep.requestId) || ""),
      (recibo.importedNodeIds || []).join("|"), recibo.binCreated ? "1" : "0",
      String(recibo.binNodeId || ""),
      String(recibo.donorSequenceGuid || (prep && prep.donorSequenceGuid) || ""),
      recibo.sequenceNameExclusive ? "1" : "0"]);
  }
  function trErroComLimpeza(erro, limpeza) {
    var original = String((erro && erro.message) || erro ||
      "o painel auxiliar não confirmou a transição");
    var mensagem;
    if (limpeza && limpeza.limpo === true) {
      mensagem = original + ". O preparo técnico foi removido e nada foi mantido; " +
        "abra ou atualize o DECUPA.VIDEO Helper e tente de novo.";
    } else {
      mensagem = original + ". Não consegui confirmar a limpeza de todos os resíduos técnicos; " +
        "use Desfazer uma vez ou feche este projeto sem salvar antes de continuar.";
    }
    var saida = new Error(mensagem);
    if (erro && erro.contextoMudou) { saida.contextoMudou = true; }
    if (erro && erro.timelineAlterada) { saida.timelineAlterada = true; }
    saida.limpeza = limpeza || null;
    return saida;
  }
  function trEsperarResultado(path, requestId, authNonce) {
    return new Promise(function (resolve, reject) {
      var inicio = Date.now();
      var timer = setInterval(function () {
        try {
          if (env.fs.existsSync(path)) {
            clearInterval(timer);
            var r = JSON.parse(env.fs.readFileSync(path, "utf8") || "{}");
            if (String(r.requestId || "") !== String(requestId) ||
                String(r.authNonce || "") !== String(authNonce)) {
              reject(new Error("o resultado do painel auxiliar não corresponde a esta transição")); return;
            }
            if (r.ok === true && r.undoUnico === true && Number(r.pontos) > 0 &&
                Number(r.clones) === Number(r.validados)) { resolve(r); return; }
            var erro = new Error(String(r.motivo || "o painel auxiliar não aplicou a transição"));
            erro.timelineAlterada = r.timelineAlterada === true; reject(erro); return;
          }
          if (Date.now() - inicio > 30000) {
            clearInterval(timer);
            reject(new Error("o painel auxiliar não respondeu; não consegui confirmar a transição"));
          }
        } catch (e) { clearInterval(timer); reject(e); }
      }, 120);
    });
  }
  function trAplicarAtomica(args, sequenceID) {
    var id = trRequestId(), pasta, job, tmp, trigger, result, nonce, prep = null;
    return VIBE.rampHelperSaudavel("transicao_commit_v1").then(function (nonceProvado) {
      nonce = String(nonceProvado || "");
      return chamarTr("trPrepararAplicacao", args.concat([String(sequenceID || ""), id]));
    }).then(function (preparado) {
      prep = preparado;
      if (prep && prep.preparoAbortado === true && prep.ok === false) {
        var erroPreparo = trErroComLimpeza(
          new Error(String(prep.motivo || "o Premiere não conseguiu preparar a transição")), prep);
        erroPreparo.preparoLimpoInternamente = true;
        throw erroPreparo;
      }
      if (!prep || prep.ok !== true || !prep.clones || !prep.clones.length) {
        throw new Error("o Premiere não conseguiu preparar a transição");
      }
      pasta = env.join(env.os.tmpdir(), "decupa_video_bridge_v1");
      job = env.join(pasta, "transicao_commit_job_" + id + ".json");
      tmp = job + ".tmp"; trigger = env.join(pasta, "transicao_commit.trigger");
      result = env.join(pasta, "resultado_transicao_commit_" + id + ".json");
      if (!env.fs.existsSync(pasta)) { env.fs.mkdirSync(pasta, {recursive:true}); }
      prep.authNonce = nonce; prep.requestId = id; prep.schema = 1;
      env.fs.writeFileSync(tmp, JSON.stringify(prep), "utf8");
      if (env.fs.existsSync(job)) { env.fs.unlinkSync(job); }
      env.fs.renameSync(tmp, job);
      trLimparArquivos([result, trigger]);
      env.fs.writeFileSync(trigger, JSON.stringify({schema:1, requestId:id, authNonce:nonce}), "utf8");
      return trEsperarResultado(result, id, nonce);
    }).then(function (r) {
      trLimparArquivos([result, trigger, job, tmp]); return r;
    }, function (e) {
      trLimparArquivos([result, trigger, job, tmp]);
      if (e && e.preparoLimpoInternamente) { throw e; }
      if (!prep) { throw e; }
      return trDescartarPreparo(prep, sequenceID).then(function (limpeza) {
        throw trErroComLimpeza(e, limpeza);
      }, function () {
        throw trErroComLimpeza(e, null);
      });
    });
  }
  function mockAtraso(v) {
    return new Promise(function (res) { setTimeout(function () { res(v); }, 480); });
  }

  // ================================================================== mocks dev
  function mockEnq(fn, args) {
    switch (fn) {
      case "enqContarSelecao": return { n: 3 };
      case "enqAltura":
        var soSel = String(args && args[0]) === "1";
        return { ok: true, escopo: soSel ? "selecao" : "sequencia", seqH: 1080,
          total: soSel ? 3 : 14, ajustados: soSel ? 3 : 11, ja_ok: soSel ? 0 : 1,
          sem_scale: 0, sem_resolucao: 0, sem_metadado: soSel ? 1 : 2,
          pulados_keyframe: soSel ? [] : ["GX010042.MP4", "A7401234.MP4"],
          suspeita_scaleframe: soSel ? [] : ["DRONE_004.MP4"] };
      case "enqMosaico":
        return { ok: true, escopo: "mosaico", n: 3, seqW: 1080, seqH: 1920,
          ajustados: 3, sem_resolucao: 0, sem_motion: 0, pulados_keyframe: [] };
      case "enqSwap":
        return { ok: true, escopo: "swap", ajustados: 3, n: 3 };
      case "enqPan":
        return { ok: true, escopo: "pan", dir: String((args && args[0]) || "centro"),
          ajustados: 2, sem_sobra: 1, sem_pos: 0, pulados_keyframe: [] };
    }
    return { ok: true };
  }
  function mockTr(fn) {
    if (fn === "trAplicar") { return { ok: true, pontos: 3, avisos: [] }; }
    if (fn === "trSfxPlayhead") { return { ok: true, track: "A3", avisos: [] }; }
    return { ok: true };
  }

  // mock do catálogo (dev): espelha os três grupos semânticos da biblioteca real.
  function mockCatalogo() {
    var overlays = [], sfx = [];
    var tags = ["film", "luz", "abstrato", "glitch"];
    var t, i;
    for (t = 0; t < tags.length; t++) {
      for (i = 0; i < 6; i++) {
        overlays.push({
          id: "dev_" + tags[t] + "_" + i, tags: [tags[t]],
          file: "F:/dev/overlays/" + tags[t] + "_" + i + ".mp4",
          thumb: "", dur: 1.0 + (i % 3) * 0.5, w: 1920, h: 1080,
          src: tags[t] + "_" + i + ".mp4", dev: true
        });
      }
    }
    var DESCS = {
      whoosh:    ["whoosh metálico curto", "whoosh de ar grave", "whoosh sibilante", "whoosh duplo rápido", "whoosh com cauda", "whoosh cinematográfico", "whoosh seco", "whoosh reverso"],
      impacto:   ["impacto grave seco", "impacto metálico", "impacto com sub", "impacto de porta", "impacto abafado", "impacto duplo", "impacto épico"],
      click:     ["click de obturador", "click mecânico", "click de projetor", "click seco", "click com eco", "click de fita", "click analógico"],
      glitch:    ["glitch digital curto", "glitch de estática", "glitch granulado", "glitch de sinal", "glitch metálico", "glitch de dados"],
      riser:     ["riser tenso", "riser de sintetizador", "riser granular", "riser curto", "riser com queda", "riser orquestral"],
      drop_bass: ["drop de sub grave", "drop com distorção", "drop seco", "drop longo", "drop pulsante", "drop de impacto"]
    };
    var cats = ["whoosh", "impacto", "click", "glitch", "riser", "drop_bass"];
    var n = 0;
    for (t = 0; t < cats.length; t++) {
      var lista = DESCS[cats[t]];
      for (i = 0; i < lista.length; i++) {
        n++;
        sfx.push({
          id: "dev_sfx_" + cats[t] + "_" + i, categoria: cats[t],
          file: "F:/dev/sfx/" + cats[t] + "_" + i + ".wav",
          dur: Math.round((0.5 + ((n * 37) % 16) / 10) * 10) / 10,
          attack: Math.round((((n * 13) % 4) / 10) * 100) / 100,
          grupo: "transicao",
          desc: lista[i], src: cats[t] + "_" + i + ".wav", dev: true
        });
      }
    }
    [
      ["papel", "foley", "papel rasgando"], ["papel", "foley", "papel amassando"],
      ["camera", "foley", "obturador de câmera"], ["teclado", "foley", "digitação no celular"],
      ["voz", "ambiente", "voz assustada"], ["multidao", "ambiente", "multidão em estádio"]
    ].forEach(function (extra, indice) {
      sfx.push({
        id: "dev_sfx_extra_" + indice, categoria: extra[0], grupo: extra[1],
        file: "F:/dev/sfx/extra_" + indice + ".wav", dur: 1.2, attack: 0.1,
        desc: extra[2], src: "extra_" + indice + ".wav", dev: true
      });
    });
    return { overlays: overlays, sfx: sfx };
  }

  // ==================================================================
  //  FERRAMENTA 1 — ENQUADRAR (família lar)
  //  Reforma 2026-07-10 (layout APROVADO): virou AÇÃO headless
  //  (VIBE.acoes.enquadrar) com sub-funções 1-clique no pop-up ✏
  //  (Altura / Mosaico / Inverter + pan rápido). A view antiga de cards
  //  morreu junto com a navegação "‹ voltar".
  // ==================================================================
  // A mesma verdade da F3/F12 ganha: vibe_projeto.json aponta os manifestos de
  // todos os acervos. filedefs_cache.json fica só como compatibilidade antiga.
  function enqCacheArg() {
    try {
      var m = ponte.lerMemoria();
      var pasta = ponte.pastaTrabalho ? ponte.pastaTrabalho() : "";
      var memoria = pasta && env.join ? env.join(pasta, "vibe_projeto.json") : "";
      if (memoria && VIBE.env.fs && VIBE.env.fs.existsSync(memoria)) { return norm(memoria); }
      var salvo = (m && m.enquadrar && m.enquadrar.filedefs) ? norm(m.enquadrar.filedefs) : "";
      if (salvo) { return salvo; }
      return "";
    } catch (e) { return ""; }
  }
  function enqErroLeigo(e) {
    var m = String((e && e.message) || e || "").replace(/^ERRO\s*/, "");
    if (/sem sequência|sem sequencia/i.test(m)) { return "Abra uma sequência no Premiere primeiro."; }
    return m || "Não consegui aplicar. Tente de novo.";
  }
  // resultado leigo (a mesma verdade do painel antigo, em 1 frase de retorno)
  function enqResumo(tipo, r) {
    if (!r) { return "feito"; }
    if (r.ok === false) { throw new Error(r.motivo || "Selecione os clipes primeiro."); }
    var puls = r.pulados_keyframe || [];
    var susp = r.suspeita_scaleframe || [];
    var partes = [];
    if (tipo === "altura") {
      partes.push(r.ajustados + " clipes enquadrados pela altura");
      if (r.ja_ok) { partes.push(r.ja_ok + " já estavam certos"); }
      partes.push(r.escopo === "selecao" ? "só a seleção" : "sequência inteira");
    } else if (tipo === "mosaico") {
      partes.push("mosaico " + r.n + "×1 montado (" + r.ajustados + " clipes posicionados)");
    } else if (tipo === "swap") {
      partes.push("ordem do mosaico invertida — " + r.ajustados + " clipes trocados de lugar");
    } else {
      var L = { esq: "esquerda", centro: "centro", dir: "direita" };
      partes.push("pan pra " + (L[r.dir] || r.dir) + " em " + r.ajustados + " clipes");
      if (r.sem_sobra) { partes.push(r.sem_sobra + " sem sobra pra deslocar (só centralizei)"); }
    }
    if (puls.length) { partes.push(puls.length + " pulados (têm keyframes — não mexo pra não estragar)"); }
    if (r.sem_resolucao) { partes.push(r.sem_resolucao + " sem resolução (gráficos etc.)"); }
    if (r.sem_metadado) {
      partes.push(r.sem_metadado + " sem metadado de giro — usei as dimensões do arquivo");
    }
    if (susp.length) {
      partes.push(susp.length + (susp.length > 1 ? " clipes parecem" : " clipe parece") +
        " usar o “ajustar ao tamanho do quadro” do Premiere — não mexi neles " +
        "(se você NÃO usa isso, ligue “forçar” no ✏ e rode de novo)");
    }
    return partes.join(" · ");
  }
  VIBE.acoes = VIBE.acoes || {};
  VIBE.acoes.enquadrar = {
    id: "enquadrar", nome: "Enquadrar", familia: "blu", icone: "enquadrar",
    padrao: { ultimaSub: "altura", escopo: "auto", forcar: false },
    campos: [
      { k: "escopo", tipo: "chips", label: "Aplicar em (vale pro Altura)", opcoes: [
        { v: "auto", t: "seleção (se houver)" }, { v: "selecao", t: "só a seleção" },
        { v: "sequencia", t: "sequência inteira" }] },
      { k: "forcar", tipo: "bool", label: "Forçar mesmo com “ajustar ao tamanho do quadro”" }
    ],
    subfx: [
      { id: "altura", nome: "Altura", small: "enquadra pela altura" },
      { id: "mosaico", nome: "Mosaico", small: "vertical N×1" },
      { id: "swap", nome: "Inverter", small: "troca cima e baixo" },
      { id: "pan_esq", nome: "Pan ◀", small: "lado esquerdo" },
      { id: "pan_centro", nome: "Pan ●", small: "centro" },
      { id: "pan_dir", nome: "Pan ▶", small: "lado direito" }
    ],
    rodar: function (aj) {
      var sub = aj.ultimaSub || "altura";
      var run;
      if (sub === "altura") {
        var soSelP;
        if (aj.escopo === "selecao") { soSelP = Promise.resolve(true); }
        else if (aj.escopo === "sequencia") { soSelP = Promise.resolve(false); }
        else {
          // "auto": usa a seleção quando ela existe, senão a sequência inteira
          soSelP = chamarEnq("enqContarSelecao", [])
            .then(function (r) { return (Number(r && r.n) || 0) > 0; }, function () { return false; });
        }
        run = soSelP.then(function (soSel) {
          return chamarEnq("enqAltura", [soSel ? "1" : "0", enqCacheArg(), aj.forcar ? "1" : ""])
            .then(function (r) {
              // contexto ambiente (11/jul): o retorno diz o gesto/escopo usado —
              // o "auto" resolve sozinho e o editor precisa saber pra onde foi
              return (soSel ? "na seleção" : "na sequência inteira") + " — " + enqResumo("altura", r);
            });
        });
      } else if (sub === "mosaico") {
        run = chamarEnq("enqMosaico", [enqCacheArg()]).then(function (r) { return enqResumo("mosaico", r); });
      } else if (sub === "swap") {
        run = chamarEnq("enqSwap", []).then(function (r) { return enqResumo("swap", r); });
      } else {
        var dir = sub === "pan_esq" ? "esq" : (sub === "pan_dir" ? "dir" : "centro");
        run = chamarEnq("enqPan", [dir, enqCacheArg()]).then(function (r) { return enqResumo("pan", r); });
      }
      return run.then(null, function (e) { throw new Error(enqErroLeigo(e)); });
    }
  };

  // ==================================================================
  //  FERRAMENTA 2 — TRANSIÇÕES (família vio)
  // ==================================================================

  // ---- memória do projeto (vibe_projeto.json, seção aditiva "transicoes") ----
  function memTr() {
    try {
      var m = ponte.lerMemoria();
      return (m && m.transicoes) ? m.transicoes : {};
    } catch (e) { return {}; }
  }
  function projetoAtualTr() {
    try {
      var p = ponte.projetoAtual ? ponte.projetoAtual() : null;
      if (p && p.id) { return String(p.id); }
    } catch (e) {}
    try {
      return est && est.projetoAtual ? String(est.projetoAtual() || "") : "";
    } catch (e2) { return ""; }
  }
  var _salvarTrPorProjeto = {};
  function salvarTr(patch, projetoDono) {   // debounce: sliders não martelam o disco
    var dono = arguments.length > 1 ? String(projetoDono || "") : projetoAtualTr();
    var chave = dono || "__sem_projeto__";
    var pendente = _salvarTrPorProjeto[chave];
    if (!pendente) {
      pendente = _salvarTrPorProjeto[chave] = { dono: dono, patch: {}, timer: null };
    }
    for (var k in patch) { if (patch.hasOwnProperty(k)) { pendente.patch[k] = patch[k]; } }
    if (pendente.timer) { clearTimeout(pendente.timer); }
    pendente.timer = setTimeout(function () {
      var p = pendente.patch;
      delete _salvarTrPorProjeto[chave];
      // salvarMemoria escreve no projeto que estiver ativo. Um ajuste feito em A
      // nunca pode cair em B enquanto o debounce espera.
      if (!pendente.dono || projetoAtualTr() !== pendente.dono) { return; }
      try { ponte.salvarMemoria({ transicoes: p }); }
      catch (e) {
        if (ui && ui.toast) { ui.toast("Não consegui salvar o ajuste da transição; tente de novo.", "erro"); }
      }
    }, 350);
  }

  // ---- catálogo ----
  function caminhoAbsoluto(p) {
    p = norm(p || "");
    return /^[a-zA-Z]:|^\//.test(p);
  }
  function caminhoPortatil(p) {
    p = norm(p || "");
    return !!p && !caminhoAbsoluto(p) && p.indexOf("..") < 0 && p.indexOf(":") < 0;
  }
  function licencaPropria(v) {
    return String(v || "").toLowerCase() === "propria";
  }
  function validarCatalogoProprietario(d) {
    var overlays = d && d.overlays, sfx = d && d.sfx;
    var i, o, s;
    if (!overlays || !overlays.length) {
      return "o catálogo não trouxe overlays de vídeo.";
    }
    if (!sfx || !sfx.length) {
      return "o catálogo não trouxe sons de transição.";
    }
    for (i = 0; i < overlays.length; i++) {
      o = overlays[i] || {};
      if (!o.id || !o.file || !o.thumb || !o.tags || !o.tags.length || !o.dur || !o.w || !o.h) {
        return "um overlay está sem id, arquivo, miniatura, duração, tamanho ou tag.";
      }
      if (!licencaPropria(o.licenca)) {
        return "um overlay não está marcado como licença própria.";
      }
      if (!caminhoPortatil(o.file) || !caminhoPortatil(o.thumb)) {
        return "um overlay aponta para um caminho de outra máquina.";
      }
    }
    for (i = 0; i < sfx.length; i++) {
      s = sfx[i] || {};
      if (!s.id || !s.file || !s.dur || !s.categoria || !s.grupo || !s.desc) {
        return "um som está sem id, arquivo, duração, categoria, grupo ou descrição.";
      }
      if (!licencaPropria(s.licenca)) {
        return "um som não está marcado como licença própria.";
      }
      if (!caminhoPortatil(s.file)) {
        return "um som aponta para um caminho de outra máquina.";
      }
    }
    return "";
  }
  function lerCatalogo() {
    var caminho = norm(CAT_DEFAULT);
    if (!env.isCEP) { return { ok: true, data: mockCatalogo(), caminho: caminho, dev: true }; }
    try {
      if (!env.fs || !env.fs.existsSync(caminho)) { return { ok: false, caminho: caminho }; }
      var d = JSON.parse(env.fs.readFileSync(caminho, "utf8"));
      var invalido = validarCatalogoProprietario(d);
      if (invalido) {
        return { ok: false, caminho: caminho, invalido: true, erro: invalido };
      }
      // file/thumb no catálogo são RELATIVOS à pasta do catálogo (biblioteca
      // portátil, dist/preparar_transicoes.py) — absolutiza aqui; sem isso as
      // thumbs e o próprio "aplicar no Premiere" (fileurl/norm de o.file)
      // recebiam um caminho bogus.
      var dir = caminho.replace(/[\/\\][^\/\\]*$/, "");
      function abs(p) {
        p = norm(p || "");
        return p ? (dir + "/" + p) : p;
      }
      var overlays = (d.overlays || []).map(function (o) {
        var o2 = {}; for (var k in o) { if (o.hasOwnProperty(k)) { o2[k] = o[k]; } }
        o2.file = abs(o.file); o2.thumb = abs(o.thumb);
        return o2;
      });
      var sfx = (d.sfx || []).map(function (s) {
        var s2 = {}; for (var k in s) { if (s.hasOwnProperty(k)) { s2[k] = s[k]; } }
        s2.file = abs(s.file);
        return s2;
      });
      /* Metadados válidos não bastam: o fallback de componente remoto usa
         este `ok` para dizer "instalada". Confirme as mídias reais antes de
         liberar o CTA, senão um catálogo órfão vira falso GREEN. */
      var ausente = "";
      for (var oi = 0; oi < overlays.length && !ausente; oi++) {
        if (!env.fs.existsSync(overlays[oi].file)) { ausente = overlays[oi].file; }
        else if (!env.fs.existsSync(overlays[oi].thumb)) { ausente = overlays[oi].thumb; }
      }
      for (var si = 0; si < sfx.length && !ausente; si++) {
        if (!env.fs.existsSync(sfx[si].file)) { ausente = sfx[si].file; }
      }
      if (ausente) {
        return { ok: false, caminho: caminho,
          erro: "arquivo da biblioteca ausente: " + ausente };
      }
      return { ok: true, data: { overlays: overlays, sfx: sfx }, caminho: caminho };
    } catch (e) {
      return { ok: false, caminho: caminho, erro: String((e && e.message) || e) };
    }
  }

  // seam pra componentes-remotos-estado.js: "a biblioteca de transições está
  // instalada?" tem UM validador só (o mesmo que carrega o catálogo de
  // verdade pra aplicar) — sem isso, o detector de componentes remotos só
  // enxergava o ledger do instalador comercial (remote-assets-progress.json)
  // e nunca o disco de verdade (achado ao vivo, bateria R7-02).
  VIBE.portas = VIBE.portas || {};
  VIBE.portas.catalogoTransicoesLocal = lerCatalogo;

  VIBE.tools.transicoes = function (container, api) {
    var projetoPortaId = projetoAtualTr();
    var contextoPortaPromessa;
    if (VIBE.sequenceContext && VIBE.sequenceContext.capturar) {
      function capturarContextoPorta(tentativas) {
        return Promise.resolve(VIBE.sequenceContext.capturar("Abrir Transições"))
          .then(function (ctx) { return { contexto: ctx || null, erro: null }; },
            function (erro) {
              if (erro && erro.leituraSuperada === true && tentativas > 0) {
                return capturarContextoPorta(tentativas - 1);
              }
              return { contexto: null, erro: erro };
            });
      }
      contextoPortaPromessa = capturarContextoPorta(2);
    } else {
      contextoPortaPromessa = Promise.resolve({ contexto: null,
        erro: new Error("Não consegui confirmar a sequência aberta. Feche e abra Transições de novo.") });
    }
    var wrap = h("div", "tool-body fam-vio pt-transicoes");
    container.classList.add("pt-host");
    if (container.parentNode && container.parentNode.classList &&
        container.parentNode.classList.contains("dk-pop")) {
      container.parentNode.classList.add("pt-pop");
    }
    container.appendChild(wrap);

    if (api && api.fechar) {
      var cabPopup = h("header", "pt-cab");
      cabPopup.appendChild(h("span", "pt-cab-icone", icons.svg("transicoes", 15)));
      var cabCopy = h("span", "pt-cab-copy");
      cabCopy.appendChild(h("strong", "pt-cab-titulo", "Transições"));
      cabCopy.appendChild(h("small", "pt-cab-apoio",
        "Escolha o vídeo e o som que entram nos cortes selecionados"));
      cabPopup.appendChild(cabCopy);
      var fecharPopup = h("button", "pt-fechar", '<span aria-hidden="true">×</span> fechar');
      fecharPopup.type = "button";
      fecharPopup.setAttribute("aria-label", "Fechar Transições");
      fecharPopup.addEventListener("click", api.fechar);
      cabPopup.appendChild(fecharPopup);
      wrap.appendChild(cabPopup);
    }

    var cat = lerCatalogo();
    if (!cat.ok) {
      // estado vazio leigo com o caminho esperado
      var vz = h("div", "pt-vazio");
      if (cat.invalido) {
        vz.innerHTML = "<b>O catálogo de transições do DECUPA.VIDEO está com problema.</b><br>" +
          "O catálogo instalado tem caminho ou licença inválida: " + htmlSeguro(cat.erro) +
          '<span class="pt-path">' + htmlSeguro(cat.caminho) + "</span>" +
          "Monte a biblioteca de novo com o montar_catalogo.py da pasta «transicoes».";
      } else {
        vz.innerHTML = "<b>Sua biblioteca de transições está vazia.</b><br>" +
          "Ponha seus vídeos em «lib/overlays» e seus sons em «lib/sfx», dentro da pasta «transicoes», e rode o montar_catalogo.py. " +
          "Se preferir, peça ao seu agente: «monta a biblioteca de transições». O painel procura aqui:" +
          '<span class="pt-path">' + htmlSeguro(cat.caminho) + "</span>" +
          (cat.erro ? "O arquivo existe mas não consegui usar (" + htmlSeguro(cat.erro) + ").<br>" : "") +
          "Depois, feche e abra o painel.";
      }
      wrap.appendChild(vz);
      return;
    }

    var overlays = cat.data.overlays, sfxs = cat.data.sfx;
    var mem = memTr();
    var favoritos = (mem.favoritos || []).slice();   // ["ov:<id>", "sfx:<id>"]
    var recentes  = (mem.recentes  || []).slice();

    var selOv = null, selSfx = null;
    var modoTr = (mem.modo === "video" || mem.modo === "audio") ? mem.modo : "ambos";
    var sfxManual = false;        // usuário escolheu SFX na mão (sugestão não sobrescreve)
    var sfxSugerido = false;      // o SFX atual veio do casamento por tag
    var tagAtiva = "todas";
    var filtroSfx = "todos";
    var buscaVideo = "";
    var busca = "";
    var busy = false;
    var errosOverlay = {};

    function salvarTrPorta(patch) { salvarTr(patch, projetoPortaId); }
    function mesmoContextoTr(a, b) {
      return !!a && !!b && String(a.projectId || "") === String(b.projectId || "") &&
        String(a.sequenceID || "") === String(b.sequenceID || "") &&
        !!String(a.sequenceID || "");
    }
    function executarNoContextoDaPorta(nome, executar) {
      var contextoAcao = null;
      return contextoPortaPromessa.then(function (abertura) {
        if (abertura.erro) { throw abertura.erro; }
        if (!VIBE.sequenceContext || !VIBE.sequenceContext.resolverAcao) {
          throw new Error("Não consegui confirmar a sequência aberta. Feche e abra Transições de novo.");
        }
        return VIBE.sequenceContext.resolverAcao(nome).then(function (agora) {
          contextoAcao = agora;
          if ((projetoPortaId && String(agora && agora.projectId || "") !== projetoPortaId) ||
              !mesmoContextoTr(abertura.contexto, agora)) {
            var erroContexto = new Error("O projeto ou a sequência mudou desde que você abriu Transições. Nada foi alterado. Feche e abra esta tela de novo.");
            erroContexto.contextoMudou = true;
            throw erroContexto;
          }
          return executar(agora);
        });
      }).then(function (resultado) {
        if (contextoAcao && VIBE.sequenceContext && VIBE.sequenceContext.encerrarAcao) {
          VIBE.sequenceContext.encerrarAcao(contextoAcao);
        }
        return resultado;
      }, function (erro) {
        if (contextoAcao && VIBE.sequenceContext && VIBE.sequenceContext.encerrarAcao) {
          VIBE.sequenceContext.encerrarAcao(contextoAcao);
        }
        throw erro;
      });
    }

    // índices
    var ovPorId = {}, sfxPorId = {};
    overlays.forEach(function (o) { ovPorId[o.id] = o; });
    sfxs.forEach(function (s) { sfxPorId[s.id] = s; });
    recentes.forEach(function (k) {
      if (!selOv && k.indexOf("ov:") === 0) { selOv = ovPorId[k.slice(3)] || null; }
      if (!selSfx && k.indexOf("sfx:") === 0) { selSfx = sfxPorId[k.slice(4)] || null; }
    });
    if (selSfx) { sfxManual = true; }

    function ehFav(tipo, id) { return favoritos.indexOf(tipo + ":" + id) >= 0; }
    function toggleFav(tipo, id) {
      var k = tipo + ":" + id, i = favoritos.indexOf(k);
      if (i >= 0) { favoritos.splice(i, 1); } else { favoritos.unshift(k); }
      salvarTrPorta({ favoritos: favoritos.slice() });
      if (tipo === "ov") {
        renderTags();
        if (tagAtiva === "favoritos") { renderGrade(); }
      } else {
        renderFiltrosSfx();
        if (filtroSfx === "favoritos") { renderSfx(); }
      }
    }
    function registrarRecentes() {
      var novos = [];
      if (selOv) { novos.push("ov:" + selOv.id); }
      if (selSfx) { novos.push("sfx:" + selSfx.id); }
      novos.forEach(function (k) {
        var i = recentes.indexOf(k);
        if (i >= 0) { recentes.splice(i, 1); }
        recentes.unshift(k);
      });
      if (recentes.length > 12) { recentes = recentes.slice(0, 12); }
      // Seleção não usa o debounce dos sliders: o editor pode escolher e
      // fechar o pop-up imediatamente; o botão rápido precisa enxergar o par
      // já nesse gesto.
      if (projetoPortaId && projetoAtualTr() !== projetoPortaId) { return; }
      try { ponte.salvarMemoria({ transicoes: { recentes: recentes.slice() } }); }
      catch (e) {
        if (ui && ui.toast) { ui.toast("Não consegui guardar esta seleção de transição.", "erro"); }
      }
    }

    // ---- casamento overlay ↔ SFX (tags -> categorias) ----
    function sfxQueCasam(ov) {
      if (!ov || !ov.tags || !ov.tags.length) { return []; }
      var cats = {};
      ov.tags.forEach(function (t) {
        (TAG2CAT[t] || []).forEach(function (c) { cats[c] = true; });
      });
      // Sugestao automatica usa somente efeitos realmente catalogados como
      // transicao. Foley, vozes e ambientes continuam disponiveis para escolha
      // manual, mas nunca entram num casamento automatico por coincidencia.
      var pool = sfxs.filter(function (s) {
        return s.grupo === "transicao" && cats[s.categoria];
      });
      return pool;
    }
    function sugerirSfx(ov) {
      var pool = sfxQueCasam(ov);
      var atual = selSfx ? selSfx.id : null;
      if (pool.length > 1 && atual) {
        pool = pool.filter(function (s) { return s.id !== atual; });
      }
      return sorteio(pool);
    }

    // ---- seleção ----
    function escolherOv(o, semSugestao) {
      selOv = o;
      if (!semSugestao && !sfxManual) {
        var sug = sugerirSfx(o);
        if (sug) { selSfx = sug; sfxSugerido = true; }
      }
      registrarRecentes();
      renderSel(); renderGrade(); renderSfx();
    }
    function escolherSfx(s, manual) {
      selSfx = s;
      sfxManual = !!manual;
      sfxSugerido = !manual;
      registrarRecentes();
      renderSel(); renderSfx();
    }

    // =============== layout ===============
    var parBox = h("section", "pt-par");
    parBox.setAttribute("aria-label", "Par selecionado");
    var biblioteca = h("section", "pt-biblioteca");
    biblioteca.setAttribute("aria-label", "Biblioteca de transições");
    var grade = h("div", "pt-ovgrid");
    grade.setAttribute("data-zoom", "2");
    var sfxHost = h("div", "pt-sfxlista");
    sfxHost.setAttribute("data-zoom", "2");
    var filtroVideoUI = null, filtroAudioUI = null;
    function setFiltroAberto(filtro, aberto) {
      if (!filtro) { return; }
      filtro.aberto = !!aberto;
      filtro.raiz.classList.toggle("aberto", filtro.aberto);
      filtro.botao.setAttribute("aria-expanded", filtro.aberto ? "true" : "false");
      filtro.lista.style.display = filtro.aberto ? "" : "none";
      if (filtro.aberto && filtro.lista.getBoundingClientRect && biblioteca.getBoundingClientRect) {
        filtro.lista.style.top = "calc(100% + 2px)";
        filtro.lista.style.bottom = "auto";
        var caixaLista = filtro.lista.getBoundingClientRect();
        var caixaBiblioteca = biblioteca.getBoundingClientRect();
        if (caixaLista.bottom > caixaBiblioteca.bottom) {
          filtro.lista.style.top = "auto";
          filtro.lista.style.bottom = "calc(100% + 2px)";
        }
      }
    }
    function fecharFiltros() {
      setFiltroAberto(filtroVideoUI, false);
      setFiltroAberto(filtroAudioUI, false);
    }
    function criarFiltro(tipo) {
      var filtro = { tipo: tipo, aberto: false };
      filtro.raiz = h("div", "pt-filtro pt-filtro-" + tipo);
      filtro.botao = ui.botao("Filtros", { classe: "pt-filtro-toggle" });
      filtro.botao.type = "button";
      filtro.rotulo = filtro.botao.querySelector("span");
      filtro.rotulo.classList.add("pt-filtro-rotulo");
      filtro.botao.appendChild(h("span", "pt-filtro-seta", "▾"));
      filtro.botao.setAttribute("aria-haspopup", "true");
      filtro.lista = h("div", "pt-filtro-lista");
      filtro.lista.setAttribute("role", "menu");
      filtro.raiz.appendChild(filtro.botao);
      filtro.raiz.appendChild(filtro.lista);
      filtro.botao.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (tipo === "video") { setFiltroAberto(filtroAudioUI, false); }
        else { setFiltroAberto(filtroVideoUI, false); }
        setFiltroAberto(filtro, !filtro.aberto);
      });
      setFiltroAberto(filtro, false);
      return filtro;
    }
    filtroVideoUI = criarFiltro("video");
    filtroAudioUI = criarFiltro("audio");

    function contemNo(raiz, alvo) {
      while (alvo) {
        if (alvo === raiz) { return true; }
        alvo = alvo.parentNode;
      }
      return false;
    }
    wrap.addEventListener("keydown", function (ev) {
      if (wrap.isConnected === false) { return; }
      if (ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27 || ev.which === 27) {
        fecharFiltros();
      }
    });
    wrap.addEventListener("click", function (ev) {
      if (wrap.isConnected === false) { return; }
      if (!contemNo(filtroVideoUI.raiz, ev.target) && !contemNo(filtroAudioUI.raiz, ev.target)) {
        fecharFiltros();
      }
    });

    var ctl = h("section", "pt-ctl");
    var ctlBar = h("div", "pt-ctl-bar");
    var ctlToggle = ui.botao("Ajustes", { classe: "pt-ctl-toggle" });
    ctlToggle.type = "button";
    ctlToggle.appendChild(h("span", "pt-ctl-chevron", "▷"));
    ctlBar.appendChild(ctlToggle);
    ctl.appendChild(ctlBar);
    var ctlCorpo = h("div", "pt-ctl-corpo");
    ctl.appendChild(ctlCorpo);
    function setAjustesAberto(aberto, salvar) {
      ctl.classList.toggle("aberto", !!aberto);
      ctlToggle.setAttribute("aria-expanded", aberto ? "true" : "false");
      ctlCorpo.style.display = aberto ? "" : "none";
      if (salvar) { salvarTrPorta({ ajustes_abertos: !!aberto }); }
    }
    ctlToggle.addEventListener("click", function () {
      setAjustesAberto(!ctl.classList.contains("aberto"), true);
    });
    setAjustesAberto(mem.ajustes_abertos === true, false);
    var acoes = h("footer", "pt-acoes");

    function atualizarZoom(input, alvo, tipo, output) {
      var nomes = { "1": "Pequeno", "2": "Médio", "3": "Grande" };
      var codigos = { "1": "P", "2": "M", "3": "G" };
      var valor = String(input.value || "2");
      var texto = nomes[valor];
      if (tipo === "audio") { texto += valor === "3" ? ", uma coluna" : ", duas colunas"; }
      alvo.setAttribute("data-zoom", valor);
      input.setAttribute("aria-valuetext", texto);
      output.textContent = codigos[valor];
      output.setAttribute("title", texto);
    }
    function criarZoom(tipo, alvo) {
      var label = h("label", "pt-zoom");
      label.setAttribute("title", tipo === "video" ? "Tamanho do mosaico de vídeos" : "Tamanho da lista de sons");
      label.appendChild(h("span", null, "−"));
      var input = document.createElement("input");
      input.type = "range"; input.min = "1"; input.max = "3"; input.step = "1"; input.value = "2";
      input.className = "pt-zoom-" + tipo;
      input.setAttribute("aria-label", tipo === "video" ? "Tamanho do mosaico de vídeos" : "Tamanho da lista de sons");
      label.appendChild(input);
      label.appendChild(h("span", null, "+"));
      var output = h("output", null, "M");
      label.appendChild(output);
      input.addEventListener("input", function () { atualizarZoom(input, alvo, tipo, output); });
      atualizarZoom(input, alvo, tipo, output);
      return label;
    }
    function criarBusca(tipo, aoBuscar) {
      var label = h("label", "pt-busca");
      label.appendChild(h("span", null, icons.svg("buscar", 12)));
      var input = document.createElement("input");
      input.type = "search";
      input.className = "pt-busca-" + tipo;
      input.placeholder = tipo === "video" ? "Buscar vídeo" : "Buscar som";
      input.setAttribute("aria-label", input.placeholder);
      input.addEventListener("input", function () {
        aoBuscar(String(input.value || "").toLowerCase().replace(/^\s+|\s+$/g, ""));
      });
      label.appendChild(input);
      return label;
    }
    function painelLista(tipo, titulo, dica, alvo, filtro, aoBuscar) {
      var painel = h("section", "pt-painel pt-painel-" + tipo);
      var cab = h("header", "pt-painel-cab");
      var tituloEl = h("span", "pt-painel-titulo");
      tituloEl.appendChild(h("span", null, titulo));
      var contagem = h("strong", "pt-contagem", "0");
      tituloEl.appendChild(contagem);
      cab.appendChild(tituloEl);
      cab.appendChild(h("span", "pt-painel-dica", dica));
      cab.appendChild(criarZoom(tipo, alvo));
      cab.appendChild(criarBusca(tipo, aoBuscar));
      cab.appendChild(filtro.raiz);
      var corpo = h("div", "pt-painel-corpo");
      painel.appendChild(cab);
      painel.appendChild(corpo);
      corpo.appendChild(alvo);
      return { painel: painel, corpo: corpo, contagem: contagem };
    }

    var painelVideo = painelLista("video", "Vídeo", "passe o mouse para ver", grade, filtroVideoUI,
      function (valor) { buscaVideo = valor; renderTags(); renderGrade(); });
    var painelAudio = painelLista("audio", "Áudio", "clique em ▶ para ouvir", sfxHost, filtroAudioUI,
      function (valor) { busca = valor; renderSfx(); });

    var divisor = h("div", "pt-divisor");
    divisor.setAttribute("role", "separator");
    divisor.setAttribute("tabindex", "0");
    divisor.setAttribute("aria-orientation", "horizontal");
    divisor.setAttribute("aria-label", "Ajustar espaço entre Vídeo e Áudio");
    divisor.setAttribute("aria-valuemin", "20");
    divisor.setAttribute("aria-valuemax", "80");
    var divisao = Number(mem.divisao);
    if (!isFinite(divisao)) { divisao = 0.56; }
    function limitarDivisao(valor) {
      valor = Math.round(Number(valor) * 100) / 100;
      if (valor < 0.2) { return 0.2; }
      if (valor > 0.8) { return 0.8; }
      return valor;
    }
    function aplicarDivisao(valor, salvar) {
      divisao = limitarDivisao(valor);
      painelVideo.painel.style.flex = divisao + " 1 0";
      painelAudio.painel.style.flex = (1 - divisao) + " 1 0";
      divisor.setAttribute("aria-valuenow", String(Math.round(divisao * 100)));
      divisor.setAttribute("aria-valuetext", Math.round(divisao * 100) + "% para Vídeo");
      if (salvar) { salvarTrPorta({ divisao: divisao }); }
    }
    divisor.addEventListener("keydown", function (ev) {
      if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") { return; }
      ev.preventDefault();
      aplicarDivisao(divisao + (ev.key === "ArrowDown" ? 0.05 : -0.05), true);
    });
    var arrastandoDivisor = false, vigiaDivisor = null;
    function removerArrastoDivisor() {
      arrastandoDivisor = false;
      if (document.removeEventListener) {
        document.removeEventListener("mousemove", moverDivisor);
        document.removeEventListener("mouseup", removerArrastoDivisor);
      }
      if (vigiaDivisor && typeof clearInterval === "function") { clearInterval(vigiaDivisor); }
      vigiaDivisor = null;
    }
    function moverDivisor(ev) {
      if (!arrastandoDivisor || wrap.isConnected === false) { removerArrastoDivisor(); return; }
      if (!biblioteca.getBoundingClientRect) { return; }
      var rect = biblioteca.getBoundingClientRect();
      if (!rect || !(rect.height > 0)) { return; }
      aplicarDivisao((Number(ev.clientY) - rect.top) / rect.height, true);
    }
    divisor.addEventListener("mousedown", function (ev) {
      if (!document.addEventListener) { return; }
      ev.preventDefault();
      arrastandoDivisor = true;
      document.addEventListener("mousemove", moverDivisor);
      document.addEventListener("mouseup", removerArrastoDivisor);
      if (typeof setInterval === "function") {
        vigiaDivisor = setInterval(function () {
          if (wrap.isConnected === false) { removerArrastoDivisor(); }
        }, 250);
      }
    });
    aplicarDivisao(divisao, false);

    biblioteca.appendChild(painelVideo.painel);
    biblioteca.appendChild(divisor);
    biblioteca.appendChild(painelAudio.painel);
    wrap.appendChild(parBox);
    wrap.appendChild(biblioteca);
    wrap.appendChild(ctl);
    wrap.appendChild(acoes);

    // ---- player de prévia (um só, reusado) ----
    var player = null;
    var sfxTocando = null;
    var sfxAtual = null;
    var tentativaSfx = 0;
    var tentativaSfxFalhou = 0;
    var errosSfx = {};
    var botoesSfx = {};
    var linhasSfx = {};
    var duracoesSfx = {};
    function chaveSfx(s) { return "sfx:" + String(s.id || norm(s.file)); }
    function atualizarEstadoSfx() {
      var chave, tocando, botao, linha, duracao;
      for (chave in botoesSfx) {
        if (!botoesSfx.hasOwnProperty(chave)) { continue; }
        botao = botoesSfx[chave];
        linha = linhasSfx[chave];
        duracao = duracoesSfx[chave];
        tocando = chave === sfxTocando && !!player;
        botao.innerHTML = tocando ? svgX("pausa", 11) : icons.svg("play", 11);
        botao.classList.toggle("tocando", !!tocando);
        botao.setAttribute("aria-pressed", tocando ? "true" : "false");
        botao.setAttribute("title", (tocando ? "pausar " : "ouvir ") + botao._nomeSfx);
        botao.setAttribute("aria-label", (tocando ? "pausar " : "ouvir ") + botao._nomeSfx);
        if (linha) {
          linha.classList.toggle("erro", !!errosSfx[chave]);
          linha.setAttribute("title", errosSfx[chave] ? mensagemErroSfx(linha._sfx) : botao._nomeSfx);
        }
        if (duracao) { duracao.innerHTML = errosSfx[chave] ? "não tocou" : duracao._duracaoSfx; }
      }
    }
    function mensagemErroSfx(s) {
      return "Não consegui ouvir “" + nomeSfx(s) + "”. Confira este arquivo: " + norm(s.file);
    }
    function falharSfx(s, tentativa) {
      var chave = chaveSfx(s);
      if (tentativa !== tentativaSfx || tentativaSfxFalhou === tentativa) { return; }
      tentativaSfxFalhou = tentativa;
      errosSfx[chave] = true;
      if (sfxTocando === chave) { sfxTocando = null; }
      atualizarEstadoSfx();
      ui.toast(mensagemErroSfx(s), "erro");
    }
    function garantirPlayer() {
      if (player) { return; }
      player = document.createElement("audio");
      player.preload = "metadata";
      player.addEventListener("ended", function () {
        sfxTocando = null;
        atualizarEstadoSfx();
      });
      player.addEventListener("error", function () {
        if (sfxAtual) { falharSfx(sfxAtual, tentativaSfx); }
      });
      // O audio não pode continuar sozinho depois que o pop-up fecha.
      player.addEventListener("timeupdate", function () {
        if (wrap.isConnected === false) {
          try { player.pause(); } catch (e) {}
          sfxTocando = null;
        }
      });
    }
    function ouvir(s) {
      if (s.dev || !env.isCEP) { ui.toast("A prévia do som toca dentro do Premiere.", "info"); return; }
      garantirPlayer();
      var chave = chaveSfx(s);
      var tentativa;
      if (sfxTocando === chave && !player.paused) {
        tentativaSfx++;
        try { player.pause(); } catch (ePausa) {}
        sfxTocando = null;
        atualizarEstadoSfx();
        return;
      }
      if (!player.paused) { try { player.pause(); } catch (eTroca) {} }
      tentativa = ++tentativaSfx;
      tentativaSfxFalhou = 0;
      sfxAtual = s;
      sfxTocando = chave;
      delete errosSfx[chave];
      player.src = fileurl(s.file);
      atualizarEstadoSfx();
      try {
        var tocando = player.play();
        if (tocando && tocando.catch) {
          tocando.catch(function () { falharSfx(s, tentativa); });
        }
      } catch (e) { falharSfx(s, tentativa); }
    }

    // =============== seleção atual + sugestão ===============
    function renderSel() {
      parBox.innerHTML = "";
      parBox.appendChild(h("p", "pt-par-lbl", "Par selecionado"));
      var gridPar = h("div", "pt-par-grid");
      var itemVideo = h("div", "pt-par-item");
      var thumbPar = h("span", "pt-par-thumb");
      if (selOv && (!selOv.dev && env.isCEP) && selOv.thumb) {
        var imgPar = document.createElement("img");
        imgPar.src = fileurl(selOv.thumb); imgPar.alt = "";
        thumbPar.appendChild(imgPar);
      } else if (selOv) {
        thumbPar.style.background = TAG_GRAD[(selOv.tags && selOv.tags[0]) || "abstrato"] || TAG_GRAD.abstrato;
      }
      itemVideo.appendChild(thumbPar);
      var copyVideo = h("span", "pt-par-copy");
      copyVideo.appendChild(h("small", null, "Vídeo"));
      copyVideo.appendChild(h("strong", "pt-par-video-nome",
        selOv ? nomeCurto(selOv.id, 34) : "Nenhum vídeo escolhido"));
      itemVideo.appendChild(copyVideo);
      var sortearVideo = ui.botao("sortear", { classe: "pt-troca pt-sortear-video" });
      sortearVideo.type = "button";
      sortearVideo.setAttribute("title", "Sortear um vídeo dentro da busca e do filtro atuais");
      sortearVideo.setAttribute("aria-label", "Sortear vídeo dentro da vista atual");
      sortearVideo.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var outroVideo = sorteio(overlaysDaVista());
        if (outroVideo) { escolherOv(outroVideo); }
      });
      itemVideo.appendChild(sortearVideo);
      gridPar.appendChild(itemVideo);
      gridPar.appendChild(h("span", "pt-par-mais", "+"));
      var itemAudio = h("div", "pt-par-item");
      itemAudio.appendChild(h("span", "pt-par-audio-icone", "♪"));
      var copyAudio = h("span", "pt-par-copy");
      copyAudio.appendChild(h("small", null, sfxSugerido ? "Áudio sugerido" : "Áudio"));
      copyAudio.appendChild(h("strong", "pt-par-audio-nome",
        selSfx ? nomeCurto(nomeSfx(selSfx), 34) : "Nenhum som escolhido"));
      itemAudio.appendChild(copyAudio);
      var sortearAudio = ui.botao("sortear", { classe: "pt-troca pt-sortear-audio" });
      sortearAudio.type = "button";
      sortearAudio.setAttribute("title", "Sortear um áudio dentro da busca e do filtro atuais");
      sortearAudio.setAttribute("aria-label", "Sortear áudio dentro da vista atual");
      sortearAudio.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var outroAudio = sorteio(sfxDaVista());
        if (outroAudio) { escolherSfx(outroAudio, true); }
      });
      itemAudio.appendChild(sortearAudio);
      gridPar.appendChild(itemAudio);
      parBox.appendChild(gridPar);
    }

    // =============== filtros suspensos ===============
    function adicionarOpcaoFiltro(filtro, rotulo, quantidade, ativo, aoEscolher) {
      var item = ui.botao(rotulo, {
        classe: "pt-filtro-item" + (ativo ? " ativo" : ""),
        onClick: function () {
          setFiltroAberto(filtro, false);
          aoEscolher();
        }
      });
      var nome = item.querySelector("span");
      nome.classList.add("pt-filtro-nome");
      item.appendChild(h("strong", "pt-filtro-qtd", String(quantidade)));
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", ativo ? "true" : "false");
      filtro.lista.appendChild(item);
    }
    function casaBuscaVideo(o) {
      if (!buscaVideo) { return true; }
      var alvo = (String(o.id || "") + " " + (o.tags || []).join(" ") + " " + String(o.src || "")).toLowerCase();
      return alvo.indexOf(buscaVideo) >= 0;
    }
    function contarTag(t) {
      var n = 0;
      overlays.forEach(function (o) {
        if (!casaBuscaVideo(o)) { return; }
        if (t === "todas" || (t === "favoritos" && ehFav("ov", o.id)) ||
            (o.tags && o.tags.indexOf(t) >= 0)) { n++; }
      });
      return n;
    }
    function overlaysDaVista() {
      return overlays.filter(function (o) {
        if (!casaBuscaVideo(o)) { return false; }
        if (tagAtiva === "todas") { return true; }
        if (tagAtiva === "favoritos") { return ehFav("ov", o.id); }
        return o.tags && o.tags.indexOf(tagAtiva) >= 0;
      });
    }
    function tagsDaBiblioteca() {
      var vistos = {}, extras = [], out = ["todas"], i, t;
      overlays.forEach(function (o) {
        (o.tags || []).forEach(function (tag) {
          tag = String(tag || "").toLowerCase();
          if (tag) { vistos[tag] = true; }
        });
      });
      for (i = 0; i < TAGS_PRIORIDADE.length; i++) {
        t = TAGS_PRIORIDADE[i];
        if (vistos[t]) { out.push(t); delete vistos[t]; }
      }
      for (t in vistos) {
        if (vistos.hasOwnProperty(t)) { extras.push(t); }
      }
      extras.sort();
      for (i = 0; i < extras.length; i++) { out.push(extras[i]); }
      out.push("favoritos");
      return out;
    }
    function renderTags() {
      filtroVideoUI.lista.innerHTML = "";
      tagsDaBiblioteca().forEach(function (t) {
        var n = contarTag(t);
        if (!n && t !== "todas" && t !== "favoritos") { return; } // categorias vazias não aparecem
        var nomesTag = { todas: "Todos", film: "Film", luz: "Luz", abstrato: "Abstrato",
          glitch: "Glitch", liquid: "Liquid", favoritos: "★ Favoritos" };
        adicionarOpcaoFiltro(filtroVideoUI, nomesTag[t] || t, n, tagAtiva === t, function () {
          tagAtiva = t; renderTags(); renderGrade();
        });
      });
      filtroVideoUI.rotulo.innerHTML = tagAtiva === "todas" ? "Filtros" :
        ({ film: "Film", luz: "Luz", abstrato: "Abstrato", glitch: "Glitch",
          liquid: "Liquid", favoritos: "★ Favoritos" }[tagAtiva] || tagAtiva);
    }

    // =============== grade de overlays ===============
    function chaveOverlay(o) { return "ov:" + String(o.id || norm(o.file)); }
    function mensagemErroOverlay(o) {
      return "Não consegui mostrar a prévia de “" + (o.id || "overlay sem nome") +
        "”. Confira este arquivo: " + (norm(o.file) || "caminho não informado");
    }
    function estadoErroOverlay(cel, o, comErro) {
      var aviso = cel.querySelector(".pt-preview-erro");
      if (comErro) {
        errosOverlay[chaveOverlay(o)] = true;
        cel.classList.add("erro");
        if (!aviso) {
          aviso = h("span", "pt-preview-erro", "prévia indisponível");
          cel.appendChild(aviso);
        }
        cel.setAttribute("title", mensagemErroOverlay(o));
        return;
      }
      delete errosOverlay[chaveOverlay(o)];
      cel.classList.remove("erro");
      if (aviso && aviso.parentNode) { aviso.parentNode.removeChild(aviso); }
      cel.setAttribute("title", o.id);
    }
    function celulaOv(o) {
      var cel = h("div", "pt-ov" + (selOv && selOv.id === o.id ? " sel" : ""));
      var devMode = !env.isCEP || o.dev;
      if (devMode) {
        var bg = h("div", "pt-dev-bg");
        bg.style.backgroundImage = TAG_GRAD[(o.tags && o.tags[0]) || "abstrato"] || TAG_GRAD.abstrato;
        cel.appendChild(bg);
      } else if (o.thumb) {
        var img = document.createElement("img");
        img.src = fileurl(o.thumb);
        img.alt = "";
        cel.appendChild(img);
      }
      var meta = h("div", "pt-ov-meta");
      meta.appendChild(h("strong", "pt-ov-nome", o.id || "overlay sem nome"));
      var detalhes = [];
      if (o.tags && o.tags.length) { detalhes.push(o.tags.join(" · ")); }
      if (o.dur !== undefined && o.dur !== null && o.dur !== "") { detalhes.push(o.dur + "s"); }
      meta.appendChild(h("small", null, detalhes.join(" · ")));
      cel.appendChild(meta);
      var check = h("span", "pt-ov-check", "✓");
      check.setAttribute("aria-hidden", "true");
      cel.appendChild(check);

      // estrela de favorito (SVG)
      var star = h("button", "pt-star" + (ehFav("ov", o.id) ? " on" : ""), svgX("estrela", 13));
      star.type = "button";
      star.setAttribute("title", ehFav("ov", o.id) ? "Desfavoritar vídeo" : "Favoritar vídeo");
      star.setAttribute("aria-label", star.getAttribute("title"));
      star.addEventListener("click", function (ev) {
        ev.stopPropagation();
        toggleFav("ov", o.id);
        star.classList.toggle("on", ehFav("ov", o.id));
        star.setAttribute("title", ehFav("ov", o.id) ? "Desfavoritar vídeo" : "Favoritar vídeo");
        star.setAttribute("aria-label", star.getAttribute("title"));
      });
      cel.appendChild(star);

      cel.setAttribute("title", o.id);
      cel.setAttribute("role", "button");
      cel.setAttribute("tabindex", "0");
      cel.setAttribute("aria-label", "Selecionar vídeo " + o.id);
      cel.addEventListener("click", function () { escolherOv(o); });
      cel.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault(); escolherOv(o);
        }
      });
      if (errosOverlay[chaveOverlay(o)]) { estadoErroOverlay(cel, o, true); }

      // hover-preview: <video muted loop> do mp4, carregado sob demanda;
      // se falhar (codec/arquivo), a thumb fica e o item mostra qual arquivo falhou
      cel.addEventListener("mouseenter", function () {
        if (devMode) { cel.classList.add("pt-dev-anim"); return; }
        if (cel._vid) { return; }
        if (!o.file) {
          if (!errosOverlay[chaveOverlay(o)]) { ui.toast(mensagemErroOverlay(o), "erro"); }
          estadoErroOverlay(cel, o, true);
          return;
        }
        var v = document.createElement("video");
        var falhou = false;
        function falhar() {
          if (falhou || cel._vid !== v) { return; }
          falhou = true;
          if (v.parentNode) { v.parentNode.removeChild(v); }
          cel._vid = null;
          estadoErroOverlay(cel, o, true);
          ui.toast(mensagemErroOverlay(o), "erro");
        }
        function tocou() {
          if (cel._vid === v) { estadoErroOverlay(cel, o, false); }
        }
        v.muted = true; v.loop = true; v.autoplay = true;
        v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
        v.addEventListener("error", falhar);
        v.addEventListener("playing", tocou);
        cel.appendChild(v);
        cel._vid = v;
        v.src = fileurl(o.file);
        try {
          var previa = v.play();
          if (previa && previa.then) {
            previa.then(tocou, falhar);
          } else if (previa && previa.catch) {
            previa.catch(falhar);
          }
        } catch (e) { falhar(); }
      });
      cel.addEventListener("mouseleave", function () {
        cel.classList.remove("pt-dev-anim");
        if (cel._vid) {
          try { cel._vid.pause(); } catch (e) {}
          if (cel._vid.parentNode) { cel._vid.parentNode.removeChild(cel._vid); }
          cel._vid = null;
        }
      });
      return cel;
    }
    function renderGrade() {
      var vista = overlaysDaVista();
      painelVideo.contagem.textContent = String(vista.length);
      grade.innerHTML = "";
      vista.forEach(function (o) { grade.appendChild(celulaOv(o)); });
      if (!vista.length) {
        grade.appendChild(h("p", "pt-vazio-lista", buscaVideo ?
          "Nenhum vídeo combina com esta busca." : "Nenhum vídeo combina com este filtro."));
      }
    }

    // =============== SFX em cards + busca e filtros horizontais ===============
    function barrasSfx(s) {
      var id = String(s.id || s.file || "som"), seed = 0, i, altura, html = "";
      for (i = 0; i < id.length; i++) { seed = (seed + id.charCodeAt(i) * (i + 3)) % 997; }
      for (i = 0; i < 20; i++) {
        altura = 22 + ((seed + i * 37 + (i % 3) * 17) % 70);
        html += '<i style="height:' + altura + '%"></i>';
      }
      return html;
    }
    function sfxRow(s) {
      var chave = chaveSfx(s);
      var r = h("div", "pt-sfxrow" + (selSfx && selSfx.id === s.id ? " sel" : "") +
        (errosSfx[chave] ? " erro" : ""));
      var play = h("button", "pt-ico-btn pt-play", icons.svg("play", 11));
      play.type = "button";
      play._nomeSfx = nomeSfx(s);
      play.setAttribute("aria-label", "ouvir " + nomeSfx(s));
      play.addEventListener("click", function (ev) { ev.stopPropagation(); ouvir(s); });
      r.appendChild(play);
      var copy = h("span", "pt-sfxcopy");
      copy.appendChild(h("strong", "pt-nm", nomeSfx(s)));
      copy.appendChild(h("small", "pt-sfxsub", (ROTULOS_CAT[s.categoria] || s.categoria || "Som") +
        (sfxSugerido && selSfx && selSfx.id === s.id ? " · sugerido" : "")));
      r.appendChild(copy);
      r.appendChild(h("span", "pt-sfxwave", barrasSfx(s)));
      var duracao = h("span", "pt-du num", errosSfx[chave] ? "não tocou" : s.dur + "s");
      duracao._duracaoSfx = s.dur + "s";
      r.appendChild(duracao);
      botoesSfx[chave] = play;
      r._sfx = s;
      linhasSfx[chave] = r;
      duracoesSfx[chave] = duracao;
      var star = h("button", "pt-ico-btn pt-sfxstar" + (ehFav("sfx", s.id) ? " on" : ""), svgX("estrela", 11));
      star.type = "button";
      star.setAttribute("title", ehFav("sfx", s.id) ? "Desfavoritar som" : "Favoritar som");
      star.setAttribute("aria-label", star.getAttribute("title"));
      star.addEventListener("click", function (ev) {
        ev.stopPropagation();
        toggleFav("sfx", s.id);
        star.classList.toggle("on", ehFav("sfx", s.id));
        star.setAttribute("title", ehFav("sfx", s.id) ? "Desfavoritar som" : "Favoritar som");
        star.setAttribute("aria-label", star.getAttribute("title"));
      });
      r.appendChild(star);
      r.setAttribute("role", "button");
      r.setAttribute("tabindex", "0");
      r.setAttribute("aria-label", "Selecionar som " + nomeSfx(s));
      r.addEventListener("click", function () { escolherSfx(s, true); });
      r.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault(); escolherSfx(s, true);
        }
      });
      return r;
    }
    function casaBusca(s) {
      if (!busca) { return true; }
      var alvo = (nomeSfx(s) + " " + (s.categoria || "") + " " + (s.id || "")).toLowerCase();
      return alvo.indexOf(busca) >= 0;
    }
    var ROTULOS_CAT = {
      whoosh: "Whooshes", impacto: "Impactos", click: "Cliques", glitch: "Glitches",
      riser: "Risers", drop_bass: "Graves e drops", papel: "Papel", camera: "Câmera",
      teclado: "Teclado", porta: "Portas", veiculo: "Veículos", vidro: "Vidro",
      madeira: "Madeira", eletrico: "Elétricos", laser: "Lasers", ficcao: "Ficção",
      notificacao: "Notificações", corpo: "Corpo", voz: "Vozes", multidao: "Multidão",
      agua: "Água", terremoto: "Terremoto", buzina: "Buzinas", zumbido: "Zumbidos",
      outros: "Outros"
    };
    function sfxNoFiltro(s) {
      if (filtroSfx === "todos") { return true; }
      if (filtroSfx === "favoritos") { return ehFav("sfx", s.id); }
      if (filtroSfx.indexOf("cat:") === 0) { return s.grupo === "transicao" && s.categoria === filtroSfx.slice(4); }
      if (filtroSfx === "foley") { return s.grupo === "foley"; }
      if (filtroSfx === "ambiente") { return s.grupo === "ambiente"; }
      if (filtroSfx === "outros") {
        return s.grupo !== "transicao" && s.grupo !== "foley" && s.grupo !== "ambiente";
      }
      return true;
    }
    function quantidadeSfx(filtro) {
      var anterior = filtroSfx, n = 0;
      filtroSfx = filtro;
      sfxs.forEach(function (s) { if (sfxNoFiltro(s)) { n++; } });
      filtroSfx = anterior;
      return n;
    }
    function sfxDaVista() {
      return sfxs.filter(function (s) { return casaBusca(s) && sfxNoFiltro(s); });
    }
    function adicionarFiltroSfx(rotulo, filtro, quantidade) {
      adicionarOpcaoFiltro(filtroAudioUI, rotulo, quantidade, filtroSfx === filtro, function () {
        filtroSfx = filtro; renderFiltrosSfx(); renderSfx();
      });
    }
    function renderFiltrosSfx() {
      filtroAudioUI.lista.innerHTML = "";
      adicionarFiltroSfx("Sugestões", "todos", sfxs.length);
      var presentes = {}, extras = [], prioridade = ["whoosh", "impacto", "click", "riser", "glitch", "drop_bass"];
      var i, categoria;
      sfxs.forEach(function (s) { if (s.grupo === "transicao") { presentes[s.categoria || "outros"] = true; } });
      for (i = 0; i < prioridade.length; i++) {
        categoria = prioridade[i];
        if (presentes[categoria]) {
          adicionarFiltroSfx(ROTULOS_CAT[categoria] || categoria, "cat:" + categoria, quantidadeSfx("cat:" + categoria));
          delete presentes[categoria];
        }
      }
      for (categoria in presentes) { if (presentes.hasOwnProperty(categoria)) { extras.push(categoria); } }
      extras.sort();
      for (i = 0; i < extras.length; i++) {
        categoria = extras[i];
        adicionarFiltroSfx(ROTULOS_CAT[categoria] || categoria, "cat:" + categoria, quantidadeSfx("cat:" + categoria));
      }
      adicionarFiltroSfx("★ Favoritos", "favoritos", quantidadeSfx("favoritos"));
      if (quantidadeSfx("foley")) { adicionarFiltroSfx("Foley", "foley", quantidadeSfx("foley")); }
      if (quantidadeSfx("ambiente")) { adicionarFiltroSfx("Ambientes", "ambiente", quantidadeSfx("ambiente")); }
      if (quantidadeSfx("outros")) { adicionarFiltroSfx("Outros", "outros", quantidadeSfx("outros")); }
      if (filtroSfx === "todos") { filtroAudioUI.rotulo.innerHTML = "Filtros"; }
      else if (filtroSfx === "favoritos") { filtroAudioUI.rotulo.innerHTML = "★ Favoritos"; }
      else if (filtroSfx === "foley") { filtroAudioUI.rotulo.innerHTML = "Foley"; }
      else if (filtroSfx === "ambiente") { filtroAudioUI.rotulo.innerHTML = "Ambientes"; }
      else if (filtroSfx === "outros") { filtroAudioUI.rotulo.innerHTML = "Outros"; }
      else if (filtroSfx.indexOf("cat:") === 0) {
        filtroAudioUI.rotulo.innerHTML = ROTULOS_CAT[filtroSfx.slice(4)] || filtroSfx.slice(4);
      }
    }
    function renderSfx() {
      var vista = sfxDaVista();
      var scrollAnterior = painelAudio.corpo.scrollTop || 0;
      botoesSfx = {};
      linhasSfx = {};
      duracoesSfx = {};
      painelAudio.contagem.textContent = String(vista.length);
      sfxHost.innerHTML = "";
      vista.forEach(function (s) { sfxHost.appendChild(sfxRow(s)); });
      if (!vista.length) {
        sfxHost.appendChild(h("p", "pt-vazio-lista",
          busca ? "Nenhum som combina com esta busca." : "Nenhum som combina com este filtro."));
      }
      atualizarEstadoSfx();
      painelAudio.corpo.scrollTop = scrollAnterior;
    }

    // =============== controles: componente / blend / duração / intensidade ===============
    var modoRow = h("div", "pt-blend pt-modo"), botoesModo = {};
    [["ambos", "Vídeo + áudio"], ["video", "Só vídeo"], ["audio", "Só áudio"]]
      .forEach(function (par) {
        var bm = h("button", "btn-mini" + (modoTr === par[0] ? " ativo" : ""), par[1]);
        bm.type = "button";
        bm.setAttribute("aria-pressed", modoTr === par[0] ? "true" : "false");
        botoesModo[par[0]] = bm;
        bm.addEventListener("click", function () {
          modoTr = par[0];
          for (var kModo in botoesModo) {
            if (botoesModo.hasOwnProperty(kModo)) {
              botoesModo[kModo].classList.toggle("ativo", kModo === modoTr);
              botoesModo[kModo].setAttribute("aria-pressed", kModo === modoTr ? "true" : "false");
            }
          }
          salvarTrPorta({ modo: modoTr });
        });
        modoRow.appendChild(bm);
      });
    ctlBar.appendChild(modoRow);

    var blendRow = h("label", "pt-mistura");
    var blendSel = document.createElement("select");
    blendSel.className = "pt-select";
    BLENDS.forEach(function (b) {
      var op = document.createElement("option");
      op.value = b; op.textContent = b;
      blendSel.appendChild(op);
    });
    blendSel.value = (mem.blend && BLENDS.indexOf(mem.blend) >= 0) ? mem.blend : "Screen";
    blendSel.setAttribute("aria-label", "Mistura do vídeo");
    blendSel.addEventListener("change", function () {
      salvarTrPorta({ blend: blendSel.value });
    });
    blendRow.appendChild(blendSel);
    ctlBar.appendChild(blendRow);

    var durVal = Number(mem.duracao);
    if (!(durVal >= 1 && durVal <= 31)) { durVal = 8; }
    var slDur = ui.sliderVivo("Duração do efeito", 1, 31, durVal, function (v) {
      return v >= 31 ? "Completo" : v + " quadros";
    });
    slDur.el.classList.add("pt-campo");
    var inputDur = slDur.el.querySelector(".sl-range");
    if (inputDur) { inputDur.setAttribute("aria-label", "Duração da transição em quadros"); }
    slDur.aoMudar(function (v) { salvarTrPorta({ duracao: v }); });
    ctlCorpo.appendChild(slDur.el);

    var intVal = Number(mem.intensidade);
    if (!(intVal >= 10 && intVal <= 100)) { intVal = 100; }
    var slInt = ui.sliderVivo("Intensidade — suave → forte", 10, 100, intVal, function (v) {
      return v + "%";
    });
    slInt.el.classList.add("pt-campo");
    var inputInt = slInt.el.querySelector(".sl-range");
    if (inputInt) { inputInt.setAttribute("aria-label", "Intensidade do vídeo e do som"); }
    slInt.aoMudar(function (v) { salvarTrPorta({ intensidade: v }); });
    ctlCorpo.appendChild(slInt.el);

    // =============== aplicar / som no playhead ===============
    var btnAplicar = ui.botao("Aplicar nos cortes da seleção", {
      familia: "vio", cta: true, icone: "transicoes",
      onClick: aplicar
    });
    acoes.appendChild(btnAplicar);

    var btnPlayhead = ui.botao("Som no playhead", {
      classe: "sec", icone: "mais",
      onClick: function () {
        if (!selSfx) { ui.toast("Escolha um som primeiro (clique numa linha da lista).", "erro"); return; }
        sfxNoPlayhead(selSfx);
      }
    });
    acoes.appendChild(btnPlayhead);

    function setBusyTr(on, btn, txtOn, txtOff) {
      busy = on;
      var span = btn.querySelector("span");
      if (span) { span.textContent = on ? txtOn : txtOff; }
      if (on) { btn.setAttribute("disabled", "1"); } else { btn.removeAttribute("disabled"); }
    }

    function aplicar() {
      if (busy) { return; }
      if (modoTr !== "audio" && !selOv) {
        ui.toast("Escolha um overlay primeiro (clique numa miniatura).", "erro"); return;
      }
      if (modoTr !== "video" && !selSfx) {
        ui.toast("Escolha um som primeiro (clique numa linha da lista).", "erro"); return;
      }
      var v = slDur.valor(), completo = v >= 31;
      var args = [
        modoTr === "audio" ? "" : norm(selOv.file),
        modoTr === "video" ? "" : norm(selSfx.file),
        blendSel.value,
        String(completo ? 0 : v),
        completo ? "1" : "0",
        String(selOv ? (selOv.dur || 1.5) : 1.5),
        String(selSfx ? (selSfx.dur || 1) : 0),
        String(selOv ? (selOv.w || 0) : 0),
        String(selOv ? (selOv.h || 0) : 0),
        String(selSfx ? (selSfx.attack || 0) : 0),
        String(slInt.valor()),
        modoTr
      ];
      setBusyTr(true, btnAplicar, "aplicando…", "Aplicar nos cortes da seleção");
      executarNoContextoDaPorta("Aplicar transições", function (ctx) {
        var sequenceID = String(ctx.sequenceID || "");
        if (env && env.isMac) { return trAplicarAtomica(args, sequenceID); }
        return chamarTr("trAplicar", args.concat([sequenceID]));
      }).then(function (r) {
        setBusyTr(false, btnAplicar, "", "Aplicar nos cortes da seleção");
        var n = (r && r.pontos) || 0;
        var falhas = (r && r.falhas) || 0;
        var txt = n + (n === 1 ? " transição aplicada" : " transições aplicadas") +
          (n > 0 ? sufOk(r && r.undoUnico === true ? true : false) : "");
        if (falhas) { txt += " · " + falhas + (falhas === 1 ? " corte falhou" : " cortes falharam"); }
        if (r && r.avisos && r.avisos.length) { ui.toast(r.avisos.join(" · "), "info"); }
        ui.toast(txt, falhas ? "info" : "ok");
        est.acao(n + " transições nos cortes" + (falhas ? " · parcial" : ""));
        registrarRecentes();
      }).catch(function (e) {
        setBusyTr(false, btnAplicar, "", "Aplicar nos cortes da seleção");
        ui.toast(erroLeigoTr(e), e && e.contextoMudou ? "info" : "erro");
      });
    }

    function sfxNoPlayhead(s) {
      if (busy) { return; }
      setBusyTr(true, btnPlayhead, "colocando…", "Som no playhead");
      executarNoContextoDaPorta("Colocar SFX no playhead", function (ctx) {
        return chamarTr("trSfxPlayhead", [norm(s.file), String(s.dur || 1),
          String(slInt.valor()), String(ctx.sequenceID || "")]);
      })
        .then(function (r) {
          setBusyTr(false, btnPlayhead, "", "Som no playhead");
          ui.toast("som na agulha" + (r && r.track ? " (" + r.track + ")" : "") + sufOk(), "ok");
          est.acao("Som no playhead");
          selSfx = s; sfxManual = true; sfxSugerido = false;
          registrarRecentes();
          renderSel(); renderSfx();
        }).catch(function (e) {
          setBusyTr(false, btnPlayhead, "", "Som no playhead");
          ui.toast(erroLeigoTr(e), e && e.contextoMudou ? "info" : "erro");
        });
    }

    function erroLeigoTr(e) {
      var m = String((e && e.message) || e || "").replace(/^ERRO\s*/, "");
      if (/Selecione 2 takes/i.test(m)) { return "Selecione 2 takes na timeline (lado a lado, ou em 2 faixas)."; }
      if (/sem sequência|sem sequencia/i.test(m)) { return "Abra uma sequência no Premiere primeiro."; }
      if (/importar/i.test(m)) { return "Não consegui importar o arquivo da biblioteca. Confira se o drive dela está acessível."; }
      if (/faixa de áudio|faixa de audio/i.test(m)) { return "Não achei faixa de áudio livre — crie uma faixa vazia e tente de novo."; }
      return m || "Não consegui aplicar. Tente de novo.";
    }

    // =============== primeira pintura ===============
    renderSel();
    renderTags();
    renderGrade();
    renderFiltrosSfx();
    renderSfx();
  };

  // ==================================================================
  //  Reforma 2026-07-10: TRANSIÇÕES como AÇÃO — o clique repete o ÚLTIMO
  //  par overlay+som (memória do projeto) nos cortes da seleção; o ✏ abre
  //  o catálogo completo (a mesma UI de sempre, agora em pop-up).
  // ==================================================================
  VIBE.acoes.transicoes = {
    id: "transicoes", nome: "Transições", familia: "vio", icone: "transicoes",
    padrao: {},
    semCabecalhoPopup: true,
    semRodapePopup: true,
    obs: "escolha o par overlay+som e aplique por aqui — o próximo clique no botão repete o último par nos cortes da seleção",
    popup: function (host, api) { VIBE.tools.transicoes(host, api); },
    rodar: function (_ajustes, _progresso, contextoAcao) {
      return Promise.resolve().then(function () {
        // Tarefa 19 (Lote F, dieta do instalador): as transições
        // proprietárias agora são um componente remoto (D7 do plano),
        // baixado/verificado fora do payload principal. Sem ele, mostra o
        // CTA de Ajustes em vez de recusar por "biblioteca não encontrada".
        if (VIBE.componentesRemotos && !VIBE.componentesRemotos.exigirTransicoes()) {
          return null;
        }
        var mem = memTr();
        var modo = (mem.modo === "video" || mem.modo === "audio") ? mem.modo : "ambos";
        var rec = mem.recentes || [];
        var ovId = null, sfxId = null;
        rec.forEach(function (k) {
          if (!ovId && k.indexOf("ov:") === 0) { ovId = k.slice(3); }
          if (!sfxId && k.indexOf("sfx:") === 0) { sfxId = k.slice(4); }
        });
        if (modo !== "audio" && !ovId) { throw new Error("Escolha um overlay primeiro — abra o ✏ das Transições."); }
        if (modo !== "video" && !sfxId) { throw new Error("Escolha um som primeiro — abra o ✏ das Transições."); }
        var cat = lerCatalogo();
        if (!cat.ok) { throw new Error("Não achei a biblioteca de transições — abra o ✏ pra ver o caminho esperado."); }
        var ov = null, sfx = null;
        (cat.data.overlays || []).forEach(function (o) { if (o.id === ovId) { ov = o; } });
        (cat.data.sfx || []).forEach(function (s) { if (s.id === sfxId) { sfx = s; } });
        if (modo !== "audio" && !ov) { throw new Error("O último overlay usado saiu da biblioteca — escolha outro no ✏."); }
        if (modo !== "video" && !sfx) { throw new Error("O último som usado saiu da biblioteca — escolha outro no ✏."); }
        var v = Number(mem.duracao); if (!(v >= 1 && v <= 31)) { v = 8; }
        var intens = Number(mem.intensidade); if (!(intens >= 10 && intens <= 100)) { intens = 100; }
        var blend = (mem.blend && BLENDS.indexOf(mem.blend) >= 0) ? mem.blend : "Screen";
        var completo = v >= 31;
        var args = [modo === "audio" ? "" : norm(ov.file),
          modo === "video" ? "" : norm(sfx.file), blend,
          String(completo ? 0 : v), completo ? "1" : "0",
          String(ov ? (ov.dur || 1.5) : 1.5),
          String(sfx ? (sfx.dur || 1) : 0),
          String(ov ? (ov.w || 0) : 0), String(ov ? (ov.h || 0) : 0),
          String(sfx ? (sfx.attack || 0) : 0), String(intens), modo];
        var sequenceID = String(contextoAcao && contextoAcao.sequenceID || "");
        var aplicarPromessa = env && env.isMac ? trAplicarAtomica(args, sequenceID) :
          chamarTr("trAplicar", args.concat([sequenceID]));
        return aplicarPromessa.then(function (r) {
          var n = (r && r.pontos) || 0;
          var falhas = (r && r.falhas) || 0;
          if (r && r.avisos && r.avisos.length) { ui.toast(r.avisos.join(" · "), "info"); }
          return n + (n === 1 ? " transição aplicada" : " transições aplicadas") +
            " nos cortes da seleção (" + (ov ? nomeCurto(ov.id, 22) : "só áudio") +
            (sfx ? " + " + nomeCurto(nomeSfx(sfx), 22) : "") + ")" +
            (falhas ? " · " + falhas + (falhas === 1 ? " corte falhou" : " cortes falharam") : "");
        });
      });
    }
  };
})();
