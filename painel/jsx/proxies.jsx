#target premierepro
/*
 * Motor de PROXIES automáticos via Adobe Media Encoder (nativo).
 * Segue o padrão documentado do PProPanel: encodeProjectItem -> job no AME ->
 * onEncoderJobComplete -> attachProxy. NÃO mexe na timeline; só CRIA arquivos de
 * proxy e os ANEXA aos itens (nada é apagado/sobrescrito). Ver docs/premiere-api-conhecimento.md.
 *
 * Contrato (sempre "OK <json>" | "ERRO ..."):
 *   proxVarrerBin(binNodeId)          -> {total, semProxy, comProxy, naoPode, itens:[...]}
 *   proxGerar(binNodeId, preset, dest)-> {enfileirados, pulados, jaTem, semPreset}
 *   proxEstado()                      -> {pendentes, prontos, erros:[{nome,msg}], enfileirados}
 *
 * A CONCLUSÃO chega assíncrona: cada evento do AME dispara um CSXSEvent
 * "com.vibe.proxy" ("kind|jobID|extra") que o painel escuta. proxEstado() é a
 * rede de segurança (polling) caso o evento não chegue.
 */
function _pxJson(o) {
    if (o === null || o === undefined) { return "null"; }
    if (typeof o === "number" || typeof o === "boolean") { return String(o); }
    if (typeof o === "string") { return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"'; }
    if (o instanceof Array) { var a = []; for (var i = 0; i < o.length; i++) { a.push(_pxJson(o[i])); } return "[" + a.join(",") + "]"; }
    var p = []; for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _pxJson(o[k])); } } return "{" + p.join(",") + "}";
}
function _pxSep() { return (Folder.fs === "Windows") ? "\\" : "/"; }
function _pxEhVideo(p) { return /\.(mp4|mov|mxf|avi|mkv|m4v|mts|m2ts|braw|r3d)$/i.test(String(p || "")); }
function _pxEhBin(it) {
    // Quando o enum existe, o tipo já é uma resposta definitiva. O fallback
    // antigo continuava e chamava getMediaPath() em TODO clipe não-bin.
    try { if (typeof ProjectItemType !== "undefined") { return it.type === ProjectItemType.BIN; } } catch (e) {}
    try { return !!(it.children && it.children.numItems >= 0 && !it.getMediaPath()); } catch (e2) {}
    try { return !!(it.children && it.children.numItems >= 0); } catch (e3) { return false; }
}
// Inventário de vídeo em uma passagem: caminho e hasProxy são lidos UMA vez e
// reaproveitados por varrer/gerar/anexar. Evita reentrar no host por propriedade.
function _pxInventarioVideoDaBin(bin, acc) {
    try {
        for (var c = 0; c < bin.children.numItems; c++) {
            var ch = bin.children[c];
            if (_pxEhBin(ch)) { _pxInventarioVideoDaBin(ch, acc); continue; }
            var m = ""; try { m = ch.getMediaPath(); } catch (eM) { m = ""; }
            // [SYNC:ehArquivoDeProxy] item com proxy anexado passa sempre; arquivo
            // que É um proxy (e não tem proxy próprio) fica de fora.
            if (m && _pxEhVideo(m)) {
                var tem = _pxTemProxy(ch);
                if (tem || !_pxEhArqProxy(m)) {
                    acc.push({ item: ch, mediaPath: String(m), temProxy: tem });
                }
            }
        }
    } catch (e) {}
    return acc;
}
function _pxItensVideoDaBin(bin, acc) {
    var inv = _pxInventarioVideoDaBin(bin, []);
    acc = acc || [];
    for (var i = 0; i < inv.length; i++) { acc.push(inv[i].item); }
    return acc;
}
// Busca recursiva com saída antecipada. A versão anterior achatava o projeto
// inteiro mesmo quando a bin desejada era a primeira filha da raiz.
function _pxAcharBin(item, nodeId) {
    try {
        for (var c = 0; c < item.children.numItems; c++) {
            var ch = item.children[c];
            if (!_pxEhBin(ch)) { continue; }
            var nid = ""; try { nid = String(ch.nodeId); } catch (eN) { nid = ""; }
            if (nid === nodeId) { return ch; }
            var achou = _pxAcharBin(ch, nodeId);
            if (achou) { return achou; }
        }
    } catch (e) {}
    return null;
}
function _pxBinPorNodeId(nodeId) {
    nodeId = String(nodeId || "");
    if (!nodeId || nodeId === "0") { return app.project.rootItem; }   // vazio = projeto inteiro
    return _pxAcharBin(app.project.rootItem, nodeId);
}
function _pxProjetoChave() {
    var id = "";
    try { id = String(app.project.documentID || ""); } catch (eD) {}
    if (!id) { try { id = String(app.project.path || ""); } catch (eP) {} }
    return id || "projeto-sem-id";
}
// Cache de wrappers ProjectItem por projeto+bin. O acompanhamento reconsulta
// apenas quem estava pendente; o clique manual passa forcar=1 e reconstrói tudo.
function _pxInventarioPorBin(binNodeId, forcar) {
    var chave = _pxProjetoChave() + "|" + String(binNodeId || "0");
    var cache = $.global._pxInventarioCache = $.global._pxInventarioCache || {};
    if (!forcar && cache[chave] && cache[chave].itens) {
        return { itens: cache[chave].itens, novo: false };
    }
    var bin = _pxBinPorNodeId(binNodeId);
    if (!bin) { return null; }
    var itens = _pxInventarioVideoDaBin(bin, []);
    cache[chave] = { itens: itens };
    return { itens: itens, novo: true };
}
function _pxPodeProxy(it) { try { return !!(it.canProxy && it.canProxy()); } catch (e) { return false; } }
function _pxTemProxy(it) { try { return !!(it.hasProxy && it.hasProxy()); } catch (e) { return false; } }
// [SYNC:ehArquivoDeProxy] mesma regra em coletar.jsx e _debug_proxy.jsx.
// Arquivo que JÁ é proxy (sufixo _proxy.* — inclusive o _proxy_N legado que o
// AME criava ao recusar sobrescrever — ou pasta pai "Proxies") não entra na
// varredura: senão conta como "sem proxy" e o proxGerar faria proxy-de-proxy.
function _pxNorm(s) { return String(s).replace(/\\/g, "/").toLowerCase(); }
function _pxEhArqProxy(mediaPath) {
    var p = _pxNorm(mediaPath || "");
    if (/_proxy(_\d+)?\.\w+$/.test(p)) { return true; }
    var seg = p.split("/");
    return seg.length >= 2 && seg[seg.length - 2] === "proxies";
}
function _pxDirDe(mediaPath) {
    var s = String(mediaPath || "");
    var ix = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
    return ix > 0 ? s.substring(0, ix) : "";
}
function _pxBaseDe(nome) { return String(nome || "clip").replace(/\.[^\.]+$/, ""); }

