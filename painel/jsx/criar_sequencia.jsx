#target premierepro
/*
 * criar_sequencia.jsx — apoio da Estação 0 "Começar" (DECUPA.VIDEO v4).
 *  - criarSequencia(nome, w, h, fps)     cria uma sequência vazia (QE DOM)
 *  - scanMaterialSelecao()               varre os clipes SELECIONADOS (nº, duração,
 *                                        resoluções, fps, câmeras) pro Passo 1
 *  - dispararProxiesNativos()            SEMPRE fluxo nativo do Premiere/Media Encoder;
 *                                        se a API não permitir, devolve instrução leiga.
 *
 * ES3 (ExtendScript). Retorna sempre string "OK ..." / "ERRO ...". JSON via _csJson().
 * Helpers com sufixo CS pra não colidir com editar.jsx/coletar.jsx no mesmo $.global.
 * Trechos que dependem de API do host sem como testar aqui: marcados // SPIKE.
 */

var TICKS_POR_S_CS = 254016000000;

function _csJson(o) {
    if (o === null || o === undefined) { return "null"; }
    // NaN/Infinity não são JSON: um número podre em um campo derruba o
    // JSON.parse do painel inteiro e a resposta boa some (mesmo motivo do
    // _json de editar.jsx). Não-finito vira null.
    if (typeof o === "number") { return isFinite(o) ? String(o) : "null"; }
    if (typeof o === "boolean") { return String(o); }
    if (typeof o === "string") {
        return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"';
    }
    if (o instanceof Array) {
        var a = [];
        for (var i = 0; i < o.length; i++) { a.push(_csJson(o[i])); }
        return "[" + a.join(",") + "]";
    }
    var p = [];
    for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _csJson(o[k])); } }
    return "{" + p.join(",") + "}";
}
function _csNum(x, d) { var v = parseFloat(x); return isNaN(v) ? (d || 0) : v; }
function _csInt(x, d) { var v = parseInt(x, 10); return isNaN(v) ? (d || 0) : v; }

/* ---------------- criar uma sequência vazia no formato pedido ---------------- */
/* Estratégia: cria uma sequência vazia (QE, preset default) e SOBRESCREVE a
   resolução/fps/PAR via getSettings()/setSettings() — assim serve qualquer
   combinação (H/V, 1080/4K/custom, fps do material) sem depender de um .sqpreset. */
function criarSequencia(nome, wStr, hStr, fpsStr) {
    nome = nome || "DECUPA_VIDEO_MASTER";
    var w = _csInt(wStr, 1920), h = _csInt(hStr, 1080), fps = _csNum(fpsStr, 29.97);
    if (!(w > 0) || !(h > 0)) { return "ERRO resolução inválida"; }
    if (!(fps > 0)) { fps = 29.97; }
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }

    // 0) compatibilidade legada: captura a seleção antes de criar, pois o helper
    //    preencherBrutosNaMae ainda pode ser chamado por consumidores antigos
    try {
        var _sel = app.project.getSelection ? app.project.getSelection() : null;
        var _ids = [];
        if (_sel && _sel.length) {
            for (var _i = 0; _i < _sel.length; _i++) {
                try { _ids.push(String(_sel[_i].nodeId)); } catch (eNid) {}
            }
        }
        $.global._vibeBrutosIds = _ids;
    } catch (eCap) { $.global._vibeBrutosIds = []; }

    // 1) criar sequência vazia
    var criada = false;
    try {
        app.enableQE();
        // SPIKE: qe.project.newSequence(nome, presetPath) — preset "" usa o default.
        qe.project.newSequence(nome, "");
        criada = true;
    } catch (e1) {
        try {
            // fallback DOM: createNewSequence(nome, idUnico) usa o último preset usado.
            app.project.createNewSequence(nome, nome + "_" + (new Date().getTime()));
            criada = true;
        } catch (e2) {
            return "ERRO não consegui criar a sequência (SPIKE new/createNewSequence): " + e2;
        }
    }
    if (!criada) { return "ERRO sequência não criada"; }

    // 2) achar a sequência recém-criada (ativa; senão por nome)
    var seq = null;
    try { seq = app.project.activeSequence; } catch (e3) {}
    if (!seq || (seq.name && seq.name !== nome)) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (app.project.sequences[s].name === nome) { seq = app.project.sequences[s]; break; }
            }
        } catch (e4) {}
    }
    if (!seq) { return "ERRO sequência criada mas não localizada"; }
    try { if (seq.name !== nome) { seq.name = nome; } } catch (eN) {}

    // 3) sobrescrever settings (resolução / fps / PAR)
    var aplicou = false, aviso = "";
    try {
        var st = seq.getSettings();
        try { st.videoFrameWidth = w; } catch (eW) {}
        try { st.videoFrameHeight = h; } catch (eH) {}
        try { st.videoPixelAspectRatio = 1.0; } catch (ePar) {}   // pixels quadrados
        var ticks = Math.round(TICKS_POR_S_CS / fps);
        try { st.videoFrameRate.ticks = String(ticks); }
        catch (eR) {
            try { var tf = new Time(); tf.ticks = String(ticks); st.videoFrameRate = tf; }
            catch (eR2) { aviso = "fps não aplicado via script"; }
        }
        seq.setSettings(st);
        aplicou = true;
    } catch (eS) {
        aviso = "sequência criada, mas não consegui gravar resolução/fps por script (SPIKE)";
    }

    // 4) ativar a sequência
    try { app.project.activeSequence = seq; } catch (eA) {}

    return "OK " + _csJson({ ok: true, nome: nome, w: w, h: h, fps: fps,
        settings_aplicadas: aplicou, aviso: aviso });
}

/* ---------------- scan do material selecionado (Passo 1) ---------------- */
/* Fonte primária = seleção do painel Projeto (app.project.getSelection()), pra a
   contagem bater com o que o dump joga na DECUPA_VIDEO_MASTER. Fallback defensivo =
   clipes selecionados na sequência ativa (comportamento antigo), pra não regredir
   caso getSelection() não exista/venha vazio. */
// contexto de scan compartilhado (seleção E bin): histogramas de fps/res/câmera
function _csCtxNovo() {
    return { resMap: {}, fpsMap: {}, cams: {}, lidoRes: { v: false }, lidoCam: { v: false } };
}
// lê fps/resolução/câmera de UM projectItem pros histogramas do ctx
function _csLerMeta(pi, ctx) {
    var f = 0;
    try {
        var fi = pi.getFootageInterpretation();
        if (fi && fi.frameRate) { f = Math.round(_csNum(fi.frameRate) * 100) / 100; }
    } catch (e4) {}
    if (f > 0) { var fk = String(f); ctx.fpsMap[fk] = (ctx.fpsMap[fk] || 0) + 1; }
    try {
        var meta = pi.getProjectColumnsMetadata ? pi.getProjectColumnsMetadata() : "";
        if (meta) {
            var cols = null;
            try { cols = eval("(" + meta + ")"); } catch (eM) { cols = null; }
            if (cols && cols.length) {
                for (var k = 0; k < cols.length; k++) {
                    var nomeCol = String(cols[k].ColumnName || cols[k].columnName || "");
                    var valCol = String(cols[k].ColumnValue || cols[k].columnValue || "");
                    var lc = nomeCol.toLowerCase();
                    if (!valCol) { continue; }
                    if (lc.indexOf("video info") >= 0 || lc.indexOf("image size") >= 0 ||
                        lc.indexOf("frame size") >= 0) {
                        var mm = /(\d{3,5})\s*[x×]\s*(\d{3,5})/.exec(valCol);
                        if (mm) {
                            var lab = mm[1] + "×" + mm[2];
                            ctx.resMap[lab] = (ctx.resMap[lab] || 0) + 1; ctx.lidoRes.v = true;
                        }
                    } else if (lc.indexOf("camera") >= 0 || lc.indexOf("model") >= 0 ||
                               lc.indexOf("make") >= 0) {
                        ctx.cams[valCol] = true; ctx.lidoCam.v = true;
                    }
                }
            }
        }
    } catch (e5) {}
}
function _csHisto(mapa, chaveNum) {
    var arr = [];
    for (var key in mapa) {
        if (!mapa.hasOwnProperty(key)) { continue; }
        if (chaveNum) { arr.push({ fps: _csNum(key), n: mapa[key] }); }
        else { arr.push({ label: key, n: mapa[key] }); }
    }
    arr.sort(function (a, b) { return b.n - a.n; });
    return arr;
}
function _csScanSaida(modo, n, dur, ctx) {
    var fpsArr = _csHisto(ctx.fpsMap, true);
    var resArr = _csHisto(ctx.resMap, false);
    var camArr = [];
    for (var cm in ctx.cams) { if (ctx.cams.hasOwnProperty(cm)) { camArr.push(cm); } }
    return {
        modo: modo, n: n, dur_s: Math.round(dur),
        resolucoes: resArr, fps: fpsArr, cameras: camArr,
        fps_dominante: (fpsArr.length ? fpsArr[0].fps : null),
        misto: (resArr.length > 1 || fpsArr.length > 1),
        leu_resolucao: ctx.lidoRes.v, leu_camera: ctx.lidoCam.v
    };
}

function scanMaterialSelecao() {
    var n = 0, dur = 0.0;
    var ctx = _csCtxNovo();
    function lerMetaCS(pi) { _csLerMeta(pi, ctx); }

    // fonte primária: itens selecionados no painel Projeto
    var itens = null;
    try { itens = app.project.getSelection ? app.project.getSelection() : null; } catch (eSel) { itens = null; }

    if (itens && itens.length) {
        for (var i = 0; i < itens.length; i++) {
            var pi = itens[i];
            var media = "";
            try { media = pi.getMediaPath(); } catch (e2) { media = ""; }
            if (!media) { continue; }   // bin / adjustment / grafico / still
            n++;
            try { dur += Math.max(0, pi.getOutPoint().seconds - pi.getInPoint().seconds); } catch (e3) {}
            lerMetaCS(pi);
        }
    } else {
        // fallback: clipes selecionados na sequência ativa (comportamento antigo)
        var seq = null;
        try { seq = app.project && app.project.activeSequence; } catch (eSeq) { seq = null; }
        if (!seq) { return "ERRO selecione os brutos no painel Projeto (ou clipes numa sequência)"; }
        for (var t = 0; t < seq.videoTracks.numTracks; t++) {
            var tr = seq.videoTracks[t];
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c];
                var selc = false;
                try { selc = cl.isSelected(); } catch (e) { selc = false; }
                if (!selc) { continue; }
                var pic = null;
                try { pic = cl.projectItem; } catch (ePi) { pic = null; }
                if (!pic) { continue; }
                var media2 = "";
                try { media2 = pic.getMediaPath(); } catch (e2b) { media2 = ""; }
                if (!media2) { continue; }
                n++;
                try { dur += Math.max(0, cl.outPoint.seconds - cl.inPoint.seconds); } catch (e3b) {}
                lerMetaCS(pic);
            }
        }
    }
    if (n === 0) { return "ERRO nenhum bruto selecionado (selecione os vídeos no painel Projeto)"; }
    return "OK " + _csJson(_csScanSaida("selecao", n, dur, ctx));
}

/* ---------------- compatibilidade legada: preencher uma sequência ---------------- */
/* O Preparar atual não chama este caminho: a decupagem lê da bin. Mantemos o
   helper para consumidores antigos. fonte: "selecao" | "pasta" | "bin". */
function _csVideosDaPasta(dir) {
    var out = [];
    try {
        var fo = new Folder(dir);
        if (fo.exists) {
            var files = fo.getFiles();
            var re = /\.(mp4|mov|mxf|avi|mkv|m4v|mts|m2ts|braw|r3d)$/i;
            for (var i = 0; i < files.length; i++) {
                var f = files[i];
                if ((f instanceof File) && re.test(f.name)) { out.push(f.fsName); }
            }
        }
    } catch (e) {}
    return out;
}
/* Rotulo curto de um corte do plano, pro editor saber DE QUAL a gente fala. */
function _csRotuloClip(c, indice) {
    var nome = "";
    try {
        nome = String(c.nome || c.src ||
            String(c.orig || "").replace(/\\/g, "/").split("/").pop() || "");
    } catch (e) { nome = ""; }
    var quando = "";
    try { quando = " em " + parseFloat(c.start).toFixed(1) + "s"; } catch (e2) {}
    return "#" + (indice + 1) + " " + nome + quando;
}
function _csFlatItens(item, acc) {
    try {
        for (var c = 0; c < item.children.numItems; c++) {
            var ch = item.children[c];
            acc.push(ch);
            if (ch.children && ch.children.numItems > 0) { _csFlatItens(ch, acc); }
        }
    } catch (e) {}
    return acc;
}
function _csIdsRaiz() {
    var acc = _csFlatItens(app.project.rootItem, []);
    var ids = {};
    for (var i = 0; i < acc.length; i++) {
        try { ids[acc[i].nodeId] = true; } catch (e) {}
    }
    return ids;
}
function _csNovosItens(antesIds) {
    var acc = _csFlatItens(app.project.rootItem, []);
    var novos = [];
    for (var i = 0; i < acc.length; i++) {
        var nid = null; try { nid = acc[i].nodeId; } catch (e) {}
        if (nid && !antesIds[nid]) { novos.push(acc[i]); }
    }
    return novos;
}

/* ---------------- bins: listar, escanear, importar pasta ---------------- */
/* A ORIGEM dos brutos passa a ser uma bin do painel Projeto (gravada no setup).
   Pasta do disco vira bin via importarPastaParaBin — um caminho só de coleta. */
function _csEhVideo(p) {
    return /\.(mp4|mov|mxf|avi|mkv|m4v|mts|m2ts|braw|r3d)$/i.test(String(p || ""));
}
function _csEhBin(it) {
    try {
        if (typeof ProjectItemType !== "undefined") { return it.type === ProjectItemType.BIN; }
    } catch (e) {}
    // fallback: só bins têm coleção children utilizável
    try { return !!(it.children && it.children.numItems >= 0 && !it.getMediaPath()); } catch (e2) {}
    try { return !!(it.children && it.children.numItems >= 0); } catch (e3) { return false; }
}
// Inventario de video em uma passagem. O scan reaproveita o caminho no cache
// compartilhado com proxies.jsx, sem uma segunda travessia da bin.
function _csInventarioVideoDaBin(bin, acc) {
    try {
        for (var c = 0; c < bin.children.numItems; c++) {
            var ch = bin.children[c];
            if (_csEhBin(ch)) { _csInventarioVideoDaBin(ch, acc); continue; }
            var m = ""; try { m = ch.getMediaPath(); } catch (eM) { m = ""; }
            if (m && _csEhVideo(m)) { acc.push({ item: ch, mediaPath: String(m) }); }
        }
    } catch (e) {}
    return acc;
}
function _csItensVideoDaBin(bin, acc) {
    var inv = _csInventarioVideoDaBin(bin, []);
    acc = acc || [];
    for (var i = 0; i < inv.length; i++) { acc.push(inv[i].item); }
    return acc;
}
function _csProjetoChave() {
    var id = "";
    try { id = String(app.project.documentID || ""); } catch (eD) {}
    if (!id) { try { id = String(app.project.path || ""); } catch (eP) {} }
    return id || "projeto-sem-id";
}
// Um DFS agrega cada clipe uma vez. O algoritmo antigo reabria todos os
// descendentes para cada bin ancestral e depois os percorria de novo na recursão.
function _csInventariarBins(root) {
    var out = [];
    function somar(bin, caminho, nivel) {
        var nome = ""; try { nome = String(bin.name); } catch (eN) { nome = ""; }
        var cam = caminho ? (caminho + " / " + nome) : nome;
        var nid = ""; try { nid = String(bin.nodeId); } catch (eI) { nid = ""; }
        var entrada = { nodeId: nid, nome: nome, caminho: cam, nivel: nivel, nVideos: 0, durS: 0 };
        out.push(entrada);
        var n = 0, dur = 0;
        try {
            for (var c = 0; c < bin.children.numItems; c++) {
                var ch = bin.children[c];
                if (_csEhBin(ch)) {
                    var sub = somar(ch, cam, nivel + 1);
                    n += sub.n; dur += sub.dur;
                    continue;
                }
                var media = ""; try { media = ch.getMediaPath(); } catch (eM) { media = ""; }
                if (!media || !_csEhVideo(media)) { continue; }
                n++;
                try { dur += Math.max(0, ch.getOutPoint().seconds - ch.getInPoint().seconds); } catch (eD) {}
            }
        } catch (e) {}
        entrada.nVideos = n; entrada.durS = Math.round(dur);
        return { n: n, dur: dur };
    }
    try {
        for (var i = 0; i < root.children.numItems; i++) {
            if (_csEhBin(root.children[i])) { somar(root.children[i], "", 0); }
        }
    } catch (eR) {}
    return out;
}
function listarBins() {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var bins = _csInventariarBins(app.project.rootItem);
    // WP4b: a bin selecionada no painel Projeto vem marcada (Premiere 2026:
    // app.getCurrentProjectViewSelection existe; app.project.getSelection nao)
    var selecionada = "";
    try {
        if (typeof app.getCurrentProjectViewSelection === "function") {
            var itens = app.getCurrentProjectViewSelection();
            if (itens && itens.length === 1 && _csEhBin(itens[0])) {
                selecionada = String(itens[0].nodeId || "");
            }
        }
    } catch (eSel) {}
    return "OK " + _csJson({ bins: bins, selecionada: selecionada });
}
function _csAcharBin(item, nodeId) {
    try {
        for (var c = 0; c < item.children.numItems; c++) {
            var ch = item.children[c];
            if (!_csEhBin(ch)) { continue; }
            var nid = ""; try { nid = String(ch.nodeId); } catch (eN) { nid = ""; }
            if (nid === nodeId) { return ch; }
            var achou = _csAcharBin(ch, nodeId);
            if (achou) { return achou; }
        }
    } catch (e) {}
    return null;
}
function _csBinPorNodeId(nodeId) {
    nodeId = String(nodeId || "");
    if (!nodeId) { return null; }
    return _csAcharBin(app.project.rootItem, nodeId);
}
function scanMaterialBin(nodeId) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var bin = _csBinPorNodeId(nodeId);
    if (!bin) { return "ERRO bin não encontrada"; }
    var vids = _csInventarioVideoDaBin(bin, []);
    if (!vids.length) { return "ERRO essa bin não tem vídeos"; }
    var n = 0, dur = 0.0;
    var ctx = _csCtxNovo();
    var prox = { total: 0, comProxy: 0, semProxy: 0, naoPode: 0, itens: [] };
    var cacheItens = [];
    for (var i = 0; i < vids.length; i++) {
        var item = vids[i].item;
        n++;
        try { dur += Math.max(0, item.getOutPoint().seconds - item.getInPoint().seconds); } catch (e3) {}
        _csLerMeta(item, ctx);
        prox.total++;
        var temProxy = false;
        try { temProxy = !!(item.hasProxy && item.hasProxy()); } catch (eP) {}
        var cacheRec = { item: item, mediaPath: vids[i].mediaPath, temProxy: temProxy };
        if (temProxy) { prox.comProxy++; }
        else {
            var pode = true;
            try { pode = !(item.canProxy && !item.canProxy()); } catch (eC) { pode = true; }
            cacheRec.podeProxy = pode;
            if (!pode) { prox.naoPode++; }
            else {
                prox.semProxy++;
                var pn = "", pid = "";
                try { pn = String(item.name || ""); } catch (ePN) {}
                try { pid = String(item.nodeId || ""); } catch (ePI) {}
                prox.itens.push({ nome: pn, nodeId: pid });
            }
        }
        cacheItens.push(cacheRec);
    }
    var chaveCache = _csProjetoChave() + "|" + String(nodeId || "0");
    var cacheProxy = $.global._pxInventarioCache = $.global._pxInventarioCache || {};
    cacheProxy[chaveCache] = { itens: cacheItens };
    var saida = _csScanSaida("bin", n, dur, ctx);
    saida.proxies = prox;
    return "OK " + _csJson(saida);
}
/* ---8<--- importarOrganizado (copia canonica; nao edite so uma) ---8<--- */
/* Importa SEMPRE dentro de uma bin — nunca solto na raiz do projeto do cliente,
   que e' o espaco de trabalho DELE e nao a nossa area de despejo.
   binCaminho aceita caminho com "/" ("DECUPAGEM/IMPORTADOS") e cria o que faltar.
   Devolve o booleano do importFiles; false se a bin nao saiu — nunca desiste pra
   raiz calado (regra da casa: nada de sucesso falso).
   Cada $.evalFile carrega SO um arquivo (ver cabecalho do livre.jsx), entao este
   bloco vive copiado nos consumidores; brain/tests/test_import_nunca_na_raiz.py
   exige que as copias sejam identicas. */
