#target premierepro
/*
 * Aterrissagem da Preparação automática (spec 2026-07-26 §3 etapa 6).
 * A única parte do fluxo que exige o Premiere aberto: importar os arquivos do
 * destino numa bin nomeada e trazer os XMLs das decupagens. O anexo de proxies
 * fica com o proxAnexarExistentes (proxies.jsx), que já é tolerante a sufixo.
 *
 * Contrato (sempre "OK <json>" | "ERRO ..."):
 *   prepImportarPasta(arquivosStr, nomeBin) -> {importados, jaEstavam, falharam, bin}
 *   prepImportarXmls(xmlsStr)               -> {importados, falharam, nomes:[...]}
 * arquivosStr/xmlsStr = caminhos absolutos separados por "|" (ExtendScript não
 * tem JSON.parse; o painel monta a string).
 */
function _prJson(o) {
    if (o === null || o === undefined) { return "null"; }
    if (typeof o === "number" || typeof o === "boolean") { return String(o); }
    if (typeof o === "string") { return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ") + '"'; }
    if (o instanceof Array) { var a = []; for (var i = 0; i < o.length; i++) { a.push(_prJson(o[i])); } return "[" + a.join(",") + "]"; }
    var p = []; for (var k in o) { if (o.hasOwnProperty(k)) { p.push('"' + k + '":' + _prJson(o[k])); } } return "{" + p.join(",") + "}";
}

function _prAcharBinPorNome(nome) {
    try {
        var raiz = app.project.rootItem;
        for (var c = 0; c < raiz.children.numItems; c++) {
            var ch = raiz.children[c];
            var ehBin = false;
            try { ehBin = (typeof ProjectItemType !== "undefined") ? (ch.type === ProjectItemType.BIN) : !!(ch.children && ch.children.numItems >= 0 && !ch.getMediaPath()); } catch (e1) {}
            if (ehBin && String(ch.name) === String(nome)) { return ch; }
        }
    } catch (e) {}
    return null;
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

function _prNorm(mediaPath) {
    var s = String(mediaPath || "").replace(/\\/g, "/").toLowerCase();
    if (s.indexOf("//?/unc/") === 0) { s = "//" + s.slice(8); }
    else if (s.indexOf("//?/") === 0) { s = s.slice(4); }
    return s;
}
function _prAchar(item, alvo) {
    try {
        if (item.getMediaPath && _prNorm(item.getMediaPath()) === alvo) { return true; }
    } catch (e) {}
    try {
        for (var i = 0; i < item.children.numItems; i++) {
            if (_prAchar(item.children[i], alvo)) { return true; }
        }
    } catch (e2) {}
    return false;
}
function _prJaImportado(mediaPath) {
    try {
        var m = app.project.rootItem.findItemsMatchingMediaPath(String(mediaPath), 1);
        if (m && m.length) { return true; }
    } catch (e) {}
    try { return _prAchar(app.project.rootItem, _prNorm(mediaPath)); }
    catch (e2) { return false; }
}

// importa os arquivos (que ainda não estão no projeto) numa bin nomeada — a bin
// é criada se não existir; idempotente: rodar 2x não duplica nada.
$.global.prepImportarPasta = function (arquivosStr, nomeBin) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var pedidos = String(arquivosStr || "").split("|");
    nomeBin = String(nomeBin || "BRUTOS");
    var out = { importados: 0, jaEstavam: 0, falharam: 0, bin: nomeBin };

    var bin = _prAcharBinPorNome(nomeBin);
    if (!bin) {
        try { bin = app.project.rootItem.createBin(nomeBin); } catch (eB) { bin = null; }
        if (!bin) { return "ERRO não consegui criar a bin " + nomeBin; }
    }

    var fila = [];
    for (var i = 0; i < pedidos.length; i++) {
        var caminho = pedidos[i];
        if (!caminho) { continue; }
        var f = null;
        try { f = new File(caminho); } catch (eF) { f = null; }
        if (!f || !f.exists) { out.falharam++; continue; }
        if (_prJaImportado(caminho)) { out.jaEstavam++; continue; }
        fila.push(String(f.fsName));
    }
    if (fila.length) {
        var ok = false;
        try { ok = app.project.importFiles(fila, 1, bin, 0); } catch (eI) { ok = false; }
        if (ok) {
            // conta pela verdade (o que de fato entrou), não pelo retorno booleano
            for (var v = 0; v < fila.length; v++) {
                if (_prJaImportado(fila[v])) { out.importados++; } else { out.falharam++; }
            }
        } else { out.falharam += fila.length; }
    }
    return "OK " + _prJson(out);
};

// importa os XMLs das decupagens (sequências DECUPADO/DECUPADO_FALA) na bin
// "DECUPAGEM" — a mesma que o coletar.jsx usa pra decupagem interativa, então o
// editor acha tudo no mesmo lugar em vez de solto na raiz do projeto dele.
// idempotência fica com o chamador (o painel só chama uma vez por corrente).
$.global.prepImportarXmls = function (xmlsStr) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    var pedidos = String(xmlsStr || "").split("|");
    var out = { importados: 0, falharam: 0, nomes: [] };
    for (var i = 0; i < pedidos.length; i++) {
        var caminho = pedidos[i];
        if (!caminho) { continue; }
        var f = null;
        try { f = new File(caminho); } catch (eF) { f = null; }
        if (!f || !f.exists) { out.falharam++; continue; }
        var ok = false;
        try { ok = importarOrganizado([String(f.fsName)], "DECUPAGEM", 1, 0); } catch (eI) { ok = false; }
        if (ok) {
            out.importados++;
            var nome = "";
            try { nome = String(f.displayName || decodeURI(f.name)); } catch (eN) { nome = String(f.name); }
            out.nomes.push(nome);
        } else { out.falharam++; }
    }
    return "OK " + _prJson(out);
};
