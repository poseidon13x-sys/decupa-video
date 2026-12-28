/* DECUPA.VIDEO v4 — produzir-resumo.js
   Etapa 7 «Resumo do evento» da aba «Produzir»: o elo da linha que GERA a
   interpretação escrita do evento. O texto pronto continua morando na sub-aba
   «Resumo do evento» da aba Takes — esta etapa mostra o estado, dispara por
   clique e aponta pra lá.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.7 (a tabela dos 7 estados), §3.1,
   §3.4, §4.2 e §5 item 33; FEATURE-RESUMO-EVENTO.md §9 (EMENDA) e §7.5;
   DECISOES.md decisão 26.d (e 27).

   FATIA F4.7. O que este módulo carrega:
     - plugue MAGRO sobre o motor que já vive em takes-resumo.js: o pytest
       pina que o CLI do resumo tem UM call site (o motor). A etapa fala com
       ele só pelas portas — gerar/cancelar (os gestos), geracao (a janela pro
       singleton), assinarGeracao (as notícias), takesNoDisco (o material sem a
       aba Takes montada) e abrirNoResumo (a sub-aba certa) — e nunca abre um
       segundo caminho pro Python nem pro disco;
     - NENHUMA memória nova: a verdade é analise/resumo-evento.json (lida pelo
       motor) + o singleton de geração de lá. Em RAM só o «ok assim» da sessão
       — igual à sub-aba;
     - decisão 26.d: NADA dispara sozinho. iniciar() lê e publica; quem gera é
       o clique do editor. A checkbox da FILA é da F5, fora desta fatia;
     - decisão 20: takes novos viram SUGESTÃO 💡 numa etapa que continua VERDE
       (sugestão nunca rebaixa) — anúncio e sugestão, nunca gate. Nem a chave
       ausente trava nada: o resumo que já existe segue anunciado;
     - «ver na aba Takes» é a ÚNICA navegação da etapa (o resultado mora lá de
       verdade, §2.7): abrirNoResumo() arma a sub-aba certa e o VIBE.nav leva
       pra aba Takes. O atalho do estado vazio abre a etapa 3 da MESMA linha
       (VIBE.produzir.abrirEtapa), sem navegar (R13);
     - sem hook recolher DE PROPÓSITO: a etapa não pendura áudio nem tela
       profunda, e recolher jamais cancelaria a geração — ela é do singleton
       do takes-resumo e sobrevive à aba (como o parar() daqui também respeita). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var CHAVE_IA = "OPENROUTER_API_KEY";     // a mesma chave do Diretor

  // A copy da tabela da §2.7 (gramática da decisão 20; PT-BR leigo).
  var VAZIO_T = "Ainda não há takes decupados.";
  var VAZIO_D = "O resumo nasce da decupagem — quando ela rodar, ele aparece aqui.";
  var VAZIO_ACAO = "ir para a Decupagem";
  var GERAR = "Gerar resumo deste acervo";
  var GERANDO_T = "Lendo seus takes…";
  var CANCELAR = "cancelar";
  var PRONTO_T = "✓ Resumo do evento pronto";
  var PRONTO_D = "o texto, com as citações clicáveis, mora na aba Takes";
  var PRONTO_LINHA = "pronto · o texto mora na aba Takes";
  var VER_NA_TAKES = "ver na aba Takes";
  var REGERAR = "refazer resumo";
  var OK_ASSIM = "ok assim";
  var SEM_CHAVE =
    "O resumo usa a mesma IA do Diretor e precisa da chave OPENROUTER_API_KEY.";
  var ABRIR_AJUSTES = "abrir Ajustes";
  var FALHOU_T = "Não consegui gerar o resumo agora";
  var FALHOU_PADRAO = "a IA não respondeu desta vez.";
  var FALHOU_MD = "O resumo anterior continua inteiro na aba Takes — falha " +
    "não apaga nada.";
  var TENTAR = "tentar de novo";

  // ---------------------------------------------------------------- atalhos
  function str(v) { return v == null ? "" : String(v); }
  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function plural(n, um, muitos) {
    return String(n) + " " + (Number(n) === 1 ? um : muitos);
  }

  // ---------------------------------------------------------------- estado
  // Só o que é da SESSÃO: o «ok assim» que descarta a sugestão (igual à
  // sub-aba). Erro, progresso e resultado moram no singleton do motor —
  // duas cópias deles seria a linha mostrando uma coisa e a sub-aba outra.
  function estadoInicial() { return { okAssim: false, acervo: "" }; }
  var estado = estadoInicial();
  var _iniciado = false, _largarLinha = null, _largarMotor = null;
  var _sincronizando = false;
  function dados() { return copia(estado); }

  // ------------------------------------------------------------- as portas
  function motor() { return VIBE.takesResumo || null; }
  function pasta() {
    try {
      if (VIBE.ponte && VIBE.ponte.pastaTrabalho) {
        return str(VIBE.ponte.pastaTrabalho() || "");
      }
    } catch (e) {}
    return "";
  }
  function temChaveDaIA() {
    try {
      if (VIBE.ajustes && VIBE.ajustes.lerChave) {
        return !!VIBE.ajustes.lerChave(CHAVE_IA);
      }
    } catch (e) {}
    return true;   // sem como conferir, o painel não acusa o editor de nada
  }
  function acervos() {
    var m = motor(), lista = [], out = [], i;
    try { lista = m && m.acervosDaPasta ? m.acervosDaPasta(pasta()) || [] : []; }
    catch (e) { lista = []; }
    for (i = 0; i < lista.length; i++) {
      out.push(str(lista[i] && lista[i].nome != null ? lista[i].nome : lista[i]));
    }
    return out;
  }
  function acervoAtual() {
    var lista = acervos();
    if (!estado.acervo && lista.length) { estado.acervo = lista[0]; }
    return estado.acervo;
  }
  function selecionarAcervo(nome) {
    estado.acervo = str(nome);
    estado.okAssim = false;
    publicar();
    return dados();
  }

  // ------------------------------------------------------- a foto da etapa
  // Tudo DERIVADO na hora, das fontes do motor: o singleton (geracao), o
  // disco (ler, via motor) e os manifests (takesNoDisco). Quem decide qual
  // dos 7 estados vale é o MESMO estado() da sub-aba — uma régua só.
  function contexto() {
    var m = motor(), p = pasta(), acervo = acervoAtual(), listaAcervos = acervos();
    var vazio = { estado: "sem-decupagem", takes: 0, novos: 0,
      progresso: "", k: 0, n: 0, erro: "", temMd: false };
    if (!m || !m.estado) { return vazio; }
    var g, takes, dado, saida, qual, novos = 0;
    try { g = m.geracao(p, acervo); }
    catch (e) { g = { rodando: false, progresso: "", k: 0, n: 0, saida: null }; }
    saida = g.saida || null;
    try { takes = m.takesNoDisco(p, acervo) || []; } catch (e2) { takes = []; }
    // o resultado da última rodada manda; sem ele, vale o disco (a mesma
    // precedência do carregar() da sub-aba). Falha nunca apaga o que existe.
    dado = saida && saida.dados ? saida.dados : null;
    if (!dado) {
      try { dado = m.ler(p, acervo); } catch (e3) { dado = null; }
    }
    qual = m.estado({
      takes: takes, dados: dado, gerando: g.rodando,
      semChave: !!(saida && saida.semChave),
      erro: (saida && saida.erro) || "",
      okAssim: estado.okAssim, temChave: temChaveDaIA()
    });
    if (qual === "desatualizado") {
      try { novos = m.novosDesde(dado && dado.assinatura, takes); } catch (e4) {}
    }
    return { estado: qual, takes: takes.length, novos: novos,
      acervo: acervo, acervos: listaAcervos,
      progresso: g.progresso, k: g.k, n: g.n,
      erro: (saida && saida.erro) || "", temMd: !!(dado && dado.md) };
  }

  // Os 7 estados da §2.7 traduzidos pros 6 da linha (§3.1). A sugestão NUNCA
  // rebaixa: «desatualizado» segue verde, com o 💡 no resumo da linha.
  var LINHA = { "sem-decupagem": "aberto", "sem-resumo": "aberto",
    "sem-chave": "aberto", gerando: "rodando", falhou: "falhou",
    pronto: "verde", desatualizado: "verde" };
  // Hook da FILA (F5a, anti-briga de fonte única): o elo resumo da FILA
  // AUTOMATIZADA roda numa corrente destacada — não passa pelo singleton do
  // takes-resumo. A linha deriva «rodando» pela porta única do dono do modo
  // FILA (VIBE.produzirFila.etapaRodando(), que só responde com plano vivo);
  // o anti-laço é o sincronizar de sempre, que só republica quando mudou.
  function resumindoNaFila() {
    try {
      if (VIBE.produzirFila && VIBE.produzirFila.etapaRodando) {
        return VIBE.produzirFila.etapaRodando() === "resumo";
      }
    } catch (e) {}
    return false;
  }
  function estadoDaLinha(ctx) {
    if (resumindoNaFila()) { return "rodando"; }
    return LINHA[ctx.estado] || "aberto";
  }
  function resumoDaLinha(ctx) {
    if (ctx.estado === "pronto") { return PRONTO_LINHA; }
    if (ctx.estado === "desatualizado") {
      return "💡 " + plural(ctx.novos, "take novo", "takes novos") + " desde o resumo";
    }
    return "";
  }

  function publicarCom(ctx) {
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("resumo",
          { estado: estadoDaLinha(ctx), resumo: resumoDaLinha(ctx) });
      }
    } catch (e) {}
  }
  function publicar() { publicarCom(contexto()); }
  // O material desta etapa muda por fora dela: a decupagem termina e há takes
  // novos no disco, ou a geração foi disparada pela própria sub-aba da Takes.
  // A cada publicação da linha, a etapa confere a própria foto e só republica
  // quando estado/resumo mudaram DE VERDADE — senão publicar↔repintar vira
  // laço (o mesmo anti-laço do sincronizar da etapa 6).
  function sincronizar(st) {
    if (_sincronizando) { return; }
    var meu = ((st || {}).etapas || {}).resumo || {};
    var ctx = contexto();
    if (str(meu.estado) === estadoDaLinha(ctx) &&
        str(meu.resumo) === resumoDaLinha(ctx)) { return; }
    _sincronizando = true;
    try { publicarCom(ctx); } finally { _sincronizando = false; }
  }
  // A notícia do motor (começou, PROGRESS, terminou, falhou, recado). Rodada
  // nova = material novo pedido: o «ok assim» da sessão sai de cena, como o
  // recarregar() da sub-aba também zera o dela.
  function aoNoticia() {
    estado.okAssim = false;
    publicar();
  }

  // ------------------------------------------------------------- ações
  function gerar(forcar) {
    var m = motor();
    if (m && m.gerar) {
      try { m.gerar(pasta(), acervoAtual(), !!forcar); } catch (e) {}
    }
    publicar();
    return dados();
  }
  function cancelar() {
    var m = motor();
    if (m && m.cancelar) {
      try { m.cancelar(); } catch (e) {}
    }
    return dados();
  }
  function okAssim() {
    estado.okAssim = true;
    publicar();
    return dados();
  }
  // O ponteiro pro objeto de verdade: arma a sub-aba «Resumo do evento» e leva
  // pra aba Takes — a ÚNICA navegação desta etapa.
  function verNaTakes() {
    var m = motor();
    try {
      if (m && m.abrirNoResumo) { m.abrirNoResumo(acervoAtual()); }
    } catch (e) {}
    try {
      if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("takes"); }
    } catch (e2) {}
    return dados();
  }
  // O atalho do estado vazio: outra etapa da MESMA linha, não outra aba (R13).
  function irParaDecupagem() {
    try {
      if (VIBE.produzir && VIBE.produzir.abrirEtapa) {
        VIBE.produzir.abrirEtapa("decup");
      }
    } catch (e) {}
    return dados();
  }
  function abrirAjustes() {
    try {
      if (VIBE.recusa && VIBE.recusa.ir) {
        VIBE.recusa.ir("config", { foco: ".ajt-key" });
      }
    } catch (e) {}
    return dados();
  }

  // ------------------------------------------------------------- situação
  function situacao() { return estadoDaLinha(contexto()); }
  function resumo() { return resumoDaLinha(contexto()); }

  // ---------------------------------------------------------------- tela
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = String(conteudo); }
    return e;
  }
  function botao(rotulo, classe, aoClicar) {
    var b = el("button", classe, rotulo);
    b.type = "button";
    b.addEventListener("click", function () {
      try { aoClicar(); } catch (e) {}
    });
    return b;
  }
  function acoes(botoes) {
    var caixa = el("div", "pzr-acoes"), i;
    for (i = 0; i < botoes.length; i++) {
      if (botoes[i]) { caixa.appendChild(botoes[i]); }
    }
    return caixa;
  }
  function botaoVer() { return botao(VER_NA_TAKES, "pzr-cta", verNaTakes); }
  function botaoRegerar() {
    return botao(REGERAR, "pzr-mini", function () { gerar(true); });
  }

  function conviteApoio(n) {
    return "lê " + (n === 1 ? "o take já decupado" :
      "os " + n + " takes já decupados") +
      " e escreve uma interpretação do que aconteceu · leva ~1 min · " +
      "custa menos de 5 centavos.";
  }

  function pintarVazio(raiz) {
    var beco = el("div", "pzr-beco");
    beco.appendChild(el("div", "pzr-beco-t", VAZIO_T));
    beco.appendChild(el("small", "pzr-ap", VAZIO_D));
    beco.appendChild(botao(VAZIO_ACAO, "pzr-mini", irParaDecupagem));
    raiz.appendChild(beco);
  }
  function pintarConvite(raiz, ctx) {
    var caixa = el("div", "pzr-convite");
    caixa.appendChild(botao(GERAR, "pzr-cta", function () { gerar(false); }));
    caixa.appendChild(el("small", "pzr-ap", conviteApoio(ctx.takes)));
    raiz.appendChild(caixa);
  }
  function pintarGerando(raiz, ctx) {
    var caixa = el("div", "pzr-anda");
    caixa.appendChild(el("div", "pzr-anda-t", GERANDO_T));
    var progresso = el("div", "pzr-progresso");
    progresso.appendChild(el("small", "pzr-ap", ctx.progresso || "começando"));
    var barra = el("div", "pzr-prog");
    var fita = el("span", "pzr-prog-fita");
    fita.style.width = (ctx.n > 0 ?
      Math.max(4, Math.min(100, Math.round(ctx.k * 100 / ctx.n))) : 8) + "%";
    barra.appendChild(fita);
    progresso.appendChild(barra);
    progresso.appendChild(acoes([botao(CANCELAR, "pzr-mini", cancelar)]));
    caixa.appendChild(progresso);
    raiz.appendChild(caixa);
  }
  function pintarPronto(raiz) {
    var anuncio = el("div", "pzr-anuncio");
    anuncio.appendChild(el("span", "pzr-ok", PRONTO_T));
    anuncio.appendChild(el("small", "pzr-ap", PRONTO_D));
    anuncio.appendChild(acoes([botaoVer(), botaoRegerar()]));
    raiz.appendChild(anuncio);
  }
  function pintarSugestao(raiz, ctx) {
    var faixa = el("div", "pzr-sug");
    faixa.appendChild(el("span", "pzr-sug-txt",
      "💡 " + plural(ctx.novos, "take novo", "takes novos") + " desde este resumo."));
    faixa.appendChild(acoes([botaoRegerar(), botao(OK_ASSIM, "pzr-mini", okAssim)]));
    raiz.appendChild(faixa);
    raiz.appendChild(botaoVer());
  }
  function pintarSemChave(raiz) {
    var beco = el("div", "pzr-beco");
    beco.appendChild(el("div", "pzr-beco-t", SEM_CHAVE));
    beco.appendChild(botao(ABRIR_AJUSTES, "pzr-mini", abrirAjustes));
    raiz.appendChild(beco);
  }
  function pintarFalha(raiz, ctx) {
    var caixa = el("div", "pzr-falha");
    caixa.appendChild(el("div", "pzr-falha-t", FALHOU_T));
    caixa.appendChild(el("small", "pzr-erro", str(ctx.erro) || FALHOU_PADRAO));
    if (ctx.temMd) { caixa.appendChild(el("small", "pzr-ap", FALHOU_MD)); }
    var saidas = [botao(TENTAR, "pzr-mini", function () { gerar(true); })];
    if (ctx.temMd) { saidas.push(botaoVer()); }
    caixa.appendChild(acoes(saidas));
    raiz.appendChild(caixa);
  }

  function pintarAcervos(raiz, ctx) {
    if (!(ctx.acervos instanceof Array) || !ctx.acervos.length) { return; }
    var box = el("div", "pzr-acervo");
    box.appendChild(el("div", "pzr-acervo-t", "Qual acervo deseja resumir?"));
    box.appendChild(el("small", "pzr-ap",
      "O resumo é da decupagem/evento escolhido, não do projeto inteiro do Premiere."));
    var linha = el("div", "pzr-acervo-lista"), i, nome;
    for (i = 0; i < ctx.acervos.length; i++) {
      nome = str(ctx.acervos[i]);
      (function (alvo) {
        linha.appendChild(botao(alvo,
          "pzr-mini" + (alvo === ctx.acervo ? " on" : ""),
          function () { selecionarAcervo(alvo); }));
      })(nome);
    }
    box.appendChild(linha);
    raiz.appendChild(box);
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js); a foto é derivada
  // na hora — o corpo nunca guarda um segundo estado.
  function corpo() {
    injetarCss();
    var raiz = el("div", "pzr");
    var ctx = contexto();
    pintarAcervos(raiz, ctx);
    if (ctx.estado === "gerando") { pintarGerando(raiz, ctx); return raiz; }
    if (ctx.estado === "sem-decupagem") { pintarVazio(raiz); return raiz; }
    if (ctx.estado === "sem-chave") { pintarSemChave(raiz); return raiz; }
    if (ctx.estado === "falhou") { pintarFalha(raiz, ctx); return raiz; }
    if (ctx.estado === "sem-resumo") { pintarConvite(raiz, ctx); return raiz; }
    if (ctx.estado === "desatualizado") { pintarSugestao(raiz, ctx); return raiz; }
    pintarPronto(raiz);
    return raiz;
  }

  function injetarCss() {
    if (!document.getElementById || document.getElementById("pzr-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzr-css";
    s.textContent = [
      ".pzr-acoes{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:7px;}",
      ".pzr-acervo{margin-bottom:8px;padding:8px 9px;border:1px solid var(--linha2);border-radius:var(--raio);}",
      ".pzr-acervo-t{color:var(--txt-tit);font-size:11px;font-weight:750;}",
      ".pzr-acervo-lista{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;}",
      ".pzr-mini.on{border-color:var(--cor-tea);color:var(--cor-tea2);background:rgba(var(--rgb-tea),.1);}",
      ".pzr-ap{display:block;color:var(--mut);font-size:10.5px;line-height:1.45;margin-top:3px;}",
      ".pzr-beco,.pzr-convite,.pzr-anda,.pzr-anuncio,.pzr-falha{",
      "  padding:8px 9px;border-radius:var(--raio);background:var(--bg-card);",
      "  border:1px solid var(--linha2);}",
      ".pzr-beco-t{color:var(--txt);font-size:11px;line-height:1.45;}",
      ".pzr-beco .pzr-mini{margin-top:6px;}",
      ".pzr-anuncio{border-color:rgba(var(--rgb-tea),.35);}",
      ".pzr-ok{color:var(--txt-tit);font-size:11.5px;font-weight:700;}",
      ".pzr-anda-t{color:var(--txt-tit);font-size:11.5px;font-weight:700;}",
      ".pzr-prog{height:5px;border-radius:3px;background:var(--linha2);overflow:hidden;margin:8px 0 0;}",
      ".pzr-prog-fita{display:block;height:100%;",
      "  background:linear-gradient(90deg,var(--cor-tea),var(--cor-tea2));}",
      ".pzr-cta{display:block;width:100%;padding:6px 9px;font:inherit;font-size:11px;",
      "  cursor:pointer;border-radius:var(--raio-sm);text-align:center;",
      "  border:1px solid rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.12);",
      "  color:var(--txt-tit);}",
      ".pzr-cta:hover{border-color:rgba(var(--rgb-lar),.9);}",
      ".pzr-sug+.pzr-cta{margin-top:7px;}",
      ".pzr-mini{flex:none;border:1px solid var(--linha2);background:var(--bg2);",
      "  color:var(--txt);border-radius:var(--raio-sm);padding:3px 8px;font:inherit;",
      "  font-size:10px;cursor:pointer;}",
      ".pzr-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      /* a faixa de sugestão: o mesmo roxo do padrão de sugestão da sub-aba */
      ".pzr-sug{border:1px solid rgba(var(--rgb-vio),.55);background:rgba(var(--rgb-vio),.08);",
      "  border-radius:8px;padding:7px 9px;color:var(--txt);font-size:11px;line-height:1.45;}",
      ".pzr-falha-t{color:#ff9c8a;font-size:11.5px;font-weight:700;}",
      ".pzr-erro{display:block;color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin-top:3px;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // ------------------------------------------------------------- ações da casca
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    try {
      if (VIBE.produzir && VIBE.produzir.assinar) {
        _largarLinha = VIBE.produzir.assinar(sincronizar);
      }
    } catch (e) { _largarLinha = null; }
    try {
      var m = motor();
      if (m && m.assinarGeracao) { _largarMotor = m.assinarGeracao(aoNoticia); }
    } catch (e2) { _largarMotor = null; }
    // 26.d: NADA dispara aqui — só a leitura do que já existe vira linha
    publicar();
    return dados();
  }
  // Sair da aba solta as assinaturas e zera a sessão. A geração em curso NÃO é
  // cancelada: ela é do singleton do takes-resumo e sobrevive à aba — quem
  // reabrir (a etapa ou a sub-aba) encontra o progresso vivo.
  function parar() {
    if (typeof _largarLinha === "function") {
      try { _largarLinha(); } catch (e) {}
    }
    if (typeof _largarMotor === "function") {
      try { _largarMotor(); } catch (e2) {}
    }
    _largarLinha = null;
    _largarMotor = null;
    estado = estadoInicial();
    _iniciado = false;
  }

  // O plugue da casca, por etapa.id — "resumo" (produzir.js:42). Sem o hook
  // recolher: nada pendurado pra soltar, e recolher jamais cancela geração.
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.resumo = { iniciar: iniciar, corpo: corpo, parar: parar };

  VIBE.produzirResumo = {
    dados: dados,
    iniciar: iniciar,
    parar: parar,
    situacao: situacao,
    resumo: resumo,
    gerar: gerar,
    cancelar: cancelar,
    okAssim: okAssim,
    verNaTakes: verNaTakes,
    selecionarAcervo: selecionarAcervo,
    irParaDecupagem: irParaDecupagem,
    corpo: corpo
  };
})();
