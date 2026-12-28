/* DECUPA.VIDEO v4 — ui.js
   Componentes DOM reutilizáveis. Funções (quase) puras que retornam elementos.
   Regra da casa: resultado no título, jargão no "?", zero emoji (só SVG),
   números em monospace, cor por família via classes fam-*. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var icons = VIBE.icons;
  var modaisAbertos = [];

  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (html != null) { e.innerHTML = html; }
    return e;
  }
  function famClass(f) { return "fam-" + (f || "lar"); }

  // ---------- glassCard(familia, icone, titulo, subtitulo, opts) ----------
  function glassCard(familia, icone, titulo, subtitulo, opts) {
    opts = opts || {};
    var card = h("div", "glass " + famClass(familia));
    if (icone) { card.appendChild(icons.el(icone, opts.iconSize || 18)); }
    var txt = h("div", "glass-txt");
    txt.appendChild(h("b", null, titulo));
    if (subtitulo) { txt.appendChild(h("small", null, subtitulo)); }
    card.appendChild(txt);
    if (opts.onClick) { card.classList.add("clickable"); card.addEventListener("click", opts.onClick); }
    return card;
  }

  // ---------- tile(ferramenta {id, icone, nome, familia, fase, onClick}) ----------
  function tile(ferr) {
    var t = h("button", "tile " + famClass(ferr.familia));
    t.appendChild(icons.el(ferr.icone, 22));
    t.appendChild(h("small", "tile-nome", ferr.nome));
    if (ferr.fase) { t.appendChild(h("span", "tile-fase", ferr.fase)); }
    if (ferr.onClick) { t.addEventListener("click", ferr.onClick); }
    return t;
  }

  // ---------- chip(label, count, ativo, opts) ----------
  function chip(label, count, ativo, opts) {
    opts = opts || {};
    var cls = "chip" + (ativo ? " on" : "") + (opts.familia ? " " + famClass(opts.familia) : "");
    var c = h("button", cls);
    if (opts.texto) {
      var seguro = document.createElement("span");
      seguro.textContent = label == null ? "" : String(label);
      c.appendChild(seguro);
    } else if (label && typeof label === "object" && label.appendChild) {
      c.appendChild(label);
    } else if (label != null) {
      c.innerHTML = String(label);
    }
    if (count != null) {
      var numero = document.createElement("span");
      numero.className = "chip-n num";
      numero.textContent = String(count);
      c.appendChild(numero);
    }
    if (opts.onClick) { c.addEventListener("click", opts.onClick); }
    return c;
  }

  // ---------- sliderVivo(label, min, max, val, format) -> {el, valor(), aoMudar(fn)} ----------
  function sliderVivo(label, min, max, val, format) {
    format = format || function (v) { return String(v); };
    var wrap = h("div", "sl");
    var top = h("div", "sl-top");
    top.appendChild(h("label", null, label));
    var vv = h("span", "sl-val num", format(val));
    top.appendChild(vv);
    var input = document.createElement("input");
    input.type = "range"; input.min = min; input.max = max; input.value = val; input.className = "sl-range";
    wrap.appendChild(top); wrap.appendChild(input);
    function pintar() {
      var p = ((Number(input.value) - min) / (max - min)) * 100;
      input.style.background =
        "linear-gradient(90deg, rgba(var(--c-rgb,255,122,60),.95) 0%, rgba(var(--c-rgb,255,122,60),.55) " +
        p + "%, #242428 " + p + "%, #242428 100%)";
    }
    pintar();
    var cb = null;
    input.addEventListener("input", function () {
      vv.textContent = format(Number(input.value));
      pintar();
      if (cb) { cb(Number(input.value)); }
    });
    return {
      el: wrap,
      valor: function () { return Number(input.value); },
      aoMudar: function (fn) { cb = fn; }
    };
  }

  // ---------- toggle(label, val) -> elemento com .valor() ----------
  function toggle(label, val) {
    var wrap = h("label", "tgl" + (val ? " on" : ""));
    var input = document.createElement("input");
    input.type = "checkbox"; input.checked = !!val; input.className = "tgl-in";
    wrap.appendChild(input);
    wrap.appendChild(h("span", "tgl-sw", "<i></i>"));
    wrap.appendChild(h("span", "tgl-lab", label));
    input.addEventListener("change", function () { wrap.classList.toggle("on", input.checked); });
    wrap.valor = function () { return input.checked; };
    return wrap;
  }

  // ---------- histórico de notificações (o "log" do sino no topo) ----------
  // Todo toast some da tela em 3,2s; aqui ele fica guardado pro editor reler
  // depois (pedido 2026-07-19 — "as notificações somem antes de eu ler").
  // Só memória da sessão, com teto; duplicata consecutiva idêntica vira ×N.
  var NOTIF_TETO = 120;
  var notifItens = [];        // {msg, tipo, ts:Date, vezes}
  var notifNaoVistos = 0;
  var notifOuvintes = [];
  function notifAvisar() {
    for (var i = 0; i < notifOuvintes.length; i++) {
      try { notifOuvintes[i](); } catch (e) {}
    }
  }
  function notifRegistrar(msg, tipo) {
    var texto = (msg == null) ? "" : String(msg);
    var kind = tipo || "ok";
    var ultimo = notifItens.length ? notifItens[notifItens.length - 1] : null;
    if (ultimo && ultimo.msg === texto && ultimo.tipo === kind) {
      ultimo.vezes = (ultimo.vezes || 1) + 1;
      ultimo.ts = new Date();
    } else {
      notifItens.push({ msg: texto, tipo: kind, ts: new Date(), vezes: 1 });
      if (notifItens.length > NOTIF_TETO) { notifItens.shift(); }
    }
    notifNaoVistos++;
    notifAvisar();
  }

  // último aviso que trouxe botão. Dois botões pendurados na tela ao mesmo
  // tempo viram ruído: o novo empurra o velho pra fora.
  var toastComAcaoNaTela = null;

  // ---------- toast(msg, tipo, opcoes)  tipo: ok | erro | info ----------
  // opcoes.acao = {rotulo, aoClicar}: o aviso ganha o botão que destrava e
  // PARA de sumir sozinho — um botão que evapora em 3,2s não é ação nenhuma.
  // Quem chama sem opcoes tem o toast de sempre, sem mudança.
  function toast(msg, tipo, opcoes) {
    tipo = tipo || "ok";
    var acao = (opcoes && opcoes.acao) || null;
    var falhaMeta = (opcoes && opcoes.falha) || null;
    var comAcao = !!(acao && acao.rotulo && typeof acao.aoClicar === "function");
    notifRegistrar(msg, tipo);   // guarda no log do sino antes de mostrar
    // toda falha some do toast em 3,2s — mas o rodapé guarda a última até o
    // usuário ver (próxima ação nova ou clique pra dispensar). Ver estado.js.
    if (tipo === "erro" && VIBE.estado && VIBE.estado.falhar) {
      VIBE.estado.falhar(msg, falhaMeta);
    }
    var host = document.getElementById("toast-host");
    if (!host) { host = h("div", null); host.id = "toast-host"; document.body.appendChild(host); }
    var t = h("div", "toast toast-" + tipo);
    // O ÍCONE é nosso (icons.svg) e pode ir por innerHTML; a MENSAGEM não. Ela
    // carrega nome de acervo, que vem de um ARQUIVO da biblioteca — justamente o
    // que a feature existe pra trocar entre projetos, HDs e máquinas. Com
    // --enable-nodejs --mixed-context um `onerror=` injetado teria require() na
    // mão. Por textContent o nome também para de SUMIR: "Casamento <Noivo> & Ana"
    // aparece inteiro em vez de perder o <Noivo> como tag desconhecida.
    t.innerHTML = icons.svg(tipo === "erro" ? "aviso" : "check", 14);
    var tSpan = document.createElement("span");
    tSpan.textContent = (msg == null) ? "" : String(msg);
    t.appendChild(tSpan);
    function sumir() {
      t.classList.remove("show");
      setTimeout(function () { if (t.parentNode) { t.parentNode.removeChild(t); } }, 300);
    }
    if (comAcao) {
      if (toastComAcaoNaTela) {
        try { toastComAcaoNaTela(); } catch (eAnterior) {}
      }
      toastComAcaoNaTela = sumir;
      var btn = h("button", "btn-mini toast-btn");
      btn.type = "button";
      btn.textContent = String(acao.rotulo);
      btn.addEventListener("click", function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        toastComAcaoNaTela = null;
        sumir();
        acao.aoClicar();
      });
      t.appendChild(btn);
      var fechar = h("button", "toast-x", icons.svg("fechar", 12));
      fechar.type = "button";
      fechar.setAttribute("title", "Dispensar");
      fechar.addEventListener("click", function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        toastComAcaoNaTela = null;
        sumir();
      });
      t.appendChild(fechar);
      t.className += " toast-com-acao";
    }
    host.appendChild(t);
    setTimeout(function () { t.classList.add("show"); }, 10);
    if (!comAcao) { setTimeout(sumir, 3200); }
    return t;
  }

  // ---------- statusBar() -> {el, atualizar()} (lê do estado central e se reconstrói) ----------
  // 3 estados: trabalhando (ação em curso, termina em "…"), sucesso (check, como
  // sempre foi) e falha (persiste até a próxima ação nova ou clique de dispensar).
  function statusBar() {
    var bar = h("div", "statusbar"); bar.id = "statusbar";
    function render() {
      var e = VIBE.estado.dados();
      var pool = e.pool || {}, grade = e.grade || {};
      var contexto = e.contexto || {};
      var gradeDestaSequencia = !!(contexto.sequenceId &&
        String(grade.sequenceId || "") === String(contexto.sequenceId || "") &&
        String(grade.projectId || "") === String(contexto.projectId || ""));
      var falha = e.falha || {};
      var falhaTexto = falha.motivo || falha.texto;
      var falhaAtiva = !!(falhaTexto && !falha.vista);
      var trabalhando = !falhaAtiva && /…\s*$/.test(e.ultimaAcao || "");
      bar.classList.toggle("st-erro", falhaAtiva);
      bar.classList.toggle("st-trabalhando", trabalhando);
      var icone = falhaAtiva ? icons.svg("aviso", 13) : icons.svg("check", 13);
      var acaoTxt = falhaAtiva ? falhaTexto : (e.ultimaAcao ? e.ultimaAcao : "—");
      bar.innerHTML = icone;
      var poolEl = h("span", "sb-item", "pool ");
      var poolNome = document.createElement("b");
      poolNome.className = "sb-pool";
      poolNome.textContent = (pool.simbolo ? pool.simbolo + " " : "") + (pool.nome || "—");
      poolEl.appendChild(poolNome);
      var poolN = document.createElement("span");
      poolN.className = "num"; poolN.textContent = " " + String(pool.count != null ? pool.count : "—");
      poolEl.appendChild(poolN); bar.appendChild(poolEl);
      bar.appendChild(h("span", "sb-sep", "·"));
      var gradeEl = h("span", "sb-item", "grade ");
      var gradeN = document.createElement("span");
      gradeN.className = "num"; gradeN.textContent = String(
        gradeDestaSequencia && grade.bpm != null ? grade.bpm : "—");
      gradeEl.appendChild(gradeN);
      var bpm = document.createElement("span"); bpm.textContent = " BPM"; gradeEl.appendChild(bpm);
      bar.appendChild(gradeEl); bar.appendChild(h("span", "sb-sep", "·"));
      var acaoEl = document.createElement("span");
      acaoEl.className = "sb-item sb-acao" + (falhaAtiva ? " sb-acao-erro" : "");
      acaoEl.textContent = acaoTxt; bar.appendChild(acaoEl);
      if (falhaAtiva) {
        var db = h("button", "sb-dispensar", icons.svg("fechar", 11));
        db.type = "button"; db.title = "dispensar";
        db.addEventListener("click", function (ev) { ev.stopPropagation(); VIBE.estado.dispensarFalha(); });
        bar.appendChild(db);
      }
    }
    render();
    VIBE.estado.assinar(render);
    return { el: bar, atualizar: render };
  }

  // ---------- stepper(estacoes[{id,nome,icone}], atual, feitas{}, onClick) ----------
  function stepper(estacoes, atual, feitas, onClick) {
    var wrap = h("div", "stepper");
    estacoes.forEach(function (st, i) {
      if (i > 0) {
        var anteriorFeita = feitas && feitas[estacoes[i - 1].id];
        wrap.appendChild(h("span", "step-line" + (anteriorFeita ? " done" : "")));
      }
      var feito = feitas && feitas[st.id];
      var on = st.id === atual;
      var s = h("button", "step" + (on ? " on" : "") + (feito ? " done" : ""));
      var dot = h("span", "step-dot", feito ? icons.svg("check", 12) : icons.svg(st.icone || "config", 12));
      s.appendChild(dot);
      s.appendChild(h("small", null, st.nome));
      if (onClick) { s.addEventListener("click", function () { onClick(st.id); }); }
      wrap.appendChild(s);
    });
    return wrap;
  }

  // ---------- ajudaBtn(texto) — micro-ajuda de 2 linhas num popover ----------
  function ajudaBtn(texto) {
    var b = h("button", "help-btn", icons.svg("ajuda", 14));
    b.type = "button"; b.setAttribute("title", "ajuda");
    b.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var ex = document.querySelector(".help-pop");
      if (ex && ex.parentNode) { ex.parentNode.removeChild(ex); }
      var pop = h("div", "help-pop"); pop.textContent = texto;
      b.parentNode.appendChild(pop);
      var fecha = function () { if (pop.parentNode) { pop.parentNode.removeChild(pop); } document.removeEventListener("click", fecha); };
      setTimeout(function () { document.addEventListener("click", fecha); }, 10);
    });
    return b;
  }

  // ---------- balaoPrimeiraVisita(id, texto, alvo) — 1 frase com "entendi" persistente ----------
  function balaoPrimeiraVisita(id, texto, alvo) {
    if (VIBE.estado.hintVisto(id)) { return null; }
    var b = h("div", "balao");
    b.appendChild(h("span", "balao-txt", texto));
    var ok = h("button", "balao-ok", "entendi");
    ok.addEventListener("click", function () {
      VIBE.estado.marcarHint(id);
      if (b.parentNode) { b.parentNode.removeChild(b); }
    });
    b.appendChild(ok);
    if (alvo && alvo.appendChild) { alvo.appendChild(b); }
    return b;
  }

  // ---------- foco do modal ----------
  //  Enquanto um modal está aberto o foco mora DENTRO dele. Sem isso o botão
  //  que abriu o modal continua focado ATRÁS do overlay: o editor aperta Enter
  //  achando que confirma, o botão de trás dispara de novo e nasce outro modal
  //  por cima — o de baixo fica órfão e, como .modalbg é rgba(0,0,0,.66), cada
  //  camada escurece mais a tela (bug R6-04, "Criar acervo com a seleção trava
  //  e a tela vai apagando").
  function focaveisDe(el) {
    var lista = [], i, n;
    try { n = el.querySelectorAll("input,textarea,select,button"); } catch (e) { return lista; }
    for (i = 0; i < n.length; i++) { if (!n[i].disabled) { lista.push(n[i]); } }
    return lista;
  }
  function focarDentro(el) {
    var lista = focaveisDe(el), i, tag;
    for (i = 0; i < lista.length; i++) {
      tag = String(lista[i].tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") {
        try { lista[i].focus(); } catch (e) {}
        return;
      }
    }
    // sem campo pra digitar, o foco vai pro PRIMEIRO botão (o "fechar" do
    // cabeçalho, quando existe) — nunca no CTA, pra um Enter distraído não
    // confirmar nada destrutivo.
    if (lista.length) { try { lista[0].focus(); } catch (e2) {} }
  }

  // ---------- modal(opts) — confirm/aviso ----------
  //  opts: {titulo, corpo(TEXTO), corpoHtml(markup NOSSO), ok,
  //         cancelar(false pra esconder), familia, validarOk, aoOk, aoCancelar,
  //         unico(chave do fluxo: se já houver um modal dessa chave na tela,
  //               ele volta pro topo em vez de nascer outro por cima)}
  //
  //  `corpo` é TEXTO e vai por textContent — seguro por padrão, porque é nele que
  //  entra nome de acervo, nome de sequência e caminho de arquivo. Markup literal
  //  (o <b> dos avisos) vive em `corpoHtml`, que é sempre string nossa, escrita à
  //  mão no código. Se algum dia um dos dois receber dado do editor, é `corpo`.
  function modal(opts) {
    opts = opts || {};
    var i0;
    // o mesmo fluxo não abre dois modais: o que já está na tela volta pro foco
    if (opts.unico) {
      for (i0 = 0; i0 < modaisAbertos.length; i0 += 1) {
        if (modaisAbertos[i0].__unico === opts.unico) {
          focarDentro(modaisAbertos[i0]);
          return modaisAbertos[i0].__handle;
        }
      }
    }
    var bg = h("div", "modalbg");
    var m = h("div", "modal " + famClass(opts.familia));
    var encerrado = false;
    var focoAnterior = null;
    try {
      focoAnterior = (document.activeElement && document.activeElement.focus &&
        document.activeElement !== document.body) ? document.activeElement : null;
    } catch (eFoco) { focoAnterior = null; }
    if (opts.titulo) {
      var head = h("div", "modal-head");
      head.appendChild(h("b", null, opts.titulo));
      var x = h("button", "modal-x", icons.svg("fechar", 16));
      x.setAttribute("title", "Fechar");
      x.setAttribute("aria-label", "Fechar janela");
      x.addEventListener("click", function () {
        escolher(opts.aoFecharSemEscolha || opts.aoCancelar);
      });
      head.appendChild(x);
      m.appendChild(head);
    }
    var corpoBody = h("div", "modal-body", opts.corpoHtml || "");
    if (opts.corpo != null && String(opts.corpo) !== "") {
      var corpoTxt = document.createElement("div");
      corpoTxt.textContent = String(opts.corpo);
      corpoBody.appendChild(corpoTxt);
    }
    if (opts.corpoEl) { try { corpoBody.appendChild(opts.corpoEl); } catch (eEl) {} }
    m.appendChild(corpoBody);
    var row = h("div", "modal-row");
    if (opts.cancelar !== false) {
      var c = h("button", "btn sec", opts.cancelar || "cancelar");
      c.addEventListener("click", function () { escolher(opts.aoCancelar); });
      row.appendChild(c);
    }
    var ok = h("button", "btn cta " + famClass(opts.familia), opts.ok || "ok");
    ok.addEventListener("click", function () {
      var passou = true;
      if (opts.validarOk) {
        // validação que explode não pode deixar o editor preso num modal mudo:
        // o erro aparece e o modal continua na tela pra ele cancelar.
        try { passou = opts.validarOk() !== false; }
        catch (eVal) {
          passou = false;
          toast("Não consegui conferir o que você preencheu. " +
            String((eVal && eVal.message) || eVal || "erro"), "erro");
        }
      }
      if (!passou) { return; }
      escolher(opts.aoOk);
    });
    row.appendChild(ok);
    m.appendChild(row);
    bg.appendChild(m);
    document.body.appendChild(bg);
    if (opts.unico) { bg.__unico = opts.unico; }
    modaisAbertos.push(bg);
    focarDentro(bg);
    bg.addEventListener("click", function (e) {
      if (e.target === bg) {
        escolher(opts.aoFecharSemEscolha || opts.aoCancelar);
      }
    });
    function aoTeclar(e) {
      if (!e || modaisAbertos[modaisAbertos.length - 1] !== bg) { return; }
      if (e.key === "Escape" || e.keyCode === 27) {
        if (e.preventDefault) { e.preventDefault(); }
        if (e.stopPropagation) { e.stopPropagation(); }
        escolher(opts.aoFecharSemEscolha || opts.aoCancelar);
        return;
      }
      // o Tab circula DENTRO do modal: escapar pro botão de trás é o que fazia
      // o Enter seguinte abrir outro modal e empilhar overlay.
      if (e.key === "Tab" || e.keyCode === 9) {
        var lista = focaveisDe(bg), atual, pos, proximo;
        if (!lista.length) { return; }
        try { atual = document.activeElement; } catch (eAtivo) { atual = null; }
        pos = -1;
        for (var iT = 0; iT < lista.length; iT += 1) { if (lista[iT] === atual) { pos = iT; break; } }
        if (pos < 0) { proximo = lista[0]; }
        else if (e.shiftKey) { proximo = lista[(pos - 1 + lista.length) % lista.length]; }
        else { proximo = lista[(pos + 1) % lista.length]; }
        if (e.preventDefault) { e.preventDefault(); }
        if (proximo && proximo.focus) { try { proximo.focus(); } catch (eF) {} }
      }
    }
    if (document.addEventListener) { document.addEventListener("keydown", aoTeclar); }
    function fechar() {
      var i;
      if (encerrado) { return false; }
      encerrado = true;
      if (document.removeEventListener) { document.removeEventListener("keydown", aoTeclar); }
      for (i = modaisAbertos.length - 1; i >= 0; i -= 1) {
        if (modaisAbertos[i] === bg) { modaisAbertos.splice(i, 1); break; }
      }
      if (bg.parentNode) { bg.parentNode.removeChild(bg); }
      // devolve o foco: pro modal que ficou embaixo, ou pra quem abriu este.
      if (modaisAbertos.length) { focarDentro(modaisAbertos[modaisAbertos.length - 1]); }
      else if (focoAnterior && focoAnterior.focus) { try { focoAnterior.focus(); } catch (eDev) {} }
      return true;
    }
    function escolher(callback) {
      if (!fechar()) { return false; }
      if (callback) { callback(); }
      return true;
    }
    var handle = { el: bg, fechar: fechar, escolher: escolher };
    bg.__handle = handle;
    return handle;
  }

  // ---------- perguntarAcervoExistente(nome, info) ----------
  //  O nome que o editor digitou já está ocupado na biblioteca.
  //  -> Promise "somar" | "refazer" | "outro" | null (cancelou)
  //
  //  Mora AQUI, e não em cada tela, porque três cópias divergem — e a que
  //  divergir vira o caminho que substitui a curadoria sem perguntar. Era o
  //  item 1.1 do QA de 20/jul: guardar com um nome existente trocava 567 takes
  //  em silêncio, porque o painel mandava `modo:"refazer"` fixo.
  //
  //  Tudo é construído em DOM, não em string: o `nome` vem do teclado do editor
  //  e entra por textContent. É a mesma borda que o 1.7 fechou — nome de acervo
  //  nunca vira markup.
  function perguntarAcervoExistente(nome, info) {
    info = info || {};
    return new Promise(function (res) {
      // a contagem só aparece quando é confiável: um "0 take(s)" inventado faria
      // o editor achar que o acervo esvaziou e mandar refazer sem medo
      var quanto;
      if (info.incerto) {
        quanto = "não consegui conferir sua biblioteca agora, então pode ser que " +
          "já exista um acervo com esse nome.";
      } else if (info.ilegivel) {
        quanto = "já existe um acervo com esse nome, mas não consegui abrir o " +
          "arquivo dele pra contar o que tem dentro.";
      } else if (info.takes > 0) {
        quanto = "o acervo guardado com esse nome tem " + info.takes + " take(s) escolhido(s).";
      } else {
        quanto = "já existe um acervo com esse nome na sua biblioteca.";
      }

      var caixa = h("div");
      var linhaTxt = document.createElement("div");
      linhaTxt.textContent = "«" + String(nome == null ? "" : nome) + "» — " + quanto;
      caixa.appendChild(linhaTxt);
      caixa.appendChild(h("div", "fx-note",
        "<b>Somar</b> decupa só o material novo e junta ao que já está lá (arquivo " +
        "repetido é pulado). <b>Refazer do zero</b> troca a escolha atual desse acervo " +
        "pela nova — guardo uma cópia do anterior, mas só use se for isso mesmo. " +
        "<b>Outro nome</b> deixa os dois de pé."));
      var linhaBtn = h("div", "modal-row");
      var bRefazer = h("button", "btn sec", "refazer do zero");
      var bOutro = h("button", "btn sec", "usar outro nome");
      linhaBtn.appendChild(bRefazer);
      linhaBtn.appendChild(bOutro);
      caixa.appendChild(linhaBtn);

      // "somar" é o CTA de propósito: é a única das três que não descarta nada.
      var m = modal({
        titulo: "Esse nome já está ocupado", familia: "tea", corpoEl: caixa,
        ok: "somar ao que já tem", cancelar: "cancelar",
        aoOk: function () { res("somar"); },
        aoCancelar: function () { res(null); }
      });
      bRefazer.addEventListener("click", function () {
        m.escolher(function () { res("refazer"); });
      });
      bOutro.addEventListener("click", function () {
        m.escolher(function () { res("outro"); });
      });
    });
  }

  // ---------- botao(label, opts) ----------
  //  opts: {familia, cta, classe, icone, onClick}
  function botao(label, opts) {
    opts = opts || {};
    var b = h("button", "btn " + (opts.classe || ""),
      (opts.icone ? icons.svg(opts.icone, 16) + " " : "") + "<span>" + label + "</span>");
    if (opts.familia) { b.classList.add(famClass(opts.familia)); }
    if (opts.cta) { b.classList.add("cta"); }
    if (opts.onClick) { b.addEventListener("click", opts.onClick); }
    return b;
  }

  // ---------- emConstrucao(familia, icone, titulo, fase, desc) — cartão placeholder ----------
  function emConstrucao(familia, icone, titulo, fase, desc) {
    var wrap = h("div", "construcao " + famClass(familia));
    var head = h("div", "construcao-head");
    head.appendChild(icons.el(icone || "config", 22));
    head.appendChild(h("b", "construcao-tit", titulo));
    if (fase) { head.appendChild(h("span", "fase-tag", fase)); }
    wrap.appendChild(head);
    if (desc) { wrap.appendChild(h("p", "construcao-desc", desc)); }
    return wrap;
  }

  VIBE.ui = {
    h: h, famClass: famClass,
    glassCard: glassCard, tile: tile, chip: chip, sliderVivo: sliderVivo,
    toggle: toggle, toast: toast, statusBar: statusBar, stepper: stepper,
    ajudaBtn: ajudaBtn, balaoPrimeiraVisita: balaoPrimeiraVisita, modal: modal,
    perguntarAcervoExistente: perguntarAcervoExistente,
    botao: botao, emConstrucao: emConstrucao,
    // log de notificações (o sino no topo lê daqui)
    notifRegistrar: notifRegistrar,
    notifLista: function () { return notifItens.slice().reverse(); },   // mais novo primeiro
    notifNaoVistos: function () { return notifNaoVistos; },
    notifVisto: function () { notifNaoVistos = 0; notifAvisar(); },
    notifLimpar: function () { notifItens.length = 0; notifNaoVistos = 0; notifAvisar(); },
    notifAoMudar: function (fn) { if (typeof fn === "function") { notifOuvintes.push(fn); } }
  };
})();
