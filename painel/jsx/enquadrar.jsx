/**********************************************************************
 * enquadrar.jsx  (DECUPA.VIDEO v4 — Fase F)
 * --------------------------------------------------------------------
 * Porte adaptado de EnquadrarPorAltura.jsx + MosaicoVertical.jsx do painel original.
 * Mesma matemática, com 4 diferenças:
 *   1) Pontos de entrada nomeados  $.global.enq*  (o painel chama por nome).
 *   2) enqAltura(soSelecao): age só na seleção quando pedido (e há seleção);
 *      senão, sequência inteira (fallback).
 *   3) enqPan(direcao): pan horizontal em 3 posições úteis (esq/centro/dir),
 *      calculado a partir da sobra horizontal (srcW*escala vs seqW).
 *   4) Avisos inteligentes: em vez de alert(), devolve JSON com
 *      { ok, ajustados, pulados_keyframe:[nomes], suspeita_scaleframe:[nomes] }.
 *      suspeita_scaleframe = clipes cuja escala atual é ~4x a esperada
 *      (sintoma de "Definir como tamanho do quadro" — não são mexidos, só avisados).
 *
 * O caminho do filedefs_cache.json é PARAMETRIZÁVEL (arg cachePath); sem ele,
 * usa somente os metadados XMP do clipe. A política é PREENCHER: usa largura
 * e altura exibidas e aplica max(seqW/srcW, seqH/srcH)*100.
 *
 * Contrato de retorno: "OK <json>"  |  "ERRO <motivo>"  (o painel faz jsonDe()).
 **********************************************************************/
#target premierepro

// =============================== CONFIG ===============================
var EQ_CACHE_PATH = "";
var EQ_NOMES_MOTION   = ["motion", "movimento"];
var EQ_NOMES_SCALE    = ["scale", "escala", "echelle", "skalierung", "escala uniforme"];
var EQ_NOMES_POSITION = ["position", "posicao", "posição", "position xy", "posicao xy"];
var EQ_NOMES_ROTATION = ["rotation", "rotação", "rotacao", "rotation angle", "angle de rotation"];
var EQ_NS_XMP = "http://ns.adobe.com/premierePrivateProjectMetaData/1.0/";
var EQ_COORD_NORM = true;   // Position em coordenadas normalizadas 0..1
// tolerância pra considerar a posição "já no centro" (~0,2% do quadro).
var EQ_EPS_POS = EQ_COORD_NORM ? 0.002 : 2.0;
// razão escala-atual / escala-esperada acima da qual suspeitamos de "Frame Size".
// 4.0 (era 3.0): fonte 5888x3312 CRUA a 100% numa sequência 1080p dá razão 3,07 —
// com 3.0 a heurística marcava a sequência INTEIRA como "ajustar ao quadro" e não
// enquadrava nada (bug reportado pelo editor, jul/2026). O comentário original do
// o painel original já dizia "~4x".
var EQ_SCALEFRAME_RAZAO = 4.0;
// =====================================================================