function importarOrganizado(arqs, binCaminho, suprimirUI, numeradas) {
    if (!arqs || !arqs.length) { return false; }
    var atual = app.project.rootItem;
    var partes = String(binCaminho || "DECUPA.VIDEO ▸ IMPORTADOS").split("/");
    for (var p = 0; p < partes.length; p++) {
        var nome = partes[p], achado = null;
        if (!nome) { continue; }
        try {
            for (var c = 0; c < atual.children.numItems; c++) {
                var ch = atual.children[c], ehBin = false;
                // homonimo que NAO e' bin nao conta (fix(revisao) B6 do coletar.jsx)
                try {
                    ehBin = (typeof ProjectItemType !== "undefined") ?
                        (ch.type === ProjectItemType.BIN) :
                        !!(ch.children && ch.children.numItems >= 0 && !ch.getMediaPath());
                } catch (eTipo) { ehBin = false; }
                if (ehBin && String(ch.name) === nome) { achado = ch; break; }
            }
        } catch (eFilhos) {}
        if (!achado) { try { achado = atual.createBin(nome); } catch (eBin) { achado = null; } }
        if (!achado) { return false; }
        atual = achado;
    }
    try { return !!app.project.importFiles(arqs, suprimirUI, atual, numeradas); }
    catch (eImp) { return false; }
}
/* ---8<--- fim importarOrganizado ---8<--- */

function importarPastaParaBin(pastaPath, nomeBin) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var arqs = _csVideosDaPasta(pastaPath);
    if (!arqs.length) { return "ERRO não achei vídeos nessa pasta"; }
    nomeBin = String(nomeBin || "DECUPA.VIDEO \u25B8 BRUTOS (bin)");
    // desambiguar nome (…_02, _03…) se já existir bin com esse nome na raiz
    var root = app.project.rootItem, usado = {};
    try {
        for (var i = 0; i < root.children.numItems; i++) {
            try { usado[String(root.children[i].name)] = true; } catch (eN) {}
        }
    } catch (e0) {}
    var nomeFinal = nomeBin, seq2 = 2;
    while (usado[nomeFinal]) { nomeFinal = nomeBin + "_" + (seq2 < 10 ? "0" + seq2 : String(seq2)); seq2++; }
    var bin = null;
    try { bin = root.createBin(nomeFinal); } catch (eB) { bin = null; }
    if (!bin) { return "ERRO não consegui criar a bin"; }
    try { app.project.importFiles(arqs, 1, bin, 0); } catch (eImp) { return "ERRO falha ao importar: " + eImp; }
    var nid = ""; try { nid = String(bin.nodeId); } catch (eI) { nid = ""; }
    var nVid = _csItensVideoDaBin(bin, []).length;
    return "OK " + _csJson({ nodeId: nid, nome: nomeFinal, n: nVid });
}

function preencherBrutosNaMae(seqNome, fonte, pastaPath, binNodeId) {
    seqNome = seqNome || "DECUPA_VIDEO_MASTER";
    fonte = fonte || "selecao";
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }

    // localizar a sequência legada (ativa; senão por nome) e ativá-la
    var seq = null;
    try { seq = app.project.activeSequence; } catch (e0) { seq = null; }
    if (!seq || (seq.name && seq.name !== seqNome)) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (app.project.sequences[s].name === seqNome) { seq = app.project.sequences[s]; break; }
            }
        } catch (e1) {}
    }
    if (!seq) { return "ERRO não achei a sequência " + seqNome; }
    try { app.project.activeSequence = seq; } catch (eA) {}

    // reunir os itens de origem
    var itens = [];
    if (fonte === "bin" && binNodeId) {
        var binB = _csBinPorNodeId(binNodeId);
        if (!binB) { return "ERRO bin não encontrada"; }
        itens = _csItensVideoDaBin(binB, []);
    } else if (fonte === "pasta" && pastaPath) {
        var antes = _csIdsRaiz();
        try {
            var arqs = _csVideosDaPasta(pastaPath);
            // na bin, nunca solto na raiz. _csNovosItens varre a arvore inteira
            // (recursivo), entao os importados continuam sendo achados; a bin nova
            // em si cai fora no filtro de getMediaPath() logo abaixo.
            if (arqs.length) { importarOrganizado(arqs, "DECUPA.VIDEO ▸ BRUTOS", 1, 0); }
        } catch (eImp) {}
        itens = _csNovosItens(antes);
    } else {
        // 1) preferir a seleção capturada ANTES de criar a sequência (criar muda a seleção)
        try {
            var ids = $.global._vibeBrutosIds;
            if (ids && ids.length) {
                var todos = _csFlatItens(app.project.rootItem, []);
                for (var a = 0; a < todos.length; a++) {
                    var nid = null; try { nid = String(todos[a].nodeId); } catch (eNi) {}
                    if (!nid) { continue; }
                    for (var b = 0; b < ids.length; b++) {
                        if (nid === ids[b]) { itens.push(todos[a]); break; }
                    }
                }
            }
        } catch (eStash) {}
        // 2) senão, seleção atual do painel Projeto
        if (!itens.length) {
            try {
                var selp = app.project.getSelection ? app.project.getSelection() : null;
                if (selp && selp.length) {
                    for (var i = 0; i < selp.length; i++) { itens.push(selp[i]); }
                }
            } catch (eSel) {}
        }
        // 3) fallback: clipes selecionados na sequência ativa -> seus projectItems
        if (!itens.length) {
            try {
                for (var t = 0; t < seq.videoTracks.numTracks; t++) {
                    var tr = seq.videoTracks[t];
                    for (var c = 0; c < tr.clips.numItems; c++) {
                        var cl = tr.clips[c];
                        var sc = false; try { sc = cl.isSelected(); } catch (e) {}
                        if (!sc) { continue; }
                        var pic = null; try { pic = cl.projectItem; } catch (e2) {}
                        if (pic) { itens.push(pic); }
                    }
                }
            } catch (eF) {}
        }
    }

    // só os que têm mídia
    var validos = [];
    for (var j = 0; j < itens.length; j++) {
        var m = ""; try { m = itens[j].getMediaPath(); } catch (e) {}
        if (m) { validos.push(itens[j]); }
    }
    if (!validos.length) {
        return "ERRO nenhum bruto pra inserir (selecione os vídeos no painel Projeto)";
    }

    // empilhar em V1
    var v1 = null;
    try { v1 = seq.videoTracks[0]; } catch (eV) {}
    if (!v1) { return "ERRO sequência sem trilha de vídeo"; }

    var tPos = 0.0, inseridos = 0;
    for (var k = 0; k < validos.length; k++) {
        var pi = validos[k];
        var d = 0;
        try { d = pi.getOutPoint().seconds - pi.getInPoint().seconds; } catch (eD) { d = 0; }
        if (!(d > 0)) { d = 0; }
        var pos = tPos;
        try {
            v1.overwriteClip(pi, pos);   // SPIKE: overwriteClip(projectItem, segundos)
            inseridos++; tPos += d;
        } catch (eO) {
            try {                        // alguns builds querem Time em vez de número
                var tt = new Time(); tt.seconds = pos;
                v1.overwriteClip(pi, tt);
                inseridos++; tPos += d;
            } catch (eO2) {}
        }
    }

    try { $.global._vibeBrutosIds = []; } catch (eClr) {}   // consumo único
    return "OK " + _csJson({ ok: true, inseridos: inseridos, seq: seqNome });
}

/* ---------------- nome da sequência ativa (guarda da decupagem) ---------------- */
function seqAtivaNome() {
    var seq = null;
    try { seq = app.project && app.project.activeSequence; } catch (e) { seq = null; }
    if (!seq) { return "OK "; }
    var nm = ""; try { nm = String(seq.name); } catch (e2) { nm = ""; }
    return "OK " + nm;
}

/* ---------------- lista/ativa sequências (cartão-mapa do painel) ---------------- */
function listarSequenciasVibe() {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var ativa = "", ativaId = "";
    try {
        if (app.project.activeSequence) {
            ativa = String(app.project.activeSequence.name);
            ativaId = String(app.project.activeSequence.sequenceID || "");
        }
    } catch (eA) { ativa = ""; ativaId = ""; }
    var seqs = [];
    try {
        for (var s = 0; s < app.project.sequences.numSequences; s++) {
            var sq = app.project.sequences[s];
            var nm = ""; try { nm = String(sq.name); } catch (eN) { nm = ""; }
            var id = "";
            try { id = String(sq.sequenceID || ""); } catch (eI) { id = ""; }
            if (!id) { try { id = String(sq.projectItem.nodeId); } catch (eI2) { id = ""; } }
            seqs.push({ nome: nm, id: id });
        }
    } catch (eS) {}
    return "OK " + _csJson({ ativa: ativa, ativaId: ativaId, seqs: seqs });
}

function ativarSequencia(nome) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    nome = String(nome || "");
    try {
        for (var s = 0; s < app.project.sequences.numSequences; s++) {
            if (String(app.project.sequences[s].name) === nome) {
                if (!_abrirNoTimeline(app.project.sequences[s])) {
                    return "ERRO não consegui abrir a sequência " + nome;
                }
                return "OK " + nome;
            }
        }
    } catch (e) {}
    return "ERRO não achei a sequência " + nome;
}

/* Ativa a sequência E traz o painel Timeline pra frente. Só setar activeSequence
   nem sempre abre a aba quando ela está fechada — openSequence(id) força isso
   (ignora silenciosamente se o build não tiver o método). */
function _abrirNoTimeline(seq) {
    var sid = "";
    try { sid = String(seq.sequenceID || ""); } catch (eS) { sid = ""; }
    var abriuAba = false;
    try {
        if (sid && app.project.openSequence) {
            app.project.openSequence(sid);
            abriuAba = true;
        }
    } catch (eO) { abriuAba = false; }
    if (!abriuAba) {
        // Compatibilidade best-effort, mas sem chamar isto de aba aberta.
        try { app.project.activeSequence = seq; } catch (eA) {}
    }
    if (!abriuAba) { return false; }
    var abriu = false, ativa = null;
    try { ativa = app.project.activeSequence; } catch (eAt) { ativa = null; }
    if (ativa === seq) { abriu = true; }
    if (!abriu && ativa && sid) {
        var ativaId = "";
        try { ativaId = String(ativa.sequenceID || ""); } catch (eAI) { ativaId = ""; }
        abriu = ativaId === sid;
    }
    if (!abriu && ativa) {
        var node = "", nodeAtivo = "";
        try { node = String(seq.projectItem.nodeId || ""); } catch (eN) { node = ""; }
        try { nodeAtivo = String(ativa.projectItem.nodeId || ""); } catch (eNA) { nodeAtivo = ""; }
        abriu = !!node && nodeAtivo === node;
    }
    return abriu;
}

/* Casa por ID (sequenceID; fallback projectItem.nodeId) — imune ao encoding do
   caractere ▸ que quebra o match por nome exato na fronteira jsx↔painel. */
function _seqPorId(id) {
    id = String(id || "");
    if (!id) { return null; }
    try {
        for (var s = 0; s < app.project.sequences.numSequences; s++) {
            var sq = app.project.sequences[s];
            var sid = ""; try { sid = String(sq.sequenceID || ""); } catch (e1) {}
            if (sid === id) { return sq; }
            var nid = ""; try { nid = String(sq.projectItem.nodeId || ""); } catch (e2) {}
            if (nid && nid === id) { return sq; }
        }
    } catch (eS) {}
    return null;
}

function ativarSequenciaPorId(id) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var sq = _seqPorId(id);
    if (!sq) { return "ERRO não achei a sequência id " + String(id); }
    if (!_abrirNoTimeline(sq)) {
        return "ERRO não consegui abrir a sequência id " + String(id);
    }
    var nm = ""; try { nm = String(sq.name); } catch (eN) {}
    return "OK " + nm;
}

/* Remove uma sequência (só no ramo "substituir", após consentimento explícito
   no painel). deleteBin() funciona em qualquer projectItem, inclusive sequência. */
function removerSequenciaPorId(id) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var sq = _seqPorId(id);
    if (!sq) { return "ERRO não achei a sequência id " + String(id); }
    var nm = ""; try { nm = String(sq.name); } catch (eN) {}
    try {
        // caminho que FUNCIONA (validado live): fecha a aba e deleteSequence.
        // deleteBin() no projectItem retorna true mas NÃO remove sequência aberta.
        try { sq.close(); } catch (eC) {}
        try {
            if (typeof app.project.deleteSequence === "function") { app.project.deleteSequence(sq); }
        } catch (eDS) {}
        if (!_seqPorId(id)) { return "OK " + nm; }
        // fallback (hosts antigos): move pra raiz (deleteBin em item dentro de bin
        // é no-op silencioso) e deleta o item
        try { sq.projectItem.moveBin(app.project.rootItem); } catch (eM) {}
        sq.projectItem.deleteBin();
        if (_seqPorId(id)) { return "ERRO a sequência " + nm + " resistiu ao delete"; }
        return "OK " + nm;
    } catch (e) {
        return "ERRO não consegui remover " + nm + ": " + e;
    }
}

/* ---- montagem visível: coloca 1 take por chamada na timeline de edição ----
   O painel chama isto UMA VEZ POR TAKE (com repaint entre chamadas) pra o usuário
   ver a edição se preenchendo. Só ADICIONA na edição — OURO/BRUTOS intocados. */
function _indexarMidiasProjeto() {
    var indice = { full: {}, base: {} };
    var todos = _csFlatItens(app.project.rootItem, []);
    for (var i = 0; i < todos.length; i++) {
        var m = ""; try { m = String(todos[i].getMediaPath() || ""); } catch (e) {}
        var norm = m.replace(/\\/g, "/").toLowerCase();
        if (!norm) { continue; }
        if (!indice.full[norm]) { indice.full[norm] = todos[i]; }
        var base = norm.split("/").pop();
        if (base && !indice.base[base]) { indice.base[base] = todos[i]; }
    }
    return indice;
}
/* Acha o ProjectItem da mídia e diz COMO achou. O caminho completo vem primeiro
   de propósito: dois cartões copiados podem ter o mesmo nome de arquivo
   (P1054891.MOV na pasta 1 e na 3) e o casamento por basename plantaria a mídia
   errada calado. Quem casa por basename é contado e reportado. */
function _itemPorMediaDetalhe(orig, indice) {
    var alvo = String(orig || "").replace(/\\/g, "/").toLowerCase();
    if (!alvo) { return { pi: null, porBase: false }; }
    indice = indice || _indexarMidiasProjeto();
    if (indice.full[alvo]) { return { pi: indice.full[alvo], porBase: false }; }
    var pi = indice.base[alvo.split("/").pop()] || null;
    return { pi: pi, porBase: !!pi };
}
function _itemPorMedia(orig, indice) {
    return _itemPorMediaDetalhe(orig, indice).pi;
}
/* Bin de destino das mídias que o plano precisa e o projeto não tem: uma bin-mãe
   com uma sub-bin por pasta de origem (o nome da pasta-pai do arquivo). */
function _csBinFilha(pai, nome) {
    if (!pai) { return null; }
    try {
        for (var i = 0; i < pai.children.numItems; i++) {
            var f = pai.children[i];
            if (String(f.name) === String(nome) && f.type === 2) { return f; }
        }
    } catch (e) {}
    try { return pai.createBin(String(nome)); } catch (e2) { return null; }
}
/* Mídias do plano que não estão no projeto, sem repetidos, na ordem do plano. */
function _csMidiasFaltantes(clips, indice) {
    var faltantes = [], vistos = {}, porBasename = 0;
    for (var i = 0; i < clips.length; i++) {
        var orig = String(clips[i].orig || "").replace(/\\/g, "/");
        var chave = orig.toLowerCase();
        if (!chave || vistos[chave]) { continue; }
        vistos[chave] = true;
        var achado = _itemPorMediaDetalhe(orig, indice);
        if (!achado.pi) { faltantes.push(orig); }
        else if (achado.porBase) { porBasename++; }
    }
    return { faltantes: faltantes, porBasename: porBasename };
}

function colocarTakeNaEdicao(seqNome, seqId, orig, inS, outS, trackIdx, posS) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    seqNome = String(seqNome || "");
    inS = parseFloat(inS); if (isNaN(inS)) { inS = 0; }
    outS = parseFloat(outS); if (isNaN(outS)) { outS = 0; }
    trackIdx = parseInt(trackIdx, 10); if (isNaN(trackIdx) || trackIdx < 0) { trackIdx = 0; }
    posS = parseFloat(posS); if (isNaN(posS)) { posS = 0; }
    // resolve por ID (imune ao ▸), depois por nome, depois a ativa (a edição
    // acabou de ser ativada pelo painel — fallback seguro).
    var seq = _seqPorId(seqId);
    if (!seq && seqNome) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (String(app.project.sequences[s].name) === seqNome) { seq = app.project.sequences[s]; break; }
            }
        } catch (e0) {}
    }
    if (!seq) { try { seq = app.project.activeSequence; } catch (eAS) {} }
    if (!seq) { return "ERRO não achei a sequência " + seqNome; }
    var pi = _itemPorMedia(orig);
    if (!pi) { return "ERRO não achei a mídia " + String(orig); }
    // recorta in/out no projectItem (mediaType 4 = vídeo), com fallback sem mediaType
    try { pi.setInPoint(inS, 4); pi.setOutPoint(outS, 4); }
    catch (eP) { try { pi.setInPoint(inS); pi.setOutPoint(outS); } catch (eP2) {} }
    var tr = null;
    try { tr = seq.videoTracks[trackIdx] || seq.videoTracks[0]; } catch (eT) {}
    if (!tr) { return "ERRO sequência sem trilha de vídeo"; }
    try {
        tr.overwriteClip(pi, posS);
        return "OK " + _csJson({ ok: true, pos: posS });
    } catch (eO) {
        try {
            var tt = new Time(); tt.seconds = posS; tr.overwriteClip(pi, tt);
            return "OK " + _csJson({ ok: true, pos: posS });
        } catch (eO2) { return "ERRO overwrite falhou: " + eO2; }
    }
}