// empurra evento pro painel (mesma ponte do spike)
function _pxNotify(kind, a, b) {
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

// ---- presets .epr em disco (systempresets + presets do usuário) ----
function _pxVarrerEpr(folder, acc, prof, teto) {
    if (!folder || !folder.exists || acc.length >= teto || prof > 6) { return; }
    var itens = null; try { itens = folder.getFiles(); } catch (e) { return; }
    if (!itens) { return; }
    for (var i = 0; i < itens.length && acc.length < teto; i++) {
        var it = itens[i];
        if (it instanceof Folder) { _pxVarrerEpr(it, acc, prof + 1, teto); }
        else if (/\.epr$/i.test(it.name)) {
            // File.name vem URI-encoded ("Apple%20ProRes...") — decodifica pro dropdown
            var nomeEpr = String(it.name);
            try { nomeEpr = String(it.displayName || decodeURI(nomeEpr)); } catch (eD) {}
            acc.push({ nome: nomeEpr, path: it.fsName, proxyish: /prox|prores|low|cineform/i.test(nomeEpr) });
        }
    }
}
// Mac: os apps da Adobe moram em /Applications/<Adobe X>/<Adobe X>.app e os
// caminhos internos (MediaIO, Settings) ficam DENTRO do bundle, em Contents/.
// Devolve as pastas <bundle>/Contents/<sufixo> que existem de verdade.
function _pxPastasAppMac(regexNome, sufixo) {
    var out = [];
    var apps = new Folder("/Applications");
    var kids = null;
    try { kids = apps.exists ? apps.getFiles() : null; } catch (e) { kids = null; }
    for (var i = 0; kids && i < kids.length; i++) {
        var nm = "";
        try { nm = String(kids[i].displayName || decodeURI(kids[i].name)); } catch (eN) { nm = String(kids[i].name); }
        if (!regexNome.test(nm)) { continue; }
        // o item pode ser a PASTA que contém o bundle, ou o próprio .app
        var base = String(kids[i].fsName).replace(/\\/g, "/");
        var candidatos = [
            base + "/Contents/" + sufixo,
            base + "/" + nm + ".app/Contents/" + sufixo
        ];
        for (var c = 0; c < candidatos.length; c++) {
            var p = new Folder(candidatos[c]);
            if (p.exists) { out.push(p.fsName); break; }
        }
    }
    return out;
}
function _pxDirsAdobe() {
    if (/mac/i.test(String($.os))) {
        return _pxPastasAppMac(/(Premiere Pro|Media Encoder)/i, "MediaIO/systempresets");
    }
    var out = [];
    var f = new Folder("C:\\Program Files\\Adobe");
    if (f.exists) {
        var kids = null; try { kids = f.getFiles(); } catch (e) { kids = null; }
        for (var i = 0; kids && i < kids.length; i++) {
            // Folder.name vem URI-ENCODED no ExtendScript ("Adobe%20Premiere%20Pro%202026")
            // — o regex com espaço nunca casava e os presets do sistema ficavam de fora.
            var nm = "";
            try { nm = String(kids[i].displayName || decodeURI(kids[i].name)); } catch (eN) { nm = String(kids[i].name); }
            if (kids[i] instanceof Folder && /(Premiere Pro|Media Encoder)/i.test(nm)) {
                out.push(kids[i].fsName + "\\MediaIO\\systempresets");
            }
        }
    }
    try {
        var docs = Folder.myDocuments;
        if (docs && docs.exists) {
            var ame = new Folder(docs.fsName + "\\Adobe\\Adobe Media Encoder");
            if (ame.exists) {
                var vers = ame.getFiles();
                for (var v = 0; vers && v < vers.length; v++) { if (vers[v] instanceof Folder) { out.push(vers[v].fsName + "\\Presets"); } }
            }
        }
    } catch (eU) {}
    return out;
}
$.global.proxPresetsSugeridos = function () {
    var dirs = _pxDirsAdobe(), acc = [];
    for (var d = 0; d < dirs.length; d++) { _pxVarrerEpr(new Folder(dirs[d]), acc, 0, 500); }
    var cand = [];
    for (var i = 0; i < acc.length; i++) { if (acc[i].proxyish) { cand.push(acc[i]); } }
    return "OK " + _pxJson({ total: acc.length, candidatos: cand, dirs: dirs });
};

// ---- varredura: quem precisa de proxy nesta bin (ou no projeto) ----
$.global.proxVarrerBin = function (binNodeId, forcarStr) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var lote = _pxInventarioPorBin(binNodeId, String(forcarStr) === "1");
    if (!lote) { return "ERRO_BIN nao achei a bin " + binNodeId; }
    var vids = lote.itens;
    var out = { total: 0, semProxy: 0, comProxy: 0, naoPode: 0, itens: [] };
    for (var i = 0; i < vids.length; i++) {
        var rec = vids[i], it = rec.item;
        out.total++;
        if (!lote.novo && !rec.temProxy) { rec.temProxy = _pxTemProxy(it); }
        if (rec.temProxy) { out.comProxy++; continue; }
        if (rec.podeProxy === undefined) { rec.podeProxy = _pxPodeProxy(it); }
        if (!rec.podeProxy) { out.naoPode++; continue; }
        out.semProxy++;
        var nome = ""; try { nome = String(it.name); } catch (e2) { nome = ""; }
        out.itens.push({ nome: nome, mediaPath: rec.mediaPath });
    }
    return "OK " + _pxJson(out);
};