// ---------------- ENTRADA: enquadrar pela altura ----------------
// soSelecao (bool): true = só nos clipes selecionados (se houver); senão inteira.
// forcar (bool): ignora a suspeita de "ajustar ao quadro" e enquadra mesmo assim
// (o editor confirmou no painel que não usa o recurso).
$.global.enqAltura = function (soSelecao, cachePath, forcar) {
    try {
        if (cachePath) { EQ_CACHE_PATH = String(cachePath); EQ_cacheReset(); }
        soSelecao = _eqBool(soSelecao);
        forcar = _eqBool(forcar);
        var seq = app.project && app.project.activeSequence;
        if (!seq) { return "ERRO sem sequência ativa"; }
        var setg = seq.getSettings();
        var seqW = setg ? setg.videoFrameWidth : 0;
        var seqH = setg ? setg.videoFrameHeight : 0;
        if (!seqH || !seqW) { return "ERRO não consegui ler o tamanho da sequência"; }

        var alvo = _eqColetar(seq, soSelecao);
        if (alvo.erro) { return "ERRO " + alvo.erro; }
        var clips = alvo.clips;
        var out = { ok: true, escopo: alvo.usouSelecao ? "selecao" : "sequencia",
                    seqW: seqW, seqH: seqH, total: clips.length, ajustados: 0, ja_ok: 0,
                    sem_scale: 0, sem_resolucao: 0,
                    sem_metadado: 0, rotacionados: 0, recentralizados: 0,
                    pulados_keyframe: [], suspeita_scaleframe: [] };
        // enquadrar = tela cheia NO CENTRO: mosaico/pan/posição na mão não pode sobrar
        // (mesma convenção de coordenadas do mosaico).
        var centroQuadro = EQ_COORD_NORM ? [0.5, 0.5] : [seqW * 0.5, seqH * 0.5];

        var preparados = [];
        for (var i = 0; i < clips.length; i++) {
            var clip = clips[i];
            if (!clip || !clip.projectItem) { continue; }
            var meta = _eqSrcMeta(clip.projectItem);
            var plano = _eqPlanoEnquadramento(seqW, seqH, meta);
            if (!plano) { out.sem_resolucao++; continue; }        // adjustment layer, matte, grafico
            plano.centro = centroQuadro;
            if (plano.degradado) { out.sem_metadado++; }
            var cur = _eqGetScale(clip);
            if (!forcar && cur != null && plano.escala > 0 &&
                    (cur / plano.escala) >= EQ_SCALEFRAME_RAZAO) {
                out.suspeita_scaleframe.push(_eqNome(clip));      // avisa e NÃO mexe
                continue;
            }
            preparados.push({ clip: clip, plano: plano });
        }
        for (var p = 0; p < preparados.length; p++) {
            var item = preparados[p];
            var r = _eqAplicarEnquadramento(item.clip, item.plano);
            if (!r.ok && r.motivo === "keyframes") {
                out.pulados_keyframe.push(_eqNome(item.clip));
            } else if (!r.ok) {
                out.sem_scale++;
            } else if (r.jaOk) {
                out.ja_ok++;
            } else {
                out.ajustados++;
                if (r.mudouRotacao) { out.rotacionados++; }
                if (r.mudouPos) { out.recentralizados++; }
            }
        }
        return "OK " + _eqJson(out);
    } catch (e) { return "ERRO " + (e && e.message ? e.message : e); }
};


// ---------------- ENTRADA: mosaico vertical N×1 ----------------
$.global.enqMosaico = function (cachePath) {
    try {
        if (cachePath) { EQ_CACHE_PATH = String(cachePath); EQ_cacheReset(); }
        var seq = app.project && app.project.activeSequence;
        if (!seq) { return "ERRO sem sequência ativa"; }
        var setg = seq.getSettings();
        var seqW = setg ? setg.videoFrameWidth : 0;
        var seqH = setg ? setg.videoFrameHeight : 0;
        if (!seqH || !seqW) { return "ERRO não consegui ler o tamanho da sequência"; }

        var sel = _eqSelClips(seq);
        if (sel.length < 2) {
            return "OK " + _eqJson({ ok: false, escopo: "mosaico",
                motivo: "Selecione ao menos 2 clipes empilhados (tracks diferentes) para o mosaico." });
        }
        // track mais ALTO -> topo do frame (slot 0)
        sel.sort(function (a, b) { return b.track - a.track; });

        var N = sel.length;
        var out = { ok: true, escopo: "mosaico", n: N, seqW: seqW, seqH: seqH,
                    ajustados: 0, sem_resolucao: 0, sem_motion: 0, pulados_keyframe: [] };
        for (var k = 0; k < N; k++) {
            var clip = sel[k].clip;
            if (_eqMotionTemKeyframes(clip)) {
                out.pulados_keyframe.push(_eqNome(clip)); continue;
            }
            var srcH = _eqSrcH(clip.projectItem);
            if (!srcH) { out.sem_resolucao++; continue; }
            var escala = (seqH / N) / srcH * 100.0;
            var rs = _eqSetScale(clip, escala);
            if (rs === -2) { out.pulados_keyframe.push(_eqNome(clip)); continue; }
            if (rs !== 1 && rs !== 0) { out.sem_motion++; continue; }
            var yn = (k + 0.5) / N;                              // centro da faixa (0..1)
            var pos = EQ_COORD_NORM ? [0.5, yn] : [seqW * 0.5, seqH * yn];
            _eqSetPos(clip, pos);
            out.ajustados++;
        }
        return "OK " + _eqJson(out);
    } catch (e) { return "ERRO " + (e && e.message ? e.message : e); }
};


