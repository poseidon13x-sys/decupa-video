/* sequencia-trabalho.js — a SEQUÊNCIA DE TRABALHO (ST) do DECUPA.VIDEO (26/08).
   Spec: docs/superpowers/specs/2026-08-26-sequencia-de-trabalho-design.md
   Modelo: docs/superpowers/specs/2026-08-26-modelo-de-trabalho-consolidado.md §1, §2, §5.

   Três princípios do dono:
   1. sequência de decupagem (DECUPADO_*) é acervo, nunca bancada — nela não
      entra música, grade, marker do plugin nem ideia (o jsx recusa; o painel
      nem tenta);
   2. tudo que o plugin monta acontece numa ST que ELE criou a partir de uma
      ORIGEM (qualquer sequência): mesmas configs, áudio/música e markers,
      vazia de vídeo, formato escolhido num popup por cima de tudo, nome
      «<base> [IDEIA n]» sem encadear;
   3. a seleção na timeline é referência (capturada na origem), nunca alvo.

   Este módulo é a verdade única sobre «qual sequência é do plugin, de qual
   origem ela veio e onde a próxima mutação deve cair». Ele NÃO fala com o
   Premiere direto: usa VIBE.ponte (duplicarSeq/inspecionarSeq/listarSeqs/
   ativarSeq/capturarSelecaoTimeline) e grava no vibe_projeto.json pela
   porta do projectStore (seção workSequences).

   Consumidores: fluxo.js (edicaoProntaPraGrade, rodarDiretor, aterrissarIdeia,
   camadasDoAlvo), grade.js (passo Música), som.js (guarda), sequence-context.js
   (vínculo por família). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var SUFIXO_IDEIA = /\s*\[IDEIA\s+[A-Z]+\]\s*$/i;
  var PREFIXO_EDICAO_VIBE = "DECUPA.VIDEO ▸ EDIÇÃO";
  var LIMITES = { ladoMin: 16, ladoMax: 16384, fpsMin: 1, fpsMax: 240 };
  // presets de orientação + resolução (o dono pediu chips + digitável)
  var PRESETS = [
    { id: "original", rotulo: "Igual à original" },
    { id: "h1080", w: 1920, h: 1080, rotulo: "Horizontal 1920×1080" },
    { id: "v1080", w: 1080, h: 1920, rotulo: "Vertical 1080×1920 (Reels/TikTok)" },
    { id: "q1080", w: 1080, h: 1080, rotulo: "Quadrado 1080×1080" },
    { id: "h4k", w: 3840, h: 2160, rotulo: "4K horizontal 3840×2160" },
    { id: "v4k", w: 2160, h: 3840, rotulo: "4K vertical 2160×3840" }
  ];
  var FPS_CHIPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
  var CHAVE_MODAL = "sequencia-trabalho-formato";

  // ================================================================
  //  núcleo puro (nomes, formato) — testado em sequencia-trabalho.test.js
  // ================================================================
  function texto(v) { return v == null ? "" : String(v); }
  function aparar(s) { return texto(s).replace(/^\s+|\s+$/g, ""); }
  function copiar(o) { return JSON.parse(JSON.stringify(o)); }

  // «Sequência 01 [IDEIA C] [IDEIA B]» -> «Sequência 01»: a base nunca carrega
  // sufixo — é o que impede o nome encadear (fato medido em 26/08).
  function nomeBase(nome) {
    var n = aparar(nome), antes;
    do { antes = n; n = n.replace(SUFIXO_IDEIA, ""); } while (n !== antes);
    return aparar(n);
  }
  function temSufixoIdeia(nome) { return SUFIXO_IDEIA.test(texto(nome)); }
  // DECUPADO_OURO_05 / DECUPADO_FALA_01 / «DECUPA.VIDEO ▸ DECUPADO OURO_01» são
  // decupagem; «DECUPADO_OURO_05 [IDEIA A]» é ST (cópia de trabalho), não.
  function ehNomeDecupagem(nome) {
    var n = texto(nome);
    if (temSufixoIdeia(n)) { return false; }
    if (/^DECUPADO[_\s]/i.test(n)) { return true; }
    if (/▸\s*DECUPADO\s/i.test(n)) { return true; }
    return false;
  }
  function ehNomeEdicaoVibe(nome) { return texto(nome).indexOf(PREFIXO_EDICAO_VIBE) === 0; }
  function letra(n) {
    var s = "";
    while (n > 0) {
      var resto = (n - 1) % 26;
      s = String.fromCharCode(65 + resto) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }
  function nomeST(base, l) { return nomeBase(base) + " [IDEIA " + l + "]"; }
  // primeira letra livre (A, B, …) olhando os nomes que existem no projeto
  function proximaLetraLivre(base, nomes) {
    var vistos = {}, i, n, l;
    for (i = 0; i < (nomes || []).length; i++) { vistos[aparar(nomes[i]).toLowerCase()] = true; }
    for (n = 1; n < 703; n++) {
      l = letra(n);
      if (!vistos[nomeST(base, l).toLowerCase()]) { return l; }
    }
    throw new Error("não encontrei uma letra livre para a sequência de trabalho");
  }

  function formatoDe(o) {
    o = o || {};
    return { w: parseInt(o.w || o.width || 0, 10) || 0, h: parseInt(o.h || o.height || 0, 10) || 0,
      fps: Math.round((Number(o.fps) || 0) * 1000) / 1000 };
  }
  function mesmoFormato(a, b) {
    a = formatoDe(a); b = formatoDe(b);
    return a.w === b.w && a.h === b.h && Math.abs(a.fps - b.fps) < 0.01;
  }
  function fpsTxt(fps) {
    fps = Number(fps) || 0;
    var s = String(Math.round(fps * 1000) / 1000);
    return s.replace(".", ",");
  }
  function formatoTxt(f) {
    f = formatoDe(f);
    return f.w + "×" + f.h + " · " + fpsTxt(f.fps) + " fps";
  }
  function presetPorId(id) {
    for (var i = 0; i < PRESETS.length; i++) { if (PRESETS[i].id === id) { return PRESETS[i]; } }
    return null;
  }
  function presetQueCasa(w, h, origem) {
    if (origem && w === origem.w && h === origem.h) { return "original"; }
    for (var i = 1; i < PRESETS.length; i++) { if (PRESETS[i].w === w && PRESETS[i].h === h) { return PRESETS[i].id; } }
    return "custom";
  }
  function fpsQueCasa(fps, origem) {
    if (origem && Math.abs(fps - origem.fps) < 0.01) { return "original"; }
    for (var i = 0; i < FPS_CHIPS.length; i++) { if (Math.abs(FPS_CHIPS[i] - fps) < 0.01) { return "chip"; } }
    return "custom";
  }
  function validarFormato(f) {
    f = formatoDe(f);
    var erros = [];
    if (!(f.w >= LIMITES.ladoMin && f.w <= LIMITES.ladoMax)) { erros.push("largura entre " + LIMITES.ladoMin + " e " + LIMITES.ladoMax); }
    else if (f.w % 2 !== 0) { erros.push("largura precisa ser par"); }
    if (!(f.h >= LIMITES.ladoMin && f.h <= LIMITES.ladoMax)) { erros.push("altura entre " + LIMITES.ladoMin + " e " + LIMITES.ladoMax); }
    else if (f.h % 2 !== 0) { erros.push("altura precisa ser par"); }
    if (!(f.fps >= LIMITES.fpsMin && f.fps <= LIMITES.fpsMax)) { erros.push("fps entre " + LIMITES.fpsMin + " e " + LIMITES.fpsMax); }
    return { ok: !erros.length, erros: erros, formato: f };
  }
  // padrão = «Igual à original»; a última escolha do projeto só volta quando a
  // origem tem O MESMO formato de quando ela foi feita (regra do dono)
  function formatoInicial(origemFormato, lembrado) {
    var fo = formatoDe(origemFormato);
    var base = { preset: "original", w: fo.w, h: fo.h, fps: fo.fps, fpsPreset: "original" };
    if (!lembrado || !lembrado.escolha || !mesmoFormato(lembrado.origemFormato, fo)) { return base; }
    var e = lembrado.escolha, f = formatoDe(e);
    if (!validarFormato(f).ok) { return base; }
    return { preset: texto(e.preset) || presetQueCasa(f.w, f.h, fo), w: f.w, h: f.h, fps: f.fps,
      fpsPreset: texto(e.fpsPreset) || fpsQueCasa(f.fps, fo) };
  }
  function escolhaIgual(origemFormato, nome) {
    var fo = formatoDe(origemFormato);
    return { nome: texto(nome), w: fo.w, h: fo.h, fps: fo.fps, preset: "original", fpsPreset: "original" };
  }
  function nomeValido(nome) {
    var n = aparar(nome), erros = [];
    if (!n) { erros.push("a sequência precisa de um nome"); }
    else if (ehNomeDecupagem(n)) { erros.push("esse nome é de decupagem — escolha outro"); }
    return { ok: !erros.length, erros: erros, nome: n };
  }

  // máquina de estado do popup (sem DOM) — o que o teste de módulo exercita
  function formularioFormato(origemFormato, lembrado, nomeSugerido, opcoes) {
    opcoes = opcoes || {};
    var fo = formatoDe(origemFormato);
    var ini = formatoInicial(fo, lembrado);
    // fpsTravado: o probe provou que este Premiere não muda o fps de uma cópia —
    // o popup avisa ANTES e o fps fica o da original (nunca finge)
    var travado = opcoes.fpsTravado === true;
    var st = { preset: ini.preset, w: ini.w, h: ini.h, fps: travado ? fo.fps : ini.fps,
      fpsPreset: travado ? "original" : ini.fpsPreset, nome: texto(nomeSugerido),
      tocado: false, tentouCriar: false };
    function resumo() {
      var f = formatoDe(st), partes = [];
      partes.push("«" + aparar(st.nome) + "»");
      partes.push(f.w + "×" + f.h + (st.preset === "original" ? " (igual à original)" : ""));
      partes.push(fpsTxt(f.fps) + " fps" + (st.fpsPreset === "original" ? " (igual à original)" : ""));
      return "Vai nascer: " + partes.join(" · ");
    }
    return {
      origem: function () { return copiar(fo); },
      estado: function () { return copiar(st); },
      escolherPreset: function (id) {
        var p = presetPorId(id);
        if (!p) { return false; }
        st.preset = id;
        if (id === "original") { st.w = fo.w; st.h = fo.h; } else { st.w = p.w; st.h = p.h; }
        return true;
      },
      digitarLado: function (campo, valor) {
        var v = parseInt(String(valor).replace(/\D/g, ""), 10);
        st[campo === "h" ? "h" : "w"] = isFinite(v) ? v : 0;
        st.preset = presetQueCasa(st.w, st.h, fo);
      },
      escolherFps: function (v) {
        if (travado) { return false; }
        if (v === "original") { st.fpsPreset = "original"; st.fps = fo.fps; return true; }
        st.fpsPreset = "chip"; st.fps = Number(v) || 0;
        return true;
      },
      digitarFps: function (valor) {
        if (travado) { return false; }
        var v = parseFloat(String(valor).replace(",", "."));
        st.fps = isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
        st.fpsPreset = fpsQueCasa(st.fps, fo);
        return true;
      },
      digitarNome: function (n) { st.nome = texto(n); st.tocado = true; },
      fpsTravado: function () { return travado; },
      tocar: function () { st.tocado = true; },
      tentarCriar: function () { st.tentouCriar = true; },
      // o erro só aparece depois de a pessoa mexer ou clicar em Criar — nunca ao abrir
      mostraErro: function () { return st.tocado || st.tentouCriar; },
      validar: function () {
        var vf = validarFormato(st), vn = nomeValido(st.nome);
        return { ok: vf.ok && vn.ok, erros: vn.erros.concat(vf.erros) };
      },
      resultado: function () {
        var f = formatoDe(st);
        return { nome: aparar(st.nome), w: f.w, h: f.h, fps: f.fps, preset: st.preset, fpsPreset: st.fpsPreset };
      },
      resumo: resumo
    };
  }

  // ================================================================
  //  store (vibe_projeto.json › workSequences) — via projectStore
  // ================================================================
  function projeto() {
    try {
      if (VIBE.projectStore && VIBE.projectStore.lerProjeto) { return VIBE.projectStore.lerProjeto(); }
      if (VIBE.ponte && VIBE.ponte.lerMemoria) { return VIBE.ponte.lerMemoria() || null; }
    } catch (e) {}
    return null;
  }
  function secao() {
    var p = projeto(), ws = (p && p.workSequences) || {};
    return { byId: (ws.byId && typeof ws.byId === "object") ? ws.byId : {},
      porOrigem: (ws.porOrigem && typeof ws.porOrigem === "object") ? ws.porOrigem : {},
      ultimoFormato: (ws.ultimoFormato && typeof ws.ultimoFormato === "object") ? ws.ultimoFormato : null };
  }
  function gravar(patch) {
    if (VIBE.projectStore && VIBE.projectStore.transacionar) {
      return VIBE.projectStore.transacionar(function () { return { workSequences: patch }; });
    }
    if (VIBE.ponte && VIBE.ponte.salvarMemoria) { VIBE.ponte.salvarMemoria({ workSequences: patch }); }
    return null;
  }
  function registro(id) {
    id = texto(id);
    if (!id) { return null; }
    var r = secao().byId[id];
    return (r && texto(r.idST || r.id) === id) ? copiar(r) : null;
  }
  function ehST(id) { return !!registro(id); }
  function idDe(alvo) { return texto(alvo && (alvo.id || alvo.sequenceID || alvo.sequenceId)); }
  function nomeDe(alvo) { return texto(alvo && (alvo.nome || alvo.sequenceName || alvo.name)); }
  // decupagem = nome DECUPADO_* sem sufixo de ideia OU registrada como saída
  // da etapa Produzir › Decupagem (produzir.decupagem.referencias/sequencias)
  function ehDecupagem(alvo) {
    var id = idDe(alvo), nome = nomeDe(alvo);
    if (id && ehST(id)) { return false; }
    if (ehNomeDecupagem(nome)) { return true; }
    var p = projeto(), dec = p && p.produzir && p.produzir.decupagem, i;
    if (!dec) { return false; }
    var refs = dec.referencias instanceof Array ? dec.referencias : [];
    for (i = 0; i < refs.length; i++) {
      if (id && texto(refs[i] && refs[i].id) === id) { return true; }
      if (nome && texto(refs[i] && refs[i].nome) === nome) { return true; }
    }
    var seqs = dec.sequencias instanceof Array ? dec.sequencias : [];
    for (i = 0; i < seqs.length; i++) { if (nome && texto(seqs[i]) === nome) { return true; } }
    return false;
  }
  // «do plugin» = ST registrada OU a EDIÇÃO legada («DECUPA.VIDEO ▸ EDIÇÃO A»),
  // que o setup cria vazia com as configs do projeto — bancada, não acervo
  function ehDoPlugin(alvo) { return ehST(idDe(alvo)) || ehNomeEdicaoVibe(nomeDe(alvo)); }
  function origemDe(id) {
    var r = registro(id);
    return r ? (texto(r.idOrigem) || texto(id)) : texto(id);
  }
  function mesmaFamilia(a, b) {
    a = texto(a); b = texto(b);
    if (!a || !b) { return false; }
    if (a === b) { return true; }
    return origemDe(a) === origemDe(b);
  }
  function familiaDe(id) {
    var o = origemDe(id), lista = secao().porOrigem[o];
    return { origemId: o, ids: [o].concat(lista instanceof Array ? lista.slice() : []) };
  }
  function stsDaOrigem(origemId) {
    origemId = texto(origemId);
    var s = secao(), ids = s.porOrigem[origemId], out = [], i, r;
    ids = ids instanceof Array ? ids : [];
    for (i = 0; i < ids.length; i++) {
      r = s.byId[texto(ids[i])];
      if (r && texto(r.idST || r.id)) { out.push(copiar(r)); }
    }
    out.sort(function (x, y) { return texto(x.criadaEm) < texto(y.criadaEm) ? -1 : (texto(x.criadaEm) > texto(y.criadaEm) ? 1 : 0); });
    return out;
  }
  function registroDaOrigem(origemId) {
    var sts = stsDaOrigem(origemId);
    return sts.length ? sts[sts.length - 1] : null;
  }
  function registrar(dados) {
    dados = dados || {};
    var id = texto(dados.idST || dados.id), origemId = texto(dados.idOrigem || dados.origemId);
    if (!id) { throw new Error("a sequência de trabalho precisa de identidade"); }
    var s = secao(), byId = {}, porOrigem = {}, lista;
    byId[id] = {
      idST: id, nome: texto(dados.nome), idOrigem: origemId, nomeOrigem: texto(dados.nomeOrigem || dados.origemNome),
      criadaEm: texto(dados.criadaEm) || new Date().toISOString(),
      // o snapshot do Diretor é POR ORIGEM (modelo consolidado §5): a ST aponta
      snapshotId: texto(dados.snapshotId) || (origemId ? "origem_" + origemId : "seq_" + id),
      modeloId: texto(dados.modeloId) || origemId,
      formato: formatoDe(dados.formato),
      selecaoRef: dados.selecaoRef && typeof dados.selecaoRef === "object" ? copiar(dados.selecaoRef) : null,
      ideiaEditPlanId: "", ideiaEm: ""
    };
    if (origemId) {
      lista = (s.porOrigem[origemId] instanceof Array) ? s.porOrigem[origemId].slice() : [];
      if (lista.indexOf(id) < 0) { lista.push(id); }
      porOrigem[origemId] = lista;
    }
    gravar({ byId: byId, porOrigem: porOrigem });
    return copiar(byId[id]);
  }
  // o recibo do host (ponte.duplicarSeq) vira registro; extra = {origem, modeloId, formato, selecaoRef}
  function registrarDuplicata(dup, extra) {
    extra = extra || {};
    if (!dup || !texto(dup.id)) { return null; }
    var origem = extra.origem || {};
    var fmt = dup.formato && dup.formato.depois ? dup.formato.depois : (extra.formato || {});
    return registrar({ idST: dup.id, nome: dup.nome, idOrigem: texto(origem.id) || texto(dup.origemId),
      nomeOrigem: texto(origem.nome) || texto(dup.origemNome), modeloId: extra.modeloId,
      formato: fmt, selecaoRef: extra.selecaoRef || null });
  }
  function marcarIdeia(idST, editPlanId) {
    idST = texto(idST);
    if (!idST || !registro(idST)) { return false; }
    var byId = {};
    byId[idST] = { ideiaEditPlanId: texto(editPlanId) || "sim", ideiaEm: new Date().toISOString() };
    gravar({ byId: byId });
    return true;
  }
  // capacidade do host pra mudar o fps de uma cópia — medida pelo probe
  // (tools/aceite/st_fps_probe.js → criarProbeFps). estado: "clone" (o clone
  // aceita), "vazia" (só sequência nova aceita), "nao" (não dá) ou null (nunca medido)
  function capacidadeFps() {
    var p = projeto(), ws = (p && p.workSequences) || {}, c = ws.capacidadeFps;
    return (c && typeof c === "object" && texto(c.estado)) ? copiar(c) : null;
  }
  function registrarCapacidadeFps(rel) {
    rel = rel || {};
    var rec = texto(rel.recomendacao || rel.estado || "nao"), estado = "nao", via = "";
    if (rec.indexOf("clone:") === 0) { estado = "clone"; via = rec.slice(6); }
    else if (rec.indexOf("vazia:") === 0) { estado = "vazia"; via = rec.slice(6); }
    else if (rec.indexOf("qe:") === 0) { estado = "nao"; via = rec; }
    else if (rec === "clone" || rec === "vazia") { estado = rec; }
    var cap = { estado: estado, via: via, fpsPedido: Number(rel.fpsPedido) || 0,
      hostFps: Number(rel.origem && rel.origem.fps) || 0, medidoEm: new Date().toISOString() };
    gravar({ capacidadeFps: cap });
    return cap;
  }
  // a rota que a criação deve pedir ao host pra este formato
  function rotaPara(formato, origemFormato) {
    var f = formatoDe(formato), o = formatoDe(origemFormato), cap = capacidadeFps();
    var mudaFps = f.fps > 0 && o.fps > 0 && Math.abs(f.fps - o.fps) > 0.01;
    if (!mudaFps) { return ""; }
    if (cap && cap.estado === "vazia") { return "vazia"; }
    if (!cap) { return "auto"; }   // nunca medido: clone e, se o fps não pegar, vazia
    return "";
  }
  function lembrarFormato(origemFormato, escolha) {
    gravar({ ultimoFormato: { origemFormato: formatoDe(origemFormato),
      escolha: { preset: texto(escolha.preset), w: escolha.w, h: escolha.h, fps: escolha.fps,
        fpsPreset: texto(escolha.fpsPreset) }, em: new Date().toISOString() } });
  }

  // ================================================================
  //  host (via VIBE.ponte)
  // ================================================================
  function ponte() { return VIBE.ponte || {}; }
  function inspecionar(id) {
    var p = ponte();
    if (!p.inspecionarSeq) { return Promise.resolve(null); }
    return Promise.resolve(p.inspecionarSeq(id)).then(null, function () { return null; });
  }
  function ativar(st) {
    var p = ponte();
    if (!p.ativarSeq) { return Promise.resolve(st); }
    return Promise.resolve(p.ativarSeq({ id: st.id, nome: st.nome })).then(function () { return st; }, function () { return st; });
  }
  // a seleção da ORIGEM é referência (congelada em disco); sem seleção não é erro
  function capturarReferencia(origemId) {
    var p = ponte();
    if (!p.capturarSelecaoTimeline) { return Promise.resolve(null); }
    return Promise.resolve(p.capturarSelecaoTimeline(origemId)).then(function (foto) {
      if (!foto || !foto.caminho) { return null; }
      return { caminho: texto(foto.caminho), total: Number(foto.total) || 0,
        sequenceId: texto(foto.sequenceId), sequenceName: texto(foto.sequenceName),
        capturadaEm: new Date().toISOString() };
    }, function () { return null; });
  }
  function toast(msg, tipo) {
    try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, tipo || "ok"); } } catch (e) {}
  }
  // depois da troca o coordenador de sequência precisa esquecer a ação presa
  // na origem e refotografar — senão a próxima mutação cai na sequência velha
  function refrescarContexto() {
    var sc = VIBE.sequenceContext;
    if (!sc) { return Promise.resolve(null); }
    try { if (sc.encerrarAcao) { sc.encerrarAcao(null); } } catch (e1) {}
    try { if (sc.fotografar) { return Promise.resolve(sc.fotografar("sequência de trabalho")).then(null, function () { return null; }); } }
    catch (e2) {}
    return Promise.resolve(null);
  }

  // ================================================================
  //  popup de formato — caixa modal da casa (.modalbg), por cima de tudo,
  //  no padrão visual do Grading (blocos, rótulos em caixa-alta, inputs
  //  escuros alinhados à direita, chip «on» azul)
  // ================================================================
  function cssPopup() {
    if (typeof document === "undefined" || !document.createElement) { return; }
    try { if (document.getElementById && document.getElementById("st-css")) { return; } } catch (e0) {}
    var e = document.createElement("style");
    e.id = "st-css";
    e.textContent = [
      ".modal.st-modal{max-width:372px}",
      // linha de botões = padrão do painel (cancelar | Criar lado a lado); um override com flex:0 0 auto
      // empurrava o «cancelar» pra fora do modal (fantasma clicável em x<0)
      ".st-popup{display:flex;flex-direction:column;gap:12px}",
      ".st-contexto{margin:0;font-size:11px;color:var(--mut2,#8a8a8f);line-height:1.4;",
      "overflow-wrap:anywhere}",
      ".st-bloco{border:1px solid var(--linha2,#2a2a32);border-radius:8px;padding:10px;",
      "display:flex;flex-direction:column;gap:8px}",
      ".st-rotulo{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;",
      "color:var(--mut2,#8a8a8f)}",
      ".st-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}",
      ".st-grid-fps{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}",
      ".st-chip{display:flex;align-items:center;gap:7px;min-width:0;width:100%;box-sizing:border-box;",
      "padding:6px 9px;border:1px solid var(--linha2,#2a2a32);border-radius:8px;background:var(--bg2,#101013);",
      "color:var(--txt,#ccc);font:inherit;font-size:11px;text-align:left;cursor:pointer;",
      "transition:border-color .14s ease,color .14s ease,background .14s ease}",
      ".st-chip:hover{border-color:var(--mut,#777);color:var(--txt-tit,#eee);background:rgba(255,255,255,.06)}",
      ".st-chip.on{background:#2b4a7a;border-color:#7ab0ff;color:#fff}",
      ".st-chip[disabled]{opacity:.45;cursor:default}",
      ".st-chip .st-ico{flex:0 0 auto;font-size:15px;line-height:1;opacity:.85}",
      ".st-chip .st-chip-txt{display:flex;flex-direction:column;min-width:0;line-height:1.2}",
      ".st-chip .st-chip-txt b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".st-chip .st-chip-txt small{font-size:10px;opacity:.75;white-space:nowrap}",
      ".st-chip-fps{justify-content:center;padding:6px 4px;text-align:center}",
      ".st-custom{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:end}",
      ".st-campo{display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--txt,#ccc)}",
      ".st-campo>span{font-size:11px;opacity:.9}",
      ".st-num{width:100%;box-sizing:border-box;background:var(--bg2,#101013);color:var(--txt-tit,#eee);",
      "border:1px solid var(--linha2,#2a2a32);border-radius:6px;padding:5px 8px;font:inherit;font-size:12px;",
      "text-align:right;outline:none}",
      ".st-num:focus{border-color:#7ab0ff}",
      ".st-num.st-nome{text-align:left}",
      ".st-x{padding-bottom:6px;color:var(--mut2,#8a8a8f);font-size:13px}",
      ".st-fps-linha{display:grid;grid-template-columns:1fr 64px;gap:8px;align-items:end}",
      ".st-outro>span{text-align:right}",
      ".st-resumo{margin:0;font-size:12px;color:var(--txt-tit,#eee);font-weight:600;line-height:1.4}",
      ".st-erro{margin:0;font-size:11px;color:var(--ouro,#e8b84b);line-height:1.4}",
      ".st-aviso-fps{margin:0;font-size:11px;color:var(--ouro,#e8b84b);line-height:1.4}"
    ].join("");
    try { document.head.appendChild(e); } catch (e1) { try { document.body.appendChild(e); } catch (e2) {} }
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (txt != null) { e.textContent = String(txt); }
    return e;
  }
  function iconeOrientacao(w, h) {
    if (w > 0 && h > 0 && w === h) { return "\u25A2"; }      // ▢ quadrado
    if (h > w) { return "\u25AF"; }                              // ▯ vertical
    return "\u25AD";                                             // ▭ horizontal
  }
  function chipPreset(preset, fo, aoClicar) {
    var b = el("button", "st-chip");
    b.setAttribute("type", "button");
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("data-preset", preset.id);
    var w = preset.id === "original" ? fo.w : preset.w, h = preset.id === "original" ? fo.h : preset.h;
    b.appendChild(el("span", "st-ico", iconeOrientacao(w, h)));
    var txt = el("span", "st-chip-txt");
    var nome = preset.rotulo.replace(/\s*\d+×\d+.*$/, "");
    txt.appendChild(el("b", null, nome));
    txt.appendChild(el("small", null, w + "×" + h));
    b.appendChild(txt);
    b.addEventListener("click", aoClicar);
    return b;
  }
  function chipFps(rotulo, valor, aoClicar) {
    var b = el("button", "st-chip st-chip-fps", rotulo);
    b.setAttribute("type", "button");
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("data-fps", String(valor));
    b.addEventListener("click", aoClicar);
    return b;
  }
  function campo(rotulo, valor, aoDigitar, extraCls) {
    var wrap = el("label", "st-campo" + (extraCls ? " " + extraCls : ""));
    if (rotulo) { wrap.appendChild(el("span", null, rotulo)); }
    var inp = el("input", "st-num");
    inp.setAttribute("type", "text");
    inp.setAttribute("inputmode", "decimal");
    inp.value = String(valor == null ? "" : valor);
    inp.addEventListener("input", function () { aoDigitar(inp.value); });
    inp.addEventListener("change", function () { aoDigitar(inp.value); });
    wrap.appendChild(inp);
    wrap._input = inp;
    return wrap;
  }
  function ligar(b, on) {
    var base = b.className.replace(/\s*\bon\b/g, "");
    b.className = on ? base + " on" : base;
    b.setAttribute("aria-pressed", on ? "true" : "false");
  }
  // monta o corpo do modal a partir da máquina de estado; devolve {el, form, pintar}
  function corpoFormato(form, origem) {
    cssPopup();
    var raiz = el("div", "st-popup");
    var fo = form.origem();
    raiz.appendChild(el("p", "st-contexto", "A partir de «" + texto(origem.nome) + "» · " + fo.w + "×" + fo.h +
      " · " + fpsTxt(fo.fps) + " fps — a original fica intacta"));

    // bloco 1: orientação e resolução
    var b1 = el("div", "st-bloco");
    b1.appendChild(el("div", "st-rotulo", "Orientação e resolução"));
    var grid = el("div", "st-grid"), chipsPre = {}, i;
    for (i = 0; i < PRESETS.length; i++) {
      (function (p) {
        chipsPre[p.id] = chipPreset(p, fo, function () { form.tocar(); form.escolherPreset(p.id); pintar(); });
        grid.appendChild(chipsPre[p.id]);
      })(PRESETS[i]);
    }
    b1.appendChild(grid);
    b1.appendChild(el("div", "st-rotulo", "Personalizado"));
    var custom = el("div", "st-custom");
    var cw = campo("Largura", form.estado().w, function (v) { form.tocar(); form.digitarLado("w", v); pintar(); });
    var ch = campo("Altura", form.estado().h, function (v) { form.tocar(); form.digitarLado("h", v); pintar(); });
    custom.appendChild(cw); custom.appendChild(el("span", "st-x", "×")); custom.appendChild(ch);
    b1.appendChild(custom);
    raiz.appendChild(b1);

    // bloco 2: fps
    var b2 = el("div", "st-bloco");
    b2.appendChild(el("div", "st-rotulo", "Quadros por segundo"));
    var linhaFps = el("div", "st-fps-linha"), gridFps = el("div", "st-grid-fps"), chipsFps = {};
    var travado = form.fpsTravado();
    chipsFps.original = chipFps("igual (" + fpsTxt(fo.fps) + ")", "original", function () { form.tocar(); form.escolherFps("original"); pintar(); });
    gridFps.appendChild(chipsFps.original);
    for (i = 0; i < FPS_CHIPS.length; i++) {
      (function (v) {
        chipsFps[String(v)] = chipFps(fpsTxt(v), v, function () { form.tocar(); form.escolherFps(v); pintar(); });
        gridFps.appendChild(chipsFps[String(v)]);
      })(FPS_CHIPS[i]);
    }
    linhaFps.appendChild(gridFps);
    var cf = campo("outro", chipFpsAceso(form.estado()) ? "" : fpsTxt(form.estado().fps), function (v) { form.tocar(); form.digitarFps(v); pintar(); }, "st-outro");
    linhaFps.appendChild(cf);
    b2.appendChild(linhaFps);
    var avisoFps = el("p", "st-aviso-fps", "");
    if (travado) {
      avisoFps.textContent = "O Premiere não deixa mudar o fps de uma cópia — a sequência nasce em " + fpsTxt(fo.fps) + " fps (igual à original).";
      var k;
      for (k in chipsFps) { if (chipsFps.hasOwnProperty(k)) { chipsFps[k].setAttribute("disabled", "disabled"); } }
      cf._input.setAttribute("disabled", "disabled");
    } else { avisoFps.style.display = "none"; }
    b2.appendChild(avisoFps);
    raiz.appendChild(b2);

    // bloco 3: nome (já preenchido; placeholder só se vazio)
    var b3 = el("div", "st-bloco");
    b3.appendChild(el("div", "st-rotulo", "Nome da sequência"));
    var cn = campo("", form.estado().nome, function (v) { form.digitarNome(v); pintar(); }, "st-nome-campo");
    cn._input.className = "st-num st-nome";
    cn._input.setAttribute("placeholder", "nome da sequência de trabalho");
    cn._input.setAttribute("inputmode", "text");
    b3.appendChild(cn);
    raiz.appendChild(b3);

    // rodapé: resumo em destaque + erro (escondido até a pessoa mexer / clicar em Criar)
    var resumoEl = el("p", "st-resumo", "");
    var erroEl = el("p", "st-erro", "");
    raiz.appendChild(resumoEl);
    raiz.appendChild(erroEl);

    function chipFpsAceso(s) {
      if (s.fpsPreset === "original") { return true; }
      for (var j = 0; j < FPS_CHIPS.length; j++) { if (Math.abs(FPS_CHIPS[j] - s.fps) < 0.01) { return true; } }
      return false;
    }
    function pintar() {
      var s = form.estado(), k;
      for (k in chipsPre) { if (chipsPre.hasOwnProperty(k)) { ligar(chipsPre[k], s.preset === k); } }
      for (k in chipsFps) {
        if (chipsFps.hasOwnProperty(k)) {
          ligar(chipsFps[k], (k === "original") ? s.fpsPreset === "original" :
            (s.fpsPreset !== "original" && Math.abs(Number(k) - s.fps) < 0.01));
        }
      }
      if (String(cw._input.value) !== String(s.w)) { cw._input.value = String(s.w); }
      if (String(ch._input.value) !== String(s.h)) { ch._input.value = String(s.h); }
      // «outro» fica vazio enquanto um chip está aceso; nunca mexe no campo que a pessoa está digitando
      var fpsAtual = fpsTxt(s.fps), outroAtual = String(cf._input.value).replace(".", ",");
      var focado = document.activeElement === cf._input;
      if (!focado) {
        if (chipFpsAceso(s)) { if (outroAtual !== "" && outroAtual !== fpsAtual) { cf._input.value = ""; } }
        else if (outroAtual !== fpsAtual) { cf._input.value = fpsAtual; }
      }
      resumoEl.textContent = form.resumo();
      var v = form.validar();
      var mostra = !v.ok && form.mostraErro();
      erroEl.textContent = mostra ? v.erros.join(" · ") : "";
      erroEl.style.display = mostra ? "" : "none";
    }
    pintar();
    return { el: raiz, form: form, pintar: pintar };
  }
  // Promise<escolha|null>. null = cancelou: NADA é criado e o gesto que pediu a ST não segue.
  function perguntarFormato(origem, opts) {
    opts = opts || {};
    origem = origem || {};
    var fo = formatoDe(origem);
    var pronto = (fo.w > 0 && fo.h > 0 && fo.fps > 0) ? Promise.resolve(fo)
      : inspecionar(origem.id).then(function (insp) { return formatoDe(insp || fo); });
    return pronto.then(function (formatoOrigem) {
      if (!(formatoOrigem.w > 0 && formatoOrigem.h > 0 && formatoOrigem.fps > 0)) {
        formatoOrigem = { w: formatoOrigem.w || 1920, h: formatoOrigem.h || 1080, fps: formatoOrigem.fps || 29.97 };
      }
      var cap = capacidadeFps();
      var nomeSug = texto(opts.nomeSugerido);
      if (!nomeSug) {
        // chamado sem sugestão (Livre/teste): próxima letra livre entre as STs já registradas
        var by = secao().byId, nomes = [], kb;
        for (kb in by) { if (by.hasOwnProperty(kb) && by[kb] && by[kb].nome) { nomes.push(String(by[kb].nome)); } }
        nomeSug = nomeST(origem.nome, proximaLetraLivre(origem.nome, nomes));
      }
      var form = formularioFormato(formatoOrigem, secao().ultimoFormato, nomeSug,
        { fpsTravado: !!(cap && cap.estado === "nao") });
      if (!VIBE.ui || !VIBE.ui.modal || typeof document === "undefined") {
        // sem UI (painel sem ui.js / teste): segue com «igual à original»
        var v0 = form.validar();
        return v0.ok ? form.resultado() : null;
      }
      return new Promise(function (resolver) {
        var corpo = corpoFormato(form, { id: origem.id, nome: origem.nome });
        var handle = VIBE.ui.modal({
          titulo: opts.titulo || ("Nova sequência de trabalho a partir de «" + texto(origem.nome) + "»"),
          familia: opts.familia || "vio",
          corpoEl: corpo.el,
          ok: "Criar sequência", cancelar: "cancelar",
          unico: CHAVE_MODAL,
          validarOk: function () {
            form.tentarCriar();
            var v = form.validar();
            corpo.pintar();
            if (!v.ok) { toast("Confira o formato: " + v.erros.join(" · "), "erro"); return false; }
            return true;
          },
          aoOk: function () {
            var r = form.resultado();
            try { lembrarFormato(formatoOrigem, r); } catch (eLembrar) {}
            resolver(r);
          },
          aoCancelar: function () { resolver(null); }
        });
        // a caixa ganha a marca do módulo (largura e botões à direita, como no Grading)
        try {
          var caixa = handle && handle.el && handle.el.firstChild;
          if (caixa && caixa.className != null) { caixa.className = String(caixa.className) + " st-modal"; }
        } catch (eMarca) {}
      });
    });
  }

  // ================================================================
  //  fluxos
  // ================================================================
  // Onde a próxima IDEIA (Diretor) deve cair, a partir da sequência ATIVA:
  // {origem, reutilizar (ST viva, sem ideia e vazia de vídeo) | null,
  //  modelo (ST mais recente da origem — configs+música+grade — ou a origem),
  //  base (nome sem sufixo), nomes (do projeto), ativaEhST}
  function alvoParaIdeia(ativa) {
    var id = idDe(ativa), nome = nomeDe(ativa), p = ponte();
    if (!id) { return Promise.reject(new Error("Abra uma sequência no Premiere e tente de novo.")); }
    var reg = registro(id);
    var origem = reg ? { id: texto(reg.idOrigem) || id, nome: texto(reg.nomeOrigem) || nome } : { id: id, nome: nome };
    return Promise.resolve(p.listarSeqs ? p.listarSeqs() : { seqs: [] }).then(function (info) {
      var seqs = (info && info.seqs instanceof Array) ? info.seqs : [], vivas = {}, nomes = [], i;
      for (i = 0; i < seqs.length; i++) {
        vivas[texto(seqs[i].id)] = texto(seqs[i].nome);
        nomes.push(texto(seqs[i].nome));
      }
      if (vivas[origem.id]) { origem.nome = vivas[origem.id]; }
      var sts = [], todas = stsDaOrigem(origem.id);
      for (i = 0; i < todas.length; i++) {
        if (vivas[todas[i].idST]) { todas[i].nome = vivas[todas[i].idST]; sts.push(todas[i]); }
      }
      var modelo = sts.length ? { id: sts[sts.length - 1].idST, nome: sts[sts.length - 1].nome, ehST: true }
        : { id: origem.id, nome: origem.nome, ehST: false };
      if (reg && vivas[id]) { modelo = { id: id, nome: vivas[id], ehST: true }; }
      var candidatas = [], k;
      if (reg && vivas[id]) { candidatas.push({ idST: id, nome: vivas[id], ideiaEditPlanId: reg.ideiaEditPlanId }); }
      for (k = sts.length - 1; k >= 0; k--) { if (sts[k].idST !== id) { candidatas.push(sts[k]); } }
      function tentar(j) {
        if (j >= candidatas.length) { return Promise.resolve(null); }
        var st = candidatas[j];
        if (texto(st.ideiaEditPlanId)) { return tentar(j + 1); }
        return inspecionar(st.idST).then(function (insp) {
          if (insp && Number(insp.clipsVideo) === 0) {
            return { id: st.idST, nome: st.nome, formato: formatoDe(insp) };
          }
          return tentar(j + 1);
        });
      }
      return tentar(0).then(function (reutilizar) {
        return inspecionar(modelo.id).then(function (insp) {
          modelo.formato = formatoDe(insp || {});
          return { origem: origem, reutilizar: reutilizar, modelo: modelo, base: nomeBase(origem.nome),
            nomes: nomes, ativaEhST: !!reg };
        });
      });
    });
  }

  // cria a ST no host, registra, lembra o formato e avisa. opts = {origem,
  // modeloId, nome, formato (escolha), selecaoRef}
  function criar(opts) {
    opts = opts || {};
    var p = ponte(), origem = opts.origem || {};
    var vn = nomeValido(opts.nome);
    if (!vn.ok) { return Promise.reject(new Error(vn.erros[0])); }
    if (!p.duplicarSeq) { return Promise.reject(new Error("A ponte com o Premiere não carregou.")); }
    var fmt = formatoDe(opts.formato);
    // rota pro host: "" clone · "vazia" (só sequência nova aceita o fps) · "auto" (nunca medido)
    fmt.rota = texto(opts.formato && opts.formato.rota) || rotaPara(fmt, opts.formatoOrigem || {});
    return Promise.resolve(p.duplicarSeq(texto(opts.modeloId) || texto(origem.id), vn.nome, fmt)).then(function (dup) {
      if (!dup || !texto(dup.id)) { throw new Error("não consegui criar a sequência de trabalho"); }
      var reg = registrarDuplicata(dup, { origem: origem, modeloId: opts.modeloId, formato: fmt, selecaoRef: opts.selecaoRef || null });
      var st = { id: texto(dup.id), nome: texto(dup.nome) || vn.nome, origemId: texto(origem.id), origemNome: texto(origem.nome),
        formato: reg ? reg.formato : fmt, aberta: dup.aberta === true, ativaId: texto(dup.ativaId), ativaNome: texto(dup.ativaNome),
        rota: texto(dup.rota) || "clone" };
      // recibo honesto: o que o host NÃO aceitou vira aviso leigo (nunca finge)
      if (dup.formato && dup.formato.aviso) { toast("Formato: " + dup.formato.aviso + ".", "info"); }
      return refrescarContexto().then(function () { return st; });
    });
  }
  function fraseCriada(st, origem) {
    return "Criei «" + texto(st.nome) + "» a partir de «" + texto(origem.nome) + "» — a original fica intacta.";
  }

  // Assistente de música/grade (grade.js via fluxo.edicaoPronta): garante que
  // a mutação vai numa ST. ctx = {sequenceID|id, nome, w, h, fps}.
  // Resolve {trocou, criada, cancelado, st:{id,nome}, origem:{id,nome}}.
  function garantirParaMusica(ctx, opts) {
    opts = opts || {};
    var id = idDe(ctx), nome = nomeDe(ctx);
    if (!id) { return Promise.reject(new Error("Abra uma sequência no Premiere e tente de novo.")); }
    var reg = registro(id);
    if (reg || ehNomeEdicaoVibe(nome)) {
      return Promise.resolve({ trocou: false, criada: false, cancelado: false, st: { id: id, nome: nome },
        origem: reg ? { id: texto(reg.idOrigem) || id, nome: texto(reg.nomeOrigem) || nome } : { id: id, nome: nome } });
    }
    return alvoParaIdeia({ id: id, nome: nome }).then(function (plano) {
      if (plano.reutilizar) {
        return ativar(plano.reutilizar).then(function () {
          return refrescarContexto().then(function () {
            toast("Trabalhando em «" + plano.reutilizar.nome + "» (a partir de «" + plano.origem.nome + "») — a original fica intacta.", "info");
            return { trocou: true, criada: false, cancelado: false, st: { id: plano.reutilizar.id, nome: plano.reutilizar.nome }, origem: plano.origem };
          });
        });
      }
      var fmtOrigem = formatoDe(ctx);
      if (!(fmtOrigem.w > 0 && fmtOrigem.h > 0 && fmtOrigem.fps > 0)) { fmtOrigem = plano.modelo.formato || fmtOrigem; }
      var nomeSugerido = nomeST(plano.base, proximaLetraLivre(plano.base, plano.nomes));
      var escolhaP = opts.perguntar === false ? Promise.resolve(escolhaIgual(fmtOrigem, nomeSugerido))
        : perguntarFormato({ id: plano.origem.id, nome: plano.origem.nome, w: fmtOrigem.w, h: fmtOrigem.h, fps: fmtOrigem.fps },
            { nomeSugerido: nomeSugerido });
      return escolhaP.then(function (escolha) {
        if (!escolha) { return { trocou: false, criada: false, cancelado: true, st: null, origem: plano.origem }; }
        return capturarReferencia(plano.origem.id).then(function (ref) {
          return criar({ origem: plano.origem, modeloId: plano.origem.id, nome: escolha.nome, formato: escolha,
              formatoOrigem: fmtOrigem, selecaoRef: ref })
            .then(function (st) {
              toast(fraseCriada(st, plano.origem), "ok");
              return { trocou: true, criada: true, cancelado: false, st: { id: st.id, nome: st.nome }, origem: plano.origem };
            });
        });
      });
    });
  }

  // ST corrente de uma sequência (a própria, se for ST; senão a mais recente
  // da origem) — síncrono, pra leituras (onde a grade mora) sem criar nada
  // qual sequência está ABERTA agora (leitura síncrona, sem tocar no host):
  // é o único jeito de a frase do card falar da ST em que o editor está
  function idAtivo() {
    try {
      var sc = VIBE.sequenceContext;
      var c = (sc && sc.atual) ? sc.atual() : null;
      return texto(c && (c.sequenceID || c.sequenceId || c.id));
    } catch (e) { return ""; }
  }
  function stCorrente(id) {
    id = texto(id);
    var r = registro(id);
    if (r) { return { id: id, nome: texto(r.nome), origemId: texto(r.idOrigem), origemNome: texto(r.nomeOrigem) }; }
    // Aceite S4 (26/08): a origem tinha QUATRO STs e a frase do card apontava
    // pra penúltima. «Mais recente por criadaEm» é um bom padrão, mas quando o
    // editor está DENTRO de uma ST desta origem a resposta certa é essa — é
    // nela que a música e a grade estão entrando.
    var ativa = registro(idAtivo());
    if (ativa && texto(ativa.idOrigem) === id) {
      return { id: texto(ativa.idST || idAtivo()), nome: texto(ativa.nome), origemId: id,
        origemNome: texto(ativa.nomeOrigem) };
    }
    var ult = registroDaOrigem(id);
    return ult ? { id: texto(ult.idST), nome: texto(ult.nome), origemId: id, origemNome: texto(ult.nomeOrigem) } : null;
  }
  // o texto stateful do card: em qual sequência se trabalha e de qual origem
  function fraseTrabalho(id) {
    var st = stCorrente(id);
    if (!st) { return ""; }
    if (st.id === texto(id)) { return "Trabalhando em «" + st.nome + "»" + (st.origemNome ? " (a partir de «" + st.origemNome + "»)" : ""); }
    return "A grade e a música desta origem moram em «" + st.nome + "»";
  }

  VIBE.sequenciaTrabalho = {
    PRESETS: PRESETS, FPS_CHIPS: FPS_CHIPS, LIMITES: LIMITES,
    nomeBase: nomeBase, temSufixoIdeia: temSufixoIdeia, nomeST: nomeST, letra: letra,
    proximaLetraLivre: proximaLetraLivre,
    ehNomeDecupagem: ehNomeDecupagem, ehNomeEdicaoVibe: ehNomeEdicaoVibe,
    formatoDe: formatoDe, mesmoFormato: mesmoFormato, validarFormato: validarFormato,
    formatoInicial: formatoInicial, formularioFormato: formularioFormato, fpsTxt: fpsTxt,
    escolhaIgual: escolhaIgual,
    registro: registro, ehST: ehST, ehDecupagem: ehDecupagem, ehDoPlugin: ehDoPlugin,
    origemDe: origemDe, mesmaFamilia: mesmaFamilia, familiaDe: familiaDe,
    stsDaOrigem: stsDaOrigem, registroDaOrigem: registroDaOrigem, stCorrente: stCorrente,
    registrar: registrar, registrarDuplicata: registrarDuplicata, marcarIdeia: marcarIdeia,
    lembrarFormato: lembrarFormato, capacidadeFps: capacidadeFps, registrarCapacidadeFps: registrarCapacidadeFps,
    rotaPara: rotaPara,
    perguntarFormato: perguntarFormato, alvoParaIdeia: alvoParaIdeia, criar: criar,
    garantirParaMusica: garantirParaMusica, capturarReferencia: capturarReferencia,
    fraseCriada: fraseCriada, fraseTrabalho: fraseTrabalho,
    _corpoFormato: corpoFormato
  };
})();