// ---- gera proxies: enfileira no AME e anexa quando cada job termina ----
$.global.proxGerar = function (binNodeId, presetPath, destino) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    if (!app.encoder || !app.encoder.encodeProjectItem) { return "ERRO_ENCODER app.encoder indisponivel"; }
    presetPath = String(presetPath || "");
    if (!presetPath) { return "OK " + _pxJson({ enfileirados: 0, pulados: 0, jaTem: 0, semPreset: true }); }
    destino = String(destino || "");

    var lote = _pxInventarioPorBin(binNodeId, true);
    if (!lote) { return "ERRO_BIN nao achei a bin " + binNodeId; }

    // binds UMA vez (bind NAO deduplica — pegadinha nº2 da pesquisa)
    if (!$.global._pxBound) {
        try {
            app.encoder.bind("onEncoderJobComplete", $.global._pxComplete);
            app.encoder.bind("onEncoderJobError", $.global._pxError);
            app.encoder.bind("onEncoderJobProgress", $.global._pxProgress);
            try { app.encoder.setSidecarXMPEnabled(0); } catch (e) {}
            try { app.encoder.setEmbeddedXMPEnabled(0); } catch (e) {}
            $.global._pxBound = true;
        } catch (eB) {}
    }
    // estado acumulado (não reseta se já houver batch pendente)
    if (!$.global._pxEstado) { $.global._pxEstado = { pendentes: 0, prontos: 0, erros: [], enfileirados: 0 }; }
    if ($.global._pxEstado.pendentes === 0 && ($.global._pxEstado.enfileirados || $.global._pxEstado.prontos || $.global._pxEstado.erros.length)) {
        if (!$.global._pxHistorico) { $.global._pxHistorico = []; }
        $.global._pxHistorico.push({ prontos: $.global._pxEstado.prontos, erros: $.global._pxEstado.erros.slice(0, 100), enfileirados: $.global._pxEstado.enfileirados });
        while ($.global._pxHistorico.length > 10) { $.global._pxHistorico.shift(); }
        $.global._pxEstado = { pendentes: 0, prontos: 0, erros: [], enfileirados: 0 };
    }
    if (!$.global._pxJobs) { $.global._pxJobs = {}; }
    var est = $.global._pxEstado;

    var vids = lote.itens;
    var res = { enfileirados: 0, pulados: 0, jaTem: 0, naFila: 0 };
    var ENTIRE = 0; try { ENTIRE = app.encoder.ENCODE_ENTIRE; } catch (e) {}
    var lancou = false;

    // dedupe por mediaPath: o que ainda está NA FILA do AME não entra de novo
    // (evita job duplicado quando o auto e o clique manual disparam juntos)
    var naFila = {};
    for (var jk in $.global._pxJobs) {
        if ($.global._pxJobs.hasOwnProperty(jk)) { naFila[$.global._pxJobs[jk].orig] = 1; }
    }

    for (var i = 0; i < vids.length; i++) {
        var rec = vids[i], it = rec.item;
        if (rec.temProxy) { res.jaTem++; continue; }
        if (!_pxPodeProxy(it)) { res.pulados++; continue; }
        var mediaPath = rec.mediaPath;
        if (!mediaPath) { res.pulados++; continue; }
        if (naFila[mediaPath]) { res.naFila++; continue; }
        // destino: param (flat) ou subpasta "Proxies" ao lado do original
        var dir = destino || (_pxDirDe(mediaPath) + _pxSep() + "Proxies");
        try { var df = new Folder(dir); if (!df.exists) { df.create(); } } catch (eD) {}
        var nome = ""; try { nome = String(it.name); } catch (e2) { nome = ""; }
        var outMov = dir + _pxSep() + _pxBaseDe(nome) + "_Proxy.mov";
        if (!lancou) { try { app.encoder.launchEncoder(); } catch (eL) {} lancou = true; }
        var jobID = null;
        try { jobID = app.encoder.encodeProjectItem(it, outMov, presetPath, ENTIRE, 1); } catch (eE) {}
        if (jobID && String(jobID) !== "0") {
            $.global._pxJobs[String(jobID)] = { orig: mediaPath, nome: nome, out: outMov };
            est.pendentes++; est.enfileirados++; res.enfileirados++;
        } else {
            res.pulados++;
        }
    }
    if (res.enfileirados > 0) { try { app.encoder.startBatch(); } catch (eS) {} }
    _pxNotify("lote", String(res.enfileirados), "pendentes=" + est.pendentes);
    return "OK " + _pxJson(res);
};

