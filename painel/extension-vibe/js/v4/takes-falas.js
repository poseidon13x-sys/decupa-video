/* DECUPA.VIDEO v4 — takes-falas.js
   A terceira sub-aba da aba Takes: FALAS (spec FALAS 2026-08-26 §4.3–§4.6;
   fala 2.0 F2, 25/09: lista reorganizada pelo mockup v3 aprovado —
   docs/superpowers/specs/mockups-2026-09-25/falas-2.html, «lista» e «card»).

   Fonte única da fala: a aba SÓ LÊ o livro de falas (livro-falas.js) — tudo
   que entra no plugin (etapa fala da Fila, «Decupar fala» da Livre, acervos
   trazidos) aparece aqui pela descoberta (sincronizar) ou pela publicação.

   Uma tela (mockup v3): em cima, o ponto de montagem da CONVERSA
   (div.tkf2-conversa → VIBE.falasNarrativaUI.montar(host, api), quando o
   módulo existe; sem ele, nada aparece e nada quebra); embaixo, a LISTA:
   «Falas · N trechos» + ordem (mais fortes | por pessoa | por clipe |
   cronológica | Melhores (IA) · ~US$), busca (palavra, pessoa, tema), chips
   de pessoa com miniatura e «+N», os cards e a dobra «+ N falas fortes · N em
   dúvida · N descartadas · mostrar». Rodapé «Escolhidos» + enviar como antes.

   Card: miniatura do take (button; clique → takesAbrirNoSource no trecho
   exato, via VIBE.ponte.evalJsx; sem ponte, só toca a fala), pessoa ·
   «C0101 · 0:03 · 4,5 s» · nota (forte ≥ 85) · tags «no roteiro · n» /
   «escolhida» / «recuperada», o texto LIMPO com os vícios riscados discretos
   (.tkf2-v, title do tipo), a família de retakes («dita 2 vezes · esta é a
   melhor · ver a outra» → versões inline com «usar esta» = uma decidirLote),
   ações ★ obrigatória / ✕ fora (VIBE.falasNarrativa.marcar/estadoDe; sem o
   módulo, escondidas), ▸ ouvir e ⋯ (o ajuste fino de sempre: editor por
   palavra, Escolher, respiros, vícios, favorita, folga, renomear pessoa).

   «mais fortes» = as notas de falas/melhores.json (ia › heurística, a mesma
   regra da projeção). Se o arquivo falta ou a impressão não bate com a dos
   textos efetivos do escopo, a aba dispara UMA vez por abertura o
   ranquear_falas_cli.py (heurística local, grátis) via VIBE.falasIA.rodarCli —
   a heurística NÃO é reimplementada aqui (paridade com o Python).

   O que NÃO mora aqui: transcrição (motores), papel da fala (Diretor), a
   conversa/propostas (falas-narrativa*.js). Toda decisão passa por
   VIBE.livroFalas.decidir/decidirLote — a aba repinta pela assinatura do
   livro (e pela do falasNarrativa, quando existe). Nenhum innerHTML com
   dado: texto de trecho entra por textContent. Registra-se em
   takes-resumo.js (registrarSubAba) — nenhuma linha nova em takes.js.
   CSS: v4.css, .tkf (antigo) e .tkf2-* (mockup v3). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PILHAS = [
    { id: "ouro", rotulo: "◇ ouro" }, { id: "variacao", rotulo: "◆ variação" },
    { id: "duvida", rotulo: "? dúvida" }, { id: "lixo", rotulo: "✕ descartados" }
  ];
  var ORDENS = [
    { id: "fortes", rotulo: "mais fortes" }, { id: "pessoa", rotulo: "por pessoa" },
    { id: "clipe", rotulo: "por clipe" }, { id: "cronologica", rotulo: "cronológica" }
  ];
  var ORDEM_IA = "ia";            // item do menu que pede as notas da IA (não é uma ordem)
  var FRASE_SEM_PORTA = "crie a sequência de trabalho pela música ou pelo Diretor IA";
  var FRASE_VAZIO = "Nenhuma fala ainda. Decupe pela Fila (marque «fala» na Decupagem) ou " +
    "selecione clipes na timeline e use Decupar fala na Livre.";
  var FOLGA_MAX = 2.0;
  var NOTA_FORTE = 85;            // mockup: nota ≥ 85 acende em teal
  var LIMITE_FORTES = 5;          // mockup: 5 cards antes da dobra (ordem «mais fortes», sem filtro)
  var CHIPS_PESSOA = 5;           // mockup: 5 pessoas + «+N»
  var CORES = 8;                  // placeholder da miniatura: uma cor por pessoa (tkf2-cor-0..7)

  var _abrir = null;    // opts de abrirEm, consumidos pela próxima montagem
  var _vivo = null;     // a montagem que está na tela

  function L() { return VIBE.livroFalas; }
  function E() { return VIBE.falaEditor; }
  function F() { return VIBE.falaCompleta; }
  /* módulos da fala 2.0 que podem ainda não estar carregados: tudo por guarda */
  function N() { var n = VIBE.falasNarrativa; return n && typeof n.estadoDe === "function" && typeof n.marcar === "function" ? n : null; }
  function IA() { var a = VIBE.falasIA; return a && typeof a.rodarCli === "function" ? a : null; }
  function texto(v) { return String(v == null ? "" : v); }
  function numero(v, padrao) { var n = Number(v); return isFinite(n) ? n : (padrao || 0); }
  function caminho(v) { return texto(v).replace(/\\/g, "/"); }
  function copiar(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = texto(conteudo); }
    return e;
  }
  function botao(rotulo, classe, aoClicar) {
    var b = el("button", classe, rotulo);
    b.type = "button";
    if (aoClicar) { b.addEventListener("click", function () { try { aoClicar(); } catch (e) { erro(e); } }); }
    return b;
  }
  /* botão com ícone + rótulo (o .tg do mockup): o rótulo mora num span próprio */
  function botaoIcone(icone, rotulo, classe, aoClicar) {
    var b = botao(null, classe, aoClicar);
    b.appendChild(el("span", "tkf2-ic", icone)).setAttribute("aria-hidden", "true");
    b._rotulo = b.appendChild(el("span", "tkf2-tg-rot", rotulo));
    return b;
  }
  function campo(tipo, classe, valor) {
    var i = document.createElement("input");
    i.type = tipo; if (classe) { i.className = classe; }
    i.value = valor == null ? "" : String(valor);
    return i;
  }
  function selecao(classe, opcoes, valor, aoMudar) {
    var s = document.createElement("select"), i, o;
    if (classe) { s.className = classe; }
    for (i = 0; i < opcoes.length; i++) {
      o = document.createElement("option");
      o.value = opcoes[i].id; o.textContent = opcoes[i].rotulo;
      if (opcoes[i].desligada) { o.disabled = true; }
      if (opcoes[i].id === valor) { o.selected = true; }
      s.appendChild(o);
    }
    s.value = valor;
    s.addEventListener("change", function () { aoMudar(s.value); });
    return s;
  }
  function toast(msg, tipo) { try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, tipo || "info"); } } catch (e) {} }
  function erro(e) {
    var msg = String((e && e.message) || e || "Não consegui concluir.").replace(/^ERRO[: ]*/i, "");
    if (_vivo) { _vivo.ultimoErro = msg; }
    toast(msg, "erro");
  }
  function fmtDur(s) {
    s = Math.max(0, numero(s, 0));
    var m = Math.floor(s / 60), ss = Math.round(s - m * 60);
    if (ss === 60) { m++; ss = 0; }
    return m ? m + ":" + (ss < 10 ? "0" : "") + ss : s.toFixed(1).replace(".", ",") + "s";
  }
  /* «0:14» — posição dentro do arquivo (mockup: «C8418 · 0:14 · 11,1 s») */
  function fmtTc(s) {
    s = Math.max(0, Math.floor(numero(s, 0)));
    var h = Math.floor(s / 3600), m = Math.floor((s - h * 3600) / 60), ss = s - h * 3600 - m * 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  function fmtSeg(s) { return Math.max(0, numero(s, 0)).toFixed(1).replace(".", ",") + " s"; }
  function plural(n, um, muitos) { return n === 1 ? um : muitos; }
  function refDe(t) { return { "in": t["in"], out: t.out, texto: t.texto }; }
  function semExtensao(nome) { return texto(nome).replace(/\.[^.\/]{1,5}$/, ""); }
  function nav(fn, arg1, arg2) {
    try { if (VIBE.nav && typeof VIBE.nav[fn] === "function") { return VIBE.nav[fn](arg1, arg2); } } catch (e) {}
    return false;
  }
  function irDecupagem() { if (!nav("irProduzir", "decup", '[data-etapa="decup"]')) { nav("irAba", "produzir"); } }
  function irLivre() { nav("irAba", "livre"); }
  function irAjustes() { nav("irAba", "config"); }
  function pastaTrabalho() {
    try { return caminho(VIBE.ponte && VIBE.ponte.pastaTrabalho && VIBE.ponte.pastaTrabalho()); } catch (e) { return ""; }
  }
  function juntar() {
    var partes = [], i;
    for (i = 0; i < arguments.length; i++) { if (texto(arguments[i])) { partes.push(caminho(arguments[i]).replace(/\/+$/, "")); } }
    try { if (VIBE.env && VIBE.env.join) { return caminho(VIBE.env.join.apply(null, partes)); } } catch (e) {}
    return partes.join("/");
  }
  function lerJsonArquivo(p) {
    var fs = VIBE.env && VIBE.env.fs;
    try { if (!p || !fs || !fs.existsSync(p)) { return null; } return JSON.parse(String(fs.readFileSync(p, "utf8"))); } catch (e) { return null; }
  }
  function cfg(chave) {
    var c = VIBE.config || {}, v = c[chave];
    if (!v && chave === "BRAIN") { v = (VIBE.ponte && VIBE.ponte.BRAIN) || (c.PROJECT ? c.PROJECT + "/brain" : ""); }
    return caminho(v || "").replace(/\/+$/, "");
  }

  // ---------------------------------------------------------------- estado
  function filtrosIniciais() {
    return { acervo: "", entrada: "", fonte: "", pessoa: "", pilha: [], durMin: "", durMax: "",
      busca: "", soEscolhidos: false };
  }
  /* a busca NÃO vai para o livro: a da lista também procura em temas (buscar) */
  function filtroDoLivro(f) {
    var nada = void 0;
    return { acervo: f.acervo || nada, entrada: f.entrada || nada, fonte: f.fonte || nada,
      pessoa: f.pessoa || nada, pilha: f.pilha && f.pilha.length ? f.pilha : nada,
      dur_min: f.durMin === "" ? nada : numero(f.durMin, 0),
      dur_max: f.durMax === "" ? nada : numero(f.durMax, 0),
      escolhido: f.soEscolhidos ? true : nada };
  }
  function rotulosFiltros(v) {
    var f = v.filtros, out = [];
    if (f.busca) { out.push("busca: «" + f.busca + "»"); }
    if (f.fonte) { out.push("arquivo: " + f.fonte); }
    if (f.pessoa) { out.push("pessoa: " + (v.nomesPessoas[f.pessoa] || f.pessoa)); }
    if (f.pilha.length) { out.push("pilha: " + f.pilha.join("/")); }
    if (f.durMin !== "" || f.durMax !== "") { out.push("duração: " + (f.durMin || "0") + "–" + (f.durMax || "∞") + "s"); }
    if (f.soEscolhidos) { out.push("só escolhidos"); }
    return out;
  }
  function limparFiltros(v) {
    var acervo = v.filtros.acervo, entrada = v.filtros.entrada;
    v.filtros = filtrosIniciais();
    v.filtros.acervo = acervo; v.filtros.entrada = entrada;
    pintar();
  }

  // ---------------------------------------------------------------- abrirEm
  /* {acervo?, entradaId?, fonte?, trechoId?} — arma a flag e a sub-aba certa */
  function abrirEm(opts) {
    _abrir = opts || {};
    try { if (VIBE.takesResumo && VIBE.takesResumo.abrirEm) { VIBE.takesResumo.abrirEm("falas", _abrir); } } catch (e) {}
  }
  function aplicarAbertura(v, opts) {
    opts = opts || {};
    if (opts.acervo) { v.filtros.acervo = texto(opts.acervo); }
    if (opts.entradaId) { v.filtros.entrada = texto(opts.entradaId); }
    if (opts.fonte) { v.filtros.fonte = texto(opts.fonte); }
    if (opts.trechoId) { v.destaque = texto(opts.trechoId); v.rolarPara = v.destaque; v.revelar = v.destaque; }
  }

  // ---------------------------------------------------------------- montar
  function contar() {
    try { return L() && L().existe() ? L().contar() : 0; } catch (e) { return 0; }
  }
  function montar(host, view, api, abertura) {
    desmontar();
    var v = { host: host, view: view, api: api, filtros: filtrosIniciais(), ordenar: "fortes",
      colapsados: {}, destaque: "", pessoaEditando: "", enviando: false, ultimoErro: "",
      nomesPessoas: {}, soltar: null, soltarNarrativa: null, agendado: null, vazio: "",
      // lista (mockup v3): dobra aberta, famílias de retake abertas, ⋯ abertos, chips «+N»
      mostrarTudo: false, varAbertas: {}, finos: {}, pessoasAbertas: false,
      conversa: null, ranque: { estado: "", ia: false, custo: 0 }, estIA: null,
      // rodapé docado: listaDobrada null = automático (abre quando assenta), true/false = o usuário mandou
      listaDobrada: null, assentado: true, observador: null, observado: null };
    _vivo = v;
    aplicarAbertura(v, abertura || _abrir);
    _abrir = null;
    try { v.soltar = L().assinar(function () { agendar(); }); } catch (e2) { v.soltar = null; }
    try { if (N() && typeof N().assinar === "function") { v.soltarNarrativa = N().assinar(function () { agendar(); }); } } catch (e3) { v.soltarNarrativa = null; }
    montarConversa(v);
    pintar();
    sincronizarDepois(v);
    return v;
  }
  /* A conversa (falas-narrativa-ui.js, fase P3) mora num nó PRÓPRIO, criado uma
     vez por montagem e nunca repintado pela lista: o que a pessoa digita lá não
     some quando o livro muda. api = as portas da lista que a conversa usa. */
  function montarConversa(v) {
    var UI = VIBE.falasNarrativaUI;
    if (!UI || typeof UI.montar !== "function") { return null; }
    var no = el("div", "tkf2-conversa");
    no.setAttribute("aria-label", "conversa: montar o vídeo");
    try { UI.montar(no, apiConversa(v)); } catch (e) { erro(e); return null; }
    v.conversa = no;
    return no;
  }
  function apiConversa(v) {
    return {
      versao: 1,
      escopo: function () { return { pasta: pastaTrabalho(), acervo: v.filtros.acervo, entradaId: v.filtros.entrada, fonte: v.filtros.fonte }; },
      trechos: function () { return (v.todos || []).slice(); },
      visiveis: function () { return (v.visiveis || []).map(function (t) { return t.id; }); },
      trecho: function (id) { return trechoPorId(v, id); },
      pessoas: function () { return pessoasDe(v.todos || []).map(function (p) { return { pessoaId: p.id, nome: p.nome, sprite: p.sprite, n: p.n }; }); },
      focarTrecho: focarTrecho, abrirEm: abrirEm,
      miniatura: function (t, opts) { return miniatura(v, t, opts); },
      irParaQuadro: function (t, origem) { return irParaQuadro(v, t, origem); },
      ouvir: function (t, alvo) { try { E().ouvir(t, alvo); } catch (e) {} },
      repintar: function () { agendar(); },
      trocar: function (id, opts) { try { if (v.api && v.api.trocar) { return v.api.trocar(id, opts); } } catch (e) {} return null; }
    };
  }
  /* descoberta (sincronizar = transação sob trava por acervo) só DEPOIS do
     primeiro paint; repinta só se o livro mudou de versão. Depois dela, as
     notas: UMA vez por abertura, se faltarem ou estiverem velhas. */
  function sincronizarDepois(v) {
    function rodar() {
      if (_vivo !== v || !L() || !L().sincronizar) { return; }
      var antes = -1, depois = -1;
      try { antes = L().ler().versao; L().sincronizar(); depois = L().ler().versao; } catch (e) {}
      if (depois !== antes && conectado(v.host)) { pintar(); }
      ranquearSePreciso(v);
    }
    try { setTimeout(rodar, 0); } catch (e) { rodar(); }
  }
  function desmontar() {
    if (!_vivo) { return; }
    try { if (E() && E().pararAudio) { E().pararAudio(); } } catch (e) {}
    try { if (L() && L()._flush) { L()._flush(); } } catch (e3) {}
    try { if (_vivo.soltar) { _vivo.soltar(); } } catch (e2) {}
    try { if (_vivo.soltarNarrativa) { _vivo.soltarNarrativa(); } } catch (e4) {}
    try { if (_vivo.conversa && VIBE.falasNarrativaUI && VIBE.falasNarrativaUI.desmontar) { VIBE.falasNarrativaUI.desmontar(); } } catch (e5) {}
    pararDeObservar(_vivo, true);
    _vivo = null;
  }
  function conectado(no) {
    if (!no) { return false; }
    if (typeof no.isConnected === "boolean") { return no.isConnected; }
    return true;
  }
  function agendar() {
    var v = _vivo;
    if (!v || v.agendado) { return; }
    // B1: um campo de texto aberto (busca, nome da pessoa) não pode sumir
    // debaixo do editor — a repintura espera o blur
    // a BUSCA é a exceção: o valor dela já mora no estado, então a repintura
    // parcial (cabeçalho + corpo + rodapé) atende a decisão sem tocar no
    // <input> — ★/✕, «tirar» e os toggles redesenham com a busca focada
    var parcial = campoDeTextoFocado(v) && chaveDeFoco(ativo()) === "busca";
    if (!parcial && campoDeTextoFocado(v)) { v.repintarAoSair = true; return; }
    function rodar() {
      if (_vivo !== v || !conectado(v.host)) { return; }
      if (parcial) { pintarCorpo(v, true); } else { pintar(); }
    }
    try {
      v.agendado = setTimeout(function () { v.agendado = null; rodar(); }, 0);
    } catch (e) { v.agendado = null; rodar(); }
  }

  // ---------------------------------------------------------------- foco (B1)
  // pintar() recria o DOM da lista; quem tem data-foco (busca, folga, nome da
  // pessoa) é reencontrado depois e recebe de volta valor, foco e cursor.
  function ativo() { try { return document.activeElement || null; } catch (e) { return null; } }
  function dentroDe(no, host) {
    var n = 0;
    while (no && n < 200) { if (no === host) { return true; } no = no.parentNode; n++; }
    return false;
  }
  function chaveDeFoco(no) {
    try { return no && no.getAttribute ? (no.getAttribute("data-foco") || "") : ""; } catch (e) { return ""; }
  }
  function campoDeTextoFocado(v) {
    var a = ativo();
    return !!(a && chaveDeFoco(a) && /^(search|text)$/i.test(texto(a.type)) && dentroDe(a, v.host) && !(v.conversa && dentroDe(a, v.conversa)));
  }
  function capturarFoco(v) {
    var a = ativo(), chave = chaveDeFoco(a), f;
    if (!a || !chave || !dentroDe(a, v.host) || (v.conversa && dentroDe(a, v.conversa))) { return null; }
    f = { chave: chave, value: a.value, ini: null, fim: null };
    try { f.ini = a.selectionStart; f.fim = a.selectionEnd; } catch (e) {}
    return f;
  }
  function acharFoco(no, chave) {
    var i, achado;
    if (chaveDeFoco(no) === chave) { return no; }
    for (i = 0; i < (no.children || []).length; i++) {
      achado = acharFoco(no.children[i], chave);
      if (achado) { return achado; }
    }
    return null;
  }
  function restaurarFoco(v, f) {
    if (!f) { return; }
    var alvo = acharFoco(v.nos.raiz, f.chave);
    if (!alvo) { return; }
    if (typeof f.value === "string" && alvo.value !== f.value) { alvo.value = f.value; }
    try { if (alvo.focus) { alvo.focus(); } } catch (e) {}
    try { if (f.ini != null && alvo.setSelectionRange) { alvo.setSelectionRange(f.ini, f.fim); } } catch (e2) {}
  }
  function aoSairDoCampo(v) {
    return function () {
      if (v.repintarAoSair) { v.repintarAoSair = false; if (_vivo === v && conectado(v.host)) { pintar(); } }
    };
  }
  function trocarNo(raiz, antigo, novo) {
    if (!antigo || !antigo.parentNode) { raiz.appendChild(novo); return novo; }
    raiz.insertBefore(novo, antigo); raiz.removeChild(antigo);
    return novo;
  }

  // ------------------------------------------------ notas («mais fortes»)
  /* o escopo que o ranquear_falas_cli.py usa: --acervo N | --lote L | o projeto */
  function escopoDoRanque(v) {
    if (v.filtros.acervo) { return { acervo: v.filtros.acervo }; }
    var ent = v.filtros.entrada ? entradaDe(v, v.filtros.entrada) : null;
    if (ent && ent.lote && !ent.acervo) { return { lote: texto(ent.lote) }; }
    if (ent && ent.acervo) { return { acervo: texto(ent.acervo) }; }
    return {};
  }
  /* heuristica.py::impressao_textos: fnv1a32(n + "\n" + linhas «id|textoEfetivo»
     ordenadas) — só o hash, para saber se o melhores.json é deste material */
  function impressaoTextos(lista) {
    var linhas = (lista || []).map(function (t) { return texto(t.id) + "|" + texto(t.textoEfetivo); });
    linhas.sort();
    try { return F()._fnv1a32(String(linhas.length) + "\n" + linhas.join("\n")); } catch (e) { return ""; }
  }
  function melhoresDoDisco() { return lerJsonArquivo(juntar(pastaTrabalho(), "falas", "melhores.json")); }
  function notasVelhas(v) {
    var esc = escopoDoRanque(v), lista, doc = melhoresDoDisco(), heur, i;
    try { lista = L().trechos(esc); } catch (e) { lista = []; }
    if (!lista.length) { return false; }
    if (!doc || texto(doc.impressao) !== impressaoTextos(lista)) { return true; }
    heur = doc.heuristica || {};
    for (i = 0; i < lista.length; i++) { if (!heur[lista[i].id]) { return true; } }
    return false;
  }
  function argsDoRanque(v, comIA) {
    var esc = escopoDoRanque(v), args = ["--pasta", pastaTrabalho()], pref;
    if (esc.acervo) { args.push("--acervo", esc.acervo); } else if (esc.lote) { args.push("--lote", esc.lote); }
    if (comIA) {
      args.push("--ia");
      try { pref = IA().preferencia ? IA().preferencia() : null; } catch (e) { pref = null; }
      if (pref && pref.grosso) { args.push("--modelo", texto(pref.grosso)); }
    }
    return args;
  }
  /* UMA vez por abertura: a heurística é local e grátis; roda em silêncio */
  function ranquearSePreciso(v) {
    if (_vivo !== v || v.ranque.estado || !IA() || !(v.entradas || []).length) { return; }
    if (!notasVelhas(v)) { v.ranque.estado = "atual"; return; }
    rodarRanque(v, false);
  }
  function rodarRanque(v, comIA) {
    var script = cfg("BRAIN") ? cfg("BRAIN") + "/falas/ranquear_falas_cli.py" : "falas/ranquear_falas_cli.py";
    v.ranque.estado = "rodando"; v.ranque.ia = !!comIA;
    if (conectado(v.host)) { pintarCabecalho(v); }
    return IA().rodarCli(script, argsDoRanque(v, comIA), null, { silencioso: !comIA }).then(function (env) {
      env = env || {};
      v.ranque.estado = env.ok ? "pronto" : (env.estado || "falhou");
      v.ranque.custo = numero(env.custo_usd, 0);
      v.estIA = null;
      if (comIA) {
        if (env.ok) { toast("Notas da IA prontas" + (v.ranque.custo ? " (" + precoDe(v.ranque.custo, false) + ")" : "") + ".", "ok"); }
        else if (env.estado !== "ocupado") { toast(env.mensagem || env.motivo || "Não consegui pedir as notas da IA.", "erro"); }
      }
      if (_vivo === v && conectado(v.host)) { agendar(); }
      return env;
    });
  }
  function precoDe(usd, aprox) {
    try { if (IA() && IA().formatarPreco) { return IA().formatarPreco(usd, { aprox: !!aprox }); } } catch (e) {}
    return (aprox ? "~" : "") + "US$ " + numero(usd, 0).toFixed(2).replace(".", ",");
  }
  /* «Melhores (IA) · ~US$ x»: a faixa do falasIA.estimar para UMA leitura do
     texto efetivo pelo modelo de rascunho (o grosso) — estimativa, nunca a conta */
  function estimativaIA(v) {
    var a = IA(), chars = 0, pref, est, cat = null;
    if (!a || typeof a.estimar !== "function") { return null; }
    if (v.estIA) { return v.estIA; }
    (v.todos || []).forEach(function (t) { chars += texto(t.textoEfetivo).length + 24; });
    try {
      pref = a.preferencia ? a.preferencia() : {};
      if (a.catalogo) { cat = a.catalogo(); }
      est = a.estimar({ modelos: { grosso: pref.grosso }, material: { caracteres: chars }, etapas: ["analisar"] }, cat);
    } catch (e) { est = null; }
    v.estIA = est && est.ok !== false ? { usd: numero(est.max_usd, 0), texto: precoDe(numero(est.max_usd, 0), true) } : { usd: null, texto: "" };
    return v.estIA;
  }

  // ---------------------------------------------------------------- pintar
  /* host = [conversa (nó próprio, fica), .tkf (a lista, refeita)] */
  function limparHost(v) {
    var host = v.host, i, filhos;
    if (!v.conversa) {
      host.innerHTML = "";
      return;
    }
    filhos = (host.children || []).slice ? host.children.slice() : Array.prototype.slice.call(host.children || []);
    for (i = 0; i < filhos.length; i++) { if (filhos[i] !== v.conversa) { host.removeChild(filhos[i]); } }
    if (v.conversa.parentNode !== host) { host.appendChild(v.conversa); }
  }
  function pintar() {
    var v = _vivo;
    if (!v || !v.host) { return; }
    var host = v.host, foco = v.nos && v.nos.raiz ? capturarFoco(v) : null;
    v.repintarAoSair = false;
    pararDeObservar(v, false);
    limparHost(v);
    var raiz = el("div", "tkf tkf2");
    host.appendChild(raiz);
    v.nos = { raiz: raiz, cab: null, filtros: null, fontes: null, orfas: null, corpo: null, rodape: null, fim: null };
    lerLivro(v);
    if (!v.entradas.length) {
      v.vazio = "sem-livro";
      raiz.appendChild(vazioGeral());
      return;
    }
    v.vazio = "";
    revelar(v);
    v.nos.cab = raiz.appendChild(cabecalho(v, v.todos));
    v.nos.filtros = raiz.appendChild(filtros(v, v.todos));
    v.nos.fontes = raiz.appendChild(faixaFontes(v));
    if (v.orfas.length) { v.nos.orfas = raiz.appendChild(faixaOrfas(v, v.orfas)); }
    v.nos.corpo = raiz.appendChild(corpo(v));
    v.nos.rodape = raiz.appendChild(rodape(v, v.todos));
    // o sentinela do fim: na tela = o rodapé assentou no lugar dele (abre);
    // fora da tela = o rodapé está flutuando (dock de uma linha)
    v.nos.fim = raiz.appendChild(el("div", "tkf-fim"));
    observarFim(v);
    ajustarFolga(v);
    restaurarFoco(v, foco);
    rolarSePreciso(v);
  }
  function lerLivro(v) {
    var entradas = [], todos = [], orfas = [];
    try {
      entradas = L().entradas();
      todos = L().trechos({ acervo: v.filtros.acervo || void 0, entrada: v.filtros.entrada || void 0 });
      orfas = L().orfas();
    } catch (e) { entradas = []; todos = []; orfas = []; }
    v.todos = todos; v.entradas = entradas; v.orfas = orfas;
    v.nomesPessoas = {}; v.indice = {}; v.temas = null;
    todos.forEach(function (t, i) { v.nomesPessoas[t.pessoaId] = t.pessoa; v.indice[t.id] = i; });
    v.fam = familias(todos);
    v.roteiro = roteiroAtual();
  }
  function trechoPorId(v, id) {
    var i = v.indice ? v.indice[texto(id)] : null;
    return i == null ? null : v.todos[i];
  }
  function contarEscolhidos(todos) {
    var n = 0;
    (todos || []).forEach(function (t) { if (t.escolhido) { n++; } });
    return n;
  }

  // ------------------------------------------------ família de retakes
  /* grupoVariante da projeção: a versão que aparece na lista é a ESCOLHIDA no
     livro (se alguma foi), senão a melhor do motor, senão a primeira */
  function familias(todos) {
    var membros = {}, principal = {}, g, lista, esc, melhor;
    (todos || []).forEach(function (t) {
      if (!t.grupoVariante || !(numero(t.varianteDe, 0) > 1)) { return; }
      (membros[t.grupoVariante] = membros[t.grupoVariante] || []).push(t);
    });
    for (g in membros) {
      if (!membros.hasOwnProperty(g)) { continue; }
      lista = membros[g];
      lista.sort(function (a, b) { return (numero(a.varianteN, 0) - numero(b.varianteN, 0)) || (a["in"] - b["in"]); });
      esc = lista.filter(function (t) { return t.escolhido; });
      esc.sort(function (a, b) { return (a.ordem == null ? 1e9 : a.ordem) - (b.ordem == null ? 1e9 : b.ordem); });
      melhor = lista.filter(function (t) { return t.melhorDoGrupo; })[0];
      principal[g] = esc[0] || melhor || lista[0];
    }
    return { membros: membros, principal: principal };
  }
  function familiaDe(v, t) {
    var g = t && t.grupoVariante;
    return g && v.fam && v.fam.membros[g] ? g : "";
  }
  function ehPrincipal(v, t) {
    var g = familiaDe(v, t);
    return !g || v.fam.principal[g].id === t.id;
  }

  // ------------------------------------------------ narrativa (★ / ✕ / no roteiro)
  function estadoNarrativa(id) {
    try { return N() ? texto(N().estadoDe(id)) : ""; } catch (e) { return ""; }
  }
  /* proposta atual do falasNarrativa → {trechoId: n} (n = ordem 1..); portas
     aceitas: propostaAtual() › proposta() › plano().propostaAtual (objeto) */
  function roteiroAtual() {
    var n = VIBE.falasNarrativa, p = null, out = {}, blocos, i, b, id;
    if (!n) { return out; }
    try {
      if (typeof n.propostaAtual === "function") { p = n.propostaAtual(); }
      else if (typeof n.proposta === "function") { p = n.proposta(); }
      else if (typeof n.plano === "function" && n.plano() && typeof n.plano().propostaAtual === "object") { p = n.plano().propostaAtual; }
    } catch (e) { p = null; }
    blocos = p && p.blocos && p.blocos.length ? p.blocos : [];
    for (i = 0; i < blocos.length; i++) {
      b = blocos[i] || {}; id = texto(b.trechoId || b.trecho_id);
      if (id && out[id] == null) { out[id] = numero(b.ordem, i + 1) || (i + 1); }
    }
    return out;
  }
  function temRoteiro(v) { var k; for (k in v.roteiro) { if (v.roteiro.hasOwnProperty(k)) { return true; } } return false; }

  // ------------------------------------------------ busca (palavra, pessoa, tema)
  /* temas: VIBE.falasNarrativa.analise().temas (quando existe) + os tópicos do
     falas/resumo.json por pessoa e por arquivo — só para ACHAR, nunca para escrever */
  function indiceTemas(v) {
    if (v.temas) { return v.temas; }
    var idx = {}, n = VIBE.falasNarrativa, a = null, r, k;
    function por(id, tema) { tema = typeof tema === "string" ? tema : texto(tema && (tema.tema || tema.titulo || tema.texto)); if (id && tema) { (idx[id] = idx[id] || []).push(tema); } }
    function porCampo(campo, chave, topicos) {
      (v.todos || []).forEach(function (t) { if (t[campo] === chave) { (topicos || []).forEach(function (tp) { por(t.id, tp); }); } });
    }
    try { a = n && typeof n.analise === "function" ? n.analise() : null; } catch (e) { a = null; }
    ((a && a.temas) || []).forEach(function (tm) { ((tm && tm.trechoIds) || []).forEach(function (id) { por(texto(id), tm.tema); }); });
    r = lerJsonArquivo(juntar(pastaTrabalho(), "falas", "resumo.json")) || {};
    for (k in (r.porPessoa || {})) { if (r.porPessoa.hasOwnProperty(k)) { porCampo("pessoaId", k, (r.porPessoa[k] || {}).topicos); } }
    for (k in (r.porArquivo || {})) { if (r.porArquivo.hasOwnProperty(k)) { porCampo("fonteId", k, (r.porArquivo[k] || {}).topicos); } }
    v.temas = idx;
    return idx;
  }
  function buscar(v, lista) {
    var termo = F().normalizarTexto(v.filtros.busca || ""), temas;
    if (!termo) { return lista; }
    temas = indiceTemas(v);
    return lista.filter(function (t) {
      var alvo = F().normalizarTexto([t.texto, t.textoLimpo, t.arquivo, t.pessoa].concat(temas[t.id] || []).join(" "));
      return alvo.indexOf(termo) >= 0;
    });
  }

  // ------------------------------------------------ ordem
  function porNota(a, b) {
    var na = a.score == null ? -1 : numero(a.score, -1), nb = b.score == null ? -1 : numero(b.score, -1);
    return (nb - na) || (a._i - b._i);
  }
  function ordenar(v, lista) {
    var primeira = {}, n = 0;
    lista = lista.slice();
    lista.forEach(function (t) { t._i = v.indice[t.id] == null ? 1e9 : v.indice[t.id]; });
    function chave(t) { return v.ordenar === "pessoa" ? t.pessoaId : (t.fonteId || t.arquivo); }
    (v.todos || []).forEach(function (t) { var k = chave(t); if (primeira[k] == null) { primeira[k] = n++; } });
    if (v.ordenar === "fortes") { lista.sort(porNota); }
    else if (v.ordenar === "pessoa" || v.ordenar === "clipe") {
      lista.sort(function (a, b) { return ((primeira[chave(a)] || 0) - (primeira[chave(b)] || 0)) || (a._i - b._i); });
    } else { lista.sort(function (a, b) { return a._i - b._i; }); }
    return lista;
  }
  function categoria(v, t) {
    if (t.pilha === "ouro" || t.pilha === "variacao") { return "forte"; }
    if (t.pilha === "duvida") { return "duvida"; }
    return "descartada";
  }
  /* quem nunca some atrás da dobra: escolhida, ★ obrigatória, no roteiro, o
     destaque (a ✕ fora segue a ordem normal, como no mockup) */
  function fixa(v, t) {
    return !!(t.escolhido || estadoNarrativa(t.id) === "obrigatoria" || v.roteiro[t.id] != null || v.destaque === t.id);
  }
  function temFiltro(v) { return !!(v.filtros.busca || v.filtros.pessoa || rotulosFiltros(v).length); }
  /* {principal, resto, dobra{fortes, duvida, descartadas, total}, modo} */
  function dividir(v, lista) {
    var principal = [], resto = [], d = { fortes: 0, duvida: 0, descartadas: 0, total: 0 }, modo = "fortes";
    var limite = !temFiltro(v) && v.ordenar === "fortes" ? LIMITE_FORTES : 1e9, nFortes = 0, pos = {};
    lista.forEach(function (t, i) { pos[t.id] = i; });
    if (temRoteiro(v) && !temFiltro(v)) {
      modo = "roteiro";
      lista.forEach(function (t) { if (v.roteiro[t.id] != null || fixa(v, t)) { principal.push(t); } else { resto.push(t); } });
      principal.sort(function (a, b) { return (numero(v.roteiro[a.id], 1e6) - numero(v.roteiro[b.id], 1e6)) || (a._i - b._i); });
      d.total = resto.length;
      return { principal: principal, resto: resto, dobra: d, modo: modo };
    }
    lista.forEach(function (t) {
      var c = categoria(v, t);
      if (fixa(v, t) || (c === "forte" && nFortes < limite)) { principal.push(t); if (c === "forte") { nFortes++; } return; }
      resto.push(t);
      if (c === "forte") { d.fortes++; } else if (c === "duvida") { d.duvida++; } else { d.descartadas++; }
    });
    // ordem do resto: primeiro as fortes, depois dúvida, depois as descartadas
    resto.sort(function (a, b) {
      var pa = { forte: 0, duvida: 1, descartada: 2 }[categoria(v, a)], pb = { forte: 0, duvida: 1, descartada: 2 }[categoria(v, b)];
      return (pa - pb) || (pos[a.id] - pos[b.id]);
    });
    d.total = resto.length;
    return { principal: principal, resto: resto, dobra: d, modo: modo };
  }
  /* focarTrecho/abrirEm: o trecho pedido precisa aparecer (dobra, família, filtros) */
  function revelar(v) {
    var id = v.revelar, t, g;
    if (!id) { return; }
    v.revelar = "";
    t = trechoPorId(v, id);
    if (!t) { return; }
    g = familiaDe(v, t);
    if (g && v.fam.principal[g].id !== t.id) { v.varAbertas[g] = true; }
    if (L().filtrar([t], filtroDoLivro(v.filtros)).length === 0 || buscar(v, [t]).length === 0) {
      v.filtros.busca = ""; v.filtros.pessoa = ""; v.filtros.fonte = ""; v.filtros.pilha = [];
      v.filtros.durMin = ""; v.filtros.durMax = ""; v.filtros.soEscolhidos = false;
    }
  }

  /* os cards (ou o vazio dos filtros) — o que a busca muda */
  function corpo(v) {
    var base = L().filtrar(v.todos, filtroDoLivro(v.filtros)), lista = buscar(v, base), vis = {}, caixa, partes;
    lista.forEach(function (t) { vis[t.id] = 1; });
    // a família de retakes aparece UMA vez (a versão principal); as outras moram em «ver as outras»
    lista = lista.filter(function (t) { var g = familiaDe(v, t); return !g || ehPrincipal(v, t) || !vis[v.fam.principal[g].id]; });
    v.visiveis = lista;
    caixa = el("div", "tkf-grupos tkf2-lista-corpo");
    if (!lista.length) {
      if (rotulosFiltros(v).length) { v.vazio = "filtros"; return vazioFiltros(v); }
      v.vazio = "";
      return caixa;
    }
    v.vazio = "";
    partes = dividir(v, ordenar(v, lista));
    v.partes = { principal: partes.principal.length, resto: partes.resto.length, modo: partes.modo, dobra: copiar(partes.dobra) };
    pintarCards(v, caixa, partes.principal, partes.modo === "roteiro" ? "" : v.ordenar, false);
    if (partes.resto.length) {
      caixa.appendChild(dobra(v, partes));
      if (v.mostrarTudo) { pintarCards(v, caixa, partes.resto, v.ordenar, partes.modo !== "roteiro"); }
    }
    return caixa;
  }
  /* agrupar: "pessoa" | "clipe" = faixa de seção quando a pessoa/o arquivo muda;
     categorias = no resto aberto, «em dúvida» e «descartadas» ganham faixa */
  function pintarCards(v, caixa, lista, agrupar, categorias) {
    var conta = {}, ultima = null, ultimaCat = null;
    function chave(t) { return agrupar === "pessoa" ? t.pessoaId : (t.fonteId || t.arquivo); }
    if (agrupar === "pessoa" || agrupar === "clipe") { lista.forEach(function (t) { conta[chave(t)] = (conta[chave(t)] || 0) + 1; }); }
    lista.forEach(function (t) {
      var k, c;
      if (categorias && agrupar !== "pessoa" && agrupar !== "clipe") {
        c = categoria(v, t);
        if (c !== ultimaCat && c !== "forte") { caixa.appendChild(el("div", "tkf2-sec tkf2-sec-cat", c === "duvida" ? "em dúvida" : "descartadas (perguntas e tentativas)")); }
        ultimaCat = c;
      }
      if (agrupar === "pessoa" || agrupar === "clipe") {
        k = chave(t);
        if (k !== ultima) { ultima = k; caixa.appendChild(cabecalhoSecao(v, agrupar, t, conta[k])); }
      }
      caixa.appendChild(card(v, t));
    });
  }
  function cabecalhoSecao(v, agrupar, t, n) {
    var sec = el("div", "tkf2-sec tkf2-sec-" + agrupar);
    if (agrupar === "pessoa") {
      sec.appendChild(avatar(v, { id: t.pessoaId, nome: t.pessoa, sprite: t.spriteAbs }));
      sec.appendChild(el("span", "tkf2-sec-nome", t.pessoa));
      sec.appendChild(el("span", "tkf2-sec-n", n + plural(n, " fala", " falas")));
    } else {
      sec.appendChild(el("span", "fala-fonte-tipo " + (t.midia === "audio" ? "audio" : "video"), t.midia === "audio" ? "ÁUDIO" : "VÍDEO"));
      sec.appendChild(el("span", "tkf2-sec-nome", t.arquivo));
      sec.appendChild(el("span", "tkf2-sec-n", n + plural(n, " trecho", " trechos")));
    }
    return sec;
  }
  /* «+ 8 falas fortes · 14 em dúvida · 22 descartadas · mostrar» (mockup); com
     proposta na conversa: «+ 60 falas · mostrar todas». Aberta, fica no lugar
     (divisória) e diz «esconder» — o botão não foge do dedo. */
  function dobra(v, partes) {
    var d = partes.dobra, aberto = !!v.mostrarTudo, itens = [], tx = el("span", "tkf2-dobra-tx");
    var b = botao(null, "tkf2-dobra", function () { v.mostrarTudo = !aberto; pintarCorpo(v); });
    b.setAttribute("aria-expanded", aberto ? "true" : "false");
    b.appendChild(el("span", "tkf2-chev", aberto ? "▾" : "▸")).setAttribute("aria-hidden", "true");
    if (partes.modo === "roteiro") {
      itens.push(d.total + plural(d.total, " fala", " falas"));
    } else {
      if (d.fortes) { itens.push(d.fortes + plural(d.fortes, " fala forte", " falas fortes")); }
      if (d.duvida) { itens.push(d.duvida + " em dúvida"); }
      if (d.descartadas) { itens.push(d.descartadas + plural(d.descartadas, " descartada", " descartadas")); }
    }
    tx.appendChild(el("b", "", "+ " + itens[0]));
    if (itens.length > 1) { tx.appendChild(document.createTextNode(" · " + itens.slice(1).join(" · "))); }
    b.appendChild(tx);
    b.appendChild(el("span", "tkf2-acao", aberto ? "esconder" : (partes.modo === "roteiro" ? "mostrar todas" : "mostrar")));
    b.title = partes.modo === "roteiro" ? "as falas fora da proposta" : "descartadas = perguntas, tentativas e trechos que o motor tirou";
    return b;
  }
  /* repintura PARCIAL (B1): a busca digitada troca só cabeçalho + corpo +
     rodapé; a linha da busca — e o <input> com o cursor — fica onde está */
  /* relerLivro = a decisão chegou com a busca focada: reprojeta o livro antes
     (senão o rodapé mostraria o «escolhido» velho), troca a faixa de órfãs e
     os chips de pessoa sem recriar o campo da busca */
  function pintarCorpo(v, relerLivro) {
    if (!v || !v.nos || !v.nos.corpo) { pintar(); return; }
    var raiz = v.nos.raiz, faixa;
    if (relerLivro) {
      lerLivro(v);
      if (!v.entradas.length) { pintar(); return; }
      if (v.nos.orfas && v.nos.orfas.parentNode) { v.nos.orfas.parentNode.removeChild(v.nos.orfas); }
      v.nos.orfas = null;
      if (v.orfas.length) { faixa = faixaOrfas(v, v.orfas); raiz.insertBefore(faixa, v.nos.corpo); v.nos.orfas = faixa; }
      if (v.nos.fontes) { v.nos.fontes = trocarNo(raiz, v.nos.fontes, faixaFontes(v)); }
    }
    if (v.nos.pessoas) { v.nos.pessoas = trocarNo(v.nos.pessoas.parentNode || raiz, v.nos.pessoas, chipsPessoas(v, v.todos)); }
    v.nos.cab = trocarNo(raiz, v.nos.cab, cabecalho(v, v.todos));
    v.nos.corpo = trocarNo(raiz, v.nos.corpo, corpo(v));
    v.nos.rodape = trocarNo(raiz, v.nos.rodape, rodape(v, v.todos));
    if (v.nos.limpar) { v.nos.limpar.style.display = rotulosFiltros(v).length ? "" : "none"; }
    ajustarFolga(v);
  }
  function pintarCabecalho(v) {
    if (!v || !v.nos || !v.nos.cab || !v.nos.cab.parentNode) { return; }
    v.nos.cab = trocarNo(v.nos.raiz, v.nos.cab, cabecalho(v, v.todos));
  }
  function rolarSePreciso(v) {
    if (!v.rolarPara) { return; }
    var alvo = acharCard(v.host, v.rolarPara);
    v.rolarPara = "";
    if (alvo && typeof alvo.scrollIntoView === "function") {
      try { alvo.scrollIntoView({ block: "center" }); } catch (e) { try { alvo.scrollIntoView(); } catch (e2) {} }
    }
  }
  function acharCard(no, id) {
    var i, achado;
    try { if (no.getAttribute && no.getAttribute("data-trecho") === id) { return no; } } catch (e) {}
    for (i = 0; i < (no.children || []).length; i++) {
      achado = acharCard(no.children[i], id);
      if (achado) { return achado; }
    }
    return null;
  }

  function vazioGeral() {
    var caixa = el("div", "tkf-vazio fala-vazio");
    caixa.appendChild(el("div", "fala-vazio-txt", FRASE_VAZIO));
    var acoes = el("div", "tkf-acoes");
    acoes.appendChild(botao("decupar pela Fila", "btn sec btn-mini", irDecupagem));
    acoes.appendChild(botao("Decupar fala na Livre", "btn sec btn-mini", irLivre));
    caixa.appendChild(acoes);
    return caixa;
  }
  function vazioFiltros(v) {
    var caixa = el("div", "tkf-vazio fala-vazio"), nomes = rotulosFiltros(v);
    caixa.appendChild(el("div", "fala-vazio-txt", "Nenhum trecho com estes filtros: " + nomes.join(" · ") +
      ". Os " + v.todos.length + plural(v.todos.length, " trecho continua guardado", " trechos continuam guardados") + "."));
    caixa.appendChild(botao("Limpar os filtros", "btn sec btn-mini fala-vazio-limpar", function () { limparFiltros(v); }));
    return caixa;
  }

  /* «Falas · N trechos» + ordem (mockup .lista-cab) */
  function cabecalho(v, todos) {
    var arquivos = {}, pessoas = {}, esc = 0, dur = 0;
    todos.forEach(function (t) {
      arquivos[t.fonteId || t.arquivo] = 1; pessoas[t.pessoaId] = 1;
      if (t.escolhido) { esc++; dur += t.duracaoAposCortes; }
    });
    var na = Object.keys(arquivos).length, np = Object.keys(pessoas).length, nr = 0, k;
    for (k in v.roteiro) { if (v.roteiro.hasOwnProperty(k)) { nr++; } }
    var cab = el("div", "tkf-cab tkf2-lista-cab"), tit = el("h2", "tkf2-tit", "Falas");
    var conta = el("span", "tkf-conta tkf2-n", nr && !temFiltro(v) ? "as " + nr + " da proposta ficam marcadas na lista" :
      todos.length + plural(todos.length, " trecho", " trechos"));
    conta.title = todos.length + plural(todos.length, " trecho", " trechos") + " · " + na + plural(na, " arquivo", " arquivos") + " · " +
      np + plural(np, " pessoa", " pessoas") + " · " + esc + plural(esc, " escolhido", " escolhidos") + (esc ? " (" + fmtDur(dur) + ")" : "");
    tit.appendChild(conta);
    cab.appendChild(tit);
    if (v.ranque.estado === "rodando") {
      cab.appendChild(el("span", "tkf2-ranque", v.ranque.ia ? "pedindo as notas da IA…" : "calculando as notas…"));
    }
    cab.appendChild(seletorOrdem(v));
    if (v.filtros.acervo || v.filtros.entrada || v.filtros.fonte) {
      var escopo = el("div", "tkf-escopo");
      escopo.appendChild(el("span", "", "Mostrando só: " + [v.filtros.acervo || v.filtros.entrada, v.filtros.fonte].filter(Boolean).join(" · ") + " "));
      escopo.appendChild(botao("ver tudo", "btn sec btn-mini", function () { v.filtros.acervo = ""; v.filtros.entrada = ""; v.filtros.fonte = ""; pintar(); }));
      cab.appendChild(escopo);
    }
    return cab;
  }
  function seletorOrdem(v) {
    var rot = el("label", "tkf2-ordem", "ordem "), opcoes = ORDENS.slice(), est, sel;
    if (IA()) {
      est = estimativaIA(v);
      opcoes.push(v.ranque.estado === "rodando" && v.ranque.ia ?
        { id: ORDEM_IA, rotulo: "Melhores (IA) · pedindo…", desligada: true } :
        { id: ORDEM_IA, rotulo: "Melhores (IA)" + (est && est.texto ? " · " + est.texto : "") });
    }
    sel = selecao("tkf2-ordem-sel", opcoes, v.ordenar, function (val) {
      if (val === ORDEM_IA) {
        v.ordenar = "fortes";
        if (v.ranque.estado !== "rodando") { rodarRanque(v, true); }
        pintar();
        return;
      }
      v.ordenar = val; pintar();
    });
    sel.setAttribute("aria-label", "ordem das falas");
    rot.appendChild(sel);
    return rot;
  }

  function iconeBusca() {
    try { if (VIBE.icons && typeof VIBE.icons.el === "function") { return VIBE.icons.el("buscar", 14); } } catch (e) {}
    return el("span", "ic tkf-busca-ic", "⌕");
  }
  /* busca (palavra, pessoa, tema) + chips de pessoa (mockup .busca / .pessoas) */
  function filtros(v, todos) {
    var f = v.filtros, caixa = el("div", "tkf-filtros-caixa tkf2-filtros");
    var caixaBusca = el("div", "tkf-busca-caixa tkf2-busca");
    caixaBusca.appendChild(iconeBusca());
    var busca = campo("search", "fx-input fala-busca tkf-busca", f.busca);
    busca.placeholder = "buscar palavra, pessoa ou tema…";
    busca.setAttribute("aria-label", "Buscar nas falas");
    busca.setAttribute("autocomplete", "off");
    busca.setAttribute("data-foco", "busca");
    busca.addEventListener("input", function () { f.busca = busca.value; pintarCorpo(v); });
    busca.addEventListener("change", function () { if (f.busca !== busca.value) { f.busca = busca.value; pintarCorpo(v); } });
    busca.addEventListener("blur", aoSairDoCampo(v));
    caixaBusca.appendChild(busca);
    caixa.appendChild(caixaBusca);
    v.nos.pessoas = caixa.appendChild(chipsPessoas(v, todos));
    // o «Limpar» mora sempre ali (escondido sem filtro): a repintura parcial
    // da busca só liga/desliga a visibilidade, sem recriar a linha
    var limpar = botao("Limpar os filtros", "btn sec btn-mini tkf-limpar", function () { limparFiltros(v); });
    limpar.style.display = rotulosFiltros(v).length ? "" : "none";
    v.nos.limpar = limpar;
    caixa.appendChild(limpar);
    return caixa;
  }
  /* pessoas na ordem em que aparecem: {id, nome, n, sprite, arquivo} */
  function pessoasDe(todos) {
    var por = {}, ordem = [];
    (todos || []).forEach(function (t) {
      var p = por[t.pessoaId];
      if (!p) { p = por[t.pessoaId] = { id: t.pessoaId, nome: t.pessoa, n: 0, sprite: "", arquivo: t.arquivo, trecho: null }; ordem.push(p); }
      p.n++;
      if (!p.sprite && t.spriteAbs) { p.sprite = t.spriteAbs; p.trecho = t; }
    });
    return ordem;
  }
  function chipsPessoas(v, todos) {
    var f = v.filtros, pessoas = pessoasDe(todos), grupo = el("div", "tkf2-pessoas"), nomes = {}, mostrar, escondidas;
    grupo.setAttribute("role", "group");
    grupo.setAttribute("aria-label", "filtrar por pessoa");
    pessoas.forEach(function (p) { nomes[p.nome] = (nomes[p.nome] || 0) + 1; });
    var todas = botao("todas", "tkf2-pes tkf2-pes-tx", function () { f.pessoa = ""; pintar(); });
    todas.appendChild(el("span", "tkf2-pes-n", " " + pessoas.length));
    todas.setAttribute("aria-pressed", f.pessoa ? "false" : "true");
    grupo.appendChild(todas);
    mostrar = pessoas.filter(function (p, i) { return v.pessoasAbertas || i < CHIPS_PESSOA || p.id === f.pessoa; });
    escondidas = pessoas.length - mostrar.length;
    mostrar.forEach(function (p) {
      var chip = botao(null, "tkf2-pes", function () { f.pessoa = f.pessoa === p.id ? "" : p.id; pintar(); });
      chip.appendChild(avatar(v, p));
      chip.appendChild(el("span", "tkf2-pes-nome", nomes[p.nome] > 1 ? p.nome + " · " + semExtensao(p.arquivo) : p.nome));
      chip.setAttribute("aria-pressed", f.pessoa === p.id ? "true" : "false");
      chip.title = p.nome + " · " + p.arquivo + " · " + p.n + plural(p.n, " fala", " falas");
      grupo.appendChild(chip);
    });
    if (escondidas > 0) {
      var mais = botao("+" + escondidas, "tkf2-pes tkf2-pes-tx", function () { v.pessoasAbertas = true; pintar(); });
      mais.setAttribute("aria-label", "mais " + escondidas + plural(escondidas, " pessoa", " pessoas"));
      grupo.appendChild(mais);
    } else if (v.pessoasAbertas && pessoas.length > CHIPS_PESSOA) {
      grupo.appendChild(botao("menos", "tkf2-pes tkf2-pes-tx", function () { v.pessoasAbertas = false; pintar(); }));
    }
    return grupo;
  }

  // ------------------------------------------------ fontes sem trecho (estado honesto)
  /* fontes que ainda não têm trecho (na fila, erro, ausente) — uma linha cada,
     acima dos cards, em qualquer ordem */
  function fontesPendentes(v) {
    var vistos = {}, out = [], i, ent, fid, f;
    (v.todos || []).forEach(function (t) { vistos[t.fonteId] = 1; });
    for (i = 0; i < (v.entradas || []).length; i++) {
      ent = v.entradas[i];
      if (v.filtros.acervo && texto(ent.acervo) !== v.filtros.acervo) { continue; }
      if (v.filtros.entrada && ent.id !== v.filtros.entrada) { continue; }
      if (ent.estado !== "na_fila" && ent.estado !== "erro" && ent.estado !== "ausente") { continue; }
      for (fid in (ent.fontes || {})) {
        if (!ent.fontes.hasOwnProperty(fid) || vistos[fid]) { continue; }
        f = ent.fontes[fid];
        if (v.filtros.fonte && v.filtros.fonte !== fid && v.filtros.fonte !== f.arquivo) { continue; }
        vistos[fid] = 1;
        out.push({ id: fid, arquivo: f.arquivo, original: f.original, midia: f.midia,
          estado: f.estado === "ok" ? ent.estado : f.estado, entradaId: ent.id, rotulo: ent.rotulo,
          erro: ent.erro, manifesto: ent.manifesto, trechos: [] });
      }
    }
    return out;
  }
  function faixaFontes(v) {
    var caixa = el("div", "tkf2-fontes"), gs = fontesPendentes(v);
    gs.forEach(function (g) { caixa.appendChild(grupo(v, g)); });
    if (!gs.length) { caixa.hidden = true; }
    return caixa;
  }
  function entradaDe(v, id) {
    var i;
    for (i = 0; i < (v.entradas || []).length; i++) { if (v.entradas[i].id === id) { return v.entradas[i]; } }
    return null;
  }
  function grupo(v, g) {
    var cab = el("div", "tkf-grupo-cab tkf2-fonte");
    cab.appendChild(el("span", "fala-fonte-tipo " + (g.midia === "audio" ? "audio" : "video"), g.midia === "audio" ? "ÁUDIO" : "VÍDEO"));
    cab.appendChild(el("span", "tkf-grupo-nome", g.arquivo));
    var ent = entradaDe(v, g.entradaId), estado = texto(g.estado || (ent && ent.estado) || "ok"), msg = texto(g.erro || (ent && ent.erro));
    if (estado === "na_fila") {
      cab.appendChild(el("span", "tkf-estado na-fila", "na fila…"));
    } else if (estado === "erro") {
      cab.appendChild(el("span", "tkf-estado erro", "erro: «" + (msg || "a transcrição não terminou") + "»"));
      if (/narrativa/i.test(msg)) { cab.appendChild(botao("Ajustes", "btn sec btn-mini", irAjustes)); }
    } else if (estado === "ausente") {
      var onde = caminho(g.manifesto || (ent && ent.manifesto)).replace(/\/[^\/]*$/, "");
      cab.appendChild(el("span", "tkf-estado ausente", "HD desligado? Este acervo mora em " + (onde || "outro disco")));
      cab.appendChild(botao("localizar", "btn sec btn-mini", function () { localizarManifesto(ent); }));
    }
    if (g.rotulo) { cab.appendChild(el("span", "tkf-grupo-rotulo", "(" + g.rotulo + ")")); }
    return cab;
  }
  function localizarManifesto(ent) {
    if (!ent) { return; }
    escolherArquivo(".json", function (novo) {
      L().publicar({ tipo: ent.tipo, manifesto: novo, acervo: ent.acervo, lote: ent.lote, rotulo: ent.rotulo });
      toast("Acervo religado: " + novo, "ok");
    });
  }
  function escolherArquivo(accept, aoEscolher) {
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = accept || ""; inp.style.display = "none";
    inp.addEventListener("change", function () {
      var arquivos = inp.files || [], p = arquivos[0] && arquivos[0].path;
      if (p) { aoEscolher(caminho(p)); } else { toast("Nenhum arquivo foi escolhido.", "info"); }
      try { if (inp.parentNode) { inp.parentNode.removeChild(inp); } } catch (e) {}
    });
    document.body.appendChild(inp); inp.click();
  }

  function faixaOrfas(v, orfas) {
    var n = orfas.length, faixa = el("div", "tkf-orfas");
    faixa.appendChild(el("span", "tkf-orfas-txt", n + plural(n, " decisão ficou", " decisões ficaram") +
      " sem trecho depois da re-transcrição."));
    faixa.appendChild(botao(v.verOrfas ? "esconder" : "ver", "btn sec btn-mini", function () { v.verOrfas = !v.verOrfas; pintar(); }));
    if (v.verOrfas) {
      var lista = el("div", "tkf-orfas-lista");
      orfas.forEach(function (o, i) {
        var linha = el("div", "tkf-orfa");
        linha.appendChild(el("span", "tkf-orfa-txt", "«" + (o.textoAntigo || "(sem texto guardado)") + "» · " +
          (o.decisao && o.decisao.escolhido ? "era escolhido · " : "") +
          ((o.decisao && o.decisao.palavrasFora && o.decisao.palavrasFora.length) || 0) + " palavras riscadas"));
        linha.appendChild(botao("esquecer", "btn sec btn-mini", function () { L().esquecerOrfa(i); }));
        lista.appendChild(linha);
      });
      faixa.appendChild(lista);
    }
    return faixa;
  }

  // ------------------------------------------------ miniatura do take
  /* hash estável da pessoa → uma das 8 cores do placeholder (mockup .p-xx) */
  function corDe(id) {
    var s = texto(id), h = 0, i;
    for (i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) % 100003; }
    return h % CORES;
  }
  /* «Pessoa 3» → «P3»; «Ana · RH» → «AN»; sem letra → «?» */
  function iniciais(nome) {
    var partes = texto(nome).replace(/^\s+|\s+$/g, "").split(/[^0-9A-Za-zÀ-ÿ]+/).filter(Boolean);
    if (!partes.length) { return "?"; }
    if (partes.length > 1 && /^\d+$/.test(partes[1])) { return (partes[0].charAt(0) + partes[1]).toUpperCase().slice(0, 3); }
    return partes[0].slice(0, 2).toUpperCase();
  }
  function urlArquivo(p) {
    try { if (E() && E().urlArquivo) { return E().urlArquivo(p); } } catch (e) {}
    return encodeURI("file:///" + caminho(p).replace(/^\/+/, ""));
  }
  /* o sprite da fala é um tile 4×3 (12 quadros, pipeline_narrativa); a
     miniatura mostra o 6º quadro — o meio da fala — sem montar <img> */
  function pintarQuadro(no, spriteAbs) {
    var url = urlArquivo(spriteAbs).replace(/'/g, "%27").replace(/\(/g, "%28").replace(/\)/g, "%29");
    no.style.backgroundImage = "url('" + url + "')";
    no.style.backgroundSize = "400% 300%";
    no.style.backgroundPosition = "33.333% 50%";
    no.className += " tkf2-com-quadro";
  }
  // ---- orientação (regra wp11 da aba Takes, 26/08: take EM PÉ aparece inteiro,
  // nunca esticado nem com zoom). Fonte, nesta ordem: campos do trecho
  // (larguraMidia/alturaMidia, resolucao, orientacao, se um dia vierem na
  // projeção) › resolucoes/orientacoes do manifesto da entrada (a resolução
  // EXIBIDA, já rodada — xml_acervo._resolucoes) › a célula do sprite 4×3
  // medida no navegador (3W/4H, como takes.js::dimensoesDoSprite).
  var _dimsSprite = {}, _medindo = {}, _resolCache = {};
  function dimsDeValor(valor) {
    var w, h, o;
    if (!valor) { return null; }
    if (typeof valor === "string") {
      o = valor.toLowerCase();
      if (/retrato|vertical|em p[eé]|portrait/.test(o)) { return { largura: 9, altura: 16 }; }
      if (/paisagem|horizontal|deitad|landscape/.test(o)) { return { largura: 16, altura: 9 }; }
      if (/quadrad|square/.test(o)) { return { largura: 1, altura: 1 }; }
      return null;
    }
    if (Object.prototype.toString.call(valor) === "[object Array]") { w = Number(valor[0]); h = Number(valor[1]); }
    else if (valor.exibida) { return dimsDeValor(valor.exibida); }
    else { w = Number(valor.largura || valor.width); h = Number(valor.altura || valor.height); }
    return w > 0 && h > 0 ? { largura: w, altura: h } : null;
  }
  /* resolucoes/orientacoes do manifesto por caminho (minúsculo, barra normal); cache por mtime */
  function resolucoesDoManifesto(p) {
    var fs = VIBE.env && VIBE.env.fs, mtime = 0, c = _resolCache[p], doc, out, k;
    if (!p || !fs) { return null; }
    try { mtime = numero(fs.statSync(p).mtimeMs, 0); } catch (e) { mtime = -1; }
    if (c && c.mtime === mtime) { return c; }
    doc = lerJsonArquivo(p) || {};
    out = { mtime: mtime, resol: {}, orient: {} };
    for (k in (doc.resolucoes || {})) { if (doc.resolucoes.hasOwnProperty(k)) { out.resol[caminho(k).toLowerCase()] = doc.resolucoes[k]; } }
    for (k in (doc.orientacoes || {})) { if (doc.orientacoes.hasOwnProperty(k)) { out.orient[caminho(k).toLowerCase()] = doc.orientacoes[k]; } }
    _resolCache[p] = out;
    return out;
  }
  function spriteValido(sprite) { return !!(sprite && /^([A-Za-z]:\/|\/)/.test(caminho(sprite))); }
  function dimensoesDoTrecho(v, t) {
    var d, ent, p, r, chave, sprite;
    if (!t) { return null; }
    if (numero(t.larguraMidia, 0) > 0 && numero(t.alturaMidia, 0) > 0) { return { largura: numero(t.larguraMidia, 0), altura: numero(t.alturaMidia, 0) }; }
    d = dimsDeValor(t.resolucao) || dimsDeValor(t.orientacao);
    if (d) { return d; }
    ent = v && t.entradaId ? entradaDe(v, t.entradaId) : null;
    if (ent && ent.manifesto) {
      p = caminho(ent.manifesto);
      if (!spriteValido(p)) { p = juntar(pastaTrabalho(), p); }
      r = resolucoesDoManifesto(p);
      chave = caminho(t.original).toLowerCase();
      d = r ? (dimsDeValor(r.resol[chave]) || dimsDeValor(r.orient[chave])) : null;
      if (d) { return d; }
    }
    sprite = t.spriteAbs || t.sprite || "";
    return sprite && _dimsSprite[sprite] ? _dimsSprite[sprite] : null;
  }
  /* sem resolução no manifesto: mede a célula do sprite uma vez (assíncrono) e
     refaz no lugar as miniaturas em pé que já estão na tela */
  function medirSprite(sprite, aoMedir) {
    var I = null, img;
    try { I = window.Image || null; } catch (e) { I = null; }
    if (typeof I !== "function" || !sprite || _dimsSprite[sprite]) { return; }
    if (_medindo[sprite]) { _medindo[sprite].push(aoMedir); return; }
    _medindo[sprite] = [aoMedir];
    try {
      img = new I();
      img.onload = function () {
        var w = numero(img.naturalWidth, 0), h = numero(img.naturalHeight, 0), fila = _medindo[sprite] || [], i;
        delete _medindo[sprite];
        if (!(w > 0 && h > 0)) { return; }
        _dimsSprite[sprite] = { largura: w * 3, altura: h * 4 };   // uma célula do mosaico 4×3
        for (i = 0; i < fila.length; i++) { try { fila[i](_dimsSprite[sprite]); } catch (e2) {} }
      };
      img.onerror = function () { delete _medindo[sprite]; };
      img.src = urlArquivo(sprite);
    } catch (e3) { delete _medindo[sprite]; }
  }
  function orientacaoDe(d) {
    if (!d) { return ""; }
    return d.altura > d.largura ? "vertical" : (d.altura === d.largura ? "quadrado" : "horizontal");
  }
  /* pinta o conteúdo da miniatura: deitado = o quadro cobre a caixa (como
     sempre); em pé/quadrado = .tkf2-vert: caixa escura e, dentro, a célula
     inteira na proporção real (span.tkf2-quadro), sem esticar e sem zoom —
     também o placeholder com as iniciais */
  function montarQuadro(no, nome, sprite, d) {
    var orient = orientacaoDe(d), dentro;
    no.textContent = "";
    no.style.backgroundImage = ""; no.style.backgroundSize = ""; no.style.backgroundPosition = "";
    no.className = texto(no.className).replace(/(^|\s)tkf2-(vert|com-quadro)(?=\s|$)/g, "");
    if (orient) { no.setAttribute("data-orientacao", orient); }
    if (orient !== "vertical" && orient !== "quadrado") {
      if (sprite) { pintarQuadro(no, sprite); } else { no.textContent = iniciais(nome); }
      return no;
    }
    no.className += " tkf2-vert";
    dentro = el("span", "tkf2-quadro");
    dentro.setAttribute("aria-hidden", "true");
    dentro.style.aspectRatio = d.largura + " / " + d.altura;
    if (sprite) { pintarQuadro(dentro, sprite); } else { dentro.textContent = iniciais(nome); }
    no.appendChild(dentro);
    return no;
  }
  /* pinta agora e, sem orientação conhecida, mede o sprite e refaz se estiver em pé */
  function quadroDe(v, no, nome, sprite, t) {
    var d = dimensoesDoTrecho(v, t) || (sprite && _dimsSprite[sprite]) || null;
    if (!spriteValido(sprite)) { sprite = ""; }
    montarQuadro(no, nome, sprite, d);
    if (!d && sprite) {
      medirSprite(sprite, function (medida) {
        if (orientacaoDe(medida) !== "horizontal" && conectado(no)) { montarQuadro(no, nome, sprite, medida); }
      });
    }
  }
  function avatar(v, p) {
    var a = el("span", "tkf2-av tkf2-cor-" + corDe(p.id));
    a.setAttribute("aria-hidden", "true");
    if (p.sprite) { quadroDe(v, a, p.nome, p.sprite, p.trecho); } else { a.textContent = iniciais(p.nome); }
    return a;
  }
  /* t = trecho projetado (ou bloco com trechoId); opts.tamanho "g"|"m"|"p";
     opts.clicavel false = span decorativo (lista de citações da conversa).
     Take em pé: .tkf2-vert + data-orientacao, quadro inteiro (wp11). */
  function miniatura(v, t, opts) {
    opts = opts || {};
    var tr = t && t.id ? t : (trechoPorId(v, t && (t.trechoId || t.trecho_id)) || t || {});
    var clicavel = opts.clicavel !== false, tam = opts.tamanho || "g";
    var classe = "tkf2-th tkf2-th-" + tam + " tkf2-cor-" + corDe(tr.pessoaId || tr.pessoa_id || tr.pessoa);
    var no = clicavel ? botao(null, classe, function () { irParaQuadro(v, tr, no); }) : el("span", classe);
    quadroDe(v, no, tr.pessoa, tr.spriteAbs || tr.sprite || "", tr);
    if (clicavel) {
      no.title = "miniatura do take · clique: vai pro quadro no Premiere";
      no.setAttribute("aria-label", texto(tr.pessoa) + ", " + semExtensao(tr.arquivo) + " em " + fmtTc(tr["in"]) + ": ir pro quadro no Premiere");
    } else { no.setAttribute("aria-hidden", "true"); }
    return no;
  }
  function acharClasse(no, classe) {
    var i, achado;
    if (!no) { return null; }
    if ((" " + texto(no.className) + " ").indexOf(" " + classe + " ") >= 0) { return no; }
    for (i = 0; i < (no.children || []).length; i++) { achado = acharClasse(no.children[i], classe); if (achado) { return achado; } }
    return null;
  }
  /* sem ponte, a miniatura toca a fala: o «parar/ouvir» aparece no ▸ ouvir do
     próprio card; fora de card (conversa), num rótulo escondido da lista */
  function rotuloOuvir(v, origem) {
    var art = origem, n = 0, ouvir, solto;
    while (art && n < 8 && !(art.getAttribute && art.getAttribute("data-trecho"))) { art = art.parentNode; n++; }
    ouvir = art && art.getAttribute ? acharClasse(art, "tkf2-ouvir") : null;
    if (ouvir && ouvir._rotulo) { return ouvir._rotulo; }
    if (!v.rotuloSolto || !v.nos || v.rotuloSolto.parentNode !== v.nos.raiz) {
      solto = el("span", "tkf2-rotulo-solto");
      solto.hidden = true;
      if (v.nos && v.nos.raiz) { v.nos.raiz.appendChild(solto); }
      v.rotuloSolto = solto;
    }
    return v.rotuloSolto;
  }
  /* o take no Source Monitor, no trecho exato — o JSX que JÁ existe
     (jsx/takes.jsx::takesAbrirNoSource(caminho, in, out)); sem ponte, toca a fala */
  function irParaQuadro(v, t, origem) {
    var p = VIBE.ponte, alvo, mapa;
    if (!t || !t.id) { return null; }
    if (!p || typeof p.evalJsx !== "function") { try { E().ouvir(t, rotuloOuvir(v, origem)); } catch (e) {} return null; }
    alvo = caminho(t.original);
    mapa = relinks();
    if (mapa[alvo.toLowerCase()]) { alvo = caminho(mapa[alvo.toLowerCase()]); }
    return Promise.resolve(p.evalJsx("takesAbrirNoSource", [alvo, String(numero(t["in"], 0)), String(numero(t.out, 0))])).then(function (raw) {
      var msg = texto(raw);
      if (/^ERRO offline/i.test(msg)) { toast("Não achei o arquivo deste take no disco: " + msg.replace(/^ERRO offline:\s*/i, ""), "erro"); return false; }
      if (/^ERRO/i.test(msg)) { toast(msg.replace(/^ERRO[: ]*/i, ""), "erro"); return false; }
      toast("no Source Monitor — no trecho desta fala", "ok");
      return true;
    }, function (e) { erro(e); return false; });
  }

  // ---------------------------------------------------------------- card
  function perfilDaTela() {
    try { return IA() && IA().perfil ? texto(IA().perfil()) : ""; } catch (e) { return ""; }
  }
  /* mockup .card: miniatura grande · corpo (meta · texto limpo · contexto · ações) */
  function card(v, t) {
    var est = estadoNarrativa(t.id), n = v.roteiro[t.id], aberto = !!v.finos[t.id];
    var art = el("article", "tkf-card fala-bloco tkf2-card" + (t.escolhido ? " escolhido" : "") + (v.destaque === t.id ? " destaque" : "") +
      (est === "obrigatoria" ? " obrig" : "") + (est === "fora" ? " fora" : "") + (n != null ? " no-roteiro" : "") + (aberto ? " fino-aberto" : ""));
    art.setAttribute("data-trecho", t.id);
    art.appendChild(miniatura(v, t, { tamanho: "g" }));
    var corpoCard = el("div", "tkf2-corpo");
    corpoCard.appendChild(meta(v, t, n));
    // o texto: limpo, com os vícios riscados discretos; com ⋯ aberto, o editor por palavra no lugar
    if (aberto && t.palavras && t.palavras.length) {
      corpoCard.appendChild(E().palavras(t, function (patch) { L().decidir(t.id, patch, refDe(t)); }, { perfil: perfilDaTela() }));
    } else if (aberto) {
      corpoCard.appendChild(E().textoSimples(t.texto, v.filtros.busca));
    } else {
      corpoCard.appendChild(textoLimpo(t));
    }
    var ctx = contexto(v, t);
    if (ctx) { corpoCard.appendChild(ctx); }
    var g = familiaDe(v, t);
    if (g && v.varAbertas[g]) { corpoCard.appendChild(variacoes(v, t, g)); }
    corpoCard.appendChild(acoes(v, t, est));
    if (aberto) { corpoCard.appendChild(fino(v, t)); }
    art.appendChild(corpoCard);
    return art;
  }
  function meta(v, t, n) {
    var m = el("div", "tkf-meta tkf2-meta"), dCheia = t.duracao, dReal = t.duracaoAposCortes;
    m.appendChild(el("span", "tkf2-quem", t.pessoa));
    var tc = el("span", "tkf2-tc", semExtensao(t.arquivo) + " · " + fmtTc(t["in"]) + " · " + fmtSeg(dReal));
    if (Math.abs(dReal - dCheia) >= 0.05) { tc.title = "inteira " + fmtSeg(dCheia) + " · depois dos cortes " + fmtSeg(dReal); }
    m.appendChild(tc);
    if (n != null) { m.appendChild(el("span", "tkf2-tag tkf2-tag-rot", "no roteiro · " + n)); }
    if (t.escolhido) { m.appendChild(el("span", "tkf2-tag tkf2-tag-esc", "escolhida")); }
    if (recuperada(t)) { m.appendChild(el("span", "tkf2-tag tkf2-tag-rec", "recuperada")); }
    if (t.score != null) {
      var nota = Math.round(numero(t.score, 0)), chip = el("span", "tkf2-nota" + (nota >= NOTA_FORTE ? " forte" : "") + (t.scoreFonte === "ia" ? " ia" : ""), nota);
      chip.title = "nota " + nota + " de 100 · " + (t.scoreFonte === "ia" ? "da IA" : "heurística") + (t.motivo ? " · " + t.motivo : "");
      m.appendChild(chip);
    }
    return m;
  }
  /* o motor não grava ainda «o motor antigo tinha descartado»: vale a marca
     recuperada (projeção/decisão) ou o motivoPilha que fala em recuperar */
  function recuperada(t) {
    if (t.pilha !== "ouro") { return false; }
    return !!(t.recuperada || (t.decisao && t.decisao.recuperada) || /recuper|resgat|antigo/i.test(texto(t.motivoPilha)));
  }
  /* mockup .tx + .v: o texto limpo; o que sai do corte (riscado à mão ou vício
     do perfil) aparece riscado discreto com o tipo no title; o marcador fica */
  function textoLimpo(t) {
    var p = el("p", "tkf2-tx"), palavras = t.palavras || [], perfil = perfilDaTela(), i, w, sai, tipo, span, rot;
    if (!palavras.length) { p.textContent = texto(t.textoLimpo || t.textoEfetivo || t.texto); return p; }
    for (i = 0; i < palavras.length; i++) {
      w = palavras[i] || {};
      tipo = texto(w.vicio_tipo).toLowerCase().replace(/[^a-z0-9_]/g, "");
      sai = !!w.fora || F().vicioNoPerfil(w, perfil, t.perfilLimpeza);
      if (i) { p.appendChild(document.createTextNode(" ")); }
      if (sai) {
        span = el("span", "tkf2-v" + (tipo ? " vicio-" + tipo : "") + (w.fora ? " cortada" : ""), texto(w.word).replace(/^\s+|\s+$/g, ""));
        rot = tipo ? F().rotuloVicio(tipo) : (w.fora ? "riscada" : "vício de fala");
        span.title = rot + (w.fora ? " · fica fora do corte" : " · sai ao tirar os vícios (⋯)");
        p.appendChild(span);
      } else if (w.marcador === true) {
        span = el("span", "tkf2-marc", texto(w.word).replace(/^\s+|\s+$/g, ""));
        span.title = F().rotuloVicio(tipo || "marcador") + " · fica no texto";
        p.appendChild(span);
      } else {
        p.appendChild(document.createTextNode(texto(w.word).replace(/^\s+|\s+$/g, "")));
      }
    }
    return p;
  }
  /* «dita 3 vezes · esta é a melhor (completa) · ver as outras 2» / recuperada */
  function contexto(v, t) {
    var g = familiaDe(v, t), outros, linha, frase, motivo;
    if (g) {
      outros = v.fam.membros[g].length - 1;
      motivo = texto(t.variante && t.variante.motivo);
      frase = "dita " + t.varianteDe + " vezes · " + (t.escolhido && !t.melhorDoGrupo ? "você escolheu esta" :
        t.melhorDoGrupo ? "esta é a melhor" + (motivo ? " (" + motivo + ")" : "") : "versão " + t.varianteN);
      linha = el("p", "tkf2-ctx");
      linha.appendChild(el("span", "", frase));
      if (outros > 0) {
        linha.appendChild(botao(v.varAbertas[g] ? "esconder as outras" : (outros === 1 ? "ver a outra" : "ver as outras " + outros), "tkf2-lk",
          function () { v.varAbertas[g] = !v.varAbertas[g]; pintarCorpo(v); }));
      }
      return linha;
    }
    if (recuperada(t) && t.motivoPilha) {
      linha = el("p", "tkf2-ctx");
      linha.appendChild(el("span", "", "o motor antigo tinha descartado (" + texto(t.motivoPilha).replace(/^[^:]*:\s*/, "") + ")"));
      return linha;
    }
    return null;
  }
  /* as outras versões, inline: miniatura · texto · versão/duração/nota · motivo · «usar esta» */
  function variacoes(v, t, g) {
    var caixa = el("div", "tkf2-vars");
    v.fam.membros[g].forEach(function (o) {
      if (o.id === t.id) { return; }
      var linha = el("div", "tkf2-var" + (o.melhorDoGrupo ? " melhor" : ""));
      linha.setAttribute("data-trecho", o.id);
      linha.appendChild(miniatura(v, o, { tamanho: "p" }));
      var txt = el("div", "tkf2-var-txt");
      txt.appendChild(el("span", "tkf2-var-fala", o.textoLimpo || o.textoEfetivo || o.texto));
      txt.appendChild(el("small", "tkf2-var-meta", "versão " + o.varianteN + " · " + fmtTc(o["in"]) + " · " + fmtSeg(o.duracaoAposCortes) +
        (o.score != null ? " · nota " + Math.round(numero(o.score, 0)) : "") + (o.variante && o.variante.motivo ? " · " + o.variante.motivo : "")));
      linha.appendChild(txt);
      var ouvirV = botaoIcone("▸", "ouvir", "tkf2-tg tkf2-ouvir", null);
      ouvirV.addEventListener("click", function () { E().ouvir(o, ouvirV._rotulo); });
      linha.appendChild(ouvirV);
      linha.appendChild(botao("usar esta", "tkf2-lk tkf2-usar", function () { usarVersao(v, o, g); }));
      caixa.appendChild(linha);
    });
    return caixa;
  }
  /* trocar a escolhida da família = UMA decidirLote: escolhido na nova (herda
     a posição no rodapé), fora da escolha na(s) antiga(s) */
  function usarVersao(v, nova, g) {
    var antiga = v.fam.principal[g], itens = [], ordem = null, patch = { escolhido: true }, n = N(), estAntiga;
    v.fam.membros[g].forEach(function (m) {
      if (m.id === nova.id || !(m.escolhido || m.id === antiga.id)) { return; }
      if (m.escolhido && ordem == null && m.ordem != null) { ordem = m.ordem; }
      itens.push({ id: m.id, patch: { escolhido: false }, ref: refDe(m) });
    });
    if (ordem != null) { patch.ordem = ordem; }
    itens.unshift({ id: nova.id, patch: patch, ref: refDe(nova) });
    // a marca ★ da conversa acompanha a troca (a versão antiga não volta sozinha)
    estAntiga = estadoNarrativa(antiga.id);
    if (n && estAntiga === "obrigatoria" && antiga.id !== nova.id) {
      try { n.marcar(nova.id, "obrigatoria"); n.marcar(antiga.id, null); } catch (e) {}
    }
    L().decidirLote(itens);
    toast("Trocada a versão desta fala: vale a versão " + nova.varianteN + ".", "ok");
    return itens;
  }
  /* ★ obrigatória · ✕ fora (só com o falasNarrativa) · ▸ ouvir · ⋯ */
  function acoes(v, t, est) {
    var linha = el("div", "tkf-acoes tkf2-acs"), n = N();
    if (n) {
      var ob = botaoIcone("★", "obrigatória", "tkf2-tg tkf2-ob", function () { marcarNarrativa(v, t, est === "obrigatoria" ? null : "obrigatoria"); });
      ob.setAttribute("aria-pressed", est === "obrigatoria" ? "true" : "false");
      ob.title = "esta fala entra no vídeo";
      var fo = botaoIcone("✕", "fora", "tkf2-tg tkf2-fo", function () { marcarNarrativa(v, t, est === "fora" ? null : "fora"); });
      fo.setAttribute("aria-pressed", est === "fora" ? "true" : "false");
      fo.title = "esta fala não entra no vídeo";
      linha.appendChild(ob); linha.appendChild(fo);
    }
    var ouvir = botaoIcone("▸", "ouvir", "tkf2-tg tkf2-ouvir tkf-ouvir", null);
    ouvir.addEventListener("click", function () { E().ouvir(t, ouvir._rotulo); });
    linha.appendChild(ouvir);
    var aberto = !!v.finos[t.id];
    var mais = botao("⋯", "tkf2-tg tkf2-mais", function () { v.finos[t.id] = !aberto; pintarCorpo(v); });
    mais.title = "ajuste fino: riscar palavras, respiros, folga";
    mais.setAttribute("aria-label", "ajuste fino: riscar palavras, respiros, folga");
    mais.setAttribute("aria-expanded", aberto ? "true" : "false");
    linha.appendChild(mais);
    return linha;
  }
  function marcarNarrativa(v, t, estado) {
    var n = N();
    if (!n) { return; }
    n.marcar(t.id, estado);
    agendar();   // o falasNarrativa avisa pela assinatura; sem ela, a lista repinta mesmo assim
  }

  /* ⋯ = o ajuste fino de sempre, dobrado: Escolher · respiros · vícios ·
     favorita · folga in/out · renomear a pessoa (o editor por palavra toma o
     lugar do texto limpo enquanto o bloco está aberto) */
  function fino(v, t) {
    var caixa = el("div", "tkf2-fino"), linha = el("div", "tkf2-fino-acoes"), perfil = perfilDaTela();
    var escolher = botao(t.escolhido ? "Escolhido ✓" : "Escolher", "btn fam-tea btn-mini tkf-escolher" + (t.escolhido ? " on" : ""),
      function () { L().decidir(t.id, { escolhido: !t.escolhido }, refDe(t)); });
    escolher.disabled = !t.runs.length;
    if (escolher.disabled) { escolher.title = "Este trecho ficou sem fala depois dos riscos."; }
    linha.appendChild(escolher);
    var pausas = t.pausas || [], todas = pausas.length > 0, i;
    for (i = 0; i < pausas.length; i++) { if (!pausas[i].cortada) { todas = false; break; } }
    var respiros = botao("tirar respiros" + (todas ? " ✓" : ""), "btn sec btn-mini tkf-toggle" + (todas ? " on" : ""), function () {
      L().decidir(t.id, F().cortarRespiros(t, t.decisao, !todas), refDe(t));
    });
    respiros.disabled = !pausas.length;
    if (respiros.disabled) { respiros.title = "Este trecho não tem pausa marcada."; }
    linha.appendChild(respiros);
    var temVicio = false, algum = false;
    (t.palavras || []).forEach(function (w) { if (F().vicioNoPerfil(w, perfil, t.perfilLimpeza)) { temVicio = true; if (!w.fora) { algum = true; } } });
    var semVicioVivo = temVicio && !algum;
    var vicios = botao("tirar vícios" + (semVicioVivo ? " ✓" : ""), "btn sec btn-mini tkf-toggle" + (semVicioVivo ? " on" : ""), function () {
      L().decidir(t.id, F().riscarVicios(t, t.decisao, algum, perfil || void 0), refDe(t));
    });
    vicios.disabled = !temVicio;
    if (vicios.disabled) { vicios.title = "Este trecho não tem vício de fala marcado."; }
    linha.appendChild(vicios);
    var fav = botao(t.favorito ? "★ favorita" : "☆ favorita", "btn sec btn-mini tkf-estrela" + (t.favorito ? " on" : ""),
      function () { L().decidir(t.id, { favorito: !t.favorito }, refDe(t)); });
    fav.title = t.favorito ? "tirar dos favoritos" : "marcar como favorito";
    linha.appendChild(fav);
    var folgas = el("span", "tkf-folgas");
    folgas.title = "folga no início e no fim, em segundos (± " + FOLGA_MAX.toFixed(1) + ")";
    folgas.appendChild(el("span", "tkf-folgas-lbl", "folga"));
    folgas.appendChild(folga(v, t, "folgaIn", "in"));
    folgas.appendChild(folga(v, t, "folgaOut", "out"));
    linha.appendChild(folgas);
    caixa.appendChild(linha);
    var quem = el("div", "tkf2-fino-pessoa");
    quem.appendChild(el("span", "tkf2-fino-lbl", "pessoa"));
    quem.appendChild(pessoa(v, t));
    quem.appendChild(el("span", "tkf2-fino-dica", "clique numa palavra para riscar · ∿ corta a pausa"));
    caixa.appendChild(quem);
    return caixa;
  }
  function folga(v, t, chave, rotulo) {
    var caixa = el("span", "tkf-folga");
    caixa.appendChild(el("span", "tkf-folga-lbl", rotulo));
    var inp = campo("number", "fx-input tkf-num", numero(t[chave], 0).toFixed(1));
    inp.step = "0.1"; inp.min = String(-FOLGA_MAX); inp.max = String(FOLGA_MAX);
    inp.title = (chave === "folgaIn" ? "folga no início" : "folga no fim") + ", em segundos (± " + FOLGA_MAX.toFixed(1) + ")";
    inp.setAttribute("aria-label", chave);
    inp.setAttribute("data-foco", "folga:" + t.id + ":" + chave);
    inp.addEventListener("change", function () {
      var val = Math.max(-FOLGA_MAX, Math.min(FOLGA_MAX, Math.round(numero(inp.value, 0) * 10) / 10)), patch = {};
      patch[chave] = val;
      L().decidir(t.id, patch, refDe(t));
    });
    caixa.appendChild(inp);
    return caixa;
  }
  function pessoa(v, t) {
    if (v.pessoaEditando === t.pessoaId + "@" + t.id) {
      var inp = campo("text", "fx-input tkf-pessoa-input", t.pessoa);
      inp.setAttribute("aria-label", "nome da pessoa");
      inp.setAttribute("data-foco", "pessoa:" + t.pessoaId + "@" + t.id);
      inp.addEventListener("blur", aoSairDoCampo(v));
      function gravar() {
        v.pessoaEditando = "";
        L().renomearPessoa(t.pessoaId, inp.value);
        pintar();
      }
      inp.addEventListener("change", gravar);
      inp.addEventListener("keydown", function (ev) { if (ev && ev.key === "Enter") { gravar(); } if (ev && ev.key === "Escape") { v.pessoaEditando = ""; pintar(); } });
      return inp;
    }
    var b = botao(t.pessoa, "btn sec btn-mini tkf-pessoa", function () { v.pessoaEditando = t.pessoaId + "@" + t.id; pintar(); });
    b.title = "clique para renomear esta pessoa em toda a aba";
    return b;
  }

  // ---------------------------------------------------------------- rodapé
  function portaST() {
    var ST = VIBE.sequenciaTrabalho;
    return !!(ST && typeof ST.garantirParaMusica === "function" && typeof ST.ehST === "function" && typeof ST.ehDecupagem === "function");
  }
  function escolhidosDe(v) {
    var esc = v.todos.filter(function (t) { return t.escolhido; });
    esc.sort(function (a, b) {
      var oa = a.ordem == null ? 1e9 : a.ordem, ob = b.ordem == null ? 1e9 : b.ordem;
      return (oa - ob) || (a["in"] - b["in"]);
    });
    return esc;
  }
  /* O dock dos Escolhidos é sticky no fim da FALAS. Enquanto FLUTUA (o fim da
     lista está fora da tela) é UMA linha: contagem · CTA · «mostrar a lista».
     Quando ASSENTA no lugar dele (o sentinela .tkf-fim entra na tela) abre:
     lista com ▲▼ «tirar», CTA com a frase de contexto embaixo e a nota. O
     usuário manda por cima: «mostrar/esconder a lista» fixa a escolha
     (listaDobrada true/false; null = automático). */
  function listaVisivel(v) {
    if (v.listaDobrada === true) { return false; }
    if (v.listaDobrada === false) { return true; }
    return !!v.assentado;
  }
  function botaoDobra(v, mostrando) {
    var b = botao(mostrando ? "esconder a lista" : "mostrar a lista", "btn sec btn-mini tkf-rodape-dobra",
      function () { v.listaDobrada = mostrando; pintarRodape(v); });
    b.setAttribute("aria-expanded", mostrando ? "true" : "false");
    return b;
  }
  function pintarRodape(v) {
    if (!v || !v.nos || !v.nos.rodape || !v.nos.rodape.parentNode) { return; }
    v.nos.rodape = trocarNo(v.nos.raiz, v.nos.rodape, rodape(v, v.todos));
    ajustarFolga(v);
  }
  function assentar(v, sim) {
    sim = !!sim;
    if (v.assentado === sim) { ajustarFolga(v); return; }
    v.assentado = sim;
    pintarRodape(v);
  }
  /* flutuando: o corpo ganha folga embaixo = altura real do dock, pro último
     card nunca ficar por baixo dele; assentado: o dock está no lugar, sem folga */
  function ajustarFolga(v) {
    var corpo = v.nos && v.nos.corpo, rod = v.nos && v.nos.rodape, h = 0;
    if (!corpo || !corpo.style) { return; }
    if (!v.assentado && rod && typeof rod.getBoundingClientRect === "function") {
      try { h = Math.round(numero(rod.getBoundingClientRect().height, 0)); } catch (e) { h = 0; }
    }
    corpo.style.paddingBottom = h > 0 ? h + "px" : "";
  }
  function observarFim(v) {
    var fim = v.nos && v.nos.fim, IO = null;
    if (!fim) { return; }
    if (!v.observador) {
      try { IO = window.IntersectionObserver || null; } catch (e) { IO = null; }
      if (typeof IO !== "function") { return; }
      try {
        v.observador = new IO(function (entradas) {
          var ultima = entradas && entradas.length ? entradas[entradas.length - 1] : null;
          if (!ultima || _vivo !== v) { return; }
          assentar(v, !!ultima.isIntersecting);
        });
      } catch (e2) { v.observador = null; return; }
    }
    try { v.observador.observe(fim); } catch (e3) {}
    v.observado = fim;
  }
  function pararDeObservar(v, desligar) {
    if (!v || !v.observador) { return; }
    try { if (v.observado) { v.observador.unobserve(v.observado); } } catch (e) {}
    v.observado = null;
    if (desligar) { try { v.observador.disconnect(); } catch (e2) {} v.observador = null; }
  }
  function rodape(v, todos) {
    var esc = escolhidosDe(v), dur = 0, aberto = listaVisivel(v);
    esc.forEach(function (t) { dur += t.duracaoAposCortes; });
    var box = el("div", "tkf-rodape" + (esc.length ? " com-escolhidos" : "") + (aberto ? " aberto" : " compacto"));
    var conta = el("span", "fala-escolhidos-conta", "Escolhidos (" + esc.length + " · " + fmtDur(dur) + ")");
    var porta = portaST(), enviar = botao("enviar para a sequência de trabalho", "btn cta fam-tea tkf-enviar", function () { enviarParaST(v); });
    enviar.disabled = !porta || !esc.length || v.enviando;
    var frase = "";
    if (!porta) { frase = FRASE_SEM_PORTA; }
    else if (!esc.length) { frase = "escolha trechos para enviar"; }
    else if (v.enviando) { frase = "enviando…"; }
    else { frase = fraseTrabalho(); }
    v.controleEnviar = { disabled: enviar.disabled, frase: frase };
    if (!aberto) {
      // flutuando: uma linha só — o motivo de um botão apagado ainda aparece
      var linha = el("div", "tkf-rodape-linha");
      linha.appendChild(conta);
      linha.appendChild(enviar);
      if (enviar.disabled) { linha.appendChild(el("span", "tkf-frase", frase)); }
      if (esc.length) { linha.appendChild(botaoDobra(v, false)); }
      box.appendChild(linha);
      return box;
    }
    var cab = el("div", "tkf-rodape-cab");
    cab.appendChild(conta);
    if (esc.length) { cab.appendChild(botaoDobra(v, true)); }
    box.appendChild(cab);
    if (esc.length) {
      var lista = el("ol", "tkf-escolhidos");
      esc.forEach(function (t, i) {
        var li = el("li", "tkf-escolhido"), txt = el("span", "tkf-escolhido-txt");
        txt.appendChild(el("span", "tkf-escolhido-quem", (i + 1) + ". " + t.pessoa + " · " + t.arquivo));
        txt.appendChild(el("span", "tkf-escolhido-frase", t.textoEfetivo.length > 60 ? t.textoEfetivo.slice(0, 57) + "…" : t.textoEfetivo));
        txt.appendChild(el("span", "tkf-escolhido-dur", fmtDur(t.duracaoAposCortes)));
        li.appendChild(txt);
        var cima = botao("▲", "btn sec btn-mini tkf-seta", function () { mover(esc, i, -1); });
        var baixo = botao("▼", "btn sec btn-mini tkf-seta", function () { mover(esc, i, 1); });
        cima.disabled = i === 0; baixo.disabled = i === esc.length - 1;
        cima.title = "subir"; baixo.title = "descer";
        li.appendChild(cima); li.appendChild(baixo);
        li.appendChild(botao("tirar", "btn sec btn-mini tkf-tirar", function () { L().decidir(t.id, { escolhido: false }, refDe(t)); }));
        lista.appendChild(li);
      });
      box.appendChild(lista);
    }
    var acoes = el("div", "tkf-acoes tkf-rodape-acoes");
    acoes.appendChild(enviar);
    acoes.appendChild(el("span", "tkf-frase", frase));
    box.appendChild(acoes);
    box.appendChild(el("div", "tkf-alimenta", "também alimentam: Diretor IA · resumo · narração"));
    return box;
  }
  function fraseTrabalho() {
    try {
      var ST = VIBE.sequenciaTrabalho, ctx = VIBE.sequenceContext && VIBE.sequenceContext.atual && VIBE.sequenceContext.atual();
      if (ST && ST.fraseTrabalho && ctx && ctx.sequenceID) { return texto(ST.fraseTrabalho(ctx.sequenceID)); }
    } catch (e) {}
    return "";
  }
  function mover(esc, i, delta) {
    var j = i + delta, ids = esc.map(function (t) { return t.id; }), tmp;
    if (j < 0 || j >= ids.length) { return; }
    tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    L().reordenar(ids);
  }

  // ------------------------------------------------ enviar para a ST (§4.6)
  function relinks() {
    try { return (((VIBE.ponte.lerMemoria() || {}).falaRelinks || {}).porCaminho) || {}; } catch (e) { return {}; }
  }
  /* PURO: trechos projetados (na ordem) + playhead → plano de editarInserirFalas */
  function planoInsercao(lista, playhead, mapaRelink) {
    var cursor = Math.max(0, numero(playhead, 0)), out = [], i, t, k, runs, p;
    mapaRelink = mapaRelink || {};
    for (i = 0; i < (lista || []).length; i++) {
      t = lista[i];
      p = caminho(t.original);
      if (mapaRelink[p.toLowerCase()]) { p = caminho(mapaRelink[p.toLowerCase()]); }
      if (!p || !(t.out > t["in"])) { continue; }
      runs = t.runs && t.runs.length ? t.runs : [{ "in": t["in"], out: t.out, texto: t.textoEfetivo || t.texto }];
      for (k = 0; k < runs.length; k++) {
        if (!(runs[k].out > runs[k]["in"])) { continue; }
        out.push({ id: t.id + "::run" + k, t: cursor, path: p, "in": runs[k]["in"], out: runs[k].out,
          midia: t.midia || "video", texto: runs[k].texto, arquivo: t.arquivo });
        cursor += runs[k].out - runs[k]["in"];
      }
    }
    return out;
  }
  function validarResposta(r, total) {
    r = r || {};
    var numeros = [Number(r.total), Number(r.inseridos), Number(r.jaInseridos), Number(r.falharam)], i;
    for (i = 0; i < numeros.length; i++) {
      if (!isFinite(numeros[i]) || numeros[i] < 0 || Math.floor(numeros[i]) !== numeros[i]) {
        throw new Error("O Premiere não confirmou quantos trechos entraram.");
      }
    }
    if (Number(r.schema) !== 1 || numeros[0] !== total || numeros[1] + numeros[2] + numeros[3] !== total) {
      throw new Error("A confirmação da timeline não bate com os trechos escolhidos.");
    }
    var trilhas = [], i, tr;
    for (i = 0; i < (F().ehLista(r.trilhas) ? r.trilhas.length : 0); i++) {
      tr = r.trilhas[i] || {};
      tr = (tr.v ? "V" + tr.v + "/" : "") + "A" + tr.a;
      if (trilhas.indexOf(tr) < 0) { trilhas.push(tr); }
    }
    return { total: numeros[0], inseridos: numeros[1], jaInseridos: numeros[2], falharam: numeros[3],
      consertados: numero(r.consertados, 0), vinculados: numero(r.vinculados, 0), trilhas: trilhas,
      detalhe: r.falhas && r.falhas[0] && r.falhas[0].motivo ? String(r.falhas[0].motivo) : "" };
  }
  function enviarParaST(v) {
    var ST = VIBE.sequenciaTrabalho, esc = escolhidosDe(v);
    if (!portaST()) { toast(FRASE_SEM_PORTA, "info"); return null; }
    if (!esc.length) { toast("Escolha trechos antes de enviar.", "info"); return null; }
    v.enviando = true; pintar();
    var alvo = null, total = 0;
    return VIBE.sequenceContext.capturar("Falas ▸ enviar").then(function (ctx) {
      return ST.garantirParaMusica(ctx, { motivo: "falas" }).then(function (r) {
        r = r || {};
        if (r.cancelado || !r.st || !r.st.id) { throw new Error("__cancelado__"); }
        if (ST.ehDecupagem(r.st) || !ST.ehST(r.st.id)) {
          throw new Error("Esta é uma sequência de decupagem («" + texto(r.st.nome) + "») — as falas só entram na sequência de trabalho.");
        }
        alvo = r.st;
        var playhead = texto(ctx.sequenceID) === texto(r.st.id) ? ctx.playhead_s : 0;
        var plano = planoInsercao(esc, playhead, relinks());
        if (!plano.length) { throw new Error("Nenhum trecho válido foi escolhido."); }
        total = plano.length;
        return VIBE.ponte.evalJsx("editarInserirFalas", [JSON.stringify(plano), r.st.id]);
      });
    }).then(function (raw) {
      var r = validarResposta(VIBE.ponte.jsonDe(raw), total), n = r.inseridos + r.jaInseridos;
      toast((n === 1 ? "Entrou " : "Entraram ") + n + " de " + total + plural(total, " trecho", " trechos") +
        " em «" + texto(alvo.nome) + "»" + (r.trilhas.length ? " (" + r.trilhas.join(", ") + ", sem cortar nada)" : "") +
        (r.consertados ? " · " + r.consertados + (r.consertados === 1 ? " completado" : " completados") : "") +
        (r.jaInseridos ? " · " + r.jaInseridos + (r.jaInseridos === 1 ? " já estava lá, sem duplicar" : " já estavam lá, sem duplicar") : "") +
        (r.falharam ? " · " + r.falharam + (r.falharam === 1 ? " falhou" : " falharam") : "") +
        (r.detalhe ? " · " + r.detalhe : "") + "." + (r.inseridos ? " Ctrl+Z desfaz." : ""),
        n === total ? "ok" : "info");
      v.enviando = false; v.ultimoEnvio = { st: alvo, total: total, inseridos: r.inseridos, jaInseridos: r.jaInseridos, falharam: r.falharam };
      pintar();
      return v.ultimoEnvio;
    })["catch"](function (e) {
      v.enviando = false;
      var msg = String((e && e.message) || e || "");
      if (msg === "__cancelado__") { toast("Nada foi mexido.", "info"); pintar(); return null; }
      msg = msg.replace(/^ERRO[: ]*/i, "");
      if (/mídia não encontrada|caminho conferido/i.test(msg)) { localizarArquivoDaFalha(v, msg); return null; }
      v.ultimoErro = msg; pintar(); toast(msg, "erro");
      return null;
    });
  }
  function localizarArquivoDaFalha(v, mensagem) {
    var achou = /caminho conferido:\s*(.+?)(?:\s+·|$)/i.exec(String(mensagem || "")), antigo = caminho(achou && achou[1]);
    if (!VIBE.ui || !VIBE.ui.modal) { pintar(); toast(mensagem, "erro"); return; }
    VIBE.ui.modal({
      titulo: "Mídia da fala",
      corpo: "O caminho conferido foi " + (antigo || "o endereço salvo") + ". Mostre onde este arquivo está agora.",
      ok: "Localizar arquivo", cancelar: "Agora não", familia: "tea",
      aoOk: function () {
        escolherArquivo("video/*,audio/*", function (novo) {
          var mapa = {};
          mapa[antigo.toLowerCase()] = novo;
          try { VIBE.ponte.salvarMemoria({ falaRelinks: { porCaminho: mapa } }); } catch (e) {}
          enviarParaST(v);
        });
      },
      aoCancelar: function () { pintar(); }
    });
  }

  // ---------------------------------------------------------------- focarTrecho
  /* rola até o card e realça; se a lista não está na tela, abre a FALAS nele
     (abrirEm). Dobra, família de retakes e filtros que o escondem abrem sozinhos. */
  function focarTrecho(trechoId) {
    var v = _vivo, id = texto(trechoId);
    if (!id) { return false; }
    if (!v || !conectado(v.host)) { abrirEm({ trechoId: id }); return false; }
    v.destaque = id; v.rolarPara = id; v.revelar = id;
    pintar();
    return !!acharCard(v.host, id);
  }

  // ---------------------------------------------------------------- estado (CDP)
  function estado() {
    var v = _vivo;
    if (!v) { return { aba: "falas", montada: false }; }
    return {
      aba: "falas", montada: true, vazio: v.vazio, ultimoErro: v.ultimoErro,
      filtros: copiar(v.filtros), ordenar: v.ordenar,
      listaDobrada: v.listaDobrada, assentado: !!v.assentado, listaVisivel: listaVisivel(v),
      entradas: (v.entradas || []).map(function (e) { return { id: e.id, tipo: e.tipo, estado: e.estado, rotulo: e.rotulo, erro: e.erro }; }),
      trechos: (v.todos || []).map(function (t) {
        return { id: t.id, arquivo: t.arquivo, pessoa: t.pessoa, pilha: t.pilha, escolhido: t.escolhido, ordem: t.ordem,
          favorito: t.favorito, textoEfetivo: t.textoEfetivo, duracaoAposCortes: t.duracaoAposCortes, estado: t.estado,
          runs: t.runs.length, folgaIn: t.folgaIn, folgaOut: t.folgaOut };
      }),
      visiveis: (v.visiveis || []).length,
      lista: copiar(v.partes || null), mostrarTudo: !!v.mostrarTudo,
      conversa: !!v.conversa, narrativa: !!N(), ranque: copiar(v.ranque),
      escolhidos: escolhidosDe(v).map(function (t) { return t.id; }),
      orfas: (v.orfas || []).length,
      controles: { enviar: v.controleEnviar || { disabled: true, frase: "" }, portaST: portaST() },
      ultimoEnvio: v.ultimoEnvio || null
    };
  }

  function registrar() {
    try {
      if (VIBE.takesResumo && VIBE.takesResumo.registrarSubAba) {
        VIBE.takesResumo.registrarSubAba({ id: "falas", rotulo: "FALAS", contar: contar, montar: montar, desmontar: desmontar });
        return true;
      }
    } catch (e) {}
    return false;
  }

  VIBE.takesFalas = {
    abrirEm: abrirEm, focarTrecho: focarTrecho, estado: estado, contar: contar,
    _montar: montar, _desmontar: desmontar, _pintar: pintar, _registrar: registrar,
    // testes/CDP: simula o sentinela do fim entrando (true) ou saindo (false) da tela
    _assentar: function (sim) { if (_vivo) { assentar(_vivo, sim); } return _vivo ? !!_vivo.assentado : null; },
    // fala 2.0: portas puras (testes/conversa) — impressão dos textos (= heuristica.impressao_textos) e iniciais
    _impressaoTextos: impressaoTextos, _iniciais: iniciais,
    planoInsercao: planoInsercao, validarResposta: validarResposta, enviar: function () { return _vivo ? enviarParaST(_vivo) : null; },
    FRASE_SEM_PORTA: FRASE_SEM_PORTA, FRASE_VAZIO: FRASE_VAZIO, NOTA_FORTE: NOTA_FORTE, LIMITE_FORTES: LIMITE_FORTES
  };
  registrar();
})();
