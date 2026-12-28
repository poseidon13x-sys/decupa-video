#target premierepro
/*
 * Anexa os proxies aos itens do projeto (playback leve; o ORIGINAL continua o master).
 * mapPath = arquivo JSON: array de {original, proxy} (escrito pelo painel). Era
 * "original<TAB>proxy" por linha, mas um caminho com TAB (legal no NTFS) quebrava
 * a linha e anexava o proxy errado; JSON não depende do dado não ter o separador.
 * `eval` de propósito: o conteúdo é gerado pelo painel (JSON.stringify), não é
 * entrada do usuário, e o ExtendScript nem sempre tem JSON.parse nativo.
 * API (PPro scripting guide): projectItem.canProxy() / attachProxy(mediaPath, isHiRes),
 * isHiRes 0 = proxy. Retorno "OK: anexados=X de Y".
 */
$.global.anexarProxies = function (mapPath) {
    function norm(s) { return String(s).replace(/\\/g, "/").toLowerCase(); }

    var f = new File(mapPath);
    if (!f.exists) { return "ERRO: mapa de proxy nao encontrado"; }
    f.open("r"); var txt = f.read(); f.close();

    var map = {};
    var pares = [];
    try { pares = eval("(" + txt + ")"); } catch (ePar) { pares = []; }
    if (pares && pares.length) {
        for (var i = 0; i < pares.length; i++) {
            var par = pares[i];
            if (par && par.original && par.proxy) { map[norm(par.original)] = par.proxy; }
        }
    }

    var anexados = 0, tentativas = 0, jaTinha = 0, falharam = 0;

    function temProxy(item) {
        try { if (item.hasProxy && item.hasProxy()) { return true; } } catch (eH) {}
        try {
            var pp = item.getProxyPath ? item.getProxyPath() : "";
            return typeof pp === "string" && pp !== "" && pp !== "0";
        } catch (eP) { return false; }
    }

    function walk(item) {
        if (!item || !item.children) { return; }
        for (var c = 0; c < item.children.numItems; c++) {
            var ch = item.children[c];
            try {
                var ehBin = (ch.children && ch.children.numItems > 0);
                if (ehBin) {
                    walk(ch);
                    continue;
                }
                var mp = "";
                try { mp = ch.getMediaPath(); } catch (e) {}
                if (!mp) { continue; }
                var proxy = map[norm(mp)];
                if (!proxy) { continue; }
                tentativas++;
                if (temProxy(ch)) { jaTinha++; continue; }
                if (ch.canProxy && !ch.canProxy()) { falharam++; continue; }
                try {
                    // No Windows, o painel entrega o mapa normalizado com "/",
                    // mas o Premiere pode ignorar esse caminho sem lancar erro.
                    // File.fsName devolve o formato nativo esperado pelo host.
                    var proxyFile = new File(proxy);
                    if (!proxyFile.exists) { falharam++; continue; }
                    var proxyNativo = String(proxyFile.fsName || proxy);
                    ch.attachProxy(proxyNativo, 0);
                    // Hosts antigos nem sempre expoem hasProxy/getProxyPath; se o
                    // attach nao lancou, essa e a melhor verdade disponivel.
                    if ((!ch.hasProxy && !ch.getProxyPath) || temProxy(ch)) { anexados++; }
                    else { falharam++; }
                } catch (e2) { falharam++; }
            } catch (e3) {}
        }
    }

    walk(app.project.rootItem);
    return "OK: proxies anexados=" + anexados + " de " + tentativas +
           " tentativas; ja_tinha=" + jaTinha + "; falharam=" + falharam;
};