/* ---------------- proxies: SEMPRE nativo do Premiere ---------------- */
/* O plugin NUNCA gera proxy por fora. Aqui só tentamos disparar o fluxo nativo;
   como não há API estável de "Create Proxies + attach" no scripting, o caminho
   confiável é instruir onde clicar (o Premiere cuida do link original<->proxy). */
function dispararProxiesNativos() {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }

    // conta os itens de mídia (pra a mensagem leiga)
    var n = 0;
    function walk(item) {
        if (!item || !item.children) { return; }
        for (var c = 0; c < item.children.numItems; c++) {
            var ch = item.children[c];
            try {
                if (ch.children && ch.children.numItems > 0) { walk(ch); continue; }
                var mp = ""; try { mp = ch.getMediaPath(); } catch (e) {}
                if (mp) { n++; }
            } catch (e2) {}
        }
    }
    try { walk(app.project.rootItem); } catch (eW) {}

    // SPIKE: tentativa de API nativa (varia por versão; sem preset confiável costuma
    // não existir). Se algum item aceitar createProxy, reporta via:"api".
    var viaApi = 0;
    // (deixado desligado de propósito: sem preset/destino nativos, createProxy por
    //  script não replica o "Create Proxies" com auto-attach — evita gerar por fora.)

    if (viaApi > 0) {
        return "OK " + _csJson({ via: "api", n: viaApi,
            msg: viaApi + " proxies enfileirados no Media Encoder (nativo)." });
    }
    return "OK " + _csJson({ via: "instrucao", n: n,
        msg: "Selecione os clipes no painel Projeto e use Arquivo > Criar Proxies " +
             "(o Premiere linka original⇄proxy sozinho)." });
}

$.global.criarSequencia = criarSequencia;
$.global.scanMaterialSelecao = scanMaterialSelecao;
$.global.scanMaterialBin = scanMaterialBin;
$.global.listarBins = listarBins;
$.global.importarPastaParaBin = importarPastaParaBin;
$.global.preencherBrutosNaMae = preencherBrutosNaMae;
$.global.seqAtivaNome = seqAtivaNome;
$.global.listarSequenciasVibe = listarSequenciasVibe;
$.global.ativarSequencia = ativarSequencia;
$.global.ativarSequenciaPorId = ativarSequenciaPorId;
$.global.removerSequenciaPorId = removerSequenciaPorId;
$.global.colocarTakeNaEdicao = colocarTakeNaEdicao;
$.global.dispararProxiesNativos = dispararProxiesNativos;

/* ---------------- Diretor direto na edição (rascunhos A/B/C) ---------------- */
/* Duplica uma sequência (com áudio e tudo) e renomeia — é como B e C nascem da
 * edição A. Acha a cópia por diff de IDs (clone() não retorna a nova). */
function criarDuplicarSequencia(seqId, novoNome) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = _seqPorId(seqId);
    if (!seq) { return "ERRO não achei a sequência id " + String(seqId); }
    var antes = {};
    for (var s = 0; s < app.project.sequences.numSequences; s++) {
        var sq = app.project.sequences[s];
        var id = ""; try { id = String(sq.sequenceID || ""); } catch (e1) {}
        if (id) { antes[id] = true; }
    }
    try { seq.clone(); } catch (eC) { return "ERRO clone falhou: " + eC; }
    var nova = null;
    for (var s2 = 0; s2 < app.project.sequences.numSequences; s2++) {
        var sq2 = app.project.sequences[s2];
        var id2 = ""; try { id2 = String(sq2.sequenceID || ""); } catch (e2) {}
        if (id2 && !antes[id2]) { nova = sq2; break; }
    }
    if (!nova) { return "ERRO não achei a cópia depois do clone"; }
    novoNome = String(novoNome || "");
    if (novoNome) {
        try { nova.name = novoNome; } catch (eN) {}
        try { if (nova.projectItem) { nova.projectItem.name = novoNome; } } catch (eN2) {}
    }
    var nid = ""; try { nid = String(nova.sequenceID || ""); } catch (e3) {}
    /* A cópia existir no projeto não significa que a aba Timeline foi aberta.
       Usa a mesma rota nativa das ativações explícitas e devolve a fotografia
       imediata do host; o painel relê de novo depois do evalScript, porque o
       Premiere pode publicar activeSequence apenas no tick seguinte. */
    var abriu = _abrirNoTimeline(nova);
    var ativa = null, ativaId = "", ativaNome = "";
    try { ativa = app.project.activeSequence; } catch (eAt) { ativa = null; }
    if (ativa) {
        try { ativaId = String(ativa.sequenceID || ""); } catch (eAI) { ativaId = ""; }
        if (!ativaId) {
            try { ativaId = String(ativa.projectItem.nodeId || ""); } catch (eAN) { ativaId = ""; }
        }
        try { ativaNome = String(ativa.name || ""); } catch (eANm) { ativaNome = ""; }
    }
    return "OK " + _csJson({ id: nid, nome: String(nova.name), aberta: abriu,
        ativaId: ativaId, ativaNome: ativaNome });
}

/* ---------------- Sequência de TRABALHO (ST) — 26/08 ----------------
 * Regra do dono: sequência de decupagem (DECUPADO_*) é acervo, nunca bancada.
 * Música, grade, markers do plugin e a ideia do Diretor só entram numa ST que
 * o plugin criou a partir de uma ORIGEM: clone da origem (mesmas configs,
 * áudio/música e markers), ESVAZIADO de vídeo, com formato opcional por
 * setSettings. Spec: docs/superpowers/specs/2026-08-26-sequencia-de-trabalho-design.md */

/* «DECUPADO_OURO_05» / «DECUPADO_FALA_01» / «DECUPA.VIDEO ▸ DECUPADO OURO_01» são
 * decupagem; «DECUPADO_OURO_05 [IDEIA A]» é uma ST (cópia de trabalho), não. */
function _csEhDecupagem(nomeStr) {
    var n = String(nomeStr || "");
    if (/\[IDEIA\s+[A-Z]+\]\s*$/i.test(n)) { return false; }
    if (/^DECUPADO[_\s]/i.test(n)) { return true; }
    if (/▸\s*DECUPADO\s/i.test(n)) { return true; }
    return false;
}
function _csRecusaDecupagem(seq) {
    var nome = ""; try { nome = String(seq.name || ""); } catch (eN) { nome = ""; }
    if (!_csEhDecupagem(nome)) { return ""; }
    return "ERRO esta é uma sequência de decupagem («" + nome +
        "») — o DECUPA.VIDEO trabalha numa cópia de trabalho, nunca nela; nada foi alterado";
}

/* fps -> ticks por frame: as taxas NTSC têm ticks exatos no Premiere (divisão
 * simples dá 8475667200,08 e o host recusa). Outras: arredonda. */
function _csTicksDoFps(fps) {
    fps = parseFloat(fps);
    if (!(fps > 0)) { return 0; }
    if (Math.abs(fps - 23.976) < 0.002) { return 10594584000; }
    if (Math.abs(fps - 29.97) < 0.002) { return 8475667200; }
    if (Math.abs(fps - 59.94) < 0.002) { return 4237833600; }
    return Math.round(TICKS_POR_S_CS / fps);
}

/* Foto leve de UMA sequência: identidade, formato e contagens. É o que o painel
 * usa pra decidir «esta ST ainda está vazia de vídeo?» e pra pré-preencher o
 * popup de formato («Igual à original (w×h, fps)»). */
function _csFotoSequencia(seq) {
    var id = "", nome = "", w = 0, h = 0, fps = 0, nV = 0, nA = 0, nM = 0, tV = 0, tA = 0;
    try { id = String(seq.sequenceID || ""); } catch (eI) { id = ""; }
    if (!id) { try { id = String(seq.projectItem.nodeId || ""); } catch (eI2) { id = ""; } }
    try { nome = String(seq.name || ""); } catch (eN) { nome = ""; }
    try {
        var st = seq.getSettings();
        try { w = parseInt(st.videoFrameWidth, 10) || 0; } catch (eW) {}
        try { h = parseInt(st.videoFrameHeight, 10) || 0; } catch (eH) {}
        try { var tk = parseFloat(st.videoFrameRate.ticks); if (tk > 0) { fps = TICKS_POR_S_CS / tk; } } catch (eF) {}
    } catch (eS) {}
    if (!(w > 0)) { try { w = parseInt(seq.frameSizeHorizontal, 10) || 0; } catch (eW2) {} }
    if (!(h > 0)) { try { h = parseInt(seq.frameSizeVertical, 10) || 0; } catch (eH2) {} }
    if (!(fps > 0)) { try { var tb = parseFloat(seq.timebase); if (tb > 0) { fps = TICKS_POR_S_CS / tb; } } catch (eT) {} }
    if (fps > 0) { fps = Math.round(fps * 1000) / 1000; }
    try {
        tV = seq.videoTracks.numTracks;
        for (var v = 0; v < tV; v++) { try { nV += seq.videoTracks[v].clips.numItems; } catch (eV) {} }
    } catch (eTV) {}
    try {
        tA = seq.audioTracks.numTracks;
        for (var a = 0; a < tA; a++) { try { nA += seq.audioTracks[a].clips.numItems; } catch (eA) {} }
    } catch (eTA) {}
    try {
        var m = seq.markers.getFirstMarker();
        while (m && nM < 20000) { nM++; m = seq.markers.getNextMarker(m); }
    } catch (eM) {}
    return { id: id, nome: nome, w: w, h: h, fps: fps, clipsVideo: nV, clipsAudio: nA,
        markers: nM, trilhasVideo: tV, trilhasAudio: tA, decupagem: _csEhDecupagem(nome) };
}
function criarInspecionarSequencia(seqId) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = _seqPorId(seqId);
    if (!seq) { return "ERRO não achei a sequência id " + String(seqId); }
    return "OK " + _csJson(_csFotoSequencia(seq));
}

/* Tira TODO o vídeo de uma sequência (todas as trilhas) e o áudio de câmera
 * que pertence a esses mesmos takes (mesmo projectItem). Música/narração —
 * mídia que nenhum clipe de vídeo usava — fica. Devolve o balanço. */
function _csEsvaziarVideo(seq) {
    var removidos = 0, audioRemovido = 0, restam = 0, midiasDeVideo = {}, t, c, tr, cl, chave;
    for (var volta = 0; volta < 2; volta++) {
        try {
            for (t = seq.videoTracks.numTracks - 1; t >= 0; t--) {
                tr = seq.videoTracks[t];
                for (c = tr.clips.numItems - 1; c >= 0; c--) {
                    cl = tr.clips[c];
                    chave = "";
                    try { chave = String(cl.projectItem.nodeId || ""); } catch (eK) { chave = ""; }
                    if (chave) { midiasDeVideo[chave] = true; }
                    try { cl.remove(false, false); removidos++; } catch (eR) {}
                }
            }
        } catch (eT) {}
        restam = 0;
        try {
            for (t = 0; t < seq.videoTracks.numTracks; t++) { restam += seq.videoTracks[t].clips.numItems; }
        } catch (eC) {}
        if (!restam) { break; }
    }
    try {
        for (t = seq.audioTracks.numTracks - 1; t >= 0; t--) {
            tr = seq.audioTracks[t];
            for (c = tr.clips.numItems - 1; c >= 0; c--) {
                cl = tr.clips[c];
                chave = "";
                try { chave = String(cl.projectItem.nodeId || ""); } catch (eK2) { chave = ""; }
                if (chave && midiasDeVideo[chave]) {
                    try { cl.remove(false, false); audioRemovido++; } catch (eR2) {}
                }
            }
        }
    } catch (eTA) {}
    return { removidos: removidos, audioRemovido: audioRemovido, restam: restam };
}

/* ---- fps: o Premiere aceita w/h por setSettings, mas o fps NÃO pegou no aceite
 * de 26/08 (pedido 25, ficou 23,976). Não há API documentada «mudar fps de uma
 * sequência»; o que existe é setSettings com videoFrameRate (Time). Aqui vai
 * uma CADEIA de variantes, cada uma conferida por leitura de volta — a
 * primeira que pega vence e vai no recibo (fpsVia). Quem decide qual rota vale
 * neste host é o probe criarProbeFps (tools/aceite/st_fps_probe.js). */
var CS_EDITING_MODE_CUSTOM = "9678af98-a7b7-4bdb-b477-7ac9c8df4a4e";   // «Custom» (docs do SequenceSettings.editingMode)
var CS_VARIANTES_FPS = ["ticks-no-objeto", "time-ticks", "time-seconds", "custom+time-ticks"];
function _csTentarFps(seq, fps, variante) {
    var ticks = _csTicksDoFps(fps), erro = "";
    try {
        var st = seq.getSettings();
        if (variante === "ticks-no-objeto") {
            st.videoFrameRate.ticks = String(ticks);
        } else if (variante === "time-ticks") {
            var t1 = new Time(); t1.ticks = String(ticks); st.videoFrameRate = t1;
        } else if (variante === "time-seconds") {
            var t2 = new Time(); t2.seconds = 1 / fps; st.videoFrameRate = t2;
        } else if (variante === "custom+time-ticks") {
            st.editingMode = CS_EDITING_MODE_CUSTOM;
            var t3 = new Time(); t3.ticks = String(ticks); st.videoFrameRate = t3;
        } else {
            return { nome: variante, ok: false, fpsDepois: 0, erro: "variante desconhecida" };
        }
        seq.setSettings(st);
    } catch (e) { erro = String(e); }
    var depois = _csFotoSequencia(seq);
    return { nome: variante, ok: Math.abs(depois.fps - fps) <= 0.01, fpsDepois: depois.fps, erro: erro };
}

/* Aplica largura/altura/fps por Sequence.setSettings (API DOM, Premiere 13+ —
 * a mesma rota do criarSequencia). Só mexe no que foi pedido E difere do atual.
 * Relê depois: o recibo diz a VERDADE (fpsAplicado, fpsVia, aviso). */
function _csAjustarFormato(seq, w, h, fps) {
    var antes = _csFotoSequencia(seq);
    w = _csInt(w, 0); h = _csInt(h, 0); fps = _csNum(fps, 0);
    var querW = w > 0 && w !== antes.w, querH = h > 0 && h !== antes.h;
    var querFps = fps > 0 && Math.abs(fps - antes.fps) > 0.002;
    var saida = { pedido: { w: w, h: h, fps: fps }, antes: { w: antes.w, h: antes.h, fps: antes.fps },
        mudou: false, aviso: "", fpsAplicado: !querFps, fpsVia: "", fpsTentativas: [] };
    if (!querW && !querH && !querFps) { saida.depois = saida.antes; return saida; }
    if (querW || querH) {
        try {
            var st = seq.getSettings();
            if (querW) { try { st.videoFrameWidth = w; } catch (eW) {} }
            if (querH) { try { st.videoFrameHeight = h; } catch (eH) {} }
            try { st.videoPixelAspectRatio = 1.0; } catch (ePar) {}
            seq.setSettings(st);
            saida.mudou = true;
        } catch (eS) {
            saida.aviso = "não consegui gravar o formato por script (" + eS + ")";
        }
    }
    if (querFps) {
        for (var v = 0; v < CS_VARIANTES_FPS.length; v++) {
            var tent = _csTentarFps(seq, fps, CS_VARIANTES_FPS[v]);
            saida.fpsTentativas.push(tent);
            if (tent.ok) { saida.fpsAplicado = true; saida.fpsVia = tent.nome; saida.mudou = true; break; }
        }
    }
    var depois = _csFotoSequencia(seq);
    saida.depois = { w: depois.w, h: depois.h, fps: depois.fps };
    var faltou = [];
    if (querW && depois.w !== w) { faltou.push("largura"); }
    if (querH && depois.h !== h) { faltou.push("altura"); }
    if (faltou.length) { saida.aviso = saida.aviso || ("o Premiere manteve " + faltou.join(" e ") + " da original"); }
    if (querFps && !saida.fpsAplicado) {
        saida.aviso = (saida.aviso ? saida.aviso + "; " : "") +
            "o Premiere manteve o fps em " + String(depois.fps).replace(".", ",") +
            " (pedido: " + String(fps).replace(".", ",") + ")";
    }
    return saida;
}

/* ---- rota «vazia»: quando o clone não deixa mudar o fps, a ST nasce como
 * sequência NOVA (qe.project.newSequence, sem clipes e sem diálogo) com o formato aplicado antes
 * de qualquer mídia, e recebe da origem a música (áudio que nenhum clipe de
 * vídeo usava) e os markers. Rota preparada; o probe diz se ela vale. */
