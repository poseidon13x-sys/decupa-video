#target premierepro
/*
 * SPIKE de viabilidade do "proxy automático via AME" (base pra jsx/proxies.jsx).
 * NÃO altera a timeline. No máximo enfileira UM job de proxy no Media Encoder
 * (E3) — que gera um arquivo novo em pasta temporária e tenta anexá-lo; nada é
 * apagado/sobrescrito. Roda contra o projeto aberto.
 *
 * Grava um JSON síncrono (E1/E2/E4 + o jobID enfileirado) e responde "OK <path>".
 * A CONCLUSÃO do E3 é assíncrona: chega ao painel via CSXSEvent "com.vibe.proxy"
 * (o painel escuta e loga em window.__spikeEncoder). Isso valida a ponte de eventos.
 *
 *   E1 métodos/constantes de app.encoder (probe, sem chamar)
 *   E2 varre presets .epr em disco (systempresets + presets do usuário)
 *   E3 encode+attach real de 1 clipe (canProxy && !hasProxy) -> jobID + eventos
 *   E4 canProxy/hasProxy/getProxyPath + ProjectItemType no material real
 *
 * $.global.spikeEncoder(outPath) -> "OK <outPath>" | "ERRO ..."
 */
function _speJson(o) {
    if (o === null || o === undefined) { return "null"; }
    if (typeof o === "number" || typeof o === "boolean") { return String(o); }
    if (typeof o === "string") { return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"'; }
    if (o instanceof Array) { var a = []; for (var i = 0; i < o.length; i++) { a.push(_speJson(o[i])); } return "[" + a.join(",") + "]"; }
    var p = []; for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _speJson(o[k])); } } return "{" + p.join(",") + "}";
}
function _speProbe(obj, nomes) {
    var r = {};
    for (var i = 0; i < nomes.length; i++) {
        var nm = nomes[i], tipo = "ausente";
        try { var v = obj[nm]; tipo = (v === undefined) ? "ausente" : typeof v; } catch (e) { tipo = "erro"; }
        r[nm] = tipo;
    }
    return r;
}
function _speSep() { return (Folder.fs === "Windows") ? "\\" : "/"; }

// empurra evento pro painel (mesma ponte que o proxies.jsx vai usar)
function _speNotify(kind, a, b) {
    try {
        var eoName = (Folder.fs === "Macintosh") ? "PlugPlugExternalObject" : "PlugPlugExternalObject.dll";
        var lib = new ExternalObject("lib:" + eoName);
        if (lib) {
            var ev = new CSXSEvent();
            ev.type = "com.vibe.proxy";
            ev.data = kind + "|" + a + "|" + (b || "");
            ev.dispatch();
        }
    } catch (e) {}
}

// varre uma Folder recursivamente por *.epr (com teto pra não travar)
function _speVarrerEpr(folder, acc, prof, teto) {
    if (!folder || !folder.exists || acc.length >= teto || prof > 6) { return; }
    var itens = null;
    try { itens = folder.getFiles(); } catch (e) { return; }
    if (!itens) { return; }
    for (var i = 0; i < itens.length && acc.length < teto; i++) {
        var it = itens[i];
        if (it instanceof Folder) {
            _speVarrerEpr(it, acc, prof + 1, teto);
        } else if (/\.epr$/i.test(it.name)) {
            var nm = it.name;
            var proxyish = /prox|prores|low|cineform/i.test(nm);
            acc.push({ nome: nm, path: it.fsName, proxyish: proxyish });
        }
    }
}

// acha as pastas de instalação (Premiere/AME) por prefixo dentro de Program Files
function _speDirsAdobe() {
    var out = [];
    var bases = ["C:\\Program Files\\Adobe"];
    for (var b = 0; b < bases.length; b++) {
        var f = new Folder(bases[b]);
        if (!f.exists) { continue; }
        var kids = null; try { kids = f.getFiles(); } catch (e) { kids = null; }
        if (!kids) { continue; }
        for (var i = 0; i < kids.length; i++) {
            if (kids[i] instanceof Folder && /(Premiere Pro|Media Encoder)/i.test(kids[i].name)) {
                out.push(kids[i].fsName + "\\MediaIO\\systempresets");
            }
        }
    }
    return out;
}