// ---------------- ENTRADA: inverter cima ⇄ baixo ----------------
$.global.enqSwap = function () {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) { return "ERRO sem sequência ativa"; }
        var sel = _eqSelClips(seq);
        if (sel.length < 2) {
            return "OK " + _eqJson({ ok: false, escopo: "swap",
                motivo: "Selecione ao menos 2 clipes do mosaico para inverter." });
        }
        var itens = [];
        for (var i = 0; i < sel.length; i++) {
            if (_eqMotionTemKeyframes(sel[i].clip)) {
                return "OK " + _eqJson({ ok: false, escopo: "swap", n: sel.length,
                    motivo: "Há clipe com keyframes em Movimento; nada foi alterado." });
            }
            var p = _eqGetPos(sel[i].clip);
            if (p) { itens.push({ clip: sel[i].clip, x: p[0], y: p[1] }); }
        }
        if (itens.length < 2) {
            return "OK " + _eqJson({ ok: false, escopo: "swap",
                motivo: "Não consegui ler a posição dos clipes selecionados." });
        }
        itens.sort(function (a, b) { return a.y - b.y; });       // cima -> baixo
        var ys = [];
        for (var j = 0; j < itens.length; j++) { ys.push(itens[j].y); }
        var n = itens.length, feitos = 0;
        for (var m = 0; m < n; m++) {
            var novoY = ys[n - 1 - m];                           // Y invertido, X/escala mantidos
            if (_eqSetPos(itens[m].clip, [itens[m].x, novoY]) === 1) { feitos++; }
        }
        return "OK " + _eqJson({ ok: true, escopo: "swap", ajustados: feitos, n: n });
    } catch (e) { return "ERRO " + (e && e.message ? e.message : e); }
};


// ---------------- ENTRADA: pan rápido (esq | centro | dir) ----------------
// Position X em 3 posições úteis mantendo Y e escala. Deslocamento vem da sobra
// horizontal: contentW = srcW*(escala/100); overflow = contentW - seqW.
//   esq  = encosta a borda esquerda do conteúdo no frame  -> mostra o lado esquerdo
//   dir  = encosta a borda direita                        -> mostra o lado direito
//   centro = 0.5
$.global.enqPan = function (direcao, cachePath) {
    try {
        if (cachePath) { EQ_CACHE_PATH = String(cachePath); EQ_cacheReset(); }
        var dir = String(direcao || "centro").toLowerCase();
        var seq = app.project && app.project.activeSequence;
        if (!seq) { return "ERRO sem sequência ativa"; }
        var setg = seq.getSettings();
        var seqW = setg ? setg.videoFrameWidth : 0;
        if (!seqW) { return "ERRO não consegui ler a largura da sequência"; }

        var sel = _eqSelClips(seq);
        if (!sel.length) {
            return "OK " + _eqJson({ ok: false, escopo: "pan",
                motivo: "Selecione ao menos 1 clipe para o pan." });
        }
        var out = { ok: true, escopo: "pan", dir: dir, ajustados: 0,
                    sem_sobra: 0, sem_pos: 0, pulados_keyframe: [] };
        for (var i = 0; i < sel.length; i++) {
            var clip = sel[i].clip;
            if (_eqMotionTemKeyframes(clip)) {
                out.pulados_keyframe.push(_eqNome(clip)); continue;
            }
            var wh = _eqSrcWH(clip.projectItem);
            var scale = _eqGetScale(clip);
            if (!wh || !wh.w || scale == null) { out.sem_pos++; continue; }
            var contentW = wh.w * (scale / 100.0);
            var overflow = contentW - seqW;
            var slackNorm = overflow > 0 ? (overflow / 2.0) / seqW : 0;
            if (overflow <= 0) { out.sem_sobra++; }              // sem sobra: pan só centraliza
            var x = (dir === "esq") ? (0.5 + slackNorm)
                  : (dir === "dir") ? (0.5 - slackNorm)
                  : 0.5;
            var pos = _eqGetPos(clip);
            var y = pos ? pos[1] : 0.5;
            var r = _eqSetPos(clip, [x, y]);
            if      (r === 1)  { out.ajustados++; }
            else if (r === -2) { out.pulados_keyframe.push(_eqNome(clip)); }
            else               { out.sem_pos++; }
        }
        return "OK " + _eqJson(out);
    } catch (e) { return "ERRO " + (e && e.message ? e.message : e); }
};