// ---- anexa proxies que JÁ existem no disco ----
// Proxy no Premiere é vínculo POR PROJETO: arquivo em <dir>/Proxies/ não conta
// até alguém dar attach. Isso cobre "criei os proxies fora / projeto novo":
// procura <dir>/Proxies/<base>_Proxy.<ext> (ou ao lado do original) e anexa.
$.global.proxAnexarExistentes = function (binNodeId) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var lote = _pxInventarioPorBin(binNodeId, true);
    if (!lote) { return "ERRO_BIN nao achei a bin " + binNodeId; }
    var vids = lote.itens;
    var out = { anexados: 0, jaTinha: 0, semArquivo: 0, falhou: 0, exemplos: [] };
    var EXTS = ["mov", "mp4", "mxf", "m4v", "avi", "mkv"];
    for (var i = 0; i < vids.length; i++) {
        var rec = vids[i], it = rec.item;
        if (rec.temProxy) { out.jaTinha++; continue; }
        var mediaPath = rec.mediaPath;
        if (!mediaPath) { out.semArquivo++; continue; }
        var dir = _pxDirDe(mediaPath), sep = _pxSep();
        var base = _pxBaseDe(mediaPath.substring(dir.length + 1));
        // Tolerância ao legado: base_Proxy.ext E base_Proxy_N.ext (fila do AME
        // recriada gerava _1/_2...) são candidatos; vale o MAIS RECENTE não-vazio.
        var achado = null, achadoMod = 0;
        var reCand = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
                                "_Proxy(_\\d+)?\\.(" + EXTS.join("|") + ")$", "i");
        var pastas = [dir + sep + "Proxies", dir + sep + "Proxy", dir + sep + "_proxies", dir + sep + "_proxy", dir];
        for (var pa = 0; pa < pastas.length; pa++) {
            var lista = null;
            try { lista = new Folder(pastas[pa]).getFiles(); } catch (eL) { lista = null; }
            for (var li = 0; lista && li < lista.length; li++) {
                var f = lista[li];
                if (!(f instanceof File)) { continue; }
                var nomeF = "";
                try { nomeF = String(f.displayName || decodeURI(f.name)); } catch (eN) { nomeF = String(f.name); }
                if (!reCand.test(nomeF)) { continue; }
                var mod = 0, tam = 0;
                try { mod = f.modified ? f.modified.getTime() : 0; } catch (eM) {}
                try { tam = f.length; } catch (eT) {}
                if (tam > 0 && mod >= achadoMod) { achado = String(f.fsName); achadoMod = mod; }
            }
        }
        if (!achado) { out.semArquivo++; continue; }
        var ok = false;
        try { it.attachProxy(achado, 0); ok = _pxTemProxy(it); } catch (eA) { ok = false; }
        if (ok) {
            rec.temProxy = true;
            out.anexados++;
            if (out.exemplos.length < 3) { var nm = ""; try { nm = String(it.name); } catch (eN) {} out.exemplos.push(nm + " -> " + achado); }
        } else { out.falhou++; }
    }
    _pxNotify("anexo", String(out.anexados), "semArquivo=" + out.semArquivo + " falhou=" + out.falhou);
    return "OK " + _pxJson(out);
};