function _csCriarVaziaComFormato(nome, w, h, fps) {
    var antes = {};
    for (var s0 = 0; s0 < app.project.sequences.numSequences; s0++) {
        var id0 = ""; try { id0 = String(app.project.sequences[s0].sequenceID || ""); } catch (e0) {}
        if (id0) { antes[id0] = true; }
    }
    // SEM DIÁLOGO: app.project.createNewSequence abre o «Nova sequência» nativo do Premiere
    // (visto ao vivo em 26/08 durante o probe). O caminho silencioso é o QE com preset default,
    // o mesmo que coletar.jsx e criarSequencia usam. Se o QE não responder, desiste — nunca abre diálogo.
    try {
        app.enableQE();
        qe.project.newSequence(nome, "");
    } catch (eC) { return { erro: "não consegui criar a sequência vazia em silêncio (QE): " + eC }; }
    var nova = null;
    for (var s1 = 0; s1 < app.project.sequences.numSequences; s1++) {
        var id1 = ""; try { id1 = String(app.project.sequences[s1].sequenceID || ""); } catch (e1) {}
        if (id1 && !antes[id1]) { nova = app.project.sequences[s1]; break; }
    }
    if (!nova) { return { erro: "sequência vazia criada mas não localizada" }; }
    try { if (nova.name !== nome) { nova.name = nome; } } catch (eN) {}
    var formato = _csAjustarFormato(nova, w, h, fps);
    return { seq: nova, formato: formato };
}
function _csCopiarAudioEMarkers(origem, nova) {
    var midiasDeVideo = {}, t, c, cl, chave, res = { audio: 0, audioFalhas: 0, markers: 0, markersFalhas: 0 };
    try {
        for (t = 0; t < origem.videoTracks.numTracks; t++) {
            for (c = 0; c < origem.videoTracks[t].clips.numItems; c++) {
                try { chave = String(origem.videoTracks[t].clips[c].projectItem.nodeId || ""); } catch (eK) { chave = ""; }
                if (chave) { midiasDeVideo[chave] = true; }
            }
        }
    } catch (eV) {}
    try {
        var nA = nova.audioTracks.numTracks;
        for (t = 0; t < origem.audioTracks.numTracks; t++) {
            var alvo = nova.audioTracks[t < nA ? t : nA - 1];
            if (!alvo) { continue; }
            for (c = 0; c < origem.audioTracks[t].clips.numItems; c++) {
                cl = origem.audioTracks[t].clips[c];
                try { chave = String(cl.projectItem.nodeId || ""); } catch (eK2) { chave = ""; }
                if (chave && midiasDeVideo[chave]) { continue; }
                try {
                    var pi = cl.projectItem, inS = 0, outS = 0, startS = 0;
                    try { inS = Number(cl.inPoint.seconds) || 0; } catch (eI) {}
                    try { outS = Number(cl.outPoint.seconds) || 0; } catch (eO) {}
                    try { startS = Number(cl.start.seconds) || 0; } catch (eSt) {}
                    try { pi.setInPoint(inS, 2); } catch (eSi) { try { pi.setInPoint(inS); } catch (eSi2) {} }
                    if (outS > inS) { try { pi.setOutPoint(outS, 2); } catch (eSo) { try { pi.setOutPoint(outS); } catch (eSo2) {} } }
                    var tt = new Time(); tt.seconds = startS;
                    alvo.overwriteClip(pi, tt);
                    try { pi.clearInPoint(2); } catch (eCi) { try { pi.clearInPoint(); } catch (eCi2) {} }
                    try { pi.clearOutPoint(2); } catch (eCo) { try { pi.clearOutPoint(); } catch (eCo2) {} }
                    res.audio++;
                } catch (eCopia) { res.audioFalhas++; }
            }
        }
    } catch (eA) {}
    try {
        var m = origem.markers.getFirstMarker();
        while (m && res.markers + res.markersFalhas < 20000) {
            try {
                var nm = nova.markers.createMarker(Number(m.start.seconds) || 0);
                try { nm.name = String(m.name || ""); } catch (eNm) {}
                try { nm.comments = String(m.comments || ""); } catch (eCm) {}
                try { if (Number(m.end.seconds) > Number(m.start.seconds)) { nm.end = m.end; } } catch (eEn) {}
                try { nm.setColorByIndex(Number(m.getColorByIndex())); } catch (eCo3) {}
                res.markers++;
            } catch (eMk) { res.markersFalhas++; }
            m = origem.markers.getNextMarker(m);
        }
    } catch (eM) {}
    return res;
}

/* ---- probe do fps (aceite): clona a origem em sequências TEMPORÁRIAS, tenta
 * cada variante, lê de volta e apaga; repete numa sequência VAZIA nova; e
 * inventaria o que o QE oferece (propriedades/métodos com rate/fps/frame),
 * tentando os nomes candidatos. Devolve o relatório e uma recomendação:
 * «clone:<variante>» | «vazia:<variante>» | «qe:<método>» | «nao». */
function criarProbeFps(origemId, fpsStr) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var origem = origemId ? _seqPorId(origemId) : null;
    if (!origem) { try { origem = app.project.activeSequence; } catch (eA) { origem = null; } }
    if (!origem) { return "ERRO não achei a sequência de origem (id " + String(origemId) + ")"; }
    var fps = _csNum(fpsStr, 25);
    var foto0 = _csFotoSequencia(origem), editingMode0 = "";
    try { editingMode0 = String(origem.getSettings().editingMode || ""); } catch (eEm) {}
    if (Math.abs(fps - foto0.fps) <= 0.01) { fps = Math.abs(foto0.fps - 25) > 0.01 ? 25 : 30; }
    var rel = { origem: { id: foto0.id, nome: foto0.nome, w: foto0.w, h: foto0.h, fps: foto0.fps, editingMode: editingMode0 },
        fpsPedido: fps, ticksPedido: _csTicksDoFps(fps), clone: [], vazia: [], qe: { props: [], metodos: [], tentativas: [], erro: "" },
        recomendacao: "nao" };
    function idDe(sq) { var i = ""; try { i = String(sq.sequenceID || ""); } catch (e) {} return i; }
    function clonarTemp(rotulo) {
        var antes = {};
        for (var s0 = 0; s0 < app.project.sequences.numSequences; s0++) { var i0 = idDe(app.project.sequences[s0]); if (i0) { antes[i0] = true; } }
        try { origem.clone(); } catch (eC) { return null; }
        for (var s1 = 0; s1 < app.project.sequences.numSequences; s1++) {
            var sq = app.project.sequences[s1], i1 = idDe(sq);
            if (i1 && !antes[i1]) {
                try { sq.name = "DECUPA.VIDEO \u25B8 PROBE FPS " + rotulo; } catch (eN) {}
                return sq;
            }
        }
        return null;
    }
    var v, tmp, tent;
    for (v = 0; v < CS_VARIANTES_FPS.length; v++) {
        tmp = clonarTemp(CS_VARIANTES_FPS[v]);
        if (!tmp) { rel.clone.push({ nome: CS_VARIANTES_FPS[v], ok: false, erro: "clone falhou" }); continue; }
        tent = _csTentarFps(tmp, fps, CS_VARIANTES_FPS[v]);
        try { tent.editingModeDepois = String(tmp.getSettings().editingMode || ""); } catch (eEm2) {}
        rel.clone.push(tent);
        if (tent.ok && rel.recomendacao === "nao") { rel.recomendacao = "clone:" + tent.nome; }
        try { removerSequenciaPorId(idDe(tmp)); } catch (eR) {}
    }
    for (v = 0; v < CS_VARIANTES_FPS.length; v++) {
        var cv = _csCriarVaziaComFormato("DECUPA.VIDEO \u25B8 PROBE FPS vazia " + CS_VARIANTES_FPS[v], 0, 0, 0);
        if (!cv.seq) { rel.vazia.push({ nome: CS_VARIANTES_FPS[v], ok: false, erro: cv.erro || "" }); continue; }
        // a vazia nasce no último preset usado: se ele JÁ está no fps pedido, a
        // medição seria vazia — pede outro (25/30) só pra provar que o host muda
        var f0 = _csFotoSequencia(cv.seq).fps;
        var alvoVazia = (Math.abs(f0 - fps) <= 0.01) ? (Math.abs(f0 - 25) > 0.01 ? 25 : 30) : fps;
        tent = _csTentarFps(cv.seq, alvoVazia, CS_VARIANTES_FPS[v]);
        tent.fpsAntes = f0; tent.fpsPedido = alvoVazia;
        rel.vazia.push(tent);
        if (tent.ok && rel.recomendacao === "nao") { rel.recomendacao = "vazia:" + tent.nome; }
        try { removerSequenciaPorId(idDe(cv.seq)); } catch (eR2) {}
    }
    // QE: o que o host oferece (reflexão) + candidatos por nome
    tmp = clonarTemp("qe");
    if (tmp) {
        try {
            app.enableQE();
            _abrirNoTimeline(tmp);
            var qs = qe.project.getActiveSequence();
            var re = /rate|fps|frame|time|base/i, k;
            try {
                var props = qs.reflect.properties;
                for (k = 0; k < props.length; k++) { if (re.test(String(props[k].name))) { rel.qe.props.push(String(props[k].name)); } }
                var mets = qs.reflect.methods;
                for (k = 0; k < mets.length; k++) { if (re.test(String(mets[k].name))) { rel.qe.metodos.push(String(mets[k].name)); } }
            } catch (eRef) { rel.qe.erro = "sem reflexão: " + eRef; }
            try { rel.qe.videoFrameRate = String(qs.videoFrameRate); } catch (eVf) {}
            var cands = ["setFrameRate", "setVideoFrameRate", "setTimebase", "setFramerate", "setSequenceFrameRate"];
            for (k = 0; k < cands.length; k++) {
                if (typeof qs[cands[k]] !== "function") { continue; }
                var args = [String(fps), String(_csTicksDoFps(fps))];
                for (var a = 0; a < args.length; a++) {
                    var tq = { metodo: cands[k], arg: args[a], ok: false, erro: "", fpsDepois: 0 };
                    try { qs[cands[k]](args[a]); } catch (eQ) { tq.erro = String(eQ); }
                    var fq = _csFotoSequencia(tmp);
                    tq.fpsDepois = fq.fps; tq.ok = Math.abs(fq.fps - fps) <= 0.01;
                    rel.qe.tentativas.push(tq);
                    if (tq.ok && rel.recomendacao === "nao") { rel.recomendacao = "qe:" + cands[k] + "(" + args[a] + ")"; }
                    if (tq.ok) { break; }
                }
            }
        } catch (eQe) { rel.qe.erro = String(eQe); }
        try { _abrirNoTimeline(origem); } catch (eVolta) {}
        try { removerSequenciaPorId(idDe(tmp)); } catch (eR3) {}
    } else { rel.qe.erro = "clone pro QE falhou"; }
    return "OK " + _csJson(rel);
}

/* Cria a ST a partir da origem (ou de uma ST-modelo): clone → esvazia vídeo →
 * renomeia → formato → abre na Timeline. Nunca toca a origem. Se o clone não
 * esvaziar por completo, a cópia é apagada e o erro volta pro painel. */
function criarSequenciaDeTrabalho(origemId, novoNome, wStr, hStr, fpsStr, rotaStr) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var origem = _seqPorId(origemId);
    if (!origem) { return "ERRO não achei a sequência de origem id " + String(origemId); }
    var rota = String(rotaStr || "clone");
    if (rota !== "clone" && rota !== "vazia" && rota !== "auto") { rota = "clone"; }
    novoNome = String(novoNome || "");
    if (!novoNome) { return "ERRO a sequência de trabalho precisa de um nome"; }
    if (_csEhDecupagem(novoNome)) { return "ERRO o nome «" + novoNome + "» é de decupagem; a cópia de trabalho precisa de outro nome"; }
    var origemNome = ""; try { origemNome = String(origem.name || ""); } catch (eON) {}
    var antes = {};
    for (var s = 0; s < app.project.sequences.numSequences; s++) {
        var sq = app.project.sequences[s];
        var id = ""; try { id = String(sq.sequenceID || ""); } catch (e1) {}
        if (id) { antes[id] = true; }
        var nm = ""; try { nm = String(sq.name || ""); } catch (eNm) {}
        if (nm === novoNome) { return "ERRO já existe uma sequência chamada «" + novoNome + "»"; }
    }
    var nova = null, limpeza = { removidos: 0, audioRemovido: 0, restam: 0 }, formato = null, copiado = null;
    var rotaUsada = "clone";
    if (rota !== "vazia") {
        try { origem.clone(); } catch (eC) { return "ERRO clone falhou: " + eC; }
        for (var s2 = 0; s2 < app.project.sequences.numSequences; s2++) {
            var sq2 = app.project.sequences[s2];
            var id2 = ""; try { id2 = String(sq2.sequenceID || ""); } catch (e2) {}
            if (id2 && !antes[id2]) { nova = sq2; break; }
        }
        if (!nova) { return "ERRO não achei a cópia depois do clone"; }
        limpeza = _csEsvaziarVideo(nova);
        if (limpeza.restam > 0) {
            var nid0 = ""; try { nid0 = String(nova.sequenceID || ""); } catch (e0) {}
            try { removerSequenciaPorId(nid0); } catch (eRm) {}
            return "ERRO não consegui esvaziar o vídeo da cópia (" + limpeza.restam +
                " clipe(s) ficaram); a cópia foi descartada e a origem não mudou";
        }
        try { nova.name = novoNome; } catch (eN) {}
        try { if (nova.projectItem) { nova.projectItem.name = novoNome; } } catch (eN2) {}
        formato = _csAjustarFormato(nova, wStr, hStr, fpsStr);
        // «auto»: o clone não deixou mudar o fps → descarta a cópia e tenta a rota vazia
        if (rota === "auto" && !formato.fpsAplicado) {
            var nidA = ""; try { nidA = String(nova.sequenceID || ""); } catch (eA0) {}
            try { removerSequenciaPorId(nidA); } catch (eRmA) {}
            nova = null; rota = "vazia";
        }
    }
    if (rota === "vazia") {
        var cv = _csCriarVaziaComFormato(novoNome, wStr, hStr, fpsStr);
        if (!cv.seq) { return "ERRO " + (cv.erro || "não consegui criar a sequência vazia"); }
        nova = cv.seq; formato = cv.formato; rotaUsada = "vazia";
        copiado = _csCopiarAudioEMarkers(origem, nova);
        try { if (nova.projectItem) { nova.projectItem.name = novoNome; } } catch (eN3) {}
    }
    var nid = ""; try { nid = String(nova.sequenceID || ""); } catch (e3) {}
    var abriu = _abrirNoTimeline(nova);
    var ativa = null, ativaId = "", ativaNome = "";
    try { ativa = app.project.activeSequence; } catch (eAt) { ativa = null; }
    if (ativa) {
        try { ativaId = String(ativa.sequenceID || ""); } catch (eAI) { ativaId = ""; }
        if (!ativaId) { try { ativaId = String(ativa.projectItem.nodeId || ""); } catch (eAN) { ativaId = ""; } }
        try { ativaNome = String(ativa.name || ""); } catch (eANm) { ativaNome = ""; }
    }
    var origemIdReal = ""; try { origemIdReal = String(origem.sequenceID || ""); } catch (eOI) {}
    return "OK " + _csJson({ id: nid, nome: String(nova.name), origemId: origemIdReal || String(origemId),
        origemNome: origemNome, rota: rotaUsada, videoRemovidos: limpeza.removidos, audioRemovido: limpeza.audioRemovido,
        copiado: copiado, formato: formato, aberta: abriu, ativaId: ativaId, ativaNome: ativaNome });
}

/* Renomeia sequência (migração «DECUPA.VIDEO ▸ EDIÇÃO» -> «DECUPA.VIDEO ▸ EDIÇÃO A»). */
function criarRenomearSequencia(seqId, novoNome) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = _seqPorId(seqId);
    if (!seq) { return "ERRO não achei a sequência id " + String(seqId); }
    novoNome = String(novoNome || "");
    if (!novoNome) { return "ERRO nome vazio"; }
    try { seq.name = novoNome; } catch (eN) { return "ERRO renomear falhou: " + eN; }
    try { if (seq.projectItem) { seq.projectItem.name = novoNome; } } catch (eN2) {}
    return "OK " + _csJson({ id: String(seq.sequenceID || ""), nome: novoNome });
}

var CS_MOTION = ["motion", "movimento"];
var CS_SCALE = ["scale", "escala", "echelle", "skalierung", "escala uniforme"];
var CS_ROTATION = ["rotation", "rotação", "rotacao", "rotation angle", "angle de rotation"];

function _csEm(nome, lista) {
    nome = String(nome || "").toLowerCase();
    for (var i = 0; i < lista.length; i++) { if (nome === lista[i]) { return true; } }
    return false;
}
function _csMotion(clip) {
    var comps = clip && clip.components;
    for (var i = 0; comps && i < comps.numItems; i++) {
        var comp = comps[i];
        if (comp && (comp.matchName === "AE.ADBE Motion" ||
                _csEm(comp.displayName, CS_MOTION))) { return comp; }
    }
    return null;
}
function _csMotionProp(comp, nomes) {
    var props = comp && comp.properties;
    for (var i = 0; props && i < props.numItems; i++) {
        if (_csEm(props[i].displayName, nomes)) { return props[i]; }
    }
    return null;
}
function _csMotionTemKeyframes(comp) {
    var props = comp && comp.properties;
    for (var i = 0; props && i < props.numItems; i++) {
        try { if (props[i].isTimeVarying && props[i].isTimeVarying()) { return true; } }
        catch (e) { return true; }
    }
    return false;
}
function _csValidarPlanoEnquadramento(plano) {
    if (!plano || plano.aplicar === false) { return true; } // clips.json legado/sem dimensão
    var escala = Number(plano.escala), rotacao = Number(plano.rotacao || 0);
    var politica = String(plano.politica || "");
    return (politica === "ajustar" || politica === "preencher") &&
           isFinite(escala) && escala > 0 && escala <= 10000 &&
           isFinite(rotacao) && Math.abs(rotacao) <= 180;
}
function _csAplicarEnquadramento(clip, plano) {
    if (!plano || plano.aplicar === false) {
        return { ok: true, pulado: true, degradado: !!(plano && plano.degradado) };
    }
    if (!_csValidarPlanoEnquadramento(plano)) { return { ok: false, motivo: "plano_invalido" }; }
    var motion = _csMotion(clip);
    if (!motion) { return { ok: false, motivo: "sem_motion" }; }
    // Motion inteiro é protegido. A recusa acontece antes de QUALQUER setValue.
    if (_csMotionTemKeyframes(motion)) { return { ok: false, motivo: "keyframes" }; }
    var escala = _csMotionProp(motion, CS_SCALE);
    var rotacao = _csMotionProp(motion, CS_ROTATION);
    var novaEscala = Number(plano.escala), novaRotacao = Number(plano.rotacao || 0);
    if (!escala || !escala.setValue || (Math.abs(novaRotacao) > 0.0001 &&
            (!rotacao || !rotacao.setValue))) { return { ok: false, motivo: "motion_incompleto" }; }
    var antigaEscala = null, antigaRotacao = null;
    try { antigaEscala = Number(escala.getValue()); } catch (eE) {}
    try { antigaRotacao = rotacao ? Number(rotacao.getValue()) : 0; } catch (eR) {}
    var mudaEscala = !(antigaEscala !== null && isFinite(antigaEscala) &&
                       Math.abs(antigaEscala - novaEscala) < 0.05);
    var mudaRotacao = !!rotacao && !(antigaRotacao !== null && isFinite(antigaRotacao) &&
                       Math.abs(antigaRotacao - novaRotacao) < 0.01);
    try {
        if (mudaRotacao) { rotacao.setValue(novaRotacao, true); }
        if (mudaEscala) { escala.setValue(novaEscala, true); }
        if (escala.getValue && Math.abs(Number(escala.getValue()) - novaEscala) >= 0.05) {
            throw new Error("escala recusada");
        }
        if (rotacao && rotacao.getValue &&
                Math.abs(Number(rotacao.getValue()) - novaRotacao) >= 0.01) {
            throw new Error("rotação recusada");
        }
        return { ok: true, aplicado: mudaEscala || mudaRotacao,
                 degradado: plano.degradado === true };
    } catch (e) {
        try { if (mudaEscala && antigaEscala !== null) { escala.setValue(antigaEscala, true); } } catch (eRE) {}
        try { if (mudaRotacao && antigaRotacao !== null) { rotacao.setValue(antigaRotacao, true); } } catch (eRR) {}
        return { ok: false, motivo: "motion_recusou" };
    }
}

/* Aplica o RASCUNHO_x_clips.json DIRETO na sequência (overwriteClip em lote).
 * Só mexe nas trilhas de VÍDEO — a trilha sonora do usuário fica intacta. */