// ---------------- ENTRADA: contar seleção (pro toggle "só a seleção") ----------------
$.global.enqContarSelecao = function () {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) { return "OK " + _eqJson({ n: 0 }); }
        return "OK " + _eqJson({ n: _eqSelClips(seq).length });
    } catch (e) { return "OK " + _eqJson({ n: 0 }); }
};


// =============================== HELPERS ===============================

function _eqBool(v) { return (v === true || v === "true" || v === "1" || v === 1); }

// coleta [{clip, track}] dos clipes de vídeo SELECIONADOS (nodeId set + fallback isSelected)
function _eqSelClips(seq) {
    var out = [], selSet = {}, temSet = false;
    try {
        var gs = seq.getSelection();
        if (gs && gs.length) {
            for (var s = 0; s < gs.length; s++) {
                if (gs[s] && gs[s].nodeId != null) { selSet[gs[s].nodeId] = true; temSet = true; }
            }
        }
    } catch (e) {}
    var vts = seq.videoTracks;
    for (var t = 0; t < vts.numTracks; t++) {
        var cc = vts[t].clips;
        for (var c = 0; c < cc.numItems; c++) {
            var clip = cc[c];
            if (!clip || !clip.projectItem) { continue; }
            var marcado = false;
            if (temSet && clip.nodeId != null && selSet[clip.nodeId]) { marcado = true; }
            else { try { if (clip.isSelected && clip.isSelected()) { marcado = true; } } catch (e2) {} }
            if (marcado) { out.push({ clip: clip, track: t }); }
        }
    }
    return out;
}

// todos os clipes de vídeo (sequência inteira)
function _eqAllClips(seq) {
    var out = [], vts = seq.videoTracks;
    for (var t = 0; t < vts.numTracks; t++) {
        var cc = vts[t].clips;
        for (var c = 0; c < cc.numItems; c++) {
            var clip = cc[c];
            if (clip && clip.projectItem) { out.push({ clip: clip, track: t }); }
        }
    }
    return out;
}

// escopo: selecao quando pedida; nunca amplia em silencio para a sequencia inteira
function _eqColetar(seq, soSelecao) {
    if (soSelecao) {
        var sel = _eqSelClips(seq);
        if (sel.length) { return { clips: _eqClipsDe(sel), usouSelecao: true }; }
        return { clips: [], usouSelecao: false,
                 erro: "você escolheu só a seleção, mas nada está selecionado" };
    }
    return { clips: _eqClipsDe(_eqAllClips(seq)), usouSelecao: false };
}
function _eqClipsDe(arr) { var o = []; for (var i = 0; i < arr.length; i++) { o.push(arr[i].clip); } return o; }

function _eqNome(clip) {
    try { if (clip.name) { return String(clip.name); } } catch (e) {}
    try { if (clip.projectItem && clip.projectItem.name) { return String(clip.projectItem.name); } } catch (e2) {}
    return "(sem nome)";
}

// ---- propriedade de Motion (scale/position) por displayName multi-idioma ----
function _eqMotionProp(clip, nomes) {
    var comps = clip.components;
    if (!comps) { return null; }
    for (var i = 0; i < comps.numItems; i++) {
        var comp = comps[i];
        var mn = (comp.matchName || "");
        var dn = (comp.displayName || "").toLowerCase();
        if (mn === "AE.ADBE Motion" || _eqInList(dn, EQ_NOMES_MOTION)) {
            var props = comp.properties;
            for (var j = 0; j < props.numItems; j++) {
                var pr = props[j];
                var pdn = (pr.displayName || "").toLowerCase();
                if (_eqInList(pdn, nomes)) { return pr; }
            }
        }
    }
    return null;
}
function _eqInList(s, arr) { for (var k = 0; k < arr.length; k++) { if (s === arr[k]) { return true; } } return false; }

