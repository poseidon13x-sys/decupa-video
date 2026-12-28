#target premierepro
/*
 * SPIKE de viabilidade do "Decupar selecao" (Modo Livre / F4).
 * S1 restaura a cor e S2 move de volta. S3 faz um corte REAL e nao desfaz;
 * Ctrl+Z desfaz o corte. Roda na selecao da sequencia ativa.
 *
 * Responde 3 perguntas e grava um JSON num arquivo (o painel lê e me manda):
 *   S1 label de cor por trackItem  -> qual API existe (setColorLabel/colorLabel/QE)
 *   S2 mover clipe na mesma track   -> clip.move funciona? volta certo?
 *   S3 razor com fps fracionário    -> razor por ticks e/ou timecode na track ativa
 *
 * $.global.spikeLivre(outPath) -> "OK <outPath>" | "ERRO ..."
 */
function _spkJson(o) {
    if (o === null || o === undefined) { return "null"; }
    if (typeof o === "number" || typeof o === "boolean") { return String(o); }
    if (typeof o === "string") { return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"'; }
    if (o instanceof Array) { var a = []; for (var i = 0; i < o.length; i++) { a.push(_spkJson(o[i])); } return "[" + a.join(",") + "]"; }
    var p = []; for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _spkJson(o[k])); } } return "{" + p.join(",") + "}";
}
function _spkProbe(obj, nomes) {
    // testa quais métodos/propriedades existem no objeto (sem chamar)
    var r = {};
    for (var i = 0; i < nomes.length; i++) {
        var nm = nomes[i], tipo = "ausente";
        try { var v = obj[nm]; tipo = (v === undefined) ? "ausente" : typeof v; } catch (e) { tipo = "erro"; }
        r[nm] = tipo;
    }
    return r;
}

$.global.spikeLivre = function (outPath) {
    var rel = { versao: 1, host: "", seq: "", fps_ticks: "", n_sel: 0,
                S1_label: {}, S2_move: {}, S3_razor: {} };
    try { rel.host = String(app.version || ""); } catch (eV) {}
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var seq = app.project.activeSequence;
    if (!seq) { return "ERRO abra uma sequência (com clipes selecionados)"; }
    rel.seq = String(seq.name);
    try { rel.fps_ticks = String(seq.getSettings().videoFrameRate.ticks); } catch (eF) {}

    // acha o 1º clipe de vídeo selecionado
    var clip = null, trackIx = -1;
    try {
        for (var t = 0; t < seq.videoTracks.numTracks && !clip; t++) {
            var tr = seq.videoTracks[t];
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c];
                var sel = false; try { sel = cl.isSelected(); } catch (e) {}
                if (sel) { clip = cl; trackIx = t; rel.n_sel++; }
            }
        }
    } catch (eSel) {}
    if (!clip) { return "ERRO selecione ao menos 1 clipe de vídeo na timeline"; }

    // ---- S1: label de cor por trackItem ----
    rel.S1_label.dom_props = _spkProbe(clip, ["setColorLabel", "colorLabel", "getColorLabel"]);
    // leitura atual + tentativa de escrita/restauração
    try {
        var antes = null;
        try { antes = clip.getColorLabel(); } catch (eG) { antes = null; }
        try { if (antes === null && clip.colorLabel !== undefined) { antes = clip.colorLabel; } } catch (eG2) {}
        rel.S1_label.valor_antes = String(antes);
        var okSet = false;
        try { clip.setColorLabel(4); okSet = true; } catch (eS) {}
        if (!okSet) { try { clip.colorLabel = 4; okSet = true; } catch (eS2) {} }
        rel.S1_label.escreveu = okSet;
        var depois = null;
        try { depois = clip.getColorLabel(); } catch (eD) { try { depois = clip.colorLabel; } catch (eD2) {} }
        rel.S1_label.valor_depois = String(depois);
        // restaura
        if (okSet && antes !== null) {
            try { clip.setColorLabel(Number(antes)); } catch (eR) { try { clip.colorLabel = Number(antes); } catch (eR2) {} }
        }
    } catch (eS1) { rel.S1_label.erro = String(eS1); }
    // via QE (fallback)
    try {
        app.enableQE();
        var qseq = qe.project.getActiveSequence();
        var qtr = qseq.getVideoTrackAt(trackIx);
        var qcl = qtr.getItemAt(0);
        rel.S1_label.qe_props = _spkProbe(qcl, ["setColorLabel", "colorLabel"]);
    } catch (eQ) { rel.S1_label.qe_erro = String(eQ); }

    // ---- S2: mover clipe na mesma track (e voltar) ----
    rel.S2_move.props = _spkProbe(clip, ["move", "start", "end"]);
    try {
        var s0 = null; try { s0 = clip.start.seconds; } catch (e) {}
        rel.S2_move.start_antes = s0;
        var okMove = false;
        try { clip.move(1.0); okMove = true; } catch (eM) { rel.S2_move.erro_move = String(eM); }
        var s1 = null; try { s1 = clip.start.seconds; } catch (e) {}
        rel.S2_move.start_depois = s1;
        rel.S2_move.moveu = okMove && (s1 !== s0);
        if (okMove) { try { clip.move(-1.0); } catch (eMB) { rel.S2_move.erro_volta = String(eMB); } }
        var s2 = null; try { s2 = clip.start.seconds; } catch (e) {}
        rel.S2_move.voltou_ok = (s2 !== null && s0 !== null && Math.abs(s2 - s0) < 0.01);
    } catch (eS2) { rel.S2_move.erro = String(eS2); }
    // beginUndoGroup existe?
    rel.S2_move.undo = _spkProbe(app, ["beginUndoGroup", "endUndoGroup"]);

    // ---- S3: razor com fps fracionário (por ticks e por timecode) ----
    try {
        app.enableQE();
        var qs = qe.project.getActiveSequence();
        var qt = qs.getVideoTrackAt(trackIx);
        rel.S3_razor.track_props = _spkProbe(qt, ["razor", "numItems"]);
        // ponto de corte = meio do clipe (em segundos)
        var mid = 0;
        try { mid = (clip.start.seconds + clip.end.seconds) / 2; } catch (e) {}
        rel.S3_razor.ponto_s = mid;
        // tenta razor por TICKS (string) e por TIMECODE (HH:MM:SS:FF); reporta qual não lançou
        var ticks = String(Math.round(mid * 254016000000));
        rel.S3_razor.ticks = ticks;
        try { qt.razor(ticks); rel.S3_razor.razor_ticks = "ok"; }
        catch (eRt) { rel.S3_razor.razor_ticks = "erro: " + eRt; }
        // (o razor por ticks, se funcionou, já cortou — não desfazemos aqui; é teste)
        rel.S3_razor.nota = "se razor_ticks=ok, houve um corte de teste no meio do clipe (Ctrl+Z desfaz).";
    } catch (eS3) { rel.S3_razor.erro = String(eS3); }

    // grava o relatório
    try {
        var f = new File(outPath);
        f.encoding = "UTF-8"; f.open("w"); f.write(_spkJson(rel)); f.close();
    } catch (eW) { return "ERRO não consegui gravar o relatório: " + eW; }
    return "OK " + outPath;
};