// Anexa o candidato gerado/legado a TODOS os ProjectItems que apontam para os
// caminhos pedidos. A seleção pode conter cópias do mesmo arquivo em bins
// diferentes; nunca escolher apenas matches[0].
$.global.proxAnexarCaminhos = function (pathsStr, idsJson) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var EXTS = ["mov", "mp4", "mxf", "m4v", "avi", "mkv"], caminhos = String(pathsStr || "").split("|"), pares = [], out = { anexados: 0, jaTinha: 0, semArquivo: 0, falhou: 0 };
    // ExtendScript ES3 não expõe JSON; o payload é produzido internamente pelo
    // painel e ainda passa por validação rígida antes de ser usado como ID.
    try { pares = eval("(" + String(idsJson || "[]") + ")"); } catch (eP) { return "ERRO lista de ProjectItems inválida"; }
    if (!(pares instanceof Array) || !pares.length) { return "ERRO nenhum ProjectItem selecionado foi identificado"; }
    for (var pi0 = 0; pi0 < pares.length; pi0++) {
        if (!pares[pi0] || !String(pares[pi0].id || "")) { return "ERRO ProjectItem selecionado sem id; nenhum proxy foi anexado"; }
    }
    for (var i = 0; i < caminhos.length; i++) {
        var mediaPath = String(caminhos[i] || ""); if (!mediaPath) { continue; }
        var matches = null; try { matches = app.project.rootItem.findItemsMatchingMediaPath(mediaPath, 1); } catch (eF) { matches = null; }
        if (!matches || !matches.length) { out.semArquivo++; continue; }
        var dir = _pxDirDe(mediaPath), sep = _pxSep(), base = _pxBaseDe(mediaPath.substring(dir.length + 1));
        var reCand = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_Proxy(_\\d+)?\\.(" + EXTS.join("|") + ")$", "i"), achado = null, mod = 0;
        var pastas = [dir + sep + "Proxies", dir + sep + "Proxy", dir + sep + "_proxies", dir + sep + "_proxy", dir];
        for (var pa = 0; pa < pastas.length; pa++) {
            var lista = null; try { lista = new Folder(pastas[pa]).getFiles(); } catch (eL) { lista = null; }
            for (var li = 0; lista && li < lista.length; li++) {
                var f = lista[li], nm = ""; if (!(f instanceof File)) { continue; }
                try { nm = String(f.displayName || decodeURI(f.name)); } catch (eN) { nm = String(f.name); }
                if (!reCand.test(nm)) { continue; }
                var tam = 0, mt = 0; try { tam = f.length; mt = f.modified ? f.modified.getTime() : 0; } catch (eM) {}
                if (tam > 0 && mt >= mod) { achado = String(f.fsName); mod = mt; }
            }
        }
        if (!achado) { out.semArquivo++; continue; }
        var permitidos = {}, temPermitido = false;
        for (var pi = 0; pi < pares.length; pi++) {
            if (String(pares[pi].orig || "").toLowerCase() === String(mediaPath).toLowerCase()) {
                permitidos[String(pares[pi].id)] = true; temPermitido = true;
            }
        }
        if (!temPermitido) { out.semArquivo++; continue; }
        for (var m = 0; m < matches.length; m++) {
            var it = matches[m];
            var identidade = ""; try { identidade = String(it.nodeId || ""); } catch (eId) {}
            if (!permitidos[identidade]) { continue; }
            if (_pxTemProxy(it)) { out.jaTinha++; continue; }
            try { it.attachProxy(achado, 0); if (_pxTemProxy(it)) { out.anexados++; } else { out.falhou++; } } catch (eA) { out.falhou++; }
        }
    }
    _pxNotify("anexo", String(out.anexados), "semArquivo=" + out.semArquivo + " falhou=" + out.falhou);
    return "OK " + _pxJson(out);
};

