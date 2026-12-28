/* DECUPA.VIDEO v4 — calibrador-decupagem.js
   UI/ponte fina da F13b. O motor e as regras de escolha continuam no Python;
   este modulo coleta IN/OUT, traduz as metricas e guarda o perfil do projeto. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var contadorTmp = 0;
  var modalAberto = false;
  var avaliando = false;
  var salvando = false;

  function lista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function objeto(v) { return !!v && typeof v === "object" && !lista(v); }
  function numero(v) {
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function texto(v) { return v == null ? "" : String(v); }
  function caminho(v) { return texto(v).replace(/\\/g, "/"); }
  function basename(v) {
    var partes = caminho(v).split("/");
    return (partes[partes.length - 1] || "fonte").replace(/\.[^.]+$/, "");
  }
  function hashTexto(v) {
    var s = texto(v), h = 2166136261, i;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    s = (h >>> 0).toString(16);
    while (s.length < 8) { s = "0" + s; }
    return s;
  }
  function errMsg(e) {
    return (e && e.message) ? texto(e.message) : texto(e || "erro inesperado");
  }
  function copiar(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  }
  function elTexto(tag, classe, valor) {
    var el = document.createElement(tag);
    if (classe) { el.className = classe; }
    el.textContent = texto(valor);
    return el;
  }

  function montarAmostras(takes, valores) {
    var porChave = {}, ordem = [], i, take, faixa, manifesto, cacheId, chave, fonteId;
    takes = lista(takes) ? takes : [];
    valores = lista(valores) ? valores : [];
    if (!takes.length || takes.length !== valores.length) {
      throw new Error("A seleção de exemplos mudou. Marque os takes novamente.");
    }
    for (i = 0; i < takes.length; i++) {
      take = objeto(takes[i]) ? takes[i] : {};
      faixa = objeto(valores[i]) ? valores[i] : {};
      manifesto = caminho(take.eventoManifesto);
      cacheId = texto(take.src).replace(/^\s+|\s+$/g, "");
      var ini = numero(faixa["in"]), fim = numero(faixa.out);
      if (!manifesto || !cacheId) {
        throw new Error("Um take perdeu a ligação com sua análise de origem.");
      }
      if (ini == null || fim == null || ini < 0 || fim <= ini) {
        throw new Error("Em cada exemplo, o OUT precisa ficar depois do IN.");
      }
      chave = manifesto.toLowerCase() + "|" + texto(take.eventoId).toLowerCase() + "|" + cacheId.toLowerCase();
      if (!porChave[chave]) {
        fonteId = cacheId + "__" + hashTexto(chave);
        porChave[chave] = {
          fonte_id: fonteId,
          cache_id: cacheId,
          manifesto: manifesto,
          takes_editor: []
        };
        ordem.push(porChave[chave]);
      }
      porChave[chave].takes_editor.push({
        "in": Math.round(ini * 1000) / 1000,
        out: Math.round(fim * 1000) / 1000
      });
    }
    return ordem;
  }

  function percentual(v) {
    var n = Math.max(0, Math.min(1, Number(v) || 0));
    return String(Math.round(n * 100)) + "%";
  }
  function segundosRelativos(v) {
    var n = Number(v) || 0, lado = n > 0 ? "depois" : (n < 0 ? "antes" : "igual");
    if (!n) { return lado; }
    return Math.abs(n).toFixed(2).replace(".", ",") + " s " + lado;
  }
  function metricasLeigas(avaliacao) {
    avaliacao = objeto(avaliacao) ? avaliacao : {};
    var total = Math.max(0, Number(avaliacao.takes_editor) || 0);
    return [
      { rotulo: "cortes iguais aos seus", valor: (Number(avaliacao.casados) || 0) + " de " + total },
      { rotulo: "encaixe médio dos in/out", valor: percentual(avaliacao.iou_medio) },
      { rotulo: "juntou takes que você separou", valor: texto(Number(avaliacao.merges) || 0) },
      { rotulo: "criou takes que você não marcou", valor: texto(Number(avaliacao.extras) || 0) },
      { rotulo: "perdeu takes que você marcou", valor: texto(Number(avaliacao.perdidos) || 0) },
      { rotulo: "IN médio em relação ao seu", valor: segundosRelativos(avaliacao.delta_in_medio_s) },
      { rotulo: "OUT médio em relação ao seu", valor: segundosRelativos(avaliacao.delta_out_medio_s) }
    ];
  }

  function resumoManifestos(descritores) {
    descritores = lista(descritores) ? descritores : [];
    var perfis = {}, ordem = [], temPadrao = false, viu = false, i, man, meta, apps, j, app, chave;
    for (i = 0; i < descritores.length; i++) {
      man = descritores[i] && (descritores[i].man || descritores[i]);
      meta = man && man.perfil_decupagem;
      if (!objeto(meta) || !lista(meta.aplicacoes) || !meta.aplicacoes.length) {
        temPadrao = true; viu = true; continue;
      }
      apps = meta.aplicacoes;
      for (j = 0; j < apps.length; j++) {
        app = objeto(apps[j]) ? apps[j] : {};
        viu = true;
        if (app.baseline === true || !app.perfil_id) { temPadrao = true; continue; }
        chave = texto(app.perfil_id) + "|" + texto(app.revisao);
        if (!perfis[chave]) {
          perfis[chave] = texto(app.perfil_id) + " · revisão " + texto(app.revisao);
          ordem.push(chave);
        }
      }
    }
    if (!viu || !ordem.length) { return "Esta decupagem: padrão."; }
    var partes = ordem.map(function (id) { return perfis[id]; });
    if (temPadrao) { partes.push("partes no padrão"); }
    return "Esta decupagem: " + partes.join(" · ") + ".";
  }

  function perfilAtivo() {
    try {
      return VIBE.projectStore && VIBE.projectStore.perfilDecupagemAtivo ?
        VIBE.projectStore.perfilDecupagemAtivo() : null;
    } catch (e) { return null; }
  }

  function prepararChamadaPipeline(script, args) {
    var novos = lista(args) ? args.slice() : [];
    // Decisão de produto (02/08/2026): próximas decupagens usam sempre o preset
    // padrão "bruto". Perfis antigos continuam guardados para auditoria, mas
    // nunca são materializados nem enviados ao pipeline.
    return { args: novos, temp: null };
  }

  function instalarPontePerfil() {
    var ponte = VIBE.ponte, original;
    if (!ponte || typeof ponte.rodarPython !== "function" || ponte.__perfilDecupagemF13b) { return; }
    original = ponte.rodarPython;
    ponte.rodarPython = function (script, args, aoProgresso, opcoes) {
      var preparado;
      try { preparado = prepararChamadaPipeline(script, args); }
      catch (e) { return Promise.reject(e); }
      var promessa;
      try { promessa = original.call(ponte, script, preparado.args, aoProgresso, opcoes); }
      catch (e2) {
        if (preparado.temp && VIBE.env && VIBE.env.fs) {
          try { VIBE.env.fs.unlinkSync(preparado.temp); } catch (eLimpa) {}
        }
        return Promise.reject(e2);
      }
      return Promise.resolve(promessa).then(function (resultado) {
        if (preparado.temp && VIBE.env && VIBE.env.fs) {
          try { VIBE.env.fs.unlinkSync(preparado.temp); } catch (e3) {}
        }
        return resultado;
      }, function (erro) {
        if (preparado.temp && VIBE.env && VIBE.env.fs) {
          try { VIBE.env.fs.unlinkSync(preparado.temp); } catch (e4) {}
        }
        throw erro;
      });
    };
    ponte.__perfilDecupagemF13b = true;
  }

  function injetarCSS() {
    if (typeof document === "undefined" || document.getElementById("tk-cal-css")) { return; }
    var s = document.createElement("style");
    s.id = "tk-cal-css";
    s.textContent = [
      ".tk-foot-cal{flex-wrap:wrap;}",
      ".tk-cal-ctl{flex:1 0 100%;display:flex;flex-wrap:wrap;gap:5px;padding:7px;border:1px solid rgba(0,229,176,.25);border-radius:8px;background:rgba(0,229,176,.05);}",
      ".tk-cal-acao{flex:1 0 100%!important;padding:8px!important;color:var(--cor-tea2)!important;border-color:rgba(0,229,176,.4)!important;}",
      ".tk-cal-meta{display:flex;align-items:center;gap:5px;min-width:0;flex:1 0 100%;}",
      ".tk-cal-linha{min-width:0;flex:1;color:var(--mut);font-size:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".tk-cal-reset{flex:none;}",
      ".tk-cal-list{display:flex;flex-direction:column;gap:9px;max-height:52vh;overflow-y:auto;margin-top:9px;padding-right:3px;}",
      ".tk-cal-item{padding:8px;border:1px solid var(--linha2);border-radius:7px;background:var(--bg2);}",
      ".tk-cal-item b{display:block;font-size:10.5px;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".tk-cal-mini{position:relative;height:36px;margin:7px 0 5px;border:1px solid var(--linha2);border-radius:7px;background:linear-gradient(180deg,#17171c,#111116);cursor:ew-resize;overflow:visible;touch-action:none;}",
      ".tk-cal-cut{position:absolute;top:8px;bottom:8px;background:rgba(0,229,176,.16);border-top:1px solid rgba(0,229,176,.55);border-bottom:1px solid rgba(0,229,176,.55);pointer-events:none;}",
      ".tk-cal-cursor{position:absolute;top:0;bottom:0;width:2px;background:var(--cor-lar);box-shadow:0 0 7px rgba(255,122,60,.8);pointer-events:none;}",
      ".tk-cal-handle{position:absolute;top:3px;bottom:3px;width:14px;margin-left:-7px;padding:0;border:1px solid var(--cor-tea2);border-radius:5px;background:#143a34;color:var(--cor-tea2);cursor:ew-resize;z-index:2;font:700 8px var(--mono);}",
      ".tk-cal-handle-out{background:#24352f;}",
      ".tk-cal-tempo{position:absolute;right:5px;bottom:1px;color:var(--cor-lar2);font:8px var(--mono);pointer-events:none;}",
      ".tk-cal-par{display:grid;grid-template-columns:36px 70px 1fr;gap:6px;align-items:center;margin-top:4px;}",
      ".tk-cal-par label{font-size:9px;color:var(--mut);font-weight:700;}",
      ".tk-cal-num{width:100%;box-sizing:border-box;padding:4px;background:var(--bg);color:var(--txt);border:1px solid var(--linha2);border-radius:5px;font:10px var(--mono);}",
      ".tk-cal-range{width:100%;accent-color:var(--cor-tea2);}",
      ".tk-cal-aviso{font-size:9.5px;color:var(--mut);margin-top:7px;}",
      ".tk-cal-amostra{font-size:10px;color:var(--mut2);margin-bottom:8px;}",
      ".tk-cal-table{display:grid;grid-template-columns:minmax(0,1fr) 62px 62px;border:1px solid var(--linha2);border-radius:7px;overflow:hidden;}",
      ".tk-cal-cell{padding:5px 6px;border-bottom:1px solid var(--linha2);font-size:9px;min-width:0;}",
      ".tk-cal-cell:nth-last-child(-n+3){border-bottom:none;}",
      ".tk-cal-head{font-weight:700;color:var(--cor-tea2);background:rgba(0,229,176,.06);}",
      ".tk-cal-val{text-align:right;font-family:var(--mono);}",
      ".tk-cal-seguro{margin-top:8px;font-size:9.5px;color:var(--cor-tea2);}",
      ".tk-cal-sem-melhora{margin-top:8px;font-size:9.5px;color:var(--cor-lar2);}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function ligarNumeroERange(campo, arraste, aoMudar) {
    campo.addEventListener("input", function () {
      var n = numero(campo.value);
      if (n == null) { return; }
      if (n > Number(arraste.max)) { arraste.max = texto(n); }
      if (n < Number(arraste.min)) { arraste.min = texto(Math.max(0, n)); }
      arraste.value = texto(n);
      if (aoMudar) { aoMudar(n); }
    });
    arraste.addEventListener("input", function () {
      campo.value = arraste.value;
      if (aoMudar) { aoMudar(numero(campo.value)); }
    });
  }

  function linhaIntervalo(rotulo, valor, maximo, passo) {
    var observador = null;
    var linha = document.createElement("div"); linha.className = "tk-cal-par";
    linha.appendChild(elTexto("label", "", rotulo));
    var campo = document.createElement("input");
    campo.type = "number"; campo.min = "0"; campo.step = passo; campo.value = Number(valor).toFixed(3);
    campo.className = "tk-cal-num"; campo.setAttribute("aria-label", rotulo + " em segundos");
    linha.appendChild(campo);
    var arraste = document.createElement("input");
    arraste.type = "range"; arraste.min = "0"; arraste.max = texto(maximo);
    arraste.step = passo; arraste.value = texto(valor); arraste.className = "tk-cal-range";
    arraste.setAttribute("aria-label", "arrastar " + rotulo);
    linha.appendChild(arraste);
    ligarNumeroERange(campo, arraste, function (n) { if (observador) { observador(n); } });
    return { el: linha, campo: campo, arraste: arraste,
      definir: function (n) { campo.value = texto(n); arraste.value = texto(n); },
      quandoMudar: function (fn) { observador = typeof fn === "function" ? fn : null; } };
  }

  function clamp01(v) { return Math.max(0, Math.min(1, Number(v) || 0)); }

  function criarMiniTimeline(take, inicio, fim, passo, previa) {
    var minimo = Number(take["in"]) || 0;
    var maximo = Number(take.out);
    if (!(maximo > minimo)) { maximo = minimo + Math.max(Number(passo) || 0.04, 0.04); }
    var duracao = maximo - minimo;
    var el = document.createElement("div"); el.className = "tk-cal-mini";
    el.setAttribute("aria-label", "mini-timeline do take; arraste para ver os quadros");
    var corte = document.createElement("div"); corte.className = "tk-cal-cut"; el.appendChild(corte);
    var cursor = document.createElement("div"); cursor.className = "tk-cal-cursor"; el.appendChild(cursor);
    var handleIn = elTexto("button", "tk-cal-handle tk-cal-handle-in", "I");
    var handleOut = elTexto("button", "tk-cal-handle tk-cal-handle-out", "O");
    handleIn.type = "button"; handleOut.type = "button";
    handleIn.setAttribute("aria-label", "arrastar ponto de entrada");
    handleOut.setAttribute("aria-label", "arrastar ponto de saída");
    el.appendChild(handleIn); el.appendChild(handleOut);
    var tempo = elTexto("span", "tk-cal-tempo", ""); el.appendChild(tempo);
    var arrastando = null, vasculhando = false;
    function fracaoDoTempo(valor) { return clamp01((Number(valor) - minimo) / duracao); }
    function tempoDaFracao(fracao) { return minimo + clamp01(fracao) * duracao; }
    function mostrarCursor(fracao) {
      fracao = clamp01(fracao);
      cursor.style.left = (fracao * 100) + "%";
      tempo.textContent = tempoDaFracao(fracao).toFixed(2).replace(".", ",") + " s";
    }
    function atualizarCorte(mostrar) {
      var fi = fracaoDoTempo(inicio.campo.value), fo = fracaoDoTempo(fim.campo.value);
      handleIn.style.left = (fi * 100) + "%";
      handleOut.style.left = (fo * 100) + "%";
      corte.style.left = (fi * 100) + "%";
      corte.style.width = (Math.max(0, fo - fi) * 100) + "%";
      if (mostrar === "in" && previa) { previa.mostrarFracao(fi); }
      if (mostrar === "out" && previa) { previa.mostrarFracao(fo); }
    }
    function scrub(fracao) {
      fracao = clamp01(fracao);
      if (previa) { previa.parar(); previa.mostrarFracao(fracao); }
      else { mostrarCursor(fracao); }
    }
    function arrastar(tipo, fracao) {
      var valor = tempoDaFracao(fracao), minimoEntre = Math.max(Number(passo) || 0, 0.001);
      if (tipo === "in") {
        valor = Math.min(valor, (numero(fim.campo.value) == null ? maximo : numero(fim.campo.value)) - minimoEntre);
        inicio.definir(Number(Math.max(minimo, valor).toFixed(3)));
      } else {
        valor = Math.max(valor, (numero(inicio.campo.value) == null ? minimo : numero(inicio.campo.value)) + minimoEntre);
        fim.definir(Number(Math.min(maximo, valor).toFixed(3)));
      }
      atualizarCorte(tipo);
    }
    function fracaoDoEvento(ev) {
      var r = el.getBoundingClientRect();
      return r.width ? clamp01((ev.clientX - r.left) / r.width) : 0;
    }
    function iniciarHandle(tipo, ev) {
      ev.preventDefault(); ev.stopPropagation(); arrastando = tipo;
      if (el.setPointerCapture) { try { el.setPointerCapture(ev.pointerId); } catch (e) {} }
      if (previa) { previa.parar(); }
      arrastar(tipo, fracaoDoEvento(ev));
    }
    handleIn.addEventListener("pointerdown", function (ev) { iniciarHandle("in", ev); });
    handleOut.addEventListener("pointerdown", function (ev) { iniciarHandle("out", ev); });
    el.addEventListener("pointerdown", function (ev) {
      if (arrastando) { return; }
      vasculhando = true;
      if (el.setPointerCapture) { try { el.setPointerCapture(ev.pointerId); } catch (e) {} }
      scrub(fracaoDoEvento(ev));
    });
    el.addEventListener("pointermove", function (ev) {
      if (arrastando) { arrastar(arrastando, fracaoDoEvento(ev)); }
      else if (vasculhando) { scrub(fracaoDoEvento(ev)); }
    });
    el.addEventListener("pointerup", function (ev) {
      arrastando = null; vasculhando = false;
      if (el.releasePointerCapture) { try { el.releasePointerCapture(ev.pointerId); } catch (e) {} }
    });
    inicio.quandoMudar(function () { atualizarCorte("in"); });
    fim.quandoMudar(function () { atualizarCorte("out"); });
    if (previa && previa.quandoMudar) { previa.quandoMudar(mostrarCursor); }
    atualizarCorte(); mostrarCursor(0);
    return { el: el, handleIn: handleIn, handleOut: handleOut, cursor: cursor,
      scrub: scrub, arrastar: arrastar, mostrarCursor: mostrarCursor };
  }

  function editorIntervalo(take, indice, valor) {
    var box = document.createElement("div"); box.className = "tk-cal-item";
    var nome = basename(take.origAbs || take.src) + " · take " + texto(take._idx || (indice + 1));
    box.appendChild(elTexto("b", "", nome));
    var fps = Math.max(1, Number(take.eventoFps) || 30);
    var passo = (1 / fps).toFixed(6);
    var maximo = Math.max(Number(valor.out) + 5, Number(valor["in"]) + 6, 10);
    var inicio = linhaIntervalo("IN", valor["in"], maximo, passo);
    var fim = linhaIntervalo("OUT", valor.out, maximo, passo);
    var previa = VIBE.takesPreviaUI && VIBE.takesPreviaUI.criar ?
      VIBE.takesPreviaUI.criar(take) : null;
    if (previa) { box.appendChild(previa.el); }
    else { box.appendChild(elTexto("div", "tk-cal-aviso", "Prévia indisponível para este take.")); }
    var timeline = criarMiniTimeline(take, inicio, fim, Number(passo), previa);
    box.appendChild(timeline.el);
    box.appendChild(inicio.el); box.appendChild(fim.el);
    return { el: box, inicio: inicio, fim: fim, timeline: timeline,
      recalcular: function () { if (previa && previa.recalcular) { previa.recalcular(); } }, ler: function () {
      return { "in": numero(inicio.campo.value), out: numero(fim.campo.value) };
    }, destruir: function () { if (previa && previa.destruir) { previa.destruir(); } } };
  }

  function executarCli(acao, pedido) {
    var ponte = VIBE.ponte || {}, env = VIBE.env || {}, cfg = VIBE.config || {}, temp;
    if (!env.isCEP || !env.fs || !ponte.gravarTmp || !ponte.rodarPython) {
      return Promise.reject(new Error(
        "Comparar a calibração precisa do Premiere aberto e de uma decupagem salva."));
    }
    temp = ponte.gravarTmp("calibrador_decupagem_" + Date.now() + "_" + (++contadorTmp) + ".json",
      JSON.stringify(pedido));
    function limpar() { try { env.fs.unlinkSync(temp); } catch (e) {} }
    return ponte.rodarPython(cfg.BRAIN + "/calibrador_decupagem_cli.py",
      [acao, "--entrada", temp], function () {}).then(function (retorno) {
        limpar();
        var resultado = retorno && (retorno.resumo || retorno.ultimaJson);
        if (!objeto(resultado)) { throw new Error("O calibrador não devolveu a comparação."); }
        return resultado;
      }, function (erro) { limpar(); throw erro; });
  }

  function contextoAtual(contexto) {
    try { return !contexto || !contexto.estaAtual || contexto.estaAtual(); }
    catch (e) { return false; }
  }

  function tabelaComparacao(antes, depois) {
    var a = metricasLeigas(antes), d = metricasLeigas(depois), tabela = document.createElement("div"), i;
    tabela.className = "tk-cal-table";
    tabela.appendChild(elTexto("div", "tk-cal-cell tk-cal-head", "O que aconteceu"));
    tabela.appendChild(elTexto("div", "tk-cal-cell tk-cal-head tk-cal-val", "Antes"));
    tabela.appendChild(elTexto("div", "tk-cal-cell tk-cal-head tk-cal-val", "Depois"));
    for (i = 0; i < a.length; i++) {
      tabela.appendChild(elTexto("div", "tk-cal-cell", a[i].rotulo));
      tabela.appendChild(elTexto("div", "tk-cal-cell tk-cal-val", a[i].valor));
      tabela.appendChild(elTexto("div", "tk-cal-cell tk-cal-val", d[i].valor));
    }
    return tabela;
  }

  function confirmarPerfil(resultado, contexto) {
    var store = VIBE.projectStore, projetoId = texto(contexto && contexto.projetoId);
    if (salvando) { return; }
    if (!store || !store.salvarPerfilDecupagem || !store.idDeterministico ||
        !store.proximaRevisaoPerfilDecupagem) {
      VIBE.ui.toast("Não consegui acessar o perfil deste projeto. Nada foi salvo.", "erro");
      return;
    }
    if (!contextoAtual(contexto)) {
      VIBE.ui.toast("O projeto mudou. A comparação foi descartada e nada foi salvo.", "erro");
      return;
    }
    var perfilId = store.idDeterministico("perfil-decupagem", { projetoId: projetoId });
    var revisao = store.proximaRevisaoPerfilDecupagem(perfilId);
    salvando = true;
    if (VIBE.estado && VIBE.estado.acao) { VIBE.estado.acao("salvando calibração…"); }
    executarCli("criar-perfil", {
      projeto_id: projetoId,
      perfil_id: perfilId,
      revisao: revisao,
      deltas: copiar(resultado.deltas_recomendados),
      avaliacao: copiar(resultado),
      candidato: resultado.recomendado
    }).then(function (perfil) {
      if (!contextoAtual(contexto)) {
        throw new Error("O projeto mudou. A calibração não foi salva.");
      }
      store.salvarPerfilDecupagem(perfil);
      if (contexto && contexto.aoMudarPerfil) { contexto.aoMudarPerfil(); }
      if (VIBE.estado && VIBE.estado.acao) { VIBE.estado.acao("calibração salva · revisão " + perfil.revisao); }
      VIBE.ui.toast("Perfil de decupagem salvo · revisão " + perfil.revisao +
        ". A próxima decupagem usará estes ajustes com proxy.", "ok");
    })["catch"](function (erro) {
      VIBE.ui.toast("Não salvei a calibração. " + errMsg(erro), "erro");
    }).then(function () { salvando = false; });
  }

  function mostrarComparacao(resultado, contexto) {
    var avaliacoes = objeto(resultado.avaliacoes) ? resultado.avaliacoes : {};
    var antes = avaliacoes[resultado.baseline], depois = avaliacoes[resultado.recomendado];
    if (!objeto(antes) || !objeto(depois)) {
      throw new Error("A comparação voltou incompleta.");
    }
    var corpo = document.createElement("div"), amostra = resultado.amostra || {};
    corpo.appendChild(elTexto("div", "tk-cal-amostra",
      (Number(amostra.takes_editor) || 0) + " takes seus em " +
      (Number(amostra.fontes) || 0) + ((Number(amostra.fontes) || 0) === 1 ? " arquivo" : " arquivos")));
    corpo.appendChild(tabelaComparacao(antes, depois));
    var melhorou = resultado.recomendado !== resultado.baseline &&
      objeto(resultado.deltas_recomendados) && Object.keys(resultado.deltas_recomendados).length;
    corpo.appendChild(elTexto("div", melhorou ? "tk-cal-seguro" : "tk-cal-sem-melhora",
      melhorou ?
        "Este ajuste não aumentou takes juntos, extras ou perdidos nestes exemplos." :
        "Não achei um ajuste seguro melhor nestes exemplos. Nada será salvo."));
    modalAberto = true;
    VIBE.ui.modal({
      titulo: "Antes e depois", familia: "tea", corpoEl: corpo,
      ok: melhorou ? "Usar este ajuste" : "fechar",
      cancelar: melhorou ? "manter como está" : false,
      aoCancelar: function () { modalAberto = false; },
      aoOk: function () {
        modalAberto = false;
        if (melhorou) { confirmarPerfil(resultado, contexto); }
      }
    });
  }

  function abrir(takes, contexto, anteriores) {
    if (modalAberto || avaliando || salvando) {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("A calibração já está aberta ou trabalhando.", "info"); }
      return;
    }
    takes = lista(takes) ? takes.slice() : [];
    if (!takes.length) {
      VIBE.recusa.avisar("Marque um ou mais cards pelo botão + antes de calibrar.",
        { tipo: "info", destino: "takes" });
      return;
    }
    injetarCSS();
    var listaEl = document.createElement("div"), editores = [], valores = [], i;
    listaEl.className = "tk-cal-list";
    for (i = 0; i < takes.length; i++) {
      valores[i] = anteriores && anteriores[i] ? anteriores[i] :
        { "in": Number(takes[i]["in"]) || 0, out: Number(takes[i].out) || 0 };
      var editor = editorIntervalo(takes[i], i, valores[i]);
      editores.push(editor); listaEl.appendChild(editor.el);
    }
    listaEl.appendChild(elTexto("div", "tk-cal-aviso",
      "A comparação usa a análise pronta. A próxima decupagem só aplica o perfil com proxy."));
    function destruirEditores() {
      for (var d = 0; d < editores.length; d++) { if (editores[d].destruir) { editores[d].destruir(); } }
    }
    modalAberto = true;
    var modal = VIBE.ui.modal({
      titulo: "Seus cortes de exemplo", familia: "tea",
      corpo: "Ajuste o IN e o OUT que você usaria em cada take.", corpoEl: listaEl,
      ok: "Comparar antes e depois", cancelar: "cancelar",
      aoCancelar: function () { modalAberto = false; destruirEditores(); },
      aoOk: function () {
        modalAberto = false;
        var lidos = [], amostras;
        for (var j = 0; j < editores.length; j++) { lidos.push(editores[j].ler()); }
        destruirEditores();
        try { amostras = montarAmostras(takes, lidos); }
        catch (erroEntrada) {
          VIBE.ui.toast(errMsg(erroEntrada), "erro");
          abrir(takes, contexto, lidos);
          return;
        }
        if (!contextoAtual(contexto)) {
          VIBE.ui.toast("O projeto mudou. Nada foi comparado.", "erro");
          return;
        }
        avaliando = true;
        if (VIBE.estado && VIBE.estado.acao) { VIBE.estado.acao("comparando seus cortes…"); }
        executarCli("avaliar", {
          projeto_id: texto(contexto && contexto.projetoId), amostras: amostras
        }).then(function (resultado) {
          if (!contextoAtual(contexto)) {
            throw new Error("O projeto mudou. A comparação foi descartada.");
          }
          avaliando = false;
          mostrarComparacao(resultado, contexto);
        })["catch"](function (erro) {
          avaliando = false;
          VIBE.ui.toast("Não concluí a comparação. " + errMsg(erro), "erro");
        });
      }
    });
    for (var r = 0; r < editores.length; r++) { if (editores[r].recalcular) { editores[r].recalcular(); } }
    return modal;
  }

  function atualizarControle(controle, quantidade, manifestos) {
    if (!controle) { return; }
    var n = Math.max(0, Number(quantidade) || 0), perfil = perfilAtivo();
    controle.botao.textContent = "Calibrar decupagem com estes takes" + (n ? " · " + n : "");
    controle.proxima.textContent = perfil ?
      "Próxima decupagem: " + perfil.id + " · revisão " + perfil.revisao + "." :
      "Próxima decupagem: padrão.";
    controle.proxima.title = controle.proxima.textContent;
    controle.atual.textContent = resumoManifestos(manifestos || controle.manifestos);
    controle.atual.title = controle.atual.textContent;
    controle.voltar.style.display = perfil ? "" : "none";
  }

  function criarControle(opcoes) {
    opcoes = opcoes || {};
    injetarCSS();
    var raiz = document.createElement("div"); raiz.className = "tk-cal-ctl";
    var botao = elTexto("button", "tk-fbtn tk-cal-acao", "Calibrar decupagem com estes takes");
    botao.type = "button";
    botao.addEventListener("click", function () { if (opcoes.aoCalibrar) { opcoes.aoCalibrar(); } });
    raiz.appendChild(botao);
    var meta1 = document.createElement("div"); meta1.className = "tk-cal-meta";
    var proxima = elTexto("span", "tk-cal-linha", ""); meta1.appendChild(proxima);
    var voltar = elTexto("button", "btn-mini tk-cal-reset", "Voltar ao padrão");
    voltar.type = "button";
    voltar.addEventListener("click", function () {
      if (opcoes.estaAtual && !opcoes.estaAtual()) {
        VIBE.ui.toast("O projeto mudou. Nada foi alterado.", "erro"); return;
      }
      try {
        VIBE.projectStore.voltarPerfilDecupagemAoPadrao();
        atualizarControle(controle, opcoes.quantidade ? opcoes.quantidade() : 0, controle.manifestos);
        if (opcoes.aoMudarPerfil) { opcoes.aoMudarPerfil(); }
        if (VIBE.estado && VIBE.estado.acao) { VIBE.estado.acao("decupagem voltou ao padrão"); }
        VIBE.ui.toast("Voltei ao padrão para as próximas decupagens. A decupagem que já existe continua como está.", "ok");
      } catch (erro) {
        VIBE.ui.toast("Não consegui voltar ao padrão. " + errMsg(erro), "erro");
      }
    });
    meta1.appendChild(voltar); raiz.appendChild(meta1);
    var meta2 = document.createElement("div"); meta2.className = "tk-cal-meta";
    var atual = elTexto("span", "tk-cal-linha", ""); meta2.appendChild(atual); raiz.appendChild(meta2);
    var controle = { el: raiz, botao: botao, proxima: proxima, atual: atual,
      voltar: voltar, manifestos: opcoes.manifestos || [] };
    atualizarControle(controle, opcoes.quantidade ? opcoes.quantidade() : 0, controle.manifestos);
    return controle;
  }

  VIBE.calibradorDecupagem = {
    montarAmostras: montarAmostras,
    metricasLeigas: metricasLeigas,
    resumoManifestos: resumoManifestos,
    prepararChamadaPipeline: prepararChamadaPipeline,
    criarEditor: editorIntervalo,
    abrir: abrir,
    criarControle: criarControle,
    atualizarControle: atualizarControle
  };
  // Perfil personalizado desligado: não envolve ponte.rodarPython.
})();