function _eqMotionTemKeyframes(clip) {
    var comps = clip && clip.components;
    if (!comps) { return false; }
    for (var i = 0; i < comps.numItems; i++) {
        var comp = comps[i];
        var dn = String(comp && comp.displayName || "").toLowerCase();
        if (!comp || (comp.matchName !== "AE.ADBE Motion" && !_eqInList(dn, EQ_NOMES_MOTION))) {
            continue;
        }
        var props = comp.properties;
        for (var j = 0; props && j < props.numItems; j++) {
            try {
                if (props[j].isTimeVarying && props[j].isTimeVarying()) { return true; }
            } catch (e) { return true; }
        }
    }
    return false;
}

function _eqPlanoEnquadramento(seqW, seqH, meta) {
    var exibida = meta && meta.exibida;
    var w = exibida && Number(exibida[0]), h = exibida && Number(exibida[1]);
    seqW = Number(seqW); seqH = Number(seqH);
    if (!(seqW > 0 && seqH > 0 && w > 0 && h > 0)) { return null; }
    return { politica: "preencher", escala: Math.max(seqW / w, seqH / h) * 100,
             rotacao: Number(meta.rotacaoAplicar) || 0,
             proveniencia: String(meta.proveniencia || "dimensions"),
             degradado: meta.degradado === true };
}

function _eqAplicarEnquadramento(clip, plano) {
    if (!clip || !plano || !(Number(plano.escala) > 0)) {
        return { ok: false, motivo: "sem_plano" };
    }
    // Motion é uma unidade editorial: keyframe em posição/âncora/rotação/escala
    // recusa o clipe ANTES do primeiro setValue.
    if (_eqMotionTemKeyframes(clip)) { return { ok: false, motivo: "keyframes" }; }
    var escala = _eqMotionProp(clip, EQ_NOMES_SCALE);
    var rotacao = _eqMotionProp(clip, EQ_NOMES_ROTATION);
    if (!escala || !escala.setValue) { return { ok: false, motivo: "sem_scale" }; }
    if (Math.abs(Number(plano.rotacao) || 0) > 0.0001 && (!rotacao || !rotacao.setValue)) {
        return { ok: false, motivo: "sem_rotacao" };
    }
    // plano.centro (opcional): enquadrar devolve o clipe pro centro do quadro, senão
    // sobra o deslocamento do mosaico/pan/ajuste manual. Sem centro, nada muda aqui.
    var novaPos = _eqPar(plano.centro);
    var posicao = novaPos ? _eqMotionProp(clip, EQ_NOMES_POSITION) : null;
    if (posicao && !posicao.setValue) { posicao = null; }   // Motion sem Position: só escala/rotação
    var antigaEscala = null, antigaRotacao = null, antigaPos = null;
    try { antigaEscala = Number(escala.getValue()); } catch (eE) {}
    try { antigaRotacao = rotacao ? Number(rotacao.getValue()) : 0; } catch (eR) {}
    try { antigaPos = posicao && posicao.getValue ? _eqPar(posicao.getValue()) : null; } catch (eP) {}
    var novaEscala = Number(plano.escala), novaRotacao = Number(plano.rotacao) || 0;
    var mudaEscala = !(antigaEscala !== null && isFinite(antigaEscala) &&
                       Math.abs(antigaEscala - novaEscala) < 0.05);
    var mudaRotacao = !!rotacao && !(antigaRotacao !== null && isFinite(antigaRotacao) &&
                       Math.abs(antigaRotacao - novaRotacao) < 0.01);
    var mudaPos = !!posicao && !_eqPosPerto(antigaPos, novaPos);
    try {
        if (mudaRotacao) { rotacao.setValue(novaRotacao, true); }
        if (mudaEscala) { escala.setValue(novaEscala, true); }
        if (mudaPos) { posicao.setValue(novaPos, true); }
        if (escala.getValue && Math.abs(Number(escala.getValue()) - novaEscala) >= 0.05) {
            throw new Error("escala recusada");
        }
        if (rotacao && rotacao.getValue &&
                Math.abs(Number(rotacao.getValue()) - novaRotacao) >= 0.01) {
            throw new Error("rotação recusada");
        }
        if (mudaPos && posicao.getValue &&
                !_eqPosPerto(_eqPar(posicao.getValue()), novaPos)) {
            throw new Error("posição recusada");
        }
        return { ok: true, jaOk: !mudaEscala && !mudaRotacao && !mudaPos,
                 mudouEscala: mudaEscala, mudouRotacao: mudaRotacao, mudouPos: mudaPos };
    } catch (e) {
        // Falha no segundo parâmetro não deixa o primeiro pela metade.
        try { if (mudaEscala && antigaEscala !== null) { escala.setValue(antigaEscala, true); } } catch (eRE) {}
        try { if (mudaRotacao && antigaRotacao !== null) { rotacao.setValue(antigaRotacao, true); } } catch (eRR) {}
        try { if (mudaPos && antigaPos) { posicao.setValue(antigaPos, true); } } catch (eRP) {}
        return { ok: false, motivo: "motion_recusou" };
    }
}