// ---- estado atual (rede de segurança / polling) ----
$.global.proxEstado = function () {
    var est = $.global._pxEstado || { pendentes: 0, prontos: 0, erros: [], enfileirados: 0 };
    var out = { pendentes: est.pendentes, prontos: est.prontos, erros: est.erros,
                enfileirados: est.enfileirados, historico: $.global._pxHistorico || [] };
    return "OK " + _pxJson(out);
};

// ---- callbacks assíncronos do AME ----
$.global._pxComplete = function (jobID, outputFilePath) {
    var est = $.global._pxEstado; var jobs = $.global._pxJobs || {};
    var info = jobs[String(jobID)];
    if (!info) { return; }   // job de outrem (spike/lote de outra sessão): não mexe no estado
    var nome = info.nome;
    var attach = "0", tem = "?";
    try {
        var orig = info ? info.orig : null;
        if (orig) {
            var matches = app.project.rootItem.findItemsMatchingMediaPath(orig, 1);
            if (matches && matches.length) {
                try { matches[0].attachProxy(String(outputFilePath), 0); attach = "1"; } catch (eA) { attach = "erro"; }
                try { tem = matches[0].hasProxy() ? "1" : "0"; } catch (eH) {}
            }
        }
    } catch (e) { attach = "erro"; }
    if (info) { delete jobs[String(jobID)]; }
    if (est) {
        if (est.pendentes > 0) { est.pendentes--; }
        if (attach === "1" && tem === "1") { est.prontos++; }
        else { est.erros.push({ nome: nome, msg: "anexado=" + attach + " hasProxy=" + tem }); }
        if (est.erros.length > 100) { est.erros.splice(0, est.erros.length - 100); }
    }
    _pxNotify("complete", String(jobID), "nome=" + nome + " attach=" + attach + " hasProxy=" + tem);
};
$.global._pxError = function (jobID, msg) {
    var est = $.global._pxEstado; var jobs = $.global._pxJobs || {};
    var info = jobs[String(jobID)];
    if (!info) { return; }   // job de outrem: não conta erro nem mexe em pendentes
    var nome = info.nome;
    delete jobs[String(jobID)];
    if (est) {
        if (est.pendentes > 0) { est.pendentes--; }
        est.erros.push({ nome: nome, msg: String(msg) });
        if (est.erros.length > 100) { est.erros.splice(0, est.erros.length - 100); }
    }
    _pxNotify("error", String(jobID), "nome=" + nome + " " + msg);
};
$.global._pxProgress = function (jobID, p) { _pxNotify("progress", String(jobID), String(p)); };