function criarAplicarClips(seqId, seqNome, clipsPath) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = _seqPorId(seqId);
    if (!seq && seqNome) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (String(app.project.sequences[s].name) === String(seqNome)) { seq = app.project.sequences[s]; break; }
            }
        } catch (e0) {}
    }
    if (!seq) { return "ERRO não achei a sequência " + String(seqNome || seqId); }
    // ST (26/08): a ideia nunca aterrissa numa sequência de decupagem.
    var recusaDec = _csRecusaDecupagem(seq);
    if (recusaDec) { return recusaDec; }
    var f = new File(String(clipsPath));
    if (!f.exists) { return "ERRO não achei " + String(clipsPath); }
    f.encoding = "UTF-8"; f.open("r");
    var txt = f.read(); f.close();
    var dados;
    try { dados = eval("(" + txt + ")"); }   // ES3 não tem JSON.parse; arquivo é nosso
    catch (eJ) { return "ERRO clips.json inválido: " + eJ; }
    var clips = (dados && dados.clips) || [];
    var regiaoPlano = dados && dados.regiao;
    var modoRegiao = !!regiaoPlano;
    var inicioRegiao = parseFloat(regiaoPlano && regiaoPlano.inicio);
    var fimRegiao = parseFloat(regiaoPlano && regiaoPlano.fim);
    if (modoRegiao && (!(isFinite(inicioRegiao) && isFinite(fimRegiao)) ||
        !(fimRegiao > inicioRegiao))) {
        return "ERRO a janela da região está inválida; nada foi alterado";
    }
    function _planoEnquadramentoValido(c) {
        return _csValidarPlanoEnquadramento(c.enquadramento);
    }
    for (var ce = 0; ce < clips.length; ce++) {
        if (!_planoEnquadramentoValido(clips[ce])) {
            return "ERRO o plano de enquadramento está inválido; nada foi alterado";
        }
    }
    var modoSobreFala = String(dados && dados.applicationMode || "") === "speechOverlay";
    var targetVideoTrack = parseInt(dados && dados.targetVideoTrack, 10);
    if (modoSobreFala) {
        var sequenceIdAtual = "";
        try { sequenceIdAtual = String(seq.sequenceID || ""); } catch (eSID) {}
        if (!dados.sequenceId || String(dados.sequenceId) !== sequenceIdAtual) {
            return "ERRO a fala pertence a outra timeline; nada foi alterado";
        }
        if (!(targetVideoTrack >= 1) || !clips.length) {
            return "ERRO o plano de cobertura da fala está vazio ou sem faixa segura; nada foi alterado";
        }
        for (var cf = 0; cf < clips.length; cf++) {
            if (String(clips[cf].audio || "") !== "nenhum" ||
                parseInt(clips[cf].track, 10) !== targetVideoTrack) {
                return "ERRO a cobertura da fala precisa conter somente vídeo na faixa superior; nada foi alterado";
            }
        }
    }
    var indiceMidias = _indexarMidiasProjeto();
    // Regra de áudio (validada live 2026-07-06): FALAS aplicam primeiro (o áudio
    // delas fica); um BASELINE é tirado (trilha do usuário + falas); os B-rolls
    // aplicam depois e precisam deixar o áudio IDÊNTICO. Qualquer diferença
    // aborta a transação — não se apagam vestígios de um overwrite errado.
    function _keyClip(cl) {
        var key = "";
        try { key = String(cl.nodeId || ""); } catch (e1) {}
        if (!key) { try { key = String(cl.start.seconds) + "|" + String(cl.name); } catch (e2) {} }
        return key;
    }
    function _snapshotA() {
        var m = {};
        for (var a = 0; a < seq.audioTracks.numTracks; a++) {
            var aT = seq.audioTracks[a];
            for (var k = 0; k < aT.clips.numItems; k++) {
                var chave = String(a) + "|" + _keyClip(aT.clips[k]);
                m[chave] = (m[chave] || 0) + 1;
            }
        }
        return m;
    }
    var ok = 0, falhas = 0, semMedia = 0, duracaoDivergente = 0;
    var enquadrados = 0, semMetadado = 0;
    var videoOnlyFalhas = 0, plantiosTemporaisCurtos = 0;
    var motivoPreflight = "";   // por que o preflight parou (vai na resposta)
    var motivoPlantio = "";     // por que um corte nao foi plantado (idem)
    var clipeDoPlantio = "";    // qual corte estava sendo plantado
    var fpsMontagem = 30;
    try { fpsMontagem = 254016000000 / parseFloat(seq.getSettings().videoFrameRate.ticks); }
    catch (eFpsMont) {}
    if (!(fpsMontagem > 0)) { fpsMontagem = 30; }
    // API nativa: Track.overwriteClip recebe o endereco em ticks. A timebase da
    // sequencia e ticks/frame; assim um boundary inteiro nunca passa por segundos.
    var ticksPorFrame = "";
    try { ticksPorFrame = String(seq.timebase || ""); } catch (eTb) {}
    if (!(parseFloat(ticksPorFrame) > 0)) {
        try { ticksPorFrame = String(seq.getSettings().videoFrameRate.ticks || ""); }
        catch (eTb2) { ticksPorFrame = ""; }
    }
    if (!(parseFloat(ticksPorFrame) > 0)) {
        ticksPorFrame = String(Math.round(254016000000 / fpsMontagem));
    }
    function _ticksDeFrame(frame) {
        // Multiplicacao decimal exata em ES5: Number perde unidades acima de 2^53.
        var fator = parseInt(frame, 10);
        var base = String(ticksPorFrame).replace(/[^0-9]/g, "");
        if (!(fator > 0) || !base) { return "0"; }
        var carry = 0, saida = "", i, parcial;
        for (i = base.length - 1; i >= 0; i--) {
            parcial = parseInt(base.charAt(i), 10) * fator + carry;
            saida = String(parcial % 10) + saida;
            carry = Math.floor(parcial / 10);
        }
        while (carry > 0) {
            saida = String(carry % 10) + saida;
            carry = Math.floor(carry / 10);
        }
        return saida.replace(/^0+(?=\d)/, "");
    }
    // O arquivo declara em qual cadência seus campos de quadro foram gerados.
    // Se a sequência real mudou (ou o setup estava velho), convertemos os
    // BOUNDARIES, não as durações isoladas: o fim de um corte continua sendo
    // exatamente o início do próximo, sem buracos cumulativos.
    var fpsPlano = parseFloat(dados && dados.fps);
    if (!(fpsPlano > 0) || fpsPlano > 240) { fpsPlano = fpsMontagem; }
    var fpsRebaseado = Math.abs(fpsPlano - fpsMontagem) > 0.0005;
    function _geometriaDestino(c) {
        var posSegPlano = parseFloat(c.start);
        var durSegPlano = parseFloat(c.dur_timeline_s);
        if (!(durSegPlano > 0) && isFinite(parseFloat(c.end)) && isFinite(posSegPlano)) {
            durSegPlano = parseFloat(c.end) - posSegPlano;
        }
        if (!(durSegPlano > 0)) {
            durSegPlano = parseFloat(c.out) - parseFloat(c["in"]);
        }
        var startPlano = parseInt(c._start_f, 10);
        if (!(startPlano >= 0) && isFinite(posSegPlano)) {
            startPlano = Math.round(posSegPlano * fpsPlano);
        }
        var durPlano = parseInt(c._dur_f, 10);
        if (!(durPlano > 0) && durSegPlano > 0) {
            durPlano = Math.max(1, Math.round(durSegPlano * fpsPlano));
        }
        if (!(startPlano >= 0) || !(durPlano > 0)) {
            return { startF: NaN, durF: NaN, pos: NaN, dur: NaN };
        }
        var fimPlano = startPlano + durPlano;
        var startF = fpsRebaseado
            ? Math.round(startPlano * fpsMontagem / fpsPlano) : startPlano;
        var fimF = fpsRebaseado
            ? Math.round(fimPlano * fpsMontagem / fpsPlano) : fimPlano;
        if (fimF <= startF) { fimF = startF + 1; }
        return { startF: startF, durF: fimF - startF,
                 pos: startF / fpsMontagem, dur: (fimF - startF) / fpsMontagem };
    }
    var tolMontagem = Math.max(0.003, 0.8 / fpsMontagem);
    // Um quadro da SEQUENCIA (+ folga de float). Diferenca de duracao ate aqui
    // e' arredondamento de grade entre fonte e timeline, nao erro de plano:
    // registra "ajuste" em vez de abortar. Acima disso continua abortando.
    var tolUmQuadro = 1 / fpsMontagem + 0.002;
    var ajustesDeQuadro = 0, ajustesQuadro = [];
    // Janela do subclip em TICKS (25/09): em segundos com ruido de float
    // (in 1.5014999999999985 numa fonte 59,94) o Premiere encaixa as pontas na
    // grade da FONTE e perde um quadro-fonte; numa timeline 23,976 isso vira 59
    // quadros onde o plano pede 60 e a montagem abortava. Aqui o IN e' o quadro
    // de fonte mais proximo, a duracao sai de quadros inteiros da sequencia
    // (mesmo metodo do Burst em editar.jsx) e o OUT sobe ao proximo quadro de
    // fonte, nunca desce. Sobra de fracao de quadro e' aparada depois do plantio.
    function _fpsDaFonte(pi) {
        var fpsF = 0;
        try {
            var fi = pi.getFootageInterpretation();
            if (fi && fi.frameRate) { fpsF = parseFloat(fi.frameRate); }
        } catch (eFi) { fpsF = 0; }
        return (fpsF > 1 && fpsF <= 480) ? fpsF : 0;
    }
    function _janelaSubclipTicks(pi, ci, coPlantio, durF) {
        var T = TICKS_POR_S_CS;
        var tpfSeq = parseFloat(ticksPorFrame);
        if (!(isFinite(ci) && isFinite(coPlantio) && coPlantio > ci)) { return null; }
        var fpsF = _fpsDaFonte(pi);
        var tpfF = fpsF > 0 ? Math.round(T / fpsF) : 0;
        var inTicks = Math.round(ci * T);
        if (tpfF > 0) { inTicks = Math.round(inTicks / tpfF) * tpfF; }
        if (inTicks < 0) { inTicks = 0; }
        var slotInteiro = durF > 0 && tpfSeq > 0 &&
            coPlantio >= ci + durF / fpsMontagem - 0.0005;
        var precisa = slotInteiro ? durF * tpfSeq : Math.round((coPlantio - ci) * T);
        if (!(precisa > 0)) { return null; }
        var outTicks = inTicks + precisa;
        if (tpfF > 0) { outTicks = Math.ceil(outTicks / tpfF - 0.000001) * tpfF; }
        if (!(outTicks > inTicks)) { return null; }
        return { inTicks: inTicks, outTicks: outTicks,
                 inS: inTicks / T, outS: outTicks / T, fpsFonte: fpsF };
    }
    function _inteiroNaRegiao(a, b) {
        return modoRegiao && a >= inicioRegiao - tolMontagem &&
               b <= fimRegiao + tolMontagem;
    }
    function _cruzaFronteiraDaRegiao(a, b) {
        return modoRegiao && _sobrepoe(a, b, inicioRegiao, fimRegiao) &&
               !_inteiroNaRegiao(a, b);
    }
    // Bin dos subclips técnicos desta montagem. Itens antigos podem continuar
    // referenciados por outra sequência ou por um corte fora da região atual;
    // sem uma prova global de não uso, nunca os apagamos automaticamente.
    var BIN_MONT = "DECUPA.VIDEO ▸ MONTAGEM (auto)";
    var binMont = null;
    function _binMontagem() {
        if (binMont) { return binMont; }
        var root = app.project.rootItem;
        for (var b = 0; b < root.children.numItems; b++) {
            var it = root.children[b];
            try {
                if (String(it.name) === BIN_MONT && _csEhBin(it)) {
                    binMont = it;
                    return binMont;
                }
            } catch (eB) {}
        }
        try { binMont = root.createBin(BIN_MONT); } catch (eC) { binMont = null; }
        return binMont;
    }
    function _descartarSubclip(item, master) {
        if (!item || item === master) { return; }
        try { item.moveBin(app.project.rootItem); } catch (eM) {}
        try { item.deleteBin(); } catch (eD) {}
    }
    function _sobrepoe(a0, a1, b0, b1) {
        return a1 > b0 + 0.000001 && a0 < b1 - 0.000001;
    }
    // Decide o destino de um clipe EXISTENTE que colide com a janela nova
    // [regIni, regFim) durante a limpeza (fora do modo região -- em modo
    // região o contrato de segurança já validou contenção total antes de
    // chegar aqui, _inteiroNaRegiao/_cruzaFronteiraDaRegiao, e continua
    // exigindo remoção plena). Um clipe que só ENCOSTA numa das pontas da
    // janela (começa dentro e sobra depois, ou termina dentro e sobra antes)
    // é APARADO, guardando a parte de fora -- apagar o clipe inteiro jogaria
    // fora um trecho que não pertence ao plano novo e ninguém replanta ali,
    // abrindo um buraco silencioso (achado ao vivo, R4B, escalação 3: grade
    // digitada de 25s mais curta que um clipe existente de ~25,3s abria
    // 8,8s de buraco na cauda). Um clipe que atravessa os DOIS lados (maior
    // que a janela inteira) não tem uma única parte segura pra guardar;
    // mantém a remoção plena de sempre.
    function _decisaoLimpeza(a1, b1, regIni, regFim, modoRegiao, tol) {
        if (modoRegiao) { return "remove"; }
        var comecaFora = a1 < regIni - tol;
        var terminaFora = b1 > regFim + tol;
        if (comecaFora && terminaFora) { return "remove"; }
        if (terminaFora) { return "apararInicio"; }
        if (comecaFora) { return "apararFim"; }
        return "remove";
    }
    function _fotografarItem(cl, tipo, trackIdx) {
        try {
            // Um TrackItem de AUDIO pode nao expor projectItem (medido ao vivo em
            // 02/08/2026: a musica .mp3 da edicao do editor). Isso NAO pode
            // impedir a fotografia — antes derrubava a montagem inteira com
            // "nao consegui fotografar a regiao". O item entra identificado por
            // NOME + geometria, que e' exatamente o que a verificacao compara
            // (o replantio por ProjectItem nao existe: quem restaura e' o Undo
            // do Premiere mais o clone integral).
            var pi = null;
            try { pi = cl.projectItem; } catch (ePi) { pi = null; }
            var inicio = parseFloat(cl.start.seconds), fim = parseFloat(cl.end.seconds);
            var entrada = parseFloat(cl.inPoint.seconds), saida = parseFloat(cl.outPoint.seconds);
            if (!(isFinite(inicio) && isFinite(fim) && fim > inicio &&
                  isFinite(entrada) && isFinite(saida) && saida > entrada)) {
                return null;
            }
            var nodeId = "", media = "", nome = "";
            if (pi) {
                try { nodeId = String(pi.nodeId || ""); } catch (eN) {}
                try { media = String(pi.getMediaPath() || "").replace(/\\/g, "/").toLowerCase(); }
                catch (eM) {}
            }
            try { nome = String((pi && pi.name) || cl.name || ""); } catch (eNome) {}
            if (!pi && !nome) { return null; }   // sem pi E sem nome: nao da' pra reconhecer
            return { tipo: tipo, track: trackIdx, start: inicio, end: fim,
                     entrada: entrada, saida: saida, pi: pi || null, semPi: !pi,
                     nodeId: nodeId, media: media, nome: nome };
        } catch (e) { return null; }
    }
    function _fotografarRegiao(regIni, regFim, seqFoto) {
        seqFoto = seqFoto || seq;
        var foto = { itens: [], regIni: regIni, regFim: regFim };
        function _varrer(tracks, tipo) {
            if (!tracks) { return true; }
            var nTracks = parseInt(tracks.numTracks, 10);
            if (!(nTracks >= 0)) { nTracks = 0; }
            for (var t = 0; t < nTracks; t++) {
                var tr = tracks[t];
                if (!tr || !tr.clips) { continue; }
                for (var c = 0; c < tr.clips.numItems; c++) {
                    var cl = tr.clips[c], a = NaN, b = NaN;
                    try { a = cl.start.seconds; b = cl.end.seconds; } catch (eT) {}
                    if (!_sobrepoe(a, b, regIni, regFim)) { continue; }
                    var item = _fotografarItem(cl, tipo, t);
                    if (!item) { return false; }
                    foto.itens.push(item);
                }
            }
            return true;
        }
        if (!_varrer(seqFoto.videoTracks, "video") ||
            !_varrer(seqFoto.audioTracks, "audio")) { return null; }
        return foto;
    }
    function _fotosEquivalentes(a, b) {
        if (!a || !b || a.itens.length !== b.itens.length) { return false; }
        var usados = [];
        for (var i = 0; i < a.itens.length; i++) {
            var x = a.itens[i], achou = false;
            for (var j = 0; j < b.itens.length; j++) {
                if (usados[j]) { continue; }
                var y = b.itens[j];
                // dois itens SEM projectItem so' se reconhecem pelo nome (a
                // geometria e' comparada logo abaixo, entao continua rigoroso)
                var mesmaPi = (!!x.pi && x.pi === y.pi) ||
                    (!!x.nodeId && !!y.nodeId && x.nodeId === y.nodeId) ||
                    (!!x.media && x.media === y.media) ||
                    (!!x.semPi && !!y.semPi && !!x.nome && x.nome === y.nome);
                if (x.tipo === y.tipo && x.track === y.track && mesmaPi &&
                    Math.abs(x.start - y.start) <= 0.001 &&
                    Math.abs(x.end - y.end) <= 0.001 &&
                    Math.abs(x.entrada - y.entrada) <= 0.001 &&
                    Math.abs(x.saida - y.saida) <= 0.001) {
                    usados[j] = true; achou = true; break;
                }
            }
            if (!achou) { return false; }
        }
        return true;
    }
    function _mesmoProjeto(cl, item) {
        var pi = null, nodeId = "", media = "", nome = "";
        try { pi = cl.projectItem; } catch (ePi) {}
        if (!pi) {
            // clipe sem projectItem: o nome do TrackItem e' a unica identidade
            // que sobra (quem chama ja' compara a geometria)
            try { nome = String(cl.name || ""); } catch (eNS) { nome = ""; }
            return !!item.semPi && !!item.nome && item.nome === nome;
        }
        if (pi === item.pi) { return true; }
        try { nodeId = String(pi.nodeId || ""); } catch (eN) {}
        if (item.nodeId && nodeId) { return item.nodeId === nodeId; }
        try { media = String(pi.getMediaPath() || "").replace(/\\/g, "/").toLowerCase(); }
        catch (eM) {}
        if (item.media || media) { return item.media === media; }
        try { nome = String(pi.name || cl.name || ""); } catch (eNome) {}
        return !!item.nome && item.nome === nome;
    }
    function _atingeFoto(cl, tipo, trackIdx, foto) {
        var a = NaN, b = NaN;
        try { a = cl.start.seconds; b = cl.end.seconds; } catch (eT) { return false; }
        if (_sobrepoe(a, b, foto.regIni, foto.regFim)) { return true; }
        // Overwrite pode partir um clipe longo nas bordas da regiao. A faixa
        // original inteira entra no rollback para nao deixar esses fragmentos.
        for (var i = 0; i < foto.itens.length; i++) {
            var it = foto.itens[i];
            if (it.tipo === tipo && it.track === trackIdx &&
                _sobrepoe(a, b, it.start, it.end)) { return true; }
        }
        return false;
    }
    function _limparParaRollback(tracks, tipo, foto) {
        if (!tracks) { return; }
        var nTracks = parseInt(tracks.numTracks, 10);
        if (!(nTracks >= 0)) { nTracks = 0; }
        for (var t = 0; t < nTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips) { continue; }
            for (var c = tr.clips.numItems - 1; c >= 0; c--) {
                var cl = tr.clips[c];
                if (_atingeFoto(cl, tipo, t, foto)) {
                    try { cl.remove(false, false); } catch (eR) {}
                }
            }
        }
    }
    function _plantarSnapshot(item) {
        var tracks = item.tipo === "video" ? seq.videoTracks : seq.audioTracks;
        var tr = null;
        try { tr = tracks && tracks[item.track]; } catch (eT) {}
        if (!tr || typeof tr.overwriteClip !== "function") { return false; }
        if (!item.pi) { return false; }   // sem ProjectItem nao ha' o que replantar
        try {
            item.pi.setInPoint(item.entrada, 4);
            item.pi.setOutPoint(item.saida, 4);
        } catch (eP) {
            try { item.pi.setInPoint(item.entrada); item.pi.setOutPoint(item.saida); }
            catch (eP2) { return false; }
        }
        var entrou = false;
        try { tr.overwriteClip(item.pi, item.start); entrou = true; }
        catch (eO) {
            try {
                var pos = new Time(); pos.seconds = item.start;
                tr.overwriteClip(item.pi, pos); entrou = true;
            } catch (eO2) {}
        }
        if (!entrou) { return false; }
        // Garante a duracao editorial fotografada mesmo em clipe com remapeamento.
        try {
            var melhor = null, delta = 1e18;
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cand = tr.clips[c], d = Math.abs(cand.start.seconds - item.start);
                if (_mesmoProjeto(cand, item) && d < delta) { melhor = cand; delta = d; }
            }
            if (melhor && delta <= 0.04 && Math.abs(melhor.end.seconds - item.end) > 0.001) {
                var fim = new Time(); fim.seconds = item.end; melhor.end = fim;
            }
        } catch (eFim) {}
        return true;
    }
    function _verificarFoto(foto) {
        var atuais = [];
        function _coletar(tracks, tipo) {
            if (!tracks) { return; }
            var nTracks = parseInt(tracks.numTracks, 10);
            if (!(nTracks >= 0)) { nTracks = 0; }
            for (var t = 0; t < nTracks; t++) {
                var tr = tracks[t];
                if (!tr || !tr.clips) { continue; }
                for (var c = 0; c < tr.clips.numItems; c++) {
                    var cl = tr.clips[c];
                    if (_atingeFoto(cl, tipo, t, foto)) {
                        atuais.push({ cl: cl, tipo: tipo, track: t, usado: false });
                    }
                }
            }
        }
        _coletar(seq.videoTracks, "video");
        _coletar(seq.audioTracks, "audio");
        if (atuais.length !== foto.itens.length) { return false; }
        var tol = 0.04;
        for (var i = 0; i < foto.itens.length; i++) {
            var item = foto.itens[i], achou = false;
            for (var j = 0; j < atuais.length; j++) {
                var atual = atuais[j];
                if (atual.usado || atual.tipo !== item.tipo || atual.track !== item.track ||
                    !_mesmoProjeto(atual.cl, item)) { continue; }
                var a = _fotografarItem(atual.cl, atual.tipo, atual.track);
                if (a && Math.abs(a.start - item.start) <= tol &&
                    Math.abs(a.end - item.end) <= tol &&
                    Math.abs(a.entrada - item.entrada) <= tol &&
                    Math.abs(a.saida - item.saida) <= tol) {
                    atual.usado = true; achou = true; break;
                }
            }
            if (!achou) { return false; }
        }
        return true;
    }
    function _audioTrackIgualFoto(foto, trackIdx) {
        var esperado = { itens: [] }, atual = { itens: [] };
        for (var i = 0; i < foto.itens.length; i++) {
            if (foto.itens[i].tipo === "audio" && foto.itens[i].track === trackIdx) {
                esperado.itens.push(foto.itens[i]);
            }
        }
        var tr = null;
        try { tr = seq.audioTracks && seq.audioTracks[trackIdx]; } catch (eT) {}
        if (tr && tr.clips) {
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c], a = NaN, b = NaN;
                try { a = cl.start.seconds; b = cl.end.seconds; } catch (eAB) {}
                if (_sobrepoe(a, b, foto.regIni, foto.regFim)) {
                    var item = _fotografarItem(cl, "audio", trackIdx);
                    if (!item) { return false; }
                    atual.itens.push(item);
                }
            }
        }
        return _fotosEquivalentes(esperado, atual);
    }
    function _videoTrackIgualFoto(foto, trackIdx) {
        var esperado = { itens: [] }, atual = { itens: [] };
        for (var i = 0; i < foto.itens.length; i++) {
            if (foto.itens[i].tipo === "video" && foto.itens[i].track === trackIdx) {
                esperado.itens.push(foto.itens[i]);
            }
        }
        var tr = null;
        try { tr = seq.videoTracks && seq.videoTracks[trackIdx]; } catch (eT) {}
        if (tr && tr.clips) {
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c], a = NaN, b = NaN;
                try { a = cl.start.seconds; b = cl.end.seconds; } catch (eAB) {}
                if (_sobrepoe(a, b, foto.regIni, foto.regFim)) {
                    var item = _fotografarItem(cl, "video", trackIdx);
                    if (!item) { return false; }
                    atual.itens.push(item);
                }
            }
        }
        return _fotosEquivalentes(esperado, atual);
    }
    function _todosAudiosIguais(foto) {
        for (var a = 0; a < seq.audioTracks.numTracks; a++) {
            if (!_audioTrackIgualFoto(foto, a)) { return false; }
        }
        return true;
    }
    function _videosProtegidosIguais(foto, primeiraLivre) {
        for (var v = 0; v < primeiraLivre; v++) {
            if (!_videoTrackIgualFoto(foto, v)) { return false; }
        }
        return true;
    }
    function _descartarPreparados(preparados) {
        for (var i = 0; i < preparados.length; i++) {
            _descartarSubclip(preparados[i].alvo, preparados[i].pi);
            try { delete preparados[i].c.__vibePreflight; } catch (eD) {}
        }
    }
    // Rede de seguranca quando o Undo do QE nao devolve o alvo (25/09: "alvo
    // parcial nao voltou pelo Undo"). Remove SO os TrackItems cujo ProjectItem
    // e' um subclip criado por ESTA montagem (rastreados por objeto/nodeId no
    // preflight) — nada que existia antes e' tocado. Nao recria o que a limpeza
    // removeu: se a foto nao bater depois disso, o backup integral continua
    // sendo a recuperacao.
    function _removerPlantadosDaMontagem(lista) {
        var ids = {}, objs = [], removidos = 0;
        for (var i = 0; i < lista.length; i++) {
            var a = lista[i].alvo;
            if (!a || a === lista[i].pi) { continue; }
            objs.push(a);
            try { var nid = String(a.nodeId || ""); if (nid) { ids[nid] = true; } } catch (eN) {}
        }
        if (!objs.length) { return 0; }
        function _ehNosso(cl) {
            var p = null;
            try { p = cl.projectItem; } catch (eP) { p = null; }
            if (!p) { return false; }
            for (var o = 0; o < objs.length; o++) { if (objs[o] === p) { return true; } }
            var nid2 = "";
            try { nid2 = String(p.nodeId || ""); } catch (eN2) {}
            return !!nid2 && ids.hasOwnProperty(nid2);
        }
        function _varrer(tracks) {
            if (!tracks) { return; }
            var n = parseInt(tracks.numTracks, 10);
            if (!(n >= 0)) { n = 0; }
            for (var t = 0; t < n; t++) {
                var tr = tracks[t];
                if (!tr || !tr.clips) { continue; }
                for (var c = tr.clips.numItems - 1; c >= 0; c--) {
                    var cl = tr.clips[c];
                    if (_ehNosso(cl)) {
                        try { cl.remove(false, false); removidos++; } catch (eR) {}
                    }
                }
            }
        }
        _varrer(seq.videoTracks);
        _varrer(seq.audioTracks);
        return removidos;
    }
    function _restaurarFoto(foto, undoAntes) {
        // Somente o Undo do proprio Premiere pode devolver o TrackItem completo
        // (efeitos, transicoes, keyframes, velocidade e linkagem). Replantar a
        // geometria com ProjectItem seria uma falsa restauracao; o clone integral
        // preservado e a unica recuperacao quando o Undo nao confirma o retorno.
        if (undoAntes >= 0) {
            try {
                app.enableQE();
                for (var u = 0; u < 500; u++) {
                    var agora = qe.project.undoStackIndex();
                    if (!(agora > undoAntes)) { break; }
                    qe.project.undo();
                }
            } catch (eU) {}
            if (_verificarFoto(foto)) { return true; }
        }
        return false;
    }
    function _criarBackupSequencia() {
        var antes = {}, nomeOriginal = "", nAntes = 0;
        try { nomeOriginal = String(seq.name || "SEQUENCIA"); } catch (eNome) {}
        try { nAntes = app.project.sequences.numSequences; } catch (eN) { return null; }
        for (var s = 0; s < nAntes; s++) {
            var atual = app.project.sequences[s], id = "";
            try { id = String(atual.sequenceID || ""); } catch (eI) {}
            if (id) { antes[id] = true; }
        }
        try { seq.clone(); } catch (eClone) { return null; }
        var backup = null, nDepois = 0;
        try { nDepois = app.project.sequences.numSequences; } catch (eND) {}
        for (var s2 = 0; s2 < nDepois; s2++) {
            var cand = app.project.sequences[s2], id2 = "";
            try { id2 = String(cand.sequenceID || ""); } catch (eI2) {}
            if (id2 && !antes[id2]) { backup = cand; break; }
        }
        if (!backup) { return null; }
        var carimbo = (new Date()).getTime();
        var nomeBackup = nomeOriginal + " [DECUPA.VIDEO BACKUP " + carimbo + "]";
        try { backup.name = nomeBackup; } catch (eBN) {}
        try { if (backup.projectItem) { backup.projectItem.name = nomeBackup; } } catch (eBPI) {}
        var bid = "";
        try { bid = String(backup.sequenceID || ""); } catch (eBI) {}
        return { seq: backup, id: bid, nome: String(backup.name || nomeBackup) };
    }
    function _backupAindaExiste(backup) {
        if (!backup || !backup.id) { return false; }
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (String(app.project.sequences[s].sequenceID || "") === backup.id) { return true; }
            }
        } catch (e) {}
        return false;
    }
    function _apagarBackup(backup) {
        if (!backup || !backup.seq) { return false; }
        try { backup.seq.close(); } catch (eClose) {}
        try {
            if (typeof app.project.deleteSequence === "function") {
                app.project.deleteSequence(backup.seq);
            }
        } catch (eDS) {}
        if (!_backupAindaExiste(backup)) { return true; }
        try { backup.seq.projectItem.moveBin(app.project.rootItem); } catch (eMove) {}
        try { backup.seq.projectItem.deleteBin(); } catch (eDel) {}
        return !_backupAindaExiste(backup);
    }
    function _ativarBackup(backup) {
        if (!backup || !backup.seq || !_backupAindaExiste(backup)) { return false; }
        try { app.project.activeSequence = backup.seq; } catch (eA) {}
        try { app.project.openSequence(String(backup.id)); } catch (eO) {}
        try { return app.project.activeSequence === backup.seq; } catch (eV) { return true; }
    }
    function _preflight(c) {
        motivoPreflight = "";
        if (!_csValidarPlanoEnquadramento(c.enquadramento)) {
            motivoPreflight = "plano de enquadramento invalido";
            falhas++; return null;
        }
        var pi = _itemPorMedia(String(c.orig), indiceMidias);
        if (!pi) {
            motivoPreflight = "midia fora do projeto";
            falhas++; semMedia++; return null;
        }
        var ci = parseFloat(c["in"]), co = parseFloat(c.out);
        var geo = _geometriaDestino(c);
        c.__vibeGeometriaDestino = geo;
        var pos = geo.pos, durTimeline = geo.dur;
        var ritmo = c.ritmo && typeof c.ritmo === "object" ? c.ritmo : null;
        var tipoRitmo = String(ritmo && ritmo.tipo || "");
        var velocidadeSlow = Number(ritmo && ritmo.velocidade);
        var coPlantio = ci + durTimeline;
        if (tipoRitmo === "slowmo_constante" && velocidadeSlow >= 0.05 && velocidadeSlow < 1) {
            coPlantio = Math.min(co, ci + durTimeline * velocidadeSlow);
        } else if (tipoRitmo === "speed_ramp_linear") {
            coPlantio = Math.min(co, ci + durTimeline);
        }
        if (!(isFinite(pos) && durTimeline > 0 && coPlantio > ci)) {
            motivoPreflight = "recorte invalido (in/out/duracao)";
            falhas++; videoOnlyFalhas++; return null;
        }
        var ehFala = String(c.audio || "") === "fala";
        // Toda inserção usa um ProjectItem próprio. Alterar In/Out no master
        // seria estado global e poderia mudar outra operação concorrente. Fala
        // conserva áudio; B-roll nasce explicitamente video-only.
        var alvo = null;
        var baseSC = String(c.orig).replace(/\\/g, "/").split("/").pop()
                     .replace(/\.[^.]+$/, "");
        var mmSC = Math.floor(ci / 60), ssSC = Math.floor(ci % 60);
        var decSC = Math.round((ci % 1) * 10);
        var nomeSC = baseSC + " ▸ " + mmSC + ":" + (ssSC < 10 ? "0" : "") + ssSC +
                     (decSC ? "." + decSC : "") + (ehFala ? " [FALA]" : "");
        var janelaSC = null;
        try { janelaSC = _janelaSubclipTicks(pi, ci, coPlantio, geo.durF); }
        catch (eJan) { janelaSC = null; }
        if (janelaSC) {
            try {
                var tk0 = new Time(); tk0.seconds = janelaSC.inS; tk0.ticks = String(janelaSC.inTicks);
                var tk1 = new Time(); tk1.seconds = janelaSC.outS; tk1.ticks = String(janelaSC.outTicks);
                alvo = pi.createSubClip(nomeSC, tk0, tk1, 0, 1, ehFala ? 1 : 0);
            } catch (eSCT) { alvo = null; }
            if (alvo === pi) { alvo = null; }
        }
        if (!alvo) {
            // fallback de sempre (host que recusa a janela em ticks)
            try {
                var t0 = new Time(); t0.seconds = ci;
                var t1 = new Time(); t1.seconds = coPlantio;
                alvo = pi.createSubClip(nomeSC, t0, t1, 0, 1, ehFala ? 1 : 0);
            } catch (eSC) { alvo = null; }
        }
        if (!alvo || alvo === pi) {
            _descartarSubclip(alvo, pi);
            motivoPreflight = "o Premiere nao criou o subclip do take";
            falhas++;
            if (!ehFala) { videoOnlyFalhas++; }
            return null;
        }
        var vIdx = parseInt(c.track || 0, 10);
        if (ehFala && vIdx < 1) { vIdx = 1; }
        var tr = null, bloqueada = false;
        try { tr = vIdx >= 0 && vIdx < seq.videoTracks.numTracks ? seq.videoTracks[vIdx] : null; }
        catch (eT) {}
        try { bloqueada = tr && !!tr.isLocked(); } catch (eL) {}
        if (!tr || bloqueada) {
            motivoPreflight = bloqueada
                ? ("a faixa de video V" + (vIdx + 1) + " esta travada")
                : ("a timeline nao tem a faixa de video V" + (vIdx + 1));
            _descartarSubclip(alvo, pi); falhas++; return null;
        }
        return { pi: pi, alvo: alvo, tr: tr, ehFala: ehFala };
    }
    function _poe(c) {
        var prep = c.__vibePreflight;
        motivoPlantio = "";
        if (!prep) { motivoPlantio = "o corte nao passou pelo preflight"; falhas++; return false; }
        var pi = prep.pi;
        var ci = parseFloat(c["in"]), co = parseFloat(c.out);
        var geo = c.__vibeGeometriaDestino || _geometriaDestino(c);
        var pos = geo.pos, durTimeline = geo.dur;
        var startF = geo.startF, durF = geo.durF;
        var posTicks = _ticksDeFrame(startF);
        var ritmo = c.ritmo && typeof c.ritmo === "object" ? c.ritmo : null;
        var tipoRitmo = String(ritmo && ritmo.tipo || "");
        var ehTemporal = tipoRitmo === "slowmo_constante" || tipoRitmo === "speed_ramp_linear";
        // O plantio temporal conserva a janela editorial de fonte. Slow motion
        // pode ficar curto; ramp pode ser aparado ao slot. O clone XML posterior
        // ocupa a duracao final sem precisar ler fonte fora da decupagem.
        var velocidadeSlow = Number(ritmo && ritmo.velocidade);
        var coPlantio = ci + durTimeline;
        if (tipoRitmo === "slowmo_constante" && velocidadeSlow >= 0.05 && velocidadeSlow < 1) {
            coPlantio = Math.min(co, ci + durTimeline * velocidadeSlow);
        } else if (tipoRitmo === "speed_ramp_linear") {
            coPlantio = Math.min(co, ci + durTimeline);
        }
        if (!(coPlantio > ci)) {
            motivoPlantio = "recorte vazio (in " + ci + " / out " + coPlantio + ")";
            falhas++; videoOnlyFalhas++; return false;
        }
        var ehFala = String(c.audio || "") === "fala";
        var alvo = prep.alvo;
        if (!alvo) {
            motivoPlantio = "o subclip do take sumiu antes do plantio";
            falhas++; videoOnlyFalhas++; return false;
        }
        var vIdx = parseInt(c.track || 0, 10);
        if (ehFala && vIdx < 1) { vIdx = 1; }  // fala nunca no V1/A1
        var tr = prep.tr;
        if (!tr) {
            motivoPlantio = "a faixa de video V" + (vIdx + 1) + " sumiu antes do plantio";
            falhas++; return false;
        }
        var inseriu = false;
        try { tr.overwriteClip(alvo, posTicks); inseriu = true; }
        catch (eO) {
            try { var tt = new Time(); tt.ticks = posTicks; tr.overwriteClip(alvo, tt); inseriu = true; }
            catch (eO2) {}
        }
        if (!inseriu) {
            motivoPlantio = "o Premiere recusou o overwrite em V" + (vIdx + 1) +
                            " no segundo " + pos.toFixed(3);
            falhas++; return false;
        }
        // `overwriteClip` pode retornar sem throw e ainda assim nao plantar. So
        // confirma depois de reencontrar o ProjectItem certo no endereco pedido.
        var plantado = null, menor = 1e18, alvoNodeId = "";
        try { alvoNodeId = String(alvo.nodeId || ""); } catch (eAN) {}
        try {
            for (var pc0 = 0; pc0 < tr.clips.numItems; pc0++) {
                var cand0 = tr.clips[pc0], candPi = null, mesmo = false;
                try { candPi = cand0.projectItem; } catch (eCP) {}
                mesmo = candPi === alvo;
                if (!mesmo && alvoNodeId && candPi) {
                    try { mesmo = String(candPi.nodeId || "") === alvoNodeId; } catch (eCN) {}
                }
                if (!mesmo) { continue; }
                var delta0 = Math.abs(cand0.start.seconds - pos);
                if (delta0 < menor) { menor = delta0; plantado = cand0; }
            }
        } catch (eConfirma) {}
        if (!plantado || menor > tolMontagem) {
            motivoPlantio = plantado
                ? ("o clipe entrou fora do lugar (erro de " + menor.toFixed(3) + "s)")
                : ("o overwrite nao deixou o clipe em V" + (vIdx + 1) +
                   " no segundo " + pos.toFixed(3));
            falhas++; return false;
        }
        try {
            var durPlantada = plantado ? plantado.end.seconds - plantado.start.seconds : 0;
            var durEsperada = ehTemporal ? Math.min(durTimeline, coPlantio - ci) : durTimeline;
            // Rampas com janela maior nunca avancam sobre o proximo corte. Um
            // slow/ramp curto permanece curto ate o clone final, por contrato.
            var precisaAparar = ehTemporal && durPlantada > durTimeline + tolMontagem;
            var precisaAjustarComum = !ehTemporal &&
                Math.abs(durPlantada - durTimeline) > tolMontagem;
            // Temporal fora do esperado por arredondamento de grade (25/09: ramp
            // de 60 quadros entrou com 59) tambem acerta o fim: o de slot
            // inteiro estica ate o slot; o curto (slow) vai ao quadro mais
            // proximo da sua janela de fonte, continuando curto por contrato.
            var temporalCurto = ehTemporal && durEsperada < durTimeline - tolMontagem;
            var precisaAcertarTemporal = ehTemporal && (temporalCurto
                ? Math.abs(durPlantada - durEsperada) > tolMontagem
                : durPlantada < durEsperada - tolMontagem);
            if (plantado && menor <= tolMontagem &&
                (precisaAparar || precisaAjustarComum || precisaAcertarTemporal)) {
                var fimAlvoF = startF + durF;
                if (!precisaAparar && temporalCurto) {
                    fimAlvoF = startF + Math.max(1, Math.round(durEsperada * fpsMontagem));
                }
                try {
                    var fimPlantio = new Time();
                    fimPlantio.ticks = _ticksDeFrame(fimAlvoF);
                    plantado.end = fimPlantio;
                } catch (eEstica) {}
            }
            durPlantada = plantado ? plantado.end.seconds - plantado.start.seconds : 0;
            if (temporalCurto) {
                plantiosTemporaisCurtos++;
            }
            var difDuracao = Math.abs(durPlantada - durEsperada);
            if (!plantado || menor > tolMontagem || difDuracao > tolUmQuadro) {
                motivoPlantio = "duracao divergente: o clipe ficou com " +
                    durPlantada.toFixed(3) + "s e o plano pede " +
                    durEsperada.toFixed(3) + "s";
                duracaoDivergente++; falhas++; return false;
            }
            if (difDuracao > tolMontagem) {
                // Ate 1 quadro: segue, mas fica registrado na resposta.
                ajustesDeQuadro++;
                if (ajustesQuadro.length < 50) {
                    ajustesQuadro.push({ corte: clipeDoPlantio || String(c.orig || ""),
                                         ficou: Math.round(durPlantada * 1000) / 1000,
                                         plano: Math.round(durEsperada * 1000) / 1000,
                                         temporal: ehTemporal });
                }
            }
        } catch (eDur) {
            motivoPlantio = "erro ao conferir a duracao do clipe: " + eDur;
            duracaoDivergente++; falhas++; return false;
        }
        var quadro = _csAplicarEnquadramento(plantado, c.enquadramento);
        if (!quadro.ok) {
            motivoPlantio = "nao consegui aplicar o enquadramento planejado";
            falhas++; return false;
        }
        if (quadro.aplicado) { enquadrados++; }
        if (quadro.degradado) { semMetadado++; }
        ok++;
        return true;
    }
    // Região é contrato de segurança: recusa plano fora da janela e qualquer
    // vídeo que a atravesse ANTES de criar subclip, clone ou tocar a timeline.
    if (modoRegiao) {
        for (var rc = 0; rc < clips.length; rc++) {
            var geoRegiao = _geometriaDestino(clips[rc]);
            var inicioPlano = geoRegiao.pos, fimPlanoRegiao = geoRegiao.pos + geoRegiao.dur;
            if (!(isFinite(inicioPlano) && isFinite(fimPlanoRegiao)) ||
                !_inteiroNaRegiao(inicioPlano, fimPlanoRegiao)) {
                return "ERRO o plano tentou plantar um clipe fora da região; nada foi alterado";
            }
        }
        for (var rv = 0; rv < seq.videoTracks.numTracks; rv++) {
            var trackRegiao = seq.videoTracks[rv];
            for (var ri = 0; ri < trackRegiao.clips.numItems; ri++) {
                var clipRegiao = trackRegiao.clips[ri], inicioExistente = NaN, fimExistente = NaN;
                try {
                    inicioExistente = clipRegiao.start.seconds;
                    fimExistente = clipRegiao.end.seconds;
                } catch (eRegiaoClip) {}
                if (_cruzaFronteiraDaRegiao(inicioExistente, fimExistente)) {
                    return "ERRO há um clipe atravessando a fronteira da região — " +
                           "corte-o na fronteira e rode de novo; nada foi alterado";
                }
            }
        }
    }
    // Varredura de MIDIA antes de qualquer preflight (conserto de 02/08/2026):
    // o preflight abortava no 1o clip e reportava {"falhas":1,"semMedia":1} quando
    // eram 17 midias fora do projeto (evento real: pastas que vieram de outro PC e
    // nunca foram importadas). Contar "1" quando sao 17 manda o editor procurar o
    // problema errado. Aqui a resposta lista TODAS, com nome, e o painel usa isso
    // pra oferecer a importacao em vez de so reclamar.
    var varreduraMidia = _csMidiasFaltantes(clips, indiceMidias);
    if (varreduraMidia.faltantes.length) {
        var nomesFaltantes = [];
        for (var nf = 0; nf < varreduraMidia.faltantes.length && nf < 60; nf++) {
            nomesFaltantes.push(varreduraMidia.faltantes[nf].split("/").pop());
        }
        return "ERRO faltam midias no projeto " + _csJson({
            motivo: "midias_fora_do_projeto",
            semMedia: varreduraMidia.faltantes.length,
            total: clips.length, nomes: nomesFaltantes,
            faltantes: varreduraMidia.faltantes.slice(0, 200),
            porBasename: varreduraMidia.porBasename });
    }
    // Preflight transacional: TODOS os subclips video-only existem antes de
    // remover qualquer TrackItem. Falha aqui so descarta artefatos novos.
    var preparados = [];
    for (var p0 = 0; p0 < clips.length; p0++) {
        var preparado = _preflight(clips[p0]);
        if (!preparado) {
            _descartarPreparados(preparados);
            var nomeClipFalho = String(clips[p0].nome || clips[p0].src ||
                String(clips[p0].orig || "").replace(/\\/g, "/").split("/").pop() || "");
            return "ERRO preflight da montagem falhou; timeline preservada " +
                   _csJson({ falhas: falhas, semMedia: semMedia,
                              videoOnlyFalhas: videoOnlyFalhas, total: clips.length,
                              parouNoCorte: p0 + 1, clipe: nomeClipFalho,
                              motivo: motivoPreflight });
        }
        clips[p0].__vibePreflight = preparado;
        preparado.c = clips[p0];
        preparados.push(preparado);
    }
    var regIni = modoRegiao ? inicioRegiao : 1e18;
    var regFim = modoRegiao ? fimRegiao : -1e18;
    if (!modoRegiao) {
        for (var r0 = 0; r0 < clips.length; r0++) {
            var cR = clips[r0];
            var geoR = cR.__vibeGeometriaDestino || _geometriaDestino(cR);
            var s0 = geoR.pos, d0 = geoR.dur;
            if (s0 < regIni) { regIni = s0; }
            if (s0 + d0 > regFim) { regFim = s0 + d0; }
        }
    }
    var fotoTimeline = _fotografarRegiao(regIni, regFim);
    if (!fotoTimeline) {
        _descartarPreparados(preparados);
        return "ERRO nao consegui fotografar a regiao inteira; timeline preservada";
    }
    // A unica copia fiel de componentes, keyframes, transicoes, velocidade,
    // disabled e links e uma Sequence.clone(). Sem ela nao inicia mutacao.
    var backupTimeline = _criarBackupSequencia();
    if (!backupTimeline) {
        _descartarPreparados(preparados);
        return "ERRO nao consegui criar o backup integral; timeline preservada";
    }
    var fotoBackup = _fotografarRegiao(regIni, regFim, backupTimeline.seq);
    if (!_fotosEquivalentes(fotoTimeline, fotoBackup)) {
        var backupRuimRemovido = _apagarBackup(backupTimeline);
        _descartarPreparados(preparados);
        return "ERRO o clone de seguranca nao reproduziu video/audio da regiao; " +
               "timeline preservada" + (backupRuimRemovido ? "" :
               "; clone incompleto ficou no projeto: " + backupTimeline.nome);
    }
    // Capturado DEPOIS do clone: o rollback QE nunca pode desfazer a rede de seguranca.
    var undoAntes = -1;
    try { app.enableQE(); undoAntes = qe.project.undoStackIndex(); } catch (eUndoAntes) {}
    var undoDisponivel = undoAntes >= 0;
    try { undoDisponivel = undoDisponivel && typeof qe.project.undo === "function"; }
    catch (eUndoCheck) { undoDisponivel = false; }
    if (!undoDisponivel) {
        var backupSemUndoRemovido = _apagarBackup(backupTimeline);
        _descartarPreparados(preparados);
        return "ERRO o Undo do Premiere nao ficou verificavel; timeline preservada" +
               (backupSemUndoRemovido ? "" :
               "; clone de seguranca ficou no projeto: " + backupTimeline.nome);
    }
    function _abortarMontagem(motivo) {
        var undoConfirmado = _restaurarFoto(fotoTimeline, undoAntes);
        var removidosRastreio = 0, desfeitoPorRastreio = false;
        if (!undoConfirmado) {
            removidosRastreio = _removerPlantadosDaMontagem(preparados);
            desfeitoPorRastreio = removidosRastreio > 0 && _verificarFoto(fotoTimeline);
        }
        _descartarPreparados(preparados);
        var backupAtivo = _ativarBackup(backupTimeline);
        // Sem isto o editor recebia so' "overwrite de B-roll recusado" — verdade
        // sem utilidade nenhuma. Aqui vai QUAL corte parou e POR QUE (02/08).
        if (clipeDoPlantio || motivoPlantio) {
            motivo += " no corte " + (clipeDoPlantio || "?") +
                      (motivoPlantio ? " — " + motivoPlantio : "");
        }
        return "ERRO montagem abortada: " + motivo + "; backup integral " +
               (backupAtivo ? "ativado" : "preservado") + " em '" +
               backupTimeline.nome + "' (" + backupTimeline.id + "); alvo parcial " +
               (undoConfirmado ? "voltou pelo Undo, valide tratamentos pelo backup"
                : desfeitoPorRastreio
                  ? ("desfeito removendo os " + removidosRastreio +
                     " clipe(s) plantados por esta montagem, valide tratamentos pelo backup")
                  : ("nao voltou pelo Undo" +
                     (removidosRastreio ? " (removi " + removidosRastreio +
                      " clipe(s) plantados por esta montagem, mas a regiao ainda difere do original)" : "") +
                     "; use o backup integral"));
    }

    function _aplicarSobreFalaExistente() {
        // Rota aditiva: nenhum TrackItem abaixo da faixa de B-roll é removido,
        // aparado ou replantado. O rollback usa só o Undo dos overwrites de
        // vídeo; nunca chama os restauradores geométricos de áudio.
        function _abortarSobreFala(motivo) {
            var undoConfirmado = _restaurarFoto(fotoTimeline, undoAntes);
            if (!undoConfirmado && _removerPlantadosDaMontagem(preparados) > 0) {
                undoConfirmado = _verificarFoto(fotoTimeline);
            }
            if (clipeDoPlantio || motivoPlantio) {
                motivo += " no corte " + (clipeDoPlantio || "?") +
                          (motivoPlantio ? " — " + motivoPlantio : "");
            }
            var audioIntacto = _todosAudiosIguais(fotoTimeline);
            var videoBaseIntacto = _videosProtegidosIguais(
                fotoTimeline, targetVideoTrack);
            _descartarPreparados(preparados);
            if (undoConfirmado && audioIntacto && videoBaseIntacto) {
                var backupDesfeitoRemovido = _apagarBackup(backupTimeline);
                return "ERRO cobertura da fala abortada: " + motivo +
                       "; vídeo parcial desfeito pelo Undo; áudio e fala manual intactos" +
                       (backupDesfeitoRemovido ? "" :
                        "; clone de segurança ficou no projeto: " + backupTimeline.nome);
            }
            var backupAtivo = _ativarBackup(backupTimeline);
            return "ERRO cobertura da fala abortada: " + motivo +
                   "; backup integral " + (backupAtivo ? "ativado" : "preservado") +
                   " em '" + backupTimeline.nome + "' (" + backupTimeline.id + ")";
        }

        if (!_todosAudiosIguais(fotoTimeline) ||
            !_videosProtegidosIguais(fotoTimeline, targetVideoTrack)) {
            return _abortarSobreFala("a conferência inicial da fala manual falhou");
        }
        for (var i = 0; i < clips.length; i++) {
            clipeDoPlantio = _csRotuloClip(clips[i], i);
            if (!_poe(clips[i])) {
                return _abortarSobreFala("overwrite de B-roll recusado");
            }
        }
        if (!_todosAudiosIguais(fotoTimeline)) {
            return _abortarSobreFala("o B-roll alterou alguma trilha de áudio");
        }
        if (!_videosProtegidosIguais(fotoTimeline, targetVideoTrack)) {
            return _abortarSobreFala("o B-roll alterou a imagem ou os cortes da fala");
        }
        var backupRemovidoFala = _apagarBackup(backupTimeline);
        if (backupRemovidoFala) {
            var binFala = _binMontagem();
            if (binFala) {
                for (var pbf = 0; pbf < preparados.length; pbf++) {
                    if (preparados[pbf].alvo !== preparados[pbf].pi) {
                        try { preparados[pbf].alvo.moveBin(binFala); } catch (ePBF) {}
                    }
                }
            }
        }
        return "OK " + _csJson({
            ok: ok, falhas: falhas, total: clips.length,
            videoOnly: true, falaExistente: true, audioIntacto: true,
            enquadrados: enquadrados, semMetadado: semMetadado,
            fpsPlano: fpsPlano, fpsTimeline: fpsMontagem,
            planoRebaseado: fpsRebaseado,
            targetVideoTrack: targetVideoTrack,
            ajustesDeQuadro: ajustesDeQuadro, ajustesQuadro: ajustesQuadro,
            backupResidual: backupRemovidoFala ? null : {
                id: backupTimeline.id, nome: backupTimeline.nome
            }
        });
    }
    if (modoSobreFala) { return _aplicarSobreFalaExistente(); }

    // 0) LIMPA o vídeo da região nova em TODAS as videoTracks — a montagem
    // anterior pode ter usado tracks que esta não usa (ex.: institucional em
    // V2/V3 e a nova batida só em V1): sem isto o B-roll velho fica por cima.
    var limpos = 0;
    if (regFim > regIni) {
        for (var vT = 0; vT < seq.videoTracks.numTracks; vT++) {
            var tV = seq.videoTracks[vT];
            for (var kV = tV.clips.numItems - 1; kV >= 0; kV--) {
                var cV = tV.clips[kV];
                var a1 = 0, b1 = 0;
                try { a1 = cV.start.seconds; b1 = cV.end.seconds; } catch (eB) { continue; }
                if (modoRegiao ? _inteiroNaRegiao(a1, b1) :
                    _sobrepoe(a1, b1, regIni, regFim)) {
                    var decisaoLimp = _decisaoLimpeza(a1, b1, regIni, regFim, modoRegiao, tolMontagem);
                    try {
                        if (decisaoLimp === "apararInicio") {
                            var novoIni = new Time();
                            novoIni.ticks = _ticksDeFrame(Math.round(regFim * fpsMontagem));
                            cV.start = novoIni;
                        } else if (decisaoLimp === "apararFim") {
                            var novoFimApara = new Time();
                            novoFimApara.ticks = _ticksDeFrame(Math.round(regIni * fpsMontagem));
                            cV.end = novoFimApara;
                        } else {
                            cV.remove(false, false);
                        }
                        limpos++;
                    } catch (eR) {}
                }
            }
        }
    }
    var limpezaCompleta = true;
    for (var vC = 0; vC < seq.videoTracks.numTracks && limpezaCompleta; vC++) {
        var trC = seq.videoTracks[vC];
        for (var cC = 0; cC < trC.clips.numItems; cC++) {
            var resto = trC.clips[cC], rs = NaN, re = NaN;
            try { rs = resto.start.seconds; re = resto.end.seconds; } catch (eRC) {}
            if (_sobrepoe(rs, re, regIni, regFim)) { limpezaCompleta = false; break; }
        }
    }
    if (!limpezaCompleta) {
        return _abortarMontagem("a limpeza da regiao foi recusada");
    }
    var i;
    for (i = 0; i < clips.length; i++) {           // 1) falas primeiro
        if (String(clips[i].audio || "") === "fala") {
            clipeDoPlantio = _csRotuloClip(clips[i], i);
            if (!_poe(clips[i])) {
                return _abortarMontagem("overwrite de fala recusado");
            }
        }
    }
    if (!_audioTrackIgualFoto(fotoTimeline, 0)) {
        return _abortarMontagem("o plantio de fala alterou a trilha protegida A1");
    }
    var baseline = _snapshotA();                    // 2) trilha + falas = intocáveis
    for (i = 0; i < clips.length; i++) {           // 3) B-roll (vídeo puro)
        if (String(clips[i].audio || "") !== "fala") {
            clipeDoPlantio = _csRotuloClip(clips[i], i);
            if (!_poe(clips[i])) {
                return _abortarMontagem("overwrite de B-roll recusado");
            }
        }
    }
    var varridos = 0, vistosAudio = {};             // 4) B-roll deve ser video-only de fato
    for (var a2 = 0; a2 < seq.audioTracks.numTracks; a2++) {
        var aT2 = seq.audioTracks[a2];
        for (var k2 = 0; k2 < aT2.clips.numItems; k2++) {
            var cl2 = aT2.clips[k2];
            var chaveA = String(a2) + "|" + _keyClip(cl2);
            vistosAudio[chaveA] = (vistosAudio[chaveA] || 0) + 1;
            if (vistosAudio[chaveA] > (baseline[chaveA] || 0)) {
                return _abortarMontagem("B-roll produziu audio inesperado");
            }
        }
    }
    for (var chaveBase in baseline) {
        if (baseline.hasOwnProperty(chaveBase) &&
            (vistosAudio[chaveBase] || 0) !== baseline[chaveBase]) {
            return _abortarMontagem("B-roll alterou o baseline de audio");
        }
    }
    var backupRemovido = _apagarBackup(backupTimeline);
    // A bin antiga so e reciclada quando o clone ja saiu: enquanto ele existe,
    // pode referenciar subclips tecnicos da montagem anterior.
    if (backupRemovido) {
        var binPreparados = _binMontagem();
        if (binPreparados) {
            for (var pb = 0; pb < preparados.length; pb++) {
                if (preparados[pb].alvo !== preparados[pb].pi) {
                    try { preparados[pb].alvo.moveBin(binPreparados); } catch (ePB) {}
                }
            }
        }
    }
    return "OK " + _csJson({ ok: ok, falhas: falhas, semMedia: semMedia,
                              casadosPorNome: varreduraMidia.porBasename,
                              total: clips.length, audioVarrido: varridos,
                              enquadrados: enquadrados, semMetadado: semMetadado,
                              fpsPlano: fpsPlano, fpsTimeline: fpsMontagem,
                              planoRebaseado: fpsRebaseado,
                              duracaoDivergente: duracaoDivergente,
                              videoOnlyFalhas: videoOnlyFalhas,
                              plantiosTemporaisCurtos: plantiosTemporaisCurtos,
                              ajustesDeQuadro: ajustesDeQuadro,
                              ajustesQuadro: ajustesQuadro,
                              backupResidual: backupRemovido ? null : {
                                  id: backupTimeline.id, nome: backupTimeline.nome
                              } });
}

