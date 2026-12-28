#target premierepro
/*
 * Lê os clipes SELECIONADOS da sequência ativa e escreve manifest.json.
 * Chamado pelo painel: $.global.coletarParaManifest(outPath, preset, variante, gateBlur)
 * gateBlur = "1" | "0". variante pode ser "" (sem variante).
 * Retorna "OK:<n> ignorados:<m>" ou "ERRO:...".
 *
 * ExtendScript não tem JSON.stringify -> serializa à mão.
 * Proxy: tenta getProxyPath() (confirmar API no spike S2); se não existir, fica null.
 */
function _colEsc(s) { return String(s).replace(/\\/g, "/").replace(/"/g, '\\"'); }
function _colNo(v, d) { v = Number(v); return isNaN(v) ? d : v; }
// settings da sequência ativa como JSON (ou "null" se não houver/falhar) — a
// decupada respeita resolução/fps/PAR; sem seq ativa o cérebro degrada pro fps
// do 1º clipe (comportamento antigo).
function _colSeqJson() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) { return "null"; }
        var st = seq.getSettings();
        var fr = st.videoFrameRate;                 // objeto Time; .ticks em String
        var sfps = (fr && fr.ticks) ? (254016000000 / Number(fr.ticks)) : 0;
        return '{"w":' + _colNo(st.videoFrameWidth, 1920) +
            ',"h":' + _colNo(st.videoFrameHeight, 1080) +
            ',"par":' + _colNo(st.videoPixelAspectRatio, 1) +
            ',"fps":' + _colNo(sfps, 0) +
            ',"fields":' + _colNo(st.videoFieldType, 0) + '}';
    } catch (e0) { return "null"; }
}
// proxy do projectItem ("" se não tem). hasProxy() é Boolean; getProxyPath()
// retorna 0 (número) quando NÃO há proxy -> cheque hasProxy antes.
// hasProxy() é a FONTE DE VERDADE: com o toggle "usar proxies" ligado, o
// getMediaPath() pode devolver o caminho do PRÓPRIO proxy (pp === media) —
// isso NÃO é "sem proxy". Por isso NÃO comparamos pp com media aqui.
function _colProxyDe(pi, media) {
    var proxy = "";
    try {
        if (pi.hasProxy && pi.hasProxy()) {
            var pp = pi.getProxyPath();
            if (pp && pp !== 0 && String(pp) !== "0") { proxy = String(pp); }
        }
    } catch (e2) {}
    return proxy;
}
// [SYNC:ehArquivoDeProxy] mesma regra em proxies.jsx e _debug_proxy.jsx.
// Um item cujo ARQUIVO já é um proxy (sufixo _proxy.* ou pasta pai "Proxies")
// não é bruto: sem esse filtro, proxy importado na bin vira "clipe sem proxy".
function _colNorm(s) { return String(s).replace(/\\/g, "/").toLowerCase(); }
function _colEhArqProxy(mediaPath) {
    var p = _colNorm(mediaPath || "");
    if (/_proxy(_\d+)?\.\w+$/.test(p)) { return true; }   // _proxy_N = legado do AME
    var seg = p.split("/");
    return seg.length >= 2 && seg[seg.length - 2] === "proxies";
}
function _colMesmoPath(a, b) { return _colNorm(a || "") === _colNorm(b || ""); }
function _colPodeProxy(pi) {
    try { return !(pi && pi.canProxy && !pi.canProxy()); } catch (ePode) { return true; }
}
// lista arquivos de 1 pasta com cache por caminho — a mesma pasta (Proxies do
// projeto, pasta do projeto) e relistada pra CADA clipe sem isto (O(n*m) numa
// coleta com muitos clipes). cache = objeto passado pelo chamador, 1 por coleta
// inteira (coletarParaManifest/coletarManifestDaBin resetam o seu a cada chamada).
function _colListarPasta(pasta, cache) {
    var chave = "";
    try { chave = String(pasta.fsName || pasta.fullName || pasta); } catch (eK) { chave = ""; }
    if (cache && chave && cache.hasOwnProperty(chave)) { return cache[chave]; }
    var arquivos = [];
    try { arquivos = pasta && pasta.getFiles ? pasta.getFiles() : []; } catch (eL) { arquivos = []; }
    if (cache && chave) { cache[chave] = arquivos; }
    return arquivos;
}
// Com o toggle ligado, o Premiere pode esconder o original. So aceitamos um
// candidato que exista no disco e tenha o mesmo nome-base fora da pasta Proxies.
function _colOriginalSeguro(pi, media, proxy, cache) {
    if (!media) { return { path: "", seguro: false, aviso: "o Premiere não informou o arquivo original" }; }
    if (!proxy || !_colMesmoPath(media, proxy)) {
        if (_colEhArqProxy(media)) { return { path: "", seguro: false, aviso: "o caminho informado parece ser um proxy" }; }
        return { path: String(media), seguro: true, aviso: "" };
    }
    var base = "", candidatos = [], dirs = [], vistos = {};
    try {
        base = String(new File(proxy).name).replace(/\.[^.]+$/, "").replace(/_proxy$/i, "");
        var pasta = new File(proxy).parent;
        var pastaEhProxies = !!(pasta && String(pasta.name || "").toLowerCase() === "proxies");
        // um resquício DENTRO da própria pasta Proxies não prova o original —
        // contradizia o comentário acima ("fora da pasta Proxies"). Só busca na
        // pasta-mãe quando a pasta do proxy É "Proxies"; senão busca na própria.
        if (pastaEhProxies && pasta.parent) { dirs.push(pasta.parent); }
        else if (pasta) { dirs.push(pasta); }
        var projetoDir = _colProjetoDir();
        if (projetoDir) { dirs.push(new Folder(projetoDir)); }
        for (var d = 0; d < dirs.length; d++) {
            var arquivos = dirs[d] ? _colListarPasta(dirs[d], cache) : [];
            for (var i = 0; i < arquivos.length; i++) {
                var arq = arquivos[i];
                if (!arq || !arq.exists || !arq.name) { continue; }
                var nome = String(arq.name);
                if (!/\.(mp4|mov|mxf|avi|mkv|m4v|mts|m2ts|braw|r3d)$/i.test(nome)) { continue; }
                var semExt = nome.replace(/\.[^.]+$/, "");
                if (semExt.toLowerCase() !== base.toLowerCase()) { continue; }
                var caminho = String(arq.fsName || arq.fullName || arq);
                if (_colMesmoPath(caminho, proxy) || vistos[_colNorm(caminho)]) { continue; }
                vistos[_colNorm(caminho)] = true; candidatos.push(caminho);
            }
        }
    } catch (eOrig) {}
    if (candidatos.length === 1) { return { path: candidatos[0], seguro: true, aviso: "" }; }
    return { path: "", seguro: false, aviso: "não consegui provar qual é o original com 'usar proxies' ligado" };
}
function _colProjetoDir() {
    var projetoDir = "";
    try {
        var pp = app.project.path;                     // caminho do .prproj ("" se nao salvo)
        if (pp) { projetoDir = String(new File(pp).parent.fsName); }
    } catch (e4) {}
    return projetoDir;
}
function _colGravar(outPath, json) {
    var f = new File(outPath);
    f.encoding = "UTF-8";
    f.open("w");
    f.write(json);
    f.close();
}
function _colClipesJson(clipes) {
    var parts = [];
    for (var i = 0; i < clipes.length; i++) {
        var k = clipes[i];
        parts.push('{"id":' + k.id + ',"nome":"' + _colEsc(k.nome) +
            '","original":"' + _colEsc(k.original) +
            '","proxy":' + (k.proxy ? ('"' + _colEsc(k.proxy) + '"') : 'null') +
            ',"pode_proxy":' + (k.podeProxy ? 'true' : 'false') +
            ',"original_seguro":' + (k.originalSeguro ? 'true' : 'false') +
            ',"aviso_original":' + (k.avisoOriginal ? ('"' + _colEsc(k.avisoOriginal) + '"') : 'null') +
            ',"bytes":' + (k.bytes || 0) +
            ',"fps":' + (k.fps || 0) + ',"in_origem":' + k.inOrigem + ',"out_origem":' + k.outOrigem +
            (k.midia ? ',"midia":"' + _colEsc(k.midia) + '"' : '') + '}');
    }
    return parts.join(",");
}
function _colManifestJson(preset, variante, gateBlur, seqJson, clipes) {
    return '{"versao":2,"preset":"' + _colEsc(preset) + '","variante_evento":' +
        (variante ? ('"' + _colEsc(variante) + '"') : 'null') +
        ',"gate_blur":' + (gateBlur === "1" ? 'true' : 'false') +
        ',"projeto_dir":"' + _colEsc(_colProjetoDir()) + '"' +
        ',"sequencia":' + seqJson +
        ',"clipes":[' + _colClipesJson(clipes) + ']}';
}