// [x, y] numérico de uma Position (ou null quando não dá pra ler)
function _eqPar(v) {
    if (!v || v.length < 2) { return null; }
    var x = Number(v[0]), y = Number(v[1]);
    if (!isFinite(x) || !isFinite(y)) { return null; }
    return [x, y];
}
function _eqPosPerto(a, b) {
    if (!a || !b) { return false; }
    return Math.abs(a[0] - b[0]) < EQ_EPS_POS && Math.abs(a[1] - b[1]) < EQ_EPS_POS;
}

function _eqGetScale(clip) {
    var pr = _eqMotionProp(clip, EQ_NOMES_SCALE);
    if (!pr || !pr.getValue) { return null; }
    try { var v = pr.getValue(); return (v === null || v === undefined) ? null : Number(v); }
    catch (e) { return null; }
}
// 1 aplicado · 0 já estava · -1 sem scale · -2 tem keyframes
function _eqSetScale(clip, escala) {
    var pr = _eqMotionProp(clip, EQ_NOMES_SCALE);
    if (!pr) { return -1; }
    try {
        if (pr.isTimeVarying && pr.isTimeVarying()) { return -2; }
        if (pr.getValue) {
            var cur = pr.getValue();
            if (cur !== null && cur !== undefined && Math.abs(cur - escala) < 0.05) { return 0; }
        }
        pr.setValue(escala, true);
        return 1;
    } catch (e) { return -1; }
}
// 1 aplicado · -1 sem position · -2 tem keyframes
function _eqSetPos(clip, xy) {
    var pr = _eqMotionProp(clip, EQ_NOMES_POSITION);
    if (!pr) { return -1; }
    try {
        if (pr.isTimeVarying && pr.isTimeVarying()) { return -2; }
        pr.setValue(xy, true);
        return 1;
    } catch (e) { return -1; }
}
function _eqGetPos(clip) {
    var pr = _eqMotionProp(clip, EQ_NOMES_POSITION);
    if (!pr || !pr.getValue) { return null; }
    try { var v = pr.getValue(); if (v && v.length >= 2) { return [v[0], v[1]]; } } catch (e) {}
    return null;
}

// ---- orientação canônica: manifestos da F3 -> XMP -> filedefs legado ----
function _eqMetaDimensoes(w, h, proveniencia, degradado) {
    w = Number(w); h = Number(h);
    if (!(w > 0 && h > 0)) { return null; }
    return { codificada: [w, h], exibida: [w, h], rotacaoMetadado: 0,
             rotacaoAplicar: 0, proveniencia: proveniencia || "dimensions",
             degradado: degradado === true };
}