/* Fail-safe do pos-aplicador temporal. Se o helper/XML nao concluir, troca o
 * plantio curto por um subclip video-only a 100% que ocupa o slot inteiro.
 * Para slow perto do fim da midia, desloca a janela para tras em vez de pedir
 * frames alem do source_out conhecido. A degradacao e explicita e validada. */
function criarRitmoRestaurar(seqId, seqNome, eventoJson) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = _seqPorId(seqId);
    if (!seq && seqNome) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (String(app.project.sequences[s].name) === String(seqNome)) {
                    seq = app.project.sequences[s]; break;
                }
            }
        } catch (eSeq) {}
    }
    if (!seq) { return "ERRO nao achei a sequencia para restaurar o corte"; }
    var evento;
    try { evento = eval("(" + String(eventoJson || "{}") + ")"); }
    catch (eJ) { return "ERRO evento de ritmo invalido no fallback"; }
    var alvo = (evento && evento.alvo) || {};
    var trackIdx = parseInt(alvo.track, 10);
    if (!(trackIdx >= 0) || trackIdx >= seq.videoTracks.numTracks) {
        return "ERRO a faixa do fallback nao existe";
    }
    var tr = seq.videoTracks[trackIdx], bloqueada = false;
    try { bloqueada = !!tr.isLocked(); } catch (eL) {}
    if (bloqueada) { return "ERRO destrave a V" + (trackIdx + 1) + " para restaurar o corte"; }
    var start = parseFloat(alvo.start), end = parseFloat(alvo.end);
    if (!(isFinite(start) && isFinite(end) && end > start)) {
        return "ERRO intervalo editorial invalido no fallback";
    }
    var dur = end - start;
    var fps = 30;
    try { fps = 254016000000 / parseFloat(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}
    if (!(fps > 0)) { fps = 30; }
    var tol = Math.max(0.003, 0.8 / fps);
    var esperado = String(alvo.orig || alvo.path || alvo.expected_path || "")
        .replace(/\\/g, "/").toLowerCase();
    if (!esperado) { return "ERRO evento sem caminho exato para o fallback"; }

    // Nao sobrescreve uma substituicao do editor que apareceu no mesmo endereco.
    // O alvo deve continuar unico, com inicio e caminho exatos; nest/graphic nao
    // tem mediaPath e portanto falha fechado.
    var alvoAtual = null, alvosExatos = 0;
    for (var c = 0; c < tr.clips.numItems; c++) {
        var existente = tr.clips[c], es = 0, ee = 0, media = "";
        try { es = existente.start.seconds; ee = existente.end.seconds; } catch (eT) { continue; }
        if (Math.abs(es - start) <= tol) {
            try { media = String(existente.projectItem.getMediaPath() || ""); } catch (eM) {}
            var norm = media.replace(/\\/g, "/").toLowerCase();
            if (!norm || norm !== esperado) {
                return "ERRO outra midia, nest ou grafico ocupa o corte; fallback cancelado";
            }
            alvoAtual = existente; alvosExatos++;
        } else if (es < end - tol && ee > start + tol) {
            return "ERRO outro clipe ocupa o intervalo editorial; fallback cancelado";
        }
    }
    if (alvosExatos !== 1 || !alvoAtual) {
        return "ERRO nao reencontrei um unico plantio original no inicio exato";
    }
    var backupItem = null, backupEnd = NaN;
    try { backupItem = alvoAtual.projectItem; backupEnd = alvoAtual.end.seconds; } catch (eBackup) {}
    if (!backupItem || !isFinite(backupEnd)) {
        return "ERRO nao consegui guardar o plantio original para rollback";
    }

    var pi = _itemPorMedia(String(alvo.orig || alvo.path || alvo.expected_path || ""));
    if (!pi || typeof pi.createSubClip !== "function") {
        return "ERRO nao achei o master para restaurar o corte";
    }
    var masterMedia = "";
    try { masterMedia = String(pi.getMediaPath() || ""); } catch (ePM) {}
    if (esperado && masterMedia.replace(/\\/g, "/").toLowerCase() !== esperado) {
        return "ERRO o master encontrado nao corresponde ao arquivo do corte";
    }
    var sourceIn = parseFloat(alvo.source_in != null ? alvo.source_in : alvo["in"]);
    var sourceOut = parseFloat(alvo.source_out != null ? alvo.source_out : alvo.out);
    if (!isFinite(sourceIn)) { sourceIn = 0; }
    if (!isFinite(sourceOut) || sourceOut <= sourceIn) { sourceOut = sourceIn + dur; }

    // Se a janela ritmica e curta, termina no out conhecido e recupera handles
    // anteriores. Rampas com fonte suficiente conservam seu in original.
    var fallbackIn = sourceIn, fallbackOut = sourceIn + dur;
    if (sourceOut - sourceIn < dur - tol) {
        fallbackOut = sourceOut;
        fallbackIn = fallbackOut - dur;
    }
    if (fallbackIn < 0) { fallbackIn = 0; fallbackOut = dur; }
    var mediaOut = NaN;
    try { mediaOut = parseFloat(pi.getOutPoint().seconds); } catch (eMO) {}
    // getOutPoint pode carregar um out temporario antigo do ProjectItem. So o
    // trate como limite fisico quando ele ainda cobre o source_out ja comprovado.
    if (isFinite(mediaOut) && mediaOut >= sourceOut - tol &&
        fallbackOut > mediaOut + tol) {
        fallbackOut = mediaOut;
        fallbackIn = Math.max(0, fallbackOut - dur);
    }
    if (!(fallbackOut - fallbackIn >= dur - tol)) {
        return "ERRO a midia nao tem duracao para o fallback a 100%";
    }
    fallbackOut = fallbackIn + dur;

    var sc = null;
    try {
        var t0 = new Time(); t0.seconds = fallbackIn;
        var t1 = new Time(); t1.seconds = fallbackOut;
        var nome = "DECUPA.VIDEO FALLBACK 100% " + String(alvo.take_id || "corte") + " " +
                   String((new Date()).getTime());
        sc = pi.createSubClip(nome, t0, t1, 0, 1, 0);
    } catch (eSC) { sc = null; }
    if (!sc) { return "ERRO nao consegui criar o fallback video-only"; }
    try {
        var root = app.project.rootItem;
        for (var b = 0; b < root.children.numItems; b++) {
            var bin = root.children[b];
            if (String(bin.name) === "DECUPA.VIDEO ▸ MONTAGEM (auto)" && _csEhBin(bin)) {
                sc.moveBin(bin); break;
            }
        }
    } catch (eBin) {}

    function _clipExatoUnico() {
        var achado = null, total = 0;
        for (var x = 0; x < tr.clips.numItems; x++) {
            var item = tr.clips[x], xs = NaN, xp = "";
            try { xs = item.start.seconds; } catch (eXS) {}
            if (!isFinite(xs) || Math.abs(xs - start) > tol) { continue; }
            try { xp = String(item.projectItem.getMediaPath() || ""); } catch (eXP) {}
            if (xp.replace(/\\/g, "/").toLowerCase() !== esperado) { continue; }
            achado = item; total++;
        }
        return total === 1 ? achado : null;
    }
    function _mesmoProjectItem(a, b) {
        if (a === b) { return true; }
        var aid = "", bid = "";
        try { aid = String(a && a.nodeId || ""); } catch (eAI) {}
        try { bid = String(b && b.nodeId || ""); } catch (eBI) {}
        return !!aid && aid === bid;
    }
    function _backupIntacto() {
        var atual = _clipExatoUnico();
        if (!atual) { return false; }
        try {
            return _mesmoProjectItem(atual.projectItem, backupItem) &&
                   Math.abs(atual.end.seconds - backupEnd) <= tol;
        } catch (eI) { return false; }
    }
    function _rollbackOriginal() {
        // Overwrite direto e mais seguro que apagar primeiro: se o host recusar
        // o rollback, ao menos preserva o ultimo plantio em vez de abrir vazio.
        var voltou = false;
        try { tr.overwriteClip(backupItem, start); voltou = true; }
        catch (eRB) {
            try { var rt = new Time(); rt.seconds = start; tr.overwriteClip(backupItem, rt); voltou = true; }
            catch (eRB2) {}
        }
        if (!voltou) { return false; }
        var original = _clipExatoUnico();
        if (!original) { return false; }
        try {
            if (Math.abs(original.end.seconds - backupEnd) > tol) {
                var re = new Time(); re.seconds = backupEnd; original.end = re;
            }
            return Math.abs(original.end.seconds - backupEnd) <= tol;
        } catch (eRE) { return false; }
    }

    var inseriu = false;
    try { tr.overwriteClip(sc, start); inseriu = true; }
    catch (eO) {
        try { var tt = new Time(); tt.seconds = start; tr.overwriteClip(sc, tt); inseriu = true; }
        catch (eO2) {}
    }
    if (!inseriu) {
        if (_backupIntacto()) {
            try { sc.moveBin(app.project.rootItem); sc.deleteBin(); } catch (eDel0) {}
            return "ERRO nao consegui sobrescrever o plantio curto com o fallback; " +
                   "plantio original permaneceu intacto";
        }
        var rollbackInsercao = _rollbackOriginal();
        if (rollbackInsercao) {
            try { sc.moveBin(app.project.rootItem); sc.deleteBin(); } catch (eDel) {}
        }
        return "ERRO nao consegui sobrescrever o plantio curto com o fallback" +
               (rollbackInsercao ? "; plantio original restaurado" : "; rollback falhou");
    }

    var restaurado = _clipExatoUnico();
    if (restaurado) {
        try {
            if (Math.abs(restaurado.end.seconds - end) > tol) {
                var fim = new Time(); fim.seconds = end; restaurado.end = fim;
            }
        } catch (eTrim) {}
    }
    var fimReal = NaN;
    try { fimReal = restaurado ? restaurado.end.seconds : NaN; } catch (eFim) {}
    if (!isFinite(fimReal) || Math.abs(fimReal - end) > tol) {
        var rollbackDuracao = _rollbackOriginal();
        if (rollbackDuracao) {
            try { sc.moveBin(app.project.rootItem); sc.deleteBin(); } catch (eDel2) {}
        }
        return "ERRO o fallback entrou, mas nao cobriu o fim do slot" +
               (rollbackDuracao ? "; plantio original restaurado" : "; rollback falhou");
    }
    return "OK " + _csJson({ restaurado: true, videoOnly: true, velocidade: 1,
                              track: trackIdx, start: start, end: end,
                              source_in: fallbackIn, source_out: fallbackOut,
                              motivo: "ritmo nao aplicado; corte mantido a 100%" });
}