$.global.coletarParaManifest = function (outPath, preset, variante, gateBlur) {
    var esc = _colEsc;

    var seq = app.project.activeSequence;
    if (!seq) { return "ERRO: sem sequencia ativa"; }

    var seqJson = _colSeqJson();

    var clipes = [], id = 0, ignorados = 0;
    var _cachePastas = {};   // 1 por coleta inteira — evita relistar a mesma pasta pra cada clipe
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
        var track = seq.videoTracks[t];
        for (var c = 0; c < track.clips.numItems; c++) {
            var clip = track.clips[c];
            if (!clip.isSelected()) { continue; }
            var pi = clip.projectItem;
            var media = "";
            try { media = pi.getMediaPath(); } catch (e) { ignorados++; continue; }
            if (!media) { ignorados++; continue; }  // adjustment layer / grafico / still
            if (_colEhArqProxy(media)) { ignorados++; continue; }

            var proxy = _colProxyDe(pi, media);
            var origem = _colOriginalSeguro(pi, media, proxy, _cachePastas);

            // bytes + duracao do trecho: o painel usa pra ESTIMAR o espaco da analise
            var bytes = 0;
            try { var mf = new File(origem.path); if (mf.exists) { bytes = mf.length; } } catch (e3) {}

            clipes.push({
                id: id++, nome: clip.name, original: origem.path, originalSeguro: origem.seguro,
                avisoOriginal: origem.aviso, podeProxy: _colPodeProxy(pi), proxy: proxy, bytes: bytes,
                fps: 0, inOrigem: clip.inPoint.seconds, outOrigem: clip.outPoint.seconds
            });
        }
    }
    if (clipes.length === 0) { return "ERRO: nenhum clipe selecionado"; }

    _colGravar(outPath, _colManifestJson(preset, variante, gateBlur, seqJson, clipes));
    return "OK:" + clipes.length + " ignorados:" + ignorados;
};