$.global.spikeEncoder = function (outPath) {
    var rel = { versao: 1, host: "", tem_projeto: false,
                E1_encoder: {}, E2_presets: { dirs: [], achados: [], candidatos_proxy: [] },
                E3_encode: {}, E4_item: {} };
    try { rel.host = String(app.version || ""); } catch (eV) {}
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    rel.tem_projeto = true;

    // ---- E1: app.encoder existe? quais métodos/constantes? ----
    try {
        var enc = app.encoder;
        rel.E1_encoder.presente = (enc !== undefined && enc !== null);
        if (rel.E1_encoder.presente) {
            rel.E1_encoder.metodos = _speProbe(enc, ["encodeProjectItem", "encodeSequence", "encodeFile",
                "launchEncoder", "startBatch", "bind", "setSidecarXMPEnabled", "setEmbeddedXMPEnabled"]);
            rel.E1_encoder.constantes = {};
            try { rel.E1_encoder.constantes.ENCODE_ENTIRE = String(enc.ENCODE_ENTIRE); } catch (e) {}
            try { rel.E1_encoder.constantes.ENCODE_IN_TO_OUT = String(enc.ENCODE_IN_TO_OUT); } catch (e) {}
            try { rel.E1_encoder.constantes.ENCODE_WORKAREA = String(enc.ENCODE_WORKAREA); } catch (e) {}
            try { rel.E1_encoder.lastExportMediaFolder = String(enc.lastExportMediaFolder); } catch (e) { rel.E1_encoder.lastExportMediaFolder = "ausente"; }
        }
    } catch (eE1) { rel.E1_encoder.erro = String(eE1); }

    // ---- E2: presets .epr em disco ----
    try {
        var dirs = _speDirsAdobe();
        // presets do usuário (Media Encoder)
        try {
            var docs = Folder.myDocuments;
            if (docs && docs.exists) {
                var ame = new Folder(docs.fsName + "\\Adobe\\Adobe Media Encoder");
                if (ame.exists) {
                    var vers = ame.getFiles();
                    for (var v = 0; v < (vers ? vers.length : 0); v++) {
                        if (vers[v] instanceof Folder) { dirs.push(vers[v].fsName + "\\Presets"); }
                    }
                }
            }
        } catch (eU) {}
        rel.E2_presets.dirs = dirs;
        var acc = [];
        for (var d = 0; d < dirs.length; d++) { _speVarrerEpr(new Folder(dirs[d]), acc, 0, 400); }
        rel.E2_presets.achados = acc.length;
        var cand = [];
        for (var a = 0; a < acc.length; a++) { if (acc[a].proxyish) { cand.push(acc[a]); } }
        rel.E2_presets.candidatos_proxy = cand;
    } catch (eE2) { rel.E2_presets.erro = String(eE2); }

    // ---- E4 + acha 1 clipe candidato (canProxy && !hasProxy) ----
    var alvo = null;
    try {
        rel.E4_item.ProjectItemType = {};
        try { rel.E4_item.ProjectItemType.CLIP = String(ProjectItemType.CLIP); } catch (e) {}
        try { rel.E4_item.ProjectItemType.BIN = String(ProjectItemType.BIN); } catch (e) {}
        var achou = { total: 0, com_proxy: 0, sem_proxy: 0, nao_pode: 0, exemplo: null };
        function _speWalk(bin) {
            var kids = bin.children;
            for (var i = 0; i < kids.numItems; i++) {
                var it = kids[i];
                var tp = -1; try { tp = it.type; } catch (e) {}
                if (tp === ProjectItemType.BIN) { _speWalk(it); continue; }
                var pode = false, tem = false;
                try { pode = !!(it.canProxy && it.canProxy()); } catch (e) {}
                if (!pode) { continue; }
                achou.total++;
                try { tem = !!(it.hasProxy && it.hasProxy()); } catch (e) {}
                if (tem) { achou.com_proxy++; } else { achou.sem_proxy++; if (!alvo) { alvo = it; } }
                if (!achou.exemplo) {
                    var pp = ""; try { pp = String(it.getProxyPath()); } catch (e) {}
                    achou.exemplo = { nome: String(it.name), canProxy: pode, hasProxy: tem, proxyPath: pp };
                }
            }
        }
        _speWalk(app.project.rootItem);
        rel.E4_item.varredura = achou;
    } catch (eE4) { rel.E4_item.erro = String(eE4); }

    // ---- E3: encode+attach real de 1 clipe (assíncrono; conclusão via evento) ----
    try {
        // escolhe preset: 1º candidato .mov (prox/prores), senão 1º proxyish, senão nenhum
        var preset = null;
        var cp = rel.E2_presets.candidatos_proxy || [];
        for (var c = 0; c < cp.length; c++) { if (/\.mov|prores/i.test(cp[c].nome)) { preset = cp[c].path; break; } }
        if (!preset && cp.length) { preset = cp[0].path; }
        rel.E3_encode.preset_escolhido = preset || "nenhum";
        rel.E3_encode.tem_alvo = !!alvo;

        if (!alvo) {
            rel.E3_encode.status = "pulado: nenhum clipe sem proxy (canProxy && !hasProxy)";
        } else if (!preset) {
            rel.E3_encode.status = "pulado: nenhum preset de proxy achado (E2)";
            rel.E3_encode.alvo = String(alvo.name);
        } else if (!(app.encoder && app.encoder.encodeProjectItem)) {
            rel.E3_encode.status = "pulado: app.encoder.encodeProjectItem ausente (E1)";
        } else {
            // binds UMA vez
            if (!$.global._speBound) {
                try {
                    app.encoder.bind("onEncoderJobComplete", $.global._speComplete);
                    app.encoder.bind("onEncoderJobError", $.global._speError);
                    app.encoder.bind("onEncoderJobProgress", $.global._speProgress);
                    try { app.encoder.setSidecarXMPEnabled(0); } catch (e) {}
                    try { app.encoder.setEmbeddedXMPEnabled(0); } catch (e) {}
                    $.global._speBound = true;
                } catch (eB) { rel.E3_encode.bind_erro = String(eB); }
            }
            $.global._speJobs = $.global._speJobs || {};
            var destDir = new Folder(Folder.temp.fsName + "\\VIBE_spike_proxy");
            if (!destDir.exists) { destDir.create(); }
            var base = String(alvo.name).replace(/\.[^\.]+$/, "");
            var outMov = destDir.fsName + _speSep() + base + "_Proxy.mov";
            rel.E3_encode.saida = outMov;
            var mediaPath = ""; try { mediaPath = String(alvo.getMediaPath()); } catch (e) {}
            try { app.encoder.launchEncoder(); } catch (eL) {}
            var jobID = null;
            try {
                jobID = app.encoder.encodeProjectItem(alvo, outMov, preset, app.encoder.ENCODE_ENTIRE, 1);
            } catch (eEnc) { rel.E3_encode.encode_erro = String(eEnc); }
            if (jobID && String(jobID) !== "0") {
                $.global._speJobs[String(jobID)] = mediaPath;
                try { app.encoder.startBatch(); } catch (eS) {}
                rel.E3_encode.jobID = String(jobID);
                rel.E3_encode.status = "enfileirado (aguarde o evento com.vibe.proxy no painel)";
                _speNotify("spike-queued", String(jobID), outMov);
            } else {
                rel.E3_encode.jobID = String(jobID);
                rel.E3_encode.status = "encodeProjectItem retornou 0/null (ver encode_erro)";
            }
        }
    } catch (eE3) { rel.E3_encode.erro = String(eE3); }

    // grava relatório síncrono
    try {
        var f = new File(outPath);
        f.encoding = "UTF-8"; f.open("w"); f.write(_speJson(rel)); f.close();
    } catch (eW) { return "ERRO não consegui gravar o relatório: " + eW; }
    return "OK " + outPath;
};

// callbacks assíncronos do AME (empurram evento pro painel)
$.global._speComplete = function (jobID, outputFilePath) {
    var okAttach = "0", tem = "?";
    try {
        var jobs = $.global._speJobs || {};
        var orig = jobs[String(jobID)];
        if (orig) {
            var matches = app.project.rootItem.findItemsMatchingMediaPath(orig, 1);
            if (matches && matches.length) {
                try { matches[0].attachProxy(String(outputFilePath), 0); okAttach = "1"; } catch (eA) { okAttach = "erro:" + eA; }
                try { tem = matches[0].hasProxy() ? "1" : "0"; } catch (eH) {}
            }
            delete jobs[String(jobID)];
        }
    } catch (e) { okAttach = "erro:" + e; }
    _speNotify("spike-complete", String(jobID), "attach=" + okAttach + " hasProxy=" + tem + " out=" + outputFilePath);
};
$.global._speError = function (jobID, msg) { _speNotify("spike-error", String(jobID), String(msg)); };
$.global._speProgress = function (jobID, p) { _speNotify("spike-progress", String(jobID), String(p)); };