// ---- presets de INGEST (os mesmos do botão direito → Proxy → Criar proxies) ----
// SPIKE pendente: encodeProjectItem com .epr de Ingest nunca foi medido ao vivo;
// o painel usa estes primeiro e cai pros presets de exportação se o job falhar.
$.global.proxPresetsIngest = function () {
    var out = [];
    var pastas = [];
    if (/mac/i.test(String($.os))) {
        pastas = _pxPastasAppMac(/Premiere Pro/i, "Settings/IngestPresets/Proxy");
    } else {
        var raiz = new Folder("C:\\Program Files\\Adobe");
        var kids = null;
        try { kids = raiz.exists ? raiz.getFiles() : null; } catch (e) { kids = null; }
        for (var i = 0; kids && i < kids.length; i++) {
            if (!(kids[i] instanceof Folder)) { continue; }
            var nm = "";
            try { nm = String(kids[i].displayName || decodeURI(kids[i].name)); } catch (eN) { nm = String(kids[i].name); }
            if (!/Premiere Pro/i.test(nm)) { continue; }
            pastas.push(kids[i].fsName + "\\Settings\\IngestPresets\\Proxy");
        }
    }
    for (var d = 0; d < pastas.length; d++) {
        var pasta = new Folder(pastas[d]);
        var eprs = null;
        try { eprs = pasta.exists ? pasta.getFiles("*.epr") : null; } catch (eE) { eprs = null; }
        for (var p = 0; eprs && p < eprs.length; p++) {
            var nomeEpr = "";
            try { nomeEpr = String(eprs[p].displayName || decodeURI(eprs[p].name)); } catch (eD) { nomeEpr = String(eprs[p].name); }
            out.push({ nome: nomeEpr.replace(/^\d+_/, "").replace(/\.epr$/i, ""), path: eprs[p].fsName });
        }
    }
    return "OK " + _pxJson({ total: out.length, presets: out });
};