/*
 * coletarManifestDaBin(binNodeId, outPath, preset, variante, gateBlur) — mesmo
 * manifest v2, mas a fonte é uma BIN do painel Projeto (itens de vídeo, recursivo):
 * in/out = arquivo inteiro (getInPoint/getOutPoint do projectItem); fps informativo
 * via getFootageInterpretation; "sequencia" = a ativa SE houver (senão null e o
 * painel injeta w/h/fps do setup). NÃO depende de seleção nem de timeline.
 */
$.global.coletarManifestDaBin = function (binNodeId, outPath, preset, variante, gateBlur, incluirAudio) {
    if (!app || !app.project) { return "ERRO: nenhum projeto aberto"; }
    var alvoId = String(binNodeId || "");
    // Busca com saida antecipada: para assim que encontra a bin, sem achatar o projeto.
    function acharBin(item) {
        try {
            for (var c = 0; c < item.children.numItems; c++) {
                var ch = item.children[c];
                var nid = ""; try { nid = String(ch.nodeId); } catch (eN) {}
                if (nid === alvoId) { return ch; }
                if (ch.children && ch.children.numItems > 0) {
                    var dentro = acharBin(ch);
                    if (dentro) { return dentro; }
                }
            }
        } catch (e) {}
        return null;
    }
    var bin = acharBin(app.project.rootItem);
    if (!bin) { return "ERRO: bin não encontrada"; }

    var reVid = /\.(mp4|mov|mxf|avi|mkv|m4v|mts|m2ts|braw|r3d)$/i;
    var reAudio = /\.(mp3|wav|m4a|aac|flac|ogg|aif|aiff|wma)$/i;
    var clipes = [], id = 0, ignorados = 0;
    var _cachePastas = {};   // 1 por coleta inteira — evita relistar a mesma pasta pra cada clipe
    (function coleta(b) {
        try {
            for (var c = 0; c < b.children.numItems; c++) {
                var ch = b.children[c];
                if (ch.children && ch.children.numItems > 0) { coleta(ch); continue; }
                var media = "";
                try { media = ch.getMediaPath(); } catch (eM) { media = ""; }
                var ehAudio = !!media && reAudio.test(media);
                if (!media || (!reVid.test(media) && !(String(incluirAudio) === "1" && ehAudio))) {
                    ignorados++; continue;
                }
                var inS = 0, outS = 0;
                try { inS = ch.getInPoint().seconds; } catch (eI) { inS = 0; }
                try { outS = ch.getOutPoint().seconds; } catch (eO) { outS = 0; }
                if (!(outS > inS)) { ignorados++; continue; }   // still/sem duração
                var fps = 0;
                try {
                    var fi = ch.getFootageInterpretation();
                    if (fi && fi.frameRate) { fps = Math.round(Number(fi.frameRate) * 100) / 100; }
                } catch (eF) {}
                var proxy = _colProxyDe(ch, media);
                // [SYNC:ehArquivoDeProxy] arquivo de proxy solto na bin (sem proxy
                // próprio anexado) não é bruto — fora do manifest.
                if (!proxy && _colEhArqProxy(media)) { ignorados++; continue; }
                var origem = _colOriginalSeguro(ch, media, proxy, _cachePastas);
                var bytes = 0;
                try { var mf = new File(origem.path); if (mf.exists) { bytes = mf.length; } } catch (eB) {}
                clipes.push({
                    id: id++, nome: String(ch.name), original: origem.path,
                    originalSeguro: origem.seguro, avisoOriginal: origem.aviso,
                    podeProxy: proxy ? true : _colPodeProxy(ch), proxy: proxy, bytes: bytes, fps: fps,
                    midia: ehAudio ? "audio" : "video",
                    inOrigem: inS, outOrigem: outS
                });
            }
        } catch (e) {}
    })(bin);
    if (clipes.length === 0) {
        return String(incluirAudio) === "1" ? "ERRO: essa bin não tem vídeos nem áudios" :
            "ERRO: essa bin não tem vídeos";
    }

    _colGravar(outPath, _colManifestJson(preset, variante, gateBlur, _colSeqJson(), clipes));
    return "OK:" + clipes.length + " ignorados:" + ignorados;
};

/*
 * importarDecupado(xmlPath) — importa o FCP-XML da decupagem numa bin dedicada
 * "DECUPAGEM" (mídia + sequência caem lá, não soltas na raiz) e renomeia a
 * sequência nova pra um slot único (DECUPADO_OURO_NN / DECUPADO_FALA_NN), pra
 * rodar decupagem várias vezes sem colidir. Retorna "OK:<nome final>".
 */
