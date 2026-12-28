/* DECUPA.VIDEO v4 — produzir-ui.js
   A tela da aba «Produzir»: topo fixo na ordem da decisão 18
   (1 chip da sequência · 2 interruptor de modos · 3 prévia viva sticky) e, logo
   abaixo, a linha das 8 etapas.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §1.1, §2.0, §3.1 e R6/R13.
   Par de render do produzir.js (molde som.js + som-ui.js): todo o estado mora
   lá; aqui é só DOM.

   FATIA F3 — FUNDAÇÃO, atrás da flag de dev. O que existe de verdade:
     - o chip com os 3 estados reais da sequência, resolvendo a divergência
       ANTES da ação (nada de modal-emboscada);
     - o interruptor, único lugar do produto que troca de modo (R13). Desde o
       WP5a há UM modo só (a Fila): o host do interruptor fica vazio e a faixa
       some — as ferramentas soltas mudaram-se para os grupos da aba Livre;
     - a prévia viva HOSPEDADA: quem desenha é o VIBE.previaDiretor de
       previa.js, montado uma vez e desmontado com a aba;
     - as 8 etapas com número, nome e estado. O corpo de cada uma é um
       placeholder honesto — as fatias F4.x trazem o conteúdo real.
   F5a: o modo ⚡ FILA é HOSPEDADO — quem desenha é o VIBE.produzirFila
   (produzir-fila.js), acordado e desmontado junto com os donos de etapa.
   Sem o módulo carregado fica um aviso honesto (nunca caixas mortas — R6).
   E a linha das etapas entra EM LEITURA quando não é a vez dela: sempre no
   modo FILA (ali quem mexe são as caixas) e, no Manual, enquanto a fila
   está viva (produzir.filaTrava). Em leitura de verdade: todo controle do
   corpo é DESABILITADO com o motivo no title — o cabeçalho continua vivo
   (só-ver: abrir e fechar pra olhar). Seguindo a decisão 27, nenhum desses
   textos manda o editor mudar de modo — quem faz isso é ele, no interruptor. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var MARCAS = {
    travado: "🔒", aberto: "", rodando: "⟳", falhou: "⚠",
    verde: "✓", "verde-reaberto": "✓"
  };
  // a mesma configuração num lugar só: quando o card da FILA já hospeda o
  // corpo desta etapa, a linha diz onde ele está em vez de pintar uma segunda
  // cópia (que nasceria desabilitada e roubaria o host do dono)
  var ESPELHADA_NA_FILA = "esta configuração está aberta no card «Gerar ideia» aqui em " +
    "cima — é a mesma, num lugar só.";

  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = String(conteudo); }
    return e;
  }
  // Cada botão nasce por el("button", …) e recebe o próprio addEventListener no
  // lugar onde aparece: é assim que o inventário de superfícies (feature-contract)
  // enxerga um botão por gesto, com vínculo rastreável. O que é comum entre eles
  // é só a blindagem do clique.
  function protegido(fn) {
    return function () {
      try {
        var p = fn();
        if (p && p["catch"]) { p["catch"](function () {}); }
      } catch (e) {}
    };
  }
  // Só tokens que já existem no único :root do painel (v4.css). Nenhuma cor
  // nova entra: o acento da linha é o laranja da identidade, o mesmo das
  // ferramentas de corte.
  function injetarCss() {
    if (!document.getElementById || document.getElementById("pz-css")) { return; }
    var s = document.createElement("style");
    s.id = "pz-css";
    s.textContent = [
      ".pz-topo{position:sticky;top:0;z-index:5;display:flex;flex-direction:column;gap:7px;",
      "  padding:0 0 9px;margin:0 0 9px;background:var(--bg);border-bottom:1px solid var(--linha2);}",
      ".pz-chip{background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio);",
      "  padding:8px 10px;color:var(--txt);font-size:11.5px;line-height:1.5;}",
      ".pz-chip-eco{border-color:var(--mut);}",
      ".pz-chip-t{color:var(--txt-tit);font-weight:700;}",
      ".pz-chip-apoio{color:var(--mut2);font-size:10.5px;line-height:1.45;margin-top:2px;}",
      ".pz-chip-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin-top:3px;}",
      ".pz-chip-acoes{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px;}",
      ".pz-chip-btn{border:1px solid var(--linha2);background:var(--bg-card);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:4px 9px;font:inherit;font-size:10.5px;cursor:pointer;}",
      ".pz-chip-btn:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pz-switch{display:flex;gap:6px;}",
      // WP5a: com um modo só o host do interruptor fica VAZIO — e um host
      // vazio não pode roubar o gap do topo nem deixar uma faixa em branco.
      ".pz-switch:empty{display:none;}",
      ".pz-modo{flex:1;display:flex;flex-direction:column;gap:1px;align-items:flex-start;",
      "  border:1px solid var(--linha2);background:var(--bg2);color:var(--mut2);",
      "  border-radius:var(--raio-sm);padding:6px 9px;font:inherit;text-align:left;cursor:pointer;}",
      ".pz-modo:hover{border-color:var(--mut);}",
      ".pz-modo.on{border-color:rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.1);color:var(--txt-tit);}",
      ".pz-modo-rotulo{font-size:11.5px;font-weight:750;}",
      ".pz-modo-apoio{font-size:9.5px;color:var(--mut);}",
      ".pz-previa{min-height:26px;}",
      ".pz-previa-vazia{color:var(--mut);font-size:10.5px;line-height:1.45;}",
      ".pz-fila{background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio);",
      "  padding:11px 12px;}",
      ".pz-fila-t{color:var(--txt-tit);font-size:11.5px;font-weight:750;margin-bottom:3px;}",
      ".pz-fila-d{color:var(--mut2);font-size:10.5px;line-height:1.5;}",
      ".pz-etapa{border:1px solid var(--linha2);border-radius:var(--raio-sm);background:var(--bg2);",
      "  margin:0 0 6px;overflow:hidden;}",
      ".pz-etapa.on{border-color:rgba(var(--rgb-lar),.5);}",
      ".pz-etapa-verde{border-color:rgba(var(--rgb-tea),.35);}",
      ".pz-etapa-travado{opacity:.72;}",
      ".pz-etapa-falhou{border-color:rgba(var(--rgb-lar),.55);}",
      ".pz-etapa-cab{display:flex;align-items:baseline;gap:6px;width:100%;padding:8px 10px;",
      "  border:0;background:transparent;color:var(--txt);font:inherit;font-size:11.5px;",
      "  text-align:left;cursor:pointer;}",
      ".pz-etapa-cab:hover{background:var(--bg-soft);}",
      ".pz-etapa-marca{flex:none;font-size:10.5px;}",
      ".pz-etapa-nome{color:var(--txt-tit);font-weight:700;flex:none;}",
      ".pz-etapa-resumo{color:var(--mut);font-size:10.5px;flex:1;overflow:hidden;",
      "  text-overflow:ellipsis;white-space:nowrap;}",
      ".pz-etapa-seta{flex:none;color:var(--mut);font-size:10px;}",
      ".pz-etapa-corpo{padding:0 10px 10px;color:var(--txt);font-size:11px;line-height:1.5;}",
      ".pz-leitura-nota{color:var(--mut2);font-size:10px;line-height:1.45;",
      "  text-align:center;margin:0 0 6px;}",
      ".pz-etapa-trava{color:var(--mut2);font-size:10.5px;margin-bottom:5px;}",
      ".pz-etapa-obra{color:var(--txt);font-size:11px;}",
      ".pz-etapa-obra-d{color:var(--mut);font-size:10.5px;margin-top:2px;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // A prévia leve do Diretor. Na F3 ainda não há grade nem receita escolhida
  // aqui dentro, então ela nasce honesta e vazia; as fatias da Música e do
  // Estilo passam a alimentá-la por previa.atualizar(...).
  function dadosDaPrevia() {
    return { fps: 30, cutOrigin: "musica", cpm: 0, recipeKey: "regras", regioes: [] };
  }

  function render(host, opts) {
    opts = opts || {};
    if (!host || !VIBE.produzir) { return function () {}; }
    // Sem a flag de dev a aba não existe: nada é desenhado, nem um aviso.
    if (!VIBE.produzir.ligado()) { return function () {}; }
    injetarCss();

    var encerrada = false, cancelar = null, previa = null;

    var raiz = el("div", "pz-raiz");
    var topo = el("section", "pz-topo");
    var chipHost = el("div", "pz-chip");
    var switchHost = el("div", "pz-switch");
    var previaHost = el("div", "pz-previa");
    topo.appendChild(chipHost);
    topo.appendChild(switchHost);
    topo.appendChild(previaHost);
    var corpo = el("div", "pz-corpo");
    raiz.appendChild(topo);
    raiz.appendChild(corpo);
    host.appendChild(raiz);

    // sticky de verdade: montada UMA vez e mantida entre as repinturas
    try {
      if (VIBE.previaDiretor && VIBE.previaDiretor.montarSimulacao) {
        previa = VIBE.previaDiretor.montarSimulacao(dadosDaPrevia());
        if (previa && previa.el) { previaHost.appendChild(previa.el); }
      }
    } catch (ePrevia) { previa = null; }
    if (!previa || !previa.el) {
      previa = null;
      previaHost.appendChild(el("div", "pz-previa-vazia",
        "A prévia não abriu desta vez; o resto da tela continua funcionando normalmente."));
    }

    // -------------------------------------------------------------- chip (§2.0)
    function botaoDaSaida(saida) {
      var b = el("button", "pz-chip-btn", saida.rotulo);
      b.type = "button";
      b.addEventListener("click", protegido(function () {
        if (saida.acao === "escolher") {
          return VIBE.produzir.escolherSequencia(saida.escolha, "trocar a sequência da montagem");
        }
        return VIBE.produzir.lerSequencia("ler a sequência aberta");
      }));
      return b;
    }
    function pintarChip(st) {
      chipHost.innerHTML = "";
      if (st.lendo) {
        chipHost.className = "pz-chip pz-chip-lendo";
        chipHost.appendChild(el("div", "pz-chip-t", "lendo a sequência aberta…"));
        return;
      }
      var c = VIBE.produzir.chip(st.contexto, st.alvo);
      // decisão 31: divergência não é alarme. O chip ganha uma borda discreta
      // (pz-chip-eco) quando há duas timelines em jogo — nunca o laranja de
      // problema, que é o que fazia o dono clicar por reflexo.
      chipHost.className = "pz-chip pz-chip-" + c.estado +
        (c.divergencia ? " pz-chip-eco" : "");
      chipHost.appendChild(el("div", "pz-chip-t", c.titulo));
      chipHost.appendChild(el("div", "pz-chip-apoio", c.apoio));
      // «não consegui ler» não é a mesma coisa que «não tem nada aberto»: o
      // motivo real do Premiere aparece do lado, em vez de virar silêncio
      if (st.erro) { chipHost.appendChild(el("div", "pz-chip-erro", st.erro)); }
      // decisão 29: no estado normal (e na divergência com trabalho em voo) o
      // chip não tem saída nenhuma — quem troca de sequência é o Premiere. Sem
      // saídas, nem a fileira de botões nasce: zero superfície vazia.
      var saidas = c.saidas || [];
      if (!saidas.length) { return; }
      var acoes = el("div", "pz-chip-acoes");
      for (var i = 0; i < saidas.length; i++) {
        acoes.appendChild(botaoDaSaida(saidas[i]));
      }
      chipHost.appendChild(acoes);
    }

    // ------------------------------------------------------- interruptor (R13)
    function botaoDoModo(modo, ligado) {
      var classe = ligado ? "pz-modo on" : "pz-modo";
      var b = el("button", classe);
      b.type = "button";
      b.addEventListener("click", protegido(function () {
        VIBE.produzir.trocarModo(modo.id);
      }));
      b.appendChild(el("span", "pz-modo-rotulo", modo.rotulo));
      b.appendChild(el("small", "pz-modo-apoio", modo.apoio));
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", ligado ? "true" : "false");
      return b;
    }
    // WP5a: Produzir passou a ter UM modo (a Fila). Interruptor de uma opção
    // só é superfície morta — um botão que não troca nada, com o «em obra» do
    // rótulo pendurado no topo. Com MODOS.length < 2 o host fica VAZIO (o
    // .pz-switch:empty some com a faixa) e nem o role de tablist é anunciado:
    // leitor de tela também não deve ouvir uma escolha que não existe.
    function pintarSwitch(st) {
      switchHost.innerHTML = "";
      var modos = VIBE.produzir.MODOS || [];
      if (modos.length < 2) {
        switchHost.setAttribute("role", "");
        switchHost.setAttribute("aria-label", "");
        return;
      }
      switchHost.setAttribute("role", "tablist");
      switchHost.setAttribute("aria-label", "Modo da aba Produzir");
      for (var i = 0; i < modos.length; i++) {
        switchHost.appendChild(botaoDoModo(modos[i], st.modo === modos[i].id));
      }
    }

    // ------------------------------------------------------------- a linha
    // O corpo REAL de cada etapa mora no módulo dono dela (fatias F4.x), que se
    // apresenta em VIBE.produzirEtapas[id]. A casca não sabe nada do miolo: ela
    // pergunta e hospeda. Enquanto o módulo não existir, o placeholder honesto
    // da F3 continua no lugar — nada de tela fingida.
    function moduloDaEtapa(id) {
      var donos = VIBE.produzirEtapas || {};
      var dono = donos[id];
      return dono && dono.corpo ? dono : null;
    }
    function corpoDaEtapa(etapa, sit, st, motivoLeitura) {
      var c = el("div", "pz-etapa-corpo");
      if (sit === "travado") {
        c.appendChild(el("div", "pz-etapa-trava", VIBE.produzir.travaDe(etapa.id, st)));
        // a trava vem com o gesto que a resolve, ali mesmo (WP4)
        var gesto = VIBE.produzir.acaoDaTrava ? VIBE.produzir.acaoDaTrava(etapa.id, st) : null;
        if (gesto) {
          var btnGesto = el("button", "pz-etapa-trava-acao", gesto.rotulo);
          btnGesto.type = "button";
          btnGesto.addEventListener("click", function () {
            if (gesto.aba) {
              if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba(gesto.aba); }
              return;
            }
            if (gesto.etapa) { VIBE.produzir.abrirEtapa(gesto.etapa); }
          });
          c.appendChild(btnGesto);
        }
      }
      var dono = moduloDaEtapa(etapa.id), real = null;
      if (dono) {
        try { real = dono.corpo(sit, st); } catch (eDono) { real = null; }
      }
      if (real) { c.appendChild(real); }
      else {
        c.appendChild(el("div", "pz-etapa-obra",
          "🚧 esta parte ainda está em construção."));
        c.appendChild(el("div", "pz-etapa-obra-d",
          "quando ficar pronta, ela é dona de: " + etapa.resumo + "."));
      }
      // R6: em leitura de verdade — cada controle do corpo é desabilitado
      // com o MOTIVO no title; nada fica clicável-mas-inerte. B2: quando a
      // trava caiu, a leitura SOLTA o que ela mesma desabilitou — os donos de
      // etapa reusam hosts persistentes entre pinturas, e um disabled
      // esquecido viraria botão morto com motivo obsoleto.
      if (motivoLeitura) { porEmLeitura(c, motivoLeitura); }
      else { tirarDaLeitura(c); }
      return c;
    }
    // Só desabilita o que estava VIVO — e assina com data-pz-leitura pra
    // soltar depois. O que o DONO desabilitou (com o motivo dele) é dele.
    function porEmLeitura(no, motivo) {
      var tag = String(no.tagName || "").toUpperCase();
      if ((tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" ||
           tag === "TEXTAREA") && !no.disabled) {
        no.disabled = true;
        no.title = motivo;
        try {
          no.setAttribute("title", motivo);
          no.setAttribute("data-pz-leitura", "1");
        } catch (eT) {}
      }
      var filhos = no.children || [];
      for (var i = 0; i < filhos.length; i++) { porEmLeitura(filhos[i], motivo); }
    }
    function tirarDaLeitura(no) {
      var assinado = "";
      try { assinado = no.getAttribute ? no.getAttribute("data-pz-leitura") : ""; }
      catch (eG) { assinado = ""; }
      if (assinado === "1") {
        no.disabled = false;
        no.title = "";
        try {
          no.setAttribute("title", "");
          no.setAttribute("data-pz-leitura", "");
        } catch (eT2) {}
      }
      var filhos = no.children || [];
      for (var i = 0; i < filhos.length; i++) { tirarDaLeitura(filhos[i]); }
    }
    // Decisão 30 + 27: no modo FILA o corpo REAL da etapa 4/5/6 pode já estar
    // hospedado DENTRO do card «Gerar ideia». Os donos reusam um host
    // persistente, então pintar o mesmo corpo duas vezes no mesmo paint MOVE o
    // nó pra segunda cópia — a de baixo, na linha em leitura, desabilitada.
    // Uma cópia só, e ela é a do card.
    // A fase entra na conta: o card só existe enquanto a ARMAÇÃO está na tela.
    // Quando a fila parte (ou retoma, ou pousa), a armação sai do DOM inteira —
    // e um eco dizendo «está aberta no card aqui em cima» apontaria um card que
    // não existe mais. O eco só vale enquanto o card vale.
    function hospedadaNaFila(st, id) {
      if (st.modo !== "fila") { return false; }
      try {
        var dona = VIBE.produzirFila;
        if (!dona || typeof dona.dados !== "function") { return false; }
        var d = dona.dados() || {};
        var fase = String(d.fase || "");
        if (fase !== "armando" && fase !== "cancelada") { return false; }
        return String(d.config || "") === String(id);
      } catch (e) { return false; }
    }
    function linhaDaEtapa(etapa, st, motivoLeitura) {
      var sit = VIBE.produzir.situacao(etapa.id, st);
      var aberta = st.aberta === etapa.id;
      var sec = el("section", "pz-etapa pz-etapa-" + sit + (aberta ? " on" : ""));
      // ÂNCORA da etapa (cutover F6 · B2): é por ela que um deep-link vindo de
      // fora rola a tela até a etapa que acabou de abrir. Aditiva de propósito
      // — nenhuma regra de CSS depende dela, e o id é o do registro («decup»,
      // não «decupagem»), pra não existir uma segunda grafia por aí.
      sec.setAttribute("data-etapa", etapa.id);
      var cab = el("button", "pz-etapa-cab");
      cab.type = "button";
      cab.addEventListener("click", protegido(function () {
        VIBE.produzir.abrirEtapa(etapa.id);
      }));
      cab.setAttribute("aria-expanded", aberta ? "true" : "false");
      cab.appendChild(el("span", "pz-etapa-marca", MARCAS[sit] || ""));
      cab.appendChild(el("span", "pz-etapa-nome", etapa.n + " · " + etapa.nome));
      // a linha fechada é o resumo REAL que a etapa publicou («74 vídeos do
      // cartão · backup ✓»); sem ele, fica a frase de posse da F3
      var doDono = String((((st.etapas || {})[etapa.id]) || {}).resumo || "");
      var resumo = sit === "travado" ? VIBE.produzir.travaDe(etapa.id, st)
        : (doDono || etapa.resumo);
      cab.appendChild(el("span", "pz-etapa-resumo", "— " + resumo));
      cab.appendChild(el("span", "pz-etapa-seta", aberta ? "▾" : "▸"));
      sec.appendChild(cab);
      if (aberta && hospedadaNaFila(st, etapa.id)) {
        var eco = el("div", "pz-etapa-corpo");
        eco.appendChild(el("div", "pz-etapa-trava", ESPELHADA_NA_FILA));
        sec.appendChild(eco);
      } else if (aberta) {
        sec.appendChild(corpoDaEtapa(etapa, sit, st, motivoLeitura));
      }
      return sec;
    }
    // O modo FILA é do produzir-fila.js — a casca só hospeda. Sem o módulo
    // carregado fica o aviso honesto (e NENHUMA etapa clicável-mas-inerte).
    function moduloDaFila() {
      var dona = VIBE.produzirFila;
      return dona && typeof dona.corpo === "function" ? dona : null;
    }
    function cartaoDaFila(st) {
      var dona = moduloDaFila(), real = null;
      if (dona) {
        try { real = dona.corpo(st); } catch (eFila) { real = null; }
        if (real) { return real; }
      }
      var c = el("section", "pz-fila");
      c.appendChild(el("div", "pz-fila-t", "⚡ a FILA não abriu desta vez"));
      c.appendChild(el("div", "pz-fila-d",
        "Feche e abra o painel para tentar de novo. As ferramentas soltas " +
        "(música, ideia, resumo, fala) continuam na aba Livre."));
      return c;
    }
    // no modo FILA a linha fica SEMPRE em leitura (quem mexe são as caixas);
    // no Manual, só enquanto a fila está viva (R6 — produzir.filaTrava)
    function motivoLeituraDaLinha(st) {
      if (st.modo === "fila") {
        var dona = moduloDaFila();
        if (dona && dona.motivoLeitura) {
          try {
            var motivo = String(dona.motivoLeitura() || "");
            if (motivo) { return motivo; }
          } catch (eMotivo) {}
        }
        return "Aqui as etapas ficam em leitura: aqui você mexe pelas " +
          "caixas de marcar da fila.";
      }
      return String(VIBE.produzir.filaTrava() || "");
    }
    function pintarCorpo(st) {
      corpo.innerHTML = "";
      var motivo = motivoLeituraDaLinha(st);
      if (st.modo === "fila") {
        corpo.appendChild(cartaoDaFila(st));
        // Decisão 32: a FILA é uma superfície única. Cada checkbox hospeda o
        // corpo real da etapa dentro do próprio card; repetir abaixo as oito
        // linhas do Manual criava dois acordeões para a mesma configuração e
        // deixava a cópia inferior deliberadamente inerte.
        return;
      } else if (motivo) {
        corpo.appendChild(el("div", "pz-leitura-nota", motivo));
      }
      var etapas = VIBE.produzir.ETAPAS;
      for (var i = 0; i < etapas.length; i++) {
        corpo.appendChild(linhaDaEtapa(etapas[i], st, motivo));
      }
    }

    function pintar() {
      if (encerrada) { return; }
      var st = VIBE.produzir.dados();
      pintarChip(st);
      pintarSwitch(st);
      pintarCorpo(st);
    }

    // Cada etapa com módulo próprio acorda ANTES da primeira pintura: assim a
    // linha nasce com o estado real (o que já foi feito neste projeto aparece
    // verde) em vez de piscar «aberto» e se corrigir no repaint seguinte.
    function acordarDonos(gesto) {
      var donos = VIBE.produzirEtapas || {}, id;
      for (id in donos) {
        if (!Object.prototype.hasOwnProperty.call(donos, id)) { continue; }
        if (!donos[id] || typeof donos[id][gesto] !== "function") { continue; }
        try { donos[id][gesto](); } catch (eAcordar) {}
      }
    }
    acordarDonos("iniciar");
    // o dono do modo FILA acorda junto (mesmo contrato iniciar/parar): é no
    // iniciar dele que a fila viva reata e a aterrissagem pendente pousa (F5c)
    try {
      if (VIBE.produzirFila && VIBE.produzirFila.iniciar) { VIBE.produzirFila.iniciar(); }
    } catch (eFilaIniciar) {}

    // a leitura da sequência começa antes da primeira pintura: assim o chip
    // nasce dizendo «lendo…» em vez de mentir «nenhuma sequência aberta»
    VIBE.produzir.lerSequencia("abrir a aba Produzir");
    cancelar = VIBE.produzir.assinar(pintar);
    pintar();

    return function () {
      if (encerrada) { return; }
      encerrada = true;
      acordarDonos("parar");           // relógios de progresso morrem com a aba
      // F0 (25/09): a FILA é a exceção — com lote rodando, o parar() dela só
      // solta a tela; o relógio segue espelhando o cartão do rodapé
      try {
        if (VIBE.produzirFila && VIBE.produzirFila.parar) { VIBE.produzirFila.parar(); }
      } catch (eFilaParar) {}
      if (cancelar) { cancelar(); cancelar = null; }
      if (previa && previa.destruir) {
        try { previa.destruir(); } catch (eD) {}
      }
      previa = null;
    };
  }

  // WP6: a casca é quem navega (R13: nenhum clique da FILA muda a tela) —
  // o preflight da fila pede «abrir Ajustes» e a casca leva
  function navegar(aba) {
    try { if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba(String(aba || "")); } } catch (e) {}
  }
  VIBE.produzirUi = { render: render, navegar: navegar };
})();