// ---- contingência: gera proxies pelo AME só pra LISTA dada (paths separados por |) ----
// Usada pela aterrissagem da Preparação automática: BRAW/R3D/ARRIRAW, VFR e
// reprovados 2x pelo motor ffmpeg. Mesmo caminho do proxGerar (binds/attach).
$.global.proxGerarLista = function (pathsStr, presetPath, destino) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    if (!app.encoder || !app.encoder.encodeProjectItem) { return "ERRO_ENCODER app.encoder indisponivel"; }
    presetPath = String(presetPath || "");
    if (!presetPath) { return "OK " + _pxJson({ enfileirados: 0, pulados: 0, jaTem: 0, semPreset: true }); }
    destino = String(destino || "");
    var pedidos = String(pathsStr || "").split("|");

    if (!$.global._pxBound) {
        try {
            app.encoder.bind("onEncoderJobComplete", $.global._pxComplete);
            app.encoder.bind("onEncoderJobError", $.global._pxError);
            app.encoder.bind("onEncoderJobProgress", $.global._pxProgress);
            try { app.encoder.setSidecarXMPEnabled(0); } catch (e1) {}
            try { app.encoder.setEmbeddedXMPEnabled(0); } catch (e2) {}
            $.global._pxBound = true;
        } catch (eB) {}
    }
    if (!$.global._pxEstado) { $.global._pxEstado = { pendentes: 0, prontos: 0, erros: [], enfileirados: 0 }; }
    if (!$.global._pxJobs) { $.global._pxJobs = {}; }
    var est = $.global._pxEstado;
    var naFila = {};
    for (var jk in $.global._pxJobs) {
        if ($.global._pxJobs.hasOwnProperty(jk)) { naFila[$.global._pxJobs[jk].orig] = 1; }
    }

    var res = { enfileirados: 0, pulados: 0, jaTem: 0, naFila: 0, semItem: 0 };
    var ENTIRE = 0; try { ENTIRE = app.encoder.ENCODE_ENTIRE; } catch (eC) {}
    var lancou = false;
    for (var i = 0; i < pedidos.length; i++) {
        var mediaPath = pedidos[i];
        if (!mediaPath) { continue; }
        if (naFila[mediaPath]) { res.naFila++; continue; }
        var matches = null;
        try { matches = app.project.rootItem.findItemsMatchingMediaPath(mediaPath, 1); } catch (eF) { matches = null; }
        if (!matches || !matches.length) { res.semItem++; continue; }
        var it = matches[0];
        if (_pxTemProxy(it)) { res.jaTem++; continue; }
        if (!_pxPodeProxy(it)) { res.pulados++; continue; }
        var dir = destino || (_pxDirDe(mediaPath) + _pxSep() + "Proxies");
        try { var df = new Folder(dir); if (!df.exists) { df.create(); } } catch (eD) {}
        var nome = ""; try { nome = String(it.name); } catch (eN2) { nome = ""; }
        var outMov = dir + _pxSep() + _pxBaseDe(nome) + "_Proxy.mov";
        // Saída já existente não re-encoda: anexa primeiro ao ProjectItem exato
        // que foi resolvido por este caminho, pois arquivo no disco sozinho não
        // significa proxy vinculado no projeto.
        try {
            if (new File(outMov).exists) {
                var anexadoExistente = false;
                try { it.attachProxy(outMov, 0); anexadoExistente = _pxTemProxy(it); } catch (eAX) {}
                if (anexadoExistente) { res.jaTem++; } else { res.pulados++; }
                continue;
            }
        } catch (eX) {}
        if (!lancou) { try { app.encoder.launchEncoder(); } catch (eL) {} lancou = true; }
        var jobID = null;
        try { jobID = app.encoder.encodeProjectItem(it, outMov, presetPath, ENTIRE, 1); } catch (eE2) {}
        if (jobID && String(jobID) !== "0") {
            $.global._pxJobs[String(jobID)] = { orig: mediaPath, nome: nome, out: outMov };
            est.pendentes++; est.enfileirados++; res.enfileirados++;
        } else { res.pulados++; }
    }
    if (res.enfileirados > 0) { try { app.encoder.startBatch(); } catch (eS) {} }
    _pxNotify("lote", String(res.enfileirados), "pendentes=" + est.pendentes);
    return "OK " + _pxJson(res);
};

// ---- os proxies que JÁ estão anexados no projeto (passo 1 da regra do dono) ----
// pathsJson = array JSON de caminhos de mídia. Devolve "OK [{original, proxy}]"
// só para os itens do projeto com hasProxy() e um caminho de proxy diferente
// da própria mídia (o host devolve a mídia quando não há proxy).
$.global.proxProxiesAnexados = function (pathsJson) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var paths = [];
    try { paths = eval("(" + String(pathsJson || "[]") + ")"); } catch (eP) { return "ERRO lista de caminhos invalida"; }
    if (!(paths instanceof Array)) { return "ERRO lista de caminhos invalida"; }
    var out = [];
    for (var i = 0; i < paths.length; i++) {
        var mediaPath = String(paths[i] || "");
        if (!mediaPath) { continue; }
        var matches = null;
        try { matches = app.project.rootItem.findItemsMatchingMediaPath(mediaPath, 1); } catch (eF) { matches = null; }
        if (!matches || !matches.length) { continue; }
        for (var m = 0; m < matches.length; m++) {
            var it = matches[m];
            if (!_pxTemProxy(it)) { continue; }
            var pp = "";
            try { pp = it.getProxyPath ? String(it.getProxyPath() || "") : ""; } catch (eG) { pp = ""; }
            if (!pp || pp === "0" || _pxNorm(pp) === _pxNorm(mediaPath)) { continue; }
            out.push({ original: mediaPath, proxy: pp });
            break;
        }
    }
    return "OK " + _pxJson(out);
};