function _decupUnico(base) {
    var usados = {};
    var esc = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var re = new RegExp("^" + esc + "_(\\d+)$");
    try {
        for (var s = 0; s < app.project.sequences.numSequences; s++) {
            var mm = re.exec(String(app.project.sequences[s].name));
            if (mm) { usados[parseInt(mm[1], 10)] = true; }
        }
    } catch (e) {}
    var i = 1;
    while (usados[i]) { i++; }
    return base + "_" + (i < 10 ? "0" + i : String(i));
}
function _seqIdMap() {
    var m = {};
    try {
        for (var s = 0; s < app.project.sequences.numSequences; s++) {
            var sq = app.project.sequences[s];
            var id = null;
            try { id = sq.sequenceID; } catch (e) {}
            if (id == null) { try { id = sq.projectItem.nodeId; } catch (e2) {} }
            if (id != null) { m[String(id)] = true; }
        }
    } catch (e3) {}
    return m;
}
/* Mantém o nome canônico do XML no Premiere. Takes e filtros técnicos usam
 * DECUPADO_OURO/DECUPADO_FALA como identidade, não só como enfeite visual. */
function _decupRotulo(base) {
    return base;
}
$.global.importarDecupado = function (xmlPath, ativarStr, nomeBin) {
    if (!app || !app.project) { return "ERRO: nenhum projeto aberto"; }
    xmlPath = String(xmlPath).replace(/\\/g, "/");

    // bin dedicada DECUPAGEM na raiz + sub-bin estável (find-or-create). A mesma
    // resolução vale pra rota nativa lá embaixo, então mora num helper só.
    var root = app.project.rootItem;
    var destino = _decupBinDestino(nomeBin);
    var alvo = destino.sub || destino.bin || root;

    // snapshot das sequências antes do import
    var antes = _seqIdMap();

    // importar (a mídia e a sequência caem na bin DECUPAGEM)
    try {
        var importou = app.project.importFiles([xmlPath], 1, alvo, 0);
    } catch (eImp) {
        return "ERRO: falha ao importar o XML: " + eImp;
    }

    // achar a(s) sequência(s) nova(s) e renomear pra slot único
    var novas = [];
    try {
        for (var s2 = 0; s2 < app.project.sequences.numSequences; s2++) {
            var sq2 = app.project.sequences[s2];
            var id2 = null;
            try { id2 = sq2.sequenceID; } catch (e) {}
            if (id2 == null) { try { id2 = sq2.projectItem.nodeId; } catch (e3) {} }
            if (id2 != null && !antes[String(id2)]) { novas.push(sq2); }
        }
    } catch (e4) {}

    var nomeFinal = "";
    for (var n = 0; n < novas.length; n++) {
        var sq3 = novas[n];
        var base = String(sq3.name).replace(/[ _]?\d+$/, "");  // tira sufixo que o PP colocou
        if (base.length === 0) { base = "DECUPADO"; }
        var novo = _decupUnico(_decupRotulo(base));
        try { sq3.name = novo; } catch (eR) {}
        try { if (sq3.projectItem) { sq3.projectItem.name = novo; } } catch (eR2) {}
        if (!nomeFinal) { nomeFinal = novo; }
    }

    // ativa a sequência nova quando pedido (decupagem interativa; migração passa "0")
    if (String(ativarStr) === "1" && novas.length) {
        try { app.project.activeSequence = novas[0]; } catch (eAt) {}
    }

    // FUNDE os masters que o import do XMEML re-criou com os que o projeto já
    // tinha (o Premiere sempre re-importa a mídia do XML — cada decupagem
    // duplicava TODOS os originais; reclamação do editor 2026-07-08).
    // consolidateDuplicates é a mesma ação do menu Editar > Consolidar Duplicatas.
    //
    // A REDE CONTINUA AQUI DE PROPÓSITO. Esta função é a rota XMEML, que virou o
    // FALLBACK de `decupadoMontarNativo` (usada quando o cérebro não deixou plano
    // ao lado do XML: acervo antigo, XML regerado por outro caminho, entrega
    // gravada por versão anterior do painel). Enquanto ela puder rodar, ela suja e
    // precisa limpar. Quem NÃO suja é a rota nativa — e por isso ela não chama
    // consolidateDuplicates. O outro consumidor vivo do consolidate é
    // `jsx/livre.jsx:1270` (Speed Ramp UXP), que importa XMEML próprio.
    try { app.project.consolidateDuplicates(); } catch (eCons) {}

    var basename = xmlPath.split("/").pop();
    if (!importou || novas.length === 0) {
        return "ERRO:importFiles não criou sequência nova (xml=" + basename + ")";
    }

    return "OK:" + (nomeFinal || (novas.length ? String(novas[0].name) : "DECUPADO"));
};

/* ===================================================================== *
 * ROTA NATIVA DO DECUPADO — entra reaproveitando o master que já existe.
 *
 * O `importarDecupado` acima entrega o decupado com `importFiles(XMEML)`. O
 * Premiere SEMPRE re-importa a mídia citada no XML, então aquela rota duplica
 * todos os masters que o projeto do editor já tinha e conserta depois com
 * `consolidateDuplicates()` — medido ao vivo 327 → 302 itens. É limpar depois de
 * sujar, e a limpeza é aproximada: o próprio repo registra um XMEML em que o
 * consolidate não fundiu nada (docs/premiere-api-conhecimento.md:417).
 *
 * Aqui o decupado entra pelo caminho que a MONTAGEM já usava:
 *   1. acha o master pela mídia — `midiaResolver`/`midiaAcharOuImportar` de
 *      jsx/midia.jsx, o MESMO resolvedor de criarAplicarClips, da narração e do
 *      livre (não é uma segunda cópia de `_itemPorMedia`: é a casa comum dele);
 *   2. cria um subclipe por take em cima desse master (`createSubClip`);
 *   3. planta o subclipe na track da pilha (`overwriteClip`).
 * Nenhum master novo quando a mídia já está no projeto — e nada pra consolidar
 * depois. A contagem de itens já nasce certa em vez de inflar e desinflar.
 *
 * O plano vem do cérebro (`brain/xml_acervo.plano_nativo`), gravado ao lado do XML
 * pela MESMA projeção que gera o XMEML (`_layout`): mesma ordem, mesma track,
 * mesmo in/out, mesmo lugar na timeline. Os dois não podem divergir.
 *
 * NADA é sobrescrito: a sequência é NOVA (slot único, igual à rota XMEML) e os
 * subclipes entram só nela.
 * ===================================================================== */

