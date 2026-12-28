/* DECUPA.VIDEO v4 — produzir-fala.js
   Etapa 6 «Fala» da aba «Produzir»: UMA pergunta só — «Como a fala entra no
   vídeo?» — com três respostas, e a tela de trechos (a aba Fala de sempre)
   hospedada dentro da etapa, chegando na hora certa.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.6, §3.1, §8 (ações 17–18), §9 e
   R2/R3/R10/R13. Copy e interação vêm do protótipo ratificado pelo dono
   (GATE F2, docs/ux-produzir/prototipo/js/etapas.js bloco «6 FALA» e
   profundas.js bloco «trechos de fala»).

   FATIA F4.6. Quatro regras que este módulo carrega:
     - R2: a etapa é UM mestre só. Os dois controles que hoje discordam entre si
       continuam onde estão (a estação Montar é dona deles até a F6) — mas aqui
       existe uma pergunta e mais nada. Cada resposta passa pela porta REAL do
       motor, VIBE.montagemUI.aplicarFalaPapel (fluxo.js:5750), que traduz
       off/camada/espinha para d.fala.ligado + d.modo. ZERO motor novo: se a
       tradução mudar de forma um dia, ela muda num lugar só;
     - a resposta NÃO ganha memória nova. Ela é gravada onde o Diretor lê: a
       entidade «speechLayer» do projeto (enabled + role) e o campo mode do
       pedido — os mesmos campos de fluxo.js::estadoDiretorDuravel (:5883-5891 e
       :5896). A leitura respeita a MESMA precedência de diretorConfigAtual
       (:6038-6051): fala adotada da timeline manda, depois a entidade do
       projeto, depois o espelho legado do painel. O espelho legado é lido, nunca
       escrito — estado.js:78-80 fechou a fronteira pra writers novos;
     - a herança da etapa 3 (R2): quem respondeu «não tem gente falando» lá não
       responde de novo aqui. A herança é DEFAULT, não escrita: ela só decide
       enquanto o motor não tem resposta própria — herdar nunca grava nada em
       nome do editor;
     - R13: nada aqui navega. A tela de trechos é a aba Fala desenhada num host
       DENTRO da etapa (VIBE.falaUI.render aceita host), e o atalho do estado
       vazio abre a etapa 3 da MESMA linha — não é trocar de aba nem de modo.

   Portas reusadas (zero motor novo nesta fatia):
     VIBE.montagemUI.aplicarFalaPapel      → traduz o papel pro que o motor lê
     VIBE.montagemUI.esquecerConfigDiretor → a estação Montar esquece a foto velha
     VIBE.projectStore.lerProjeto / salvarRascunhoDiretor
     VIBE.fluxoFala.lerManifesto           → o manifesto de fala (a mesma porta
                                             que falasOuroParaPainel usa)
     VIBE.falaUI.render / pararAudio       → a tela de trechos e o silêncio na saída
     VIBE.produzir.abrirEtapa("decup")     → o atalho do estado vazio

   Limite conhecido, escrito aqui pra ninguém se surpreender: quando existe fala
   ADOTADA DA TIMELINE (a entidade com mode "existingTimeline", criada pelo
   «Transcrever/adotar» da aba Fala), o motor força o papel — diretorConfigAtual
   ignora o role guardado nesse caso. A etapa lê com a mesma precedência do
   motor, então ela mostra o que vai valer de verdade em vez de um papel que o
   Diretor descartaria; e a gravação preserva a entidade inteira (cortes,
   sequência, status), como estadoDiretorDuravel faz. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PERGUNTA = "Como a fala entra no vídeo?";
  var APOIO_CAMADA = "a música abaixa sozinha";
  var APOIO_ESPINHA = "as imagens ilustram a fala da timeline";
  var APOIO_OFF = "só a música conduz o corte";
  // WP5b: «etapa 3» era a numeração do Manual, que morreu no wp5a. O lugar
  // REAL onde essa resposta é dada é a caixa «Decupagem» da Fila, na pergunta
  // «O que você quer decupar agora?» — quem escolheu «Só movimento» respondeu
  // que não tem gente falando. A copy passa a apontar a caixa, não um número.
  var APOIO_HERDADO = "você respondeu em «Decupagem» que não tem gente falando";

  // As três respostas do protótipo ratificado. O id é o do motor.
  var RESPOSTAS = [
    { id: "off", icone: "🔇", rotulo: "Não entra — só a música conduz", apoio: "" },
    { id: "camada", icone: "🎙", rotulo: "Por cima da música", apoio: APOIO_CAMADA },
    { id: "espinha", icone: "🗣", rotulo: "Ela conduz o vídeo", apoio: APOIO_ESPINHA }
  ];

  var TITULOS = {
    off: "fala desligada",
    camada: "por cima da música",
    espinha: "ela conduz o vídeo"
  };

  var ROTULO_TROCAR = "trocar";
  var ROTULO_TRECHOS = "escolher trechos ›";
  var ROTULO_VOLTAR = "‹ voltar";
  var TITULO_PROFUNDA = "Trechos de fala";
  var VAZIO_T = "Nenhum trecho de fala transcrito ainda.";
  var VAZIO_D = "transcrever mais arquivos mora num lugar só: a lista da caixa Decupagem";
  var VAZIO_ACAO = "ir para a lista da Decupagem";
  var ERRO_PROJETO = "Não consegui guardar a fala no projeto: confira se o " +
    "projeto está salvo.";
  var ERRO_PORTA = "A montagem não carregou. Reabra o painel.";
  var ERRO_TELA = "A tela de trechos não carregou. Reabra o painel.";

  // ---------------------------------------------------------------- atalhos
  function str(v) { return v == null ? "" : String(v); }
  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function valido(papel) {
    var p = str(papel);
    return (p === "off" || p === "camada" || p === "espinha") ? p : "";
  }

  // ---------------------------------------------------------------- estado
  // Estado curto de propósito: o gesto de reabrir a pergunta, a tela profunda
  // aberta e o último erro de gravação. A resposta em si mora na memória do
  // Diretor — duas cópias dela seria a etapa mostrando um papel e o motor
  // montando outro.
  function estadoInicial() {
    return { perguntando: false, profunda: false, erro: "" };
  }
  var estado = estadoInicial();
  var _iniciado = false, _largar = null, _hostProfundo = null, _sincronizando = false;
  function dados() { return copia(estado); }

  function publicar() {
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("fala",
          { estado: estadoDaEtapa(), resumo: resumoDaEtapa() });
      }
    } catch (e) {}
  }
  // A resposta desta etapa pode mudar por fora dela: quem responde «não tem
  // gente falando» na etapa 3 acende esta aqui na mesma hora. Sem isto, a linha
  // ficaria mostrando «aberto» até o próximo clique dentro da etapa 6.
  function sincronizar(st) {
    if (_sincronizando) { return; }
    var meu = ((st || {}).etapas || {}).fala || {};
    if (str(meu.estado) === estadoDaEtapa() && str(meu.resumo) === resumoDaEtapa()) {
      return;
    }
    _sincronizando = true;
    try { publicar(); } finally { _sincronizando = false; }
  }

  // ------------------------------------------------------------- as portas
  function memProduzir() {
    try {
      var p = VIBE.ponte;
      var m = (p && p.lerMemoria ? p.lerMemoria() : null) || {};
      return m.produzir || {};
    } catch (e) { return {}; }
  }
  // A herança da etapa 3, no shape que a F4.6 encontrou gravado pela F4.3:
  // mem.produzir.decupagem.temFala é tri-estado — null quer dizer «ninguém
  // perguntou ainda» e não desliga nada.
  function herdouSemFala() {
    return (memProduzir().decupagem || {}).temFala === false;
  }
  function projeto() {
    try {
      if (VIBE.projectStore && VIBE.projectStore.lerProjeto) {
        return VIBE.projectStore.lerProjeto() || null;
      }
    } catch (e) {}
    return null;
  }
  function pedidoAtivo() {
    var p = projeto(), drafts = p && p.directorDrafts;
    if (!drafts || !drafts.activeId || !drafts.byId) { return null; }
    return drafts.byId[drafts.activeId] || null;
  }
  // A entidade apontada pelo pedido ativo — a mesma que diretorConfigAtual lê.
  function entidadeAtiva() {
    var p = projeto(), draft = pedidoAtivo();
    if (!p || !draft || !draft.speechLayerId) { return null; }
    if (!p.speechLayers || !p.speechLayers.byId) { return null; }
    return p.speechLayers.byId[draft.speechLayerId] || null;
  }
  // A fala adotada da timeline (o «Transcrever/adotar» da aba Fala). Quando ela
  // existe o motor manda no papel, e a etapa segue o motor.
  function falaDaTimeline() {
    var e = entidadeAtiva();
    return e && str(e.mode) === "existingTimeline" ? e : null;
  }
  function configGuardada() {
    var e = entidadeAtiva();
    return e && e.config ? copia(e.config) : null;
  }
  // O espelho legado do painel. Só leitura: ele é a reserva da precedência do
  // motor e não recebe writer novo.
  function papelLegado() {
    try {
      if (VIBE.estado && VIBE.estado.dados) {
        return str(VIBE.estado.dados().diretorFalaPapel);
      }
    } catch (e) {}
    return "";
  }
  function esquecerConfigDoDiretor() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.esquecerConfigDiretor) {
        VIBE.montagemUI.esquecerConfigDiretor();
      }
    } catch (e) {}
  }
  // Quantos trechos a transcrição já tem. Porta pública do manifesto de fala —
  // a MESMA que o Diretor usa; a etapa não abre um segundo caminho pro disco.
  function trechos() {
    try {
      if (VIBE.fluxoFala && VIBE.fluxoFala.lerManifesto) {
        var info = VIBE.fluxoFala.lerManifesto();
        var takes = info && info.manifest && info.manifest.takes;
        if (takes instanceof Array) { return takes.length; }
      }
    } catch (e) {}
    return 0;
  }

  // -------------------------------------------------- ler (a ordem do motor)
  function papelDoMotor() {
    if (falaDaTimeline()) { return "espinha"; }
    var e = entidadeAtiva();
    return valido(e ? e.role : papelLegado());
  }
  // A herança é DEFAULT, não escrita: ela só vale enquanto o motor não tem
  // resposta própria. Quem já respondeu aqui manda mais que a etapa 3.
  function papelEfetivo() {
    var p = papelDoMotor();
    if (p) { return p; }
    return herdouSemFala() ? "off" : "";
  }
  // Sem trecho transcrito não há tela profunda pra abrir — a não ser quando a
  // fala vem da timeline, que não passa pelo manifesto.
  function semTrechos() { return !falaDaTimeline() && trechos() === 0; }

  // ------------------------------------------------------------- gravar
  // O MESMO shape de estadoDiretorDuravel: com fala adotada da timeline a
  // entidade inteira é preservada (cortes, sequência, status) e só enabled/role
  // mudam; sem ela, entidade curta. E o config só entra quando JÁ existia um:
  // omitir deixa diretorConfigAtual cair no default de sempre em vez de herdar
  // um default inventado aqui.
  function entidadeFala(d) {
    var daTimeline = falaDaTimeline(), e;
    if (daTimeline) {
      e = copia(daTimeline);
      e.enabled = d.falaPapel === "espinha";
      e.role = str(d.falaPapel);
      return e;
    }
    e = { enabled: !!(d.fala && d.fala.ligado), role: str(d.falaPapel) };
    if (configGuardada()) { e.config = copia(d.fala); }
    return e;
  }
  function gravar(d) {
    estado.erro = "";
    try {
      if (!VIBE.projectStore || !VIBE.projectStore.salvarRascunhoDiretor) {
        throw new Error(ERRO_PROJETO);
      }
      VIBE.projectStore.salvarRascunhoDiretor({
        mode: d.modo,
        speech: entidadeFala(d)
      });
      estado.perguntando = false;
    } catch (e) { estado.erro = ERRO_PROJETO; }
    esquecerConfigDoDiretor();
    publicar();
    return dados();
  }
  // A resposta da pergunta. Quem traduz é o motor: aqui só se monta o objeto
  // que ele espera e se guarda o resultado.
  function responder(papel) {
    var alvo = valido(papel);
    if (!alvo) { return dados(); }
    var d = { fala: configGuardada(), falaPapel: papelDoMotor() };
    try {
      if (!VIBE.montagemUI || !VIBE.montagemUI.aplicarFalaPapel) {
        throw new Error(ERRO_PORTA);
      }
      VIBE.montagemUI.aplicarFalaPapel(d, alvo);
    } catch (e) {
      estado.erro = str((e && e.message) || e) || ERRO_PORTA;
      publicar();
      return dados();
    }
    return gravar(d);
  }
  function trocar() {
    estado.perguntando = true;
    estado.erro = "";
    publicar();
    return dados();
  }

  // ------------------------------------------------- a tela profunda (R13)
  function hostProfundo() {
    if (!_hostProfundo) { _hostProfundo = el("div", "pzf-profunda-host"); }
    return _hostProfundo;
  }
  function calarTrechos() {
    try {
      if (VIBE.falaUI && VIBE.falaUI.pararAudio) { VIBE.falaUI.pararAudio(); }
    } catch (e) {}
  }
  // Entra na tela de trechos: é a aba Fala ATUAL, desenhada no corpo da etapa.
  function abrirTrechos() {
    var host = hostProfundo();
    host.innerHTML = "";
    estado.profunda = true;
    estado.erro = "";
    publicar();                       // o host entra no corpo ANTES de desenhar
    try {
      if (!VIBE.falaUI || !VIBE.falaUI.render) { throw new Error(ERRO_TELA); }
      VIBE.falaUI.render(host);
    } catch (e) {
      estado.profunda = false;
      estado.erro = str((e && e.message) || e) || ERRO_TELA;
      publicar();
    }
    return dados();
  }
  // Sair sem calar o áudio deixaria a fala tocando com a tela fora do ar — a
  // mesma disciplina do «‹ voltar» da etapa 4.
  function voltarDosTrechos() {
    calarTrechos();
    estado.profunda = false;
    publicar();
    return dados();
  }
  // O aviso da casca quando esta etapa DEIXA de ser a aberta (abrir outra ou
  // colapsar a própria): a fala cala DE PROPÓSITO — não por acidente do DOM —
  // e a tela profunda solta, senão reabrir pularia direto pra uma tela de
  // trechos obsoleta em vez do cartão da resposta (R3). Nada se publica aqui:
  // estado e resumo da etapa não mudam com a profunda, e a casca já repinta.
  function recolher() {
    if (estado.profunda) { calarTrechos(); }
    estado.profunda = false;
  }
  // Ação 17 (§8): transcrever mais arquivos mora num lugar só. Abrir a etapa 3
  // é movimento DENTRO da linha — não troca de aba nem de modo (R13).
  function irParaDecupagem() {
    try {
      if (VIBE.produzir && VIBE.produzir.abrirEtapa) {
        VIBE.produzir.abrirEtapa("decup");
      }
    } catch (e) {}
    return dados();
  }

  // ------------------------------------------------------------- situação
  function estadoDaEtapa() { return papelEfetivo() ? "verde" : "aberto"; }
  function resumoDaEtapa() {
    var p = papelEfetivo(), n;
    if (p === "off") { return "desligada"; }
    if (p === "espinha") { return TITULOS.espinha; }
    if (p === "camada") {
      n = trechos();
      return TITULOS.camada + (n ? " · " + n + " trechos" : "");
    }
    return "";
  }

  // ---------------------------------------------------------------- tela
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = String(conteudo); }
    return e;
  }
  function protegido(fn) {
    return function () {
      try {
        var p = fn();
        if (p && p["catch"]) { p["catch"](function () {}); }
      } catch (e) {}
    };
  }
  function botao(rotulo, classe, aoClicar) {
    var b = el("button", classe, rotulo);
    b.type = "button";
    b.addEventListener("click", protegido(aoClicar));
    return b;
  }

  function apoioDaResposta(resposta) {
    var n;
    if (resposta.id !== "camada") { return resposta.apoio; }
    n = trechos();
    return (n ? n + " trechos prontos · " : "") + resposta.apoio;
  }
  function apoioDoPapel(papel) {
    var n;
    if (papel === "off") { return herdouSemFala() ? APOIO_HERDADO : APOIO_OFF; }
    if (papel === "espinha") { return APOIO_ESPINHA; }
    n = trechos();
    return (n ? n + " trechos prontos · " : "") + APOIO_CAMADA;
  }

  // A pergunta. Reaberta pelo «trocar», ela volta com a escolha atual acesa —
  // a etapa nunca reabre em branco (R3).
  function pintarPergunta(raiz, aceso) {
    raiz.appendChild(el("div", "pzf-q", PERGUNTA));
    var caixa = el("div", "pzf-cards"), i;
    for (i = 0; i < RESPOSTAS.length; i++) {
      (function (resposta) {
        var card = botao("", "pzf-card" + (aceso === resposta.id ? " on" : ""),
          function () { return responder(resposta.id); });
        card.setAttribute("aria-pressed", aceso === resposta.id ? "true" : "false");
        card.appendChild(el("b", "pzf-nm", resposta.icone + " " + resposta.rotulo));
        var apoio = apoioDaResposta(resposta);
        if (apoio) { card.appendChild(el("small", "pzf-ap", apoio)); }
        caixa.appendChild(card);
      })(RESPOSTAS[i]);
    }
    raiz.appendChild(caixa);
  }

  function pintarVazio(raiz) {
    var beco = el("div", "pzf-beco");
    beco.appendChild(el("div", "pzf-beco-t", VAZIO_T));
    beco.appendChild(el("small", "pzf-ap", VAZIO_D));
    beco.appendChild(botao(VAZIO_ACAO, "pzf-mini", function () {
      return irParaDecupagem();
    }));
    raiz.appendChild(beco);
  }

  function pintarAnuncio(raiz, papel) {
    var anuncio = el("div", "pzf-anuncio");
    var coluna = el("div", "pzf-anuncio-c");
    coluna.appendChild(el("span", "pzf-ok", "✓ " + TITULOS[papel]));
    coluna.appendChild(el("small", "pzf-ap", apoioDoPapel(papel)));
    anuncio.appendChild(coluna);
    anuncio.appendChild(botao(ROTULO_TROCAR, "pzf-mini", function () {
      return trocar();
    }));
    raiz.appendChild(anuncio);
    if (papel === "off") { return; }
    if (semTrechos()) { pintarVazio(raiz); return; }
    raiz.appendChild(botao(ROTULO_TRECHOS, "pzf-cta", function () {
      return abrirTrechos();
    }));
  }

  function pintarProfunda(raiz) {
    var cab = el("div", "pzf-foco-cab");
    cab.appendChild(botao(ROTULO_VOLTAR, "pzf-mini", function () {
      return voltarDosTrechos();
    }));
    cab.appendChild(el("b", "pzf-foco-t", TITULO_PROFUNDA));
    cab.appendChild(el("span", "pzf-foco-d", apoioDoPapel(papelEfetivo())));
    raiz.appendChild(cab);
    raiz.appendChild(hostProfundo());
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js), que passa a
  // situação da linha e o estado dela.
  function corpo() {
    injetarCss();
    var raiz = el("div", "pzf");
    if (estado.profunda) { pintarProfunda(raiz); return raiz; }
    if (estado.erro) { raiz.appendChild(el("div", "pzf-erro", estado.erro)); }
    var papel = papelEfetivo();
    if (!papel || estado.perguntando) { pintarPergunta(raiz, papel); return raiz; }
    pintarAnuncio(raiz, papel);
    return raiz;
  }

  function injetarCss() {
    if (!document.getElementById || document.getElementById("pzf-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzf-css";
    s.textContent = [
      ".pzf-q{color:var(--txt-tit);font-size:12px;font-weight:750;margin:2px 0 6px;}",
      ".pzf-cards{display:flex;flex-direction:column;gap:5px;}",
      ".pzf-card{display:flex;flex-direction:column;align-items:flex-start;gap:2px;",
      "  text-align:left;cursor:pointer;padding:8px 9px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);color:var(--txt);",
      "  font:inherit;}",
      ".pzf-card:hover{border-color:rgba(var(--rgb-lar),.6);}",
      ".pzf-card.on{border-color:rgba(var(--rgb-lar),.9);",
      "  background:rgba(var(--rgb-lar),.12);}",
      ".pzf-nm{color:var(--txt-tit);font-size:11.5px;}",
      ".pzf-ap{color:var(--mut);font-size:10.5px;line-height:1.4;}",
      ".pzf-anuncio{display:flex;align-items:center;gap:7px;padding:8px 9px;",
      "  border-radius:var(--raio);background:var(--bg-card);",
      "  border:1px solid rgba(var(--rgb-tea),.35);}",
      ".pzf-anuncio-c{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}",
      ".pzf-ok{color:var(--txt-tit);font-size:11.5px;font-weight:700;}",
      ".pzf-cta{display:block;width:100%;margin-top:6px;padding:6px 9px;font:inherit;",
      "  font-size:11px;cursor:pointer;border-radius:var(--raio-sm);",
      "  border:1px solid rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.12);",
      "  color:var(--txt-tit);}",
      ".pzf-cta:hover{border-color:rgba(var(--rgb-lar),.9);}",
      ".pzf-mini{flex:none;border:1px solid var(--linha2);background:var(--bg2);",
      "  color:var(--txt);border-radius:var(--raio-sm);padding:3px 8px;font:inherit;",
      "  font-size:10px;cursor:pointer;}",
      ".pzf-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzf-beco{display:flex;flex-direction:column;align-items:flex-start;gap:4px;",
      "  margin-top:6px;padding:8px 9px;border-radius:var(--raio);background:var(--bg2);",
      "  border:1px solid var(--linha2);}",
      ".pzf-beco-t{color:var(--txt);font-size:11px;line-height:1.45;}",
      ".pzf-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzf-foco-cab{display:flex;align-items:center;gap:7px;margin:0 0 6px;}",
      ".pzf-foco-t{flex:none;color:var(--txt-tit);font-size:11.5px;font-weight:750;}",
      ".pzf-foco-d{flex:1;min-width:0;color:var(--mut);font-size:10px;overflow:hidden;",
      "  text-overflow:ellipsis;white-space:nowrap;}",
      ".pzf-profunda-host{margin-top:2px;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // ------------------------------------------------------------- ações
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    try {
      if (VIBE.produzir && VIBE.produzir.assinar) {
        _largar = VIBE.produzir.assinar(sincronizar);
      }
    } catch (e) { _largar = null; }
    publicar();
    return dados();
  }
  // Sair da aba solta o que a etapa pendurou fora dela — e cala a fala antes de
  // tudo: trocar de aba com a tela de trechos tocando deixaria o som rolando
  // sem tela nenhuma.
  function parar() {
    if (estado.profunda) { calarTrechos(); }
    if (typeof _largar === "function") {
      try { _largar(); } catch (e) {}
    }
    _largar = null;
    _hostProfundo = null;
    estado = estadoInicial();
    _iniciado = false;
  }

  // O plugue da casca (o mesmo que a F4.1 abriu), por etapa.id — "fala"
  // (produzir.js:41). O recolher é o hook opcional que a casca chama na etapa
  // que deixou de ser a aberta.
  var plugue = { iniciar: iniciar, corpo: corpo, recolher: recolher, parar: parar };
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.fala = plugue;

  VIBE.produzirFala = {
    PERGUNTA: PERGUNTA,
    RESPOSTAS: RESPOSTAS,
    dados: dados,
    iniciar: iniciar,
    recolher: recolher,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    papel: papelEfetivo,
    trechos: trechos,
    responder: responder,
    trocar: trocar,
    abrirTrechos: abrirTrechos,
    voltarDosTrechos: voltarDosTrechos,
    irParaDecupagem: irParaDecupagem,
    corpo: corpo
  };
})();