function _eqNormalizarMeta(raw) {
    if (!raw) { return null; }
    var exibida = raw.exibida;
    if (exibida && exibida.length >= 2 && Number(exibida[0]) > 0 && Number(exibida[1]) > 0) {
        var codificada = raw.codificada && raw.codificada.length >= 2 ? raw.codificada : exibida;
        return { codificada: [Number(codificada[0]), Number(codificada[1])],
                 exibida: [Number(exibida[0]), Number(exibida[1])],
                 rotacaoMetadado: Number(raw.rotacaoMetadado) || 0,
                 rotacaoAplicar: Number(raw.rotacaoAplicar) || 0,
                 proveniencia: String(raw.proveniencia || "dimensions"),
                 degradado: raw.degradado === true };
    }
    if (raw instanceof Array && raw.length >= 2) {
        return _eqMetaDimensoes(raw[0], raw[1], "legacy_dimensions", true);
    }
    return _eqMetaDimensoes(raw.width || raw.w, raw.height || raw.h,
                            "filedefs_dimensions", true);
}

function _eqEntradasCache(raw) {
    var entradas = {}, fonte = null, k, meta;
    if (!raw || typeof raw !== "object") { return entradas; }
    if (raw.orientacoes && typeof raw.orientacoes === "object") {
        fonte = raw.orientacoes;
    } else if (raw.resolucoes && typeof raw.resolucoes === "object") {
        fonte = raw.resolucoes;
    } else if (!raw.decupagens && !raw.acervos) {
        fonte = raw; // filedefs_cache.json legado
    }
    if (!fonte) { return entradas; }
    for (k in fonte) {
        if (!fonte.hasOwnProperty(k)) { continue; }
        meta = _eqNormalizarMeta(fonte[k]);
        if (meta) { entradas[k] = meta; }
    }
    return entradas;
}

function _eqIndexarEntradas(entradas) {
    var full = {}, baseCount = {}, baseMeta = {}, k;
    for (k in entradas) {
        if (!entradas.hasOwnProperty(k)) { continue; }
        var nk = _eqNormPath(k), meta = _eqNormalizarMeta(entradas[k]);
        if (!nk || !meta) { continue; }
        full[nk] = meta;
        var b = _eqBaseName(nk);
        baseCount[b] = (baseCount[b] || 0) + 1;
        baseMeta[b] = meta;
    }
    var base = {};
    for (var bb in baseCount) {
        if (baseCount.hasOwnProperty(bb) && baseCount[bb] === 1) { base[bb] = baseMeta[bb]; }
    }
    return { full: full, base: base };
}

function _eqIndexarCache(raw) { return _eqIndexarEntradas(_eqEntradasCache(raw)); }

function _eqSrcMeta(pit) {
    // 1) cache canônico por caminho ORIGINAL completo; basename só se for único.
    var cache = _eqCache();
    if (cache) {
        try {
            var p = pit.getMediaPath();
            if (p) {
                var key = _eqNormPath(p);
                if (cache.full[key]) { return cache.full[key]; }
                var bn = _eqBaseName(key);
                if (cache.base[bn]) { return cache.base[bn]; }
            }
        } catch (eCache) {}
    }
    // 2) projeto antigo/offline: dimensões XMP, com degradação declarada.
    try {
        if (ExternalObject.AdobeXMPScript === undefined) {
            ExternalObject.AdobeXMPScript = new ExternalObject("lib:AdobeXMPScript");
        }
        var meta = pit.getProjectMetadata();
        if (meta) {
            var xmp = new XMPMeta(meta);
            var wh = _eqReadWH(xmp, "Column.Intrinsic.VideoInfo");
            if (wh) { return _eqMetaDimensoes(wh.w, wh.h, "xmp_dimensions", true); }
            wh = _eqReadWH(xmp, "Column.Intrinsic.MediaResolution");
            if (wh) { return _eqMetaDimensoes(wh.w, wh.h, "xmp_dimensions", true); }
        }
    } catch (e) {}
    return null;
}
function _eqSrcWH(pit) {
    var meta = _eqSrcMeta(pit), exibida = meta && meta.exibida;
    return exibida ? { w: Number(exibida[0]), h: Number(exibida[1]) } : null;
}
function _eqSrcH(pit) { var wh = _eqSrcWH(pit); return wh ? wh.h : null; }

function _eqReadWH(xmp, prop) {
    try {
        if (xmp.doesPropertyExist(EQ_NS_XMP, prop)) {
            var v = xmp.getProperty(EQ_NS_XMP, prop);
            v = v ? (v.value !== undefined ? v.value : v) : "";
            var m = /(\d+)\s*[x×]\s*(\d+)/.exec(String(v));       // "1920 x 1080"
            if (m) { return { w: parseInt(m[1], 10), h: parseInt(m[2], 10) }; }
        }
    } catch (e) {}
    return null;
}