var DECUP_TICKS_POR_S = 254016000000;

/* fix(revisao) B6: só reusar item homônimo se for BIN de verdade — uma
   sequência/clipe chamado "DECUPAGEM" (ou "2026-07-10") enganava o find-or-create
   e o import degradava pra raiz. */
function _decupEhBin(it) {
    try {
        if (typeof ProjectItemType !== "undefined") { return it.type === ProjectItemType.BIN; }
    } catch (eT) {}
    try { return it.type === 2; } catch (eN) { return false; }   // 2 = BIN no CEP
}

/* Rótulo da sub-bin. Com nome de acervo, agrupa POR ACERVO — três acervos
   importados no mesmo dia caíam todos na mesma pasta do dia e viravam uma sopa.
   Sem nome (decupagem normal), fica o dia, exatamente como sempre foi: rodadas do
   mesmo dia caem juntas, dias/eventos diferentes não se misturam.
   Chamada antiga com 2 argumentos manda `nomeBin` undefined — que NÃO pode virar
   a string "undefined" como nome de bin. */
function _decupRotuloBin(nomeBin) {
    var rotulo = String(nomeBin || "").replace(/^\s+|\s+$/g, "");
    if (!rotulo) {
        var dHoje = new Date();
        rotulo = dHoje.getFullYear() + "-" +
            ("0" + (dHoje.getMonth() + 1)).slice(-2) + "-" +
            ("0" + dHoje.getDate()).slice(-2);
    }
    return rotulo;
}

function _decupAcharBinFilha(pai, nome) {
    try {
        for (var i = 0; i < pai.children.numItems; i++) {
            var ch = pai.children[i];
            if (String(ch.name) === String(nome) && _decupEhBin(ch)) { return ch; }
        }
    } catch (e) {}
    return null;
}

/* -> { bin, sub, rotulo, caminho } — a pasta organizada que o editor pediu
   (DECUPAGEM/2026-07-10). Qualquer falha degrada pra DECUPAGEM raiz e, no pior
   caso, pra raiz do projeto: o comportamento antigo. */
function _decupBinDestino(nomeBin) {
    var root = app.project.rootItem;
    var bin = _decupAcharBinFilha(root, "DECUPAGEM");
    if (!bin) { try { bin = root.createBin("DECUPAGEM"); } catch (e1) { bin = null; } }
    var rotulo = _decupRotuloBin(nomeBin), sub = null;
    if (bin) {
        try {
            sub = _decupAcharBinFilha(bin, rotulo);
            if (!sub) { sub = bin.createBin(rotulo); }
        } catch (eSub) { sub = null; }
    }
    return { bin: bin, sub: sub, rotulo: rotulo,
             caminho: bin ? ("DECUPAGEM/" + rotulo) : "DECUPAGEM" };
}

/* Parser JSON recursivo sem eval/Function. O `_plano.json` vem do cérebro, mas
   vive em disco ao lado da mídia e não pode virar um canal de execução no host.
   ES3 não oferece JSON.parse, então esta implementação aceita somente a gramática
   JSON: objeto/array/string/número/true/false/null, sem expressões JavaScript. */
