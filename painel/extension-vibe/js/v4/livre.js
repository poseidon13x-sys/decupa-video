/* DECUPA.VIDEO v4 — livre.js (Fase E)
   Ferramentas reais da aba LIVRE. Registra VIBE.tools[id] = function(container, ferrObj)
   pra: burst, surpresa, trocar, tapaburaco, colabatida, cortebatida, cobrir,
   minidiretor, speed ramp, flash, bounce, glitch e flicker
   (enquadrar/transicoes sao da Fase F, em portas.js).

   Gramatica unica (mockup burst-detalhe.html): pool -> sliders com valor vivo ->
   resultado calculado ao vivo -> 1 CTA "Aplicar no playhead" -> toast com Ctrl+Z.
   Nada e sobrescrito: insercoes vao em track ACIMA (editarInserirClipes) ou em vao
   livre; a unica excecao consciente e o 'trocar', que substitui EXATAMENTE o espaco
   do clipe alvo (a razao de ser da ferramenta; Ctrl+Z desfaz).

   Pool hibrida (mockup pool-design.html, opcao C): chips automaticos com contagem
   REAL dos manifests (ouro/variacoes/duvida/descartados) + pools nomeadas do usuario
   (vibe_projeto.json pools_usuario[]) + "Selecao na timeline" + "Aleatorio";
   "+ pool da selecao" cria na hora; segurar o chip do usuario = renomear/apagar.
   O chip ativo persiste no VIBE.estado (statusbar mostra).

   Fonte de dados: leitor leve proprio dos manifests (duplica de proposito a leitura
   do takes.js — sem importar dele). Acoes no Premiere/brain passam SEMPRE pela
   VIBE.ponte (evalJsx/rodarPython/cancelar) — nao existe ponte propria aqui.
   Logica pesada: brain/editar/livre.py (CLI --acao ... --job job.json).
   Helpers ExtendScript proprios: jsx/livre.jsx (trocar/mover/razor pontuais).

   Dev (sem CEP): tudo navegavel — timeline/playhead mockados pela ponte, pool com
   contagens fake, grade local simulada (124 BPM + fills) e aplicacoes simuladas
   (toast "simulado"). Estilos proprios prefixados .lv- injetados 1x. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.tools = VIBE.tools || {};

  var ui = VIBE.ui, icons = VIBE.icons, est = VIBE.estado, env = VIBE.env, cfg = VIBE.config;
  var fs = env && env.fs;
  var isCEP = env && env.isCEP;

  // ---------------------------------------------------------------- estilos .lv-
  function injetarCSS() {
    if (document.getElementById("lv-css")) { return; }
    var s = document.createElement("style"); s.id = "lv-css";
    s.textContent = [
      ".lv-pool{margin-bottom:14px;}",
      ".lv-pool-lbl{color:var(--mut);font-size:9px;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;}",
      ".lv-carregando{padding:22px;text-align:center;color:var(--mut2);font-size:11px;}",
      ".lv-empty{margin:4px 0 12px;padding:14px;border-radius:10px;background:var(--bg-soft);border:1px dashed var(--linha2);color:var(--mut2);font-size:11.5px;line-height:1.55;text-align:center;}",
      ".lv-empty .btn{margin:10px auto 0;}",
      ".lv-info{background:var(--bg-soft);border:1px dashed var(--linha2);border-radius:8px;padding:8px 10px;margin-bottom:12px;font-size:11px;color:var(--mut2);text-align:center;line-height:1.5;}",
      ".lv-info b{color:var(--txt-tit);font-weight:600;} .lv-info .num{color:var(--c2,var(--cor-lar2));}",
      ".lv-aviso{background:rgba(255,215,0,.06);border:1px dashed rgba(255,215,0,.35);border-radius:8px;padding:7px 10px;margin-bottom:12px;font-size:10.5px;color:var(--cor-gld2);text-align:center;}",
      ".lv-jan{position:relative;height:26px;background:var(--bg2);border:1px solid var(--linha2);border-radius:7px;margin-bottom:12px;overflow:hidden;}",
      ".lv-jan-win{position:absolute;top:2px;bottom:2px;background:rgba(var(--c-rgb,255,122,60),.35);border:1px solid rgba(var(--c-rgb,255,122,60),.8);border-radius:5px;}",
      ".lv-jan-lbl{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-between;padding:0 7px;font-size:9px;color:var(--mut);pointer-events:none;}",
      ".lv-jan3{display:flex;gap:8px;margin-bottom:8px;} .lv-jan3 .btn{flex:1;}",
      ".lv-nudge{display:flex;gap:8px;margin-bottom:12px;} .lv-nudge .btn{flex:1;}",
      ".lv-row{display:flex;gap:8px;align-items:center;margin-top:4px;}",
      ".lv-row .btn.cta{flex:1;}",
      ".lv-cancel{flex:none;}",
      ".lv-big{width:100%;padding:14px 12px;font-size:13px;}",
      ".lv-last{margin-top:10px;text-align:center;color:var(--mut2);font-size:10.5px;} .lv-last b{color:var(--c2,var(--cor-lar2));}",
      ".lv-inp{margin-bottom:12px;} .lv-inp label{display:block;color:var(--mut2);font-size:10px;margin-bottom:5px;}",
      ".lv-inp .lv-inp-row{display:flex;align-items:center;gap:6px;}",
      ".lv-inp input{flex:1;background:var(--bg2);border:1px solid var(--linha2);border-radius:7px;color:var(--txt);font:inherit;font-size:12px;padding:7px 9px;outline:none;}",
      ".lv-inp input:focus{border-color:rgba(var(--c-rgb,255,122,60),.55);}",
      ".lv-inp input[disabled]{opacity:.45;}",
      ".lv-inp input[type=number]{font-family:var(--mono);max-width:88px;}",
      ".lv-inp .lv-suf{color:var(--mut);font-size:11px;}",
      ".lv-refresh{background:var(--bg-soft);border:1px solid var(--linha2);border-radius:6px;color:var(--mut2);font:inherit;font-size:10px;cursor:pointer;padding:3px 9px;}",   /* item 15: botão, não link */
      ".lv-refresh:hover{color:var(--txt);border-color:var(--mut);}",
      ".lv-swap{background:var(--bg-soft);border:1px solid var(--linha2);border-radius:8px;padding:9px 11px;margin-bottom:12px;font-size:11px;color:var(--mut2);line-height:1.7;}",
      ".lv-swap b{color:var(--txt-tit);} .lv-swap .num{color:var(--c2,var(--cor-lar2));}",
      ".lv-troca-auto,.lv-troca-pick{color:var(--c2,var(--cor-lar2));cursor:pointer;text-decoration:underline;font:inherit;font-size:10.5px;background:none;border:0;padding:0;}",
      ".lv-troca-auto:hover,.lv-troca-pick:hover{opacity:.8;}",
      ".lv-modal-inp{width:100%;background:var(--bg2);border:1px solid var(--linha2);border-radius:7px;color:var(--txt);font:inherit;font-size:12px;padding:8px 10px;outline:none;margin-top:8px;}",
      ".lv-apagar{margin-top:10px;background:rgba(255,80,80,.08);border:1px solid rgba(255,80,80,.4);color:#ff9a9a;border-radius:7px;padding:7px 10px;font:inherit;font-size:11px;cursor:pointer;width:100%;}",
      ".lv-mut{color:var(--mut);font-size:10px;line-height:1.5;margin-top:10px;text-align:center;}"
    ].join("\n");
    document.head.appendChild(s);
  }

  // ---------------------------------------------------------------- utils
  function h(t, c, html) { return ui.h(t, c, html); }
  function baseName(p) {
    p = String(p || ""); var a = p.replace(/\\/g, "/").split("/");
    return a[a.length - 1].replace(/\.[^.]+$/, "");
  }
  function fmtS(x) { return (Number(x) || 0).toFixed(1).replace(".", ",") + "s"; }
  function fmtT(x) { return (Number(x) || 0).toFixed(2).replace(".", ",") + "s"; }
  // Dados da timeline/manifesto pertencem ao host. No CEP, HTML injetado pode
  // alcançar o Node habilitado: as prévias abaixo só os colocam como texto.
  function limparPrevia(host) { host.textContent = ""; }
  function textoPrevia(host, valor) {
    var no = document.createElement("span"); no.textContent = String(valor == null ? "" : valor);
    host.appendChild(no); return no;
  }
  function tagPrevia(host, tag, classe, valor) {
    var no = document.createElement(tag);
    if (classe) { no.className = classe; }
    no.textContent = String(valor == null ? "" : valor);
    host.appendChild(no); return no;
  }
  function quebraPrevia(host) { host.appendChild(document.createElement("br")); }
  function renderPreviaTroca(host, r, esc, aoAutomatico, aoEscolher) {
    limparPrevia(host);
    textoPrevia(host, r.gesto + ": "); tagPrevia(host, "b", "", r.atual); textoPrevia(host, " ");
    tagPrevia(host, "span", "num", fmtS(r.substituir.dur)); quebraPrevia(host);
    if (esc) {
      textoPrevia(host, "🎯 vai trocar por: "); tagPrevia(host, "b", "", esc.nome || esc.src);
      textoPrevia(host, " — ");
      var automatico = tagPrevia(host, "button", "lv-troca-auto", "✕ automático");
      automatico.setAttribute("type", "button");
      if (aoAutomatico) { automatico.addEventListener("click", aoAutomatico); }
      return automatico;
    }
    textoPrevia(host, "próximo candidato: "); tagPrevia(host, "b", "", r.candidato); textoPrevia(host, " ");
    tagPrevia(host, "span", "num", (r.ciclo + 1) + " de " + r.n_candidatos);
    textoPrevia(host, " — clique repetido cicla"); quebraPrevia(host);
    var escolher = tagPrevia(host, "button", "lv-troca-pick", "🎯 escolher take específico →");
    escolher.setAttribute("type", "button");
    if (aoEscolher) { escolher.addEventListener("click", aoEscolher); }
    return escolher;
  }
  function renderPreviaJanela(host, info) {
    var dur = info.alvo.end - info.alvo.start;
    var folga = (info.take.out - info.take["in"]) - dur;
    limparPrevia(host);
    textoPrevia(host, "corte de "); tagPrevia(host, "b", "", info.base); textoPrevia(host, " ");
    tagPrevia(host, "span", "num", fmtS(dur));
    textoPrevia(host, " (" + info.gesto + ") · take decupado (" + (info.take.pilha || "?") + ") ");
    tagPrevia(host, "span", "num", fmtS(info.take.out - info.take["in"])); quebraPrevia(host);
    if (folga <= 0.05) { textoPrevia(host, "o corte usa o take INTEIRO — não tem pra onde deslizar"); }
    else {
      textoPrevia(host, "mostrando ");
      tagPrevia(host, "b", "", janelaPosLabel((info.alvo.inPoint - info.take["in"]) / folga));
      textoPrevia(host, " · dá pra deslizar "); tagPrevia(host, "span", "num", fmtS(folga));
    }
  }
  function renderPreviaColaBatida(host, item) {
    var ms = Math.round(item.delta * 1000);
    limparPrevia(host);
    textoPrevia(host, "corte mais próximo (nenhum selecionado): ");
    tagPrevia(host, "b", "", baseName(item.clip.path)); textoPrevia(host, " em ");
    tagPrevia(host, "span", "num", fmtT(item.clip.start));
    textoPrevia(host, " (V" + ((item.clip.track || 0) + 1) + ")"); quebraPrevia(host);
    if (item.motivo) {
      tagPrevia(host, "b", "", "não vou puxar"); textoPrevia(host, foraBatidaTxt([item]));
      return;
    }
    textoPrevia(host, "batida mais próxima: "); tagPrevia(host, "span", "num", fmtT(item.alvo));
    textoPrevia(host, " · puxão de ");
    tagPrevia(host, "span", "num", (ms > 0 ? "+" : "") + ms + "ms");
    textoPrevia(host, " · grade " + item.cam.bpm + " BPM");
  }
  function renderPreviaColaSelecionados(host, r, vao) {
    limparPrevia(host); tagPrevia(host, "b", "", r.itens.length + " cortes selecionados"); quebraPrevia(host);
    textoPrevia(host, vao ? "vou puxar " + vao + ", cada um pra batida mais próxima do próprio início"
      : "nenhum vai ser puxado");
    textoPrevia(host, foraBatidaTxt(r.itens));
  }
  VIBE.renderPreviaTroca = renderPreviaTroca;
  VIBE.renderPreviaJanela = renderPreviaJanela;
  VIBE.renderPreviaColaBatida = renderPreviaColaBatida;
  // regiao marcada VALIDA a partir do in/out da sequencia, ou null ("sem regiao").
  // Blinda contra a sentinela do Premiere (in ~ -400000 quando nada marcado): uma
  // regiao real tem in>=0, out>in e valores finitos/sensatos. Funcao PURA/testavel.
  function normalizarRegiao(inS, outS) {
    inS = Number(inS); outS = Number(outS);
    if (!isFinite(inS) || !isFinite(outS)) { return null; }
    if (inS < 0 || outS <= inS) { return null; }
    if (inS > 1e6 || outS > 1e6) { return null; }   // > ~11 dias = sentinela absurda
    return [inS, outS];
  }
  VIBE.normalizarRegiao = normalizarRegiao;   // exposto pra teste/uso externo
  function lerJson(p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } }
  function existe(p) { try { return fs.existsSync(p); } catch (e) { return false; } }
  function absPath(pasta, p) {
    if (!p) { return null; }
    p = String(p);
    if (/^[a-zA-Z]:/.test(p) || p.charAt(0) === "/") { return p; }
    return env.join(pasta, p);
  }
  function seed() { return Math.floor(Math.random() * 1e6); }

  // ---------------------------------------------------------------- Fase 4: leitura multi-evento
  // A Livre "carrega varios manifestos": uma pool do usuario pode referenciar takes
  // de eventos diferentes (a ref carrega t.evento desde usarComoPool). Aqui a gente
  // espelha o takes.js (carregarEvento/resolverManifest) SEM importar dele, do jeito
  // que o resto do livre.js le os manifests (leitor leve proprio). Spec §8.2.
  function normSrc(p) { return baseName(p).toLowerCase(); }
  function normOrig(p) {
    var s = String(p || "").replace(/\\/g, "/").replace(/\/+$/g, "");
    return env.isMac ? s : s.toLowerCase();
  }
  function fpsManifesto(man) { return Number(((man || {}).sequencia || {}).fps || (man || {}).fps || 30) || 30; }

  // Fala continua visível em Takes/acervos, mas não é matéria-prima das
  // ferramentas de imagem. A anotação embutida viaja junto com o acervo;
  // por isso também reconhecemos manifestos antigos que ainda misturam os
  // mesmos arquivos em `takes` de Movimento.
  function fontesFalaDoManifesto(man, manifestoDeFala) {
    man = man || {};
    var out = {}, ids = {}, fala = ((man.anotacoes || {}).fala) || {};
    function add(p) { var k = normOrig(p); if (k) { out[k] = 1; } }
    function addOriginais(originais) {
      originais = originais || {};
      for (var k in originais) {
        if (originais.hasOwnProperty(k)) { ids[k] = 1; add(originais[k]); }
      }
    }
    function addClipes(clipes) {
      (clipes || []).forEach(function (c) {
        if (typeof c === "string") { add(c); return; }
        if (c.src) { ids[c.src] = 1; }
        add(c.original || c.orig || c.path);
      });
    }
    if (manifestoDeFala || man.origem_takes === "fala") {
      addOriginais(man.originais);
      addClipes((man.takes || []).concat(man.lixo || [], man.clipes || []));
    }
    addOriginais(fala.originais);
    addClipes((fala.takes || []).concat(fala.lixo || [], fala.clipes || []));
    addClipes(((fala.entrada || {}).fontes) || []);
    var orig = man.originais || {}, prox = man.proxies || {};
    for (var id in ids) {
      if (!ids.hasOwnProperty(id)) { continue; }
      add(orig[id] || id);
      add(prox[id]);
    }
    return out;
  }
  function takeEhFala(man, take, original) {
    if (!take) { return false; }
    if (take.origem === "fala" || (man && man.origem_takes === "fala")) { return true; }
    return !!fontesFalaDoManifesto(man)[normOrig(original || take.orig || take.original || take.src)];
  }
  function juntarFontesFala(destino, novas) {
    for (var k in (novas || {})) { if (novas.hasOwnProperty(k)) { destino[k] = 1; } }
    return destino;
  }
  function fontesFalaDoProjeto(mem, pasta) {
    mem = mem || {};
    var dec = mem.decupagens || {}, caminhos = [], vistos = {}, out = {};
    function fila(p, fala) {
      p = absPath(pasta, p);
      if (!p || vistos[normOrig(p)]) { return; }
      vistos[normOrig(p)] = 1; caminhos.push({ caminho: p, fala: !!fala });
    }
    fila(dec.movimento, false); fila(dec.fala, true);
    var acervos = mem.acervos || {};
    for (var nome in acervos) { if (acervos.hasOwnProperty(nome)) { fila(acervos[nome], false); } }
    caminhos.forEach(function (item) {
      if (existe(item.caminho)) {
        juntarFontesFala(out, fontesFalaDoManifesto(lerJson(item.caminho), item.fala));
      }
    });
    return out;
  }
  function separarClipesImagem(clips, fontesFala) {
    var out = { imagem: [], fala: [] };
    (clips || []).forEach(function (c) {
      var caminho = c && (c.path || c.orig || c.original);
      var ehFala = c && (c.origem === "fala" || !!(fontesFala || {})[normOrig(caminho)]);
      out[ehFala ? "fala" : "imagem"].push(c);
    });
    return out;
  }

  function carregarEvento(resolucao, nome, eventoId) {
    var lista = resolucao.todos || [], descritor = null;
    if (eventoId) {
      for (var j = 0; !descritor && j < lista.length; j++) {
        if (lista[j].id === eventoId) { descritor = lista[j]; }
      }
    } else if (nome === "__ativo__") { descritor = resolucao.ativo; }
    for (var i = 0; !descritor && i < lista.length; i++) {
      if (lista[i].nome === nome) { descritor = lista[i]; }
    }
    return descritor ? { evento: descritor.nome, eventoId: descritor.id,
      manifesto: descritor.manifesto, man: descritor.man, status: descritor.status } :
      { evento: nome, eventoId: "", manifesto: null, man: null, status: "ausente" };
  }

  // v2: original + frame exato. v1: src + 0,1s, apenas para migracao em memoria.
  // orig SEMPRE o original mapeado (nunca o proxy), por decisao do projeto.
  function resolverRefNoManifesto(fonte, r) {
    var man = fonte && fonte.man;
    if (!man || !r) { return null; }
    var orig = man.originais || {};
    var prox = man.proxies || {};
    var todos = (man.takes || []).concat(man.lixo || []);
    var fps = fpsManifesto(man), ehV2 = Number(r.v) === 2;
    var alvoSrc = normSrc(r.src), alvoIn = Math.round(Number(r["in"]) * 10) / 10;
    var alvoOrig = normOrig(r.orig), alvoFrame = Number(r.inFrame);
    for (var i = 0; i < todos.length; i++) {
      var t = todos[i];
      var original = orig[t.src] || t.src;
      var bate = ehV2 ? (alvoOrig && normOrig(original) === alvoOrig &&
        Math.round(Number(t["in"]) * fps) === alvoFrame) :
        (normSrc(t.src) === alvoSrc && Math.round(Number(t["in"]) * 10) / 10 === alvoIn);
      if (bate) {
        var clip = {
          src: t.src, "in": t["in"], out: t.out,
          orig: original,
          proxy: t.proxy || prox[t.src] || null,
          evento: fonte.evento, eventoId: fonte.eventoId,
          v: 2, inFrame: Math.round(Number(t["in"]) * fps),
          score: t.score || 0, pilha: t.pilha || "duvida",
          grupo: t.grupo, local: t.local, peak_frac: t.peak_frac,
          origem: takeEhFala(man, t, original) ? "fala" : "movimento"
        };
        return { clip: clip, refV2: { v: 2, eventoId: fonte.eventoId,
          orig: original, inFrame: clip.inFrame, src: t.src } };
      }
    }
    return null;
  }

  // expande as refs de uma pool em clipes de verdade cruzando eventos:
  // (a) coleta o evento de cada ref (ausencia = ativo); (b) carrega o manifesto de
  // CADA evento envolvido uma vez; (c) resolve cada ref no manifesto do seu evento.
  // Acervo referenciado que sumiu de mem.acervos e CONTADO (aviso), nunca silenciado.
  function expandirRefsPorEvento(refs, mem, pasta) {
    mem = mem || {};
    var acervos = (mem.acervos && typeof mem.acervos === "object") ? mem.acervos : {};
    var resolucao = VIBE.ponte.eventosSelecionados(mem, pasta);
    var cache = {}, clips = [], eventos = {}, sumiram = 0, refsMigradas = [], refsOrfas = [];
    (refs || []).forEach(function (r) {
      if (!r) { return; }
      var eventoId = r.eventoId || "";
      var nome = r.evento || "";                               // ausencia de evento = ativo
      if (!eventoId && nome && !acervos.hasOwnProperty(nome)) {
        sumiram++; refsOrfas.push(r); return;
      }
      var chave = eventoId ? ("id:" + eventoId) : (nome || "__ativo__");
      eventos[chave] = 1;
      if (!cache.hasOwnProperty(chave)) {
        cache[chave] = carregarEvento(resolucao, nome || "__ativo__", eventoId);
      }
      if (!cache[chave].man) { sumiram++; refsOrfas.push(r); return; }
      var achado = resolverRefNoManifesto(cache[chave], r);
      if (achado) {
        clips.push(achado.clip);
        if (Number(r.v) !== 2) { refsMigradas.push(achado.refV2); }
      } else { sumiram++; refsOrfas.push(r); }
    });
    var lista = [];
    for (var k in eventos) { if (eventos.hasOwnProperty(k)) { lista.push(k); } }
    return { clips: clips, sumiram: sumiram, eventos: lista,
      refsMigradas: refsMigradas, refsOrfas: refsOrfas };
  }
  VIBE.expandirRefsPorEvento = expandirRefsPorEvento;   // logica pura, exposta pra teste

  function avisoAcervoSumido(u) {
    var n = (u && u.sumiram) || 0;
    return n + " take" + (n === 1 ? "" : "s") + " de um acervo que sumiu — some" +
      (n === 1 ? "" : "m") + " da pool ate religar o HD ou reabrir o acervo.";
  }

  function sufixoOk() { return isCEP ? " · " + atalhoDesfazer() + " desfaz" : " · simulado (dev)"; }
  function toastOk(msg) { ui.toast(msg + sufixoOk(), "ok"); }

  function erroLeigo(e) {
    if (e === VIBE.ponte.CANCELADO) { return null; } // tratado fora
    var m = String((e && e.message) || e || "erro");
    if (/sem sequ/i.test(m)) { return "Abra uma sequência no Premiere primeiro."; }
    if (/não consegui iniciar o Python/i.test(m)) { return "Não consegui iniciar o cérebro de edição. Confira a instalação do VIBE."; }
    if (/track bloqueada/i.test(m)) { return "A faixa parece travada — destrave e tente de novo."; }
    if (/QE indispon/i.test(m)) { return "O Premiere não liberou o recurso interno — reinicie o Premiere e tente de novo."; }
    // tira jargão interno: prefixo ERRO, nomes de script .py, W3-W5
    m = m.replace(/^ERR(O|OR):?\s*/i, "").replace(/\(?[a-z_]+\.py[^)]*\)?/gi, "").replace(/W[3-5]/g, "").trim();
    if (m.length > 120) { m = m.slice(0, 118) + "…"; }
    return m ? ("Não deu: " + m) : "Não deu. Tente de novo.";
  }

  // ---------------------------------------------------------------- dados (memoria + manifests)
  var PILHAS = [
    { pilha: "ouro",     simbolo: "✦", nome: "Ouro" },        // ✦
    { pilha: "variacao", simbolo: "◆", nome: "Variações" },   // ◆
    { pilha: "duvida",   simbolo: "?",      nome: "Dúvida" },
    { pilha: "descartado", simbolo: "✕", nome: "Descartados" }  // ✕
  ];
  var _poolsVivos = [];
  // WP5a — CPA-016 manda UMA assinatura de evento por vista. A faixa
  // "sobre: ..." dos cards hospedados precisa do MESMO aviso que remonta a
  // pool, entao ela se pendura aqui em vez de abrir uma segunda assinatura:
  // o handler unico la embaixo chama os dois. A vista larga no desmonte.
  var _fontesVivas = [];
  function assinarFonteLivre(fn) {
    if (typeof fn !== "function") { return function () {}; }
    _fontesVivas.push(fn);
    return function () {
      var i = _fontesVivas.indexOf(fn);
      if (i >= 0) { _fontesVivas.splice(i, 1); }
    };
  }

  // carrega tudo que a pool e a grade precisam. CEP: memoria + manifest de MOVIMENTO
  // (a pool das ferramentas insere B-roll; os takes de fala ficam pro Fluxo/Narrativa).
  // Dev: contagens fake + grade simulada pra UI ser navegavel.
  function carregarDados() {
    if (!isCEP) { return Promise.resolve(dadosDev()); }
    return VIBE.ponte.projetoInfo().then(function () {
      var pasta = VIBE.ponte.pastaTrabalho();
      var mem = VIBE.ponte.lerMemoria() || {};
      var dec = mem.decupagens || {};
      var movPath = pasta ? absPath(pasta, dec.movimento) : null;
      var mov = (movPath && existe(movPath)) ? lerJson(movPath) : null;
      var fontesFala = fontesFalaDoProjeto(mem, pasta);
      var cont = { ouro: 0, variacao: 0, duvida: 0, lixo: 0 };
      if (mov) {
        (mov.takes || []).forEach(function (t) {
          if (takeEhFala(mov, t, (mov.originais || {})[t.src] || t.src)) { return; }
          var p = t.pilha || "duvida";
          if (cont[p] == null) { p = "duvida"; }
          cont[p]++;
        });
        cont.lixo += (mov.lixo || []).filter(function (t) {
          return !takeEhFala(mov, t, (mov.originais || {})[t.src] || t.src);
        }).length;
      }
      return {
        pasta: pasta, mem: mem, movPath: movPath,
        contagens: cont, fontesFala: fontesFala,
        temDecupagem: !!(cont.ouro + cont.variacao + cont.duvida + cont.lixo),
        poolsUsuario: poolsUsuarioDe(mem, pasta),
        camadas: mem.camadas || []
      };
    });
  }

  function dadosDev() {
    var mem = VIBE.ponte.lerMemoria() || {};
    var camadas = mem.camadas;
    if (!camadas || !camadas.length) {
      // grade simulada (124 BPM, musica analisada com fills) pra dar de ver
      // o toggle do burst, a surpresa na grade, o cola/corte na batida etc.
      camadas = [{
        id: "dev1", bpm: est.dados().grade.bpm || 124, primeiraBatida: 0.5, passo: 1,
        musica: { dur_s: 215, drop_s: 7.75, offset_timeline: 3.0,
          fills: [{ t: 11.2, intensidade: 1.8 }, { t: 23.2, intensidade: 1.9 },
                  { t: 34.8, intensidade: 1.7 }, { t: 46.4, intensidade: 2.0 }] }
      }];
    }
    return {
      pasta: null, mem: mem, movPath: null,
      contagens: { ouro: 43, variacao: 81, duvida: 29, lixo: 67 },
      temDecupagem: true, fontesFala: {},
      poolsUsuario: poolsUsuarioDe(mem, null),
      camadas: camadas
    };
  }

  // pools do usuario = memoria (pools_usuario[]) + as publicadas no estado central
  // (aba TAKES publica em est.pools no dev, onde a memoria pode nao existir)
  function poolsUsuarioDe(mem, pasta) {
    // mapa de acervos p/ marcar refs orfas (evento que sumiu de mem.acervos). Fase 4.
    var acervos = (mem && mem.acervos && typeof mem.acervos === "object") ? mem.acervos : {};
    var resolucao = VIBE.ponte.eventosSelecionados ?
      VIBE.ponte.eventosSelecionados(mem || {}, pasta) : { todos: [], ativo: null };
    var porId = {};
    (resolucao.todos || []).forEach(function (d) { porId[d.id] = d; });
    function tag(nome, n, takes) {
      takes = takes || [];
      var evs = {}, sumiram = 0;
      takes.forEach(function (r) {
        var ev = r && r.evento;
        if (r && r.eventoId) {
          if (porId[r.eventoId]) { ev = porId[r.eventoId].nome; }
          else { sumiram++; return; }
        }
        if (!ev) { return; }                                   // sem evento = ativo
        evs[ev] = 1;
        if (!acervos.hasOwnProperty(ev)) { sumiram++; }        // referencia acervo que sumiu
      });
      var eventosRef = [];
      for (var k in evs) { if (evs.hasOwnProperty(k)) { eventosRef.push(k); } }
      return { nome: nome, n: n, takes: takes, eventosRef: eventosRef, sumiram: sumiram };
    }
    var vistos = {}, out = [];
    ((mem && mem.pools_usuario) || []).forEach(function (p) {
      if (!p || !p.nome || vistos[p.nome]) { return; }
      vistos[p.nome] = 1;
      out.push(tag(p.nome, (p.takes || []).length || p.n || 0, p.takes || []));
    });
    ((est.dados().pools) || []).forEach(function (p) {
      if (!p || !p.nome || vistos[p.nome]) { return; }
      vistos[p.nome] = 1;
      out.push(tag(p.nome, p.count || 0, p.takes || []));
    });
    return out;
  }

  // ---------------------------------------------------------------- grade local
  function camadaLocal(camadas, t) {
    var cs = (camadas || []).filter(function (c) { return c && c.bpm > 0; })
      .sort(function (a, b) { return (a.primeiraBatida || 0) - (b.primeiraBatida || 0); });
    if (!cs.length) { return null; }
    var ativa = cs[0];
    for (var i = 0; i < cs.length; i++) {
      if ((cs[i].primeiraBatida || 0) <= t + 1e-6) { ativa = cs[i]; } else { break; }
    }
    return ativa;
  }
  function passoDe(cam) { return (60.0 / cam.bpm) * (cam.passo || 1); }
  function proxBatida(cam, t) {
    var p = passoDe(cam), f = cam.primeiraBatida || 0;
    var k = Math.ceil((t - f) / p - 1e-6);
    var alvo = f + k * p;
    if (alvo - t < 0.05) { alvo += p; }  // colado na batida: vai pra proxima cheia
    return alvo;
  }
  function batidaMaisProxima(cam, t) {
    var p = passoDe(cam), f = cam.primeiraBatida || 0;
    return f + Math.round((t - f) / p) * p;
  }
  function fillsTimeline(cam) {
    // fills em tempo do ARQUIVO -> timeline via offset_timeline (CONTRATO.md).
    // Sem offset (grade criada so por playhead+BPM): null = "nao sei onde caem".
    var mus = cam && cam.musica;
    if (!mus || !(mus.fills || []).length) { return { tem: false, hits: null }; }
    if (mus.offset_timeline == null) { return { tem: true, hits: null }; }
    var hits = [];
    (mus.fills || []).forEach(function (fl) {
      if ((fl.intensidade || 0) >= 1.6) { hits.push(fl.t + mus.offset_timeline); }
    });
    return { tem: true, hits: hits };
  }

  // ---------------------------------------------------------------- timeline / premiere
  function lerTimeline(sequenceId) {
    return VIBE.ponte.evalJsx("editarDumpTimeline", sequenceId ? [String(sequenceId)] : []).then(function (r) {
      var d = VIBE.ponte.jsonDe(r);
      d.seq = d.seq || {};
      return d;
    });
  }
  function dumpSeguro(sequenceId) { return lerTimeline(sequenceId).then(null, function () { return null; }); }
  function fpsDe(dump) { return (dump && dump.seq && dump.seq.fps) || 30; }
  function phDe(dump) { return (dump && dump.seq && dump.seq.playhead_s) || 0; }
  function sequenceIDDe(dump) { return String((dump && dump.seq && dump.seq.sequenceID) || ""); }
  // Hierarquia compartilhada: a seleção ganha; sem seleção, cada ferramenta pode
  // fornecer seu fallback de playhead. O irmão singular preserva o contrato do P1.
  function resolverAlvosTimeline(dump, resolverFallback, opts) {
    dump = dump || {};
    // aceitaComposto libera itens sem mídia (aninhada/subsequência/camada de
    // ajuste/título) pras famílias que não dependem de mídia-fonte (spec §F3).
    var opts2 = opts || {};
    var vids = (dump.video || []).filter(function (c) {
      return !c.desabilitado && (c.path || (opts2.aceitaComposto && c.composto));
    });
    var selecionados = vids.filter(function (c) { return c.selecionado; });
    if (selecionados.length) {
      return { alvos: selecionados, selecionados: true, gesto: "nos cortes selecionados" };
    }
    var a = resolverFallback ? resolverFallback(vids, dump) : null;
    if (!resolverFallback) {
      var ph = phDe(dump);
      for (var i = 0; i < vids.length; i++) {
        var c = vids[i];
        if (c.start <= ph + 1e-3 && ph < c.end - 1e-3 && (!a || c.track > a.track)) { a = c; }
      }
    }
    return { alvos: a ? [a] : [], selecionados: false, gesto: "no corte sob o playhead" };
  }
  function resolverAlvoTimeline(dump, opts) {
    var r = resolverAlvosTimeline(dump, null, opts);
    return { alvo: r.alvos[0] || null,
      gesto: r.selecionados ? "no corte selecionado" : r.gesto };
  }
  // "o alvo só tem itens compostos?" — nenhum clipe com mídia, ao menos um
  // composto. Base da recusa leiga dos efeitos que EXIGEM mídia-fonte (spec §F3).
  function soCompostosNoAlvo(dump) {
    var video = (dump && dump.video) || [], temComposto = false, i;
    for (i = 0; i < video.length; i++) {
      if (video[i].desabilitado) { continue; }
      if (video[i].path) { return false; }
      if (video[i].composto) { temComposto = true; }
    }
    return temComposto;
  }
  VIBE.resolverAlvosTimeline = resolverAlvosTimeline; // lógica plural pura, exposta pra teste
  VIBE.resolverAlvoTimeline = resolverAlvoTimeline;   // lógica pura, exposta pra teste

  // Converte a resposta real do Premiere em contagens que a interface pode afirmar.
  function respostaInsercao(msgJsx, planejados) {
    if (msgJsx && typeof msgJsx === "object") {
      return { texto: String(msgJsx.texto || ""),
        planejados: Math.max(0, Number(msgJsx.planejados != null ? msgJsx.planejados : planejados) || 0),
        inseridos: Math.max(0, Number(msgJsx.inseridos) || 0),
        falharam: Math.max(0, Number(msgJsx.falharam) || 0),
        semArquivo: Math.max(0, Number(msgJsx.semArquivo) || 0),
        pulados: Math.max(0, Number(msgJsx.pulados) || 0),
        undo: msgJsx.undo || null };
    }
    var texto = String(msgJsx || ""), mOk = /(\d+)\s+inseridos?\b/i.exec(texto);
    var total = Math.max(0, Number(planejados) || 0);
    if (!mOk && isCEP) {
      throw new Error("o Premiere não confirmou quantos cortes inseriu — confira a timeline");
    }
    var mFalha = /(\d+)\s+falharam\b/i.exec(texto);
    var mSem = /(\d+)\s+sem arquivo\b/i.exec(texto);
    var mPulou = /(\d+)\s+pulados?\b/i.exec(texto);
    return { texto: texto, planejados: total,
      inseridos: mOk ? Number(mOk[1]) : total,
      falharam: mFalha ? Number(mFalha[1]) : 0,
      semArquivo: mSem ? Number(mSem[1]) : 0,
      pulados: mPulou ? Number(mPulou[1]) : 0, undo: null };
  }
  function respostaInsercaoHost(raw, planejados) {
    var payload = VIBE.ponte.parseOk(raw).trim(), obj = null;
    if (payload.charAt(0) === "{") {
      try { obj = JSON.parse(payload); } catch (e) { obj = null; }
    }
    return respostaInsercao(obj || payload, planejados);
  }
  function somarInsercoes(a, b) {
    return { texto: (b && b.texto) || (a && a.texto) || "",
      planejados: (a ? a.planejados : 0) + (b ? b.planejados : 0),
      inseridos: (a ? a.inseridos : 0) + (b ? b.inseridos : 0),
      falharam: (a ? a.falharam : 0) + (b ? b.falharam : 0),
      semArquivo: (a ? a.semArquivo : 0) + (b ? b.semArquivo : 0),
      pulados: (a ? a.pulados : 0) + (b ? b.pulados : 0) };
  }
  function fraseInsercao(feito) {
    var parcial = feito.inseridos !== feito.planejados || feito.falharam || feito.pulados;
    if (!parcial) { return "inseri " + feito.inseridos; }
    var detalhes = [], outras = Math.max(0, feito.falharam - feito.semArquivo);
    if (feito.semArquivo) {
      detalhes.push(feito.semArquivo + " mídia" + (feito.semArquivo > 1 ? "s" : "") + " não encontrada" +
        (feito.semArquivo > 1 ? "s" : ""));
    }
    if (outras) { detalhes.push(outras === 1 ? "1 inserção falhou" : (outras + " inserções falharam")); }
    if (feito.pulados) { detalhes.push(feito.pulados + " espaço" + (feito.pulados > 1 ? "s" : "") + " já ocupado" + (feito.pulados > 1 ? "s" : "")); }
    return "inseri " + feito.inseridos + " de " + feito.planejados +
      (detalhes.length ? " (" + detalhes.join("; ") + ")" : "");
  }

  /* Um unico gesto no painel consome todo o intervalo de Undo registrado pelo
     host. O recibo e de uso unico: se o editor fizer qualquer outra mutacao, o
     JSX recusa em vez de desfazer trabalho que nao pertence a esta operacao. */
  function oferecerDesfazerAtomico(texto, recibo, funcaoJsx, arquivoJsx, tomRetorno) {
    var base = String(texto || "feito");
    var tomFinal = tomRetorno === "aviso" ? "aviso" : "ok";
    if (!recibo || !(Number(recibo.depois) > Number(recibo.antes))) {
      return { texto: base + " · o Desfazer completo não ficou disponível", tom: "aviso" };
    }
    var usado = false;
    var mensagem = base + " · use Desfazer tudo no painel";
    ui.toast("Operação concluída.", tomFinal === "aviso" ? "info" : "ok",
      { acao: { rotulo: "Desfazer tudo", aoClicar: function () {
      if (usado) { return; }
      usado = true;
      VIBE.ponte.evalJsx(funcaoJsx, [JSON.stringify(recibo)], arquivoJsx, 20000)
        .then(function (raw) {
          var payload = VIBE.ponte.parseOk(raw).trim(), resposta = null;
          if (payload.charAt(0) === "{") {
            try { resposta = JSON.parse(payload); } catch (eJson) { resposta = null; }
          }
          if (!resposta || Number(resposta.residuos) !== 0) {
            throw new Error("o Premiere não confirmou a limpeza completa");
          }
          ui.toast("Desfeito por completo · timeline anterior de volta · zero resíduo", "ok");
        }).then(null, function (erro) {
          ui.toast("Não consegui desfazer tudo (" +
            (erro && erro.message ? erro.message : erro) + ")", "erro");
        });
    } } });
    return { texto: mensagem, tom: tomFinal };
  }
  VIBE.oferecerDesfazerAtomico = oferecerDesfazerAtomico;

  function prepararMidias(insercoes) {
    // Compatibilidade com harnesses/instalacoes antigas durante a atualizacao;
    // na extensao atual a ponte sempre oferece o preparo unificado.
    if (!VIBE.ponte.prepararMidias) { return Promise.resolve({ legado: true }); }
    return VIBE.ponte.prepararMidias(insercoes || []).then(function (r) {
      if (r && Number(r.restam) > 0) {
        throw new Error("ainda faltam " + r.restam + " mídia(s) no projeto; nada foi alterado");
      }
      var px = r && r.proxies;
      if (px && (px.erro || px.falharam || (px.faltando || []).length)) {
        ui.toast("Alguns proxies não puderam ser ligados; vou usar os originais nesses takes.", "info");
      }
      return r;
    });
  }

  // insercoes do cerebro ({t, orig, in, out}) -> editarInserirClipes ({t, path, in, out})
  function inserir(insercoes, dumpEsperado) {
    var plano = insercoes.map(function (i) {
      var item = { t: i.t, path: i.orig, "in": i["in"], out: i.out };
      // Burst (02/09): o motor manda o plano tambem em frames; o host prefere
      // frames a segundos — em milissegundos, 4 frames viravam 5 a 23,976 fps.
      if (i.t_f !== undefined && i.t_f !== null) { item.t_f = i.t_f; }
      if (i.dur_f !== undefined && i.dur_f !== null) { item.dur_f = i.dur_f; }
      return item;
    });
    var arg = JSON.stringify(plano), seqID = sequenceIDDe(dumpEsperado);
    return prepararMidias(insercoes).then(function () {
      return VIBE.ponte.evalJsx("editarInserirClipes", [arg, seqID]);
    }).then(function (r) {
      // sem faixa livre acima E o auto-create silencioso falhou: em vez de beco
      // sem saida, o aviso vira ACAO — cria a faixa e RETENTA (decisao 2026-07-10).
      if (/\bSEM_TRACK\b/.test(String(r))) {
        return pedirCriarFaixa(seqID).then(function (criou) {
          if (!criou) { throw new Error("sem faixa de vídeo livre acima — nada inserido"); }
          return VIBE.ponte.evalJsx("editarInserirClipes", [arg, seqID])
            .then(function (r2) { return respostaInsercaoHost(r2, plano.length); });
        });
      }
      return respostaInsercaoHost(r, plano.length);
    });
  }
  // decisao 2: "sem faixa livre" vira botao "criar faixa vazia e continuar".
  // Resolve true se a faixa foi criada (segue a insercao), false se cancelou.
  function pedirCriarFaixa(sequenceID) {
    if (!isCEP) { return Promise.resolve(true); }  // dev: sem modal
    return new Promise(function (resolve) {
      ui.modal({
        titulo: "Sem faixa de vídeo livre",
        familia: "lar",
        corpoHtml: "As faixas de cima já estão ocupadas. Crio uma <b>faixa de vídeo vazia</b> " +
          "no topo e sigo a inserção? Nada é sobrescrito.",
        ok: "criar faixa e continuar",
        aoOk: function () {
          VIBE.ponte.evalJsx("editarCriarTrackVideo", [sequenceID]).then(function (resp) {
            try { VIBE.ponte.parseOk(resp); resolve(true); }
            catch (e) { var m = erroLeigo(e); if (m) { ui.toast(m, "erro"); } resolve(false); }
          }, function () { resolve(false); });
        },
        aoCancelar: function () { resolve(false); }
      });
    });
  }
  // revisão 11/jul: insere NO PRÓPRIO BURACO (track do vão, vinda do motor).
  // O jsx pula qualquer espaço que não esteja vazio (nada é sobrescrito).
  function inserirNaTrack(insercoes, dumpEsperado) {
    var plano = insercoes.map(function (i) {
      return { t: i.t, path: i.orig, "in": i["in"], out: i.out, track: i.track || 0 };
    });
    return prepararMidias(insercoes).then(function () {
      return VIBE.ponte.evalJsx("editarInserirClipesNaTrack",
        [JSON.stringify(plano), sequenceIDDe(dumpEsperado)]);
    })
      .then(function (r) { return respostaInsercao(VIBE.ponte.parseOk(r), plano.length); });
  }
  function trackDe(msgJsx) {
    var texto = msgJsx && msgJsx.texto != null ? msgJsx.texto : msgJsx;
    var m = /(?:track|faixa) V(\d+)/i.exec(String(texto || ""));
    return m ? ("faixa V" + m[1]) : "faixa acima";
  }

  // ---------------------------------------------------------------- job runner (brain/editar/livre.py)
  function rodarLivre(acao, job, aoProg, mockResumo) {
    var jobPath = VIBE.ponte.gravarTmp("livre_job.json", JSON.stringify(job));
    return VIBE.ponte.rodarPython(
      cfg.BRAIN + "/editar/livre.py", ["--acao", acao, "--job", jobPath], aoProg,
      { mock: { resumo: mockResumo, msTotal: 700, passos: ["lendo a pool…", "calculando…"] } }
    ).then(function (ex) {
      if (!ex || !ex.resumo) { throw new Error("o cérebro não devolveu resultado"); }
      if (ex.avisos && ex.avisos.length) { ui.toast(ex.avisos[0], "info"); }
      return ex.resumo;
    });
  }

  // ---------------------------------------------------------------- pool ativa / spec
  function inferTipo(nome) {
    for (var i = 0; i < PILHAS.length; i++) {
      if (PILHAS[i].nome === nome) { return { tipo: "pilha", pilha: PILHAS[i].pilha }; }
    }
    if (nome === "Seleção na timeline") { return { tipo: "selecao" }; }
    if (nome === "Aleatório") { return { tipo: "aleatorio" }; }
    return { tipo: "usuario" };
  }
  function poolAtiva(D) {
    var p = est.dados().pool || {};
    var base = { nome: p.nome || "Aleatório", simbolo: p.simbolo || "" };
    var t = p.tipo ? { tipo: p.tipo, pilha: p.pilha } : inferTipo(base.nome);
    if (t.pilha === "lixo") { t.pilha = "descartado"; }
    base.tipo = t.tipo; base.pilha = t.pilha;
    // pool que nao existe mais (apagada / sem decupagem) -> cai no Aleatorio
    if (base.tipo === "usuario") {
      var achei = false;
      (D.poolsUsuario || []).forEach(function (u) { if (u.nome === base.nome) { achei = true; } });
      if (!achei) { base = { nome: "Aleatório", simbolo: "", tipo: "aleatorio" }; }
    }
    if (base.tipo === "pilha" && !D.temDecupagem) {
      base = { nome: "Seleção na timeline", simbolo: "", tipo: "selecao" };
    }
    base.count = poolCount(D, base, null);
    return base;
  }
  function poolCount(D, pool, dump) {
    if (pool.tipo === "pilha") {
      return D.contagens[pool.pilha] ||
        (pool.pilha === "descartado" ? (D.contagens.lixo || 0) : 0);
    }
    if (pool.tipo === "aleatorio") {
      return (D.contagens.ouro || 0) + (D.contagens.variacao || 0) + (D.contagens.duvida || 0);
    }
    if (pool.tipo === "usuario") {
      var n = 0;
      (D.poolsUsuario || []).forEach(function (u) { if (u.nome === pool.nome) { n = u.n; } });
      return n;
    }
    if (pool.tipo === "selecao" && dump) {
      return (dump.video || []).filter(function (c) { return c.selecionado; }).length;
    }
    return null;
  }
  // spec da pool pro job Python (contrato de brain/editar/livre.py pool_de_job)
  function poolSpec(D, pool, dump) {
    if (pool.tipo === "pilha") { return { tipo: "pilha", pilhas: [pool.pilha] }; }
    if (pool.tipo === "usuario") {
      var refs = [];
      (D.poolsUsuario || []).forEach(function (u) { if (u.nome === pool.nome) { refs = u.takes || []; } });
      var spec = { tipo: "refs", takes: refs };
      // Fase 4 (§8.2): refs que carregam evento resolvem contra o manifesto do SEU
      // evento (a Livre carrega varios manifestos). O caso ativo/sem-evento continua
      // caindo no manifest unico do job -> linha byte-a-byte igual a de hoje.
      var multi = false;
      for (var i = 0; i < refs.length; i++) {
        if (refs[i] && (refs[i].evento || refs[i].eventoId)) { multi = true; break; }
      }
      if (multi) {
        var exp = expandirRefsPorEvento(refs, D.mem, D.pasta);
        spec.clips = exp.clips;          // clipes ja resolvidos (orig por evento)
        spec.multiEvento = true;
        if (exp.sumiram) { spec.sumiram = exp.sumiram; }
      }
      return spec;
    }
    if (pool.tipo === "selecao") {
      var clips = ((dump && dump.video) || []).filter(function (c) { return c.selecionado; });
      var separados = separarClipesImagem(clips, D.fontesFala);
      if (separados.fala.length) {
        throw new Error("A seleção tem Fala. Use Produzir ▸ Fala; deixe apenas clipes de imagem nesta pool.");
      }
      return { tipo: "selecao", clips: separados.imagem };
    }
    return { tipo: "aleatorio" };
  }
  function ativarPool(pool, D) {
    est.patch({ pool: { simbolo: pool.simbolo || "", nome: pool.nome, tipo: pool.tipo,
      pilha: pool.pilha || null, count: poolCount(D, pool, null) } });
    est.acao("pool ativa: " + pool.nome);
  }

  // ---------------------------------------------------------------- pool box (UI)
  function poolBox(D, dump, aoMudar) {
    var box = h("div", "lv-pool");
    box.appendChild(h("div", "lv-pool-lbl", "Pool de takes — de onde vêm os clipes"));

    if (isCEP && !D.temDecupagem) {
      var vazio = h("div", "lv-empty",
        "Sem decupagem neste projeto — Ouro/Variações nascem em <b>Produzir ▸ Decupagem</b>. " +
        "Enquanto isso, a pool pode ser a <b>seleção na timeline</b>.");
      vazio.appendChild(ui.botao("ir pra Decupagem", {
        familia: "lar", icone: "decupar",
        onClick: function () {
          var nav = VIBE.nav || {};
          if (nav.irProduzir && nav.irProduzir("decup", '[data-etapa="decup"]')) { return; }
          if (nav.irAba) { nav.irAba("produzir"); }
        }
      }));
      box.appendChild(vazio);
    }

    var ativa = poolAtiva(D);
    var chips = h("div", "chips");

    // pilhas automaticas (so com decupagem; contagem REAL, chip some se 0)
    if (D.temDecupagem) {
      PILHAS.forEach(function (p) {
        var n = poolCount(D, p, dump);
        if (!n && !(ativa.tipo === "pilha" && ativa.pilha === p.pilha)) { return; }
        var pool = { tipo: "pilha", pilha: p.pilha, nome: p.nome, simbolo: p.simbolo };
        chips.appendChild(ui.chip(p.simbolo + " " + p.nome, n,
          ativa.tipo === "pilha" && ativa.pilha === p.pilha, {
            familia: "lar",
            onClick: function () { ativarPool(pool, D); aoMudar(); }
          }));
      });
    }

    // pools nomeadas do usuario (segurar = renomear/apagar)
    (D.poolsUsuario || []).forEach(function (u) {
      var pool = { tipo: "usuario", nome: u.nome, simbolo: "" };
      var nomePool = document.createElement("span");
      nomePool.appendChild(icons.el("pool", 10));
      var nomePoolTxt = document.createElement("span");
      nomePoolTxt.textContent = " " + String(u.nome || "");
      nomePool.appendChild(nomePoolTxt);
      var c = ui.chip(nomePool, u.n,
        ativa.tipo === "usuario" && ativa.nome === u.nome, {
          familia: "lar",
          onClick: function () { ativarPool(pool, D); aoMudar(); }
        });
      longPress(c, function () { gerenciarPool(D, u, aoMudar); });
      chips.appendChild(c);
    });

    // selecao na timeline + aleatorio
    var selPool = { tipo: "selecao", nome: "Seleção na timeline", simbolo: "" };
    chips.appendChild(ui.chip("Seleção na timeline", poolCount(D, selPool, dump),
      ativa.tipo === "selecao", {
        familia: "lar",
        onClick: function () { ativarPool(selPool, D); aoMudar(); }
      }));
    if (D.temDecupagem) {
      var alePool = { tipo: "aleatorio", nome: "Aleatório", simbolo: "" };
      chips.appendChild(ui.chip(icons.svg("dado", 10) + " Aleatório", null,
        ativa.tipo === "aleatorio", {
          familia: "lar",
          onClick: function () { ativarPool(alePool, D); aoMudar(); }
        }));
    }

    // "+ pool da selecao"
    var add = ui.chip("+ pool da seleção", null, false, {
      onClick: function () { criarPoolDaSelecao(D, aoMudar); }
    });
    add.classList.add("chip-add");
    chips.appendChild(add);

    box.appendChild(chips);

    // Fase 4: pool ativa que referencia acervo que sumiu AVISA (nunca silencia).
    (D.poolsUsuario || []).forEach(function (u) {
      if (ativa.tipo === "usuario" && ativa.nome === u.nome && u.sumiram) {
        box.appendChild(h("div", "lv-aviso", avisoAcervoSumido(u)));
      }
    });
    return box;
  }

  function longPress(el, fn) {
    var timer = null;
    function arma() { timer = setTimeout(function () { timer = null; fn(); }, 550); }
    function desarma() { if (timer) { clearTimeout(timer); timer = null; } }
    el.addEventListener("mousedown", arma);
    el.addEventListener("touchstart", arma);
    ["mouseup", "mouseleave", "touchend", "touchcancel"].forEach(function (e) {
      el.addEventListener(e, desarma);
    });
  }

  function salvarPoolsUsuario(lista) {
    // salvarMemoria agora lanca se nao conseguir gravar (ex.: projeto nao salvo,
    // disco cheio) — sem o catch a pool sumia da tela sem nenhum aviso.
    try {
      VIBE.ponte.salvarMemoria({ pools_usuario: lista.map(function (u) {
        return { nome: u.nome, criado: u.criado || Date.now(), n: u.n, takes: u.takes || [] };
      }) });
    } catch (e) {
      ui.toast("não consegui salvar as pools — confira se o projeto está salvo.", "erro");
    }
    // espelha no estado central (statusbar / outras abas)
    est.set("pools", lista.map(function (u) {
      return { simbolo: "", nome: u.nome, count: u.n, takes: u.takes || [] };
    }));
  }

  function criarPoolDaSelecao(D, aoMudar) {
    dumpSeguro().then(function (dump) {
      var sel = ((dump && dump.video) || []).filter(function (c) { return c.selecionado; });
      if (!sel.length) {
        // o editor seleciona no Premiere e o painel lê de novo: criarPoolDaSelecao
        // recomeça pelo dump, sem resto da tentativa anterior.
        VIBE.recusa.avisar("Selecione clipes de vídeo na timeline primeiro.",
          { tipo: "erro", rotulo: "Ler a seleção de novo",
            aoAgir: function () { criarPoolDaSelecao(D, aoMudar); } });
        return;
      }
      var separados = separarClipesImagem(sel, D.fontesFala);
      if (separados.fala.length) {
        VIBE.recusa.avisar("A seleção tem Fala. Use Produzir ▸ Fala; deixe apenas clipes de imagem para criar esta pool.",
          { tipo: "erro", destino: "montar-fala" });
        return;
      }
      sel = separados.imagem;
      var m = ui.modal({
        titulo: "Nova pool da seleção",
        familia: "lar",
        corpoHtml: sel.length + " clipe" + (sel.length > 1 ? "s" : "") + " selecionado" +
          (sel.length > 1 ? "s" : "") + " viram uma pool com nome:" +
          '<input class="lv-modal-inp" id="lv-nome-pool" value="minha pool" />',
        ok: "criar pool",
        aoOk: function () {
          var inp = m.el.querySelector("#lv-nome-pool");
          var nome = ((inp && inp.value) || "").trim() || "minha pool";
          var refs = sel.map(function (c) {
            return { src: baseName(c.path), "in": Math.round((c.inPoint || 0) * 1000) / 1000 };
          });
          var lista = (D.poolsUsuario || []).filter(function (u) { return u.nome !== nome; });
          lista.push({ nome: nome, n: refs.length, takes: refs, criado: Date.now() });
          D.poolsUsuario = lista;
          salvarPoolsUsuario(lista);
          ativarPool({ tipo: "usuario", nome: nome, simbolo: "" }, D);
          toastOk('pool "' + nome + '" criada com ' + refs.length + " take" + (refs.length > 1 ? "s" : ""));
          aoMudar();
        }
      });
      var inp0 = m.el.querySelector("#lv-nome-pool");
      if (inp0) { inp0.focus(); inp0.select(); }
    });
  }

  function gerenciarPool(D, u, aoMudar) {
    var m = ui.modal({
      titulo: 'Pool "' + u.nome + '"',
      familia: "lar",
      corpoHtml: "Renomear:" +
        '<input class="lv-modal-inp" id="lv-ren-pool" value="' + u.nome.replace(/"/g, "&quot;") + '" />' +
        '<button class="lv-apagar" id="lv-del-pool">apagar esta pool</button>',
      ok: "salvar",
      validarOk: function () {
        var inp = m.el.querySelector("#lv-ren-pool");
        if (!((inp && inp.value) || "").trim()) {
          ui.toast("Escreva o novo nome da pool.", "info");
          return false;
        }
        return true;
      },
      aoOk: function () {
        var inp = m.el.querySelector("#lv-ren-pool");
        var novo = ((inp && inp.value) || "").trim();
        if (!novo || novo === u.nome) { return; }
        var ativa = poolAtiva(D);
        var lista = D.poolsUsuario || [];
        lista.forEach(function (x) { if (x.nome === u.nome) { x.nome = novo; } });
        salvarPoolsUsuario(lista);
        if (ativa.tipo === "usuario" && ativa.nome === u.nome) {
          ativarPool({ tipo: "usuario", nome: novo, simbolo: "" }, D);
        }
        u.nome = novo;
        toastOk("pool renomeada");
        aoMudar();
      }
    });
    var del = m.el.querySelector("#lv-del-pool");
    if (del) {
      del.addEventListener("click", function () {
        m.escolher(function () {
          var lista = (D.poolsUsuario || []).filter(function (x) { return x.nome !== u.nome; });
          D.poolsUsuario = lista;
          var ativa = poolAtiva(D);
          salvarPoolsUsuario(lista);
          if (ativa.tipo === "usuario" && ativa.nome === u.nome) {
            ativarPool({ tipo: "aleatorio", nome: "Aleatório", simbolo: "" }, D);
          }
          toastOk('pool "' + u.nome + '" apagada');
          aoMudar();
        });
      });
    }
  }


  // job base comum (fps/playhead/pool/manifest/seed)
  function jobBase(ctx, dumpFresco) {
    var dump = dumpFresco || ctx.dump;
    var pool = poolAtiva(ctx.D);
    return {
      fps: fpsDe(dump),
      playhead: phDe(dump),
      pool: poolSpec(ctx.D, pool, dump),
      manifest: ctx.D.movPath || null,
      seed: seed()
    };
  }

  // insercoes de mentira pro resumo do dev (mocks realistas)
  function mockIns(n, ph, dur) {
    var out = [], t = ph;
    for (var i = 0; i < n; i++) {
      out.push({ t: Math.round(t * 1000) / 1000, orig: "F:/bruto/C10" + (i % 9) + ".MP4",
        "in": 3 + i, out: 3 + i + dur, nome: "C10" + (i % 9), src: "C10" + (i % 9) });
      t += dur;
    }
    return out;
  }

  // ==================================================================
  //  REGISTRO HEADLESS (reforma 2026-07-10, layout APROVADO)
  //  Cada ferramenta vira uma AÇÃO VIBE.acoes[id]: clique (tile da LIVRE ou
  //  favorito do dock) RODA com os últimos ajustes do projeto; ✏ abre o
  //  pop-up (dock.js). As views antigas com "‹ voltar" morreram.
  // ==================================================================
  VIBE.acoes = VIBE.acoes || {};

  // lê dados+timeline pro run headless (erro leigo em vez de tela vazia)
  function contexto(opts) {
    opts = opts || {};
    var contextoAcao = VIBE.sequenceContext && VIBE.sequenceContext.acaoAtual ?
      VIBE.sequenceContext.acaoAtual() : null;
    var sequenceId = String((contextoAcao && contextoAcao.sequenceID) || "");
    return Promise.all([carregarDados(), dumpSeguro(sequenceId)]).then(function (rs) {
      var D = rs[0], dump = rs[1];
      if (isCEP && !dump) { throw new Error("Abra uma sequência no Premiere primeiro."); }
      if (contextoAcao && sequenceIDDe(dump) !== String(contextoAcao.sequenceID || "")) {
        throw new Error("A timeline mudou durante a ação. Nada foi alterado; tente de novo.");
      }
      D.camadas = VIBE.sequenceContext && VIBE.sequenceContext.camadasDaSequencia ?
        VIBE.sequenceContext.camadasDaSequencia(D.camadas || [], sequenceIDDe(dump)) : (D.camadas || []);
      var ctx = { D: D, dump: dump, fps: fpsDe(dump), ph: phDe(dump),
        cam: camadaLocal(D.camadas, phDe(dump)) };
      if (opts.precisaGrade && !ctx.cam) {
        throw new Error("Essa ferramenta corta na grade da batida e ainda não existe uma — crie a grade em Produzir ▸ Música e batida.");
      }
      return ctx;
    });
  }
  function nomePool(ctx) {
    var p = poolAtiva(ctx.D);
    return (p.simbolo ? p.simbolo + " " : "") + p.nome;
  }
  // erros das ações passam pelo mesmo filtro leigo antes do toast do runner
  function comErroLeigo(promessa) {
    return promessa.then(null, function (e) {
      if (e === VIBE.ponte.CANCELADO) { throw e; }
      throw new Error(erroLeigo(e) || "não deu — tente de novo");
    });
  }

  // ------------------------------------------------ BURST
  VIBE.acoes.burst = {
    id: "burst", nome: "Burst", familia: "lar", icone: "burst", cancelavel: true,
    padrao: { dur_frames: 4, n_takes: 12, nos_fills: false },
    obs: "só vídeo — seu áudio não é tocado",
    // contexto ambiente (11/jul): parâmetro-chave no próprio botão (reuso do
    // mecanismo genérico def.badge do tapa-buraco) — clique no ×N alterna
    badge: { k: "n_takes", ciclo: [6, 12, 24],
      titulo: "quantos takes — clique alterna 6 → 12 → 24" },
    campos: [
      { k: "dur_frames", tipo: "num", label: "Duração de cada corte", min: 1, max: 24, sufixo: "frames" },
      { k: "n_takes", tipo: "num", label: "Quantos takes", min: 2, max: 40 },
      { k: "nos_fills", tipo: "bool", label: "Encaixar nos fills da música" }
    ],
    rodar: function (aj, prog) {
      return comErroLeigo(contexto().then(function (ctx) {
        var job = jobBase(ctx);
        job.dur_frames = Math.round(aj.dur_frames) || 4;
        job.n_takes = Math.round(aj.n_takes) || 12;
        var extra = "";
        if (aj.nos_fills) {
          var fills = fillsTimeline(camadaLocal(ctx.D.camadas, job.playhead));
          if (!fills.tem) {
            extra = " (sem grade — cortes a partir do cursor)";
          } else if (!fills.hits) {
            extra = " (sem grade — cortes a partir do cursor)";
          } else {
            var hits = fills.hits.filter(function (t) { return t >= job.playhead - 1e-6; })
              .slice(0, job.n_takes);
            if (!hits.length) {
              throw new Error("sem fills fortes à frente do playhead — desligue o toggle no ✏ ou volte o playhead");
            }
            job.hits = hits;
            extra = " nos fills da música";
          }
        }
        var mock = { insercoes: mockIns(job.n_takes, job.playhead, job.dur_frames / job.fps),
          n: job.n_takes, dur_total_s: job.n_takes * job.dur_frames / job.fps };
        return rodarLivre("burst", job, prog, mock).then(function (resumo) {
          if (!resumo.n) { throw new Error("a pool está vazia — escolha outra pool ou decupe primeiro"); }
          return inserir(resumo.insercoes, ctx.dump).then(function (msg) {
            var texto = fraseInsercao(msg) + " cortes de " + job.dur_frames + " frames cada na " + trackDe(msg) +
              ", a partir do cursor (" + fmtT(job.playhead) + ")" + extra +
              " · pool " + nomePool(ctx);
            return isCEP ? oferecerDesfazerAtomico(texto, msg.undo,
              "editarDesfazerOperacao", cfg.JSX + "/editar.jsx") : texto;
          });
        });
      }));
    }
  };

  // ------------------------------------------------ TAKE SURPRESA
  var usadosSurpresa = [];   // anti-repeticao entre cliques (sessao)
  VIBE.acoes.surpresa = {
    id: "surpresa", nome: "Take surpresa", familia: "tea", icone: "surpresa", cancelavel: true,
    padrao: { dur_s: 1.5 },
    obs: "só vídeo — seu áudio não é tocado",
    campos: [{ k: "dur_s", tipo: "num", label: "Duração sem grade (com grade, solta e corta na batida)", min: 0.3, max: 8, step: 0.1, sufixo: "s" }],
    rodar: function (aj, prog) {
      return comErroLeigo(contexto().then(function (ctx) {
        var job = jobBase(ctx);
        var cam = camadaLocal(ctx.D.camadas, job.playhead);
        var comoCortou;
        if (cam) {
          // contexto ambiente (11/jul): com grade, o take SOLTA NA BATIDA mais
          // próxima do playhead (não no playhead cru) e dura até a batida
          // seguinte — 1 célula da grade; o retorno diz o puxão em ms.
          var alvo = Math.max(0, batidaMaisProxima(cam, job.playhead));
          var puxa = Math.round((alvo - job.playhead) * 1000);
          job.playhead = alvo;
          job.dur_s = Math.max(0.15, proxBatida(cam, alvo) - alvo);
          comoCortou = "na batida " + fmtT(alvo) +
            (puxa ? " (puxão de " + (puxa > 0 ? "+" : "") + puxa + "ms do playhead)" : " (o playhead já estava na batida)") +
            ", grade " + cam.bpm + " BPM";
        } else {
          job.dur_s = Math.max(0.3, Number(aj.dur_s) || 1.5);
          comoCortou = "no playhead, " + fmtS(job.dur_s) + " (sem grade)";
        }
        job.usados = usadosSurpresa;
        var mock = { insercoes: mockIns(1, job.playhead, job.dur_s), n: 1,
          take: "C10" + (usadosSurpresa.length % 9) };
        return rodarLivre("surpresa", job, prog, mock).then(function (resumo) {
          if (!resumo.n) { throw new Error("a pool está vazia — escolha outra pool ou decupe primeiro"); }
          return inserir(resumo.insercoes, ctx.dump).then(function (msg) {
            usadosSurpresa.push(resumo.take);
            if (usadosSurpresa.length > 40) { usadosSurpresa = usadosSurpresa.slice(-12); }
            var texto = "take " + resumo.take + " " + comoCortou + " (" + trackDe(msg) +
              ") · pool " + nomePool(ctx) + " — clique de novo pra vir outro";
            return isCEP ? oferecerDesfazerAtomico(texto, msg.undo,
              "editarDesfazerOperacao", cfg.JSX + "/editar.jsx") : texto;
          });
        });
      }));
    }
  };

  // ------------------------------------------------ CORREÇÃO DE COR
  function _corCanonico(p) {
    var s = String(p || "");
    try { s = decodeURIComponent(s); } catch (e) {}
    return s.replace(/^file:\/+/i, "").replace(/\\/g, "/").toLowerCase();
  }
  function _corSobreposicao(a0, a1, b0, b1) {
    return Math.max(0, Math.min(Number(a1), Number(b1)) - Math.max(Number(a0), Number(b0)));
  }
  function _corContextoTake(t, sobreposicao) {
    var campos = ["local", "sujeito", "cena", "framing", "balde",
      "movimento_motivado", "peak_frac", "tema", "subtipo", "gente", "foco",
      "camera", "mov_tags", "motion_type"];
    var contexto = { fonte: "takes", sobreposicaoSeg: Math.round(sobreposicao * 1000) / 1000 };
    campos.forEach(function (k) {
      if (t[k] !== undefined && t[k] !== null && t[k] !== "") { contexto[k] = t[k]; }
    });
    return contexto;
  }
  function enriquecerCorComTakes(manifest) {
    var evidencias = (VIBE.takesEvidenciasCor && VIBE.takesEvidenciasCor()) || [];
    (manifest.clips || []).forEach(function (clip) {
      var alvo = _corCanonico(clip.media);
      var melhorTake = null, melhorSobreposicao = 0;
      for (var i = 0; i < evidencias.length; i++) {
        var t = evidencias[i] || {};
        if (_corCanonico(t.orig) !== alvo) { continue; }
        if (t.proxy) { clip.analiseMedia = t.proxy; }
        var sobreposicao = _corSobreposicao(clip.inSeconds, clip.outSeconds, t.in, t.out);
        if (sobreposicao > melhorSobreposicao) {
          melhorSobreposicao = sobreposicao;
          melhorTake = t;
        }
        var tolerancia = 1 / (Number(t.fps) || 30) + .01;
        if (t.sprite && Math.abs(Number(t.in) - Number(clip.inSeconds)) <= tolerancia &&
            Math.abs(Number(t.out) - Number(clip.outSeconds)) <= tolerancia) {
          clip.sprite = t.sprite;
        }
      }
      if (melhorTake && melhorSobreposicao > 0) {
        clip.contextoCor = _corContextoTake(melhorTake, melhorSobreposicao);
      }
      if (!clip.analiseMedia) { clip.analiseMedia = clip.media; }
    });
    return manifest;
  }
  VIBE.acoes.correcao = {
    id: "correcao", nome: "CORREÇÃO DE COR", familia: "tea", icone: "correcao", cancelavel: true,
    usaFila: true,
    padrao: { calibragem: "adaptativo", intensidade: 100,
      saturacao_pan_gopro: 108, saturacao_sony: 125 },
    obs: "fica salvo por projeto — reaplicar atualiza o Lumetri do take",
    campos: [
      { k: "calibragem", tipo: "chips", label: "Calibragem", opcoes: [
        { v: "conservador", t: "Conservador" },
        { v: "tonal", t: "Tonal" },
        { v: "adaptativo", t: "Adaptativo" }
      ]},
      { k: "intensidade", tipo: "num", label: "Intensidade", min: 0, max: 100, sufixo: "%" },
      { k: "saturacao_pan_gopro", tipo: "num", label: "Saturação máx. Panasonic / GoPro", min: 95, max: 108 },
      { k: "saturacao_sony", tipo: "num", label: "Saturação máx. Sony", min: 95, max: 125 }
    ],
    rodar: function (aj, prog, contexto) {
      if (!isCEP) {
        return Promise.resolve("3 takes analisados e corrigidos · " + aj.calibragem + " · simulado");
      }
      contexto = contexto || {};
      var stamp = String(Date.now()), manifestPath, configPath, resultadoPath;
      var fila = VIBE.fila, filaId = "correcao-" + stamp, inicio = Date.now(), total = 0;
      var usaFilaPropria = !contexto.filaPaiId;
      var encerrarFila = function (estado, erro) {
        if (!usaFilaPropria || !fila) { return; }
        if (estado === "concluido") { fila.concluir(filaId); }
        else if (estado === "cancelado") { fila.descartar(filaId); }
        else { fila.falhar(filaId, String((erro && erro.message) || erro || "A correção de cor não terminou.")); }
      };
      return comErroLeigo(VIBE.ponte.evalJsx("livreCorColetarSelecionados", [],
        cfg.JSX + "/livre.jsx", 60000).then(function (raw) {
        var manifest = enriquecerCorComTakes(VIBE.ponte.jsonDe(raw));
        total = (manifest.clips || []).length;
        return new Promise(function (resolver, rejeitar) {
          var iniciou = false, cancelou = false;
          var iniciar = function () {
            if (cancelou) { return; }
            iniciou = true;
            inicio = Date.now();
            try {
              manifestPath = VIBE.ponte.gravarTmp("cor_livre_manifest_" + stamp + ".json", JSON.stringify(manifest));
              configPath = VIBE.ponte.gravarTmp("cor_livre_config_" + stamp + ".json", JSON.stringify(aj));
              resultadoPath = VIBE.ponte.gravarTmp("cor_livre_resultado_" + stamp + ".json", "");
              VIBE.ponte.rodarPython(cfg.BRAIN + "/cor_abc/livre_cli.py",
                [manifestPath, resultadoPath, configPath], function (k, n, etapa) {
                  var decorrido = Math.max(0, (Date.now() - inicio) / 1000);
                  var eta = k > 0 && n > k ? (decorrido / k) * (n - k) : 0;
                  if (usaFilaPropria && fila) { fila.atualizar(filaId, { feito: k, total: n,
                    etapa: "analisando frames dos takes", arquivoAtual: etapa,
                    decorridoSeg: decorrido, etaSeg: eta }); }
                  if (typeof prog === "function") { prog(k, n, etapa); }
                }, {
                  mock: { resumo: { selecionados: 3, analisados: 3, falhas: 0,
                    calibragem: aj.calibragem }, msTotal: 900,
                    passos: ["lendo os takes…", "equilibrando luz e cor…", "aplicando…"] }
                }).then(resolver, rejeitar);
            } catch (eIniciar) { rejeitar(eIniciar); }
          };
          if (usaFilaPropria && fila && fila.registrarComInicio) {
            fila.registrarComInicio({ id: filaId, tipo: "correcao", origem: "voce",
              rotulo: "corrigindo cor dos takes selecionados", etapa: "preparando análise local",
              progresso: { feito: 0, total: total } }, iniciar);
            if (VIBE.filaUI && VIBE.filaUI.abrir) { VIBE.filaUI.abrir(); }
            VIBE.filaAcoes = {
              cancelamento: function (trab) { return { pode: !!(trab && trab.id === filaId),
                texto: "Cancela a análise local; nenhum ajuste é aplicado antes da etapa final." }; },
              cancelar: function (trab) {
                if (!trab || trab.id !== filaId) { return { parou: false }; }
                cancelou = true;
                if (iniciou) {
                  var confirmacao;
                  try { confirmacao = VIBE.ponte.cancelar(); }
                  catch (eCancelar) { rejeitar(eCancelar); }
                  if (confirmacao) {
                    Promise.resolve(confirmacao).then(function () {
                      rejeitar(VIBE.ponte.CANCELADO);
                    }, rejeitar);
                  }
                } else {
                  encerrarFila("cancelado");
                  rejeitar(VIBE.ponte.CANCELADO);
                }
                return { parou: true, mensagem: iniciou ?
                  "Parando a correção; nada parcial será aplicado." :
                  "Correção retirada da fila antes de começar." };
              }
            };
          } else { iniciar(); }
        });
      }).then(function (execucao) {
        if (!execucao || !execucao.resumo || !execucao.resumo.analisados) {
          throw new Error("não consegui analisar nenhum take selecionado");
        }
        if (usaFilaPropria && fila) { fila.atualizar(filaId, { feito: total, total: total,
          etapa: "aplicando ajustes no Lumetri", arquivoAtual: "Premiere Pro",
          decorridoSeg: (Date.now() - inicio) / 1000, etaSeg: 0 }); }
        // evalJsx não pode ser interrompido no meio pelo CEP. A partir daqui o
        // botão de cancelar some: a análise local já acabou e a aplicação final
        // termina no host antes de qualquer nova ação.
        if (usaFilaPropria) { VIBE.filaAcoes = null; }
        return VIBE.ponte.evalJsx("livreCorAplicarSelecionados", [resultadoPath],
          cfg.JSX + "/livre.jsx", 120000).then(function (raw) {
          var aplicado = VIBE.ponte.jsonDe(raw);
          var n = Number(aplicado.aplicados || 0), falhas = Number(aplicado.falhasAnalise || 0);
          var errosAplicacao = aplicado.erros instanceof Array ? aplicado.erros : [];
          var reversoesFalhas = Number(aplicado.reversoesFalhas || 0);
          if (!n) { throw new Error("nenhum take recebeu a correção" +
            (errosAplicacao.length ? " · " + errosAplicacao[0] : "") +
            (reversoesFalhas ? " · a timeline pode ter mudado; " + atalhoDesfazer() + " desfaz" : "")); }
          encerrarFila("concluido");
          if (usaFilaPropria) { VIBE.filaAcoes = null; }
          return n + " take" + (n === 1 ? "" : "s") + " corrigido" + (n === 1 ? "" : "s") +
            " · " + String(aj.calibragem || "adaptativo") +
            (falhas ? " · " + falhas + " não analisado" + (falhas === 1 ? "" : "s") : "") +
            (errosAplicacao.length ? " · parcial: " + errosAplicacao.length +
              " não corrigido" + (errosAplicacao.length === 1 ? "" : "s") +
              "; " + textoDesfazerAjustes() : "") +
            (reversoesFalhas ? " · " + reversoesFalhas + " reversão" +
              (reversoesFalhas === 1 ? " incompleta" : " incompletas") : "");
        });
      }).catch(function (e) {
        encerrarFila(e === VIBE.ponte.CANCELADO ? "cancelado" : "falha", e);
        if (usaFilaPropria) { VIBE.filaAcoes = null; }
        throw e;
      }));
    }
  };

  // ------------------------------------------------ TROCAR TAKE
  var trocarCiclo = 0;   // clique repetido cicla os candidatos (sessão)
  var ultimoCandidatoMidia = null;
  // take escolhido na aba Takes (est.trocarAlvo) -> payload limpo do contrato
  // job.take_escolhido, ou null se velho/invalido (sem orig). Puro, exposto pra teste.
  function normalizarTakeEscolhido(alvo) {
    if (!alvo || !alvo.orig) { return null; }
    var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };
    return { src: alvo.src || "", orig: String(alvo.orig),
      "in": num(alvo["in"]), out: num(alvo.out), score: num(alvo.score),
      nome: alvo.nome || alvo.src || "", proxy: alvo.proxy || null };
  }
  VIBE.normalizarTakeEscolhido = normalizarTakeEscolhido;   // pura, exposta pra teste
  function trocarEscolhido() {
    return normalizarTakeEscolhido(((est && est.dados && est.dados()) || {}).trocarAlvo);
  }
  function limparTrocarEscolhido() {
    if (est && est.set) { est.set("trocarAlvo", null); }
    trocarCiclo = 0;
  }
  function trocarConsultar(ctx) {
    var job = jobBase(ctx);
    job.timeline = ctx.dump;
    job.ciclo = trocarCiclo;
    var esc = trocarEscolhido();
    if (esc) { job.take_escolhido = esc; }
    var alvo = resolverAlvoTimeline(ctx.dump);
    if (alvo.alvo) {
      job.playhead = (alvo.alvo.start + alvo.alvo.end) / 2;
      job.track = alvo.alvo.track;
    }
    var mock = esc
      ? { substituir: { track: 0, nodeId: "v1", start: 10.0, dur: 2.0,
            orig: esc.orig, "in": esc["in"], out: esc.out, nome: esc.src },
          atual: "GX010042", candidato: esc.nome || esc.src, n_candidatos: 1,
          ciclo: 0, escolhido: true }
      : { substituir: { track: 0, nodeId: "v1", start: 10.0, dur: 2.0,
            orig: "F:/bruto/C10" + (trocarCiclo % 9) + ".MP4", "in": 3.0, out: 5.0,
            nome: "C10" + (trocarCiclo % 9) },
          atual: "GX010042", candidato: "C10" + (trocarCiclo % 9),
          n_candidatos: 7, ciclo: trocarCiclo };
    return rodarLivre("trocar", job, null, mock).then(function (r) {
      r.gesto = alvo.gesto;
      return r;
    });
  }
  function trocarSemAlvo(r) {
    return (r && r.motivo === "sem_clipe")
      ? "não tem clipe sob o playhead — pare o playhead em cima de um corte"
      : ((r && r.gesto) || "no corte alvo") + ": não há outro take de fonte diferente na pool (o corte de " +
        ((r && r.atual) || "?") + ") — escolha outra pool";
  }
  VIBE.acoes.trocar = {
    id: "trocar", nome: "Trocar", familia: "blu", icone: "trocar", cancelavel: true,
    padrao: {},
    obs: "só vídeo — seu áudio não é tocado",
    prevoo: function (host) {
      function render() {
        contexto().then(trocarConsultar).then(function (r) {
          var esc = trocarEscolhido();
          if (!r || !r.substituir) { host.textContent = trocarSemAlvo(r); return; }
          if (esc) {
            renderPreviaTroca(host, r, esc, function () { limparTrocarEscolhido(); render(); });
          } else {
            renderPreviaTroca(host, r, null, null, function () {
              if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("takes"); }
            });
          }
        }, function (e) { host.textContent = erroLeigo(e) || "não consegui ler a timeline"; });
      }
      render();
    },
    rodar: function (aj, prog) {
      return comErroLeigo(contexto().then(function (ctx) {
        return trocarConsultar(ctx).then(function (r) {
          if (!r || !r.substituir) {
            // Trocar puxa subclipe de OUTRA mídia — não roda em item composto.
            throw new Error(soCompostosNoAlvo(ctx.dump)
              ? "esse efeito precisa de um take de vídeo — não funciona em sequência aninhada/camada de ajuste"
              : trocarSemAlvo(r));
          }
          var s = r.substituir;
          ultimoCandidatoMidia = s;
          var escolhido = !!(r.escolhido || trocarEscolhido());
          return prepararMidias([s]).then(function (preparo) {
            return VIBE.ponte.evalJsx("livreTrocarClipe",
              [String(s.track), String(s.start), String(s.orig || "").replace(/\\/g, "/"),
                String(s["in"]), String(s.out), "", atalhoDesfazer(),
                preparo && Number(preparo.importados) > 0 ? "1" : "0",
                preparo && preparo.binImportadosCriado ? "1" : "0",
                preparo && preparo.binDecupagemCriado ? "1" : "0"],
              cfg.JSX + "/livre.jsx");
          })
            .then(function (resp) {
              VIBE.ponte.parseOk(resp);
              var detalhe = null;
              try { detalhe = VIBE.ponte.jsonDe(resp); } catch (eD) {}
              trocarCiclo = r.ciclo + 1;
              // achado ao vivo (fila de correções R5-R8 item 6): um efeito
              // incompatível (ex.: Glitch) agora é PULADO em vez de abortar a
              // troca inteira — o editor precisa ver o que ficou de fora.
              var avisoTxt = "";
              if (detalhe && detalhe.avisos && detalhe.avisos.length) {
                avisoTxt = " · aviso: " + detalhe.avisos[0] +
                  (detalhe.avisos.length > 1 ? " (+" + (detalhe.avisos.length - 1) + ")" : "");
              }
              function finalizarTroca(texto) {
                return detalhe && detalhe.undo
                  ? oferecerDesfazerAtomico(texto, detalhe.undo,
                    "livreDesfazerOperacao", cfg.JSX + "/livre.jsx")
                  : texto;
              }
              if (detalhe && detalhe.parcial) {
                return finalizarTroca(r.atual + " → " + r.candidato + ": troquei " + fmtS(detalhe.trocado_s) +
                  " dos " + fmtS(detalhe.duracao_corte) +
                  " do corte — o take não tem mais material (rabo original preservado)" +
                  (escolhido ? " · take escolhido"
                    : " · candidato " + (r.ciclo + 1) + " de " + r.n_candidatos) + avisoTxt);
              }
              if (escolhido) {
                return finalizarTroca(r.atual + " → " + r.candidato + " " + r.gesto +
                  " (take escolhido — clique “✕ automático” na prévia pra voltar à pool)" + avisoTxt);
              }
              // contexto ambiente (11/jul): o retorno diz o GESTO e a POOL
              // de onde veio o candidato (checklist 13)
              return finalizarTroca(r.atual + " → " + r.candidato + " " + r.gesto + " (candidato " +
                (r.ciclo + 1) + " de " + r.n_candidatos + " · pool " + nomePool(ctx) +
                " — clique de novo pra ciclar)" + avisoTxt);
            });
        });
      }));
    }
  };

  // ------------------------------------------------ INÍCIO · MEIO · FIM
  function janelaFmtSrc(s) {
    s = Math.max(0, Number(s) || 0);
    var m = Math.floor(s / 60), r = s - m * 60;
    return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1);
  }
  function janelaPosLabel(fr) {
    if (fr <= 0.12) { return "o INÍCIO do take"; }
    if (fr >= 0.88) { return "o FIM do take"; }
    if (fr > 0.38 && fr < 0.62) { return "o MEIO do take"; }
    return fr < 0.5 ? "um ponto entre o início e o meio" : "um ponto entre o meio e o fim";
  }
  function calcularJanelaTake(take, alvo, sub) {
    var dur = alvo.end - alvo.start;
    var folga = (take.out - take["in"]) - dur;
    var maxIn = take.out - dur;
    var novoIn;
    if (sub === "antes") { novoIn = alvo.inPoint - 0.5; }
    else if (sub === "depois") { novoIn = alvo.inPoint + 0.5; }
    else {
      var fr = sub === "inicio" ? 0 : (sub === "fim" ? 1 : 0.5);
      novoIn = take["in"] + Math.max(0, folga) * fr;
    }
    return Math.max(take["in"], Math.min(maxIn, novoIn));
  }
  VIBE.calcularJanelaTake = calcularJanelaTake;
  // identifica o corte alvo (selecionado, senão sob o playhead) e o take decupado
  // de onde ele veio. Resolve {alvo, take, mapaOrig, base} ou rejeita com leigo.
  function janelaConsultar() {
    return contexto().then(function (ctx) {
      var dump = ctx.dump || {};
      var mov = ctx.D.movPath ? lerJson(ctx.D.movPath) : null;
      if (!isCEP && !mov) {
        mov = { takes: [{ src: "GX010042", "in": 2.0, out: 9.0, pilha: "ouro" }], originais: {} };
        dump = { seq: { playhead_s: 11 }, video: [{ track: 1, path: "F:/b/GX010042.MP4",
          start: 10, end: 12, inPoint: 4.0, selecionado: true }] };
      }
      if (!mov || !(mov.takes || []).length) {
        throw new Error("sem decupagem de movimento nesse projeto — rode a Decupagem primeiro");
      }
      var mapaOrig = mov.originais || {};
      // O gesto usado vai no retorno/pré-voo (contexto ambiente 11/jul).
      var alvo = resolverAlvoTimeline(dump), a = alvo.alvo;
      if (!a) {
        throw new Error(soCompostosNoAlvo(dump)
          ? "esse efeito precisa de um take de vídeo — não funciona em sequência aninhada/camada de ajuste"
          : "clique num corte na timeline (ou pare o playhead em cima de um)");
      }
      var dur = a.end - a.start;
      var base = baseName(a.path).replace(/_Proxy$/i, "");
      var cIn = a.inPoint, cOut = a.inPoint + dur;
      var melhor = null, melhorCob = 0;
      function procurar(man) {
        ((man && man.takes) || []).forEach(function (t) {
          if (String(t.src).toLowerCase() !== base.toLowerCase()) { return; }
          var inter = Math.min(cOut, t.out) - Math.max(cIn, t["in"]);
          if (inter <= 0) { return; }
          var cob = inter / dur;
          if (cob > melhorCob) { melhorCob = cob; melhor = t; mapaOrig = man.originais || {}; }
        });
      }
      procurar(mov);
      // o clipe pode ter vindo de outro acervo do projeto, não só do último trazido
      if (melhorCob < 0.5) {
        var acervos = {};
        try { acervos = (VIBE.ponte.lerMemoria() || {}).acervos || {}; } catch (eAc) {}
        Object.keys(acervos).forEach(function (nome) {
          if (melhorCob < 0.5 && acervos[nome] && acervos[nome] !== ctx.D.movPath) {
            procurar(lerJson(acervos[nome]));
          }
        });
      }
      if (!melhor || melhorCob < 0.5) {
        throw new Error("o corte de " + base + " não veio de nenhum take decupado que eu conheça");
      }
      return { alvo: a, take: melhor, mapaOrig: mapaOrig, base: base, gesto: alvo.gesto };
    });
  }
  function janelaAplicar(info, novoInCalc) {
    var a = info.alvo, t = info.take;
    var dur = a.end - a.start;
    var folga = (t.out - t["in"]) - dur;
    if (folga <= 0.05) { return Promise.resolve("o corte já usa o take inteiro — não tem pra onde deslizar"); }
    var novoIn = Math.max(t["in"], Math.min(t.out - dur, novoInCalc));
    if (Math.abs(novoIn - a.inPoint) < 0.02) { return Promise.resolve("já está aí — o corte já mostra esse pedaço do take"); }
    var orig = /_proxy/i.test(a.path) ? (info.mapaOrig[t.src] || a.path) : a.path;
    var nome = t.src + " ▸ " + janelaFmtSrc(novoIn);
    return VIBE.ponte.evalJsx("livreTrocarClipe",
      [String(a.track), String(a.start), orig, String(novoIn), String(novoIn + dur), nome,
        atalhoDesfazer()],
      cfg.JSX + "/livre.jsx")
      .then(function (resp) {
        VIBE.ponte.parseOk(resp);
        var detalhe = VIBE.ponte.jsonDe(resp);
        var realIn = Number(detalhe.source_in), realOut = Number(detalhe.source_out);
        if (!isFinite(realIn) || !isFinite(realOut)) {
          throw new Error("o Premiere não confirmou qual trecho ficou no corte");
        }
        var rot = janelaPosLabel((realIn - t["in"]) / folga);
        var avisoTxt = (detalhe.avisos && detalhe.avisos.length)
          ? (" · aviso: " + detalhe.avisos[0] +
            (detalhe.avisos.length > 1 ? " (+" + (detalhe.avisos.length - 1) + ")" : ""))
          : "";
        return "agora o corte de " + t.src + " mostra " + rot +
          " (" + janelaFmtSrc(a.inPoint) + " → " + janelaFmtSrc(realIn) + ") — mirei " + info.gesto + avisoTxt;
      });
  }
  VIBE.acoes.janela = {
    id: "janela", nome: "Início · Meio · Fim", familia: "gld", icone: "janela",
    padrao: { ultimaSub: "meio" },
    obs: "só vídeo — seu áudio não é tocado",
    subfx: [
      { id: "inicio", nome: "Início", small: "começo do take" },
      { id: "meio", nome: "Meio", small: "centro do take" },
      { id: "fim", nome: "Fim", small: "final do take" },
      { id: "antes", nome: "‹ 0,5s", small: "desliza pra trás" },
      { id: "depois", nome: "0,5s ›", small: "desliza pra frente" }
    ],
    prevoo: function (host) {
      janelaConsultar().then(function (info) {
        renderPreviaJanela(host, info);
      }, function (e) { host.textContent = String((e && e.message) || e); });
    },
    rodar: function (aj) {
      return comErroLeigo(janelaConsultar().then(function (info) {
        var sub = aj.ultimaSub || "meio";
        return janelaAplicar(info, calcularJanelaTake(info.take, info.alvo, sub));
      }));
    }
  };

  // ------------------------------------------------ TAPA-BURACO
  // regiao marcada (in/out) na sequencia ganha da sequencia toda
  function regiaoMarcadaDe(dump) {
    var s = (dump && dump.seq) || {};
    return normalizarRegiao(s.in_s, s.out_s);
  }
  // quantidade escolhida no botão (badge ×N) ou no ✏: 1..12 ou "auto"
  function tapaN(aj) {
    var v = aj && aj.n_takes;
    if (v == null || v === "" || String(v).toLowerCase() === "auto") { return "auto"; }
    v = parseInt(v, 10);
    if (!isFinite(v) || v < 1) { return "auto"; }
    return Math.min(12, v);
  }
  function tapaJob(ctx, aj) {
    var job = jobBase(ctx);
    // a pool de selecao nao tem os metadados de compatibilidade do manifest
    if (job.pool.tipo === "selecao") { job.pool = { tipo: "aleatorio" }; }
    job.timeline = ctx.dump;
    job.camadas = ctx.D.camadas;
    job.regiao = regiaoMarcadaDe(ctx.dump);
    job.n_takes = tapaN(aj);
    return job;
  }
  // a pool "Seleção na timeline" não tem os metadados do manifest — o tapa cai
  // no Aleatório (tapaJob). O retorno DIZ essa degradação em vez de mentir o
  // nome da pool ativa (contexto ambiente 11/jul, checklist itens 1 e 9).
  function tapaNomePool(ctx) {
    var pv = poolAtiva(ctx.D);
    return pv.tipo === "selecao"
      ? "Aleatório (a pool “Seleção na timeline” não vale pro tapa-buraco)"
      : nomePool(ctx);
  }
  // frase leiga do que foi preenchido (revisão 11/jul: diz a batida e o quanto)
  function tapaTxtFeito(resumo, ctx) {
    var vs = resumo.vaos || [];
    var comBatida = null;
    vs.forEach(function (v) { if (v.batida && !comBatida) { comBatida = v.batida; } });
    var divididos = vs.some(function (v) { return v.n > 1; });
    var batidaTxt = comBatida ? ", cortes na batida (grade " + comBatida + " BPM)"
      : (divididos ? ", divididos por igual (sem grade)" : "");
    if (vs.length === 1) {
      return "preenchi o vão de " + fmtS(vs[0].dur) + " com " + vs[0].n + " take" +
        (vs[0].n > 1 ? "s" : "") + " (pool " + tapaNomePool(ctx) + ")" + batidaTxt;
    }
    return "preenchi " + vs.length + " vãos (" + resumo.n + " takes, pool " +
      tapaNomePool(ctx) + ")" + batidaTxt;
  }
  function tapaOndeOlhei(job) {
    return job.regiao
      ? "na região marcada (" + fmtT(job.regiao[0]) + " → " + fmtT(job.regiao[1]) + ")"
      : "na sequência toda (você não marcou in/out)";
  }
  // A2: "já parece preenchido" NÃO pula — pergunta com verdade e o editor decide
  function tapaPerguntarPreenchido(nOcup) {
    return new Promise(function (resolve) {
      ui.modal({
        titulo: "Esse trecho já parece preenchido",
        familia: "lar",
        corpoHtml: "Entre os clipes selecionados já " + (nOcup > 1 ? "existem <b>" + nOcup + " clipes</b>" : "existe <b>1 clipe</b>") +
          " noutra faixa. Preencher <b>por cima</b> mesmo assim, respeitando o espaço da seleção?",
        ok: "preencher por cima",
        cancelar: "cancelar",
        aoOk: function () { resolve(true); },
        aoCancelar: function () { resolve(false); }
      });
    });
  }
  function tapaTxtVaos(resumo) {
    var ds = (resumo.vaos || []).map(function (v) { return fmtS(v.dur); }).join(" + ");
    return (resumo.vaos || []).length + " vão" + ((resumo.vaos || []).length > 1 ? "s" : "") +
      " entre os " + (resumo.n_sel || 2) + " clipes selecionados (" + ds + ")";
  }
  VIBE.acoes.tapaburaco = {
    id: "tapaburaco", nome: "Tapa-buraco", familia: "lar", icone: "tapaburaco", cancelavel: true,
    padrao: { n_takes: "auto" },
    // revisão 11/jul: numerozinho ×N no próprio botão (tile e favorito) —
    // clique no número alterna 1→2→3→auto sem abrir nada; lembrado por projeto
    badge: { k: "n_takes", ciclo: [1, 2, 3, "auto"],
      titulo: "quantos takes por vão — clique alterna 1 → 2 → 3 → auto" },
    campos: [{ k: "n_takes", tipo: "numauto", label: "Quantos takes por vão",
      placeholder: "1-12 ou auto" }],
    obs: "selecione exatamente 2 vídeos na mesma faixa, com um buraco entre eles; só vídeo — seu áudio não é tocado",
    // pré-voo com os NÚMEROS REAIS do motor (M2 + revisão 11/jul): cálculo a
    // seco (nada é inserido) — quantos vãos, quantos takes, onde entram.
    prevoo: function (host, aj) {
      contexto().then(function (ctx) {
        var job = tapaJob(ctx, aj);
        var mock = { insercoes: mockIns(1, 14.5, 2.4), n: 1, regiao: [14.5, 16.9],
          modo: "selecao", n_sel: 2,
          vaos: [{ t0: 14.5, t1: 16.9, dur: 2.4, n: 1, batida: null, track: 0 }] };
        return rodarLivre("tapaburaco", job, null, mock).then(function (resumo) {
          if (resumo.erro) { host.textContent = resumo.erro; return; }
          if (resumo.modo === "selecao") {
            if (!(resumo.vaos || []).length) {
              host.innerHTML = "você selecionou <b>" + (resumo.n_sel || 2) + " clipes</b>, mas eles estão colados — <b>sem vão entre eles</b>";
              return;
            }
            host.innerHTML = "achei <b>" + tapaTxtVaos(resumo) + "</b> — vão vazio entra <b>no próprio buraco</b> (mesma faixa), " +
              resumo.n + " take" + (resumo.n > 1 ? "s" : "") + " no total" +
              (resumo.ocupados > 0
                ? "<br>⚠ " + resumo.ocupados + " clipe" + (resumo.ocupados > 1 ? "s" : "") +
                  " já ocupa" + (resumo.ocupados > 1 ? "m" : "") + " esse trecho noutra faixa — eu pergunto antes de preencher por cima"
                : "");
            return;
          }
          if (!resumo.n) {
            host.innerHTML = "olhei " + tapaOndeOlhei(job) + ": <b>nenhum vão pra preencher</b>" +
              (resumo.regiao ? "" : " (ou não achei clipes de vídeo)") +
              "<br>dica: selecione 2+ clipes pra mirar os vãos entre eles, ou marque in/out na régua";
            return;
          }
          var vs = resumo.vaos || [];
          var comBatida = vs.some(function (v) { return v.batida; });
          host.innerHTML = "olhei " + tapaOndeOlhei(job) + ": vou preencher <b><span class='num'>" +
            vs.length + "</span> vão" + (vs.length > 1 ? "s" : "") + "</b> com <span class='num'>" +
            resumo.n + "</span> take" + (resumo.n > 1 ? "s" : "") + ", <b>no próprio buraco</b> (mesma faixa)" +
            (comBatida ? ", cortes na batida" : "") +
            "<br>dica: selecione 2+ clipes pra mirar os vãos entre eles, ou marque in/out na régua";
        });
      }, function (e) { host.textContent = String((e && e.message) || e); });
    },
    rodar: function (aj, prog) {
      return comErroLeigo(contexto().then(function (ctx) {
        var job = tapaJob(ctx, aj);
        var mock = { insercoes: mockIns(1, 14.5, 2.4), n: 1, regiao: [14.5, 16.9],
          modo: "selecao", n_sel: 2,
          vaos: [{ t0: 14.5, t1: 16.9, dur: 2.4, n: 1, batida: null, track: 0 }] };
        return rodarLivre("tapaburaco", job, prog, mock).then(function (resumo) {
          if (resumo.erro) { throw new Error(resumo.erro); }
          var parciais = (resumo.insercoes || []).filter(function (i) { return i.parcial; }).length;
          var sufParcial = parciais ? " · " + parciais + " pedaço" + (parciais > 1 ? "s" : "") + " só em parte (take mais curto que o espaço)" : "";
          // modo SELEÇÃO (revisão 11/jul): vão VAZIO entra no próprio buraco;
          // vão que JÁ está preenchido pergunta e, só com o OK, vai POR CIMA.
          if (resumo.modo === "selecao") {
            if (!(resumo.vaos || []).length) {
              throw new Error("os " + (resumo.n_sel || 2) + " clipes selecionados estão colados — sem vão entre eles");
            }
            if (!resumo.n) { throw new Error("nenhum take da pool coube nos vãos — afrouxe a pool"); }
            var vs = resumo.vaos;
            var insVazios = [], insOcupados = [];
            (resumo.insercoes || []).forEach(function (i) {
              var v = vs[i.vao] || {};
              (v.ocupados > 0 ? insOcupados : insVazios).push(i);
            });
            var fazer = insVazios.length ? inserirNaTrack(insVazios, ctx.dump) :
              Promise.resolve(somarInsercoes(null, null));
            return fazer.then(function (feitosVazios) {
              if (!insOcupados.length) {
                return fraseInsercao(feitosVazios) + " takes, no próprio buraco — entre os " +
                  (resumo.n_sel || 2) + " selecionados" + sufParcial;
              }
              return tapaPerguntarPreenchido(resumo.ocupados).then(function (ok) {
                if (!ok) {
                  if (!insVazios.length) { throw VIBE.ponte.CANCELADO; }
                  return fraseInsercao(feitosVazios) + " takes" +
                    " nos vãos vazios (no próprio buraco); deixei quieto o trecho que já parecia preenchido" + sufParcial;
                }
                return inserir(insOcupados, ctx.dump).then(function (feitosOcupados) {
                  var feitos = somarInsercoes(feitosVazios, feitosOcupados);
                  return fraseInsercao(feitos) + " takes — vazios no próprio buraco, ocupados por cima na " +
                    trackDe(feitosOcupados) + sufParcial;
                });
              });
            });
          }
          if (!resumo.n) {
            throw new Error(resumo.regiao
              ? "nenhum take não-usado coube nos vãos — afrouxe a pool"
              : "não achei vão pra preencher " + tapaOndeOlhei(job));
          }
          // rota comum: buraco vazio por definição -> NO PRÓPRIO BURACO
          return inserirNaTrack(resumo.insercoes, ctx.dump).then(function (msg) {
            return fraseInsercao(msg) + " takes, no próprio buraco. Região: " + tapaOndeOlhei(job) + sufParcial;
          });
        });
      }));
    }
  };

  // ------------------------------------------------ COLA / CORTE NA BATIDA
  function foraBatidaTxt(itens) {
    var cont = {}, ordem = [], n = 0;
    (itens || []).forEach(function (item) {
      if (!item.motivo) { return; }
      if (!cont[item.motivo]) { cont[item.motivo] = 0; ordem.push(item.motivo); }
      cont[item.motivo]++; n++;
    });
    if (!n) { return ""; }
    function ligacao(motivo) {
      return /^(o|a|os|as)\s/i.test(motivo) ? "porque " + motivo : "por " + motivo;
    }
    if (n === 1) { return " · 1 ficou de fora " + ligacao(ordem[0]); }
    return " · " + n + " ficaram de fora: " +
      ordem.map(function (motivo) { return cont[motivo] + " " + ligacao(motivo); }).join("; ");
  }
  function motivoFalhaBatida(e, padrao) {
    var m = String((e && e.message) || e || "");
    if (/bloquead|locked/i.test(m)) { return "faixa travada"; }
    if (/timeline mudou|não achei|nao achei/i.test(m)) { return "a timeline ter mudado"; }
    if (/QE indispon/i.test(m)) { return "o Premiere não liberar o cortador"; }
    return padrao;
  }
  function executarLoteBatida(fn, itens, plano, motivoPadrao) {
    if (!itens.length || (!isCEP && fn !== "livreCortarClipesBatida")) {
      return Promise.resolve(itens);
    }
    return VIBE.ponte.evalJsx(fn, [JSON.stringify(plano)], cfg.JSX + "/livre.jsx")
      .then(function (resp) {
        try {
          var resultados = VIBE.ponte.jsonDe(resp);
          var undo = null;
          for (var i = 0; i < itens.length; i++) {
            var r = resultados[i];
            if (!r || !r.ok) { itens[i].motivo = (r && r.motivo) || motivoPadrao; }
            else if (!undo && r.undo) { undo = r.undo; }
          }
          itens.undo = undo;
        } catch (e) {
          var motivo = motivoFalhaBatida(e, motivoPadrao);
          itens.forEach(function (item) { item.motivo = motivo; });
        }
        return itens;
      }, function (e) {
        var motivo = motivoFalhaBatida(e, motivoPadrao);
        itens.forEach(function (item) { item.motivo = motivo; });
        return itens;
      });
  }

  function colaCalcular(ctx) {
    var resolucao = resolverAlvosTimeline(ctx.dump, function (vids, dump) {
      var ph = phDe(dump), melhor = null, dmin = 1e12;
      vids.forEach(function (c) {
        var d = Math.abs((c.start || 0) - ph);
        if (d < dmin) { dmin = d; melhor = c; }
      });
      return melhor;
    }, { aceitaComposto: true });   // Colar na batida move() — não depende de mídia
    var itens = resolucao.alvos.map(function (clip) {
      var cam = camadaLocal(ctx.D.camadas, clip.start) || ctx.cam;
      var alvo = batidaMaisProxima(cam, clip.start);
      var item = { clip: clip, alvo: alvo, delta: alvo - clip.start, cam: cam, motivo: null };
      if (Math.abs(item.delta) < 0.5 / ctx.fps) { item.motivo = "já estar na batida"; }
      else if (clip.bloqueada) { item.motivo = "faixa travada"; }
      return item;
    });
    return { itens: itens, selecionados: resolucao.selecionados };
  }
  VIBE.acoes.colabatida = {
    id: "colabatida", nome: "Colar cortes na batida", familia: "vio", icone: "colabatida",
    padrao: {},
    prevoo: function (host) {
      contexto({ precisaGrade: true }).then(function (ctx) {
        var r = colaCalcular(ctx);
        if (!r.itens.length) { host.textContent = "não achei corte de vídeo perto do playhead"; return; }
        if (r.selecionados) {
          var vao = r.itens.filter(function (item) { return !item.motivo; }).length;
          renderPreviaColaSelecionados(host, r, vao);
          return;
        }
        renderPreviaColaBatida(host, r.itens[0]);
      }, function (e) { host.textContent = String((e && e.message) || e); });
    },
    rodar: function (aj) {
      return comErroLeigo(contexto({ precisaGrade: true }).then(function (ctx) {
        var r = colaCalcular(ctx);
        if (!r.itens.length) { throw new Error("não achei corte de vídeo perto do playhead"); }
        var agir = r.itens.filter(function (item) { return !item.motivo; });
        var plano = agir.map(function (item) {
          return { track: item.clip.track || 0, start: item.clip.start, alvo: item.alvo };
        });
        return executarLoteBatida("livreMoverClipesBatida", agir, plano, "o movimento falhou")
          .then(function () {
            var ok = r.itens.filter(function (item) { return !item.motivo; }).length;
            if (r.selecionados) {
              var total = r.itens.length;
              var feito = ok
                ? "puxei " + ok + (ok < total ? " de " + total : "") + " " +
                  (ok === 1 ? "corte selecionado" : "cortes selecionados") + " pra batida"
                : "não puxei nenhum dos " + total + " cortes selecionados";
              return feito + foraBatidaTxt(r.itens);
            }
            var item = r.itens[0];
            if (!ok) {
              return "não puxei o corte mais próximo (nenhum selecionado)" + foraBatidaTxt(r.itens);
            }
            var ms = Math.round(item.delta * 1000);
            return "puxei o corte mais próximo pra batida (nenhum selecionado) · " +
              (ms > 0 ? "+" : "") + ms + "ms · grade " + item.cam.bpm + " BPM";
          });
      }));
    }
  };

  // ------------------------------------------------ CORTE NA BATIDA
  function batidaDentroDoClipe(camadas, clip, ph, fps) {
    var cs = (camadas || []).filter(function (c) { return c && c.bpm > 0; })
      .sort(function (a, b) { return (a.primeiraBatida || 0) - (b.primeiraBatida || 0); });
    var margem = 0.5 / fps, melhor = null;
    for (var i = 0; i < cs.length; i++) {
      var cam = cs[i], p = passoDe(cam), f = cam.primeiraBatida || 0;
      var lo = clip.start + margem + 1e-6;
      var hi = clip.end - margem - 1e-6;
      if (i > 0) { lo = Math.max(lo, cs[i].primeiraBatida || 0); }
      if (i + 1 < cs.length) { hi = Math.min(hi, (cs[i + 1].primeiraBatida || 0) - 1e-6); }
      if (hi < lo) { continue; }
      var kMin = Math.ceil((lo - f) / p - 1e-9);
      var kMax = Math.floor((hi - f) / p + 1e-9);
      if (kMax < kMin) { continue; }
      var k = Math.round((ph - f) / p);
      if (k < kMin) { k = kMin; }
      if (k > kMax) { k = kMax; }
      var t = f + k * p, dist = Math.abs(t - ph);
      if (!melhor || dist < melhor.dist - 1e-9) { melhor = { t: t, cam: cam, dist: dist }; }
    }
    return melhor;
  }
  function corteCalcular(ctx) {
    var ph = phDe(ctx.dump);
    var cam = camadaLocal(ctx.D.camadas, ph) || ctx.cam;
    var t = batidaMaisProxima(cam, ph);
    var resolucao = resolverAlvosTimeline(ctx.dump, function (vids) {
      var alvo = null;
      vids.forEach(function (c) {
        if ((c.start || 0) <= t && t < (c.end || 0) &&
            (!alvo || (c.track || 0) > (alvo.track || 0))) { alvo = c; }
      });
      return alvo;
    }, { aceitaComposto: true });   // Corte na batida (razor) — não depende de mídia
    var itens = resolucao.alvos.map(function (clip) {
      var alvo = resolucao.selecionados
        ? batidaDentroDoClipe(ctx.D.camadas, clip, ph, ctx.fps)
        : { t: t, cam: cam };
      var item = { clip: clip, t: alvo && alvo.t, cam: alvo && alvo.cam, motivo: null };
      if (!alvo) { item.motivo = "não haver batida dentro do clipe"; }
      else if (Math.abs(item.t - clip.start) < 0.5 / ctx.fps ||
               Math.abs(item.t - clip.end) < 0.5 / ctx.fps) {
        item.motivo = "já haver corte nessa batida";
      } else if (clip.bloqueada) { item.motivo = "faixa travada"; }
      return item;
    });
    return { itens: itens, selecionados: resolucao.selecionados, ph: ph, t: t, cam: cam };
  }
  function audiosLigadosCorteBatida(dump, clip, fps) {
    var out = [], audio = (dump && dump.audio) || [];
    var nodeId = String((clip && clip.nodeId) || "");
    var margem = 1.01 / (Number(fps) > 0 ? Number(fps) : 30);
    if (!nodeId) { return out; }
    for (var i = 0; i < audio.length; i++) {
      var a = audio[i];
      if (String(a.nodeId || "") !== nodeId) { continue; }
      if (clip.selecionado && !a.selecionado) { continue; }
      if (Math.abs(Number(a.start) - Number(clip.start)) > margem ||
          Math.abs(Number(a.end) - Number(clip.end)) > margem ||
          Math.abs(Number(a.inPoint) - Number(clip.inPoint)) > margem) { continue; }
      out.push({ track: Number(a.track) || 0, nodeId: nodeId,
        start: Number(a.start), end: Number(a.end), inPoint: Number(a.inPoint) });
    }
    return out;
  }
  VIBE.audiosLigadosCorteBatida = audiosLigadosCorteBatida;

  function bordasDoDump(dump, media, track) {
    var itens = (dump && dump[media]) || [], out = [];
    for (var i = 0; i < itens.length; i++) {
      if (Number(itens[i].track) !== Number(track)) { continue; }
      out.push(Number(itens[i].start)); out.push(Number(itens[i].end));
    }
    return out;
  }
  function dumpTemBorda(dump, media, track, t, fps) {
    var margem = 1.05 / (Number(fps) > 0 ? Number(fps) : 30);
    var bordas = bordasDoDump(dump, media, track);
    for (var i = 0; i < bordas.length; i++) {
      if (Math.abs(bordas[i] - Number(t)) <= margem) { return true; }
    }
    return false;
  }
  function dumpGanhouBorda(antes, depois, media, track, t, fps) {
    var taxa = Number(fps) > 0 ? Number(fps) : 30;
    var perto = 1.05 / taxa, mesma = 0.1 / taxa;
    var velhas = bordasDoDump(antes, media, track);
    var novas = bordasDoDump(depois, media, track);
    for (var i = 0; i < novas.length; i++) {
      if (Math.abs(novas[i] - Number(t)) > perto) { continue; }
      var existia = false;
      for (var j = 0; j < velhas.length; j++) {
        if (Math.abs(novas[i] - velhas[j]) <= mesma) { existia = true; break; }
      }
      if (!existia) { return true; }
    }
    return false;
  }
  function parcialCorteTxt(itens) {
    var semAudio = 0, semVideo = 0;
    (itens || []).forEach(function (item) {
      if (!item.parcialCorte) { return; }
      if (item.parcialCorte === "audio") { semAudio++; }
      else { semVideo++; }
    });
    var partes = [];
    if (semAudio) { partes.push("em " + semAudio + " " + (semAudio === 1 ? "clipe" : "clipes") +
      ", o áudio linkado não acompanhou o vídeo"); }
    if (semVideo) { partes.push("em " + semVideo + " " + (semVideo === 1 ? "clipe" : "clipes") +
      ", o vídeo não acompanhou o áudio linkado"); }
    return partes.length ? " · " + partes.join(" · ") : "";
  }
  function resultadoCortesBatida(antes, depois, tentados, plano, selecionados, todos) {
    tentados = tentados || []; plano = plano || [];
    for (var i = 0; i < tentados.length; i++) {
      var p = plano[i] || {}, audios = p.audio || [];
      var videoNovo = dumpGanhouBorda(antes, depois, "video", p.track, p.t, p.fps);
      var videoOk = dumpTemBorda(depois, "video", p.track, p.t, p.fps);
      var audioNovo = false, audioOk = true;
      for (var a = 0; a < audios.length; a++) {
        if (dumpGanhouBorda(antes, depois, "audio", audios[a].track, p.t, p.fps)) {
          audioNovo = true;
        }
        if (!dumpTemBorda(depois, "audio", audios[a].track, p.t, p.fps)) { audioOk = false; }
      }
      tentados[i].cortou = videoNovo || audioNovo;
      tentados[i].parcialCorte = null;
      if (tentados[i].cortou && videoOk && audioOk) { tentados[i].motivo = null; }
      else if (tentados[i].cortou) {
        tentados[i].parcialCorte = videoOk ? "audio" : "video";
        tentados[i].motivo = videoOk ? "o áudio linkado não acompanhar o vídeo" :
          "o vídeo não acompanhar o áudio linkado";
      } else { tentados[i].motivo = "o corte não apareceu na timeline"; }
    }
    var finais = todos || tentados;
    var aplicados = finais.filter(function (item) { return item.cortou === true; }).length;
    var falhas = finais.filter(function (item) { return !!item.motivo; }).length;
    var naoCortados = finais.filter(function (item) { return !item.cortou; });
    var total = finais.length, texto;
    if (selecionados) {
      texto = aplicados
        ? "cortei " + aplicados + (aplicados < total ? " de " + total : "") + " " +
          (aplicados === 1 ? "clipe selecionado" : "clipes selecionados") +
          " na batida mais próxima do playhead dentro de cada um"
        : "não cortei nenhum dos " + total + " clipes selecionados";
      texto += parcialCorteTxt(finais) + foraBatidaTxt(naoCortados);
    } else if (aplicados) {
      var item = finais[0];
      texto = "cortei o clipe na batida mais próxima do playhead (nenhum selecionado) · " +
        fmtT(item.t) + " · V" + ((item.clip.track || 0) + 1) +
        " · grade " + item.cam.bpm + " BPM" + parcialCorteTxt(finais);
    } else {
      texto = "não cortei o clipe na batida mais próxima do playhead (nenhum selecionado)" +
        foraBatidaTxt(finais);
    }
    return { aplicados: aplicados, falhas: falhas, itens: finais,
      retorno: { texto: texto, tom: falhas ? (aplicados ? "aviso" : "erro") : "ok" } };
  }
  VIBE.resultadoCortesBatida = resultadoCortesBatida;
  VIBE.acoes.cortebatida = {
    id: "cortebatida", nome: "Corte na batida", familia: "vio", icone: "cortebatida",
    padrao: {},
    prevoo: function (host) {
      contexto({ precisaGrade: true }).then(function (ctx) {
        var r = corteCalcular(ctx);
        if (r.selecionados) {
          var vao = r.itens.filter(function (item) { return !item.motivo; }).length;
          host.innerHTML = "<b>" + r.itens.length + " cortes selecionados</b><br>" +
            (vao ? "lâmina em " + vao + ", cada um na batida mais próxima do playhead dentro dele"
                 : "nenhuma lâmina vai entrar") + foraBatidaTxt(r.itens);
          return;
        }
        var item = r.itens[0];
        host.innerHTML = "playhead <span class='num'>" + fmtT(r.ph) +
          "</span> → batida mais próxima <span class='num'>" + fmtT(r.t) +
          "</span> · grade " + r.cam.bpm + " BPM<br>" +
          (!item ? "<b>sem clipe nessa batida</b> — nada pra cortar (nenhum selecionado)"
            : item.motivo ? "<b>não vou cortar</b> (nenhum selecionado)" + foraBatidaTxt([item])
            : "lâmina na <b>V" + ((item.clip.track || 0) + 1) +
              "</b> (a faixa mais alta com clipe ali; nenhum selecionado)");
      }, function (e) { host.textContent = String((e && e.message) || e); });
    },
    rodar: function (aj) {
      return comErroLeigo(contexto({ precisaGrade: true }).then(function (ctx) {
        var r = corteCalcular(ctx);
        if (!r.itens.length) { throw new Error("não tem clipe na batida " + fmtT(r.t) + " pra cortar"); }
        var agir = r.itens.filter(function (item) { return !item.motivo; });
        var plano = agir.map(function (item) {
          return { t: item.t, track: item.clip.track || 0, fps: ctx.fps,
            video: { nodeId: String(item.clip.nodeId || ""), start: Number(item.clip.start),
              end: Number(item.clip.end), inPoint: Number(item.clip.inPoint) },
            audio: audiosLigadosCorteBatida(ctx.dump, item.clip, ctx.fps) };
        });
        return executarLoteBatida("livreCortarClipesBatida", agir, plano, "o corte falhou")
          .then(function () {
            return lerTimeline(sequenceIDDe(ctx.dump)).then(function (depois) {
              var retorno = resultadoCortesBatida(ctx.dump, depois, agir, plano,
                r.selecionados, r.itens).retorno;
              if (agir.undo && retorno.tom !== "erro") {
                return oferecerDesfazerAtomico(retorno.texto, agir.undo,
                  "livreDesfazerOperacao", cfg.JSX + "/livre.jsx", retorno.tom);
              }
              return retorno;
            }, function () {
              throw new Error("O corte pode ter acontecido, mas não consegui reler a timeline. Confira antes de continuar.");
            });
          });
      }));
    }
  };

  // ------------------------------------------------ COBRIR COM B-ROLL
  var usadosCobrir = [];
  function falaSob(dump) {
    var ph = phDe(dump), melhor = null;
    ((dump && dump.video) || []).forEach(function (c) {
      if (c.desabilitado) { return; }
      if ((c.start || 0) <= ph && ph < (c.end || 0)) {
        if (melhor === null || (c.track || 0) < (melhor.track || 0)) { melhor = c; }
      }
    });
    if (melhor) { return melhor; }
    ((dump && dump.audio) || []).forEach(function (c) {
      if ((c.start || 0) <= ph && ph < (c.end || 0) && !melhor) { melhor = c; }
    });
    return melhor;
  }
  // consentimento (11/jul, padrão do tapa-buraco): cobrir a fala É empilhar —
  // isso é o propósito e não pergunta. Mas se o trecho JÁ tem vídeo cobrindo
  // (b-roll sobre b-roll), pergunta com verdade antes de empilhar MAIS um.
  function cobrirPerguntar(n) {
    if (!isCEP) { return Promise.resolve(true); }  // dev: sem modal
    return new Promise(function (resolve) {
      ui.modal({
        titulo: "Esse trecho já está coberto",
        familia: "lar",
        corpoHtml: "Já " + (n > 1 ? "existem <b>" + n + " clipes</b>" : "existe <b>1 clipe</b>") +
          " de vídeo cobrindo esse trecho em faixa de cima. Empilhar <b>mais um por cima</b> mesmo assim?",
        ok: "cobrir por cima",
        cancelar: "cancelar",
        aoOk: function () { resolve(true); },
        aoCancelar: function () { resolve(false); }
      });
    });
  }
  VIBE.acoes.cobrir = {
    id: "cobrir", nome: "Cobrir B-roll", familia: "tea", icone: "cobrir", cancelavel: true,
    padrao: { ate_batida: true, dur_s: 2.0 },
    campos: [
      { k: "ate_batida", tipo: "bool", label: "Até a próxima batida (quando há grade)" },
      { k: "dur_s", tipo: "num", label: "Duração sem grade", min: 0.3, max: 30, step: 0.5, sufixo: "s" }
    ],
    prevoo: function (host) {
      contexto().then(function (ctx) {
        var fala = ctx.dump ? falaSob(ctx.dump) : null;
        host.innerHTML = fala
          ? "cobrindo a fala sob o playhead: <b>" + baseName(fala.nome || fala.path) + "</b>"
          : "nenhuma fala sob o playhead — cubro a partir do playhead mesmo assim";
      }, function (e) { host.textContent = String((e && e.message) || e); });
    },
    rodar: function (aj, prog) {
      return comErroLeigo(contexto().then(function (ctx) {
        var job = jobBase(ctx);
        var cam = camadaLocal(ctx.D.camadas, job.playhead);
        var como;
        if (aj.ate_batida && cam) {
          job.dur_s = Math.max(0.2, proxBatida(cam, job.playhead) - job.playhead);
          como = "até a próxima batida (grade " + cam.bpm + " BPM)";
        } else {
          job.dur_s = Math.max(0.2, Number(aj.dur_s) || 2.0);
          como = "por " + fmtS(job.dur_s);
        }
        job.usados = usadosCobrir;
        var fala = ctx.dump ? falaSob(ctx.dump) : null;
        // já tem vídeo cobrindo esse trecho acima da fala? pergunta antes de
        // empilhar mais um (a fala em si é o alvo — cobrir ELA não pergunta)
        var falaEhVideo = !!(fala && ((ctx.dump && ctx.dump.video) || []).indexOf(fala) >= 0);
        var trackBase = falaEhVideo ? (fala.track || 0) : -1;
        var t0 = job.playhead, t1 = job.playhead + job.dur_s;
        var jaCobrem = (((ctx.dump && ctx.dump.video) || []).filter(function (c) {
          return !c.desabilitado && (c.track || 0) > trackBase &&
            (c.start || 0) < t1 - 0.05 && (c.end || 0) > t0 + 0.05;
        })).length;
        var pedir = jaCobrem ? cobrirPerguntar(jaCobrem) : Promise.resolve(true);
        var mock = { insercoes: mockIns(1, job.playhead, job.dur_s), n: 1, take: "C103" };
        return pedir.then(function (ok) {
          if (!ok) { throw VIBE.ponte.CANCELADO; }
          return rodarLivre("surpresa", job, prog, mock);
        }).then(function (resumo) {   // mesmo motor: 1 take no playhead
          if (!resumo.n) { throw new Error("a pool está vazia — escolha outra pool ou decupe primeiro"); }
          return inserir(resumo.insercoes, ctx.dump).then(function (msg) {
            usadosCobrir.push(resumo.take);
            if (usadosCobrir.length > 40) { usadosCobrir = usadosCobrir.slice(-12); }
            return (fala ? "cobriu a fala de " + baseName(fala.nome || fala.path) : "cobriu no playhead") +
              " com " + resumo.take + " " + como + " (" + trackDe(msg) + ") · pool " + nomePool(ctx);
          });
        });
      }));
    }
  };

  // ------------------------------------------------ MINI-DIRETOR
  VIBE.acoes.minidiretor = {
    id: "minidiretor", nome: "Mini-diretor", familia: "ia", icone: "minidiretor", cancelavel: true,
    padrao: { compassos: 4, estilo: "padrao" },
    obs: "só vídeo — seu áudio não é tocado",
    // contexto ambiente (11/jul): parâmetro-chave (compassos) no próprio botão
    badge: { k: "compassos", ciclo: [2, 4, 8],
      titulo: "quantos compassos — clique alterna 2 → 4 → 8" },
    campos: [
      { k: "compassos", tipo: "num", label: "Quantos compassos", min: 1, max: 16 },
      { k: "estilo", tipo: "chips", label: "Estilo do rascunho", opcoes: [
        { v: "calmo", t: "calmo" }, { v: "padrao", t: "padrão" }, { v: "intenso", t: "intenso" }] }
    ],
    rodar: function (aj, prog) {
      return comErroLeigo(contexto({ precisaGrade: true }).then(function (ctx) {
        var job = jobBase(ctx);
        var cam = camadaLocal(ctx.D.camadas, job.playhead) || ctx.cam;
        job.camada = cam;
        job.compassos = Math.round(aj.compassos) || 4;
        job.estilo = aj.estilo || "padrao";
        var nMock = job.compassos * 3;
        var mock = { insercoes: mockIns(nMock, job.playhead, 0.8), n: nMock, dur_total_s: nMock * 0.8 };
        return rodarLivre("minidiretor", job, prog, mock).then(function (resumo) {
          if (!resumo.n) {
            throw new Error(resumo.motivo === "sem_grade"
              ? "a grade sumiu — crie de novo em Produzir ▸ Música e batida"
              : "a pool está vazia — escolha outra pool ou decupe primeiro");
          }
          return inserir(resumo.insercoes, ctx.dump).then(function (msg) {
            return fraseInsercao(msg) + " cortes no rascunho, na " + trackDe(msg) + " (" + job.compassos +
              " compassos, estilo " + job.estilo + ", grade " + cam.bpm + " BPM) · pool " + nomePool(ctx) +
              " · a partir do playhead " + fmtT(job.playhead);
          });
        });
      }));
    }
  };

  // ------------------------------------------------ DECUPAR SELEÇÃO (no local)
  function _dsParseOkJson(resp) {
    return JSON.parse(VIBE.ponte.parseOk(resp) || "{}");   // parseOk valida ERRO e tira o "OK "
  }
  function _dsManifest(p, setup) {
    var vistos = {}, grupos = [], clipes = [], bases = {}, usados = {};
    function canon(pth) {
      var partes = String(pth || "").replace(/\\/g, "/").split("/"), out = [], i, x;
      for (i = 0; i < partes.length; i++) {
        x = partes[i];
        if (!x || x === ".") { continue; }
        if (x === "..") { out.pop(); } else { out.push(x); }
      }
      return out.join("/").toLowerCase();
    }
    function hash(pth) {
      var h = 2166136261, i;
      for (i = 0; i < pth.length; i++) { h ^= pth.charCodeAt(i); h = (h * 16777619) >>> 0; }
      return ("00000000" + h.toString(16)).slice(-8);
    }
    function janelas(lista) {
      var a = [], out = [], i, j, ini, fim;
      for (i = 0; i < lista.length; i++) {
        j = lista[i]; ini = Number(j["in"]); fim = Number(j.out);
        if (isFinite(ini) && isFinite(fim) && fim > ini) { a.push({"in":ini, out:fim}); }
      }
      a.sort(function (x, y) { return x["in"] - y["in"]; });
      for (i = 0; i < a.length; i++) {
        j = a[i];
        if (out.length && j["in"] <= out[out.length - 1].out + 0.000001) {
          out[out.length - 1].out = Math.max(out[out.length - 1].out, j.out);
        } else { out.push(j); }
      }
      return out;
    }
    (p.clips || []).forEach(function (c) {
      var chave = canon(c.orig), g;
      if (!vistos[chave]) {
        g = { original:c.orig, proxy:c.proxy || null, chave:chave, ocorrencias:[] };
        vistos[chave] = g; grupos.push(g);
      }
      g = vistos[chave];
      if (!g.proxy && c.proxy) { g.proxy = c.proxy; }
      g.ocorrencias.push({"in":c.srcIn, out:c.srcOut});
    });
    grupos.forEach(function (g) { var b = baseName(g.original).toLowerCase(); bases[b] = (bases[b] || 0) + 1; });
    grupos.forEach(function (g) {
      var nome = baseName(g.original), fid = nome, n = 2;
      if (bases[nome.toLowerCase()] > 1) { fid = nome + "__" + hash(g.chave); }
      while (usados[fid]) { fid = nome + "__" + hash(g.chave) + "_" + n; n++; }
      usados[fid] = true;
      clipes.push({ id: clipes.length, nome:nome, fonteId:fid, original:g.original, proxy:g.proxy || null,
        janelas:janelas(g.ocorrencias) });
    });
    return { entrada: { schema: 1, tipo: "selecao_timeline" }, clipes: clipes,
      sequencia: { fps: p.fps || setup.fps || 30, frameTicks: p.frameTicks || "",
        w: setup.w || 1920, h: setup.h || 1080 } };
  }
  VIBE.manifestDecupSel = _dsManifest;   // logica pura: contrato testavel do proxy da selecao
  function _dsIntersecoes(tk, clips) {
    var out = [], fid = tk && (tk.fonteId || tk.src);
    (clips || []).forEach(function (c) {
      if (!fid || c.fonteId !== fid) { return; }
      var a = Math.max(tk["in"] || 0, c.srcIn), b = Math.min(tk.out || 0, c.srcOut);
      if (b - a >= 0.15) { out.push({track:c.track, tIn:c.t0 + (a - c.srcIn),
        tOut:c.t0 + (b - c.srcIn), pilha:tk.pilha || "duvida"}); }
    });
    return out;
  }
  VIBE.intersecoesDecupSel = _dsIntersecoes;
  function _dsArgsPipeline(manifestPath, pasta, aj) {
    var args = [manifestPath, pasta || "", "--ordem", "cronologica", "--manter-sprites", "1",
      "--emitir-takes"];
    var nomeAcervo = String((aj && aj.acervo_nome) || "").replace(/^\s+|\s+$/g, "");
    if (nomeAcervo) {
      args.push("--acervo", nomeAcervo);
      if (aj && aj.acervo_modo) { args.push("--acervo-modo", aj.acervo_modo === "somar" ? "somar" : "refazer"); }
      args.push("--entrada-selecao", "--registrar-sem-ativar");
    } else {
      // Chamada antiga: continua produzindo LIVRE_SELECAO ate a P1-D trocar a acao da interface.
      args.push("--saida-prefixo", "LIVRE_SELECAO");
    }
    return args;
  }
  VIBE.argsDecupSelPipeline = _dsArgsPipeline;
  /* Contrato legado de retorno permanece público para consumidores antigos; P1-D
     não o usa porque não existe mais edição parcial durante o streaming. */
  function _dsConcluir(info) {
    info = info || {};
    var aplicados = Math.max(0, Number(info.aplicados) || 0), pulados = Math.max(0, Number(info.pulados) || 0);
    var avisos = info.avisos instanceof Array ? info.avisos : [], alterou = info.alterouTimeline === true || aplicados > 0;
    var incerto = info.estadoIncerto === true, erro;
    if (incerto) {
      erro = new Error("não consegui confirmar todos os pedaços; confira a timeline antes de repetir");
      erro.timelineAlterada = alterou; erro.estadoIncerto = true; throw erro;
    }
    if (!aplicados) {
      erro = new Error("0 takes aplicados: " + (avisos[0] || "nenhum take da análise caiu dentro da seleção") +
        (alterou ? " · a timeline mudou; " + atalhoDesfazer() + " desfaz" : ""));
      erro.timelineAlterada = alterou; throw erro;
    }
    var mensagem = aplicados + " take" + (aplicados > 1 ? "s" : "") + " aplicado" + (aplicados > 1 ? "s" : "") + ", " + pulados + " pulados";
    if (pulados && avisos.length) { mensagem += " · " + avisos[0]; }
    if (pulados && alterou) { mensagem += " · resultado parcial; " + atalhoDesfazer() + " desfaz"; }
    return {aplicados:aplicados, pulados:pulados, avisos:avisos, parcial:pulados > 0, alterouTimeline:alterou, mensagem:mensagem};
  }
  VIBE.concluirDecupSel = _dsConcluir;
  function _dsInt(v) {
    if (v === undefined || v === null || v === "") { return ""; }
    v = String(v).replace(/^0+(?=\d)/, ""); return /^\d+$/.test(v) ? v : "";
  }
  function _dsIntCmp(a, b) {
    a = _dsInt(a); b = _dsInt(b);
    if (a.length !== b.length) { return a.length < b.length ? -1 : 1; }
    return a === b ? 0 : (a < b ? -1 : 1);
  }
  function _dsIntAdd(a, b) {
    a = _dsInt(a); b = _dsInt(b); var i = a.length - 1, j = b.length - 1, carry = 0, out = "";
    while (i >= 0 || j >= 0 || carry) {
      var n = (i >= 0 ? Number(a.charAt(i--)) : 0) + (j >= 0 ? Number(b.charAt(j--)) : 0) + carry;
      out = String(n % 10) + out; carry = Math.floor(n / 10);
    }
    return _dsInt(out);
  }
  function _dsIntSub(a, b) {
    a = _dsInt(a); b = _dsInt(b); if (_dsIntCmp(a, b) < 0) { return ""; }
    var i = a.length - 1, j = b.length - 1, borrow = 0, out = "";
    while (i >= 0) {
      var n = Number(a.charAt(i--)) - borrow - (j >= 0 ? Number(b.charAt(j--)) : 0);
      if (n < 0) { n += 10; borrow = 1; } else { borrow = 0; }
      out = String(n) + out;
    }
    return _dsInt(out);
  }
  function _dsTicksAprox(segundos) { return String(Math.round(Number(segundos) * 254016000000)); }
  function _dsPlanoAdicionarTake(plano, tk, clips) {
    var fonteId = tk && (tk.fonteId || tk.src);
    var partes = _dsIntersecoes(tk, clips);
    partes.forEach(function (peca) {
      var fonte = null, i;
      for (i = 0; i < clips.length; i++) {
        if (clips[i].fonteId === fonteId && Number(clips[i].track) === Number(peca.track) &&
            Number(peca.tIn) >= Number(clips[i].t0) - 0.01 && Number(peca.tOut) <= Number(clips[i].t1) + 0.01) {
          fonte = clips[i]; break;
        }
      }
      var a = fonte ? Number(fonte.srcIn) + (Number(peca.tIn) - Number(fonte.t0)) : NaN;
      var b = fonte ? Number(fonte.srcIn) + (Number(peca.tOut) - Number(fonte.t0)) : NaN;
      if (isFinite(a) && isFinite(b) && b > a) {
        var fp = fonte && fonte.fingerprint;
        var mediaInTicks = "", mediaOutTicks = "";
        if (Math.abs(a - Number(tk["in"])) < 0.000001) { mediaInTicks = _dsInt(tk.mediaInTicks); }
        else if (fp && Math.abs(a - Number(fonte.srcIn)) < 0.000001) { mediaInTicks = _dsInt(fp.mediaInTicks); }
        if (Math.abs(b - Number(tk.out)) < 0.000001) { mediaOutTicks = _dsInt(tk.mediaOutTicks); }
        else if (fp && Math.abs(b - Number(fonte.srcOut)) < 0.000001) { mediaOutTicks = _dsInt(fp.mediaOutTicks); }
        var exato = !!(mediaInTicks && mediaOutTicks && fp && _dsInt(fp.mediaInTicks) && _dsInt(fp.timelineInTicks));
        var timelineInTicks = exato ? _dsIntAdd(fp.timelineInTicks, _dsIntSub(mediaInTicks, fp.mediaInTicks)) : "";
        var timelineOutTicks = exato ? _dsIntAdd(fp.timelineInTicks, _dsIntSub(mediaOutTicks, fp.mediaInTicks)) : "";
        if (!mediaInTicks) { mediaInTicks = _dsTicksAprox(a); }
        if (!mediaOutTicks) { mediaOutTicks = _dsTicksAprox(b); }
        if (!timelineInTicks) { timelineInTicks = _dsTicksAprox(peca.tIn); }
        if (!timelineOutTicks) { timelineOutTicks = _dsTicksAprox(peca.tOut); }
        plano.push({ fonteId: fonteId, projectItemId: String(fp && fp.id || ""), orig: fonte.orig, mediaIn: a, mediaOut: b,
          mediaInTicks: mediaInTicks, mediaOutTicks: mediaOutTicks,
          timelineIn: peca.tIn, timelineOut: peca.tOut,
          timelineInTicks: timelineInTicks, timelineOutTicks: timelineOutTicks,
          ticksExatos: exato, track: peca.track, pilha: peca.pilha || "duvida" });
      }
    });
  }
  VIBE.decupSelPlanoAdicionarTake = _dsPlanoAdicionarTake;

  function _dsCommitCEP(prep, plano) {
    if (!plano || !plano.length) {
      return Promise.reject(new Error("a análise terminou sem pedaços para decupar; a timeline não foi alterada"));
    }
    if (!isCEP) {
      return Promise.resolve(_dsConcluir({aplicados:plano.length, pulados:0, avisos:[], alterouTimeline:true, dev:true}));
    }
    var argsBase = [JSON.stringify(prep || {}), JSON.stringify(plano), String((prep && prep.fps) || 30)];
    // O Premiere só materializa os clips criados pelo razor depois do retorno
    // ao CEP. Primeiro planta todos os razors; no segundo eval JSX reacquire o
    // DOM e classifica cada peça, com receipt amarrado à mesma seleção.
    return VIBE.ponte.evalJsx("livreDecupSelAplicarPlano", argsBase.concat(["razor"]))
      .then(_dsParseOkJson).then(function (primeiro) {
        if (!primeiro || primeiro.pending !== true || primeiro.fase !== "razor") {
          return _dsConcluir(primeiro || {});
        }
        var argsSegundo = argsBase.concat(["classificar", JSON.stringify(primeiro), ""]);
        // Um macro-task ainda é necessário para o primeiro DOM pós-razor.
        return new Promise(function (resolve) { setTimeout(resolve, 1000); })
          .then(function () { return VIBE.ponte.evalJsx("livreDecupSelAplicarPlano", argsSegundo); })
          .catch(function (err) {
            var falha = new Error("falha na classificação pós-razor: " + String(err && err.message || err));
            falha.timelineAlterada = true; falha.estadoIncerto = true; throw falha;
          })
          .then(_dsParseOkJson).then(_dsConcluir);
      });
  }
  VIBE.decupSelCEP = { commit: _dsCommitCEP };

  // Gate local da seleção: proxies faltantes são gerados/anexados somente para
  // os ProjectItems capturados na timeline. Nunca navega para Produzir.
  function _dsProxiesSelecao(prep, prog) {
    prep = prep || {};
    var faltam = [], paresFaltantes = [], faltamOcorrencias = 0, vistos = {}, vistosPares = {}, snapshot = [], i, c, caminho, parKey;
    for (i = 0; i < (prep.clips || []).length; i++) {
      c = prep.clips[i] || {}; caminho = String(c.orig || "");
      snapshot.push({ id: String(c.id || ""), itemId: String(c.itemId || ""), orig: caminho,
        track: c.track, timelineInTicks: c.fingerprint && c.fingerprint.timelineInTicks,
        timelineOutTicks: c.fingerprint && c.fingerprint.timelineOutTicks,
        mediaInTicks: c.fingerprint && c.fingerprint.mediaInTicks,
        mediaOutTicks: c.fingerprint && c.fingerprint.mediaOutTicks,
        t0: Number(c.t0), t1: Number(c.t1), fingerprint: c.fingerprint || null,
        missing: !c.proxy });
      if (!c.proxy) { faltamOcorrencias++; }
      if (!c.proxy && caminho && !vistos[caminho.toLowerCase()]) {
        vistos[caminho.toLowerCase()] = true; faltam.push(caminho);
      }
      if (!c.proxy && caminho) {
        parKey = String(c.itemId || c.id || "") + "|" + caminho.toLowerCase();
        if (!vistosPares[parKey]) { vistosPares[parKey] = true; paresFaltantes.push({orig:caminho, id:String(c.id || ""), itemId:String(c.itemId || "")}); }
      }
    }
    if (!faltam.length) { return Promise.resolve(prep); }
    var totalFaltamOcorrencias = faltamOcorrencias;
    return new Promise(function (resolve, reject) {
      function erro(m) { reject(new Error(m)); }
      function conferir() {
        VIBE.ponte.evalJsx("livreDecupSelPreparar", []).then(_dsParseOkJson).then(function (novo) {
          var prontos = 0, j, k, atual, esperado, chave, mapa = {}, campos = ["orig", "id", "itemId", "track", "timelineInTicks", "timelineOutTicks", "mediaInTicks", "mediaOutTicks"];
          if (String(novo.sequenceGuid || "") !== String(prep.sequenceGuid || "")) { erro("a sequência mudou enquanto os proxies eram preparados; nada foi alterado"); return; }
          for (j = 0; j < (novo.clips || []).length; j++) {
            atual = novo.clips[j] || {};
            chave = String(atual.itemId || atual.id || "") + "|" + String(atual.orig || "").toLowerCase();
            mapa[chave] = atual;
          }
          for (k = 0; k < snapshot.length; k++) {
            esperado = snapshot[k]; chave = String(esperado.itemId || esperado.id) + "|" + esperado.orig.toLowerCase(); atual = mapa[chave];
            if (!atual) { erro("a seleção mudou enquanto os proxies eram preparados; nada foi alterado"); return; }
            if (campos.some(function (campo) {
              var antes = campo === "orig" ? esperado.orig : (campo === "id" ? esperado.id : (campo === "itemId" ? esperado.itemId : esperado[campo]));
              var depois = campo === "orig" ? atual.orig : (campo === "id" ? String(atual.id || "") : (campo === "itemId" ? String(atual.itemId || "") : (/Ticks$/.test(campo) ? ((atual.fingerprint || {})[campo]) : atual[campo])));
              return String(antes == null ? "" : antes) !== String(depois == null ? "" : depois);
            })) { erro("a seleção mudou enquanto os proxies eram preparados; nada foi alterado"); return; }
            if (!atual.proxy) { erro("proxy ausente em " + esperado.orig + "; nada foi alterado"); return; }
            if (esperado.missing) { prontos++; }
          }
          if (prog) { prog(prontos, totalFaltamOcorrencias, "proxy/take " + prontos + "/" + totalFaltamOcorrencias); }
          if (prontos === totalFaltamOcorrencias) { resolve(novo); return; }
          var nomes = snapshot.filter(function (s) { return s.missing; }).map(function (s) { return s.orig; });
          erro("proxy ausente em " + nomes.length + " clipe(s): " + nomes.join(", ") + "; nada foi alterado");
        }, function () { erro("não consegui confirmar os proxies da seleção; nada foi alterado"); });
      }
      // Passo 2 da regra do dono (26/08): o proxy pode já estar na pasta ao
      // lado (Proxies/Proxy/_proxies…) sem estar anexado — aí só anexa, sem
      // perguntar nem gerar. O motor (resolvedor) diz quantos já existem.
      function depoisDeAnexar(raw) {
        var s = String(raw || ""), dados;
        if (s.indexOf("OK") !== 0) { throw new Error(s.replace(/^ERRO:?\s*/, "") || "o Premiere não conseguiu anexar os proxies selecionados"); }
        try { dados = JSON.parse(s.replace(/^OK:?\s*/, "")); } catch (eJson) { throw new Error("resposta inválida ao anexar proxies selecionados"); }
        if (dados.falhou || dados.semArquivo) { throw new Error("não consegui anexar " + Number(dados.falhou || 0) + " proxy(s); " + Number(dados.semArquivo || 0) + " arquivo(s) não encontrados"); }
        conferir();
      }
      // Depois do anexador de caminho pronto, a timeline é a verdade: qualquer
      // ocorrência que ainda esteja sem proxy entra no modal de geração. Assim
      // uma falha parcial nunca termina num aviso seco nem regenera os pares OK.
      function relerFaltantesDepoisDoAnexo() {
        var totalArquivosAntes = faltam.length;
        return VIBE.ponte.evalJsx("livreDecupSelPreparar", []).then(_dsParseOkJson).then(function (novo) {
          var j, k, atual, esperado, chave, mapa = {}, campos = ["orig", "id", "itemId", "track", "timelineInTicks", "timelineOutTicks", "mediaInTicks", "mediaOutTicks"];
          var novos = [], novosPares = [], vistosNovos = {}, vistosNovosPares = {}, ocorrencias = 0;
          if (String(novo.sequenceGuid || "") !== String(prep.sequenceGuid || "")) {
            throw new Error("a sequência mudou enquanto os proxies eram preparados; nada foi alterado");
          }
          for (j = 0; j < (novo.clips || []).length; j++) {
            atual = novo.clips[j] || {};
            chave = String(atual.itemId || atual.id || "") + "|" + String(atual.orig || "").toLowerCase();
            mapa[chave] = atual;
          }
          for (k = 0; k < snapshot.length; k++) {
            esperado = snapshot[k];
            chave = String(esperado.itemId || esperado.id) + "|" + esperado.orig.toLowerCase();
            atual = mapa[chave];
            if (!atual) { throw new Error("a seleção mudou enquanto os proxies eram preparados; nada foi alterado"); }
            if (campos.some(function (campo) {
              var antes = campo === "orig" ? esperado.orig : (campo === "id" ? esperado.id : (campo === "itemId" ? esperado.itemId : esperado[campo]));
              var depois = campo === "orig" ? atual.orig : (campo === "id" ? String(atual.id || "") : (campo === "itemId" ? String(atual.itemId || "") : (/Ticks$/.test(campo) ? ((atual.fingerprint || {})[campo]) : atual[campo])));
              return String(antes == null ? "" : antes) !== String(depois == null ? "" : depois);
            })) { throw new Error("a seleção mudou enquanto os proxies eram preparados; nada foi alterado"); }
            if (!esperado.missing || atual.proxy) { continue; }
            ocorrencias++;
            if (!vistosNovos[esperado.orig.toLowerCase()]) {
              vistosNovos[esperado.orig.toLowerCase()] = true; novos.push(esperado.orig);
            }
            var parNovo = String(esperado.itemId || esperado.id || "") + "|" + esperado.orig.toLowerCase();
            if (!vistosNovosPares[parNovo]) {
              vistosNovosPares[parNovo] = true;
              novosPares.push({ orig: esperado.orig, id: esperado.id, itemId: esperado.itemId });
            }
          }
          faltam = novos; paresFaltantes = novosPares; faltamOcorrencias = ocorrencias;
          return totalArquivosAntes - novos.length;
        });
      }
      function noDiscoAoLado() {
        var c = VIBE.ponte && VIBE.ponte.corrente;
        if (!c || typeof c.proxiesCamera !== "function") { return Promise.resolve([]); }
        var pasta = String(faltam[0]).replace(/\\/g, "/").replace(/\/[^\/]*$/, "");
        return Promise.resolve(c.proxiesCamera(pasta, "", { chave: "decupsel", originais: faltam.slice(), pares: [] }))
          .then(function (r) { return (r && r.pares instanceof Array) ? r.pares.slice() : []; },
            function () { return []; });
      }
      noDiscoAoLado().then(function (paresAoLado) {
        if (!paresAoLado.length || typeof VIBE.ponte.anexarProxiesDePares !== "function") {
          return 0;
        }
        if (prog) { prog(0, faltamOcorrencias, "anexando proxies já existentes"); }
        return Promise.resolve(VIBE.ponte.anexarProxiesDePares(paresAoLado)).then(
          relerFaltantesDepoisDoAnexo, relerFaltantesDepoisDoAnexo);
      }).then(function (jaNoDisco) {
        if (jaNoDisco > 0 && prog) {
          prog(totalFaltamOcorrencias - faltamOcorrencias, totalFaltamOcorrencias,
            "anexei " + jaNoDisco + (jaNoDisco === 1
              ? " proxy que já estava na pasta ao lado"
              : " proxies que já estavam na pasta ao lado"));
        }
        if (!faltam.length) { conferir(); return; }
        var corpoModal = faltam.length + (faltam.length === 1
          ? " clipe selecionado ainda não tem proxy."
          : " clipes selecionados ainda não têm proxy.") +
          " Vou gerar e anexar somente esses clipes aqui, sem abrir Produzir." +
          (jaNoDisco ? " (Já anexei " + jaNoDisco + " que estavam na pasta ao lado.)" : "");
      ui.modal({ titulo: "Proxies necessários para esta seleção",
        corpo: corpoModal,
        ok: "Gerar e anexar aqui", cancelar: "cancelar", familia: "lar", aoCancelar: function () { erro("ação cancelada; nenhum clipe foi alterado"); },
        aoOk: function () {
          if (prog) { prog(0, faltamOcorrencias, "proxy/take 0/" + faltamOcorrencias); }
          var gravar = VIBE.ponte.gravarTmp, rodar = VIBE.ponte.rodarPython;
          if (!gravar || !rodar) { erro("o motor privado de proxy local não está disponível; nada foi alterado"); return; }
          var lista = gravar("decupsel_proxies_" + Date.now() + ".txt", faltam.join("\n"));
          var limparLista = function () { if (VIBE.ponte.removerTmp) { VIBE.ponte.removerTmp(lista); } };
          var corrida = rodar(VIBE.ponte.BRAIN + "/proxies/gerar.py", ["--lista", lista], function (k, n, txt) {
            if (prog) { prog(Number(k || 0), Number(n || faltam.length), "proxy/take " + Number(k || 0) + "/" + Number(n || faltam.length) + (txt ? " · " + txt : "")); }
          });
          var expirou = false, limite = 30 * 60 * 1000, timer = setTimeout(function () {
            expirou = true;
            if (VIBE.ponte.cancelar) { try { VIBE.ponte.cancelar(); } catch (eCancel) {} }
          }, limite);
          corrida.then(function (ex) {
            clearTimeout(timer);
            if (expirou) { throw new Error("a geração de proxies excedeu o limite de 30 minutos; nada foi alterado"); }
            limparLista();
            var res = (ex && ex.resumo) || {};
            if (res.erro || (res.falhas && res.falhas.length)) { throw new Error(res.erro || (res.falhas[0] && ((res.falhas[0].motivos || [])[0])) || "não consegui gerar os proxies da seleção"); }
            return VIBE.ponte.evalJsx("proxAnexarCaminhos", [faltam.join("|"), JSON.stringify(paresFaltantes)], VIBE.ponte.JSX + "/proxies.jsx", 120000);
          }).then(function (raw) {
            clearTimeout(timer);
            depoisDeAnexar(raw);
          })["catch"](function (e) { clearTimeout(timer); limparLista(); erro(expirou ? "a geração de proxies excedeu o limite de 30 minutos; nada foi alterado" : String((e && e.message) || e)); });
        } });
      })["catch"](function (e) { erro(String((e && e.message) || e)); });
    });
  }
  VIBE.prepararProxiesDecupSel = _dsProxiesSelecao;

  // ------------------------------------------------ FILA ÚNICA DA LIVRE
  // Pedido do dono (24/09): «uma verdade só». Decupar só a seleção e Decupar
  // fala não abrem faixa própria no topo — cada disparo vira um cartão da MESMA
  // fila do rodapé que a Produzir usa: etapa real, tempo decorrido/restante e,
  // quando o motor conta arquivo a arquivo (linhas FONTE), o progresso de cada
  // um. Sem fila (navegador/testes), o trabalho roda direto, como antes.
  function _lvNaFila(dados, executar) {
    var fila = VIBE.fila, filaId = dados.id, progExterno = dados.prog;
    var iniciou = false, cancelou = false, minhas = null, anteriores = null;
    function soltarCancelar() {
      if (minhas && VIBE.filaAcoes === minhas) { VIBE.filaAcoes = anteriores || null; }
      minhas = null;
    }
    var t = {
      id: filaId,
      // só etapa e contagem, como os trabalhos da Produzir: o tempo o cartão
      // calcula sozinho a partir do início (um decorrido mandado daqui ficava
      // congelado entre uma linha PROGRESS e outra)
      prog: function (k, n, etapa) {
        if (typeof progExterno === "function") { progExterno(k, n, etapa); }
        if (!fila || !fila.atualizar) { return; }
        var novo = { feito: Number(k) || 0, total: Number(n) || 0 };
        if (etapa) { novo.etapa = String(etapa); }
        fila.atualizar(filaId, novo);
      },
      item: function (o) {
        if (fila && fila.atualizarItem && o && o.id != null) { fila.atualizarItem(filaId, o); }
      },
      // etapa final no host (evalJsx) não é interrompível: some o ✕ do cartão
      semCancelar: soltarCancelar,
      cancelado: function () { return cancelou; }
    };
    if (!fila || !fila.registrarComInicio) {
      return Promise.resolve().then(function () { return executar(t); });
    }
    return new Promise(function (resolver, rejeitar) {
      function assumirCancelar() {
        if (VIBE.filaAcoes !== minhas) { anteriores = VIBE.filaAcoes || null; }
        minhas = {
          cancelamento: function (trab) {
            if (trab && trab.id === filaId) {
              return { pode: true, texto: "Para este trabalho; o que já ficou pronto continua salvo." };
            }
            return anteriores && anteriores.cancelamento ? anteriores.cancelamento(trab) : { pode: false };
          },
          cancelar: function (trab) {
            if (!trab || trab.id !== filaId) {
              return anteriores && anteriores.cancelar ? anteriores.cancelar(trab) : { parou: false };
            }
            cancelou = true;
            if (!iniciou) {
              fila.descartar(filaId);
              rejeitar(VIBE.ponte.CANCELADO);
              return { parou: true, mensagem: "Retirei da fila antes de começar." };
            }
            try { VIBE.ponte.cancelar(); } catch (eCancelar) {}
            return { parou: true, mensagem: "Parando; o que já ficou pronto continua salvo." };
          }
        };
        VIBE.filaAcoes = minhas;
      }
      function iniciar() {
        if (cancelou) { return; }
        iniciou = true;
        assumirCancelar();   // quem rodou antes pode ter zerado filaAcoes ao terminar
        Promise.resolve().then(function () { return executar(t); }).then(resolver, rejeitar);
      }
      assumirCancelar();
      fila.registrarComInicio({ id: filaId, tipo: dados.tipo, origem: "voce", rotulo: dados.rotulo,
        etapa: dados.etapa || "", progresso: dados.progresso || { feito: 0, total: 0 },
        itens: dados.itens || [] }, iniciar);
      if (VIBE.filaUI && VIBE.filaUI.abrir) { VIBE.filaUI.abrir(); }
    }).then(function (valor) {
      soltarCancelar();
      fila.concluir(filaId);
      return valor;
    }, function (e) {
      soltarCancelar();
      if (cancelou || e === VIBE.ponte.CANCELADO) {
        fila.descartar(filaId);
        throw VIBE.ponte.CANCELADO;
      }
      fila.falhar(filaId, String((e && e.message) || e || "Não consegui concluir este trabalho."));
      throw e;
    });
  }
  VIBE.livreNaFila = _lvNaFila;
  // item da régua por arquivo = o mesmo id que o motor emite em FONTE (fonteId)
  function _dsItensFila(manifest) {
    return ((manifest && manifest.clipes) || []).map(function (c) {
      var nome = String(c.original || c.nome || "").replace(/\\/g, "/").split("/").pop();
      return { id: String(c.fonteId || c.nome || ""), nome: nome || String(c.fonteId || ""), estado: "aguardando" };
    });
  }
  function _dsNomeSugerido(prep) {
    var base = String((prep && prep.sequenceName) || "Seleção").replace(/^\s+|\s+$/g, "") || "Seleção";
    var nome = base + " · seleção", n = 2;
    while (_dfNomeExiste(nome)) { nome = base + " · seleção " + n; n += 1; }
    return nome;
  }

  function _dsPedirAcervo(aj) {
    aj = aj || {};
    if (aj.acervo_nome && aj.modo) { return Promise.resolve(aj); }
    return new Promise(function (resolve, reject) {
      var campo = document.createElement("input"), caixa = document.createElement("div");
      var fazerFala = false, fazerAssunto = false;
      campo.type = "text"; campo.className = "lv-modal-inp"; campo.placeholder = "Nome do acervo";
      if (aj.nome_sugerido) { campo.value = String(aj.nome_sugerido); }
      caixa.appendChild(document.createTextNode("Dê um nome para guardar esta seleção.")); caixa.appendChild(campo);
      var falaBtn = document.createElement("button"); falaBtn.type = "button"; falaBtn.className = "btn-mini";
      falaBtn.textContent = "Fala: não";
      falaBtn.addEventListener("click", function () { fazerFala = !fazerFala; falaBtn.textContent = fazerFala ? "Fala: sim" : "Fala: não"; });
      caixa.appendChild(falaBtn);
      var assuntoBtn = document.createElement("button"); assuntoBtn.type = "button"; assuntoBtn.className = "btn-mini";
      assuntoBtn.textContent = "Assunto: não";
      var assuntoWrap = document.createElement("div"), assuntoNome = document.createElement("input"), assuntoFotos = document.createElement("input");
      assuntoNome.type = "text"; assuntoNome.className = "lv-modal-inp"; assuntoNome.placeholder = "Assunto (ex.: bolo)";
      assuntoFotos.type = "file"; assuntoFotos.multiple = true; assuntoFotos.accept = "image/*";
      assuntoWrap.style.display = "none"; assuntoWrap.appendChild(assuntoNome); assuntoWrap.appendChild(assuntoFotos);
      assuntoBtn.addEventListener("click", function () { fazerAssunto = !fazerAssunto; assuntoBtn.textContent = fazerAssunto ? "Assunto: sim" : "Assunto: não"; assuntoWrap.style.display = fazerAssunto ? "block" : "none"; });
      caixa.appendChild(assuntoBtn); caixa.appendChild(assuntoWrap);
      function comEtapas(base) {
        var fotos = [], i;
        for (i = 0; i < (assuntoFotos.files || []).length; i++) { fotos.push(assuntoFotos.files[i].path); }
        base.fazer_fala = fazerFala; base.fazer_assunto = fazerAssunto;
        base.assunto_nome = String(assuntoNome.value || "").replace(/^\s+|\s+$/g, ""); base.assunto_fotos = fotos;
        return base;
      }
      function validarCamposAcervo() {
        var nome = String(campo.value || "").replace(/^\s+|\s+$/g, "");
        if (!nome) { ui.toast("Escreva o nome do acervo.", "erro"); return false; }
        if (fazerAssunto && (!String(assuntoNome.value || "").replace(/^\s+|\s+$/g, "") || !(assuntoFotos.files || []).length)) {
          ui.toast("Para procurar um assunto, escreva o nome e escolha ao menos uma foto.", "erro");
          return false;
        }
        return true;
      }
      function seguir(modo) {
        var nome = String(campo.value || "").replace(/^\s+|\s+$/g, "");
        if (!validarCamposAcervo()) { return; }
        var mem = {}; try { mem = VIBE.ponte.lerMemoria() || {}; } catch (e) {}
        if (mem.acervos && mem.acervos[nome] && ui.perguntarAcervoExistente) {
          ui.perguntarAcervoExistente(nome, {}).then(function (escolha) {
            if (!escolha) { reject(VIBE.ponte.CANCELADO); return; }
            if (escolha === "outro") { _dsPedirAcervo({}).then(resolve, reject); return; }
            resolve(comEtapas({acervo_nome:nome, modo:modo, acervo_modo:escolha}));
          });
          return;
        }
        resolve(comEtapas({acervo_nome:nome, modo:modo, acervo_modo:"refazer"}));
      }
      function seguirEtapa(etapa) {
        var nome = String(campo.value || "").replace(/^\s+|\s+$/g, ""), mem = {};
        if (!nome) { ui.toast("Escreva o nome do acervo que quer atualizar.", "erro"); return; }
        try { mem = VIBE.ponte.lerMemoria() || {}; } catch (e) {}
        if (!mem.acervos || !mem.acervos[nome]) { ui.toast("Não encontrei esse acervo. Faça o Movimento primeiro.", "erro"); return; }
        if (etapa === "assunto" && (!String(assuntoNome.value || "").replace(/^\s+|\s+$/g, "") || !(assuntoFotos.files || []).length)) {
          fazerAssunto = true; assuntoWrap.style.display = "block"; assuntoBtn.textContent = "Assunto: sim";
          ui.toast("Escreva o assunto e escolha ao menos uma foto antes de refazer.", "erro"); return;
        }
        fazerFala = etapa === "fala"; fazerAssunto = etapa === "assunto";
        m.escolher(function () {
          resolve(comEtapas({acervo_nome:nome, modo:"etapa", acervo_modo:"refazer", etapa_somente:etapa}));
        });
      }
      var m = ui.modal({titulo:"Criar acervo da seleção", familia:"lar", corpoEl:caixa,
        ok:"Criar acervo", cancelar:"cancelar", validarOk:validarCamposAcervo,
        aoOk:function () { seguir("acervo"); },
        aoCancelar:function () { reject(VIBE.ponte.CANCELADO); }});
      var noLugar = document.createElement("button"); noLugar.type = "button"; noLugar.className = "btn cta";
      noLugar.textContent = "Criar e decupar no lugar";
      noLugar.addEventListener("click", function () {
        if (!validarCamposAcervo()) { return; }
        m.escolher(function () { seguir("no_lugar"); });
      });
      m.el.querySelector(".modal-row").appendChild(noLugar);
      var soFala = document.createElement("button"); soFala.type = "button"; soFala.className = "btn-mini"; soFala.textContent = "Refazer só Fala";
      soFala.addEventListener("click", function () { seguirEtapa("fala"); });
      var soAssunto = document.createElement("button"); soAssunto.type = "button"; soAssunto.className = "btn-mini"; soAssunto.textContent = "Refazer só Assunto";
      soAssunto.addEventListener("click", function () { seguirEtapa("assunto"); });
      caixa.appendChild(soFala); caixa.appendChild(soAssunto);
    });
  }
  VIBE.pedirAcervoDecupSel = _dsPedirAcervo;
  function _dsGateAssunto(manifesto) {
    var mov = (manifesto || {}).movimento || {}, total = 0;
    if (mov.estado !== "concluido") { return {ok:false, mensagem:"Faça o Movimento primeiro."}; }
    total = ((manifesto || {}).takes || []).length + ((manifesto || {}).lixo || []).length;
    if (!total) { return {ok:false, mensagem:"O Movimento terminou mas não achou take nesta seleção. Reveja a seleção ou refaça o Movimento."}; }
    return {ok:true, total:total};
  }
  VIBE.gateAssuntoDecupSel = _dsGateAssunto;
  function _dsArgsFalaAcervo(manifestPath, pasta, acervoPath) {
    return [manifestPath, pasta, "--ordem", "cronologica", "--acervo-manifest", acervoPath];
  }
  VIBE.argsFalaAcervoDecupSel = _dsArgsFalaAcervo;

  // ------------------------------------------------ DECuPAR FALA DA SELEÇÃO
  // Esta é uma entrada curta para o mesmo livro/acervo da Narrativa. Ela não
  // pergunta o papel da fala na edição e não passa pelo pipeline de Movimento:
  // fotografa só os clipes selecionados, pede o nome e publica em Takes › FALAS.
  function _dfJoin() {
    var partes = Array.prototype.slice.call(arguments), i, out = "";
    if (env.join) {
      try { return env.join.apply(env, partes); } catch (eJoin) {}
    }
    for (i = 0; i < partes.length; i++) {
      if (!partes[i]) { continue; }
      out = out ? out.replace(/[\\\/]$/, "") + "/" + String(partes[i]).replace(/^[\\\/]/, "") : String(partes[i]);
    }
    return out;
  }
  function _dfNomeExiste(nome) {
    var mem = {}, acervos = {};
    try { mem = VIBE.ponte.lerMemoria ? (VIBE.ponte.lerMemoria() || {}) : {}; } catch (eMem) {}
    acervos = mem && mem.acervos && typeof mem.acervos === "object" ? mem.acervos : {};
    return Object.prototype.hasOwnProperty.call(acervos, nome);
  }
  function _dfNomePadrao(prep) {
    var base = String((prep && prep.sequenceName) || "Seleção").replace(/^\s+|\s+$/g, "") || "Seleção";
    var nome = base + " · fala", n = 2;
    while (_dfNomeExiste(nome)) { nome = base + " · fala " + n; n += 1; }
    return nome;
  }
  function _dfPedirNomeAcervo(prep) {
    return new Promise(function (resolve, reject) {
      var caixa = document.createElement("div"), dica = document.createElement("p");
      var campo = document.createElement("input");
      dica.textContent = "Dê um nome para o novo acervo criado com a seleção da timeline.";
      campo.type = "text"; campo.className = "lv-modal-inp"; campo.placeholder = "Nome do acervo";
      campo.value = _dfNomePadrao(prep);
      caixa.appendChild(dica); caixa.appendChild(campo);
      function nome() { return String(campo.value || "").replace(/^\s+|\s+$/g, ""); }
      function validar() {
        var valor = nome();
        if (!valor) { ui.toast("Escreva o nome do novo acervo de fala.", "erro"); return false; }
        if (_dfNomeExiste(valor)) { ui.toast("Já existe um acervo com esse nome. Escolha outro.", "erro"); return false; }
        return true;
      }
      ui.modal({ titulo: "Novo acervo de fala", familia: "lar", corpoEl: caixa,
        ok: "Decupar fala", cancelar: "cancelar", validarOk: validar,
        aoOk: function () { if (validar()) { resolve(nome()); } },
        aoCancelar: function () { reject(VIBE.ponte.CANCELADO); } });
    });
  }
  VIBE.pedirNomeAcervoFala = _dfPedirNomeAcervo;
  function _dfArgs(manifestPath, pastaLote, nome, pasta, loteId) {
    return [manifestPath, pastaLote, "--ordem", "cronologica",
      "--criar-acervo-fala", nome, "--livro", pasta,
      "--livro-rotulo", nome, "--livro-lote", loteId];
  }
  VIBE.argsDecuparFalaSelecao = _dfArgs;
  function _dfAbrirFalas(nome) {
    try { if (VIBE.takesFalas && VIBE.takesFalas.abrirEm) { VIBE.takesFalas.abrirEm({acervo:nome}); } } catch (eFalas) {}
    try { if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("takes"); } } catch (eNav) {}
  }
  function _dfDecuparSelecao(prog) {
    if (VIBE.componentesRemotos && !VIBE.componentesRemotos.exigirNarrativa()) {
      return Promise.reject(VIBE.ponte.CANCELADO);
    }
    var pasta = VIBE.ponte.pastaTrabalho ? (VIBE.ponte.pastaTrabalho() || "") : "";
    if (isCEP && !pasta) {
      return Promise.reject(new Error("Salve o projeto primeiro (Ctrl+S) — o acervo de fala mora na pasta dele."));
    }
    if (!pasta) { pasta = "VIBE_PROJETO-TESTE"; }
    var preparar = isCEP
      ? VIBE.ponte.evalJsx("livreDecupSelPreparar", []).then(_dsParseOkJson)
      : Promise.resolve({schema:1, sequenceGuid:"DEV", sequenceName:"Sequência", fps:30,
          clips:[{orig:"F:/b/C0001.MP4", proxy:"", srcIn:0, srcOut:20, t0:10, t1:30, track:0}]});
    return comErroLeigo(preparar.then(function (prep) {
      if (!prep || !prep.clips || !prep.clips.length) {
        throw new Error("Selecione na timeline os clipes que têm fala.");
      }
      return _dfPedirNomeAcervo(prep).then(function (nome) {
        var setup = {}, manifesto, loteId, pastaLote, manifestPath;
        try { setup = (est.dados() || {}).setup || {}; } catch (eSetup) {}
        manifesto = _dsManifest(prep, setup);
        loteId = "fala_" + String(Date.now()) + "_" + String(prep.sequenceGuid || "seq").replace(/[^a-z0-9_-]/gi, "").slice(-12);
        pastaLote = _dfJoin(pasta, "falas", "lotes", loteId);
        manifestPath = VIBE.ponte.gravarTmp("livre_decuparfala_" + loteId + ".json", JSON.stringify(manifesto));
        var mock = {passos:["preparando áudio", "transcrevendo a seleção", "criando acervo", "publicando em FALAS"],
          msTotal:2200, resumo:{ouro:{takes:2},variacao:{takes:1},duvida:{takes:0},lixo:{takes:0}}};
        // mesma fila do rodapé da Produzir (pedido do dono, 24/09)
        return _lvNaFila({ id: "livre-fala-" + loteId, prog: prog, tipo: "transcricao",
          rotulo: "decupando a fala da seleção · " + nome, etapa: "preparando áudio",
          progresso: { feito: 0, total: (manifesto.clipes || []).length } }, function (t) {
          return VIBE.ponte.rodarPython(cfg.BRAIN + "/narrativa/pipeline_narrativa.py",
            _dfArgs(manifestPath, pastaLote, nome, pasta, loteId), t.prog, {venv:true, mock:mock})
            .then(function () {
              _dfAbrirFalas(nome);
              return "Acervo de fala “" + nome + "” criado. Abri Takes › FALAS.";
            });
        });
      });
    }));
  }
  VIBE.decuparFalaSelecao = _dfDecuparSelecao;
  function _dsPedidoAssunto(acervoPath, escolha, pasta) {
    var join = env.join || function (a, b) { return String(a || "").replace(/[\\\/]$/, "") + "/" + b; };
    return {manifesto:acervoPath, nome:String(escolha.assunto_nome || "").replace(/^\s+|\s+$/g, ""),
      modo:"parecido", fotos:(escolha.assunto_fotos || []).slice(),
      cache_dir:join(pasta, "cache_assunto_imagem")};
  }
  VIBE.pedidoAssuntoDecupSel = _dsPedidoAssunto;
  function _dsCaminhoAcervo(pasta, nome) {
    var mapa = {};
    try { mapa = (VIBE.ponte.lerMemoria() || {}).acervos || {}; } catch (e) {}
    var caminho = mapa[nome];
    if (!caminho) { return null; }
    return /^(?:[a-zA-Z]:[\\\/]|[\\\/])/.test(caminho) ? caminho : env.join(pasta, caminho);
  }
  function _dsRodarEtapasOpcionais(escolha, manifestPath, pasta, prog) {
    var resultado = {fala:null, assunto:null, erros:[]};
    if (!escolha.fazer_fala && !escolha.fazer_assunto) { return Promise.resolve(resultado); }
    var acervoPath = _dsCaminhoAcervo(pasta, escolha.acervo_nome);
    if (!acervoPath) { return Promise.reject(new Error("o Movimento terminou, mas não encontrei o acervo para continuar as outras etapas")); }
    var corrente = Promise.resolve();
    if (escolha.fazer_fala) {
      corrente = corrente.then(function () {
        // Tarefa 19 (Lote F, dieta do instalador): a fala depende do
        // componente remoto Narrativa. Sem ele, pula esta etapa opcional com
        // uma mensagem clara (o CTA de Ajustes já sobe via exigirNarrativa)
        // em vez de deixar o spawn estourar "ENOENT" cru.
        if (VIBE.componentesRemotos && !VIBE.componentesRemotos.exigirNarrativa()) {
          resultado.erros.push("Narrativa não instalada — baixe pela aba Ajustes para usar a Fala automática.");
          return null;
        }
        var mockF = {passos:["preparando áudio", "transcrevendo", "guardando fala"], msTotal:2200,
          resumo:{ouro:{takes:2},variacao:{takes:1},duvida:{takes:0},lixo:{takes:0}}};
        return VIBE.ponte.rodarPython(cfg.BRAIN + "/narrativa/pipeline_narrativa.py",
          _dsArgsFalaAcervo(manifestPath, pasta, acervoPath), prog, {venv:true, mock:mockF})
          .then(function (ex) {
            var r = (ex && ex.resumo) || {}, n = 0, k;
            for (k in r) { if (r.hasOwnProperty(k) && r[k] && typeof r[k].takes === "number") { n += r[k].takes; } }
            resultado.fala = n;
          }, function (e) { resultado.erros.push("Fala não terminou: " + String((e && e.message) || e)); });
      });
    }
    if (escolha.fazer_assunto) {
      corrente = corrente.then(function () {
        var man = null;
        try { man = JSON.parse(fs.readFileSync(acervoPath, "utf8")); } catch (eLer) { throw new Error("não consegui ler o Movimento para procurar o assunto"); }
        var gate = _dsGateAssunto(man);
        if (!gate.ok) { resultado.erros.push(gate.mensagem); return null; }
        var pedido = _dsPedidoAssunto(acervoPath, escolha, pasta);
        var pedidoPath = VIBE.ponte.gravarTmp("livre_assunto_selecao.json", JSON.stringify(pedido));
        var mockA = {passos:["lendo prévias", "comparando assunto", "pronto"], msTotal:1800,
          resumo:{candidatos:[], mensagem:"Procurei em " + gate.total + " takes, não achei " + pedido.nome + "."}};
        return VIBE.ponte.rodarPython(cfg.BRAIN + "/acervo_selecao.py",
          ["buscar", "--entrada", pedidoPath], prog, {mock:mockA})
          .then(function (ex) {
            var r = (ex && ex.resumo) || {}, candidatos = r.candidatos || [];
            resultado.assunto = {nome:pedido.nome, candidatos:candidatos.length,
              mensagem:r.mensagem || (candidatos.length ? candidatos.length + " candidato(s) encontrado(s)." : "Nenhum candidato encontrado.")};
            if (candidatos.length && r.assunto_uuid && VIBE.ponte.salvarMemoria) {
              var mem = {}, marcados = [];
              try { mem = VIBE.ponte.lerMemoria() || {}; } catch (eMem) {}
              marcados = mem.eventos_marcados instanceof Array ? mem.eventos_marcados.slice() : [];
              if (marcados.indexOf(escolha.acervo_nome) < 0) { marcados.push(escolha.acervo_nome); }
              VIBE.ponte.salvarMemoria({eventos_marcados:marcados, assunto_pendente:{
                estado:"revisar", assunto_uuid:r.assunto_uuid, nome:pedido.nome, tipo:"parecido",
                manifesto:acervoPath, acervo:escolha.acervo_nome}});
            }
          }, function (e) { resultado.erros.push("Assunto não terminou: " + String((e && e.message) || e)); });
      });
    }
    return corrente.then(function () { return resultado; });
  }
  function _dsResumoEtapas(etapas) {
    var extras = "";
    if (etapas.fala !== null) { extras += " Fala: " + etapas.fala + " take(s)."; }
    if (etapas.assunto) { extras += " " + etapas.assunto.mensagem + (etapas.assunto.candidatos ? " Revise os candidatos na Takes." : ""); }
    if (etapas.erros.length) { extras += " " + etapas.erros.join(" "); }
    return extras;
  }
  // O acervo nasce registrado SEM virar o ativo; para ele aparecer na Takes
  // ele entra nos lotes marcados pela MESMA porta do clique na caixinha da
  // Takes (takes.js::definirEventosMarcados): a seleção de fontes do projeto
  // e o snapshot da aba. A escolha que já existia continua; o novo só soma.
  function _dsAvisarAcervoNovo(nome) {
    if (!nome || !VIBE.ponte.lerMemoria) { return; }
    try {
      var mem = VIBE.ponte.lerMemoria() || {};
      var pasta = VIBE.ponte.pastaTrabalho ? (VIBE.ponte.pastaTrabalho() || "") : "";
      var snap = ((est.dados() || {}).nav || {}).takes || null;
      var sel = VIBE.ponte.eventosSelecionados ? (VIBE.ponte.eventosSelecionados(mem, pasta) || {}) : {};
      var marcados, porNome = {}, fontes = [];
      if (snap && snap.eventos instanceof Array) { marcados = snap.eventos.slice(); }
      else if (mem.eventos_marcados instanceof Array &&
          (mem.eventos_marcados.length || mem.eventos_marcados_confirmados === true)) {
        marcados = mem.eventos_marcados.slice();
      } else {
        // 1ª escolha: a Takes mostrava o ativo por padrão — ele continua junto
        marcados = sel.ativo && sel.ativo.nome ? [sel.ativo.nome] : [];
      }
      if (marcados.indexOf(nome) < 0) { marcados.push(nome); }
      (sel.todos || []).forEach(function (d) { porNome[d.nome] = d; });
      marcados.forEach(function (n) { if (porNome[n]) { fontes.push(porNome[n]); } });
      if (VIBE.projectStore && VIBE.projectStore.salvarSelecaoFontes && fontes.length) {
        VIBE.projectStore.salvarSelecaoFontes(fontes);
      } else if (VIBE.ponte.salvarMemoria) {
        VIBE.ponte.salvarMemoria({ eventos_marcados: marcados, eventos_marcados_confirmados: true });
      }
      var novo = JSON.parse(JSON.stringify(snap || {}));
      novo.eventos = marcados; novo.eventosConfirmados = true;
      if (est.substituirNavTakes) { est.substituirNavTakes(novo); }
      else { est.patch({ nav: { takes: novo } }); }
    } catch (eMarcar) {}
  }
  VIBE.avisarAcervoNovoDecupSel = _dsAvisarAcervoNovo;
  VIBE.acoes.decuparsel = {
    id: "decuparsel", nome: "Decupar só a seleção", familia: "lar", icone: "decupar", cancelavel: true,
    // Pedido do dono (24/09): sempre pergunta o NOME e cria o acervo; o
    // progresso mora na fila do rodapé (a mesma da Produzir), nunca numa
    // faixa própria no topo — usaFila desliga a faixa do dock.
    usaFila: true,
    padrao: {}, campos: [],
    obs: "pede o nome, cria o acervo e acompanha na fila do rodapé",
    rodar: function (aj, prog) {
      aj = aj || {};
      var plano = [], resumo = {ouro:0, variacao:0, duvida:0, lixo:0}, prep = null;
      var pasta = VIBE.ponte.pastaTrabalho();
      var capturar = function () {
        return isCEP
          ? VIBE.ponte.evalJsx("livreDecupSelPreparar", []).then(_dsParseOkJson)
          : Promise.resolve({ fps: 30, sequenceName: "Sequência", clips: [
              { orig: "F:/b/C0001.MP4", proxy: "F:/b/Proxies/C0001_Proxy.mov", srcIn: 0, srcOut: 20, t0: 10, t1: 30, track: 0 },
              { orig: "F:/b/C0002.MP4", proxy: "F:/b/Proxies/C0002_Proxy.mov", srcIn: 5, srcOut: 15, t0: 30, t1: 40, track: 0 }] });
      };
      var p0 = null;
      return comErroLeigo(Promise.resolve().then(function () {
        if (isCEP && !pasta) { throw new Error("Salve o projeto primeiro (Ctrl+S) — a análise mora na pasta dele."); }
        // «Refazer só Fala/Assunto» chamado por dentro: não depende da seleção
        if (aj.etapa_somente) { return aj; }
        return capturar().then(function (p) {
          p0 = p;
          if (!p || !p.clips || !p.clips.length) {
            throw new Error("Selecione na timeline os clipes de vídeo que quer decupar.");
          }
          var memoriaProjeto = {}, pastaProjeto = "";
          try {
            if (VIBE.ponte.lerMemoria) { memoriaProjeto = VIBE.ponte.lerMemoria() || {}; }
            if (VIBE.ponte.pastaTrabalho) { pastaProjeto = VIBE.ponte.pastaTrabalho() || ""; }
          } catch (eMemoria) {}
          var separados = separarClipesImagem(p.clips, fontesFalaDoProjeto(memoriaProjeto, pastaProjeto));
          if (separados.fala.length) {
            throw new Error("A seleção tem Fala. Para a fala, use «Decupar fala» aqui na Livre; para o Movimento, selecione só os clipes de imagem.");
          }
          var pedido = {}, k;
          for (k in aj) { if (aj.hasOwnProperty(k)) { pedido[k] = aj[k]; } }
          pedido.nome_sugerido = _dsNomeSugerido(p);
          return VIBE.pedirAcervoDecupSel(pedido);
        });
      }).then(function (escolha) {
        var nome = String(escolha.acervo_nome || "").replace(/^\s+|\s+$/g, "");
        var stamp = String(Date.now());
        if (escolha.etapa_somente) {
          return _lvNaFila({ id: "livre-selecao-etapa-" + stamp, prog: prog,
            tipo: escolha.etapa_somente === "fala" ? "transcricao" : "movimento",
            rotulo: "refazendo " + (escolha.etapa_somente === "fala" ? "a fala" : "o assunto") + " · " + nome,
            etapa: "preparando" }, function (t) {
            var acervoExistente = _dsCaminhoAcervo(pasta, nome);
            if (!acervoExistente) { throw new Error("Não encontrei esse acervo. Faça o Movimento primeiro."); }
            return _dsRodarEtapasOpcionais(escolha, acervoExistente, pasta, t.prog)
              .then(function (etapas) { return "Acervo “" + nome + "” atualizado." + _dsResumoEtapas(etapas); });
          });
        }
        var setup = est.dados().setup || {};
        var previa = _dsManifest(p0, setup);
        return _lvNaFila({ id: "livre-selecao-" + stamp, prog: prog, tipo: "movimento",
          rotulo: "decupando a seleção · " + nome, etapa: "preparando a seleção",
          progresso: { feito: 0, total: previa.clipes.length }, itens: _dsItensFila(previa) }, function (t) {
          return _dsProxiesSelecao(p0, function (k, n, txt) { t.prog(k, n, txt || "preparando proxies da seleção"); })
            .then(function (p) {
              prep = p;
              if (!p.clips || !p.clips.length) { throw new Error("selecione 1+ clipes de vídeo na timeline"); }
              // Manifesto só com as fontes e janelas exatas da seleção.
              var manifest = _dsManifest(p, setup);
              var manifestPath = VIBE.ponte.gravarTmp("livre_decupsel_manifest.json", JSON.stringify(manifest));
              // TAKE apenas acumula o plano e o progresso. Nunca chama JSX nem helper.
              function aoTake(tk) {
                if (!tk || !(tk.fonteId || tk.src)) { return; }
                tk.fonteId = tk.fonteId || tk.src;
                _dsPlanoAdicionarTake(plano, tk, prep.clips.map(function (c) {
                  var fonte = null, i;
                  for (i = 0; i < manifest.clipes.length; i++) {
                    if (manifest.clipes[i].original === c.orig) { fonte = manifest.clipes[i].fonteId; break; }
                  }
                  return {fonteId:fonte, projectItemId:String(c.fingerprint && c.fingerprint.id || ""), orig:c.orig, srcIn:c.srcIn, srcOut:c.srcOut, t0:c.t0, t1:c.t1,
                    track:c.track, fingerprint:c.fingerprint};
                }));
                resumo[tk.pilha || "duvida"] = (resumo[tk.pilha || "duvida"] || 0) + 1;
              }
              var mock = { passos: ["analisando fontes", "pontuando candidatos", "montando entrega"],
                msTotal: 2500, xml: (pasta || "") + "/LIVRE_SELECAO.xml",
                linhas: [
                  { tag: "FONTE", dado: { id: "C0001", estado: "ritmo_ok", dt_ms: 900 } },
                  { tag: "TAKE", dado: { src: "C0001", "in": 2, out: 7, pilha: "ouro", score: 0.9 } },
                  { tag: "TAKE", dado: { src: "C0001", "in": 9, out: 12, pilha: "lixo", motivo: "tremido" } },
                  { tag: "FONTE", dado: { id: "C0002", estado: "ritmo_ok", dt_ms: 700 } },
                  { tag: "TAKE", dado: { src: "C0002", "in": 6, out: 10, pilha: "variacao", score: 0.6 } }
                ],
                resumo: { ouro: { takes: 1, min: 0.1 }, variacao: { takes: 1, min: 0.1 },
                          duvida: { takes: 0, min: 0 }, lixo: { takes: 1, min: 0.05 } } };
              var argsAj = {acervo_nome:nome, acervo_modo:escolha.acervo_modo};
              return VIBE.ponte.rodarPython(cfg.BRAIN + "/decupar_pipeline.py",
                _dsArgsPipeline(manifestPath, pasta, argsAj),
                t.prog, { mock: mock, aoLinha: { TAKE: aoTake, FONTE: t.item } })
                .then(function (ex) {
                  if (!isCEP && !plano.length) {
                    var clipsDev = prep.clips.map(function (c) {
                      return {fonteId:baseName(c.orig), orig:c.orig, srcIn:c.srcIn, srcOut:c.srcOut,
                        t0:c.t0, t1:c.t1, track:c.track, projectItemId:String(c.fingerprint && c.fingerprint.id || ""), fingerprint:c.fingerprint};
                    });
                    mock.linhas.forEach(function (linha) {
                      if (linha && linha.tag === "TAKE") { _dsPlanoAdicionarTake(plano, linha.dado, clipsDev); }
                    });
                  }
                  return _dsRodarEtapasOpcionais(escolha, manifestPath, pasta, t.prog)
                    .then(function (etapas) { return {xml:ex && ex.xml, escolha:escolha, etapas:etapas}; });
                });
            }).then(function (fim) {
              var extras = _dsResumoEtapas(fim.etapas);
              _dsAvisarAcervoNovo(nome);
              if (fim.escolha.modo !== "no_lugar") {
                return "Acervo “" + nome + "” criado com " + plano.length + " pedaço(s); timeline não alterada. Veja em Takes." + extras;
              }
              if (!isCEP && !plano.length) { throw new Error("Acervo “" + nome + "” criado, mas não produziu nenhum pedaço válido para decupar no lugar."); }
              // a aplicação no Premiere é um evalJsx: não dá pra parar no meio
              t.semCancelar();
              t.prog(0, 1, "aplicando na timeline");
              return VIBE.decupSelCEP.commit(prep, plano)
                .then(function (r) {
                  t.prog(1, 1, "aplicando na timeline");
                  return "Acervo “" + nome + "” criado e " + r.aplicados + " pedaço(s) decupados no lugar" +
                    (r.parcial ? " (" + r.mensagem + ")" : "") + "; " + atalhoDesfazer() + " desfaz a timeline." + extras;
                }, function (e) {
                  if (e && (e.timelineAlterada || e.estadoIncerto)) { throw new Error("Acervo criado." + extras + " Confira a timeline antes de repetir: " + String(e.message || e)); }
                  throw new Error("Acervo criado; timeline não alterada." + extras + " Motivo: " + String((e && e.message) || e));
                });
            });
        });
      }));
    }
  };

  // ------------------------------------------------ SPEED RAMP (video-only, sem nest)
  var RAMP_PRESETS = {
    suave: { pico_pct: 400, plato_f: 2, rampa_f: 9 },
    assinatura: { pico_pct: 1200, plato_f: 3, rampa_f: 7 },
    agressivo: { pico_pct: 2000, plato_f: 4, rampa_f: 5 }
  };
  function _rampOkJson(resp) {
    return JSON.parse(VIBE.ponte.parseOk(resp) || "{}");
  }
  function _rampAjustes(aj) {
    var preset = RAMP_PRESETS[aj.preset] || RAMP_PRESETS.assinatura;
    var pico = Number(aj.pico_pct), plato = Math.round(Number(aj.plato_f));
    var rampa = Math.round(Number(aj.rampa_f));
    return {
      preset: aj.preset || "assinatura",
      pico_pct: isFinite(pico) ? Math.max(110, Math.min(5000, pico)) : preset.pico_pct,
      plato_f: isFinite(plato) ? Math.max(1, Math.min(30, plato)) : preset.plato_f,
      rampa_f: isFinite(rampa) ? Math.max(1, Math.min(60, rampa)) : preset.rampa_f,
      ponta: /^(entrada|saida|ambas)$/.test(aj.ponta) ? aj.ponta : "entrada"
    };
  }
  VIBE.rampPresets = RAMP_PRESETS;
  VIBE.rampAjustes = _rampAjustes;

  function _rampUXPPasta() {
    if (!env.os || !env.os.tmpdir || !env.join) { return ""; }
    return env.join(env.os.tmpdir(), "decupa_video_bridge_v1");
  }

  var _rampHandshakeEmCurso = null;
  function _rampAuthNonceValido(valor) { return /^[A-Za-z0-9_-]{8,128}$/.test(String(valor || "")); }
  function _rampGarantirPastaUXP() {
    var pasta = _rampUXPPasta();
    if (!pasta) { throw new Error("não consegui localizar a pasta temporária do Speed Ramp"); }
    if (!fs.existsSync(pasta)) { fs.mkdirSync(pasta, { recursive: true }); }
    if (!fs.existsSync(pasta)) { throw new Error("não consegui criar a pasta temporária do Speed Ramp"); }
    return pasta;
  }

  function _rampVerificarHelperUXP(capacidadeObrigatoria, detalhado) {
    if (!isCEP || !fs) { return Promise.reject(new Error("o painel auxiliar do Speed Ramp nao esta disponivel")); }
    if (_rampHandshakeEmCurso) {
      return _rampHandshakeEmCurso.then(function () {
        return _rampVerificarHelperUXP(capacidadeObrigatoria, detalhado);
      });
    }
    var pasta, heartbeat, prova, nonce;
    try {
      pasta = _rampGarantirPastaUXP();
      heartbeat = env.join(pasta, "speed_ramp_helper_heartbeat.json");
      prova = env.join(pasta, "speed_ramp_helper_probe.json");
      nonce = "h" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 0x1000000).toString(36);
      fs.writeFileSync(prova, JSON.stringify({ schema: 1, nonce: nonce, ts: Date.now(),
        capability: capacidadeObrigatoria || "" }), "utf8");
    } catch (e) {
      return Promise.reject(new Error("não consegui preparar a ponte do Speed Ramp: " + String(e.message || e)));
    }

    _rampHandshakeEmCurso = new Promise(function (resolve, reject) {
      var inicio = Date.now();
      function terminar(erro, valor) {
        try { if (prova && fs.existsSync(prova)) { fs.unlinkSync(prova); } } catch (eDel) {}
        if (!erro) { try { if (heartbeat && fs.existsSync(heartbeat)) { fs.unlinkSync(heartbeat); } } catch (eHb) {} }
        if (erro) { reject(erro); } else { resolve(valor); }
      }
      function conferir() {
        try {
          if (fs.existsSync(heartbeat)) {
            var dado = JSON.parse(fs.readFileSync(heartbeat, "utf8") || "{}");
            var idade = Date.now() - Number(dado.ts || 0);
            if (Number(dado.schema) === 1 && String(dado.helperVersion || "") &&
                dado.pronto === true && String(dado.nonce || "") === nonce &&
                idade >= 0 && idade <= 3000) {
              if (capacidadeObrigatoria) {
                var capacidades = dado.capabilities, achou = false;
                if (capacidades && typeof capacidades.length === "number") {
                  for (var ci = 0; ci < capacidades.length; ci++) {
                    if (String(capacidades[ci]) === String(capacidadeObrigatoria)) {
                      achou = true; break;
                    }
                  }
                }
                if (!achou && capacidades &&
                    Number(capacidades[capacidadeObrigatoria]) === 1) { achou = true; }
                if (!achou) {
                  terminar(new Error("o DECUPA.VIDEO Helper instalado precisa ser atualizado para usar Transições"));
                  return;
                }
              }
              var retorno = nonce;
              if (detalhado) {
                var activeSequenceGuid = String(dado.activeSequenceGuid || "");
                if (!activeSequenceGuid) {
                  terminar(new Error("o DECUPA.VIDEO Helper não confirmou a sequência ativa; nada foi alterado"));
                  return;
                }
                retorno = {authNonce:nonce, activeSequenceGuid:activeSequenceGuid,
                  activeSequenceName:String(dado.activeSequenceName || "")};
              }
              terminar(null, retorno); return;
            }
          }
        } catch (eLer) {}
        if (Date.now() - inicio >= 3000) {
          terminar(new Error("abra Janela > Plugins UXP > DECUPA.VIDEO Helper e tente de novo"));
          return;
        }
        setTimeout(conferir, 100);
      }
      conferir();
    });
    _rampHandshakeEmCurso = _rampHandshakeEmCurso.then(function (valor) {
      _rampHandshakeEmCurso = null; return valor;
    }, function (erro) {
      _rampHandshakeEmCurso = null; throw erro;
    });
    return _rampHandshakeEmCurso;
  }
  VIBE.rampHelperSaudavel = _rampVerificarHelperUXP;

  function _rampApagarArquivos(paths) {
    if (!fs) { return; }
    (paths || []).forEach(function (path) {
      try { if (path && fs.existsSync(path)) { fs.unlinkSync(path); } } catch (e) {}
    });
  }

  function _rampLimparPasta(pasta, filtro, preservar) {
    if (!fs || !pasta) { return; }
    var nomes = [];
    try { nomes = fs.readdirSync(pasta); } catch (e) { return; }
    nomes.forEach(function (nome) {
      if (filtro.test(String(nome)) && !(preservar && preservar(String(nome)))) {
        _rampApagarArquivos([env.join(pasta, nome)]);
      }
    });
  }

  function _rampLimparResiduosDisco(pastaTrabalho) {
    _rampLimparPasta(pastaTrabalho, /^vibe_ramp_(?:export|job|\d+)_.*\.(?:xml|json)$/i);
    _rampLimparPasta(_rampUXPPasta(), /^(?:speed_ramp_clone_(?:source|job)_[A-Za-z0-9_-]+\.(?:xml|json)|speed_ramp_clone\.trigger|resultado_speed_ramp_clone_[A-Za-z0-9_-]+\.json)$/i,
      function (nome) {
        var ids = Object.keys(_rampJobsAtivos || {});
        if (nome === "speed_ramp_clone.trigger") { return ids.length > 0; }
        return ids.some(function (id) { return nome.indexOf("_" + id + ".") >= 0; });
      });
    _rampLimparPasta(_rampUXPPasta(), /^(?:(?:speed_ramp_test|manual_ramp|ramp_suave_por_pontos)\.xml|resultado_speed_ramp(?:_import)?\.txt(?:\.before-.*)?)$/i);
  }

  function _rampEsperarResultadoUXP(resultadoPath, requestId, authNonce, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var inicio = Date.now(), timer = setInterval(function () {
        try {
          if (fs.existsSync(resultadoPath)) {
            var texto = fs.readFileSync(resultadoPath, "utf8");
            clearInterval(timer);
            try { fs.unlinkSync(resultadoPath); } catch (eDel) {}
            var resposta = JSON.parse(texto);
            if (String(resposta.requestId || "") !== String(requestId)) {
              reject(new Error("o painel auxiliar respondeu a outro pedido"));
            } else if (String(resposta.authNonce || "") !== String(authNonce || "")) {
              reject(new Error("o resultado do painel auxiliar não passou pela autenticação deste pedido"));
            } else if (resposta.ok && String(resposta.texto || "").indexOf("VEREDITO: PASSOU") >= 0) {
              resolve(String(resposta.texto || ""));
            } else {
              var log = String(resposta.texto || "");
              var erro = (log.match(/^ERRO:\s*(.+)$/m) || [])[1] || "o painel auxiliar não conseguiu aplicar a aceleração";
              reject(new Error(erro));
            }
          } else if (Date.now() - inicio > timeoutMs) {
            clearInterval(timer);
            reject(new Error("o painel auxiliar do DECUPA.VIDEO não respondeu; abra esse painel e tente de novo"));
          }
        } catch (e) {
          clearInterval(timer); reject(e);
        }
      }, 250);
    });
  }

  var _rampRequestSeq = 0;
  var _rampFilaUXP = Promise.resolve();
  var _rampJobsAtivos = {};

  function _rampNovoRequestId() {
    _rampRequestSeq = (_rampRequestSeq + 1) % 1000000;
    return "r" + Date.now().toString(36) + "_" + _rampRequestSeq.toString(36) + "_" +
      Math.floor(Math.random() * 0x1000000).toString(36);
  }

  function _rampClonarComUXP(item, originalSeqId, opcoes) {
    if (!isCEP || !fs) { return Promise.reject(new Error("o clone UXP so existe dentro do Premiere")); }
    var pasta = _rampUXPPasta();
    if (!pasta) { return Promise.reject(new Error("não consegui localizar os arquivos do painel auxiliar")); }
    try { if (!fs.existsSync(pasta)) { fs.mkdirSync(pasta, { recursive: true }); } } catch (eMk) {}
    var requestId = _rampNovoRequestId();
    _rampJobsAtivos[requestId] = true;
    var fontePath = env.join(pasta, "speed_ramp_clone_source_" + requestId + ".xml");
    var jobUXPPath = env.join(pasta, "speed_ramp_clone_job_" + requestId + ".json");
    var triggerPath = env.join(pasta, "speed_ramp_clone.trigger");
    var resultadoPath = env.join(pasta, "resultado_speed_ramp_clone_" + requestId + ".json");
    var identidade = (opcoes && opcoes.target) || {};
    var expectedEnd = Number(item.expected_end != null ? item.expected_end : item.end);
    var plantEnd = Number(item.plant_end != null ? item.plant_end : item.end);
    try {
      if (!isFinite(expectedEnd) || !isFinite(plantEnd) || expectedEnd <= Number(item.start)) {
        throw new Error("intervalo temporal invalido");
      }
      fs.copyFileSync(item.xml, fontePath);
      if (fs.existsSync(triggerPath)) { fs.unlinkSync(triggerPath); }
      if (fs.existsSync(resultadoPath)) { fs.unlinkSync(resultadoPath); }
    } catch (ePrep) {
      _rampApagarArquivos([fontePath, jobUXPPath, resultadoPath]);
      delete _rampJobsAtivos[requestId];
      return Promise.reject(new Error("não consegui preparar os arquivos temporários da aceleração"));
    }
    var ponteArquivos = [fontePath, jobUXPPath, triggerPath, resultadoPath];
    var authNonce = "";
    var promessa = _rampVerificarHelperUXP().then(function (nonceProvado) {
      authNonce = nonceProvado;
      fs.writeFileSync(jobUXPPath, JSON.stringify({ schema: 1, requestId: requestId, authNonce: authNonce,
        sequenceID: String(originalSeqId), track: Number(item.track), start: Number(item.start),
        end: expectedEnd, expectedEnd: expectedEnd, plantEnd: plantEnd,
        nodeId: String(identidade.nodeId || identidade.node_id || item.nodeId || item.node_id || ""),
        path: String(identidade.path || item.path || "") }), "utf8");
      return VIBE.ponte.evalJsx("livreRampUXPSelecionar",
        [originalSeqId, String(item.track), String(item.start)]);
    })
      .then(function (resp) {
        VIBE.ponte.parseOk(resp);
        fs.writeFileSync(triggerPath, JSON.stringify({ schema: 1, requestId: requestId, authNonce: authNonce }), "utf8");
        return _rampEsperarResultadoUXP(resultadoPath, requestId, authNonce, 45000);
      })
      .then(function () {
        return VIBE.ponte.evalJsx("livreRampUXPFinalizar",
          [originalSeqId, String(item.track), String(item.start), String(expectedEnd), item.token || "",
           String((opcoes && opcoes.nameSuffix) || item.name_suffix || " [RAMP]")]);
      })
      .then(function (resp) { VIBE.ponte.parseOk(resp); return true; });
    return promessa.then(function (valor) {
      _rampApagarArquivos(ponteArquivos); delete _rampJobsAtivos[requestId]; return valor;
    }, function (erro) {
      return VIBE.ponte.evalJsx("livreRampUXPRestaurar",
        [originalSeqId, String(item.track), String(item.start)]).then(function (resp) {
          try { VIBE.ponte.parseOk(resp); } catch (eParse) {}
        }, function () {}).then(function () {
          _rampApagarArquivos(ponteArquivos); delete _rampJobsAtivos[requestId]; throw erro;
        });
    });
  }
  VIBE.rampCloneUXP = VIBE.rampCloneUXP || {};
  VIBE.rampCloneUXP.clonar = function (item, originalSeqId, opcoes) {
    var executar = function () { return _rampClonarComUXP(item, originalSeqId, opcoes); };
    var atual = _rampFilaUXP.then(executar, executar);
    _rampFilaUXP = atual.then(function () {}, function () {});
    return atual;
  };

  function _rampPopup(host, api) {
    var aj = _rampAjustes(api.ajustes || {}), inputs = {};
    function linha(label) {
      var row = h("div", "dk-aj");
      row.appendChild(h("span", null, label));
      host.appendChild(row);
      return row;
    }
    function chips(row, opcoes, atual, aoMudar) {
      var wrap = h("div", "dk-chips");
      opcoes.forEach(function (o) {
        var b = h("button", "dk-chip" + (String(atual) === String(o.v) ? " on" : ""), o.t);
        b.addEventListener("click", function () {
          Array.prototype.forEach.call(wrap.querySelectorAll(".dk-chip"), function (x) { x.classList.remove("on"); });
          b.classList.add("on");
          atual = o.v;
          aoMudar(o.v);
        });
        wrap.appendChild(b);
      });
      row.appendChild(wrap);
    }
    var presetRow = linha("Preset");
    chips(presetRow, [{v:"suave",t:"Suave"},{v:"assinatura",t:"Assinatura"},{v:"agressivo",t:"Agressivo"}], aj.preset,
      function (v) {
        aj.preset = v;
        var p = RAMP_PRESETS[v];
        aj.pico_pct = p.pico_pct; aj.plato_f = p.plato_f; aj.rampa_f = p.rampa_f;
        inputs.pico.value = p.pico_pct; inputs.plato.value = p.plato_f; inputs.rampa.value = p.rampa_f;
      });
    function numero(label, key, alias, min, max, suffix) {
      var row = linha(label), inp = document.createElement("input");
      inp.type = "number"; inp.min = min; inp.max = max; inp.step = 1; inp.value = aj[key];
      inp.style.maxWidth = "82px";
      row.appendChild(inp); row.appendChild(h("span", null, suffix)); inputs[alias] = inp;
    }
    numero("Pico", "pico_pct", "pico", 110, 5000, "%");
    numero("Platô", "plato_f", "plato", 1, 30, "frames");
    numero("Transição", "rampa_f", "rampa", 1, 60, "frames");
    var pre = h("div", "dk-prevoo", "lendo a seleção…");
    host.appendChild(pre);
    if (!isCEP) { pre.textContent = "vai aplicar em 2 clipes de vídeo · sem áudio"; }
    else {
      VIBE.ponte.evalJsx("editarDumpTimeline", []).then(function (r) {
        var d = VIBE.ponte.jsonDe(r);
        var n = (d.video || []).filter(function (c) { return c.selecionado && !c.desabilitado; }).length;
        pre.textContent = n ? ("vai aplicar em " + n + " clipe" + (n > 1 ? "s" : "") + " de vídeo · sem áudio")
                            : "selecione 1+ clipes de vídeo na timeline";
      }, function () { pre.textContent = "não consegui ler a seleção"; });
    }
    var pe = h("div", "dk-pe dk-pe-duplo");
    function aplicar(ponta) {
      aj.pico_pct = Number(inputs.pico.value);
      aj.plato_f = Number(inputs.plato.value);
      aj.rampa_f = Number(inputs.rampa.value);
      aj = _rampAjustes(aj);
      api.salvar(aj);
      var exec = {};
      Object.keys(aj).forEach(function (k) { exec[k] = aj[k]; });
      exec.ponta = ponta;
      api.rodar(exec);
    }
    var aplicarIn = h("button", "dk-salvar", "IN · entrada");
    var aplicarOut = h("button", "dk-salvar", "OUT · saída");
    aplicarIn.addEventListener("click", function () { aplicar("entrada"); });
    aplicarOut.addEventListener("click", function () { aplicar("saida"); });
    pe.appendChild(aplicarIn);
    pe.appendChild(aplicarOut);
    pe.appendChild(h("div", "dk-obs", "linear · só vídeo · fica salvo por projeto"));
    host.appendChild(pe);
  }

  VIBE.acoes.speedramp = {
    id: "speedramp", nome: "Speed ramp", familia: "lar", icone: "speedramp",
    padrao: { preset: "assinatura", pico_pct: 1200, plato_f: 3, rampa_f: 7, ponta: "entrada" },
    atalhos: [
      { id: "entrada", rotulo: "IN", detalhe: "entrada", titulo: "Aplicar aceleração no início do clipe",
        patch: { ponta: "entrada" } },
      { id: "saida", rotulo: "OUT", detalhe: "saída", titulo: "Aplicar aceleração no fim do clipe",
        patch: { ponta: "saida" } }
    ],
    badge: {
      k: "preset",
      ciclo: ["suave", "assinatura", "agressivo"],
      rotulos: { suave: "Suave", assinatura: "Assin.", agressivo: "Agress." },
      patches: {
        suave: { pico_pct: 400, plato_f: 2, rampa_f: 9 },
        assinatura: { pico_pct: 1200, plato_f: 3, rampa_f: 7 },
        agressivo: { pico_pct: 2000, plato_f: 4, rampa_f: 5 }
      },
      titulo: "ajuste da aceleração — clique alterna Suave → Assinatura → Agressivo"
    },
    popup: _rampPopup,
    obs: "aceleração gradual no vídeo selecionado; não cria sequência aninhada nem traz áudio",
    rodar: function (aj, prog) {
      aj = _rampAjustes(aj || {});
      if (!isCEP) {
        return Promise.resolve("2 clipes com aceleração na " + aj.ponta + " · " + aj.pico_pct + "% · só vídeo");
      }
      var temporarios = [];
      var tarefa = _rampVerificarHelperUXP().then(function () {
        var stamp = Date.now() + "_" + seed();
        var exportPath = VIBE.ponte.gravarTmp("vibe_ramp_export_" + stamp + ".xml", "");
        _rampLimparResiduosDisco(env.dirname(exportPath));
        temporarios.push(exportPath);
        try { if (fs && fs.existsSync(exportPath)) { fs.unlinkSync(exportPath); } } catch (eTmp) {}
        return VIBE.ponte.evalJsx("livreRampPreparar", [String(exportPath).replace(/\\/g, "/")])
          .then(_rampOkJson).then(function (prep) {
            (prep.clips || []).forEach(function (c, i) {
              c.temp_name = "VIBE_RAMP_TMP_" + stamp + "_" + (i + 1);
            });
            var job = { export_xml: exportPath, output_dir: env.dirname(exportPath), fps: prep.fps,
                        targets: prep.clips || [], settings: aj };
            var jobPath = VIBE.ponte.gravarTmp("vibe_ramp_job_" + stamp + ".json", JSON.stringify(job));
            temporarios.push(jobPath);
            return VIBE.ponte.rodarPython(cfg.BRAIN + "/editar/speed_ramp_xml.py", [jobPath], prog,
              { mock: { msTotal: 400, resumo: { generated: [], skipped: [] },
                        passos: ["lendo o clipe…", "criando a aceleração…"] } })
              .then(function (ex) {
                var result = ex.resumo || { generated: [], skipped: [] };
                (result.generated || []).forEach(function (item) { temporarios.push(item.xml); });
                return { prep: prep, result: result };
              });
          });
      }).then(function (pack) {
        var gerados = pack.result.generated || [], pulados = (pack.result.skipped || []).slice();
        if (!gerados.length) {
          throw new Error(pulados.length ? pulados[0].reason : "nenhum clipe pôde receber a aceleração");
        }
        var fila = Promise.resolve(), aplicados = 0;
        gerados.forEach(function (item) {
          fila = fila.then(function () {
            return VIBE.rampCloneUXP.clonar(item, pack.prep.sequenceID).then(function () {
              aplicados++;
            }, function (e) {
              pulados.push({ name: item.name, reason: String((e && e.message) || e) });
            });
          });
        });
        return fila.then(function () {
          if (!aplicados) { throw new Error(pulados.length ? pulados[0].reason : "a aceleração não foi aplicada"); }
          var txt = aplicados + " clipe" + (aplicados > 1 ? "s" : "") + " com aceleração na " + aj.ponta +
            " · " + aj.pico_pct + "% · só vídeo";
          var limitados = gerados.filter(function (g) { return g.capped; });
          if (limitados.length) {
            txt += " · limitei " + limitados.length + " a " + Math.round(limitados[0].actual_peak_pct) + "% porque a mídia terminou";
          }
          if (pulados.length) { txt += " · pulei " + pulados.length + ": " + pulados[0].reason; }
          return txt;
        });
      });
      tarefa = tarefa.then(function (valor) {
        _rampApagarArquivos(temporarios); return valor;
      }, function (erro) {
        _rampApagarArquivos(temporarios); throw erro;
      });
      return comErroLeigo(tarefa);
    }
  };

  // ------------------------------------------------ EFEITOS NATIVOS
  // Um contrato só para as quatro famílias: o JSX resolve cada alvo por
  // track+start e cria os keyframes sem mexer no áudio nem no tamanho do corte.
  function _fxAlvo(c) {
    return {
      track: Number(c.track) || 0,
      clipIndex: c.clipIndex == null ? null : Number(c.clipIndex),
      start: Number(c.start) || 0,
      end: Number(c.end) || 0,
      nodeId: String(c.nodeId || ""),
      nome: String(c.nome || c.name || "clipe"),
      path: String(c.path || "")
    };
  }

  function _fxResposta(r, esperado) {
    var payload = VIBE.ponte.parseOk(r).trim(), obj = null, n = esperado, pulados = 0;
    var avisos = [], parcial = false, motivo = "", incompletos = 0, residuos = 0;
    // achado ao vivo (Flicker, fila de correções R5-R8 item 5): nem toda
    // aplicação fica undoável — undoavel=false quando o JSX só reaproveitou
    // um componente que já existia (nunca ADICIONOU nada, ver _fxOutUndoavel
    // em efeitos.jsx). default true preserva resposta antiga sem o campo.
    var undoavel = true, resultados = [], undo = null;
    if (payload.charAt(0) === "{") {
      try { obj = JSON.parse(payload); } catch (e) { obj = null; }
    }
    if (obj) {
      if (obj.aplicados != null) { n = Number(obj.aplicados) || 0; }
      else if (obj.applied != null) { n = Number(obj.applied) || 0; }
      pulados = Number(obj.pulados != null ? obj.pulados : obj.skipped) || 0;
      avisos = obj.avisos instanceof Array ? obj.avisos.map(function (a) { return String(a); }) : [];
      parcial = obj.parcial === true || (n > 0 && pulados > 0);
      motivo = String(obj.motivo || obj.erro || "");
      incompletos = Number(obj.incompletos) || 0;
      residuos = Number(obj.residuos != null ? obj.residuos : obj.residuosTimeline) || 0;
      undoavel = obj.undoavel !== false;
      resultados = obj.resultados instanceof Array ? obj.resultados : [];
      undo = obj.undo || null;
    } else if (/^\d+$/.test(payload)) {
      n = Number(payload);
    } else {
      throw new Error("o Premiere devolveu uma resposta incompleta — o efeito não foi confirmado");
    }
    if (!n) {
      throw new Error(motivo || avisos[0] ||
        "o efeito não encontrou um clipe de vídeo desbloqueado");
    }
    return { aplicados: n, pulados: pulados, parcial: parcial,
      avisos: avisos, motivo: motivo, incompletos: incompletos, residuos: residuos,
      undoavel: undoavel, resultados: resultados, undo: undo };
  }

  function _fxResultadoTexto(feito) {
    var txt = "";
    if (feito.parcial || feito.pulados) {
      txt += " · parcial";
      if (feito.pulados) {
        txt += ": pulei " + feito.pulados + " clipe" + (feito.pulados > 1 ? "s" : "");
      }
    }
    if (feito.avisos && feito.avisos.length) {
      txt += " · aviso: " + feito.avisos[0];
      if (feito.avisos.length > 1) { txt += " (+" + (feito.avisos.length - 1) + ")"; }
    }
    return txt;
  }

  function _fxPrevoo(host) {
    contexto().then(function (ctx) {
      var r = resolverAlvosTimeline(ctx.dump, null, { aceitaComposto: true });
      host.textContent = r.alvos.length
        ? ("vai aplicar em " + r.alvos.length + " clipe" + (r.alvos.length > 1 ? "s" : "") +
          " " + r.gesto + " · sem áudio")
        : "selecione um clipe ou pare o playhead em cima dele";
    }, function () { host.textContent = "não consegui ler a timeline"; });
  }

  function atalhoDesfazer() {
    var envAtual = VIBE.env;
    return envAtual && typeof envAtual.atalhoDesfazer === "function" ?
      envAtual.atalhoDesfazer() : ["Ctrl", "Z"].join("+");
  }

  function textoDesfazerAjustes() {
    // Sem config, preserva a frase histórica: Ctrl+Z desfaz os ajustes aplicados.
    return atalhoDesfazer() + " desfaz os ajustes aplicados";
  }

  function _fxAcao(spec) {
    var camposBase = spec.continuo ? [
      { k: "intensidade", tipo: "num", label: "Intensidade", min: 1, max: 100, sufixo: "%" }
    ] : [
      { k: "dur_frames", tipo: "num", label: "Duração do pulso", min: 2, max: 30, sufixo: "frames" },
      { k: "intensidade", tipo: "num", label: "Intensidade", min: 1, max: 100, sufixo: "%" },
      /* O MEIO faltava. O motor sempre soube calcula-lo (_fxAnchor cai no meio quando
         ninguem escolhe nada), mas nunca existiu o botao para pedi-lo — entao so dava
         para ancorar no meio por acidente, nunca por escolha. Pedido do editor. */
      { k: "ancora", tipo: "chips", label: "Onde acontece", opcoes: [
        { v: "entrada", t: "Início" }, { v: "meio", t: "Meio" },
        { v: "saida", t: "Fim" }, { v: "playhead", t: "Playhead" }
      ] }
    ];
    var acao = {
      id: spec.id,
      nome: spec.nome,
      familia: spec.familia,
      icone: spec.icone || spec.id,
      padrao: spec.padrao,
      badge: {
        k: "preset",
        ciclo: spec.presets,
        rotulos: spec.rotulos,
        patches: spec.patches,
        titulo: spec.titulo
      },
      campos: camposBase.concat(spec.campos || []),
      prevoo: spec.prevoo || _fxPrevoo,
      rodar: function (aj) {
        return comErroLeigo(contexto().then(function (ctx) {
          // efeitos do cookbook (Flash/Glow/Bounce/Glitch/Flicker) rodam em
          // qualquer trackItem — liberados pra itens compostos (spec §F3).
          var resolucao = resolverAlvosTimeline(ctx.dump, null, { aceitaComposto: true });
          if (!resolucao.alvos.length) {
            throw new Error("selecione um clipe ou pare o playhead em cima dele");
          }
          var alvos = resolucao.alvos.map(_fxAlvo);
          var params = {};
          (spec.params || []).forEach(function (k) { params[k] = aj[k]; });
          var job = {
            schema_version: 1,
            origem: "livre",
            familia: spec.id,
            preset: String(aj.preset || spec.presets[0]),
            fps: ctx.fps,
            playhead: ctx.ph,
            dur_frames: Math.round(Number(aj.dur_frames) || spec.padrao.dur_frames || 8),
            intensidade: Math.max(1, Math.min(100, Number(aj.intensidade) || spec.padrao.intensidade)),
            ancora: String(aj.ancora || "entrada"),
            params: params,
            alvos: alvos,
            targets: alvos
          };
          if (!isCEP) {
            return alvos.length + " clipe" + (alvos.length > 1 ? "s" : "") + " com " +
              spec.nome.toLowerCase() + " " + resolucao.gesto +
              (spec.continuo ? "" : " · " + job.dur_frames + " frames") + " · simulado (dev)";
          }
          return VIBE.ponte.evalJsx("fxAplicar", [JSON.stringify(job)],
            cfg.JSX + "/efeitos.jsx", 60000).then(function (resp) {
              var feito = _fxResposta(resp, alvos.length);
              var msg = feito.aplicados + " clipe" + (feito.aplicados > 1 ? "s" : "") + " com " +
                spec.nome.toLowerCase() + " " + resolucao.gesto;
              if (!spec.continuo) { msg += " · " + job.dur_frames + " frames"; }
              if (feito.undoavel === false) {
                // achado ao vivo (Flicker, fila de correções R5-R8 item 5): esta
                // aplicação só reaproveitou um componente que já existia (não
                // ADICIONOU nada) — o Premiere não registra isso na pilha de
                // Undo dele (mesma família de seq.markers/TrackItem.move, já
                // conhecidas). Prometer "Ctrl+Z desfaz" aqui seria mentira;
                // em vez disso, oferece um desfazer PRÓPRIO (repõe o valor de
                // antes que o JSX já capturou) com botão de verdade no toast.
                var msgHonesto = msg + _fxResultadoTexto(feito) + " · não entra no " + atalhoDesfazer() + " do Premiere";
                var alvosDesfazer = [];
                for (var iD = 0; iD < feito.resultados.length; iD++) {
                  var rD = feito.resultados[iD], alvoOrig = alvos[iD];
                  if (rD && rD.desfazer && rD.desfazer.tipo === "opacidade" && alvoOrig) {
                    alvosDesfazer.push({ track: alvoOrig.track, start: alvoOrig.start,
                      end: alvoOrig.end, nodeId: alvoOrig.nodeId, valor: rD.desfazer.valor });
                  }
                }
                if (alvosDesfazer.length) {
                  ui.toast(msgHonesto, "info", { acao: { rotulo: "Desfazer", aoClicar: function () {
                    VIBE.ponte.evalJsx("fxDesfazerOpacidade", [JSON.stringify(alvosDesfazer)],
                      cfg.JSX + "/efeitos.jsx", 20000).then(function () {
                        ui.toast("Desfeito · opacidade original de volta", "ok");
                      }, function (eDesf) {
                        ui.toast("Não consegui desfazer sozinho (" +
                          (eDesf && eDesf.message ? eDesf.message : eDesf) + ")", "erro");
                      });
                  } } });
                }
                return msgHonesto;
              }
              var msgFinal = msg + _fxResultadoTexto(feito);
              if (spec.id === "flash") {
                return oferecerDesfazerAtomico(msgFinal, feito.undo,
                  "fxDesfazerAtomico", cfg.JSX + "/efeitos.jsx",
                  feito.parcial || feito.pulados ? "aviso" : "ok");
              }
              return msgFinal + " · " + atalhoDesfazer() + " desfaz";
            });
        }));
      }
    };
    Object.defineProperty(acao, "obs", {
      enumerable: true,
      get: function () {
        return typeof spec.obs === "function" ? spec.obs() :
          (spec.obs || "só vídeo · não muda a duração do clipe · " + atalhoDesfazer() + " desfaz");
      }
    });
    return acao;
  }

  VIBE.acoes.flash = _fxAcao({
    id: "flash", nome: "Flash", familia: "gld",
    presets: ["suave", "assinatura", "cromatico"],
    rotulos: { suave: "Suave", assinatura: "Assin.", cromatico: "Crom." },
    patches: {
      suave: { dur_frames: 8, intensidade: 45, cromatismo: 0, desfoque: 12 },
      assinatura: { dur_frames: 6, intensidade: 80, cromatismo: 15, desfoque: 35 },
      cromatico: { dur_frames: 7, intensidade: 70, cromatismo: 65, desfoque: 55 }
    },
    titulo: "preset do flash · clique alterna Suave → Assinatura → Cromático",
    padrao: { preset: "assinatura", dur_frames: 6, intensidade: 80, ancora: "entrada", cromatismo: 15, desfoque: 35 },
    campos: [
      { k: "cromatismo", tipo: "num", label: "Separação de cores", min: 0, max: 100, sufixo: "%" },
      { k: "desfoque", tipo: "num", label: "Rastro do flash", min: 0, max: 100, sufixo: "%" }
    ],
    params: ["cromatismo", "desfoque"],
    obs: "aplica direto no clipe tratado · não cria cópia de mídia crua · recusa aceleração, reprodução ao contrário e câmera lenta"
  });

  VIBE.acoes.glow = _fxAcao({
    id: "glow", nome: "Glow", familia: "gld", continuo: true,
    presets: ["suave", "bloom", "neon"],
    rotulos: { suave: "Suave", bloom: "Bloom", neon: "Neon" },
    patches: {
      suave: { intensidade: 35, tamanho: 25, realces: 55 },
      bloom: { intensidade: 60, tamanho: 50, realces: 45 },
      neon: { intensidade: 90, tamanho: 28, realces: 75 }
    },
    titulo: "preset do glow · clique alterna Suave → Bloom → Neon",
    padrao: { preset: "bloom", intensidade: 60, tamanho: 50, realces: 45 },
    campos: [
      { k: "tamanho", tipo: "num", label: "Tamanho do brilho", min: 1, max: 100, sufixo: "%" },
      { k: "realces", tipo: "num", label: "Só nos realces", min: 0, max: 100, sufixo: "%" }
    ],
    params: ["tamanho", "realces"],
    obs: function () { return "só vídeo · aplica no clipe inteiro · " + atalhoDesfazer() + " desfaz"; }
  });

  var exposicaoCiclo = 0;
  function _fxExposicaoPrevoo(host) {
    contexto().then(function (ctx) {
      var r = resolverAlvosTimeline(ctx.dump);
      host.textContent = r.alvos.length
        ? ("vai criar " + r.alvos.length + " camada" + (r.alvos.length > 1 ? "s" : "") +
          " Screen usando outro take da pool ativa")
        : "selecione um clipe de vídeo ou pare o playhead em cima dele";
    }, function () { host.textContent = "não consegui ler a timeline"; });
  }

  VIBE.acoes.exposicao = {
    id: "exposicao", nome: "Dupla exposição", familia: "vio", icone: "exposicao",
    padrao: { preset: "equilibrada", opacidade: 55 },
    badge: {
      k: "preset",
      ciclo: ["suave", "equilibrada", "intensa"],
      rotulos: { suave: "Suave", equilibrada: "Equil.", intensa: "Intensa" },
      patches: {
        suave: { opacidade: 35 }, equilibrada: { opacidade: 55 }, intensa: { opacidade: 75 }
      },
      titulo: "força da dupla exposição · clique alterna Suave → Equilibrada → Intensa"
    },
    campos: [
      { k: "opacidade", tipo: "num", label: "Opacidade da camada", min: 1, max: 100, sufixo: "%" }
    ],
    prevoo: _fxExposicaoPrevoo,
    obs: "camada Screen de outro take da pool ativa · nunca repete a própria mídia do alvo",
    rodar: function (aj) {
      return comErroLeigo(contexto().then(function (ctx) {
        // Dupla exposição usa subclipe video-only de OUTRA mídia — exige mídia-fonte.
        var resolucao = resolverAlvosTimeline(ctx.dump);
        if (!resolucao.alvos.length) {
          throw new Error(soCompostosNoAlvo(ctx.dump)
            ? "esse efeito precisa de um take de vídeo — não funciona em sequência aninhada/camada de ajuste"
            : "selecione um clipe de vídeo ou pare o playhead em cima dele");
        }
        var alvos = resolucao.alvos.map(_fxAlvo);
        var job = {
          schema_version: 1, origem: "livre", preset: String(aj.preset || "equilibrada"),
          opacidade: Math.max(1, Math.min(100, Number(aj.opacidade) || 55)),
          fps: ctx.fps, alvos: alvos, targets: alvos
        };
        if (!isCEP) {
          return alvos.length + " camada" + (alvos.length > 1 ? "s" : "") +
            " Screen de outro take para dupla exposição · só vídeo · simulado (dev)";
        }
        var seletor = jobBase(ctx);
        seletor.targets = alvos; seletor.alvos = alvos; seletor.ciclo = exposicaoCiclo;
        var mockDoadores = alvos.map(function (alvo, i) {
          return { alvo_index: i, orig: "F:/bruto/VIBE_OUTRO_" + (i + 1) + ".mov",
            "in": 0, out: Math.max(0.2, alvo.end - alvo.start), nome: "VIBE_OUTRO_" + (i + 1) };
        });
        return rodarLivre("exposicao", seletor, null,
          { doadores: mockDoadores, n: mockDoadores.length }).then(function (escolha) {
          if (!escolha || !escolha.n || !escolha.doadores || escolha.doadores.length !== alvos.length) {
            throw new Error("não há outro take com duração suficiente na pool ativa");
          }
          job.doadores = escolha.doadores;
          exposicaoCiclo++;
          return prepararMidias(escolha.doadores).then(function () {
            return VIBE.ponte.evalJsx("fxExposicaoDupla", [JSON.stringify(job)],
              cfg.JSX + "/efeitos.jsx", 60000);
          });
        }).then(function (resp) {
            var feito = _fxResposta(resp, alvos.length);
            if (feito.incompletos) {
              return "Falha parcial: " + feito.incompletos + " camada" +
                (feito.incompletos > 1 ? "s incompletas ficaram" : " incompleta ficou") +
                " na timeline" + (feito.avisos.length ? " · aviso: " + feito.avisos[0] : "") +
                " · revise a timeline antes de continuar";
            }
            return feito.aplicados + " camada" + (feito.aplicados > 1 ? "s" : "") +
              " Screen de outro take para dupla exposição · mesma duração · só vídeo" +
              _fxResultadoTexto(feito) + " · " + atalhoDesfazer() + " desfaz";
          });
      }));
    }
  };

  VIBE.acoes.bounce = _fxAcao({
    id: "bounce", nome: "Bounce", familia: "tea",
    presets: ["suave", "assinatura", "forte"],
    rotulos: { suave: "Suave", assinatura: "Assin.", forte: "Forte" },
    patches: {
      suave: { dur_frames: 10, intensidade: 35, repeticoes: 1 },
      assinatura: { dur_frames: 8, intensidade: 65, repeticoes: 2 },
      forte: { dur_frames: 6, intensidade: 90, repeticoes: 3 }
    },
    titulo: "preset do bounce · clique alterna Suave → Assinatura → Forte",
    padrao: { preset: "assinatura", dur_frames: 8, intensidade: 65, ancora: "entrada", repeticoes: 2 },
    campos: [{ k: "repeticoes", tipo: "num", label: "Repiques", min: 1, max: 4 }],
    params: ["repeticoes"]
  });

  VIBE.acoes.glitch = _fxAcao({
    id: "glitch", nome: "Glitch", familia: "vio",
    presets: ["pulso", "prisma", "vhs"],
    rotulos: { pulso: "Pulso", prisma: "Prisma", vhs: "VHS" },
    patches: {
      pulso: { dur_frames: 5, intensidade: 55, textura: 25 },
      prisma: { dur_frames: 7, intensidade: 70, textura: 45 },
      vhs: { dur_frames: 10, intensidade: 60, textura: 75 }
    },
    titulo: "preset do glitch · clique alterna Pulso → Prisma → VHS",
    padrao: { preset: "pulso", dur_frames: 5, intensidade: 55, ancora: "entrada", textura: 25 },
    campos: [{ k: "textura", tipo: "num", label: "Textura e ruído", min: 0, max: 100, sufixo: "%" }],
    params: ["textura"]
  });

  VIBE.acoes.flicker = _fxAcao({
    id: "flicker", nome: "Flicker", familia: "blu",
    presets: ["skip", "flip", "jitter"],
    rotulos: { skip: "Skip", flip: "Flip", jitter: "Jitter" },
    patches: {
      skip: { dur_frames: 8, intensidade: 55, passo_frames: 2 },
      flip: { dur_frames: 6, intensidade: 70, passo_frames: 1 },
      jitter: { dur_frames: 10, intensidade: 65, passo_frames: 2 }
    },
    titulo: "preset do flicker · clique alterna Skip → Flip → Jitter",
    padrao: { preset: "skip", dur_frames: 8, intensidade: 55, ancora: "entrada", passo_frames: 2 },
    campos: [{ k: "passo_frames", tipo: "num", label: "Troca a cada", min: 1, max: 6, sufixo: "frames" }],
    params: ["passo_frames"],
    // achado ao vivo (fila de correções R5-R8 item 5): Skip (preset padrão)
    // mexe direto na Opacidade nativa do clipe — o Premiere não bota isso
    // na pilha de Undo dele (Flip/Jitter adicionam componente e desfazem
    // normal). obs próprio pra não herdar a promessa genérica do _fxAcao.
    obs: function () {
      return "só vídeo · não muda a duração do clipe · Skip não entra no " + atalhoDesfazer() +
        " (Flip/Jitter entram)";
    }
  });

  // Tratamento completo em um clique. O cálculo continua no motor de áudio já
  // existente; aqui só recortamos a verdade para os dois áudios selecionados.
  VIBE.acoes.tratamentoaudio = {
    id: "tratamentoaudio", nome: "Tratar fala + música", familia: "blu", icone: "finalizar",
    cancelavel: true, padrao: {}, campos: [],
    obs: "selecione a fala e a música na timeline; o clique roda os quatro tratamentos",
    rodar: function () {
      return dumpSeguro().then(function (dump) {
        if (isCEP && !dump) { throw new Error("Abra uma sequência no Premiere primeiro."); }
        var memoria = {};
        try { memoria = VIBE.ponte.lerMemoria() || {}; } catch (eMem) { memoria = {}; }
        var preparado = prepararTratamentoAudio(dump || {}, memoria);
        if (!preparado.ok) { throw new Error(preparado.motivo); }
        if (!VIBE.fluxoAudioLivre || !VIBE.fluxoAudioLivre.rodar) {
          throw new Error("O tratamento de áudio não carregou. Reabra o painel.");
        }
        return VIBE.fluxoAudioLivre.rodar(preparado);
      });
    }
  };

  // ==================================================================
  //  ABA LIVRE reformada (2026-07-10) + pele original de volta (11/jul):
  //  pool no topo · MOSAICO 3 colunas com a pele do design system (.tile
  //  fam-* — ícone SVG na caixinha colorida, cor POR FERRAMENTA, glow) ·
  //  nome + 1 linha curta em destaque do que a ferramenta faz · legenda ·
  //  retorno leigo inline. COMPORTAMENTO INTOCADO (contrato aprovado):
  //  clique roda; ✏ pop-up; ★ dock; badge ×N. Nada troca de tela.
  // ==================================================================
  // grupos com subtítulos discretos (item 6): a ordem segue o fluxo de trabalho.
  // WP5c (26/08, decisão do dono depois de ver o wp5a ao vivo): as ex-etapas do
  // Manual NÃO ficam mais abertas («chapadas») na aba. Viraram BOTÕES — todos
  // no MESMO grupo, o «estúdio» — e cada botão abre a janela do plugin com o
  // card dentro. Por isso o campo host morreu daqui: nenhum card é montado
  // inline na Livre. O código de hospedagem continua vivo, agora a serviço do
  // pop-up (ver «FERRAMENTAS COM POP-UP» mais abaixo).
  // Só o 1o grupo abre sozinho; os demais começam recolhidos com contador e o
  // estado aberto/fechado persiste no estado central.
  var GRUPOS_TILES = [
    { id: "estudio",      nome: "Decupar · Diretor IA · Resumo",
      ids: ["decuparsel", "decuparfala", "diretoria", "resumoacervo"] },
    { id: "acabamento",   nome: "Acabamento",
      ids: ["grading", "speedramp", "flash", "glow", "exposicao", "bounce", "glitch", "flicker", "transicoes", "gen", "narracao", "tratamentoaudio"] },
    { id: "corrigir",     nome: "Corrigir e refinar",
      ids: ["correcao", "tapaburaco", "trocar", "janela", "enquadrar", "colabatida", "cobrir"] },
    { id: "montarritmo",  nome: "Montar e ritmo",
      ids: ["surpresa", "burst", "cortebatida", "minidiretor"] }
  ];

  // ---------------------------------------------------------------- faixa "sobre: …"
  // A pool do topo continua sendo a fonte única (wp5a A4). Cada card hospedado
  // ganha uma faixa dizendo, em português leigo, DE ONDE ele vai tirar os clipes —
  // senão o editor teria de adivinhar se a ferramenta olha a pool ou o rascunho.
  function simboloDaPool(pool) {
    if (pool && pool.simbolo) { return String(pool.simbolo); }
    if (pool && pool.tipo === "pilha") {
      for (var i = 0; i < PILHAS.length; i++) {
        if (PILHAS[i].pilha === pool.pilha) { return PILHAS[i].simbolo; }
      }
    }
    return "";
  }
  function textoFonte(pool, n) {
    pool = pool || {};
    var simbolo = simboloDaPool(pool);
    var txt = "sobre: " + (simbolo ? simbolo + " " : "") + String(pool.nome || "Aleatório");
    if (n !== null && n !== undefined && n !== "") {
      txt += " · " + n + (Number(n) === 1 ? " take" : " takes");
    }
    return txt;
  }
  // WP5b (B4/B5) + WP5f (F3/F10): o card «Gerar ideia» é o único que DIRIGE
  // sobre a pool, e a faixa dele conta a história inteira — a pool, o acervo de
  // onde os takes saíram e a promessa: o Diretor monta SÓ com estes (a pilha
  // vai por --pilhas, a pool do usuário/Aleatório pela foto em --refs, a
  // seleção pela timeline). Na seleção a conta é de CLIPES, não de takes.
  var NOTA_SO_ESTES = " — só estes";
  function textoFonteIdeia(D, dump) {
    var pool = poolAtiva(D), n = poolCount(D, pool, dump);
    if (pool.tipo === "selecao") {
      var texto = "sobre: seleção na timeline";
      if (n !== null && n !== undefined && n !== "") {
        texto += " · " + n + (Number(n) === 1 ? " clipe" : " clipes");
      }
      return texto + NOTA_SO_ESTES;
    }
    var base = textoFonte(pool, n);
    var acervo = acervoAtivoDaLivre(D);
    if (acervo && acervo.nome) { base += " · acervo " + acervo.nome; }
    return base + NOTA_SO_ESTES;
  }
  // O card de Resumo não corre sobre a pool: ele escolhe um ACERVO (é o próprio
  // card quem guarda a escolha). A faixa fala a língua dele.
  function textoFonteAcervo() {
    var nome = "";
    try {
      var d = (VIBE.produzirResumo && VIBE.produzirResumo.dados) ? VIBE.produzirResumo.dados() : null;
      nome = (d && d.acervo) ? String(d.acervo) : "";
    } catch (e) { nome = ""; }
    return nome ? ("sobre: acervo " + nome) : "sobre: o acervo escolhido aqui embaixo";
  }

  function copiarJson(valor) {
    try { return JSON.parse(JSON.stringify(valor == null ? {} : valor)); }
    catch (e) { return {}; }
  }
  function nomeMidia(c) {
    if (c && c.nome) { return String(c.nome); }
    var p = String((c && c.path) || "").replace(/\\/g, "/").split("/");
    return p[p.length - 1] || "clipe sem nome";
  }
  function resumoItemSelecao(c, tipo) {
    var inicio = Number(c.start) || 0, fim = Number(c.end) || inicio;
    return { tipo: tipo, faixa: (tipo === "video" ? "V" : "A") + (Number(c.track || 0) + 1),
      nome: nomeMidia(c), path: String(c.path || ""), inPoint: Number(c.inPoint) || 0,
      inicio: inicio, fim: fim, duracao: Math.max(0, fim - inicio) };
  }
  function resumirSelecao(dump) {
    dump = dump || {};
    var videos = (dump.video || []).filter(function (c) { return !!c.selecionado; });
    var audios = (dump.audio || []).filter(function (c) { return !!c.selecionado; });
    var itens = videos.map(function (c) { return resumoItemSelecao(c, "video"); })
      .concat(audios.map(function (c) { return resumoItemSelecao(c, "audio"); }));
    var partes = [];
    if (videos.length) { partes.push(videos.length + (videos.length === 1 ? " vídeo" : " vídeos")); }
    if (audios.length) { partes.push(audios.length + (audios.length === 1 ? " áudio" : " áudios")); }
    return { videos: videos.length, audios: audios.length, total: itens.length, itens: itens,
      texto: itens.length ? (partes.join(" · ") + (itens.length === 1 ? " selecionado" : " selecionados")) :
        "Nada selecionado na timeline" };
  }
  function normalizarCaminhoAudio(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }
  function prepararTratamentoAudio(dump, memoria) {
    dump = dump || {}; memoria = copiarJson(memoria || {});
    var selecionados = (dump.audio || []).filter(function (c) {
      return !!c.selecionado && !c.desabilitado && !!c.nodeId && !!c.path;
    });
    if (selecionados.length !== 2) {
      return { ok: false, motivo: "Selecione exatamente 2 áudios na timeline: a fala e a música." };
    }
    var camadas = memoria.camadas || [], musica = null, i, c, ids = {}, paths = {};
    if (VIBE.sequenceContext && VIBE.sequenceContext.camadasDaSequencia) {
      camadas = VIBE.sequenceContext.camadasDaSequencia(camadas, sequenceIDDe(dump));
    }
    for (i = 0; i < camadas.length; i++) {
      c = camadas[i] || {};
      if (c.clipeMusicaNodeId) { ids[String(c.clipeMusicaNodeId)] = true; }
      if (c.fonteAudio) { paths[normalizarCaminhoAudio(c.fonteAudio)] = true; }
    }
    for (i = 0; i < selecionados.length; i++) {
      c = selecionados[i];
      if (ids[String(c.nodeId)] || paths[normalizarCaminhoAudio(c.path)]) { musica = c; break; }
    }
    if (!musica) {
      // Mesmo desempate conservador do motor atual: a música costuma ser o clipe
      // mais longo; empate fica com a faixa mais baixa da timeline.
      musica = selecionados.slice().sort(function (a, b) {
        var da = (Number(a.end) || 0) - (Number(a.start) || 0);
        var db = (Number(b.end) || 0) - (Number(b.start) || 0);
        return db !== da ? db - da : Number(a.track || 0) - Number(b.track || 0);
      })[0];
    }
    var voz = selecionados[0] === musica ? selecionados[1] : selecionados[0];
    memoria.camadas = [{ fonteAudio: musica.path, clipeMusicaNodeId: musica.nodeId,
      clipeMusicaTrack: Number(musica.track) || 0 }];
    return { ok: true, musica: musica, voz: voz, memoria: memoria,
      dump: { seq: copiarJson(dump.seq || {}), video: [],
        audio: [copiarJson(musica), copiarJson(voz)] } };
  }
  // A leitura da recusa mudou de casa (recusa.js) para o painel inteiro poder
  // usar; a Livre continua sendo o padrão-ouro e lê pelo mesmo mecanismo.
  function resolverRecusa(mensagem) {
    return VIBE.recusa.resolver(mensagem);
  }
  function limparRecusa(tile) {
    var antiga = tile && tile.querySelector ? tile.querySelector(".lvx-recusa") : null;
    if (antiga && antiga.parentNode) { antiga.parentNode.removeChild(antiga); }
  }
  function localizarArquivoTroca(id) {
    var candidato = ultimoCandidatoMidia || trocarEscolhido();
    if (!candidato) {
      ui.toast("Escolha o take de novo para eu saber qual arquivo localizar.", "info");
      return;
    }
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "video/*,.mov,.mp4,.mxf,.avi,.m4v,.mts,.braw,.r3d";
    inp.style.display = "none";
    document.body.appendChild(inp);
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      var novo = f && f.path ? String(f.path).replace(/\\/g, "/") : "";
      try { if (inp.parentNode) { inp.parentNode.removeChild(inp); } } catch (eRemove) {}
      if (!novo) {
        VIBE.recusa.avisar("Não consegui ler o caminho do arquivo escolhido.",
          { tipo: "erro", rotulo: "Escolher outro arquivo",
            aoAgir: function () { localizarArquivoTroca(id); } });
        return;
      }
      var atualizado = copiarJson(candidato);
      atualizado.orig = novo;
      ultimoCandidatoMidia = atualizado;
      if (est && est.set) { est.set("trocarAlvo", atualizado); }
      setTimeout(function () { VIBE.dock.rodar(id); }, 0);
    });
    inp.click();
  }
  function mostrarRecusa(id, mensagem) {
    if (!document.querySelector) { return false; }
    var tile = document.querySelector('.lvx-tile[data-acao="' + id + '"]');
    if (!tile) { return false; }
    limparRecusa(tile);
    var regra = resolverRecusa(mensagem), caixa = h("div", "lvx-recusa");
    var texto = h("span", "lvx-recusa-txt"); texto.textContent = regra.texto;
    var botao = h("button", "btn-mini lvx-recusa-btn", regra.rotulo); botao.type = "button";
    botao.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation(); limparRecusa(tile);
      // Toda recusa que se resolve em OUTRA tela sai pela mesma porta do resto
      // do painel (recusa.js::ir). Duplicar a rota aqui era o que fazia a Livre
      // divergir a cada cutover — ela apontava «montar»/«preparar» muito depois
      // de essas abas terem virado etapas da linha da Produzir.
      if (VIBE.recusa.ir(regra.destino, regra)) { return; }
      if (regra.destino === "escolher-pool") {
        var pool = document.querySelector(".lv-pool-host");
        if (pool && pool.scrollIntoView) { pool.scrollIntoView({ block: "start" }); }
        return;
      }
      if (regra.destino === "localizar-arquivo") {
        localizarArquivoTroca(id);
        return;
      }
      if (regra.destino === "ajustes-ferramenta") {
        if (VIBE.dock && VIBE.dock.abrirAjustes) { VIBE.dock.abrirAjustes(id); }
        return;
      }
      setTimeout(function () { VIBE.dock.rodar(id); }, 0);
    });
    caixa.appendChild(texto); caixa.appendChild(botao); tile.appendChild(caixa);
    return true;
  }

  // ==================================================================
  //  WP5b — DIRIGIR SOBRE A POOL (o «▶ Gerar ideia» do card hospedado)
  //
  //  Por que mora na Livre e não em produzir-ideia.js: R13 — os módulos
  //  produzir-*.js não conhecem outra aba nem navegam. Quem sabe qual é a
  //  pool escolhida no topo é a Livre, então é ela quem traduz a pool em
  //  fonte do Diretor. O card só recebe um hook opcional e inerte
  //  (corpo(sit, st, {gerar: fn})); sem ele, é o botão de sempre.
  //
  //  A tradução:
  //   · pool «seleção na timeline» -> fonte = "selecao". O motor já grava o
  //     timeline.json e passa --timeline (fluxo.js:10125-10130). ANTES de
  //     dirigir, o mesmo gesto do «Decupar só a seleção»: garantir proxy
  //     para CADA clipe selecionado, gerando aqui o que falta e sem abrir
  //     Produzir (VIBE.prepararProxiesDecupSel). Cancelou/faltou -> não
  //     dirige, e a recusa aparece dentro do próprio card.
  //   · qualquer outra pool -> fonte = "memoria" + a pool como LISTA FECHADA
  //     (WP5f, F3): pilha fixa vira pilhas: [<pilha>] (--pilhas no motor);
  //     pool do usuário e Aleatório viram a FOTO dos takes deste instante
  //     (refs, que rodarDiretor grava num tmp e manda em --refs) — o motor
  //     não sorteia de novo. Os acervos NÃO são inventados aqui: rodarDiretor
  //     já monta pedido.acervos a partir de acervosDaMontagem(mem). Para pool
  //     de acervo, a cobertura de proxy é lida do MANIFESTO (originais ×
  //     proxies); faltando, recusa inline com o destino Produzir ▸ PROXY.
  //     Nunca gera proxy de acervo aqui.
  //   · os gestos do card (completar com outras pilhas, resumir, repetir)
  //     atravessam no opts e vão inteiros para a porta única.
  // ==================================================================

  // O acervo da decupagem ATIVA, pela MESMA porta que a montagem usa pra
  // achar acervos (ponte.eventosSelecionados) — nada de segundo caminho.
  function acervoAtivoDaLivre(D) {
    var res = null;
    try {
      res = VIBE.ponte.eventosSelecionados ?
        VIBE.ponte.eventosSelecionados((D && D.mem) || {}, (D && D.pasta) || "") : null;
    } catch (e) { res = null; }
    var ev = (res && res.ativo) || null;
    if (!ev) { return null; }
    var man = ev.man || null;
    var nome = String((man && man.acervo_nome) || ev.nome || "");
    if (nome === "ativo") { nome = ""; }
    return { nome: nome, man: man, manifesto: String(ev.manifesto || "") };
  }
  function _canonPath(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }
  // Cobertura de proxy do acervo: o manifesto guarda originais {id: caminho}
  // e proxies {id: caminho}. Fonte sem proxy = take que o Diretor não
  // consegue analisar. Manifesto ausente devolve zero e ninguém é barrado
  // (a última defesa continua sendo o motor).
  // wp9 (item 6): o manifesto pode MENTIR — proxy apagado/movido fora do
  // painel. A porta da ponte (paresDeProxy) confere o disco; quem sumiu
  // conta como faltando («fora do lugar») e entra na lista do gerador.
  function coberturaProxiesAcervo(man) {
    var originais = (man && man.originais) || {}, proxies = (man && man.proxies) || {};
    var total = 0, faltam = 0, foraDoLugar = 0, faltantes = [], id, i;
    var noDisco = null, temNoDisco = {};
    try {
      if (man && VIBE.ponte && typeof VIBE.ponte._paresDeProxy === "function") {
        noDisco = VIBE.ponte._paresDeProxy(man) || null;
      }
    } catch (e) { noDisco = null; }
    if (noDisco && noDisco.pares) {
      for (i = 0; i < noDisco.pares.length; i++) { temNoDisco[_canonPath(noDisco.pares[i].original)] = true; }
    }
    for (id in originais) {
      if (!Object.prototype.hasOwnProperty.call(originais, id)) { continue; }
      total++;
      var orig = String(originais[id] || "");
      if (!proxies[id]) { faltam++; faltantes.push(orig); continue; }
      if (noDisco && !temNoDisco[_canonPath(orig)]) { faltam++; foraDoLugar++; faltantes.push(orig); }
    }
    return { total: total, faltam: faltam, foraDoLugar: foraDoLugar, faltantes: faltantes };
  }
  // Passo 1 da regra do dono (26/08): antes de dizer «faltam N», pergunta ao
  // Premiere se esses originais já têm proxy ANEXADO (proxProxiesAnexados);
  // o que estiver anexado entra no manifesto e sai da conta. Fail-soft.
  function anexadosNoPremiereDe(caminhos) {
    var lista = (caminhos || []).slice();
    if (!(env && env.isCEP) || !lista.length || !VIBE.ponte || typeof VIBE.ponte.evalJsx !== "function") {
      return Promise.resolve([]);
    }
    return Promise.resolve(VIBE.ponte.evalJsx("proxProxiesAnexados", [JSON.stringify(lista)],
      VIBE.ponte.JSX + "/proxies.jsx", 60000)).then(function (raw) {
      var s = String(raw || ""), achados = [];
      if (s.indexOf("OK") !== 0) { return []; }
      try { achados = JSON.parse(s.replace(/^OK:?\s*/, "")) || []; } catch (e) { return []; }
      return Array.isArray(achados) ? achados : [];
    }, function () { return []; });
  }
  // wp9: gera SÓ os proxies que faltam num acervo, pelo mesmo motor local da
  // seleção (gerar.py --lista), acha os pares pelo resolvedor do motor
  // (--proxies-lista), anexa no projeto e registra no manifesto do acervo —
  // pra cobertura seguinte ver o que acabou de nascer.
  function confirmarGeracaoDeAcervo(n) {
    if (!ui || typeof ui.modal !== "function") { return Promise.resolve(true); }
    return new Promise(function (resolve, reject) {
      ui.modal({ titulo: "Proxies necessários para este acervo",
        corpo: n + " arquivo(s) deste acervo ainda não têm proxy. Vou gerar só esses e anexar no projeto, sem abrir Produzir.",
        ok: "Gerar e anexar aqui", cancelar: "cancelar", familia: "lar",
        aoCancelar: function () { reject(new Error("ação cancelada; nenhum arquivo foi alterado")); },
        aoOk: function () { resolve(true); } });
    });
  }
  function registrarProxiesNoManifesto(acervo, pares) {
    var man = acervo && acervo.man, caminho = acervo && acervo.manifesto;
    if (!man || !pares || !pares.length) { return false; }
    var porOrig = {}, id, i, mudou = false;
    for (id in (man.originais || {})) {
      if (Object.prototype.hasOwnProperty.call(man.originais, id)) { porOrig[_canonPath(man.originais[id])] = id; }
    }
    man.proxies = man.proxies || {};
    var novos = {};
    for (i = 0; i < pares.length; i++) {
      id = porOrig[_canonPath(pares[i].original)];
      if (id && !man.proxies[id]) {
        man.proxies[id] = String(pares[i].proxy).replace(/\\/g, "/");
        novos[id] = man.proxies[id];
        mudou = true;
      }
    }
    if (!mudou || !caminho || !fs) { return mudou; }
    // no disco: relê o arquivo (nunca grava a cópia materializada da memória)
    try {
      var fresco = lerJson(caminho);
      if (!fresco || typeof fresco !== "object") { return mudou; }
      fresco.proxies = fresco.proxies || {};
      for (id in novos) { if (Object.prototype.hasOwnProperty.call(novos, id)) { fresco.proxies[id] = novos[id]; } }
      var tmp = caminho + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(fresco, null, 2), "utf8");
      fs.renameSync(tmp, caminho);
    } catch (e) {}
    return mudou;
  }
  function relerParesDoAcervo(acervo, lista) {
    var ponte = VIBE.ponte || {}, c = ponte.corrente || null;
    if (!c || !c.proxiesCamera || !lista.length) { return Promise.resolve({ gerados: lista.length, anexados: 0 }); }
    var pasta = String(lista[0]).replace(/\\/g, "/").replace(/\/[^\/]*$/, "");
    return Promise.resolve(c.proxiesCamera(pasta, "", { chave: "acervo", originais: lista.slice(), pares: [] }))
      .then(function (r) {
        var pares = (r && r.pares) || [];
        registrarProxiesNoManifesto(acervo, pares);
        if (!pares.length || typeof ponte.anexarProxiesDePares !== "function") {
          return { gerados: lista.length, anexados: 0 };
        }
        return Promise.resolve(ponte.anexarProxiesDePares(pares)).then(function (a) {
          return { gerados: lista.length, anexados: Number((a || {}).anexados || 0) };
        }, function () { return { gerados: lista.length, anexados: 0 }; });
      });
  }
  function gerarProxiesDoAcervo(acervo, faltantes, prog) {
    var lista = (faltantes || []).slice();
    if (!lista.length) { return Promise.resolve({ gerados: 0, anexados: 0 }); }
    var ponte = VIBE.ponte || {};
    var gravar = ponte.gravarTmp, rodar = ponte.rodarPython;
    if (!gravar || !rodar) {
      return Promise.reject(new Error("o motor privado de proxy local não está disponível; nada foi alterado"));
    }
    return confirmarGeracaoDeAcervo(lista.length).then(function () {
      var arq = gravar("acervo_proxies_" + Date.now() + ".txt", lista.join("\n"));
      var limpar = function () { if (ponte.removerTmp) { try { ponte.removerTmp(arq); } catch (e) {} } };
      if (prog) { prog(0, lista.length, "proxy 0/" + lista.length); }
      return Promise.resolve(rodar(ponte.BRAIN + "/proxies/gerar.py", ["--lista", arq], function (k, n, txt) {
        if (prog) {
          prog(Number(k || 0), Number(n || lista.length),
            "proxy " + Number(k || 0) + "/" + Number(n || lista.length) + (txt ? " · " + txt : ""));
        }
      })).then(function (ex) {
        limpar();
        var res = (ex && ex.resumo) || {};
        if (res.erro || (res.falhas && res.falhas.length)) {
          throw new Error(res.erro || (res.falhas[0] && ((res.falhas[0].motivos || [])[0])) ||
            "não consegui gerar os proxies deste acervo");
        }
        return relerParesDoAcervo(acervo, lista);
      }, function (e) { limpar(); throw e; });
    });
  }
  // aviso persistente no card + toast: a ideia foi dirigida sem proxy em N
  // arquivos, por decisão do editor (nunca em silêncio)
  function avisarIdeiaSemProxy(n) {
    var frase = "⚠ ideia gerada sem proxy em " + n + (n === 1 ? " arquivo" : " arquivos") +
      ", por decisão sua — mais lento e a prévia pode pesar";
    try { ui.toast(frase.replace(/^⚠ /, ""), "aviso"); } catch (e) {}
    var card = cardHospedado("ideia");
    if (!card) { return; }
    try {
      var antiga = card.querySelector ? card.querySelector(".lvx-semproxy") : null;
      if (antiga && antiga.parentNode) { antiga.parentNode.removeChild(antiga); }
    } catch (e2) {}
    var nota = h("div", "lvx-semproxy");
    nota.textContent = frase;
    card.appendChild(nota);
  }
  // A recusa inline do card hospedado. Mesma pele da recusa dos tiles
  // (.lvx-recusa), só que ancorada em [data-etapa] em vez de [data-acao] —
  // card hospedado não é ferramenta e não tem id de ação.
  function cardHospedado(etapaId) {
    if (!document.querySelector) { return null; }
    return document.querySelector('.lvx-card-hospedado[data-etapa="' +
      String(etapaId || "") + '"]');
  }
  // `segundo` (wp9): uma 2ª saída opcional {rotulo, aoAgir} — a decisão
  // explícita fica ao lado da saída principal, nunca é a padrão.
  function mostrarRecusaCard(etapaId, mensagem, rotulo, aoAgir, segundo) {
    var card = cardHospedado(etapaId);
    if (!card) { return false; }
    limparRecusa(card);
    var caixa = h("div", "lvx-recusa");
    var txt = h("span", "lvx-recusa-txt"); txt.textContent = String(mensagem || "");
    function botaoDe(rot, agir, extra) {
      var b = h("button", "btn-mini lvx-recusa-btn" + (extra ? " " + extra : ""), String(rot || "ok"));
      b.type = "button";
      b.addEventListener("click", function (ev) {
        if (ev && ev.preventDefault) { ev.preventDefault(); }
        if (ev && ev.stopPropagation) { ev.stopPropagation(); }
        limparRecusa(card);
        if (typeof agir === "function") { agir(); }
      });
      return b;
    }
    caixa.appendChild(txt);
    caixa.appendChild(botaoDe(rotulo, aoAgir, ""));
    if (segundo && segundo.rotulo) { caixa.appendChild(botaoDe(segundo.rotulo, segundo.aoAgir, "lvx-recusa-btn2")); }
    card.appendChild(caixa);
    return true;
  }
  // O destino da recusa de proxy: a Fila. Navegar é privilégio da Livre
  // (R13 proíbe nos produzir-*.js, não aqui) e sai pela porta de sempre.
  function irProduzirProxies() {
    var nav = VIBE.nav || {};
    if (nav.irProduzir && nav.irProduzir("proxies", '[data-etapa="proxies"]')) { return true; }
    if (nav.irAba) { nav.irAba("produzir"); return true; }
    return false;
  }
  // Proxy da seleção: o MESMO prep do «Decupar só a seleção»
  // (livreDecupSelPreparar) entregue à MESMA porta (prepararProxiesDecupSel).
  function proxiesDaSelecaoParaDiretor(prog) {
    var preparar = isCEP ?
      VIBE.ponte.evalJsx("livreDecupSelPreparar", []).then(_dsParseOkJson) :
      Promise.resolve({ fps: 30, clips: [] });
    return preparar.then(function (prep) {
      var porta = (typeof VIBE.prepararProxiesDecupSel === "function") ?
        VIBE.prepararProxiesDecupSel : _dsProxiesSelecao;
      return porta(prep || {}, prog || null);
    });
  }
  // WP5f (F3): a pool vira LISTA FECHADA para o motor. Pilha fixa pelo nome;
  // pool do usuário pela foto (o mesmo contrato de refs de poolSpec); Aleatório
  // pela foto dos takes das três pilhas do manifesto ativo (sem manifesto à
  // mão — dev — as três pilhas pelo nome). Nunca «a decupagem inteira».
  var PILHAS_ALEATORIO = ["ouro", "variacao", "duvida"];
  var CAMPOS_REF = ["src", "in", "out", "orig", "inFrame", "v", "eventoId", "evento"];
  function refDe(r) {
    var o = {}, k;
    for (k = 0; k < CAMPOS_REF.length; k++) {
      if (r && r[CAMPOS_REF[k]] !== undefined) { o[CAMPOS_REF[k]] = r[CAMPOS_REF[k]]; }
    }
    return o;
  }
  function fotoDaPool(D, pool) {
    pool = pool || {};
    if (pool.tipo === "pilha") { return { pilhas: [String(pool.pilha || "ouro")] }; }
    if (pool.tipo === "usuario") {
      var spec = poolSpec(D, pool, null) || {};
      return { refs: (spec.clips || spec.takes || []).map(refDe) };
    }
    if (pool.tipo === "aleatorio") {
      var man = (D && D.movPath && existe(D.movPath)) ? lerJson(D.movPath) : null;
      if (man && Array.isArray(man.takes)) {
        var origs = man.originais || {}, refs = [];
        man.takes.forEach(function (t) {
          if (!t || PILHAS_ALEATORIO.indexOf(t.pilha || "duvida") < 0) { return; }
          if (takeEhFala(man, t, origs[t.src] || t.src)) { return; }
          refs.push({ src: t.src, "in": t["in"], orig: origs[t.src] || t.src });
        });
        if (refs.length) { return { refs: refs }; }
      }
      return { pilhas: PILHAS_ALEATORIO.slice() };
    }
    return {};
  }
  function chamarGerarIdeia(host, fonte, opts, foto) {
    var porta = VIBE.montagemUI && VIBE.montagemUI.gerarIdeia;
    if (typeof porta !== "function") {
      mostrarRecusaCard("ideia",
        "o motor do Diretor não carregou nesta sessão — feche e abra o painel.",
        "entendi", null);
      return null;
    }
    var pedido = { fonte: fonte };
    if (host) { pedido.host = host; }
    if (opts && opts.camadaId) { pedido.camadaId = opts.camadaId; }
    if (foto && foto.pilhas) { pedido.pilhas = foto.pilhas.slice(); }
    if (foto && foto.refs) { pedido.refs = foto.refs.slice(); }
    if (opts && Array.isArray(opts.completarCom) && opts.completarCom.length) {
      pedido.completarCom = opts.completarCom.slice();
    }
    if (opts && opts.resumir === true) { pedido.resumir = true; }
    if (opts && opts.repetir === true) { pedido.repetir = true; }
    if (opts && opts.semProxyAvisado === true) { pedido.semProxyAvisado = true; }   // wp9
    return porta(pedido);
  }
  function dirigirSobreAPool(opts) {
    opts = opts || {};
    var host = (opts.host && opts.host.appendChild) ? opts.host : cardHospedado("ideia");
    var card = cardHospedado("ideia");
    if (card) { limparRecusa(card); }
    return carregarDados().then(function (D) {
      var pool = poolAtiva(D);
      if (pool.tipo === "selecao") {
        return proxiesDaSelecaoParaDiretor(opts.progresso).then(function () {
          return chamarGerarIdeia(host, "selecao", opts, null);
        }, function (e) {
          // cancelar ou proxy que não ficou pronto: NÃO dirige, e o motivo
          // fica na cara do editor em vez de virar um silêncio.
          mostrarRecusaCard("ideia", erroLeigo(e) ||
            "não consegui preparar os proxies da seleção; nada foi montado.",
            "tentar de novo", function () { dirigirSobreAPool(opts); });
          return null;
        });
      }
      var acervo = acervoAtivoDaLivre(D) || {};
      var cobertura = coberturaProxiesAcervo(acervo.man);
      // regra do dono (26/08): 1) anexado no Premiere → 2) pasta ao lado (o
      // gerador adota o que já existe) → 3) pergunta. O passo 1 é assíncrono:
      // com faltantes, confere no Premiere e só então decide.
      if (cobertura.faltam > 0 && !(opts && opts.semProxyAvisado === true) && !(opts && opts._premiereConferido)) {
        return anexadosNoPremiereDe(cobertura.faltantes).then(function (anexados) {
          if (anexados.length) { registrarProxiesNoManifesto(acervo, anexados); }
          var o3 = {}, k3;
          for (k3 in opts) { if (Object.prototype.hasOwnProperty.call(opts, k3)) { o3[k3] = opts[k3]; } }
          o3._premiereConferido = true;
          return dirigirSobreAPool(o3);
        });
      }
      // wp9: faltou proxy → duas saídas, as duas explícitas: gerar SÓ os que
      // faltam aqui (o mesmo motor da seleção) ou seguir sem proxy, avisado.
      // Nunca dirige sozinho por cima de material sem proxy.
      if (cobertura.faltam > 0 && !(opts && opts.semProxyAvisado === true)) {
        var n = cobertura.faltam;
        mostrarRecusaCard("ideia",
          "faltam " + n + " proxies deste acervo" +
            (cobertura.foraDoLugar ? " (" + cobertura.foraDoLugar + " fora do lugar no disco)" : "") +
            " — posso gerar só esses agora, ou seguir sem proxy (mais lento, avisado)",
          "Gerar os " + n + " que faltam agora", function () {
            gerarProxiesDoAcervo(acervo, cobertura.faltantes, opts.progresso).then(function () {
              dirigirSobreAPool(opts);
            }, function (e) {
              mostrarRecusaCard("ideia", erroLeigo(e) ||
                "não consegui gerar os proxies deste acervo; nada foi montado.",
                "tentar de novo", function () { dirigirSobreAPool(opts); });
            });
          },
          { rotulo: "Seguir sem proxy — avisado", aoAgir: function () {
            var o2 = {}, k;
            for (k in opts) { if (Object.prototype.hasOwnProperty.call(opts, k)) { o2[k] = opts[k]; } }
            o2.semProxyAvisado = true;
            dirigirSobreAPool(o2);
          } });
        return null;
      }
      if (cobertura.faltam > 0) { avisarIdeiaSemProxy(cobertura.faltam); }
      return chamarGerarIdeia(host, "memoria", opts, fotoDaPool(D, pool));
    });
  }


  // ==================================================================
  //  WP5c — FERRAMENTAS COM POP-UP (as ex-etapas do Manual)
  //
  //  Decisão do dono (26/08, vendo o wp5a ao vivo): «as ferramentas que foram
  //  pro modo livre ficaram chapadas na aba; eu queria que fossem BOTÕES, tudo
  //  junto na MESMA categoria, e não abertos na aba — botões que abrem um
  //  popup/janela dentro do plugin, como outras funcionalidades; senão fica
  //  muito poluído.»
  //
  //  Então: cada ex-etapa virou FERRAMENTA de verdade (id estável em
  //  nav.js FERRAMENTAS + def em VIBE.acoes, com ★ e favorito no dock) e o
  //  clique abre O MESMO pop-up das outras ferramentas — dock.js::abrirAjustes,
  //  pela exceção popupDireto que a Narração (narracao.js) já usava. Nenhum
  //  mecanismo de janela novo nasceu aqui.
  //
  //  O corpo continua sendo pedido ao dono REAL (VIBE.produzirEtapas[id].corpo)
  //  — a Livre não reimplementa nenhum card. O lookup é em tempo de abertura
  //  porque livre.js carrega ANTES dos produzir-*.js (index4.html): dono
  //  ausente vira uma frase honesta, nunca um erro.
  // ==================================================================
  var FERRAMENTAS_POPUP = {
    diretoria:    { titulo: "Diretor IA",       etapas: ["musica", "estilo", "fala", "ideia"] },
    resumoacervo: { titulo: "Resumo do acervo", etapas: ["resumo"] }
  };
  // o pop-up ABERTO (um por vez, como no dock) e a guarda de iniciar().
  // _acordados é de MÓDULO, não do pop-up: fechar a janela com o Diretor
  // montando deixa o card acordado de propósito (ver aoFecharPopupFerramenta).
  var _popupVivo = null;
  var _acordados = {};

  function donoHospedado(id) {
    var dono = (VIBE.produzirEtapas || {})[id];
    return (dono && typeof dono.corpo === "function") ? dono : null;
  }
  function estadoProduzir() {
    try {
      return (VIBE.produzir && VIBE.produzir.dados) ? VIBE.produzir.dados() : {};
    } catch (e) { return {}; }
  }
  function acordarHospedado(id) {
    if (_acordados[id]) { return; }
    var dono = donoHospedado(id);
    if (!dono) { return; }
    _acordados[id] = true;
    if (typeof dono.iniciar !== "function") { return; }
    try { dono.iniciar(); } catch (e) {}
  }
  // Soltar é o gesto simétrico do acordar: recolher() larga o que o dono
  // pendurou FORA do card (tela profunda, áudio tocando) e parar() mata
  // relógio e assinatura. Sem isto, fechar a janela deixaria som rolando.
  function soltarHospedado(id) {
    if (!_acordados[id]) { return; }
    _acordados[id] = false;
    var dono = donoHospedado(id);
    if (!dono) { return; }
    if (typeof dono.recolher === "function") {
      try { dono.recolher(); } catch (e) {}
    }
    if (typeof dono.parar === "function") {
      try { dono.parar(); } catch (e2) {}
    }
  }
  function textoFonteDe(id, lida) {
    if (id === "resumo") { return textoFonteAcervo(); }
    if (!lida) { return "sobre: lendo a pool…"; }
    // wp5b: só o card que DIRIGE ganha a faixa longa (acervo + o aviso da
    // decupagem inteira). Os outros continuam com a faixa curta do wp5a.
    if (id === "ideia") { return textoFonteIdeia(lida.D, lida.dump); }
    var pool = poolAtiva(lida.D);
    return textoFonte(pool, poolCount(lida.D, pool, lida.dump));
  }
  // wp5b: o único card com hook é o «Gerar ideia» — ele dirige sobre a pool
  // do topo. Os demais recebem null e seguem exatamente como no wp5a. O opts
  // que chega no hook é o MESMO que a etapa entregaria ao motor ({host,
  // camadaId}): o host é o do progresso dela, então a barra e a PRÉVIA nascem
  // dentro do card — que, no wp5c, mora dentro do pop-up.
  // WP5f (F9): o card de estilo precisa saber se a fonte é a seleção da
  // timeline — é o que liga o botão «A minha». Lido da pool da janela.
  function fonteSelecaoDaJanela() {
    var vivo = _popupVivo;
    if (!vivo || !vivo.fonte || !vivo.fonte.D) { return false; }
    try { return poolAtiva(vivo.fonte.D).tipo === "selecao"; } catch (e) { return false; }
  }
  function optsHospedado(id) {
    if (id === "estilo") { return { fonteSelecao: fonteSelecaoDaJanela() }; }
    if (id !== "ideia") { return null; }
    return { gerar: function (pedido) {
      return dirigirSobreAPool({
        host: pedido && pedido.host,
        camadaId: pedido && pedido.camadaId,
        completarCom: pedido && pedido.completarCom,
        resumir: pedido && pedido.resumir === true,
        repetir: pedido && pedido.repetir === true
      });
    } };
  }

  // A copy leiga mora em nav.js (AJUDA_GRUPOS_LIVRE), ao lado do registro
  // visual das ferramentas. Lookup em tempo de render: chave sem verbete
  // simplesmente não ganha «?».
  function ajudaDaLivre(id) {
    var mapa = (VIBE.nav && VIBE.nav.AJUDA_GRUPOS_LIVRE) || null;
    var txt = mapa ? mapa[id] : "";
    if (!txt || !ui.ajudaBtn) { return null; }
    return ui.ajudaBtn(String(txt));
  }

  function pintarCardPopup(etapa) {
    var vivo = _popupVivo, reg = vivo && vivo.regs[etapa];
    if (!reg) { return; }
    var dono = donoHospedado(etapa), real = null;
    if (dono) {
      try { real = dono.corpo("aberto", estadoProduzir(), optsHospedado(etapa)); }
      catch (e) { real = null; }
    }
    reg.corpo.innerHTML = "";
    if (real) { reg.corpo.appendChild(real); }
    reg.fonte.textContent = textoFonteDe(etapa, vivo.fonte);
  }
  function montarCardPopup(etapa) {
    var caixa = h("div", "lvx-card-hospedado");
    caixa.setAttribute("data-etapa", etapa);
    var fonte = h("div", "lvx-fonte");
    fonte.textContent = textoFonteDe(etapa, _popupVivo.fonte);
    caixa.appendChild(fonte);
    var corpoHost = h("div", "lvx-card-corpo");
    caixa.appendChild(corpoHost);
    _popupVivo.regs[etapa] = { caixa: caixa, fonte: fonte, corpo: corpoHost };
    return caixa;
  }
  function cadaCardDoPopup(vivo, fn) {
    var etapa;
    for (etapa in vivo.regs) {
      if (Object.prototype.hasOwnProperty.call(vivo.regs, etapa)) { fn(etapa); }
    }
  }
  function lerFontePopup() {
    var meu = _popupVivo;
    if (!meu) { return; }
    Promise.all([carregarDados(), dumpSeguro()]).then(function (rs) {
      if (_popupVivo !== meu) { return; }
      meu.fonte = { D: rs[0], dump: rs[1] };
      cadaCardDoPopup(meu, function (etapa) {
        meu.regs[etapa].fonte.textContent = textoFonteDe(etapa, meu.fonte);
      });
      // a pool decide se «A minha» ordem existe: o card de estilo repinta
      if (meu.regs.estilo) { pintarCardPopup("estilo"); }
    }, function () {});
  }
  // Larga as assinaturas do pop-up. O deixarAcordado é a exceção do Diretor
  // montando: os donos ficam vivos de propósito, porque parar() da etapa
  // «ideia» zera o host persistente dela — e é DENTRO desse host que mora a
  // prévia que o motor está esperando (a lição do wp5b).
  function encerrarPopupVivo(deixarAcordado) {
    var vivo = _popupVivo, i;
    if (!vivo) { return; }
    _popupVivo = null;
    for (i = 0; i < vivo.largar.length; i++) {
      if (typeof vivo.largar[i] === "function") {
        try { vivo.largar[i](); } catch (e) {}
      }
    }
    if (deixarAcordado === true) { return; }
    cadaCardDoPopup(vivo, function (etapa) { soltarHospedado(etapa); });
  }
  function diretorMontando() {
    try {
      return !!(VIBE.montagemUI && VIBE.montagemUI.montando &&
        VIBE.montagemUI.montando() === true);
    } catch (e) { return false; }
  }
  // «cancelar o processamento» = a MESMA porta do botão «Cancelar
  // processamento» do fluxo (ponte.cancelar). Antes disso, responde a prévia
  // que estiver na tela: sem resposta o motor ficaria pendurado nela pra
  // sempre, com o job «rodando 0/1» — foi exatamente o bug do wp5b.
  function cancelarMontagemDoPopup(corpo) {
    var caixa = (corpo && corpo.querySelector) ?
      corpo.querySelector(".fx-previa-host") : null;
    var acoes = (caixa && caixa.querySelector) ?
      caixa.querySelector(".fx-previa-acoes") : null;
    var cancelar = (acoes && acoes.children) ? acoes.children[0] : null;
    if (cancelar && cancelar.click) { try { cancelar.click(); } catch (e) {} }
    try { if (VIBE.ponte && VIBE.ponte.cancelar) { VIBE.ponte.cancelar(); } }
    catch (e2) {}
  }
  // «nunca fecha silenciosamente»: com o Diretor montando, fechar a janela
  // PERGUNTA. Deixar rodando é a saída segura (o rodapé da fila continua
  // mostrando o job e a janela reaberta repinta a fase «montando»).
  function perguntarSobreAMontagem(corpo) {
    if (!ui.modal) { return; }
    ui.modal({
      titulo: "O Diretor ainda está montando",
      familia: "ia",
      corpo: "Fechar esta janela não para o trabalho: ele segue rodando e o " +
        "rodapé mostra o andamento. Se preferir, dá pra cancelar agora.",
      ok: "cancelar o processamento",
      cancelar: "deixar rodando",
      aoOk: function () { cancelarMontagemDoPopup(corpo); }
    });
  }
  // A pergunta e a exceção do «fica acordado» valem só pra JANELA QUE HOSPEDA
  // o Diretor. Fechar a janela do Resumo enquanto uma montagem roda por trás
  // não tem nada a ver com ela — perguntar ali seria conversa fiada.
  function janelaDoDiretorMontando(vivo) {
    return !!(vivo && vivo.regs && vivo.regs.ideia && diretorMontando());
  }
  function aoFecharPopupFerramenta(id) {
    var vivo = _popupVivo;
    if (!vivo || vivo.id !== String(id)) { return false; }
    if (janelaDoDiretorMontando(vivo)) {
      perguntarSobreAMontagem(vivo.corpo);
      encerrarPopupVivo(true);
      return true;
    }
    encerrarPopupVivo(false);
    return true;
  }

  // O corpo do pop-up: cabeçalho (título + fechar) e a área rolável com os
  // cards. A pele do cabeçalho é a MESMA do dock (.dk-pop-cab) — o pop-up é
  // dele; aqui só se declara semCabecalhoPopup pra escrever o nome da
  // ferramenta em vez de «✏ … — ajustes», que é copy de ajuste, não de janela.
  function corpoPopupFerramenta(id, host, api) {
    var def = FERRAMENTAS_POPUP[id];
    if (!def || !host || !host.appendChild) { return false; }
    injetarCSS(); injetarCSSLivre();
    // trocar de janela também solta a anterior (o dock derruba o DOM sem
    // avisar o dono do conteúdo); só a do Diretor montando fica acordada
    encerrarPopupVivo(janelaDoDiretorMontando(_popupVivo));
    var vivo = { id: id, api: api, regs: {}, fonte: null, corpo: null,
      largar: [], repintando: false };
    _popupVivo = vivo;
    host.innerHTML = "";
    var cab = h("div", "dk-pop-cab");
    cab.appendChild(h("span", "t", def.titulo));
    var x = h("button", "x", "✕ fechar");
    x.type = "button";
    x.setAttribute("title", "fechar esta janela");
    x.addEventListener("click", function () {
      if (api && typeof api.fechar === "function") { api.fechar(); }
    });
    cab.appendChild(x);
    host.appendChild(cab);
    var corpo = h("div", "lvx-pop-corpo");
    vivo.corpo = corpo;
    host.appendChild(corpo);

    var montados = 0;
    def.etapas.forEach(function (etapa) {
      if (!donoHospedado(etapa)) { return; }
      corpo.appendChild(montarCardPopup(etapa));
      acordarHospedado(etapa);
      pintarCardPopup(etapa);
      montados += 1;
    });
    if (!montados) {
      corpo.appendChild(h("div", "lvx-pop-vazio",
        "esta parte do painel não carregou nesta sessão — feche e abra o painel."));
    }
    // A porta de repintura é a MESMA da casca de Produzir: todo card publica a
    // própria mudança em VIBE.produzir (marcarEtapa → publicar) e quem assina
    // repinta. Nenhuma porta nova foi inventada aqui.
    try {
      if (VIBE.produzir && VIBE.produzir.assinar) {
        vivo.largar.push(VIBE.produzir.assinar(function () {
          if (_popupVivo !== vivo || vivo.repintando) { return; }
          vivo.repintando = true;
          try { cadaCardDoPopup(vivo, pintarCardPopup); }
          finally { vivo.repintando = false; }
        }));
      }
    } catch (eAssinar) {}
    // trocar de pool com a janela aberta remonta a faixa «sobre: …»
    vivo.largar.push(assinarFonteLivre(function () { lerFontePopup(); }));
    lerFontePopup();
    return true;
  }

  // Porta única pra abrir a janela de uma ferramenta do estúdio: o deep link
  // do nav.js entra por aqui, e o clique do tile/favorito entra pelo dock
  // (popupDireto). Honesta: devolve true só quando a janela ficou de pé.
  function abrirFerramentaPopup(id) {
    id = String(id == null ? "" : id);
    if (!FERRAMENTAS_POPUP[id]) { return false; }
    if (!VIBE.dock || typeof VIBE.dock.abrirAjustes !== "function") { return false; }
    try { VIBE.dock.abrirAjustes(id); } catch (e) { return false; }
    return !!(_popupVivo && _popupVivo.id === id);
  }

  // As três ações públicas, escritas UMA A UMA de propósito: o inventário de
  // superfície (scripts/build_feature_contract.py::_tool_handler) acha a ação
  // pela literal «VIBE.acoes.<id> =» e lê o objeto pra saber que rota é a do
  // botão. Uma fábrica com VIBE.acoes[id] esconderia as três do contrato.
  // Diretor e Resumo abrem janelas hospedadas. Decupar fala é uma ação curta:
  // captura a seleção e abre somente o modal que dá nome ao novo acervo.
  VIBE.acoes = VIBE.acoes || {};
  VIBE.acoes.decuparfala = {
    id: "decuparfala", nome: "Decupar fala", familia: "lar", icone: "fala",
    // progresso na fila do rodapé, sem a faixa própria do topo
    cancelavel: true, usaFila: true, padrao: {}, campos: [],
    obs: "decupa a fala da seleção na timeline",
    rodar: function (aj, prog) { return _dfDecuparSelecao(prog); }
  };
  VIBE.acoes.diretoria = {
    id: "diretoria", nome: "Diretor IA", familia: "ia", icone: "montar",
    popupDireto: true, semCabecalhoPopup: true, semRodapePopup: true,
    obs: "a música, a batida e a ideia montada sobre a pool escolhida lá em cima",
    popup: function (host, api) { corpoPopupFerramenta("diretoria", host, api); },
    aoFecharPopup: function () { aoFecharPopupFerramenta("diretoria"); },
    rodar: function () { abrirFerramentaPopup("diretoria"); return Promise.resolve(null); }
  };
  VIBE.acoes.resumoacervo = {
    id: "resumoacervo", nome: "Resumo do acervo", familia: "blu", icone: "acervos",
    popupDireto: true, semCabecalhoPopup: true, semRodapePopup: true,
    obs: "o texto do que aconteceu, lido dos takes já decupados",
    popup: function (host, api) { corpoPopupFerramenta("resumoacervo", host, api); },
    aoFecharPopup: function () { aoFecharPopupFerramenta("resumoacervo"); },
    rodar: function () { abrirFerramentaPopup("resumoacervo"); return Promise.resolve(null); }
  };

  VIBE.livreFatia7 = {
    gruposTiles: function () { return copiarJson(GRUPOS_TILES); },
    textoFonte: textoFonte,
    textoFonteIdeia: textoFonteIdeia,
    fotoDaPool: fotoDaPool,
    coberturaProxiesAcervo: coberturaProxiesAcervo,
    resumirSelecao: resumirSelecao,
    prepararTratamentoAudio: prepararTratamentoAudio,
    resolverRecusa: resolverRecusa,
    mostrarRecusa: mostrarRecusa
  };

  function injetarCSSLivre() {
    if (document.getElementById("lvx-css")) { return; }
    var s = document.createElement("style"); s.id = "lvx-css";
    s.textContent = [
      ".lvx-sec{font-size:10px;letter-spacing:1px;color:var(--mut);text-transform:uppercase;margin:12px 0 6px;}",
      /* pele original: reusa .tiles/.tile do v4.css (cor via fam-*); aqui só
         os extras da LIVRE reformada (★ ✏ nos cantos, desc, disabled) */
      ".lvx-tile{padding-top:17px;gap:5px;}",
      ".lvx-tile[disabled]{opacity:.55;pointer-events:none;}",
      ".lvx-nome{font-size:11px;font-weight:700;color:var(--txt-tit);line-height:1.2;}",
      ".lvx-desc{font-size:9.5px;font-weight:600;color:var(--txt);line-height:1.3;white-space:normal;overflow-wrap:anywhere;max-width:100%;}",
      ".lvx-star{position:absolute;top:3px;left:5px;font-size:11px;color:#666;cursor:pointer;",
      "  padding:2px 4px;border-radius:5px;background:transparent;border:none;font-family:inherit;",
      "  -webkit-appearance:none;appearance:none;}",
      ".lvx-star.on{color:var(--cor-gld);}",
      ".lvx-star:hover{color:var(--cor-gld);background:rgba(255,255,255,.07);}",
      ".lvx-lapis{position:absolute;top:3px;right:5px;font-size:11px;color:var(--mut2);cursor:pointer;",
      "  padding:2px 4px;border-radius:5px;background:transparent;border:none;font-family:inherit;",
      "  -webkit-appearance:none;appearance:none;}",
      ".lvx-lapis:hover{color:var(--c2,var(--cor-lar2));background:rgba(255,255,255,.07);}",
      ".lvx-tile-split{padding:17px 0 8px;gap:4px;overflow:hidden;cursor:default;}",
      ".lvx-atalhos{display:grid;grid-template-columns:1fr 1fr;width:100%;min-height:54px;}",
      ".lvx-atalho{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;",
      "  min-width:0;border:0;background:transparent;color:var(--c2,var(--cor-lar2));font:inherit;cursor:pointer;}",
      ".lvx-atalho+.lvx-atalho{border-left:1px solid rgba(var(--c-rgb,255,122,60),.38);}",
      ".lvx-atalho:hover{background:rgba(var(--c-rgb,255,122,60),.12);}",
      ".lvx-atalho .ic{width:16px;height:16px;box-sizing:content-box;padding:5px;border-radius:7px;",
      "  color:var(--c2,var(--cor-lar2));background:rgba(var(--c-rgb,255,122,60),.1);}",
      ".lvx-atalho .lvx-dir{font:700 10px var(--mono);color:var(--txt-tit);}",
      ".lvx-atalho small{font-size:8.5px;color:var(--mut2);line-height:1;}",
      ".lvx-tile-split .lvx-nome{width:100%;padding-top:5px;border-top:1px solid rgba(var(--c-rgb,255,122,60),.25);}",
      ".lvx-legenda{font-size:10.5px;color:var(--mut2);margin-top:9px;line-height:1.5;}",
      ".lvx-legenda b{color:var(--txt);}",
      ".lvx-previa{margin:0 0 12px;padding:9px 10px;border:1px solid rgba(122,176,255,.24);border-radius:8px;background:rgba(40,74,112,.10);}",
      ".lvx-previa-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;}",
      ".lvx-previa-tit{font-size:9px;letter-spacing:.7px;text-transform:uppercase;color:var(--mut);}",
      ".lvx-previa-resumo{font-size:10.5px;color:var(--cor-blu2);text-align:right;}",
      ".lvx-previa-lista{display:flex;flex-wrap:wrap;gap:5px;}",
      ".lvx-previa-item{min-width:0;max-width:100%;padding:4px 7px;border-radius:6px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08);}",
      ".lvx-previa-item b{color:var(--txt-tit);font-size:10.5px;}.lvx-previa-item small{color:var(--mut2);font-size:9.5px;margin-left:5px;}",
      ".lvx-previa-vazia{color:var(--mut2);font-size:10.5px;}",
      ".lvx-previa-pedir{margin-top:7px;font-size:10px;padding:4px 8px;}",
      ".lvx-previa-visuais{display:grid;grid-template-columns:1fr;gap:7px;margin-top:8px;}",
      ".lvx-previa-visual{min-width:0;padding:6px;border-radius:7px;background:rgba(0,0,0,.18);border:1px solid rgba(255,255,255,.08);}",
      ".lvx-previa-visual b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--txt-tit);font-size:9.5px;margin-bottom:5px;}",
      ".lvx-previa-video{display:block;width:100%;height:76px;object-fit:cover;border-radius:5px;background:#090a0c;}",
      // wp11: clipe gravado em pé aparece inteiro (mais alto), em vez do zoom do meio
      ".lvx-previa-video.lvx-previa-em-pe{height:136px;object-fit:contain;}",
      ".lvx-previa-onda{height:54px;overflow:hidden;border-radius:5px;}",
      ".lvx-previa-indisp{color:var(--mut2);font-size:9px;line-height:1.3;margin-top:4px;}",
      ".lvx-recusa{position:absolute;inset:3px;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:7px;border-radius:7px;background:var(--bg-float,#131115);border:1px solid rgba(255,122,60,.42);}",
      ".lvx-recusa-txt{font-size:9.5px;line-height:1.3;color:#f0b58d;text-align:center;}",
      ".lvx-recusa-btn{font-size:9.5px;padding:3px 7px;}",
      /* wp5b: a mesma recusa dentro de um CARD hospedado. No tile ela cobre
         o quadrado inteiro (é pequeno); num card alto isso esconderia tudo —
         aqui ela entra no fluxo, embaixo do corpo, e o card continua legível. */
      ".lvx-card-hospedado>.lvx-recusa{position:static;inset:auto;flex-direction:row;",
      "  align-items:center;justify-content:flex-start;margin-top:8px;}",
      ".lvx-card-hospedado>.lvx-recusa .lvx-recusa-txt{flex:1;min-width:0;text-align:left;}",
      /* cabeçalho de grupo clicável (item 6) — mesma pele do .lvx-sec, só que
         é um <button> (recolhe/expande) com contador */
      "button.lvx-sec-toggle{display:block;width:100%;text-align:left;background:transparent;",
      "  border:none;padding:0;margin:12px 0 6px;font:inherit;font-size:10px;letter-spacing:1px;",
      "  color:var(--mut);text-transform:uppercase;cursor:pointer;-webkit-appearance:none;appearance:none;}",
      "button.lvx-sec-toggle:hover{color:var(--txt);}",
      ".lvx-sec-n{color:var(--mut2);text-transform:none;letter-spacing:0;}",
      /* cabeçalho + «?» na mesma linha (o «?» não cabe DENTRO do botão) */
      ".lvx-sec-cab{display:flex;align-items:center;gap:6px;}",
      ".lvx-sec-cab>.lvx-sec,.lvx-sec-cab>.lvx-sec-toggle{flex:1;min-width:0;}",
      ".lvx-sec-cab>.help-btn{flex:none;}",
      /* WP5c: o card ex-Manual mora DENTRO da janela da ferramenta. A moldura é
         discreta de propósito — quem manda no visual é o corpo do dono, que
         continua o mesmo. O corpo da janela rola por dentro (o .dk-pop do dock
         já tem teto de altura); dois cards no mesmo pop-up ganham respiro. */
      ".lvx-pop-corpo{display:block;}",
      ".lvx-pop-corpo>.lvx-card-hospedado+.lvx-card-hospedado{margin-top:10px;}",
      ".lvx-pop-vazio{font-size:11px;color:var(--mut2);padding:6px 2px;}",
      ".lvx-card-hospedado{margin:2px 0 12px;padding:9px 10px;border-radius:10px;",
      "  background:var(--bg-soft);border:1px solid var(--linha2);}",
      ".lvx-fonte{font-size:9.5px;color:var(--mut2);letter-spacing:.2px;margin-bottom:8px;",
      "  padding-bottom:6px;border-bottom:1px dashed var(--linha2);}",
      ".lvx-card-corpo{font-size:11.5px;}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function destruirVisuaisSelecao(controles) {
    while (controles.length) {
      var ctl = controles.pop();
      try { if (ctl && ctl.destruir) { ctl.destruir(); } } catch (eD) {}
    }
  }

  function urlArquivoLivre(path) {
    var u = String(path || "");
    if (u.indexOf("file:") === 0) { return encodeURI(u).replace(/#/g, "%23").replace(/\?/g, "%3F"); }
    return encodeURI("file:///" + u.replace(/\\/g, "/").replace(/^\/+/, ""))
      .replace(/#/g, "%23").replace(/\?/g, "%3F");
  }

  // Só roda depois do gesto explícito. O chip textual fica sempre; frame/onda
  // são uma conferência adicional e podem falhar sem inutilizar as ferramentas.
  function carregarVisuaisSelecao(host, itens, controles) {
    destruirVisuaisSelecao(controles);
    var anterior = host.querySelector && host.querySelector(".lvx-previa-visuais");
    if (anterior && anterior.parentNode) { anterior.parentNode.removeChild(anterior); }
    var grade = h("div", "lvx-previa-visuais"); host.appendChild(grade);
    (itens || []).forEach(function (item) {
      var card = h("div", "lvx-previa-visual");
      card.appendChild(h("b", null, item.faixa + " · " + item.nome)); grade.appendChild(card);
      var status = h("div", "lvx-previa-indisp", "carregando prévia…");
      if (!item.path) { status.textContent = "prévia indisponível — o clipe continua selecionado"; card.appendChild(status); return; }
      if (item.tipo === "video") {
        var video = document.createElement("video");
        video.className = "lvx-previa-video"; video.muted = true; video.preload = "metadata";
        video.setAttribute("playsinline", "playsinline"); card.appendChild(video); card.appendChild(status);
        video.addEventListener("loadedmetadata", function () {
          if (video.videoHeight > video.videoWidth) { video.classList.add("lvx-previa-em-pe"); }
          var alvo = Math.max(0, Number(item.inPoint) || 0);
          if (isFinite(video.duration) && video.duration > 0) { alvo = Math.min(alvo, Math.max(0, video.duration - 0.04)); }
          try { video.currentTime = alvo; } catch (eSeek) { status.textContent = "prévia indisponível — use o nome acima"; }
        });
        video.addEventListener("seeked", function () { status.textContent = "frame do início selecionado"; });
        video.addEventListener("error", function () { status.textContent = "prévia indisponível — use o nome acima"; });
        video.src = urlArquivoLivre(item.path);
        controles.push({ destruir: function () {
          try { video.pause(); video.removeAttribute("src"); video.load(); } catch (eVideo) {}
        } });
        return;
      }
      var ondaHost = h("div", "lvx-previa-onda"); card.appendChild(ondaHost); card.appendChild(status);
      try {
        if (!VIBE.waveform || !VIBE.waveform.criar) { throw new Error("onda indisponível"); }
        var fimFonte = (Number(item.inPoint) || 0) + Math.max(0.05, Number(item.duracao) || 0);
        var onda = VIBE.waveform.criar(ondaHost, { durS: Math.max(1, fimFonte), altura: 54,
          somenteLeitura: true });
        controles.push(onda);
        onda.setPeaksDe(item.path, function (ok) {
          status.textContent = ok ? "trecho de áudio selecionado" : "mini-onda indisponível — use o nome acima";
        });
        if (onda.setJanela) { onda.setJanela(Number(item.inPoint) || 0, fimFonte); }
      } catch (eOnda) { status.textContent = "mini-onda indisponível — use o nome acima"; }
    });
  }

  function montarPreviaSelecao(content) {
    var host = h("section", "lvx-previa"); host.setAttribute("aria-live", "polite");
    content.appendChild(host);
    var lendo = false, ultima = "", timer = null, controlesVisuais = [], encerrada = false;
    function desenhar(dump) {
      if (encerrada) { return; }
      var resumo = resumirSelecao(dump), chave = JSON.stringify(resumo);
      if (chave === ultima) { return; }
      ultima = chave; destruirVisuaisSelecao(controlesVisuais); host.innerHTML = "";
      var cab = h("div", "lvx-previa-cab");
      cab.appendChild(h("div", "lvx-previa-tit", "Seleção na timeline"));
      cab.appendChild(h("div", "lvx-previa-resumo", resumo.texto)); host.appendChild(cab);
      if (!resumo.total) {
        host.appendChild(h("div", "lvx-previa-vazia",
          "Selecione na timeline para conferir o alvo antes de usar uma ferramenta."));
        return;
      }
      var lista = h("div", "lvx-previa-lista");
      resumo.itens.slice(0, 6).forEach(function (item) {
        var el = h("div", "lvx-previa-item"), nome = h("b");
        nome.textContent = item.faixa + " · " + item.nome; el.appendChild(nome);
        el.appendChild(h("small", null, fmtS(item.duracao))); lista.appendChild(el);
      });
      if (resumo.itens.length > 6) {
        lista.appendChild(h("div", "lvx-previa-item", "+" + (resumo.itens.length - 6) + " selecionados"));
      }
      host.appendChild(lista);
      var pedir = h("button", "btn-mini sec lvx-previa-pedir", "Carregar prévias");
      pedir.type = "button";
      pedir.addEventListener("click", function () {
        carregarVisuaisSelecao(host, resumo.itens, controlesVisuais);
      });
      host.appendChild(pedir);
    }
    function atualizar() {
      if (encerrada || !host.isConnected) {
        if (timer) { clearInterval(timer); }
        destruirVisuaisSelecao(controlesVisuais); return;
      }
      if (lendo) { return; } lendo = true;
      dumpSeguro().then(function (dump) { desenhar(dump || {}); }, function () { desenhar({}); })
        .then(function () { lendo = false; });
    }
    desenhar({}); atualizar();
    timer = setInterval(atualizar, 1200);
    return function () {
      if (encerrada) { return; }
      encerrada = true;
      if (timer) { clearInterval(timer); timer = null; }
      destruirVisuaisSelecao(controlesVisuais);
    };
  }

  var _livreAtual = null;
  // grupo.id -> abrir() da Livre VIVA (some junto com a vista)
  var _gruposLivreAbrir = {};
  function desmontarLivreAtual() {
    var atual = _livreAtual; _livreAtual = null;
    if (atual && typeof atual.desmontar === "function") {
      try { atual.desmontar(); } catch (e) {}
    }
  }

  VIBE.views = VIBE.views || {};
  VIBE.views.livre = function (content, ctx) {
    desmontarLivreAtual();
    ctx = ctx || {};
    var ciclo = ctx._livreLifecycle || {};
    ctx._livreLifecycle = ciclo;
    content._livreLifecycle = ciclo;
    injetarCSS(); injetarCSSLivre();
    _gruposLivreAbrir = {};
    est.patch({ nav: { ferramenta: null } });   // a view de ferramenta com "‹ voltar" morreu

    // Antes da pool e do mosaico: o alvo atual fica visível sem clicar em nada.
    var desmontarPrevia = montarPreviaSelecao(content);

    // pool no topo — a MESMA pool real das ferramentas (contagens do projeto).
    // WP5c: a faixa «sobre: …» mora dentro da janela da ferramenta, e é ela
    // quem se remonta na troca de pool (assinarFonteLivre) — a aba só mostra a
    // pool escolhida.
    var poolHost = VIBE.livre.poolTopo(content, function () {});

    content.appendChild(h("div", "lvx-sec", "Ferramentas"));
    // 1 tile completo (cor POR FERRAMENTA — fam-* — a mesma do chip do dock e do pop-up ✏)
    function montarTile(f) {
      var defA = VIBE.acoes[f.id];
      var dividido = !!(defA && defA.atalhos && defA.atalhos.length);
      var t = h(dividido ? "div" : "button", "tile lvx-tile" +
        (dividido ? " lvx-tile-split " : " ") + ui.famClass(f.familia));
      t.setAttribute("data-acao", f.id);
      t.setAttribute("title", (f.ajuda || "").split("\n")[0]);
      var fav = VIBE.dock.ehFavorito(f.id);
      var star = h("button", "lvx-star" + (fav ? " on" : ""), fav ? "★" : "☆");
      star.type = "button";
      star.setAttribute("title", "favorito — fica fixo no dock, em todas as abas");
      star.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var on = VIBE.dock.toggleFavorito(f.id);
        star.classList.toggle("on", on);
        star.textContent = on ? "★" : "☆";
      });
      var lapis = h("button", "lvx-lapis", "✏");
      lapis.type = "button";
      lapis.setAttribute("title", "ajustes (pop-up) — só se você quiser");
      lapis.addEventListener("click", function (ev) { ev.stopPropagation(); VIBE.dock.abrirAjustes(f.id); });
      t.appendChild(star);
      t.appendChild(lapis);
      if (dividido) {
        var atalhos = h("div", "lvx-atalhos");
        defA.atalhos.forEach(function (atalho) {
          var at = h("button", "lvx-atalho");
          at.setAttribute("title", atalho.titulo || atalho.rotulo);
          at.appendChild(icons.el(f.icone, 16));
          at.appendChild(h("span", "lvx-dir", atalho.rotulo));
          if (atalho.detalhe) { at.appendChild(h("small", null, atalho.detalhe)); }
          at.addEventListener("click", function (ev) {
            ev.stopPropagation(); VIBE.dock.rodarAtalho(f.id, atalho);
          });
          atalhos.appendChild(at);
        });
        t.appendChild(atalhos);
      } else {
        t.appendChild(icons.el(f.icone, 20));   // ícone na caixinha colorida (pele original)
      }
      var nomeEl = h("div", "lvx-nome", f.nome);
      // badge ×N (revisão 11/jul): número no botão — clique alterna 1→2→3→auto
      if (defA && defA.badge && VIBE.dock.badgeEl) { nomeEl.appendChild(VIBE.dock.badgeEl(defA)); }
      t.appendChild(nomeEl);
      // 1 linha curta em destaque do que a ferramenta faz (pedido 11/jul)
      if (f.desc) { t.appendChild(h("div", "lvx-desc", f.desc)); }
      if (!dividido) {
        t.addEventListener("click", function () {
          limparRecusa(t);
          if (defA && defA.porta && VIBE.nav && VIBE.nav.abrirFerramenta) {
            VIBE.nav.abrirFerramenta(f.id);
          } else { VIBE.dock.rodar(f.id); }
        });
      }
      return t;
    }

    // mosaico 3 colunas com a pele original (.tiles/.tile do design system),
    // agora em grupos com subtítulo (item 6) — mesmos tiles, só reordenados.
    var todasPorId = {};
    ((VIBE.nav && VIBE.nav.FERRAMENTAS) || []).forEach(function (f) { todasPorId[f.id] = f; });
    var gruposSalvos = est.dados().gruposLivre || {};
    GRUPOS_TILES.forEach(function (grupo, gi) {
      var itens = grupo.ids.map(function (id) { return todasPorId[id]; }).filter(function (f) { return !!f; });
      if (!itens.length) { return; }
      var primeiro = (gi === 0);
      var aberto = primeiro ? true : !!gruposSalvos[grupo.id];
      var quantos = itens.length;

      var grade = h("div", "tiles");
      itens.forEach(function (f) { grade.appendChild(montarTile(f)); });
      var blocos = [grade];

      function rotulo() {
        return (aberto ? "▾ " : "▸ ") + grupo.nome +
          ' <span class="lvx-sec-n">· ' + quantos + "</span>";
      }
      function mostrar() {
        for (var i = 0; i < blocos.length; i++) {
          blocos[i].style.display = aberto ? "" : "none";
        }
      }
      mostrar();

      // O «?» do grupo é o MESMO helper da micro-ajuda do resto do painel
      // (ui.ajudaBtn). Ele fica FORA do <button> do cabeçalho de propósito:
      // botão dentro de botão não vale, e o toggle repinta o próprio innerHTML.
      var head = null, cabecalho = null;
      if (primeiro) {
        cabecalho = h("div", "lvx-sec", grupo.nome);
      } else {
        head = h("button", "lvx-sec-toggle", rotulo());
        head.type = "button";
        head.addEventListener("click", function () {
          aberto = !aberto;
          mostrar();
          head.innerHTML = rotulo();
          var patch = {}; patch[grupo.id] = aberto;
          est.patch({ gruposLivre: patch });
        });
        cabecalho = head;
      }
      var ajuda = ajudaDaLivre(grupo.id);
      if (ajuda) {
        var linhaCab = h("div", "lvx-sec-cab");
        linhaCab.appendChild(cabecalho);
        linhaCab.appendChild(ajuda);
        content.appendChild(linhaCab);
      } else {
        content.appendChild(cabecalho);
      }
      // Porta de deep link: abrir o grupo pelo MESMO caminho do toggle —
      // persiste e repinta. Os grupos continuam existindo (wp5c C3), mesmo
      // que o pouso das ex-etapas agora seja a janela da ferramenta.
      _gruposLivreAbrir[grupo.id] = function () {
        if (aberto) { return true; }
        aberto = true;
        mostrar();
        if (head) { head.innerHTML = rotulo(); }
        var patch = {}; patch[grupo.id] = true;
        est.patch({ gruposLivre: patch });
        return true;
      };
      blocos.forEach(function (b) { content.appendChild(b); });
    });

    // texto enxuto (item 16): 1 linha — o detalhe mora no tooltip de cada tile
    content.appendChild(h("div", "lvx-legenda",
      "<b>Clique roda</b> (últimos ajustes) · os do <b>estúdio abrem uma janela</b> · <b>✏ ajustes</b> · <b>★ favorito no dock</b> — nada troca de tela."));

    // retorno leigo inline (registro do último rodar — some só quando outro chega)
    var ret = h("div", VIBE.dock.retornoClasse ? VIBE.dock.retornoClasse() : "dk-retorno");
    ret.id = "lv-retorno-inline";
    var html = VIBE.dock.retornoHtml();
    if (html) { ret.innerHTML = html; } else { ret.style.display = "none"; }
    content.appendChild(ret);

    // scroll restaurado ao reabrir (estado que não trai)
    var navE = est.dados().nav || {}, restaurarT = null;
    if (navE.livreScroll) {
      restaurarT = setTimeout(function () { content.scrollTop = navE.livreScroll; }, 0);
    }
    var scrollT = null;
    content.addEventListener("scroll", function () {
      est.dados().nav.livreScroll = content.scrollTop;
      if (scrollT) { clearTimeout(scrollT); }
      scrollT = setTimeout(function () { est.salvar(); }, 400);
    });
    _livreAtual = { lifecycle: ciclo, desmontar: function () {
      if (restaurarT) { clearTimeout(restaurarT); restaurarT = null; }
      if (scrollT) { clearTimeout(scrollT); scrollT = null; }
      if (desmontarPrevia) { desmontarPrevia(); desmontarPrevia = null; }
      if (poolHost && poolHost._desmontarLivre) {
        poolHost._desmontarLivre(); poolHost._desmontarLivre = null;
      }
      // WP5c: a aba não hospeda mais card nenhum — quem acorda e solta dono é
      // a janela da ferramenta (corpoPopupFerramenta / aoFecharPopupFerramenta),
      // e ela vive por cima do painel, não dentro desta vista.
      _gruposLivreAbrir = {};
    } };
    return function () {
      if (_livreAtual && _livreAtual.lifecycle === ciclo) { desmontarLivreAtual(); }
    };
  };

  // ==================================================================
  //  export: pool no topo da aba LIVRE (reusa a MESMA pool das ferramentas).
  //  A view reformada (acima) chama isto pra pool ter contagens reais
  //  e o "+ pool da seleção" funcionar de verdade (nada de mock/contagem fixa).
  // ==================================================================
  VIBE.livre = {
    // Porta dos grupos do mosaico (wp5a A6): abre um grupo recolhido pelo
    // MESMO caminho do toggle. Grupo inexistente (ou Livre fora do ar) devolve
    // false — quem chama decide o que fazer, nada estoura. Continua exportada:
    // os grupos não morreram no wp5c, só deixaram de hospedar card.
    abrirGrupo: function (id) {
      var abrir = _gruposLivreAbrir[String(id || "")];
      if (typeof abrir !== "function") { return false; }
      return abrir() !== false;
    },
    // wp5c C2/C4: a porta única que abre a JANELA de uma ferramenta do estúdio
    // (o nav.js entra por aqui nos deep links; o clique do tile e do favorito
    // entram pelo dock, que é o dono do pop-up). Devolve true só quando a
    // janela ficou de pé — id desconhecido ou dock fora do ar devolvem false.
    abrirFerramentaPopup: abrirFerramentaPopup,
    // wp5b B1: a pool do topo vira a fonte do Diretor. É o que o botão
    // «▶ Gerar ideia» do card chama (pelo hook opcional do card) e fica
    // exportado pra quem precisar do MESMO gesto sem passar pelo card.
    dirigirSobreAPool: dirigirSobreAPool,
    poolTopo: function (container, aoMudar) {
      injetarCSS();
      var host = h("div", "lv-pool-host");
      container.appendChild(host);
      var vivo = true, registro = null;
      function remonta() {
        if (!vivo) { return; }
        host.innerHTML = "";
        host.appendChild(h("div", "lv-carregando", "lendo a pool…"));
        Promise.all([carregarDados(), dumpSeguro()]).then(function (rs) {
          if (!vivo) { return; }
          host.innerHTML = "";
          host.appendChild(poolBox(rs[0], rs[1], function () { remonta(); if (aoMudar) { aoMudar(); } }));
        }, function (e) {
          if (!vivo) { return; }
          host.innerHTML = "";
          host.appendChild(h("div", "lv-empty", erroLeigo(e) || "não consegui ler a pool"));
        });
      }
      registro = { host: host, remonta: remonta };
      _poolsVivos.push(registro);
      host._desmontarLivre = function () {
        if (!vivo) { return; }
        vivo = false;
        var i = _poolsVivos.indexOf(registro);
        if (i >= 0) { _poolsVivos.splice(i, 1); }
      };
      remonta();
      return host;
    },
    erroLeigo: erroLeigo,
    falaDebug: { fontesDoManifesto: fontesFalaDoManifesto,
      separarClipes: separarClipesImagem, takeEhFala: takeEhFala }
  };
  if (VIBE.eventos && VIBE.eventos.assinar) {
    VIBE.eventos.assinar("decupagemAtualizada", function () {
      for (var i = _poolsVivos.length - 1; i >= 0; i--) {
        var pool = _poolsVivos[i];
        if (!pool.host || !pool.host.isConnected) { _poolsVivos.splice(i, 1); }
        else if (pool.host.offsetParent !== null) { pool.remonta(); }
      }
      var fontes = _fontesVivas.slice();
      for (var j = 0; j < fontes.length; j++) {
        try { fontes[j](); } catch (eFonte) {}
      }
    });
  }
})();