var _eqCacheObj = null, _eqCacheTentou = false;
function EQ_cacheReset() { _eqCacheObj = null; _eqCacheTentou = false; }
function _eqLerJson(path) {
    var f = new File(path);
    if (!f.exists) { return null; }
    f.encoding = "UTF-8"; if (!f.open("r")) { return null; }
    var txt = f.read(); f.close();
    return eval("(" + txt + ")"); // arquivos locais do próprio projeto; ES3 sem JSON.parse
}
function _eqDirName(path) {
    var p = String(path || "").replace(/\\/g, "/");
    var i = p.lastIndexOf("/"); return i >= 0 ? p.substring(0, i) : "";
}
function _eqAbs(base, path) {
    var p = String(path || "").replace(/\\/g, "/");
    if (!p) { return ""; }
    if (/^[a-zA-Z]:\//.test(p) || p.charAt(0) === "/") { return p; }
    return (String(base || "").replace(/\/$/, "") + "/" + p);
}
function _eqCache() {
    if (_eqCacheTentou) { return _eqCacheObj; }
    _eqCacheTentou = true;
    if (!EQ_CACHE_PATH) { _eqCacheObj = null; return null; }
    try {
        var raw = _eqLerJson(EQ_CACHE_PATH);
        if (!raw) { _eqCacheObj = null; return null; }
        var entradas = _eqEntradasCache(raw);
        // Quando o argumento é vibe_projeto.json, segue todos os manifestos
        // registrados. Isso cobre multi-evento e conserva o caminho completo.
        if (raw.decupagens || raw.acervos) {
            var refs = [], vistos = {}, baseDir = _eqDirName(EQ_CACHE_PATH);
            var dec = raw.decupagens || {};
            if (dec.movimento) { refs.push(dec.movimento); }
            if (dec.fala) { refs.push(dec.fala); }
            var acervos = raw.acervos || {};
            for (var nome in acervos) {
                if (acervos.hasOwnProperty(nome)) { refs.push(acervos[nome]); }
            }
            for (var i = 0; i < refs.length; i++) {
                var caminho = _eqAbs(baseDir, refs[i]), nk = _eqNormPath(caminho);
                if (!caminho || vistos[nk]) { continue; }
                vistos[nk] = true;
                var manifesto = _eqLerJson(caminho);
                var parte = _eqEntradasCache(manifesto);
                for (var k in parte) { if (parte.hasOwnProperty(k)) { entradas[k] = parte[k]; } }
            }
        }
        _eqCacheObj = _eqIndexarEntradas(entradas);
    } catch (e) { _eqCacheObj = null; }
    return _eqCacheObj;
}

function _eqNormPath(p) {
    var s = String(p);
    try { s = decodeURIComponent(s); } catch (e) {}
    s = s.replace(/^file:\/+(localhost\/)?/i, "");
    s = s.replace(/\\/g, "/").toLowerCase();
    return s;
}
function _eqBaseName(p) { var i = p.lastIndexOf("/"); return i >= 0 ? p.substring(i + 1) : p; }

// ---- serializador JSON mínimo (ExtendScript ES3 não tem JSON) ----
function _eqEsc(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
        .replace(/\r/g, " ").replace(/\n/g, " ").replace(/\t/g, " ");
}
function _eqJson(v) {
    if (v === null || v === undefined) { return "null"; }
    var t = typeof v;
    if (t === "number") { return isFinite(v) ? String(v) : "0"; }
    if (t === "boolean") { return v ? "true" : "false"; }
    if (t === "string") { return '"' + _eqEsc(v) + '"'; }
    if (v instanceof Array) {
        var a = []; for (var i = 0; i < v.length; i++) { a.push(_eqJson(v[i])); }
        return "[" + a.join(",") + "]";
    }
    var parts = [];
    for (var k in v) { if (v.hasOwnProperty(k)) { parts.push('"' + _eqEsc(k) + '":' + _eqJson(v[k])); } }
    return "{" + parts.join(",") + "}";
}

"enquadrar.jsx carregado";