function _decupJsonParseSeguro(texto) {
    var s = String(texto == null ? "" : texto), i = 0, n = s.length;
    if (!n || n > 20 * 1024 * 1024) { return null; }

    function falhar() { throw new Error("json_invalido"); }
    function branco(c) { return c === " " || c === "\t" || c === "\r" || c === "\n"; }
    function pular() { while (i < n && branco(s.charAt(i))) { i++; } }
    function literal(txt, valor) {
        if (s.substr(i, txt.length) !== txt) { falhar(); }
        i += txt.length;
        return valor;
    }
    function stringJson() {
        if (s.charAt(i) !== '"') { falhar(); }
        i++;
        var out = "";
        while (i < n) {
            var c = s.charAt(i++);
            if (c === '"') { return out; }
            if (c === "\\") {
                if (i >= n) { falhar(); }
                var e = s.charAt(i++);
                if (e === '"' || e === "\\" || e === "/") { out += e; }
                else if (e === "b") { out += "\b"; }
                else if (e === "f") { out += "\f"; }
                else if (e === "n") { out += "\n"; }
                else if (e === "r") { out += "\r"; }
                else if (e === "t") { out += "\t"; }
                else if (e === "u") {
                    var hex = s.substr(i, 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex)) { falhar(); }
                    out += String.fromCharCode(parseInt(hex, 16));
                    i += 4;
                } else { falhar(); }
            } else {
                if (c.charCodeAt(0) < 32) { falhar(); }
                out += c;
            }
        }
        falhar();
    }
    function numeroJson() {
        var achou = s.substring(i).match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/);
        if (!achou) { falhar(); }
        i += achou[0].length;
        var valor = Number(achou[0]);
        if (!isFinite(valor)) { falhar(); }
        return valor;
    }
    function valorJson(profundidade) {
        if (profundidade > 80) { falhar(); }
        pular();
        var c = s.charAt(i);
        if (c === '"') { return stringJson(); }
        if (c === "{") { return objetoJson(profundidade + 1); }
        if (c === "[") { return arrayJson(profundidade + 1); }
        if (c === "t") { return literal("true", true); }
        if (c === "f") { return literal("false", false); }
        if (c === "n") { return literal("null", null); }
        if (c === "-" || (c >= "0" && c <= "9")) { return numeroJson(); }
        falhar();
    }
    function arrayJson(profundidade) {
        var out = [];
        i++;
        pular();
        if (s.charAt(i) === "]") { i++; return out; }
        while (i < n) {
            out.push(valorJson(profundidade));
            pular();
            var c = s.charAt(i++);
            if (c === "]") { return out; }
            if (c !== ",") { falhar(); }
            pular();
        }
        falhar();
    }
    function objetoJson(profundidade) {
        var out = {};
        i++;
        pular();
        if (s.charAt(i) === "}") { i++; return out; }
        while (i < n) {
            var chave = stringJson();
            if (chave === "__proto__" || chave === "constructor" || chave === "prototype" ||
                    Object.prototype.hasOwnProperty.call(out, chave)) { falhar(); }
            pular();
            if (s.charAt(i++) !== ":") { falhar(); }
            out[chave] = valorJson(profundidade);
            pular();
            var c = s.charAt(i++);
            if (c === "}") { return out; }
            if (c !== ",") { falhar(); }
            pular();
        }
        falhar();
    }

    try {
        var resultado = valorJson(0);
        pular();
        if (i !== n || !resultado || typeof resultado !== "object" ||
                resultado instanceof Array) { return null; }
        return resultado;
    } catch (e) { return null; }
}

function _decupLerPlano(planoPath) {
    var f = null;
    try { f = new File(String(planoPath || "")); } catch (eF) { return null; }
    if (!f || !f.exists) { return null; }
    var txt = "";
    try { f.encoding = "UTF-8"; f.open("r"); txt = f.read(); f.close(); }
    catch (eL) { return null; }
    return _decupJsonParseSeguro(txt);
}

/* Índice do rótulo de cor pro `setColorLabel`. A cor é COSMÉTICA: a identidade da
   pilha é a TRACK (V1 lixo, V2 dúvida, V3 variação, V4 ouro), que o plano e o
   XMEML montam igual. Estes índices são a paleta padrão do Premiere e PRECISAM de
   conferência ao vivo — errar o índice troca a cor, nunca a pilha do take, e o
   `setColorLabel` é best-effort (falhou, o clipe entra sem cor). */
var DECUP_CORES = { "Rose": 6, "Cerulean": 4, "Magenta": 11, "Lavender": 3 };

function _decupTempo(frames, fps) {
    try {
        var t = new Time();
        t.ticks = String(Math.round(frames * DECUP_TICKS_POR_S / fps));
        return t;
    } catch (eT) { return null; }
}

function _decupMarcarSequenciaFalha(seq, nome) {
    var nomeFalho = String(nome) + " [DECUPA.VIDEO FALHOU]";
    try { seq.name = nomeFalho; } catch (eRN) {}
    try { if (seq.projectItem) { seq.projectItem.name = nomeFalho; } } catch (eRN2) {}
    try { if (seq.projectItem) { seq.projectItem.moveBin(app.project.rootItem); } } catch (eMV) {}
    try { if (typeof app.project.deleteSequence === "function") { app.project.deleteSequence(seq); } } catch (eDS) {}
    try { if (seq.projectItem) { seq.projectItem.deleteBin(); } } catch (eDB) {}
}

function _decupFormatoConfere(seq, w, h, fps) {
    try {
        var st = seq.getSettings();
        var rw = Number(st.videoFrameWidth), rh = Number(st.videoFrameHeight);
        var ticks = Number(st.videoFrameRate && st.videoFrameRate.ticks);
        var rfps = ticks > 0 ? DECUP_TICKS_POR_S / ticks : 0;
        return rw === Number(w) && rh === Number(h) &&
               rfps > 0 && Math.abs(rfps - Number(fps)) < 0.001;
    } catch (e) { return false; }
}

/* Cria a sequência do decupado com o formato que o plano manda. Mesmo par
   QE/DOM de criar_sequencia.criarSequencia: qe.project.newSequence quando o QE
   responde, createNewSequence como rede. */
