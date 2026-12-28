/* DECUPA.VIDEO v4 — falas-narrativa.js (Fala 2.0 · F3 do painel)
   VIBE.falasNarrativa: o ESTADO da conversa «montar narrativa» da aba FALAS,
   sem DOM e sem botão (quem pinta é falas-narrativa-ui.js).

   Onde mora (nunca na memória do projeto nem no store de revisões do Diretor):
     <pastaTrabalho>/falas/narrativas/<id>/
       plano.json            do PAINEL (gravação atômica + .bak): alvo, estados
                             ★/✕, histórico da conversa, respostas, proposta atual
       analise.json          do motor (narrativa_cli.py analisar)
       perguntas-r<n>.json   do motor (perguntar)
       proposta-<n>.json     do motor (montar)
       contexto-diretor.json do painel, quando o alvo vem do Diretor (vai por @arquivo)
       aprovada.json         do painel, no aceite: a proposta inteira + aprovadaEm
                             + origem_alvo (a frente Diretor LÊ este arquivo)

   Regras: o livro de falas só muda em aceitar() — UMA VIBE.livroFalas.decidirLote
   (escolhido + ordem + palavrasFora) com retrato para desfazerAceite(); o motor
   roda só por VIBE.falasIA.rodarCli (o único rodarPython dos módulos novos);
   argsDe é puro; leitura das saídas aceita snake_case e camelCase; texto de IA
   nunca vira markup aqui (este módulo não toca DOM). ES5 estrito. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var SCHEMA = 1, SUBPASTA = "falas", PASTA_NARRATIVAS = "narrativas";
  var ESTADOS = ["obrigatoria", "fora"];
  var RESPIROS = 0.92;                 // regerar com respiros = alvo × 0,92 (8 %)
  var ALVO_MIN_S = 5, UTIL_MAX = 0.9;  // pré-voos: alvo ≥ 5 s e ≤ 90 % do útil
  var SUBS = ["analisar", "perguntar", "montar", "estimar", "listar"];
  var FERRAMENTAS_CUSTO = ["falas_narrativa", "narrativa_juiz"];
  var MSG = {
    sem_ia: "A IA da fala não carregou neste painel. Recarregue o painel e tente de novo.",
    sem_trechos: "Não achei falas neste material para montar uma narrativa. Transcreva as falas ou escolha outro acervo.",
    todas_fora: "Todas as falas deste material estão marcadas como fora (✕). Tire o ✕ de alguma para montar.",
    alvo_curto: "A narrativa precisa ter pelo menos 5 segundos.",
    ocupado: "Tem outro trabalho da narrativa rodando agora. Quando ele terminar, tente de novo.",
    nada_rodando: "Não tem trabalho da narrativa rodando agora.",
    sem_cancelar: "Não consegui pedir o cancelamento agora. Tente de novo em instantes.",
    interrompido: "O painel recarregou no meio do trabalho e o resultado não chegou. Nada foi mudado — é só rodar de novo.",
    sem_arquivo: "O motor terminou, mas não achei o arquivo que ele devia ter gravado.",
    sem_proposta: "Ainda não tem proposta para aprovar.",
    trecho_sumiu: "Algumas falas desta proposta não existem mais no livro (a transcrição mudou). Gere a proposta de novo.",
    sem_desfazer: "Não tem aprovação para desfazer.",
    sem_livro: "O livro de falas não carregou neste painel."
  };

  // ---------------------------------------------------------------- utilidades
  function env() { return VIBE.env || {}; }
  function fs() { return env().fs || null; }
  function ponte() { return VIBE.ponte || {}; }
  function IA() { return VIBE.falasIA || null; }
  function LF() { return VIBE.livroFalas || null; }
  function texto(v) { return String(v == null ? "" : v); }
  function caminho(v) { return texto(v).replace(/\\/g, "/"); }
  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function ehObjeto(v) { return !!v && typeof v === "object" && !ehLista(v); }
  function copiar(v) {
    if (v === undefined) { return undefined; }
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function num(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") { return null; }
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function arred(v, casas) { var f = Math.pow(10, casas || 0); return Math.round(Number(v) * f) / f; }
  function tem(lista, v) { return ehLista(lista) && lista.indexOf(v) >= 0; }
  function join() {
    var partes = [], i;
    for (i = 0; i < arguments.length; i++) {
      if (texto(arguments[i])) { partes.push(i === 0 ? caminho(arguments[i]).replace(/\/+$/, "") : caminho(arguments[i]).replace(/^\/+|\/+$/g, "")); }
    }
    return partes.join("/");
  }
  function dirname(p) { return caminho(p).replace(/\/[^\/]*$/, ""); }
  // campo(obj, "trecho_id", "trechoId", …): a primeira grafia presente
  function campo(obj) {
    var i, k;
    if (!obj || typeof obj !== "object") { return undefined; }
    for (i = 1; i < arguments.length; i++) {
      k = arguments[i];
      if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined && obj[k] !== null) { return obj[k]; }
    }
    return undefined;
  }
  /* FNV-1a 32 bits (mesma conta de fala.js / brain/falas/ids.py), 8 dígitos hex */
  function fnv(v) {
    var s = texto(v), h = 2166136261, i, out;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    out = (h >>> 0).toString(16);
    while (out.length < 8) { out = "0" + out; }
    return out;
  }
  /* relógio injetável: _relogio (testes) › ponte.agora() › new Date() */
  var _relogio = null;
  function agoraData() {
    var v = null;
    try { v = typeof _relogio === "function" ? _relogio() : _relogio; } catch (e) { v = null; }
    if (v === null || v === undefined) {
      try { v = ponte().agora ? ponte().agora() : null; } catch (e2) { v = null; }
    }
    if (v instanceof Date) { return v; }
    if (typeof v === "string" || typeof v === "number") {
      var d = new Date(v);
      if (!isNaN(d.getTime())) { return d; }
    }
    return new Date();
  }
  function agoraIso() { try { return agoraData().toISOString(); } catch (e) { return ""; } }

  // ---------------------------------------------------------------- arquivos
  function lerTexto(p) {
    var f = fs();
    if (!f || !p) { return null; }
    try {
      if (f.existsSync && !f.existsSync(p)) { return null; }
      var t = String(f.readFileSync(p, "utf8"));
      return t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t;
    } catch (e) { return null; }
  }
  function lerJson(p) {
    var t = lerTexto(p);
    if (t === null) { return null; }
    try {
      var d = JSON.parse(t);
      return d && typeof d === "object" ? d : null;
    } catch (e) { return null; }
  }
  function lerComBak(p) { return lerJson(p) || lerJson(p + ".bak"); }
  function existe(p) { try { return !!(fs() && p && fs().existsSync(p)); } catch (e) { return false; } }
  function mtime(p) {
    var f = fs();
    if (!f || !f.statSync || !existe(p)) { return null; }
    try { return f.statSync(p).mtimeMs; } catch (e) { return null; }
  }
  function garantirPasta(dir) {
    var f = fs();
    if (!f || !dir) { return; }
    try { if (!f.existsSync(dir) && f.mkdirSync) { f.mkdirSync(dir, { recursive: true }); } } catch (e) {}
  }
  /* gravação atômica: tmp → cópia do atual em .bak → rename (igual ao livro) */
  function gravarJson(p, dado) {
    var f = fs(), tmp, pid = "0";
    if (!f || !p) { return false; }
    try { pid = String((typeof process !== "undefined" && process.pid) || Math.floor(Math.random() * 1e6)); } catch (e) { pid = "0"; }
    tmp = p + ".tmp." + pid;
    garantirPasta(dirname(p));
    try {
      f.writeFileSync(tmp, JSON.stringify(dado, null, 1), "utf8");
      try { if (f.existsSync(p)) { f.copyFileSync(p, p + ".bak"); } } catch (eBak) {}
      f.renameSync(tmp, p);
      return true;
    } catch (e2) {
      try { if (f.existsSync(tmp)) { f.unlinkSync(tmp); } } catch (eTmp) {}
      return false;
    }
  }
  function apagar(p) {
    var f = fs();
    if (!f || !p) { return false; }
    try { if (f.existsSync(p)) { f.unlinkSync(p); return true; } } catch (e) {}
    return false;
  }

  // ---------------------------------------------------------------- estado do módulo
  var _pastaTrabalho = "";   // _decupar/<projeto>
  var _plano = null;         // plano aberto (em RAM; o disco é a verdade depois de gravar)
  var _novo = false;         // plano ainda não gravado (abrir não cria pasta à toa)
  var _emCurso = null;       // {sub, promessa} do rodar em curso neste painel
  var _assinantes = [];

  function pastaTrabalho() {
    if (_pastaTrabalho) { return _pastaTrabalho; }
    try { return caminho(ponte().pastaTrabalho ? ponte().pastaTrabalho() : ""); } catch (e) { return ""; }
  }
  function raizNarrativas(pasta) { return join(pasta || pastaTrabalho(), SUBPASTA, PASTA_NARRATIVAS); }
  function pastaDe(id, pasta) { return join(raizNarrativas(pasta), texto(id)); }
  function pastaAtual() { return _plano ? pastaDe(_plano.id) : ""; }
  function arquivo(nome) { return _plano ? join(pastaAtual(), nome) : ""; }
  function caminhoPlano() { return arquivo("plano.json"); }
  function nomeSaida(sub, n) {
    if (sub === "analisar") { return "analise.json"; }
    if (sub === "perguntar") { return "perguntas-r" + n + ".json"; }
    if (sub === "montar") { return "proposta-" + n + ".json"; }
    return "";
  }

  function assinar(fn) {
    if (typeof fn === "function") { _assinantes.push(fn); }
    return function () { var i = _assinantes.indexOf(fn); if (i >= 0) { _assinantes.splice(i, 1); } };
  }
  /* notificar(tipo, extra): cada assinante recebe {tipo, plano (cópia), …extra} */
  function notificar(tipo, extra) {
    var ev = { tipo: tipo, plano: copiar(_plano) }, k, fila = _assinantes.slice(0), i;
    for (k in (extra || {})) { if (extra.hasOwnProperty(k)) { ev[k] = extra[k]; } }
    for (i = 0; i < fila.length; i++) { try { fila[i](ev); } catch (e) {} }
  }

  // ---------------------------------------------------------------- o plano
  function tolerancia(alvo) {
    var a = num(alvo);
    if (a === null || a <= 0) { return null; }
    return a <= 60 ? 1 : arred(a * 0.03, 1);      // ±1 s até 60 s; ±3 % acima
  }
  function modelosDaPreferencia() {
    var ia = IA(), p = null;
    try { p = ia && ia.preferencia ? ia.preferencia() : null; } catch (e) { p = null; }
    p = p || {};
    return { grosso: p.grosso || "", forte: p.forte || "", juiz: p.juiz || "" };
  }
  function perfilAtual() {
    var ia = IA();
    try { return ia && ia.perfil ? String(ia.perfil()) : "natural"; } catch (e) { return "natural"; }
  }
  function normalizarPlano(p) {
    p = ehObjeto(p) ? p : {};
    if (p.schema == null) { p.schema = SCHEMA; }
    p.id = texto(p.id);
    p.acervo = texto(p.acervo);
    p.entradaId = texto(campo(p, "entradaId", "entrada_id") || "");
    if (!ehObjeto(p.modelos)) { p.modelos = {}; }
    if (!ehObjeto(p.estados)) { p.estados = {}; }
    if (!ehLista(p.historico)) { p.historico = []; }
    if (!ehLista(p.respostas)) { p.respostas = []; }
    if (p.propostaAtual === undefined) { p.propostaAtual = null; }
    if (p.alvo_s === undefined) { p.alvo_s = null; }
    if (p.tolerancia_s === undefined) { p.tolerancia_s = tolerancia(p.alvo_s); }
    if (p.uso === undefined) { p.uso = null; }
    return p;
  }
  function novoPlano(opts) {
    var iso = agoraIso(), acervo = texto(opts.acervo), eid = texto(opts.entradaId);
    var base = fnv(acervo + "|" + eid + "|" + iso), id = base, n = 2;
    while (existe(join(pastaDe(id), "plano.json"))) { id = base + "-" + n; n++; }
    return normalizarPlano({
      schema: SCHEMA, id: id, criadoEm: iso, acervo: acervo, entradaId: eid,
      alvo_s: null, tolerancia_s: null, uso: null, perfil: perfilAtual(),
      modelos: modelosDaPreferencia(), estados: {}, historico: [], respostas: [],
      propostaAtual: null
    });
  }
  function gravarPlano() {
    if (!_plano) { return false; }
    _plano.atualizadoEm = agoraIso();
    var dado = copiar(_plano);
    var ok = gravarJson(caminhoPlano(), dado);
    if (ok) { _novo = false; }
    return ok;
  }
  function planoDe(dir) {
    var p = lerComBak(join(dir, "plano.json"));
    return p ? normalizarPlano(p) : null;
  }
  /* listar(pasta?) → [{id, criadoEm, acervo, entradaId, aprovadaEm, propostaAtual, alvo_s}]
     do mais novo para o mais velho (precisa de fs.readdirSync) */
  function listar(pasta) {
    var f = fs(), raiz = raizNarrativas(pasta), nomes = [], out = [], i, p;
    if (!f || !f.readdirSync) { return out; }
    try { nomes = f.readdirSync(raiz) || []; } catch (e) { nomes = []; }
    for (i = 0; i < nomes.length; i++) {
      p = planoDe(join(raiz, texto(nomes[i])));
      if (!p) { continue; }
      out.push({ id: p.id || texto(nomes[i]), criadoEm: texto(p.criadoEm), acervo: p.acervo, entradaId: p.entradaId,
        aprovadaEm: p.aprovadaEm || null, propostaAtual: p.propostaAtual, alvo_s: p.alvo_s });
    }
    out.sort(function (a, b) { return a.criadoEm < b.criadoEm ? 1 : (a.criadoEm > b.criadoEm ? -1 : 0); });
    return out;
  }
  /* abrir(pasta, {acervo, entradaId, id?, nova?}) → plano (cópia).
     Sem id e sem nova: reabre a narrativa mais recente do mesmo acervo/entrada;
     se não houver, cria uma nova em RAM (a pasta só nasce na primeira gravação).
     Plano com trabalho «rodando» (painel recarregou) é adotado na hora. */
  function abrir(pasta, opts) {
    opts = opts || {};
    _pastaTrabalho = caminho(pasta || "") || _pastaTrabalho;
    var alvo = null, lista, i;
    if (opts.id) { alvo = planoDe(pastaDe(opts.id)); }
    if (!alvo && !opts.nova && !opts.id) {
      lista = listar();
      for (i = 0; i < lista.length; i++) {
        if (lista[i].acervo === texto(opts.acervo) && lista[i].entradaId === texto(opts.entradaId)) {
          alvo = planoDe(pastaDe(lista[i].id));
          if (alvo) { break; }
        }
      }
    }
    if (alvo) { _plano = alvo; _novo = false; }
    else { _plano = novoPlano(opts); _novo = true; }
    if (_plano.trabalho && _plano.trabalho.estado === "rodando" && !_emCurso) { adotar(); }
    notificar("aberto");
    return atual();
  }
  function atual() { return _plano ? copiar(_plano) : null; }
  function fechar() { _plano = null; _novo = false; notificar("fechado"); }
  function garantirPlano() { if (!_plano) { abrir(pastaTrabalho(), {}); } return _plano; }

  // ---------------------------------------------------------------- ★ / ✕
  function estadoDe(trechoId) {
    if (!_plano) { return null; }
    var e = _plano.estados[texto(trechoId)];
    return tem(ESTADOS, e) ? e : null;
  }
  /* marcar(trechoId, "obrigatoria"|"fora"|null) — ★ e ✕ se excluem (um estado
     por trecho); o mesmo estado de novo não muda nada; null tira a marca. */
  function marcar(trechoId, estado) {
    var id = texto(trechoId);
    if (!id) { return { ok: false, estado: null, motivo: "sem trecho" }; }
    if (estado !== null && estado !== undefined && estado !== "" && !tem(ESTADOS, estado)) {
      return { ok: false, estado: estadoDe(id), motivo: "estado desconhecido" };
    }
    garantirPlano();
    var antes = estadoDe(id), novo = tem(ESTADOS, estado) ? estado : null;
    if (novo) { _plano.estados[id] = novo; } else { delete _plano.estados[id]; }
    if (antes !== novo) { gravarPlano(); notificar("marcar", { trechoId: id, estado: novo, antes: antes }); }
    return { ok: true, estado: novo, antes: antes };
  }
  function estados() { return _plano ? copiar(_plano.estados) : {}; }

  // ---------------------------------------------------------------- duração
  /* duracaoDe("0:40" | "1 min" | "1min30" | "90 s" | "1,5 min" | 40) → segundos | null */
  function duracaoDe(v) {
    if (typeof v === "number") { return isFinite(v) && v > 0 ? v : null; }
    var s = texto(v).toLowerCase().replace(/,/g, ".").replace(/^\s+|\s+$/g, ""), m;
    if (!s) { return null; }
    m = /^(\d+):(\d{1,2})$/.exec(s);
    if (m) { return Number(m[1]) * 60 + Number(m[2]); }
    m = /^(\d+(?:\.\d+)?)\s*(?:min|m)\s*(?:(\d+)\s*(?:s|seg)?)?$/.exec(s);
    if (m) { return arred(Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0), 1); }
    m = /^(\d+(?:\.\d+)?)\s*(?:s|seg|segundos?)?$/.exec(s);
    if (m) { return Number(m[1]) > 0 ? Number(m[1]) : null; }
    return null;
  }
  /* definir({alvo_s|alvoS, tolerancia_s, uso, perfil, modelos}) → plano */
  function definir(campos) {
    campos = campos || {};
    garantirPlano();
    var alvo = campo(campos, "alvo_s", "alvoS"), tol = campo(campos, "tolerancia_s", "toleranciaS");
    if (alvo !== undefined) {
      _plano.alvo_s = alvo === null ? null : duracaoDe(alvo);
      _plano.tolerancia_s = tol !== undefined ? num(tol) : tolerancia(_plano.alvo_s);
    } else if (tol !== undefined) { _plano.tolerancia_s = num(tol); }
    if (campos.uso !== undefined) { _plano.uso = campos.uso === null ? null : texto(campos.uso); }
    if (campos.perfil !== undefined) { _plano.perfil = texto(campos.perfil); }
    if (ehObjeto(campos.modelos)) {
      var k;
      for (k in campos.modelos) { if (campos.modelos.hasOwnProperty(k)) { _plano.modelos[k] = texto(campos.modelos[k]); } }
    }
    gravarPlano();
    notificar("plano");
    return atual();
  }

  // ---------------------------------------------------------------- conversa
  function registrar(entrada) {
    var h = _plano.historico, ult = h.length ? h[h.length - 1] : null;
    // a mesma saída adotada duas vezes (reload + fim do processo) entra uma vez só
    if (ult && entrada.papel === "ia" && ult.papel === "ia" && ult.tipo === entrada.tipo &&
        ult.ref === entrada.ref && ult.rodada === entrada.rodada) { return ult; }
    h.push(entrada);
    return entrada;
  }
  function rotulosDasEscolhas(escolhas) {
    return (ehLista(escolhas) ? escolhas : []).map(function (e) {
      return ehObjeto(e) ? texto(campo(e, "label", "rotulo") || "") : texto(e);
    }).filter(function (s) { return !!s; });
  }
  /* responder(rodada, respostas[{id, escolhas[label|índice], outro?, decidaPorMim?}]) → plano.
     Substitui as respostas da mesma rodada. Pergunta com option.valor_s (duração)
     ou id «uso» com option.valor preenche plano.alvo_s/uso (o motor lê o mesmo plano). */
  function responder(rodada, respostas) {
    garantirPlano();
    var r = Number(rodada) | 0, lista = [], i, x, item, perg = perguntas(r), resumo = [];
    for (i = 0; i < (ehLista(respostas) ? respostas : []).length; i++) {
      x = respostas[i] || {};
      item = { id: texto(x.id), escolhas: copiar(ehLista(x.escolhas) ? x.escolhas : []) };
      if (x.outro !== undefined && x.outro !== null && texto(x.outro)) { item.outro = texto(x.outro); }
      if (campo(x, "decidaPorMim", "decida_por_mim")) { item.decidaPorMim = true; }
      lista.push(item);
      aplicarValorDaResposta(item, perg);
      resumo.push(item.decidaPorMim ? "decida por mim" :
        rotulosDasEscolhas(item.escolhas).concat(item.outro ? [item.outro] : []).join(", "));
    }
    _plano.respostas = _plano.respostas.filter(function (e) { return (Number(e.rodada) | 0) !== r; });
    _plano.respostas.push({ rodada: r, respostas: lista });
    _plano.respostas.sort(function (a, b) { return (Number(a.rodada) | 0) - (Number(b.rodada) | 0); });
    registrar({ papel: "eu", tipo: "resposta", rodada: r, ref: nomeSaida("perguntar", r), texto: resumo.join(" · ") });
    gravarPlano();
    notificar("resposta", { rodada: r });
    return atual();
  }
  function aplicarValorDaResposta(item, perg) {
    var qs = perg && ehLista(perg.questions) ? perg.questions : [], q = null, i, j, op, e;
    for (i = 0; i < qs.length; i++) { if (qs[i] && texto(qs[i].id) === item.id) { q = qs[i]; break; } }
    if (!q || item.decidaPorMim) { return; }
    for (j = 0; j < item.escolhas.length; j++) {
      e = item.escolhas[j];
      op = typeof e === "number" ? (q.options || [])[e] : null;
      if (!op) {
        for (i = 0; i < (q.options || []).length; i++) {
          if (q.options[i] && texto(q.options[i].label) === texto(e)) { op = q.options[i]; break; }
        }
      }
      if (!op) { continue; }
      if (num(op.valor_s) !== null && num(_plano.alvoExterno_s) === null) {
        _plano.alvo_s = num(op.valor_s); _plano.tolerancia_s = tolerancia(_plano.alvo_s);
      }
      if (item.id === "uso" && op.valor !== undefined && op.valor !== null) { _plano.uso = texto(op.valor); }
    }
  }
  /* texto(pedido, {rodar}) → plano; o campo de texto responde ou pede. Com
     {rodar:true} já dispara o próximo passo (montar com --pedido quando já há
     proposta; senão analisar/perguntar) e devolve a Promise do rodar. */
  function textoLivre(pedido, opts) {
    opts = opts || {};
    var t = texto(pedido).replace(/^\s+|\s+$/g, "");
    if (!t) { return opts.rodar ? Promise.resolve(recusa("vazio", "Escreva o que você quer mudar.")) : atual(); }
    garantirPlano();
    var passo = proximoPasso();
    registrar({ papel: "eu", tipo: "texto", rodada: passo.sub === "montar" ? passo.versao : (passo.rodada || 0), texto: t });
    gravarPlano();
    notificar("texto", { texto: t });
    if (!opts.rodar) { return atual(); }
    if (ultimaVersao() > 0) { return rodar("montar", { pedido: t }); }
    return rodar(passo.sub === "analisar" ? "analisar" : "perguntar", {});
  }
  function ultimoTexto() {
    var h = _plano ? _plano.historico : [], i;
    for (i = h.length - 1; i >= 0; i--) { if (h[i].papel === "eu" && h[i].tipo === "texto") { return texto(h[i].texto); } }
    return "";
  }

  // ---------------------------------------------------------------- saídas do motor
  function blocoNormal(b, i) {
    b = copiar(ehObjeto(b) ? b : {});
    var tid = texto(campo(b, "trecho_id", "trechoId") || ""), runs = [], j, r, a, z, ini, fim, dur, fora, cortes;
    b.trecho_id = tid; b.trechoId = tid;
    ini = num(campo(b, "in_s", "inS", "in")); fim = num(campo(b, "out_s", "outS", "out"));
    for (j = 0; j < (ehLista(b.runs) ? b.runs : []).length; j++) {
      r = b.runs[j] || {};
      a = num(campo(r, "in_s", "inS", "in")); z = num(campo(r, "out_s", "outS", "out"));
      if (a !== null && z !== null && z > a) { runs.push({ in_s: a, out_s: z }); }
    }
    if (!runs.length && ini !== null && fim !== null && fim > ini) { runs.push({ in_s: ini, out_s: fim }); }
    b.runs = runs;
    b.in_s = ini !== null ? ini : (runs.length ? runs[0].in_s : 0);
    b.out_s = fim !== null ? fim : (runs.length ? runs[runs.length - 1].out_s : 0);
    dur = num(campo(b, "dur_s", "durS"));
    b.dur_s = dur !== null ? dur : arred(runs.reduce(function (s, x) { return s + (x.out_s - x.in_s); }, 0), 3);
    b.ordem = num(b.ordem) !== null ? num(b.ordem) : i + 1;
    b.pessoa = texto(b.pessoa);
    b.pessoa_id = texto(campo(b, "pessoa_id", "pessoaId") || ""); b.pessoaId = b.pessoa_id;
    b.parte = texto(b.parte);
    b.parte_rotulo = texto(campo(b, "parte_rotulo", "parteRotulo") || "");
    b.papel = texto(b.papel).toLowerCase();
    b.sprite = texto(b.sprite); b.texto = texto(b.texto); b.src = texto(b.src);
    fora = campo(b, "palavras_fora", "palavrasFora"); cortes = campo(b, "pausas_cortadas", "pausasCortadas");
    b.palavras_fora = ehLista(fora) ? fora : null;          // null = derivar dos runs no aceite
    b.pausas_cortadas = ehLista(cortes) ? cortes : null;
    delete b.palavrasFora; delete b.pausasCortadas;
    b.mostrar_pessoa = campo(b, "mostrar_pessoa", "mostrarPessoa") === true;
    return b;
  }
  /* normalizarProposta(dado) → proposta com as duas grafias resolvidas
     (blocos em ordem; trecho_id e trechoId; runs [{in_s,out_s}]) | null */
  function normalizarProposta(dado) {
    if (!ehObjeto(dado)) { return null; }
    var p = copiar(dado), i, vistos = {}, chave, cd, originais = ehLista(dado.blocos) ? dado.blocos : [];
    p.n = num(p.n);
    p.alvo_s = num(campo(p, "alvo_s", "alvoS"));
    p.tolerancia_s = num(campo(p, "tolerancia_s", "toleranciaS"));
    p.duracao_s = num(campo(p, "duracao_s", "duracaoS"));
    p.origem_alvo = texto(campo(p, "origem_alvo", "origemAlvo") || "falas");
    p.folga_s = num(campo(p, "folga_s", "folgaS")) || 0;
    cd = campo(p, "contexto_diretor", "contextoDiretor");
    p.contexto_diretor = ehObjeto(cd) ? cd : null;
    p.fora_da_tolerancia = campo(p, "fora_da_tolerancia", "foraDaTolerancia") || null;
    p.dentro = p.dentro === undefined ? !p.fora_da_tolerancia : !!p.dentro;
    p.blocos = originais.map(function (b, k) {
      var n = blocoNormal(b, k);
      n._temMostrar = campo(b || {}, "mostrar_pessoa", "mostrarPessoa") !== undefined;
      return n;
    });
    p.blocos.sort(function (a, b) { return a.ordem - b.ordem; });
    for (i = 0; i < p.blocos.length; i++) {
      chave = p.blocos[i].pessoa_id || p.blocos[i].pessoa;
      if (!p.blocos[i]._temMostrar) { p.blocos[i].mostrar_pessoa = !vistos[chave]; }
      delete p.blocos[i]._temMostrar;
      vistos[chave] = true;
    }
    if (p.duracao_s === null) { p.duracao_s = arred(p.blocos.reduce(function (s, b) { return s + b.dur_s; }, 0), 3); }
    p.partes = ehLista(p.partes) ? p.partes : [];
    p.mudou = ehLista(p.mudou) ? p.mudou : [];
    p.sugestoes = ehLista(p.sugestoes) ? p.sugestoes : [];
    p.fecho = texto(p.fecho);
    p.custo_usd = num(campo(p, "custo_usd", "custoUsd")) || 0;
    p.texto_md = texto(campo(p, "texto_md", "textoMd") || "");
    return p;
  }
  function analise() { return _plano ? lerComBak(arquivo("analise.json")) : null; }
  function perguntas(n) {
    if (!_plano) { return null; }
    var d = lerComBak(arquivo(nomeSaida("perguntar", Number(n) | 0)));
    if (!d) { return null; }
    d.questions = ehLista(d.questions) ? d.questions : [];
    d.fim = !!d.fim;
    return d;
  }
  function proposta(n) {
    if (!_plano) { return null; }
    var k = n === undefined || n === null ? _plano.propostaAtual : n;
    if (k === null || k === undefined) { return null; }
    var p = normalizarProposta(lerComBak(arquivo(nomeSaida("montar", Number(k) | 0))));
    if (p && p.n === null) { p.n = Number(k) | 0; }
    return p;
  }
  /* número da saída pelo nome do arquivo (ref «proposta-2.json» / «perguntas-r1.json»);
     sem ref, o campo rodada. O histórico de quem grava a conversa pode usar
     rodada = volta da conversa (o plano de exemplo do motor faz isso). */
  function numeroDoHistorico(h, re) {
    var m = re.exec(texto(h.ref));
    return m ? Number(m[1]) : (Number(h.rodada) | 0);
  }
  function ultimaVersao() {
    var h = _plano ? _plano.historico : [], m = 0, i;
    for (i = 0; i < h.length; i++) {
      if (h[i].papel === "ia" && h[i].tipo === "proposta") { m = Math.max(m, numeroDoHistorico(h[i], /proposta-(\d+)\.json$/)); }
    }
    return Math.max(m, _plano && _plano.propostaAtual ? Number(_plano.propostaAtual) | 0 : 0);
  }
  function ultimaRodada() {
    var h = _plano ? _plano.historico : [], m = 0, i;
    for (i = 0; i < h.length; i++) {
      if (h[i].papel === "ia" && h[i].tipo === "perguntas") { m = Math.max(m, numeroDoHistorico(h[i], /perguntas-r(\d+)\.json$/)); }
    }
    return m;
  }
  /* propostas() → [proposta 1..n] que existem no disco (empilhadas na conversa) */
  function propostas() {
    var out = [], n = ultimaVersao(), i, p;
    for (i = 1; i <= n; i++) { p = proposta(i); if (p) { out.push(p); } }
    return out;
  }
  function respondeu(rodada) {
    var lista = _plano ? _plano.respostas : [], i;
    for (i = 0; i < lista.length; i++) { if ((Number(lista[i].rodada) | 0) === rodada) { return true; } }
    return false;
  }
  /* proximoPasso() → {sub:'analisar'} | {sub:'responder', rodada} | {sub:'perguntar', rodada} | {sub:'montar', versao} */
  function proximoPasso() {
    if (!_plano || !analise()) { return { sub: "analisar" }; }
    var r = ultimaRodada(), v = ultimaVersao(), pg = r ? perguntas(r) : null;
    if (!v && pg && !pg.fim && !respondeu(r)) { return { sub: "responder", rodada: r }; }
    if (!v && !(pg && pg.fim) && !_plano.fimPerguntas) { return { sub: "perguntar", rodada: r + 1 }; }
    return { sub: "montar", versao: v + 1 };
  }
  /* origem do alvo: plano (contexto do Diretor recebido) › proposta atual › «falas» */
  function contextoDiretor() {
    if (_plano && ehObjeto(_plano.contextoDiretor)) { return copiar(_plano.contextoDiretor); }
    var p = proposta();
    return p && p.contexto_diretor ? copiar(p.contexto_diretor) : null;
  }
  function origemAlvo() {
    if (_plano && ehObjeto(_plano.contextoDiretor)) { return "diretor"; }
    var p = proposta();
    return p && p.origem_alvo === "diretor" ? "diretor" : "falas";
  }
  /* alvoDoDiretor() → {alvo_s, musica_s, folga_s} | null — para o cabeçalho «alvo vindo
     do Diretor: 1:22 (música 1:29 − folga 0:07)»; alvo = --alvo-s recebido, senão música − folga */
  function alvoDoDiretor() {
    var cd = contextoDiretor(), musica, folga, alvo, p;
    if (!cd) { return null; }
    musica = num(cd.musica_s); folga = num(cd.folga_s) || 0;
    alvo = num(_plano && _plano.alvoExterno_s);
    if (alvo === null && musica !== null) { alvo = arred(musica - folga, 1); }
    if (alvo === null) { p = proposta(); alvo = p ? p.alvo_s : null; }
    return { alvo_s: alvo, musica_s: musica, folga_s: folga };
  }

  // ---------------------------------------------------------------- argumentos do motor
  // Pares de flag de modelo que cada subcomando aceita (argparse recusa o resto).
  var MODELOS_DO_SUB = { analisar: ["--modelo-grosso"], perguntar: ["--modelo-grosso"],
    montar: ["--modelo-grosso", "--modelo-forte", "--juiz"] };
  function flagsDeModelo(modelos) {
    var ia = IA(), m = ehObjeto(modelos) ? modelos : {}, pref = { grosso: m.grosso || "", forte: m.forte || "", juiz: m.juiz || "" };
    if (ia && ia.argsModelos) { try { return ia.argsModelos(pref); } catch (e) {} }
    var out = [];
    if (pref.grosso) { out.push("--modelo-grosso", String(pref.grosso)); }
    if (pref.forte) { out.push("--modelo-forte", String(pref.forte)); }
    if (pref.juiz) { out.push("--juiz", String(pref.juiz)); }
    return out;
  }
  /* argsDe(sub, plano, extra) → argv do narrativa_cli.py (PURO: nada de disco).
     extra = {pasta, plano (caminho do plano.json), rodada, versao, pedido, modelos,
     seed, sessao (padrão = plano.id), seco, alvoS, contextoDiretor (objeto),
     contextoDiretorArquivo (caminho; vira «@caminho» e vence o objeto)}.
     Alvo/contexto que faltarem em extra saem do plano (alvoExterno_s, contextoDiretor). */
  function argsDe(sub, plano, extra) {
    plano = plano || {}; extra = extra || {};
    var a = [texto(sub)], pasta = caminho(extra.pasta || ""), pl = caminho(campo(extra, "plano", "caminhoPlano") || "");
    var permitidos = MODELOS_DO_SUB[sub] || [], flags, i, sessao, alvo, cd, arqCd, seed;
    if (pasta) { a.push("--pasta", pasta); }
    if (sub === "listar") { return a; }
    if (pl) { a.push("--plano", pl); }
    if (sub === "estimar") { return a; }
    if (sub === "analisar") {
      if (plano.acervo) { a.push("--acervo", texto(plano.acervo)); }
      else if (campo(plano, "entradaId", "entrada_id")) { a.push("--entrada", texto(campo(plano, "entradaId", "entrada_id"))); }
    }
    if (sub === "perguntar") { a.push("--rodada", String(Number(campo(extra, "rodada", "n")) | 0 || 1)); }
    if (sub === "montar") {
      a.push("--versao", String(Number(campo(extra, "versao", "n")) | 0 || 1));
      if (texto(extra.pedido).replace(/^\s+|\s+$/g, "")) { a.push("--pedido", texto(extra.pedido).replace(/^\s+|\s+$/g, "")); }
    }
    flags = flagsDeModelo(ehObjeto(extra.modelos) ? extra.modelos : plano.modelos);
    for (i = 0; i + 1 < flags.length; i += 2) { if (tem(permitidos, flags[i])) { a.push(flags[i], flags[i + 1]); } }
    seed = num(extra.seed);
    if (sub === "montar" && seed !== null) { a.push("--seed", String(seed | 0)); }
    sessao = extra.sessao !== undefined ? texto(extra.sessao) : texto(plano.id);
    if (sessao) { a.push("--sessao", sessao); }
    if (extra.seco) { a.push("--seco"); }
    if (sub === "perguntar" || sub === "montar") {
      alvo = num(campo(extra, "alvoS", "alvo_s"));
      if (alvo === null) { alvo = num(plano.alvoExterno_s); }
      if (alvo !== null) { a.push("--alvo-s", String(arred(alvo, 1))); }
      arqCd = caminho(extra.contextoDiretorArquivo || "");
      cd = campo(extra, "contextoDiretor", "contexto_diretor");
      if (!ehObjeto(cd)) { cd = ehObjeto(plano.contextoDiretor) ? plano.contextoDiretor : null; }
      if (arqCd) { a.push("--contexto-diretor", "@" + arqCd); }
      else if (cd) { a.push("--contexto-diretor", JSON.stringify(cd)); }
    }
    return a;
  }
  /* o literal do entrypoint fica colado no BRAIN (inventário do runtime) */
  function scriptCli() {
    var cfg = VIBE.config || {};
    return cfg.BRAIN ? cfg.BRAIN + "/falas/narrativa_cli.py" : "falas/narrativa_cli.py";
  }

  // ---------------------------------------------------------------- pré-voos
  function recusa(estado, mensagem, extra) {
    var e = { ok: false, estado: estado, motivo: mensagem || "", mensagem: mensagem || "", saida: "", custo_usd: 0,
      tokens: { entrada: 0, saida: 0, raciocinio: 0 }, modelos_usados: {}, avisos: [], resumo: null, preVoo: true }, k;
    for (k in (extra || {})) { if (extra.hasOwnProperty(k)) { e[k] = extra[k]; } }
    return e;
  }
  function trechosDoEscopo() {
    var L = LF(), filtro = {};
    if (!L || !L.trechos || !_plano) { return []; }
    if (_plano.acervo) { filtro.acervo = _plano.acervo; }
    else if (_plano.entradaId) { filtro.entrada = _plano.entradaId; }
    try { return L.trechos(filtro, pastaTrabalho()) || []; } catch (e) { return []; }
  }
  function mmss(s) {
    var t = Math.max(0, Math.round(Number(s) || 0)), m = Math.floor(t / 60), r = t % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  /* preVoo(sub, extra) → {ok:true, util_s, n_trechos, alvo_s} | recusa {ok:false, estado, mensagem}
     sem trechos · todas ✕ · alvo < 5 s · alvo > 90 % do útil · material maior que o contexto */
  function preVoo(sub, extra) {
    extra = extra || {};
    if (sub === "listar" || sub === "estimar") { return { ok: true }; }
    garantirPlano();
    var lista = trechosDoEscopo(), vivos, util, alvo, cd, est;
    if (!lista.length) { return recusa("sem_trechos", MSG.sem_trechos); }
    vivos = lista.filter(function (t) { return estadoDe(t.id) !== "fora"; });
    if (!vivos.length) { return recusa("sem_trechos", MSG.todas_fora); }
    util = arred(vivos.reduce(function (s, t) { return s + (num(t.duracaoAposCortes) || 0); }, 0), 1);
    alvo = null;
    if (sub === "perguntar" || sub === "montar") {
      alvo = num(campo(extra, "alvoS", "alvo_s"));
      if (alvo === null) { alvo = num(_plano.alvoExterno_s); }
      cd = campo(extra, "contextoDiretor", "contexto_diretor");
      if (!ehObjeto(cd)) { cd = _plano.contextoDiretor; }
      if (alvo === null && ehObjeto(cd) && num(cd.musica_s) !== null) { alvo = arred(num(cd.musica_s) - (num(cd.folga_s) || 0), 1); }
      if (alvo === null) { alvo = num(_plano.alvo_s); }
      if (alvo !== null && alvo < ALVO_MIN_S) { return recusa("alvo_curto", MSG.alvo_curto, { alvo_s: alvo, util_s: util }); }
      if (alvo !== null && alvo > UTIL_MAX * util) {
        return recusa("alvo_longo", "Com estas falas dá para montar até " + mmss(UTIL_MAX * util) +
          " (90 % dos " + mmss(util) + " de fala útil). Diminua o alvo ou traga mais falas.", { alvo_s: alvo, util_s: util });
      }
    }
    if (sub === "analisar" || sub === "montar") {
      est = estimativa();
      if (est && est.excedeContexto) {
        return recusa("contexto_excedido", "O material é grande demais para o modelo escolhido. Troque o modelo em «modelos» ou use menos falas.");
      }
    }
    return { ok: true, util_s: util, n_trechos: vivos.length, alvo_s: alvo };
  }
  /* estimativa() → VIBE.falasIA.estimar(...) + {texto:'~US$ 0,02–0,04', caracteres} | null */
  function estimativa() {
    var ia = IA(), a, chars = 0, modelos, est;
    if (!ia || !ia.estimar) { return null; }
    a = _plano ? analise() : null;
    if (a && typeof a.digesto === "string") { chars = a.digesto.length; }
    if (!chars) {
      chars = trechosDoEscopo().reduce(function (s, t) { return s + texto(t.textoEfetivo || t.texto).length + 24; }, 0);
    }
    modelos = _plano && ehObjeto(_plano.modelos) && _plano.modelos.grosso ? _plano.modelos : modelosDaPreferencia();
    try { est = ia.estimar({ modelos: modelos, material: { caracteres: chars } }, ia.catalogo ? ia.catalogo() : null); }
    catch (e) { return null; }
    if (!est) { return null; }
    est.caracteres = chars;
    try { est.texto = ia.formatarFaixa ? ia.formatarFaixa(est.min_usd, est.max_usd) : ""; } catch (e2) { est.texto = ""; }
    return est;
  }

  // ---------------------------------------------------------------- rodar o motor
  var ROTULO_SUB = { analisar: "Narrativa · lendo as falas", perguntar: "Narrativa · perguntas",
    montar: "Narrativa · montando a proposta", estimar: "Narrativa · estimando o custo", listar: "Narrativa · lista" };
  function copiaRasa(o) { var c = {}, k; for (k in (o || {})) { if (o.hasOwnProperty(k)) { c[k] = o[k]; } } return c; }
  /* efeito da saída no plano (vivo e adoção pós-reload usam o mesmo) */
  function aplicarSaida(sub, n, dado, nome) {
    var k;
    if (sub === "analisar") { registrar({ papel: "ia", tipo: "leu", rodada: 0, ref: nome || "analise.json" }); }
    if (sub === "perguntar") {
      k = num(dado && dado.rodada) || n;
      registrar({ papel: "ia", tipo: "perguntas", rodada: k, ref: nome || nomeSaida("perguntar", k) });
      _plano.fimPerguntas = !!(dado && dado.fim);
    }
    if (sub === "montar") {
      k = num(dado && dado.n) || n;
      registrar({ papel: "ia", tipo: "proposta", rodada: k, ref: nome || nomeSaida("montar", k) });
      _plano.propostaAtual = k;
    }
  }
  function nomeDoArquivo(p) { var s = caminho(p).split("/"); return s[s.length - 1] || ""; }
  /* a fila do rodapé (VIBE.livreNaFila, tipo «narrativa») quando aceita; senão inline */
  function viaFila(dados, executar) {
    var lnf = VIBE.livreNaFila, chamou = false;
    if (typeof lnf !== "function" || !VIBE.fila) { return Promise.resolve().then(function () { return executar(null); }); }
    return new Promise(function (resolver) {
      var p;
      try {
        p = lnf(dados, function (t) {
          chamou = true;
          return executar(t).then(function (env) {
            if (env && !env.ok) { var er = new Error(env.mensagem || env.motivo || "falhou"); er.envelope = env; throw er; }
            return env;
          });
        });
      } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).then(resolver, function (e) {
        if (e && e.envelope) { resolver(e.envelope); return; }
        if (e === ponte().CANCELADO) { resolver(recusa("cancelado", "Cancelado. Nada foi mudado.", { preVoo: false })); return; }
        if (!chamou) { resolver(Promise.resolve().then(function () { return executar(null); })); return; }
        resolver(recusa("falhou", String((e && e.message) || e || "falhou"), { preVoo: false }));
      });
    });
  }
  /* rodar(sub, extra) → Promise<envelope do rodarCli + {dado, arquivo, plano}>, nunca rejeita.
     extra: {rodada, versao, pedido, seed, seco, alvoS, contextoDiretor, modelos, respiros,
     aoProgresso(k, n, etapa), mock, silencioso, sessao}. Pré-voo recusado ou outro
     rodar em curso → envelope {ok:false, preVoo:true} sem chamar o Python. */
  function rodar(sub, extra) {
    extra = copiaRasa(extra);
    if (!tem(SUBS, sub)) { return Promise.resolve(recusa("falhou", "subcomando desconhecido: " + texto(sub))); }
    var ia = IA();
    if (!ia || !ia.rodarCli) { return Promise.resolve(recusa("sem_ia", MSG.sem_ia)); }
    garantirPlano();
    if (_emCurso) { return Promise.resolve(recusa("ocupado", MSG.ocupado)); }
    var pv = preVoo(sub, extra);
    if (!pv.ok) { notificar("recusado", { sub: sub, envelope: pv }); return Promise.resolve(pv); }
    var n = null, modelos, cd, alvo, arqCd = "", esperado, anterior, args, meu = _plano, prog, promessa;
    if (sub === "perguntar") { n = (Number(extra.rodada) | 0) || ultimaRodada() + 1; }
    if (sub === "montar") {
      n = (Number(extra.versao) | 0) || ultimaVersao() + 1;
      while (!extra.versao && existe(arquivo(nomeSaida("montar", n)))) { n++; }
    }
    modelos = ehObjeto(extra.modelos) ? extra.modelos : modelosDaPreferencia();
    _plano.modelos = { grosso: texto(modelos.grosso), forte: texto(modelos.forte), juiz: texto(modelos.juiz) };
    cd = campo(extra, "contextoDiretor", "contexto_diretor");
    if (ehObjeto(cd)) { _plano.contextoDiretor = copiar(cd); }
    alvo = num(campo(extra, "alvoS", "alvo_s"));
    if (alvo !== null && !extra.respiros) { _plano.alvoExterno_s = alvo; }
    if (ehObjeto(_plano.contextoDiretor) && (sub === "perguntar" || sub === "montar")) {
      arqCd = arquivo("contexto-diretor.json");
      if (!gravarJson(arqCd, _plano.contextoDiretor)) { arqCd = ""; }
    }
    esperado = nomeSaida(sub, n);
    anterior = copiar(_plano.trabalho || null);
    // só analisar/perguntar/montar viram «trabalho» (adotável depois de um reload);
    // estimar/listar são consultas: estimar só precisa do plano no disco
    if (esperado) {
      _plano.trabalho = { sub: sub, estado: "rodando", iniciadoEm: agoraIso(), rodada: sub === "perguntar" ? n : null,
        versao: sub === "montar" ? n : null, esperado: esperado, mtimeAntes: mtime(arquivo(esperado)),
        respiros: !!extra.respiros };
    }
    if (sub !== "listar") { gravarPlano(); }
    // um pedido de cancelamento que sobrou de um trabalho anterior não pode parar este
    if (esperado) { apagar(arquivo("cancelar")); }
    args = argsDe(sub, _plano, { pasta: pastaTrabalho(), plano: caminhoPlano(), rodada: n, versao: n,
      pedido: extra.pedido, modelos: _plano.modelos, seed: extra.seed, sessao: extra.sessao, seco: extra.seco,
      alvoS: alvo, contextoDiretorArquivo: arqCd });
    notificar("rodando", { sub: sub, n: n, args: args.slice() });
    prog = function (k, total, etapa) {
      if (meu.trabalho) { meu.trabalho.progresso = { k: Number(k) || 0, n: Number(total) || 0, etapa: texto(etapa) }; }
      if (typeof extra.aoProgresso === "function") { try { extra.aoProgresso(k, total, etapa); } catch (e) {} }
      notificar("progresso", { sub: sub, k: Number(k) || 0, n: Number(total) || 0, etapa: texto(etapa) });
    };
    promessa = viaFila({ id: "narrativa-" + meu.id + "-" + sub + (n ? "-" + n : ""), prog: prog, tipo: "narrativa",
      rotulo: ROTULO_SUB[sub] || "Narrativa", etapa: sub }, function (t) {
      return ia.rodarCli(scriptCli(), args, t && t.prog ? t.prog : prog, { mock: extra.mock, silencioso: extra.silencioso });
    }).then(function (env) { return concluir(meu, sub, n, env, anterior); }, function (e) {
      return concluir(meu, sub, n, recusa("falhou", String((e && e.message) || e || "falhou"), { preVoo: false }), anterior);
    });
    _emCurso = { sub: sub, n: n, promessa: promessa, plano: meu };
    return promessa;
  }
  function concluir(meu, sub, n, env, anterior) {
    _emCurso = null;
    var salvo = _plano, arq, dado = null, saida, nome, res;
    env = copiaRasa(env || recusa("falhou", "sem resposta do motor", { preVoo: false }));
    _plano = meu;                          // o plano DESTE trabalho, mesmo que outro tenha sido aberto
    if (env.estado === "ocupado") {
      _plano.trabalho = anterior;
      if (_plano.trabalho === null) { delete _plano.trabalho; }
      gravarPlano();
      res = env;
    } else {
      nome = nomeSaida(sub, n);
      arq = env.saida ? caminho(env.saida) : (nome ? arquivo(nome) : "");
      if (env.ok && arq) { dado = lerJson(arq); }
      if (env.ok && nome && !dado) {
        env.ok = false; env.estado = "falhou"; env.mensagem = MSG.sem_arquivo; env.motivo = MSG.sem_arquivo;
      }
      if (env.ok && dado) { aplicarSaida(sub, n, dado, nomeDoArquivo(arq)); }
      // a CLI apaga o arquivo «cancelar» ao obedecer; se o processo morreu antes, apaga aqui
      if (nome) { apagar(arquivo("cancelar")); }
      if (nome) {
        _plano.trabalho = { sub: sub, estado: env.estado, terminadoEm: agoraIso(),
          rodada: sub === "perguntar" ? n : null, versao: sub === "montar" ? n : null,
          motivo: env.ok ? "" : texto(env.mensagem || env.motivo), custo_usd: num(env.custo_usd) || 0 };
        gravarPlano();
      }
      saida = sub === "montar" && dado ? normalizarProposta(dado) : dado;
      env.dado = saida; env.arquivo = arq || "";
      res = env;
    }
    res.plano = atual();
    notificar(env.estado === "ocupado" ? "recusado" : (env.ok ? "pronto" : "falhou"), { sub: sub, n: n, envelope: copiaRasa(res) });
    if (salvo !== meu) { _plano = salvo; }
    return res;
  }
  /* adotar() — plano com trabalho «rodando» sem processo neste painel (reload):
     a saída esperada existe e é nova → aplica como se tivesse terminado agora;
     senão marca «interrompido» com mensagem leiga. → {adotado, interrompido?, sub, arquivo?} */
  function adotar() {
    if (!_plano || !_plano.trabalho || _plano.trabalho.estado !== "rodando") { return { adotado: false }; }
    var ia = IA(), t = _plano.trabalho, n = t.sub === "perguntar" ? t.rodada : t.versao, p, m, dado;
    if (_emCurso || (ia && ia.rodando && ia.rodando())) { return { adotado: false, rodando: true, sub: t.sub }; }
    p = t.esperado ? arquivo(t.esperado) : "";
    m = p ? mtime(p) : null;
    if (p && m !== null && (t.mtimeAntes === null || t.mtimeAntes === undefined || m !== t.mtimeAntes)) {
      dado = lerJson(p);
      if (dado) {
        aplicarSaida(t.sub, n, dado, t.esperado);
        _plano.trabalho = { sub: t.sub, estado: "pronto", terminadoEm: agoraIso(), rodada: t.rodada, versao: t.versao, adotado: true };
        gravarPlano();
        notificar("adotado", { sub: t.sub, n: n });
        return { adotado: true, sub: t.sub, arquivo: p };
      }
    }
    _plano.trabalho = { sub: t.sub, estado: "interrompido", terminadoEm: agoraIso(), rodada: t.rodada, versao: t.versao,
      motivo: MSG.interrompido };
    gravarPlano();
    notificar("interrompido", { sub: t.sub, n: n });
    return { adotado: false, interrompido: true, sub: t.sub };
  }
  /* regerarComRespiros(extra) = rodar('montar', {alvoS: alvo × 0,92, contextoDiretor}).
     alvo = o do Diretor (--alvo-s recebido, senão música − folga), senão o do plano,
     senão o da proposta atual — nunca o já encolhido (não acumula 0,92 × 0,92). */
  function regerarComRespiros(extra) {
    garantirPlano();
    var d = alvoDoDiretor(), p = proposta(), base = d && d.alvo_s !== null ? d.alvo_s : null, e = copiaRasa(extra);
    if (base === null) { base = num(_plano.alvoExterno_s); }
    if (base === null) { base = num(_plano.alvo_s); }
    if (base === null && p) { base = p.alvo_s; }
    if (base === null) { return Promise.resolve(recusa("sem_alvo", "Ainda não sei a duração desta narrativa.")); }
    e.alvoS = arred(base * RESPIROS, 1);
    e.contextoDiretor = contextoDiretor();
    e.respiros = true;
    return rodar("montar", e);
  }
  function trabalho() { return _plano && _plano.trabalho ? copiar(_plano.trabalho) : null; }
  function rodando() { return !!_emCurso; }
  /* cancelar() -> {ok, estado:'cancelando'} | {ok:false, estado:'nada_rodando'|'falhou', mensagem}.
     Contrato do narrativa_cli.py: o painel cria o arquivo VAZIO <pasta da narrativa>/cancelar;
     a CLI confere entre as etapas, apaga o arquivo e devolve estado 'cancelado' sem gravar a
     saída. Marca plano.trabalho.cancelando e notifica 'cancelando' {sub, n}; o fim chega
     pelo envelope do rodar (estado 'cancelado', tratado como falha leiga). */
  function cancelar() {
    var em = _emCurso, f = fs(), salvo = _plano, p;
    if (!em) { return { ok: false, estado: "nada_rodando", mensagem: MSG.nada_rodando }; }
    _plano = em.plano || _plano;
    p = arquivo("cancelar");
    try {
      if (!f || !p) { throw new Error("sem fs"); }
      garantirPasta(dirname(p));
      f.writeFileSync(p, "", "utf8");
    } catch (e) {
      _plano = salvo;
      return { ok: false, estado: "falhou", mensagem: MSG.sem_cancelar };
    }
    if (_plano.trabalho) { _plano.trabalho.cancelando = true; gravarPlano(); }
    notificar("cancelando", { sub: em.sub, n: em.n });
    if (salvo !== _plano) { _plano = salvo; }
    return { ok: true, estado: "cancelando" };
  }

  // ---------------------------------------------------------------- aceitar
  var TOL_RUN_S = 0.02;
  function dentroDosRuns(w, runs) {
    var s = num(w && w.start), e = num(w && w.end), meio, i;
    if (s === null) { return false; }
    meio = e !== null && e >= s ? (s + e) / 2 : s;
    for (i = 0; i < runs.length; i++) {
      if (meio >= runs[i].in_s - TOL_RUN_S && meio <= runs[i].out_s + TOL_RUN_S) { return true; }
    }
    return false;
  }
  /* sub-intervalo = riscos: toda palavra fora dos runs do bloco (mais as que o
     editor já riscou) vira palavrasFora, no formato do livro {i, word, start} */
  function foraDosRuns(trecho, runs) {
    var palavras = ehLista(trecho && trecho.palavras) ? trecho.palavras : [], out = [], i, w;
    if (!palavras.length) { return copiar((trecho && trecho.decisao && trecho.decisao.palavrasFora) || []); }
    for (i = 0; i < palavras.length; i++) {
      w = palavras[i] || {};
      if (w.fora || !dentroDosRuns(w, runs)) {
        out.push({ i: i, word: texto(w.word).replace(/^\s+|\s+$/g, ""), start: num(w.start) || 0 });
      }
    }
    return out;
  }
  /* itensAceite(proposta, trechosPorId, {modo:'substituir'|'somar', escolhidos:[{id, ordem}]})
     PURO → {itens:[{id, patch:{escolhido, ordem, palavrasFora, pausasCortadas?}, ref}], faltando[], repetidos[]}.
     substituir (padrão): quem estava escolhido e não está na proposta sai (escolhido:false);
     somar: a proposta entra depois dos escolhidos que já existiam. */
  function itensAceite(prop, porId, opts) {
    opts = opts || {}; porId = porId || {};
    var p = normalizarProposta(prop), modo = opts.modo === "somar" ? "somar" : "substituir";
    var atuais = ehLista(opts.escolhidos) ? opts.escolhidos : [], usados = {}, itens = [], faltando = [], repetidos = [];
    var base = 0, i, b, t, patch;
    if (!p) { return { itens: [], faltando: [], repetidos: [] }; }
    for (i = 0; i < p.blocos.length; i++) { usados[p.blocos[i].trechoId] = usados[p.blocos[i].trechoId] || false; }
    if (modo === "somar") {
      for (i = 0; i < atuais.length; i++) {
        if (usados[texto(atuais[i].id)] === undefined && num(atuais[i].ordem) !== null) { base = Math.max(base, num(atuais[i].ordem) + 1); }
        else if (usados[texto(atuais[i].id)] === undefined) { base = Math.max(base, i + 1); }
      }
    }
    for (i = 0; i < p.blocos.length; i++) {
      b = p.blocos[i]; t = porId[b.trechoId];
      if (!b.trechoId || !t) { faltando.push(b.trechoId); continue; }
      if (usados[b.trechoId]) { repetidos.push(b.trechoId); continue; }
      usados[b.trechoId] = true;
      patch = { escolhido: true, ordem: base + itens.length,
        palavrasFora: b.palavras_fora ? copiar(b.palavras_fora) : foraDosRuns(t, b.runs) };
      if (b.pausas_cortadas) { patch.pausasCortadas = copiar(b.pausas_cortadas); }
      itens.push({ id: b.trechoId, patch: patch, ref: { "in": num(t["in"]) || 0, out: num(t.out) || 0, texto: texto(t.texto) } });
    }
    if (modo === "substituir") {
      for (i = 0; i < atuais.length; i++) {
        if (usados[texto(atuais[i].id)] === undefined) { itens.push({ id: texto(atuais[i].id), patch: { escolhido: false } }); }
      }
    }
    return { itens: itens, faltando: faltando, repetidos: repetidos };
  }
  function retrato(d) {
    if (!ehObjeto(d)) { return { existia: false }; }
    return { existia: true, escolhido: !!d.escolhido, ordem: d.ordem === undefined || d.ordem === null ? null : d.ordem,
      palavrasFora: copiar(ehLista(d.palavrasFora) ? d.palavrasFora : []),
      pausasCortadas: copiar(ehLista(d.pausasCortadas) ? d.pausasCortadas : []) };
  }
  function brutoDaProposta(prop, n) {
    if (ehObjeto(prop)) { return copiar(prop); }
    var k = n === undefined || n === null ? (_plano ? _plano.propostaAtual : null) : n;
    return k === null || k === undefined ? null : lerComBak(arquivo(nomeSaida("montar", Number(k) | 0)));
  }
  /* aceitar(proposta?, {enviar, modo}) → Promise<{ok, estado, n, itens, repetidos, aprovada, aprovadaEm, enviado?}>.
     UMA decidirLote (escolhido + ordem + palavrasFora [+ pausasCortadas do bloco]);
     grava aprovada.json (proposta inteira + aprovadaEm + origem_alvo + narrativa) e
     plano.aprovadaEm/propostaAtual; guarda o retrato para desfazerAceite().
     enviar:true → flush do livro e VIBE.takesFalas.enviar() (sequência nova). */
  function aceitar(prop, opts) {
    opts = opts || {};
    garantirPlano();
    var bruto = brutoDaProposta(prop), p = normalizarProposta(bruto), L = LF(), pasta = pastaTrabalho();
    var lista, porId = {}, livro, decs, escolhidos, r, snap, em, aprov, anterior, res, i;
    if (!p || !p.blocos.length) { return Promise.resolve(recusa("sem_proposta", MSG.sem_proposta, { preVoo: false })); }
    if (!L || !L.decidirLote || !L.trechos) { return Promise.resolve(recusa("sem_livro", MSG.sem_livro, { preVoo: false })); }
    try { lista = L.trechos(null, pasta) || []; } catch (e) { lista = []; }
    for (i = 0; i < lista.length; i++) { porId[lista[i].id] = lista[i]; }
    escolhidos = lista.filter(function (t) { return t.escolhido; }).map(function (t) { return { id: t.id, ordem: t.ordem }; });
    r = itensAceite(p, porId, { modo: opts.modo, escolhidos: escolhidos });
    if (r.faltando.length) { return Promise.resolve(recusa("trecho_sumiu", MSG.trecho_sumiu, { preVoo: false, faltando: r.faltando })); }
    try { livro = L.ler ? L.ler(pasta) : null; } catch (e2) { livro = null; }
    decs = livro && livro.decisoes && livro.decisoes.trechos ? livro.decisoes.trechos : {};
    snap = r.itens.map(function (it) { return { id: it.id, antes: retrato(decs[it.id]) }; });
    anterior = lerJson(arquivo("aprovada.json"));
    L.decidirLote(r.itens, pasta);
    em = agoraIso();
    aprov = bruto;
    aprov.aprovadaEm = em;
    aprov.origem_alvo = p.origem_alvo === "diretor" ? "diretor" : origemAlvo();
    aprov.narrativa = _plano.id;
    gravarJson(arquivo("aprovada.json"), aprov);
    _plano.aprovadaEm = em;
    if (p.n !== null) { _plano.propostaAtual = p.n; }
    _plano.desfazer = { em: em, n: p.n, modo: opts.modo === "somar" ? "somar" : "substituir", itens: snap,
      aprovadaAnterior: anterior || null };
    gravarPlano();
    notificar("aceite", { n: p.n, itens: r.itens.length });
    res = { ok: true, estado: "pronto", n: p.n, itens: r.itens.length, repetidos: r.repetidos,
      aprovada: arquivo("aprovada.json"), aprovadaEm: em };
    if (!opts.enviar) { return Promise.resolve(res); }
    try { if (L._flush) { L._flush(); } } catch (e3) {}
    var tf = VIBE.takesFalas, envio = null;
    try { envio = tf && tf.enviar ? tf.enviar() : null; } catch (e4) { envio = null; }
    if (envio === null || envio === undefined) {
      res.enviado = false; res.avisoEnvio = "Aprovei; para mandar à sequência, abra a aba FALAS e use «enviar».";
      return Promise.resolve(res);
    }
    return Promise.resolve(envio).then(function (x) {
      res.enviado = true; res.envio = x; notificar("enviado", { n: p.n }); return res;
    }, function (e5) {
      res.enviado = false; res.erroEnvio = String((e5 && e5.message) || e5 || "falhou"); return res;
    });
  }
  /* desfazerAceite() → {ok, estado, n}: UMA decidirLote com o retrato de antes do
     aceite e apaga aprovada.json (ou devolve a aprovação anterior, se havia). */
  function desfazerAceite() {
    if (!_plano || !ehObjeto(_plano.desfazer)) { return recusa("sem_desfazer", MSG.sem_desfazer, { preVoo: false }); }
    var L = LF(), d = _plano.desfazer, itens, arq = arquivo("aprovada.json");
    if (!L || !L.decidirLote) { return recusa("sem_livro", MSG.sem_livro, { preVoo: false }); }
    itens = (d.itens || []).map(function (x) {
      var a = x.antes || {};
      return { id: x.id, patch: a.existia ?
        { escolhido: !!a.escolhido, ordem: a.ordem, palavrasFora: a.palavrasFora || [], pausasCortadas: a.pausasCortadas || [] } :
        { escolhido: false, palavrasFora: [], pausasCortadas: [] } };
    });
    L.decidirLote(itens, pastaTrabalho());
    if (ehObjeto(d.aprovadaAnterior)) { gravarJson(arq, d.aprovadaAnterior); _plano.aprovadaEm = d.aprovadaAnterior.aprovadaEm || null; }
    else { apagar(arq); apagar(arq + ".bak"); delete _plano.aprovadaEm; }
    delete _plano.desfazer;
    gravarPlano();
    notificar("desfeito", { n: d.n });
    return { ok: true, estado: "pronto", n: itens.length };
  }
  function aprovada() { return _plano ? lerJson(arquivo("aprovada.json")) : null; }
  function podeDesfazer() { return !!(_plano && ehObjeto(_plano.desfazer)); }

  // ---------------------------------------------------------------- texto e custo
  /* textoRoteiro(proposta?) → texto puro (espelho de brain/falas/roteiro_md.py::texto_puro):
     RÓTULO DA PARTE em maiúsculas + uma fala por linha; linha vazia entre partes */
  function textoRoteiro(prop) {
    var p = normalizarProposta(prop === undefined ? brutoDaProposta(null) : prop), grupos = [], ids = [], extra = {}, ordemExtra = [];
    var linhas = [], i, j, b, pid, rot;
    if (!p) { return ""; }
    for (i = 0; i < p.partes.length; i++) {
      if (!ehObjeto(p.partes[i])) { continue; }
      ids.push(texto(p.partes[i].id));
      grupos.push([texto(p.partes[i].rotulo || p.partes[i].papel || p.partes[i].id), []]);
    }
    for (i = 0; i < p.blocos.length; i++) {
      b = p.blocos[i]; pid = b.parte; j = ids.indexOf(pid);
      if (j >= 0) { grupos[j][1].push(b); continue; }
      rot = b.parte_rotulo || b.papel || "";
      if (!extra.hasOwnProperty(rot)) { extra[rot] = []; ordemExtra.push(rot); }
      extra[rot].push(b);
    }
    grupos = grupos.filter(function (g) { return g[1].length > 0; });
    for (i = 0; i < ordemExtra.length; i++) { grupos.push([ordemExtra[i], extra[ordemExtra[i]]]); }
    for (i = 0; i < grupos.length; i++) {
      if (linhas.length) { linhas.push(""); }
      if (grupos[i][0]) { linhas.push(grupos[i][0].toUpperCase()); }
      for (j = 0; j < grupos[i][1].length; j++) { linhas.push(texto(grupos[i][1][j].texto).replace(/^\s+|\s+$/g, "")); }
    }
    return linhas.join("\n");
  }
  /* custoReal({narrativa?, caminho?}) → {usd, chamadas, porEtapa{etapa: usd}, porFerramenta{}, texto}
     = soma das linhas de <PROJECT>/custos.jsonl com detalhe.narrativa = id (unidade usd) */
  function custoReal(opts) {
    opts = opts || {};
    var id = texto(opts.narrativa || (_plano && _plano.id)), cfg = VIBE.config || {}, ia = IA();
    var arq = opts.caminho || (cfg.PROJECT ? join(cfg.PROJECT, "custos.jsonl") : "");
    var out = { usd: 0, chamadas: 0, porEtapa: {}, porFerramenta: {}, texto: "" }, t, linhas, i, r, v, et, fe;
    t = id && arq ? lerTexto(arq) : null;
    linhas = t ? t.split(/\r?\n/) : [];
    for (i = 0; i < linhas.length; i++) {
      if (!linhas[i]) { continue; }
      try { r = JSON.parse(linhas[i]); } catch (e) { continue; }
      if (!ehObjeto(r) || !ehObjeto(r.detalhe) || texto(r.detalhe.narrativa) !== id) { continue; }
      if (r.unidade && r.unidade !== "usd") { continue; }
      v = num(r.valor);
      if (v === null) { continue; }
      et = texto(r.detalhe.etapa || "?"); fe = texto(r.ferramenta || "?");
      out.usd += v; out.chamadas++;
      out.porEtapa[et] = (out.porEtapa[et] || 0) + v;
      out.porFerramenta[fe] = (out.porFerramenta[fe] || 0) + v;
    }
    out.usd = arred(out.usd, 6);
    try { out.texto = ia && ia.formatarPreco ? ia.formatarPreco(out.usd) : ""; } catch (e2) { out.texto = ""; }
    return out;
  }

  // ---------------------------------------------------------------- API
  VIBE.falasNarrativa = {
    SCHEMA: SCHEMA, ESTADOS: ESTADOS.slice(), RESPIROS: RESPIROS, ALVO_MIN_S: ALVO_MIN_S, UTIL_MAX: UTIL_MAX,
    SUBS: SUBS.slice(), FERRAMENTAS_CUSTO: FERRAMENTAS_CUSTO.slice(), MENSAGENS: copiar(MSG),
    // plano
    abrir: abrir, atual: atual, fechar: fechar, listar: listar, definir: definir,
    pasta: pastaAtual, arquivo: arquivo, caminhoPlano: caminhoPlano,
    // ★ / ✕
    marcar: marcar, estadoDe: estadoDe, estados: estados,
    // conversa
    responder: responder, texto: textoLivre, ultimoTexto: ultimoTexto, proximoPasso: proximoPasso,
    // saídas do motor
    analise: analise, perguntas: perguntas, proposta: proposta, propostas: propostas,
    propostaAtual: function () { return proposta(); }, ultimaVersao: ultimaVersao, ultimaRodada: ultimaRodada,
    origemAlvo: origemAlvo, contextoDiretor: contextoDiretor, alvoDoDiretor: alvoDoDiretor,
    // motor
    argsDe: argsDe, preVoo: preVoo, estimativa: estimativa, rodar: rodar, adotar: adotar,
    regerarComRespiros: regerarComRespiros, trabalho: trabalho, rodando: rodando, cancelar: cancelar,
    // aceite
    itensAceite: itensAceite, aceitar: aceitar, desfazerAceite: desfazerAceite, aprovada: aprovada,
    podeDesfazer: podeDesfazer,
    // texto / custo / eventos
    textoRoteiro: textoRoteiro, custoReal: custoReal, assinar: assinar,
    // puros e testáveis
    campo: campo, normalizarProposta: normalizarProposta, duracaoDe: duracaoDe, tolerancia: tolerancia,
    fnv: fnv, _script: scriptCli,
    _relogio: function (fn) { _relogio = fn === undefined ? null : fn; },
    _reiniciar: function () { _plano = null; _novo = false; _emCurso = null; _pastaTrabalho = ""; _assinantes = []; _relogio = null; }
  };
})();
