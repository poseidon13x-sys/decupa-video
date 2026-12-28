/* DECUPA.VIDEO v4 — livro-falas.js
   O livro de falas do projeto no painel: <pastaTrabalho>/falas/livro.json
   (spec docs/superpowers/specs/2026-08-26-falas-aba-takes-design.md, D1/D2/D10).

   Índice das transcrições (entradas: lote da Fila, acervo com anotacoes.fala,
   transcrição legada) + decisões do editor com identidade estável (trechoId =
   fonte.hash(texto).ordinal). A transcrição continua onde os motores gravam;
   aqui NUNCA se copia palavras[]. Leitura = projeção (transcrição ⊕ decisões).

   Espelho Python: brain/falas/livro.py — ids, projeção, runs e reconciliação
   são conferidos lado a lado por brain/tests/test_takes_falas_js.py.

   Motor fala 2.0 (espelho de livro.py::_projetar_entrada; manifesto antigo
   projeta vazio): unidades[], variante{grupo, rank, de, score, escolhida,
   criterio, motivo}|null, qualidade{}|null, eventos[], motivoPilha,
   perfilLimpeza, fonteAsr, sprite e spriteAbs (sprite juntado com a pasta do
   manifesto da entrada); por palavra, vicio/marcador/vicio_tipo/vicio_conf/
   vicio_regra. Derivados só do painel: textoLimpo (texto efetivo sem o
   vicio:true), grupoVariante, melhorDoGrupo, varianteDe, varianteN e
   varianteScore (família de retakes — ver camposDaVariante).

   Escrita: a MESMA trava de acervos.py (arquivo .lock com "wx", teto 10 s),
   reler-dentro-da-trava → aplicar patch → gravar atômico com .bak. Cliques de
   palavra são agrupados por 150 ms (debounce) num patch só; a tela repinta do
   estado em RAM (overlay de pendentes) e confirma pela releitura.

   O livro NÃO mora na memória do projeto (vibe_projeto.json): este módulo não
   chama ponte.salvarMemoria — pino em test_takes_falas_js.py. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var SCHEMA = 1, SUBPASTA = "falas", ARQUIVO = "livro.json";
  // A trava espera no máximo 300 ms: no thread principal do CEP a espera é
  // ocupada (Atomics.wait lança), e 10 s a 100 % travariam o painel. Presa por
  // mais que isso, o livro grava sem trava e avisa (desistência honesta).
  var TRAVA_TETO_MS = 300, TRAVA_PASSO_MS = 20, DEBOUNCE_MS = 150;
  var FOLGA_MAX_S = 2.0, SOBREPOSICAO_MIN = 0.5, JACCARD_MIN = 0.6;
  var CAMPOS_DECISAO = ["palavrasFora", "pausasCortadas", "escolhido", "favorito", "ordem",
    "folgaIn", "folgaOut", "nota", "ref", "migradaDe", "importadaDe"];
  var RE_AUDIO = /\.(mp3|wav|m4a|aac|flac|ogg|aif|aiff|wma)$/i;

  function F() { return VIBE.falaCompleta; }
  function env() { return VIBE.env || {}; }
  function fs() { return env().fs || null; }
  function ponte() { return VIBE.ponte || {}; }
  function texto(v) { return String(v == null ? "" : v); }
  function numero(v, padrao) { var n = Number(v); return isFinite(n) ? n : (padrao || 0); }
  function caminho(v) { return texto(v).replace(/\\/g, "/"); }
  function basename(v) { var p = caminho(v).split("/"); return p[p.length - 1] || "arquivo sem nome"; }
  function copiar(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function agora() { try { return new Date().toISOString().replace(/\.\d+Z$/, ""); } catch (e) { return ""; } }
  function join() {
    var partes = [], i;
    for (i = 0; i < arguments.length; i++) { if (texto(arguments[i])) { partes.push(caminho(arguments[i]).replace(/\/+$/, "")); } }
    if (env().join) { try { return caminho(env().join.apply(null, partes)); } catch (e) {} }
    return partes.join("/");
  }
  function absoluto(pasta, v) {
    v = caminho(v);
    if (!v) { return ""; }
    if (/^[a-zA-Z]:\//.test(v) || v.charAt(0) === "/") { return v; }
    return join(pasta, v);
  }
  function tipoDeMidia(p, midias, src) {
    if (midias && src && midias[src]) { return midias[src] === "audio" ? "audio" : "video"; }
    return RE_AUDIO.test(caminho(p)) ? "audio" : "video";
  }
  function pastaTrabalho() {
    try { return caminho(ponte().pastaTrabalho && ponte().pastaTrabalho()); } catch (e) { return ""; }
  }
  function caminhoDoLivro(pasta) { return join(pasta || pastaTrabalho(), SUBPASTA, ARQUIVO); }
  function lerJson(p) {
    try {
      var f = fs();
      if (!f || !p || !f.existsSync(p)) { return null; }
      var d = JSON.parse(f.readFileSync(p, "utf8"));
      return d && typeof d === "object" && !ehLista(d) ? d : null;
    } catch (e) { return null; }
  }

  // ---------------------------------------------------------------- o arquivo
  function vazio() {
    return { schema: SCHEMA, projetoId: "", versao: 0, atualizadoEm: "", entradas: {},
      decisoes: { trechos: {}, pessoas: {}, orfas: [] } };
  }
  function normalizar(l) {
    if (!l || typeof l !== "object") { return vazio(); }
    if (l.schema == null) { l.schema = SCHEMA; }
    if (l.versao == null) { l.versao = 0; }
    if (!l.entradas || typeof l.entradas !== "object") { l.entradas = {}; }
    if (!l.decisoes || typeof l.decisoes !== "object") { l.decisoes = {}; }
    if (!l.decisoes.trechos || typeof l.decisoes.trechos !== "object") { l.decisoes.trechos = {}; }
    if (!l.decisoes.pessoas || typeof l.decisoes.pessoas !== "object") { l.decisoes.pessoas = {}; }
    if (!ehLista(l.decisoes.orfas)) { l.decisoes.orfas = []; }
    return l;
  }
  function ler(pasta) {
    var p = caminhoDoLivro(pasta), d = lerJson(p) || lerJson(p + ".bak");
    return d ? normalizar(d) : vazio();
  }
  function existe(pasta) {
    try { return !!(fs() && fs().existsSync(caminhoDoLivro(pasta))); } catch (e) { return false; }
  }

  function dormir(ms) {
    try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
    catch (e) { var t = Date.now() + ms, n = 0; while (Date.now() < t && n < 1e6) { n++; } }
  }
  var _travaPresa = 0;   // quantas vezes gravou sem conseguir a trava (diagnóstico)
  /* A trava de acervos.py, do lado do painel: .lock com "wx" (O_EXCL). Presa
     por mais de 10 s (processo morto) → segue sem ela — pior caso volta a ser
     o lost update, melhor que travar o editor. */
  function _comTrava(fn, pasta) {
    var f = fs(), p = caminhoDoLivro(pasta), lock = p + ".lock", fd = null, limite = Date.now() + TRAVA_TETO_MS;
    if (!f) { return fn(); }
    try { if (env().dirname && !f.existsSync(env().dirname(p))) { f.mkdirSync(env().dirname(p), { recursive: true }); } } catch (eDir) {}
    while (true) {
      try { fd = f.openSync(lock, "wx"); break; }
      catch (e) {
        if (!e || e.code !== "EEXIST") { break; }
        if (Date.now() > limite) {
          _travaPresa++;
          try { console.warn("livro de falas: trava presa há mais de " + TRAVA_TETO_MS + " ms — gravando sem ela"); } catch (eW) {}
          avisar("trava-presa");
          break;
        }
        dormir(TRAVA_PASSO_MS);
      }
    }
    try { return fn(); }
    finally {
      if (fd !== null) {
        try { f.closeSync(fd); } catch (e1) {}
        try { f.unlinkSync(lock); } catch (e2) {}
      }
    }
  }
  function _gravar(livro, pasta) {
    var f = fs(), p = caminhoDoLivro(pasta), pid = "", tmp;
    try { pid = String((typeof process !== "undefined" && process.pid) || Math.floor(Math.random() * 1e6)); } catch (e) { pid = "0"; }
    tmp = p + ".tmp." + pid;
    livro.schema = SCHEMA;
    livro.versao = numero(livro.versao, 0) + 1;
    livro.atualizadoEm = agora();
    try {
      f.writeFileSync(tmp, JSON.stringify(livro, null, 1), "utf8");
      try { if (f.existsSync(p)) { f.copyFileSync(p, p + ".bak"); } } catch (eBak) {}
      f.renameSync(tmp, p);
      return true;
    } catch (e) {
      try { if (f.existsSync(tmp)) { f.unlinkSync(tmp); } } catch (eTmp) {}
      return false;
    }
  }
  var _assinantes = [];
  function assinar(fn) {
    if (typeof fn === "function") { _assinantes.push(fn); }
    return function () { var i = _assinantes.indexOf(fn); if (i >= 0) { _assinantes.splice(i, 1); } };
  }
  function avisar(motivo) {
    var fila = _assinantes.slice(0), i;
    for (i = 0; i < fila.length; i++) { try { fila[i](motivo); } catch (e) {} }
  }
  /* reler-dentro-da-trava → fn(livro) muta → grava se mudou → avisa */
  function _transacao(fn, pasta) {
    var gravou = false, resultado;
    _comTrava(function () {
      var livro = ler(pasta), antes = JSON.stringify(livro);
      resultado = fn(livro);
      if (JSON.stringify(livro) !== antes) { gravou = _gravar(livro, pasta); }
    }, pasta);
    if (gravou) { avisar("gravou"); }
    return resultado;
  }

  // ---------------------------------------------------------------- entradas
  function idDaEntrada(tipo, acervo, lote, manifesto) {
    tipo = texto(tipo) || "lote";
    if (tipo === "acervo") { return "acervo:" + texto(acervo).replace(/^\s+|\s+$/g, ""); }
    if (tipo === "lote") {
      var l = texto(lote).replace(/^\s+|\s+$/g, "");
      if (!l) { var partes = caminho(manifesto).split("/"); l = partes[partes.length - 2] || ""; }
      return "lote:" + l;
    }
    return "transcricao:" + basename(manifesto);
  }
  function manifestoDeFala(p) {
    var doc = lerJson(p);
    if (!doc) { return null; }
    var fala = doc.anotacoes && doc.anotacoes.fala;
    if (fala && typeof fala === "object" && !ehLista(fala)) { return fala; }
    return doc;
  }
  function impressao(man) {
    var takes = (man && man.takes) || [], linhas = [], i, t;
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {};
      linhas.push(texto(t.src) + "|" + numero(t["in"], 0) + "|" + numero(t.out, 0) + "|" + texto(t.texto));
    }
    return F()._fnv1a32(String(linhas.length) + "\n" + linhas.join("\n"));
  }
  function fontesDoManifesto(man, estado) {
    var out = {}, originais = (man && man.originais) || {}, midias = (man && man.midias) || {}, src, fid;
    for (src in originais) {
      if (!originais.hasOwnProperty(src)) { continue; }
      fid = F().fonteId(originais[src]);
      out[fid] = { original: caminho(originais[src]), arquivo: basename(originais[src]), src: src,
        midia: tipoDeMidia(originais[src], midias, src), estado: estado || "ok" };
    }
    return out;
  }
  function fontePorSrc(man, fontes) {
    var por = {}, fid, src, originais = (man && man.originais) || {};
    for (fid in (fontes || {})) { if (fontes.hasOwnProperty(fid) && fontes[fid].src) { por[fontes[fid].src] = fid; } }
    for (src in originais) { if (originais.hasOwnProperty(src) && !por[src]) { por[src] = F().fonteId(originais[src]); } }
    return por;
  }
  function refDoTake(t) { return { "in": numero(t["in"], 0), out: numero(t.out, 0), texto: texto(t.texto) }; }
  function importarRiscos(livro, man, porSrc) {
    var takes = (man && man.takes) || [], lista = F().idsDosTakes(takes, porSrc), dec = livro.decisoes.trechos, i, d;
    for (i = 0; i < takes.length; i++) {
      if (dec[lista[i]]) { continue; }
      d = F().decisaoDoTake(takes[i]);
      if (!d.palavrasFora.length && !d.pausasCortadas.length) { continue; }
      d.importadaDe = "manifesto"; d.atualizadoEm = agora(); d.ref = refDoTake(takes[i]);
      dec[lista[i]] = d;
    }
  }
  /* opts: {tipo, manifesto, acervo, lote, rotulo, estado, erro, pastaAnalise, importarRiscos} */
  function publicar(opts, pasta) {
    opts = opts || {};
    var tipo = texto(opts.tipo) || "lote", man = opts.manifesto ? caminho(opts.manifesto) : "";
    var eid = idDaEntrada(tipo, opts.acervo, opts.lote, man), dados = man ? manifestoDeFala(man) : null;
    var estado = texto(opts.estado) || "ok";
    if (!dados && estado === "ok") { estado = "ausente"; }
    _transacao(function (livro) {
      var anterior = livro.entradas[eid] || {}, primeira = !anterior.impressao, fontes, k;
      if (dados) { fontes = fontesDoManifesto(dados, estado); }
      else { fontes = copiar(anterior.fontes || {}); for (k in fontes) { if (fontes.hasOwnProperty(k)) { fontes[k].estado = estado; } } }
      var nova = {
        tipo: tipo,
        rotulo: texto(opts.rotulo || anterior.rotulo || opts.acervo || opts.lote || basename(man)),
        manifesto: man || texto(anterior.manifesto),
        pastaAnalise: caminho(opts.pastaAnalise) || texto(anterior.pastaAnalise) ||
          (man ? join(man.replace(/\/[^\/]*$/, ""), "analise_fala") : ""),
        impressao: dados ? impressao(dados) : texto(anterior.impressao),
        acervo: texto(opts.acervo || anterior.acervo), lote: texto(opts.lote || anterior.lote),
        publicadoEm: texto(anterior.publicadoEm), estado: estado, erro: texto(opts.erro),
        fontes: fontes
      };
      if (JSON.stringify(nova) !== JSON.stringify(anterior)) { nova.publicadoEm = agora(); }
      livro.entradas[eid] = nova;
      if (primeira && dados && opts.importarRiscos !== false) { importarRiscos(livro, dados, fontePorSrc(dados, fontes)); }
    }, pasta);
    return eid;
  }
  /* opts: {lote, arquivos:[caminhos], estado: na_fila|erro|ok, erro, rotulo} */
  function marcar(opts, pasta) {
    opts = opts || {};
    var eid = "lote:" + texto(opts.lote).replace(/^\s+|\s+$/g, "");
    _transacao(function (livro) {
      var ent = livro.entradas[eid] || { tipo: "lote", rotulo: "", manifesto: "", pastaAnalise: "",
        impressao: "", acervo: "", lote: texto(opts.lote), publicadoEm: "", estado: "", erro: "", fontes: {} };
      if (opts.rotulo) { ent.rotulo = texto(opts.rotulo); }
      var fontes = ent.fontes || {}, i, p, fid, f;
      for (i = 0; i < (opts.arquivos || []).length; i++) {
        p = caminho(opts.arquivos[i]); if (!p) { continue; }
        fid = F().fonteId(p);
        f = fontes[fid] || { original: p, arquivo: basename(p), src: "", midia: tipoDeMidia(p) };
        f.estado = texto(opts.estado); fontes[fid] = f;
      }
      ent.fontes = fontes; ent.estado = texto(opts.estado); ent.erro = texto(opts.erro);
      livro.entradas[eid] = ent;
    }, pasta);
    return eid;
  }

  // ---------------------------------------------------------------- decisões
  function patchLimpo(patch) {
    var out = {}, k, v, i;
    for (i = 0; i < CAMPOS_DECISAO.length; i++) {
      k = CAMPOS_DECISAO[i];
      if (!patch || !patch.hasOwnProperty(k)) { continue; }
      v = patch[k];
      if (k === "palavrasFora" || k === "pausasCortadas") { out[k] = copiar(ehLista(v) ? v : []); }
      else if (k === "escolhido" || k === "favorito") { out[k] = !!v; }
      else if (k === "ordem") { out[k] = v == null ? null : (numero(v, 0) | 0); }
      else if (k === "folgaIn" || k === "folgaOut") { out[k] = Math.max(-FOLGA_MAX_S, Math.min(FOLGA_MAX_S, Math.round(numero(v, 0) * 10) / 10)); }
      else { out[k] = v; }
    }
    return out;
  }
  function aplicarPatch(dec, id, patch, ref) {
    var d = dec[id] || {}, limpo = patchLimpo(patch), k;
    for (k in limpo) { if (limpo.hasOwnProperty(k)) { d[k] = limpo[k]; } }
    if (d.escolhido === false) { d.ordem = null; }
    if (ref && !d.ref) { d.ref = { "in": numero(ref["in"], 0), out: numero(ref.out, 0), texto: texto(ref.texto) }; }
    d.atualizadoEm = agora();
    dec[id] = d;
    return d;
  }
  // pendentes: patches agrupados por trecho, gravados juntos após o debounce
  var _pendentes = {}, _refs = {}, _timer = null, _pastaPendente = "";
  function _agendar(pasta) {
    _pastaPendente = pasta || "";
    if (_timer) { clearTimeout(_timer); }
    _timer = setTimeout(function () { _timer = null; _flush(); }, DEBOUNCE_MS);
  }
  function _flush() {
    if (_timer) { clearTimeout(_timer); _timer = null; }
    var ids = [], k;
    for (k in _pendentes) { if (_pendentes.hasOwnProperty(k)) { ids.push(k); } }
    if (!ids.length) { return 0; }
    var lote = _pendentes, refs = _refs, pasta = _pastaPendente;
    _pendentes = {}; _refs = {}; _pastaPendente = "";
    _transacao(function (livro) {
      var i;
      for (i = 0; i < ids.length; i++) { aplicarPatch(livro.decisoes.trechos, ids[i], lote[ids[i]], refs[ids[i]]); }
    }, pasta);
    return ids.length;
  }
  function decidir(id, patch, ref, pasta) {
    id = texto(id);
    var atual = _pendentes[id] || {}, limpo = patchLimpo(patch), k;
    for (k in limpo) { if (limpo.hasOwnProperty(k)) { atual[k] = limpo[k]; } }
    _pendentes[id] = atual;
    if (ref) { _refs[id] = ref; }
    _agendar(pasta);
    avisar("pendente");
    return copiar(atual);
  }
  function decidirLote(itens, pasta) {
    _flush();
    _transacao(function (livro) {
      var i, it;
      for (i = 0; i < (itens || []).length; i++) {
        it = itens[i] || {};
        aplicarPatch(livro.decisoes.trechos, texto(it.id), it.patch || {}, it.ref);
      }
    }, pasta);
    return (itens || []).length;
  }
  function reordenar(ids, pasta) {
    _flush();
    _transacao(function (livro) {
      var dec = livro.decisoes.trechos, i, d;
      for (i = 0; i < (ids || []).length; i++) {
        d = dec[texto(ids[i])] || {};
        d.ordem = i; d.escolhido = true; d.atualizadoEm = agora();
        dec[texto(ids[i])] = d;
      }
    }, pasta);
    return (ids || []).length;
  }
  function renomearPessoa(pessoaId, nome, pasta) {
    var limpo = texto(nome).replace(/^\s+|\s+$/g, "");
    _transacao(function (livro) {
      if (limpo) { livro.decisoes.pessoas[texto(pessoaId)] = { nome: limpo }; }
      else { delete livro.decisoes.pessoas[texto(pessoaId)]; }
    }, pasta);
    return limpo;
  }
  function esquecerOrfa(i, pasta) {
    var ok = false;
    _transacao(function (livro) {
      var orfas = livro.decisoes.orfas;
      if (i >= 0 && i < orfas.length) { orfas.splice(i, 1); ok = true; }
    }, pasta);
    return ok;
  }

  // ---------------------------------------------------------------- projeção
  function leitorDeVad(pastaAnalise) {
    return function (audioId) { return lerJson(join(pastaAnalise, "transcripts", texto(audioId) + ".vad.json")); };
  }
  var _cacheMan = {};   // caminho → {mtime, dados} (leitura de manifesto é o custo da aba)
  function carregarEntrada(ent, pasta) {
    var p = absoluto(pasta, ent.manifesto || ""), f = fs(), mtime = 0, dados;
    if (!p || !f) { return null; }
    try { mtime = f.statSync(p).mtimeMs || 0; } catch (e) { return null; }
    if (_cacheMan[p] && _cacheMan[p].mtime === mtime) { dados = _cacheMan[p].dados; }
    else {
      dados = manifestoDeFala(p);
      if (!dados) { return null; }
      dados = F().enriquecerComVad(dados, leitorDeVad(absoluto(pasta, ent.pastaAnalise || "") || join(p.replace(/\/[^\/]*$/, ""), "analise_fala")));
      _cacheMan[p] = { mtime: mtime, dados: dados };
    }
    return dados;
  }
  function limparCache() { _cacheMan = {}; }
  function runsDoTake(take) {
    var runs = F().runsDoBloco(take), out = [], i;
    for (i = 0; i < runs.length; i++) { out.push({ "in": runs[i]["in"], out: runs[i].out, texto: runs[i].texto }); }
    return out;
  }
  function aplicarFolga(runs, folgaIn, folgaOut) {
    if (!runs.length) { return runs; }
    var out = copiar(runs), fi = numero(folgaIn, 0), fo = numero(folgaOut, 0), novo;
    if (fi) { novo = Math.max(0, out[0]["in"] - fi); if (novo < out[0].out) { out[0]["in"] = Math.round(novo * 1000) / 1000; } }
    if (fo) { novo = out[out.length - 1].out + fo; if (novo > out[out.length - 1]["in"]) { out[out.length - 1].out = Math.round(novo * 1000) / 1000; } }
    return out;
  }
  function textoEfetivo(take) {
    var palavras = take.palavras || [], out = [], i;
    if (!palavras.length) { return texto(take.texto).replace(/^\s+|\s+$/g, ""); }
    for (i = 0; i < palavras.length; i++) { if (!palavras[i].fora) { out.push(texto(palavras[i].word).replace(/^\s+|\s+$/g, "")); } }
    return out.join(" ").replace(/^\s+|\s+$/g, "");
  }
  function pessoasDaEntrada(man, porSrc) {
    var takes = ((man && man.takes) || []).slice(0), por = {}, i, t, fid, falante;
    takes.sort(function (a, b) { return numero(a["in"], 0) - numero(b["in"], 0); });
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {}; fid = porSrc[texto(t.src)] || ""; falante = texto(t.falante);
      if (!por[fid]) { por[fid] = []; }
      if (falante && por[fid].indexOf(falante) < 0) { por[fid].push(falante); }
    }
    return por;
  }
  function nota(melhores, id) {
    var ia = ((melhores || {}).ia || {})[id], h = ((melhores || {}).heuristica || {})[id];
    if (ia && ia.score != null) { return { score: numero(ia.score, 0), motivo: texto(ia.motivo), fonte: "ia" }; }
    if (h && h.score != null) { return { score: numero(h.score, 0), motivo: texto(h.motivo), fonte: "heuristica" }; }
    return { score: null, motivo: "", fonte: "" };
  }
  function decisaoComPendentes(dec, id) {
    var d = copiar(dec[id] || {}), p = _pendentes[id], k;
    if (p) { for (k in p) { if (p.hasOwnProperty(k)) { d[k] = copiar(p[k]); } } if (d.escolhido === false) { d.ordem = null; } }
    return d;
  }
  // ------------------------------------- motor fala 2.0 (espelho de livro.py)
  function ehObjeto(v) { return !!v && typeof v === "object" && !ehLista(v); }
  /* livro.py::_copia: cópia funda quando o tipo bate; senão o vazio do tipo
     (null para objeto: «sem variante» ≠ variante vazia) */
  function copiaLista(v) { return ehLista(v) ? copiar(v) : []; }
  function copiaObjeto(v) { return ehObjeto(v) ? copiar(v) : null; }
  /* livro.py::_perfil_limpeza: o perfil com que o motor carimbou os vícios */
  function perfilDaLimpeza(man) { return ehObjeto(man.limpeza) ? texto(man.limpeza.perfil || "") : ""; }
  /* livro.py::_fonte_asr: fonte_asr do take → asr.por_audio[audio_id|src]
     (texto ou {fonte|motor}) → asr.modo quando é um motor e não «auto» */
  function fonteAsr(man, t) {
    if (t.fonte_asr) { return texto(t.fonte_asr); }
    var asr = ehObjeto(man.asr) ? man.asr : {}, por = ehObjeto(asr.por_audio) ? asr.por_audio : {};
    var chaves = [texto(t.audio_id || ""), texto(t.src || "")], i, v, modo;
    for (i = 0; i < chaves.length; i++) {
      v = (chaves[i] && Object.prototype.hasOwnProperty.call(por, chaves[i])) ? por[chaves[i]] : null;
      if (typeof v === "string" && v) { return v; }
      if (ehObjeto(v)) {
        if (v.fonte) { return texto(v.fonte); }
        if (v.motor) { return texto(v.motor); }
      }
    }
    modo = texto(asr.modo || "");
    return (modo === "eleven" || modo === "whisperx") ? modo : "";
  }
  /* pasta do manifesto da entrada (lote: a do DECUPADO_FALA_manifest.json;
     acervo: a do manifesto do acervo, como takes.js) — o sprite é relativo a ela */
  function pastaDoManifesto(pasta, ent) {
    var p = absoluto(pasta, (ent && ent.manifesto) || ""), k = p.lastIndexOf("/");
    if (!p || k < 0) { return ""; }
    return k === 0 ? "/" : p.slice(0, k);
  }
  /* livro.py::_projetar_entrada «spriteAbs»: absoluto fica; relativo junta com
     a pasta do manifesto; sem pasta fica como veio; sem sprite = "" */
  function spriteAbsoluto(dirMan, sprite) {
    var s = caminho(sprite);
    if (!s) { return ""; }
    if (!dirMan || /^[a-zA-Z]:\//.test(s) || s.charAt(0) === "/") { return s; }
    return dirMan.replace(/\/+$/, "") + "/" + s;
  }
  /* derivados SÓ do painel (não existem no Python) para a família de retakes:
     grupoVariante = entradaId#g<variante.grupo> (os números do grupo são por
     manifesto); melhorDoGrupo = a versão que o motor escolheu (escolhida, ou
     rank 1 quando o carimbo não diz); varianteDe = quantas versões (variante.de,
     senão as da entrada); varianteN = posição no tempo (1 = a mais antiga, regra
     de variantes.py::ordem_temporal: mesma fonte → in; fontes diferentes → a
     ordem do manifesto); varianteScore = a nota da versão. Sem família: null,
     false, 0, 0, null. */
  function camposDaVariante(eid, v) {
    var tem = ehObjeto(v) && v.grupo != null && texto(v.grupo) !== "", nota;
    if (!tem) { return { grupoVariante: null, melhorDoGrupo: false, varianteDe: 0, varianteN: 0, varianteScore: null }; }
    nota = (v.score == null || v.score === "") ? NaN : Number(v.score);
    return {
      grupoVariante: eid + "#g" + texto(v.grupo),
      melhorDoGrupo: v.escolhida === true || (v.escolhida == null && numero(v.rank, 0) === 1),
      varianteDe: Math.max(0, numero(v.de, 0) | 0), varianteN: 0,
      varianteScore: isFinite(nota) ? nota : null
    };
  }
  function numerarVariantes(out) {
    var grupos = {}, ordem = [], i, k, g, membros, posFonte, src;
    for (i = 0; i < out.length; i++) {
      g = out[i].grupoVariante;
      if (!g) { continue; }
      if (!Object.prototype.hasOwnProperty.call(grupos, g)) { grupos[g] = []; ordem.push(g); }
      grupos[g].push(i);
    }
    function porTempo(a, b) {
      return (posFonte[out[a].src] - posFonte[out[b].src]) || (out[a]["in"] - out[b]["in"]) || (a - b);
    }
    for (k = 0; k < ordem.length; k++) {
      membros = grupos[ordem[k]]; posFonte = {};
      for (i = 0; i < membros.length; i++) {
        src = out[membros[i]].src;
        if (!Object.prototype.hasOwnProperty.call(posFonte, src)) { posFonte[src] = membros[i]; }
      }
      membros.sort(porTempo);
      for (i = 0; i < membros.length; i++) {
        out[membros[i]].varianteN = i + 1;
        if (!out[membros[i]].varianteDe) { out[membros[i]].varianteDe = membros.length; }
      }
    }
    return out;
  }
  /* PURO: (livro, eid, ent, man, melhores[, pasta]) → trechos projetados (§5.2).
     pasta = a mesma base com que o manifesto foi lido (livro.py passa a pasta
     de trabalho): só resolve o spriteAbs de manifesto guardado relativo. */
  function projetarEntrada(livro, eid, ent, man, melhores, pasta) {
    var fontes = ent.fontes || {}, porSrc = fontePorSrc(man, fontes), pessoas = pessoasDaEntrada(man, porSrc);
    var nomes = livro.decisoes.pessoas || {}, dec = livro.decisoes.trechos || {};
    var originais = man.originais || {}, midias = man.midias || {}, takes = man.takes || [];
    var lista = F().idsDosTakes(takes, porSrc), out = [], i, t, id, src, fid, original, d, proj, ini, fim, runs;
    var temCorte, dur, falante, pessoaId, idx, nome, n, f, sprite, vari, item, k;
    var perfilLimpeza = perfilDaLimpeza(man), dirMan = pastaDoManifesto(pasta, ent);
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {}; id = lista[i]; src = texto(t.src); fid = porSrc[src] || "";
      original = caminho(t.source_path || originais[src] || src);
      d = decisaoComPendentes(dec, id);
      proj = F().aplicarDecisao(t, d);
      ini = numero(t["in"], 0); fim = numero(t.out, ini);
      temCorte = F().temCortes(proj);
      // sem risco/corte o bloco vale INTEIRO (in→out, com os handles da transcrição):
      // é a mesma regra de fala.js::planoInsercao — e é o que duracaoAposCortes conta
      runs = aplicarFolga(temCorte ? runsDoTake(proj) : [{ "in": ini, out: fim, texto: textoEfetivo(proj) }], d.folgaIn, d.folgaOut);
      dur = (temCorte || d.folgaIn || d.folgaOut) ? runs.reduce(function (s, r) { return s + Math.max(0, r.out - r["in"]); }, 0) : Math.max(0, fim - ini);
      falante = texto(t.falante); pessoaId = fid + "::" + (falante || "nao-identificada");
      idx = falante && pessoas[fid] ? pessoas[fid].indexOf(falante) : -1;
      nome = (nomes[pessoaId] && nomes[pessoaId].nome) || (idx >= 0 ? "Pessoa " + (idx + 1) : "Pessoa não identificada");
      n = nota(melhores, id); f = fontes[fid] || {}; sprite = texto(t.sprite);
      item = {
        id: id, entradaId: eid, fonteId: fid, src: src, original: original, arquivo: basename(original),
        midia: tipoDeMidia(original, midias, src),
        "in": ini, out: fim, duracao: Math.max(0, fim - ini), duracaoAposCortes: Math.round(dur * 1000) / 1000,
        texto: texto(t.texto).replace(/^\s+|\s+$/g, ""), textoEfetivo: textoEfetivo(proj),
        palavras: proj.palavras || [], pausas: proj.pausas || [], runs: runs,
        pilha: texto(t.pilha) || "duvida", grupo: t.grupo == null ? null : t.grupo,
        falante: falante, pessoaId: pessoaId, pessoa: nome,
        audioId: texto(t.audio_id || src), previewIn: numero(t.preview_in, ini), previewOut: numero(t.preview_out, fim),
        sprite: sprite, spriteAbs: spriteAbsoluto(dirMan, sprite),
        // motor fala 2.0 (aditivo; manifesto antigo → vazio/null). As palavras já
        // trazem vicio/marcador/vicio_tipo/vicio_conf/vicio_regra: aplicarDecisao copia o take.
        unidades: copiaLista(t.unidades), variante: copiaObjeto(t.variante),
        qualidade: copiaObjeto(t.qualidade), eventos: copiaLista(t.eventos),
        motivoPilha: texto(t.motivo_pilha || ""), perfilLimpeza: perfilLimpeza, fonteAsr: fonteAsr(man, t),
        // derivado do painel: o texto efetivo também sem o vicio:true do motor
        textoLimpo: F().textoSemVicios(proj),
        escolhido: !!d.escolhido, favorito: !!d.favorito, ordem: d.ordem == null ? null : d.ordem,
        folgaIn: numero(d.folgaIn, 0), folgaOut: numero(d.folgaOut, 0), nota: texto(d.nota),
        estado: texto(f.estado || ent.estado || "ok"),
        score: n.score, motivo: n.motivo, scoreFonte: n.fonte,
        tipo: texto(ent.tipo), acervo: texto(ent.acervo), lote: texto(ent.lote), rotulo: texto(ent.rotulo),
        pastaAnalise: texto(ent.pastaAnalise), decisao: d
      };
      vari = camposDaVariante(eid, item.variante);
      for (k in vari) { if (vari.hasOwnProperty(k)) { item[k] = vari[k]; } }
      out.push(item);
    }
    return numerarVariantes(out);
  }
  function infosDosTakes(man, porSrc) {
    var takes = man.takes || [], lista = F().idsDosTakes(takes, porSrc), out = [], i, t;
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {};
      out.push({ id: lista[i], fonteId: F().fonteDoId(lista[i]), "in": numero(t["in"], 0), out: numero(t.out, 0), texto: texto(t.texto) });
    }
    return out;
  }
  function sobreposicao(aIn, aOut, bIn, bOut) {
    var inter = Math.min(aOut, bOut) - Math.max(aIn, bIn), menor = Math.min(aOut - aIn, bOut - bIn);
    if (menor <= 1e-9) { return 0; }
    return Math.max(0, inter) / menor;
  }
  function jaccard(a, b) {
    var ta = {}, tb = {}, na = 0, inter = 0, uni = 0, k, la = F().normalizarTexto(a).split(" "), lb = F().normalizarTexto(b).split(" "), i;
    for (i = 0; i < la.length; i++) { if (la[i]) { ta[la[i]] = 1; } }
    for (i = 0; i < lb.length; i++) { if (lb[i]) { tb[lb[i]] = 1; } }
    for (k in ta) { if (ta.hasOwnProperty(k)) { na++; uni++; if (tb[k]) { inter++; } } }
    for (k in tb) { if (tb.hasOwnProperty(k) && !ta[k]) { uni++; } }
    if (!uni) { return 1; }
    return inter / uni;
  }
  /* PURO: mesma regra de livro.py::reconciliar — decisão cujo trecho sumiu
     procura na mesma fonte sobreposição ≥ 50 % E Jaccard ≥ 0,6; senão órfã. */
  function reconciliar(livro, eid, novos) {
    var ent = livro.entradas[eid] || {}, fontes = ent.fontes || {}, dec = livro.decisoes.trechos;
    var porId = {}, porFonte = {}, i, n, fica = {}, procura = [], tid, d, ref, atual, fid, migradas = [], orfas = [], ocupados = {};
    for (i = 0; i < novos.length; i++) { n = novos[i]; porId[n.id] = n; (porFonte[n.fonteId] = porFonte[n.fonteId] || []).push(n); }
    for (tid in dec) {
      if (!dec.hasOwnProperty(tid)) { continue; }
      fid = F().fonteDoId(tid);
      if (!fontes.hasOwnProperty(fid)) { continue; }
      d = dec[tid]; ref = d.ref || null; atual = porId[tid];
      if (atual && (!ref || sobreposicao(numero(ref["in"], 0), numero(ref.out, 0), atual["in"], atual.out) >= SOBREPOSICAO_MIN)) { fica[tid] = 1; ocupados[tid] = 1; continue; }
      procura.push([tid, d]);
    }
    for (i = 0; i < procura.length; i++) { delete dec[procura[i][0]]; }
    for (i = 0; i < procura.length; i++) {
      tid = procura[i][0]; d = procura[i][1]; fid = F().fonteDoId(tid); ref = d.ref || null;
      var melhor = null, melhorNota = 0, cand = porFonte[fid] || [], j, sob, jac, novo;
      if (ref) {
        for (j = 0; j < cand.length; j++) {
          if (ocupados[cand[j].id]) { continue; }
          sob = sobreposicao(numero(ref["in"], 0), numero(ref.out, 0), cand[j]["in"], cand[j].out);
          jac = jaccard(ref.texto, cand[j].texto);
          if (sob >= SOBREPOSICAO_MIN && jac >= JACCARD_MIN && sob + jac > melhorNota) { melhor = cand[j]; melhorNota = sob + jac; }
        }
      }
      if (melhor) {
        novo = copiar(d); novo.migradaDe = tid; novo.ref = { "in": melhor["in"], out: melhor.out, texto: melhor.texto }; novo.atualizadoEm = agora();
        dec[melhor.id] = novo; ocupados[melhor.id] = 1; migradas.push([tid, melhor.id]);
      } else {
        orfas.push({ trechoId: tid, fonteId: fid, textoAntigo: texto(ref && ref.texto), decisao: d, desde: agora(), entradaId: eid });
      }
    }
    livro.decisoes.orfas = livro.decisoes.orfas.concat(orfas);
    return { migradas: migradas, orfas: orfas.length };
  }
  function entradasNoEscopo(livro, escopo) {
    escopo = escopo || {};
    var out = [], eid, ent;
    for (eid in livro.entradas) {
      if (!livro.entradas.hasOwnProperty(eid)) { continue; }
      ent = livro.entradas[eid];
      if (escopo.acervo && texto(ent.acervo) !== texto(escopo.acervo)) { continue; }
      if (escopo.lote && texto(ent.lote) !== texto(escopo.lote)) { continue; }
      if (escopo.entrada && eid !== texto(escopo.entrada)) { continue; }
      out.push([eid, ent]);
    }
    return out;
  }
  /* (livro fresco, [[eid, man|null]]) — reconciliando o que mudou */
  function carregar(escopo, pasta) {
    var livro = ler(pasta), lista = entradasNoEscopo(livro, escopo), carregados = [], mudou = [], i, eid, ent, man, imp;
    for (i = 0; i < lista.length; i++) {
      eid = lista[i][0]; ent = lista[i][1];
      man = ent.manifesto ? carregarEntrada(ent, pasta) : null;
      carregados.push([eid, man]);
      if (!man) { continue; }
      imp = impressao(man);
      if (ent.impressao && imp !== ent.impressao) {
        mudou.push({ eid: eid, imp: imp, novos: infosDosTakes(man, fontePorSrc(man, ent.fontes || {})), fontes: fontesDoManifesto(man, "ok") });
      }
    }
    if (mudou.length) {
      _transacao(function (fresco) {
        var k, m, e;
        for (k = 0; k < mudou.length; k++) {
          m = mudou[k]; e = fresco.entradas[m.eid];
          if (!e || e.impressao === m.imp) { continue; }
          reconciliar(fresco, m.eid, m.novos);
          e.impressao = m.imp; e.fontes = m.fontes;
        }
      }, pasta);
      livro = ler(pasta);
    }
    return { livro: livro, carregados: carregados };
  }
  function melhores(pasta) { return lerJson(join(pasta || pastaTrabalho(), SUBPASTA, "melhores.json")) || {}; }
  /* « · N» da barra: soma dos takes das entradas pelo cache de manifestos —
     sem projeção, sem reconciliação, sem transação */
  function contar(pasta) {
    var livro = ler(pasta), n = 0, eid, ent, man;
    for (eid in livro.entradas) {
      if (!livro.entradas.hasOwnProperty(eid)) { continue; }
      ent = livro.entradas[eid];
      man = ent.manifesto ? carregarEntrada(ent, pasta) : null;
      if (man) { n += (man.takes || []).length; }
    }
    return n;
  }
  function trechos(filtro, pasta) {
    filtro = filtro || {};
    var c = carregar({ acervo: filtro.acervo, lote: filtro.lote, entrada: filtro.entrada }, pasta), m = melhores(pasta), out = [], i, eid, man, ent;
    for (i = 0; i < c.carregados.length; i++) {
      eid = c.carregados[i][0]; man = c.carregados[i][1]; ent = c.livro.entradas[eid];
      if (!ent || !man) { continue; }
      out = out.concat(projetarEntrada(c.livro, eid, ent, man, m, pasta));
    }
    return filtrar(out, filtro);
  }
  function trecho(id, pasta) {
    var lista = trechos(null, pasta), i;
    for (i = 0; i < lista.length; i++) { if (lista[i].id === texto(id)) { return lista[i]; } }
    return null;
  }
  function filtrar(lista, filtro) {
    filtro = filtro || {};
    var busca = F().normalizarTexto(filtro.busca || ""), pilhas = filtro.pilha, out = [], i, t, alvo;
    if (typeof pilhas === "string") { pilhas = pilhas ? [pilhas] : null; }
    if (pilhas && !pilhas.length) { pilhas = null; }
    for (i = 0; i < (lista || []).length; i++) {
      t = lista[i];
      if (filtro.escolhido === true && !t.escolhido) { continue; }
      if (filtro.favorito === true && !t.favorito) { continue; }
      if (filtro.pessoa && t.pessoaId !== filtro.pessoa) { continue; }
      if (filtro.fonte && t.fonteId !== filtro.fonte && t.arquivo !== filtro.fonte) { continue; }
      if (pilhas && pilhas.indexOf(t.pilha) < 0) { continue; }
      if (filtro.dur_min != null && filtro.dur_min !== "" && t.duracaoAposCortes < numero(filtro.dur_min, 0)) { continue; }
      if (filtro.dur_max != null && filtro.dur_max !== "" && numero(filtro.dur_max, 0) > 0 && t.duracaoAposCortes > numero(filtro.dur_max, 0)) { continue; }
      if (busca) {
        alvo = F().normalizarTexto(t.texto + " " + t.arquivo + " " + t.pessoa);
        if (alvo.indexOf(busca) < 0) { continue; }
      }
      out.push(t);
    }
    return out;
  }
  function agrupar(lista, por) {
    var grupos = {}, ordem = [], i, t, chave, g;
    for (i = 0; i < (lista || []).length; i++) {
      t = lista[i]; chave = por === "pessoa" ? t.pessoaId : (t.fonteId || t.arquivo);
      g = grupos[chave];
      if (!g) {
        g = { id: chave, arquivo: t.arquivo, original: t.original, midia: t.midia, pessoa: t.pessoa,
          estado: t.estado, entradaId: t.entradaId, rotulo: t.rotulo, trechos: [] };
        grupos[chave] = g; ordem.push(g);
      }
      g.trechos.push(t);
    }
    return ordem;
  }
  function entradas(pasta) {
    var livro = ler(pasta), out = [], eid, ent, e, p;
    for (eid in livro.entradas) {
      if (!livro.entradas.hasOwnProperty(eid)) { continue; }
      ent = livro.entradas[eid]; e = copiar(ent); e.id = eid;
      if (ent.manifesto && ent.estado !== "na_fila" && ent.estado !== "erro") {
        p = absoluto(pasta, ent.manifesto);
        try { if (!fs() || !fs().existsSync(p)) { e.estado = "ausente"; } } catch (eEx) { e.estado = "ausente"; }
      }
      out.push(e);
    }
    return out;
  }
  function orfas(pasta) { return copiar(ler(pasta).decisoes.orfas || []); }
  function escolhidos(filtro, pasta) {
    var lista = trechos(filtro, pasta), out = [], i;
    for (i = 0; i < lista.length; i++) { if (lista[i].escolhido) { out.push(lista[i]); } }
    out.sort(function (a, b) {
      var oa = a.ordem == null ? 1e9 : a.ordem, ob = b.ordem == null ? 1e9 : b.ordem;
      return (oa - ob) || (a["in"] - b["in"]);
    });
    return out;
  }
  /* manifesto no shape do pipeline com takes projetados (§5.3) */
  function manifestoEfetivo(escopo, pasta) {
    escopo = escopo || {};
    var c = carregar(escopo, pasta), m = melhores(pasta), out = { sequencia: {}, originais: {}, resolucoes: {}, orientacoes: {}, midias: {}, audios: {}, takes: [], livro: true };
    var i, eid, man, ent, chaves = ["originais", "resolucoes", "orientacoes", "midias", "audios"], k, j, proj, takes, t, p;
    for (i = 0; i < c.carregados.length; i++) {
      eid = c.carregados[i][0]; man = c.carregados[i][1]; ent = c.livro.entradas[eid];
      if (!ent || !man) { continue; }
      if (!out.sequencia.fps && man.sequencia) { out.sequencia = copiar(man.sequencia); }
      for (j = 0; j < chaves.length; j++) {
        for (k in (man[chaves[j]] || {})) { if (man[chaves[j]].hasOwnProperty(k)) { out[chaves[j]][k] = man[chaves[j]][k]; } }
      }
      takes = man.takes || []; proj = projetarEntrada(c.livro, eid, ent, man, m, pasta);
      for (j = 0; j < takes.length; j++) {
        p = proj[j];
        if (escopo.so_escolhidos && !p.escolhido) { continue; }
        t = copiar(takes[j]); t.palavras = copiar(p.palavras); t.pausas = copiar(p.pausas);
        t.trecho_id = p.id; t.escolhido = p.escolhido; t.ordem = p.ordem; t.texto_efetivo = p.textoEfetivo;
        if (p.score != null) { t.score = p.score; }
        out.takes.push(t);
      }
    }
    if (escopo.so_escolhidos) {
      out.takes.sort(function (a, b) { var oa = a.ordem == null ? 1e9 : a.ordem, ob = b.ordem == null ? 1e9 : b.ordem; return (oa - ob) || (numero(a["in"], 0) - numero(b["in"], 0)); });
    }
    return out;
  }

  // ------------------------------------------------------------ descoberta
  /* Projeto antigo aparece inteiro: mem.acervos com anotacoes.fala e
     decupagens.fala viram entradas. Idempotente. Manifesto que sumiu não derruba. */
  function sincronizar(pasta) {
    var mem = {}, criados = [], base = pasta || pastaTrabalho(), ja = {}, eid, ent, nome, p, doc, fala, dec;
    if (!base) { return criados; }
    try { mem = ponte().lerMemoria() || {}; } catch (e) { mem = {}; }
    var livro = ler(base);
    for (eid in livro.entradas) { if (livro.entradas.hasOwnProperty(eid) && livro.entradas[eid].manifesto) { ja[caminho(livro.entradas[eid].manifesto).toLowerCase()] = eid; } }
    var acervos = (mem.acervos && typeof mem.acervos === "object") ? mem.acervos : {};
    for (nome in acervos) {
      if (!acervos.hasOwnProperty(nome)) { continue; }
      p = absoluto(base, acervos[nome]);
      try { if (!p || !fs() || !fs().existsSync(p)) { continue; } } catch (e1) { continue; }
      doc = lerJson(p);
      fala = doc && doc.anotacoes && doc.anotacoes.fala;
      if (!fala || typeof fala !== "object" || ehLista(fala)) { continue; }
      try { eid = publicar({ tipo: "acervo", manifesto: p, acervo: nome, rotulo: nome }, base); criados.push(eid); ja[p.toLowerCase()] = eid; } catch (e2) {}
    }
    dec = (mem.decupagens && typeof mem.decupagens === "object") ? mem.decupagens : {};
    if (dec.fala) {
      p = absoluto(base, dec.fala);
      eid = idDaEntrada("transcricao", "", "", p);
      try {
        if (fs() && fs().existsSync(p) && (!ja[p.toLowerCase()] || ja[p.toLowerCase()] === eid)) {
          criados.push(publicar({ tipo: "transcricao", manifesto: p, rotulo: "transcrição" }, base));
        }
      } catch (e3) {}
    }
    return criados;
  }
  /* PURO: o estado por arquivo que a corrente grava (porArquivo[nome].fala)
     misturado nas fontes das entradas de lote: {porArquivo, naFila, erro, ok} */
  function estadoDaCorrente(plano, lista) {
    var por = (((plano || {}).estado || {}).porArquivo) || {}, out = { porArquivo: {}, naFila: [], erro: [], ok: [] }, k, v;
    for (k in por) {
      if (!por.hasOwnProperty(k)) { continue; }
      v = texto((por[k] || {}).fala);
      if (!v) { continue; }
      out.porArquivo[k] = v;
      if (v === "na_fila") { out.naFila.push(k); } else if (v === "erro") { out.erro.push(k); } else if (v === "ok") { out.ok.push(k); }
    }
    var i, ent, fid, f;
    for (i = 0; i < (lista || []).length; i++) {
      ent = lista[i];
      if (texto(ent.tipo) !== "lote") { continue; }
      for (fid in (ent.fontes || {})) {
        if (!ent.fontes.hasOwnProperty(fid)) { continue; }
        f = ent.fontes[fid];
        if (out.porArquivo[f.arquivo]) { f.estado = out.porArquivo[f.arquivo]; }
      }
    }
    return out;
  }

  VIBE.livroFalas = {
    // IO
    caminho: caminhoDoLivro, ler: ler, existe: existe, entradas: entradas, orfas: orfas, contar: contar,
    trechos: trechos, trecho: trecho, escolhidos: escolhidos, manifestoEfetivo: manifestoEfetivo,
    publicar: publicar, marcar: marcar, sincronizar: sincronizar,
    decidir: decidir, decidirLote: decidirLote, reordenar: reordenar,
    renomearPessoa: renomearPessoa, esquecerOrfa: esquecerOrfa, assinar: assinar,
    limparCache: limparCache,
    // puros
    vazio: vazio, idDaEntrada: idDaEntrada, impressao: impressao, fontesDoManifesto: fontesDoManifesto,
    projetar: projetarEntrada, reconciliar: reconciliar, filtrar: filtrar, agrupar: agrupar,
    estadoDaCorrente: estadoDaCorrente, aplicarFolga: aplicarFolga, textoEfetivo: textoEfetivo,
    idDoTrecho: function (fonte, t, ordinal) { return F().idDoTrecho(fonte, t, ordinal); },
    aplicarDecisao: function (take, decisao) { return F().aplicarDecisao(take, decisao); },
    // testáveis
    _comTrava: _comTrava, _transacao: _transacao, _flush: _flush, _gravar: _gravar,
    _pendentes: function () { return copiar(_pendentes); },
    _travaPresa: function () { return _travaPresa; },
    DEBOUNCE_MS: DEBOUNCE_MS, TRAVA_TETO_MS: TRAVA_TETO_MS
  };
})();