function _decupCriarSequencia(nome, w, h, fps) {
    var criada = false;
    try { app.enableQE(); qe.project.newSequence(nome, ""); criada = true; }
    catch (e1) {
        try {
            app.project.createNewSequence(nome, nome + "_" + (new Date().getTime()));
            criada = true;
        } catch (e2) { return null; }
    }
    if (!criada) { return null; }
    var seq = null;
    try { seq = app.project.activeSequence; } catch (e3) {}
    if (!seq || String(seq.name) !== String(nome)) {
        try {
            for (var s = 0; s < app.project.sequences.numSequences; s++) {
                if (String(app.project.sequences[s].name) === String(nome)) {
                    seq = app.project.sequences[s]; break;
                }
            }
        } catch (e4) {}
    }
    if (!seq) { return null; }
    try { if (String(seq.name) !== String(nome)) { seq.name = nome; } } catch (eN) {}
    try {
        var st = seq.getSettings();
        try { st.videoFrameWidth = w; } catch (eW) {}
        try { st.videoFrameHeight = h; } catch (eH) {}
        try { st.videoPixelAspectRatio = 1.0; } catch (ePar) {}
        var ticks = Math.round(DECUP_TICKS_POR_S / fps);
        try { st.videoFrameRate.ticks = String(ticks); }
        catch (eR) {
            try { var tf = new Time(); tf.ticks = String(ticks); st.videoFrameRate = tf; }
            catch (eR2) {}
        }
        seq.setSettings(st);
    } catch (eS) {}
    // setSettings pode nao lancar e ainda assim conservar o ultimo preset do
    // Premiere (foi o que o Mac fez: plano 29,97, sequencia real 23,976).
    // Conferir ANTES de plantar impede uma entrega inteira na cadencia errada;
    // a ponte entao usa o XMEML de fallback, que carrega o mesmo formato.
    if (!_decupFormatoConfere(seq, w, h, fps)) {
        _decupMarcarSequenciaFalha(seq, nome);
        return null;
    }
    return seq;
}

function _decupPlanoEnquadramentoValido(plano) {
    if (!plano || plano.aplicar === false) { return true; }
    var escala = Number(plano.escala), rotacao = Number(plano.rotacao || 0);
    var politica = String(plano.politica || "");
    return (politica === "ajustar" || politica === "preencher") &&
           isFinite(escala) && escala > 0 && escala <= 10000 &&
           isFinite(rotacao) && Math.abs(rotacao) <= 180;
}

/* decupadoMontarNativo(planoPath, ativarStr, nomeBin)
   -> "OK:<nome da sequência>" | "ERRO ..."
   O contrato de retorno é o mesmo do importarDecupado: a ponte usa o texto depois
   do "OK:" como NOME da sequência, então nada além do nome entra aí (os números da
   rodada vão pro log do ExtendScript). */