/* Reencontra um alvo temporal do Diretor e exporta o estado corrente da sequencia.
 * A chamada acontece de novo antes de CADA troca: nenhum TrackItem atravessa uma
 * importacao/transaction do helper UXP como referencia velha. */
function criarRitmoPreparar(seqId, seqNome, xmlPath, eventoJson) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = _seqPorId(seqId);
    if (!seq && seqNome) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (String(app.project.sequences[s].name) === String(seqNome)) {
                    seq = app.project.sequences[s]; break;
                }
            }
        } catch (eSeq) {}
    }
    if (!seq) { return "ERRO a sequencia do rascunho mudou ou foi fechada"; }
    var evento;
    try { evento = eval("(" + String(eventoJson || "{}") + ")"); }
    catch (eJ) { return "ERRO evento de ritmo invalido"; }
    var alvo = (evento && evento.alvo) || {};
    if (!alvo.take_id) { return "ERRO evento sem take_id; nao vou adivinhar o corte"; }
    var trackIdx = parseInt(alvo.track, 10);
    if (!(trackIdx >= 0) || trackIdx >= seq.videoTracks.numTracks) {
        return "ERRO a faixa V" + (trackIdx + 1) + " nao existe mais";
    }
    var tr = seq.videoTracks[trackIdx], bloqueada = false;
    try { bloqueada = !!tr.isLocked(); } catch (eL) {}
    if (bloqueada) { return "ERRO destrave a V" + (trackIdx + 1) + " para aplicar o ritmo"; }
    var fps = 30;
    try { fps = 254016000000 / parseFloat(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}
    if (!(fps > 0)) { fps = 30; }
    var tol = Math.max(0.002, 0.8 / fps);
    var start = parseFloat(alvo.start), end = parseFloat(alvo.end);
    var paramsRitmo = evento && evento.params || {};
    var tipoRitmo = String(evento && (evento.tipo || paramsRitmo.tipo) || "");
    var ehTemporal = tipoRitmo === "slowmo_constante" || tipoRitmo === "speed_ramp_linear";
    var sourceIn = parseFloat(alvo.source_in != null ? alvo.source_in : alvo["in"]);
    var sourceOut = parseFloat(alvo.source_out != null ? alvo.source_out : alvo.out);
    var nodeEsperado = String(alvo.expectedNodeId || alvo.expected_nodeId || alvo.nodeId || "");
    var esperado = String(alvo.expected_path || alvo.path || alvo.orig || "")
        .replace(/\\/g, "/").toLowerCase();
    var achado = null, divergentes = [];
    for (var c = 0; c < tr.clips.numItems; c++) {
        var cl = tr.clips[c], cs = cl.start.seconds, ce = cl.end.seconds;
        if (Math.abs(cs - start) > tol) {
            if (cs < end - tol && ce > start + tol) {
                return "ERRO outro clipe ocupa a cauda do intervalo; clone cancelado";
            }
            continue;
        }
        // O plantio de slow/ramp pode ser mais curto que o slot final; rampas
        // maiores ja foram aparadas para nunca invadir o corte seguinte.
        if ((!ehTemporal && Math.abs(ce - end) > tol) ||
            (ehTemporal && (ce <= cs || ce > end + tol))) { continue; }
        var media = "";
        try { media = String(cl.projectItem.getMediaPath() || ""); } catch (eM) {}
        var norm = media.replace(/\\/g, "/").toLowerCase();
        if (esperado && norm !== esperado) {
            divergentes.push(media || String(cl.name || "clipe"));
            return "ERRO outra midia, nest ou grafico ocupa o intervalo; clone cancelado";
        }
        var nodeId = "", trackItemNodeId = "";
        try { nodeId = String(cl.projectItem.nodeId || ""); } catch (eN) {}
        try { trackItemNodeId = String(cl.nodeId || ""); } catch (eTN) {}
        if (nodeEsperado && nodeId !== nodeEsperado) { continue; }
        var cin = 0, cout = 0;
        try { cin = cl.inPoint.seconds; cout = cl.outPoint.seconds; } catch (eIO) { continue; }
        if (isFinite(sourceIn) && Math.abs(cin - sourceIn) > tol) { continue; }
        if (ehTemporal && isFinite(sourceOut) && cout > sourceOut + tol) { continue; }
        if (achado) {
            return "ERRO mais de um clipe ocupa o inicio do intervalo; clone cancelado";
        }
        achado = { cl: cl, path: media, start: cs, end: ce, nodeId: nodeId,
                   trackItemNodeId: trackItemNodeId,
                   sourceIn: cin, sourceOut: cout };
    }
    if (!achado) {
        return "ERRO nao reencontrei " + String(alvo.take_id) + " na V" + (trackIdx + 1) +
               " pelo corte e arquivo" + (divergentes.length ? "; havia outra midia no lugar" : "");
    }
    try {
        for (var t = 0; t < tr.transitions.numItems; t++) {
            var tx = tr.transitions[t];
            if (tx.start.seconds < achado.end - tol && tx.end.seconds > achado.start + tol) {
                return "ERRO o corte " + String(alvo.take_id) +
                       " tem transicao; remova-a antes de aplicar o ritmo";
            }
        }
    } catch (eTr) {}
    try { app.project.activeSequence = seq; app.project.openSequence(String(seq.sequenceID)); } catch (eOpen) {}
    var ok = false;
    try {
        var xmlFile = new File(String(xmlPath));
        ok = !!seq.exportAsFinalCutProXML(xmlFile.fsName);
    } catch (eX) { return "ERRO nao consegui exportar o corte para o aplicador: " + eX; }
    if (!ok) { return "ERRO o Premiere recusou o XML temporario do ritmo"; }
    var tempName = String(alvo.temp_name || ("VIBE_RAMP_TMP_DIR_" + (new Date()).getTime()));
    var sourceInFinal = isFinite(sourceIn) ? sourceIn : achado.sourceIn;
    var sourceOutFinal = isFinite(sourceOut) ? sourceOut : achado.sourceOut;
    var finalEnd = achado.start + Math.max(0, end - start);
    return "OK " + _csJson({
        sequenceID: String(seq.sequenceID || ""), fps: Math.round(fps * 1000) / 1000,
        target: { track: trackIdx, start: achado.start, end: finalEnd,
                  timeline_start: start, timeline_end: end, plant_end: achado.end,
                  source_in: sourceInFinal, source_out: sourceOutFinal,
                  path: achado.path, expected_path: achado.path,
                  nodeId: achado.nodeId, expected_nodeId: achado.nodeId,
                  trackItemNodeId: achado.trackItemNodeId,
                  name: String(achado.cl.name || "clipe"),
                  take_id: String(alvo.take_id), temp_name: tempName },
        identity: { track: trackIdx, start: achado.start, end: finalEnd,
                    plant_end: achado.end, source_in: sourceInFinal,
                    source_out: sourceOutFinal, orig: achado.path,
                    nodeId: achado.nodeId, trackItemNodeId: achado.trackItemNodeId,
                    take_id: String(alvo.take_id) },
        videoOnly: true
    });
}
