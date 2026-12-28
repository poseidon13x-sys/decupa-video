/*
 * _debug_proxy.jsx — diagnóstico: por que o coletor diz que um clipe está SEM proxy?
 * Anda a MESMA bin que coletarManifestDaBin (coletar.jsx) e despeja, por item,
 * o retorno CRU das APIs (hasProxy / getProxyPath / canProxy) + o veredito que
 * o coletor daria hoje (_colProxyDe). Grava JSON em outPath; retorna "OK:<n>".
 * Só leitura — não muda nada no projeto.
 */
$.global.debugProxiesDaBin = function (binNodeId, outPath) {
    if (!app || !app.project) { return "ERRO: nenhum projeto aberto"; }

    function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/\\/g, "/").replace(/"/g, '\\"'); }

    // [SYNC:ehArquivoDeProxy] mesma regra em coletar.jsx e proxies.jsx
    function _dbgNorm(s) { return String(s).replace(/\\/g, "/").toLowerCase(); }
    function _dbgEhArqProxy(mediaPath) {
        var p = _dbgNorm(mediaPath || "");
        if (/_proxy(_\d+)?\.\w+$/.test(p)) { return true; }
        var seg = p.split("/");
        return seg.length >= 2 && seg[seg.length - 2] === "proxies";
    }

    // localizar a bin pelo nodeId (mesmo walk do coletar.jsx)
    var bin = null, acc = [];
    (function flat(item) {
        try {
            for (var c = 0; c < item.children.numItems; c++) {
                var ch = item.children[c];
                acc.push(ch);
                if (ch.children && ch.children.numItems > 0) { flat(ch); }
            }
        } catch (e) {}
    })(app.project.rootItem);
    var alvo = String(binNodeId || "");
    for (var i = 0; i < acc.length; i++) {
        var nid = ""; try { nid = String(acc[i].nodeId); } catch (e1) { nid = ""; }
        if (nid === alvo) { bin = acc[i]; break; }
    }
    if (!bin) { return "ERRO: bin não encontrada"; }

    var reVid = /\.(mp4|mov|mxf|avi|mkv|m4v|mts|m2ts|braw|r3d)$/i;
    var linhas = [], nVid = 0, nSem = 0;
    (function anda(b) {
        try {
            for (var c = 0; c < b.children.numItems; c++) {
                var ch = b.children[c];
                var ehPasta = false;
                try { ehPasta = !!(ch.children && ch.children.numItems > 0); } catch (eP) {}
                if (ehPasta) { anda(ch); continue; }

                var nome = ""; try { nome = String(ch.name); } catch (e2) {}
                var tipo = ""; try { tipo = String(ch.type); } catch (e3) {}   // 1=CLIP 2=BIN 4=FILE
                var itemNodeId = ""; try { itemNodeId = String(ch.nodeId || ""); } catch (eN1) {}
                var binItemNodeId = ""; try { binItemNodeId = String(b.nodeId || ""); } catch (eN2) {}
                var media = ""; try { media = String(ch.getMediaPath() || ""); } catch (e4) { media = "THROW: " + e4; }

                var hasV = "n/a";
                try { hasV = ch.hasProxy ? String(ch.hasProxy()) : "sem metodo"; } catch (e5) { hasV = "THROW: " + e5; }
                var ppT = "", ppV = "";
                try { var pp = ch.getProxyPath(); ppT = typeof pp; ppV = String(pp); } catch (e6) { ppT = "throw"; ppV = "THROW: " + e6; }
                var can = "n/a";
                try { can = ch.canProxy ? String(ch.canProxy()) : "sem metodo"; } catch (e7) { can = "THROW: " + e7; }

                // o veredito que o coletor dá hoje (_colProxyDe em coletar.jsx):
                // hasProxy() é a fonte de verdade — sem comparar com media
                var dec = "";
                try {
                    if (ch.hasProxy && ch.hasProxy()) {
                        var p2 = ch.getProxyPath();
                        if (p2 && p2 !== 0 && String(p2) !== "0") { dec = String(p2); }
                    }
                } catch (e8) {}
                // H1 a olho nu: getMediaPath() devolvendo o caminho do proxy (toggle ativo)
                var ppEq = (ppT === "string" && ppV !== "" &&
                    _dbgNorm(ppV) === _dbgNorm(media));

                var filtro = "ignorado";
                if (media && reVid.test(media)) {
                    filtro = (!dec && _dbgEhArqProxy(media)) ? "arquivo-de-proxy" : "video";
                }

                if (filtro === "video") { nVid++; if (!dec) { nSem++; } }
                linhas.push('{"nome":"' + esc(nome) + '","tipo":"' + esc(tipo) +
                    '","nodeId":"' + esc(itemNodeId) + '","itemNodeId":"' + esc(itemNodeId) +
                    '","binNodeId":"' + esc(binItemNodeId) +
                    '","filtro":"' + filtro +
                    '","media":"' + esc(media) + '","hasProxy":"' + esc(hasV) +
                    '","proxyPath_tipo":"' + esc(ppT) + '","proxyPath":"' + esc(ppV) +
                    '","ppEqMedia":' + (ppEq ? "true" : "false") +
                    ',"canProxy":"' + esc(can) + '","coletor":"' + (dec ? esc(dec) : "(sem proxy)") + '"}');
            }
        } catch (e9) {}
    })(bin);

    var f = new File(outPath);
    f.encoding = "UTF-8";
    f.open("w");
    f.write('{"bin":"' + esc(bin.name) + '","binNodeId":"' + esc(bin.nodeId) +
        '","videos":' + nVid + ',"semProxy":' + nSem + ',"itens":[' + linhas.join(",") + "]}");
    f.close();
    return "OK:" + linhas.length;
};