$.global.decupadoMontarNativo = function (planoPath, ativarStr, nomeBin) {
    if (!app || !app.project) { return "ERRO nenhum projeto aberto"; }
    if (typeof midiaCriarSessao !== "function" || typeof midiaAcharOuImportar !== "function") {
        return "ERRO midia.jsx não foi carregado antes da rota nativa";
    }
    var plano = _decupLerPlano(planoPath);
    if (!plano) { return "ERRO não consegui ler o plano do decupado: " + String(planoPath); }
    var tracksV = plano.video || [], tracksA = plano.audio || [];
    var info = plano.seq || {};
    var fps = Number(info.fps) > 0 ? Number(info.fps) : 29.97;
    var w = Number(info.w) > 0 ? Number(info.w) : 1920;
    var h = Number(info.h) > 0 ? Number(info.h) : 1080;
    var nomeBase = String(info.nome || "DECUPADO");

    var totalTakes = 0, tI;
    for (tI = 0; tI < tracksV.length; tI++) { totalTakes += (tracksV[tI].itens || []).length; }
    for (tI = 0; tI < tracksA.length; tI++) { totalTakes += (tracksA[tI].itens || []).length; }
    if (!totalTakes) { return "ERRO o plano do decupado não tem take nenhum"; }
    // Qualquer item que exija enquadramento usa o XMEML, que já carrega o Basic
    // Motion. A ponte interpreta este ERRO e cai no fallback ANTES de qualquer
    // importação/bin/sequência/subclipe. Assim não há rollback aproximado nem
    // artefato a provar ausente depois de uma recusa tardia do Motion do host.
    var requerXmeml = false;
    for (tI = 0; tI < tracksV.length; tI++) {
        var itensPreflight = tracksV[tI].itens || [];
        for (var pI = 0; pI < itensPreflight.length; pI++) {
            if (!_decupPlanoEnquadramentoValido(itensPreflight[pI].enquadramento)) {
                return "ERRO o plano de enquadramento do decupado está inválido; nada foi alterado";
            }
            if (itensPreflight[pI].enquadramento &&
                    itensPreflight[pI].enquadramento.aplicar !== false) { requerXmeml = true; }
        }
    }
    if (requerXmeml) {
        return "ERRO o plano exige enquadramento; usar XMEML sem iniciar alteração nativa";
    }

    // ---- 1) MÍDIA PRIMEIRO, por ARQUIVO e uma vez só ----------------------
    // A conferência acontece ANTES de criar bin, sequência ou subclipe: mídia
    // faltando não deixa metade de um decupado no projeto do editor. É a mesma
    // ordem do preflight da montagem (`_csMidiasFaltantes` antes do `_preflight`).
    var midias = plano.midias || [];
    var sessao = midiaCriarSessao();
    var porMidia = {}, faltantes = [], nomesFaltantes = [], importados = 0;
    for (var m = 0; m < midias.length; m++) {
        var pedido = String(midias[m]);
        var achado = midiaResolver(pedido, sessao);
        if (!achado.item) {
            // não está no projeto: importa UMA vez (não uma vez por take)
            achado = midiaAcharOuImportar(pedido, "DECUPAGEM/IMPORTADOS", sessao, achado);
            if (achado.item) { importados++; }
        }
        if (!achado.item) {
            faltantes.push(pedido);
            nomesFaltantes.push(pedido.replace(/\\/g, "/").split("/").pop());
            continue;
        }
        porMidia[pedido] = achado.item;
    }
    if (faltantes.length) {
        return "ERRO faltam mídias no projeto: " + faltantes.length + " de " +
            midias.length + " (" + nomesFaltantes.slice(0, 8).join(", ") + ")";
    }

    // ---- 2) bin organizada + sequência nova ------------------------------
    var destino = _decupBinDestino(nomeBin);
    var binSub = destino.sub || destino.bin || null;
    var nomeSeq = _decupUnico(_decupRotulo(nomeBase));
    var seq = _decupCriarSequencia(nomeSeq, w, h, fps);
    if (!seq) { return "ERRO não consegui criar a sequência do decupado " + nomeSeq; }
    try { if (seq.projectItem && binSub) { seq.projectItem.moveBin(binSub); } } catch (eMS) {}

    // ---- 3) um subclipe por take, plantado na track da pilha -------------
    var plantados = 0, semSubclipe = 0, semTrack = 0, pintados = 0;

    function _plantar(faixas, tracks, ehAudio) {
        for (var t = 0; t < tracks.length; t++) {
            var faixa = null;
            try { faixa = (t < faixas.numTracks) ? faixas[t] : null; } catch (eT) { faixa = null; }
            var itens = tracks[t].itens || [];
            if (!faixa) { semTrack += itens.length; continue; }
            var bloqueada = false;
            try { bloqueada = !!(faixa.isLocked && faixa.isLocked()); } catch (eL) {}
            if (bloqueada) { semTrack += itens.length; continue; }
            var cor = DECUP_CORES[String(tracks[t].label)];
            for (var i = 0; i < itens.length; i++) {
                var it = itens[i];
                var master = porMidia[String(it.orig)];
                if (!master || typeof master.createSubClip !== "function") { semSubclipe++; continue; }
                var sub = null;
                try {
                    // ticks como STRING (precedente validado ao vivo em livre.jsx).
                    // takeAudio=1 só nas tracks de áudio; vídeo entra video-only,
                    // igual ao XMEML, que não emite sourcetrack de áudio no vídeo.
                    sub = master.createSubClip(String(it.nome),
                        String(Math.round(Number(it["in"]) * DECUP_TICKS_POR_S)),
                        String(Math.round(Number(it.out) * DECUP_TICKS_POR_S)),
                        0, ehAudio ? 0 : 1, ehAudio ? 1 : 0);
                } catch (eSC) { sub = null; }
                if (!sub || sub === master) { semSubclipe++; continue; }
                if (cor !== undefined) {
                    try { sub.setColorLabel(cor); pintados++; } catch (eC) {}
                }
                // createSubClip larga no root (validado ao vivo): recolhe pra bin
                try { if (binSub) { sub.moveBin(binSub); } } catch (eB) {}
                var quando = _decupTempo(Number(it.start_f), fps);
                var ok = false;
                try {
                    if (quando) { faixa.overwriteClip(sub, quando); ok = true; }
                } catch (eO) {}
                if (!ok) {
                    try { faixa.overwriteClip(sub, Number(it.start_f) / fps); ok = true; }
                    catch (eO2) { ok = false; }
                }
                if (ok) { plantados++; } else { semTrack++; }
            }
        }
    }

    _plantar(seq.videoTracks, tracksV, false);
    if (tracksA.length) {
        var faixasA = null;
        try { faixasA = seq.audioTracks; } catch (eA) { faixasA = null; }
        if (faixasA) { _plantar(faixasA, tracksA, true); }
    }

    try {
        $.writeln("[DECUPA.VIDEO DECUPADO NATIVO] " + nomeSeq + " | takes: " + totalTakes +
            " | plantados: " + plantados + " | midias: " + midias.length +
            " | importadas: " + importados + " | pintados: " + pintados +
            " | sem subclipe: " + semSubclipe + " | sem track: " + semTrack);
    } catch (eW) {}

    if (!plantados) {
        // Nada entrou: a sequência nasceu vazia. A ponte vai cair na rota XMEML e
        // trazer o decupado de verdade, então esta casca não pode ficar parecendo
        // um decupado — o painel acha sequência por PADRÃO DE NOME e o editor
        // ficaria com duas "DECUPADO_OURO_NN", uma delas vazia.
        // Ordem de propósito: MARCA o nome primeiro (renomear é gravável, validado
        // ao vivo) e só depois tenta remover — `deleteBin()` em sequência é no-op
        // nesta versão do Premiere, então a marca é a garantia; a remoção é bônus.
        _decupMarcarSequenciaFalha(seq, nomeSeq);
        return "ERRO o decupado nativo não plantou take nenhum em " + nomeSeq +
            " (sem subclipe: " + semSubclipe + ", sem track: " + semTrack + ")";
    }

    if (String(ativarStr) === "1") {
        try { app.project.activeSequence = seq; } catch (eAt) {}
    }
    return "OK:" + nomeSeq;
};
