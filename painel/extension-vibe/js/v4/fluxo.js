/* DECUPA.VIDEO v4 — fluxo.js (Fase C)
   Estações reais do FLUXO. Registra VIBE.estacoes[id](container, estacaoObj); o
   nav.js delega pra cá. Cada estação APENAS acrescenta ao container (o trilho já foi
   montado pelo nav.js). Toda ação passa pela VIBE.ponte (real no CEP, mock no dev).
   Estilos próprios com prefixo .fx- injetados aqui (não toco no v4.css). Zero emoji. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.estacoes = VIBE.estacoes || {};
  var ui = VIBE.ui, icons = VIBE.icons, est = VIBE.estado, ponte = VIBE.ponte,
      fila = VIBE.fila, vigiaProxy = VIBE.proxyVigia, briefing = VIBE.briefing, env = VIBE.env;
  var CANCELADO = ponte.CANCELADO;
  var h = function () { return ui.h.apply(ui, arguments); };

  // Hub mínimo compartilhado pelas views do painel. Fica aqui porque fluxo.js
  // carrega antes de Takes e Livre no index4.html.
  if (!VIBE.eventos) {
    var _ouvintesEventos = {};
    VIBE.eventos = {
      assinar: function (nome, fn) {
        if (typeof fn !== "function") { return function () {}; }
        _ouvintesEventos[nome] = _ouvintesEventos[nome] || [];
        _ouvintesEventos[nome].push(fn);
        return function () {
          var lista = _ouvintesEventos[nome] || [], i = lista.indexOf(fn);
          if (i >= 0) { lista.splice(i, 1); }
        };
      },
      emitir: function (nome, dados) {
        var lista = (_ouvintesEventos[nome] || []).slice();
        for (var i = 0; i < lista.length; i++) { try { lista[i](dados); } catch (e) {} }
      }
    };
  }

  // Blocos por evento são opt-in. A ausência desta memória continua sendo o
  // modo histórico (misturado), e fontes novas entram no fim sem apagar a
  // ordem que o editor já definiu.
  function normalizarDiretorFontes(bruto, nomes) {
    bruto = bruto || {};
    var disponiveis = [], vistos = Object.create(null), i, nome;
    for (i = 0; i < (nomes || []).length; i++) {
      nome = String(nomes[i] || "");
      if (nome && !vistos[nome]) { vistos[nome] = 1; disponiveis.push(nome); }
    }
    var ordem = [], ausentes = [], presentes = Object.create(null), guardada = bruto.ordem instanceof Array ? bruto.ordem : [];
    for (i = 0; i < guardada.length; i++) {
      nome = String(guardada[i] || "");
      if (vistos[nome] && !presentes[nome]) { presentes[nome] = 1; ordem.push(nome); }
      else if (nome && !vistos[nome] && ausentes.indexOf(nome) < 0) { ausentes.push(nome); }
    }
    for (i = 0; i < disponiveis.length; i++) {
      nome = disponiveis[i];
      if (!presentes[nome]) { presentes[nome] = 1; ordem.push(nome); }
    }
    var normalizado = { modo: bruto.modo === "blocos" && ordem.length > 1 ? "blocos" : "misturado",
      ordem: ordem };
    if (ausentes.length) { normalizado.ausentes = ausentes; }
    return normalizado;
  }
  function moverDiretorFonte(config, nome, direcao) {
    var atual = normalizarDiretorFontes(config, (config && config.ordem) || []);
    var indice = atual.ordem.indexOf(String(nome || ""));
    var destino = indice + (Number(direcao) < 0 ? -1 : 1);
    if (indice >= 0 && destino >= 0 && destino < atual.ordem.length) {
      var troca = atual.ordem[destino];
      atual.ordem[destino] = atual.ordem[indice]; atual.ordem[indice] = troca;
    }
    return atual;
  }
  VIBE.diretorFontesUI = { normalizar: normalizarDiretorFontes, mover: moverDiretorFonte };

  // Estado transitório do fluxo Diretor → Takes. A memória só é alterada em
  // Concluir; Cancelar abandona o rascunho. Assim a aba Takes não ganha nenhum
  // controle permanente e uma navegação acidental não deixa meia escolha salva.
  var _fluxoAncorasDiretor = { aberto: false, drops: [], dropAtual: 0,
    ancoras: [], ouvintes: [], projetoId: "" };
  function projetoAtualFluxoAncoras() {
    try { return String(est && est.projetoAtual ? est.projetoAtual() || "" : ""); }
    catch (e) { return ""; }
  }
  function projetoConfereFluxoAncoras() {
    var capturado = String(_fluxoAncorasDiretor.projetoId || "");
    return !capturado || projetoAtualFluxoAncoras() === capturado;
  }
  function copiaAncorasDiretor(valor) {
    try { return JSON.parse(JSON.stringify(valor)); } catch (e) { return []; }
  }
  function estadoFluxoAncorasDiretor() {
    return { ativo: _fluxoAncorasDiretor.aberto,
      drops: copiaAncorasDiretor(_fluxoAncorasDiretor.drops),
      dropAtual: _fluxoAncorasDiretor.dropAtual,
      ancoras: copiaAncorasDiretor(_fluxoAncorasDiretor.ancoras) };
  }
  function avisarFluxoAncorasDiretor() {
    var estadoAtual = estadoFluxoAncorasDiretor();
    _fluxoAncorasDiretor.ouvintes.slice().forEach(function (fn) {
      try { fn(estadoAtual); } catch (e) {}
    });
  }
  function normalizarAncorasDiretor(ancoras, drops) {
    var validos = {}, porDrop = {}, ordem = [], i, item, drop;
    for (i = 0; i < (drops || []).length; i++) { validos[Number(drops[i].indice)] = 1; }
    for (i = 0; i < (ancoras || []).length; i++) {
      item = ancoras[i] || {}; drop = Number(item.drop);
      if (!validos[drop] || !String(item.orig || "") || !isFinite(Number(item["in"]))) { continue; }
      if (!porDrop.hasOwnProperty(drop)) { ordem.push(drop); }
      porDrop[drop] = { drop: drop, acervo: String(item.acervo || ""),
        orig: String(item.orig), "in": Number(item["in"]) };
    }
    ordem.sort(function (a, b) { return a - b; });
    return ordem.map(function (numero) { return porDrop[numero]; });
  }
  function iniciarFluxoAncorasDiretor(drops, ancoras) {
    var limpos = [], vistos = {};
    for (var i = 0; i < (drops || []).length; i++) {
      var item = drops[i] || {}, indice = Number(item.indice), tempo = Number(item.tempo);
      if (!isFinite(indice) || !isFinite(tempo) || vistos[indice]) { continue; }
      vistos[indice] = 1;
      limpos.push({ indice: indice, tempo: tempo,
        rotulo: String(item.rotulo || ("Drop " + (indice + 1))) });
    }
    if (!limpos.length) { return false; }
    _fluxoAncorasDiretor.aberto = true;
    _fluxoAncorasDiretor.drops = limpos;
    _fluxoAncorasDiretor.dropAtual = 0;
    _fluxoAncorasDiretor.ancoras = normalizarAncorasDiretor(ancoras, limpos);
    _fluxoAncorasDiretor.projetoId = projetoAtualFluxoAncoras();
    avisarFluxoAncorasDiretor();
    if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("takes"); }
    return true;
  }
  function dropsAncoraveisDaMusica(musica, criativo) {
    var drops = dropsDaMusica(musica);
    if (!criativo) { return drops; }
    var fase = Number(musica && musica.fase_s), duracao = Number(musica && musica.dur_s);
    fase = isFinite(fase) ? fase : 0;
    return drops.filter(function (drop) {
      var tempo = tempoDoDrop(drop);
      return isFinite(duracao) && tempo > fase && tempo < duracao;
    });
  }
  function finalizarFluxoAncorasDiretor(salvar, navegar) {
    if (salvar && !projetoConfereFluxoAncoras()) { salvar = false; }
    if (salvar) {
      var escolhidas = copiaAncorasDiretor(_fluxoAncorasDiretor.ancoras);
      ponte.salvarMemoria({ diretorAncoras: escolhidas });
      if (mont && mont.mem) { mont.mem.diretorAncoras = escolhidas; }
    }
    _fluxoAncorasDiretor.aberto = false;
    _fluxoAncorasDiretor.projetoId = "";
    avisarFluxoAncorasDiretor();
    if (navegar !== false && VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("montar"); }
    return salvar;
  }
  try {
    if (est && est.assinarProjeto) {
      est.assinarProjeto(function () {
        if (_fluxoAncorasDiretor.aberto && !projetoConfereFluxoAncoras()) {
          finalizarFluxoAncorasDiretor(false, false);
          if (ui && ui.toast) {
            ui.toast("A escolha dos drops foi fechada porque o projeto mudou.", "info");
          }
        }
      });
    }
  } catch (eProjetoAncoras) {}
  VIBE.diretorAncorasUI = {
    ativo: function () { return _fluxoAncorasDiretor.aberto; },
    estado: estadoFluxoAncorasDiretor,
    dropsDaMusica: dropsAncoraveisDaMusica,
    iniciar: iniciarFluxoAncorasDiretor,
    definirDrop: function (posicao) {
      posicao = Number(posicao);
      if (!isFinite(posicao) || posicao < 0 || posicao >= _fluxoAncorasDiretor.drops.length) { return; }
      _fluxoAncorasDiretor.dropAtual = Math.floor(posicao); avisarFluxoAncorasDiretor();
    },
    escolher: function (take) {
      if (!_fluxoAncorasDiretor.aberto || !take) { return false; }
      var dropInfo = _fluxoAncorasDiretor.drops[_fluxoAncorasDiretor.dropAtual];
      var nova = { drop: dropInfo.indice, acervo: String(take.acervo || ""),
        orig: String(take.orig || ""), "in": Number(take["in"]) };
      if (!nova.orig || !isFinite(nova["in"])) { return false; }
      _fluxoAncorasDiretor.ancoras = _fluxoAncorasDiretor.ancoras.filter(function (item) {
        return Number(item.drop) !== Number(nova.drop);
      });
      _fluxoAncorasDiretor.ancoras.push(nova);
      _fluxoAncorasDiretor.ancoras.sort(function (a, b) { return a.drop - b.drop; });
      avisarFluxoAncorasDiretor(); return true;
    },
    removerAtual: function () {
      var atual = _fluxoAncorasDiretor.drops[_fluxoAncorasDiretor.dropAtual];
      if (!atual) { return; }
      _fluxoAncorasDiretor.ancoras = _fluxoAncorasDiretor.ancoras.filter(function (item) {
        return Number(item.drop) !== Number(atual.indice);
      });
      avisarFluxoAncorasDiretor();
    },
    concluir: function () { finalizarFluxoAncorasDiretor(true); },
    cancelar: function () { finalizarFluxoAncorasDiretor(false); },
    assinar: function (fn) {
      if (typeof fn !== "function") { return function () {}; }
      _fluxoAncorasDiretor.ouvintes.push(fn);
      return function () {
        var indice = _fluxoAncorasDiretor.ouvintes.indexOf(fn);
        if (indice >= 0) { _fluxoAncorasDiretor.ouvintes.splice(indice, 1); }
      };
    }
  };
  var _reimportacoesFila = {};
  function registrarReimportacaoFila(id, acao) {
    if (id && typeof acao === "function") { _reimportacoesFila[id] = acao; }
  }
  function removerReimportacaoFila(id) { if (id) { delete _reimportacoesFila[id]; } }
  // texto-contrato da falha "análise pronta, importação pendente" — é por ele
  // que a recuperação se RECONSTRÓI depois de um reload (R4)
  var FALHA_IMPORT_PENDENTE = "resultado pronto; falta importar";
  // nome-base do que está registrado na memória (DECUPADO_OURO ou ACERVO_<slug>).
  // Toda derivação de .xml/_manifest.json passa por aqui — nunca pelo literal:
  // com acervos nomeados o arquivo do acervo ATIVO muda de nome, e um literal
  // apontaria pro arquivo de outro acervo (ou pra nada).
  // GÊMEA de baseMovimento() em takes.js — as duas têm que evoluir JUNTAS.
  // A consolidação em VIBE.ponte.baseAtivo(tipo) está na fila; não unificar no
  // meio da leva de acervos (mais tasks encostando nestes dois arquivos).
  function baseDecupagem(tipoDec) {
    if (tipoDec === "fala") { return "DECUPADO_FALA"; }
    try {
      var mov = ((ponte.lerMemoria() || {}).decupagens || {}).movimento;
      if (mov) { return String(mov).replace(/\\/g, "/").split("/").pop().replace(/_manifest\.json$/i, ""); }
    } catch (e) {}
    return "DECUPADO_OURO";
  }

  // R4: reconstrói o "importar de novo" SÓ do que está persistido — o ponteiro
  // de decupagens na memória do projeto + o XML na pasta de trabalho. A closure
  // da sessão morre no reload; isto aqui sobrevive. -> função-ação ou null.
  function reimportacaoDerivada(tipoDec) {
    tipoDec = tipoDec === "fala" ? "fala" : "movimento";
    var xml = null;
    try {
      var dec = (ponte.lerMemoria() || {}).decupagens || {};
      if (!dec[tipoDec]) { return null; }
      var pasta = ponte.pastaTrabalho();
      if (!pasta || !env.fs) { return null; }
      xml = env.join(pasta, String(dec[tipoDec]).replace(/\\/g, "/").split("/").pop().replace(/_manifest\.json$/i, ".xml"));
      if (!env.fs.existsSync(xml)) { return null; }
    } catch (e) { return null; }
    return function () {
      return ponte.importarXml(xml, true).then(function (nomeSeq) {
        nomeSeq = validarSequenciaImportada(tipoDec, nomeSeq);
        marcarDecuparSeCompleto();
        notificarDecupagemAtualizada(tipoDec,
          { manifest: String(xml).replace(/\.xml$/i, "_manifest.json"), xml: xml }, nomeSeq);
        // resolve a falha correspondente na fila (se ainda estiver lá)
        try {
          var lista = fila && fila.listar ? fila.listar() : [];
          var tipoFila = tipoDec === "fala" ? "transcricao" : "movimento";
          for (var i = 0; i < lista.length; i++) {
            var t = lista[i];
            if (t.estado === "falha" && t.erro === FALHA_IMPORT_PENDENTE && t.tipo === tipoFila) {
              if (fila.resolverFalha) { fila.resolverFalha(t.id); }
              removerReimportacaoFila(t.id);
            }
          }
        } catch (eFila) {}
        if (est && est.dispensarFalha) { est.dispensarFalha(); }
        ui.toast("Decupagem importada no Premiere.", "ok");
        return true;
      });
    };
  }

  // as 8 cores de marker do Premiere (pro pontinho da grade)
  var CORES = ["#46b36b", "#d24b3a", "#9b6cff", "#e8912e",
               "#e6cf3a", "#e8e8ec", "#3f7fd6", "#43c4c9"];

  // coeficientes de disco (MB por minuto de material) — iguais ao brain
  var COEF_PICO = 3.5, COEF_PERM = 0.10, COEF_SPRITES = 3.3;   // movimento
  var COEF_FALA_PICO = 2.0, COEF_FALA_PERM = 0.05;             // fala

  // ================================================================
  //  GUARDA DE IDENTIDADE DO PROJETO (save-as / rename / troca / não salvo)
  //  Tudo ancora na identidade do projeto; aqui detectamos e reagimos.
  // ================================================================
  function mostrarModal(titulo, msg, botoes) {
    return new Promise(function (res) {
      var ov = h("div", null);
      ov.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px");
      var box = h("div", null);
      box.setAttribute("style", "max-width:340px;width:100%;background:var(--bg-float,#1b1b1f);border:1px solid var(--linha2,#33333a);border-radius:12px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.5)");
      var t = h("div", null, titulo); t.setAttribute("style", "font-weight:700;color:var(--txt-tit,#fff);font-size:14px;margin-bottom:6px");
      var m = h("div", null, msg); m.setAttribute("style", "color:var(--mut,#aaa);font-size:12px;line-height:1.5;margin-bottom:14px");
      var row = h("div", null); row.setAttribute("style", "display:flex;flex-direction:column;gap:8px");
      box.appendChild(t); box.appendChild(m); box.appendChild(row);
      ov.appendChild(box);
      function fechar(v) { try { if (ov.parentNode) { ov.parentNode.removeChild(ov); } } catch (e) {} res(v); }
      botoes.forEach(function (b) {
        row.appendChild(ui.botao(b.label, { familia: b.familia, cta: b.cta, classe: b.classe, onClick: function () { fechar(b.valor); } }));
      });
      document.body.appendChild(ov);
    });
  }

  // reconcilia o projeto ativo com a âncora e reage. Resolve TRUE se pode agir.
  // opts.exigeSalvo = bloqueia ação pesada se o projeto não estiver salvo.
  function guardaProjeto(opts) {
    opts = opts || {};
    if (!ponte.disponivel()) { return Promise.resolve(true); }
    return ponte.reconciliarProjeto().then(function (rec) {
      return reagirReconciliacao(rec, opts);
    }, function () { return true; });
  }
  function reagirReconciliacao(rec, opts) {
    if (!rec || rec.evento === "igual") { if (rec && rec.id) { est.definirProjeto(rec.id); } ponte.ancorarProjeto(); return true; }
    if (rec.evento === "sem-host") {
      // R1/R2 (mapa 2026-07-17 §3.13): host engasgado NÃO é "não salvo" —
      // nada de sermão do Ctrl+S. Ação leve segue como antes; ação pesada
      // re-tenta sozinha e só desiste com toast honesto de host mudo.
      if (!opts.exigeSalvo) { if (rec.id) { est.definirProjeto(rec.id); } ponte.ancorarProjeto(); return true; }
      ui.toast("Não consegui conferir o projeto — tento de novo sozinho.", "info");
      return VIBE.portao.insistir(function () {}, function () {
        return ponte.reconciliarProjeto().then(function (r2) {
          return (r2 && r2.evento !== "sem-host") ? { ok: true, valor: r2 } : { ok: false };
        }, function (e2) { return { ok: false, erro: String(e2 && e2.message || e2) }; });
      }, [700, 1200]).then(function (r) {
        if (!r.ok) { ui.toast("O Premiere não respondeu — espere um instante e tente de novo.", "erro"); return false; }
        return reagirReconciliacao(r.valor, opts);
      });
    }
    if (rec.evento === "nao-salvo") {
      if (opts.exigeSalvo) { ui.toast("Salve o projeto (Ctrl+S) antes — o plugin ancora tudo no projeto salvo.", "erro"); return false; }
      return true;
    }
    if (rec.evento === "rename") { if (rec.id) { est.definirProjeto(rec.id); } ponte.ancorarProjeto(); if (!opts.silencioso) { ui.toast("Projeto renomeado — continuo linkado.", "info"); } return true; }
    if (rec.evento === "outro-projeto") { if (rec.id) { est.definirProjeto(rec.id); } ponte.ancorarProjeto(); if (!opts.silencioso) { ui.toast("Projeto ativo: " + (rec.nome || ""), "info"); } return true; }
    if (rec.evento === "save-as") { return avisoSaveAs(rec); }
    return true;
  }
  function avisoSaveAs(rec) {
    return mostrarModal("Projeto salvo em outro lugar",
      "Você salvou/moveu " + (rec.nome ? ("“" + rec.nome + "”") : "o projeto") +
      " pra outra pasta. O plugin ancora a decupagem e a memória no projeto — o que faço?",
      [
        { label: "Copiar a decupagem pra cá", valor: "copiar", familia: "lar", cta: true },
        { label: "É um projeto novo (memória limpa)", valor: "novo", classe: "sec" },
        { label: "Ignorar por agora", valor: "ignorar", classe: "sec" }
      ]).then(function (esc) {
        var antes = rec.antes || {};
        if (esc === "copiar") {
          if (rec.id) { est.definirProjeto(rec.id); }
          ponte.ancorarProjeto();
           var origem = antes.ultimoDir ? (antes.ultimoDir + "/_decupar" +
             (antes.ultimoId ? "/" + antes.ultimoId : "")) : "";
          if (!origem) { ui.toast("Re-ancorado no novo lugar.", "ok"); return true; }
          return ponte.adotarDecupagem(origem, { importar: false }).then(function (r) {
            ui.toast("Decupagem copiada pro novo lugar (" + ((r && r.copiados) || 0) + " arquivos).", "ok"); return true;
          }, function () { ui.toast("Não achei a decupagem antiga pra copiar — sigo re-ancorado.", "info"); return true; });
        }
        if (esc === "novo") { var novoId = ponte.forkProjeto(); if (novoId) { est.definirProjeto(novoId); } ponte.ancorarProjeto(); ui.toast("Tratado como projeto novo (memória limpa).", "ok"); return true; }
        if (rec.id) { est.definirProjeto(rec.id); }
        ponte.ancorarProjeto();   // ignorar: re-ancora pra não repetir o aviso a cada foco
        return true;
      });
  }
  // nav.js chama isto somente pelo botão explícito de sincronização no topo.
  VIBE.projetoGuarda = guardaProjeto;

  // ================================================================
  //  CSS próprio (.fx-*)
  // ================================================================
  function injetarCss() {
    if (document.getElementById("fx-css")) { return; }
    var s = document.createElement("style");
    s.id = "fx-css";
    s.textContent = [
      ".fx-host{padding-top:2px}",
      ".fx-sec{display:flex;align-items:center;gap:8px;margin:16px 0 9px;color:var(--txt-tit);font-size:12px;font-weight:600}",
      ".fx-sec .ic{color:var(--c2,var(--cor-lar2));flex:none}",
      ".fx-sec .fx-sec-line{flex:1;height:1px;background:var(--linha)}",
      // wizard steps
      ".fx-wsteps{display:flex;gap:5px;margin-bottom:12px}",
      ".fx-wstep{flex:1;text-align:center;font-size:9.5px;color:var(--mut);padding:5px 2px;border-bottom:2px solid var(--linha2)}",
      ".fx-wstep.on{color:var(--cor-lar2);border-bottom-color:var(--cor-lar)}",
      ".fx-wstep.done{color:var(--cor-tea2);border-bottom-color:rgba(0,229,176,.5)}",
      // fields + seg
      ".fx-fld{margin-bottom:12px}",
      ".fx-fld-lbl{color:var(--mut2);font-size:11px;margin-bottom:5px}",
      ".fx-fld-lbl b{color:var(--txt-tit)}",
      ".fx-leigo{color:var(--mut);font-size:10.5px;font-style:italic;margin-top:4px}",
      ".fx-seg{display:flex;gap:5px}",
      ".fx-segbtn{flex:1;text-align:center;padding:7px 4px;border-radius:var(--raio-sm);cursor:pointer;",
      "  background:var(--bg-soft);border:1px solid var(--linha2);color:var(--mut2);font:inherit;font-size:11px}",
      ".fx-segbtn:hover{color:var(--txt)}",
      ".fx-segbtn.on{color:var(--c2,var(--cor-lar2));background:rgba(var(--c-rgb,255,122,60),.12);",
      "  border-color:var(--c,var(--cor-lar));box-shadow:0 0 10px rgba(var(--c-rgb,255,122,60),.25)}",
      // inputs
      ".fx-input,.fx-select{width:100%;padding:7px 9px;background:var(--bg2);color:var(--txt);",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);font:inherit;font-size:12px}",
      ".fx-input:focus,.fx-select:focus{outline:none;border-color:var(--c,var(--cor-lar))}",
      ".fx-input.num{font-family:var(--mono)}",
      ".fx-row{display:flex;gap:8px;align-items:flex-end}",
      ".fx-row>*{flex:1}",
      ".fx-row .fx-btn-narrow{flex:0 0 auto;width:auto}",
      // detect / warn / note
      ".fx-detect{background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio-sm);",
      "  padding:9px 11px;font-size:11px;color:var(--mut2);line-height:1.7;margin-bottom:10px}",
      ".fx-detect .num{color:var(--cor-lar2);font-weight:700}",
      ".fx-warn{display:flex;gap:8px;align-items:flex-start;background:rgba(255,180,60,.07);",
      "  border:1px solid rgba(255,180,60,.35);border-radius:var(--raio-sm);padding:8px 10px;",
      "  font-size:10.5px;color:var(--cor-gld2);margin-bottom:10px;line-height:1.5}",
      ".fx-warn .ic{color:var(--cor-gld2);flex:none;margin-top:1px}",
      ".fx-note{color:var(--mut);font-size:10.5px;margin:6px 0;line-height:1.5}",
      ".fx-note.hidden{display:none}",
      ".fx-regiao-armada{display:flex;align-items:center;gap:7px;margin:7px 0 10px;padding:6px 8px;",
      "  border:1px solid rgba(255,180,60,.35);border-radius:var(--raio-sm);background:rgba(255,180,60,.07)}",
      ".fx-regiao-armada>span{flex:1;min-width:0;color:var(--cor-gld2);font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".fx-regiao-armada .btn{flex:none;width:auto;margin:0;padding:4px 7px;font-size:10px}",
      ".fx-passos{color:var(--mut2);font-size:10.5px;margin:6px 0 2px;line-height:1.55;",
      "  padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.03);border:1px dashed var(--borda,rgba(255,255,255,.10))}",
      ".fx-passos b{color:var(--txt-tit)}",
      ".fx-avisos{margin:8px 0;border:1px solid rgba(232,145,46,.35);border-radius:8px;background:rgba(232,145,46,.06)}",
      ".fx-avisos>summary{cursor:pointer;padding:6px 10px;font-size:11px;color:var(--cor-gld2,#e8b24a);user-select:none}",
      ".fx-avisos>summary:hover{background:rgba(232,145,46,.12);border-radius:8px;}",
      ".fx-avisos-lista{padding:2px 12px 8px;font-size:10.5px;color:var(--mut2);line-height:1.6}",
      ".fx-avisos-item{white-space:normal}",
      // cartão-mapa das timelines (sempre visível na aba Fluxo)
      ".fx-mapa{background:var(--painel2,rgba(255,255,255,.03));border:1px solid var(--borda,rgba(255,255,255,.09));",
      "  border-radius:var(--raio-sm);padding:7px 9px;margin:2px 0 10px}",
      ".fx-mapa-t{font-size:9.5px;letter-spacing:.8px;text-transform:uppercase;color:var(--mut);margin-bottom:5px}",
      ".fx-mapa-row{display:flex;align-items:center;gap:7px;padding:2.5px 0;font-size:11px;min-width:0}",
      ".fx-mapa-tag{flex:none;font-size:9px;padding:1px 6px;border-radius:8px;letter-spacing:.4px;",
      "  background:rgba(var(--c-rgb),.14);color:var(--c2);border:1px solid rgba(var(--c-rgb),.3)}",
      ".fx-mapa-nome{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--txt)}",
      ".fx-mapa-row.aqui .fx-mapa-nome{color:var(--c2);font-weight:600}",
      ".fx-mapa-aqui{flex:none;font-size:9px;color:var(--c2);opacity:.8}",
      ".fx-mapa-abrir{flex:none;font-size:9.5px;padding:2px 8px;border-radius:8px;cursor:pointer;font:inherit;",
      "  background:transparent;border:1px solid var(--borda,rgba(255,255,255,.14));color:var(--mut)}",
      ".fx-mapa-abrir:hover{color:var(--txt);border-color:var(--txt)}",
      ".fx-mapa-dica{font-size:10px;color:var(--mut);font-style:italic}",
      ".fx-mapa-ver{margin-top:4px;font-size:9.5px;padding:2px 8px}",   // item 11: "ver todas"/"recolher"
      // status vivo dos proxies (dentro do cartão-mapa)
      ".fx-mapa-prox{font-size:10.5px;margin:2px 0 6px;padding:4px 8px;border-radius:8px;",
      "  background:rgba(255,255,255,.04);border:1px solid var(--borda,rgba(255,255,255,.09))}",
      ".fx-mapa-prox.hidden{display:none}",
      ".fx-mapa-prox b{color:var(--txt-tit);font-family:var(--mono)}",
      ".fx-mapa-prox.trab{border-color:rgba(63,127,214,.4);color:var(--cor-blu2,#7ab)}",
      ".fx-mapa-prox.pronto{border-color:rgba(70,179,107,.4);color:var(--cor-lar2,#7c9)}",
      // lista de bins (wizard passo 1 / picker inline do decupar)
      ".fx-binlist{display:flex;flex-direction:column;gap:3px;margin:6px 0 10px;max-height:180px;overflow-y:auto}",
      ".fx-binrow{display:flex;flex-direction:column;align-items:flex-start;gap:1px;width:100%;text-align:left;",
      "  cursor:pointer;font:inherit;padding:6px 10px;border-radius:var(--raio-sm);color:var(--txt);",
      "  background:var(--painel2,rgba(255,255,255,.03));border:1px solid var(--borda,rgba(255,255,255,.09))}",
      ".fx-binrow small{color:var(--mut);font-size:9.5px}",
      ".fx-binrow:hover{border-color:rgba(var(--c-rgb),.5)}",
      ".fx-binrow.on{border-color:rgba(var(--c-rgb),.8);background:rgba(var(--c-rgb),.10)}",
      ".fx-binrow.vazia{opacity:.45;cursor:default}",
      // pool de pré-seleção do decupar fala (takes ou brutos, hover-scrub 4x3)
      ".fx-poolgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin:6px 0 10px;max-height:280px;overflow-y:auto}",
      ".fx-poolcell{position:relative;padding:0;border:2px solid transparent;border-radius:var(--raio-sm);",
      "  overflow:hidden;cursor:pointer;background:#000;font:inherit;aspect-ratio:16/9}",
      ".fx-poolcell.on{border-color:var(--c2,#5cd)}",
      ".fx-poolcell.on::after{content:'✓';position:absolute;top:3px;right:5px;color:#fff;font-size:12px;",
      "  background:rgba(var(--c-rgb),.85);border-radius:8px;padding:0 5px;line-height:1.5}",
      ".fx-poolfilm{width:100%;height:100%;background-repeat:no-repeat;background-position:0 0}",
      ".fx-poolfilm.sem{background:repeating-linear-gradient(45deg,#1a1a1e,#1a1a1e 8px,#222 8px,#222 16px)}",
      ".fx-poollab{position:absolute;left:0;right:0;bottom:0;font-size:9px;color:#eee;background:rgba(0,0,0,.5);",
      "  padding:1px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}",
      // big action cards (decupar)
      ".fx-big{display:flex;align-items:center;gap:12px;width:100%;text-align:left;cursor:pointer;",
      "  padding:14px;margin-bottom:10px;border-radius:var(--raio);font:inherit;",
      "  background:linear-gradient(160deg,rgba(var(--c-rgb),.12),rgba(var(--c-rgb),.05));",
      "  border:1px solid rgba(var(--c-rgb),.4);box-shadow:0 0 18px rgba(var(--c-rgb),.14);color:var(--c2)}",
      ".fx-big:hover{filter:brightness(1.08);box-shadow:0 0 24px rgba(var(--c-rgb),.24)}",
      ".fx-big[disabled]{opacity:.5;cursor:default;filter:none}",
      ".fx-big .fx-big-ic{flex:none;box-sizing:content-box;padding:10px;border-radius:11px;",
      "  background:rgba(var(--c-rgb),.14);box-shadow:0 0 14px rgba(var(--c-rgb),.2);color:var(--c2)}",
      ".fx-big b{display:block;color:var(--txt-tit);font-size:14px}",
      ".fx-big small{color:var(--mut2);font-size:11px}",
      // estimativa
      ".fx-estim{padding:12px;border-radius:var(--raio);margin:6px 0 10px;",
      "  background:rgba(var(--c-rgb),.06);border:1px dashed rgba(var(--c-rgb),.4)}",
      ".fx-estim b{color:var(--txt-tit)}",
      ".fx-estim .num{color:var(--c2,var(--cor-lar2));font-weight:700;font-family:var(--mono)}",
      ".fx-estim .mut{color:var(--mut)}",
      ".fx-proxy-status{margin-top:9px;padding:7px 9px;border-radius:7px;font-size:10.5px;font-weight:700;border:1px solid rgba(255,255,255,.10)}",
      ".fx-proxy-status.pronto{color:#59d9a4;border-color:rgba(89,217,164,.42);background:rgba(89,217,164,.08)}",
      ".fx-proxy-status.pendente{color:#f2c66d;border-color:rgba(242,198,109,.40);background:rgba(242,198,109,.07)}",
      ".fx-proxy-status.erro{color:#ff8f8f;border-color:rgba(255,110,110,.38);background:rgba(255,110,110,.07)}",
      // progresso
      ".fx-prog{margin-top:10px}",
      /* WP5b: a confirmação da prévia quando ela nasce DENTRO de um card
         hospedado (aba Livre) em vez do modal da estação. */
      ".fx-previa-host{margin-top:10px;padding:9px 10px;border-radius:var(--raio);",
      "  border:1px solid rgba(var(--rgb-vio),.55);background:rgba(var(--rgb-vio),.08);}",
      ".fx-previa-tit{color:var(--txt-tit);font-size:11.5px;font-weight:700;margin-bottom:5px;}",
      ".fx-previa-txt{color:var(--txt);font-size:10.5px;line-height:1.45;}",
      ".fx-previa-acoes{display:flex;gap:8px;justify-content:flex-end;margin-top:9px;}",
      ".fx-prog.hidden{display:none}",
      ".fx-prog-bar{height:8px;background:#242428;border-radius:5px;overflow:hidden}",
      ".fx-prog-fill{height:100%;width:0;border-radius:5px;transition:width .2s;",
      "  background:linear-gradient(90deg,var(--c,var(--cor-lar)),var(--c2,var(--cor-lar2)));",
      "  box-shadow:0 0 10px rgba(var(--c-rgb,255,122,60),.5)}",
      ".fx-prog-lbl{margin-top:5px;font-size:10.5px;color:var(--mut2);font-family:var(--mono)}",
      ".fx-fontes{margin-top:8px;display:flex;flex-wrap:wrap;gap:4px}",
      ".fx-fontes.hidden{display:none}",
      ".fx-fonte{font-size:10px;font-family:var(--mono);padding:2px 7px;border-radius:9px;background:#242428;color:var(--mut2);border:1px solid transparent}",
      ".fx-fonte.mov{color:#e8c06a;border-color:rgba(232,192,106,.4)}",
      ".fx-fonte.ok{color:#59d9a4;border-color:rgba(89,217,164,.4)}",
      ".fx-fonte.cache{opacity:.65}",
      ".fx-fonte.erro{color:#e86a6a;border-color:rgba(232,106,106,.5)}",
      ".fx-cands{margin-top:10px}",
      ".fx-cands.hidden{display:none}",
      ".fx-cands-lbl{font-size:10.5px;color:var(--mut2);margin-bottom:6px;font-family:var(--mono)}",
      ".fx-cands-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px}",
      ".fx-cand{border:1px dashed var(--linha2);border-radius:6px;overflow:hidden;opacity:.85}",
      ".fx-cand-img{height:54px;background-color:#1a1a1e;background-position:0 0;background-repeat:no-repeat}",
      ".fx-cand-lbl{font-size:9.5px;padding:3px 5px;color:var(--mut2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      // pulso "trabalhando…": listra indeterminada na TRILHA (visível mesmo com fill em 0%)
      ".fx-prog-bar.trab{background-image:linear-gradient(90deg,#242428 0%,rgba(255,255,255,.16) 50%,#242428 100%);background-size:200% 100%;animation:fxtrab 1.2s linear infinite}",
      "@keyframes fxtrab{0%{background-position:200% 0}100%{background-position:-200% 0}}",
      ".fx-actions{display:flex;gap:8px;margin-top:8px}",
      ".fx-actions .btn{margin-top:0}",
      ".fx-pool{border-top:1px solid var(--line);margin-top:10px;padding-top:10px}",
      ".fx-pool-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}",
      ".fx-pool-list .btn{margin:0;width:auto;min-height:32px;padding:6px 10px}",
      // avançado
      ".fx-adv-tog{color:var(--mut2);font-size:11px;margin:8px 0;}",   /* affordance vem do .btn-mini (item 15) */
      ".fx-adv{padding:10px;border:1px solid var(--linha2);border-radius:var(--raio-sm);background:var(--bg-soft);margin-bottom:8px}",
      ".fx-adv.hidden{display:none}",
      // modo manual da grade (caminho opcional embaixo do botão principal).
      // Não existe .hidden global no v4.css — cada componente declara o seu.
      ".fx-manual{margin-top:10px;padding-top:10px;border-top:1px solid var(--linha2)}",
      ".fx-manual.hidden{display:none}",
      ".fx-fala-wave{position:relative;margin:8px 0}",
      ".fx-fala-janelas{position:absolute;left:0;right:0;top:0;height:64px;pointer-events:none;overflow:hidden;border-radius:8px}",
      ".fx-fala-jan{position:absolute;top:5px;height:54px;min-width:2px;background:rgba(77,210,255,.22);border:1px solid rgba(77,210,255,.72);border-radius:4px;box-sizing:border-box}",
      ".fx-fala-lista{display:flex;flex-direction:column;gap:6px;max-height:210px;overflow:auto;margin:7px 0}",
      ".fx-fala-item{padding:8px;border:1px solid var(--linha2);border-radius:var(--raio-sm);background:var(--bg)}",
      ".fx-fala-texto{font-size:11px;line-height:1.35;color:var(--txt);margin-bottom:6px}",
      ".fx-fala-contador{font-size:11px;font-weight:700;color:var(--cor-tea2);margin:7px 0}",
      ".fx-fala-contador.alerta{color:var(--cor-lar2)}",
      // lista de camadas (grade)
      ".fx-camlist{margin:4px 0 6px}",
      ".fx-cam{margin-bottom:8px;border-radius:var(--raio);overflow:hidden;",
      "  background:var(--bg-soft);border:1px solid var(--linha2)}",
      ".fx-cam .fx-mini{padding:0 12px}",
      ".fx-cam .fx-actions{padding:10px 12px 12px;gap:8px}",
      ".fx-camhead{display:flex;align-items:center;gap:8px;padding:10px 12px;cursor:pointer}",
      ".fx-camdot{width:11px;height:11px;border-radius:50%;flex:none;box-shadow:0 0 8px currentColor}",
      ".fx-camnome{color:var(--txt-tit);font-size:12px;font-weight:600}",
      ".fx-camspan{color:var(--mut);font-size:10.5px;margin-left:auto;font-family:var(--mono)}",
      ".fx-reanc{border:none;cursor:pointer;font:inherit;font-size:10px;margin-left:auto;",
      "  padding:4px 8px;border-radius:12px;background:rgba(255,122,60,.15);color:var(--cor-lar2);",
      "  border:1px solid rgba(255,122,60,.45)}",
      ".fx-cambody{padding:0 11px 11px;border-top:1px solid rgba(124,58,237,.18)}",
      ".fx-cambody .fx-fld{margin-top:10px;margin-bottom:8px}",
      ".fx-drop-list{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}",
      ".fx-drop-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 6px;border:1px solid var(--linha2);border-radius:12px;background:var(--bg2);color:var(--txt);font:11px var(--mono)}",
      ".fx-drop-chip button{border:0;background:none;color:var(--mut2);cursor:pointer;font:inherit;padding:0 2px}",
      ".fx-drop-chip button:hover{color:#ff9c8a}",
      ".fx-mini{color:var(--mut);font-size:10.5px;margin-top:8px;line-height:1.5;font-family:var(--mono)}",
      ".fx-btn-s{width:auto;padding:6px 12px;margin-top:0;flex:0 0 auto;border-radius:14px;font-size:12px;font-weight:600}",
      ".fx-del{color:#ff9d9d;border:1px solid rgba(255,77,77,.4);background:rgba(255,77,77,.07)}",
      ".fx-del{color:#ff9c8a;border-color:rgba(255,90,70,.4)}",
      ".piscar{animation:fxpisca 1s ease-in-out 6;border-color:var(--cor-lar);box-shadow:0 0 0 2px rgba(255,122,60,.18)}",
      "@keyframes fxpisca{0%,100%{opacity:1}50%{opacity:.35}}",
      ".fx-empty{color:var(--mut);font-size:11.5px;margin:8px 0;padding:10px;border:1px dashed var(--linha2);border-radius:var(--raio-sm)}",
      ".fx-chk{display:flex;align-items:center;gap:7px;margin-top:12px;color:var(--mut2);font-size:11.5px;cursor:pointer}",
      ".fx-chk input{accent-color:var(--cor-vio)}",
      ".fx-resumo-card{padding:14px;border-radius:var(--raio);margin-bottom:10px;",
      "  background:linear-gradient(160deg,rgba(255,122,60,.1),rgba(255,122,60,.04));",
      "  border:1px solid rgba(255,122,60,.4);box-shadow:0 0 18px rgba(255,122,60,.12)}",
      ".fx-resumo-card h4{margin:0 0 8px;display:flex;align-items:center;gap:7px;color:var(--txt-tit);font-size:13px}",
      ".fx-resumo-card h4 .ic{color:var(--cor-tea2)}",
      ".fx-kv2{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:11.5px}",
      ".fx-kv2 span{color:var(--mut2)}",
      ".fx-kv2 b{color:var(--txt);font-family:var(--mono)}",
      // reorg da montagem (dropdown 2 eixos, spec 2026-07-19): campos apertados,
      // marcador de porquê no hover, abas de categoria e selo de combinação
      ".fx-fld-tight{margin-bottom:8px}",
      ".fx-hint{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;",
      "  border-radius:50%;font-size:9px;font-weight:700;color:var(--mut2);background:var(--bg2);",
      "  border:1px solid var(--linha2);cursor:help;margin-left:5px;vertical-align:middle}",
      ".fx-hint:hover,.fx-hint:focus-visible{color:var(--txt);border-color:var(--mut)}",
      ".fx-hint.trava{background:none;border:none;width:auto;height:auto;font-size:11px;cursor:help}",
      ".fx-abas{display:flex;gap:2px;border-bottom:1px solid var(--linha2);margin:12px 0 9px}",
      ".fx-aba{flex:1;background:none;border:none;border-bottom:2px solid transparent;color:var(--mut2);",
      "  font:inherit;font-size:11px;font-weight:600;padding:7px 4px;cursor:pointer;margin-bottom:-1px}",
      ".fx-aba:hover{color:var(--txt)}",
      ".fx-aba.on{color:var(--cor-vio2);border-bottom-color:var(--cor-vio)}",
      ".fx-selo{margin:11px 0 9px;padding:8px 10px;border-radius:var(--raio-sm);font-size:11px;",
      "  line-height:1.5;background:var(--bg-soft);border:1px solid var(--linha2);color:var(--mut2)}",
      ".fx-selo b{color:var(--txt-tit)}",
      ".fx-selo .ok{color:var(--cor-tea2);font-weight:700}",
      ".fx-selo .breve{color:var(--cor-gld2);font-weight:700}",
      ".fx-selo.breve{border-color:rgba(255,180,60,.4);background:rgba(255,180,60,.06)}"
    ].join("");
    document.head.appendChild(s);
  }

  // ================================================================
  //  helpers de formato
  // ================================================================
  function msgErro(e) { return (e && e.message) ? e.message : String(e); }
  function fmtFps(f) { return (Math.round(f * 100) / 100).toString().replace(".", ","); }
  function fmtMB(mb) { return mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : Math.round(mb) + " MB"; }
  function fmtDurHuman(seg) {
    if (seg == null) { return "—"; }
    if (seg >= 3600) { var hh = Math.floor(seg / 3600), mm = Math.round((seg - hh * 3600) / 60); return hh + "h" + (mm < 10 ? "0" : "") + mm; }
    if (seg >= 60) { return (seg / 60).toFixed(1).replace(".", ",") + " min"; }
    return Math.round(seg) + "s";
  }
  function fmtT(s) {
    if (s < 0) { s = 0; }
    var m = Math.floor(s / 60), ss = Math.round(s % 60);
    if (ss === 60) { m++; ss = 0; }
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  function minutosEBytes(manifest) {
    var min = 0, bytes = 0;
    (manifest.clipes || []).forEach(function (c) {
      min += Math.max(0, (c.out_origem || 0) - (c.in_origem || 0)) / 60;
      bytes += c.bytes || 0;
    });
    return { min: min, bytes: bytes };
  }

  // ================================================================
  //  componentes .fx-
  // ================================================================
  // seg control. opcoes = [{t, v}] ou [str]. onChange(v, idx).
  function fxSeg(opcoes, selIdx, onChange, familia) {
    var wrap = h("div", "fx-seg " + ui.famClass(familia || "lar"));
    var val = selIdx || 0;
    var btns = [];
    opcoes.forEach(function (o, i) {
      var txt = (typeof o === "string") ? o : o.t;
      var b = h("button", "fx-segbtn" + (i === val ? " on" : ""), txt);
      b.type = "button";
      b.addEventListener("click", function () {
        val = i;
        btns.forEach(function (x, j) { x.classList.toggle("on", j === val); });
        if (onChange) { onChange((typeof o === "string") ? o : o.v, i); }
      });
      btns.push(b); wrap.appendChild(b);
    });
    return { el: wrap, valor: function () { var o = opcoes[val]; return (typeof o === "string") ? o : o.v; }, idx: function () { return val; } };
  }
  function fxField(labelHtml, control, leigo) {
    var f = h("div", "fx-fld");
    if (labelHtml) { f.appendChild(h("div", "fx-fld-lbl", labelHtml)); }
    if (control) { f.appendChild(control); }
    if (leigo) { f.appendChild(h("div", "fx-leigo", leigo)); }
    return f;
  }
  function fxInput(value, cls) {
    var i = document.createElement("input");
    i.type = "text"; i.className = "fx-input " + (cls || ""); i.value = (value == null ? "" : value);
    return i;
  }
  function fxSelect(opts, sel) {
    var s = document.createElement("select"); s.className = "fx-select";
    opts.forEach(function (o) {
      var op = document.createElement("option");
      op.value = o.v; op.textContent = o.t;
      if (String(sel) === String(o.v)) { op.selected = true; }
      s.appendChild(op);
    });
    return s;
  }
  function fxSecHead(icone, titulo, familia) {
    var s = h("div", "fx-sec " + ui.famClass(familia || "lar"));
    if (icone) { s.appendChild(icons.el(icone, 16)); }
    s.appendChild(h("span", null, titulo));
    s.appendChild(h("span", "fx-sec-line"));
    return s;
  }
  function fxWarn(texto) {
    var w = h("div", "fx-warn");
    w.innerHTML = icons.svg("aviso", 14) + "<span>" + texto + "</span>";
    return w;
  }
  function fxProgresso(familia) {
    var el = h("div", "fx-prog hidden " + ui.famClass(familia || "lar"));
    var fill = h("div", "fx-prog-fill");
    var bar = h("div", "fx-prog-bar"); bar.appendChild(fill);
    var lbl = h("div", "fx-prog-lbl");
    el.appendChild(bar); el.appendChild(lbl);
    // estado pro pulso "trabalhando…": o tempo decorrido SEMPRE anda (prova de vida),
    // e se ficar >2,5s sem PROGRESS novo, marca a barra como indeterminada.
    var estK = 0, estN = 0, estRot = "";
    var tInicio = 0, tUltimo = 0, timer = null;
    function fmtSeg(ms) {
      var s = Math.max(0, Math.round(ms / 1000));
      if (s < 60) { return s + "s"; }
      var m = Math.floor(s / 60), r = s % 60;
      return m + "m" + (r < 10 ? "0" : "") + r + "s";
    }
    function pinta() {
      var agora = Date.now();
      var pct = estN > 0 ? Math.round((estK / estN) * 100) : 0;
      fill.style.width = pct + "%";
      var parado = (agora - tUltimo) > 2500;   // sem PROGRESS novo há >2,5s
      bar.classList.toggle("trab", parado);
      var txt = (estRot ? estRot + " — " : "") + estK + " / " + estN;
      txt += " · " + fmtSeg(agora - tInicio);  // relógio: nunca fica imóvel
      if (parado) { txt += " · trabalhando…"; }
      lbl.textContent = txt;
    }
    return {
      el: el,
      mostrar: function (on) {
        el.classList.toggle("hidden", !on);
        if (on) {
          tInicio = Date.now(); tUltimo = Date.now();
          if (!timer) {
            // fix(perf): se a barra sair do DOM (trocou de view no meio de um
            // processamento) o intervalo se auto-limpa — antes ficava pintando
            // um elemento morto a cada 500ms até o fim do pipeline (ou pra
            // sempre, se ninguém chamasse mostrar(false)).
            var jaConectou = false;
            timer = setInterval(function () {
              if (el.isConnected) { jaConectou = true; }
              else if (jaConectou) { clearInterval(timer); timer = null; return; }
              pinta();
            }, 500);
          }
          pinta();
        } else {
          if (timer) { clearInterval(timer); timer = null; }
          bar.classList.remove("trab");
        }
      },
      set: function (k, n, rotulo) {
        estK = k; estN = n; estRot = rotulo || "";
        tUltimo = Date.now();   // chegou PROGRESS → tira o "trabalhando…"
        pinta();
      }
    };
  }
  // B7: régua de fontes — estado por fonte durante a onda 1 (streaming)
  function fxReguaFontes(manifest) {
    var idDe = function (p) { return String(p || "").replace(/\\/g, "/").split("/").pop().replace(/\.[^.]+$/, ""); };
    var el = h("div", "fx-fontes hidden");
    var por = {};
    (manifest.clipes || []).forEach(function (c) {
      var id = idDe(c.original);
      if (por[id]) { return; }
      var chip = h("span", "fx-fonte", id);
      chip.title = id;
      por[id] = chip; el.appendChild(chip);
    });
    var CLS = { movimento_ok: "mov", ritmo_ok: "ok", cache: "ok cache", erro: "erro" };
    return {
      el: el,
      mostrar: function (on) { el.classList.toggle("hidden", !on); },
      marcar: function (o) {
        var chip = o && por[o.id];
        if (!chip) { return; }
        chip.className = "fx-fonte " + (CLS[o.estado] || "");
      }
    };
  }
  // B7: cards provisórios — candidatos etiquetados pingando na onda 2. O manifest
  // final substitui tudo (renderDecuparFeito zera o host) — nada disso sobrevive.
  // pastaFn = getter (não valor): a pasta de trabalho pode trocar de id entre a
  // construção da tela e o clique (guardaProjeto detecta save-as → forkProjeto).
  function fxCandsProvisorios(pastaFn) {
    var el = h("div", "fx-cands hidden");
    var lbl = h("div", "fx-cands-lbl", "");
    var grid = h("div", "fx-cands-grid");
    el.appendChild(lbl); el.appendChild(grid);
    var n = 0;
    return {
      el: el,
      mostrar: function (on) { el.classList.toggle("hidden", !on); },
      zerar: function () { grid.innerHTML = ""; n = 0; lbl.textContent = ""; },
      add: function (o) {
        if (!o) { return; }
        el.classList.remove("hidden");
        var card = h("div", "fx-cand");
        var img = h("div", "fx-cand-img");
        var pasta = pastaFn ? pastaFn() : null;
        if (o.sprite && pasta) {
          img.style.backgroundImage = "url('file:///" + env.join(pasta, o.sprite).replace(/\\/g, "/").replace(/'/g, "%27") + "')";
          img.style.backgroundSize = "400% 300%";   // 1º frame do tile 4x3
        }
        card.appendChild(img);
        card.appendChild(h("div", "fx-cand-lbl", (o.balde || "…") + (o.local ? " · " + o.local : "")));
        grid.appendChild(card);
        n++;
        lbl.textContent = "takes candidatos (provisório) — " + n;
      }
    };
  }
  // runner: desabilita botões + mostra Cancelar durante processamento
  function novoRunner() {
    var botoes = [], cancelado = false;
    var cancel = h("button", "btn sec fx-btn-narrow", "Cancelar processamento");
    var status = h("div", "fx-note hidden", "Processando…");
    cancel.style.display = "none";
    cancel.addEventListener("click", function () { cancelado = true; ponte.cancelar(); });
    return {
      cancelEl: cancel,
      statusEl: status,
      registrar: function (el) { if (el) { botoes.push(el); } return el; },
      running: function (on) {
        if (on) {
          cancelado = false;
          var erro = document.querySelector(".fx-erro-estacao");
          if (erro && erro.parentNode) { erro.parentNode.removeChild(erro); }
        }
        botoes.forEach(function (b) { if (on) { b.setAttribute("disabled", "1"); } else { b.removeAttribute("disabled"); } });
        cancel.style.display = on ? "" : "none";
        status.className = "fx-note" + (on ? "" : " hidden");
      },
      foiCancelado: function () { return cancelado; }
    };
  }
  // A fila usa os mesmos ids emitidos por FONTE (nome sem extensão), mas
  // conserva o nome completo para a caixa continuar legível fora desta tela.
  function itensFilaMovimento(manifest) {
    return VIBE.largada.itensProgresso(manifest);
  }

  function anexarRunner(host, runner, comStatus) {
    var acoes = h("div", "fx-actions");
    acoes.appendChild(runner.cancelEl); host.appendChild(acoes);
    if (comStatus) { host.appendChild(runner.statusEl); }
  }

  var _recuperacoesEstacao = {};
  // R4: reconstrói a recuperação a partir da falha PERSISTIDA (sobrevive ao
  // reload). Sem reconstrução possível -> null, e a falha morre com a closure.
  function derivarRecuperacaoFalha(falha) {
    var rec = falha && falha.rec;
    if (!rec || !rec.tipo) { return null; }
    if (rec.tipo === "importar-decupagem") {
      var acao = reimportacaoDerivada(rec.dados && rec.dados.tipo);
      return acao ? { rotulo: rec.rotulo || "Tentar importar de novo", aoTentar: acao } : null;
    }
    return null;
  }
  function renderFalhaEstacao(host, id) {
    if (!host || !est || !est.dados) { return; }
    var falha = est.dados().falha || {}, nav = est.dados().nav || {};
    if (nav.aba !== "fluxo" || nav.estacao !== id || falha.vista || falha.estacao !== id) { return; }
    if (host.querySelector(".fx-erro-estacao")) { return; }
    // R4: falha tem prazo de vida (48h) — vencida não replanta o cartão
    if (VIBE.portao.residuoVencido(falha.quando, Date.now())) {
      if (est.dispensarFalha) { est.dispensarFalha(); }
      return;
    }
    var logico = falha.id || ("estacao-" + id);
    var rec = _recuperacoesEstacao[logico] || derivarRecuperacaoFalha(falha);
    if (!rec || !rec.aoTentar) {
      // A closure da sessão morreu e nada persistido reconstrói a ação: a
      // falha morre junto — nunca um aviso parado sem botão de saída (R4).
      if (est.dispensarFalha) { est.dispensarFalha(); }
      return;
    }
    var card = h("div", "fx-warn fx-erro-estacao");
    var fechar = h("button", "btn-mini", "X"); fechar.type = "button";
    fechar.setAttribute("aria-label", "dispensar aviso");
    fechar.addEventListener("click", function () {
      if (est.dispensarFalha) { est.dispensarFalha(); }
      if (card.parentNode) { card.parentNode.removeChild(card); }
    });
    card.appendChild(fechar);
    card.appendChild(h("div", null, "Não concluí esta etapa: " + String(falha.motivo || falha.texto || "tente de novo")));
    var tentar = ui.botao(rec.rotulo || "Tentar de novo", {
      familia: "lar", cta: true,
      onClick: function () {
        tentar.disabled = true;
        if (VIBE.filaUI && VIBE.filaUI.marcarFalhasDaEstacao) { VIBE.filaUI.marcarFalhasDaEstacao(id); }
        if (est.iniciarFalha) { est.iniciarFalha(logico); }
        rec.aoTentar();
      }
    });
    card.appendChild(tentar);
    host.appendChild(card);
  }
  function mostrarFalhaEstacao(id, erro, rotulo, aoTentar, rec) {
    var motivo = erroLeigo(erro), logico = "estacao-" + id;
    _recuperacoesEstacao[logico] = { rotulo: rotulo || "Tentar de novo", aoTentar: aoTentar };
    if (est && est.falhar) {
      est.falhar(motivo, { id: logico, estacao: id, motivo: motivo,
        rec: rec ? { tipo: rec.tipo, dados: rec.dados || {}, rotulo: rotulo || rec.rotulo || "Tentar de novo" } : null });
    }
    var nav = est.dados().nav || {}, host = document.querySelector(".vibe-content .fx-host");
    if (nav.aba === "fluxo" && nav.estacao === id) { renderFalhaEstacao(host, id); }
  }
  VIBE.fluxoFalha = { render: renderFalhaEstacao };

  function cartaoProximaAcao(id) {
    var dados = {
      comecar: ["Continuar no Preparar", "decupar"],
      decupar: ["Ir para Montar", "montar"],
      montar: ["Continuar no Montar", "refinar"],
      refinar: ["Ir para Livre", "finalizar"]
    };
    var card = h("div", "fx-estim fx-proxima-acao");
    card.setAttribute("data-estacao", id);
    if (id === "finalizar") {
      card.appendChild(h("b", null, "Projeto pronto — revise na timeline"));
      return card;
    }
    var d = dados[id];
    if (id === "decupar") {
      var ramos = estadoRamosDecupar();
      // Ramo pendente: os botões grandes da própria tela já são o caminho —
      // um segundo botão "Decupar fala/movimento" aqui só duplicava e
      // re-navegava pra mesma tela. O cartão só avança quando tudo pronto.
      if (!ramos.movimentoPronto) { return card; }
      if (ramos.falaNecessaria && !ramos.falaPronta) { return card; }
    }
    if (!d) { return card; }
    card.appendChild(h("b", null, d[0]));
    card.appendChild(ui.botao(d[0], { familia: id === "montar" ? "gld" : "lar", cta: true,
      onClick: function () { irEstacao(d[1]); } }));
    return card;
  }
  function anexarProximaAcao(host, id) {
    if (!host) { return; }
    var anterior = host.querySelector(".fx-proxima-acao");
    if (anterior && anterior.parentNode) { anterior.parentNode.removeChild(anterior); }
    host.appendChild(cartaoProximaAcao(id));
  }

  var CHAVE_RESULTADOS_PROJETO = "vibe.resultados.projeto.v1";
  function normalizarIdentidadeProjeto(info) {
    info = info || {};
    return { id: String(info.id || ""), path: String(info.path || ""), nome: String(info.nome || "projeto") };
  }
  function capturarIdentidadeProjeto() {
    if (!ponte.disponivel || !ponte.disponivel()) {
      return Promise.resolve({ id: "dev", path: "dev", nome: "projeto de teste" });
    }
    return Promise.resolve(ponte.projetoInfo()).then(normalizarIdentidadeProjeto);
  }
  function identidadesIguais(a, b) {
    a = normalizarIdentidadeProjeto(a); b = normalizarIdentidadeProjeto(b);
    if (a.id && b.id) { return a.id === b.id && a.path === b.path; }
    return !!a.path && a.path === b.path;
  }
  function projetoDoTrabalhoContinuaAtivo(esperada) {
    // parente do falso "não salvo": logo após deletar timeline/salvar, o host
    // responde a identidade capengando — re-lê UMA vez antes de gritar
    // "o projeto mudou" (conferência pura; alarme falso custa retrabalho).
    return capturarIdentidadeProjeto().then(function (atual) {
      if (identidadesIguais(esperada, atual)) { return true; }
      return new Promise(function (res) { setTimeout(res, 400); }).then(function () {
        return capturarIdentidadeProjeto().then(function (deNovo) {
          return identidadesIguais(esperada, deNovo);
        });
      });
    });
  }
  function lerResultadosPendentes() {
    var lista;
    try { lista = JSON.parse(localStorage.getItem(CHAVE_RESULTADOS_PROJETO) || "[]") || []; }
    catch (e) { return []; }
    // R4: a OFERTA tem validade (48h) — o cartão não assombra pra sempre; o
    // resultado no disco (XML/manifest) continua intocado. Item legado sem
    // carimbo ganha um agora (o relógio começa a contar daqui).
    var agoraMs = Date.now(), vivos = [], mudou = false;
    for (var i = 0; i < lista.length; i++) {
      var item = lista[i];
      if (!item) { mudou = true; continue; }
      if (!(Number(item.criadoEm) > 0)) { item.criadoEm = agoraMs; mudou = true; }
      if (VIBE.portao.residuoVencido(item.criadoEm, agoraMs)) { mudou = true; continue; }
      vivos.push(item);
    }
    if (mudou) { salvarResultadosPendentes(vivos); }
    return vivos;
  }
  function salvarResultadosPendentes(lista) {
    try { localStorage.setItem(CHAVE_RESULTADOS_PROJETO, JSON.stringify(lista || [])); }
    catch (e) { ui.toast("Não consegui guardar a retomada deste resultado.", "erro"); }
  }
  function mostrarProjetoTrocado(projeto) {
    var host = document.querySelector(".vibe-content .fx-host");
    if (!host) { return; }
    var antigo = host.querySelector(".fx-projeto-trocado");
    if (antigo && antigo.parentNode) { antigo.parentNode.removeChild(antigo); }
    var nome = projeto.nome || projeto.path || "anterior";
    host.appendChild(h("div", "fx-warn fx-projeto-trocado",
      "O resultado ficou pronto para o projeto " + nome + ". Reabra o projeto " + nome + " para importar."));
  }
  function guardarResultadoPendente(projeto, dados) {
    var lista = lerResultadosPendentes(), item = dados || {};
    item.resultadoId = "resultado-" + Date.now() + "-" + Math.floor(Math.random() * 100000);
    item.criadoEm = Date.now();   // validade da oferta (R4)
    item.projeto = normalizarIdentidadeProjeto(projeto);
    lista.push(item); salvarResultadosPendentes(lista); mostrarProjetoTrocado(item.projeto);
    return item;
  }
  function removerResultadoPendente(id) {
    salvarResultadosPendentes(lerResultadosPendentes().filter(function (item) { return item.resultadoId !== id; }));
  }
  // Montar resolvendo o que der pra resolver (conserto de 02/08/2026): quando o
  // host recusa porque FALTAM MÍDIAS no projeto (material que veio de outro PC e
  // nunca foi importado), a resposta traz a lista — aqui a gente mostra em língua
  // de gente e oferece importar num clique, em vez de mandar o editor caçar.
  // Uma tentativa só de importar: se ainda faltar, o erro sobe como sempre.
  function aplicarClipsResolvendoMidias(seqId, seqNome, clipsPath) {
    return ponte.anexarProxiesDoPlano(clipsPath).then(function (px) {
      if (px && px.erro) { ui.toast("Não consegui ligar alguns proxies; vou usar os originais.", "info"); }
      return ponte.aplicarClips(seqId, seqNome, clipsPath);
    }).catch(function (e) {
      var det = e && e.detalhe;
      if (!det || det.motivo !== "midias_fora_do_projeto") { throw e; }
      var nomes = det.nomes || [], mostra = nomes.slice(0, 12);
      var sobra = Math.max(0, (Number(det.semMedia) || nomes.length) - mostra.length);
      return new Promise(function (res) {
        ui.modal({
          titulo: "Faltam " + (det.semMedia || nomes.length) + " mídia(s) no projeto",
          familia: "vio",
          corpoHtml: "O plano usa material que ainda não foi importado para este projeto " +
            "(costuma acontecer quando o evento veio de outro computador).<br><br>" +
            "<span class='mut'>" + mostra.join("<br>") +
            (sobra ? "<br>… e mais " + sobra : "") + "</span><br><br>" +
            "Posso importar tudo agora, em uma pasta técnica do DECUPA.VIDEO, e montar em seguida. " +
            "Nada é movido no disco e a timeline continua intacta até a montagem.",
          ok: "importar e montar", cancelar: "agora não",
          aoOk: function () { res(true); }, aoCancelar: function () { res(false); }
        });
      }).then(function (segue) {
        if (!segue) { throw e; }
        return ponte.importarMidiasDoPlano(clipsPath).then(function (r) {
          if (r && Number(r.restam) > 0) {
            var faltam = (r.nomesRestam || []).slice(0, 6).join(", ");
            throw new Error("ainda faltam " + r.restam + " mídia(s) que não achei no disco" +
              (faltam ? " (" + faltam + ")" : "") + "; nada foi montado");
          }
          if (r && (r.offline || []).length) {
            ui.toast((r.offline || []).length + " arquivo(s) do plano não estão no disco.", "info");
          }
          if (r && Number(r.importados) > 0) {
            ui.toast(r.importados + " mídia(s) importada(s) para o projeto.", "ok");
          }
          return ponte.aplicarClips(seqId, seqNome, clipsPath);
        });
      });
    });
  }
  function aplicarRecortePendenteDaGrade(cam) {
    var mus = cam && cam.musica, sourceIn = Number(mus && mus.sourceIn);
    var sourceOut = Number(mus && mus.sourceOut);
    if (!cam || !cam.clipeMusicaSequenceId || !cam.clipeMusicaTrackItemId ||
        !isFinite(sourceIn) || !(sourceOut > sourceIn)) { return Promise.resolve(null); }
    return edicaoProntaPraGrade().then(function (ok) {
      if (!ok) { throw new Error("não consegui ativar a timeline da Grade"); }
      var antes = cam._janelaMusicaAnterior || null;
      if (!antes || !antes.trackItemId) {
        throw new Error("não achei o recorte anterior da música para restaurar se algo falhar");
      }
      return ponte.evalJsx("editarAplicarJanelaTrilha", [
        cam.clipeMusicaSequenceId, cam.clipeMusicaTrackItemId,
        cam.clipeMusicaNodeId || "", String(cam.fonteAudio || "").replace(/\\/g, "/"),
        String(Number(cam.clipeMusicaTrack) || 0), String(Number(cam.clipeMusicaStartSeq) || 0),
        String(sourceIn), String(sourceOut)
      ]).then(function () { return antes; });
    });
  }
  function restaurarRecortePendenteDaGrade(antes) {
    if (!antes || !antes.trackItemId) { return Promise.resolve(); }
    return ponte.evalJsx("editarAplicarJanelaTrilha", [
      antes.sequenceId || "", antes.trackItemId, antes.mediaNodeId || antes.nodeId || "",
      String(antes.path || "").replace(/\\/g, "/"), String(Number(antes.track) || 0),
      String(Number(antes.startSeq) || 0), String(Number(antes.sourceIn) || 0),
      String(Number(antes.sourceOut) || 0)
    ]);
  }
  function aplicarResultadoPendente(item) {
    var d = item.dados || {};
    if (item.acao === "xml") { return ponte.importarXml(d.xml, true).then(function () { marcarDecuparSeCompleto(); }); }
    if (item.acao === "diretor") {
      var aplicarDiretor = function (alvo) {
        // Duas verdades: resultados pendentes tambem NAO renomeiam a Edição pro nome
        // do cliente (o campo antigo de renome é ignorado). Fica "DECUPA.VIDEO ▸ EDIÇÃO A/B".
        return aplicarClipsResolvendoMidias(alvo.id, alvo.nome, d.clipsPath).then(function () {
          if (d.duckingPath) {
            return aplicarDuckingDoRascunho(d.duckingPath, d.duckingAlvoNodeId, alvo);
          }
          return null;
        }).then(function () { marcarFeito("montar", true); });
      };
      if (d.duplicar) {
        return ponte.duplicarSeq(d.seqId, d.nomeNovo).then(function (dup) {
          if (!dup || !dup.id) { throw new Error("não consegui criar a outra versão"); }
          // ST (26/08): a cópia nasceu sem vídeo (ponte.duplicarSeq); registra a família
          if (VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.registrarDuplicata) {
            try {
              VIBE.sequenciaTrabalho.registrarDuplicata(dup, { origem: d.origemST || { id: d.seqId, nome: d.seqNome },
                modeloId: d.seqId });
            } catch (eRegPend) {}
          }
          return aplicarDiretor({ id: dup.id, nome: dup.nome || d.nomeNovo });
        });
      }
      return aplicarDiretor({ id: d.seqId, nome: d.seqNome });
    }
    if (item.acao === "autofill") {
      return ponte.evalJsx("editarInserirClipes", [JSON.stringify(d.plano || []), d.seqID || ""]).then(function () { marcarFeito("refinar", true); });
    }
    if (item.acao === "grade") {
      if (!mont || !mont.mem) { return Promise.reject(new Error("abra a etapa Montar para importar a grade")); }
      // Retomada F8: confirma o recorte no clipe certo e depois planta markers;
      // a camada só entra na memória quando as duas partes confirmam.
      var recorteAntes = null, precisaRestaurar = false;
      var camadaPendente = JSON.parse(JSON.stringify(d.camada));
      return aplicarRecortePendenteDaGrade(camadaPendente).then(function (antes) {
        recorteAntes = antes; precisaRestaurar = !!antes;
        return plantarCamada(camadaPendente, d.ancora);
      }).then(function (plantou) {
        if (plantou) { precisaRestaurar = false; return; }
        precisaRestaurar = false;
        return restaurarRecortePendenteDaGrade(recorteAntes).then(function () {
          throw new Error("os markers da grade não entraram na timeline — restaurei o recorte anterior; tente importar de novo");
        });
      }).catch(function (eGradePendente) {
        if (!precisaRestaurar) { throw eGradePendente; }
        precisaRestaurar = false;
        return restaurarRecortePendenteDaGrade(recorteAntes).then(function () {
          throw eGradePendente;
        }, function (eRestaurar) {
          throw new Error("a Grade não entrou e o recorte anterior também não voltou: " + erroLeigo(eRestaurar));
        });
      });
    }
    if (item.acao === "audio") {
      var fn = d.funcao === "ducking" ? "editarAplicarKeyframesVolume" :
        d.funcao === "nivelar" ? "editarAplicarGanho" : "editarDesabilitarTrechos";
      return ponte.evalJsx(fn, [JSON.stringify(d.plano || {})]).then(function () { registrarAcabamentos(1); });
    }
    if (item.acao === "textos") { irEstacao("finalizar"); return Promise.resolve(); }
    return Promise.reject(new Error("não reconheci o resultado pronto"));
  }
  function oferecerResultadoPendente(host) {
    capturarIdentidadeProjeto().then(function (atual) {
      if (!host || !host.isConnected) { return; }
      var item = lerResultadosPendentes().filter(function (r) { return identidadesIguais(r.projeto, atual); })[0];
      if (!item) { return; }
      var card = h("div", "fx-estim fx-resultado-pendente");
      card.appendChild(h("b", null, "O resultado deste projeto está pronto para importar."));
      var btn = ui.botao("Importar resultado pronto", { familia: "lar", cta: true, onClick: function () {
        btn.setAttribute("disabled", "1");
        projetoDoTrabalhoContinuaAtivo(item.projeto).then(function (igual) {
          if (!igual) { mostrarProjetoTrocado(item.projeto); return false; }
          return aplicarResultadoPendente(item).then(function () {
            removerResultadoPendente(item.resultadoId);
            if (card.parentNode) { card.parentNode.removeChild(card); }
            ui.toast("Resultado importado no projeto certo.", "ok");
          });
        }).catch(function (e) {
          btn.removeAttribute("disabled"); mostrarFalhaEstacao((est.dados().nav || {}).estacao, e, "Tentar de novo", function () { btn.click(); });
        });
      } });
      card.appendChild(btn); host.appendChild(card);
    });
  }

  // navegação entre estações
  // Cutover F6: as estações do fluxo velho não têm mais tela própria. O que
  // cada uma fazia virou ETAPA da linha única da aba Produzir — menos
  // «finalizar», cujo conteúdo (textos e roteiro) mora hoje na aba Livre.
  // A tradução fica AQUI, num lugar só: os oito call-sites continuam pedindo a
  // estação pelo nome de sempre (vários deles estão pinados por teste, letra
  // por letra) e mesmo assim aterrissam na etapa certa, já aberta.
  function irEstacao(id) {
    var alvo = String(id || "");
    est.patch({ nav: { estacao: alvo } });
    if (alvo === "finalizar") { VIBE.nav.irAba("livre"); return; }
    var etapas = { comecar: "brutos", decupar: "decup", montar: "musica", refinar: "musica" };
    var etapa = etapas[alvo] || "brutos";
    if (VIBE.nav.irProduzir && VIBE.nav.irProduzir(etapa, '[data-etapa="' + etapa + '"]')) { return; }
    VIBE.nav.irAba("produzir");
  }
  // R2 (design 2026-07-17): a verdade do setup é a MEMÓRIA do projeto; o
  // estado local é cache de exibição. Sem memória legível, cai no cache.
  function setupAtual() {
    var daMemoria = null;
    try { daMemoria = (ponte.lerMemoria() || {}).setup || null; } catch (e) { daMemoria = null; }
    return daMemoria || est.dados().setup || {};
  }
  // R2: o ✓ exibido/decidido é DERIVADO (memória + estado); nav.feitas é cache.
  function feitasDerivadas() {
    var mem = null;
    try { mem = ponte.lerMemoria() || {}; } catch (e) { mem = {}; }
    return VIBE.portao.derivarFeitas(mem, est.dados());
  }
  function marcarFeito(id, val, mostrarProxima) {
    var f = {}; f[id] = val; est.patch({ nav: { feitas: f } });
    if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
    if (val && mostrarProxima !== false && (est.dados().nav || {}).estacao === id) {
      anexarProximaAcao(document.querySelector(".vibe-content .fx-host"), id);
    }
    if (val && est.sucessoFalha) { est.sucessoFalha("estacao-" + id); }
  }

  // ================================================================
  //  ESTAÇÃO 0 — COMEÇAR (wizard 3 passos → resumo)
  // ================================================================
  var wiz = null;
  function wizFresh() {
    var musicaBriefing = null;
    try { musicaBriefing = briefing && briefing.ler("musica"); } catch (e) {}
    return {
      passo: 1, modo: "bin", pastaPath: "", bin: null, bins: null, scan: null,
      orient: "horizontal", resol: "1080p", customW: 1920, customH: 1080, resolTocada: false,
      fpsMode: "material", fpsCustom: 30,
      temFala: true, temMusica: !!musicaBriefing, proxies: true,
      seqCriada: null
    };
  }
  // resolução default = a dominante do material escaneado (só se o usuário ainda não mexeu)
  function derivarFormato(scan) {
    if (!scan || wiz.resolTocada) { return; }
    var res = scan.resolucoes || [];
    if (!res.length) { return; }
    var dom = res[0];
    for (var i = 1; i < res.length; i++) { if ((res[i].n || 0) > (dom.n || 0)) { dom = res[i]; } }
    var mm = /(\d+)\s*[x×]\s*(\d+)/.exec(String(dom.label || ""));
    if (!mm) { return; }
    var W = parseInt(mm[1], 10), H = parseInt(mm[2], 10);
    if (!(W > 0 && H > 0)) { return; }
    wiz.orient = (H > W) ? "vertical" : "horizontal";
    var hi = Math.max(W, H), lo = Math.min(W, H);
    if (hi === 3840 && lo === 2160) { wiz.resol = "4K"; }
    else if (hi === 1920 && lo === 1080) { wiz.resol = "1080p"; }
    else { wiz.resol = "custom"; wiz.customW = W; wiz.customH = H; }
  }
  function sugestaoLeiga(w) {
    if (w.resolTocada) { return "escolha livre — quem manda é esta sequência"; }
    var res = (w.scan && w.scan.resolucoes) || [];
    if (!res.length) { return ""; }
    var dom = res[0];
    for (var i = 1; i < res.length; i++) { if ((res[i].n || 0) > (dom.n || 0)) { dom = res[i]; } }
    return "já deixei marcado o formato do seu material (" + dom.label + ") — troque se quiser";
  }
  function dimsDoWizard(w) {
    var base = (w.resol === "4K") ? [3840, 2160] : (w.resol === "custom" ? [w.customW || 1920, w.customH || 1080] : [1920, 1080]);
    var W = base[0], H = base[1];
    if (w.orient === "vertical" && w.resol !== "custom") { var t = W; W = H; H = t; }
    return { w: W, h: H };
  }
  function fpsDoWizard(w) {
    if (w.fpsMode === "material" && w.scan && w.scan.fps_dominante) { return w.scan.fps_dominante; }
    if (w.fpsMode === "outro") { return Number(String(w.fpsCustom).replace(",", ".")) || 30; }
    return (w.scan && w.scan.fps_dominante) || 29.97;
  }

  // ---- cartão-mapa das timelines (injetado pelo nav em TODA estação do Fluxo) ----
  // mostra quem é quem: brutos / decupadas / a SUA edição — com "abrir" em 1 clique.
  var MARCA_DECUPADA_ATUAL = "DECUPA\\.VIDEO";
  var RE_PREFIXO_DECUPADA = "(?:(?:" + MARCA_DECUPADA_ATUAL + ") ▸ )?";
  var RE_DECUPADA = new RegExp("^" + RE_PREFIXO_DECUPADA + "DECUPADO");
  var RE_OURO = new RegExp("^" + RE_PREFIXO_DECUPADA + "DECUPADO[ _]OURO");
  var RE_FALA = new RegExp("^" + RE_PREFIXO_DECUPADA + "DECUPADO[ _]FALA");
  // versão pelo sufixo _NN (DECUPA.VIDEO ▸ DECUPADO OURO_02 → 2; sem sufixo → 0)
  function _verNN(nome) { var m = /_(\d+)\s*$/.exec(String(nome || "")); return m ? parseInt(m[1], 10) : 0; }
  // item 11: por padrão só a timeline ATIVA aparece (1 linha, "você está
  // aqui") — o mapa completo (brutos · movimento · fala · edição) fica atrás
  // de "ver todas" (estado só de sessão; reabre sempre recolhido, de propósito,
  // pra não competir com a tarefa da estação).
  function mapaTimelines() {
    injetarCss();
    var box = h("div", "fx-mapa");
    box.appendChild(h("div", "fx-mapa-t", "suas timelines"));
    var corpo = h("div");
    box.appendChild(corpo);
    var expandido = false;

    // seq = {id, nome}. "abrir" ativa por ID (imune ao encoding do ▸).
    function linha(tag, fam, seq, ehAtiva, refazer) {
      var nomeSeq = seq.nome;
      var row = h("div", "fx-mapa-row" + (ehAtiva ? " aqui" : ""));
      var t = h("span", "fx-mapa-tag " + ui.famClass(fam), tag);
      row.appendChild(t);
      row.appendChild(h("span", "fx-mapa-nome", nomeSeq));
      if (ehAtiva) { row.appendChild(h("span", "fx-mapa-aqui", "● você está aqui")); }
      else {
        var b = h("button", "fx-mapa-abrir", "abrir");
        b.addEventListener("click", async function () {
          try { await ponte.ativarSeq({ id: seq.id, nome: nomeSeq }); est.acao("abri «" + nomeSeq + "»"); refazer(); }
          catch (e) { ui.toast("Não consegui abrir «" + nomeSeq + "»", "erro"); }
        });
        row.appendChild(b);
      }
      return row;
    }

    // a versão mais recente (maior _NN) de um tipo + quantas há no total
    function familia(seqs, re) {
      var ms = seqs.filter(function (s) { return re.test(s.nome); });
      if (!ms.length) { return null; }
      ms.sort(function (a, b) { return _verNN(a.nome) - _verNN(b.nome); });
      return { ult: ms[ms.length - 1], n: ms.length };
    }

    function render() {
      ponte.listarSeqs().then(function (info) {
        corpo.innerHTML = "";
        corpo.appendChild(proxStatusRow());   // status vivo dos proxies (some se não há jobs)
        var setup = est.dados().setup || {};
        var seqBrutos = setup.seqNome || "";
        var seqEdicao = setup.seqEdicao || "";
        var seqs = info.seqs || [];
        var achar = function (nome) {
          for (var i = 0; i < seqs.length; i++) { if (seqs[i].nome === nome) { return seqs[i]; } }
          return null;
        };

        // monta as linhas candidatas primeiro — decide o que MOSTRAR depois
        var linhas = [];   // {tag, fam, seq, ativa}
        var sb = seqBrutos ? achar(seqBrutos) : null;
        if (sb) { linhas.push({ tag: "brutos", fam: "lar", seq: sb, ativa: info.ativa === sb.nome }); }
        // movimento e fala em LINHAS SEPARADAS — cada uma abre a versão mais recente
        var mov = familia(seqs, RE_OURO);
        if (mov) {
          linhas.push({ tag: "movimento" + (mov.n > 1 ? " +" + (mov.n - 1) : ""),
            fam: "lar", seq: mov.ult, ativa: info.ativa === mov.ult.nome });
        }
        var fal = familia(seqs, RE_FALA);
        if (fal) {
          linhas.push({ tag: "fala" + (fal.n > 1 ? " +" + (fal.n - 1) : ""),
            fam: "tea", seq: fal.ult, ativa: info.ativa === fal.ult.nome });
        }
        // edição: linha PERSISTENTE se o setup registrou a timeline de edição (Parte B);
        // senão, detecção oportunista de uma edição ativa que o usuário criou à mão.
        var se = seqEdicao ? achar(seqEdicao) : null;
        if (se) {
          linhas.push({ tag: "edição", fam: "vio", seq: se, ativa: info.ativa === se.nome });
        }

        // A ativa entra mesmo quando e uma versao antiga de uma decupagem.
        var ativaSeq = info.ativa ? achar(info.ativa) : null;
        var ativaJaEntrou = linhas.some(function (l) { return l.seq.nome === info.ativa; });
        if (ativaSeq && RE_DECUPADA.test(ativaSeq.nome) && !ativaJaEntrou) {
          linhas.push({ tag: RE_FALA.test(ativaSeq.nome) ? "fala anterior" : "movimento anterior",
            fam: RE_FALA.test(ativaSeq.nome) ? "tea" : "lar", seq: ativaSeq, ativa: true });
        }

        if (!linhas.length) {
          corpo.appendChild(h("div", "fx-mapa-dica",
            info.ativa ? "A timeline ativa não é deste fluxo." :
              "aqui vai aparecer o mapa das suas timelines (movimento · fala · a sua edição) assim que o fluxo começar"));
          return;
        }

        var ativaIx = -1;
        for (var i = 0; i < linhas.length; i++) { if (linhas[i].ativa) { ativaIx = i; break; } }
        if (ativaIx < 0) {
          corpo.appendChild(h("div", "fx-mapa-dica", "A timeline ativa não é deste fluxo."));
        }
        var mostrar = expandido ? linhas : (ativaIx >= 0 ? [linhas[ativaIx]] : []);
        mostrar.forEach(function (L) { corpo.appendChild(linha(L.tag, L.fam, L.seq, L.ativa, render)); });

        if (linhas.length > 1 || ativaIx < 0) {
          var verBtn = h("button", "fx-mapa-ver btn-mini", expandido ? "recolher" : "ver todas");
          verBtn.type = "button";
          verBtn.addEventListener("click", function () { expandido = !expandido; render(); });
          corpo.appendChild(verBtn);
        }
      }, function () { box.style.display = "none"; });
    }
    render();
    return box;
  }
  VIBE.fluxoMapa = mapaTimelines;

  // ================================================================
  //  PROXIES automáticos (AME nativo) — config, preset e status vivo
  // ================================================================
  function proxyCfg() {
    var c = {};
    try { c = ponte.lerMemoria().config || {}; } catch (e) {}
    return { preset: c.proxyPreset || "", destino: c.proxyDestino || "", auto: c.proxyAuto !== false };
  }
  function salvarProxyCfg(patch) {
    try { ponte.salvarMemoria({ config: patch }); }
    catch (e) { ui.toast("não consegui salvar a configuração de proxies — confira se o projeto está salvo.", "erro"); }
  }

  // status vivo dos proxies no cartão-mapa (atualiza por evento; some ao zerar)
  function proxStatusRow() {
    var row = h("div", "fx-mapa-prox hidden");
    row.id = "fx-prox-status";
    // pinta direto NESTA row (ainda fora do DOM — getElementById não a acharia;
    // sem isso o status só aparecia quando um evento novo repintava)
    pintarProxStatus(null, row);
    return row;
  }
  // só mostra a fila que trabalhou NESTA sessão — a fila herdada do AME ("1/30"
  // de outra máquina) ficava pendurada pra sempre e brigava com o contador do
  // card da decupagem, que conta outra coisa (auditoria 2026-07-08)
  var _proxFilaViva = false;
  function pintarProxStatus(estArg, elArg) {
    var el = elArg || document.getElementById("fx-prox-status");
    if (!el) { return; }
    var aplicar = function (e) {
      if (!e || !e.enfileirados) { el.className = "fx-mapa-prox hidden"; return; }
      if (e.pendentes > 0) { _proxFilaViva = true; }
      if (!_proxFilaViva) { el.className = "fx-mapa-prox hidden"; return; }
      var falhas = (e.erros && e.erros.length) ? (" · " + e.erros.length + " falharam (ver ⚙)") : "";
      if (e.pendentes > 0) {
        el.className = "fx-mapa-prox trab";
        el.innerHTML = "🎞 Media Encoder: <b>" + e.prontos + "</b>/<b>" + e.enfileirados + "</b> proxies prontos" + falhas;
      } else {
        el.className = "fx-mapa-prox pronto";
        el.innerHTML = "🎞 Media Encoder terminou os proxies (" + e.prontos + "/" + e.enfileirados + ")" + falhas;
      }
    };
    if (estArg) { aplicar(estArg); } else { ponte.proxies.estado().then(aplicar, function () {}); }
  }
  // assina os eventos de proxy UMA vez: cada conclusão repinta o status (se visível)
  try { ponte.proxies.aoEvento(function () { pintarProxStatus(); }); } catch (e) {}

  // ======================= Preparação automática (spec 2026-07-26) =======================
  // Corrente destacada: o painel só GUARDA os destinos conhecidos, lê o plano em
  // disco e faz a ATERRISSAGEM (a única parte que exige o Premiere).
  var _prepForm = null, _prepAberta = false, _prepTimer = null, _prepFilaId = null;
  var _prepAterrissando = {};

  function prepChaveDestinos() {
    var id = "";
    try { id = String(VIBE.estado.projetoAtual() || ""); } catch (e) {}
    return "v4.correntes" + (id ? ("::" + id) : "");
  }
  function prepDestinos() {
    try { return JSON.parse(localStorage.getItem(prepChaveDestinos()) || "[]"); }
    catch (e) { return []; }
  }
  function prepChaveRef(ref) {
    if (typeof ref === "string") { return ref; }
    return String((ref && (ref.caminhoPlano || (ref.destino + "::" + ref.idLote))) || "");
  }
  function prepRefDoPlano(plano) {
    return { destino: plano.destino, idLote: plano.idLote, caminhoPlano: plano.caminhoPlano || "",
      nomeLote: plano.nomeLote || plano.nomeBin || "Lote" };
  }
  function prepRegistrarDestino(plano) {
    if (!plano || !plano.destino) { return; }
    var ref = prepRefDoPlano(plano), chave = prepChaveRef(ref);
    var lista = prepDestinos().filter(function (d) { return prepChaveRef(d) !== chave; });
    lista.unshift(ref);
    try { localStorage.setItem(prepChaveDestinos(), JSON.stringify(lista.slice(0, 10))); } catch (e) {}
  }
  // Plano mais recente que ainda interessa. Concluído e aterrissado CONTINUA
  // interessando: é o relatório do que foi feito. Antes ele sumia da tela assim
  // que a aterrissagem terminava — o trabalho acontecia e o painel não contava
  // nada. Só sai daqui quando o editor dispensa ("Nova preparação").
  function prepPlanoRelevante() {
    var lista = prepDestinos();
    for (var i = 0; i < lista.length; i++) {
      var plano = ponte.corrente.ler(lista[i]);
      if (!plano || plano.dispensado) { continue; }
      return plano;
    }
    return null;
  }

  function prepPlanosConhecidos() {
    var refs = prepDestinos(), planos = [];
    for (var i = 0; i < refs.length; i++) {
      var plano = ponte.corrente.ler(refs[i]);
      if (plano && !plano.dispensado) { planos.push(plano); }
    }
    return planos;
  }

  // resumo curto do estado, pro cartão de entrada não obrigar a abrir pra saber
  function prepResumoCurto(plano) {
    if (!plano) { return ""; }
    var fase = (plano.estado && plano.estado.fase) || "";
    if (fase === "erro") { return "interrompida — precisa da sua atenção"; }
    if (fase === "cancelada") { return "cancelada"; }
    if (fase !== "concluida") {
      var pr = VIBE.largada.progressoDoPlano(plano);
      return pr.rotulo + (pr.total ? " (" + pr.feito + "/" + pr.total + ")" : "");
    }
    var r = plano.relatorio || {};
    var partes = [];
    if (plano.modo === "cartao" && (!plano.etapas || plano.etapas.backup !== false)) {
      partes.push((r.copiados || 0) + " copiados");
    }
    if ((plano.etapas || {}).proxies) { partes.push((r.proxies || 0) + " proxies"); }
    var a = (plano.aterrissagem && plano.aterrissagem.resultado) || null;
    if (a) { partes.push(a.importados + " importados no projeto"); }
    return "concluída · " + partes.join(" · ");
  }

  // Um cartão, uma pasta no computador e outro cartão continuam visíveis como
  // três lotes. Selecionar apenas muda qual relatório a tela abre; nunca junta
  // planos, mapas, manifests ou pastas de recuperação.
  function prepMostrarLotes(host, planoAtual) {
    var planos = prepPlanosConhecidos();
    if (planos.length < 2) { return; }
    var card = h("div", "fx-estim " + ui.famClass("blu"));
    card.appendChild(h("div", null, "<b>Lotes deste projeto</b>"));
    card.appendChild(h("div", "fx-leigo", "Cada lote mantém nome, andamento e recuperação próprios."));
    for (var i = 0; i < planos.length; i++) {
      (function (plano) {
        var atual = planoAtual && prepChaveRef(planoAtual) === prepChaveRef(plano);
        var b = ui.botao((plano.nomeLote || plano.nomeBin || "Lote") + " · " + prepResumoCurto(plano), {
          classe: atual ? "sec" : "",
          onClick: function () {
            prepRegistrarDestino(plano);
            _prepForm = null;
            renderPreparacao(host);
          }
        });
        if (atual) { b.disabled = true; }
        card.appendChild(b);
      })(planos[i]);
    }
    host.appendChild(card);
  }

  // ATERRISSAGEM: importa os arquivos preparados na bin, anexa os proxies e
  // traz os XMLs das decupagens.
  function prepAterrissar(plano) {
    var destino = plano && plano.destino;
    var chavePlano = prepChaveRef(plano);
    if (!destino || _prepAterrissando[chavePlano]) { return Promise.resolve(null); }
    _prepAterrissando[chavePlano] = true;
    var arquivos = [];
    for (var k in (plano.mapa || {})) {
      if (plano.mapa.hasOwnProperty(k)) { arquivos.push(plano.mapa[k]); }
    }
    var nomeBin = plano.nomeBin || VIBE.largadaUI.nomeDaPasta(destino) || "BRUTOS";
    var resultado = { importados: 0, jaEstavam: 0, anexados: 0, comProxy: 0,
                      xmls: 0, nomesXml: [], contingencia: 0, bin: nomeBin };
    return ponte.corrente.importarPasta(arquivos, nomeBin).then(function (r) {
      resultado.importados = (r && r.importados) || 0;
      resultado.jaEstavam = (r && r.jaEstavam) || 0;
      return ponte.proxies.anexarExistentes("").then(function (a) {
        // "anexados" conta só o que ANEXOU AGORA; o que já estava anexado vinha
        // como 0 e o relatório parecia dizer que nenhum proxy tinha vínculo.
        resultado.anexados = (a && a.anexados) || 0;
        resultado.comProxy = resultado.anexados + ((a && a.jaTinha) || 0);
      }, function () {});
    }).then(function () {
      var xmls = (plano.saidas && plano.saidas.xmls) || [];
      if (!xmls.length) { return null; }
      return ponte.corrente.importarXmls(xmls, nomeBin).then(function (x) {
        resultado.xmls = (x && x.importados) || 0;
        resultado.nomesXml = (x && x.nomes) || [];   // pra dizer ONDE ficou
      }, function () {});
    }).then(function () {
      // sem isto a decupagem existe no disco e o painel não a enxerga
      return prepRegistrarDecupagens(plano, resultado);
    }).then(function () {
      // Configurar o projeto é parte da entrega: sem as sequências e sem o
      // setup gravado, as estações Decupar/Montar/Refinar não reconhecem o
      // projeto e o material fica lá parecendo que nada foi feito.
      return prepConfigurarProjeto(plano, nomeBin, resultado);
    }).then(function () {
      var pend = (plano.relatorio && plano.relatorio.contingencia) || [];
      resultado.contingencia = pend.length;   // disparo do AME é opt-in, no relatório
      return ponte.corrente.marcarAterrissagem(plano, {
        estado: "concluida", em: new Date().toISOString(), resultado: resultado
      }).then(function () { return resultado; });
    })["catch"](function (e) {
      _prepAterrissando[chavePlano] = false;
      throw e;
    });
  }

  // A decupagem existe no disco, mas o painel só a enxerga quando ela está
  // REGISTRADA na memória DESTE projeto. São dois lugares diferentes, e tem de
  // ser: a corrente roda com o Premiere fechado, então grava o ponteiro na
  // pasta do material (`<destino>/_decupar`); a memória do painel é isolada por
  // projeto, ao lado do .prproj. Sem esta ponte o editor via "concluída" com
  // 87 clipes importados e a aba Takes dizia "Ainda não há decupagem neste
  // projeto" — foi exatamente o que aconteceu no Apadrinhamento (28/jul).
  function prepRegistrarDecupagens(plano, resultado) {
    var xmls = (plano.saidas && plano.saidas.xmls) || [];
    var dec = {}, tem = false;
    for (var i = 0; i < xmls.length; i++) {
      // o manifesto é irmão do XML; o pipeline emite os dois juntos
      var man = String(xmls[i]).replace(/\\/g, "/").replace(/\.xml$/i, "_manifest.json");
      var base = man.split("/").pop();
      if (/^DECUPADO_FALA_manifest\.json$/i.test(base)) { dec.fala = man; }
      else if (/^MOVIMENTO_FALA_manifest\.json$/i.test(base)) { dec.movimento_fala = man; }
      else { dec.movimento = man; }
      tem = true;
    }
    if (!tem) { return null; }
    try {
      // caminho ABSOLUTO: o manifesto mora na pasta do material, não na do
      // projeto — é o mesmo formato que a adoção de acervo já grava
      var patch = { decupagens: dec };
      // `decupagens.movimento` continua sendo o lote ativo para compatibilidade,
      // mas o mapa de acervos preserva todos os movimentos por nome. Assim o
      // segundo cartão não faz o primeiro desaparecer da memória do projeto.
      if (dec.movimento) {
        patch.acervos = {};
        patch.acervos[plano.nomeLote || plano.nomeBin || "Lote"] = dec.movimento;
      } else if (dec.movimento_fala) {
        patch.acervos = {};
        patch.acervos[plano.nomeLote || plano.nomeBin || "Fala com movimento"] = dec.movimento_fala;
      }
      ponte.salvarMemoria(patch);
      resultado.decupagens = Object.keys(dec).join(" e ");
    } catch (e) {
      // sem projeto salvo não há memória onde ancorar; dizer, nunca engolir
      resultado.decupagens = "não registrada: " + erroLeigo(e);
    }
    return null;
  }

  // Deixa o projeto CONFIGURADO como o wizard: cria somente a sequência de
  // edição. O material continua vindo da bin; a antiga BRUTOS não é exigida.
  function prepConfigurarProjeto(plano, nomeBin, resultado) {
    // já configurado? não mexe — o editor pode ter ajustado à mão
    var atual = setupAtual();
    if (atual && atual.concluido) {
      resultado.setup = "projeto já estava configurado";
      return Promise.resolve(null);
    }
    var fmt = (plano.saidas && plano.saidas.formato) || {};
    return ponte.listarBins().then(function (info) {
      var bins = ((info && info.bins) || []).filter(function (b) {
        return b.nome === nomeBin;
      });
      if (!bins.length) { throw new Error("não achei a bin " + nomeBin + " depois de importar"); }
      var bin = bins[0];
      // Plano antigo (ou material sem sonda) não traz o formato: mede a bin
      // pelo host em vez de desistir da configuração.
      // O scan da bin devolve fps mas NÃO a resolução (`leu_resolucao: false`),
      // então a última carta é medir o material no disco com ffprobe.
      var pronto = (fmt.w && fmt.h && fps0(fmt))
        ? Promise.resolve(fmt)
        : ponte.corrente.formato(plano.destino).then(function (f) {
            return { w: (f && f.w) || 0, h: (f && f.h) || 0, fps: (f && f.fps) || 0 };
          }, function () { return {}; });
      return pronto.then(function (f) {
        var w = Number(f.w || 0), hgt = Number(f.h || 0), fps = Number(f.fps || 0);
        if (!(w && hgt && fps)) {
          resultado.setup = "não consegui medir o formato do material";
          return null;
        }
        return prepCriarSequencias(plano, bin, w, hgt, fps, resultado);
      });
    })["catch"](function (e) {
      // configurar é importante, mas não pode apagar o que já foi entregue
      resultado.setup = "não consegui configurar o projeto: " + erroLeigo(e);
      return null;
    });
  }

  function fps0(f) { return Number(f.fps || 0); }

  function prepCriarSequencias(plano, bin, w, hgt, fps, resultado) {
    return ponte.criarSequencia(NOME_EDICAO, w, hgt, fps).then(function (re) {
          var bf = {};
          try { bf = conteudoDoBriefing() || {}; } catch (eBf) {}
          // setupAuto (não "setup"): o setup do WIZARD é outro bloco, mais
          // abaixo, e tem dono/teste próprios — nomes distintos evitam confundir
          // os dois caminhos que chegam à mesma configuração.
          var setupAuto = {
            concluido: true,
            seqNome: "",
            seqEdicao: (re && re.nome) || NOME_EDICAO,
            orientacao: w >= hgt ? "horizontal" : "vertical",
            w: w, h: hgt, fps: fps,
            tem_fala: !!(plano.etapas && plano.etapas.fala) || !!bf.temFala,
            tem_musica: !!bf.temMusica,
            proxies: !!(plano.etapas && plano.etapas.proxies),
            material_n: (plano.selecao || []).length,
            material_dur: null,
            origem: { tipo: "bin", binNodeId: bin.nodeId, binNome: bin.nome,
                      binCaminho: bin.caminho || bin.nome }
          };
          return concluirComecar(setupAuto).then(function () {
            resultado.setup = "projeto configurado";
            resultado.seqEdicao = setupAuto.seqEdicao;
            resultado.formato = w + "×" + hgt + " · " + fmtFps(fps) + " fps";
          }, function (e) {
            resultado.setup = "não consegui salvar a configuração: " + erroLeigo(e);
          });
    });
  }

  // manda pro Media Encoder o que o motor local não cobriu
  function prepContingencia(plano, aoFim) {
    var pend = (plano.relatorio && plano.relatorio.contingencia) || [];
    if (!pend.length) { return; }
    var caminhos = [];
    for (var k in (plano.mapa || {})) {
      if (!plano.mapa.hasOwnProperty(k)) { continue; }
      var alvo = plano.mapa[k];
      for (var i = 0; i < pend.length; i++) {
        if (String(alvo).slice(-String(pend[i]).length) === String(pend[i])) { caminhos.push(alvo); }
      }
    }
    if (!caminhos.length) { return ui.toast("Não achei os arquivos pendentes no projeto.", "info"); }
    ponte.corrente.presetsIngest().then(function (r) {
      var presets = (r && r.presets) || [];
      if (!presets.length) { return ui.toast("Não encontrei presets de proxy do Premiere.", "erro"); }
      var escolhido = presets[0];
      for (var i = 0; i < presets.length; i++) {
        if (/MP4/i.test(presets[i].nome)) { escolhido = presets[i]; break; }
      }
      return ponte.corrente.gerarLista(caminhos, escolhido.path, "").then(function (g) {
        ui.toast((g && g.enfileirados ? g.enfileirados : 0) +
          " arquivo(s) enviados ao Media Encoder.", "ok");
        if (aoFim) { aoFim(); }
      });
    }, function (e) { ui.toast(erroLeigo(e), "erro"); });
  }

  // acompanha o plano em disco e espelha na fila (a corrente não tem stdout)
  function prepAcompanhar(plano, host) {
    if (_prepTimer) { clearInterval(_prepTimer); _prepTimer = null; }
    if (!plano || !plano.destino) { return; }
    if (!_prepFilaId || (plano.filaId && _prepFilaId !== plano.filaId)) {
      enfileirarPreparacao(plano);
    }
    var refPlano = prepRefDoPlano(plano), hostAtual = host;
    var LG = VIBE.largada;
    function tick() {
      var atual = ponte.corrente.ler(refPlano);
      if (!atual) { return; }
      var pr = LG.progressoDoPlano(atual);
      if (_prepFilaId) {
        if (pr.terminou) {
          // O terminal apaga o retrato da fase anterior antes de fechar a fila.
          try { fila.atualizar(_prepFilaId, { feito: 0, total: 0,
            etapa: "", itens: [] }, pr.rotulo); } catch (e0) {}
          if (pr.fase === "concluida") { try { fila.concluir(_prepFilaId, pr.rotulo); } catch (e) {} }
          else if (pr.fase === "cancelada") { try { fila.descartar(_prepFilaId); } catch (e2) {} }
          else { try { fila.falhar(_prepFilaId, pr.erro || pr.rotulo); } catch (e3) {} }
          _prepFilaId = null;
        } else {
          try { fila.atualizar(_prepFilaId, { feito: pr.feito, total: pr.total,
            etapa: pr.etapa, itens: pr.itens }, pr.rotulo); } catch (e4) {}
        }
      }
      if (pr.terminou) {
        clearInterval(_prepTimer); _prepTimer = null;
        if (hostAtual && hostAtual.isConnected) { renderPreparacao(hostAtual); }
      } else if (hostAtual && hostAtual.isConnected && _prepAberta) {
        pintarPrepProgresso(hostAtual, atual);
        var acoesEl = hostAtual.querySelector(".fx-prep-acoes");
        if (acoesEl) { pintarPrepAcoes(hostAtual, acoesEl, atual); }
      }
    }
    _prepTimer = setInterval(function () {
      // A fila é global e continua espelhando o plano depois que o editor troca
      // de módulo. Só o pedaço local da tela perde o dono quando sai do DOM.
      if (hostAtual && !hostAtual.isConnected) { hostAtual = null; }
      tick();
    }, 3000);
    tick();
  }

  function pintarPrepProgresso(host, plano) {
    var el = host.querySelector(".fx-prep-prog");
    if (!el) { return; }
    var pr = VIBE.largada.progressoDoPlano(plano);
    el.textContent = pr.rotulo + (pr.total ? "  " + pr.feito + "/" + pr.total : "");
  }

  // (Re)monta Cancelar/Retomar a partir de uma leitura FRESCA do plano.
  // Chamada tanto no render inicial quanto a cada tick de prepAcompanhar —
  // sem isto o bloco ficava preso no snapshot da primeira leitura: se o
  // disparo pegou o plano antes do processo escrever o primeiro heartbeat
  // (corrida normal logo após "Disparar este lote"), "Retomar" ficava na
  // tela pra sempre mesmo com a cópia rodando de verdade (heartbeat fresco,
  // pid vivo, bytes crescendo em disco).
  function pintarPrepAcoes(host, acoes, plano) {
    var viva = plano && ponte.corrente.viva(plano);
    var fase = plano && plano.estado && plano.estado.fase;
    acoes.innerHTML = "";
    if (viva) {
      acoes.appendChild(ui.botao("Cancelar preparação", { classe: "sec", onClick: function () {
        ponte.corrente.cancelar(plano).then(function () {
          ui.toast("Cancelamento solicitado. A etapa atual é encerrada com segurança.", "info");
        }, function (e) { ui.toast(erroLeigo(e), "erro"); });
      } }));
    } else {
      acoes.appendChild(h("div", "fx-leigo",
        fase === "erro" ? ("Interrompida: " + (plano.estado.erro || "")) :
          "A preparação não está em execução no momento."));
      acoes.appendChild(ui.botao("Retomar", { familia: "lar", cta: true, onClick: function () {
        ponte.corrente.retomar(plano).then(function () {
          enfileirarPreparacao(plano);
          renderPreparacao(host);
        }, function (e) { ui.toast(erroLeigo(e), "erro"); });
      } }));
    }
  }

  // a view da Preparação: largada, andamento ou relatório — conforme o disco
  function renderPreparacao(host) {
    host.innerHTML = "";
    var voltar = ui.botao("‹ voltar", { classe: "sec btn-mini", onClick: function () {
      _prepAberta = false;
      if (_prepTimer) { clearInterval(_prepTimer); _prepTimer = null; }
      irEstacao("comecar");
    } });
    host.appendChild(voltar);

    var plano = prepPlanoRelevante();
    // "Nova preparação" abre de fato uma nova largada, mesmo mantendo o lote
    // anterior no histórico para consulta e recuperação parcial.
    if (_prepForm) {
      _prepForm.nomesEmUso = prepPlanosConhecidos().map(function (p) {
        return p.nomeLote || p.nomeBin || "";
      });
      VIBE.largadaUI.render(host, _prepForm, function (planoNovo) {
        prepRegistrarDestino(planoNovo);
        enfileirarPreparacao(planoNovo);
        _prepForm = null;
        renderPreparacao(host);
      });
      prepMostrarLotes(host, plano);
      return;
    }
    prepMostrarLotes(host, plano);
    var fase = plano && plano.estado && plano.estado.fase;

    // 1) em andamento (ou interrompida no meio) → andamento + ações honestas
    if (plano && fase !== "concluida" && fase !== "cancelada") {
      var card = h("div", "fx-estim " + ui.famClass("blu"));
      card.appendChild(h("div", null, "<b>Preparação em andamento</b>"));
      card.appendChild(h("div", "fx-prep-prog fx-leigo", "…"));
      card.appendChild(h("div", "fx-leigo", plano.destino));
      host.appendChild(card);
      pintarPrepProgresso(host, plano);
      var acoes = h("div", "fx-actions fx-prep-acoes");
      host.appendChild(acoes);
      pintarPrepAcoes(host, acoes, plano);
      prepAcompanhar(plano, host);
      return;
    }

    // 2) concluída sem aterrissar → aterrissa agora e mostra o relatório
    if (plano && fase === "concluida" &&
        (!plano.aterrissagem || plano.aterrissagem.estado === "pendente")) {
      var aviso = h("div", "fx-estim " + ui.famClass("blu"));
      aviso.appendChild(h("div", null, "<b>Finalizando no projeto…</b>"));
      aviso.appendChild(h("div", "fx-leigo",
        "Importando os arquivos e vinculando os proxies."));
      host.appendChild(aviso);
      prepAterrissar(plano).then(function () {
        if (host.isConnected) { renderPreparacao(host); }
      }, function (e) {
        if (!host.isConnected) { return; }
        aviso.innerHTML = "";
        aviso.appendChild(h("div", null, "<b>Não consegui finalizar no projeto</b>"));
        aviso.appendChild(h("div", "fx-leigo", erroLeigo(e)));
        aviso.appendChild(ui.botao("Tentar de novo", { classe: "sec", onClick: function () {
          _prepAterrissando[prepChaveRef(plano)] = false; renderPreparacao(host);
        } }));
      });
      return;
    }

    // 3) concluída e aterrissada → relatório + ações
    if (plano && fase === "concluida") {
      var acoesRel = h("div", "fx-actions");
      var movimentoEstado = VIBE.largada.estadoEtapa(plano, "movimento");
      if (movimentoEstado && movimentoEstado.acao === "Analisar movimento neles também") {
        acoesRel.appendChild(h("div", "fx-leigo", movimentoEstado.detalhe));
        acoesRel.appendChild(ui.botao("Analisar movimento neles também", {
          familia: "lar", onClick: function () {
            ponte.corrente.movimentoNasFalas(plano).then(function (novo) {
              prepRegistrarDestino(novo);
              enfileirarPreparacao(novo);
              renderPreparacao(host);
            }, function (e) { ui.toast(erroLeigo(e), "erro"); });
          }
        }));
      }
      var pend = (plano.relatorio && plano.relatorio.contingencia) || [];
      if (pend.length) {
        acoesRel.appendChild(ui.botao("Enviar pendentes ao Media Encoder", {
          classe: "sec", onClick: function () { prepContingencia(plano, function () { renderPreparacao(host); }); }
        }));
      }
      acoesRel.appendChild(ui.botao("Nova preparação", { familia: "lar", onClick: function () {
        // O relatório continua no histórico; o próximo cartão ganha plano,
        // recuperação e bin próprios.
        _prepForm = VIBE.largadaUI.novoForm(); renderPreparacao(host);
      } }));
      acoesRel.appendChild(ui.botao("Abrir a pasta do material", { classe: "sec", onClick: function () {
        ponte.corrente.mostrarNaPasta(plano.destino);
      } }));
      host.appendChild(VIBE.largadaUI.cartaoRelatorio(plano, { acoes: acoesRel }));
      return;
    }

    // 4) nada pendente → a largada
    if (!_prepForm) { _prepForm = VIBE.largadaUI.novoForm(); }
    _prepForm.nomesEmUso = prepPlanosConhecidos().map(function (p) {
      return p.nomeLote || p.nomeBin || "";
    });
    VIBE.largadaUI.render(host, _prepForm, function (planoNovo) {
      prepRegistrarDestino(planoNovo);
      enfileirarPreparacao(planoNovo);
      _prepForm = null;
      renderPreparacao(host);
    });
  }

  // Bloco da PRIMEIRA ETAPA de Começar: os dois caminhos automáticos lado a
  // lado. Precisa ser montado DENTRO do render (renderWizard/renderResumoProjeto
  // limpam o host), senão some da tela.
  function blocoPreparacao(host) {
    var planoPend = prepPlanoRelevante();
    var card = h("div", "fx-estim " + ui.famClass("blu"));
    card.appendChild(h("div", null, "<b>Preparação automática</b>"));
    card.appendChild(h("div", "fx-leigo", planoPend
      ? ((planoPend.nomeLote || VIBE.largadaUI.nomeDaPasta(planoPend.destino)) + " — " + prepResumoCurto(planoPend))
      : "Copiar, importar, gerar proxies e decupar em sequência, sem acompanhar."));
    var linha = h("div", "fx-actions");
    if (planoPend) {
      var concluida = (planoPend.estado && planoPend.estado.fase) === "concluida";
      linha.appendChild(ui.botao(concluida ? "Ver o que foi feito" : "Abrir preparação", {
        familia: "blu", cta: true, icone: "pasta",
        onClick: function () { _prepAberta = true; renderPreparacao(host); }
      }));
    } else {
      linha.appendChild(ui.botao("Começar pelo cartão", {
        familia: "blu", cta: true, icone: "pasta",
        onClick: function () {
          _prepForm = VIBE.largadaUI.novoForm("cartao");
          _prepAberta = true; renderPreparacao(host);
        }
      }));
      linha.appendChild(ui.botao("Começar por uma pasta", {
        familia: "blu", classe: "sec", icone: "pasta",
        onClick: function () {
          _prepForm = VIBE.largadaUI.novoForm("pasta");
          _prepAberta = true; renderPreparacao(host);
        }
      }));
    }
    card.appendChild(linha);
    card.appendChild(h("div", "fx-leigo",
      "Já tem o material importado no projeto? Siga pelo passo a passo abaixo."));
    host.appendChild(card);
  }

  function enfileirarPreparacao(plano) {
    try {
      var pr = VIBE.largada.progressoDoPlano(plano);
      var t = fila.registrar({
        id: plano.filaId, tipo: "preparacao", origem: "corrente",
        rotulo: pr.rotulo,
        progresso: { feito: pr.feito, total: pr.total },
        etapa: pr.etapa,
        itens: pr.itens
      });
      _prepFilaId = t && t.id;
    } catch (e) { _prepFilaId = null; }
  }

  VIBE.estacoes.comecar = function (container, estObj) {
    pararVigiaMusica();
    injetarCss();
    atualizarStatusReal();
    var host = h("div", "fx-host"); container.appendChild(host);

    if (_prepAberta) { renderPreparacao(host); return; }

    var setup = setupAtual();
    if (setup && setup.concluido) { renderResumoProjeto(host, setup); }
    else {
      if (!wiz) {
        // R2 — voltar = editar: com setup gravado o wizard abre PREENCHIDO
        // (nada de re-escanear nem zerar); virgem de verdade começa do zero.
        wiz = (setup && setup.origem && setup.origem.binNodeId)
          ? VIBE.portao.wizDoSetup(setup, wizFresh()) : wizFresh();
      }
      renderWizard(host);
    }
  };

  function renderResumoProjeto(host, setup) {
    host.innerHTML = "";
    blocoPreparacao(host);   // segue disponível mesmo com o projeto já configurado
    var card = h("div", "fx-resumo-card");
    card.innerHTML = "<h4>" + icons.svg("check", 16) + "Projeto configurado</h4>";
    function kv(k, v) {
      var d = h("div", "fx-kv2"), rotulo = document.createElement("span"), valor = document.createElement("b");
      rotulo.textContent = String(k); valor.textContent = String(v);
      d.appendChild(rotulo); d.appendChild(valor); return d;
    }
    card.appendChild(kv("Sequência de edição", setup.seqEdicao || "—"));
    card.appendChild(kv("Formato", (setup.orientacao === "vertical" ? "Vertical" : "Horizontal") +
      " · " + setup.w + "×" + setup.h + " · " + fmtFps(setup.fps) + " fps"));
    card.appendChild(kv("Material", (setup.material_n != null ? setup.material_n + " vídeos" : "—") +
      (setup.material_dur ? " · " + fmtDurHuman(setup.material_dur) : "")));
    // exibição DERIVADA (R2): o briefing responde ao vivo; o setup gravado é
    // só o retrato da conclusão — se o dono marcou falas depois, a verdade anda
    var falaResumo = setup.tem_fala ? "sim (liga a decupagem de fala)" : "não";
    try {
      var falasAtual = briefing && briefing.ler("falasMarcadas");
      if (falasAtual) {
        falaResumo = (falasAtual.semFalas === true)
          ? "não · projeto sem falas" : "sim (liga a decupagem de fala)";
      }
    } catch (eFalaResumo) {}
    card.appendChild(kv("Tem fala", falaResumo));
    var musicaResumo = setup.tem_musica ? "já no projeto" : "ainda não";
    try {
      var musicaAtual = briefing && briefing.ler("musica");
      if (musicaAtual && briefing.estadoMusica) {
        musicaResumo = briefing.estadoMusica() === "aplicada" ? "aplicada" :
          briefing.estadoMusica() === "timeline" ? "clipe encontrado na timeline" :
          "arquivo escolhido (ainda fora do projeto)";
      }
    } catch (eMusResumo) {}
    card.appendChild(kv("Música", musicaResumo));
    card.appendChild(kv("Proxies", setup.proxies ? "usar (mais rápido)" : "pular"));
    host.appendChild(card);
    anexarProximaAcao(host, "comecar");
    var row = h("div", "fx-actions");
    row.appendChild(ui.botao("Refazer configuração", {
      classe: "sec", icone: "config",
      onClick: function () {
        // R2: as TRÊS verdades andam juntas — desfaz o "concluído" na MEMÓRIA
        // e no estado (antes só no estado — a contradição do mapa §6.1 nascia
        // aqui) e reabre o wizard PREENCHIDO com o que está gravado.
        var setupRefazer = setupAtual();
        try { ponte.salvarMemoria({ setup: { concluido: false } }); } catch (eRef) {}
        est.patch({ setup: { concluido: false } });
        if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
        wiz = VIBE.portao.wizDoSetup(setupRefazer, wizFresh());
        renderWizard(host);
      }
    }));
    host.appendChild(row);
    ui.balaoPrimeiraVisita("fluxo.comecar.resumo",
      "Preparar guarda o formato da sequência de edição. Dá pra revisitar e refazer quando quiser.", host);
  }

  function wsteps() {
    var w = h("div", "fx-wsteps");
    [["Material", 1], ["Formato", 2], ["Conteúdo", 3]].forEach(function (p) {
      var cls = "fx-wstep" + (wiz.passo === p[1] ? " on" : (wiz.passo > p[1] ? " done" : ""));
      var el = h("div", cls, (wiz.passo > p[1] ? "✓ " : p[1] + " ") + p[0]);
      // passos JÁ VISITADOS voltam com 1 clique (antes eram decorativos e o
      // usuário clicava à toa — auditoria 2026-07-08, achado A1). No wizard
      // PREENCHIDO (deSetup) os passos navegam nos 2 sentidos — voltar =
      // editar só o que quiser, sem re-atravessar tudo (R2, 2026-07-17).
      if (p[1] < wiz.passo || (wiz.deSetup && p[1] !== wiz.passo)) {
        el.style.cursor = "pointer";
        el.title = (p[1] < wiz.passo ? "voltar pro passo " : "ir pro passo ") + p[0];
        el.addEventListener("click", function () {
          wiz.passo = p[1];
          var host = el.closest ? el.closest(".fx-wizhost") : null;
          renderWizard(host || w.parentElement);
        });
      }
      w.appendChild(el);
    });
    return w;
  }

  function renderWizard(host) {
    host.innerHTML = "";
    host.appendChild(wsteps());
    // primeira etapa = os dois caminhos automáticos primeiro, o manual depois
    if (wiz.passo === 1) { blocoPreparacao(host); }
    if (wiz.passo === 1) { wizPasso1(host); }
    else if (wiz.passo === 2) { wizPasso2(host); }
    else { wizPasso3(host); }
  }

  // ---- Passo 1: material ----
  // lista de bins clicável do wizard/decupar (indentada por nível, com contagem)
  function binPicker(host, aoEscolher) {
    var box = h("div", "fx-binlist");
    box.appendChild(h("div", "fx-note", "carregando as bins do projeto…"));
    ponte.listarBins().then(function (info) {
      box.innerHTML = "";
      var bins = (info && info.bins) || [];
      if (!bins.length) {
        box.appendChild(h("div", "fx-note", "Nenhuma bin no projeto ainda — use \"Pasta…\" que eu importo e organizo pra você."));
        return;
      }
      bins.forEach(function (b) {
        // wiz é null fora do wizard (ex.: picker de origem da decupagem) — sem
        // o guard a exceção era engolida pela promise e a lista ficava VAZIA
        var row = h("button", "fx-binrow" + (b.nVideos ? "" : " vazia") +
          (wiz && wiz.bin && wiz.bin.nodeId === b.nodeId ? " on" : ""));
        row.style.paddingLeft = (10 + b.nivel * 14) + "px";
        var nome = document.createElement("b"), detalhe = document.createElement("small");
        nome.textContent = String(b.nome || "");
        detalhe.textContent = b.nVideos ? (b.nVideos + " vídeos · " + fmtDurHuman(b.durS || 0)) : "sem vídeos";
        row.appendChild(nome); row.appendChild(detalhe);
        if (b.nVideos) {
          row.addEventListener("click", function () { aoEscolher(b); });
        } else { row.setAttribute("disabled", "1"); }
        box.appendChild(row);
      });
    }, function () {
      box.innerHTML = "";
      box.appendChild(h("div", "fx-note", "Não consegui listar as bins — o Premiere está com um projeto aberto?"));
    });
    return box;
  }

  function wizPasso1(host) {
    ui.balaoPrimeiraVisita("projeto.ancora",
      "A memória do plugin (decupagem, takes) fica junto do seu projeto SALVO. Se você mover, renomear ou Salvar Como em outro lugar, eu aviso pra manter tudo linkado.", host);
    var seg = fxSeg([{ t: "Bin do projeto", v: "bin" }, { t: "Pasta…", v: "pasta" }],
      wiz.modo === "pasta" ? 1 : 0, function (v) {
        wiz.modo = v; wiz.scan = null; wiz.bin = null; renderWizard(host);
      });
    host.appendChild(fxField("<b>De onde vêm os brutos?</b>", seg.el,
      "escolha a bin com os seus vídeos — tudo (decupagem inclusa) vai ler SEMPRE dela; ou aponte uma pasta do disco que eu importo e viro bin"));

    if (wiz.modo === "bin") {
      host.appendChild(binPicker(host, function (b) {
        wiz.bin = { nodeId: b.nodeId, nome: b.nome, caminho: b.caminho };
        wiz.scan = null;
        renderWizard(host);
      }));
      if (wiz.bin) {
        host.appendChild(h("div", "fx-leigo", "bin escolhida: " + (wiz.bin.caminho || wiz.bin.nome)));
      }
    }

    if (wiz.modo === "pasta") {
      var pick = ui.botao(wiz.pastaPath ? "Pasta: " + wiz.pastaPath : "Escolher pasta…", {
        classe: "sec", icone: "pasta",
        onClick: function () {
          var inp = document.createElement("input");
          inp.type = "file";
          try { inp.setAttribute("nwdirectory", ""); } catch (e) {}
          try { inp.setAttribute("webkitdirectory", ""); } catch (e2) {}
          inp.style.display = "none";
          inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0];
            wiz.pastaPath = (f && f.path) ? f.path : (wiz.modo === "pasta" ? "(pasta selecionada)" : "");
            wiz.bin = null; wiz.scan = null;   // pasta nova -> bin/scan antigos não valem
            renderWizard(host);
          });
          document.body.appendChild(inp); inp.click();
          setTimeout(function () { if (inp.parentNode) { inp.parentNode.removeChild(inp); } }, 500);
        }
      });
      host.appendChild(pick);
    }

    var runner = novoRunner();
    var ler = ui.botao("Ler material", {
      familia: "lar", cta: true, icone: "buscar",
      onClick: async function () {
        if (wiz.modo === "bin" && !wiz.bin) { return ui.toast("Escolha a bin dos brutos primeiro.", "info"); }
        if (wiz.modo === "pasta" && !wiz.pastaPath) { return ui.toast("Escolha a pasta dos brutos primeiro.", "info"); }
        var projetoTrabalho = await capturarIdentidadeProjeto();
        runner.running(true);
        est.acao("lendo material…");
        try {
          // pasta do disco vira BIN primeiro — no fim a origem é sempre uma bin
          if (wiz.modo === "pasta" && !wiz.bin) {
            if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
              throw new Error("O projeto mudou antes de importar a pasta. Nada foi importado.");
            }
            est.acao("importando a pasta pra uma bin…");
            var rb = await ponte.importarPastaBin(wiz.pastaPath, "");
            wiz.bin = { nodeId: rb.nodeId, nome: rb.nome, caminho: rb.nome };
            ui.toast("Bin «" + rb.nome + "» criada com " + rb.n + " vídeos", "ok");
          }
          wiz.scan = await ponte.scanMaterial("bin", "", wiz.bin.nodeId);
          derivarFormato(wiz.scan);   // pré-seleciona a resolução dominante (4K→4K etc.)
          est.acao(wiz.scan && wiz.scan.n != null ? ("material lido · " + wiz.scan.n + " vídeos") : "material lido");
          renderWizard(host);
        } catch (e) {
          est.zerarAcao();            // limpa o "lendo material…" — senão a faixa fica travada
          ui.toast(erroLeigo(e), "erro");
          mostrarFalhaEstacao("comecar", e, "Tentar de novo", function () { ler.click(); });
        } finally { runner.running(false); }
      }
    });
    runner.registrar(ler);
    host.appendChild(ler);
    anexarRunner(host, runner, true);

    if (wiz.scan) { host.appendChild(detectBox(wiz.scan)); }

    var next = ui.botao("Formato", {
      familia: "lar", cta: true, icone: "montar",
      onClick: function () { wiz.passo = 2; renderWizard(host); }
    });
    // R2: wizard preenchido não exige re-scan — a bin salva já prova o
    // material lido (re-ler continua disponível pelo botão acima).
    if (!wiz.scan && !(wiz.deSetup && wiz.bin && wiz.bin.nodeId)) { next.setAttribute("disabled", "1"); }
    host.appendChild(next);
  }

  function detectBox(scan) {
    var box = h("div", "fx-detect");
    var linhas = [];
    linhas.push("Encontrei <span class='num'>" + (scan.n || 0) + "</span> vídeos" +
      (scan.dur_s ? " · <span class='num'>" + fmtDurHuman(scan.dur_s) + "</span>" : ""));
    if (scan.cameras && scan.cameras.length) { linhas.push("Câmeras: " + scan.cameras.join(", ")); }
    if (scan.resolucoes && scan.resolucoes.length) {
      linhas.push("Formatos: " + scan.resolucoes.map(function (r) {
        return "<span class='num'>" + r.label + "</span> (" + r.n + ")"; }).join(" · "));
    }
    if (scan.fps && scan.fps.length) {
      linhas.push("Quadros/s: " + scan.fps.map(function (r) {
        return "<span class='num'>" + fmtFps(r.fps) + "</span> (" + r.n + ")"; }).join(" · "));
    }
    if (scan.nota) { linhas.push("<span style='color:var(--mut)'>" + scan.nota + "</span>"); }
    box.innerHTML = linhas.join("<br>");
    var wrap = h("div", null);
    wrap.appendChild(box);
    if (scan.misto) {
      wrap.appendChild(fxWarn("Material misto detectado — tranquilo: quem manda é a sequência do passo 2, e eu conformo todo mundo nela."));
    }
    return wrap;
  }

  function resumoProxiesDoScan(scan) {
    return scan && scan.proxies && scan.proxies.total != null ? scan.proxies : null;
  }
  function statusProxiesWizard(scan) {
    var resumo = resumoProxiesDoScan(scan);
    if (wiz && wiz.proxyGerando) {
      return { estado: "gerando", texto: "Gerando proxies pelo plugin… o andamento aparece no rodapé." };
    }
    if (wiz && wiz.proxyChecando) {
      return { estado: "conferindo", texto: "Conferindo somente os proxies que faltavam…" };
    }
    if (wiz && wiz.proxyErro) { return { estado: "erro", texto: wiz.proxyErro }; }
    if (!resumo) { return { estado: "desconhecido", texto: "Ainda não li os proxies desta bin." }; }
    var possiveis = Math.max(0, Number(resumo.total || 0) - Number(resumo.naoPode || 0));
    var prontos = Math.max(0, Number(resumo.comProxy || 0));
    var pendentes = Math.max(0, possiveis - prontos);
    var texto = prontos + " de " + possiveis + " prontos";
    if (resumo.naoPode) { texto += " · " + resumo.naoPode + " não usam proxy"; }
    return { estado: pendentes ? "pendente" : "pronto", texto: texto,
      total: possiveis, prontos: prontos, pendentes: pendentes };
  }
  VIBE.statusProxiesWizard = statusProxiesWizard;
  var _operacaoPasso3 = "";
  function iniciarOperacaoPasso3(nome) {
    if (_operacaoPasso3) { return false; }
    _operacaoPasso3 = nome || "ocupado";
    return true;
  }
  function finalizarOperacaoPasso3(nome) {
    if (!nome || _operacaoPasso3 === nome) { _operacaoPasso3 = ""; }
  }

  // Gera proxies pelo PLUGIN na etapa 3 (decisão do editor 31/07: as duas
  // rotas moram aqui — plugin OU Premiere). Mesmo motor da Preparação
  // automática (brain/proxies/gerar.py: receita ffmpeg + prova de via +
  // adoção de proxy existente); o reconhecimento é o mesmo das duas rotas
  // (varrer/anexar), então gerar por fora continua funcionando igual.
  function gerarProxiesPeloPlugin(host) {
    if (!wiz.bin || !wiz.bin.nodeId) { return ui.toast("Leia o material primeiro (passo 1).", "info"); }
    if (!iniciarOperacaoPasso3("proxies-plugin")) { return ui.toast("Espere a tarefa atual terminar.", "info"); }
    wiz.proxyGerando = true; wiz.proxyErro = ""; renderWizard(host);
    function fim() {
      wiz.proxyGerando = false;
      finalizarOperacaoPasso3("proxies-plugin");
      renderWizard(host);
    }
    // só os SEM proxy entram na lista: quem já tem (de qualquer rota) fica em paz
    ponte.proxies.varrer(wiz.bin.nodeId, false).then(function (r) {
      if (wiz.scan) { wiz.scan.proxies = r; }
      var pendentes = [];
      (r.itens || []).forEach(function (x) {
        if (x && x.mediaPath) { pendentes.push(String(x.mediaPath).replace(/\\/g, "/")); }
      });
      if (!pendentes.length) {
        ui.toast("Todos os proxies possíveis já estão prontos.", "ok");
        fim(); return;
      }
      var lista;
      try {
        lista = env.join(env.os.tmpdir(), "vibe_proxies_lista_" + Date.now() + ".txt");
        env.fs.writeFileSync(lista, pendentes.join("\n"), "utf8");
      } catch (eLista) {
        ui.toast("Não consegui preparar a lista de arquivos (" + erroLeigo(eLista) + ")", "erro");
        fim(); return;
      }
      est.acao("gerando proxies pelo plugin… 0/" + pendentes.length);
      ponte.rodarPython(ponte.BRAIN + "/proxies/gerar.py", ["--lista", lista], function (k, n, txt) {
        est.acao("gerando proxies " + k + "/" + n + (txt ? " · " + txt : ""));
      }).then(function (ex) {
        var res = (ex && ex.resumo) || {};
        if (res.erro) { throw new Error(res.erro); }
        // anexa e relê DEPOIS de gerar: proxy é vínculo por projeto, arquivo
        // no disco não conta até o attach (mesma regra da rota Premiere)
        return ponte.proxies.anexarExistentes(wiz.bin.nodeId).then(function (a) {
          return ponte.proxies.varrer(wiz.bin.nodeId, false).then(function (v) {
            if (wiz.scan) { wiz.scan.proxies = v; }
            var feitos = Number(res.ok || 0) + Number(res.ja_existia || 0);
            var falhas = (res.falhas || []).length;
            // metadado cosmético diferente não reprova o proxy, mas é dito
            var difs = (res.avisos || []).length;
            ui.toast("Proxies pelo plugin: " + feitos + " prontos" +
              (a && a.anexados ? " · " + a.anexados + " anexados" : "") +
              (res.contingencia ? " · " + res.contingencia + " ficam pro Media Encoder" : "") +
              (difs ? " · " + difs + " com metadado diferente (servem assim mesmo)" : "") +
              (falhas ? " · " + falhas + " falharam" : "") + ".",
              falhas ? "erro" : "ok");
            est.acao("proxies do plugin concluídos");
            fim();
          });
        });
      })["catch"](function (e) {
        wiz.proxyErro = erroLeigo(e);
        ui.toast("Não consegui gerar os proxies (" + wiz.proxyErro + ")", "erro");
        fim();
      });
    }, function (e) {
      wiz.proxyErro = erroLeigo(e);
      ui.toast(wiz.proxyErro, "erro");
      fim();
    });
  }
  function configuracaoSalvaConfere(setup) {
    var salva = null;
    try { salva = (ponte.lerMemoria() || {}).setup; } catch (e) { salva = null; }
    return !!(salva && salva.concluido && salva.origem && salva.origem.binNodeId &&
      Number(salva.w) === Number(setup.w) && Number(salva.h) === Number(setup.h) &&
      Math.abs(Number(salva.fps) - Number(setup.fps)) < 0.001 &&
      String(salva.seqEdicao || "") === String(setup.seqEdicao || ""));
  }

  // ---- Passo 2: formato da sequência de edição ----
  // A timeline em que o USUÁRIO monta/edita. O material continua na bin; projetos
  // antigos que já têm uma BRUTOS não são alterados nem têm a sequência apagada.
  var NOME_EDICAO = "DECUPA.VIDEO ▸ EDIÇÃO A";        // a principal é sempre a A
  var PREFIXO_EDICAO = NOME_EDICAO.replace(/\sA$/, ""); // marca atual, sem a letra
  // O classificador continua protegendo a EDIÇÃO A criada pelo fluxo e a migração
  // legada. Uma sequência livre só vira alvo por escolha explícita, persistida por ID.
  function ehNomeEdicaoVibe(nome) {
    nome = String(nome || "");
    return nome.indexOf(PREFIXO_EDICAO) === 0;
  }
  function resolverAlvoEscolhido(seqs, salvo) {
    var id = String((salvo && salvo.sequenceId) || ""), i, seq, nome;
    if (!id) { return null; }
    for (i = 0; i < (seqs || []).length; i++) {
      seq = seqs[i] || {};
      if (String(seq.id || seq.sequenceId || "") !== id) { continue; }
      nome = String(seq.nome || seq.name || "");
      return { id: id, nome: nome, ok: true, personalizado: true,
        renomeado: !!(salvo.sequenceName && String(salvo.sequenceName) !== nome) };
    }
    return null;
  }
  function sequenceIdDaCamada(cam) {
    return String((cam && cam.sequenceId) ||
      (cam && cam.realizacao && cam.realizacao.sequenceId) ||
      (cam && cam.clipeMusicaSequenceId) ||
      (cam && cam.musica && cam.musica.sequenceId) || "");
  }
  function camadasDoAlvo(camadas, sequenceId, personalizado) {
    var alvo = String(sequenceId || "");
    return (camadas || []).filter(function (cam) {
      var vinculo = sequenceIdDaCamada(cam);
      if (vinculo) { return !!alvo && (vinculo === alvo || mesmaFamiliaST(vinculo, alvo)); }
      return personalizado !== true;
    });
  }
  function trilhaValeParaAlvo(trilha, sequenceId) {
    if (!trilha || !sequenceId) { return false; }
    var dona = String(trilha.sequenceId || "");
    return dona === String(sequenceId) || mesmaFamiliaST(dona, String(sequenceId));
  }
  // Nome das cópias: DECUPA.VIDEO segue A/B/C; uma timeline livre ganha um sufixo que
  // não muda nem sequestra o nome escolhido pelo editor.
  function nomeEdicaoIrma(nomeA, letra) {
    nomeA = String(nomeA || "");
    if (ehNomeEdicaoVibe(nomeA)) { return PREFIXO_EDICAO + " " + letra; }
    // ST (26/08): a base NUNCA carrega «[IDEIA X]» — «Sequência 01 [IDEIA C]
    // [IDEIA B] [IDEIA D]» era o nome encadeando a cada ideia (fato medido).
    nomeA = nomeBaseST(nomeA);
    return nomeA + " [IDEIA " + letra + "]";
  }
  function nomeBaseST(nome) {
    nome = String(nome || "");
    if (VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.nomeBase) { return VIBE.sequenciaTrabalho.nomeBase(nome); }
    return nome.replace(/(\s*\[IDEIA\s+[A-Z]+\])+\s*$/i, "").replace(/\s+$/, "");
  }
  // ST (26/08): origem e suas sequências de trabalho são UMA família — a grade
  // plantada na ST aparece quando o editor está na origem (e vice-versa). Sem o
  // módulo (teste isolado), família = só a própria sequência.
  function mesmaFamiliaST(a, b) {
    try {
      return !!(VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.mesmaFamilia &&
        VIBE.sequenciaTrabalho.mesmaFamilia(a, b));
    } catch (e) { return false; }
  }

  // cria (se faltar) a timeline de edição no formato dado; devolve o nome real dela.
  // Reusada pelo setup (E1) e pelo Montar (E2/retrofit). MEMOIZADA: chamadas
  // concorrentes (renderMontar + guard + montarAssistindo) compartilham UMA criação —
  // sem isso o check-then-create (2 round-trips) poderia criar duas "DECUPA.VIDEO ▸ EDIÇÃO".
  var _edicaoInflight = null;
  function garantirEdicao(w, h, fps) {
    if (_edicaoInflight) { return _edicaoInflight; }
    var p = ponte.listarSeqs().then(function (info) {
      var achou = (info.seqs || []).filter(function (s) { return s.nome === NOME_EDICAO; });
      if (achou.length) { return NOME_EDICAO; }
      return ponte.criarSequencia(NOME_EDICAO, w, h, fps).then(function (r) {
        var nome = (r && r.nome) || NOME_EDICAO;
        // R1 (mapa 2026-07-17 §3.4): criou → re-confere com insistência; a
        // listagem às vezes demora a refletir a criação e o painel desistia
        // com a sequência JÁ criada (o retry passava pelo atalho de cima).
        return VIBE.portao.insistir(function () {}, function () {
          return ponte.listarSeqs().then(function (depois) {
            var existe = (depois.seqs || []).some(function (s) { return s.nome === nome; });
            return existe ? { ok: true } : { ok: false };
          }, function (eLs) { return { ok: false, erro: String(eLs && eLs.message || eLs) }; });
        }).then(function (rc) {
          if (!rc.ok) { throw new Error("não consegui confirmar a timeline de edição"); }
          return nome;
        });
      });
    });
    _edicaoInflight = p.then(function (v) { _edicaoInflight = null; return v; },
                            function (e) { _edicaoInflight = null; throw e; });
    return _edicaoInflight;
  }
  // R1: o helper antigo "ativa e EXIGE confirmação imediata" morreu — quem
  // ativa agora re-confere com espera via VIBE.portao.insistir
  // (conferirEdicaoAtiva), sem desistir com o conserto já feito.

  function wizPasso2(host) {
    var segO = fxSeg([{ t: "▭ Horizontal", v: "horizontal" }, { t: "▯ Vertical (reels)", v: "vertical" }],
      wiz.orient === "vertical" ? 1 : 0, function (v) { wiz.orient = v; wiz.resolTocada = true; });
    host.appendChild(fxField("<b>Orientação</b>", segO.el));

    var domR = (wiz.scan && wiz.scan.fps_dominante != null) ? sugestaoLeiga(wiz) : "";
    var segR = fxSeg([{ t: "1080p", v: "1080p" }, { t: "4K", v: "4K" }, { t: "Custom…", v: "custom" }],
      wiz.resol === "4K" ? 1 : (wiz.resol === "custom" ? 2 : 0), function (v) { wiz.resol = v; wiz.resolTocada = true; renderWizard(host); });
    host.appendChild(fxField("<b>Resolução</b>", segR.el, domR));

    if (wiz.resol === "custom") {
      var wi = fxInput(wiz.customW, "num"), hi = fxInput(wiz.customH, "num");
      wi.addEventListener("change", function () { wiz.customW = parseInt(wi.value, 10) || 1920; wiz.resolTocada = true; });
      hi.addEventListener("change", function () { wiz.customH = parseInt(hi.value, 10) || 1080; wiz.resolTocada = true; });
      var row = h("div", "fx-row");
      row.appendChild(fxField("largura", wi));
      row.appendChild(fxField("altura", hi));
      host.appendChild(row);
    }

    var dom = (wiz.scan && wiz.scan.fps_dominante) ? wiz.scan.fps_dominante : 29.97;
    var segF = fxSeg([{ t: fmtFps(dom) + " (do material)", v: "material" }, { t: "Outro…", v: "outro" }],
      wiz.fpsMode === "outro" ? 1 : 0, function (v) { wiz.fpsMode = v; renderWizard(host); });
    host.appendChild(fxField("<b>Quadros por segundo</b>", segF.el, "sugerido = o mais comum nos seus brutos"));
    if (wiz.fpsMode === "outro") {
      var fi = fxInput(wiz.fpsCustom, "num");
      fi.addEventListener("change", function () { wiz.fpsCustom = fi.value; });
      host.appendChild(fxField("fps", fi));
    }

    host.appendChild(h("div", "fx-leigo", "Este formato será usado na sequência de edição. O material continua na bin escolhida."));

    var usar = ui.botao("Usar este formato", {
      familia: "lar", cta: true, icone: "montar",
      onClick: function () {
        var d = dimsDoWizard(wiz), fps = fpsDoWizard(wiz);
        wiz.seqCriada = { nome: "", w: d.w, h: d.h, fps: fps };
        ui.toast("Formato escolhido. O material continua na bin.", "ok");
        wiz.passo = 3;
        renderWizard(host);
      }
    });
    var back = ui.botao("‹ voltar pro material", { classe: "sec", onClick: function () { wiz.passo = 1; renderWizard(host); } });
    var row2 = h("div", "fx-actions"); row2.appendChild(back); row2.appendChild(usar);
    host.appendChild(row2);
  }

  // ---- Passo 3: conteúdo ----
  function nomeArquivoWiz(p) {
    return String(p || "").replace(/\\/g, "/").split("/").pop() || "música escolhida";
  }
  function statusMusicaWiz(musica) {
    if (!musica) { return ""; }
    if (musica.estado === "aplicada") { return "aplicada"; }
    if (musica.tipo === "timeline") { return "clipe encontrado na timeline"; }
    return "arquivo escolhido (ainda fora do projeto)";
  }
  // R2 (adendo 17/jul) — verdade ÚNICA: "tem música?"/"tem gente falando?"
  // moram no BRIEFING. Este helper só DERIVA a leitura; o setup grava a
  // derivação na hora de concluir e wiz.temFala/temMusica viram espelho de
  // exibição (nunca a verdade gravada). Semântica: falasMarcadas com
  // "projeto_sem_falas" = SEM fala; música precisa de path/caminho.
  function conteudoDoBriefing() {
    var fala = null, musica = null;
    try { fala = briefing && briefing.ler ? briefing.ler("falasMarcadas") : null; } catch (eBf) { fala = null; }
    try { musica = briefing && briefing.ler ? briefing.ler("musica") : null; } catch (eBm) { musica = null; }
    var semFalas = !!(fala && fala.semFalas === true);
    return {
      semFalas: semFalas,
      respondeuFala: !!fala,
      temFala: !!fala && !semFalas,
      musica: musica,
      temMusica: !!(musica && (musica.path || musica.caminho))
    };
  }
  // item 13: linha "já veio do briefing ✓" com opção de trocar — mesmo visual
  // da reutilização em renderAddGrade (.bf-ajuste/.bf-valor/.bf-origem)
  function linhaReaproveitada(labelHtml, valorTxt, notaLeiga, aoTrocar) {
    var wrap = h("div", null);
    var lbl = h("div", "fx-fld-lbl"); lbl.innerHTML = labelHtml;
    wrap.appendChild(lbl);
    var ajuste = h("div", "bf-ajuste");
    var vw = h("span", "bf-ajuste-valor");
    vw.appendChild(h("span", "bf-valor", valorTxt));
    vw.appendChild(h("span", "bf-origem", "já veio do briefing ✓"));
    var trocar = h("button", "btn-mini", "trocar"); trocar.type = "button";
    trocar.addEventListener("click", aoTrocar);
    vw.appendChild(trocar);
    ajuste.appendChild(vw);
    wrap.appendChild(ajuste);
    if (notaLeiga) { wrap.appendChild(h("div", "fx-leigo", notaLeiga)); }
    return wrap;
  }

  function wizPasso3(host) {
    // R2 (adendo 17/jul): quem responde "tem fala?/tem música?" é o BRIEFING.
    // Com resposta lá: linha "já veio do briefing ✓" e o trocar reabre a
    // PERGUNTA do briefing inline (padrão do perguntaEvento no Diretor).
    // Sem resposta: a pergunta do briefing aparece direto. As opções próprias
    // do wizard morreram — não existe segunda verdade sobre esses botões.
    var bf = conteudoDoBriefing();
    wiz.temFala = bf.temFala; wiz.temMusica = bf.temMusica;   // espelho de exibição

    if (bf.respondeuFala && !wiz.falaTrocar) {
      host.appendChild(linhaReaproveitada("<b>Tem gente falando? (depoimento, entrevista)</b>",
        bf.semFalas ? "não · projeto sem falas" : "sim · falas já marcadas no Preparar",
        bf.semFalas ? "a decupagem de fala fica desnecessária" : "liga a decupagem de fala com transcrição",
        function () { wiz.falaTrocar = true; renderWizard(host); }));
    } else if (VIBE.briefingUI && VIBE.briefingUI.perguntaFalas) {
      var qFala = h("div", "bf-reaparece");
      qFala.appendChild(VIBE.briefingUI.perguntaFalas(function () {
        wiz.falaTrocar = false; renderWizard(host);
      }, false));
      host.appendChild(qFala);
    }

    if (bf.temMusica && !wiz.musicaTrocar) {
      host.appendChild(linhaReaproveitada("<b>Já tem música escolhida?</b>",
        statusMusicaWiz(bf.musica) + " · " + nomeArquivoWiz(bf.musica.path || bf.musica.caminho),
        "com música, a grade de batida já nasce pronta na etapa Montar", function () {
          wiz.musicaTrocar = true; renderWizard(host);
        }));
    } else if (VIBE.briefingUI && VIBE.briefingUI.perguntaMusica) {
      var qMus = h("div", "bf-reaparece");
      qMus.appendChild(VIBE.briefingUI.perguntaMusica(function () {
        wiz.musicaTrocar = false; renderWizard(host);
      }, false));
      host.appendChild(qMus);
    }

    var segProx = fxSeg([{ t: "Usar (recomendado)", v: true }, { t: "Pular", v: false }], wiz.proxies ? 0 : 1,
      function (v) { wiz.proxies = v; renderWizard(host); }, "blu");
    host.appendChild(fxField("<b>Proxies?</b>", segProx.el,
      "análise mais rápida — o resultado sempre linka o original"));

    if (wiz.proxies) {
      var cardProx = h("div", "fx-estim " + ui.famClass("blu"));
      // 31/07: as DUAS rotas moram aqui \u2014 pelo plugin (mesmo motor ffmpeg da
      // Prepara\u00e7\u00e3o autom\u00e1tica) ou pelo Premiere; o reconhecimento \u00e9 um s\u00f3.
      cardProx.innerHTML = "<b>Proxies: pelo plugin ou pelo Premiere</b><br>" +
        "Pelo plugin: eu gero com o ffmpeg e anexo sozinho. " +
        "Pelo Premiere: na bin, selecione os clipes \u2192 bot\u00e3o direito \u2192 Proxy \u2192 Criar proxies \u2014 eu reconhe\u00e7o quando ficarem prontos.";
      var statusProx = statusProxiesWizard(wiz.scan);
      var classeStatus = statusProx.estado === "pronto" ? " pronto" :
        (statusProx.estado === "erro" ? " erro" : " pendente");
      var statusProxEl = h("div", "fx-proxy-status" + classeStatus, statusProx.texto);
      cardProx.appendChild(statusProxEl);
      host.appendChild(cardProx);
      if (statusProx.estado !== "pronto" && statusProx.estado !== "gerando") {
        var acoesProx = h("div", "fx-actions");
        var gerarProx = ui.botao("Gerar proxies pelo plugin", { familia: "blu", cta: true,
          onClick: function () { gerarProxiesPeloPlugin(host); } });
        gerarProx.disabled = !!wiz.proxyChecando;
        acoesProx.appendChild(gerarProx);
        var conferirProx = ui.botao("Conferir proxies na bin", { classe: "sec", onClick: function () {
          if (!wiz.bin || !wiz.bin.nodeId) { return ui.toast("Leia o material primeiro (passo 1).", "info"); }
          if (!iniciarOperacaoPasso3("proxies")) { return ui.toast("Espere a tarefa atual terminar.", "info"); }
          wiz.proxyChecando = true; wiz.proxyErro = ""; renderWizard(host);
          ponte.proxies.varrer(wiz.bin.nodeId, false).then(function (r) {
            if (wiz.scan) { wiz.scan.proxies = r; }
            ui.toast((r.comProxy || 0) + " de " + Math.max(0, (r.total || 0) - (r.naoPode || 0)) + " prontos.", "info");
          }, function (e) {
            wiz.proxyErro = erroLeigo(e); ui.toast(wiz.proxyErro, "erro");
          }).then(function () {
            wiz.proxyChecando = false; finalizarOperacaoPasso3("proxies"); renderWizard(host);
          });
        } });
        conferirProx.disabled = !!wiz.proxyChecando;
        if (wiz.proxyChecando) { conferirProx.textContent = "Conferindo proxies\u2026"; }
        acoesProx.appendChild(conferirProx);
        host.appendChild(acoesProx);
      }
      host.appendChild(h("div", "fx-note", "Pelo Premiere voc\u00ea escolhe o preset; pelas duas rotas o resultado continua linkando os originais."));
    }

    if (wiz.erroPasso3) { host.appendChild(fxWarn(wiz.erroPasso3)); }

    var back = ui.botao("‹ voltar pro formato", { classe: "sec", onClick: function () { wiz.passo = 2; renderWizard(host); } });
    var done = ui.botao("Pronto — continuar no Preparar", {
      familia: "lar", cta: true, icone: "decupar",
      onClick: async function () {
        if (!iniciarOperacaoPasso3("finalizar")) {
          ui.toast("Espere a conferência atual terminar.", "info"); return;
        }
        var avancou = false;
        wiz.erroPasso3 = "";
        done.disabled = true; done.textContent = "Preparando a edição…";
        try {
          if (!wiz.bin || !wiz.bin.nodeId) { throw new Error("Leia o material e escolha a bin dos brutos."); }
          var projetoTrabalho = await capturarIdentidadeProjeto();
          var d = wiz.seqCriada || dimsDoWizard(wiz);
          var fps = wiz.seqCriada ? wiz.seqCriada.fps : fpsDoWizard(wiz);
          if (!(d && d.w > 0 && d.h > 0 && fps > 0)) { throw new Error("O formato da edição ficou incompleto."); }
          if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
            throw new Error("O projeto mudou antes de preparar a timeline de edição.");
          }
          var seqEdicao = await garantirEdicao(d.w, d.h, fps);
          // R1 (mapa §3.5): pede a ativação e re-confere com espera curta —
          // antes o erro genérico mandava "tente de novo" com a edição já
          // criada/ativada, e só o 2º clique concluía.
          var rAtivaEd = await VIBE.portao.insistir(function () {
            return ponte.ativarSeq(seqEdicao).then(function () {}, function () {});
          }, function () {
            return ponte.listarSeqs().then(function (iEd) {
              return (iEd && iEd.ativa === seqEdicao) ? { ok: true } : { ok: false };
            }, function (eEd) { return { ok: false, erro: String(eEd && eEd.message || eEd) }; });
          });
          if (!rAtivaEd.ok) { throw new Error("timeline de edição não ficou ativa"); }
          if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
            throw new Error("O projeto mudou antes de salvar a configuração.");
          }
          // R2: tem_fala/tem_musica DERIVAM do briefing na hora de concluir —
          // o setup guarda a derivação, nunca uma resposta própria do wizard.
          var bfConcluir = conteudoDoBriefing();
          var setup = {
            concluido: true, seqNome: "",
            seqEdicao: seqEdicao,
            orientacao: wiz.orient, w: d.w, h: d.h, fps: fps,
            tem_fala: bfConcluir.temFala, tem_musica: bfConcluir.temMusica, proxies: wiz.proxies,
            material_n: wiz.scan ? wiz.scan.n : null, material_dur: wiz.scan ? wiz.scan.dur_s : null,
            origem: { tipo: "bin", binNodeId: wiz.bin.nodeId,
              binNome: wiz.bin.nome, binCaminho: wiz.bin.caminho || wiz.bin.nome }
          };
          await concluirComecar(setup);
          est.acao("projeto configurado · edição " + d.w + "×" + d.h);
          ui.toast("Projeto configurado. Continue no Preparar.", "ok");
          avancou = true;
          irEstacao("decupar");
        } catch (eTudo) {
          var motivoTudo = erroLeigo(eTudo);
          wiz.erroPasso3 = /configuração|salvar|gravada/i.test(motivoTudo)
            ? "Não consegui salvar a configuração. Nada foi iniciado. Salve o projeto e tente de novo."
            : motivoTudo + " Nada foi iniciado; tente de novo.";
          ui.toast(wiz.erroPasso3, "erro");
        } finally {
          finalizarOperacaoPasso3("finalizar");
          if (!avancou) { renderWizard(host); }
        }
      }
    });
    done.disabled = !!_operacaoPasso3;
    var row = h("div", "fx-actions"); row.appendChild(back); row.appendChild(done);
    host.appendChild(row);
  }

  // R2 — a TRANSAÇÃO única do fim do Começar (mapa §3.6/§6.1): memória →
  // conferência com insistência (a releitura pode tropeçar em lock de disco) →
  // estado → cache do ✓, NESTA ordem. Qualquer falha desfaz o "concluído" na
  // memória (best-effort) e lança — as três verdades nunca divergem.
  async function concluirComecar(setup) {
    ponte.salvarMemoria({ setup: setup });
    var rConf = await VIBE.portao.insistir(function () {}, function () {
      return Promise.resolve().then(function () {
        return configuracaoSalvaConfere(setup) ? { ok: true } : { ok: false };
      });
    });
    if (!rConf.ok) {
      try { ponte.salvarMemoria({ setup: { concluido: false } }); } catch (eDesfaz) {}
      throw new Error("A configuração não ficou gravada no projeto.");
    }
    est.patch({ setup: setup });
    marcarFeito("comecar", true, false);
  }

  function erroLeigo(e) {
    if (e === CANCELADO) { return "Cancelado."; }
    var m = msgErro(e);
    // nada de jargão interno: mata prefixo ERRO, nomes de script/modelo/W3-W5
    m = m.replace(/^ERR(O|OR):?\s*/i, "")
         .replace(/resposta sem JSON:\s*/i, "")
         .replace(/\(?[a-z_]+\.py[^)]*\)?/gi, "")
         .replace(/W[3-5]/g, "").trim();
    return m || "Não consegui concluir. Tente de novo.";
  }

  // ================================================================
  //  ESTAÇÃO 1 — DECUPAR (movimento + fala; 1 botão por tipo)
  // ================================================================
  var _abrirFalasDoBriefing = false, _somenteMarcarFalas = false;
  // Porta única (2026-08-16): a largada (origem "projeto", já com bin
  // configurada) pode disparar movimento/fala direto, sem passar pela tela
  // intermediária do renderDecupar. Fica UM disparo pendente por vez.
  var _autoDecuparOrigemProjeto = null;
  VIBE.estacoes.decupar = function (container, estObj) {
    pararVigiaMusica();
    injetarCss(); atualizarStatusReal();
    var setupDecupar = setupAtual();
    if (!(setupDecupar.concluido && setupDecupar.origem && setupDecupar.origem.binNodeId &&
          Number(setupDecupar.w) > 0 && Number(setupDecupar.h) > 0 && Number(setupDecupar.fps) > 0)) {
      // R2: entrar SEMPRE pode — o que falta vira AVISO com botão de resolver
      // (antes: toast + volta forçada pro Começar ZERADO, o beco do mapa §6.7).
      // As ações lá dentro seguem exigindo o que falta (guardas próprias).
      var avisoSetup = h("div", "fx-warn");
      avisoSetup.appendChild(h("div", null, "Termine a etapa Material antes de decupar."));
      avisoSetup.appendChild(ui.botao("Resolver no Preparar", { familia: "lar", cta: true,
        onClick: function () { irEstacao("comecar"); } }));
      container.appendChild(avisoSetup);
    }
    var host = h("div", "fx-host"); container.appendChild(host);
    if (_autoDecuparOrigemProjeto) {
      var tipoAuto = _autoDecuparOrigemProjeto; _autoDecuparOrigemProjeto = null;
      decuparFluxo(host, tipoAuto);
    }
    else if (_abrirFalasDoBriefing) {
      _abrirFalasDoBriefing = false; _somenteMarcarFalas = true; decuparFluxo(host, "movimento");
    }
    else { renderDecupar(host); }
  };
  VIBE.fluxoBriefing = { marcarFalas: function () {
    if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); }
    else { _abrirFalasDoBriefing = true; irEstacao("decupar"); }
  } };
  // Porta pra fora do IIFE: a largada (largada-ui.js, carregada ANTES deste
  // arquivo — index4.html — não pode chamar decuparFluxo/setupAtual
  // diretamente, então expõe só o necessário, no mesmo padrão de
  // VIBE.fluxoBriefing/VIBE.fluxoFala/VIBE.fluxoMapa.
  VIBE.fluxoDecupagem = {
    temOrigemBin: function () {
      var s = setupAtual();
      return !!(s && s.origem && s.origem.binNodeId);
    },
    dispararOrigemProjeto: function (tipo) {
      _autoDecuparOrigemProjeto = tipo === "fala" ? "fala" : "movimento";
      irEstacao("decupar");
    }
  };

  function renderDecupar(host) {
    _somenteMarcarFalas = false;
    host.innerHTML = "";
    // Achado R5: sem esta saída, uma vez que nav.estacao vira "decupar" (o
    // caso normal após qualquer decupagem concluída) o usuário nunca mais
    // alcança "Começar por uma pasta"/"Nova preparação" pela aba Preparar —
    // nem reload do painel restaura nav.estacao, que é persistido. "Resolver
    // no Preparar" (mesmo mecanismo, irEstacao("comecar")) só existe hoje no
    // ramo de setup INCOMPLETO, logo acima em VIBE.estacoes.decupar.
    host.appendChild(ui.botao("‹ Preparar outro material (nova pasta ou cartão)", {
      classe: "sec btn-mini", onClick: function () { irEstacao("comecar"); }
    }));
    host.appendChild(h("p", "fx-note", "Escolha movimento ou fala — mostro a estimativa antes de rodar."));
    var b = null;
    try { b = briefing && briefing.ler(); } catch (eB) { b = null; }
    var ramos = estadoRamosDecupar();
    var estadoRamos = h("div", "fx-estim");
    estadoRamos.appendChild(h("b", null, "Estado da decupagem"));
    function linhaEstado(nome, info, fallback) {
      var estado = info ? info.estado : fallback;
      estadoRamos.appendChild(h("div", "fx-leigo", nome + ": " + estado +
        (info && info.causa ? " — " + info.causa : "")));
      if (info && info.detalhe) {
        estadoRamos.appendChild(h("div", "fx-leigo", info.detalhe));
      }
    }
    linhaEstado("Movimento", ramos.movimentoEstado,
      ramos.movimentoPronto ? "concluído" : "pendente");
    linhaEstado("Fala", ramos.falaEstado, ramos.semFalas ? "projeto sem falas" :
      (ramos.falaPronta ? "concluído" : "pendente"));
    if (ramos.movimentoEstado && ramos.movimentoEstado.acao &&
        ramos.movimentoEstado.estado !== "concluído") {
      estadoRamos.appendChild(ui.botao(ramos.movimentoEstado.acao, {
        familia: "lar", cta: true,
        onClick: function () { decuparFluxo(host, "movimento"); }
      }));
    }
    host.appendChild(estadoRamos);
    var filaMov = null;
    try {
      var listaFila = fila && fila.listar ? fila.listar() : [];
      for (var iFila = 0; iFila < listaFila.length; iFila++) {
        if (listaFila[iFila].tipo === "movimento" &&
            (listaFila[iFila].estado === "rodando" || listaFila[iFila].estado === "na_fila") &&
            (listaFila[iFila].itens || []).length) { filaMov = listaFila[iFila]; break; }
      }
    } catch (eFila) {}
    if (filaMov && VIBE.filaUI && VIBE.filaUI.abrir) {
      host.appendChild(ui.botao("Ver progresso na fila", { classe: "sec", icone: "play",
        onClick: function () { VIBE.filaUI.abrir(); } }));
    }
    var recomendaFala = !!(b && (b.tipoEvento === "institucional" ||
      (b.falasMarcadas && b.falasMarcadas.referencia === "falas_marcadas")));

    var mov = h("button", "fx-big " + ui.famClass("lar") + (recomendaFala ? " sec" : " cta"));
    mov.innerHTML = "<span class='fx-big-ic'>" + icons.svg("decupar", 22) + "</span>" +
      "<span><b>" + (recomendaFala ? "Decupar movimento depois" : "Começar por Decupar movimento") +
      "</b><small>B-roll: separa os melhores trechos em ouro / variações / dúvida</small></span>";
    mov.addEventListener("click", function () { decuparFluxo(host, "movimento"); });

    var fala = h("button", "fx-big " + ui.famClass("tea") + (recomendaFala ? " cta" : " sec"));
    fala.innerHTML = "<span class='fx-big-ic'>" + icons.svg("fala", 22) + "</span>" +
      "<span><b>" + (ramos.semFalas ? "Projeto sem falas" : "Abrir Montar ▸ Fala") +
      "</b><small>transcrição completa por arquivo, busca, prévia e escolha manual</small></span>";
    if (ramos.semFalas) { fala.setAttribute("disabled", "1"); }
    else { fala.addEventListener("click", function () {
      if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); }
    }); }

    host.appendChild(mov); host.appendChild(fala);
    // resultado da última CORRENTE (verdade acumulada + ⟳ só dos que falharam)
    var ultC = correnteCfg().ultimo;
    if (ultC && ultC.texto) {
      var cardC = h("div", "fx-estim " + ui.famClass("lar"));
      cardC.innerHTML = "<b>Decupagem automática:</b> " + ultC.texto;
      var rowC = h("div", "fx-actions");
      if ((ultC.falhas || []).length) {
        rowC.appendChild(ui.botao("⟳ tentar de novo os " + ultC.falhas.length + " que falharam", {
          familia: "lar", icone: "play",
          onClick: function () { correnteRetry(ultC.falhas); renderDecupar(host); }
        }));
      }
      rowC.appendChild(ui.botao("ok, entendi", { classe: "sec",
        onClick: function () { salvarCorrente({ ultimo: null }); renderDecupar(host); } }));
      cardC.appendChild(rowC);
      host.appendChild(cardC);
    }
    if (_falaManifest()) {
      host.appendChild(ui.botao("Ver transcrição completa em Montar ▸ Fala", { familia: "tea", classe: "sec",
        onClick: function () { if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); } }
      }));
    }
    oferecerResultadoPendente(host);
    if (feitasDerivadas().decupar) { anexarProximaAcao(host, "decupar"); }
    checarRetomadaCorrente();   // guarda-corpo: intenção pendente ao reabrir
    ui.balaoPrimeiraVisita("fluxo.decupar.v2",
      "Preparar: escolha movimento (B-roll) ou fala. Eu estimo, rodo e ABRO a sequência decupada pra você no final.", host);
  }

  async function decuparFluxo(host, tipo) {
    if (tipo === "fala" && VIBE.nav && VIBE.nav.irMontarFala) {
      VIBE.nav.irMontarFala(); return;
    }
    var fam = tipo === "fala" ? "tea" : "lar";
    var nome = tipo === "fala" ? "Decupar fala" : "Decupar movimento";

    // guarda de IDENTIDADE do projeto (save-as/rename/troca/não salvo) antes de tudo
    if (!(await guardaProjeto({ exigeSalvo: true }))) { renderDecupar(host); return; }

    // guarda de ORIGEM: a decupagem lê SEMPRE a bin dos brutos gravada no setup.
    // Sem origem (projeto antigo / setup incompleto) -> picker inline, grava e segue.
    // (Decupar uma timeline SUA vive no Modo Livre › Decupar seleção.)
    var setup = setupAtual();
    if (!setup.origem || !setup.origem.binNodeId) {
      host.innerHTML = "";
      host.appendChild(fxSecHead(tipo === "fala" ? "fala" : "decupar", nome, fam));
      host.appendChild(h("p", "fx-note",
        "De qual bin vêm os seus brutos? (eu gravo — a decupagem passa a ler sempre dela, sem depender de seleção)"));
      host.appendChild(binPicker(host, function (b) {
        var origem = { tipo: "bin", binNodeId: b.nodeId, binNome: b.nome, binCaminho: b.caminho || b.nome };
        var novoSetup = mesclarSetupOrigem(origem);
        try {
          ponte.salvarMemoria({ setup: novoSetup });
          est.patch({ setup: novoSetup });
          ui.toast("Origem gravada: bin «" + b.nome + "»", "ok");
        } catch (eSalvar) {
          ui.toast("não consegui gravar a origem — confira se o projeto está salvo.", "erro");
          return;
        }
        decuparFluxoSegue(host, tipo);
      }));
      host.appendChild(ui.botao("‹ voltar", { classe: "sec",
        onClick: function () { renderDecupar(host); } }));
      return;
    }
    decuparFluxoSegue(host, tipo);
  }
  // funde a origem no setup atual sem perder os outros campos
  function mesclarSetupOrigem(origem) {
    var s = est.dados().setup || {};
    var novo = {};
    for (var k in s) { if (s.hasOwnProperty(k)) { novo[k] = s[k]; } }
    novo.origem = origem;
    return novo;
  }
  // re-resolve a bin da origem quando o nodeId ficou velho (Premiere reabriu):
  // match ÚNICO por caminho ou nome -> atualiza o setup em silêncio; senão null.
  async function reResolverBin(origem) {
    var info = null;
    try { info = await ponte.listarBins(); } catch (e) { return null; }
    var bins = (info && info.bins) || [];
    var hits = bins.filter(function (b) { return b.caminho === origem.binCaminho; });
    if (hits.length !== 1) {
      hits = bins.filter(function (b) { return b.nome === origem.binNome && b.nVideos > 0; });
    }
    if (hits.length !== 1) { return null; }
    var novo = { tipo: "bin", binNodeId: hits[0].nodeId, binNome: hits[0].nome, binCaminho: hits[0].caminho };
    var novoSetup = mesclarSetupOrigem(novo);
    try { ponte.salvarMemoria({ setup: novoSetup }); }
    catch (eSalvar) {
      ui.toast("achei a bin de novo, mas não consegui gravar — confira se o projeto está salvo.", "erro");
      return null;
    }
    est.patch({ setup: novoSetup });
    return novo;
  }

  async function decuparFluxoSegue(host, tipo) {
    var fam = tipo === "fala" ? "tea" : "lar";
    var nome = tipo === "fala" ? "Decupar fala" : "Decupar movimento";
    host.innerHTML = "";
    host.appendChild(fxSecHead(tipo === "fala" ? "fala" : "decupar", nome, fam));
    var setupDec = est.dados().setup || {};
    var origem = setupDec.origem || {};
    var origemUsada = origem;   // origem efetiva do manifest (pode virar 'nova' no re-resolve)
    var status = h("p", "fx-note", "Lendo a bin dos brutos («" + (origem.binNome || "?") + "»)…");
    host.appendChild(status);

    var fmt = { w: setupDec.w, h: setupDec.h, fps: setupDec.fps };
    var manifest;
    var opcoesColeta = { incluirAudio: tipo === "fala" };
    try { manifest = await ponte.coletarManifestBin(origem.binNodeId, fmt, opcoesColeta); }
    catch (e) {
      if (String(e && e.message) === "BIN_SUMIU") {
        // nodeId velho (Premiere reabriu) -> re-resolve por caminho/nome; ambíguo -> re-picker
        var nova = await reResolverBin(origem);
        if (nova) {
          origemUsada = nova;
          try { manifest = await ponte.coletarManifestBin(nova.binNodeId, fmt, opcoesColeta); } catch (e2) { manifest = null; }
        }
        if (!manifest) {
          status.textContent = "Não achei mais a bin «" + (origem.binNome || "?") + "». Escolha de novo:";
          host.appendChild(binPicker(host, function (b) {
            var o2 = { tipo: "bin", binNodeId: b.nodeId, binNome: b.nome, binCaminho: b.caminho || b.nome };
            var ns = mesclarSetupOrigem(o2);
            try { ponte.salvarMemoria({ setup: ns }); }
            catch (eSalvar) { ui.toast("não consegui gravar a origem — confira se o projeto está salvo.", "erro"); return; }
            est.patch({ setup: ns });
            decuparFluxoSegue(host, tipo);
          }));
          host.appendChild(ui.botao("‹ voltar", { classe: "sec", onClick: function () { renderDecupar(host); } }));
          return;
        }
      } else {
        status.textContent = erroLeigo(e);
        host.appendChild(ui.botao("‹ voltar", { classe: "sec", onClick: function () { renderDecupar(host); } }));
        return;
      }
    }

    if (bloquearOriginaisDuvidosos(host, tipo, manifest)) { return; }
    // rede de segurança de proxies: se faltam proxies, pergunta na hora (esperar /
    // rodar assim mesmo / criar) antes de seguir. Se tudo tem proxy, segue direto.
    if (_somenteMarcarFalas) {
      _somenteMarcarFalas = false;
      if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); }
      return;
    }
    if (tipo === "fala") {
      redeProxies(host, tipo, manifest, origemUsada, fmt, function (mf) {
        decuparEscolhaFala(host, mf);
      });
      return;
    }
    // Movimento respeita a lista unica de Montar > Fala sem redesenha-la aqui.
    var separadosFala = dividirPorFala(manifest);
    var somenteMovimento = separadosFala.mov;
    if (!(somenteMovimento.clipes || []).length) {
      host.innerHTML = "";
      host.appendChild(fxSecHead("decupar", "Decupar movimento", "lar"));
      host.appendChild(h("div", "fx-warn", "Todos os arquivos estão marcados como fala. Marque os arquivos em Montar ▸ Fala e tente de novo."));
      host.appendChild(ui.botao("Abrir Montar ▸ Fala", { familia: "tea", cta: true,
        onClick: function () { if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); } }
      }));
      return;
    }
    redeProxies(host, tipo, somenteMovimento, origemUsada, fmt, function (mf3) {
      decuparEstimativa(host, tipo, mf3);
    }, { nFala: separadosFala.nFala || 0 });
  }
  function originaisDuvidosos(manifest) {
    return ((manifest && manifest.clipes) || []).filter(function (c) {
      return c && (c.original_seguro === false || c.aviso_original || !c.original);
    });
  }
  function bloquearOriginaisDuvidosos(host, tipo, manifest) {
    var duvidosos = originaisDuvidosos(manifest);
    if (!duvidosos.length) { return false; }
    host.innerHTML = "";
    host.appendChild(fxSecHead(tipo === "fala" ? "fala" : "decupar", "Original não confirmado", tipo === "fala" ? "tea" : "lar"));
    var card = h("div", "fx-warn");
    card.appendChild(h("b", null, "Não vou decupar estes arquivos ainda."));
    card.appendChild(h("div", null, "Com 'usar proxies' ligado, o Premiere escondeu o original e eu não consegui prová-lo. Desligue 'usar proxies' no Premiere e rode de novo."));
    var lista = duvidosos.slice(0, 6).map(function (c) { return c.nome || "arquivo sem nome"; }).join(", ");
    card.appendChild(h("div", "fx-note", lista + (duvidosos.length > 6 ? " (e mais " + (duvidosos.length - 6) + ")" : "")));
    host.appendChild(card);
    host.appendChild(ui.botao("Conferir de novo", { familia: tipo === "fala" ? "tea" : "lar", cta: true, icone: "check",
      onClick: function () { decuparFluxo(host, tipo); } }));
    return true;
  }

  // quantos clipes do manifest ainda não têm proxy anexado
  function semProxyCount(manifest) {
    var n = 0, c = (manifest && manifest.clipes) || [];
    for (var i = 0; i < c.length; i++) {
      if (!c[i].proxy && c[i].podeProxy !== false && c[i].pode_proxy !== false && c[i].naoPodeProxy !== true) { n++; }
    }
    return n;
  }
  function separarComProxy(manifest) {
    var m = {}, semProxy = [];
    for (var k in manifest) { if (manifest.hasOwnProperty(k)) { m[k] = manifest[k]; } }
    m.clipes = ((manifest && manifest.clipes) || []).filter(function (c) {
      if (c.proxy) { return true; }
      semProxy.push(c.nome); return false;
    });
    return { manifest: m, semProxy: semProxy };
  }
  // decide o que fazer quando faltam proxies (usuário escolheu "perguntar na hora").
  // extra.nFala (movimento): quantos arquivos 🎤 a corrente vai transcrever.
  function redeProxies(host, tipo, manifest, origem, fmt, seguir, extra) {
    // O manifest acabou de consultar hasProxy/getProxyPath de cada clipe. Repetir
    // proxVarrer aqui duplicava a passagem inteira antes mesmo de pintar a tela.
    return _redeProxies(host, tipo, manifest, origem, fmt, seguir, extra, null);
  }
  function _redeProxies(host, tipo, manifest, origem, fmt, seguir, extra, estadoInicial) {
    extra = extra || {};
    var fam = tipo === "fala" ? "tea" : "lar";
    var nome = extra.nome || (tipo === "fala" ? "Decupar fala" : "Decupar movimento");
    var faltam = semProxyCount(manifest);
    if (faltam === 0) { return seguir(manifest); }

    var exigeProxy = tipo === "fala";
    var comCorrente = tipo === "movimento" && extra.comCorrente !== false;
    // interruptor "decupar sozinho" (lembrado na memória do projeto): ligado = vigio a
    // bin e vou decupando o movimento conforme cada proxy fica pronto; desligado = só
    // mostro o progresso e espero você mandar. Fala e "Decupar seleção" não têm corrente.
    var vigiaLigado = comCorrente && correnteLigada();
    var ativo = true, timer = null, onVisibilidade = null, desassinar = function () {}, checarLocal = null;
    var card, msg, continuar;

    function pararTela() {
      ativo = false; desassinar();
      if (timer) { clearInterval(timer); timer = null; }
      if (onVisibilidade) { document.removeEventListener("visibilitychange", onVisibilidade); onVisibilidade = null; }
    }
    function estadoNaTela(d) {
      if (!ativo || !msg || !msg.isConnected || !d) { pararTela(); return; }
      var possiveis = Math.max(0, d.total - (d.naoPode || 0));
      var base = d.analisando
        ? "Analisando movimento (" + d.comProxy + "/" + possiveis + ") \u00b7 o resto entra conforme os proxies ficam prontos."
        : d.terminou
        ? "Todos os " + possiveis + " proxies poss\u00edveis est\u00e3o prontos" + (d.naoPode ? "; " + d.naoPode + " arquivo(s) n\u00e3o usam proxy" : "") + ". Fechando a an\u00e1lise\u2026"
        : "Esperando\u2026 " + d.comProxy + " de " + possiveis + " poss\u00edveis prontos.";
      if (!d.analisando && d.analisados > 0 && !d.terminou) {
        base += " Movimento j\u00e1 analisado: " + d.analisados + ".";
      }
      if (d.naoPode) {
        base += " " + d.naoPode + (d.naoPode === 1 ? " clipe n\u00e3o aceita" : " clipes n\u00e3o aceitam") +
          " proxy no Premiere \u2014 esse(s) fica(m) de fora.";
      }
      msg.textContent = base;
      if (continuar) {
        continuar.style.display = d.podeContinuar && d.comProxy > 0 ? "" : "none";
        // ui.botao embrulha o r\u00f3tulo num <span>: escrever no bot\u00e3o apagaria o span.
        var spC = continuar.querySelector("span");
        if (spC) { spC.textContent = "Usar os " + d.comProxy + " proxies prontos"; }
      }
    }
    function reler(soProntos) {
      return ponte.coletarManifestBin(origem.binNodeId, fmt, opcoesColeta).then(function (m2) {
        var mf = extra.ajustarManifest ? extra.ajustarManifest(m2) : m2;
        if (soProntos) { mf = separarComProxy(mf).manifest; }
        if (bloquearOriginaisDuvidosos(host, tipo, mf)) { return; }
        pararTela(); seguir(mf);
      }, function (e) { msg.textContent = "N\u00e3o consegui reler a bin: " + erroLeigo(e); });
    }

    host.innerHTML = "";
    host.appendChild(fxSecHead(tipo === "fala" ? "fala" : "decupar", nome, fam));
    card = h("div", "fx-estim " + ui.famClass(fam));
    card.innerHTML = "<b>Gere os proxies pelo Premiere</b><br>Selecione os clipes na bin, bot\u00e3o direito \u2192 Proxy \u2192 Criar proxies. " +
      (vigiaLigado
        ? "Acompanho e analiso cada arquivo assim que o proxy fica pronto."
        : comCorrente
        ? "Vou mostrando quantos j\u00e1 ficaram prontos; voc\u00ea decide quando come\u00e7ar."
        : "Eu sigo sozinho quando todos ficarem prontos.");
    host.appendChild(card);
    msg = h("p", "fx-note", "Esperando\u2026 conferindo a bin.");
    host.appendChild(msg);

    var anexar = ui.botao("Anexar proxies existentes", { familia: fam, cta: true, icone: "check", onClick: function () {
      anexar.disabled = true; msg.textContent = "Procurando proxies j\u00e1 criados\u2026";
      ponte.proxies.anexarExistentes(origem.binNodeId).then(function (a) {
        anexar.disabled = false;
        msg.textContent = a.anexados
          ? "Anexei " + a.anexados + " proxy" + (a.anexados === 1 ? "" : "s") + (a.semArquivo ? " \u00b7 " + a.semArquivo + " ainda sem arquivo." : ".")
          : "N\u00e3o achei proxy para anexar \u00b7 " + (a.semArquivo || 0) + " ainda sem arquivo" + (a.falhou ? " \u00b7 " + a.falhou + " falharam." : ".");
        if (comCorrente && _checarVigiaAgora) { _checarVigiaAgora(); }
        else if (checarLocal) { checarLocal(); }
      }, function (e) { anexar.disabled = false; msg.textContent = "N\u00e3o consegui anexar: " + erroLeigo(e); });
    } });
    var acoes = h("div", "fx-actions");
    acoes.appendChild(anexar);

    continuar = ui.botao("Usar os proxies prontos", { classe: "sec", onClick: function () {
      continuar.disabled = true;
      if (comCorrente && _continuarVigia) { _continuarVigia(); return; }
      reler(true);
    } });
    continuar.style.display = "none";
    acoes.appendChild(continuar);

    var outrasAcoes = h("div", "fx-actions");
    if (!exigeProxy) {
      outrasAcoes.appendChild(ui.botao("Analisar sem proxy — mais lento e pode pesar no computador", { classe: "sec", onClick: function () {
        pararTela();
        if (comCorrente) { pararVigiaAtual(true); salvarCorrente({ pendente: null }); }
        seguir(manifest);
      } }));
    }
    host.appendChild(acoes);
    var outrasBtn = h("button", "fx-adv-tog btn-mini", "Outras opções de proxy ▸");
    outrasBtn.type = "button";
    var outras = h("div", "fx-adv hidden");
    outras.appendChild(outrasAcoes);
    outrasBtn.addEventListener("click", function () {
      var fechada = outras.classList.toggle("hidden");
      outrasBtn.textContent = fechada ? "Outras opções de proxy ▸" : "Outras opções de proxy ▾";
    });
    host.appendChild(outrasBtn); host.appendChild(outras);

    // evid\u00eancia na tela: QUAIS clipes o Premiere diz estarem sem proxy
    var semNomes = [], clps = (manifest && manifest.clipes) || [];
    for (var iN = 0; iN < clps.length && semNomes.length < 6; iN++) { if (!clps[iN].proxy) { semNomes.push(clps[iN].nome); } }
    outras.appendChild(h("p", "fx-note", "Origem: bin \u201c" + ((origem && (origem.binCaminho || origem.binNome)) || "?") +
      "\u201d \u00b7 Sem proxy segundo o Premiere: " + semNomes.join(", ") +
      (faltam > semNomes.length ? " (+" + (faltam - semNomes.length) + ")" : "")));

    var voltar = ui.botao("\u2039 voltar", { classe: "sec", onClick: function () {
      pararTela();
      if (extra.aoVoltar) { extra.aoVoltar(); } else { renderDecupar(host); }
    } });

    // diagn\u00f3stico: despeja o retorno CRU de hasProxy/getProxyPath por item da bin.
    // Vale MAIS agora que o editor anexa/cria os proxies pelo pr\u00f3prio Premiere:
    // proxy \u00e9 anexado POR ITEM do painel Projeto \u2014 se o clipe existe duplicado em
    // outra bin, anexar l\u00e1 N\u00c3O conta pra bin de origem daqui.
    var diag = ui.botao("Por que aparece sem proxy? (diagn\u00f3stico)", { classe: "sec", onClick: function () {
      msg.textContent = "Lendo as APIs de proxy da bin\u2026";
      ponte.proxies.diagnostico(origem.binNodeId).then(function (d) {
        try { console.log("[DECUPA.VIDEO] diagn\u00f3stico proxies:", JSON.stringify(d)); } catch (eL) {}
        var velho = host.querySelector("#fx-diag-prox");
        if (velho && velho.parentNode) { velho.parentNode.removeChild(velho); }
        var pre = h("pre", "fx-note");
        pre.id = "fx-diag-prox";
        pre.style.whiteSpace = "pre-wrap"; pre.style.fontSize = "10px"; pre.style.userSelect = "text";
        var ls = [], its = d.itens || [];
        for (var k = 0; k < its.length; k++) {
          var it = its[k];
          if (it.filtro === "ignorado") { continue; }
          var identidade = " · item " + (it.itemNodeId || it.nodeId || "?") +
            " · bin " + (it.binNodeId || "?");
          if (it.filtro === "arquivo-de-proxy") {
            ls.push(it.nome + identidade + " \u00b7 [arquivo de proxy \u2014 ignorado]"); continue;
          }
          ls.push(it.nome + identidade + " \u00b7 hasProxy=" + it.hasProxy + " \u00b7 getProxyPath(" + it.proxyPath_tipo + ")=" + it.proxyPath +
            (it.ppEqMedia ? " \u00b7 [== mediaPath: toggle de proxy ativo]" : ""));
        }
        pre.textContent = ls.length ? ls.join("\n") : "(a bin n\u00e3o tem v\u00eddeos?)";
        msg.textContent = "Bin \u201c" + (d.bin || "?") + "\u201d · id " + (d.binNodeId || "?") +
          ": " + d.semProxy + "/" + d.videos +
          " v\u00eddeos sem proxy segundo a API. Se hasProxy=false num clipe que voc\u00ea anexou, o proxy foi anexado em OUTRA c\u00f3pia dele " +
          "(proxy \u00e9 por item do painel Projeto, n\u00e3o por arquivo). Log completo no console.";
        outras.appendChild(pre);
      }, function (eD) { msg.textContent = "N\u00e3o consegui conferir: " + erroLeigo(eD); });
    } });
    outras.appendChild(diag);
    host.appendChild(voltar);

    // interruptor lembrado (só movimento): trocar re-pinta a tela no modo novo —
    // ligar arma o vigia; desligar desarma e volta a só mostrar o progresso.
    if (comCorrente) {
      outras.appendChild(correnteToggle(function (ligado) {
        pararTela();
        if (ligado) {
          pararVigiaAtual(false);
        } else {
          pararVigiaAtual(true);
          var ctxFila = _filaCorrente;
          if (ctxFila && fila) {
            fila.descartar(ctxFila.proxies);
            if (ctxFila.transcricao) { fila.descartar(ctxFila.transcricao); }
            if (ctxFila.movimento) { fila.descartar(ctxFila.movimento); }
          }
          _filaCorrente = null;
        }
        redeProxies(host, tipo, manifest, origem, fmt, seguir, extra);
      }));
    }

    if (vigiaLigado) {
      var pend = correnteCfg().pendente;
      if (!pend) {
        pend = { quando: Date.now(), nFala: (extra.nFala || 0), nMov: (manifest.clipes || []).length, retry: null };
        salvarCorrente({ pendente: pend });
      }
      armarCorrente(origem, fmt, pend.retry || null);
      desassinar = assinarEstadoVigia(estadoNaTela);
      if (_ultimoEstadoVigia) { estadoNaTela(_ultimoEstadoVigia); }
      return;
    }

    var anterior = null, ultimaMudanca = Date.now(), checando = false;
    checarLocal = function () {
      if (!ativo || !msg.isConnected) { pararTela(); return; }
      if (document.hidden) { return; }
      if (checando) { return; }
      checando = true;
      ponte.proxies.varrer(origem.binNodeId).then(function (r) {
        checando = false;
        if (!ativo) { return; }
        var d = vigiaProxy.decidir(r, anterior, 0, false, Date.now(), ultimaMudanca, 60000);
        if (d.mudou) { ultimaMudanca = Date.now(); }
        anterior = d;
        estadoNaTela(d);
        if (d.terminou) { reler(false); }
      }, function () { checando = false; });
    };
    onVisibilidade = function () { if (!document.hidden && ativo) { checarLocal(); } };
    document.addEventListener("visibilitychange", onVisibilidade);
    timer = setInterval(function () { if (!document.hidden) { checarLocal(); } }, 15000);
    checarLocal();
  }
  function reconciliarProxiesDoEscopo(base, relido) {
    var porCaminho = {}, porNome = {};
    function norm(v) { return String(v || "").replace(/\\/g, "/").toLowerCase(); }
    function nome(v) {
      var a = norm(v).split("/"), n = a[a.length - 1];
      return n.replace(/\.[^.]+$/, "");
    }
    ((relido && relido.clipes) || []).forEach(function (c) {
      porCaminho[norm(c.original)] = c.proxy || null;
      porNome[nome(c.original || c.nome)] = c.proxy || null;
    });
    var m = {}; for (var k in base) { if (base.hasOwnProperty(k)) { m[k] = base[k]; } }
    m.clipes = (base.clipes || []).map(function (c) {
      var c2 = {}; for (var q in c) { if (c.hasOwnProperty(q)) { c2[q] = c[q]; } }
      c2.proxy = c.proxy || porCaminho[norm(c.original)] || porNome[nome(c.original || c.nome)] || null;
      return c2;
    });
    return m;
  }
  VIBE.gateProxies = {
    protegerSelecao: function (host, manifest, seguir, aoVoltar) {
      var setup = est.dados().setup || {}, origem = setup.origem;
      if (!origem || !origem.binNodeId) { return false; }
      redeProxies(host, "movimento", manifest, origem, manifest.sequencia || {}, seguir, {
        nome: "Decupar só a seleção", comCorrente: false, aoVoltar: aoVoltar,
        ajustarManifest: function (relido) { return reconciliarProxiesDoEscopo(manifest, relido); }
      });
      return true;
    },
    reconciliarEscopo: reconciliarProxiesDoEscopo,
    separarComProxy: separarComProxy
  };

  // tela leiga pós-armar: o editor pode ir embora — a corrente conta a verdade no final
  function renderCorrenteArmada(host, enfileirados, nFala, nMov) {
    host.innerHTML = "";
    host.appendChild(fxSecHead("decupar", "Decupar movimento", "lar"));
    var card = h("div", "fx-estim " + ui.famClass("lar"));
    card.innerHTML = "<b>Acompanhamento automático ligado.</b><br>Crie os proxies pelo Premiere. Analiso o movimento conforme cada um fica pronto e, no fim, rodo uma vez: " +
      (nFala ? "<b>" + nFala + " arquivo(s) de fala</b> e " : "") + "<b>" + nMov + " de movimento</b>.";
    host.appendChild(card);
    host.appendChild(ui.botao("\u2039 voltar", { classe: "sec", onClick: function () { renderDecupar(host); } }));
  }

  function basenameDecupagem(path) {
    return String(path || "").replace(/\\/g, "/").split("/").pop();
  }
  function validarEntregaDecupagem(tipo, resumo) {
    var xml = String((resumo && resumo.xml) || "");
    var manifestoCorrespondente = /\.xml$/i.test(xml) ? xml.replace(/\.xml$/i, "_manifest.json") : "";
    var simulado = env && env.isCEP === false;
    if (!xml) { throw new Error("A análise terminou sem entregar o XML da decupagem."); }
    if (simulado) { return { xml: xml, manifest: manifestoCorrespondente }; }
    var fsEntrega = env && env.fs;
    if (!fsEntrega || !fsEntrega.existsSync(xml)) {
      throw new Error("A análise terminou, mas o XML da decupagem não foi encontrado.");
    }
    if (!manifestoCorrespondente || !fsEntrega.existsSync(manifestoCorrespondente)) {
      throw new Error("A análise terminou, mas o manifesto da decupagem não foi encontrado.");
    }
    var mem = ponte.lerMemoria() || {}, dec = mem.decupagens || {};
    var ponteiro = dec[tipo === "fala" ? "fala" : "movimento"];
    if (!ponteiro || basenameDecupagem(ponteiro) !== basenameDecupagem(manifestoCorrespondente)) {
      throw new Error("A análise terminou, mas a memória do projeto não confirmou o manifesto entregue.");
    }
    return { xml: xml, manifest: manifestoCorrespondente, ponteiro: ponteiro };
  }
  function validarSequenciaImportada(tipo, nome) {
    nome = String(nome || "").replace(/^\s+|\s+$/g, "");
    if (tipo === "movimento" && !nome) {
      throw new Error("O Premiere não confirmou o nome da sequência de movimento importada.");
    }
    return nome;
  }
  function notificarDecupagemAtualizada(tipo, entrega, sequencia) {
    VIBE.eventos.emitir("decupagemAtualizada", {
      tipo: tipo, manifest: entrega.manifest, xml: entrega.xml, sequencia: sequencia || ""
    });
    VIBE.atualizarStatusReal();
  }

  // estimativa + confirmar + rodar (compartilhado). Para fala, o manifest já pode
  // vir FILTRADO pela pool de pré-seleção (só os arquivos escolhidos).
  function decuparEstimativa(host, tipo, manifest) {
    var fam = tipo === "fala" ? "tea" : "lar";
    var nome = tipo === "fala" ? "Decupar fala" : "Decupar movimento";

    // estimativa
    var mb = minutosEBytes(manifest), min = mb.min, bytes = mb.bytes;
    var advSprites = { checked: false }; // manter sprites de debug (só movimento)
    var advOuro = fxInput("", "num"); advOuro.setAttribute("placeholder", "auto");
    // nome do acervo: só movimento nesta leva (a fala tem UM manifesto por
    // projeto e ainda não convive em conjuntos nomeados)
    var acervoIn = null;
    if (tipo === "movimento") {
      acervoIn = fxInput(acervoSugerido(), "");
      acervoIn.setAttribute("placeholder", "ex.: Formatura Exemplo");
    }

    host.innerHTML = "";
    host.appendChild(fxSecHead(tipo === "fala" ? "fala" : "decupar", nome, fam));
    var estim = h("div", "fx-estim " + ui.famClass(fam));
    var html = "<b>" + (manifest.clipes || []).length + " clipe(s) · <span class='num'>" + min.toFixed(1).replace(".", ",") + "</span> min de material</b><br>";
    if (tipo === "fala") {
      html += "Vai ocupar ~<span class='num'>" + fmtMB(min * COEF_FALA_PICO) + "</span> durante o processo · ~<span class='num'>" +
        fmtMB(min * COEF_FALA_PERM) + "</span> permanentes.<br>" +
        "<span class='mut'>na 1ª vez, baixa o pacote de transcrição (~3 GB, uma vez só).</span>";
    } else {
      html += "Vai ocupar ~<span class='num'>" + fmtMB(min * COEF_PICO) + "</span> durante o processo · ~<span class='num'>" +
        fmtMB(min * (COEF_PERM + COEF_SPRITES)) + "</span> permanentes (com as vinhetas do navegador de takes).";
      if (bytes > 0) {
        html += "<br><span class='mut'>≈ " + (100 * (min * COEF_PICO) * 1048576 / bytes).toFixed(1).replace(".", ",") +
          "% do tamanho dos vídeos (" + fmtMB(bytes / 1048576) + ").</span>";
      }
    }
    estim.innerHTML = html;
    host.appendChild(estim);

    // estado dos proxies deste material (análise rápida x nos originais)
    var totalC = (manifest.clipes || []).length;
    var comProxy = (manifest.clipes || []).filter(function (c) { return c.proxy; }).length;
    var proxLinha = h("div", "fx-note");
    if (totalC > 0 && comProxy === totalC) {
      proxLinha.innerHTML = "🎞 proxies: <b>todos os " + totalC + "</b> ✓ — análise rápida.";
    } else if (comProxy > 0) {
      proxLinha.innerHTML = "🎞 proxies: <b>" + comProxy + "</b> de <b>" + totalC + "</b> — o resto roda no original (mais lento).";
    } else {
      proxLinha.innerHTML = "🎞 sem proxy: a análise roda nos originais (mais lento). Dá pra criar no ⚙ › Proxies.";
    }
    host.appendChild(proxLinha);

    // o que vai acontecer, em miúdos (fim do "e agora?")
    var passos = h("div", "fx-passos");
    passos.innerHTML = "<b>o que vou fazer:</b> analisar " + (tipo === "fala" ? "a fala" : "o movimento") +
      " → separar em ouro/variações/dúvida → montar a sequência → <b>abrir ela sozinha</b> pra você.";
    host.appendChild(passos);

    // nome do acervo — fica À VISTA (não no Avançado): é por ele que o editor
    // vai reconhecer este material na hora de montar, e material de eventos
    // diferentes no mesmo projeto depende de nomes diferentes pra não se juntar
    if (acervoIn) {
      host.appendChild(fxField("Nome deste acervo", acervoIn,
        "como você vai reconhecer este material depois, na hora de montar. " +
        "Repetir um nome que já existe pergunta se é pra somar ou refazer."));
    }

    // avançado
    var advTog = h("button", "fx-adv-tog btn-mini", "Avançado ▸");
    advTog.type = "button";
    var adv = h("div", "fx-adv hidden");
    advTog.addEventListener("click", function () {
      var op = adv.classList.toggle("hidden");
      advTog.textContent = op ? "Avançado ▸" : "Avançado ▾";
    });
    adv.appendChild(fxField("Ouro em minutos (vazio = automático)", advOuro,
      "quanto de material vira \"ouro\" no máximo"));
    if (tipo === "movimento") {
      var tgSp = ui.toggle("Manter as vinhetas de ritmo (debug)", false);
      adv.appendChild(tgSp);
      advSprites = { get checked() { return tgSp.valor(); } };
    }
    host.appendChild(advTog); host.appendChild(adv);

    // progresso + ações
    var prog = fxProgresso(fam);
    var runner = novoRunner();
    // Os candidatos ainda aparecem aqui enquanto a tela está aberta. O estado
    // por arquivo pertence à fila global e não some ao trocar de etapa.
    var cands = tipo === "movimento" ? fxCandsProvisorios(function () { return ponte.pastaTrabalho(); }) : null;
    var confirmar = ui.botao("Confirmar e rodar", {
      familia: fam, cta: true, icone: tipo === "fala" ? "fala" : "decupar",
      onClick: async function () {
        if (!(await guardaProjeto({ exigeSalvo: true }))) { return; }
        // acervo nomeado: pergunta ANTES da conferência de sequências (que vai
        // ao Premiere) — cancelar aqui não paga o custo da ida nem da 2ª pergunta
        var acervoNome = "", acervoModo = "refazer";
        if (acervoIn) {
          acervoNome = String(acervoIn.value || "").replace(/^\s+|\s+$/g, "");
          if (acervoNome && acervosDoProjeto().indexOf(acervoNome) >= 0) {
            acervoModo = await ui.perguntarAcervoExistente(acervoNome,
              { takes: takesDoAcervo(acervoNome) });
            if (acervoModo === null) { return; }   // cancelou — não decupa nada
            // "outro nome": devolve o cursor pro campo em vez de decupar. Sair
            // calado deixaria o editor achando que a decupagem começou.
            if (acervoModo === "outro") {
              try { acervoIn.focus(); acervoIn.select(); } catch (eF) {}
              ui.toast("Escolha outro nome pro acervo e mande de novo.", "info");
              return;
            }
          }
        }
        // re-decupar: se já existe decupada deste tipo, perguntar substituir × nova versão
        var reTipo = tipo === "fala" ? RE_FALA : RE_OURO;
        var antigas = [], modoRe = "nova";
        // R1 (mapa §3.14): a listagem transiente não derruba mais o clique —
        // re-confere com espera curta antes de desistir.
        var rSeqs = await VIBE.portao.insistir(function () {}, function () {
          return ponte.listarSeqs().then(function (iS) {
            return (iS && (iS.seqs instanceof Array)) ? { ok: true, valor: iS } : { ok: false };
          }, function (eS) { return { ok: false, erro: String(eS && eS.message || eS) }; });
        });
        if (!rSeqs.ok) {
          ui.toast("Não consegui conferir as sequências existentes: " +
            erroLeigo(rSeqs.erro || "a lista de sequências veio inválida") + ". Nada foi montado.", "erro");
          return;
        }
        antigas = rSeqs.valor.seqs.filter(function (s) { return reTipo.test(s.nome); });
        if (antigas.length) {
          modoRe = await perguntarReDecupar(tipo, antigas.length);
          if (modoRe === null) { return; }   // cancelou — não roda nada
        }
        var projetoTrabalho = await capturarIdentidadeProjeto();
        var iniciarManual = async function (idFilaManual) {
          var progManual = progressoDecupagem(tipo, idFilaManual, prog);
          var hooks = tipo === "movimento" ? {
            fonte: function (o) { if (fila && idFilaManual) { fila.atualizarItem(idFilaManual, o); } },
            cand: function (o) { if (cands) { cands.add(o); } }
          } : null;
          _filaProcessoId = idFilaManual;
          runner.running(true); prog.mostrar(true); prog.set(0, 1, "");
        if (cands) { cands.zerar(); }   // retry pós-erro não acumula cards da rodada anterior
        est.acao(nome.toLowerCase() + "…");
        try {
          var resumo = await rodarDecupagem(tipo, manifest, advOuro.value, advSprites.checked, progManual, hooks,
            acervoNome, acervoModo);
          if (resumo === CANCELADO) {
            est.acao(nome.toLowerCase() + " cancelado");
            if (fila && idFilaManual) { fila.cancelar(idFilaManual); }
            return;
          }
          if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
            guardarResultadoPendente(projetoTrabalho, { acao: "xml", dados: { xml: resumo.xml,
              tipo: tipo, resumo: resumo.resumo, avisos: resumo.avisos || [] } });
            est.acao("resultado pronto para " + (projetoTrabalho.nome || "o projeto anterior"));
            if (fila && idFilaManual) {
              fila.falhar(idFilaManual, "O resultado ficou pronto para outro projeto aberto anteriormente.");
            }
            return;
          }
          var entrega = validarEntregaDecupagem(tipo, resumo);
          // A decupagem já terminou e a entrega foi confirmada no disco/memória.
          // A importação é uma etapa separada e recuperável: não roda o Python de novo.
          var seqNomeImport = null, importOk = true;
          try {
            if (fila && idFilaManual) { fila.atualizar(idFilaManual, { etapa: "importando timeline no Premiere" }); }
            seqNomeImport = await ponte.importarXml(resumo.xml, true);  // abre o resultado
            seqNomeImport = validarSequenciaImportada(tipo, seqNomeImport);
            try { await ponte.anexarProxiesDaColeta(manifest); } catch (ep) {}
           } catch (ei) {
             importOk = false;
           }
           if (!importOk) {
             var txtFalhaImport = textoResumoDecupagem(resumo.resumo, tipo, null);
              var avisosFalhaImport = (resumo.avisos || []).slice();
              var recuperarImportacao = null, tentarImportar = function () {
                return projetoDoTrabalhoContinuaAtivo(projetoTrabalho).then(function (igual) {
                  if (!igual) { mostrarProjetoTrocado(projetoTrabalho); return false; }
                  return ponte.importarXml(entrega.xml, true);
                }).then(function (nomeImportado) {
                  if (nomeImportado === false) {
                    return false;
                  }
                  nomeImportado = validarSequenciaImportada(tipo, nomeImportado);
                  marcarDecuparSeCompleto();
                  notificarDecupagemAtualizada(tipo, entrega, nomeImportado);
                  removerReimportacaoFila(idFilaManual);
                  if (fila && idFilaManual && fila.resolverFalha) { fila.resolverFalha(idFilaManual); }
                  if (est && est.dispensarFalha) { est.dispensarFalha(); }
                  var txtImportado = textoResumoDecupagem(resumo.resumo, tipo, nomeImportado);
                  est.acao(txtImportado.status);
                  ui.toast(txtImportado.toast, "ok");
                  renderDecuparFeito(host, tipo, txtImportado, true, avisosFalhaImport);
                  return true;
                })["catch"](function (eTentar) {
                  mostrarFalhaEstacao("decupar", eTentar, "Tentar importar de novo", recuperarImportacao,
                    { tipo: "importar-decupagem", dados: { tipo: tipo } });
                  return false;
                });
              };
              recuperarImportacao = tentarImportar;
              registrarReimportacaoFila(idFilaManual, recuperarImportacao);
              est.zerarAcao();
              ui.toast("A análise terminou, mas não consegui importar o XML. Tente importar de novo.", "erro");
               renderDecuparFeito(host, tipo, txtFalhaImport, false, avisosFalhaImport, recuperarImportacao);
               mostrarFalhaEstacao("decupar", new Error("A análise terminou, mas não consegui importar o XML. Tente importar de novo."),
                 "Tentar importar de novo", recuperarImportacao,
                 { tipo: "importar-decupagem", dados: { tipo: tipo } });
               if (fila && idFilaManual) {
                 fila.atualizar(idFilaManual, { etapa: FALHA_IMPORT_PENDENTE });
                 fila.falhar(idFilaManual, FALHA_IMPORT_PENDENTE);
               }
               return;
           }
           // "substituir": so remove as antigas se ha evidencia de que a nova entrou.
          // importOk só diz que importarXml não LANÇOU — mas o import pode devolver OK
          // sem materializar a sequência (XML vazio/corrompido). Re-lista e exige uma
          // seq do tipo com id NOVO (fora de 'antigas') antes de apagar — senão o
          // usuário ficaria sem NENHUMA decupada (viola a regra sagrada).
          if (modoRe === "substituir" && importOk && antigas.length) {
            var idsAntigos = {};
            for (var ja = 0; ja < antigas.length; ja++) { idsAntigos[antigas[ja].id] = true; }
            var novaExiste = false;
            try {
              var depois = await ponte.listarSeqs();
              novaExiste = (depois.seqs || []).some(function (s) {
                return reTipo.test(s.nome) && !idsAntigos[s.id];
              });
            } catch (eLd) {}
            if (novaExiste) {
              for (var ia = 0; ia < antigas.length; ia++) {
                try { await ponte.removerSeq(antigas[ia].id); } catch (er) {}
              }
            } else {
              ui.toast("Mantive a(s) decupagem(ns) anterior(es) — não confirmei a nova sequência.", "info");
            }
          }
          marcarDecuparSeCompleto();
          notificarDecupagemAtualizada(tipo, entrega, seqNomeImport);
          var txt = textoResumoDecupagem(resumo.resumo, tipo, seqNomeImport);
          est.acao(txt.status);
          // avisos do processamento (antes viravam no máximo 1 toast que sumia):
          // junta os do brain + deriva "N sem proxy" do resumo, pra mostrar no card.
          var avisos = (resumo.avisos || []).slice();
          var sp = resumo.resumo && resumo.resumo.sem_proxy;
          if (sp && sp.length) { avisos.push(sp.length + " clipe(s) sem proxy — a análise rodou nos originais (mais lento)."); }
          ui.toast(importOk ? txt.toast
            : "Decupagem concluída. A sequência pode levar um tempo pra aparecer — procure na pasta DECUPAGEM (painel Projeto).", importOk ? "ok" : "info");
           renderDecuparFeito(host, tipo, txt, importOk, avisos);
           if (fila && idFilaManual) { fila.concluir(idFilaManual); }
        } catch (e) {
          if (e !== CANCELADO) {
            if (fila && idFilaManual) { fila.falhar(idFilaManual, erroLeigo(e)); }
            ui.toast(erroLeigo(e), "erro");
            mostrarFalhaEstacao("decupar", e, "Tentar de novo", function () { confirmar.click(); });
          } else if (fila && idFilaManual) { fila.cancelar(idFilaManual); }
        } finally {
          // sempre libera a UI (cancelar/erro/sucesso). No sucesso o host já foi
          // re-renderizado; resetar os elementos soltos aqui é inofensivo.
          prog.mostrar(false); runner.running(false);
          if (cands) { cands.mostrar(false); }
          _filaProcessoId = null;
        }
        };
        registrarPesado({ id: "fila-manual-" + tipo + "-" + Date.now(), tipo: tipo === "fala" ? "transcricao" : "movimento",
          origem: "voce", rotulo: nome.toLowerCase(), progresso: { feito: 0, total: (manifest.clipes || []).length },
          itens: tipo === "movimento" ? itensFilaMovimento(manifest) : [] }, iniciarManual);
      }
    });
    runner.registrar(confirmar);
    var cancelar = ui.botao("Voltar", { classe: "sec", onClick: function () { renderDecupar(host); } });
    runner.registrar(cancelar);
    var row = h("div", "fx-actions"); row.appendChild(cancelar); row.appendChild(confirmar);
    host.appendChild(row);
    var footer = h("div", "fx-actions"); footer.appendChild(runner.cancelEl); host.appendChild(footer);
    host.appendChild(prog.el);
    if (cands) { host.appendChild(cands.el); }
  }

  // ---- POOL HÍBRIDA de pré-seleção do Decupar Fala ----
  // A transcrição é por ARQUIVO; escolher takes serve só pra saber QUAIS arquivos entram.
  var _falaBase = function (p) { return String(p || "").replace(/\\/g, "/").split("/").pop().replace(/\.[^.]+$/, ""); };
  // fix(revisao) B7: identidade por ARQUIVO à prova de colisão Sony (dois
  // arquivos distintos com o MESMO basename, ex. C0001.MP4 de cartões
  // diferentes). Sem colisão -> basename (compatível com todo o fluxo de fala,
  // que chaveia por src); com colisão -> "pasta/arquivo.ext" distingue os dois.
  function _falaIdents(clipes) {
    var porBase = {}, mapa = {};
    (clipes || []).forEach(function (c) {
      var b = _falaBase(c.original);
      (porBase[b] = porBase[b] || []).push(c);
    });
    Object.keys(porBase).forEach(function (b) {
      porBase[b].forEach(function (c) {
        var orig = String(c.original || "").replace(/\\/g, "/");
        if (porBase[b].length === 1) { mapa[orig] = b; return; }
        var partes = orig.split("/");
        mapa[orig] = (partes.length > 1 ? partes[partes.length - 2] + "/" : "") + partes[partes.length - 1];
      });
    });
    return {
      de: function (c) {
        var orig = String(c.original || "").replace(/\\/g, "/");
        return mapa[orig] || _falaBase(c.original);
      },
      // todas as identidades que respondem por um basename (fonte A só enxerga
      // o basename dos takes; marcar lá marca as duas cópias — dito no card)
      doBase: function (b) {
        var out = [];
        (porBase[b] || []).forEach(function (c) {
          var id = mapa[String(c.original || "").replace(/\\/g, "/")];
          if (id && out.indexOf(id) < 0) { out.push(id); }
        });
        return out.length ? out : [b];
      }
    };
  }
  VIBE._falaIdents = _falaIdents;   // reuso: passo "marcar falas" do decupar
  // resolve o manifest de movimento (co-localizado > caminho gravado) — mesma regra do takes.js
  function _falaMovManifest() {
    try {
      var mem = ponte.lerMemoria() || {};
      var dec = mem.decupagens || {};
      if (!dec.movimento) { return null; }
      var pasta = ponte.pastaTrabalho();
      if (!pasta || !env.fs) { return null; }
      var base = String(dec.movimento).replace(/\\/g, "/").split("/").pop();
      var local = env.join(pasta, base);
      var alvo = env.fs.existsSync(local) ? local
        : (/^[a-zA-Z]:|^\//.test(dec.movimento) ? dec.movimento : env.join(pasta, dec.movimento));
      if (!env.fs.existsSync(alvo)) { return null; }
      return { manifest: JSON.parse(env.fs.readFileSync(alvo, "utf8")), pasta: pasta,
        path: alvo };
    } catch (e) { return null; }
  }
  // manifest de FALA (mesma regra de resolução do de movimento)
  function _falaManifest() {
    try {
      var mem = ponte.lerMemoria() || {};
      var dec = mem.decupagens || {};
      var movimento = _falaMovManifest();
      var falaAcervo = movimento && movimento.manifest &&
        ((movimento.manifest.anotacoes || {}).fala);
      if (falaAcervo && typeof falaAcervo === "object" && !(falaAcervo instanceof Array)) {
        return { manifest: falaAcervo, pasta: movimento.pasta, path: null };
      }
      if (!dec.fala) { return null; }
      var pasta = ponte.pastaTrabalho();
      if (!pasta || !env.fs) { return null; }
      var base = String(dec.fala).replace(/\\/g, "/").split("/").pop();
      var local = env.join(pasta, base);
      var alvo = env.fs.existsSync(local) ? local
        : (/^[a-zA-Z]:|^\//.test(dec.fala) ? dec.fala : env.join(pasta, dec.fala));
      if (!env.fs.existsSync(alvo)) { return null; }
      return { manifest: JSON.parse(env.fs.readFileSync(alvo, "utf8")), pasta: pasta,
        path: alvo };
    } catch (e) { return null; }
  }
  // Fase 3 (spec 2026-07-20-eventos-na-aba-takes §7): resolve o manifesto de UM
  // evento — co-localizado na pasta de trabalho > caminho gravado — MESMA regra do
  // _falaMovManifest, mas para um acervo qualquer (não só o ativo). null se sumiu.
  function _resolverManifestEvento(pasta, caminho, nome) {
    var mem = {decupagens:{movimento:caminho},acervos:{}};
    if (nome) { mem.acervos[nome] = caminho; mem.eventos_marcados = [nome]; }
    var resolucao = ponte.eventosSelecionados(mem, pasta);
    var d = nome ? resolucao.selecionados[0] : resolucao.ativo;
    return d && d.status !== "ausente" ? d.manifesto : null;
  }
  // reúne o OURO de TODOS os eventos marcados num pool único. Cada take carrega o
  // evento e o caminho absoluto do ORIGINAL resolvido NO MANIFESTO DELE (_orig) —
  // "src" sozinho ("C0001") é ambíguo entre eventos. Sem marcação (ou marcação
  // vazia), cai no acervo ATIVO (dec.movimento) -> idêntico ao _falaMovManifest de
  // hoje. Fail-soft: evento ilegível (HD off/corrompido) entra em `falhas` e NÃO
  // derruba os outros. A ORDEM/blocos são da spec irmã; aqui só se une o conjunto.
  function _ouroMultiEvento() {
    var mem = ponte.lerMemoria() || {};
    var pasta = ponte.pastaTrabalho();
    if (!pasta || !env.fs) { return null; }
    var resolucao = ponte.eventosSelecionados(mem, pasta);
    var lista = resolucao.selecionados;
    var pool = [], falhas = [], resolvidos = 0;
    for (var j = 0; j < lista.length; j++) {
      var descritor = lista[j], nome = descritor.nome;
      var alvo = descritor.manifesto, man = descritor.man;
      if (!man) { falhas.push(nome || "movimento"); continue; }
      resolvidos++;
      var origs = man.originais || {};
      var proxies = man.proxies || {};
      var takesEv = man.takes || [];
      for (var tI = 0; tI < takesEv.length; tI++) {
        var tk = takesEv[tI];
        if (tk.pilha !== "ouro") { continue; }
        var o = {};
        for (var k in tk) { if (tk.hasOwnProperty(k)) { o[k] = tk[k]; } }
        o.evento = descritor.ativo && nome === "ativo" ? null : nome;
        o.eventoId = descritor.id;
        o.eventoManifesto = alvo;              // manifesto DESTE evento (resolve a mídia)
        o._orig = origs[tk.src] || tk.src;     // original resolvido NO manifesto do evento
        o._proxy = tk.proxy || proxies[tk.src] || null;
        pool.push(o);
      }
    }
    return { takes: pool, falhas: falhas, resolvidos: resolvidos };
  }
  // motivo LEIGO da pilha de um take de fala (pra transcrição visível)
  function _falaMotivo(t) {
    if (t.pilha === "ouro") { return "✅ escolhida — última tomada completa deste trecho"; }
    if (t.pilha === "variacao") { return "↩ tomada anterior do mesmo trecho (a última venceu)"; }
    if (t.pilha === "lixo") {
      if ((t.frac_diretor || 0) >= 0.5) { return "🗑 fora — voz do diretor/bastidor"; }
      return "🗑 fora — incompleta ou claquete";
    }
    return "· em dúvida (trecho curto)";
  }
  // cartão recolhível "o que foi falado" (Decupar) — a transcrição visível
  function fxCartaoFala(host) {
    var info = _falaManifest();
    if (!info || !(info.manifest.takes || []).length) { return; }
    var takes = info.manifest.takes;
    var det = document.createElement("details");
    det.className = "glass fam-tea";
    det.style.cssText = "display:block;padding:10px 14px;margin:10px 0";
    var ouro = takes.filter(function (t) { return t.pilha === "ouro"; }).length;
    var sum = document.createElement("summary");
    sum.style.cursor = "pointer";
    sum.innerHTML = "🗣 <b>O que foi falado</b> — " + ouro + " fala(s) escolhida(s) de " + takes.length + " tomada(s)";
    det.appendChild(sum);
    takes.forEach(function (t) {
      var linha = h("div", "fx-note");
      linha.style.margin = "8px 0";
      var dur = (t.out - t["in"]).toFixed(0);
      linha.innerHTML = "<b>" + t.src + "</b> · " + dur + "s · " + _falaMotivo(t) +
        "<br><i>«" + String(t.texto || "").slice(0, 220) + (String(t.texto || "").length > 220 ? "…" : "") + "»</i>";
      det.appendChild(linha);
    });
    host.appendChild(det);
  }

  // faixa de status com números REAIS: ouro do manifest + BPM da 1ª camada.
  // Sem projeto/manifest, deixa como está (o default "—" do estado prevalece).
  function atualizarStatusReal() {
    try {
      var info = _falaMovManifest();
      if (info && info.manifest) {
        var n = 0, ts = info.manifest.takes || [];
        for (var i = 0; i < ts.length; i++) { if (ts[i].pilha === "ouro") { n++; } }
        // só preenche o padrão: a pool que o editor escolheu não pode ser trocada
        // por um refresh da faixa (o Diretor montava com takes de outro acervo)
        var atual = (est.dados() || {}).pool || {};
        if (!atual.nome || atual.pilha === "ouro" || (!atual.tipo && atual.nome === "Ouro")) {
          est.patch({ pool: { simbolo: "✦", nome: "Ouro", tipo: "pilha", pilha: "ouro", count: n } });
        }
      }
    } catch (e) {}
  }
  VIBE.atualizarStatusReal = atualizarStatusReal;

  function decuparEscolhaFala(host, manifest) {
    host.innerHTML = "";
    host.appendChild(fxSecHead("fala", "Decupar fala", "tea"));
    host.appendChild(h("p", "fx-note",
      "A transcrição é por arquivo. Analisar tudo é o padrão; se você já sabe quais arquivos têm fala, escolha só eles pra não gastar análise à toa."));
    var selecao = dividirPorFala(manifest);
    var nMarcadas = (selecao.fala.clipes || []).length;

    var tudo = h("button", "fx-big " + ui.famClass("tea"));
    tudo.innerHTML = "<span class='fx-big-ic'>" + icons.svg("fala", 20) + "</span>" +
      "<span><b>Analisar tudo</b><small>" + (manifest.clipes || []).length + " arquivo(s) — transcreve o material inteiro</small></span>";
    tudo.addEventListener("click", function () { decuparEstimativa(host, "fala", manifest); });

    var escolher = h("button", "fx-big " + ui.famClass("tea"));
    escolher.innerHTML = "<span class='fx-big-ic'>" + icons.svg("takes", 20) + "</span>" +
      "<span><b>Analisar as falas marcadas</b><small>" + nMarcadas +
      (nMarcadas === 1 ? " arquivo marcado" : " arquivos marcados") +
      " na etapa inicial — usa essa mesma seleção</small></span>";
    escolher.disabled = nMarcadas === 0;
    escolher.addEventListener("click", function () {
      var atuais = dividirPorFala(manifest).fala;
      if (!(atuais.clipes || []).length) {
        ui.toast("Nenhum arquivo está marcado como fala. Revise as marcações abaixo.", "info");
        return;
      }
      decuparEstimativa(host, "fala", dividirPorFala(manifest).fala);
    });

    var revisar = ui.botao("Revisar marcações de fala", { classe: "sec", onClick: function () {
      decuparMarcarFalas(host, manifest, function () {
        decuparEscolhaFala(host, manifest);
      }, { somenteMarcar: true, rotuloBtn: function () { return "Salvar marcações"; },
        aoVoltar: function () { decuparEscolhaFala(host, manifest); } });
    } });

    host.appendChild(tudo); host.appendChild(escolher); host.appendChild(revisar);
    host.appendChild(ui.botao("‹ voltar", { classe: "sec", onClick: function () { renderDecupar(host); } }));
  }
  function decuparPoolFala(host, manifest) {
    host.innerHTML = "";
    host.appendChild(fxSecHead("fala", "Escolher o que analisar", "tea"));
    var nota = h("p", "fx-note", "Passe o mouse pra ver o arquivo; clique pra marcar. Eu analiso só os marcados.");
    host.appendChild(nota);

    var grid = h("div", "fx-poolgrid"); host.appendChild(grid);
    var barra = h("div", "fx-actions"); host.appendChild(barra);

    // SET de identidades por arquivo escolhidas (fix(revisao) B7: identidade à
    // prova de colisão Sony — basename, ou pasta/arquivo quando há homônimos)
    var idents = _falaIdents(manifest.clipes || []);
    // A mesma fonte do passo 1: toda mudança nesta pool também é gravada em
    // vibe_projeto.json.falas_marcadas.
    var marcas = falasMarcadas();
    var contador = h("div", "fx-leigo", "");
    function atualizaContador() {
      var fontes = {}, nSrc = 0;
      (manifest.clipes || []).forEach(function (c) {
        var idn = idents.de(c);
        if (marcas[idn] && !fontes[idn]) { fontes[idn] = true; nSrc++; }
      });
      var arqs = (manifest.clipes || []).filter(function (c) { return marcas[idents.de(c)]; }).length;
      contador.textContent = nSrc + " selecionado(s) → " + arqs + " arquivo(s) pra analisar";
      confirmar.el.disabled = (arqs === 0);
    }
    var confirmar = { el: null };
    function montarBarra() {
      barra.innerHTML = "";
      barra.appendChild(ui.botao("‹ voltar", { classe: "sec", onClick: function () { decuparEscolhaFala(host, manifest); } }));
      var b = ui.botao("Analisar os escolhidos", { familia: "tea", cta: true, icone: "fala",
        onClick: function () {
          var man2 = {}; for (var k in manifest) { if (manifest.hasOwnProperty(k)) { man2[k] = manifest[k]; } }
          man2.clipes = (manifest.clipes || []).filter(function (c) { return marcas[idents.de(c)]; });
          decuparEstimativa(host, "fala", man2);
        } });
      confirmar.el = b; barra.appendChild(b);
    }
    montarBarra();
    host.appendChild(contador);

    // célula com hover-scrub 4x3 (compartilhada takes/thumbs). spritePath = file:// ou null
    // chaves = identidades que este card liga/desliga JUNTAS (colisão na fonte A)
    function celula(chaves, rotulo, spritePath) {
      var card = h("button", "fx-poolcell");
      var film = h("div", "fx-poolfilm");
      if (spritePath) {
        film.style.backgroundImage = "url('" + spritePath.replace(/\\/g, "/").replace(/'/g, "%27") + "')";
        film.style.backgroundSize = "400% 300%";
        film.style.backgroundPosition = "0% 0%";
        card.addEventListener("mousemove", function (e) {
          var r = card.getBoundingClientRect();
          var f = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width));
          var k = Math.floor(f * 12), col = k % 4, row = (k - col) / 4;
          film.style.backgroundPosition = (col * 100 / 3) + "% " + (row * 100 / 2) + "%";
        });
        card.addEventListener("mouseleave", function () { film.style.backgroundPosition = "0% 0%"; });
      } else {
        film.className += " sem";
      }
      card.appendChild(film);
      var lab = h("span", "fx-poollab", rotulo); card.appendChild(lab);
      if (marcas[chaves[0]]) { card.classList.add("on"); }
      card.addEventListener("click", function () {
        var ligar = !marcas[chaves[0]];
        if (!marcarFalas(chaves, ligar)) { return; }
        chaves.forEach(function (k) { marcas[k] = ligar; });
        card.classList.toggle("on", ligar);
        atualizaContador();
      });
      return card;
    }

    // fonte A: ARQUIVOS de origem (sprite de um take do movimento) — se já decupou.
    // A transcrição/seleção é por ARQUIVO; então 1 card por arquivo (não por take),
    // senão o mesmo arquivo aparece picotado em vários cards e o ✓ só marca 1 deles.
    var mov = _falaMovManifest();
    if (mov && mov.manifest && (mov.manifest.takes || []).length) {
      nota.textContent = "Você já decupou movimento — cada card é um arquivo. Marque os que têm fala.";
      var takes = (mov.manifest.takes || []).concat(mov.manifest.lixo || []);
      var vistos = {};
      takes.forEach(function (t) {
        if (!t.sprite) { return; }
        var src = _falaBase(t.src);
        if (vistos[src]) { return; }   // dedup por arquivo; sprite = 1º take com sprite
        vistos[src] = true;
        var sp = "file:///" + env.join(mov.pasta, t.sprite).replace(/\\/g, "/");
        // fix(revisao) B7: os takes só carregam o basename — se dois arquivos do
        // manifest respondem por ele (colisão), o card marca os dois e AVISA.
        var chaves = idents.doBase(src);
        var rotulo = src + (chaves.length > 1 ? " · " + chaves.length + " arquivos com esse nome (marca os dois)" : "");
        grid.appendChild(celula(chaves, rotulo, sp));
      });
      atualizaContador();
      return;
    }

    // fonte B: ARQUIVOS brutos com thumbs geradas na hora (streaming ffmpeg)
    nota.textContent = "Gerando as vinhetas dos arquivos… já pode ir marcando conforme aparecem.";
    var pasta = ponte.pastaTrabalho();
    var manifestPath = null;
    try { manifestPath = ponte.gravarTmp("manifest_fala_pool.json", JSON.stringify(manifest)); }
    catch (eGrav) {
      ui.toast("não consegui preparar as vinhetas — confira espaço em disco.", "erro");
      nota.textContent = "Marque os arquivos que têm fala (as vinhetas não carregaram).";
    }
    var celPorSrc = {};   // basename -> [cards] (sprites antigos)
    var celPorId = {};    // id do manifest -> card unico
    // placeholders (aparecem já; a thumb entra quando o THUMB chega)
    (manifest.clipes || []).forEach(function (c) {
      var src = _falaBase(c.original);
      var idc = idents.de(c);   // fix(revisao) B7: 1 card POR ARQUIVO, rotulado
      var cel = celula([idc], idc, null);
      (celPorSrc[src] = celPorSrc[src] || []).push(cel);
      celPorId[String(c.id)] = cel;
      grid.appendChild(cel);
    });
    var mockThumbs = { passos: ["gerando vinhetas", "gerando vinhetas", "pronto"], msTotal: 900,
      linhas: (manifest.clipes || []).slice(0, 2).map(function (c) {
        return { tag: "THUMB", dado: { id: c.id, src: _falaBase(c.original), png: null } }; }) };
    if (manifestPath) {
      ponte.rodarPython(ponte.BRAIN + "/visao/thumbs_brutos.py", [manifestPath, pasta, "--n", "12", "--cols", "4", "--cell", "240"],
        function () {}, {
          mock: mockThumbs,
          aoLinha: { THUMB: function (o) {
            if (!o || !o.png || !grid.isConnected) { return; }
            var cel = celPorId[String(o.id)];
            if (!cel) { return; }
            [cel].forEach(function (cel) {
            var film = cel.querySelector(".fx-poolfilm");
            if (film) {
              film.className = "fx-poolfilm";
              film.style.backgroundImage = "url('file:///" + env.join(pasta, o.png).replace(/\\/g, "/").replace(/'/g, "%27") + "')";
              film.style.backgroundSize = "400% 300%";
              cel.addEventListener("mousemove", function (e) {
                var r = cel.getBoundingClientRect();
                var f = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width));
                var k = Math.floor(f * 12), col = k % 4, row = (k - col) / 4;
                film.style.backgroundPosition = (col * 100 / 3) + "% " + (row * 100 / 2) + "%";
              });
              cel.addEventListener("mouseleave", function () { film.style.backgroundPosition = "0% 0%"; });
            }
            });
          } }
        }).then(function () { nota.textContent = "Marque os arquivos que têm fala (passe o mouse pra revisar)."; },
                function () { nota.textContent = "Marque os arquivos que têm fala (as vinhetas podem não ter carregado)."; });
    }
    atualizaContador();
  }

  // ================================================================
  //  DECUPAR — passo 1 "marque o que é FALA" (reforma 10/jul, View 4)
  //  1 card por ARQUIVO de origem (identidade à prova de colisão do B7).
  //  Arquivo marcado: vai INTEIRO pro fluxo de fala (o pool de pré-seleção
  //  do decupa fala nasce pré-marcado com ele) e NUNCA entra no picotador
  //  de movimento — é excluído do manifest antes da estimativa/pipeline.
  //  A marcação persiste na memória do projeto (vibe_projeto.falas_marcadas).
  // ================================================================
  var _falasReaparecer = false;
  function falasMarcadas() {
    try {
      var uso = briefing && briefing.consumir("falasMarcadas");
      if (uso && uso.reaparecer) { _falasReaparecer = true; }
      if (uso && uso.valor) { return uso.valor; }
    } catch (eB) {}
    try { return (ponte.lerMemoria() || {}).falas_marcadas || {}; }
    catch (e) { return {}; }
  }
  function marcarFalas(idents, on) {
    idents = idents instanceof Array ? idents : [idents];
    var patch = { falas_marcadas: {} };
    for (var i = 0; i < idents.length; i++) {
      patch.falas_marcadas[idents[i]] = !!on;
    }
    if (briefing && briefing.responder) {
      try {
        briefing.responder("falasMarcadas", patch.falas_marcadas);
        if (VIBE.briefingUI) { VIBE.briefingUI.render(); }
        return true;
      } catch (eB) {
        ui.toast((eB && eB.message) || "Não consegui salvar essa marcação.", "erro");
        return false;
      }
    }
    else {
      try { ponte.salvarMemoria(patch); return true; }
      catch (e) { ui.toast("Não consegui salvar essa marcação — confira se o projeto está salvo.", "erro"); return false; }
    }
  }
  function marcarFala(ident, on) { return marcarFalas([ident], on); }
  function injetarCssFalas() {
    if (document.getElementById("fx-falas-css")) { return; }
    var s = document.createElement("style"); s.id = "fx-falas-css";
    s.textContent = [
      ".fx-passo{font-size:12px;color:var(--cor-lar2);margin-bottom:8px;}",
      ".fx-passo b{color:var(--cor-lar2);}",
      ".fx-aviso-fala{margin:10px 0;font-size:11.5px;color:var(--mut2);background:var(--bg2);border-left:3px solid var(--cor-lar);padding:7px 9px;border-radius:0 6px 6px 0;line-height:1.5;}",
      ".fx-aviso-fala b{color:var(--txt);}",
      ".fx-arqs{display:grid;grid-template-columns:1fr 1fr;gap:8px;}",
      ".fx-arq{background:var(--bg2);border:1px solid var(--linha2);border-radius:7px;padding:8px;}",
      ".fx-arq.marcado{border-color:var(--cor-lar);}",
      ".fx-arq-thumb{height:52px;border-radius:5px;background:linear-gradient(135deg,#333,#222);margin-bottom:6px;background-size:400% 300%;background-position:0 0;display:flex;align-items:center;justify-content:center;font-size:10px;color:#666;overflow:hidden;}",
      ".fx-arq-nm{font-size:11px;color:#ddd;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".fx-arq-fala{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--mut2);border:1px solid var(--linha2);border-radius:6px;padding:5px 8px;cursor:pointer;background:transparent;font-family:inherit;width:100%;text-align:left;}",
      ".fx-arq.marcado .fx-arq-fala{border-color:var(--cor-lar);color:var(--cor-lar2);background:#2a211b;}",
      ".fx-btn-continua{display:block;width:100%;background:var(--cor-lar);color:#1a1208;font-weight:700;text-align:center;padding:11px 0;border-radius:7px;font-size:13.5px;margin-top:10px;cursor:pointer;border:none;font-family:inherit;}",
      ".fx-btn-continua[disabled]{opacity:.55;cursor:default;}"
    ].join("\n");
    document.head.appendChild(s);
  }
  function fmtDurArq(c) {
    var s = Math.max(0, (c.out_origem || 0) - (c.in_origem || 0));
    var m = Math.floor(s / 60), ss = Math.round(s - m * 60);
    if (ss === 60) { m++; ss = 0; }
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  function decuparMarcarFalas(host, manifest, aoContinuar, opts) {
    opts = opts || {};   // {rotuloBtn(cts), aoVoltar} — reuso pelo wizard/corrente
    injetarCssFalas();
    host.innerHTML = "";
    host.appendChild(fxSecHead(opts.somenteMarcar ? "fala" : "decupar",
      opts.somenteMarcar ? "Marcar falas" : "Decupar movimento", opts.somenteMarcar ? "tea" : "lar"));
    host.appendChild(h("div", "fx-passo", opts.somenteMarcar
      ? "FALA — <b>marcação única do projeto:</b> revise os arquivos que têm fala"
      : "DECUPAR — <b>passo 1 de 2:</b> marque o que é FALA (1 card por ARQUIVO de origem)"));
    host.appendChild(h("div", "fx-aviso-fala",
      "🎤 Fala = <b>não picota</b> (vai inteiro pra transcrição); o resto segue pro movimento."));

    var idents = _falaIdents(manifest.clipes || []);
    var marcas = falasMarcadas();
    if (_falasReaparecer) {
      host.appendChild(h("div", "bf-reaparece-nota", "Você deixou isto para depois — marque aqui uma vez, no passo que usa a resposta."));
      _falasReaparecer = false;
    }
    var cards = h("div", "fx-arqs");
    host.appendChild(cards);

    // 1 card por identidade (arquivo) — manifest com duplicata exata vira 1 card
    var vistosId = {}, lista = [];
    (manifest.clipes || []).forEach(function (c) {
      var idn = idents.de(c);
      if (vistosId[idn]) { return; }
      vistosId[idn] = true;
      lista.push({ c: c, ident: idn });
    });

    var btn = h("button", "fx-btn-continua", "");
    function contagem() {
      var nFala = 0;
      lista.forEach(function (it) { if (marcas[it.ident]) { nFala++; } });
      var nMov = lista.length - nFala;
      if (nMov === 0 && !opts.somenteMarcar) {
        btn.setAttribute("disabled", "1");
        btn.textContent = "Tudo marcado como fala — nada pra decupar movimento";
      } else {
        btn.removeAttribute("disabled");
        btn.textContent = opts.somenteMarcar ? "Concluir marcação" : opts.rotuloBtn
          ? opts.rotuloBtn({ nMov: nMov, nFala: nFala })
          : "Continuar → decupar movimento (" + nMov + " arquivo" + (nMov === 1 ? "" : "s") +
            ", " + (nFala ? nFala + " de fala separado" + (nFala === 1 ? "" : "s") : "nenhum de fala") + ")";
      }
      return { nMov: nMov, nFala: nFala };
    }

    var celPorBase = {};   // basename -> [thumbs] (sprites antigos chegam por basename)
    var celPorId = {};     // identidade do card -> [thumbs] (miniatura leve)
    lista.forEach(function (it) {
      var card = h("div", "fx-arq" + (marcas[it.ident] ? " marcado" : ""));
      var nomeArq = String(it.c.original || "").replace(/\\/g, "/").split("/").pop();
      var thumb = h("div", "fx-arq-thumb", nomeArq);
      card.appendChild(thumb);
      card.appendChild(h("div", "fx-arq-nm", it.ident + " · " + fmtDurArq(it.c)));
      var tg = h("button", "fx-arq-fala",
        marcas[it.ident] ? "🎤 É fala — não picotar ✓" : "🎤 marcar como fala");
      tg.addEventListener("click", function () {
        var on = !marcas[it.ident];
        marcas[it.ident] = on;
        if (!marcarFala(it.ident, on)) { marcas[it.ident] = !on; return; }
        card.classList.toggle("marcado", on);
        tg.textContent = on ? "🎤 É fala — não picotar ✓" : "🎤 marcar como fala";
        contagem();
      });
      card.appendChild(tg);
      var base = _falaBase(it.c.original);
      (celPorBase[base] = celPorBase[base] || []).push(thumb);
      (celPorId[it.ident] = celPorId[it.ident] || []).push(thumb);
      if (String(it.c.id) !== it.ident) { (celPorId[String(it.c.id)] = celPorId[String(it.c.id)] || []).push(thumb); }
      cards.appendChild(card);
    });
    contagem();

    btn.addEventListener("click", function () {
      var cts = contagem();
      if (!cts.nMov && !opts.somenteMarcar) { return; }
      // Concluir o passo vale mesmo quando nenhum arquivo foi marcado: o
      // briefing guarda só a referência; o mapa continua em falas_marcadas.
      if (briefing && briefing.responder) {
        try { briefing.responder("falasMarcadas", marcas); if (VIBE.briefingUI) { VIBE.briefingUI.render(); } }
        catch (eB) { ui.toast(erroLeigo(eB), "erro"); return; }
      }
      // exclusão CONCRETA: o manifest que alimenta o picotador de movimento
      // sai daqui SEM os arquivos de fala — eles nunca viram takes de movimento
      var man2 = {}; for (var k in manifest) { if (manifest.hasOwnProperty(k)) { man2[k] = manifest[k]; } }
      man2.clipes = (manifest.clipes || []).filter(function (c) { return !marcas[idents.de(c)]; });
      aoContinuar(man2, cts.nFala);
    });
    host.appendChild(btn);
    host.appendChild(ui.botao("‹ voltar", { classe: "sec",
      onClick: opts.aoVoltar || function () { renderDecupar(host); } }));

    // thumbs: fonte A (sprites de decupagem de movimento já feita — re-decupar)
    var mov = _falaMovManifest();
    if (mov && mov.manifest && (mov.manifest.takes || []).length) {
      var takesSp = (mov.manifest.takes || []).concat(mov.manifest.lixo || []);
      var vistoSp = {};
      takesSp.forEach(function (t) {
        if (!t.sprite) { return; }
        var src = _falaBase(t.src);
        if (vistoSp[src]) { return; }
        vistoSp[src] = true;
        var identSp = idents.de({ original: t.src });
        var alvosSp = celPorId[identSp] || [];
        if (!alvosSp.length && (celPorBase[src] || []).length === 1) { alvosSp = celPorBase[src]; }
        if (alvosSp.length !== 1) { return; }
        alvosSp.forEach(function (el) {
          el.textContent = "";
          el.style.backgroundImage =
            "url('file:///" + env.join(mov.pasta, t.sprite).replace(/\\/g, "/").replace(/'/g, "%27") + "')";
        });
      });
      return;
    }
    // fonte B — fix 2026-07-11 (bug "sem thumbnail", formatura exemplo):
    // miniatura LEVE de 1 frame por arquivo (seek rápido, cache _1f.jpg).
    // O tile de 12 frames lia o arquivo 4K INTEIRO por thumb — num projeto
    // virgem (passo 1 antes dos proxies/decupagem) os cards ficavam vazios
    // por minutos; e se a ponte estava ocupada, o erro era engolido e a
    // thumb nunca chegava. Agora: leve + tenta de novo quando a ponte libera.
    var pastaTh = ponte.pastaTrabalho();
    var manifestPathTh = null;
    try { manifestPathTh = ponte.gravarTmp("manifest_falas_passo1.json", JSON.stringify(manifest)); }
    catch (eGrav) { ui.toast("não consegui preparar as vinhetas — confira espaço em disco.", "erro"); }
    function aplicarThumb(o) {
      if (!o || !o.png || !cards.isConnected) { return; }
      (celPorId[String(o.id)] || []).forEach(function (el) {
        el.textContent = "";
        el.style.backgroundImage =
          "url('file:///" + env.join(pastaTh, o.png).replace(/\\/g, "/").replace(/'/g, "%27") + "')";
        el.style.backgroundSize = "cover";        // 1 frame — não é sprite 4x3
        el.style.backgroundPosition = "center";
      });
    }
    var tentativasTh = 0;
    function gerarThumbs() {
      if (!manifestPathTh) { return; }
      if (!cards.isConnected || !document.body.contains(cards)) { return; }
      tentativasTh++;
      ponte.rodarPython(ponte.BRAIN + "/visao/thumbs_brutos.py",
        [manifestPathTh, pastaTh, "--n", "1", "--cell", "320"],
        function () {}, {
          mock: { passos: ["gerando vinhetas", "pronto"], msTotal: 600, linhas: [] },
          aoLinha: { THUMB: aplicarThumb }
        }).then(function () {}, function () {
          // ponte ocupada (1 processamento por vez) ou tropeço: tenta de novo
          // em 8 s enquanto o passo 1 ainda estiver na tela (o placeholder
          // fica; nenhum erro técnico aparece — o card nunca quebra)
          if (tentativasTh < 4 && cards.isConnected && document.body.contains(cards)) {
            setTimeout(gerarThumbs, 8000 * Math.pow(2, tentativasTh - 1));
          }
        });
    }
    gerarThumbs();
  }

  // ================================================================
  //  CORRENTE: proxies → decupagem sozinha (spec 2026-07-11, APROVADA)
  //  Toggle lembrado; a corrente SÓ dispara quando o ÚLTIMO proxy termina
  //  (nada em paralelo com o AME) e roda EM SEQUÊNCIA: fala (🎤) → movimento.
  //  Falha parcial nunca trava: segue com os prontos + verdade no final + ⟳.
  // ================================================================
  function correnteCfg() {
    try { return (ponte.lerMemoria() || {}).corrente || {}; } catch (e) { return {}; }
  }
  function correnteLigada() { return correnteCfg().ligado === true; }
  function salvarCorrente(patch) {
    try { ponte.salvarMemoria({ corrente: patch }); }
    catch (e) { ui.toast("Não consegui salvar o acompanhamento automático — confira se o projeto está salvo.", "erro"); }
  }
  var _filaCorrente = null, _filaProcessoId = null, _cancelarFilaId = null, _cancelamentoExplicito = false, _falhasRetry = null;
  var _continuarFilaCorrente = null;
  var _filaPesadosAguardando = {}, _filaPesadosLigada = false;
  function cancelarSePedido(idFila) {
    if (idFila && _cancelarFilaId === idFila) { throw CANCELADO; }
  }
  function acompanharPesadosNaFila() {
    if (_filaPesadosLigada || !fila || !fila.assinar) { return; }
    _filaPesadosLigada = true;
    fila.assinar(function (lista) {
      for (var id in _filaPesadosAguardando) {
        if (!_filaPesadosAguardando.hasOwnProperty(id)) { continue; }
        var achado = null;
        for (var i = 0; i < lista.length; i++) {
          if (lista[i].id === id) { achado = lista[i]; break; }
        }
        if (!achado) { delete _filaPesadosAguardando[id]; continue; }
        if (achado.estado === "rodando") {
          var iniciar = _filaPesadosAguardando[id];
          delete _filaPesadosAguardando[id];
          (function (fn, ident) { setTimeout(function () { fn(ident); }, 0); }(iniciar, id));
        } else if (achado.estado === "cancelado" || achado.estado === "falha" || achado.estado === "interrompido") {
          delete _filaPesadosAguardando[id];
        }
      }
    });
  }
  function registrarPesado(dados, iniciar) {
    if (!fila || !fila.registrar) { iniciar(null); return null; }
    acompanharPesadosNaFila();
    var trab = fila.registrar(dados);
    if (trab && trab.estado === "rodando") {
      setTimeout(function () { iniciar(trab.id); }, 0);
    } else if (trab) {
      _filaPesadosAguardando[trab.id] = iniciar;
      ui.toast("Este trabalho entrou na fila; começo assim que o anterior terminar.", "info");
    }
    return trab;
  }
  function registrarFilaCorrente(pend) {
    if (!fila || !pend) { return null; }
    var quando = pend.quando || Date.now();
    var base = "corrente-" + String(quando);
    var ctx = {
      quando: quando,
      proxies: base + "-proxies",
      transcricao: pend.nFala > 0 ? base + "-transcricao" : null,
      movimento: pend.nMov > 0 ? base + "-movimento" : null
    };
    var existentes = {}, atuais = fila.listar();
    for (var i = 0; i < atuais.length; i++) { existentes[atuais[i].id] = true; }
    if (!existentes[ctx.proxies]) {
      fila.registrar({ id: ctx.proxies, tipo: "proxies", origem: "corrente",
        rotulo: "acompanhando proxies", progresso: { feito: 0, total: (pend.nMov || 0) + (pend.nFala || 0) } });
    }
    if (ctx.transcricao && !existentes[ctx.transcricao]) {
      fila.registrar({ id: ctx.transcricao, tipo: "transcricao", origem: "corrente",
        rotulo: "fala esperando os proxies", progresso: { feito: 0, total: pend.nFala } });
    }
    if (ctx.movimento && !existentes[ctx.movimento]) {
      fila.registrar({ id: ctx.movimento, tipo: "movimento", origem: "corrente",
        rotulo: "movimento esperando os proxies", progresso: { feito: 0, total: pend.nMov } });
    }
    _filaCorrente = ctx;
    return ctx;
  }
  function contextoFilaCorrente() {
    return _filaCorrente || registrarFilaCorrente(correnteCfg().pendente);
  }
  function encerrarProxiesNaFila(ctx, estadoProx) {
    if (!fila || !ctx || !ctx.proxies) { return; }
    var faltam = Number(estadoProx && estadoProx.semProxy) || 0;
    if (faltam > 0) {
      fila.falhar(ctx.proxies, faltam + (faltam === 1 ? " proxy ainda n\u00e3o ficou pronto. " : " proxies ainda n\u00e3o ficaram prontos. ") +
        "Continuei s\u00f3 com o que estava pronto.");
    } else {
      fila.concluir(ctx.proxies);
    }
  }
  function fmtDoSetup() {
    var s = est.dados().setup || {};
    return { w: s.w, h: s.h, fps: s.fps };
  }
  // divide o manifest pela marcação 🎤 do passo 1 (mesma identidade das 2 telas)
  function dividirPorFala(manifest) {
    var idents = _falaIdents(manifest.clipes || []);
    var marcas = falasMarcadas();
    var fala = [], mov = [];
    (manifest.clipes || []).forEach(function (c) {
      (marcas[idents.de(c)] ? fala : mov).push(c);
    });
    function com(clipes) {
      var m2 = {}; for (var k in manifest) { if (manifest.hasOwnProperty(k)) { m2[k] = manifest[k]; } }
      m2.clipes = clipes; return m2;
    }
    return { fala: com(fala), mov: com(mov), nFala: fala.length, nMov: mov.length };
  }
  // toggle lembrado (memória do projeto, padrão da casa últimos-ajustes)
  function correnteToggle(aoMudar) {
    var tg = ui.toggle("Decupar o movimento sozinho conforme os proxies ficam prontos", correnteLigada());
    var input = tg.querySelector("input");
    if (input) {
      input.addEventListener("change", function () {
        salvarCorrente({ ligado: input.checked });
        if (aoMudar) { aoMudar(input.checked); }
      });
    }
    return tg;
  }
  // pré-voo honesto: os números REAIS do que a corrente fará
  function correntePrevoo(nProxies, nFala, nMov) {
    return nProxies + " arquivo" + (nProxies === 1 ? "" : "s") + " → proxies; depois, sozinho: " +
      (nFala ? nFala + " de fala (transcrição) + " : "") +
      nMov + " de movimento";
  }

  function progressoDecupagem(tipo, idFila, progLocal) {
    return {
      set: function (k, n, r) {
        if (progLocal && progLocal.set) { progLocal.set(k, n, r); }
        var rotulo = (tipo === "fala" ? "transcrevendo" : "decupando movimento") + " (" + k + "/" + n + ")";
        est.acao((tipo === "fala" ? "transcrevendo fala" : "decupando movimento") + "… " + (r || (k + "/" + n)));
        if (fila && idFila) {
          var dados = { rotulo: rotulo };
          // Linhas PROGRESS com rotulo pertencem a etapa atual. O movimento
          // antigo, sem rotulo, continua usando a regua por arquivo.
          if (r) { dados.feito = k; dados.total = n; dados.etapa = r; }
          else if (tipo !== "movimento") { dados.feito = k; dados.total = n; }
          fila.atualizar(idFila, dados);
        }
      },
      mostrar: function (visivel) {
        if (progLocal && progLocal.mostrar) { progLocal.mostrar(visivel); }
      }
    };
  }

  // roda 1 decupagem SEM ninguém na frente da tela (a corrente): sem pergunta
  // de re-decupar (guarda-corpo: pula com aviso), progresso na faixa de status,
  // falha vira TEXTO no retorno (a corrente nunca fica esperando resposta).
  function rodarDecupagemAuto(tipo, manifest, abrir, forcar, falhasFinais) {
    var rot = tipo === "fala" ? "fala" : "movimento";
    var ctxFila = contextoFilaCorrente();
    var idFila = ctxFila ? (tipo === "fala" ? ctxFila.transcricao : ctxFila.movimento) : null;
    if (idFila && _cancelarFilaId === idFila) {
      _cancelarFilaId = null;
      if (fila) { fila.cancelar(idFila); }
      return Promise.resolve({ cancelado: true, txt: "decupagem de " + rot + " cancelada" });
    }
    function concluirSemRodar(txt) {
      if (fila && idFila) {
        fila.atualizar(idFila, { feito: 0, total: 0, rotulo: txt });
        fila.concluir(idFila);
      }
    }
    var dec = (ponte.lerMemoria() || {}).decupagens || {};
    if (!forcar && (tipo === "fala" ? dec.fala : dec.movimento)) {
      concluirSemRodar("decupagem de " + rot + " já existia");
      return Promise.resolve({ pulado: true,
        txt: "a decupagem de " + rot + " já existia — não decupei por cima" });
    }
    if (!(manifest.clipes || []).length) {
      if (falhasFinais && falhasFinais.length) {
        if (fila && idFila) {
          fila.falhar(idFila, falhasFinais.length + (falhasFinais.length === 1 ? " ficou de fora" : " ficaram de fora") +
            " (sem proxy) — nada foi analisado");
        }
        return Promise.resolve({ falhou: true,
          txt: tipo === "fala" ? "nenhum arquivo de fala tinha proxy pronto" : "nenhum arquivo de movimento tinha proxy pronto" });
      }
      concluirSemRodar("nenhum arquivo para decupar " + rot);
      return Promise.resolve({ pulado: true,
        txt: (tipo === "fala" ? "nenhum arquivo marcado como fala" : "nenhum arquivo de movimento") });
    }
    var progFaixa = progressoDecupagem(tipo, idFila, null);
    if (fila && idFila) {
      if (tipo === "movimento") {
        fila.registrar({ id: idFila, tipo: "movimento", origem: "corrente", rotulo: "decupando movimento",
          progresso: { feito: 0, total: (manifest.clipes || []).length }, itens: itensFilaMovimento(manifest) });
      } else {
        fila.atualizar(idFila, { feito: 0, total: (manifest.clipes || []).length, rotulo: "transcrevendo" });
      }
    }
    var hooksFila = tipo === "movimento" && fila && idFila ? {
      fonte: function (o) { fila.atualizarItem(idFila, o); },
      cand: function () {}
    } : null;
    _filaProcessoId = idFila;
    var projetoTrabalho = null;
    return capturarIdentidadeProjeto().then(function (projeto) {
      projetoTrabalho = projeto;
      return rodarDecupagem(tipo, manifest, "", false, progFaixa, hooksFila);
    }).then(function (resumo) {
      if (resumo === CANCELADO) {
        _filaProcessoId = null;
        _cancelarFilaId = null;
        if (fila && idFila) { fila.cancelar(idFila); }
        return { cancelado: true, txt: "decupagem de " + rot + " cancelada" };
      }
      var seqNomeImport = null, entrega = null;
      var erroImport = null, projetoMudou = false;
      return projetoDoTrabalhoContinuaAtivo(projetoTrabalho)
        .then(function (igual) {
          if (!igual) {
            projetoMudou = true;
            guardarResultadoPendente(projetoTrabalho, { acao: "xml", dados: { xml: resumo.xml,
              tipo: tipo, resumo: resumo.resumo, avisos: resumo.avisos || [] } });
            return null;
          }
          entrega = validarEntregaDecupagem(tipo, resumo);
          return ponte.importarXml(entrega.xml, !!abrir);
        })
        .then(function (nomeSeq) {
          if (projetoMudou) { return null; }
          try { seqNomeImport = validarSequenciaImportada(tipo, nomeSeq); }
          catch (eSeq) { erroImport = eSeq; return null; }
          return Promise.resolve(ponte.anexarProxiesDaColeta(manifest)).then(function () {}, function () {});
        }, function (eImport) { erroImport = eImport; return null; })
        .then(function () {
           _filaProcessoId = null;
           if (projetoMudou) {
             if (fila && idFila) { fila.falhar(idFila, "O resultado ficou pronto para outro projeto aberto anteriormente."); }
             return { pendente: true, txt: "resultado pronto para " + (projetoTrabalho.nome || "o projeto anterior") };
           }
           if (erroImport) {
             if (entrega) {
               var recuperarImportacao = function () {
                 return projetoDoTrabalhoContinuaAtivo(projetoTrabalho).then(function (igual) {
                   if (!igual) { mostrarProjetoTrocado(projetoTrabalho); return false; }
                   return ponte.importarXml(entrega.xml, !!abrir);
                 }).then(function (nomeImportado) {
                   if (nomeImportado === false) { return false; }
                   nomeImportado = validarSequenciaImportada(tipo, nomeImportado);
                   var anexarDepois = ponte.anexarProxiesDaColeta ? ponte.anexarProxiesDaColeta(manifest) : null;
                   return Promise.resolve(anexarDepois).then(function () {}, function () {}).then(function () {
                     marcarDecuparSeCompleto();
                     notificarDecupagemAtualizada(tipo, entrega, nomeImportado);
                     removerReimportacaoFila(idFila);
                     if (fila && idFila && fila.resolverFalha) { fila.resolverFalha(idFila); }
                     return true;
                   });
                 })["catch"](function () { return false; });
               };
               registrarReimportacaoFila(idFila, recuperarImportacao);
               if (fila && idFila) {
                 fila.atualizar(idFila, { etapa: FALHA_IMPORT_PENDENTE });
                 fila.falhar(idFila, FALHA_IMPORT_PENDENTE);
               }
             } else if (fila && idFila) {
               fila.falhar(idFila, "A análise terminou sem uma entrega válida: " + erroLeigo(erroImport));
             }
             return { falhou: true, txt: "a análise terminou, mas a importação do XML falhou — tente importar de novo" };
           }
           if (idFila && _cancelarFilaId === idFila) {
            _cancelarFilaId = null;
            if (fila) { fila.cancelar(idFila); }
            return { cancelado: true, txt: "decupagem de " + rot + " cancelada" };
          }
          marcarDecuparSeCompleto();
          notificarDecupagemAtualizada(tipo, entrega, seqNomeImport);
          var txt = textoResumoDecupagem(resumo.resumo, tipo, seqNomeImport);
          est.acao(txt.status);
          if (fila && idFila) {
            if (falhasFinais && falhasFinais.length) {
              fila.falhar(idFila, falhasFinais.length + (falhasFinais.length === 1 ? " ficou de fora" : " ficaram de fora") +
                " (sem proxy) — resto pronto");
            } else { fila.concluir(idFila); }
          }
          return { txt: (tipo === "fala"
            ? (resumo.resumo && resumo.resumo.ouro ? resumo.resumo.ouro.takes : 0) + " fala(s) transcrita(s) e escolhida(s)"
            : txt.status) };
        });
    }, function (e) {
      _filaProcessoId = null;
      if (e === CANCELADO || (idFila && _cancelarFilaId === idFila)) {
        _cancelarFilaId = null;
        if (fila && idFila) { fila.cancelar(idFila); }
        return { cancelado: true, txt: "decupagem de " + rot + " cancelada" };
      }
      if (fila && idFila) { fila.falhar(idFila, "Não consegui concluir a decupagem de " + rot + ": " + erroLeigo(e)); }
      return { falhou: true, txt: "a decupagem de " + rot + " não completou: " + erroLeigo(e) };
    });
  }
  // espera o painel desocupar (ex.: vinhetas do passo 1 ainda rodando) — a
  // corrente nunca roda 2 processos pesados ao mesmo tempo.
  function esperarPonteLivre(maxMs) {
    var t0 = Date.now();
    return new Promise(function (resolve) {
      (function tick() {
        if (!ponte.ocupado || !ponte.ocupado() || Date.now() - t0 > (maxMs || 120000)) { resolve(); return; }
        setTimeout(tick, 1500);
      })();
    });
  }

  var _correnteViva = false, _correnteToken = 0;
  var _ultimoEstadoVigia = null, _ouvintesVigia = [];
  var _checarVigiaAgora = null, _continuarVigia = null, _pararVigia = null;

  function copiarEstadoVigia(base, extras) {
    var d = {}, k;
    for (k in (base || {})) { if (base.hasOwnProperty(k)) { d[k] = base[k]; } }
    for (k in (extras || {})) { if (extras.hasOwnProperty(k)) { d[k] = extras[k]; } }
    return d;
  }
  function assinarEstadoVigia(fn) {
    if (typeof fn !== "function") { return function () {}; }
    _ouvintesVigia.push(fn);
    return function () {
      var i = _ouvintesVigia.indexOf(fn);
      if (i >= 0) { _ouvintesVigia.splice(i, 1); }
    };
  }
  function publicarEstadoVigia(d) {
    _ultimoEstadoVigia = d;
    for (var i = 0; i < _ouvintesVigia.length; i++) {
      try { _ouvintesVigia[i](d); } catch (e) {}
    }
  }
  function pararVigiaAtual(cancelarAnalise) {
    if (_pararVigia) { _pararVigia(cancelarAnalise === true); }
  }

  function analisarMovimentoDisponivel(manifest, alvo, total, ctxFila) {
    var mov = dividirPorFala(manifest).mov;
    mov = separarComProxy(mov).manifest;
    if (!(mov.clipes || []).length) { return Promise.resolve(); }
    var pasta = ponte.pastaTrabalho();
    var manifestPath = ponte.gravarTmp("manifest_vigia.json", JSON.stringify(mov));
    var args = [manifestPath, pasta, "--ordem", ordemConfig(), "--manter-sprites", "1", "--somente-analise"];
    if (fila && ctxFila) {
      fila.atualizar(ctxFila.proxies, { feito: alvo, total: total,
        rotulo: "analisando movimento (" + alvo + "/" + total + ") \u00b7 o resto entra conforme os proxies ficam prontos" });
    }
    est.acao("analisando movimento " + alvo + "/" + total + " \u00b7 aguardando os outros proxies");
    return esperarPonteLivre().then(function () {
      return ponte.rodarPython(ponte.BRAIN + "/decupar_pipeline.py", args, function () {}, {
        mock: { passos: ["analisando movimento", "guardando an\u00e1lise"], msTotal: 700,
          ultimaJson: { analisadas: (mov.clipes || []).length } }
      });
    });
  }

  // Excecao consciente ao dono-da-tela: a corrente armada continua vigiando a
  // bin mesmo ao trocar de view. A tela so assina o estado; a assinatura morre
  // pelo isConnected. O intervalo morre ao concluir, cancelar ou falhar 5 vezes.
  function armarCorrente(origem, fmt, retryNomes) {
    if (_correnteViva) { if (_checarVigiaAgora) { _checarVigiaAgora(); } return; }
    var ctxFila = registrarFilaCorrente(correnteCfg().pendente);
    _correnteViva = true;
    var meuToken = ++_correnteToken;   // identidade desta corrida: closures async de um vigia antigo não mexem no novo
    var fim = false, timer = null, falhasSeguidas = 0, checando = false, onVisibilidade = null;
    var anterior = null, analisados = 0, analisando = false;
    var ultimaMudanca = Date.now(), estadoBin = null, finalizarPendente = false, cancelado = false;

    function limpar() {
      if (timer) { clearInterval(timer); timer = null; }
      if (onVisibilidade) { document.removeEventListener("visibilitychange", onVisibilidade); onVisibilidade = null; }
      _checarVigiaAgora = null; _continuarVigia = null;
      // _pararVigia sobrevive de propósito: se o editor desligar o interruptor na
      // janela entre "todos os proxies prontos" e a decupagem final rodar, ainda dá
      // pra cancelar (senão a decupagem rodava mesmo com o interruptor desligado).
    }
    function abortar(msg) {
      if (fim) { return; }
      fim = true; limpar(); _correnteViva = false; _pararVigia = null;
      if (fila && ctxFila) { fila.falhar(ctxFila.proxies, msg, true); }
      ui.toast(msg, "erro");
    }
    function disparar(parcial) {
      if (fim) { return; }
      if (analisando) { finalizarPendente = parcial ? "parcial" : "total"; return; }
      fim = true; limpar();
      ponte.coletarManifestBin(origem.binNodeId, fmt).then(function (mf) {
        if (meuToken !== _correnteToken) { return; }   // outro vigia j\u00e1 assumiu: n\u00e3o toco nos globais dele
        if (cancelado) { _correnteViva = false; _pararVigia = null; return; }
        // MESMO GATE dos caminhos frescos (bloquearOriginaisDuvidosos): a corrente
        // roda sozinha, sem ningu\u00e9m na frente da tela pra confirmar \u2014 original
        // duvidoso nunca pode passar batido aqui (sem host pra abrir o cart\u00e3o de
        // aviso, ent\u00e3o aborta com toast em vez de bloquear a UI).
        if (originaisDuvidosos(mf).length) {
          _correnteViva = false; _pararVigia = null;
          if (fila && ctxFila) { fila.falhar(ctxFila.proxies, "original n\u00e3o confirmado \u2014 desligue 'usar proxies' no Premiere e rode de novo", true); }
          ui.toast("O acompanhamento automático parou: o original n\u00e3o foi confirmado. Desligue 'usar proxies' no Premiere e tente de novo.", "erro");
          return;
        }
        _pararVigia = null;   // a janela de cancelar pelo interruptor fechou: a decupagem final vai rodar
        encerrarProxiesNaFila(ctxFila, estadoBin);
        rodarCorrente(mf, estadoBin, retryNomes);
      }, function (e) {
        if (meuToken !== _correnteToken) { return; }
        _correnteViva = false; _pararVigia = null;
        if (fila && ctxFila) { fila.falhar(ctxFila.proxies, "N\u00e3o consegui reler os brutos: " + erroLeigo(e), true); }
        ui.toast("O acompanhamento automático parou: n\u00e3o consegui reler a pasta dos brutos (" + erroLeigo(e) + ").", "erro");
      });
    }
    function analisar(alvo) {
      if (analisando || fim) { return; }
      analisando = true;
      publicarEstadoVigia(copiarEstadoVigia(estadoBin, { analisando: true, analisados: analisados }));
      ponte.coletarManifestBin(origem.binNodeId, fmt).then(function (mf) {
        return analisarMovimentoDisponivel(mf, alvo, estadoBin.total, ctxFila);
      }).then(function () {
        analisando = false; analisados = Math.max(analisados, alvo);
        if (finalizarPendente) { disparar(finalizarPendente === "parcial"); return; }
        checar();
      }, function (e) {
        analisando = false;
        if (e === CANCELADO) { return; }
        if (fila && ctxFila) {
          fila.atualizar(ctxFila.proxies, { feito: estadoBin.comProxy, total: estadoBin.total,
            rotulo: "n\u00e3o consegui analisar agora \u00b7 continuo acompanhando os proxies" });
        }
        publicarEstadoVigia(copiarEstadoVigia(estadoBin, { analisando: false, analisados: analisados }));
      });
    }
    function checar() {
      if (fim || checando || document.hidden) { return; }
      checando = true;
      ponte.proxies.varrer(origem.binNodeId).then(function (r) {
        checando = false;
        if (fim) { return; }
        falhasSeguidas = 0;
        var d = vigiaProxy.decidir(r, anterior, analisados, analisando, Date.now(), ultimaMudanca, 60000);
        if (d.mudou) { ultimaMudanca = Date.now(); }
        anterior = d; estadoBin = d;
        d.analisando = analisando;
        publicarEstadoVigia(d);
        if (fila && ctxFila && !analisando) {
          fila.atualizar(ctxFila.proxies, { feito: d.comProxy, total: d.total,
            rotulo: d.comProxy
              ? "acompanhando proxies (" + d.comProxy + "/" + d.total + ") \u00b7 movimento analisado: " + analisados
              : "esperando os proxies criados pelo Premiere" });
        }
        if (d.acao === "analisar") { analisar(d.comProxy); return; }
        if (d.acao === "finalizar") { disparar(false); return; }
        est.acao("proxies " + d.comProxy + "/" + d.total + " \u00b7 acompanhamento ativo");
      }, function () {
        checando = false; falhasSeguidas++;
        if (falhasSeguidas >= 5) { abortar("N\u00e3o consegui mais conferir a pasta dos brutos \u2014 o acompanhamento parou. Os proxies prontos continuam valendo."); }
      });
    }

    _checarVigiaAgora = checar;
    _continuarVigia = function () {
      if (!estadoBin || !estadoBin.comProxy) { return false; }
      disparar(true); return true;
    };
    _pararVigia = function (cancelarAnalise) {
      cancelado = true;   // marca ANTES do guard: cobre o caso da decupagem final já ter disparado
      if (fim) { if (cancelarAnalise) { ponte.cancelar(); } _correnteViva = false; _pararVigia = null; return; }
      fim = true; limpar(); _correnteViva = false;
      if (cancelarAnalise && analisando) { ponte.cancelar(); }
      salvarCorrente({ pendente: null });
      _pararVigia = null;
    };
    onVisibilidade = function () { if (!document.hidden && !fim) { checar(); } };
    document.addEventListener("visibilitychange", onVisibilidade);
    timer = setInterval(function () { if (!document.hidden) { checar(); } }, 15000);
    checar();
  }

  // a corrente em si: fala (🎤) → movimento, em SEQUÊNCIA, com verdade no final
  function rodarCorrente(manifest, estadoProx, retryNomes) {
    var ctxFila = registrarFilaCorrente(correnteCfg().pendente) || _filaCorrente;
    encerrarProxiesNaFila(ctxFila, estadoProx);
    var d = dividirPorFala(manifest);
    var falaProtegida = separarComProxy(d.fala);
    var falaRodar = falaProtegida.manifest, semProxyFala = falaProtegida.semProxy;
    var movRodar = d.mov;
    var forcar = false;
    if (retryNomes && retryNomes.length) {
      // ⟳: roda de novo SÓ os que falharam da vez anterior
      var mMov = {}; for (var k in d.mov) { if (d.mov.hasOwnProperty(k)) { mMov[k] = d.mov[k]; } }
      mMov.clipes = (d.mov.clipes || []).filter(function (c) { return retryNomes.indexOf(c.nome) >= 0; });
      movRodar = mMov;
      forcar = true;   // a decupagem "já existe" — é exatamente o retry dos que faltaram
    }
    // GATE anti-originais (11/jul): a corrente roda SOZINHA — sem ninguém na
    // frente da tela, NUNCA analisa originais. Sem proxy depois da fila drenar
    // = o arquivo fica DE FORA, com a verdade no retorno e ⟳ pra completar.
    // (Antes: se TODOS estavam sem proxy, "parcial" era false e a corrente
    // caía nos originais 4K em silêncio — foi isso que travou o PC do editor.)
    var semProxy = (movRodar.clipes || []).filter(function (c) { return !c.proxy; })
      .map(function (c) { return c.nome; });
    if (semProxy.length) {
      var mOk = {}; for (var k2 in movRodar) { if (movRodar.hasOwnProperty(k2)) { mOk[k2] = movRodar[k2]; } }
      mOk.clipes = (movRodar.clipes || []).filter(function (c) { return !!c.proxy; });
      movRodar = mOk;
    }
    var intencaoBase = { quando: (ctxFila && ctxFila.quando) || Date.now(), nFala: d.nFala,
      nMov: d.nMov, retry: retryNomes || null, elo: retryNomes && retryNomes.length ? "movimento" : (d.nFala ? "fala" : "movimento") };
    salvarCorrente({ pendente: intencaoBase });
    var partes = [], interrompida = false, falhouCorrente = false;
    if (estadoProx && estadoProx.total) {
      partes.push(estadoProx.comProxy + "/" + estadoProx.total + " proxies prontos");
    }
    esperarPonteLivre()
      .then(function () {
        if (!d.nFala || retryNomes) {
          if (fila && ctxFila && ctxFila.transcricao) { fila.concluir(ctxFila.transcricao); }
          return null;
        }
        salvarCorrente({ pendente: { quando: intencaoBase.quando, nFala: d.nFala, nMov: d.nMov,
          retry: retryNomes || null, elo: "fala" } });
        return rodarDecupagemAuto("fala", falaRodar, false, false, semProxyFala).then(function (r) {
          partes.push(r.txt);
          if (semProxyFala.length && falaRodar.clipes.length) {
            partes.push(semProxyFala.length + (semProxyFala.length === 1 ? " fala ficou de fora" : " falas ficaram de fora") +
              " porque ainda estão sem proxy");
          }
          interrompida = !!r.cancelado; falhouCorrente = !!r.falhou;
        });
      })
      .then(function () {
        if (interrompida || falhouCorrente) { return null; }
        _falhasRetry = semProxy.length ? semProxy.slice() : null;
        salvarCorrente({ pendente: { quando: intencaoBase.quando, nFala: d.nFala, nMov: d.nMov,
          retry: retryNomes || null, elo: "movimento" } });
        return rodarDecupagemAuto("movimento", movRodar, true, forcar, semProxy).then(function (r) {
          partes.push(r.txt); interrompida = !!r.cancelado; falhouCorrente = !!r.falhou;
        });
      })
      .then(function () {
        if (falhouCorrente) {
          if (fila && ctxFila) {
            if (ctxFila.transcricao) { fila.descartar(ctxFila.transcricao); }
            if (ctxFila.movimento) { fila.descartar(ctxFila.movimento); }
          }
          _correnteViva = false; _continuarFilaCorrente = null; _filaCorrente = null;
          ui.toast("A decupagem automática parou porque a importação falhou. Tente importar o XML de novo.", "erro");
          return;
        }
        if (interrompida) {
          var manterRetomada = !_cancelamentoExplicito;
          _cancelamentoExplicito = false;
          _correnteViva = false;
          var temProximo = false, atuais = fila ? fila.listar() : [];
          for (var q = 0; q < atuais.length; q++) { if (atuais[q].estado === "na_fila") { temProximo = true; break; } }
          if (temProximo && manterRetomada) {
            var pendContinuar = { quando: ctxFila && ctxFila.quando, nFala: d.nFala, nMov: d.nMov,
              retry: retryNomes || null, continuar: true };
            salvarCorrente({ pendente: pendContinuar });
            _continuarFilaCorrente = function () {
              _continuarFilaCorrente = null; _correnteViva = true;
              rodarCorrente(manifest, estadoProx, retryNomes);
            };
          } else { salvarCorrente({ pendente: manterRetomada ? intencaoBase : null }); }
          return;
        }
        _correnteViva = false;
        _continuarFilaCorrente = null;
        _filaCorrente = null;
        if (semProxy.length) {
          partes.push(semProxy.length + " arquivo" + (semProxy.length > 1 ? "s" : "") + " sem proxy (" +
            semProxy.slice(0, 4).join(", ") + (semProxy.length > 4 ? "…" : "") + ") " +
            (semProxy.length > 1 ? "ficaram" : "ficou") + " de fora — analisar originais é pesado " +
            "(pode travar o PC), então sozinho eu não faço. ⟳ gera os proxies e completo.");
        }
        var texto = partes.join(" · ");
        salvarCorrente({ pendente: null, ultimo: { quando: Date.now(), texto: texto, falhas: semProxy } });
        est.acao("decupagem automática concluída");
        if (VIBE.dock && VIBE.dock.registrarRetorno) { VIBE.dock.registrarRetorno("Decupagem", texto); }
        else { ui.toast(texto, "ok"); }
      }, function (eCorrente) {
        // rede final: qualquer rejeicao nao tratada na cadeia (ex.: gravarTmp/
        // salvarMemoria lancando por disco cheio) NAO pode morrer em silencio —
        // sem isto a corrente ficava _correnteViva=true pra sempre, travada.
        _correnteViva = false; _continuarFilaCorrente = null; _filaCorrente = null;
        ui.toast("A decupagem automática parou: " + erroLeigo(eCorrente) + ".", "erro");
      });
  }

  // ⟳ dos que falharam: re-enfileira os proxies (o AME pula quem já tem) e
  // re-arma a corrente SÓ pros arquivos que ficaram de fora.
  function correnteRetry(falhas) {
    var setup = est.dados().setup || {};
    var origem = setup.origem;
    if (!origem || !origem.binNodeId) {
      VIBE.recusa.avisar("N\u00e3o achei a bin dos brutos \u2014 configure em Come\u00e7ar.",
        { tipo: "erro", destino: "preparar", foco: ".modulo-comecar" });
      return Promise.resolve(false);
    }
    salvarCorrente({ ultimo: null, pendente: { quando: Date.now(), nFala: 0, nMov: falhas.length, retry: falhas.slice() } });
    ui.toast("Acompanhamento reativado para os " + falhas.length + " que faltaram \u2014 crie ou anexe os proxies no Premiere.", "info");
    armarCorrente(origem, fmtDoSetup(), falhas.slice());
    return Promise.resolve(true);
  }

  // O que a fila da aba «Produzir» promete quando o editor manda parar — a
  // MESMA frase no rodapé e no apoio do cartão (wp7a/A5).
  var PARADA_SEGURA_FILA = "a fila para na fronteira segura: o arquivo em " +
    "curso é interrompido e o que já saiu fica salvo";
  // A faixa global só pede ações a este adaptador: cada uma volta pelo caminho
  // original da corrente. Proxies já enfileirados no AME não expõem cancelamento.
  function filaCancelamento(trab) {
    if (VIBE.filaAcoes && VIBE.filaAcoes.cancelamento) {
      var externo = VIBE.filaAcoes.cancelamento(trab);
      if (externo && externo.pode) { return externo; }
    }
    // wp7a/A5: a fila da aba «Produzir» (tipo `producao`) tem dono próprio —
    // produzir-fila.js. Sem este ramo o cartão oferecia «✕ cancelar» e o
    // rodapé, logo abaixo, dizia «não dá pra parar aqui»: dois estados pro
    // MESMO trabalho (gravação de 25/08, frame 00:38:17).
    if (trab && trab.tipo === "producao") {
      return (VIBE.produzirFila && VIBE.produzirFila.cancelar)
        ? { pode: true, texto: PARADA_SEGURA_FILA }
        : { pode: false };
    }
    var ctx = _filaCorrente || contextoFilaCorrente();
    var nosso = ctx && trab && (trab.id === ctx.proxies || trab.id === ctx.transcricao || trab.id === ctx.movimento);
    if (trab && (_filaProcessoId === trab.id || _filaPesadosAguardando[trab.id])) {
      return { pode: true, texto: "Pede para parar este trabalho. A etapa já iniciada termina com segurança; as próximas não começam." };
    }
    return nosso ? { pode: true,
      texto: trab.id === ctx.proxies
        ? "Cancela o acompanhamento e a decupagem autom\u00e1tica; a an\u00e1lise j\u00e1 guardada continua valendo."
        : "O que j\u00e1 ficou pronto fica salvo; o pr\u00f3ximo s\u00f3 roda depois de continuar." } : { pode: false };
  }
  function filaCancelar(trab) {
    if (VIBE.filaAcoes && VIBE.filaAcoes.cancelamento &&
        VIBE.filaAcoes.cancelamento(trab).pode && VIBE.filaAcoes.cancelar) {
      return VIBE.filaAcoes.cancelar(trab);
    }
    // wp7a/A5: nada de uma segunda implementação — o rodapé aperta o MESMO
    // botão do cartão (produzir-fila.cancelar → corrente.cancelar).
    if (trab && trab.tipo === "producao") {
      if (!(VIBE.produzirFila && VIBE.produzirFila.cancelar)) {
        return { parou: false, mensagem: "Este trabalho não expõe uma parada segura." };
      }
      try { VIBE.produzirFila.cancelar(); }
      catch (eFila) { return { parou: false, mensagem: erroLeigo(eFila) }; }
      return { parou: true, mensagem: PARADA_SEGURA_FILA };
    }
    var info = filaCancelamento(trab);
    var ctx = _filaCorrente || contextoFilaCorrente();
    if (!info.pode) { return { parou: false, mensagem: "Este trabalho n\u00e3o exp\u00f5e uma parada segura." }; }
    _cancelarFilaId = trab.id;
    _cancelamentoExplicito = !!(ctx && trab.id !== ctx.proxies &&
      (trab.id === ctx.transcricao || trab.id === ctx.movimento));
    if (_filaPesadosAguardando[trab.id]) {
      delete _filaPesadosAguardando[trab.id];
      if (fila) { fila.descartar(trab.id); }
      _cancelarFilaId = null;
      return { parou: true, mensagem: "Trabalho retirado da fila; os demais continuam." };
    }
    if (ctx && trab.id === ctx.proxies) {
      pararVigiaAtual(true); salvarCorrente({ pendente: null });
      if (fila) {
        fila.cancelar(ctx.proxies);
        [ctx.transcricao, ctx.movimento].forEach(function (id) {
          if (!id) { return; }
          fila.continuar(); fila.cancelar(id);
        });
        fila.continuar();
      }
      _cancelarFilaId = null; _filaCorrente = null;
      return { parou: true, mensagem: "Acompanhamento e decupagem autom\u00e1tica cancelados; a an\u00e1lise j\u00e1 guardada continua valendo." };
    }
    if (_filaProcessoId === trab.id) { ponte.cancelar(); }
    if (fila) { fila.cancelar(trab.id); }
    return { parou: true, mensagem: "Pedido de parada recebido. A etapa atual termina com segurança; as próximas não começam." };
  }
  function filaContinuar(trab) {
    var cfgC = correnteCfg(), pend = cfgC.pendente;
    // O Diretor aguardando nesta mesma pagina ainda tem a closure que o inicia.
    // Nesse caso continuar so precisa despausar a fila; o assinante dispara o
    // executor quando o trabalho vira rodando. Depois de reload a closure nao
    // existe e o reidratar ja transforma o item em interrompido.
    // C8: TODO trabalho pesado que esta pagina mesmo armou continua por aqui —
    // nao so o Diretor. A origem dele e a closure guardada em
    // _filaPesadosAguardando; destravar a fila basta, porque o assinante
    // dispara o inicio quando ele vira "rodando". Sem esta linha, uma
    // transcricao manual que entrou pausada caia no "nao achei de onde este
    // trabalho comecou" mesmo com o painel oferecendo cancelar aquele id.
    if (trab && _filaPesadosAguardando[trab.id]) {
      if (fila) { fila.continuar(); }
      return true;
    }
    // Depois de um reload a closure morreu: o Diretor tem recusa propria (a
    // faixa manda voltar em Montar), entao ele nao pode cair na retomada da
    // corrente automatica logo abaixo.
    if (trab && trab.tipo === "diretor") { return false; }
    if (_continuarFilaCorrente) {
      if (fila) { fila.continuar(); }
      _continuarFilaCorrente(); return true;
    }
    if (!pend || !pend.continuar) { return false; }
    var setup = est.dados().setup || {}, origem = setup.origem;
    if (!origem || !origem.binNodeId) { return false; }
    registrarFilaCorrente(pend);
    if (fila) { fila.continuar(); }
    _correnteViva = true;
    ponte.coletarManifestBin(origem.binNodeId, fmtDoSetup()).then(function (mf) {
      // mesmo gate dos caminhos frescos: retomar não pode pular a confirmação do original
      if (originaisDuvidosos(mf).length) {
        _correnteViva = false; salvarCorrente({ pendente: pend });
        ui.toast("Não retomei: original não confirmado — desligue 'usar proxies' no Premiere e rode de novo.", "erro");
        return;
      }
      rodarCorrente(mf, null, pend.retry || null);
    }, function (e) {
      _correnteViva = false; salvarCorrente({ pendente: pend });
      ui.toast("Não consegui reler a bin dos brutos: " + erroLeigo(e), "erro");
    });
    return true;
  }
  function idsCorrenteRetomavel() {
    var cfgC = correnteCfg(), pend = cfgC.pendente, setup, origem, quando, base, ids = [];
    if (!pend || pend.continuar !== true) { return ids; }
    if (VIBE.portao && VIBE.portao.residuoVencido &&
        VIBE.portao.residuoVencido(pend.quando, Date.now())) { return ids; }
    setup = est.dados().setup || {}; origem = setup.origem;
    quando = Number(pend.quando);
    if (!origem || !origem.binNodeId || !isFinite(quando) || quando <= 0) { return ids; }
    base = "corrente-" + String(quando);
    if (Number(pend.nFala) > 0) { ids.push(base + "-transcricao"); }
    if (Number(pend.nMov) > 0) { ids.push(base + "-movimento"); }
    return ids;
  }
  VIBE.filaFluxos = {
    cancelamento: filaCancelamento,
    cancelar: filaCancelar,
    continuar: filaContinuar,
    // No reload, a memória da fila é só fotografia. A corrente em disco é
    // lida antes da primeira pintura e volta a ser acompanhada em segundo plano.
    sincronizarPreparacao: function () {
      var planoVivo = prepPlanoRelevante(), aguardandoIds = idsCorrenteRetomavel();
      if (planoVivo && planoVivo.destino) { prepAcompanhar(planoVivo, null); }
      return (_prepFilaId || aguardandoIds.length) ?
        { filaId: _prepFilaId, plano: planoVivo, aguardandoIds: aguardandoIds } : null;
    },
    podeReimportar: function (trab) {
      if (!trab) { return false; }
      if (_reimportacoesFila[trab.id]) { return true; }
      // R4: a closure morre no reload, mas a ação DERIVA do persistido
      // (ponteiro na memória + XML no disco) — o botão volta a existir
      return !!(trab.estado === "falha" && trab.erro === FALHA_IMPORT_PENDENTE &&
        reimportacaoDerivada(trab.tipo === "transcricao" ? "fala" : "movimento"));
    },
    reimportar: function (trab) {
      var acao = trab && _reimportacoesFila[trab.id];
      if (!acao && trab && trab.estado === "falha" && trab.erro === FALHA_IMPORT_PENDENTE) {
        acao = reimportacaoDerivada(trab.tipo === "transcricao" ? "fala" : "movimento");
      }
      return acao ? Promise.resolve(acao()) : Promise.resolve(false);
    },
    podeTentarDeNovo: function (trab) {
      var u = correnteCfg().ultimo;
      return !!(trab && ((_falhasRetry || []).length || (u && (u.falhas || []).length)) &&
        (trab.tipo === "movimento" || trab.tipo === "proxies"));
    },
    tentarDeNovo: function () {
      var u = correnteCfg().ultimo;
      var falhas = (_falhasRetry || (u && u.falhas) || []).slice();
      if (!falhas.length) { return false; }
      return correnteRetry(falhas).then(function (ok) {
        if (ok) { _falhasRetry = null; }
        return ok;
      });
    },
    dispensarFalha: function () {
      _falhasRetry = null; salvarCorrente({ ultimo: null });
      if (est && est.dispensarFalha) { est.dispensarFalha(); }
      return true;
    }
  };

  // Retomada: a intenção fica na memória, mas a CONTAGEM sempre vem da bin —
  // por isso reabrir o painel não perde nada. Se ainda falta proxy, o vigia volta
  // a vigiar sozinho. Se o editor terminou os proxies com o painel FECHADO, a
  // decupagem é pesada e ele está aqui agora: PERGUNTA antes de sair rodando.
  var _retomadaChecada = false;
  function checarRetomadaCorrente() {
    if (_correnteViva || _retomadaChecada) { return; }
    var pend = correnteCfg().pendente;
    // R4: intenção de sessões velhas (48h) morre sozinha — o modal "Decupo
    // agora?" não ressuscita um plano que o dono já abandonou (mapa §5.4)
    if (pend && VIBE.portao.residuoVencido(pend.quando, Date.now())) {
      salvarCorrente({ pendente: null });
      return;
    }
    if (!pend || pend.continuar) { return; }   // pausada na fila: volta pelo ▶ continuar
    var setup = est.dados().setup || {}, origem = setup.origem;
    if (!origem || !origem.binNodeId) { return; }
    var dec = (ponte.lerMemoria() || {}).decupagens || {};
    if (!pend.retry && !pend.elo && dec.movimento) { salvarCorrente({ pendente: null }); return; }   // intenção velha
    _retomadaChecada = true;
    ponte.proxies.varrer(origem.binNodeId).then(function (r) {
      var d = vigiaProxy.decidir(r, null, 0, false, Date.now(), Date.now(), 60000);
      if (!d.terminou) { armarCorrente(origem, fmtDoSetup(), pend.retry || null); return; }
      ui.modal({
        titulo: "Os proxies ficaram prontos. Decupo agora?",
        familia: "lar",
        corpoHtml: "Os <b>" + d.comProxy + "</b> proxies ficaram prontos enquanto o painel estava fechado" +
          (pend.nFala != null ? " e você pediu pra eu decupar sozinho (" +
            (pend.nFala ? pend.nFala + " de fala + " : "") + pend.nMov + " de movimento)" : "") +
          ". Isso segura o PC por um tempo — rodo agora?",
        ok: "decupar agora", cancelar: "agora não",
        aoOk: function () {
          _correnteViva = true;
          ponte.coletarManifestBin(origem.binNodeId, fmtDoSetup()).then(function (mf) {
            // mesmo gate dos caminhos frescos: retry não pode pular a confirmação do original
            if (originaisDuvidosos(mf).length) {
              _correnteViva = false;
              salvarCorrente({ pendente: pend });
              ui.toast("Não decupei: original não confirmado — desligue 'usar proxies' no Premiere e rode de novo.", "erro");
              return;
            }
            rodarCorrente(mf, d, pend.retry || null);
          }, function (e) {
            _correnteViva = false;
            salvarCorrente({ pendente: pend });
            ui.toast("Não consegui reler a bin dos brutos: " + erroLeigo(e), "erro");
          });
        },
        aoCancelar: function () {
          var ctxFila = registrarFilaCorrente(pend);
          encerrarProxiesNaFila(ctxFila, d);
          var proximoId = ctxFila && (ctxFila.transcricao || ctxFila.movimento);
          if (fila && proximoId) { fila.cancelar(proximoId); }
          _filaCorrente = null;
          salvarCorrente({ pendente: null });
          ui.toast("Ok — quando quiser, rode em Produzir ▸ Decupagem (os proxies prontos continuam valendo).", "info");
        }
      });
    }, function () { _retomadaChecada = false; });   // bin ilegível agora: tenta de novo depois
  }
  // checa tambem no boot (o editor pode reabrir e ficar em outra aba)
  try { setTimeout(checarRetomadaCorrente, 4000); } catch (e) {}

  // re-decupar: quando já existe decupagem do mesmo tipo, pergunta o que fazer.
  // -> "nova" (mantém as antigas) | "substituir" (apaga as antigas) | null (cancelou).
  function perguntarReDecupar(tipo, n) {
    return new Promise(function (res) {
      var rot = tipo === "fala" ? "fala" : "movimento";
      var m = ui.modal({
        titulo: "Já existe uma decupagem de " + rot, familia: "tea",
        corpoHtml: "Você já tem <b>" + n + "</b> timeline(s) de " + rot + " neste projeto." +
          "<div class='fx-note' style='margin-top:6px'>«Criar nova versão» mantém as anteriores (recomendado). " +
          "«Trocar pela nova versão» apaga a(s) anterior(es) — se você editou alguma à mão, será perdida.</div>" +
          "<button id='fx-substituir' class='btn sec' style='margin-top:10px'>trocar pela nova versão</button>",
        ok: "criar nova versão", cancelar: "cancelar",
        aoOk: function () { res("nova"); },
        aoCancelar: function () { res(null); }
      });
      var sb = m.el.querySelector("#fx-substituir");
      if (sb) {
        sb.addEventListener("click", function () {
          m.escolher(function () { res("substituir"); });
        });
      }
    });
  }

  // O modal de "esse nome já está ocupado" mora em ui.js
  // (ui.perguntarAcervoExistente). Ele nasceu aqui, e este era o ÚNICO lugar
  // que perguntava: guardar na biblioteca pela aba Takes ou pelos Ajustes
  // mandava "refazer" fixo e substituía sem pergunta (item 1.1 do QA de
  // 20/jul). Com um modal por tela, a que ficasse pra trás vira de novo o
  // caminho mudo — por isso as três chamam o mesmo.

  // nomes de acervo já registrados na memória do projeto (mapa na RAIZ)
  function acervosDoProjeto() {
    var mapa = (ponte.lerMemoria() || {}).acervos, out = [];
    if (mapa) { for (var k in mapa) { if (mapa.hasOwnProperty(k)) { out.push(k); } } }
    out.sort();
    return out;
  }

  // sugestão pré-preenchida pro campo de nome: o nome do projeto (editável)
  function acervoSugerido() {
    var ident = (ponte.lerMemoria() || {}).identidade || {};
    return String(ident.donoNome || "Decupagem").replace(/\.prproj$/i, "");
  }

  // quantos takes o acervo `nome` já tem — só pra o modal falar em números.
  // Qualquer tropeço (sem fs, manifesto sumido, JSON quebrado) vira 0: isto é
  // texto de tela, não pode derrubar a decupagem.
  function takesDoAcervo(nome) {
    try {
      var mapa = (ponte.lerMemoria() || {}).acervos || {};
      var arq = mapa[nome], pasta = ponte.pastaTrabalho();
      if (!arq || !pasta || !env.fs || !env.join) { return 0; }
      var p = /^[a-zA-Z]:|^[\\/]/.test(arq) ? arq : env.join(pasta, arq);
      if (!env.fs.existsSync(p)) { return 0; }
      var man = JSON.parse(env.fs.readFileSync(p, "utf8"));
      return (man && man.takes instanceof Array) ? man.takes.length : 0;
    } catch (e) { return 0; }
  }

  function rodarDecupagem(tipo, manifest, ouroStr, manterSprites, prog, hooks, acervoNome, acervoModo) {
    // trava anti-duplo-disparo: se já roda uma decupagem, não dispara outra (o
    // segundo processo viraria órfão). Mensagem clara em vez de 2 pipelines.
    if (ponte.ocupado && ponte.ocupado()) {
      return Promise.reject(new Error("Já existe uma decupagem em andamento — cancele antes de iniciar outra."));
    }
    var pasta = ponte.pastaTrabalho();
    var manifestPath = ponte.gravarTmp("manifest.json", JSON.stringify(manifest));
    var ordem = ordemConfig();   // ⚙ → cronológica | tema
    var aoProg = function (k, n, r) { prog.set(k, n, r); };
    if (tipo === "fala") {
      // Tarefa 19 (Lote F, dieta do instalador): a fala depende do
      // componente remoto Narrativa (ZIP público baixado/verificado pelo
      // instalador, fora do payload local). Sem ele instalado, mostra o CTA
      // de Ajustes (VIBE.recusa) em vez de estourar "spawn ... ENOENT" cru.
      if (VIBE.componentesRemotos && !VIBE.componentesRemotos.exigirNarrativa()) {
        return Promise.reject(CANCELADO);
      }
      var mockF = { passos: ["preparando áudio", "transcrevendo", "agrupando falas", "montando entrega", "pronto"],
        msTotal: 2600, xml: (pasta || "") + "/DECUPADO_FALA.xml",
        resumo: { ouro: { takes: 15, min: 4.2 }, variacao: { takes: 9, min: 2.6 }, duvida: { takes: 6, min: 1.1 }, lixo: { takes: 12, min: 3.0 } } };
      return ponte.rodarPython(ponte.BRAIN + "/narrativa/pipeline_narrativa.py",
        [manifestPath, pasta, "--ordem", ordem], aoProg, { venv: true, mock: mockF })
        .catch(function (e) { if (e === CANCELADO) { return CANCELADO; } throw e; });
    }
    var args = [manifestPath, pasta, "--ordem", ordem, "--manter-sprites", manterSprites ? "1" : "0"];
    // sem nome de acervo a linha de comando fica IDÊNTICA à de sempre — é isso
    // que mantém o projeto antigo (e a corrente automática) no caminho legado
    acervoNome = acervoNome || "";
    acervoModo = acervoModo === "somar" ? "somar" : "refazer";
    if (acervoNome) { args.push("--acervo", acervoNome, "--acervo-modo", acervoModo); }
    var orc = parseFloat((ouroStr || "").replace(",", "."));
    if (orc > 0) { args.push("--orc-ouro-min", String(orc)); }
    // pílula × institucional: só entra quando o editor escolheu no ⚙. Sem
    // escolha, nenhum argumento novo — a decupagem é a de sempre (LEI 3).
    args = args.concat(argsPerfilOrcamento(perfilOrcamentoEscolhido()));
    var mockM = { passos: ["lendo fontes", "analisando movimento", "sondando resoluções", "visão dos takes", "montando entrega", "pronto"],
      msTotal: 3000, xml: (pasta || "") + "/" + baseDecupagem("movimento") + ".xml",
      // B7 (dev): simula o streaming FONTE/CAND — 1 linha por tick do simular()
      linhas: [
        { tag: "FONTE", dado: { id: "C0001", estado: "movimento_ok", dt_ms: 1200 } },
        { tag: "FONTE", dado: { id: "C0001", estado: "ritmo_ok", dt_ms: 800 } },
        { tag: "CAND", dado: { cid: "C0001@3.0", src: "C0001", in: 3, out: 7.5, local: "salão", sujeito: "casal dançando", balde: "hero", sprite: null } },
        { tag: "FONTE", dado: { id: "C0002", estado: "cache", dt_ms: 0 } },
        { tag: "CAND", dado: { cid: "C0002@10.0", src: "C0002", in: 10, out: 14, local: "palco", sujeito: "banda", balde: "cobertura", sprite: null } }
      ],
      resumo: { ouro: { takes: 43, min: 12.4 }, variacao: { takes: 81, min: 21.0 }, duvida: { takes: 29, min: 7.7 }, lixo: { takes: 67, min: 18.2 }, sprites_takes_mb: 182 } };
    return ponte.rodarPython(ponte.BRAIN + "/decupar_pipeline.py", args, aoProg,
        { mock: mockM, aoLinha: hooks ? { FONTE: hooks.fonte, CAND: hooks.cand } : undefined })
      .catch(function (e) { if (e === CANCELADO) { return CANCELADO; } throw e; });
  }

  // Montar > Fala usa o mesmo pipeline pesado, a mesma fila e a mesma memoria,
  // mas nao importa uma sequencia curada: a entrega agora e o texto completo.
  function transcreverFalaCompleta(manifest, aoProgresso) {
    return new Promise(function (resolve, reject) {
      var total = (manifest && manifest.clipes || []).length;
      if (!total) { reject(new Error("Marque pelo menos um arquivo de fala.")); return; }
      var iniciar = function (idFila) {
        var prog = { set: function (feito, n, etapa) {
          if (fila && idFila) { fila.atualizar(idFila, { feito: feito, total: n, etapa: etapa || "transcrevendo" }); }
          if (aoProgresso) { aoProgresso(feito, n, etapa); }
        } };
        rodarDecupagem("fala", manifest, "", false, prog, null, "", "refazer")
          .then(function (resumo) {
            if (resumo === CANCELADO) { throw new Error("Transcrição cancelada; os arquivos prontos foram preservados."); }
            validarEntregaDecupagem("fala", resumo);
            if (fila && idFila) { fila.concluir(idFila); }
            atualizarStatusReal(); resolve(resumo);
          })["catch"](function (e) {
            if (fila && idFila) { fila.falhar(idFila, erroLeigo(e)); }
            reject(e);
          });
      };
      registrarPesado({ id: "fila-fala-completa-" + Date.now(), tipo: "transcricao",
        origem: "voce", rotulo: "transcrevendo fala", progresso: { feito: 0, total: total }, itens: [] }, iniciar);
    });
  }
  VIBE.fluxoFala = {
    transcreverCompleta: transcreverFalaCompleta,
    lerManifesto: _falaManifest
  };

  function textoResumoDecupagem(r, tipo, seqNomeReal) {
    var seqNome = seqNomeReal || baseDecupagem(tipo);
    if (!r) { return { status: "decupagem pronta", toast: "Pronto — abri a timeline «" + seqNome + "».", ouro: 0, seqNome: seqNome }; }
    var ouro = r.ouro ? r.ouro.takes : 0, vari = r.variacao ? r.variacao.takes : 0,
        duv = r.duvida ? r.duvida.takes : 0, lixo = r.lixo ? r.lixo.takes : 0;
    return {
      status: "ouro " + ouro + " · variações " + vari + " · dúvida " + duv,
      toast: "Pronto — " + ouro + " takes ouro. Abri a timeline «" + seqNome + "».",
      ouro: ouro, vari: vari, duv: duv, lixo: lixo,
      sprites_mb: r.sprites_takes_mb || 0, seqNome: seqNome
    };
  }
  function renderDecuparFeito(host, tipo, txt, importOk, avisos, retryImport) {
    host.innerHTML = "";
    var fam = tipo === "fala" ? "tea" : "lar";
    var nomeSeq = (txt && txt.seqNome) || baseDecupagem(tipo);
    var pend = (importOk === false);
    host.appendChild(fxSecHead("check", (tipo === "fala" ? "Fala" : "Movimento") + " decupado", fam));
    var card = h("div", "fx-estim " + ui.famClass(fam));
    card.innerHTML = "<b>Timeline «" + nomeSeq + "»" + (pend ? " (importação pendente)" : " aberta") + ".</b><br>" +
      "ouro <span class='num'>" + (txt.ouro || 0) + "</span> · variações <span class='num'>" + (txt.vari || 0) +
      "</span> · dúvida <span class='num'>" + (txt.duv || 0) + "</span> · descartados <span class='num'>" + (txt.lixo || 0) + "</span>" +
      (pend ? "<br><span class='mut'>A análise terminou, mas o XML não entrou no Premiere. Tente importar de novo.</span>" : "") +
      (txt.sprites_mb ? "<br><span class='mut'>vinhetas do navegador de takes: " + fmtMB(txt.sprites_mb) + "</span>" : "");
    host.appendChild(card);
    if (pend && retryImport) {
      var retry = ui.botao("Tentar importar de novo", { familia: fam, cta: true, icone: "decupar",
        onClick: function () {
          retry.disabled = true;
          Promise.resolve(retryImport()).then(function (ok) { if (!ok) { retry.disabled = false; } });
        } });
      host.appendChild(retry);
    }
    if (!pend) { anexarProximaAcao(host, "decupar"); }

    // avisos do processamento (recolhível) — antes sumiam num toast
    if (avisos && avisos.length) {
      var det = h("details", "fx-avisos");
      det.appendChild(h("summary", null, "⚠ avisos (" + avisos.length + ")"));
      var ul = h("div", "fx-avisos-lista");
      avisos.forEach(function (a) { ul.appendChild(h("div", "fx-avisos-item", "• " + a)); });
      det.appendChild(ul);
      host.appendChild(det);
    }

    if (tipo === "fala") { fxCartaoFala(host); }   // o que foi falado, na hora

    // "e agora?" — próximos passos reais (sem link morto)
    host.appendChild(h("div", "fx-passos", "A timeline decupada já está aberta. As alternativas ficam abaixo."));
    var row = h("div", "fx-actions");
    row.appendChild(ui.botao("Ver takes", { classe: "sec", icone: "takes", onClick: function () { VIBE.nav.irAba("takes"); } }));
    row.appendChild(ui.botao("Refazer", { classe: "sec", icone: "decupar",
      onClick: function () { decuparFluxo(host, tipo); } }));
    var outro = tipo === "fala" ? "movimento" : "fala";
    row.appendChild(ui.botao("Decupar outra coisa", { classe: "sec", icone: outro === "fala" ? "fala" : "decupar",
      onClick: function () { renderDecupar(host); setTimeout(function () { decuparFluxo(host, outro); }, 0); } }));
    host.appendChild(row);
  }

  // ================================================================
  //  memória / grade — base compartilhada por Montar e Refinar
  // ================================================================
  function memoriaDefaults() {
    return {
      versao: 1, projeto: "", camadas: [],
      config: { horizonteMin: 5, avisos: true, tetoMarkers: 4000, padraoPasso: 1, padraoDuracao: "proxima",
        ordem: "cronologica", ducking: { reducao_db: -12, rampa_s: 2.5 },
        proxyAuto: true, proxyPreset: "", proxyDestino: "", perfilOrcamento: "" }
    };
  }
  // ordem na timeline configurada no ⚙ (default cronológica) — usada ao decupar
  function ordemConfig() {
    try { return (ponte.lerMemoria().config || {}).ordem || "cronologica"; }
    catch (e) { return "cronologica"; }
  }

  // ================================================================
  //  pílula × institucional (quanto material vira ouro na decupagem)
  // ================================================================
  // O motor SEMPRE aceitou `--perfil-orcamento` (institucional guarda ~1 min de
  // ouro a cada 2,7 de bruto; pílula, 1 a cada 6), mas nenhum caminho do painel
  // passava o argumento: a escolha não existia pro editor. Aqui ela existe, e
  // VAZIO continua sendo vazio — sem escolha, a linha de comando da decupagem
  // fica idêntica à de sempre e quem decide segue sendo o default do Python.
  var PERFIS_ORCAMENTO = { institucional: true, pilula: true };
  function normalizarPerfilOrcamento(v) {
    if (typeof v !== "string") { return ""; }
    v = v.toLowerCase();
    return PERFIS_ORCAMENTO[v] ? v : "";
  }
  function perfilOrcamentoEscolhido() {
    try { return normalizarPerfilOrcamento((ponte.lerMemoria().config || {}).perfilOrcamento); }
    catch (e) { return ""; }
  }
  function argsPerfilOrcamento(perfil) {
    perfil = normalizarPerfilOrcamento(perfil);
    return perfil ? ["--perfil-orcamento", perfil] : [];
  }
  // O briefing já pergunta o tipo de evento. Institucional é institucional; o
  // resto (formatura, festa, casamento) costuma virar pílula/aftermovie. Isto é
  // SUGESTÃO: aparece rotulada no ⚙ e só vale se o editor escolher.
  function sugestaoPerfilOrcamento() {
    var tipo = "";
    try {
      if (VIBE.briefing && VIBE.briefing.ler) { tipo = VIBE.briefing.ler("tipoEvento"); }
    } catch (e) { tipo = ""; }
    if (typeof tipo !== "string" || !tipo) { return { perfil: "", tipo: "" }; }
    tipo = tipo.toLowerCase();
    return { perfil: tipo === "institucional" ? "institucional" : "pilula", tipo: tipo };
  }
  function perfilOrcamentoSugerido() { return sugestaoPerfilOrcamento().perfil; }
  VIBE.decupagemPerfil = {
    normalizar: normalizarPerfilOrcamento,
    escolhido: perfilOrcamentoEscolhido,
    argumentos: argsPerfilOrcamento,
    sugerido: perfilOrcamentoSugerido,
    sugestao: sugestaoPerfilOrcamento
  };
  // sufixo de toast: só promete Ctrl+Z quando é aplicação real (no dev nada é desfazível)
  function sufDesfaz() { return ponte.disponivel() ? " · Ctrl+Z desfaz" : " · simulado (dev)"; }
  function carregarMem() {
    var d = ponte.lerMemoria() || {};
    var m = memoriaDefaults();
    for (var k in d) { if (d.hasOwnProperty(k)) { m[k] = d[k]; } }
    if (!(m.camadas instanceof Array)) { m.camadas = []; }
    if (!m.config) { m.config = memoriaDefaults().config; }
    if (!m.config.ducking) { m.config.ducking = { reducao_db: -12, rampa_s: 2.5 }; }
    // migração 1x: 30 era o DEFAULT antigo (milhares de markers deixavam o
    // Premiere lento); quem quiser 30 de novo seta no ⚙ e fica (flag impede re-clamp)
    if (m.config.horizonteMin === 30 && !m.config.horizonteMigrado) {
      m.config.horizonteMin = 5; m.config.horizonteMigrado = true;
    }
    (m.camadas || []).forEach(function (cam) {
      if (!cam.musica) { return; }
      var drops = dropsDaMusica(cam.musica);
      cam.musica.drops = drops;
      cam.musica.drop_s = drops.length ? tempoDoDrop(drops[0]) : null;
    });
    return m;
  }
  function tempoDoDrop(drop) {
    var t = (drop && typeof drop === "object") ? drop.t : drop;
    return Number(t);
  }
  function dropsDaMusica(musica) {
    if (!musica) { return []; }
    var brutos = musica.drops instanceof Array ? musica.drops :
      (musica.drop_s != null ? [musica.drop_s] : []);
    var out = [];
    brutos.forEach(function (drop) {
      var t = tempoDoDrop(drop);
      if (!isFinite(t) || t < 0) { return; }
      var pos = -1;
      for (var i = 0; i < out.length; i++) {
        if (tempoDoDrop(out[i]) === t) { pos = i; break; }
      }
      if (pos < 0) { out.push(drop); }
      else if (!(out[pos] && typeof out[pos] === "object") && drop && typeof drop === "object") {
        out[pos] = drop;
      }
    });
    out.sort(function (a, b) { return tempoDoDrop(a) - tempoDoDrop(b); });
    return out;
  }
  function offsetTimelineDaMusica(musica) {
    var offset = musica && musica.offset_timeline != null ? Number(musica.offset_timeline) : 0;
    return isFinite(offset) ? offset : 0;
  }
  // 2ª ocorrência da classe âncora-vs-1ª-batida (achado ao vivo, R4B). regioes()
  // usa a 1ª BATIDA como início da região armada -- é a referência certa pro
  // gate de staleness (_regiao_bate_com_camada, 1d9d04d). Mas quem POSICIONA
  // cada clipe do plano é o motor Python via _anchor_tl, que prioriza o
  // offset_timeline da música sobre a 1ª batida. A música quase nunca tem a
  // 1ª batida bem em cima do offset_timeline -- carimbar dadosClips.regiao só
  // com a 1ª batida faz _inteiroNaRegiao/_cruzaFronteiraDaRegiao
  // (criar_sequencia.jsx) reprovarem qualquer clipe (do plano OU já existente
  // na sequência) que comece entre o offset e a 1ª batida, mesmo sem nenhuma
  // deriva real da grade. Usa o MENOR dos dois: nunca fica mais apertado que
  // o offset real da música.
  function inicioContencaoDaRegiao(regiao, camadas) {
    var inicio = Number(regiao && regiao.inicio);
    if (!regiao) { return inicio; }
    var lista = camadas || [], cam = null, i;
    for (i = 0; i < lista.length; i++) {
      if (String(lista[i].id) === String(regiao.camadaId)) { cam = lista[i]; break; }
    }
    if (!cam || !cam.musica) { return inicio; }
    return Math.min(inicio, offsetTimelineDaMusica(cam.musica));
  }
  function passoSeg(cam) { return (60.0 / cam.bpm) * (cam.passo || 1); }
  // Grade de MARKERS (pedido do editor, 2026-08-01): os markers são DELE, na
  // mão, e a grade é a lista literal de tempos — sem BPM, sem passo, sem
  // plantio. Uma camada só conta como markers se tiver 2+ tempos (1 marker não
  // abre vão nenhum).
  function cortesDaCamada(cam) {
    var brutos = cam && cam.cutTimes;
    if (!(brutos instanceof Array)) { return []; }
    var out = [];
    for (var i = 0; i < brutos.length; i++) {
      var t = Number(brutos[i]);
      if (isFinite(t) && t >= 0) { out.push(t); }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }
  function ehCamadaMarkers(cam) {
    return !!(cam && cam.tipoGrade === "markers" && cortesDaCamada(cam).length >= 2);
  }
  // A fronteira de uma grade de música é a PRÓXIMA grade de música (ou o
  // horizonte). Uma grade de markers do editor nunca é fronteira: na gravação
  // de 25/08 o 1º marker dele (0,709 s) virou o teto da grade da música, que
  // ficou com 2 pontos — e o Diretor ofereceu montar «0 cortes».
  function fimBaseDaRegiao(arr, i, horizonte) {
    var ini = Number(arr[i].primeiraBatida) || 0;
    for (var j = i + 1; j < arr.length; j++) {
      if (!ehCamadaMarkers(arr[j])) { return Number(arr[j].primeiraBatida) || 0; }
    }
    return ini + (Number(horizonte) || 0);
  }
  function regioes(mem) {
    var arr = camadasDoAlvo(mem.camadas || [], mont && mont.sequenceId,
      !!(mont && mont.personalizado)).slice();
    arr.sort(function (a, b) { return a.primeiraBatida - b.primeiraBatida; });
    var horizonte = (mem.config.horizonteMin || 5) * 60.0;
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var c = arr[i], ini = c.primeiraBatida;
      var fimBase = fimBaseDaRegiao(arr, i, horizonte);
      var fim = fimBase;
      if (ehCamadaMarkers(c)) {
        // markers: o fim é o ÚLTIMO marker (não o horizonte nem a próxima grade)
        // e o "passo" é só a média dos vãos — serve pra lista/estimativa, nunca
        // pra gerar marker nenhum.
        var cortes = cortesDaCamada(c);
        var ultimo = cortes[cortes.length - 1], primeiro = cortes[0];
        var medio = (ultimo - primeiro) / (cortes.length - 1);
        out.push({ cam: c, idx: i, inicio: primeiro, fim: ultimo,
          passo_s: medio > 0 ? medio : 1, markers: true, nCortes: cortes.length });
        continue;
      }
      // fix(revisao) M1: "digitada" em branco/0 não é uma duração — cai no
      // default da música (senão a grade nascia até a próxima grade ou +5 min,
      // a mesma classe de bug que o clamp de 2026-07-10 matou).
      var modo = c.duracaoModo, valDig = Number(c.duracaoValor) || 0;
      if (modo === "digitada" && !(valDig > 0)) { modo = "musica"; }
      if (modo === "musica" && c.musica && c.musica.dur_s) { fim = Math.min(fimBase, ini + c.musica.dur_s); }
      else if (modo === "digitada") { fim = Math.min(fimBase, ini + valDig); }
      // decisão 2026-07-10: a grade NUNCA passa do fim do CLIPE da música na
      // timeline (dur_s é a duração do ARQUIVO — música aparada na timeline
      // deixava markers muito além do fim; medido em evento real).
      // fix(revisao) M1/B4: o teto da música vale em QUALQUER modo (digitada
      // grande, "proxima", camada antiga regenerada) — não só no modo "musica".
      if (c.musica && c.musica.fim_timeline > ini) {
        fim = Math.min(fim, c.musica.fim_timeline);
      }
      out.push({ cam: c, idx: i, inicio: ini, fim: fim, passo_s: passoSeg(c) });
    }
    return out;
  }
  function estimarMarkers(r) {
    if (r && r.markers) { return r.nCortes; }   // markers: a conta é a lista, não a régua
    return Math.floor((r.fim - r.inicio) / r.passo_s) + 1;
  }
  function tetoRestante(mem, regs, alvo) {
    var teto = mem.config.tetoMarkers || 4000, usado = 0;
    for (var i = 0; i < regs.length; i++) { if (regs[i] !== alvo) { usado += estimarMarkers(regs[i]); } }
    return Math.max(0, teto - usado);
  }
  function markerNome(cam) { return "grid_" + cam.id; }
  function regiaoValida(r) {
    return !!(r && isFinite(Number(r.inicio)) && isFinite(Number(r.fim)) &&
      isFinite(Number(r.passo_s)) && Number(r.fim) > Number(r.inicio) && Number(r.passo_s) > 0);
  }
  function realizacaoDaCamada(cam, sequenceId) {
    var r = (cam && cam.realizacao) || {};
    if (r.estado === "realized" && sequenceId && r.sequenceId &&
        String(r.sequenceId) !== String(sequenceId)) { return "needs_replant"; }
    return r.estado || "saved";
  }
  // wp5e (26/08): a assinatura do que virou GUIA na régua. É só o que desenha
  // marker: BPM, 1ª batida, passo e até onde. Drop NÃO entra — marcar drop não
  // invalida a régua. Quem planta carimba (realizacao.grid) e o card «Onde os
  // cortes vão cair?» compara pra saber se a régua ficou pra trás.
  function assinaturaGrade(cam) {
    cam = cam || {};
    return [Number(cam.bpm) || 0, Number(cam.primeiraBatida) || 0,
      Number(cam.passo) || 1, String(cam.duracaoModo || "musica"),
      Number(cam.duracaoValor) || 0].join("|");
  }
  function definirRealizacao(cam, estadoRealizacao, sequenceId, grid) {
    var antes = (cam && cam.realizacao) || {};
    var seq = sequenceId == null ? "" : String(sequenceId);
    // sem mudança de estado o carimbo antigo SOBREVIVE: é ele que denuncia que
    // a grade foi re-analisada depois do plantio
    if (antes.estado === estadoRealizacao && String(antes.sequenceId || "") === seq) { return false; }
    cam.realizacao = { estado: estadoRealizacao, sequenceId: seq, conferidoEm: Date.now() };
    if (grid != null) { cam.realizacao.grid = String(grid); }
    return true;
  }
  // Apaga a grade em LOTES de 400 (~10s cada) — deleteMarker custa ~25ms/marker,
  // então uma grade de milhares numa chamada só estoura o watchdog de 20s do
  // evalScript e deixa o engine ocupado por minutos (as chamadas seguintes
  // também estouram e o guarda culpa a timeline errada).
  async function limparGridEmLotes(nomeMarker) {
    var avisou = false;
    for (var volta = 0; volta < 60; volta++) {   // teto de segurança: 60×400 = 24k markers
      var r = ponte.jsonDe(await ponte.evalJsx("editarLimparGridLote",
        [nomeMarker, "400", String(mont.sequenceId || "")], null, 60000));
      if (!r.restam) { if (avisou) { ui.toast("Grade antiga limpa.", "ok"); } return; }
      if (!avisou) { avisou = true; ui.toast("A grade antiga tem " + (r.apagados + r.restam) + " markers — limpando em lotes, aguenta aí…", "info"); }
      est.acao("limpando grade… faltam " + r.restam);
    }
    throw new Error("a grade não terminou de limpar (muitos markers)");
  }
  async function gerarGrid(cam, r, teto) {
    if (!regiaoValida(r)) {
      throw new Error("região inválida: o fim da grade precisa vir depois do início");
    }
    await limparGridEmLotes(markerNome(cam));   // pré-limpa fora do editarGerarGrid (que só apara o resíduo)
    return ponte.evalJsx("editarGerarGrid",
      [String(cam.bpm), String(r.inicio), String(r.fim), String(cam.passo || 1),
       markerNome(cam), String(cam.corIdx % 8), String(teto),
       String(mont.sequenceId || "")], null, 120000);
  }
  function novoId(mem) {
    var max = 0;
    mem.camadas.forEach(function (c) { var n = parseInt(String(c.id).replace(/\D/g, ""), 10); if (n > max) { max = n; } });
    return "c" + (max + 1);
  }
  function novaCamada(mem, extra) {
    var cf = mem.config;
    var cam = { id: novoId(mem), bpm: 120, primeiraBatida: 0, passo: cf.padraoPasso || 1,
      duracaoModo: cf.padraoDuracao || "proxima", duracaoValor: 0,
      corIdx: mem.camadas.length % 8, fonteAudio: "", clipeMusicaNodeId: "", musica: null };
    for (var k in extra) { if (extra.hasOwnProperty(k)) { cam[k] = extra[k]; } }
    return cam;
  }
  function camadaNoMesmoInicio(mem, nova) {
    var inicio = Number(nova && nova.primeiraBatida);
    var cams = camadasDoAlvo((mem && mem.camadas) || [], mont && mont.sequenceId,
      !!(mont && mont.personalizado));
    for (var i = 0; i < cams.length; i++) {
      if (Math.abs(Number(cams[i].primeiraBatida) - inicio) <= 0.001) { return cams[i]; }
    }
    return null;
  }
  function chaveVinculoCamada(cam) {
    var nodeId = String((cam && cam.clipeMusicaNodeId) || "");
    if (nodeId) { return "node:" + nodeId; }
    var path = String((cam && cam.fonteAudio) || "").replace(/\\/g, "/").toLowerCase();
    return path ? "path:" + path : "manual";
  }
  function mesmoVinculoCamada(a, b) { return chaveVinculoCamada(a) === chaveVinculoCamada(b); }

  function alvoMontagemAtual() {
    try {
      return VIBE.projectStore && VIBE.projectStore.alvoMontagemAtual ?
        VIBE.projectStore.alvoMontagemAtual() : null;
    } catch (e) { return null; }
  }
  function salvarAlvoMontagem(alvo) {
    if (!VIBE.projectStore || !VIBE.projectStore.salvarAlvoMontagem) {
      throw new Error("A memória do alvo da montagem não carregou.");
    }
    return VIBE.projectStore.salvarAlvoMontagem(alvo);
  }
  function limparAlvoMontagem() {
    if (VIBE.projectStore && VIBE.projectStore.limparAlvoMontagem) {
      return VIBE.projectStore.limparAlvoMontagem();
    }
    return null;
  }

  // ================================================================
  //  ESTAÇÃO 2 — MONTAR (grade na batida + Diretor IA)
  // ================================================================
  var mont = null;
  function abrirSomenteLeitura(acao) {
    if (!VIBE.sequenceContext || !VIBE.sequenceContext.capturar) {
      return Promise.resolve({ ok: false, vazio: true,
        instrucao: "Abra uma sequência no Premiere e tente de novo." });
    }
    return VIBE.sequenceContext.capturar(acao || "Abrir Montar").then(function (ctx) {
      return { ok: true, vazio: false, contexto: ctx };
    }, function () {
      return { ok: false, vazio: true,
        instrucao: "Abra uma sequência no Premiere. Depois volte aqui para trabalhar nela." };
    });
  }
  function renderMontarSemSequencia(base, instrucao) {
    if (!base || !base.host) { return; }
    base.host.innerHTML = "";
    base.host.appendChild(fxSecHead("montar", "Diretor IA", "vio"));
    base.host.appendChild(h("p", "fx-note", instrucao ||
      "Abra uma sequência no Premiere. Depois volte aqui para trabalhar nela."));
    base.host.appendChild(ui.botao("Ler a sequência aberta", {
      familia: "vio", cta: true, onClick: function () {
        if (base !== mont) { return; }
        var pai = base.host.parentNode;
        if (!pai) { return; }
        pai.removeChild(base.host);
        VIBE.estacoes.montar(pai, { _montarLifecycle: base.lifecycle });
      }
    }));
  }
  function desmontarMontar(atual) {
    if (!atual || atual.desmontado) { return; }
    atual.desmontado = true;
    pararVigiaMusica();
    if (atual.previaEntrada) {
      try { atual.previaEntrada.destruir(); } catch (ePreviaAntiga) {}
    }
  }
  function desmontarMontarAtual() { desmontarMontar(mont); }
  VIBE.estacoes.montar = function (container, estObj) {
    desmontarMontarAtual();
    injetarCss();
    atualizarStatusReal();
    var host = h("div", "fx-host"); container.appendChild(host);
    var ciclo = estObj && estObj._montarLifecycle ? estObj._montarLifecycle : {};
    mont = { mem: carregarMem(), host: host, ancoras: {}, moveu: {}, expandido: {},
      diretor: null, sequenceId: "", sequenceName: "", personalizado: false,
      entradaAtiva: null, reconciliando: true, lifecycle: ciclo };
    var montarAtual = mont;
    host.appendChild(h("p", "fx-note", "Lendo a sequência ativa…"));
    abrirSomenteLeitura("Abrir Diretor IA").then(async function (leitura) {
      if (mont !== montarAtual || montarAtual.desmontado) { return; }
      if (!leitura || !leitura.ok) {
        montarAtual.reconciliando = false;
        renderMontarSemSequencia(montarAtual, leitura && leitura.instrucao);
        return;
      }
      var ctx = leitura.contexto;
      var ed = { id: String(ctx.sequenceID || ""), nome: String(ctx.nome || ""),
        ok: true, personalizado: !ehNomeEdicaoVibe(ctx.nome) };
      montarAtual.entradaAtiva = { id: ed.id, nome: ed.nome };
      // ST (26/08): se a ativa é uma origem com sequência de trabalho, a estação
      // trabalha NA ST (é lá que música/grade moram) — leitura, nada é criado
      var edST = await alvoDeTrabalho(ed, {});
      if (edST && edST.id) { ed = edST; }
      montarAtual.origem = ed.origem || null;
      montarAtual.sequenceId = ed.id;
      montarAtual.sequenceName = ed.nome;
      montarAtual.personalizado = ed.personalizado;
      // O arquivo de memória e a camada real são a fonte da primeira pintura.
      // Um rascunho que ficou aberto não pode desenhar 0 antes dessa conferência.
      montarAtual.mem = carregarMem();
      sincronizarTrilhaDoAlvo(montarAtual.sequenceId);
      await reconciliarGradesNaTimeline(montarAtual, ed);
      if (mont !== montarAtual || !montarAtual.host || !montarAtual.host.isConnected) { return; }
      renderMontar();
      await sincronizarAncoras(montarAtual);
      if (mont === montarAtual && montarAtual.host && montarAtual.host.isConnected) {
        iniciarVigia(montarAtual);
      }
    }, function () {
      montarAtual.reconciliando = false;
      if (mont === montarAtual && !montarAtual.desmontado) { renderMontarSemSequencia(montarAtual); }
    });
    return function () {
      if (mont && mont.lifecycle === ciclo) { desmontarMontar(mont); }
    };
  };

  async function aplicarMarkersDaFatiaSom(cortes, mapa) {
    if (!mont || !mont.mem) { throw new Error("O motor da montagem não carregou."); }
    cortes = (cortes || []).map(function (t) { return Number(t); })
      .filter(function (t) { return isFinite(t) && t >= 0; })
      .sort(function (a, b) { return a - b; });
    if (cortes.length < 2) { return { ok: false, poucos: true }; }
    var ed = await garantirEdicaoAtiva();
    if (!ed || !ed.ok) { throw new Error("Não consegui abrir a timeline escolhida para Montar."); }
    mont.sequenceId = String(ed.id || ""); mont.sequenceName = String(ed.nome || "");
    mont.personalizado = ed.personalizado === true;
    var cams = camadasDoAlvo(mont.mem.camadas || [], mont.sequenceId, mont.personalizado);
    var existente = null;
    for (var i = 0; i < cams.length; i++) {
      if (cams[i].tipoGrade === "markers") { existente = cams[i]; break; }
    }
    var extra = { tipoGrade: "markers", cutTimes: cortes,
      bpm: null, primeiraBatida: cortes[0], passo: 1,
      duracaoModo: "digitada", duracaoValor: cortes[cortes.length - 1] - cortes[0],
      trilhaTimeline: { sequenceId: String((mapa && mapa.sequenceId) || mont.sequenceId),
        dur_s: Number(mapa && mapa.dur_s) || 0,
        energia: (mapa && mapa.energia) || { passo_s: 0.05, v: [] } } };
    var projetoTrabalho = await capturarIdentidadeProjeto();
    // só ESTA camada: ler/quantizar os markers do editor nunca replanta a
    // grade da música desta sequência
    return aplicarCamada(extra, existente ? existente.id : null, null,
      projetoTrabalho, true, { apenasEsta: true });
  }

  // Ponte de reuso pro assistente "Grade na batida" (grade.js): a lógica de
  // análise, contrato da camada, guarda da edição e aplicação continuam AQUI —
  // o assistente só orquestra a conferência.
  VIBE.fluxoGrade = {
    analisarTrilha: analisarTrilha,
    novaCamada: function (extra) { return novaCamada(mont.mem, extra); },
    confirmarPosicao: confirmarPosicao,
    dropsDaMusica: dropsDaMusica,
    aplicarCamada: aplicarCamada,
    aplicarMarkers: aplicarMarkersDaFatiaSom,
    fimBaseDaRegiao: fimBaseDaRegiao,
    // wp5e: uma verdade só sobre «o que está na régua é desta grade?»
    assinaturaGrade: assinaturaGrade,
    // «onde os cortes caem» tem UMA porta de escrita: a mesma que a estação
    // Montar usa. O card «Onde os cortes vão cair?» escreve por aqui pra não
    // existir uma segunda gaveta (aceite vivo 26/08, defeito 1).
    salvarOrigemCortes: function (origem) { return guardarOrigemDiretor(origem); },
    // «Usar markers da batida»: o ÚNICO gesto que planta as guias grid_<id> a
    // partir da análise da música (a análise só guarda a grade).
    recolocarGrade: async function (camadaId) {
      if (!mont || !mont.mem) { throw new Error("O motor da montagem não carregou."); }
      var cam = camById(String(camadaId || ""));
      if (!cam) { throw new Error("Não achei essa grade no projeto."); }
      if (!await edicaoProntaPraGrade({ escrever: true })) { return { ok: false }; }
      var r = await reconstruirTudo({ apenas: [cam.id], modo: "plantar" });
      var ok = !!(r && r.porCam && r.porCam[cam.id] === true);
      if (ok) {
        salvarMem();
        try { renderCamadas(document.getElementById("fx-camlist")); } catch (eLista) {}
        if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
        est.acao("guias da batida na régua");
        ui.toast("Guias da batida colocadas na régua da «" + nomeEdicao() + "».", "ok");
      }
      return { ok: ok, id: cam.id };
    },
    // o Som tirou as guias grid_* da régua: a grade fica guardada, marcada
    // como «guias fora da régua» — nunca «plantada ✓»
    marcarGuiasForaDaRegua: function (sequenceId) {
      if (!mont || !mont.mem) { return false; }
      var seq = String(sequenceId || mont.sequenceId || "");
      var cams = camadasDoAlvo(mont.mem.camadas || [], seq, !!mont.personalizado), mudou = false, i;
      for (i = 0; i < cams.length; i++) {
        if (ehCamadaMarkers(cams[i])) { continue; }
        mudou = definirRealizacao(cams[i], "needs_replant", seq) || mudou;
      }
      if (mudou) {
        salvarMem();
        try { renderCamadas(document.getElementById("fx-camlist")); } catch (eLista2) {}
      }
      return mudou;
    },
    abrirAssistente: function (host, aoFechar) {
      return abrirAssistenteGrade(null, host, aoFechar);
    },
    // as grades JÁ montadas nesta timeline (id + música), pro assistente saber
    // se a música escolhida troca a grade aberta ou nasce como grade nova
    gradesDaSequencia: function () {
      return (mont && mont.mem && mont.mem.camadas) || [];
    },
    camadasDaSequencia: function () {
      return camadasDoAlvo((mont && mont.mem && mont.mem.camadas) || [],
        mont && mont.sequenceId, !!(mont && mont.personalizado));
    },
    regiaoDaCamada: function (camadaId) {
      // Regiões ladrilhadas pela 1ª batida (função regioes() de sempre).
      var mem = ponte.lerMemoria() || {}, rs = regioes(mem), i;
      for (i = 0; i < rs.length; i++) {
        if (String(rs[i].cam && rs[i].cam.id) === String(camadaId)) {
          return { camadaId: String(camadaId), inicio: rs[i].inicio,
            fim: rs[i].fim, nome: rotuloCamada(rs[i], i) };
        }
      }
      return null;
    },
    renderListaGrades: function (host, opts) {
      // MESMA render da lista legada (renderCamadas), num host visível.
      // opts.aoMudar: callback pós-ação (remover/re-ancorar/reler) pro
      // chamador repintar. Nada é duplicado: é a função de sempre.
      if (!host) { return; }
      var conf = opts || {};
      conf.host = host;
      registrarCamlist(host, conf);
      renderCamadas(host, conf);
    },
    // opcoes (ST, 26/08): {escrever:true} = a chamada vai MUTAR a régua/trilha e
    // precisa de uma sequência de trabalho (cria com o popup de formato se a
    // ativa não for do plugin); sem opcoes = leitura (só aponta pra ST se houver)
    edicaoPronta: function (opcoes) { return opcoes ? edicaoProntaPraGrade(opcoes) : edicaoProntaPraGrade(); },
    // em qual sequência a estação está trabalhando e de qual origem ela veio
    alvoAtual: function () {
      return mont ? { sequenceId: String(mont.sequenceId || ""), sequenceName: String(mont.sequenceName || ""),
        origem: mont.origem ? { id: String(mont.origem.id || ""), nome: String(mont.origem.nome || "") } : null } : null;
    },
    capturarIdentidade: function () { return capturarIdentidadeProjeto(); },
    passoPadrao: function () { return (mont && mont.mem.config.padraoPasso) || 1; }
  };

  // ~17 chamadores diretos nos editores de grade/camada (naked, sem promise) —
  // protegido aqui, 1 vez só, em vez de em cada call-site.
  function memoriaLegadaParaSalvar(mem) {
    var fora = { schemaVersion: 1, revision: 1, soundtracks: 1, beatGrids: 1,
      sourceSelections: 1, decupagemProfiles: 1, recipes: 1, directorDrafts: 1, speechLayers: 1,
      editPlans: 1, hostBindings: 1, fila: 1 };
    var patch = {}, k;
    for (k in (mem || {})) {
      if (mem.hasOwnProperty(k) && !fora[k]) { patch[k] = mem[k]; }
    }
    return patch;
  }
  function salvarMem() {
    try { ponte.salvarMemoria(memoriaLegadaParaSalvar(mont.mem)); }
    catch (e) { ui.toast("não consegui salvar a grade — confira se o projeto está salvo.", "erro"); }
  }

  function salvarGradeCanonica(cam) {
    var projectStore = VIBE.projectStore;
    if (!projectStore || !projectStore.salvarGrade) {
      throw new Error("A memória nova da Grade não carregou.");
    }
    // Grade de MARKERS: ancora na SEQUÊNCIA da edição, não na trilha. O editor
    // corta na mão sobre uma timeline que pode ter DUAS músicas montadas — não
    // existe "a música do projeto", e exigir uma travaria o caminho inteiro.
    if (ehCamadaMarkers(cam)) {
      var seqIdMk = String(mont.sequenceId || "");
      var trilhaMk = String(cam.soundtrackId || "");
      if (!seqIdMk && !trilhaMk) { return null; }
      return projectStore.salvarGrade({
        legacyLayerId: cam.id, provenance: "markers",
        sequenceId: seqIdMk, sequenceName: String(mont.sequenceName || ""),
        soundtrackId: trilhaMk, bpm: null, firstBeat: cam.primeiraBatida,
        cutTimes: cortesDaCamada(cam), step: 1,
        durationMode: cam.duracaoModo, durationValue: cam.duracaoValor || 0
      });
    }
    if (!cam.soundtrackId && !cam.fonteAudio) { return null; }
    var projeto = projectStore.lerProjeto(), soundtrackId = String(cam.soundtrackId || "");
    var ativaId = String((projeto.soundtracks && projeto.soundtracks.activeId) || "");
    var ativa = ativaId && projeto.soundtracks.byId[ativaId];
    if (!soundtrackId && ativa && String(ativa.sourcePath || "").replace(/\\/g, "/").toLowerCase() ===
        String(cam.fonteAudio || "").replace(/\\/g, "/").toLowerCase()) { soundtrackId = ativaId; }
    if (!soundtrackId && cam.fonteAudio && projectStore.salvarTrilha) {
      projeto = projectStore.salvarTrilha({ sourcePath: cam.fonteAudio,
        sourceIn: cam.musica && cam.musica.sourceIn, sourceOut: cam.musica && cam.musica.sourceOut,
        analise: cam.musica && cam.musica.analise, origem: cam.origemMusica || "grade" });
      soundtrackId = String(projeto.soundtracks.activeId || "");
    }
    // O modo manual sem música continua válido e não inventa uma trilha.
    if (!soundtrackId) { return null; }
    cam.soundtrackId = soundtrackId;
    return projectStore.salvarGrade({
      legacyLayerId: cam.id, soundtrackId: soundtrackId, bpm: cam.bpm,
      sequenceId: String(mont.sequenceId || ""), sequenceName: String(mont.sequenceName || ""),
      firstBeat: cam.musica && cam.musica.fase_s != null ? cam.musica.fase_s : cam.primeiraBatida,
      dropTimes: dropsDaMusica(cam.musica).map(function (d) { return tempoDoDrop(d); }),
      step: cam.passo || 1, durationMode: cam.duracaoModo,
      durationValue: cam.duracaoValor || 0
    });
  }

  // F9A: toda mutação resolve a sequência que está visível no clique. Se o
  // vínculo salvo divergir, o coordenador pergunta antes de qualquer troca.
  // Este helper nunca cria, renomeia ou ativa uma timeline por conta própria.
  async function garantirEdicaoAtiva() {
    if (!VIBE.sequenceContext || !VIBE.sequenceContext.resolverAcao) {
      // sem motivo o rodapé mentia «clique na timeline» pra um painel que nem
      // carregou o coordenador de sequência (sequence-context.js fora do ar)
      return { nome: "sequência ativa", ok: false, id: "",
        erro: "o coordenador de sequência do painel não carregou" };
    }
    try {
      var contextoResolvido = VIBE.sequenceContext.acaoAtual ?
        VIBE.sequenceContext.acaoAtual() : null;
      if (!contextoResolvido) {
        contextoResolvido = await VIBE.sequenceContext.resolverAcao("Montar nesta sequência");
      }
      return { nome: String(contextoResolvido.nome || "Sequência sem nome"), ok: true,
        id: String(contextoResolvido.sequenceID || ""),
        projectId: String(contextoResolvido.projectId || ""),
        personalizado: !ehNomeEdicaoVibe(contextoResolvido.nome) };
    } catch (eContexto) {
      return { nome: "sequência ativa", ok: false, id: "", erro: erroLeigo(eContexto) };
    }
  }

  // barra do topo do Montar: mostra ONDE se está montando e o botão "assistir".
  function diretorFalaAtual() {
    var salvo = est.dados().diretorFala || {};
    var teto = Number(salvo.teto_s);
    return {
      ligado: salvo.ligado === true,
      teto_s: teto > 0 ? teto : 30,
      blocos: salvo.blocos || [],
      favoritos: salvo.favoritos || [],
      modo: salvo.modo === "automatico" ? "automatico" : "manual",
      seed: Number(salvo.seed) >= 0 ? Number(salvo.seed) : 0,
      blocoAtivo: -1
    };
  }
  function persistirDiretorFala(fala) {
    est.patch({ diretorFala: {
      ligado: fala && fala.ligado === true,
      teto_s: fala && Number(fala.teto_s) > 0 ? Number(fala.teto_s) : 30,
      modo: fala && fala.modo === "automatico" ? "automatico" : "manual",
      seed: fala && Number(fala.seed) >= 0 ? Number(fala.seed) : 0,
      blocos: fala && fala.blocos ? fala.blocos : [],
      favoritos: fala && fala.favoritos ? fala.favoritos : []
    } });
    if (mont && mont.diretor) { persistirRascunhoDiretor(mont.diretor, true); }
  }
  // ---- reorg da montagem (dropdown 2 eixos, spec 2026-07-19) ----
  // O dropdown "Como cortar?" só oferece assinaturas + nicho; o "institucional"
  // virou o papel "Espinha" da Fala e não aparece mais como cérebro de corte.
  function cerebroReceitaValida(id) {
    var validas = ["festa_eletronica", "formatura", "emocional", "nicho"];
    return validas.indexOf(id) >= 0 ? id : "nicho";
  }
  function cerebroRotulo(d) {
    if (!d.criativo || !d.criativo.ligado) { return "Por regras"; }
    var info = receitaCriativaInfo(d.criativo.receita);
    return info ? info.nome.split(" · ")[0] : "minha assinatura";
  }
  // papel da fala (2º eixo): off | camada | espinha. Traduz pro que o motor já
  // entende — Camada = a fala de hoje sobre a batida; Espinha = o modo
  // institucional (motor clássico + fala por baixo). NÃO muda o motor.
  function aplicarFalaPapel(d, papel) {
    d.falaPapel = (papel === "camada" || papel === "espinha") ? papel : "off";
    if (!d.fala) { d.fala = diretorFalaAtual(); }
    if (d.falaPapel === "off") { d.fala.ligado = false; d.modo = "batida"; }
    else if (d.falaPapel === "espinha") { d.fala.ligado = true; d.modo = "institucional"; }
    else { d.fala.ligado = true; d.modo = "batida"; }
  }
  function normalizarCutOrigin(origem) {
    return origem === "markers" ? "markers" : "musica";
  }
  function trocarCutOrigin(d, origem) {
    if (!d) { return d; }
    d.cutOrigin = normalizarCutOrigin(origem);
    return d;
  }
  function matrizDiretor(origem, dados) {
    dados = dados || {};
    origem = normalizarCutOrigin(origem);
    var marcadores = Math.max(0, Math.round(Number(dados.marcadores) || 0));
    var espacos = Math.max(0, marcadores - 1);
    var duracaoS = Math.max(0, Number(dados.duracaoS) || 0);
    var cpm = Math.max(0, Number(dados.cpm) || 0);
    var bpm = Math.max(0, Number(dados.bpm) || 0);
    var estimados = VIBE.previaDiretor && VIBE.previaDiretor.estimativaCortes ?
      VIBE.previaDiretor.estimativaCortes(duracaoS, cpm) : 0;
    var ehMarkers = origem === "markers";
    return {
      cutOrigin: origem,
      controles: {
        cpm: !ehMarkers,
        ritmoDensidade: !ehMarkers,
        energiaTakes: ehMarkers,
        ousadia: !ehMarkers,
        narrativa: true,
        posicaoTake: true,
        acervos: true,
        efeitos: true,
        receita: true,
        fala: true
      },
      quantidade: ehMarkers ? {
        literal: true, marcadores: marcadores, espacos: espacos,
        texto: marcadores + " markers → " + espacos + " espaços."
      } : {
        literal: false, estimados: estimados,
        texto: (bpm > 0 ? "grade de " + bpm + " BPM · " : "") +
          "aproximadamente " + estimados + " cortes/takes"
      }
    };
  }
  function regioesDiretorPorOrigem(regs, origem) {
    origem = normalizarCutOrigin(origem);
    return (regs || []).filter(function (r) {
      return origem === "markers" ? !!r.markers : !r.markers;
    });
  }
  function origemInicialDiretor(draft, mem, sequenceId, personalizado) {
    mem = mem || {}; sequenceId = String(sequenceId || "");
    var cams = camadasDoAlvo(mem.camadas || [], sequenceId, personalizado === true);
    var temMarkers = false, temMusica = false, i;
    for (i = 0; i < cams.length; i++) {
      if (ehCamadaMarkers(cams[i])) { temMarkers = true; } else { temMusica = true; }
    }
    function existe(origem) {
      return origem === "markers" ? temMarkers : (origem === "musica" ? temMusica : false);
    }
    var porSequencia = mem.diretorCutOriginPorSequencia || {};
    var salva = sequenceId ? porSequencia[sequenceId] : "";
    // ST (26/08): a escolha gravada na origem vale pra ST e vice-versa (uma família)
    if (!salva && sequenceId && VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.familiaDe) {
      var famIds = VIBE.sequenciaTrabalho.familiaDe(sequenceId).ids, iFam;
      for (iFam = 0; iFam < famIds.length && !salva; iFam++) { salva = porSequencia[famIds[iFam]] || ""; }
    }
    if (existe(salva)) { return salva; }
    // Se só há uma origem real nesta sequência, rascunho nenhum pode apontar para
    // a outra e abrir o Diretor com uma conta falsa de zero.
    if (temMarkers && !temMusica) { return "markers"; }
    if (temMusica && !temMarkers) { return "musica"; }
    salva = draft && draft.cutOrigin;
    if (existe(salva)) { return salva; }
    salva = mem.diretorCutOrigin; // compatibilidade com projetos anteriores à 9D
    if (existe(salva)) { return salva; }
    return temMarkers ? "markers" : "musica";
  }
  function persistirFalaPapel(d) {
    persistirDiretorFala(d.fala);
    try { est.patch({ diretorFalaPapel: d.falaPapel }); } catch (ePapel) {}
    persistirRascunhoDiretor(d, true);
  }
  // WP5f (F1/F8): a ordem do material tem três valores (ia · cronologica ·
  // minha). O booleano cronológico dos projetos antigos migra na leitura e
  // continua sendo gravado, derivado, para quem ainda o lê.
  function ordemCriativa(c) {
    var v = String((c && c.ordem) || "");
    if (v === "ia" || v === "cronologica" || v === "minha") { return v; }
    return c && c.cronologico === true ? "cronologica" : "ia";
  }
  function persistirCriativoDe(d) {
    d.criativo.ordem = ordemCriativa(d.criativo);
    d.criativo.cronologico = d.criativo.ordem === "cronologica";
    var cfgCriativo = {
      ligado: d.criativo.ligado === true,
      receita: d.criativo.receita,
      ousadia: normalizarOusadia(d.criativo.ousadia),
      ordem: d.criativo.ordem,
      cronologico: d.criativo.cronologico === true
    };
    mont.mem.diretorCriativo = cfgCriativo;
    try { ponte.salvarMemoria({ diretorCriativo: cfgCriativo }); }
    catch (e) { ui.toast("não consegui salvar o Diretor Criativo — confira se o projeto está salvo.", "erro"); }
    persistirRascunhoDiretor(d, true);
  }
  // marcador "?" (ou "🔒" quando travado) com o porquê no title (hover) — a
  // auto-explicação some da tela e volta só no hover (spec dropdown 2026-07-19).
  function fxHint(nota, travado) {
    var s = h("span", "fx-hint" + (travado ? " trava" : ""), travado ? "🔒" : "?");
    if (nota) { s.setAttribute("title", nota); s.setAttribute("aria-label", nota); }
    s.setAttribute("tabindex", "0");
    return s;
  }
  function campoMontar(label, control, nota, travado) {
    var f = h("div", "fx-fld fx-fld-tight");
    if (label) {
      var lbl = h("div", "fx-fld-lbl");
      lbl.appendChild(document.createTextNode(label));
      if (nota) { lbl.appendChild(fxHint(nota, travado)); }
      f.appendChild(lbl);
    }
    if (control) { f.appendChild(control); }
    return f;
  }
  function barraAbasMontar(atual, onPick) {
    var w = h("div", "fx-abas");
    [["cortar", "Cortar"], ["fala", "Fala"], ["efeitos", "Efeitos"], ["grade", "Grade"]].forEach(function (t) {
      var b = h("button", "fx-aba" + (atual === t[0] ? " on" : ""), t[1]);
      b.type = "button";
      b.addEventListener("click", function () { onPick(t[0]); });
      w.appendChild(b);
    });
    return w;
  }
  function copiaDiretor(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  }
  function estadoDiretorDuravel(d) {
    var projeto = null, selectionId = String(d.sourceSelectionId || "");
    var speechDuravel = null;
    try { projeto = VIBE.projectStore && VIBE.projectStore.lerProjeto(); } catch (e) {}
    if (!selectionId && projeto && projeto.sourceSelections) {
      selectionId = String(projeto.sourceSelections.activeId || "");
    }
    if (d.falaExistente && d.falaExistente.mode === "existingTimeline") {
      speechDuravel = copiaDiretor(d.falaExistente);
      speechDuravel.enabled = d.falaPapel === "espinha";
      speechDuravel.role = String(d.falaPapel || "off");
    } else {
      speechDuravel = { enabled: !!(d.fala && d.fala.ligado),
        role: String(d.falaPapel || "off"), config: copiaDiretor(d.fala || {}) || {} };
    }
    return {
      request: String(d.textoPedido || ""),
      cutOrigin: normalizarCutOrigin(d.cutOrigin),
      mode: String(d.modo || "batida"),
      source: String(d.fonte || "memoria"),
      narrative: String(d.narrativa || "arco"),
      cpm: Number(d.cpm) || 0,
      rhythm: String(d.estilo || "padrao"),
      cutPosition: String(d.corte || "automatico"),
      sourceSelectionId: selectionId || null,
      confirmedInterpretation: d.textoPedidoConfirmado === d.textoPedido && d.textoReceita ?
        copiaDiretor(d.textoReceita) : null,
      effects: { enabled: !!(d.efeitos && d.efeitos.ligado),
        selected: copiaDiretor((d.efeitos && d.efeitos.permitidos) || []) || [],
        colorCorrection: !!(d.efeitos && d.efeitos.correcao),
        grading: !!(d.efeitos && d.efeitos.grading) },
      recipe: { recipeKey: d.criativo && d.criativo.ligado ?
          String(d.criativo.receita || "nicho") : "regras",
        creativeEnabled: !!(d.criativo && d.criativo.ligado),
        boldness: normalizarOusadia(d.criativo && d.criativo.ousadia),
        order: ordemCriativa(d.criativo),
        chronological: !!(d.criativo && d.criativo.cronologico) },
      speech: speechDuravel
    };
  }
  function persistirRascunhoDiretor(d, silencioso) {
    var store = VIBE.projectStore;
    if (!store || typeof store.salvarRascunhoDiretor !== "function") {
      if (!silencioso) { ui.toast("A memória nova do Diretor não carregou. Nada foi planejado.", "erro"); }
      return null;
    }
    try {
      var duravel = estadoDiretorDuravel(d);
      // 1.5A: o rascunho guarda a assinatura do estado que o gerou (a ação de
      // stale fica pra Fase 4; aqui é só registro — falha vira ausência).
      try {
        if (VIBE.diretorForense && mont && mont.mem) {
          duravel.fingerprints = VIBE.diretorForense.fingerprintsDoEstado({
            mem: mont.mem, sequenceId: mont.sequenceId,
            cutOrigin: d && d.cutOrigin });
        }
      } catch (eFpDiretor) {}
      return store.salvarRascunhoDiretor(duravel);
    }
    catch (e) {
      if (!silencioso) { ui.toast("Não consegui salvar o pedido completo do Diretor: " + erroLeigo(e), "erro"); }
      return null;
    }
  }
  function agendarPersistenciaDiretor(d) {
    if (!mont) { return; }
    if (mont.diretorSalvarTimer) { clearTimeout(mont.diretorSalvarTimer); }
    mont.diretorSalvarTimer = setTimeout(function () {
      if (!mont || mont.diretor !== d) { return; }
      mont.diretorSalvarTimer = null;
      persistirRascunhoDiretor(d, true);
    }, 250);
  }
  function contextoEditPlanAtivo() {
    try {
      return VIBE.projectStore && VIBE.projectStore.contextoEditPlanAtivo ?
        VIBE.projectStore.contextoEditPlanAtivo() : null;
    } catch (e) { return null; }
  }
  // Um rascunho de pedido (directorDrafts) só pode voltar armado pro campo
  // "Descreva o vídeo" quando o editor REALMENTE confirmou aquela leitura
  // numa sessão anterior (confirmedInterpretation) — exatamente a mesma
  // condição que já valia pra textoPedidoConfirmado/textoReceita (ver
  // diretorConfigAtual). Sem isso, um pedido digitado e nunca confirmado
  // reidrata textoPedido (não vazio) enquanto textoPedidoConfirmado nasce
  // vazio de novo: os dois nunca mais empatam, e o gate de rodarDiretor()
  // ("Entenda e confirme a receita do pedido antes de montar") passa a
  // bloquear TODA montagem pra sempre — mesmo pelo dropdown "Como cortar?",
  // que nem usa texto livre (achado ao vivo, Rodada 4).
  function pedidoInicialSeguro(draft, pedidoInicial) {
    return (draft && draft.confirmedInterpretation) ? String(pedidoInicial || "") : "";
  }
  function diretorConfigAtual() {
    var receita = null, salvoFx, salvoCriativo, salvoPapel, d, projeto, drafts;
    var draft = null, recipeStored = null, speechStored = null, pedidoInicial = "";
    try { receita = briefing && briefing.ler().receita; } catch (e) {}
    try {
      projeto = VIBE.projectStore && VIBE.projectStore.lerProjeto();
      drafts = projeto && projeto.directorDrafts;
      if (drafts && drafts.activeId && drafts.byId[drafts.activeId]) {
        draft = drafts.byId[drafts.activeId];
        pedidoInicial = String(draft.request || "");
        recipeStored = draft.recipeId && projeto.recipes && projeto.recipes.byId[draft.recipeId];
        speechStored = draft.speechLayerId && projeto.speechLayers &&
          projeto.speechLayers.byId[draft.speechLayerId];
      }
    } catch (eProjeto) { pedidoInicial = ""; }
    if (!mont.diretor) {
      mont.diretor = { modo: String(draft && draft.mode ||
          (receita === "institucional" ? "institucional" : "batida")),
        cutOrigin: origemInicialDiretor(draft, mont.mem, mont.sequenceId, mont.personalizado),
        fonte: String(draft && draft.source || "memoria"), multi: "regiao", opcoes: "1",
        narrativa: String(draft && draft.narrative || "arco"),
        estilo: String(draft && draft.rhythm || "padrao"),
        cpm: draft && draft.cpm != null ? String(draft.cpm) : "41",
        corte: draft && draft.cutPosition && draft.cutPosition !== "automatico" ?
          String(draft.cutPosition) : "",
        generativo: false, receita: receita, textoPedido: pedidoInicialSeguro(draft, pedidoInicial),
        sourceSelectionId: String(draft && draft.sourceSelectionId || ""),
        textoPedidoConfirmado: draft && draft.confirmedInterpretation ? pedidoInicial : "",
        textoReceita: draft && draft.confirmedInterpretation ?
          copiaDiretor(draft.confirmedInterpretation) : null };
    }
    d = mont.diretor;
    if (d.cutOrigin !== "markers" && d.cutOrigin !== "musica") {
      d.cutOrigin = origemInicialDiretor(draft, mont.mem, mont.sequenceId, mont.personalizado);
    }
    if (!d.textoPedido && !d.textoPedidoTocado) {
      var pedidoSeguro = pedidoInicialSeguro(draft, pedidoInicial);
      if (pedidoSeguro) { d.textoPedido = pedidoSeguro; }
    }
    if (!d.criativo) {
      salvoCriativo = recipeStored || mont.mem.diretorCriativo || {};
      var criativoLegado = { ligado: salvoCriativo.ligado === true,
        receita: cerebroReceitaValida(receitaCriativaInfo(salvoCriativo.receita) ?
          salvoCriativo.receita : receitaCriativaPadrao(receita)),
        ousadia: normalizarOusadia(salvoCriativo.ousadia),
        cronologico: salvoCriativo.cronologico === true };
      d.criativo = recipeStored ? {
        ligado: recipeStored.creativeEnabled === true,
        receita: cerebroReceitaValida(receitaCriativaInfo(recipeStored.recipeKey) ?
          recipeStored.recipeKey : receitaCriativaPadrao(receita)),
        ousadia: normalizarOusadia(recipeStored.boldness),
        cronologico: recipeStored.chronological === true
      } : criativoLegado;
      d.criativo.ordem = recipeStored ?
        ordemCriativa({ ordem: recipeStored.order, cronologico: recipeStored.chronological === true }) :
        ordemCriativa({ ordem: salvoCriativo.ordem, cronologico: salvoCriativo.cronologico === true });
      d.criativo.cronologico = d.criativo.ordem === "cronologica";
    }
    salvoFx = mont.mem.diretorEfeitos || {};
    if (!d.efeitos) {
      d.efeitos = { ligado: draft && draft.effects ? draft.effects.enabled === true :
          salvoFx.ligado === true,
        permitidos: ((draft && draft.effects ? draft.effects.selected :
          salvoFx.permitidos) || DIR_FX_FAMILIAS).filter(function (x) {
          return DIR_FX_FAMILIAS.indexOf(x) >= 0;
        }),
        correcao: draft && draft.effects && draft.effects.colorCorrection != null ?
          draft.effects.colorCorrection === true : salvoFx.correcao === true,
        grading: draft && draft.effects && draft.effects.grading != null ?
          draft.effects.grading === true : salvoFx.grading === true };
    }
    if (!d.fala) {
      d.fala = speechStored && speechStored.config ?
        copiaDiretor(speechStored.config) : diretorFalaAtual();
    }
    if (!d.falaExistente && speechStored && speechStored.mode === "existingTimeline") {
      d.falaExistente = copiaDiretor(speechStored);
    }
    if (!d.falaPapel) {
      salvoPapel = d.falaExistente ? "espinha" :
        (speechStored ? speechStored.role : est.dados().diretorFalaPapel);
      if (salvoPapel === "camada" || salvoPapel === "espinha" || salvoPapel === "off") {
        aplicarFalaPapel(d, salvoPapel);
      } else {
        aplicarFalaPapel(d, d.fala.ligado ? (d.modo === "institucional" ? "espinha" : "camada") : "off");
      }
    }
    return d;
  }
  // A config do Diretor é fotografada UMA vez por montagem da estação (a guarda
  // "if (!mont.diretor)" acima) e vive em RAM até a estação ser remontada. Quem
  // escreve a MESMA memória por fora precisa poder invalidar essa foto: sem
  // isso, a próxima gravação feita a partir dela (guardarOrigemDiretor, por
  // exemplo) regravaria o pedido inteiro com os valores velhos e desfaria a
  // escolha do editor em silêncio. Só zera o cache; a próxima leitura relê o
  // projeto pelo caminho de sempre.
  function esquecerConfigDiretor() { if (mont) { mont.diretor = null; } }
  // renderMontarEdicao foi dobrada no fluxo unificado de renderDiretor (spec
  // 2026-07-19): a ideia irmã, o "Juntar takes em sequência" e a barra que
  // informa o destino vivem lá agora.

  // E3: monta os takes OURO na edição, 1 por chamada, com repaint entre cada —
  // o usuário VÊ a timeline se preenchendo. Só ADICIONA (OURO/BRUTOS intocados).
  async function montarAssistindo(btn, runner, prog) {
    if (mont.montando) { return; }   // trava SÍNCRONA anti-duplo-clique (antes de qualquer await)
    mont.montando = true;
    var ok = 0, projetoTrabalho = null;
    runner.running(true); prog.mostrar(true); prog.set(0, 1, "preparando a edição");
    try {
      projetoTrabalho = await capturarIdentidadeProjeto();
      var alvo = await garantirEdicaoAtiva();
      if (!alvo || !alvo.ok) { ui.toast("Não consegui preparar a timeline de edição.", "erro"); return; }
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        throw new Error("O projeto mudou durante a montagem. Reabra o projeto anterior para continuar.");
      }
      // Fase 3 (§7): OURO de TODOS os eventos marcados num pool único — não só o
      // acervo ativo. Cada take já traz o `_orig` resolvido no manifesto DELE.
      var poolInfo = _ouroMultiEvento();
      if (!poolInfo || !poolInfo.resolvidos) {
        VIBE.recusa.avisar("Decupe o movimento primeiro — não achei os takes ouro.",
          { tipo: "info", destino: "preparar", foco: ".modulo-decupar" });
        return;
      }
      var takes = poolInfo.takes;
      takes.sort(function (a, b) {
        if (a.src === b.src) { return (a["in"] || 0) - (b["in"] || 0); }
        return a.src < b.src ? -1 : 1;
      });
      if (poolInfo.falhas && poolInfo.falhas.length && takes.length) {
        ui.toast(poolInfo.falhas.length + " acervo(s) não carregaram — segui com os que deram: " + poolInfo.falhas.join(", "), "info");
      }
      if (!takes.length) { ui.toast("Nenhum take ouro pra montar.", "info"); return; }
      var totalDur = 0;
      takes.forEach(function (t) { totalDur += Math.max(0.1, (t.out || 0) - (t["in"] || 0)); });
      // item 12: só interrompe com pré-voo/confirmação quando a região JÁ TEM
      // cortes (risco real de sobrescrever trabalho manual) — região vazia roda direto.
      var temCortes = false;
      try {
        var dumpPre = ponte.jsonDe(await ponte.evalJsx("editarDumpTimeline", [String(alvo.id || "")]));
        var vidsPre = (dumpPre && dumpPre.video) || [];
        temCortes = vidsPre.some(function (c) {
          return !c.desabilitado && (c.track || 0) === 0 &&
            (c.start || 0) < totalDur - 0.05 && (c.end || 0) > 0.05;
        });
      } catch (eDump) { temCortes = true; }   // não deu pra checar: por segurança, confirma mesmo assim
      var segue = true;
      if (temCortes) {
        // regra sagrada: (re)montar sobrescreve a V1 da edição DO INÍCIO — confirma antes,
        // pra não clobberar cortes manuais que o usuário já tenha feito nela.
        segue = await new Promise(function (res) {
          ui.modal({
            titulo: "Montar na sua edição", familia: "vio",
            corpoHtml: "Vou colocar <b>" + takes.length + "</b> take(s) ouro na «" + alvo.nome + "», do início. " +
              "Essa região já tem cortes seus — vão ser sobrescritos.",
            ok: "montar", cancelar: "cancelar",
            aoOk: function () { res(true); }, aoCancelar: function () { res(false); }
          });
        });
      }
      if (!segue) { return; }
      prog.mostrar(true); prog.set(0, takes.length, "montando na edição");
      var pos = 0.0, falhas = [];
      var preparo = await ponte.prepararMidias(takes.map(function (take) {
        return { orig: take._orig || take.src, proxy: take._proxy || null };
      }));
      if (preparo && Number(preparo.restam) > 0) {
        throw new Error("ainda faltam " + preparo.restam + " mídia(s); nada foi montado");
      }
      if (preparo && preparo.proxies &&
          (preparo.proxies.erro || preparo.proxies.falharam ||
           (preparo.proxies.faltando || []).length)) {
        ui.toast("Alguns proxies não puderam ser ligados; esses takes usarão os originais.", "info");
      }
      for (var i = 0; i < takes.length; i++) {
        if (runner.foiCancelado()) { throw CANCELADO; }
        if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
          throw new Error("O projeto mudou durante a montagem. Reabra o projeto anterior para continuar.");
        }
        var t = takes[i];
        var ini = t["in"] || 0, fim = t.out || 0;
        var dur = Math.max(0.1, fim - ini);
        var orig = t._orig || t.src;   // original resolvido NO manifesto do evento do take (§7)
        try { await ponte.colocarTake(alvo.nome, alvo.id, orig, ini, fim, 0, pos); ok++; pos += dur; }
        catch (e) {
          // segue — mas GUARDA o motivo (auditoria 2026-07-08: "Montei 0 take(s)"
          // comemorava com tudo falhando em silêncio)
          if (falhas.length < 5) { falhas.push(erroLeigo(e)); }
        }
        prog.set(i + 1, takes.length, "montando na edição");
        await new Promise(function (r) { setTimeout(r, 120); });   // deixa o Premiere repintar
      }
      if (!ok) {
        ui.toast("Nenhum take entrou na «" + alvo.nome + "». Motivo: " +
          (falhas[0] || "desconhecido"), "erro");
      } else {
        var aviso = (takes.length - ok) ? " (" + (takes.length - ok) + " falharam: " + falhas[0] + ")" : "";
        marcarFeito("montar", true);
        ui.toast("Montei " + ok + " de " + takes.length + " take(s) ouro na «" + alvo.nome + "», V1 do início" + aviso + ".", ok === takes.length ? "ok" : "info");
      }
    } catch (eM) {
      if (eM === CANCELADO) {
        ui.toast("Cancelado — " + ok + (ok === 1 ? " take já tinha sido aplicado" : " takes já tinham sido aplicados") + "; Ctrl+Z desfaz.", "info");
      } else {
        ui.toast(erroLeigo(eM), "erro");
        mostrarFalhaEstacao("montar", eM, "Tentar de novo", function () { btn.click(); });
      }
    } finally {
      prog.mostrar(false); runner.running(false);
      mont.montando = false;
    }
  }

  async function escolherSequenciaAtivaComoAlvo(botao) {
    if (botao) { botao.setAttribute("disabled", "1"); }
    try {
      var info = await ponte.listarSeqs(), seqs = (info && info.seqs) || [];
      var ativaId = String((info && info.ativaId) || ""), ativa = null;
      for (var i = 0; i < seqs.length; i++) {
        if ((ativaId && String(seqs[i].id || "") === ativaId) ||
            (!ativaId && seqs[i].nome === info.ativa)) { ativa = seqs[i]; break; }
      }
      // O fallback pode ter trazido a A logo depois de abrir a aba. Nesse caso,
      // preserva a fotografia da timeline que o editor estava vendo ao entrar.
      if (mont.entradaAtiva && ativa && String(ativa.id || "") === String(mont.sequenceId || "") &&
          String(mont.entradaAtiva.id || "") !== String(ativa.id || "")) {
        ativa = mont.entradaAtiva;
      }
      if (!ativa || !ativa.id) {
        return ui.toast("Abra no Premiere a sequência em que quer montar e tente de novo.", "info");
      }
      salvarAlvoMontagem({ sequenceId: String(ativa.id), sequenceName: String(ativa.nome || ""),
        provenance: "user" });
      mont.entradaAtiva = null;
      var ed = await garantirEdicaoAtiva();
      if (!ed || !ed.ok) { throw new Error("não consegui ativar a sequência escolhida"); }
      mont.sequenceId = String(ed.id || ""); mont.sequenceName = String(ed.nome || "");
      mont.personalizado = true; mont.reconciliando = true;
      sincronizarTrilhaDoAlvo(mont.sequenceId);
      await reconciliarGradesNaTimeline(mont, ed);
      renderMontar();
      ui.toast("Agora o Montar trabalha na «" + ed.nome + "».", "ok");
    } catch (e) { ui.toast("Não consegui escolher esta sequência: " + erroLeigo(e), "erro"); }
    finally { if (botao) { botao.removeAttribute("disabled"); } }
  }

  function renderAlvoMontagem() {
    var box = h("div", "fx-adv");
    var alvo = alvoMontagemAtual(), nome = mont.sequenceName || "sequência ativa";
    var diverge = !!(alvo && String(alvo.sequenceId || "") !== String(mont.sequenceId || ""));
    box.appendChild(h("div", "fx-note",
      "🎬 sequência visível: «" + htmlSeguroMontagem(nome) + "»"));
    if (diverge) {
      box.appendChild(h("div", "fx-mini", "O vínculo anterior era «" +
        htmlSeguroMontagem(alvo.sequenceName || "outra sequência") +
        "». Ao aplicar, você escolhe nesta ou naquela."));
    }
    var escolher = ui.botao("Trabalhar nesta sequência", {
      familia: "vio", cta: true, icone: "montar",
      onClick: function () { escolherSequenciaAtivaComoAlvo(escolher); }
    });
    box.appendChild(escolher);
    box.appendChild(h("div", "fx-mini",
      "Markers, trilha, grade e Diretor ficam presos ao ID desta sequência."));
    return box;
  }

  function renderMontar() {
    var host = mont.host;
    if (mont.previaEntrada) {
      try { mont.previaEntrada.destruir(); } catch (ePreviaRedesenho) {}
      mont.previaEntrada = null;
    }
    host.innerHTML = "";
    // um redesenho global da estação (fila/reconciliação) não pode engolir o
    // assistente de grade aberto — devolve o host pro assistente vivo e sai
    // (o dono perdia a tela no meio do caminho e só o rascunho salvava).
    if (VIBE.grade && VIBE.grade.ativa && VIBE.grade.ativa() && VIBE.grade.remontar(host)) { return; }
    host.appendChild(fxSecHead("alvo", "Sequência de trabalho", "vio"));
    host.appendChild(renderAlvoMontagem());
    // ---- grade (item 12: vem PRIMEIRO — a montagem simples não compete mais
    // com o Diretor logo de cara) ----
    host.appendChild(fxSecHead("montar", "Grade na batida", "vio"));
    host.appendChild(h("p", "fx-note", "A batida da música (ou TAP) vira a régua — os cortes caem no tempo."));

    // + adicionar grade
    host.appendChild(renderAddGrade());
    // lista de camadas
    var lista = h("div", "fx-camlist"); lista.id = "fx-camlist";
    host.appendChild(lista);
    bindCamlist(lista);
    renderCamadas(lista);

    // ---- montar: fluxo único (spec 2026-07-19). Escolha "Como cortar?" (o
    // cérebro do corte), ajuste por categorias (Cortar/Fala/Efeitos/Grade) e um
    // botão só monta. A antiga divisão "Primeira montagem" × a seção separada do
    // Diretor morreu — eram o mesmo pipeline (rodarDiretor). ----
    host.appendChild(fxSecHead("minidiretor", "Montar", "ia"));
    host.appendChild(renderDiretor());

    oferecerResultadoPendente(host);
    if (feitasDerivadas().montar) { anexarProximaAcao(host, "montar"); }

    ui.balaoPrimeiraVisita("fluxo.montar",
      "Montar: prepare a grade na batida, escolha em «Como cortar?» e confira na prévia antes de aplicar.", host);
  }

  // O bloco PREPARAR antigo (campo de BPM solto + TAP + gerar/aplicar direto)
  // virou o assistente em 3 passos (grade.js, spec 2026-07-17): conferência
  // de olho e de ouvido ANTES de aplicar. Aqui fica só a porta de entrada.
  function renderAddGrade() {
    var box = h("div", "fx-adv");
    box.appendChild(ui.botao("Grade na batida", {
      familia: "vio", cta: true, icone: "colabatida",
      onClick: function () { abrirAssistenteGrade(null); }
    }));
    box.appendChild(h("div", "fx-mini",
      "o assistente lê a batida da música, você confere (luzinha + onda) e só então a grade entra."));

    // Caminho SECUNDÁRIO (pedido do editor, 20/jul): quando ele JÁ sabe o BPM e
    // quer a grade começando num ponto exato, passar pelo assistente é volta
    // demais. O botão abaixo abre os três controles na mão. O de cima continua
    // sendo o padrão — este é opcional e nasce fechado.
    var manual = renderGradeManual();
    manual.className = "fx-manual hidden";
    var abrir = ui.botao("Prefiro fazer na mão (eu digito o BPM)", { classe: "sec fx-btn-s" });
    abrir.addEventListener("click", function () {
      var fechado = manual.className.indexOf("hidden") >= 0;
      manual.className = "fx-manual" + (fechado ? "" : " hidden");
      var rot = abrir.querySelector("span");
      if (rot) {
        rot.textContent = fechado ? "Fechar o modo manual" : "Prefiro fazer na mão (eu digito o BPM)";
      }
    });
    box.appendChild(abrir);
    box.appendChild(manual);

    // Caminho TERCIÁRIO (pedido do editor, 2026-08-01): ele já marcou na mão,
    // com markers na timeline, EXATAMENTE onde quer cada corte. Aqui a grade não
    // é uma régua de BPM — é a lista literal desses tempos. O Diretor continua
    // escolhendo os takes; só o ONDE cortar passa a ser dele.
    //
    // Sem runner/cancelar: ler markers é uma chamada só e rápida — o botão
    // apenas se desabilita enquanto lê (o cancelar do runner não cancela um
    // evalJsx já em voo, seria botão que mente).
    var markersBtn = ui.botao("Usar meus markers da timeline", {
      classe: "sec fx-btn-s",
      onClick: function () { usarMarkersDaTimeline(null, markersBtn); }
    });
    box.appendChild(markersBtn);
    box.appendChild(h("div", "fx-mini",
      "leio os marcadores que VOCÊ colocou na timeline de edição e uso cada um como ponto de corte — os marcadores das grades do painel ficam de fora, e nenhum marcador seu é mexido."));

    // TRILHA VIRTUAL (pedido do editor, 02/08/2026): a trilha da edição pode ser
    // duas músicas cortadas na mão. Aqui o painel OUVE o que está na timeline —
    // sem exportar nada — e o Diretor passa a saber onde a música cresce, onde
    // ela abre e onde tem acento.
    var trilhaBtn = ui.botao(rotuloTrilha(), {
      classe: "sec fx-btn-s",
      onClick: function () { lerTrilhaDaTimeline(trilhaBtn); }
    });
    trilhaBtn.id = "fx-trilha-btn";
    box.appendChild(trilhaBtn);
    box.appendChild(h("div", "fx-mini",
      "ouço as músicas que já estão na sua timeline (mesmo cortadas e emendadas) " +
      "para o Diretor escolher os takes junto com a música. Não exporto nem mudo nada do seu áudio."));
    if (trilhaDaMemoria()) {
      box.appendChild(ui.botao("Remover os marcadores que eu sugeri", {
        classe: "sec fx-btn-s", onClick: function () { removerSugestoesDaTrilha(); }
      }));
    }
    return box;
  }

  // Estado da leitura da trilha, em língua de gente (regra: botão stateful).
  function trilhaDaMemoria() {
    var salvo = alvoMontagemAtual(), seq = String((mont && mont.sequenceId) ||
      (salvo && salvo.sequenceId) || "");
    var mapa = (mont.mem && mont.mem.trilhasPorSequencia) || {};
    var t = (seq && mapa[seq]) || (mont.mem && mont.mem.trilha);
    return (t && typeof t === "object" && t.path &&
      (!seq || trilhaValeParaAlvo(t, seq))) ? t : null;
  }
  function sincronizarTrilhaDoAlvo(sequenceId) {
    if (!mont || !mont.mem) { return; }
    var mapa = mont.mem.trilhasPorSequencia || {}, atual = mont.mem.trilha;
    if (atual && atual.sequenceId) { mapa[String(atual.sequenceId)] = atual; }
    mont.mem.trilhasPorSequencia = mapa;
    mont.mem.trilha = mapa[String(sequenceId || "")] || null;
    if (!mont.mem.trilha && VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.familiaDe) {
      var famTrilha = VIBE.sequenciaTrabalho.familiaDe(String(sequenceId || "")).ids, iTr;
      for (iTr = 0; iTr < famTrilha.length && !mont.mem.trilha; iTr++) { mont.mem.trilha = mapa[famTrilha[iTr]] || null; }
    }
    try { ponte.salvarMemoria({ trilha: mont.mem.trilha, trilhasPorSequencia: mapa }); }
    catch (e) {}
  }
  function rotuloTrilha() {
    var t = trilhaDaMemoria();
    if (!t) { return "Ler a trilha desta timeline"; }
    var n = ((t.resumo || {}).musicas || []).length;
    return "Trilha lida ✓ (" + n + " música" + (n === 1 ? "" : "s") + ") · reler";
  }
  function fmtMinSeg(s) {
    var v = Math.max(0, Math.round(Number(s) || 0));
    return Math.floor(v / 60) + ":" + (v % 60 < 10 ? "0" : "") + (v % 60);
  }
  // Impressão leve dos pedaços de áudio: é com ela que a gente descobre que o
  // editor recortou a trilha depois da leitura. (A assinatura "de verdade" é a
  // do python, dentro do trilha_obra.json; esta aqui é só o gatilho do aviso.)
  // marcaHost gravada pelo Som antes do WP2 era o JSON cru dos clipes; a
  // comparação com a assinatura «a|b;c» ficava sempre diferente e o aviso
  // «a trilha mudou» nunca apagava (gravação de 25/08). Normaliza os dois.
  function marcaHostNormalizada(marca) {
    var s = String(marca || "");
    if (s.charAt(0) === "[") {
      try { return marcaDaTrilhaHost({ clipes: JSON.parse(s) }); } catch (e) { return s; }
    }
    return s;
  }
  function marcaDaTrilhaHost(host) {
    var linhas = ((host || {}).clipes || []).map(function (c) {
      return [String(c.path || "").toLowerCase(), Number(c.startSeq) || 0,
        Number(c.endSeq) || 0, Number(c.sourceIn) || 0, Number(c.sourceOut) || 0,
        c.desabilitado ? 1 : 0, c.trilhaMuda ? 1 : 0].join("|");
    });
    linhas.sort();
    return linhas.join(";");
  }
  // Lê os clipes de áudio da sequência (host) → roda o trilha_timeline.py →
  // guarda o ponteiro na memória → conta o que achou e oferece os marcadores que
  // faltam. Nenhum passo mexe na trilha do editor.
  async function lerTrilhaDaTimeline(botao) {
    var projetoTrabalho = await capturarIdentidadeProjeto();
    if (!await edicaoProntaPraGrade()) { return; }
    if (botao) { botao.setAttribute("disabled", "1"); }
    try {
      // a timeline vai CRAVADA: o editor pode ter uma sequência de música em
      // foco, e ler a errada seria pior do que não ler (medido ao vivo 02/08)
      var edicao = await garantirEdicaoAtiva();
      var host = ponte.jsonDe(await ponte.evalJsx("editarLerTrilhaTimeline",
        [String((edicao && edicao.id) || "")]));
      if (!host || !(host.clipes || []).length) {
        return VIBE.recusa.avisar(
          "Não achei áudio nenhum nesta timeline. Coloque a música na edição e clique de novo.",
          { tipo: "info", rotulo: "Ouvir a timeline de novo",
            aoAgir: function () { lerTrilhaDaTimeline(botao); } });
      }
      // os marcadores dele entram como referência: só sugiro o que FALTA
      var cortes = [];
      try { cortes = await lerCortesDoEditor(String((edicao && edicao.id) || "")); }
      catch (eMk) { cortes = []; }
      var hostPath = ponte.gravarTmp("trilha_host.json", JSON.stringify(host));
      var pasta = ponte.pastaTrabalho();
      est.acao("ouvindo a trilha da timeline…");
      var ex = await ponte.rodarPython(ponte.BRAIN + "/editar/trilha_timeline.py",
        [hostPath, pasta, "--cortes", cortes.join(",")],
        function (p) { if (p && p.etapa) { est.acao(p.etapa); } }, {});
      var resumo = ex && ex.ultimaJson;
      if (!resumo) { throw new Error("não consegui ouvir a trilha"); }
      if (!(resumo.musicas || []).length) {
        return VIBE.recusa.avisar("Achei áudio na timeline, mas nenhum arquivo de música " +
          "(o som das câmeras eu ignoro). Coloque a música na edição e clique de novo.",
          { tipo: "info", rotulo: "Ouvir a timeline de novo",
            aoAgir: function () { lerTrilhaDaTimeline(botao); } });
      }
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        return ui.toast("O projeto mudou no meio da leitura; não guardei nada.", "info");
      }
      mont.mem.trilha = { path: resumo.path, sequenceId: resumo.sequenceId,
        assinatura: resumo.assinatura, marcaHost: marcaDaTrilhaHost(host),
        lidoEm: Date.now(), resumo: resumo };
      mont.mem.trilhasPorSequencia = mont.mem.trilhasPorSequencia || {};
      mont.mem.trilhasPorSequencia[String(resumo.sequenceId || mont.sequenceId || "")] = mont.mem.trilha;
      ponte.salvarMemoria({ trilha: mont.mem.trilha,
        trilhasPorSequencia: mont.mem.trilhasPorSequencia });
      if (botao) { var rot = botao.querySelector("span"); if (rot) { rot.textContent = rotuloTrilha(); } }
      mostrarTrilhaLida(resumo);
    } catch (e) {
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("montar", e, "Tentar de novo", function () { lerTrilhaDaTimeline(botao); });
      }
    } finally { if (botao) { botao.removeAttribute("disabled"); } }
  }
  // O que eu ouvi, em língua de gente + a oferta dos marcadores que faltam.
  function mostrarTrilhaLida(resumo) {
    var musicas = resumo.musicas || [], sugestoes = resumo.sugestoes || [];
    var linhas = musicas.map(function (m) {
      return "• <b>" + m.nome + "</b> — " + m.trechos + " pedaço" +
        (m.trechos === 1 ? "" : "s") + (m.bpm_sugerido ? " · ~" + m.bpm_sugerido + " BPM" : "");
    }).join("<br>");
    var corpo = "<b>" + musicas.length + " música" + (musicas.length === 1 ? "" : "s") +
      "</b> · " + resumo.trechos + " pedaço(s) · " + fmtMinSeg(resumo.dur_s) +
      " no total<br>" + linhas +
      "<br><br>Achei <b>" + (resumo.drops || []).length + " virada(s)</b> e <b>" +
      resumo.fills + " acento(s)</b>. O Diretor já vai usar isso para escolher os takes " +
      "de cada vão — onde a música cresce, entra material mais forte." +
      (resumo.silencios ? "<br><span class='mut'>" + resumo.silencios +
        " respiro(s) de silêncio na trilha.</span>" : "") +
      ((resumo.avisos || []).length ? "<br><span class='mut'>" +
        resumo.avisos.join(" · ") + "</span>" : "");
    if (sugestoes.length) {
      corpo += "<br><br><b>" + sugestoes.length + " momento(s) forte(s) sem marcador seu:</b> " +
        sugestoes.slice(0, 8).map(function (s) {
          return fmtMinSeg(s.t) + " (" + s.motivo + ")";
        }).join(" · ") + (sugestoes.length > 8 ? " …" : "") +
        "<br><span class='mut'>Se quiser, ponho marcadores neles (nome «trilha», " +
        "cor própria). Os seus não são tocados e dá pra remover só os meus depois.</span>";
    }
    ui.modal({
      titulo: "Ouvi a trilha desta timeline", familia: "vio", corpoHtml: corpo,
      ok: sugestoes.length ? "marcar os " + sugestoes.length + " momentos" : "fechar",
      cancelar: sugestoes.length ? "não, obrigado" : "",
      aoOk: function () { if (sugestoes.length) { plantarSugestoesDaTrilha(sugestoes); } },
      aoCancelar: function () {}
    });
  }
  async function plantarSugestoesDaTrilha(sugestoes) {
    var tempos = sugestoes.map(function (s) { return Number(s.t).toFixed(3); }).join(",");
    try {
      var r = ponte.parseOk(await ponte.evalJsx("editarPlantarMarkers",
        [tempos, "trilha", "3", String(mont.sequenceId || "")]));
      ui.toast(String(r).replace(/^\s*/, "") + " marcador(es) «trilha» na timeline. " +
        "Para tirá-los, use «Remover os marcadores que eu sugeri».", "ok");
      renderMontar();
    } catch (e) { ui.toast(erroLeigo(e), "erro"); }
  }
  async function removerSugestoesDaTrilha() {
    try {
      var restam = 1, voltas = 0;
      while (restam > 0 && voltas < 40) {
        var r = ponte.jsonDe(await ponte.evalJsx("editarLimparGridLote",
          ["trilha", "400", String(mont.sequenceId || "")]));
        restam = Number(r && r.restam) || 0; voltas++;
      }
      ui.toast("Tirei os marcadores que eu tinha sugerido; os seus ficaram.", "ok");
      renderMontar();
    } catch (e) { ui.toast(erroLeigo(e), "erro"); }
  }
  VIBE.fluxoTrilha = { lerTrilhaDaTimeline: lerTrilhaDaTimeline,
                       removerSugestoesDaTrilha: removerSugestoesDaTrilha,
                       marcaDaTrilhaHost: marcaDaTrilhaHost,
                       marcaHostNormalizada: marcaHostNormalizada };

  // Tempos dos markers do EDITOR na régua (mais as sugestões que ele aceitou):
  // as guias da batida (grid_*) nunca entram. Uma regra só (markers-proveniencia).
  async function lerCortesDoEditor(sequenceId) {
    var lido = ponte.jsonDe(await ponte.evalJsx("editarLerMarkersDetalhados",
      [String(sequenceId || "")]));
    var todos = (lido && lido.markers) || [];
    var p = VIBE.markersProveniencia;
    var meus = p && p.semGuias ? p.semGuias(todos) : todos;
    var out = [], i, t;
    for (i = 0; i < meus.length; i++) {
      t = Number(meus[i].t);
      if (isFinite(t) && t >= 0) { out.push(t); }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }
  // Lê os markers do editor e transforma na grade "markers" — mesmo caminho de
  // sempre (aplicarCamada → plantarCamada), pra herdar rollback A5, persistência
  // e lista. `idExistente` != null = reler os markers de uma camada já criada.
  async function usarMarkersDaTimeline(idExistente, botao) {
    // SEM pré-condição de música (pedido do editor, 2026-08-01): a trilha da
    // edição pode ter duas músicas cortadas na mão, então não existe "a música
    // do projeto" pra exigir. Esta grade se ancora na SEQUÊNCIA da edição.
    var projetoTrabalho = await capturarIdentidadeProjeto();
    if (!await edicaoProntaPraGrade()) { return; }   // os markers são lidos NA edição
    if (botao) { botao.setAttribute("disabled", "1"); }
    try {
      // só os cortes do editor: as guias da batida (grid_*) ficam de fora
      var cortes = await lerCortesDoEditor(String(mont.sequenceId || ""));
      if (cortes.length < 2) {
        return ui.toast("Achei " + cortes.length + " marcador(es) seu(s) nesta timeline. " +
          "Marque pelo menos 2 (cada par de marcadores vira um corte) e clique de novo.", "info");
      }
      var vaos = [], iV;
      for (iV = 1; iV < cortes.length; iV++) { vaos.push(cortes[iV] - cortes[iV - 1]); }
      var soma = 0, menor = vaos[0], maior = vaos[0];
      for (iV = 0; iV < vaos.length; iV++) {
        soma += vaos[iV];
        if (vaos[iV] < menor) { menor = vaos[iV]; }
        if (vaos[iV] > maior) { maior = vaos[iV]; }
      }
      var curtos = vaos.filter(function (v) { return v < 0.15; }).length;
      var segue = await new Promise(function (res) {
        ui.modal({
          titulo: "Usar os seus markers como grade", familia: "vio",
          corpoHtml: "Li <b>" + cortes.length + "</b> marcadores seus → <b>" + vaos.length +
            "</b> vão(s) · duração média <b>" + fmtVaoSeg(soma / vaos.length) + "</b> (mín " +
            fmtVaoSeg(menor) + " / máx " + fmtVaoSeg(maior) + ").<br>" +
            "O Diretor escolhe os takes; o <b>onde cortar</b> passa a ser seu." +
            (curtos ? "<br><span class='mut'>" + curtos + " vão(s) menor(es) que 0,15s vão ser fundidos com o vizinho.</span>" : "") +
            "<br><span class='mut'>Seus marcadores ficam onde estão — não planto nem apago nenhum. " +
            "A montagem troca só o VÍDEO: o áudio que você já cortou na edição continua igual.</span>",
          ok: "usar como grade", cancelar: "cancelar",
          aoOk: function () { res(true); }, aoCancelar: function () { res(false); }
        });
      });
      if (!segue) { return; }
      var extra = {
        tipoGrade: "markers", cutTimes: cortes,
        bpm: null, primeiraBatida: cortes[0], passo: 1,
        // o bloco do Diretor vai do 1º ao último marker, nem um frame além
        duracaoModo: "digitada", duracaoValor: cortes[cortes.length - 1] - cortes[0]
      };
      await aplicarCamada(extra, idExistente || null, null, projetoTrabalho);
    } catch (e) {
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("montar", e, "Tentar de novo", function () { usarMarkersDaTimeline(idExistente, botao); });
      }
    } finally { if (botao) { botao.removeAttribute("disabled"); } }
  }
  // segundos em português leigo (1 casa, vírgula) — resumo dos vãos dos markers
  // (o fmtSeg lá de cima é de MILISSEGUNDOS, do relógio de progresso)
  function fmtVaoSeg(s) { return (Math.round(Number(s) * 10) / 10).toFixed(1).replace(".", ",") + "s"; }
  VIBE.fluxoMarkers = { cortesDaCamada: cortesDaCamada, ehCamadaMarkers: ehCamadaMarkers };
  function abrirAssistenteGrade(cam, hostAlternativo, aoFecharAlternativo) {
    if (!VIBE.grade || !VIBE.grade.abrir) { ui.toast("O assistente de grade não carregou — reabra o painel.", "erro"); return; }
    var musicaBriefing = null, musicaProjeto = null, musicaBinding = null;
    var projeto = null;
    try { musicaBriefing = briefing && briefing.ler("musica"); } catch (eB) {}
    try {
      projeto = VIBE.projectStore && VIBE.projectStore.lerProjeto();
      if (projeto && projeto.soundtracks && projeto.soundtracks.activeId) {
        musicaProjeto = projeto.soundtracks.byId[projeto.soundtracks.activeId] || null;
        musicaBinding = (((projeto.hostBindings || {}).trackItems || {})[
          projeto.soundtracks.activeId]) || null;
      }
    } catch (eP) { musicaProjeto = null; }
    VIBE.grade.abrir(hostAlternativo || mont.host, {
      camada: cam || null,
      // multigrade: a grade-alvo é a CLICADA em "conferir / editar". Sem camada
      // é grade nova — nada de adotar a 1ª grade salva da sequência.
      editandoGradeId: cam ? String(cam.id || "") : null,
      sequenceId: String((mont && mont.sequenceId) || ""),
      projectId: String((VIBE.ponte.projetoAtual && VIBE.ponte.projetoAtual().id) || ""),
      musicaProjeto: musicaProjeto,
      musicaBinding: musicaBinding,
      musicaBriefing: musicaBriefing,
      aoFechar: function () {
        if (aoFecharAlternativo) { aoFecharAlternativo(); }
        else { renderMontar(); }
      }
    });
  }

  // roda analisar_trilha.py e devolve o JSON da última linha; no dev, um mock realista
  function analisarTrilha(args, mock) {
    if (!ponte.disponivel()) {
      return Promise.resolve({ sugestao: 124, bpm_bruto: 123.7, fase_s: 0.12, dur_s: 214.9, drop_s: 7.75,
        secoes: { pre_drop: [0, 7.75], drop: [7.75, 180.2], fade: [180.2, 214.9] },
        fills: [{ compasso: 12, t: 23.2, intensidade: 1.8 }] });
    }
    // no CEP: rodarPython captura a última linha JSON solta do analisar_trilha em ex.ultimaJson
    return ponte.rodarPython(args[0], args.slice(1), function () {}, {}).then(function (ex) {
      var j = ex.ultimaJson || ex.estimativa;
      if (!j) { throw new Error("não consegui ler a trilha"); }
      return j;
    });
  }

  // A5 (R2): planta os markers e SÓ ENTÃO grava a camada na memória. Falhou o
  // plantio DESTA camada → ela sai da lista e NADA é salvo (verdade única —
  // acabou a grade listada que "não existe" na régua, mapa §6.6).
  async function plantarCamada(nova, ancora, opcoes) {
    var existente = camadaNoMesmoInicio(mont.mem, nova);
    var antesExistente = null, adicionou = false, antesAncora, antesExpandido;
    if (existente) {
      if (!mesmoVinculoCamada(existente, nova)) {
        ui.toast("Já existe uma grade neste ponto. Edite ou remova a anterior antes de usar outra música.", "info");
        return false;
      }
      // Rollback deixou a receita sem markers e o editor criou de novo no
      // mesmo ponto: atualiza o MESMO id, nunca empilha uma região de duração 0.
      antesExistente = JSON.parse(JSON.stringify(existente));
      antesAncora = mont.ancoras[existente.id]; antesExpandido = mont.expandido[existente.id];
      var idExistente = existente.id, corExistente = existente.corIdx;
      for (var kDup in nova) {
        if (nova.hasOwnProperty(kDup) && kDup !== "id" && kDup !== "corIdx") {
          existente[kDup] = nova[kDup];
        }
      }
      existente.id = idExistente; existente.corIdx = corExistente;
      nova = existente;
    } else {
      mont.mem.camadas.push(nova); adicionou = true;
    }
    if (ancora != null) { mont.ancoras[nova.id] = ancora; }
    mont.expandido[nova.id] = false;
    var r = await reconstruirTudo(opcoesReconstruir(opcoes, nova.id));
    var plantou = !!(r && r.porCam && r.porCam[nova.id] === true);
    if (!plantou) {
      if (adicionou) {
        var cs = mont.mem.camadas;
        for (var i = 0; i < cs.length; i++) { if (cs[i] === nova) { cs.splice(i, 1); break; } }
      } else if (antesExistente) {
        for (var kLimpa in nova) { if (nova.hasOwnProperty(kLimpa)) { delete nova[kLimpa]; } }
        for (var kVolta in antesExistente) {
          if (antesExistente.hasOwnProperty(kVolta)) { nova[kVolta] = antesExistente[kVolta]; }
        }
      }
      if (adicionou || antesAncora === undefined) { delete mont.ancoras[nova.id]; }
      else { mont.ancoras[nova.id] = antesAncora; }
      if (adicionou || antesExpandido === undefined) { delete mont.expandido[nova.id]; }
      else { mont.expandido[nova.id] = antesExpandido; }
      renderCamadas(document.getElementById("fx-camlist"));
      return false;
    }
    if (nova.hasOwnProperty("_janelaMusicaAnterior")) { delete nova._janelaMusicaAnterior; }
    try { salvarGradeCanonica(nova); }
    catch (eCanonica) {
      if (adicionou) {
        for (var iDesfaz = 0; iDesfaz < mont.mem.camadas.length; iDesfaz++) {
          if (mont.mem.camadas[iDesfaz] === nova) { mont.mem.camadas.splice(iDesfaz, 1); break; }
        }
      } else if (antesExistente) {
        for (var kDesfaz in nova) { if (nova.hasOwnProperty(kDesfaz)) { delete nova[kDesfaz]; } }
        for (var kAntes in antesExistente) {
          if (antesExistente.hasOwnProperty(kAntes)) { nova[kAntes] = antesExistente[kAntes]; }
        }
      }
      if (adicionou || antesAncora === undefined) { delete mont.ancoras[nova.id]; }
      else { mont.ancoras[nova.id] = antesAncora; }
      if (adicionou || antesExpandido === undefined) { delete mont.expandido[nova.id]; }
      else { mont.expandido[nova.id] = antesExpandido; }
      await reconstruirTudo();
      ui.toast("Não consegui guardar a Grade no projeto; desfiz os marcadores novos. (" + erroLeigo(eCanonica) + ")", "erro");
      renderCamadas(document.getElementById("fx-camlist"));
      return false;
    }
    salvarMem(); renderCamadas(document.getElementById("fx-camlist"));
    await reconciliarGradesNaTimeline(mont, { id: mont.sequenceId, nome: mont.sequenceName,
      personalizado: mont.personalizado });
    return true;
  }

  // aplica a camada montada pelo assistente (grade.js). É o miolo que o fluxo
  // antigo fazia depois da análise: aviso de posição, guarda do projeto,
  // markers na régua e SÓ ENTÃO a memória (A5), lista e toast com verdade.
  // -> { ok } | { ok:false, cancelado } | { ok:false, pendente }
  // opcoes.soSeLivre: uma grade de música nova NÃO desfaz a escolha explícita
  // de markers do editor (gravação de 25/08: reanalisar a música devolvia o
  // Diretor pra batida sem ninguém pedir). A escrita durável (rascunho +
  // legado) é a mesma do card Música: projectStore.salvarOrigemCortes.
  function guardarOrigemDiretor(origem, opcoes) {
    origem = normalizarCutOrigin(origem);
    opcoes = opcoes || {};
    if (!mont || !mont.mem) { return false; }
    var seqIdOrigem = String(mont.sequenceId || "");
    var atual = null;
    try {
      atual = VIBE.diretorSnapshot.resolver({ sequenceId: seqIdOrigem,
        mem: mont.mem, personalizado: mont.personalizado });
      if (opcoes.soSeLivre && origem !== "markers" && atual.origem === "markers") {
        return false;
      }
      atual = VIBE.diretorSnapshot.gravar(seqIdOrigem, { origem: origem });
      mont.mem = carregarMem();
      if (mont.diretor) { trocarCutOrigin(mont.diretor, atual.origem); }
    } catch (eSnapshot) { return false; }
    // D3: diretorSnapshot grava a verdade e mantém os campos antigos apenas
    // como espelhos. A estação só recarrega a foto devolvida pela porta única.
    return true;
  }
  function rascunhoDiretorAtivo() {
    try {
      var projeto = VIBE.projectStore.lerProjeto();
      return projeto.directorDrafts.byId[projeto.directorDrafts.activeId] || null;
    } catch (e) { return null; }
  }
  async function aplicarCamada(extra, idExistente, ancora, projetoTrabalho, pularAvisoPosicao, opcoes) {
    if (!await edicaoProntaPraGrade({ escrever: true })) { return { ok: false }; }   // grade cai na ST, nunca nos brutos/decupada
    extra.sequenceId = String(mont.sequenceId || "");
    var lista = document.getElementById("fx-camlist");
    if (idExistente) {
      var cam = camById(idExistente);
      if (!cam) {
        ui.toast("Não achei essa grade no projeto — ela pode ter sido removida.", "erro");
        return { ok: false };
      }
      // A5: guarda o estado anterior pra DESFAZER se o plantio falhar —
      // a memória só muda quando os markers desta camada plantarem.
      var antesCam = JSON.parse(JSON.stringify(cam));
      var antesAncora = mont.ancoras[cam.id], antesMoveu = mont.moveu[cam.id];
      for (var k in extra) { if (extra.hasOwnProperty(k)) { cam[k] = extra[k]; } }
      if (ancora != null) { mont.ancoras[cam.id] = ancora; delete mont.moveu[cam.id]; }
      var rEdit = await reconstruirTudo(opcoesReconstruir(opcoes, cam.id));
      if (!(rEdit && rEdit.porCam && rEdit.porCam[cam.id] === true)) {
        for (var kV in antesCam) { if (antesCam.hasOwnProperty(kV)) { cam[kV] = antesCam[kV]; } }
        for (var kN in extra) { if (extra.hasOwnProperty(kN) && !antesCam.hasOwnProperty(kN)) { delete cam[kN]; } }
        if (antesAncora === undefined) { delete mont.ancoras[cam.id]; } else { mont.ancoras[cam.id] = antesAncora; }
        if (antesMoveu === undefined) { delete mont.moveu[cam.id]; } else { mont.moveu[cam.id] = antesMoveu; }
        renderCamadas(lista);
        return { ok: false };
      }
      if (cam.hasOwnProperty("_janelaMusicaAnterior")) { delete cam._janelaMusicaAnterior; }
      try { salvarGradeCanonica(cam); }
      catch (eCanonicaEdit) {
        for (var kC in cam) { if (cam.hasOwnProperty(kC)) { delete cam[kC]; } }
        for (var kA in antesCam) { if (antesCam.hasOwnProperty(kA)) { cam[kA] = antesCam[kA]; } }
        if (antesAncora === undefined) { delete mont.ancoras[cam.id]; } else { mont.ancoras[cam.id] = antesAncora; }
        if (antesMoveu === undefined) { delete mont.moveu[cam.id]; } else { mont.moveu[cam.id] = antesMoveu; }
        await reconstruirTudo();
        ui.toast("Não consegui guardar a Grade no projeto; restaurei a anterior. (" + erroLeigo(eCanonicaEdit) + ")", "erro");
        renderCamadas(lista);
        return { ok: false };
      }
      salvarMem(); renderCamadas(lista);
      await reconciliarGradesNaTimeline(mont, { id: mont.sequenceId, nome: mont.sequenceName,
        personalizado: mont.personalizado });
      if (ehCamadaMarkers(cam)) {
        guardarOrigemDiretor("markers");
        var nMk = cortesDaCamada(cam).length;
        est.acao("markers relidos · " + nMk + " marcadores");
        ui.toast("Reli seus markers na «" + nomeEdicao() + "»: " + nMk + " marcadores · " +
          (nMk - 1) + " vão(s). Nenhum marcador seu foi mexido.", "ok");
        return { ok: true, id: cam.id };
      }
      guardarOrigemDiretor("musica", { soSeLivre: true });
      est.acao("grade " + cam.bpm + " BPM atualizada");
      // wp5e: em modo «manter» nada foi plantado — dizer «markers refeitos»
      // seria mentir pra quem acabou de pedir pra NÃO mexer na régua. E o
      // próprio card já ecoa «grade guardada · as guias… não estão na régua»,
      // então o toast seria a segunda vez que se diz a mesma coisa.
      if (!(opcoes && opcoes.modo === "manter")) {
        ui.toast("Grade de " + cam.bpm + " BPM atualizada na «" + nomeEdicao() + "» — markers refeitos.", "ok");
      }
      return { ok: true, id: cam.id };
    }
    var nova = novaCamada(mont.mem, extra);
    if (!pularAvisoPosicao && !await confirmarPosicao(nova)) {
      return { ok: false, cancelado: true };
    }
    if (projetoTrabalho && !(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
      guardarResultadoPendente(projetoTrabalho, { acao: "grade", dados: { camada: nova, ancora: ancora || 0 } });
      return { ok: false, pendente: true };
    }
    if (!(await plantarCamada(nova, ancora, opcoes))) { return { ok: false }; }
    if (extra.origemMusica === "briefing" && briefing && briefing.marcarMusicaAplicada) {
      try { briefing.marcarMusicaAplicada(); } catch (eMA) {}
    }
    if (ehCamadaMarkers(nova)) {
      guardarOrigemDiretor("markers");
      var nMkNova = cortesDaCamada(nova).length;
      est.acao("grade pelos markers · " + nMkNova + " marcadores");
      ui.toast("Grade pelos SEUS markers na «" + nomeEdicao() + "»: " + nMkNova +
        " marcadores · " + (nMkNova - 1) + " vão(s) pro Diretor preencher.", "ok");
      return { ok: true, id: nova.id };
    }
    guardarOrigemDiretor("musica", { soSeLivre: true });
    var dropsCam = dropsDaMusica(nova.musica);
    var offTl = nova.musica ? offsetTimelineDaMusica(nova.musica) : 0;
    est.acao("grade " + nova.bpm + " BPM · 1ª em " + nova.primeiraBatida.toFixed(2) + "s");
    if (!(opcoes && opcoes.modo === "manter")) {
      ui.toast("Grade de " + nova.bpm + " BPM na «" + nomeEdicao() + "»" +
        (dropsCam.length ? " · drop " + fmtT(tempoDoDrop(dropsCam[0]) + offTl) : ""), "ok");
    }
    return { ok: true, id: nova.id };
  }

  // ================================================================
  //  MODO MANUAL DA GRADE (reativado 20/jul)
  //
  //  O bloco PREPARAR antigo morreu no 87bca6a junto com a UI que competia com
  //  o assistente. O que fazia falta não era a tela: eram os TRÊS controles —
  //  (a) passo/duração que ele define, (b) BPM digitado ou por TAP, (c) a grade
  //  começando no playhead. Voltam aqui como caminho opcional, reusando o motor
  //  inteiro (novaCamada → confirmarPosicao → plantarCamada → regioes/gerarGrid).
  //  Nada de régua nova: o TAP é o mesmo do assistente (grade.js).
  // ================================================================

  // BPM que ele digita: aceita vírgula (é o separador do teclado dele) e
  // devolve 0 pra qualquer coisa que não seja um BPM de verdade.
  // faixa sã de BPM (batidas por minuto), escolhida pelo editor em 20/jul: a
  // MESMA que o _tapPush da grade aplica ao toque. Fora dela não é batida de
  // música — 999999 fazia a régua cobrir 0,24 s "com sucesso" e 0,001 dava 1
  // marker a cada 16 min; ambos viram 0 = "não li um BPM válido".
  var BPM_MANUAL_MIN = 40, BPM_MANUAL_MAX = 300;
  function lerBpmManual(txt) {
    var n = parseFloat(String(txt == null ? "" : txt).replace(",", "."));
    return (isFinite(n) && n >= BPM_MANUAL_MIN && n <= BPM_MANUAL_MAX) ? n : 0;
  }
  // TAP: o motor sobreviveu no assistente — reusa, não duplica a régua.
  function tapManual(taps, agora) {
    if (VIBE.grade && VIBE.grade._tapPush) { return VIBE.grade._tapPush(taps, agora); }
    return null;
  }
  // Monta o "extra" da camada a partir do que ele escolheu. Puro de propósito:
  // é a parte que dá pra provar sem o Premiere aberto.
  function extraGradeManual(op) {
    op = op || {};
    var inicio = Number(op.playhead);
    if (!isFinite(inicio) || inicio < 0) { inicio = 0; }
    var passo = Number(op.passo);
    if (!(passo > 0)) { passo = 1; }
    var modo = op.ateModo === "digitada" ? "digitada" :
      (op.ateModo === "proxima" ? "proxima" : "musica");
    var seg = Number(String(op.ateSegundos == null ? "" : op.ateSegundos).replace(",", ".")) || 0;
    // "digitada" em branco/0 não é uma duração — mesma armadilha que o fix M1
    // matou em regioes(): sem isto a grade nascia até o horizonte de +5 min.
    if (modo === "digitada" && !(seg > 0)) { modo = "proxima"; seg = 0; }
    var extra = {
      bpm: lerBpmManual(op.bpm),
      primeiraBatida: inicio,
      passo: passo,
      duracaoModo: modo,
      duracaoValor: modo === "digitada" ? seg : 0
    };
    // "até o fim da música" sem música vinculada = até onde o ÁUDIO da timeline
    // termina (regra herdada do caminho por playhead antigo). Sem áudio depois
    // do cursor não existe teto: cai pra "próxima" em vez de inventar um.
    var fim = Number(op.fimAudio);
    if (modo === "musica") {
      if (isFinite(fim) && fim > inicio) { extra.musica = { fim_timeline: fim }; }
      else { extra.duracaoModo = "proxima"; }
    }
    return extra;
  }
  VIBE.gradeManual = { extra: extraGradeManual, lerBpm: lerBpmManual, tap: tapManual };

  function renderGradeManual() {
    var box = h("div", "fx-manual");
    var cfg = (mont && mont.mem && mont.mem.config) || {};

    // (b) BPM: digitado à mão OU batido no TAP
    var bpmIn = fxInput("", "num"); bpmIn.setAttribute("placeholder", "BPM");
    var tapBtn = ui.botao("TAP", { classe: "sec fx-btn-narrow" });
    var taps = [];
    var dica = h("div", "fx-mini", "digite o BPM ou bata o TAP no ritmo da música");
    tapBtn.addEventListener("click", function () {
      var bpm = tapManual(taps, Date.now());
      if (bpm) { bpmIn.value = String(bpm); }
      dica.textContent = bpm ? (bpm + " BPM · " + taps.length + " batidas") : "continua batendo…";
    });
    var linha = h("div", "fx-row");
    linha.appendChild(fxField("Batidas por minuto (BPM)", bpmIn));
    var tapWrap = h("div", "fx-btn-narrow"); tapWrap.appendChild(tapBtn);
    linha.appendChild(tapWrap);
    box.appendChild(linha); box.appendChild(dica);

    // (a) passo e duração — mesmas opções do ⚙, que também dá o valor inicial
    var selPasso = fxSelect([
      { v: "4", t: "compasso (4 batidas)" }, { v: "1", t: "batida" },
      { v: "0.5", t: "meia batida" }, { v: "0.25", t: "1/4 de batida" }
    ], String(cfg.padraoPasso || 1));
    box.appendChild(fxField("Marcar a cada", selPasso));

    var selAte = fxSelect([
      { v: "musica", t: "até o fim da música" },
      { v: "proxima", t: "até a próxima grade (ou " + (cfg.horizonteMin || 5) + " min)" },
      { v: "digitada", t: "quantos segundos eu digitar" }
    ], cfg.padraoDuracao || "musica");
    var segIn = fxInput("", "num"); segIn.setAttribute("placeholder", "segundos");
    var segWrap = fxField("Quantos segundos", segIn);
    segWrap.style.display = selAte.value === "digitada" ? "" : "none";
    selAte.addEventListener("change", function () {
      segWrap.style.display = selAte.value === "digitada" ? "" : "none";
    });
    box.appendChild(fxField("Até onde vai a grade", selAte));
    box.appendChild(segWrap);

    // (c) começa no playhead
    var runner = novoRunner();
    var criar = ui.botao("Criar a grade aqui no playhead", {
      familia: "vio", icone: "cortebatida",
      onClick: function () {
        criarGradeManual(runner, {
          bpm: bpmIn.value, passo: parseFloat(selPasso.value),
          ateModo: selAte.value, ateSegundos: segIn.value
        });
      }
    });
    runner.registrar(criar);
    box.appendChild(criar);
    box.appendChild(h("div", "fx-mini",
      "a grade nasce onde o cursor da timeline estiver — posicione ele antes de clicar."));
    anexarRunner(box, runner, true);
    return box;
  }

  // Gate de API nativa (regra da casa, conferido 20/jul): o Premiere NÃO expõe
  // "grade de markers por BPM" — nem no CEP nem no UXP. O que existe é
  // seq.markers.createMarker (um marker por vez), que é exatamente o que o
  // motor da grade já usa no jsx. Evidência negativa registrada: não há API
  // nativa a adotar aqui, então esta função não reimplementa nada — ela só lê o
  // playhead (editarPlayhead, nativo) e entrega pro motor de sempre.
  async function criarGradeManual(runner, campos) {
    campos = campos || {};
    var bpm = lerBpmManual(campos.bpm);
    if (!(bpm > 0)) { return ui.toast("Digite o BPM (ou bata o TAP) antes de criar a grade.", "info"); }
    var projetoTrabalho = await capturarIdentidadeProjeto();
    if (!await edicaoProntaPraGrade()) { return; }   // o playhead é lido NA edição
    runner.running(true);
    try {
      var s = parseFloat(ponte.parseOk(await ponte.evalJsx("editarPlayhead",
        [String(mont.sequenceId || "")])));
      if (!isFinite(s)) { throw new Error("não consegui ler onde o cursor está na timeline"); }
      var fimAudio = 0;
      if (campos.ateModo === "musica") {
        try {
          var dump = ponte.jsonDe(await ponte.evalJsx("editarDumpTimeline",
            [String(mont.sequenceId || "")]));
          (dump.audio || []).forEach(function (c) { if (c.end > fimAudio) { fimAudio = c.end; } });
        } catch (eDump) {}
      }
      var extra = extraGradeManual({
        bpm: bpm, playhead: s, passo: campos.passo,
        ateModo: campos.ateModo, ateSegundos: campos.ateSegundos, fimAudio: fimAudio
      });
      if (campos.ateModo === "musica" && extra.duracaoModo !== "musica") {
        ui.toast("Não achei áudio depois do cursor — a grade vai até a próxima grade (ou o horizonte do ⚙).", "info");
      }
      // âncora fica null de propósito: âncora é o que o vigia usa pra perceber
      // que a MÚSICA se moveu, e a grade manual não tem música vinculada
      // (camadasComMusica ignora quem não tem fonteAudio/nodeId). Gravar uma
      // âncora aqui seria dado morto — o caminho por playhead antigo também
      // não gravava.
      var r = await aplicarCamada(extra, null, null, projetoTrabalho);
      if (r && r.ok) { est.acao("grade " + bpm + " BPM · 1ª em " + s.toFixed(2) + "s (playhead)"); }
    } catch (e) {
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("montar", e, "Tentar de novo", function () { criarGradeManual(runner, campos); });
      }
    }
    finally { runner.running(false); }
  }

  function confirmarPosicao(cam) {
    return new Promise(function (res) {
      var atras = false;
      camadasDoAlvo(mont.mem.camadas || [], mont.sequenceId, mont.personalizado)
        .forEach(function (c) { if (c.primeiraBatida > cam.primeiraBatida + 1e-6) { atras = true; } });
      if (!atras || mont.mem.config.avisos === false) { res(true); return; }
      var naoAvisar = false;
      var m = ui.modal({
        titulo: "Essa grade começa mais cedo", familia: "vio",
        corpoHtml: "Essa grade começa <b>antes</b> de uma que já existe. A posição manda: ela pode refatiar a região da grade seguinte. Adicionar mesmo assim?" +
          "<label class='fx-chk'><input type='checkbox' id='fx-naoavisar'> não avisar de novo (religa no ⚙)</label>",
        ok: "adicionar assim", cancelar: "cancelar",
        // "não avisar de novo" = a MESMA preferência config.avisos do ⚙ (migração do v3)
        aoOk: function () { if (naoAvisar) { mont.mem.config.avisos = false; salvarMem(); } res(true); },
        aoCancelar: function () { res(false); }
      });
      var cb = m.el.querySelector("#fx-naoavisar");
      if (cb) { cb.addEventListener("change", function () { naoAvisar = cb.checked; }); }
    });
  }

  // R7: o JSON guarda a RECEITA; markers na sequenceId guardam a realização.
  // Reconciliar nunca apaga camadas: só carimba o estado que a UI/portão leem.
  async function reconciliarGradesNaTimeline(base, ed) {
    if (!base || !base.mem) { return { ok: false }; }
    base.sequenceId = String((ed && ed.id) || base.sequenceId || "");
    base.sequenceName = String((ed && ed.nome) || base.sequenceName || "");
    base.personalizado = ed && ed.personalizado === true;
    var cams = camadasDoAlvo(base.mem.camadas || [], base.sequenceId,
      base.personalizado), ligadas = [], starts = null;
    for (var iL = 0; iL < cams.length; iL++) {
      // markers ficam de fora do vigia: eles não se movem junto com a música (o
      // editor marcou onde queria o corte, não onde a trilha estava).
      if (ehCamadaMarkers(cams[iL])) { continue; }
      var chave = cams[iL].clipeMusicaNodeId || cams[iL].fonteAudio;
      if (chave) { ligadas.push({ cam: cams[iL], chave: chave }); }
    }
    if (ligadas.length && await vigiaContinuaNaSequencia(base)) {
      try {
        starts = ponte.jsonDe(await ponte.evalJsx("editarVigiaCamadas", [
          JSON.stringify(ligadas.map(function (x) { return x.chave; })), base.sequenceId
        ]));
      } catch (eMusica) { starts = null; }
    }
    var mudou = false, falhouLeitura = false, falhouStore = false;
    for (var i = 0; i < cams.length; i++) {
      var cam = cams[i], g = null, leu = false, startInfo = null;
      // markers: não existe grid_<id> na régua pra conferir — a receita É a lista
      // de tempos, então a camada já nasce realizada nesta timeline.
      if (ehCamadaMarkers(cam)) {
        mudou = definirRealizacao(cam, "realized", base.sequenceId) || mudou;
        continue;
      }
      try {
        g = ponte.jsonDe(await ponte.evalJsx("editarLerGrid",
          [markerNome(cam), base.sequenceId]));
        leu = !!g;
      } catch (eGrid) { falhouLeitura = true; }
      if (!leu) { continue; }
      for (var iM = 0; iM < ligadas.length; iM++) {
        if (ligadas[iM].cam === cam && starts instanceof Array) { startInfo = starts[iM]; break; }
      }
      // < 3 pontos = menos de 2 vãos: não é grade (o pré-voo recusa; o card
      // não pode dizer «plantada ✓» — gravação de 25/08)
      var estadoRealizacao = (!g.n || Number(g.n) < 3) ? "needs_replant" :
        (startInfo && Number(startInfo.start) < 0 ? "music_missing" : "realized");
      mudou = definirRealizacao(cam, estadoRealizacao, base.sequenceId) || mudou;
      try {
        if (VIBE.projectStore && VIBE.projectStore.reconciliarGradeHost) {
          VIBE.projectStore.reconciliarGradeHost({
            legacyLayerId: cam.id, sequenceId: base.sequenceId,
            sequenceName: base.sequenceName, state: estadoRealizacao,
            markers: { name: markerNome(cam), count: Number(g.n) || 0,
              start: Number(g.inicio) || 0, end: Number(g.fim) || 0 },
            trackItem: startInfo && Number(startInfo.start) >= 0 ? {
              trackItemId: startInfo.trackItemId || cam.clipeMusicaTrackItemId || "",
              mediaNodeId: startInfo.mediaNodeId || cam.clipeMusicaNodeId || "",
              trackIndex: startInfo.track, startSeq: startInfo.startSeq != null ? startInfo.startSeq : startInfo.start,
              endSeq: startInfo.endSeq, sourceIn: startInfo.sourceIn,
              sourceOut: startInfo.sourceOut, sourcePath: startInfo.path || cam.fonteAudio || ""
            } : null
          });
        }
      } catch (eStore) { falhouStore = true; }
      if (estadoRealizacao === "needs_replant" || estadoRealizacao === "music_missing") {
        delete base.moveu[cam.id]; delete base.ancoras[cam.id];
      } else if (startInfo && Number(startInfo.start) >= 0) {
        base.ancoras[cam.id] = Number(startInfo.start); delete base.moveu[cam.id];
      }
    }
    base.reconciliando = false;
    if (mudou) {
      try { ponte.salvarMemoria({ camadas: base.mem.camadas }); }
      catch (eSalvarReal) { ui.toast("Conferi a grade, mas não consegui salvar esse estado.", "erro"); }
      if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
    }
    if (mont === base) { renderCamadas(document.getElementById("fx-camlist")); }
    if (falhouLeitura) { ui.toast("Não consegui conferir todas as grades nesta timeline; nenhuma receita foi apagada.", "info"); }
    if (falhouStore) { ui.toast("Conferi a timeline, mas não consegui guardar toda a conferência no projeto.", "erro"); }
    return { ok: !falhouLeitura && !falhouStore, mudou: mudou };
  }

  // Hosts VIVOS da lista de grades fora do #fx-camlist (Montar ▸ Som, modo
  // «Grades da música»). Nada é duplicado: quem desenha continua sendo
  // renderCamadas — aqui só ficam registrados os outros hosts que querem o
  // MESMO desenho quando a lista muda (reconciliação, remover, re-ancorar…).
  var camlistExtras = [];
  function camlistExtrasVivos() {
    var vivos = [], i, el;
    for (i = 0; i < camlistExtras.length; i++) {
      el = camlistExtras[i].host;
      if (el && el.parentNode && document.body && document.body.contains(el)) {
        vivos.push(camlistExtras[i]);
      }
    }
    camlistExtras = vivos;
    return vivos;
  }
  function registrarCamlist(host, opts) {
    var vivos = camlistExtrasVivos(), i;
    for (i = 0; i < vivos.length; i++) {
      if (vivos[i].host === host) { vivos[i].opts = opts; return; }
    }
    vivos.push({ host: host, opts: opts });
    bindCamlist(host, opts);
  }
  function ecoarCamlist(origem) {
    if (!mont || !mont.mem) { return; }
    var vivos = camlistExtrasVivos(), i;
    for (i = 0; i < vivos.length; i++) {
      if (vivos[i].host !== origem) { renderCamadas(vivos[i].host, vivos[i].opts || {}); }
    }
  }

  // lista "já criadas": conferir/editar reabre o assistente no passo 2 (a
  // MESMA porta de criar); a edição por campos soltos morreu com o PREPARAR.
  function renderCamadas(lista, opts) {
    if (lista == null) { lista = document.getElementById("fx-camlist"); }
    if (!opts) { ecoarCamlist(lista); }
    if (!lista) { return; }
    var regs = regioes(mont.mem);
    if (!regs.length) {
      lista.innerHTML = "";
      lista.appendChild(h("div", "fx-empty", "Nenhuma grade ainda. O botão acima abre o assistente que lê a batida com você."));
      atualizarSelectDiretor(regs);
      return;
    }
    var html = "";
    for (var i = 0; i < regs.length; i++) {
      var r = regs[i], cam = r.cam, cor = CORES[cam.corIdx % 8];
      var estadoRealizacao = realizacaoDaCamada(cam, mont.sequenceId);
      var moveu = mont.moveu[cam.id] !== undefined;
      var drops = dropsDaMusica(cam.musica);
      var offsetTL = offsetTimelineDaMusica(cam.musica);
      html += "<div class='fx-cam' data-id='" + cam.id + "'>";
      html += "<div class='fx-camhead'>";
      html += "<span class='fx-camdot' style='background:" + cor + ";color:" + cor + "'></span>";
      html += "<span class='fx-camnome'>" + rotuloCamada(r, i) + "</span>";
      if (moveu) { html += "<button class='fx-reanc piscar' data-btn='reanc'>música se moveu — re-ancorar?</button>"; }
      else { html += "<span class='fx-camspan'>" + fmtT(r.inicio) + " → " + fmtT(r.fim) + "</span>"; }
      html += "</div>";
      if (mont.reconciliando) {
        html += "<div class='fx-mini'>conferindo esta grade na timeline…</div>";
      } else if (estadoRealizacao === "needs_replant") {
        html += "<div class='fx-mini'>A grade está guardada, mas não está nesta timeline.</div>";
      } else if (estadoRealizacao === "music_missing") {
        html += "<div class='fx-mini'>A grade está guardada, mas a música vinculada não está nesta timeline.</div>";
      } else if (estadoRealizacao === "realized") {
        html += "<div class='fx-mini'>" + (r.markers
          ? (r.nCortes + " marcadores seus · " + (r.nCortes - 1) + " vão(s) pro Diretor preencher")
          : (estimarMarkers(r) + " marcadores" +
             (drops.length ? " · drop " + fmtT(tempoDoDrop(drops[0]) + offsetTL) : ""))) + "</div>";
      } else {
        html += "<div class='fx-mini'>Ainda não consegui conferir esta grade na timeline.</div>";
      }
      html += "<div class='fx-actions'>";
      if (estadoRealizacao === "needs_replant" && !mont.reconciliando) {
        html += "<button class='btn fx-btn-s' data-btn='replantar'>Recolocar a grade nesta timeline</button>";
      }
      // markers não abrem o assistente (ele conta batida; aqui não há batida) —
      // pra mudar os cortes o editor mexe nos markers e lê de novo.
      if (r.markers) {
        html += "<button class='btn sec fx-btn-s' data-btn='relermarkers'>reler meus markers</button>";
      } else {
        html += "<button class='btn sec fx-btn-s' data-btn='conferir'>conferir / editar</button>";
      }
      html += "<button class='btn sec fx-btn-s fx-del' data-btn='remover'>remover</button>";
      html += "</div></div>";
    }
    lista.innerHTML = html;
    atualizarSelectDiretor(regs);
  }
  function camById(id) {
    for (var i = 0; i < mont.mem.camadas.length; i++) { if (mont.mem.camadas[i].id === id) { return mont.mem.camadas[i]; } }
    return null;
  }
  function bindCamlist(lista, opts) {
    lista.addEventListener("click", function (ev) {
      var camEl = ev.target.closest ? ev.target.closest(".fx-cam") : null;
      if (!camEl) { return; }
      var cam = camById(camEl.getAttribute("data-id")); if (!cam) { return; }
      var btnEl = ev.target.closest("[data-btn]");
      if (!btnEl) { return; }
      ev.stopPropagation();
      var acao = btnEl.getAttribute("data-btn");
      var r = handleCamBtn(acao, cam, btnEl, opts);
      // "conferir" abre o assistente NO host — repintar agora apagaria ele; o
      // aviso ao dono da lista vem no aoFechar do assistente.
      if (!opts || !opts.aoMudar || acao === "conferir") { return; }
      var avisar = function () { try { opts.aoMudar(); } catch (eAviso) {} };
      if (r && r.then) { r.then(avisar, avisar); } else { avisar(); }
    });
  }
  async function handleCamBtn(btn, cam, btnEl, opts) {
    var lista = document.getElementById("fx-camlist");
    if (btn === "conferir") {
      // editar = a MESMA porta de criar: o assistente reabre no passo 2
      abrirAssistenteGrade(cam, opts && opts.host, opts && opts.aoMudar);
      return;
    }
    if (btn === "relermarkers") { return usarMarkersDaTimeline(cam.id); }
    if (btn === "remover") {
      if (!await edicaoProntaPraGrade({ escrever: true, criar: false })) { return; }   // limpa na ST, não na seq em foco
      try { await limparGridEmLotes(markerNome(cam)); }
      catch (eL) { ui.toast(erroLeigo(eL), "erro"); return; }
      var cs = mont.mem.camadas;
      for (var i = 0; i < cs.length; i++) { if (cs[i] === cam) { cs.splice(i, 1); break; } }
      delete mont.ancoras[cam.id]; delete mont.moveu[cam.id]; delete mont.expandido[cam.id];
      salvarMem(); renderCamadas(lista); reconstruirTudo();
      est.acao("grade removida"); ui.toast("Grade removida · as vizinhas re-esticam sozinhas", "ok");
      return;
    }
    if (btn === "replantar") {
      if (!await edicaoProntaPraGrade({ escrever: true })) { return; }
      var replantio = await reconstruirTudo();
      if (!(replantio && replantio.porCam && replantio.porCam[cam.id] === true)) { return; }
      salvarMem(); renderCamadas(lista);
      if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
      est.acao("grade recolocada nesta timeline");
      ui.toast("Grade recolocada nesta timeline.", "ok");
      return;
    }
    if (btn === "reanc") { return reancorar(cam); }
  }
  async function reancorar(cam) {
    var nova = mont.moveu[cam.id]; if (nova === undefined) { return; }
    var anc = mont.ancoras[cam.id];
    var delta = (anc === undefined) ? 0 : (nova - anc);
    var antesCam = JSON.parse(JSON.stringify(cam)), antesAncora = anc, antesMoveu = nova;
    cam.primeiraBatida += delta;
    if (cam.musica && cam.musica.offset_timeline != null) { cam.musica.offset_timeline += delta; }
    mont.ancoras[cam.id] = nova; delete mont.moveu[cam.id];
    var r = await reconstruirTudo();
    if (!(r && r.porCam && r.porCam[cam.id] === true)) {
      for (var kLimpa in cam) { if (cam.hasOwnProperty(kLimpa)) { delete cam[kLimpa]; } }
      for (var kVolta in antesCam) { if (antesCam.hasOwnProperty(kVolta)) { cam[kVolta] = antesCam[kVolta]; } }
      if (antesAncora === undefined) { delete mont.ancoras[cam.id]; } else { mont.ancoras[cam.id] = antesAncora; }
      mont.moveu[cam.id] = antesMoveu;
      renderCamadas(document.getElementById("fx-camlist"));
      return;
    }
    salvarMem(); renderCamadas(document.getElementById("fx-camlist"));
    est.acao("grade re-ancorada (" + delta.toFixed(2) + "s)"); ui.toast("Grade re-ancorada na música", "ok");
  }
  // ST (26/08): o último alvo que edicaoProntaPraGrade resolveu (a sequência de
  // trabalho) — sem vínculo de montagem ainda, o toast dizia «DECUPA.VIDEO ▸ EDIÇÃO A»
  // enquanto as guias iam pra «DECUPADO_OURO_06 [IDEIA A]» (aceite vivo S4).
  var ultimoAlvoTrabalho = null;
  function nomeEdicao() {
    var alvo = alvoMontagemAtual();
    return (mont && mont.sequenceName) || (alvo && alvo.sequenceName) ||
      (ultimoAlvoTrabalho && ultimoAlvoTrabalho.nome) ||
      setupAtual().seqEdicao || NOME_EDICAO;
  }
  // Qualquer caminho que escreve/apaga grid passa por aqui: garante a EDIÇÃO ativa
  // ANTES de tocar em seq.markers — senão a grade cai na decupada/bruto que
  // estiver em foco (ex.: usuário editou o BPM com um clipe individual aberto).
  //
  // O MOTIVO da recusa mora em ed.erro (garantirEdicaoAtiva guarda o recado do
  // sequence-context lá). Ele era jogado fora e todas as falhas viravam a mesma
  // frase — «clique na timeline de edição» — que só serve pra UMA delas. As
  // outras (host mudo/timeout, leitura de sequência superada por outra leitura,
  // troca de projeto em curso, nenhuma sequência aberta) mandavam o editor
  // repetir um gesto que nunca ia resolver, e o dono do Mac não tinha como
  // saber qual das cinco era. Agora o recado real vai junto — é o que separa
  // «botão morto» de bug com endereço.
  function motivoDaEdicao(ed) {
    var motivo = ed && ed.erro ? String(ed.erro) : "";
    return motivo ? " (" + motivo + ")" : "";
  }
  // ST (26/08): música, grade e markers do plugin só numa SEQUÊNCIA DE TRABALHO
  // (spec 2026-08-26-sequencia-de-trabalho-design.md). Leitura (sem
  // opcoes.escrever): se a ativa tem ST, aponta pra ela — é lá que a grade mora —
  // sem criar nada. Escrita: garante a ST; cria (popup de formato por cima de
  // tudo) quando a ativa não é do plugin, a não ser que opcoes.criar === false.
  // Devolve o `ed` da ST, ou null quando o editor cancelou / falhou (já avisado).
  async function alvoDeTrabalho(ed, opcoes) {
    var stApi = VIBE.sequenciaTrabalho;
    if (!ed || !ed.ok || !stApi) { return ed; }
    opcoes = opcoes || {};
    if (!opcoes.escrever || opcoes.criar === false) {
      var st = stApi.stCorrente ? stApi.stCorrente(ed.id) : null;
      if (st && st.id && st.id !== String(ed.id || "")) {
        return { id: st.id, nome: st.nome, ok: true, projectId: ed.projectId,
          personalizado: !ehNomeEdicaoVibe(st.nome), origem: { id: String(ed.id || ""), nome: String(ed.nome || "") },
          redirecionado: true };
      }
      if (st && st.id) { ed.origem = { id: st.origemId, nome: st.origemNome }; }
      return ed;
    }
    var r;
    try {
      var ctxAtual = VIBE.sequenceContext && VIBE.sequenceContext.atual ? VIBE.sequenceContext.atual() : null;
      var fmt = (ctxAtual && String(ctxAtual.sequenceID || "") === String(ed.id || "")) ? ctxAtual : {};
      r = await stApi.garantirParaMusica({ id: ed.id, nome: ed.nome, w: fmt.w, h: fmt.h, fps: fmt.fps },
        { perguntar: opcoes.perguntar !== false });
    } catch (eST) {
      ui.toast("Não consegui preparar a sequência de trabalho: " + erroLeigo(eST), "erro");
      return null;
    }
    if (!r || r.cancelado) {
      ui.toast("Nada foi mexido — a sequência de trabalho não foi criada.", "info");
      return null;
    }
    if (!r.st || !r.st.id) { return ed; }
    return { id: String(r.st.id), nome: String(r.st.nome || ""), ok: true, projectId: ed.projectId,
      personalizado: !ehNomeEdicaoVibe(r.st.nome), origem: r.origem || null, trocou: !!r.trocou };
  }
  async function edicaoProntaPraGrade(opcoesST) {
    var ed = await garantirEdicaoAtiva();
    if (ed && ed.ok) {
      var alvo = await alvoDeTrabalho(ed, opcoesST);
      if (!alvo) {
        // Aceite S4 (26/08): este `false` era a Única saída MUDA da guarda —
        // quem chama (grade.js::confirmarMusica) lia como «parei» e congelava
        // o passo 1 sem dizer nada. alvoDeTrabalho já avisa nos dois casos
        // dele (cancelou / não consegui preparar); o aviso aqui é a rede: a
        // guarda NUNCA recusa em silêncio.
        ui.toast("Não segui: a sequência de trabalho não ficou pronta. " +
          "Nada foi mexido — tente de novo.", "info");
        return false;
      }
      ed = alvo;
      ultimoAlvoTrabalho = { id: String(ed.id || ""), nome: String(ed.nome || "") };
      if (mont) {
        mont.sequenceId = String(ed.id || ""); mont.sequenceName = String(ed.nome || "");
        mont.personalizado = ed.personalizado === true;
        mont.origem = ed.origem || null;
      }
      return true;
    }
    // "ler", não "ativar": este caminho NUNCA ativa timeline nenhuma (F9A) —
    // o verbo antigo prometia uma coisa que o código não faz.
    ui.toast("Não consegui ler a «" + (ed ? ed.nome : NOME_EDICAO) +
      "» — a grade não foi mexida. Deixe a timeline de edição aberta e tente de novo." +
      motivoDaEdicao(ed), "erro");
    return false;
  }
  // A5 (R2): NUNCA desiste em silêncio — devolve {ok, porCam, total} e diz o
  // que faltou. porCam[id]=true só quando os markers daquela camada plantaram;
  // é isso que decide se a camada pode ser gravada na memória (verdade única).
  // opcoes.apenas = [ids]: só estas camadas são (re)plantadas — uma ação nos
  // markers do editor nunca replanta a grade da música (gravação de 25/08:
  // cada leitura do Som replantava grid_c1 e a leitura seguinte engolia as
  // guias, 19 -> 21). opcoes.modo = "manter": replanta só quem já tem guias
  // na régua; camada nova ou com guias fora fica GUARDADA sem plantar — é
  // «Usar markers da batida» que planta. Sem opcoes = "plantar" (como sempre).
  function opcoesReconstruir(opcoes, camId) {
    opcoes = opcoes || {};
    var out = { modo: opcoes.modo === "manter" ? "manter" : "plantar" };
    if (opcoes.apenas instanceof Array) { out.apenas = opcoes.apenas.map(String); }
    else if (opcoes.apenasEsta && camId) { out.apenas = [String(camId)]; }
    return out;
  }
  async function reconstruirTudo(opcoes) {
    opcoes = opcoes || {};
    var apenas = null, iA;
    if (opcoes.apenas instanceof Array) {
      apenas = {};
      for (iA = 0; iA < opcoes.apenas.length; iA++) { apenas[String(opcoes.apenas[iA])] = true; }
    }
    var modo = opcoes.modo === "manter" ? "manter" : "plantar";
    var regs = regioes(mont.mem);
    if (!regs.length) { return { ok: true, porCam: {}, total: 0 }; }
    var invalidas = {}, nInvalidas = 0;
    for (var iV = 0; iV < regs.length; iV++) {
      if (!regiaoValida(regs[iV])) { invalidas[regs[iV].cam.id] = false; nInvalidas++; }
    }
    if (nInvalidas) {
      ui.toast("Não refiz a grade: duas grades começam no mesmo ponto ou o fim não vem depois do início. Nada foi mexido.", "erro");
      return { ok: false, porCam: invalidas, total: 0, motivo: "regiao" };
    }
    var ed = await garantirEdicaoAtiva();
    if (!ed || !ed.ok) {
      ui.toast("Não consegui refazer as grades — não consegui ler a «" +
        (ed ? ed.nome : NOME_EDICAO) + "». Nada foi mexido; tente de novo." +
        motivoDaEdicao(ed), "erro");
      return { ok: false, porCam: {}, total: 0, motivo: "edicao" };
    }
    ed = await alvoDeTrabalho(ed, { escrever: true });   // ST: as guias moram na cópia de trabalho
    if (!ed) { return { ok: false, porCam: {}, total: 0, motivo: "st" }; }
    mont.sequenceId = String(ed.id || ""); mont.sequenceName = String(ed.nome || "");
    mont.origem = ed.origem || mont.origem || null;
    var teto = mont.mem.config.tetoMarkers || 4000, usado = 0, total = 0, falhou = 0, e1 = null;
    var porCam = {};
    for (var i = 0; i < regs.length; i++) {
      // Grade de markers: os marcadores são DO EDITOR — o painel não planta nem
      // apaga nenhum. Sucesso vacuoso pra a camada entrar/ficar na memória sem
      // furar o rollback A5 (porCam[id] é o que autoriza a gravação).
      if (regs[i].markers) {
        definirRealizacao(regs[i].cam, "realized", mont.sequenceId);
        porCam[regs[i].cam.id] = true;
        continue;
      }
      if (apenas && !apenas[String(regs[i].cam.id)]) { continue; }
      // wp5e (26/08) — SOBRESCREVE a decisão do WP2 («manter replanta quem já
      // tem guias, pra ficar em sincronia»): em modo «manter» NUNCA se planta,
      // nem quando as guias já estão na régua. O dono reclamou exatamente de
      // chegar em «Onde os cortes vão cair?» com marker já plantado. A
      // sincronia depois de re-analisar virou gesto explícito («recolocar as
      // guias»), e o card sabe que ela está pendente comparando a assinatura
      // carimbada no plantio com a da grade de agora.
      if (modo === "manter") {
        if (realizacaoDaCamada(regs[i].cam, mont.sequenceId) !== "realized") {
          // guardada, sem plantar: as guias entram na régua só pelo gesto do editor
          definirRealizacao(regs[i].cam, "needs_replant", mont.sequenceId);
        }
        porCam[regs[i].cam.id] = true;
        continue;
      }
      try {
        var r = await gerarGrid(regs[i].cam, regs[i], Math.max(0, teto - usado));
        var mm = /^OK (\d+)/.exec(String(r) || "");
        var n = mm ? parseInt(mm[1], 10) : estimarMarkers(regs[i]);
        usado += n; total += n;
        definirRealizacao(regs[i].cam, "realized", mont.sequenceId, assinaturaGrade(regs[i].cam));
        // o carimbo é do PLANTIO: definirRealizacao devolve false quando o
        // estado não muda (replantar a mesma camada), então grava aqui também
        regs[i].cam.realizacao.grid = assinaturaGrade(regs[i].cam);
        porCam[regs[i].cam.id] = true;
      } catch (e) { falhou++; porCam[regs[i].cam.id] = false; if (!e1) { e1 = e; } }
    }
    if (falhou) { ui.toast("Não consegui refazer " + falhou + " grade(s): " + erroLeigo(e1), "erro"); }
    if (total >= teto) { ui.toast("Teto de " + teto + " markers atingido — as grades foram cortadas (aumente no ⚙).", "info"); }
    return { ok: !falhou, porCam: porCam, total: total };
  }
  // Rótulo da camada na lista/select. Grade de markers não tem BPM: mostrar
  // "null BPM" era o jeito mais rápido de o editor achar que quebrou.
  function rotuloCamada(r, i) {
    if (r && r.markers) { return "Markers da timeline · " + r.nCortes + " cortes"; }
    return "grade " + (i + 1) + " · " + r.cam.bpm + " BPM";
  }
  function atualizarSelectDiretor(regs, elOpt) {
    var dc = elOpt || document.getElementById("fx-dir-camada");
    if (!dc) { return; }
    var sel = dc.value;
    dc.innerHTML = regs.map(function (r, i) { return "<option value='" + r.cam.id + "'>" + rotuloCamada(r, i) + "</option>"; }).join("");
    // só restaura a seleção se a grade ainda EXISTE — restaurar id de grade
    // deletada deixava o select vazio e o Diretor caía calado na primeira
    // camada (rascunho fantasma; decisão 2026-07-10).
    var existe = regs.some(function (r) { return String(r.cam.id) === String(sel); });
    if (sel && existe) { dc.value = sel; }
  }

  // ---- vigia da música (re-ancorar piscante) ----
  var vigiaTimer = null, vigiaEmVoo = false, vigiaToken = 0, vigiaVisibilidade = null;
  function pararVigiaMusica() {
    if (vigiaTimer) { clearInterval(vigiaTimer); vigiaTimer = null; }
    if (vigiaVisibilidade) {
      document.removeEventListener("visibilitychange", vigiaVisibilidade);
      vigiaVisibilidade = null;
    }
    vigiaToken++;
    vigiaEmVoo = false;
  }
  function camadasComMusica(base) {
    var out = [];
    base = base || mont;
    if (!base || !base.mem) { return out; }
    camadasDoAlvo(base.mem.camadas || [], base.sequenceId, base.personalizado).forEach(function (c) {
      var chave = c.clipeMusicaNodeId || c.fonteAudio;
      if (chave && realizacaoDaCamada(c, base.sequenceId) === "realized") {
        out.push({ id: c.id, chave: chave, cam: c });
      }
    });
    return out;
  }
  async function vigiaContinuaNaSequencia(base) {
    if (!base || !base.sequenceId || !base.sequenceName) { return false; }
    try {
      var info = await ponte.listarSeqs();
      if (!info || String(info.ativa || "") !== String(base.sequenceName)) { return false; }
      if (info.ativaId) { return String(info.ativaId) === String(base.sequenceId); }
      var seqs = info.seqs || [];
      for (var i = 0; i < seqs.length; i++) {
        if (String(seqs[i].nome) === String(info.ativa) &&
            String(seqs[i].id) === String(base.sequenceId)) { return true; }
      }
    } catch (e) {}
    return false;
  }
  async function sincronizarAncoras(base) {
    base = base || mont;
    var cams = camadasComMusica(base); if (!cams.length) { return; }
    if (!(await vigiaContinuaNaSequencia(base))) { return; }
    try {
      var arr = ponte.jsonDe(await ponte.evalJsx("editarVigiaCamadas",
        [JSON.stringify(cams.map(function (c) { return c.chave; })), base.sequenceId]));
      for (var i = 0; i < arr.length && i < cams.length; i++) { if (arr[i].start >= 0) { base.ancoras[cams[i].id] = arr[i].start; } }
    } catch (e) {}
  }
  function iniciarVigia(base) {
    pararVigiaMusica();
    var meuMont = base || mont, meuToken = vigiaToken;
    var id = setInterval(function () {
      if (!meuMont.host || !meuMont.host.isConnected || mont !== meuMont) { pararVigiaMusica(); return; }
      if (!document.hidden) { vigiar(meuMont, meuToken); }
    }, 2000);
    vigiaTimer = id;
    vigiaVisibilidade = function () {
      if (!document.hidden && meuMont.host && meuMont.host.isConnected && mont === meuMont) {
        vigiar(meuMont, meuToken);
      }
    };
    document.addEventListener("visibilitychange", vigiaVisibilidade);
    if (!document.hidden) { vigiar(meuMont, meuToken); }
  }
  async function vigiar(meuMont, meuToken) {
    if (document.hidden || meuToken !== vigiaToken || vigiaEmVoo || !meuMont ||
        !meuMont.host || !meuMont.host.isConnected || mont !== meuMont) { return; }
    vigiaEmVoo = true;
    var cams = camadasComMusica(meuMont);
    if (!cams.length) { vigiaEmVoo = false; return; }
    if (!(await vigiaContinuaNaSequencia(meuMont))) { vigiaEmVoo = false; return; }
    var arr;
    try { arr = ponte.jsonDe(await ponte.evalJsx("editarVigiaCamadas",
      [JSON.stringify(cams.map(function (c) { return c.chave; })), meuMont.sequenceId])); }
    catch (e) { vigiaEmVoo = false; return; }
    if (!(arr instanceof Array)) { vigiaEmVoo = false; return; }
    if (meuToken !== vigiaToken || document.hidden || !meuMont.host.isConnected || mont !== meuMont) { vigiaEmVoo = false; return; }
    var mudou = false;
    for (var i = 0; i < arr.length && i < cams.length; i++) {
      var id = cams[i].id, start = arr[i].start; if (start < 0) { continue; }
      var anc = meuMont.ancoras[id];
      if (anc === undefined) { meuMont.ancoras[id] = start; continue; }
      if (Math.abs(start - anc) > 0.03) {
        if (meuMont.moveu[id] === undefined || Math.abs(meuMont.moveu[id] - start) > 0.03) {
          meuMont.moveu[id] = start;
          definirRealizacao(cams[i].cam, "moved", meuMont.sequenceId);
          mudou = true;
        }
      }
    }
    if (mudou && meuMont.host.isConnected && mont === meuMont) {
      try { ponte.salvarMemoria({ camadas: meuMont.mem.camadas }); } catch (eSalvarMoveu) {}
      if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
      renderCamadas(document.getElementById("fx-camlist"));
    }
    vigiaEmVoo = false;
  }

  // ---- Diretor IA ----
  var DIR_FX_FAMILIAS = ["flash", "bounce", "glitch", "flicker"];
  var DIR_CRIATIVO_RECEITAS = [
    { id: "festa_eletronica", nome: "Festa eletrônica · minha assinatura", arquivo: "styledna_assinatura_festa_eletronica.json" },
    { id: "formatura", nome: "Formatura · minha assinatura", arquivo: "styledna_assinatura_formatura.json" },
    { id: "emocional", nome: "Emocional · minha assinatura", arquivo: "styledna_assinatura_emocional.json" },
    { id: "institucional", nome: "Institucional · minha assinatura", arquivo: "styledna_assinatura_institucional.json" },
    { id: "nicho", nome: "Afters e festas · referência do nicho", arquivo: "styledna_nicho.json" }
  ];

  function receitaCriativaInfo(id) {
    for (var i = 0; i < DIR_CRIATIVO_RECEITAS.length; i++) {
      if (DIR_CRIATIVO_RECEITAS[i].id === id) { return DIR_CRIATIVO_RECEITAS[i]; }
    }
    return null;
  }
  function receitaCriativaPadrao(receitaBriefing) {
    return receitaCriativaInfo(receitaBriefing) ? receitaBriefing : "nicho";
  }
  function caminhoReceitaCriativa(id) {
    var receita = receitaCriativaInfo(id) || receitaCriativaInfo("nicho");
    return VIBE.config.PROJECT + "/brain/diretor_criativo/receitas/" + receita.arquivo;
  }
  function normalizarOusadia(v) {
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5;
  }
  function rotuloOusadia(v) {
    v = normalizarOusadia(v);
    return v <= 0.25 ? "segura" : (v < 0.7 ? "equilibrada" : "mais ousada");
  }
  function motivoFallbackCriativoLeigo(motivo, falaAtiva) {
    var txt = String(motivo || "").toLowerCase();
    if (/receita|styledna|json|arquivo/.test(txt)) { return "não consegui abrir a receita escolhida"; }
    if (/multi-bpm|concatena camadas/.test(txt)) { return "esta versão trabalha com uma grade de música por vez"; }
    if (/institucional|fala|ducking/.test(txt)) {
      return falaAtiva ? "o motor clássico assumiu esta receita com fala" :
        "o institucional ainda usa o motor clássico";
    }
    if (/generativo|planejador legado/.test(txt)) { return "a narrativa Livre ainda pertence ao motor clássico"; }
    if (/cpm|corte|narrativa legados/.test(txt)) { return "os ajustes antigos não combinam com a receita escolhida"; }
    if (/pool|take de video|take de vídeo/.test(txt)) { return "não encontrei takes de vídeo válidos para essa receita"; }
    if (/formato da sequencia|formato da sequência/.test(txt)) { return "faltam dados do formato da sequência"; }
    return "o motor novo encontrou uma combinação que ainda não suporta";
  }
  function primeiraOpcaoResumo(ex) {
    var resumo = ex && ex.resumo;
    return resumo && resumo.opcoes && resumo.opcoes.length ? (resumo.opcoes[0] || {}) : {};
  }
  function resumoMotorCriativo(ex, solicitado, falaAtiva) {
    var op = primeiraOpcaoResumo(ex);
    if (!solicitado) { return { novo: false, fallback: false, texto: "motor clássico", opcao: op }; }
    if (op.motor === "diretor_criativo" && op.fallback !== true) {
      return { novo: true, fallback: false, texto: "Diretor Criativo", opcao: op };
    }
    var motivo = motivoFallbackCriativoLeigo(op.motivo_fallback, falaAtiva);
    return { novo: false, fallback: true, texto: "motor clássico", motivo: motivo, opcao: op };
  }
  function sufixoAplicacaoCriativa(op) {
    op = op || {};
    var partes = [];
    var ritmoPlanejado = Number(op.ritmo_planejado) || 0;
    var ritmoAplicado = Number(op.ritmo_aplicado) || 0;
    var normPlanejadas = Number(op.normalizacoes_planejadas) || 0;
    var normAplicadas = Number(op.normalizacoes_aplicadas) || 0;
    if (ritmoAplicado > 0) { partes.push(ritmoAplicado + " ajuste(s) de ritmo aplicado(s)"); }
    else if (ritmoPlanejado > 0) { partes.push("ritmo planejado, ainda não aplicado"); }
    if (normAplicadas > 0) { partes.push(normAplicadas + " enquadramento(s) ajustado(s)"); }
    else if (normPlanejadas > 0) { partes.push("enquadramentos planejados, ainda não aplicados"); }
    return partes.length ? " · " + partes.join(" · ") : "";
  }

  // Contrato puro também reaproveitável na migração UXP e nos testes do painel.
  VIBE.diretorCriativoUI = {
    receitas: DIR_CRIATIVO_RECEITAS.slice(0),
    receitaPadrao: receitaCriativaPadrao,
    caminhoReceita: caminhoReceitaCriativa,
    normalizarOusadia: normalizarOusadia,
    rotuloOusadia: rotuloOusadia,
    motivoFallbackLeigo: motivoFallbackCriativoLeigo,
    resumoMotor: resumoMotorCriativo,
    sufixoAplicacao: sufixoAplicacaoCriativa,
    validarRitmo: _ritmoValidar,
    ordenarRitmo: _ritmoOrdenar,
    resumirRitmo: _ritmoResultado,
    aplicarRitmo: aplicarRitmoDiretor,
    resumirEfeito: _fxDiretorAgregar,
    alertaEfeitos: _fxDiretorAlerta
  };
  // Contrato puro da reorg da montagem (dropdown 2 eixos, spec 2026-07-19):
  // mapeia a UI pros campos que rodarDiretor já consome — testável sem DOM e
  // reaproveitável na migração UXP.
  VIBE.montagemUI = {
    cerebroReceitaValida: cerebroReceitaValida,
    esquecerConfigDiretor: esquecerConfigDiretor,
    cerebroRotulo: cerebroRotulo,
    aplicarFalaPapel: aplicarFalaPapel,
    rotuloMontagemEventos: rotuloMontagemEventos,
    ehNomeEdicaoVibe: ehNomeEdicaoVibe,
    resolverAlvoEscolhido: resolverAlvoEscolhido,
    camadasDoAlvo: camadasDoAlvo,
    ehCamadaMarkers: ehCamadaMarkers,
    trilhaValeParaAlvo: trilhaValeParaAlvo,
    nomeOutraVersao: nomeEdicaoIrma,
    abrirSomenteLeitura: abrirSomenteLeitura,
    matrizDiretor: matrizDiretor,
    trocarCutOrigin: trocarCutOrigin,
    regioesPorOrigem: regioesDiretorPorOrigem,
    origemInicialDiretor: origemInicialDiretor,
    diretorConfigAtual: diretorConfigAtual
  };

  function aplicarReceitaDiretorTexto(d, receita) {
    var corte = String(receita.corte || "regras");
    d.criativo.ligado = corte !== "regras";
    if (d.criativo.ligado) { d.criativo.receita = cerebroReceitaValida(corte); }
    aplicarFalaPapel(d, receita.fala);
    d.efeitos.permitidos = (receita.efeitos || []).filter(function (efeito) {
      return DIR_FX_FAMILIAS.indexOf(efeito) >= 0;
    });
    d.efeitos.ligado = d.efeitos.permitidos.length > 0;
    d.criativo.ousadia = receita.ousadia === "segura" ? 0.15 :
      (receita.ousadia === "ousada" ? 0.85 : 0.5);
    d.criativo.cronologico = receita.cronologico === true;
    d.textoReceita = JSON.parse(JSON.stringify(receita));
    return d;
  }

  function nomeAssuntoDiretorTexto(uid, selecionados) {
    for (var i = 0; i < (selecionados || []).length; i++) {
      var assuntos = (((selecionados[i].man || {}).anotacoes || {}).assuntos_nomeados || {});
      if (assuntos[uid] && assuntos[uid].nome) { return String(assuntos[uid].nome); }
    }
    return "assunto aprovado";
  }

  function resumoReceitaDiretorTexto(receita, selecionados) {
    var linhas = ["Corte: " + (receita.corte === "regras" ? "por regras" : receita.corte),
      "Fala: " + receita.fala,
      "Efeitos: " + ((receita.efeitos || []).length ? receita.efeitos.join(", ") : "nenhum"),
      "Ousadia: " + receita.ousadia,
      "Ordem cronológica: " + (receita.cronologico ? "sim" : "não")];
    (receita.assuntos || []).forEach(function (escolha) {
      linhas.push("Assunto: " + nomeAssuntoDiretorTexto(escolha.id, selecionados) +
        " — " + (escolha.uso === "somente" ? "usar somente" : "priorizar"));
    });
    return linhas;
  }

  function chavePoolDiretor(valor) {
    return String(valor || "").replace(/\\/g, "/").toLowerCase();
  }
  function opcoesPoolDiretor(todos, selecao) {
    var refs = selecao && selecao.sourceRefs instanceof Array ? selecao.sourceRefs : null;
    var marcados = {}, i, ref, chave, saida = [], item, copia, k;
    if (refs) {
      for (i = 0; i < refs.length; i++) {
        ref = refs[i] || {};
        [ref.sourceId, ref.path, ref.legacyKey, ref.name].forEach(function (valor) {
          chave = chavePoolDiretor(valor);
          if (chave) { marcados[chave] = 1; }
        });
      }
    }
    for (i = 0; i < (todos || []).length; i++) {
      item = todos[i] || {}; copia = {};
      for (k in item) { if (item.hasOwnProperty(k)) { copia[k] = item[k]; } }
      copia.selecionado = refs ? !!(marcados[chavePoolDiretor(item.id)] ||
        marcados[chavePoolDiretor(item.manifesto)] || marcados[chavePoolDiretor(item.nome)]) :
        item.marcado === true;
      saida.push(copia);
    }
    return saida;
  }
  function alternarPoolDiretor(opcoes, id) {
    return (opcoes || []).map(function (item) {
      var copia = {}, k;
      for (k in item) { if (item.hasOwnProperty(k)) { copia[k] = item[k]; } }
      if (chavePoolDiretor(item.id) === chavePoolDiretor(id)) {
        copia.selecionado = !item.selecionado;
      }
      return copia;
    });
  }
  function selecionadosPoolDiretor(opcoes) {
    return (opcoes || []).filter(function (item) { return item.selecionado; });
  }
  function descritoresPoolDiretor(opcoes) {
    return selecionadosPoolDiretor(opcoes).map(function (item) {
      return { id: item.id, nome: item.nome, manifesto: item.manifesto };
    });
  }

  function wavPcm16Diretor(chunks, sampleRate) {
    var total = 0, i, j, pos = 44, amostra;
    for (i = 0; i < (chunks || []).length; i++) { total += chunks[i].length; }
    var buffer = new ArrayBuffer(44 + total * 2);
    var view = new DataView(buffer);
    function ascii(offset, texto) {
      for (var k = 0; k < texto.length; k++) { view.setUint8(offset + k, texto.charCodeAt(k)); }
    }
    ascii(0, "RIFF"); view.setUint32(4, 36 + total * 2, true); ascii(8, "WAVE");
    ascii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
    view.setUint16(34, 16, true); ascii(36, "data"); view.setUint32(40, total * 2, true);
    for (i = 0; i < (chunks || []).length; i++) {
      for (j = 0; j < chunks[i].length; j++) {
        amostra = Math.max(-1, Math.min(1, Number(chunks[i][j]) || 0));
        view.setInt16(pos, amostra < 0 ? amostra * 32768 : amostra * 32767, true);
        pos += 2;
      }
    }
    return buffer;
  }
  function pedirMicrofoneDiretor() {
    var nav = (typeof navigator !== "undefined" ? navigator : window.navigator) || {};
    if (nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === "function") {
      return nav.mediaDevices.getUserMedia({ audio: true });
    }
    var antigo = nav.getUserMedia || nav.webkitGetUserMedia || nav.mozGetUserMedia;
    if (!antigo) {
      return Promise.reject(new Error("este painel não oferece acesso ao microfone"));
    }
    return new Promise(function (resolve, reject) {
      antigo.call(nav, { audio: true }, resolve, reject);
    });
  }
  function iniciarCapturaVozDiretor() {
    return pedirMicrofoneDiretor().then(function (stream) {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        (stream.getTracks ? stream.getTracks() : []).forEach(function (track) { track.stop(); });
        throw new Error("o áudio deste painel não permite gravar o pedido");
      }
      var audio = new AudioCtx();
      var fonte = audio.createMediaStreamSource(stream);
      var processador = audio.createScriptProcessor(4096, 1, 1);
      var chunks = [], encerrado = false;
      processador.onaudioprocess = function (evento) {
        if (!encerrado) {
          chunks.push(new Float32Array(evento.inputBuffer.getChannelData(0)));
        }
      };
      fonte.connect(processador); processador.connect(audio.destination);
      function desligar() {
        if (encerrado) { return; }
        encerrado = true; processador.onaudioprocess = null;
        try { fonte.disconnect(); } catch (eFonte) {}
        try { processador.disconnect(); } catch (eProc) {}
        (stream.getTracks ? stream.getTracks() : []).forEach(function (track) {
          try { track.stop(); } catch (eTrack) {}
        });
        try { audio.close(); } catch (eAudio) {}
      }
      return {
        parar: function () {
          desligar();
          if (!chunks.length) { throw new Error("a gravação não recebeu áudio"); }
          return wavPcm16Diretor(chunks, Number(audio.sampleRate) || 48000);
        },
        cancelar: desligar
      };
    });
  }

  VIBE.diretorTextoUI = {
    aplicarReceita: aplicarReceitaDiretorTexto,
    resumoReceita: resumoReceitaDiretorTexto,
    pedidoInicialSeguro: pedidoInicialSeguro
  };
  VIBE.diretorPoolUI = {
    opcoes: opcoesPoolDiretor,
    alternar: alternarPoolDiretor,
    selecionados: selecionadosPoolDiretor,
    descritores: descritoresPoolDiretor
  };
  VIBE.diretorVozUI = {
    wav: wavPcm16Diretor,
    iniciar: iniciarCapturaVozDiretor
  };
  var DIR_FX_NOMES = {
    flash: "Clarão", bounce: "Impacto", glitch: "Glitch", flicker: "Flicker"
  };

  // WP5b — a confirmação da prévia mora ONDE o editor está olhando.
  // Na estação Montar (e em quem não entrega host) continua sendo o modal de
  // sempre. Quando quem disparou passou um HOST — o card «Gerar ideia»
  // hospedado num grupo da aba Livre — o modal era um salto de contexto e,
  // pior, um bloqueio invisível: rodarDiretor fica pendurado no promise da
  // resposta, o job da fila segue «rodando 0/1» e nada estoura. Com host, a
  // MESMA pergunta (mesmo texto, mesma prévia, mesmas duas saídas) nasce
  // dentro do card. Host que saiu do DOM cai no modal — nunca num limbo.
  // WP5b — a partitura de efeitos do acabamento sai SEMPRE do snapshot do
  // Diretor (d.efeitos, que diretorConfigAtual hidrata do rascunho persistido
  // em :6119 e que alimenta pedido.efeitos e o argv de diretor-args.js).
  // Nunca do DOM da estação Montar: o card hospedado na Livre dispara a mesma
  // montagem sem que a estação exista.
  function efeitosDoSnapshotDiretor(d) {
    var fx = (d && d.efeitos) || {};
    return { ligado: fx.ligado === true,
      permitidos: (fx.permitidos instanceof Array) ? fx.permitidos.slice(0) : [] };
  }
  // Desfaz a cópia irmã que nasceu e não chegou a receber NADA. Só é chamada
  // enquanto a janela está aberta (antes do vínculo com o plano): cópia com
  // plantio ou com resultado pendente nunca passa por aqui. Falhar em apagar
  // não vira erro novo — vira aviso honesto pro editor.
  function desfazerIrmaVazia(irma) {
    if (!irma || !irma.id) { return Promise.resolve(false); }
    return Promise.resolve()
      .then(function () { return ponte.removerSeq(irma.id); })
      .then(function () { return true; }, function () {
        ui.toast("A cópia «" + String(irma.nome || irma.id) +
          "» ficou no projeto sem nenhum corte — pode apagá-la.", "info");
        return false;
      });
  }

  // WP5f (F7): o balanço que o motor devolve no RESUMO (opção A), com o que o
  // card precisa para falar em leigo. Null quando o motor não mandou.
  function balancoDaResposta(execDiretor, extra) {
    var r = (execDiretor && (execDiretor.resumo || execDiretor.ultimaJson)) || {};
    var op = (r.opcoes && r.opcoes[0]) || {};
    var b = op.balanco;
    if (!b || typeof b !== "object") { return null; }
    var saida = copiaDiretor(b) || {};
    saida.quando = Date.now();
    saida.seqNome = String((extra && extra.seqNome) || "");
    if (!saida.ordem) { saida.ordem = String((extra && extra.ordem) || "ia"); }
    return saida;
  }
  // WP5f (F3/F5/F6/F7): o que a porta gerarIdeia recebe além da fonte — a pool
  // como lista fechada (pilhas / foto) e os gestos consentidos do editor.
  function pedidoExtraDe(opts) {
    opts = opts || {};
    return {
      pilhas: Array.isArray(opts.pilhas) ? opts.pilhas.slice() : [],
      refs: Array.isArray(opts.refs) ? opts.refs.slice() : [],
      completarCom: Array.isArray(opts.completarCom) ? opts.completarCom.slice() : [],
      resumir: opts.resumir === true,
      repetir: opts.repetir === true
    };
  }
  function confirmarPreviaDiretor(host, opts) {
    opts = opts || {};
    var vivo = !!(host && host.appendChild &&
      (host.isConnected === undefined || host.isConnected));
    if (!vivo) {
      return new Promise(function (res) {
        ui.modal({
          titulo: opts.titulo, familia: "ia",
          corpoHtml: opts.corpoHtml, corpoEl: opts.corpoEl,
          ok: "montar", cancelar: "cancelar",
          aoOk: function () { res(true); }, aoCancelar: function () { res(false); }
        });
      });
    }
    return new Promise(function (res) {
      var caixa = h("div", "fx-previa-host");
      caixa.appendChild(h("div", "fx-previa-tit", opts.titulo || "Criar ideia irmã"));
      caixa.appendChild(h("div", "fx-previa-txt", opts.corpoHtml || ""));
      if (opts.corpoEl) { try { caixa.appendChild(opts.corpoEl); } catch (eEl) {} }
      var linha = h("div", "fx-previa-acoes");
      var cancelar = h("button", "btn sec", "cancelar");
      var montar = h("button", "btn cta fam-ia", "montar");
      var respondeu = false;
      function responder(valor) {
        if (respondeu) { return; }
        respondeu = true;
        try { if (caixa.parentNode) { caixa.parentNode.removeChild(caixa); } } catch (eRm) {}
        res(valor);
      }
      cancelar.addEventListener("click", function () { responder(false); });
      montar.addEventListener("click", function () { responder(true); });
      linha.appendChild(cancelar); linha.appendChild(montar);
      caixa.appendChild(linha);
      host.appendChild(caixa);
      try { if (caixa.scrollIntoView) { caixa.scrollIntoView({ block: "nearest" }); } }
      catch (eSc) {}
    });
  }
  VIBE.montagemUI = VIBE.montagemUI || {};
  VIBE.montagemUI.confirmarPrevia = confirmarPreviaDiretor;
  VIBE.montagemUI.efeitosDoSnapshot = efeitosDoSnapshotDiretor;
  VIBE.montagemUI.desfazerIrmaVazia = desfazerIrmaVazia;

  function revisarEfeitosDiretor(plano) {
    var efeitos = (plano && plano.efeitos) || [];
    if (!efeitos.length) { return Promise.resolve(plano); }
    return new Promise(function (resolve) {
      var bg = h("div", "modalbg"), modal = h("div", "modal fam-ia");
      var head = h("div", "modal-head");
      head.appendChild(h("b", null, "Partitura de efeitos"));
      var fechar = h("button", "modal-x", icons.svg("fechar", 16));
      head.appendChild(fechar); modal.appendChild(head);
      var body = h("div", "modal-body");
      body.appendChild(h("p", "fx-note", "Desmarque o que não quiser aplicar neste rascunho."));
      efeitos.forEach(function (fx) {
        var row = h("label", "fx-chk");
        var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = fx.ativo !== false;
        cb.addEventListener("change", function () { fx.ativo = !!cb.checked; });
        row.appendChild(cb);
        row.appendChild(h("span", null,
          (DIR_FX_NOMES[fx.familia] || fx.familia) + " · " + fmtT(fx.t_timeline_s || 0)));
        body.appendChild(row);
      });
      modal.appendChild(body);
      var botoes = h("div", "modal-row");
      var sem = h("button", "btn sec", "continuar sem efeitos");
      var aplicar = h("button", "btn cta fam-ia", "aplicar marcados");
      botoes.appendChild(sem); botoes.appendChild(aplicar); modal.appendChild(botoes);
      bg.appendChild(modal); document.body.appendChild(bg);
      var terminou = false;
      function concluir(usarMarcados) {
        if (terminou) { return; } terminou = true;
        if (!usarMarcados) {
          efeitos.forEach(function (fx) { fx.ativo = false; });
        }
        if (bg.parentNode) { bg.parentNode.removeChild(bg); }
        resolve(plano);
      }
      fechar.addEventListener("click", function () { concluir(false); });
      sem.addEventListener("click", function () { concluir(false); });
      aplicar.addEventListener("click", function () { concluir(true); });
    });
  }

  function _fxDiretorAgregar(resumo, rr) {
    rr = rr || {};
    var aplicados = Number(rr.aplicados != null ? rr.aplicados :
      (rr.aplicado != null ? rr.aplicado : rr.ok)) || 0;
    var falhas = Number(rr.pulados != null ? rr.pulados : rr.skipped) || 0;
    var residuos = Number(rr.residuos != null ? rr.residuos : rr.residuosTimeline) || 0;
    resumo.aplicados += aplicados; resumo.falhas += falhas; resumo.residuos += residuos;
    if (rr.parcial === true || residuos > 0 || (aplicados > 0 && falhas > 0)) {
      resumo.parcial = true;
    }
    var avisos = Array.isArray(rr.avisos) ? rr.avisos : [];
    for (var a = 0; a < avisos.length; a++) {
      var aviso = String(avisos[a] || "");
      if (aviso && resumo.avisos.indexOf(aviso) < 0) { resumo.avisos.push(aviso); }
    }
    return resumo;
  }

  function _fxDiretorAlerta(resFx) {
    resFx = resFx || {};
    var alertas = [];
    if (Number(resFx.residuos) > 0) {
      alertas.push(Number(resFx.residuos) + " resíduo(s) de efeito ficaram no(s) clipe(s); revise a timeline");
    }
    if (resFx.avisos && resFx.avisos.length) {
      alertas.push("aviso: " + resFx.avisos[0] +
        (resFx.avisos.length > 1 ? " (+" + (resFx.avisos.length - 1) + ")" : ""));
    } else if (resFx.parcial && !resFx.falhas) {
      alertas.push("a aplicação de efeitos terminou parcialmente; revise a timeline");
    }
    return alertas.length ? "Efeitos: " + alertas.join(" · ") + "." : "";
  }

  async function aplicarEfeitosDiretor(path) {
    var vazio = { planejados: 0, marcados: 0, aplicados: 0, falhas: 0,
      parcial: false, residuos: 0, avisos: [] };
    if (!ponte.disponivel()) { return vazio; }
    if (!env.fs || !env.fs.existsSync(path)) {
      vazio.erro = "não achei a partitura de efeitos"; return vazio;
    }
    var plano = JSON.parse(env.fs.readFileSync(path, "utf8"));
    var efeitos = (plano && plano.efeitos) || [];
    vazio.planejados = efeitos.length;
    if (!efeitos.length || !plano.meta || !plano.meta.efeitos_on) { return vazio; }
    plano = await revisarEfeitosDiretor(plano);
    try { env.fs.writeFileSync(path, JSON.stringify(plano, null, 1), "utf8"); } catch (eW) {}
    efeitos = plano.efeitos || [];
    var resumo = { planejados: efeitos.length, marcados: 0, aplicados: 0, falhas: 0,
      parcial: false, residuos: 0, avisos: [] };
    for (var i = 0; i < efeitos.length; i++) {
      var fx = efeitos[i];
      if (fx.ativo === false) { continue; }
      resumo.marcados++;
      var alvo = fx.alvo || {};
      alvo.params = alvo.params || {};
      if (fx.params && fx.params.at != null) { alvo.params.at = fx.params.at; }
      var fps = Number(plano.fps) || 30;
      var job = {
        familia: fx.familia, preset: fx.variante, variante: fx.variante,
        fps: fps, dur_frames: Math.max(2, Math.round((Number(fx.dur_s) || 0.2) * fps)),
        intensidade: Number(fx.params && fx.params.intensidade) || 60,
        alvos: [alvo], params: fx.params || {}
      };
      try {
        var raw = await ponte.evalJsx("fxAplicar", [JSON.stringify(job)],
          ponte.JSX + "/efeitos.jsx", 120000);
        var rr = ponte.jsonDe(raw);
        _fxDiretorAgregar(resumo, rr);
      } catch (eFx) {
        resumo.falhas++; resumo.parcial = resumo.parcial || resumo.aplicados > 0;
        resumo.avisos.push((DIR_FX_NOMES[fx.familia] || fx.familia || "efeito") +
          ": " + String((eFx && eFx.message) || eFx || "falha desconhecida"));
      }
    }
    if (resumo.aplicados && resumo.falhas) { resumo.parcial = true; }
    return resumo;
  }

  async function aplicarAcabamentoDiretor(config, prog, filaPaiId) {
    config = config || {};
    var resultado = { correcao: null, grading: null, avisos: [] };
    if (config.correcao) {
      try {
        if (prog) { prog.set(0, 1, "selecionando os cortes para correção de cor"); }
        var rawSel = await ponte.evalJsx("livreCorSelecionarTodosVideos", [],
          ponte.JSX + "/livre.jsx", 60000);
        var sel = ponte.jsonDe(rawSel);
        if (!sel || !Number(sel.selecionados)) { throw new Error("a sequência não tem cortes de vídeo analisáveis"); }
        if (!VIBE.acoes || !VIBE.acoes.correcao) { throw new Error("a correção de cor não está carregada"); }
        var ajCor = VIBE.dock && VIBE.dock.ajustesDe ? VIBE.dock.ajustesDe("correcao") :
          VIBE.acoes.correcao.padrao;
        resultado.correcao = await VIBE.acoes.correcao.rodar(ajCor, function (k, n, etapa) {
          if (prog) { prog.set(k, n, etapa || "corrigindo os takes do rascunho"); }
        }, { filaPaiId: filaPaiId });
      } catch (eCor) {
        if (eCor === CANCELADO) { throw eCor; }
        resultado.avisos.push("correção de cor: " + erroLeigo(eCor));
      }
    }
    if (config.grading) {
      try {
        if (prog) { prog.set(0, 1, "aplicando o Grading na sequência"); }
        if (!VIBE.acoes || !VIBE.acoes.grading) { throw new Error("o Grading não está carregado"); }
        var ajGrading = VIBE.dock && VIBE.dock.ajustesDe ? VIBE.dock.ajustesDe("grading") :
          VIBE.acoes.grading.padrao;
        resultado.grading = await VIBE.acoes.grading.rodar(ajGrading);
      } catch (eGrade) {
        if (eGrade === CANCELADO) { throw eGrade; }
        resultado.avisos.push("Grading: " + erroLeigo(eGrade));
      }
    }
    return resultado;
  }

  function _ritmoResultado(eventos) {
    var r = { planejados: eventos.length, aplicados: 0, pulados: 0,
              limitados: 0, falhas: 0, pendentes: 0, restaurados: 0, itens: [] };
    eventos.forEach(function (ev) {
      var item = ev.resultado || {}, st = item.status || "pendente";
      if (st === "aplicado") { r.aplicados++; }
      else if (st === "pulado") { r.pulados++; }
      else if (st === "falha") { r.falhas++; }
      else { r.pendentes++; }
      if (item.limitado) { r.limitados++; }
      if (item.fallback_restaurado) { r.restaurados++; }
      r.itens.push({ id: ev.id, tipo: ev.tipo, status: st, motivo: item.motivo || "",
                     limitado: !!item.limitado, valor_real: item.valor_real,
                     fallback_restaurado: !!item.fallback_restaurado,
                     buraco_possivel: !!item.buraco_possivel });
    });
    return r;
  }

  function _ritmoSalvar(path, plano) {
    var eventos = plano.eventos || [], resumo = _ritmoResultado(eventos);
    plano.aplicado = !!eventos.length && resumo.aplicados === eventos.length;
    plano.execucao = {
      concluida: resumo.pendentes === 0,
      status: resumo.pendentes ? "interrompida" :
              (resumo.falhas || resumo.pulados ? (resumo.aplicados ? "parcial" : "nao_aplicada") : "completa"),
      atualizado_em: (new Date()).toISOString(), resumo: resumo
    };
    plano.meta = plano.meta || {};
    plano.meta.video_only = true; plano.meta.audio = "nenhum";
    plano.meta.optical_flow_default = false;
    plano.meta.pendencia = resumo.pendentes ? "ha eventos de ritmo ainda nao processados" : null;
    var tmp = path + ".tmp-" + Date.now() + "-" + Math.floor(Math.random() * 1000000);
    try {
      env.fs.writeFileSync(tmp, JSON.stringify(plano, null, 1), "utf8");
      env.fs.renameSync(tmp, path);
    } catch (eW) {
      try { if (env.fs.existsSync(tmp)) { env.fs.unlinkSync(tmp); } } catch (eTmp) {}
      throw new Error("nao consegui persistir o estado do ritmo: " + String(eW.message || eW));
    }
    return resumo;
  }

  function _ritmoLimparTmp() {
    if (!env.fs || !env.join) { return; }
    var sonda = ponte.gravarTmp("vibe_ritmo_cleanup.tmp", ""), pasta = env.dirname(sonda);
    try { if (env.fs.existsSync(sonda)) { env.fs.unlinkSync(sonda); } } catch (eS) {}
    var nomes = [];
    try { nomes = env.fs.readdirSync(pasta); } catch (eL) { return; }
    nomes.forEach(function (nome) {
      if (!/^vibe_ritmo_(?:export|job|clip)_.*\.(?:xml|json)$/i.test(String(nome))) { return; }
      try { env.fs.unlinkSync(env.join(pasta, nome)); } catch (eD) {}
    });
  }

  function _ritmoValidar(ev) {
    var p = ev && ev.params || {}, tipo = String(ev && (ev.tipo || p.tipo) || "");
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(ev && ev.id || ""))) {
      return "o evento de ritmo ficou sem identidade segura";
    }
    if (tipo !== "speed_ramp_linear" && tipo !== "slowmo_constante") {
      return "movimento temporal nao suportado: " + (tipo || "vazio");
    }
    if (p.reverso || p.boomerang) { return "reverso e boomerang nao entram no Diretor"; }
    if (tipo === "speed_ramp_linear" &&
        (String(p.interpolacao || "linear") !== "linear" || !/^(in|out)$/.test(String(p.ponta || "")))) {
      return "a rampa precisa ser linear e estar no IN ou OUT";
    }
    if (tipo === "slowmo_constante" && !(Number(p.velocidade) >= 0.05 && Number(p.velocidade) < 1)) {
      return "a velocidade do slow motion ficou fora do intervalo seguro";
    }
    if (p.optical_flow) { return "Optical Flow nao foi autorizado nesta montagem"; }
    var a = ev.alvo || {};
    if (a.track == null || !isFinite(Number(a.start)) || !isFinite(Number(a.end)) ||
        !a.orig || !a.take_id) { return "o endereco do corte ficou incompleto"; }
    return "";
  }

  function _ritmoOrdenar(eventos) {
    var ordem = (eventos || []).map(function (ev, idx) { return { ev: ev, idx: idx }; });
    ordem.sort(function (a, b) {
      var dt = Number((b.ev.alvo || {}).start) - Number((a.ev.alvo || {}).start);
      return dt || (Number((b.ev.alvo || {}).track) - Number((a.ev.alvo || {}).track)) || (b.idx - a.idx);
    });
    return ordem;
  }

  async function _ritmoFalharSeguro(ev, seqAlvo, status, motivo) {
    var resultado = { status: status, motivo: String(motivo || "falha desconhecida"),
                      fallback_restaurado: false, duracao_invariavel: false };
    try {
      var raw = await ponte.evalJsx("criarRitmoRestaurar",
        [String(seqAlvo.id || ""), String(seqAlvo.nome || ""), JSON.stringify(ev)],
        ponte.JSX + "/criar_sequencia.jsx", 120000);
      var info = JSON.parse(ponte.parseOk(raw) || "{}");
      if (!info.restaurado) { throw new Error("o host nao confirmou a restauracao"); }
      resultado.fallback_restaurado = true;
      resultado.duracao_invariavel = true;
      resultado.fallback = "100% video-only";
      resultado.motivo += "; mantive o corte a 100% para nao abrir buraco";
      resultado.fallback_source_in = info.source_in;
      resultado.fallback_source_out = info.source_out;
    } catch (eF) {
      resultado.buraco_possivel = true;
      resultado.motivo += "; o fallback tambem falhou: " +
        String((eF && eF.message) || eF || "falha desconhecida");
    }
    ev.resultado = resultado;
    return resultado;
  }

  async function aplicarRitmoDiretor(path, seqAlvo, prog) {
    var vazio = { existe: false, planejados: 0, aplicados: 0, pulados: 0,
                  limitados: 0, falhas: 0, pendentes: 0, restaurados: 0, itens: [] };
    if (!ponte.disponivel() || !env.fs || !env.fs.existsSync(path)) { return vazio; }
    var plano;
    try { plano = JSON.parse(env.fs.readFileSync(path, "utf8")); }
    catch (eJ) { vazio.existe = true; vazio.falhas = 1; vazio.erro = "a partitura de ritmo esta ilegivel"; return vazio; }
    var eventos = (plano && plano.eventos) || [];
    if (!Array.isArray(eventos)) { eventos = []; plano.eventos = eventos; }
    vazio.existe = true; vazio.planejados = eventos.length;
    if (!eventos.length) { return _ritmoSalvar(path, plano); }
    if (!VIBE.rampCloneUXP || typeof VIBE.rampCloneUXP.clonar !== "function") {
      for (var hi = 0; hi < eventos.length; hi++) {
        var evHelper = eventos[hi];
        if (!evHelper.resultado || evHelper.resultado.status !== "aplicado") {
          await _ritmoFalharSeguro(evHelper, seqAlvo, "falha",
            "o helper UXP do ritmo nao esta carregado");
        }
      }
      return _ritmoSalvar(path, plano);
    }

    _ritmoLimparTmp();
    var ordem = _ritmoOrdenar(eventos);
    for (var oi = 0; oi < ordem.length; oi++) {
      var ev = ordem[oi].ev;
      if (ev.resultado && ev.resultado.status === "aplicado") { continue; }
      var invalido = _ritmoValidar(ev);
      if (invalido) {
        await _ritmoFalharSeguro(ev, seqAlvo, "pulado", invalido);
        _ritmoSalvar(path, plano); continue;
      }
      var stamp = Date.now() + "_" + oi + "_" + Math.floor(Math.random() * 1000000);
      var exportPath = ponte.gravarTmp("vibe_ritmo_export_" + stamp + ".xml", "");
      var jobPath = "", gerados = [];
      ev.resultado = { status: "aplicando", iniciado_em: (new Date()).toISOString() };
      _ritmoSalvar(path, plano);
      try {
        try { if (env.fs.existsSync(exportPath)) { env.fs.unlinkSync(exportPath); } } catch (eDel) {}
        ev.alvo.temp_name = "VIBE_RAMP_TMP_DIR_" + stamp;
        if (prog) { prog(oi, ordem.length, "aplicando ritmo " + (oi + 1) + "/" + ordem.length); }
        var prepRaw = await ponte.evalJsx("criarRitmoPreparar",
          [String(seqAlvo.id || ""), String(seqAlvo.nome || ""), String(exportPath).replace(/\\/g, "/"), JSON.stringify(ev)],
          ponte.JSX + "/criar_sequencia.jsx", 120000);
        var prep = JSON.parse(ponte.parseOk(prepRaw) || "{}");
        var job = { export_xml: exportPath, output_dir: env.dirname(exportPath), fps: prep.fps,
                    targets: [prep.target], rhythm_event: ev, allow_optical_flow: false,
                    output_prefix: "vibe_ritmo_clip" };
        jobPath = ponte.gravarTmp("vibe_ritmo_job_" + stamp + ".json", JSON.stringify(job));
        var ex = await ponte.rodarPython(ponte.BRAIN + "/editar/speed_ramp_xml.py", [jobPath], null,
          { mock: { msTotal: 300, resumo: { generated: [], skipped: [] },
                    passos: ["preparando o ritmo", "conferindo o corte"] } });
        var result = ex.resumo || { generated: [], skipped: [] };
        gerados = result.generated || [];
        if (!gerados.length) {
          var skip = result.skipped && result.skipped.length ? result.skipped[0] : null;
          if (skip && skip.already_applied) {
            ev.resultado = { status: "aplicado", video_only: true, duracao_invariavel: true,
                             reconciliado: true, motivo: "o evento ja estava presente no corte" };
          } else {
            var motivo = skip ? skip.reason : "o gerador nao produziu um clipe temporal";
            await _ritmoFalharSeguro(ev, seqAlvo, "pulado", String(motivo));
          }
        } else {
          var item = gerados[0];
          var cloneOk = await VIBE.rampCloneUXP.clonar(item, prep.sequenceID,
            { nameSuffix: item.name_suffix, target: prep.target });
          if (cloneOk !== true) { throw new Error("o helper UXP nao confirmou o clone temporal"); }
          ev.resultado = {
            status: "aplicado", video_only: true, duracao_invariavel: true,
            limitado: !!item.capped,
            valor_real: item.capped ? item.actual_peak_pct :
                        (item.actual_speed_pct != null ? item.actual_speed_pct : item.actual_peak_pct),
            unidade: "%"
          };
        }
      } catch (eR) {
        var msg = String((eR && eR.message) || eR || "falha desconhecida");
        await _ritmoFalharSeguro(ev, seqAlvo,
          (/nao reencontrei|tem transicao|destrave|nao foi autorizado/i.test(msg) ? "pulado" : "falha"),
          msg);
      } finally {
        [exportPath, jobPath].concat(gerados.map(function (g) { return g.xml; })).forEach(function (p) {
          try { if (p && env.fs.existsSync(p)) { env.fs.unlinkSync(p); } } catch (eAp) {}
        });
        _ritmoSalvar(path, plano);
      }
    }
    var resumo = _ritmoSalvar(path, plano); resumo.existe = true; return resumo;
  }

  function takeFalaParaPainel(take, manifest) {
    var originais = (manifest && manifest.originais) || {};
    var palavras = (take.palavras || []).slice(0);
    var src = take.orig || originais[take.src] || take.src;
    var texto = String(take.texto || "").replace(/^\s+|\s+$/g, "");
    var aprox = false;
    // manifesto antigo sem word-level: em vez de 1 palavra gigante (que não dá
    // pra riscar), aproxima palavra a palavra interpolando o tempo em [in,out].
    if (!palavras.length && texto) {
      palavras = VIBE.falaPalavrasAproximadas(texto, take["in"], take.out);
      aprox = true;
    }
    return { src: src, rotulo: take.src || src, texto: texto,
      palavras: palavras, aprox: aprox };
  }

  function falasOuroParaPainel() {
    var info = _falaManifest();
    var manifest = info && info.manifest;
    if (!manifest) { return []; }
    return (manifest.takes || []).filter(function (take) {
      return take.pilha === "ouro" && String(take.texto || "").replace(/^\s+|\s+$/g, "");
    }).map(function (take) { return takeFalaParaPainel(take, manifest); });
  }

  // Substituto do modal antigo (2026-07-18): o trecho ouro entra INTEIRO no
  // roteiro; o editor risca palavra por palavra no card (toggle "editar
  // palavras"). Sem passo extra de "escolher palavras".
  function abrirRecorteFala(take, aoAdicionar) {
    var palavras = take.palavras || [];
    if (!palavras.length) {
      ui.toast("Este trecho não tem palavras marcadas para recortar.", "info");
      return;
    }
    aoAdicionar(VIBE.falaSelecaoParaBloco(take, 0, palavras.length - 1));
  }

  function primeiraMusicaDaMontagem() {
    var camadas = camadasDoAlvo(mont.mem.camadas || [], mont.sequenceId,
      mont.personalizado).slice(0);
    camadas.sort(function (a, b) {
      return Number(a.primeiraBatida || 0) - Number(b.primeiraBatida || 0);
    });
    return camadas.length ? camadas[0] : null;
  }

  function duracaoMusicaFala(cam) {
    var musica = (cam && cam.musica) || {};
    var inicio = Number(musica.offset_timeline);
    var fim = Number(musica.fim_timeline);
    if (Number(musica.dur_s) > 0) { return Number(musica.dur_s); }
    if (fim > inicio) { return fim - inicio; }
    return 60;
  }

  function planoDuckingDoRascunho(path, alvoNodeId) {
    if (!env.fs || !env.fs.existsSync(path)) {
      if (!ponte.disponivel()) { return { alvoNodeId: alvoNodeId, keyframes: [], simulado: true }; }
      throw new Error("o rascunho de fala não foi encontrado");
    }
    var dados = JSON.parse(env.fs.readFileSync(path, "utf8"));
    var bruto = dados.ducking;
    var keyframes = bruto instanceof Array ? bruto : ((bruto && bruto.keyframes) || []);
    var alvo = (bruto && !Array.isArray(bruto) && bruto.alvoNodeId) || alvoNodeId;
    if (!keyframes.length) { throw new Error("o rascunho não trouxe os pontos para abaixar a música"); }
    if (!alvo) { throw new Error("não identifiquei o clipe da música"); }
    return { alvoNodeId: String(alvo), keyframes: keyframes };
  }

  async function aplicarDuckingDoRascunho(path, alvoNodeId, seqAlvo) {
    var plano = planoDuckingDoRascunho(path, alvoNodeId);
    if (plano.simulado) { return { planejados: 0, aplicados: 0, simulado: true }; }
    if (seqAlvo) { await ponte.ativarSeq(seqAlvo); }
    var raw = await ponte.evalJsx("editarAplicarKeyframesVolume", [JSON.stringify(plano)]);
    var detalhe = ponte.parseOk(raw);
    var match = /(\d+)\s+keyframes?/i.exec(String(detalhe));
    var aplicados = match ? Number(match[1]) : 0;
    if (aplicados < plano.keyframes.length) {
      throw new Error("entraram " + aplicados + " de " + plano.keyframes.length + " pontos de volume");
    }
    return { planejados: plano.keyframes.length, aplicados: aplicados, detalhe: detalhe };
  }

  // Manual e Automático alimentam o MESMO roteiro editável deste mostrador.
  // Cobertura mista, desaceleração e anti-drop continuam fora deste toggle.
  function renderFalaDiretor(d) {
    var raiz = h("div");
    if (!d.fala) { d.fala = diretorFalaAtual(); }
    /* O seletor Desligada/Camada/Espinha, logo acima, é a única autoridade.
       Este corpo só existe para Camada/Espinha; um segundo toggle aqui deixava
       o papel ligado e a configuração desligada ao mesmo tempo. */
    d.fala.ligado = true;
    var cfg = h("div", "fx-adv");
    raiz.appendChild(cfg);

    var teto = document.createElement("input");
    teto.type = "number"; teto.min = "0.1"; teto.step = "0.5";
    teto.className = "fx-input"; teto.value = String(d.fala.teto_s);
    cfg.appendChild(fxField("Teto da fala (segundos)", teto));

    var contador = h("div", "fx-fala-contador");
    cfg.appendChild(contador);
    var statusAncora = h("div", "fx-note", "Arraste um bloco na onda para fixar; sem fixar, os blocos fluem em sequência.");
    cfg.appendChild(statusAncora);

    var takes = falasOuroParaPainel();
    var modoAcoes = h("div", "fx-actions");
    var statusModo = h("div", "fx-note",
      "O Automático consulta a IA; depois você revisa tudo no mesmo mostrador.");
    var favoritosEl = h("div", "fx-fala-lista");
    var manual = ui.botao("Manual (eu escolho)", { classe: "sec", onClick: function () {
      d.fala = VIBE.falaDefinirModo(d.fala, "manual");
      persistirDiretorFala(d.fala); atualizarModo(); atualizarEscolhidos();
    } });
    var automatico = ui.botao("🤖 Automático (o sistema costura)", {
      familia: "ia", cta: true, onClick: function () { gerarAutomatico(); }
    });
    var regerar = ui.botao("Regerar", {
      classe: "sec", onClick: function () { gerarAutomatico(); }
    });
    var favoritar = ui.botao("⭐ Favoritar", { classe: "sec", onClick: function () {
      if (!d.fala.blocos.length) {
        ui.toast("Monte ou escolha pelo menos um trecho antes de favoritar.", "info"); return;
      }
      d.fala = VIBE.falaFavoritarRoteiro(d.fala);
      persistirDiretorFala(d.fala); atualizarFavoritos(); atualizarModo();
      ui.toast("Roteiro guardado nos favoritos.", "ok");
    } });
    automatico.disabled = !takes.length;
    modoAcoes.appendChild(manual); modoAcoes.appendChild(automatico);
    modoAcoes.appendChild(regerar); modoAcoes.appendChild(favoritar);
    cfg.appendChild(modoAcoes); cfg.appendChild(statusModo); cfg.appendChild(favoritosEl);
    if (!takes.length) {
      cfg.appendChild(h("div", "fx-note", "Não achei fala ouro neste projeto."));
      cfg.appendChild(ui.botao("Decupar fala agora", { familia: "tea", cta: true,
        onClick: function () { decuparFluxo(mont.host, "fala"); } }));
    }

    var waveHost = null, blocosEl = null, avisoPico = null, wave = null;
    var cam = primeiraMusicaDaMontagem();
    var durS = duracaoMusicaFala(cam);
    var bpmFala = cam ? Number(cam.bpm) : 0;
    var faseFala = (cam && cam.musica && cam.musica.drop_s != null) ? Number(cam.musica.drop_s) : 0;
    var dropsFala = cam ? dropsDaMusica(cam.musica).map(tempoDoDrop) : [];
    if (takes.length && cam && VIBE.waveform && VIBE.waveform.criar) {
      cfg.appendChild(h("div", "fx-fala-sec", "ONDA — arraste os blocos · ● fixa · ~ flui"));
      waveHost = h("div", "fx-fala-wave"); cfg.appendChild(waveHost);
      wave = VIBE.waveform.criar(waveHost, { durS: durS, altura: 64 });
      if (cam.trilhaTimeline && cam.trilhaTimeline.energia) {
        wave.setEnvelopeTimeline(cam.trilhaTimeline.energia, cam.trilhaTimeline.dur_s);
      } else if (cam.fonteAudio) { wave.setPeaksDe(cam.fonteAudio, function () {}); }
      wave.setGrade(bpmFala, faseFala);
      wave.setDrops(dropsFala);
      blocosEl = h("div", "fx-fala-blocos"); waveHost.appendChild(blocosEl);
      avisoPico = h("div", "fx-fala-pico"); avisoPico.style.display = "none";
      cfg.appendChild(avisoPico);
    }

    // ROTEIRO escolhido (em USO): cor teal, recolhível no mesmo formato da biblioteca.
    var escolhidos = h("div", "fx-fala-lista");
    var roteiroAberto = true, roteiroTit = null;
    if (takes.length) {
      var roteiroBox = h("div", "fx-fala-biblio fx-fala-roteirobox");
      var roteiroHead = h("div", "fx-fala-biblio-head");
      roteiroTit = h("span", "fx-fala-biblio-tit", "▾ Roteiro (ordem da fala)");
      roteiroHead.appendChild(roteiroTit);
      roteiroHead.addEventListener("click", function () {
        roteiroAberto = !roteiroAberto;
        roteiroTit.textContent = (roteiroAberto ? "▾ " : "▸ ") + "Roteiro (ordem da fala)";
        escolhidos.style.display = roteiroAberto ? "" : "none";
      });
      var roteiroCorpo = h("div", "fx-fala-biblio-lista");
      roteiroCorpo.appendChild(escolhidos);
      roteiroBox.appendChild(roteiroHead);
      roteiroBox.appendChild(roteiroCorpo);
      cfg.appendChild(roteiroBox);
    }

    // Biblioteca de trechos ouro (a FONTE): recolhível, com busca, cor âmbar ◇.
    var biblioLista = null, biblioBusca = null, biblioAberta = false;
    if (takes.length) {
      var biblio = h("div", "fx-fala-biblio");
      var biblioHead = h("div", "fx-fala-biblio-head");
      var biblioTit = h("span", "fx-fala-biblio-tit",
        "▸ Biblioteca de trechos ouro (" + takes.length + ")");
      biblioBusca = document.createElement("input");
      biblioBusca.type = "text"; biblioBusca.className = "fx-input fx-fala-busca";
      biblioBusca.placeholder = "buscar…"; biblioBusca.style.display = "none";
      biblioHead.appendChild(biblioTit); biblioHead.appendChild(biblioBusca);
      biblioLista = h("div", "fx-fala-biblio-lista"); biblioLista.style.display = "none";
      biblioHead.addEventListener("click", function (ev) {
        if (ev.target === biblioBusca) { return; }
        biblioAberta = !biblioAberta;
        biblioTit.textContent = (biblioAberta ? "▾ " : "▸ ") +
          "Biblioteca de trechos ouro (" + takes.length + ")";
        biblioBusca.style.display = biblioAberta ? "" : "none";
        biblioLista.style.display = biblioAberta ? "" : "none";
      });
      biblioBusca.addEventListener("input", function () { atualizarBiblio(); });
      biblio.appendChild(biblioHead); biblio.appendChild(biblioLista);
      cfg.appendChild(biblio);
    }

    function atualizarModo() {
      regerar.style.display = d.fala.modo === "automatico" ? "" : "none";
      favoritar.disabled = !d.fala.blocos.length;
    }

    function atualizarFavoritos() {
      favoritosEl.innerHTML = "";
      (d.fala.favoritos || []).forEach(function (favorito, i) {
        favoritosEl.appendChild(ui.botao("Recuperar favorito " + (i + 1), {
          classe: "sec", onClick: function () {
            d.fala = VIBE.falaRecuperarFavorito(d.fala, i);
            d.fala.blocoAtivo = -1; teto.value = String(d.fala.teto_s);
            persistirDiretorFala(d.fala); atualizarEscolhidos(); atualizarModo();
            statusModo.textContent = "Favorito " + (i + 1) + " recuperado para revisão.";
          }
        }));
      });
    }

    function gerarAutomatico() {
      var info = _falaManifest();
      var caminhoFala = info && info.path;
      var seed = Number(d.fala.seed) >= 0 ? Number(d.fala.seed) : 0;
      var mockRoteiro, mockBloco;
      if (!takes.length || !info || (!caminhoFala && !info.manifest)) {
        VIBE.recusa.avisar("Não achei fala ouro neste projeto. Decupe a fala primeiro.",
          { tipo: "info", destino: "preparar", foco: ".modulo-decupar" });
        return;
      }
      if (!caminhoFala) {
        caminhoFala = ponte.gravarTmp("fala_acervo_diretor.json", JSON.stringify(info.manifest));
      }
      mockBloco = VIBE.falaSelecaoParaBloco(
        takes[0], 0, takes[0].palavras.length - 1);
      mockRoteiro = VIBE.falaMontarRoteiro(
        Number(mockBloco.out_s) - Number(mockBloco.in_s) <= Number(d.fala.teto_s)
          ? [mockBloco] : [], d.fala.teto_s, []);
      automatico.disabled = true; regerar.disabled = true;
      statusModo.textContent = "Costurando a fala automática…";
      ponte.rodarPython(ponte.BRAIN + "/editar/fala_auto_cli.py",
        [caminhoFala, String(d.fala.teto_s), "--seed", String(seed)], function () {}, {
          mock: { passos: ["lendo trechos", "costurando", "pronto"], msTotal: 900,
            ultimaJson: mockRoteiro }
        }).then(function (ex) {
          var roteiro = ex.ultimaJson;
          if (!roteiro || !(roteiro.blocos || []).length) {
            statusModo.textContent = "O Automático não encontrou uma combinação que coubesse no teto.";
            ui.toast("Nenhum roteiro automático coube no teto. Aumente o tempo e tente de novo.", "info");
            return;
          }
          d.fala = VIBE.falaAdotarRoteiro(d.fala, roteiro, "automatico");
          d.fala.seed = seed + 1; d.fala.blocoAtivo = -1;
          teto.value = String(d.fala.teto_s); persistirDiretorFala(d.fala);
          atualizarEscolhidos(); atualizarModo();
          statusModo.textContent = "Roteiro automático pronto para revisar e ajustar.";
        }).catch(function (erro) {
          statusModo.textContent = "Não consegui costurar a fala automática.";
          ui.toast("Não consegui montar a fala automática: " + erroLeigo(erro), "erro");
        }).then(function () {
          automatico.disabled = false; regerar.disabled = false;
        });
    }

    function larguraOnda() {
      var largura = 400;
      try {
        var rect = waveHost.getBoundingClientRect();
        if (rect && rect.width > 0) { largura = rect.width; }
      } catch (eRect) {}
      return largura;
    }

    function tempoFluxo(ate) {
      var cursor = 0, k, b;
      for (k = 0; k <= ate; k++) {
        b = d.fala.blocos[k];
        if (b.destino != null) { cursor = Number(b.destino); }
        if (k === ate) { return cursor; }
        cursor += VIBE.falaDuracaoBloco(b);
      }
      return cursor;
    }

    function mostrarAvisoPico(tempo) {
      if (!avisoPico) { return; }
      var aviso = VIBE.falaAvisoPico(tempo, dropsFala, bpmFala, faseFala);
      if (!aviso.sobrePico) { avisoPico.style.display = "none"; return; }
      avisoPico.innerHTML = "";
      avisoPico.appendChild(h("span", null, "⚠ esse ponto cai no pico (drop). "));
      avisoPico.appendChild(ui.botao("usar o respiro em " + fmtMinSeg(aviso.sugestao), {
        classe: "sec", onClick: function () {
          var i = d.fala.blocoAtivo;
          if (i >= 0 && i < d.fala.blocos.length) {
            d.fala.blocos[i] = VIBE.falaFixar(d.fala.blocos[i], aviso.sugestao, bpmFala, faseFala);
            avisoPico.style.display = "none"; atualizarEscolhidos();
          }
        }
      }));
      avisoPico.style.display = "";
    }

    // desenha os blocos como chips ARRASTÁVEIS sobre a onda (● fixo · ~ flui)
    function atualizarJanelas() {
      if (!blocosEl) { return; }
      blocosEl.innerHTML = "";
      var largura = larguraOnda();
      var escala = durS > 0 ? largura / durS : 0;
      var cursor = 0;
      d.fala.blocos.forEach(function (bloco, i) {
        var dur = VIBE.falaDuracaoBloco(bloco);
        if (bloco.destino != null) { cursor = Number(bloco.destino); }
        var chip = h("div", "fx-fala-bloco" + (bloco.destino != null ? " fixo" : ""));
        chip.style.left = (cursor * escala) + "px";
        chip.style.width = Math.max(8, dur * escala) + "px";
        chip.title = String(bloco.texto || "");
        chip.textContent = (bloco.destino != null ? "●" : "~") + (i + 1);
        arrastarBloco(chip, i);
        blocosEl.appendChild(chip);
        cursor += dur;
      });
    }

    function arrastarBloco(chip, i) {
      chip.addEventListener("mousedown", function (ev) {
        ev.preventDefault();
        if (ev.stopPropagation) { ev.stopPropagation(); }
        var largura = larguraOnda();
        var host = waveHost.getBoundingClientRect ? waveHost.getBoundingClientRect() : { left: 0 };
        d.fala.blocoAtivo = i;
        function xLocal(e) {
          var x = e.clientX - host.left;
          if (x < 0) { x = 0; }
          if (x > largura) { x = largura; }
          return x;
        }
        function mover(e) { chip.style.left = xLocal(e) + "px"; }
        function soltar(e) {
          document.removeEventListener("mousemove", mover);
          document.removeEventListener("mouseup", soltar);
          var tempo = durS > 0 ? (xLocal(e) / largura) * durS : 0;
          d.fala.blocos[i] = VIBE.falaFixar(d.fala.blocos[i], tempo, bpmFala, faseFala);
          mostrarAvisoPico(Number(d.fala.blocos[i].destino));
          atualizarEscolhidos();
        }
        document.addEventListener("mousemove", mover);
        document.addEventListener("mouseup", soltar);
      });
    }

    function cardEscolhido(bloco, i) {
      var card = h("div", "fx-fala-card");
      var head = h("div", "fx-fala-card-head");
      head.appendChild(h("span", "fx-fala-alca", "⠿" + (i + 1)));
      head.appendChild(h("span", "fx-fala-quando",
        bloco.destino != null ? ("● " + fmtMinSeg(bloco.destino)) : "~ flui"));
      card.appendChild(head);

      var editando = bloco._editando === true;
      var riscandoTrecho = bloco._trecho === true;
      var selIni = (typeof bloco._selIni === "number") ? bloco._selIni : -1;
      var corpo = h("div", "fx-fala-corpo");
      if (editando) {
        (bloco.palavras || []).forEach(function (pal, j) {
          var txt = String(pal.word || "").replace(/^\s+|\s+$/g, "");
          var cls = "fx-fala-palavra" + (pal.fora ? " fx-fala-risc" : "");
          if (riscandoTrecho && selIni === j) { cls += " fx-fala-sel"; }
          var w = h("span", cls, txt);
          w.addEventListener("click", function () {
            var atual = d.fala.blocos[i];
            // modo "riscar trecho": 1º clique marca o início, 2º risca o intervalo
            if (atual._trecho === true) {
              if (typeof atual._selIni !== "number") {
                atual._selIni = j; atualizarEscolhidos(); return;
              }
              var novoT = VIBE.falaRiscarIntervalo(atual, atual._selIni, j);
              if (!VIBE.falaPalavrasMantidas(novoT).length) {
                ui.toast("Não dá pra riscar todas as palavras — remova o trecho se não quiser ele.", "info");
                return;
              }
              novoT._editando = true; novoT._trecho = false; novoT._selIni = null;
              d.fala.blocos[i] = novoT; atualizarEscolhidos(); return;
            }
            var novo = VIBE.falaAlternarPalavra(atual, j);
            if (!VIBE.falaPalavrasMantidas(novo).length) {
              ui.toast("Não dá pra riscar todas as palavras — remova o trecho se não quiser ele.", "info");
              return;
            }
            novo._editando = true; d.fala.blocos[i] = novo; atualizarEscolhidos();
          });
          corpo.appendChild(w);
        });
        corpo.appendChild(h("div", "fx-fala-dica", riscandoTrecho
          ? (selIni >= 0
              ? "toque na última palavra do trecho para riscar tudo de uma vez"
              : "toque na 1ª palavra do trecho (depois na última)")
          : "toque na palavra para riscar (sai do vídeo) · toque de novo para voltar"));
      } else {
        corpo.textContent = "«" + String(bloco.texto || "") + "»";
      }
      card.appendChild(corpo);

      var temFora = (bloco.palavras || []).some(function (p) { return p && p.fora; });
      if (temFora) {
        var cheia = Number(bloco.out_s) - Number(bloco.in_s);
        var real = VIBE.falaDuracaoBloco(bloco);
        card.appendChild(h("div", "fx-fala-dur",
          cheia.toFixed(1).replace(".", ",") + "s → " + real.toFixed(1).replace(".", ",") + "s"));
      }

      var acoes = h("div", "fx-actions");
      acoes.appendChild(ui.botao("editar palavras", {
        classe: "sec" + (editando ? " on" : ""), onClick: function () {
          var atual = d.fala.blocos[i];
          atual._editando = !editando; atual._trecho = false; atual._selIni = null;
          atualizarEscolhidos();
        }
      }));
      if (editando) {
        acoes.appendChild(ui.botao("riscar trecho", {
          classe: "sec" + (riscandoTrecho ? " on" : ""), onClick: function () {
            var atual = d.fala.blocos[i];
            atual._trecho = !(atual._trecho === true); atual._selIni = null;
            atualizarEscolhidos();
          }
        }));
      }
      if (bloco.destino == null) {
        acoes.appendChild(ui.botao("fixar na onda", { classe: "sec", onClick: function () {
          d.fala.blocoAtivo = i;
          d.fala.blocos[i] = VIBE.falaFixar(d.fala.blocos[i], tempoFluxo(i), bpmFala, faseFala);
          mostrarAvisoPico(Number(d.fala.blocos[i].destino)); atualizarEscolhidos();
        } }));
      } else {
        acoes.appendChild(ui.botao("soltar", { classe: "sec", onClick: function () {
          d.fala.blocos[i] = VIBE.falaSoltar(d.fala.blocos[i]);
          if (avisoPico) { avisoPico.style.display = "none"; } atualizarEscolhidos();
        } }));
      }
      if (i > 0) { acoes.appendChild(ui.botao("↑", { classe: "sec", onClick: function () {
        d.fala.blocos = VIBE.falaReordenarBlocos(d.fala.blocos, i, i - 1);
        d.fala.blocoAtivo = -1; atualizarEscolhidos();
      } })); }
      if (i < d.fala.blocos.length - 1) { acoes.appendChild(ui.botao("↓", { classe: "sec", onClick: function () {
        d.fala.blocos = VIBE.falaReordenarBlocos(d.fala.blocos, i, i + 1);
        d.fala.blocoAtivo = -1; atualizarEscolhidos();
      } })); }
      acoes.appendChild(ui.botao("🗑", { classe: "sec", onClick: function () {
        d.fala.blocos.splice(i, 1); d.fala.blocoAtivo = -1; atualizarEscolhidos();
      } }));
      card.appendChild(acoes);
      return card;
    }

    function atualizarEscolhidos() {
      escolhidos.innerHTML = "";
      var roteiro = VIBE.falaMontarRoteiro(
        d.fala.blocos, d.fala.teto_s, d.fala.favoritos);
      var conta = VIBE.falaContador(roteiro);
      contador.className = "fx-fala-contador" + (conta.estouro ? " alerta" : "");
      contador.textContent = conta.usado_s.toFixed(1).replace(".", ",") + " / " +
        conta.teto_s.toFixed(1).replace(".", ",") + " s" +
        (conta.estouro ? " · reduza o roteiro" : "");
      if (!d.fala.blocos.length && takes.length) {
        escolhidos.appendChild(h("div", "fx-note", "Nenhum trecho escolhido ainda — use a Biblioteca abaixo."));
      }
      d.fala.blocos.forEach(function (bloco, i) {
        escolhidos.appendChild(cardEscolhido(bloco, i));
      });
      atualizarJanelas();
      persistirDiretorFala(d.fala);
    }

    // biblioteca ouro: a FONTE (âmbar ◇) — busca filtra por texto; [+ usar]
    // joga o trecho INTEIRO no roteiro (depois risca palavra no card).
    function atualizarBiblio() {
      if (!biblioLista) { return; }
      biblioLista.innerHTML = "";
      var termo = String((biblioBusca && biblioBusca.value) || "")
        .toLowerCase().replace(/^\s+|\s+$/g, "");
      var visiveis = takes.filter(function (take) {
        return !termo || String(take.texto || "").toLowerCase().indexOf(termo) >= 0;
      });
      // a frase antiga ("Nenhum trecho ouro bate com a busca") estava certa mas
      // era um beco: não dizia o que foi procurado, nem que os trechos
      // continuam lá, nem dava o clique que desfaz. Agora dá.
      // a frase mostra o que o editor DIGITOU (`termo` já veio minúsculo, e ler
      // «obra» depois de digitar «Obra» faz duvidar do que o painel entendeu)
      var vazio = VIBE.falaVazio.decidirBiblioteca({
        visiveis: visiveis.length, total: takes.length,
        busca: String((biblioBusca && biblioBusca.value) || "") });
      if (vazio) {
        var caixaVazio = h("div", "fx-note");
        var linhaVazio = h("div", "fx-note-txt");
        // texto do editor entra por textContent: «» e nomes nunca viram marcação
        linhaVazio.textContent = vazio.texto;
        caixaVazio.appendChild(linhaVazio);
        if (vazio.limpar) {
          var limpaBusca = ui.botao("Limpar a busca", { classe: "sec btn-mini",
            onClick: function () {
              if (biblioBusca) { biblioBusca.value = ""; }
              atualizarBiblio();
            } });
          caixaVazio.appendChild(limpaBusca);
        }
        biblioLista.appendChild(caixaVazio);
        return;
      }
      visiveis.forEach(function (take) {
        var item = h("div", "fx-fala-ouro");
        var txtEl = h("div", "fx-fala-ouro-txt", "◇ «" + String(take.texto || "") + "»");
        txtEl.title = "clique para abrir/fechar o texto inteiro";
        txtEl.addEventListener("click", function () {
          var aberto = item.className.indexOf(" aberto") >= 0;
          item.className = "fx-fala-ouro" + (aberto ? "" : " aberto");
          txtEl.className = "fx-fala-ouro-txt" + (aberto ? "" : " aberto");
        });
        item.appendChild(txtEl);
        item.appendChild(ui.botao("+ usar", { classe: "sec", onClick: function () {
          abrirRecorteFala(take, function (bloco) {
            bloco._editando = false;
            d.fala.blocos.push(bloco); d.fala.blocoAtivo = d.fala.blocos.length - 1;
            atualizarEscolhidos();
          });
        } }));
        biblioLista.appendChild(item);
      });
    }

    if (wave) {
      wave.aoClicar(function (tempo) {
        var i = d.fala.blocoAtivo;
        if (!(i >= 0 && i < d.fala.blocos.length)) {
          statusAncora.textContent = "Arraste um bloco na onda (ou use «fixar na onda» no card)."; return;
        }
        d.fala.blocos[i] = VIBE.falaFixar(d.fala.blocos[i], Number(tempo), bpmFala, faseFala);
        mostrarAvisoPico(Number(d.fala.blocos[i].destino));
        statusAncora.textContent = "Trecho fixado em " + fmtMinSeg(d.fala.blocos[i].destino) + ".";
        atualizarEscolhidos();
      });
    }

    teto.addEventListener("input", function () {
      var valor = Number(teto.value);
      if (!(valor > 0)) { return; }
      d.fala.teto_s = valor; persistirDiretorFala(d.fala); atualizarEscolhidos();
    });
    teto.addEventListener("change", function () {
      try { d.fala.teto_s = VIBE.falaNormalizarTeto(teto.value); }
      catch (eTeto) {
        teto.value = String(d.fala.teto_s); ui.toast("O teto da fala precisa ser maior que zero.", "info");
      }
      persistirDiretorFala(d.fala); atualizarEscolhidos();
    });
    atualizarFavoritos(); atualizarModo(); atualizarBiblio(); atualizarEscolhidos();
    setTimeout(atualizarJanelas, 0);
    return raiz;
  }

  function renderDiretor() {
    if (mont.vozPedido && mont.vozPedido.cancelar) {
      try { mont.vozPedido.cancelar(); } catch (eVozAntiga) {}
      mont.vozPedido = null;
    }
    var d = VIBE.diretorSnapshot.resolver({ sequenceId: mont.sequenceId,
      mem: mont.mem, personalizado: mont.personalizado })._diretor;
    if (!d.narrativa) { d.narrativa = "arco"; }
    d.opcoes = "1";   // um rascunho por vez; toda execução nasce numa irmã B/C…
    if (!mont.montarCat) { mont.montarCat = "cortar"; }

    var box = h("div", "glass fam-ia");
    box.style.display = "block"; box.style.padding = "12px 14px";

    // barra que afirma ONDE a montagem cai (edição A) — antes de montar
    var bar = h("div", "fx-note", "preparando a timeline de edição…");
    box.appendChild(bar);
    var regiaoArmadaUI = (ponte.lerMemoria() || {}).regiaoArmada || null;
    if (regiaoArmadaUI && regiaoArmadaUI.camadaId) {
      var chipRegiao = h("div", "fx-regiao-armada");
      var textoRegiao = h("span");
      textoRegiao.textContent = "montando só: " +
        String(regiaoArmadaUI.nome || "região escolhida") + " · " +
        fmtMinSeg(regiaoArmadaUI.inicio) + "→" + fmtMinSeg(regiaoArmadaUI.fim);
      chipRegiao.appendChild(textoRegiao);
      chipRegiao.appendChild(ui.botao("Desarmar região", {
        classe: "sec", icone: "fechar", onClick: function () {
          try {
            ponte.salvarMemoria({ regiaoArmada: null });
            mont.mem = carregarMem();
            if (chipRegiao.parentNode) { chipRegiao.parentNode.removeChild(chipRegiao); }
            ui.toast("Região desarmada. O Diretor voltou a montar a seleção completa.", "info");
          } catch (eDesarmarRegiao) {
            ui.toast(erroLeigo(eDesarmarRegiao), "erro");
          }
        }
      }));
      box.appendChild(chipRegiao);
    }

    function regioesDaOrigemDiretor() {
      return regioesDiretorPorOrigem(regioes(mont.mem), d.cutOrigin);
    }
    function dadosMatrizDiretor() {
      var regs = regioesDaOrigemDiretor(), duracaoS = 0, marcadores = 0, bpm = 0;
      for (var iReg = 0; iReg < regs.length; iReg++) {
        duracaoS += Math.max(0, Number(regs[iReg].fim) - Number(regs[iReg].inicio));
        if (!marcadores && regs[iReg].markers) { marcadores = Number(regs[iReg].nCortes) || 0; }
        if (!bpm && regs[iReg].cam) { bpm = Number(regs[iReg].cam.bpm) || 0; }
      }
      return matrizDiretor(d.cutOrigin, { marcadores: marcadores, duracaoS: duracaoS,
        bpm: bpm, cpm: Number(d.cpm) || 0 });
    }
    function dadosSimulacaoDiretor() {
      var regs = regioesDaOrigemDiretor(), idCam = "";
      if (d.multi === "musica" && selCam) { idCam = String(selCam.value || ""); }
      if (idCam) {
        regs = regs.filter(function (r) { return String(r.cam && r.cam.id || "") === idCam; });
      }
      return {
        fps: Number((setupAtual() || {}).fps) || 30,
        cutOrigin: normalizarCutOrigin(d.cutOrigin),
        cpm: Number(d.cpm) || 0,
        recipeKey: d.criativo && d.criativo.ligado ?
          String(d.criativo.receita || "nicho") : "regras",
        narrative: String(d.narrativa || "arco"), rhythm: String(d.estilo || "padrao"),
        cutPosition: String(d.corte || "automatico"), regioes: regs
      };
    }
    function atualizarSimulacaoEntrada() {
      if (simulacaoEntrada && simulacaoEntrada.atualizar) {
        simulacaoEntrada.atualizar(dadosSimulacaoDiretor());
      }
    }
    var origemHost = h("div", "fx-dir-origem");
    box.appendChild(origemHost);
    function renderOrigemDiretor() {
      origemHost.innerHTML = "";
      origemHost.appendChild(h("div", "fx-fld-lbl", "Quantos e onde são os cortes"));
      var acoesOrigem = h("div", "fx-actions");
      function escolherOrigem(origem) {
        guardarOrigemDiretor(origem);
        atualizarSelectDiretor(regioesDaOrigemDiretor(), selCam);
        renderOrigemDiretor();
        atualizarSimulacaoEntrada();
        reconstruir();
      }
      var btnMarkers = ui.botao("Preencher meus cortes", {
        familia: d.cutOrigin === "markers" ? "tea" : null,
        cta: d.cutOrigin === "markers", classe: d.cutOrigin === "markers" ? "" : "sec",
        onClick: function () { escolherOrigem("markers"); }
      });
      var btnMusica = ui.botao("Sugerir montagem automática", {
        familia: d.cutOrigin === "musica" ? "ia" : null,
        cta: d.cutOrigin === "musica", classe: d.cutOrigin === "musica" ? "" : "sec",
        onClick: function () { escolherOrigem("musica"); }
      });
      btnMarkers.setAttribute("aria-pressed", d.cutOrigin === "markers" ? "true" : "false");
      btnMusica.setAttribute("aria-pressed", d.cutOrigin === "musica" ? "true" : "false");
      acoesOrigem.appendChild(btnMarkers); acoesOrigem.appendChild(btnMusica);
      origemHost.appendChild(acoesOrigem);
      var matriz = dadosMatrizDiretor();
      var conta = h("div", "fx-dir-conta" + (matriz.quantidade.literal ? " literal" : ""));
      conta.appendChild(h("b", null, matriz.quantidade.texto));
      conta.appendChild(h("span", null, matriz.quantidade.literal ?
        "A quantidade é sua; o Diretor só escolhe o que entra." :
        "A estimativa acompanha a música e os cortes por minuto."));
      origemHost.appendChild(conta);
    }
    renderOrigemDiretor();
    var simulacaoEntrada = null;
    try {
      simulacaoEntrada = VIBE.previaDiretor.montarSimulacao(dadosSimulacaoDiretor());
      mont.previaEntrada = simulacaoEntrada;
      box.appendChild(simulacaoEntrada.el);
    } catch (eSimulacao) {
      box.appendChild(h("div", "fx-note", "A prévia leve não abriu; os ajustes e a montagem continuam disponíveis."));
    }

    function persistirCriativo() { persistirCriativoDe(d); }
    function persistirFx() {
      mont.mem.diretorEfeitos = { ligado: !!d.efeitos.ligado,
        permitidos: d.efeitos.permitidos.slice(0), correcao: !!d.efeitos.correcao,
        grading: !!d.efeitos.grading };
      salvarMem();
      persistirRascunhoDiretor(d, true);
    }
    function abrirAjustesAcabamento(id) {
      if (!VIBE.dock || !VIBE.dock.abrirAjustes) { return; }
      if (id === "correcao") { VIBE.dock.abrirAjustes("correcao"); }
      if (id === "grading") { VIBE.dock.abrirAjustes("grading"); }
    }

    // P5-B: o texto passa por um interpretador de catálogo fechado. O pedido
    // original nunca é argumento do diretor.py; só a receita confirmada chega lá.
    if (!d.textoPedido) { d.textoPedido = ""; }
    var pedidoBox = h("div", "fx-card");
    pedidoBox.appendChild(h("div", "fx-fld-lbl", "Descreva o vídeo"));
    var pedidoInput = document.createElement("textarea");
    pedidoInput.className = "fx-input";
    pedidoInput.id = "fx-diretor-pedido";
    pedidoInput.rows = 3;
    pedidoInput.placeholder = "Ex.: uma formatura emocional, priorizando o Carlos, com flash";
    pedidoInput.value = d.textoPedido;
    pedidoInput.addEventListener("input", function () {
      d.textoPedidoTocado = true;
      d.textoPedido = pedidoInput.value;
      if (d.textoPedidoConfirmado !== d.textoPedido) {
        d.textoPedidoConfirmado = "";
        d.textoReceita = null;
        d.textoResultado = null;
      }
      agendarPersistenciaDiretor(d);
    });
    pedidoInput.addEventListener("change", function () { persistirRascunhoDiretor(d, true); });
    pedidoBox.appendChild(pedidoInput);

    var vozTranscrevendo = false, vozTimer = null;
    function rotuloBotaoVoz(botao, texto) {
      var span = botao && botao.querySelector ? botao.querySelector("span") : null;
      if (span) { span.textContent = texto; }
    }
    function limparArquivoVoz(caminho) {
      if (!caminho || !env || !env.fs) { return; }
      [caminho, String(caminho).replace(/\.wav$/i, ".transcript.json")].forEach(function (p) {
        try { if (env.fs.existsSync(p)) { env.fs.unlinkSync(p); } } catch (eLimpaVoz) {}
      });
    }
    function gravarArquivoVoz(buffer) {
      if (!env || !env.fs || !window.cep_node || !window.cep_node.require) {
        throw new Error("a gravação local só funciona dentro do Premiere");
      }
      var caminho = ponte.gravarTmp("diretor_pedido_" + Date.now() + ".wav", "");
      var BufferCtor = window.cep_node.require("buffer").Buffer;
      var bytes = new Uint8Array(buffer);
      var binario = BufferCtor.from ? BufferCtor.from(bytes) : new BufferCtor(bytes);
      env.fs.writeFileSync(caminho, binario);
      return caminho;
    }
    function transcreverVozPedido(btnVoz) {
      // Tarefa 19: mesma dependência de Narrativa da decupagem por fala.
      if (VIBE.componentesRemotos && !VIBE.componentesRemotos.exigirNarrativa()) { return; }
      var captura = mont.vozPedido, caminho = "", wav;
      mont.vozPedido = null;
      if (vozTimer) { clearTimeout(vozTimer); vozTimer = null; }
      try { wav = captura.parar(); caminho = gravarArquivoVoz(wav); }
      catch (eGravacao) {
        ui.toast("Não consegui guardar a gravação: " + erroLeigo(eGravacao), "erro");
        rotuloBotaoVoz(btnVoz, "Falar pedido"); return;
      }
      vozTranscrevendo = true; btnVoz.disabled = true;
      rotuloBotaoVoz(btnVoz, "Transcrevendo…");
      ponte.rodarPython(ponte.BRAIN + "/narrativa/transcrever_pedido_cli.py", [caminho],
        function () {}, {
          venv: true,
          mock: { passos: ["ouvindo o pedido", "preenchendo o texto"], msTotal: 700,
            resumo: { texto: "Criar um vídeo emocional com cortes na batida.", local: true } }
        }).then(function (execucao) {
          var texto = String(execucao && execucao.resumo && execucao.resumo.texto || "").trim();
          if (!texto) { throw new Error("a gravação voltou sem palavras"); }
          pedidoInput.value = texto;
          d.textoPedidoTocado = true;
          d.textoPedido = texto;
          d.textoPedidoConfirmado = "";
          d.textoReceita = null;
          d.textoResultado = null;
          persistirRascunhoDiretor(d, true);
          atualizarPedidoTexto();
          ui.toast("Pedido transcrito no campo. Confira e clique em Entender pedido.", "ok");
        }).catch(function (erroVoz) {
          if (erroVoz !== CANCELADO) {
            ui.toast("Não consegui transcrever o pedido: " + erroLeigo(erroVoz), "erro");
          }
        }).then(function () {
          limparArquivoVoz(caminho);
          vozTranscrevendo = false; btnVoz.disabled = false;
          rotuloBotaoVoz(btnVoz, "Falar pedido");
        });
    }
    var btnVoz = ui.botao("Falar pedido", {
      familia: "ia", classe: "sec", icone: "fala", onClick: function () {
        if (vozTranscrevendo) { return; }
        if (mont.vozPedido) { transcreverVozPedido(btnVoz); return; }
        btnVoz.disabled = true; rotuloBotaoVoz(btnVoz, "Pedindo microfone…");
        iniciarCapturaVozDiretor().then(function (captura) {
          mont.vozPedido = captura; btnVoz.disabled = false;
          rotuloBotaoVoz(btnVoz, "Parar e transcrever");
          vozTimer = setTimeout(function () {
            if (mont.vozPedido === captura) { transcreverVozPedido(btnVoz); }
          }, 60000);
        }).catch(function (erroMic) {
          btnVoz.disabled = false; rotuloBotaoVoz(btnVoz, "Falar pedido");
          ui.toast("Não consegui abrir o microfone: " + erroLeigo(erroMic), "erro");
        });
      }
    });
    pedidoBox.appendChild(btnVoz);
    var poolOpcoes = null;
    function selecaoReferenciadaDiretor() {
      var projeto, sec, id;
      try {
        projeto = VIBE.projectStore && VIBE.projectStore.lerProjeto();
        sec = projeto && projeto.sourceSelections;
        id = String(d.sourceSelectionId || (sec && sec.activeId) || "");
        return id && sec && sec.byId ? (sec.byId[id] || null) : null;
      } catch (eSelecao) { return null; }
    }
    var btnEntender = ui.botao("Entender pedido", {
      familia: "ia", classe: "sec", icone: "minidiretor", onClick: function () {
        var pedido = String(pedidoInput.value || "").trim();
        if (!pedido) { ui.toast("Descreva o vídeo antes de pedir a interpretação.", "info"); return; }
        var resolucao = ponte.eventosSelecionados(carregarMem(), ponte.pastaTrabalho());
        var selecionados = poolOpcoes ? selecionadosPoolDiretor(poolOpcoes) :
          (resolucao.selecionados || []);
        var entrada;
        try {
          entrada = ponte.gravarTmp("diretor_texto_" + Date.now() + ".json",
            JSON.stringify({ pedido: pedido, selecionados: selecionados }));
        } catch (eEntrada) {
          ui.toast("Não consegui preparar o pedido. Confira se o projeto está salvo.", "erro"); return;
        }
        d.textoEmCurso = true; btnEntender.disabled = true;
        ponte.rodarPython(ponte.BRAIN + "/diretor_texto_cli.py", [entrada], function () {}, {
          mock: { passos: ["entendendo o pedido", "conferindo opções"], msTotal: 700,
            ultimaJson: { grupo: "entendi", receita: { corte: "regras", fala: "off",
              efeitos: [], ousadia: "equilibrada", cronologico: false, assuntos: [] } } }
        }).then(function (execucao) {
          d.textoEmCurso = false;
          d.textoPedido = pedido;
          d.textoSelecionados = selecionados;
          d.textoResultado = execucao && execucao.ultimaJson;
          d.textoReceita = null; d.textoPedidoConfirmado = "";
          persistirRascunhoDiretor(d, true);
          atualizarPedidoTexto();
        }).catch(function (erro) {
          d.textoEmCurso = false; btnEntender.disabled = false;
          ui.toast("Não consegui entender o pedido: " + erroLeigo(erro), "erro");
        });
      }
    });
    btnEntender.disabled = d.textoEmCurso === true;
    pedidoBox.appendChild(btnEntender);

    var poolHost = h("div", "fx-pool");
    pedidoBox.appendChild(poolHost);
    function renderPoolDiretor() {
      var resolucao = ponte.eventosSelecionados(carregarMem(), ponte.pastaTrabalho());
      if (!poolOpcoes) {
        poolOpcoes = opcoesPoolDiretor(resolucao.todos || [], selecaoReferenciadaDiretor());
      }
      poolHost.innerHTML = "";
      poolHost.appendChild(h("div", "fx-fld-lbl", "Acervos deste corte"));
      poolHost.appendChild(h("div", "fx-note", "Marque aqui as fontes que o Diretor deve usar."));
      var listaPool = h("div", "fx-pool-list");
      if (!poolOpcoes.length) {
        listaPool.appendChild(h("div", "fx-note", "Nenhum acervo decupado neste projeto."));
      }
      poolOpcoes.forEach(function (item) {
        var rotulo = String(item.nome || "acervo");
        if (Number(item.contagem) >= 0) { rotulo += " (" + Number(item.contagem) + ")"; }
        var botao = ui.botao(rotulo, {
          familia: item.selecionado ? "ia" : null,
          cta: item.selecionado === true,
          classe: item.selecionado ? "" : "sec",
          onClick: function () {
            var novas = alternarPoolDiretor(poolOpcoes, item.id);
            var fontes = descritoresPoolDiretor(novas);
            if (!fontes.length) {
              ui.toast("Mantenha pelo menos um acervo para o Diretor.", "info"); return;
            }
            try {
              var projeto = VIBE.projectStore.salvarSelecaoFontes(fontes);
              poolOpcoes = novas;
              d.sourceSelectionId = String(projeto.sourceSelections.activeId || "");
              d.textoPedidoConfirmado = "";
              d.textoReceita = null;
              d.textoResultado = null;
              d.textoSelecionados = null;
              mont.mem = carregarMem();
              persistirRascunhoDiretor(d, true);
              atualizarPedidoTexto();
              renderPoolDiretor();
              reconstruir();
            } catch (ePool) {
              ui.toast("Não consegui guardar esses acervos. O pedido foi mantido.", "erro");
            }
          }
        });
        botao.setAttribute("aria-pressed", item.selecionado ? "true" : "false");
        listaPool.appendChild(botao);
      });
      poolHost.appendChild(listaPool);
    }
    renderPoolDiretor();
    var resultadoPedidoHost = h("div");
    pedidoBox.appendChild(resultadoPedidoHost);
    function atualizarPedidoTexto() {
      resultadoPedidoHost.innerHTML = "";
      btnEntender.disabled = d.textoEmCurso === true;
      if (d.textoResultado && d.textoResultado.grupo === "entendi") {
      var entendi = h("div", "fx-note");
      entendi.appendChild(h("b", null, "Entendi assim"));
      resumoReceitaDiretorTexto(d.textoResultado.receita, d.textoSelecionados)
        .forEach(function (linha) { entendi.appendChild(h("div", null, linha)); });
      entendi.appendChild(ui.botao("Confirmar receita", {
        familia: "ia", cta: true, onClick: function () {
          aplicarReceitaDiretorTexto(d, d.textoResultado.receita);
          d.textoPedidoConfirmado = d.textoPedido;
          persistirCriativo(); persistirFalaPapel(d); persistirFx();
          persistirRascunhoDiretor(d, true);
          atualizarPedidoTexto(); reconstruir();
        }
      }));
      entendi.appendChild(ui.botao("Corrigir pedido", {
        classe: "sec", onClick: function () {
          d.textoResultado = null; d.textoReceita = null; d.textoPedidoConfirmado = "";
          persistirRascunhoDiretor(d, true);
          atualizarPedidoTexto();
          setTimeout(function () {
            var campo = document.getElementById("fx-diretor-pedido");
            if (campo) { campo.focus(); }
          }, 0);
        }
      }));
        resultadoPedidoHost.appendChild(entendi);
      } else if (d.textoResultado && d.textoResultado.grupo === "preciso_confirmar") {
      var candidatos = (d.textoResultado.assuntos || []).map(function (assunto) {
        return String(assunto.nome || "assunto") + " em " + String(assunto.evento || "evento");
      });
        resultadoPedidoHost.appendChild(h("div", "fx-note",
          "Preciso que você diferencie no texto: " + (candidatos.join("; ") || "qual assunto usar") + "."));
      } else if (d.textoResultado && d.textoResultado.grupo === "nao_consigo_ainda") {
        resultadoPedidoHost.appendChild(h("div", "fx-note",
          d.textoResultado.codigo === "efeito_nao_disponivel"
            ? "Ainda não consigo aplicar Glow pelo Diretor. Retire o Glow ou escolha Flash, Impacto, Glitch ou Flicker."
            : "Não consegui transformar esse pedido numa receita segura. Reescreva com outras palavras."));
      }
      if (d.textoReceita && d.textoPedidoConfirmado === d.textoPedido) {
        resultadoPedidoHost.appendChild(h("div", "fx-selo", "✓ Receita confirmada — a próxima confirmação será a prévia dos cortes."));
      }
    }
    atualizarPedidoTexto();
    box.appendChild(pedidoBox);

    // ---- dropdown "Como cortar?" (o cérebro do corte) ----
    var dropCerebro = document.createElement("select"); dropCerebro.className = "fx-select";
    (function () {
      var grupos = [
        ["Minhas assinaturas — meu jeito medido", ["festa_eletronica", "formatura", "emocional"]],
        ["Referência do nicho", ["nicho"]],
        ["Por regras — eu ajusto tudo", ["regras"]]
      ];
      var atual = d.criativo.ligado ? cerebroReceitaValida(d.criativo.receita) : "regras";
      grupos.forEach(function (g) {
        var og = document.createElement("optgroup"); og.label = g[0];
        g[1].forEach(function (val) {
          var o = document.createElement("option"); o.value = val;
          o.textContent = val === "regras" ? "Por regras (régua genérica)" :
            (receitaCriativaInfo(val) ? receitaCriativaInfo(val).nome : val);
          if (val === atual) { o.selected = true; }
          og.appendChild(o);
        });
        dropCerebro.appendChild(og);
      });
    })();
    dropCerebro.addEventListener("change", function () {
      if (dropCerebro.value === "regras") { d.criativo.ligado = false; }
      else { d.criativo.ligado = true; d.criativo.receita = dropCerebro.value; }
      persistirCriativo(); atualizarSimulacaoEntrada(); reconstruir();
    });
    box.appendChild(campoMontar("Como cortar?", dropCerebro,
      "Por regras = você gira botões genéricos (narrativa, cpm, ritmo). Minha assinatura = o motor reproduz o seu jeito medido do acervo."));

    // ---- abas de categoria + corpo que troca + selo de combinação ----
    var abasHost = h("div"); box.appendChild(abasHost);
    var corpo = h("div"); box.appendChild(corpo);
    var selo = h("div", "fx-selo"); box.appendChild(selo);

    // região da música (usada só quando "Uma música") — criada 1x, lida no rodarDiretor
    var selCam = document.createElement("select"); selCam.className = "fx-select"; selCam.id = "fx-dir-camada";
    atualizarSelectDiretor(regioesDaOrigemDiretor(), selCam);

    function nomesFontesDiretor() {
      return selecionadosPoolDiretor(poolOpcoes || []).map(function (item) {
        return String(item.nome || "");
      }).filter(function (nome) { return !!nome; });
    }
    function persistirFontesDiretor(config) {
      config = normalizarDiretorFontes(config, nomesFontesDiretor());
      mont.mem.diretorFontes = config;
      ponte.salvarMemoria({ diretorFontes: config });
      return config;
    }
    function controleFontesDiretor() {
      var nomes = nomesFontesDiretor();
      if (d.fonte !== "memoria" || nomes.length < 2) { return null; }
      var config = normalizarDiretorFontes(mont.mem.diretorFontes, nomes);
      var card = h("div", "fx-card fx-dir-fontes");
      card.appendChild(h("div", "fx-fld-lbl", "Como combinar os acervos"));
      if (config.ausentes && config.ausentes.length) {
        var avisoAusentes = h("div", "fx-note");
        avisoAusentes.textContent = "Saíram da seleção e não entrarão nesta montagem: " +
          config.ausentes.join(", ") + ".";
        card.appendChild(avisoAusentes);
      }
      var modo = fxSelect([
        { v: "misturado", t: "Misturado — o Diretor intercala os acervos" },
        { v: "blocos", t: "Em blocos — um acervo inteiro depois do outro" }
      ], config.modo);
      modo.addEventListener("change", function () {
        config.modo = modo.value === "blocos" ? "blocos" : "misturado";
        persistirFontesDiretor(config); reconstruir();
      });
      card.appendChild(modo);
      if (config.modo === "blocos") {
        card.appendChild(h("div", "fx-note",
          "A ordem abaixo é dura; dentro de cada bloco o Diretor continua escolhendo os melhores takes."));
        var lista = h("div", "fx-dir-fontes-lista");
        config.ordem.forEach(function (nome, indice) {
          var linha = h("div", "fx-dir-fonte");
          var rotuloFonte = h("span");
          rotuloFonte.textContent = (indice + 1) + ". " + nome;
          linha.appendChild(rotuloFonte);
          var cima = ui.botao("↑", { classe: "sec", onClick: function () {
            config = persistirFontesDiretor(moverDiretorFonte(config, nome, -1)); reconstruir();
          } });
          cima.type = "button"; cima.disabled = indice === 0;
          cima.setAttribute("aria-label", "mover " + nome + " para cima");
          var baixo = ui.botao("↓", { classe: "sec", onClick: function () {
            config = persistirFontesDiretor(moverDiretorFonte(config, nome, 1)); reconstruir();
          } });
          baixo.type = "button"; baixo.disabled = indice === config.ordem.length - 1;
          baixo.setAttribute("aria-label", "mover " + nome + " para baixo");
          linha.appendChild(cima); linha.appendChild(baixo); lista.appendChild(linha);
        });
        card.appendChild(lista);
      }
      return card;
    }
    function dropsEscolhidosDiretor() {
      var regs = regioesDaOrigemDiretor().slice(), escolhidos = [], indiceDrop = 0;
      if (regiaoArmadaUI && regiaoArmadaUI.camadaId) {
        regs = regs.filter(function (r) {
          return String(r.cam && r.cam.id || "") === String(regiaoArmadaUI.camadaId);
        });
      } else if (d.multi === "musica" && selCam) {
        regs = regs.filter(function (r) {
          return String(r.cam && r.cam.id || "") === String(selCam.value || "");
        });
      }
      regs.forEach(function (r, indiceRegiao) {
        dropsAncoraveisDaMusica(r.cam && r.cam.musica,
          !!(d.criativo && d.criativo.ligado)).forEach(function (drop) {
          var tempo = tempoDoDrop(drop);
          escolhidos.push({ indice: indiceDrop, tempo: tempo,
            rotulo: "Drop " + (indiceDrop + 1) + " · " + fmtMinSeg(tempo) +
              (regs.length > 1 ? " · " + rotuloCamada(r, indiceRegiao) : "") });
          indiceDrop++;
        });
      });
      return escolhidos;
    }
    function controleAncorasDiretor() {
      if (d.fonte !== "memoria" || d.cutOrigin === "markers") { return null; }
      var drops = dropsEscolhidosDiretor();
      if (!drops.length) { return null; }
      var card = h("div", "fx-card fx-dir-ancoras");
      card.appendChild(h("div", "fx-fld-lbl", "Takes exatos nos drops"));
      var atuais = mont.mem.diretorAncoras instanceof Array ? mont.mem.diretorAncoras : [];
      card.appendChild(h("div", "fx-note", atuais.length ?
        (atuais.length + " drop(s) já têm take escolhido. Você pode revisar ou substituir.") :
        "Opcional: abra as miniaturas e fixe um take específico em cada virada."));
      card.appendChild(ui.botao("Escolher takes dos drops", {
        familia: "tea", classe: "sec", icone: "takes", onClick: function () {
          if (!iniciarFluxoAncorasDiretor(drops, atuais)) {
            ui.toast("Esta música não tem drops disponíveis para escolher.", "info");
          }
        }
      }));
      return card;
    }

    // ---- ação única: a IA sempre cria uma irmã; o atalho manual continua separado ----
    var prog = fxProgresso("ia");
    var runner = novoRunner();
    var btnMontar = ui.botao("Criar ideia irmã", {
      familia: "ia", cta: true, icone: "minidiretor",
      onClick: function () { if (btnMontar.disabled) { return; } rodarDiretor(d, selCam, runner, prog, true); }
    });
    runner.registrar(btnMontar);
    var btnSeq = ui.botao("Juntar takes em sequência — sem usar a batida", {
      familia: "vio", classe: "sec", icone: "montar",
      onClick: function () { montarAssistindo(btnSeq, runner, prog); }
    });
    runner.registrar(btnSeq);
    box.appendChild(btnMontar); box.appendChild(btnSeq);
    anexarRunner(box, runner, false); box.appendChild(prog.el);

    // ---- construtores das abas ----
    function abaCortar() {
      var wrap = h("div");
      var espinha = d.falaPapel === "espinha";
      var matriz = dadosMatrizDiretor();
      var fontesDiretor = controleFontesDiretor();
      if (fontesDiretor) { wrap.appendChild(fontesDiretor); }
      var ancorasDiretor = controleAncorasDiretor();
      if (ancorasDiretor) { wrap.appendChild(ancorasDiretor); }
      if (!d.criativo.ligado) {
        if (espinha) { wrap.appendChild(h("div", "fx-note", "🎙️ A fala conduz — o corte abaixo só ilustra.")); }
        var selNarr = fxSelect([
          { v: "arco", t: "Arco — abre no lugar, sobe pro clímax, fecha calmo" },
          { v: "capitulos", t: "Capítulos — blocos por assunto (tour do evento)" },
          { v: "cronologia", t: "Cronologia — ordem em que foi gravado" },
          { v: "livre", t: "Livre — a IA decide a ordem e os textos" }
        ], d.narrativa);
        selNarr.addEventListener("change", function () {
          d.narrativa = selNarr.value; persistirRascunhoDiretor(d, true);
          atualizarSimulacaoEntrada();
        });
        wrap.appendChild(campoMontar("Narrativa — como o vídeo é contado", selNarr,
          "A ordem e a lógica do vídeo. Livre = a IA ordena; as outras são regras fixas."));
        if (matriz.controles.cpm) {
          var selCpm = fxSelect([
            { v: "25", t: "25 · bem calmo" }, { v: "35", t: "35 · respira" },
            { v: "41", t: "41 · padrão (medido do editor)" },
            { v: "55", t: "55 · acelerado" }, { v: "70", t: "70 · frenético" }
          ], d.cpm || "41");
          selCpm.addEventListener("change", function () {
            d.cpm = selCpm.value; persistirRascunhoDiretor(d, true);
            atualizarSimulacaoEntrada(); renderOrigemDiretor();
          });
          wrap.appendChild(campoMontar("Cortes por minuto — menos = cada cena dura mais", selCpm,
            "Densidade dos cortes. 41 é o padrão medido de você."));
        }
        var selCorte = fxSelect([
          { v: "", t: "Automático — pico do movimento quando der (padrão)" },
          { v: "inicio", t: "Início — a ação aparece desde o começo" },
          { v: "meio", t: "Meio — centrado no take" },
          { v: "fim", t: "Fim — o corte fecha onde a ação termina" }
        ], d.corte || "");
        selCorte.addEventListener("change", function () {
          d.corte = selCorte.value; persistirRascunhoDiretor(d, true);
          atualizarSimulacaoEntrada();
        });
        wrap.appendChild(campoMontar("Onde cortar dentro de cada take", selCorte,
          "Posição da janela dentro de cada take decupado."));
        var selEst = fxSelect([{ v: "calmo", t: "Calmo" }, { v: "padrao", t: "Padrão" }, { v: "intenso", t: "Intenso" }], d.estilo);
        selEst.addEventListener("change", function () {
          d.estilo = selEst.value; persistirRascunhoDiretor(d, true);
          atualizarSimulacaoEntrada();
        });
        wrap.appendChild(campoMontar(matriz.controles.ritmoDensidade ? "Ritmo" : "Energia dos takes",
          selEst, matriz.controles.ritmoDensidade ?
            "Um empurrão geral de energia, por cima da narrativa e do cpm." :
            "Os markers já definiram o ritmo; aqui você escolhe a energia das imagens que preenchem os espaços."));
      } else {
        wrap.appendChild(h("div", "fx-note", espinha ?
          "Sua assinatura escolhe o B-roll que ilustra a fala — você só dá a dose." :
          "O motor já sabe o seu jeito — você só dá a dose."));
        if (matriz.controles.ousadia) {
          var dialOusadia = ui.sliderVivo("Ousadia", 0, 1, d.criativo.ousadia, rotuloOusadia);
          var dialInput = dialOusadia.el.querySelector("input");
          if (dialInput) {
            dialInput.step = "0.05";
            // sliderVivo escreve o valor antes do step; no Chromium, o step default 1
            // arredonda 0.5 para 1. Restaura depois de declarar o passo decimal.
            dialInput.value = String(d.criativo.ousadia);
            dialInput.setAttribute("aria-label", "Ousadia criativa");
            dialInput.addEventListener("change", persistirCriativo);
          }
          dialOusadia.aoMudar(function (v) { d.criativo.ousadia = normalizarOusadia(v); });
          if (dialInput) { try { dialInput.dispatchEvent(new Event("input")); } catch (eDial) {} }
          var campoOus = campoMontar("Ousadia", dialOusadia.el,
            "Segura fica mais perto da grade; mais ousada usa mais contraste e síncope.");
          wrap.appendChild(campoOus);
        } else {
          var energiaAssinatura = fxSelect([{ v: "calmo", t: "Calma" },
            { v: "padrao", t: "Equilibrada" }, { v: "intenso", t: "Intensa" }], d.estilo);
          energiaAssinatura.addEventListener("change", function () {
            d.estilo = energiaAssinatura.value; persistirRascunhoDiretor(d, true);
            atualizarSimulacaoEntrada();
          });
          wrap.appendChild(campoMontar("Energia dos takes", energiaAssinatura,
            "Os markers já definiram onde cortar; esta escolha só orienta quais imagens preenchem os espaços."));
        }
        var toggleCrono = ui.toggle("Seguir a ordem do evento (cronológico)", d.criativo.cronologico === true);
        var cronoField = campoMontar(null, toggleCrono,
          "Não anula sua receita: restringe somente a ordem dos takes. Estilo, fala, escolha de imagens e acabamento continuam valendo. Sem hora de gravação, uso a ordem dos arquivos e aviso.");
        cronoField.style.display = d.modo === "institucional" ? "none" : "";
        toggleCrono.querySelector("input").addEventListener("change", function () {
          d.criativo.cronologico = toggleCrono.valor();
          d.criativo.ordem = d.criativo.cronologico ? "cronologica" : "ia";
          persistirCriativo();
        });
        wrap.appendChild(cronoField);
      }
      return wrap;
    }

    function abaFala() {
      var wrap = h("div");
      var existente = d.falaExistente && d.falaExistente.mode === "existingTimeline" ?
        d.falaExistente : null;
      var origem = h("div", "fx-card");
      origem.appendChild(h("div", "fx-fld-lbl", "Fala que já está na timeline"));
      var statusExistente = h("div", "fx-note", existente ?
        ((existente.cuts || []).length + " corte(s) adotado(s) · " +
          (existente.status === "ready" ?
            ((existente.seams || []).length + " emenda(s) pronta(s) para cobrir") :
            "falta transcrever/adotar")) :
        "Selecione os cortes de áudio da fala; o vídeo correspondente fica como está.");
      origem.appendChild(statusExistente);
      var acoesExistente = h("div", "fx-actions");
      var btnUsarFala = ui.botao("Usar fala selecionada", {
        familia: "tea", classe: "sec", onClick: function () {
          btnUsarFala.disabled = true;
          ponte.evalJsx("editarCapturarFalaSelecionada", []).then(function (raw) {
            var camada = JSON.parse(ponte.parseOk(raw));
            if (!camada || camada.mode !== "existingTimeline" || !(camada.cuts || []).length) {
              throw new Error("a seleção não voltou como fala da timeline");
            }
            d.falaExistente = camada;
            aplicarFalaPapel(d, "espinha");
            persistirFalaPapel(d);
            ui.toast((camada.cuts || []).length +
              " corte(s) de fala adotado(s) da timeline; nada foi movido. Agora transcreva/adote.", "ok");
            reconstruir();
          }).catch(function (erroCaptura) {
            btnUsarFala.disabled = false;
            ui.toast("Não adotei a seleção: " + erroLeigo(erroCaptura), "erro");
          });
        }
      });
      acoesExistente.appendChild(btnUsarFala);
      if (existente && existente.status !== "ready") {
        var btnTranscreverFala = ui.botao("Transcrever/adotar", {
          familia: "ia", cta: true, onClick: function () {
            // Tarefa 19: mesma dependência de Narrativa da decupagem por fala.
            if (VIBE.componentesRemotos && !VIBE.componentesRemotos.exigirNarrativa()) { return; }
            var entrada = "", saida = "", pastaFala = ponte.pastaTrabalho();
            if (!pastaFala) {
              VIBE.recusa.avisar("Configure o projeto no Preparar antes de transcrever.",
                { tipo: "info", destino: "preparar", foco: ".modulo-comecar" });
              return;
            }
            btnTranscreverFala.disabled = true;
            try {
              entrada = ponte.gravarTmp("fala_timeline_" + Date.now() + ".json",
                JSON.stringify(d.falaExistente));
              saida = ponte.gravarTmp("fala_timeline_pronta_" + Date.now() + ".json", "");
              try { if (env.fs && env.fs.existsSync(saida)) { env.fs.unlinkSync(saida); } }
              catch (eSaidaVazia) {}
            } catch (ePrepararFala) {
              btnTranscreverFala.disabled = false;
              ui.toast("Não consegui preparar os cortes para transcrever: " +
                erroLeigo(ePrepararFala), "erro"); return;
            }
            var mockPronta = copiaDiretor(d.falaExistente);
            mockPronta.status = "ready";
            mockPronta.transcript = { text: "fala selecionada transcrita", segments: [] };
            ponte.rodarPython(ponte.BRAIN + "/narrativa/pipeline_narrativa.py",
              [entrada, pastaFala, "--ordem", "cronologica", "--speech-layer-out", saida],
              function () {}, {
                venv: true,
                mock: { passos: ["ouvindo os recortes", "mapeando na timeline", "pronto"],
                  msTotal: 1200, ultimaJson: mockPronta }
              }).then(function (execucao) {
                var pronta = execucao && execucao.ultimaJson;
                if ((!pronta || pronta.mode !== "existingTimeline") && env.fs &&
                    env.fs.existsSync(saida)) {
                  pronta = JSON.parse(env.fs.readFileSync(saida, "utf8"));
                }
                if (!pronta || pronta.mode !== "existingTimeline" || pronta.status !== "ready" ||
                    String(pronta.sequenceId || "") !== String(d.falaExistente.sequenceId || "") ||
                    (pronta.cuts || []).length !== (d.falaExistente.cuts || []).length) {
                  throw new Error("a transcrição não preservou os cortes escolhidos");
                }
                d.falaExistente = pronta;
                aplicarFalaPapel(d, "espinha");
                persistirFalaPapel(d);
                ui.toast((pronta.cuts || []).length +
                  " corte(s) transcrito(s) e adotado(s); fala e áudio manuais continuam iguais.", "ok");
                reconstruir();
              }).catch(function (erroTranscricao) {
                btnTranscreverFala.disabled = false;
                ui.toast("Não adotei a transcrição: " + erroLeigo(erroTranscricao), "erro");
              }).then(function () {
                [entrada, saida].forEach(function (caminho) {
                  try { if (caminho && env.fs && env.fs.existsSync(caminho)) { env.fs.unlinkSync(caminho); } }
                  catch (eLimparFala) {}
                });
              });
          }
        });
        acoesExistente.appendChild(btnTranscreverFala);
        origem.appendChild(h("div", "fx-note",
          "A transcrição é pesada — analisa só os recortes escolhidos, nunca os originais inteiros."));
      }
      origem.appendChild(acoesExistente);
      wrap.appendChild(origem);
      var papelIdx = d.falaPapel === "espinha" ? 2 : (d.falaPapel === "camada" ? 1 : 0);
      var seg = fxSeg([{ t: "Desligada", v: "off" }, { t: "Camada", v: "camada" }, { t: "Espinha", v: "espinha" }],
        papelIdx, function (v) { aplicarFalaPapel(d, v); persistirFalaPapel(d); reconstruir(); }, "tea");
      wrap.appendChild(campoMontar("Papel da fala", seg.el,
        "Desligada = só música. Camada = a fala entra por cima da batida (a música abaixa). Espinha = a fala conduz e o corte ilustra (era o Institucional)."));
      wrap.appendChild(h("div", "fx-note",
        d.falaPapel === "espinha" && existente ?
          "A fala manual é a espinha; o Diretor só planta B-roll acima e não mexe no áudio." :
        (d.falaPapel === "espinha" ? (d.criativo && d.criativo.ligado ?
          "A fala é a espinha; sua assinatura escolhe as imagens que ilustram cada trecho." :
          "A fala é a espinha; o motor por regras ilustra enquanto a música abaixa por baixo.") :
        (d.falaPapel === "camada" ? "A fala entra em faixa própria; a música abaixa nos trechos." :
          "Sem fala — só a música conduz o corte."))));
      // a edição de palavras/roteiro reusa renderFalaDiretor e PERMANECE
      // minimizável (acordeões internos de roteiro/biblioteca), não vira modal.
      function anexarEditorFalaNova() {
        if (d.falaPapel !== "off") { wrap.appendChild(renderFalaDiretor(d)); }
      }
      if (!(existente && d.falaPapel === "espinha")) {
        anexarEditorFalaNova();
      }
      return wrap;
    }

    function abaEfeitos() {
      var wrap = h("div");
      var mestreFx = ui.toggle("Usar efeitos neste rascunho", d.efeitos.ligado);
      var listaFx = h("div", "fx-adv"); listaFx.style.display = d.efeitos.ligado ? "" : "none";
      mestreFx.querySelector("input").addEventListener("change", function () {
        d.efeitos.ligado = mestreFx.valor(); listaFx.style.display = d.efeitos.ligado ? "" : "none"; persistirFx();
      });
      wrap.appendChild(campoMontar("Efeitos", mestreFx,
        "Desligado por padrão; a partitura aparece para revisão antes de aplicar."));
      [
        ["flash", "Clarão no corte"], ["bounce", "Impacto de câmera"],
        ["glitch", "Textura digital"], ["flicker", "Flicker rítmico"]
      ].forEach(function (item) {
        var lab = h("label", "fx-chk"), cb = document.createElement("input");
        cb.type = "checkbox"; cb.checked = d.efeitos.permitidos.indexOf(item[0]) >= 0;
        cb.addEventListener("change", function () {
          var idx = d.efeitos.permitidos.indexOf(item[0]);
          if (cb.checked && idx < 0) { d.efeitos.permitidos.push(item[0]); }
          if (!cb.checked && idx >= 0) { d.efeitos.permitidos.splice(idx, 1); }
          persistirFx();
        });
        lab.appendChild(cb); lab.appendChild(h("span", null, item[1])); listaFx.appendChild(lab);
      });
      var listaAcabamento = h("div", "fx-adv");
      function acabamento(id, texto, ajusteId) {
        var lab = h("label", "fx-chk"), cb = document.createElement("input");
        cb.type = "checkbox"; cb.checked = !!d.efeitos[id];
        cb.addEventListener("change", function () { d.efeitos[id] = !!cb.checked; persistirFx(); });
        lab.appendChild(cb); lab.appendChild(h("span", null, texto));
        var lapis = h("button", "btn sec", "✏ ajustes");
        lapis.type = "button"; lapis.style.marginLeft = "auto";
        lapis.addEventListener("click", function (ev) {
          ev.preventDefault(); ev.stopPropagation(); abrirAjustesAcabamento(ajusteId);
        });
        lab.appendChild(lapis); listaAcabamento.appendChild(lab);
      }
      acabamento("correcao", "Correção de cor automática", "correcao");
      acabamento("grading", "Aplicar Grading", "grading");
      listaAcabamento.appendChild(h("div", "fx-note",
        "A correção analisa somente os cortes montados; o Grading entra por último na sequência."));
      wrap.appendChild(listaFx);
      wrap.appendChild(campoMontar("Acabamento", listaAcabamento,
        "Independente dos efeitos criativos; usa os mesmos ajustes salvos na aba Livre."));
      return wrap;
    }

    function abaGrade() {
      var wrap = h("div");
      var cams = regioesDaOrigemDiretor();
      var ehMarkers = d.cutOrigin === "markers";
      var resumo = cams.length ? (ehMarkers ? dadosMatrizDiretor().quantidade.texto +
          " O Diretor preenche esses espaços sem mover seus markers." :
        (cams.length + " grade(s) na batida" + (cams[0] && cams[0].cam && cams[0].cam.bpm ?
          " · " + cams[0].cam.bpm + " BPM" : "") + " — confira/edite acima ou reabra o assistente.")) :
        (ehMarkers ? "Nenhum marker lido nesta sequência — use Montar ▸ Som para ler os seus cortes." :
          "Nenhuma grade ainda — crie a «Grade na batida» acima antes de montar.");
      wrap.appendChild(h("div", "fx-note", resumo));
      if (!ehMarkers) {
        wrap.appendChild(ui.botao("Abrir assistente da grade", {
          classe: "sec", icone: "colabatida", onClick: function () { abrirAssistenteGrade(null); }
        }));
      }
      var selFonte = fxSelect([{ v: "memoria", t: "Do que já decupei" }, { v: "selecao", t: "Da minha seleção na timeline" }], d.fonte);
      selFonte.addEventListener("change", function () {
        d.fonte = selFonte.value; persistirRascunhoDiretor(d, true);
      });
      wrap.appendChild(campoMontar("De onde tirar os takes", selFonte,
        "Do acervo que você já decupou, ou dos clipes selecionados na timeline."));
      if (!ehMarkers) {
        var selMulti = fxSelect([{ v: "regiao", t: "Todas as regiões da grade" }, { v: "musica", t: "Uma música (escolher abaixo)" }], d.multi);
        var camWrap = campoMontar("Qual grade (região da música)", selCam, null);
        camWrap.style.display = d.multi === "musica" ? "" : "none";
        selMulti.addEventListener("change", function () {
          d.multi = selMulti.value; camWrap.style.display = d.multi === "musica" ? "" : "none";
          persistirRascunhoDiretor(d, true);
          atualizarSimulacaoEntrada();
        });
        selCam.addEventListener("change", atualizarSimulacaoEntrada);
        wrap.appendChild(campoMontar("Grade a usar", selMulti, null));
        wrap.appendChild(camWrap);
      }
      return wrap;
    }

    // ---- selo de combinação (conduz × corta) ----
    function atualizarSelo() {
      var falaExistenteAtiva = d.falaPapel === "espinha" && d.falaExistente &&
        d.falaExistente.mode === "existingTimeline";
      var conduz = falaExistenteAtiva ? "a fala selecionada" :
        (d.falaPapel === "espinha" ? "a Fala (espinha)" : "a Batida");
      var corta = cerebroRotulo(d);
      selo.className = "fx-selo";
      selo.innerHTML = "Conduz <b>" + conduz + "</b> · corta <b>" + corta +
        "</b> <span class='ok'>✓ pronto</span>";
    }

    function reconstruir() {
      abasHost.innerHTML = ""; corpo.innerHTML = "";
      abasHost.appendChild(barraAbasMontar(mont.montarCat, function (cat) { mont.montarCat = cat; reconstruir(); }));
      var cat = mont.montarCat;
      corpo.appendChild(cat === "fala" ? abaFala() : (cat === "efeitos" ? abaEfeitos() : (cat === "grade" ? abaGrade() : abaCortar())));
      atualizarSelo();
    }
    reconstruir();

    if (mont.sequenceId) {
      bar.innerHTML = "🎬 cada ideia nasce numa <b>sequência irmã</b> de «" +
        htmlSeguroMontagem(mont.sequenceName) + "» — a sequência que você abriu fica intacta.";
    } else {
      bar.textContent = "Abra uma sequência no Premiere para criar uma ideia irmã.";
    }

    return box;
  }

  // pré-voo leigo da grade REAL (decisão 2026-07-10): diz em português o que os
  // markers da timeline realmente cobrem — ex. "grade de 99 BPM · 25 compassos ·
  // até 1:03 (fim da música)" — ANTES de montar.
  function fmtMinSeg(s) {
    s = Math.max(0, Math.round(Number(s) || 0));
    var m = Math.floor(s / 60), ss = s % 60;
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  function preVooGrade(cam, g) {
    if (ehCamadaMarkers(cam)) {
      // markers: a conta é literal (N marcadores = N-1 vãos), não em compassos
      return "seus markers · " + g.n + " marcadores · " + Math.max(0, g.n - 1) +
        " vão(s) · até " + fmtMinSeg(g.fim);
    }
    var batidas = g.n * (cam.passo || 1);   // cada marker vale `passo` batidas
    var compassos = Math.max(1, Math.round(batidas / 4));
    var txt = "grade de " + cam.bpm + " BPM · " + compassos + " compasso" + (compassos > 1 ? "s" : "") +
      " · até " + fmtMinSeg(g.fim);
    var fimMus = cam.musica && cam.musica.fim_timeline;
    if (fimMus) {
      if (g.fim <= fimMus + 0.75) { txt += " (fim da música)"; }
      else { txt += " — ⚠ passa " + Math.round(g.fim - fimMus) + "s do fim da música"; }
    }
    return txt;
  }

  // acha a próxima letra de irmã livre (B, depois C, ...) olhando as seqs existentes
  async function proximaIrmaLivre(nomeA) {
    var info = await ponte.listarSeqs();
    if (!info || !(info.seqs instanceof Array)) { throw new Error("a lista de sequências veio inválida"); }
    var nomes = info.seqs.map(function (s) { return s.nome; });
    // ST (26/08): «X [IDEIA A]» é a primeira cópia de trabalho de «X»; só a
    // família «DECUPA.VIDEO ▸ EDIÇÃO» pula a A (a A é a original).
    for (var i = ehNomeEdicaoVibe(String(nomeA || "")) ? 1 : 0; i < 702; i++) {
      var n = i + 1, letra = "";
      while (n > 0) {
        var resto = (n - 1) % 26;
        letra = String.fromCharCode(65 + resto) + letra;
        n = Math.floor((n - 1) / 26);
      }
      if (nomes.indexOf(nomeEdicaoIrma(nomeA, letra)) < 0) { return letra; }
    }
    throw new Error("não encontrei uma letra livre para o novo rascunho");
  }

  // Fase 2 (spec 2026-07-20-eventos-na-aba-takes §6): a montagem (Diretor IA)
  // enxerga o CONJUNTO marcado. Devolve os nomes de acervo a passar como
  // "--acervo <nome>" (repetido) pro diretor.py. Vazio -> NENHUM --acervo -> o
  // ponteiro ativo (dec.movimento) manda, linha de comando byte-a-byte igual à de
  // hoje (à prova de regressão). Só entrega o conjunto; a ORDEM/blocos/particão
  // são da spec irmã (blocos-por-evento) e reordenam esta lista onde as duas se
  // encontram. Espelha a derivação de eventosMarcadosDe (takes.js), que vive em
  // OUTRO módulo IIFE e não é importável aqui.
  function acervosDaMontagem(mem, dec) {
    var resolucao = ponte.eventosSelecionados(mem || {}, ponte.pastaTrabalho());
    var escolhidos = resolucao.selecionados || [], nomes = [];
    if (escolhidos.length === 1 && escolhidos[0].ativo) { return []; }
    for (var i = 0; i < escolhidos.length; i++) {
      var nome = escolhidos[i].nome;
      if (nome === "ativo" && escolhidos[i].man && escolhidos[i].man.acervo_nome) {
        nome = escolhidos[i].man.acervo_nome;
      }
      if (nome && nomes.indexOf(nome) < 0) { nomes.push(nome); }
    }
    var config = normalizarDiretorFontes((mem || {}).diretorFontes, nomes);
    if (config.modo === "blocos") { return config.ordem; }
    return nomes;
  }

  function catalogoMiniaturasDiretor(mem) {
    var resolucao = ponte.eventosSelecionados(mem || {}, ponte.pastaTrabalho());
    var eventos = resolucao.selecionados || [], out = [];
    for (var iEv = 0; iEv < eventos.length; iEv++) {
      var evento = eventos[iEv] || {}, man = evento.man || {};
      var takes = man.takes || [], originais = man.originais || {};
      var dirMan = evento.manifesto && env.dirname ? env.dirname(evento.manifesto) : ponte.pastaTrabalho();
      for (var iTk = 0; iTk < takes.length; iTk++) {
        var take = takes[iTk] || {}, sprite = String(take.sprite || "");
        if (!sprite) { continue; }
        var dirSprite = take._vibeDirOrigem ? String(take._vibeDirOrigem) : dirMan;
        var spriteAbs = /^(?:file:|[a-zA-Z]:|[\\/])/.test(sprite) ? sprite : env.join(dirSprite, sprite);
        out.push({ orig: String(take._orig || take.orig || originais[take.src] || take.src || ""),
          "in": Number(take["in"]) || 0, out: Number(take.out) || 0,
          spriteAbs: spriteAbs,
          nome: String(take.sujeito || take.nome || take.src || "take") });
      }
    }
    return out;
  }

  function nomesDaMontagem(mem) {
    var resolucao = ponte.eventosSelecionados(mem || {}, ponte.pastaTrabalho());
    var escolhidos = resolucao.selecionados || [], nomes = [];
    for (var i = 0; i < escolhidos.length; i++) {
      var nome = escolhidos[i].nome;
      if (nome === "ativo" && escolhidos[i].man && escolhidos[i].man.acervo_nome) {
        nome = escolhidos[i].man.acervo_nome;
      }
      if (nome && nomes.indexOf(nome) < 0) { nomes.push(nome); }
    }
    return nomes;
  }

  function rotuloMontagemEventos(nomes, nomeDado) {
    if (nomeDado) { return String(nomeDado); }
    return (nomes || []).join(" + ");
  }

  function nomeDeMontagemDadoPeloEditor(nome) {
    nome = String(nome || "");
    if (setupAtual().seqEdicaoRotuloEventos === true) { return ""; }
    return ehNomeEdicaoVibe(nome) ? "" : nome;
  }

  function htmlSeguroMontagem(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // (salvarNomeEdicao morreu em 2026-07-21 junto com a renomeação da Edição pro
  // nome do cliente — a sequência agora chama SEMPRE "DECUPA.VIDEO ▸ EDIÇÃO A/B/C".)

  async function rodarDiretor(d, selCam, runner, prog, irma) {
    if (mont.montando) { return; }   // trava SÍNCRONA: dois cliques no mesmo tick viram uma montagem
    // WP5b: o host que o chamador entregou a gerarIdeia (o card hospedado na
    // Livre). Consumido AQUI, no prólogo síncrono: a corrida seguinte que não
    // entregar host volta a ser o modal de sempre, sem herdar host morto.
    var hostConfirmacao = mont.hostConfirmacao || null;
    mont.hostConfirmacao = null;
    // WP5f (F3/F5/F6/F7): pilhas, foto da pool e gestos consentidos chegam
    // pelo mesmo caminho do host — consumidos aqui, nunca herdados pela
    // corrida seguinte.
    var pedidoExtra = mont.pedidoExtra || {};
    mont.pedidoExtra = null;
    irma = true;   // Fatia 4: a IA nunca escreve por cima da sequência de trabalho.
    mont.montando = true;
    var entregouParaFila = false;
    runner.running(true); prog.mostrar(true); prog.set(0, 1, "Preparando montagem...");
    est.acao("Preparando montagem...");
    try {
    var pasta = ponte.pastaTrabalho();
    if (!pasta) { return VIBE.recusa.avisar("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
      { tipo: "info", destino: "preparar", foco: ".modulo-comecar" }); }
    if (String(d.textoPedido || "").trim() &&
        (!d.textoReceita || d.textoPedidoConfirmado !== d.textoPedido)) {
      return ui.toast("Entenda e confirme a receita do pedido antes de montar.", "info");
    }
    var usarCriativo = !!(d.criativo && d.criativo.ligado);
    if (d.efeitos && d.efeitos.ligado && !(d.efeitos.permitidos || []).length) {
      return ui.toast("Marque pelo menos uma família de efeito ou desligue os efeitos.", "info");
    }
    // decisão 2026-07-10: o DISCO é a verdade (cada mexida na grade já salva na
    // hora) — recarrega em vez de regravar a cópia em RAM por cima (a cópia
    // velha ressuscitava grade deletada bem na hora de montar).
    mont.mem = carregarMem();
    var regiao = (ponte.lerMemoria() || {}).regiaoArmada || null;
    if (regiao && (!regiao.camadaId || !isFinite(Number(regiao.inicio)) ||
        !isFinite(Number(regiao.fim)) || !(Number(regiao.fim) > Number(regiao.inicio)))) {
      return ui.toast(erroLeigo(new Error(
        "A região armada está incompleta. Desarme-a e escolha a região de novo.")), "erro");
    }
    var alvo = await garantirEdicaoAtiva();
    if (!alvo || !alvo.ok) { return ui.toast("Não consegui preparar a timeline de edição.", "erro"); }
    // ST (26/08): a ativa pode ser a ORIGEM (decupagem ou qualquer sequência) ou
    // uma sequência de trabalho dela. Música/grade moram na ST-modelo da
    // família; a origem é só a fonte da seleção. A ideia NUNCA aterrissa numa
    // decupagem nem numa cópia com vídeo.
    var planoST = null;
    if (VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.alvoParaIdeia) {
      try { planoST = await VIBE.sequenciaTrabalho.alvoParaIdeia({ id: alvo.id, nome: alvo.nome }); }
      catch (ePlanoST) { return ui.toast("Não consegui resolver a sequência de trabalho: " + erroLeigo(ePlanoST), "erro"); }
    }
    var origemST = planoST ? planoST.origem : { id: String(alvo.id || ""), nome: String(alvo.nome || "") };
    var seqGrade = (planoST && planoST.modelo && planoST.modelo.ehST) ? planoST.modelo : null;
    mont.sequenceId = String((seqGrade && seqGrade.id) || alvo.id || "");
    mont.sequenceName = String((seqGrade && seqGrade.nome) || alvo.nome || "");
    mont.personalizado = alvo.personalizado === true;
    mont.origem = origemST;
    // A origem dos cortes é relida da memória FRESCA para a sequência-alvo: o
    // card Música (produzir-musica.js) e esta estação escrevem no mesmo lugar
    // (projectStore.salvarOrigemCortes); o rascunho em RAM pode estar velho —
    // na gravação de 25/08 a tela dizia «Nos meus markers» e o Diretor rodou
    // na batida.
    var snapshotDiretor = VIBE.diretorSnapshot.resolver({ sequenceId: mont.sequenceId,
      mem: mont.mem, personalizado: mont.personalizado });
    d.cutOrigin = snapshotDiretor.origem;
    var origemMontagem = regiao ? "musica" : d.cutOrigin;
    snapshotDiretor.origem = origemMontagem;
    sincronizarTrilhaDoAlvo(mont.sequenceId);
    // PRÉ-VOO: sem grade o python explodia com jargão ("vibe_projeto sem
    // camadas") — avisa em leigo ANTES de rodar (auditoria 2026-07-08)
    var camadasPre = camadasDoAlvo((mont.mem && mont.mem.camadas) || [],
      alvo.id, alvo.personalizado === true);
    if (!camadasPre.length) {
      return ui.toast(alvo.personalizado ?
        "Esta sequência ainda não tem uma grade. Leia os markers ou a trilha nela antes de montar." :
        "Falta a grade na batida: adicione ela logo acima (da música ou pelo playhead) — é nela que o Diretor corta.", "info");
    }
    camadasPre = camadasPre.filter(function (camOrigem) {
      return origemMontagem === "markers" ? ehCamadaMarkers(camOrigem) : !ehCamadaMarkers(camOrigem);
    });
    if (!camadasPre.length) {
      // markers moram no Som: dá pra levar o editor até lá. A grade da música
      // se cria nesta mesma tela — sem tela para abrir, o aviso fica simples.
      if (origemMontagem === "markers") {
        return VIBE.recusa.avisar(
          "Não achei seus markers nesta sequência. Vá em Produzir ▸ Música e batida e clique em «Ler meus markers».",
          { tipo: "info", destino: "montar-som" });
      }
      return ui.toast("Não achei uma grade da música nesta sequência. Crie a grade acima ou volte para «Preencher meus cortes».", "info");
    }
    // pré-voo do de-onde-tirar: sem decupagem de movimento não há takes
    var poolDiretor = d.fonte === "memoria" ? _ouroMultiEvento() : null;
    if (d.fonte === "memoria" && (!poolDiretor || !poolDiretor.takes.length)) {
      return VIBE.recusa.avisar("Não achei takes decupados — rode a Decupagem (movimento) primeiro; é de lá que o Diretor tira os takes.",
        { tipo: "info", destino: "preparar", foco: ".modulo-decupar" });
    }
    var falaExistente = d.falaPapel === "espinha" && d.falaExistente &&
      d.falaExistente.mode === "existingTimeline" ? d.falaExistente : null;
    var roteiroFala = null, caminhoRoteiroFala = "", caminhoFalaExistente = "";
    if (falaExistente && falaExistente.status !== "ready") {
      return VIBE.recusa.avisar("A fala selecionada ainda precisa do botão «Transcrever/adotar» na aba Fala.",
        { tipo: "info", destino: "montar-fala" });
    }
    if (!falaExistente && d.fala && d.fala.ligado) {
      if (!falasOuroParaPainel().length) {
        return ui.toast("A Fala está ligada, mas não achei fala ouro. Use «Decupar fala agora» nas opções do Diretor.", "info");
      }
      if (!(d.fala.blocos || []).length) {
        return ui.toast("A Fala está ligada, mas o roteiro está vazio. Adicione pelo menos um trecho ouro.", "info");
      }
      try { roteiroFala = VIBE.falaMontarRoteiro(
        d.fala.blocos, d.fala.teto_s, d.fala.favoritos); }
      catch (eRoteiro) { return ui.toast("Confira o teto da fala antes de montar.", "info"); }
      var contaFala = VIBE.falaContador(roteiroFala);
      if (contaFala.estouro) {
        return ui.toast("A fala usa " + contaFala.usado_s.toFixed(1).replace(".", ",") +
          "s, acima do teto de " + contaFala.teto_s.toFixed(1).replace(".", ",") +
          "s. Remova ou encurte um trecho.", "info");
      }
    }
    // A sequência real é a fonte de verdade da cadência. O setup do projeto
    // pode ter ficado em 29,97 enquanto a edição foi criada em 23,976; nesse
    // caso reutilizar o fps salvo desloca todo corte a partir do segundo.
    var dumpEdicaoAlvo = null, fpsTimelineReal = 0;
    try {
      dumpEdicaoAlvo = ponte.jsonDe(await ponte.evalJsx("editarDumpTimeline", [String(alvo.id || "")]));
      fpsTimelineReal = Number((dumpEdicaoAlvo.seq || {}).fps);
      if (!(fpsTimelineReal > 0) || fpsTimelineReal > 240) { fpsTimelineReal = 0; }
    } catch (eFpsTimeline) {
      dumpEdicaoAlvo = null;
      fpsTimelineReal = 0;
    }
    if (falaExistente && String(alvo.id) !== String(falaExistente.sequenceId)) {
      return ui.toast("Esta fala veio de outra timeline. Abra a timeline original e use «Usar fala selecionada» de novo.", "info");
    }
    var nomesMontagem = nomesDaMontagem(mont.mem);
    var rotuloMontagem = rotuloMontagemEventos(
      nomesMontagem, nomeDeMontagemDadoPeloEditor(alvo.nome));
    // decisão 2026-07-10: markers REAIS da sequência = fonte da verdade. Antes de
    // montar, re-lê a grade que EXISTE na timeline e injeta em cada camada como
    // grade_efetiva (o diretor.py clampa por ela). Grade sem marker = não monta.
    var camsAtivas = camadasPre;
    if (regiao) {
      camsAtivas = camadasPre.filter(function (cRegiao) {
        return String(cRegiao.id) === String(regiao.camadaId);
      });
      if (!camsAtivas.length) {
        return ui.toast("A grade da região armada não existe mais. Desarme a região e escolha outra.", "info");
      }
    } else if (origemMontagem === "musica" && d.multi === "musica") {
      var idSel = selCam ? selCam.value : "";
      camsAtivas = camadasPre.filter(function (c) { return String(c.id) === String(idSel); });
      if (!camsAtivas.length) {
        return ui.toast("A grade escolhida não existe mais — escolha outra na lista (ou gere uma nova).", "info");
      }
    }
    var alvoDucking = camsAtivas.length ? String(camsAtivas[0].clipeMusicaNodeId || "") : "";
    if (roteiroFala && !alvoDucking) {
      return ui.toast("A Fala está pronta, mas não identifiquei qual clipe é a música para abaixar. Reabra a Grade na batida e confirme a trilha.", "info");
    }
    // A trilha lida é a que o Diretor vai ouvir. Se o editor recortou a trilha
    // DEPOIS da leitura, ele precisa saber disso ANTES de montar — mas o painel
    // nunca re-lê sozinho (regra: reler é sempre um clique dele).
    var avisoTrilha = "";
    var trilhaMem = trilhaDaMemoria();
    if (trilhaMem) {
      if (!trilhaValeParaAlvo(trilhaMem, alvo.id)) {
        return VIBE.recusa.avisar("A trilha lida pertence a outra sequência. Clique em «Ler a trilha desta timeline» antes de usar o Diretor aqui.",
          { tipo: "info", rotulo: "Ler a trilha desta timeline",
            aoAgir: function () { lerTrilhaDaTimeline(null); } });
      }
      var trilhaAgora = null;
      try {
        trilhaAgora = ponte.jsonDe(await ponte.evalJsx("editarLerTrilhaTimeline",
          [String(alvo.id || "")]));
      } catch (eTr) { trilhaAgora = null; }
      if (trilhaAgora && trilhaMem.marcaHost &&
                 marcaDaTrilhaHost(trilhaAgora) !== marcaHostNormalizada(trilhaMem.marcaHost)) {
        avisoTrilha = "<br><span class='mut'>⚠ os clipes de áudio desta timeline mudaram depois da última leitura — " +
          "o Diretor vai usar a leitura antiga. Em «Música e batida», clique «Ler meus markers» ou «Ler a trilha» para atualizar.</span>";
      }
    }
    var preVooLinhas = [];
    for (var gi = 0; gi < camsAtivas.length; gi++) {
      var camG = camsAtivas[gi];
      var g = null;
      // markers do editor: a grade É a lista de tempos guardada na camada — não
      // existe grid_<id> na régua pra medir, e o fim do último vão é o último
      // marker (nada de esticar mais um "compasso").
      if (ehCamadaMarkers(camG)) {
        var ctsG = cortesDaCamada(camG);
        definirRealizacao(camG, "realized", String(alvo.id || ""));
        camG.grade_efetiva = { n: ctsG.length, inicio: ctsG[0], fim: ctsG[ctsG.length - 1] };
        preVooLinhas.push(preVooGrade(camG, camG.grade_efetiva));
        continue;
      }
      try { g = ponte.jsonDe(await ponte.evalJsx("editarLerGrid",
        [markerNome(camG), String(alvo.id || "")])); }
      catch (eG) { g = null; }
      if (!g) {
        return ui.toast("Não consegui conferir a grade na timeline. Tente de novo; nada foi montado.", "erro");
      }
      if (!g.n) {
        definirRealizacao(camG, "needs_replant", String(alvo.id || ""));
        try { ponte.salvarMemoria({ camadas: mont.mem.camadas }); } catch (eSalvarFora) {}
        if (VIBE.nav && VIBE.nav.atualizarStepper) { VIBE.nav.atualizarStepper(); }
        renderCamadas(document.getElementById("fx-camlist"));
        // o mesmo botão da lista de camadas (data-btn="replantar"): recoloca a
        // grade nesta timeline e repinta a lista. Sem isso o editor teria de
        // fechar o aviso, achar a camada e clicar lá.
        return VIBE.recusa.avisar("As guias da batida não estão na régua desta timeline. Escolha «Automático, na batida» em «Onde os cortes vão cair?» (ou recoloque a grade) antes de montar.",
          { tipo: "info", rotulo: "Recolocar a grade nesta timeline",
            aoAgir: function () {
              // handleCamBtn é async: sem este catch, um replantio que falha
              // some calado (na lista, quem segura a rejeição é o bindCamlist).
              var replantio = handleCamBtn("replantar", camG);
              if (replantio && replantio["catch"]) {
                replantio["catch"](function (eRep) { ui.toast(erroLeigo(eRep), "erro"); });
              }
            } });
      }
      if (!ehCamadaMarkers(camG) && g.n < 3) {
        // gravação de 25/08: «Apagar todos os markers» levou junto a grade da
        // música; sobraram 2 pontos (até 0:01) e o Diretor ofereceu montar uma
        // ideia de 0 cortes. Grade com menos de 2 vãos não é grade.
        definirRealizacao(camG, "needs_replant", String(alvo.id || ""));
        try { ponte.salvarMemoria({ camadas: mont.mem.camadas }); } catch (eSalvarCurta) {}
        return VIBE.recusa.avisar("A grade da música nesta timeline ficou com só " + g.n +
          " ponto(s) até " + fmtT(g.fim) + " — parece que os markers dela foram apagados. " +
          "Recoloque a grade antes de gerar a ideia.",
          { tipo: "info", rotulo: "Recolocar a grade nesta timeline",
            aoAgir: function () {
              var replantioCurto = handleCamBtn("replantar", camG);
              if (replantioCurto && replantioCurto["catch"]) {
                replantioCurto["catch"](function (eRep) { ui.toast(erroLeigo(eRep), "erro"); });
              }
            } });
      }
      // fix(revisao) B5: o editarLerGrid devolve o START do último marker — o fim
      // real da grade é o fim do último COMPASSO (start + 1 passo, derivado dos
      // próprios markers), senão o clamp corta o rascunho ~1 batida antes do fim.
      // Teto: nunca além do fim da música na timeline (não inventa grade a mais).
      var fimEfetivo = g.fim;
      if (g.n > 1 && g.fim > g.inicio) { fimEfetivo = g.fim + (g.fim - g.inicio) / (g.n - 1); }
      if (camG.musica && camG.musica.fim_timeline > 0) {
        fimEfetivo = Math.min(fimEfetivo, camG.musica.fim_timeline);
      }
      definirRealizacao(camG, "realized", String(alvo.id || ""));
      camG.grade_efetiva = { n: g.n, inicio: g.inicio, fim: fimEfetivo };
      preVooLinhas.push(preVooGrade(camG, camG.grade_efetiva));
    }
    try { ponte.salvarMemoria({ camadas: mont.mem.camadas }); }   // persiste a grade_efetiva (memória fresca + patch)
    catch (eSalvar) { return ui.toast("não consegui salvar a grade — confira se o projeto está salvo.", "erro"); }
    // institucional: mostra ANTES o que vai ser falado (transcrição real das ouro)
    var falaHtml = "";
    if (falaExistente) {
      var textoFalaExistente = String((falaExistente.transcript || {}).text || "");
      falaHtml = "<br><br><b>🗣 Fala já montada que vou ilustrar:</b><br>• <i>«" +
        textoFalaExistente.slice(0, 240) + (textoFalaExistente.length > 240 ? "…" : "") +
        "»</i><br><span class='mut'>" + (falaExistente.cuts || []).length +
        " corte(s) · " + (falaExistente.seams || []).length +
        " emenda(s) obrigatória(s) · somente B-roll acima; cortes, posição, ganho e áudio manuais ficam como estão</span>";
    } else if (roteiroFala) {
      falaHtml = "<br><br><b>🗣 Roteiro de fala escolhido:</b>";
      roteiroFala.blocos.forEach(function (bloco) {
        falaHtml += "<br>• <i>«" + String(bloco.texto || "").slice(0, 160) +
          (String(bloco.texto || "").length > 160 ? "…" : "") + "»</i> (" +
          (Number(bloco.out_s) - Number(bloco.in_s)).toFixed(1).replace(".", ",") + "s)";
      });
      falaHtml += "<br><span class='mut'>fala em faixa própria · a música abaixa durante os trechos</span>";
    } else if (d.modo === "institucional") {
      var fInfo = _falaManifest();
      var ouros = fInfo ? (fInfo.manifest.takes || []).filter(function (t) { return t.pilha === "ouro"; }) : [];
      if (ouros.length) {
        falaHtml = "<br><br><b>🗣 Fala(s) que vou usar:</b>";
        ouros.forEach(function (t) {
          falaHtml += "<br>• <i>«" + String(t.texto || "").slice(0, 160) +
            (String(t.texto || "").length > 160 ? "…" : "") + "»</i> (" + Math.round(t.out - t["in"]) + "s)";
        });
        falaHtml += "<br><span class='mut'>a pessoa aparece ~⅓ do tempo (o resto é B-roll por cima) · fala no A2 · trilha no A1 fica · pausas longas cortadas</span>";
      } else {
        falaHtml = "<br><br>⚠ <b>Sem fala ouro decupada</b> — vou montar batida pura (decupe a fala antes se quiser o institucional de verdade).";
      }
    }
    var receitaFinal = usarCriativo && receitaCriativaInfo(d.criativo.receita);
    var narrLabel = receitaFinal ? receitaFinal.nome :
      ({ arco: "arco", capitulos: "capítulos", cronologia: "cronologia", livre: "livre (IA)" }[d.narrativa] || d.narrativa);
    // Toda montagem do Diretor vira uma irmã NOVA antes de qualquer mutação.
    var alvoMont = { id: alvo.id, nome: alvo.nome }, letraIrma = "";
    var baseIrma = planoST ? planoST.base : String(alvo.nome || "");
    if (irma) {
      try { letraIrma = await proximaIrmaLivre(baseIrma); }   // ancora na DECUPA.VIDEO ▸ EDIÇÃO, não no rótulo do cliente
      catch (eIrma) { return ui.toast("Não consegui achar uma letra livre para o novo rascunho: " + erroLeigo(eIrma), "erro"); }
    }
    var nomeNovoMontagem = irma ? nomeEdicaoIrma(baseIrma, letraIrma) : "";   // "DECUPA.VIDEO ▸ EDIÇÃO B/C", nunca o nome do cliente
    // ST (26/08): quando uma sequência de trabalho NOVA vai nascer, o formato é
    // escolhido AGORA, no gesto (popup por cima de tudo) — nunca no meio da
    // montagem. Cancelar = nada é criado e o Diretor não roda.
    var escolhaST = null;
    if (irma && planoST && !planoST.reutilizar && VIBE.sequenciaTrabalho.perguntarFormato) {
      var modeloST = planoST.modelo || origemST, fmtModelo = modeloST.formato || {};
      escolhaST = await VIBE.sequenciaTrabalho.perguntarFormato(
        { id: modeloST.id, nome: modeloST.nome, w: fmtModelo.w, h: fmtModelo.h, fps: fmtModelo.fps },
        { nomeSugerido: nomeNovoMontagem });
      if (!escolhaST) { return ui.toast("Nada foi montado — a sequência de trabalho não foi criada.", "info"); }
      if (escolhaST.nome) { nomeNovoMontagem = escolhaST.nome; }
    }
    var storeDiretor = VIBE.projectStore, contextoPlano = null;
    var targetVersionId = alvo.personalizado && !irma ?
      "sequence_" + String(alvo.id || "") : "version_" + (irma ? letraIrma : "A");
    if (!persistirRascunhoDiretor(d, false)) { return; }
    try {
      if (!storeDiretor || !storeDiretor.criarEditPlan ||
          !storeDiretor.vincularEditPlanAoHost) {
        throw new Error("a memória nova do plano não carregou");
      }
      storeDiretor.criarEditPlan({ targetVersionId: targetVersionId });
      contextoPlano = contextoEditPlanAtivo();
      if (!contextoPlano || !contextoPlano.editPlanId) {
        throw new Error("o plano não recebeu uma identidade");
      }
      storeDiretor.vincularEditPlanAoHost(contextoPlano.editPlanId, {
        targetSequenceId: String(alvo.id || ""),
        targetSequenceName: irma ? nomeNovoMontagem : String(alvo.nome || ""),
        state: irma ? "source_for_copy" : "planned"
      });
      contextoPlano = contextoEditPlanAtivo();
    } catch (ePlano) {
      return ui.toast("Não consegui guardar o plano desta montagem: " + erroLeigo(ePlano), "erro");
    }
    // decisão 2026-07-17: o modal de confirmação passou pra DEPOIS do
    // diretor.py — o Python só escreve os RASCUNHO_*.json (inertes, nada é
    // plantado) e o editor confirma vendo a PRÉVIA REAL dos cortes na onda.
    // (a memória já foi recarregada do disco e persistida com a grade_efetiva
    // lá em cima — regravar mont.mem aqui era o vetor do rascunho fantasma)
    var mp = ponte.caminhoMemoria(), caminhoReceitaTexto = "";
    // O pedido ao Diretor é UM objeto; o argv nasce em diretor-args.js — o
    // MESMO gerador da Fila (antes eram dois, com valores fixos diferentes).
    // Aqui só se produzem as entradas que dependem do host: arquivos
    // temporários da timeline, região armada, acervos marcados, âncoras.
    // A partitura de efeitos sai do SNAPSHOT do Diretor — o mesmo `d.efeitos`
    // que diretorConfigAtual() hidrata do rascunho persistido (:6119) e que
    // alimenta pedido.efeitos e o argv de diretor-args.js. WP1b (0e77d370)
    // levou a montagem do argv pra lá e apagou daqui a declaração de fxCfg,
    // mas deixou os dois usos lá embaixo: como a partitura só é alcançada
    // quando a montagem CHEGA ao fim, o ReferenceError ficou dormindo até o
    // primeiro aceite que montou de verdade (26/08). Nada de DOM da estação.
    var fxCfg = efeitosDoSnapshotDiretor(d);
    var pedido = { memoria: mp, pasta: pasta, modo: d.modo, fonte: d.fonte,
      fps: fpsTimelineReal > 0 ? fpsTimelineReal : 0,
      origem: origemMontagem, multi: d.multi,
      camadaMusicaId: selCam ? selCam.value : "",
      camadas: camsAtivas.map(function (cAtiva) { return String(cAtiva.id); }),
      opcoes: "1", estilo: d.estilo, narrativa: d.narrativa, cpm: d.cpm,
      criativo: { ligado: usarCriativo,
        receitaCaminho: usarCriativo ? caminhoReceitaCriativa(d.criativo.receita) : "",
        ousadia: normalizarOusadia(d.criativo && d.criativo.ousadia),
        cronologico: !!(d.criativo && d.criativo.cronologico) },
      efeitos: { ligado: !!(d.efeitos && d.efeitos.ligado),
        permitidos: (d.efeitos && d.efeitos.permitidos) || [] },
      corte: d.corte || "", acervos: [], blocos: null,
      // WP5f
      ordem: ordemCriativa(d.criativo),
      pilhas: Array.isArray(pedidoExtra.pilhas) ? pedidoExtra.pilhas.slice() : [],
      completarCom: Array.isArray(pedidoExtra.completarCom) ? pedidoExtra.completarCom.slice() : [],
      resumir: pedidoExtra.resumir === true,
      repetir: pedidoExtra.repetir === true };
    if (falaExistente) {
      try {
        caminhoFalaExistente = ponte.gravarTmp("fala_existente_diretor_" + Date.now() + ".json",
          JSON.stringify(falaExistente));
        pedido.falaExistentePath = caminhoFalaExistente;
      } catch (eFalaExistente) {
        return ui.toast("Não consegui preparar as referências da fala selecionada. Adote os cortes de novo.", "erro");
      }
    }
    if (d.textoReceita) {
      try {
        caminhoReceitaTexto = ponte.gravarTmp("receita_diretor_" + Date.now() + ".json",
          JSON.stringify(d.textoReceita));
        pedido.receitaTextoPath = caminhoReceitaTexto;
      } catch (eReceitaTexto) {
        return ui.toast("Não consegui preparar a receita confirmada. Tente entender o pedido de novo.", "erro");
      }
    }
    if (regiao && regiao.camadaId) {
      pedido.regiao = { camadaId: regiao.camadaId, inicio: regiao.inicio, fim: regiao.fim };
      try {
        if (!dumpEdicaoAlvo) {
          dumpEdicaoAlvo = ponte.jsonDe(await ponte.evalJsx("editarDumpTimeline",
            [String(alvo.id || "")]));
        }
        var usadosRegiao = [], itensDump = ((dumpEdicaoAlvo && dumpEdicaoAlvo.video) || [])
          .concat((dumpEdicaoAlvo && dumpEdicaoAlvo.audio) || []);
        for (var iUsado = 0; iUsado < itensDump.length; iUsado++) {
          var cUsado = itensDump[iUsado];
          var iniUsado = Number(cUsado.start), fimUsado = Number(cUsado.end);
          var inFonteUsado = Number(cUsado.inPoint);
          if (cUsado.desabilitado || !cUsado.path || !isFinite(iniUsado) ||
              !isFinite(fimUsado) || !(fimUsado > iniUsado) || !isFinite(inFonteUsado)) { continue; }
          if (fimUsado <= Number(regiao.inicio) + 0.000001 ||
              iniUsado >= Number(regiao.fim) - 0.000001) {
            usadosRegiao.push({ orig: String(cUsado.path).replace(/\\/g, "/"),
              "in": inFonteUsado, out: inFonteUsado + (fimUsado - iniUsado) });
          }
        }
        var caminhoUsadosRegiao = ponte.gravarTmp("usados_regiao.json",
          JSON.stringify(usadosRegiao));
        pedido.regiao.excluirUsadosPath = String(caminhoUsadosRegiao).replace(/\\/g, "/");
      } catch (eUsadosRegiao) {
        return ui.toast(erroLeigo(new Error(
          "Não consegui conferir os takes usados fora da região; nada foi montado. " +
          erroLeigo(eUsadosRegiao))), "erro");
      }
    }
    if (d.fonte === "selecao") {
      // ST (26/08): a seleção é REFERÊNCIA, lida na ORIGEM (onde o editor
      // selecionou) — nunca na cópia de trabalho. Sem seleção viva na origem,
      // vale a foto congelada quando a ST nasceu (selecaoRef).
      try {
        var dumpStr = ponte.parseOk(await ponte.evalJsx("editarDumpTimeline",
          [String((origemST && origemST.id) || alvo.id || "")]));
        var dumpSel = null, nSel = 0, iSel;
        try { dumpSel = JSON.parse(dumpStr || "{}"); } catch (eDumpSel) { dumpSel = null; }
        var vidsSel = (dumpSel && dumpSel.video instanceof Array) ? dumpSel.video : [];
        for (iSel = 0; iSel < vidsSel.length; iSel++) { if (vidsSel[iSel] && vidsSel[iSel].selecionado === true) { nSel++; } }
        var refST = (!nSel && VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.registro) ?
          VIBE.sequenciaTrabalho.registro(alvo.id) : null;
        if (!nSel && refST && refST.selecaoRef && refST.selecaoRef.caminho) {
          pedido.timelinePath = String(refST.selecaoRef.caminho);
        } else {
          pedido.timelinePath = ponte.gravarTmp("timeline.json", dumpStr);
        }
      } catch (e) { return ui.toast("Não consegui ler a timeline. Selecione os clipes.", "info"); }
    }
    // WP5f (F3): a pool do usuário / o Aleatório viajam como FOTO (lista fechada)
    if (Array.isArray(pedidoExtra.refs) && pedidoExtra.refs.length) {
      try {
        pedido.refsPath = ponte.gravarTmp("refs_diretor_" + Date.now() + ".json",
          JSON.stringify(pedidoExtra.refs));
      } catch (eRefs) {
        return ui.toast("Não consegui guardar a lista de takes da pool. Tente de novo.", "erro");
      }
    }
    // Fase 2: entrega os eventos MARCADOS pra montagem — um "--acervo" por nome.
    // Vazio (nada marcado, ou só o ativo) -> nenhuma flag. mont.mem foi
    // recarregada do disco no começo desta função.
    var acervosMont = acervosDaMontagem(mont.mem, (mont.mem && mont.mem.decupagens) || {});
    pedido.acervos = acervosMont.slice();
    var fontesDiretorCli = normalizarDiretorFontes(mont.mem.diretorFontes, acervosMont);
    if (fontesDiretorCli.ausentes && fontesDiretorCli.ausentes.length) {
      ui.toast("Não incluí os acervos que saíram da seleção: " +
        fontesDiretorCli.ausentes.join(", ") + ".", "info");
    }
    if (fontesDiretorCli.modo === "blocos" && acervosMont.length > 1) {
      pedido.blocos = acervosMont;
    }
    var ancorasDiretorCli = mont.mem.diretorAncoras instanceof Array ?
      mont.mem.diretorAncoras : [];
    if (d.fonte === "memoria" && ancorasDiretorCli.length) {
      var caminhoAncorasDiretor;
      try {
        caminhoAncorasDiretor = ponte.gravarTmp("diretor_ancoras_" + Date.now() + ".json",
          JSON.stringify(ancorasDiretorCli));
        pedido.ancoraPath = caminhoAncorasDiretor;
      } catch (eAncorasDiretor) {
        return ui.toast("Não consegui preparar os takes escolhidos para os drops. Revise as escolhas e tente de novo.", "erro");
      }
    }
    var args = VIBE.diretorSnapshot.args(snapshotDiretor, pedido);
    if (roteiroFala) {
      try {
        caminhoRoteiroFala = ponte.gravarTmp("roteiro_fala_" + Date.now() + ".json",
          JSON.stringify(roteiroFala));
        // O helper mantém o caminho sem fala idêntico e acrescenta "--roteiro-fala" só neste gate.
        args = VIBE.falaArgumentosMontagem(args, true, caminhoRoteiroFala);
      } catch (eGravarFala) {
        return ui.toast("Não consegui preparar o roteiro de fala. Confira se o projeto está salvo e tente de novo.", "erro");
      }
    }
    var projetoTrabalho = await capturarIdentidadeProjeto();
    var forense = null;   // caixa-preta 1.5A — falha aqui nunca derruba o Diretor
    var iniciarDiretor = async function (idFilaDiretor) {
      _filaProcessoId = idFilaDiretor;
      prog.mostrar(true); prog.set(0, 1, "planejando os cortes…");
    est.acao("planejando os cortes…");
    try {
      if (runner.foiCancelado()) { throw CANCELADO; }
      var mockOpcao = usarCriativo
        ? { motor: "diretor_criativo", fallback: false, ritmo_planejado: 1, ritmo_aplicado: 0,
            normalizacoes_planejadas: 0, normalizacoes_aplicadas: 0 }
        : {};
      var mock = { passos: ["lendo takes", "planejando", "montando", "pronto"], msTotal: 3200,
        xmls: [pasta + "/RASCUNHO_A.xml"], resumo: { modo: d.modo, opcoes: [mockOpcao] } };
      try {
        forense = VIBE.diretorForense && VIBE.diretorForense.sessaoDiretor ?
          VIBE.diretorForense.sessaoDiretor({ pasta: pasta, alvo: alvo, d: d,
            mem: mont.mem, sequenceId: mont.sequenceId, regiao: regiao,
            origem: origemMontagem, camadas: camsAtivas, fps: fpsTimelineReal,
            extra: { ordem: pedido.ordem, pilhas: pedido.pilhas,
              refs: Array.isArray(pedidoExtra.refs) ? pedidoExtra.refs.length : 0,
              completarCom: pedido.completarCom, resumir: pedido.resumir,
              repetir: pedido.repetir } }) : null;
      } catch (eForense) { forense = null; }
      var execDiretor = await ponte.rodarPython(ponte.BRAIN + "/editar/diretor.py", args,
        function (k, n, r) { prog.set(k, n, r); }, { mock: mock });
      cancelarSePedido(idFilaDiretor);
      if (forense) { forense.resposta(execDiretor); }
      // WP5f (F7): vãos vazios, sobra e quem ficou de fora — derivado do RESUMO
      mont.ultimoBalanco = balancoDaResposta(execDiretor, {
        seqNome: nomeNovoMontagem || String(alvo.nome || ""), fonte: d.fonte,
        pilhas: pedido.pilhas, ordem: pedido.ordem });
      var resumoAvisosDiretor = (execDiretor &&
        (execDiretor.resumo || execDiretor.ultimaJson)) || {};
      var opcaoAvisosDiretor = (resumoAvisosDiretor.opcoes &&
        resumoAvisosDiretor.opcoes[0]) || {};
      var avisosDiretor = [];
      [execDiretor && execDiretor.avisos, resumoAvisosDiretor.avisos,
       resumoAvisosDiretor.avisos_ancoras, opcaoAvisosDiretor.avisos_ancoras,
       resumoAvisosDiretor.avisos_blocos, opcaoAvisosDiretor.avisos_blocos]
        .forEach(function (listaAvisos) {
          if (!(listaAvisos instanceof Array)) { return; }
          listaAvisos.forEach(function (aviso) {
            aviso = String(aviso || "");
            if (aviso && avisosDiretor.indexOf(aviso) < 0) { avisosDiretor.push(aviso); }
          });
        });
      if (avisosDiretor.length) {
        ui.toast("O Diretor continuou com estes avisos: " + avisosDiretor.join(" · "), "info");
      }
      var cj = pasta + "/RASCUNHO_A_clips.json";
      if (regiao && ponte.disponivel()) {
        try {
          var dadosClips = JSON.parse(env.fs.readFileSync(cj, "utf8"));
          dadosClips.regiao = { inicio: inicioContencaoDaRegiao(regiao, mont.mem.camadas),
                                 fim: Number(regiao.fim) };
          env.fs.writeFileSync(cj, JSON.stringify(dadosClips, null, 1), "utf8");
        } catch (eCarimbarRegiao) {
          throw new Error("O plano ficou pronto, mas não consegui proteger a janela da região; nada foi montado. " +
            erroLeigo(eCarimbarRegiao));
        }
      }
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        guardarResultadoPendente(projetoTrabalho, { acao: "diretor", dados: {
          // ST: a cópia pendente nasce do MODELO (ST mais recente ou origem), sem vídeo
          seqId: (planoST && planoST.modelo && planoST.modelo.id) || alvo.id, seqNome: alvo.nome,
          clipsPath: cj, duplicar: !!irma,
          nomeNovo: nomeNovoMontagem, origemST: origemST,
          duckingPath: roteiroFala ? cj : "", duckingAlvoNodeId: alvoDucking
        } });
        if (fila && idFilaDiretor) { fila.falhar(idFilaDiretor, "O resultado ficou pronto para outro projeto."); }
        return;
      }
      // aviso honesto: cada corte com speed ramp reimporta um FCPXML e o Premiere
      // abre a janela nativa «Relatórios de tradução», que TRAVA o painel até o
      // OK. Conta os eventos de ritmo pra avisar ANTES quantos OKs vêm (2026-07-19).
      var ritmoPrevisto = 0;
      try {
        var _planoRitmo = JSON.parse(env.fs.readFileSync(pasta + "/RASCUNHO_A_ritmo.json", "utf8"));
        ritmoPrevisto = ((_planoRitmo && _planoRitmo.eventos) || []).length;
      } catch (eRitmoPrev) { ritmoPrevisto = 0; }
      var avisoTraducao = ritmoPrevisto > 0
        ? "<br><br><span class='mut'>⚠ Durante o ritmo, o Premiere vai abrir a janela «Relatórios de tradução» cerca de " +
          ritmoPrevisto + " vez(es) — é normal (é o FCPXML do speed ramp). Clique OK a cada uma; o painel destrava sozinho.</span>"
        : "";
      // Plano sem cortes nunca vira botão «montar» (gravação de 25/08: prévia
      // "0 cortes" com montar habilitado). Lê o que o diretor.py escreveu.
      var nClipsPlano = -1;
      try {
        var planoLido = JSON.parse(env.fs.readFileSync(cj, "utf8"));
        nClipsPlano = planoLido && planoLido.clips instanceof Array ? planoLido.clips.length : -1;
      } catch (eLerPlano) { nClipsPlano = -1; }
      if (nClipsPlano === 0) {
        var msgVazio = "O Diretor não conseguiu montar nenhum corte com essa configuração " +
          "(grade, takes e origem dos cortes). Nada foi montado.";
        if (forense) {
          forense.plano({ clipsPath: cj, validacao: { ok: false, vazio: true } });
          forense.decisao({ resultado: "recusado_vazio", mensagem: msgVazio });
        }
        if (fila && idFilaDiretor) { fila.falhar(idFilaDiretor, msgVazio); }
        prog.set(0, 1, "o plano veio vazio — nada foi montado");
        est.acao("plano vazio — nada foi montado");
        ui.toast(msgVazio, "erro");
        return;
      }
      if (origemMontagem === "markers") {
        var nMarkersPlano = 0;
        for (var iMkPlano = 0; iMkPlano < camsAtivas.length; iMkPlano++) {
          if (ehCamadaMarkers(camsAtivas[iMkPlano])) {
            nMarkersPlano += cortesDaCamada(camsAtivas[iMkPlano]).length;
          }
        }
        var validacaoMarkers = null;
        try {
          var clipsMarkers = JSON.parse(env.fs.readFileSync(cj, "utf8"));
          validacaoMarkers = VIBE.previaDiretor.validarPlanoMarkers(clipsMarkers, nMarkersPlano);
        } catch (eValidarMarkers) {
          validacaoMarkers = { ok: false,
            mensagem: "Não consegui conferir os cortes do plano com seus markers. Não ofereci montar. Releia os markers e gere a ideia novamente." };
        }
        if (forense) { forense.plano({ clipsPath: cj, validacao: validacaoMarkers }); }
        if (!validacaoMarkers.ok) {
          if (forense) { forense.decisao({ resultado: "recusado_markers", mensagem: validacaoMarkers.mensagem }); }
          if (fila && idFilaDiretor) { fila.falhar(idFilaDiretor, validacaoMarkers.mensagem); }
          prog.set(0, 1, "o plano não bate com seus markers — nada foi montado");
          est.acao("plano recusado — nada foi montado");
          await new Promise(function (resPlano) {
            ui.modal({ titulo: "O plano não bate com seus markers", familia: "som",
              corpoHtml: htmlSeguroMontagem(validacaoMarkers.mensagem),
              ok: "reler meus markers", cancelar: "fechar",
              aoOk: function () {
                // «reler meus markers» mora na etapa 4 da linha desde o
                // cutover F6 — é lá que a grade da música e da batida vive
                if (!VIBE.nav.irProduzir ||
                    !VIBE.nav.irProduzir("musica", '[data-etapa="musica"]')) {
                  VIBE.nav.irAba("produzir");
                }
                resPlano();
              }, aoCancelar: function () { resPlano(); }
            });
          });
          return;
        }
      }
      if (forense && origemMontagem !== "markers") { forense.plano({ clipsPath: cj }); }
      // prévia REAL dos cortes: lê o que o diretor.py acabou de escrever.
      // Fail-soft: sem prévia o modal abre igual, só sem o desenho.
      var previaCtl = null, hostPrevia = null;
      try {
        previaCtl = VIBE.previaDiretor.montarPrevia({
          camadas: camsAtivas, clipsPath: cj,
          efeitosPath: pasta + "/RASCUNHO_A_efeitos.json",
          miniaturas: catalogoMiniaturasDiretor(mont.mem)
        }, function () {});
        hostPrevia = previaCtl.el;
      } catch (ePrev) { previaCtl = null; hostPrevia = null; }
      prog.set(0, 1, "confira a prévia — nada foi montado ainda");
      // regra sagrada tem exceção consentida aqui: montar sobrescreve a região
      // de vídeo (a trilha de áudio FICA). A irmã nasce duplicando a A.
      var gestoAplicacao = regiao
        ? "Substituo <b>" + fmtMinSeg(regiao.inicio) + "→" + fmtMinSeg(regiao.fim) +
          "</b> da edição; o resto não muda; Ctrl+Z desfaz."
        : (falaExistente
          ? "Planto somente B-roll acima da fala selecionada; cortes, posição, ganho e áudio manuais ficam como estão."
          : "O vídeo da região é refeito; sua trilha sonora fica. <b>Sem repetir take.</b>");
      var segue = await confirmarPreviaDiretor(hostConfirmacao, {
          titulo: "Criar ideia irmã",
          corpoHtml: "Duplico a «" + htmlSeguroMontagem(alvo.nome) + "» numa <b>" +
            htmlSeguroMontagem(nomeNovoMontagem) + "</b> e monto lá" +
            (rotuloMontagem && rotuloMontagem !== alvo.nome ?
              " (evento: " + htmlSeguroMontagem(rotuloMontagem) + ")" : "") +
            (usarCriativo
              ? " com a receita <b>" + narrLabel + "</b>" +
                (origemMontagem === "musica" ? " (ousadia " + rotuloOusadia(d.criativo.ousadia) + ")" : "") + ". "
              : " com a narrativa <b>" + narrLabel + "</b> (" +
                (origemMontagem === "markers" ? "energia dos takes " : "ritmo ") + d.estilo + "). ") +
            gestoAplicacao +
            "<br><br><b>Grade real na timeline:</b><br>• " + preVooLinhas.join("<br>• ") +
            falaHtml + avisoTraducao + avisoTrilha,
          corpoEl: hostPrevia
      });
      if (previaCtl) { try { previaCtl.destruir(); } catch (eDpv) {} }
      cancelarSePedido(idFilaDiretor);
      if (!segue) {
        if (forense) { forense.decisao({ resultado: "cancelado_previa" }); }
        if (fila && idFilaDiretor) { fila.cancelar(idFilaDiretor); }
        est.acao("montagem cancelada na prévia — nada foi plantado");
        ui.toast("nada foi montado — o plano ficou no disco e é inofensivo", "info");
        return;
      }
      est.acao("montando com o Diretor…");
      if (forense) { forense.decisao({ resultado: "aceito" }); }
      cancelarSePedido(idFilaDiretor);
      // A outra versao duplica a A antes de aplicar os cortes nela.
      // A irmã nasce ANTES de ter vínculo com o plano. Se algo falhar (ou o
      // editor cancelar) nessa fresta, ela ficaria no projeto sem UM corte —
      // foi o que o aceite de 26/08 pegou. irmaVazia é a janela de desfazer:
      // ela fecha assim que o vínculo dá certo, porque a partir daí a cópia é
      // o alvo REAL (pode ter plantio ou resultado pendente) e apagar
      // destruiria trabalho do editor. Regra: só se apaga cópia intocada.
      var irmaVazia = null;
      if (irma && planoST && planoST.reutilizar) {
        // ST (26/08): a sequência de trabalho da origem existe e está vazia de
        // vídeo (nasceu no passo da música) — a ideia entra NELA. Não é irmã
        // vazia: ela já existia, e falhar não a apaga.
        prog.set(0, 1, "montando na sequência de trabalho «" + planoST.reutilizar.nome + "»");
        alvoMont = { id: planoST.reutilizar.id, nome: planoST.reutilizar.nome };
        try { await ponte.ativarSeq({ id: alvoMont.id, nome: alvoMont.nome }); } catch (eAtivaST) {}
        cancelarSePedido(idFilaDiretor);
      } else if (irma) {
        prog.set(0, 1, "criando a sequência de trabalho → " + letraIrma);
        var nomeL = nomeNovoMontagem;
        // ST: clone SEM vídeo do modelo (ST mais recente: configs+música+grade) ou da origem
        var modeloDup = (planoST && planoST.modelo && planoST.modelo.id) || alvo.id;
        var dup = await ponte.duplicarSeq(modeloDup, nomeL, escolhaST || null);
        if (!dup || !dup.id) { throw new Error("não consegui criar o novo rascunho"); }
        alvoMont = { id: dup.id, nome: dup.nome || nomeL };
        if (VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.registrarDuplicata) {
          try {
            VIBE.sequenciaTrabalho.registrarDuplicata(dup, { origem: origemST, modeloId: modeloDup,
              formato: escolhaST || null, selecaoRef: null });
          } catch (eRegST) {}
        }
        irmaVazia = alvoMont;
        cancelarSePedido(idFilaDiretor);
      }
      try {
        storeDiretor.vincularEditPlanAoHost(contextoPlano.editPlanId, {
          targetSequenceId: String(alvoMont.id || ""),
          targetSequenceName: String(alvoMont.nome || ""), state: "realized"
        });
        contextoPlano = contextoEditPlanAtivo();
        if (fila && idFilaDiretor && fila.vincularPlano) {
          fila.vincularPlano(idFilaDiretor, {
            editPlanId: contextoPlano.editPlanId,
            projectRevision: contextoPlano.projectRevision,
            targetSequenceId: contextoPlano.targetSequenceId,
            idempotencyKey: contextoPlano.idempotencyKey
          });
        }
      } catch (eVinculoPlano) {
        throw new Error("não consegui vincular a nova versão ao plano; nada foi montado");
      }
      irmaVazia = null;   // vinculada: daqui pra frente a cópia é o alvo real
      if (VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.marcarIdeia) {
        try { VIBE.sequenciaTrabalho.marcarIdeia(alvoMont.id, contextoPlano.editPlanId); } catch (eMarcaST) {}
      }
      // Duas verdades (2026-07-21): NÃO renomeia mais a Edição pro nome do
      // cliente/evento — a sequência fica sempre "DECUPA.VIDEO ▸ EDIÇÃO A/B" e rotuloMontagem
      // vira só rótulo de exibição. Renomear a A pro cliente amarrava seqEdicao ao
      // nome do cliente, e a 2ª versão sobrescrevia tudo (abort "overwrite de B-roll").
      prog.set(0, 1, "montando na «" + alvoMont.nome + "»");
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        guardarResultadoPendente(projetoTrabalho, { acao: "diretor", dados: {
          seqId: alvoMont.id, seqNome: alvoMont.nome, clipsPath: cj, duplicar: false,
          duckingPath: roteiroFala ? cj : "", duckingAlvoNodeId: alvoDucking
        } });
        if (fila && idFilaDiretor) { fila.falhar(idFilaDiretor, "O resultado ficou pronto para outro projeto."); }
        return;
      }
      cancelarSePedido(idFilaDiretor);
      var r = await aplicarClipsResolvendoMidias(alvoMont.id, alvoMont.nome, cj);
      cancelarSePedido(idFilaDiretor);
      if (r && (Number(r.falhas) > 0 || Number(r.videoOnlyFalhas) > 0 ||
                Number(r.ok) < Number(r.total))) {
        throw new Error("montagem parcial: " + (Number(r.falhas) || 0) +
          " corte(s) nao foram plantados; interrompi ritmo e efeitos");
      }
      if (r && r.backupResidual) {
        ui.toast("Montagem concluída, mas o backup «" +
          String(r.backupResidual.nome || r.backupResidual.id || "sem nome") +
          "» não pôde ser removido; preservei-o no projeto.", "info");
      }
      if (r && r.semMedia) { ui.toast(r.semMedia + " take(s) sem mídia no projeto — pulados.", "info"); }
      // material duplicado entre cartões tem arquivos com o MESMO nome: quando a
      // mídia foi achada só pelo nome, pode ser a cópia da outra pasta.
      if (r && r.casadosPorNome) {
        ui.toast(r.casadosPorNome + " mídia(s) foram reconhecidas só pelo nome do arquivo " +
          "(o caminho mudou). Confira se é o material certo.", "info");
      }
      if (r && r.duracaoDivergente) {
        ui.toast(r.duracaoDivergente + " corte(s) exigem validação temporal antes do ritmo.", "info");
      }
      var resDucking = { planejados: 0, aplicados: 0 };
      if (roteiroFala) {
        if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
          throw new Error("O projeto mudou antes de abaixar a música. O outro projeto não foi alterado.");
        }
        try { resDucking = await aplicarDuckingDoRascunho(cj, alvoDucking, alvoMont); }
        catch (eDucking) {
          throw new Error("Os clipes e a fala entraram, mas não consegui abaixar a música: " + erroLeigo(eDucking));
        }
        cancelarSePedido(idFilaDiretor);
      }
      var motorFinal = resumoMotorCriativo(execDiretor, usarCriativo, !!roteiroFala);
      var seqFxAtiva = true;
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        throw new Error("O projeto mudou antes de aplicar o ritmo. O outro projeto não foi alterado.");
      }
      try { await ponte.ativarSeq(alvoMont); } catch (eA) { seqFxAtiva = false; }
      cancelarSePedido(idFilaDiretor);
      var resRitmo = { planejados: 0, aplicados: 0, pulados: 0, limitados: 0,
                       falhas: 0, restaurados: 0 };
      // O aplicador de ritmo reencontra/abre a sequencia por ID e possui fallback
      // proprio. Uma falha na ativacao usada pelos efeitos nao pode deixar os
      // plantios temporais curtos sem restauracao.
      if (motorFinal.novo) {
        resRitmo = await aplicarRitmoDiretor(pasta + "/RASCUNHO_A_ritmo.json", alvoMont,
          function (k, n, rot) { prog.set(k, n, rot); });
        cancelarSePedido(idFilaDiretor);
        if (resRitmo.falhas) {
          ui.toast(resRitmo.falhas + " ritmo(s) falharam; revise os cortes indicados antes de continuar.", "info");
        }
        if (resRitmo.pulados) {
          var primeiroRitmo = (resRitmo.itens || []).filter(function (x) { return x.status === "pulado"; })[0];
          ui.toast(resRitmo.pulados + " ritmo(s) pulados" +
            (primeiroRitmo && primeiroRitmo.motivo ? ": " + primeiroRitmo.motivo : "."), "info");
        }
        if (resRitmo.limitados) {
          ui.toast("O gate limitou " + resRitmo.limitados + " rampa(s) ao que havia de mídia.", "info");
        }
        if (resRitmo.restaurados) {
          ui.toast(resRitmo.restaurados +
            " corte(s) ficaram a 100% porque o ritmo não concluiu; nenhum slot ficou curto.", "info");
        }
        motorFinal.opcao.ritmo_aplicado = resRitmo.aplicados;
        motorFinal.opcao.ritmo_pulado = resRitmo.pulados;
        motorFinal.opcao.ritmo_falhas = resRitmo.falhas;
        motorFinal.opcao.ritmo_limitado = resRitmo.limitados;
        motorFinal.opcao.ritmo_restaurado = resRitmo.restaurados;
      }
      var resFx = { aplicados: 0, falhas: 0 };
      if (fxCfg.ligado && seqFxAtiva) {
        if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
          throw new Error("O projeto mudou antes de aplicar os efeitos. O outro projeto não foi alterado.");
        }
        prog.set(0, 1, "revisando a partitura de efeitos");
        resFx = await aplicarEfeitosDiretor(pasta + "/RASCUNHO_A_efeitos.json");
        cancelarSePedido(idFilaDiretor);
        if (resFx.erro) {
          ui.toast("Os clipes foram montados, mas " + resFx.erro + ".", "info");
        } else if (resFx.falhas) {
          ui.toast(resFx.falhas + " efeito(s) não puderam ser aplicados; os clipes ficaram montados.", "info");
        } else if (!resFx.planejados) {
          ui.toast("Os clipes foram montados; não havia cortes elegíveis para efeitos neste rascunho.", "info");
        }
        var alertaFx = _fxDiretorAlerta(resFx);
        if (alertaFx) { ui.toast(alertaFx, "info"); }
      } else if (fxCfg.ligado) {
        ui.toast("Os clipes foram montados, mas não ativei a timeline certa para aplicar efeitos com segurança.", "info");
      }
      var acabamentoCfg = d.efeitos || {};
      if (acabamentoCfg.correcao || acabamentoCfg.grading) {
        if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
          throw new Error("O projeto mudou antes do acabamento. O outro projeto não foi alterado.");
        }
        await ponte.ativarSeq(alvoMont);
        cancelarSePedido(idFilaDiretor);
        var resAcabamento = await aplicarAcabamentoDiretor(acabamentoCfg, prog, idFilaDiretor);
        cancelarSePedido(idFilaDiretor);
        if (resAcabamento.avisos.length) {
          ui.toast("O rascunho foi montado, mas " + resAcabamento.avisos.join(" · ") + ".", "info");
        }
      }
      var motorTxt = motorFinal.fallback
        ? "motor clássico; o Criativo recuou porque " + motorFinal.motivo
        : motorFinal.texto;
      est.acao("rascunho «" + narrLabel + "» montado na «" + alvoMont.nome + "» · " + motorTxt);
      var sufAudio = falaExistente
        ? " · " + (falaExistente.seams || []).length +
          " emenda(s) coberta(s); fala, cortes, ganho e áudio manuais intactos"
        : (roteiroFala
          ? " · fala escolhida + música abaixada em " + resDucking.aplicados + " ponto(s)"
          : (d.modo === "institucional" ? " · pessoa aparece ~⅓, fala no A2, trilha intocada" : ""));
      var sufFx = resFx.aplicados ? " · " + resFx.aplicados + " efeito(s)" : "";
      var sufMotor = motorFinal.fallback
        ? " · usei o motor clássico porque " + motorFinal.motivo
        : " · " + motorFinal.texto;
      var sufAplicacao = motorFinal.novo ? sufixoAplicacaoCriativa(motorFinal.opcao) : "";
      cancelarSePedido(idFilaDiretor);
      // Tudo que altera a montagem já terminou. O foco final é uma etapa curta e
      // não interrompível no host; retire o cancelamento antes dela para a fila
      // não acabar como "cancelada" depois de a timeline estar pronta.
      VIBE.filaAcoes = null;
      // O ritmo/efeitos reimportam FCPXML e o Premiere às vezes deixa outra
      // sequência ativa. Traga a edição montada para frente antes do sucesso.
      try { await ponte.ativarSeq(alvoMont); } catch (eFocoFim) {}
      var sufRepeticao = (mont.ultimoBalanco && Number(mont.ultimoBalanco.repetidos) > 0) ?
        " · repetindo take onde você topou" : " · sem repetir take";
      ui.toast("Montei « " + narrLabel + " » na «" + alvoMont.nome + "»" + sufRepeticao +
        sufMotor + sufAplicacao + sufFx + sufAudio + sufDesfaz(), "ok");
      if (usarCriativo && d.criativo && d.criativo.cronologico) {
        var avisoCrono = null;
        try {
          var resumoCrono = (execDiretor && (execDiretor.resumo || execDiretor.ultimaJson)) || {};
          var opCrono = (resumoCrono.opcoes && resumoCrono.opcoes[0]) || {};
          if (opCrono.cronologico && opCrono.cronologico.degradado && opCrono.cronologico.aviso) {
            avisoCrono = opCrono.cronologico.aviso;
          }
        } catch (eCrono) {}
        if (avisoCrono) { ui.toast(avisoCrono, "info"); }
      }
      marcarFeito("montar", true);
      if (fila && idFilaDiretor) { fila.concluir(idFilaDiretor); }
    } catch (e) {
      // Cópia intocada não sobrevive à falha: nada foi plantado nela e um
      // «[IDEIA B]» vazio no projeto é lixo que o editor teria de caçar.
      if (irmaVazia && irmaVazia.id) {
        var aDesfazer = irmaVazia;
        irmaVazia = null;
        try { await desfazerIrmaVazia(aDesfazer); } catch (eDesfazerIrma) {}
      }
      if (forense) { forense.decisao({ resultado: e === CANCELADO ? "cancelado" : "falha",
        erro: e === CANCELADO ? null : String((e && e.message) || e) }); }
      if (e === CANCELADO && idFilaDiretor && _cancelarFilaId === idFilaDiretor) {
        _cancelarFilaId = null;
      }
      if (fila && idFilaDiretor) {
        if (e === CANCELADO) { fila.cancelar(idFilaDiretor); }
        else { fila.falhar(idFilaDiretor, erroLeigo(e)); }
      }
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("montar", e, "Tentar de novo", function () { rodarDiretor(d, selCam, runner, prog, irma); });
      }
    }
    finally {
      if (caminhoFalaExistente) {
        try { if (env.fs && env.fs.existsSync(caminhoFalaExistente)) { env.fs.unlinkSync(caminhoFalaExistente); } }
        catch (eLimparFalaDiretor) {}
      }
      _filaProcessoId = null; prog.mostrar(false); runner.running(false); mont.montando = false;
    }
    };
    var trabDiretor = registrarPesado({ id: "fila-diretor-" + Date.now(), tipo: "diretor", origem: "voce",
      rotulo: "montando com o Diretor", progresso: { feito: 0, total: 1 },
      editPlanId: contextoPlano.editPlanId,
      projectRevision: contextoPlano.projectRevision,
      targetSequenceId: contextoPlano.targetSequenceId,
      idempotencyKey: contextoPlano.idempotencyKey }, iniciarDiretor);
    entregouParaFila = (!fila || !fila.registrar || !!trabDiretor);
    } finally {
      // Qualquer portão do pré-voo pode recusar com `return`: nenhum deles deixa
      // o primeiro clique preso. Depois da fila, o finally do job assume a trava.
      if (!entregouParaFila) {
        if (caminhoFalaExistente) {
          try { if (env.fs && env.fs.existsSync(caminhoFalaExistente)) { env.fs.unlinkSync(caminhoFalaExistente); } }
          catch (eLimparFalaSemFila) {}
        }
        mont.montando = false;
        prog.mostrar(false); runner.running(false);
      }
    }
  }

  // ================================================================
  //  ESTAÇÃO 3 — REFINAR (snap · texto · preencher região)
  // ================================================================
  var refi = null;
  VIBE.estacoes.refinar = function (container, estObj) {
    pararVigiaMusica();
    injetarCss();
    atualizarStatusReal();
    var host = h("div", "fx-host"); container.appendChild(host);
    refi = { mem: carregarMem(), editPlan: contextoEditPlanAtivo() };
    renderRefinar(host);
  };

  // item 14: ordem interna de Refinar = preencher buracos → colar na batida
  // (trocar/enquadrar são tiles da LIVRE, já na frente do grupo "Corrigir e
  // refinar" — item 6). Textos/roteiro saíram daqui e foram pra Finalizar.
  function renderRefinar(host) {
    host.innerHTML = "";
    // ---- preencher região ----
    host.appendChild(fxSecHead("tapaburaco", "Preencher a região marcada", "lar"));
    host.appendChild(h("p", "fx-note", "Preenche os buracos com o melhor take não usado, na região marcada."));
    var afProg = fxProgresso("lar");
    var afRunner = novoRunner();
    var afBtn = ui.botao("Preencher a região marcada", {
      familia: "lar", cta: true, icone: "tapaburaco",
      onClick: function () { autofill(afRunner, afProg); }
    });
    afRunner.registrar(afBtn);
    host.appendChild(afBtn);
    var f = h("div", "fx-actions"); f.appendChild(afRunner.cancelEl); host.appendChild(f);
    host.appendChild(afProg.el);

    // ---- snap ----
    host.appendChild(fxSecHead("colabatida", "Colar cortes na batida", "vio"));
    host.appendChild(h("p", "fx-note", "Puxa os clipes selecionados, na região marcada, pra batida mais próxima da grade."));
    var mag = ui.toggle("Magnético (o 1º snapa, os seguintes colam nele)", false);
    host.appendChild(mag);
    var snapRunner = novoRunner();
    var snapBtn = ui.botao("Colar cortes na batida", {
      familia: "vio", cta: true, icone: "colabatida",
      onClick: function () { snapRegiao(mag.valor(), snapRunner); }
    });
    snapRunner.registrar(snapBtn);
    host.appendChild(snapBtn);
    anexarRunner(host, snapRunner, true);
    oferecerResultadoPendente(host);
    if (feitasDerivadas().refinar) { anexarProximaAcao(host, "refinar"); }

    ui.balaoPrimeiraVisita("fluxo.refinar",
      "Montar: preencha buracos da região marcada e cole cortes na batida.", host);
  }

  async function snapRegiao(magnetico, runner) {
    var projetoTrabalho = await capturarIdentidadeProjeto();
    runner.running(true);
    try {
      var regs = regioes(refi.mem).map(function (r) { return { inicio: r.inicio, fim: r.fim, passo_s: r.passo_s }; });
      if (!regs.length) { return VIBE.recusa.avisar("Crie uma grade em Montar antes de colar na batida.",
        { tipo: "info", destino: "montar-som" }); }
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        throw new Error("O projeto mudou antes de colar os cortes.");
      }
      var r = await ponte.evalJsx("editarSnap", [JSON.stringify(regs), magnetico ? "1" : "0"]);
      est.acao("snap: " + ponte.parseOk(r));
      marcarFeito("refinar", true);
      ui.toast("Cortes colados na batida" + sufDesfaz(), "ok");
    } catch (e) {
      ui.toast(erroLeigo(e), "erro");
      mostrarFalhaEstacao("refinar", e, "Tentar de novo", function () { snapRegiao(magnetico, runner); });
    }
    finally { runner.running(false); }
  }

  function renderTexto() {
    var box = h("div", "fx-adv");
    var d = { tarefa: "roteiro" };
    var selTarefa = fxSelect([{ v: "roteiro", t: "Roteiro (marcadores)" }, { v: "tts", t: "Narração (TTS)" }], d.tarefa);
    selTarefa.addEventListener("change", function () { d.tarefa = selTarefa.value; });
    box.appendChild(fxField("O que gerar", selTarefa));

    var prog = fxProgresso("gld");
    var runner = novoRunner();
    var gerar = ui.botao("Gerar textos", { familia: "gld", cta: true, icone: "titulo", onClick: function () { txtGerar(d, runner, prog, aplicar); } });
    var aplicar = ui.botao("Aplicar como marcadores", { classe: "sec", icone: "check", onClick: function () { txtAplicar(d, runner); } });
    if (!textosGeradosDisponiveis()) { aplicar.setAttribute("disabled", "1"); }
    runner.registrar(gerar); runner.registrar(aplicar);
    box.appendChild(gerar); box.appendChild(aplicar);
    var f = h("div", "fx-actions"); f.appendChild(runner.cancelEl); box.appendChild(f);
    box.appendChild(prog.el);
    return box;
  }
  function estadoRamosDecupar() {
    var b = null, semFalas = false, falaNecessaria = false;
    try {
      b = briefing && briefing.ler();
      semFalas = !!(b && b.falasMarcadas && b.falasMarcadas.referencia === "projeto_sem_falas");
      falaNecessaria = !semFalas && !!(b && (b.tipoEvento === "institucional" ||
        (b.falasMarcadas && b.falasMarcadas.referencia === "falas_marcadas")));
    } catch (e) {}
    var plano = prepPlanoRelevante();
    var movimentoEstado = VIBE.largada.estadoEtapa(plano, "movimento");
    var falaEstado = VIBE.largada.estadoEtapa(plano, "fala");
    return {
      movimentoEstado: movimentoEstado,
      falaEstado: falaEstado,
      movimentoPronto: movimentoEstado ? movimentoEstado.estado === "concluído" : !!_falaMovManifest(),
      falaPronta: falaEstado ? falaEstado.estado === "concluído" : !!_falaManifest(),
      falaNecessaria: falaNecessaria,
      semFalas: semFalas
    };
  }
  function marcarDecuparSeCompleto() {
    var r = estadoRamosDecupar();
    // Uma decupagem de qualquer ramo conclui a visita; o cartao decide o proximo ramo.
    if (r.movimentoPronto || r.falaPronta) {
      marcarFeito("decupar", true);
      return true;
    }
    if (est && est.acao) {
      est.acao(r.falaNecessaria && !r.falaPronta ? "fala decupada — movimento ainda pendente" :
        "movimento decupado — revise a fala");
    }
    return false;
  }

  function textosGeradosDisponiveis() {
    var pasta = ponte.pastaTrabalho();
    if (!pasta || !VIBE.env || !VIBE.env.fs) { return false; }
    try {
      var textos = JSON.parse(VIBE.env.fs.readFileSync(pasta + "/textos.json", "utf8")) || [];
      return textos instanceof Array && textos.length > 0;
    } catch (e) { return false; }
  }

  function textoSemFala(tarefa) {
    var final = " presentes na sua edição, e não achei nenhuma. Monte com depoimento " +
      "(ou gere pela decupagem de fala) e tente de novo.";
    if (tarefa === "tts") { return "Nenhuma narração saiu — a narração nasce das falas" + final; }
    return "Nenhum roteiro saiu — o roteiro nasce das falas" + final;
  }

  async function txtGerar(d, runner, prog, aplicar) {
    var pasta = ponte.pastaTrabalho(); if (!pasta) { return VIBE.recusa.avisar("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
      { tipo: "info", destino: "preparar", foco: ".modulo-comecar" }); }
    var projetoTrabalho = await capturarIdentidadeProjeto();
    try { ponte.salvarMemoria(refi.mem); }
    catch (eSalvar) {
      ui.toast("Não consegui salvar as informações do projeto. Nada foi gerado.", "erro");
      mostrarFalhaEstacao("finalizar", eSalvar, "Tentar de novo", function () { txtGerar(d, runner, prog, aplicar); });
      return;
    }
    runner.running(true); prog.mostrar(true); prog.set(0, 1, "");
    try {
      var args = [ponte.caminhoMemoria(), pasta, "--tarefa", d.tarefa];
      // fio do Diretor generativo: o plano da última montagem (plano_X.json)
      // chega no gerador — blocos de roteiro/narração do plano entram sozinhos
      try {
        var maisNovo = null, maisNovoT = 0;
        ["A", "B", "C"].forEach(function (L) {
          var pp = pasta + "/plano_" + L + ".json";
          if (VIBE.env.fs.existsSync(pp)) {
            var mt = VIBE.env.fs.statSync(pp).mtimeMs || 0;
            if (mt > maisNovoT) { maisNovoT = mt; maisNovo = pp; }
          }
        });
        if (maisNovo) { args.push("--plano", maisNovo); }
      } catch (ePl) {}
      var mock = { passos: ["lendo takes", "gerando textos", "pronto"], msTotal: 1600 };
      await ponte.rodarPython(ponte.BRAIN + "/editar/texto.py", args, function (k, n, r) { prog.set(k, n, r); }, { mock: mock });
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        guardarResultadoPendente(projetoTrabalho, { acao: "textos", dados: { pasta: pasta } });
        return;
      }
      // VERDADE no retorno: conferir o que saiu ANTES de comemorar (auditoria
      // 2026-07-08: "Textos gerados" com textos.json vazio)
      var nGerados = 0;
      try {
        nGerados = (JSON.parse(VIBE.env.fs.readFileSync(ponte.pastaTrabalho() + "/textos.json", "utf8")) || []).length;
      } catch (eLer) { nGerados = 0; }
      if (!nGerados) {
        est.zerarAcao();
        ui.toast(textoSemFala(d.tarefa), "info");
        return;
      }
      est.acao(nGerados + " textos gerados");
      if (aplicar) { aplicar.removeAttribute("disabled"); }
      ui.toast(nGerados + " texto(s) prontos. Agora você pode aplicar o roteiro.", "ok");
    } catch (e) {
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("finalizar", e, "Tentar de novo", function () { txtGerar(d, runner, prog, aplicar); });
      }
    }
    finally {
      prog.mostrar(false); runner.running(false);
      if (aplicar && !textosGeradosDisponiveis()) { aplicar.setAttribute("disabled", "1"); }
    }
  }
  async function txtAplicar(d, runner) {
    var pasta = ponte.pastaTrabalho(); if (!pasta) { return VIBE.recusa.avisar("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
      { tipo: "info", destino: "preparar", foco: ".modulo-comecar" }); }
    var projetoTrabalho = await capturarIdentidadeProjeto();
    runner.running(true);
    try {
      if (d.tarefa === "tts") {
        var envTts = VIBE.env, tjTts = ponte.pastaTrabalho() + "/textos.json", textosTts = [];
        try { textosTts = JSON.parse(envTts.fs.readFileSync(tjTts, "utf8")) || []; }
        catch (eTts) { return ui.toast("Gere os textos primeiro.", "info"); }
        var wavsGerados = textosTts.filter(function (x) { return !!(x && x.wav); });
        var pastaTts = ponte.pastaTrabalho() + "/tts";
        if (!wavsGerados.length) {
          return ui.toast("Nenhum WAV foi gerado ainda. Clique em 'Gerar textos' e tente de novo.", "info");
        }
        est.acao(wavsGerados.length + " áudio(s) TTS gerado(s)");
        ui.toast(wavsGerados.length + " áudio(s) estão na pasta " + pastaTts + ". A aplicação automática no Premiere ainda não existe; não apliquei nenhum áudio.", "info");
        return;
      }
      if (!ponte.disponivel()) {
        registrarAcabamentos(1); est.acao("1 acabamento aplicado");
        ui.toast("marcadores criados na timeline · simulado (dev)", "ok"); return;
      }
      var env2 = VIBE.env;
      var tj = ponte.pastaTrabalho() + "/textos.json";
      var textos = [];
      try { textos = JSON.parse(env2.fs.readFileSync(tj, "utf8")) || []; } catch (e) { return ui.toast("Gere os textos primeiro.", "info"); }
      if (!textos.length) { return ui.toast("Nenhum texto pra aplicar.", "info"); }
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        guardarResultadoPendente(projetoTrabalho, { acao: "textos", dados: { pasta: pasta } });
        return;
      }
      ponte.parseOk(await ponte.evalJsx("editarMarcadores", [JSON.stringify(textos)]));
      registrarAcabamentos(textos.length);
      est.acao(textos.length + " acabamentos aplicados");
      ui.toast("Roteiro aplicado como marcadores · Ctrl+Z desfaz", "ok");
    } catch (e) {
      ui.toast(erroLeigo(e), "erro");
      mostrarFalhaEstacao("finalizar", e, "Tentar de novo", function () { txtAplicar(d, runner); });
    }
    finally { runner.running(false); }
  }

  async function autofill(runner, prog) {
    var pasta = ponte.pastaTrabalho(); if (!pasta) { return VIBE.recusa.avisar("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
      { tipo: "info", destino: "preparar", foco: ".modulo-comecar" }); }
    var projetoTrabalho = await capturarIdentidadeProjeto();
    try { ponte.salvarMemoria(refi.mem); }
    catch (eSalvar) {
      ui.toast("Não consegui salvar as informações do projeto. Nada foi preenchido.", "erro");
      mostrarFalhaEstacao("refinar", eSalvar, "Tentar de novo", function () { autofill(runner, prog); });
      return;
    }
    runner.running(true); prog.mostrar(true); prog.set(0, 1, "");
    try {
      var dumpStr = ponte.parseOk(await ponte.evalJsx("editarDumpTimeline", []));
      var dump = JSON.parse(dumpStr);
      // o in/out se marca DENTRO do Premiere; o que o painel faz por ele é ler
      // de novo (o `finally` do autofill já devolveu o botão antes do clique).
      if (!(dump.seq.out_s > dump.seq.in_s)) { return VIBE.recusa.avisar("Marque in/out na timeline (a região a preencher) antes.",
        { tipo: "info", rotulo: "Ler a timeline de novo",
          aoAgir: function () { autofill(runner, prog); } }); }
      var tp = ponte.gravarTmp("timeline.json", dumpStr);
      var mock = { passos: ["escolhendo takes", "cortando na grade", "pronto"], msTotal: 1600 };
      await ponte.rodarPython(ponte.BRAIN + "/editar/autofill.py", [ponte.caminhoMemoria(), tp, "--regiao", dump.seq.in_s + "," + dump.seq.out_s],
        function (k, n, r) { prog.set(k, n, r); }, { mock: mock });
      if (!ponte.disponivel()) { est.acao("região preenchida (dev)"); ui.toast("Região preenchida · simulado (dev)", "ok"); return; }
      var ij = ponte.pastaTrabalho() + "/insercoes.json";
      var ins = [];
      try { ins = JSON.parse(VIBE.env.fs.readFileSync(ij, "utf8")) || []; } catch (e) {}
      if (!ins.length) { return ui.toast("Nenhum buraco pra preencher (ou sem take compatível).", "info"); }
      var plano = ins.map(function (x) { return { t: x.t, path: x.orig, "in": x["in"], out: x.out }; });
      // o retorno do host diz o que REALMENTE entrou (e onde) — mostra ele,
      // não o tamanho do plano (auditoria 2026-07-08)
      // editarInserirClipes agora EXIGE o sequenceID (mesmo contrato do livre.js:319) —
      // sem ele a recusa era determinística ("a timeline mudou"); o dump já tem o id.
      var seqID = String((dump && dump.seq && dump.seq.sequenceID) || "");
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        guardarResultadoPendente(projetoTrabalho, { acao: "autofill", dados: { plano: plano, seqID: seqID } });
        return;
      }
      var rIns = ponte.parseOk(await ponte.evalJsx("editarInserirClipes", [JSON.stringify(plano), seqID]));
      est.acao(String(rIns));
      marcarFeito("refinar", true);
      ui.toast(String(rIns) + " · Ctrl+Z desfaz", "ok");
    } catch (e) {
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("refinar", e, "Tentar de novo", function () { autofill(runner, prog); });
      }
    }
    finally { prog.mostrar(false); runner.running(false); }
  }

  // ================================================================
  //  ESTAÇÃO 4 — FINALIZAR (áudio nativo)
  // ================================================================
  function registrarAcabamentos(n) {
    n = Number(n) || 0;
    if (!n) { return; }
    var atual = Number(est.dados().acabamentos) || 0;
    est.patch({ acabamentos: atual + n });
    if (est.sucessoFalha) { est.sucessoFalha("estacao-finalizar"); }
  }
  VIBE.estacoes.finalizar = function (container, estObj, opcoes) {
    pararVigiaMusica();
    injetarCss();
    var host = h("div", "fx-host"); container.appendChild(host);
    refi = { mem: carregarMem(), editPlan: contextoEditPlanAtivo() };
    renderFinalizar(host, opcoes || {});
  };

  function renderFinalizar(host, opcoes) {
    opcoes = opcoes || {};
    host.innerHTML = "";
    if (!opcoes.semAudio) {
      host.appendChild(fxSecHead("finalizar", "Acabamento de áudio", "blu"));
      host.appendChild(h("p", "fx-note", "Ajustes nativos do Premiere — nada é apagado, tudo é Ctrl+Z."));
      var nAcabamentos = Number(est.dados().acabamentos) || 0;
      host.appendChild(h("div", "fx-estim", nAcabamentos + " acabamento" + (nAcabamentos === 1 ? " aplicado" : "s aplicados")));
      if (!feitasDerivadas().finalizar) {
        host.appendChild(ui.botao("Concluir projeto", { familia: "blu", cta: true, icone: "check",
          onClick: function () {
            marcarFeito("finalizar", true, false);
            est.acao("Projeto pronto — revise na timeline");
            ui.toast("Projeto pronto — revise na timeline", "ok");
            renderFinalizar(host, opcoes);
          }
        }));
      }
      var runner = novoRunner();
      var acoes = [
        ["Música abaixa na fala", "abaixa a trilha automaticamente quando alguém fala (ducking)", "ducking"],
        ["Nivelar volumes da fala", "deixa todas as falas no mesmo volume", "nivelar"],
        ["Aparar respiros e silêncios", "desabilita os vãos de silêncio (recuperável)", "aparar"],
        ["Voz mais limpa", "aplica um preset de equalização de voz nos clipes selecionados", "eq"]
      ];
      acoes.forEach(function (a) {
        var b = h("button", "fx-big " + ui.famClass("blu"));
        b.innerHTML = "<span class='fx-big-ic'>" + icons.svg("finalizar", 20) + "</span>" +
          "<span><b>" + a[0] + "</b><small>" + a[1] + "</small></span>";
        b.addEventListener("click", function () { audioFuncao(a[2], runner); });
        runner.registrar(b);
        host.appendChild(b);
      });
      anexarRunner(host, runner, true);
    }

    // item 14: textos/roteiro vieram do Refinar — ficam aqui, DEPOIS do áudio.
    host.appendChild(fxSecHead("titulo", "Textos e roteiro", "gld"));
    host.appendChild(renderTexto());
    oferecerResultadoPendente(host);
    if (feitasDerivadas().finalizar) { anexarProximaAcao(host, "finalizar"); }

    ui.balaoPrimeiraVisita("fluxo.finalizar",
      opcoes.semAudio ? "Livre: textos e roteiro do projeto. O tratamento de áudio agora roda pelo tile do mosaico." :
        "Livre: ajustes de áudio nativos do Premiere, textos/roteiro e transições/SFX. Cada ação é Ctrl+Z.", host);
  }

  async function audioFuncao(funcao, runner) {
    var projetoTrabalho = await capturarIdentidadeProjeto();
    runner.running(true);
    try {
      if (funcao === "eq") { return await audioEQ(projetoTrabalho); }
      if (!ponte.disponivel()) {
        est.acao("áudio: " + funcao + " (dev)");
        registrarAcabamentos(1);
        est.acao("1 acabamento aplicado");
        ui.toast(rotuloAudio(funcao) + " aplicado · simulado (dev)", "ok");
        return;
      }
      var dumpStr = ponte.parseOk(await ponte.evalJsx("editarDumpTimeline", []));
      var tp = ponte.gravarTmp("timeline.json", dumpStr);
      var ex = await ponte.rodarPython(ponte.BRAIN + "/editar/audio_acabamento.py",
        [ponte.caminhoMemoria(), tp, "--funcao", funcao], function () {}, {});
      var j = ex.ultimaJson || ex.estimativa || ex.resumo;
      if (!j) { throw new Error("não consegui calcular o áudio"); }
      // VERDADE antes de aplicar: cálculo vazio = avisa o porquê e NÃO comemora
      // (auditoria 2026-07-08: ducking com 0 keyframes "aplicava" em silêncio)
      var nCalc = (funcao === "ducking") ? ((j.keyframes || []).length)
                : (funcao === "nivelar") ? ((j.ganhos || []).length)
                : ((j.cortes || []).length);
      if (!nCalc) {
        var motivo = (funcao === "ducking")
          ? "Não achei FALA na sua edição pra abaixar a música (o ducking age onde há depoimento na timeline)."
          : (funcao === "nivelar")
            ? "Não achei clipes de fala na timeline pra nivelar."
            : "Não achei silêncios pra aparar — ou o detector de voz (.venv-narrativa) não está instalado nesta máquina.";
        ui.toast(motivo + " Nada foi alterado.", "info");
        return;
      }
      var r;
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        guardarResultadoPendente(projetoTrabalho, { acao: "audio", dados: { funcao: funcao, plano: j } });
        return;
      }
      if (funcao === "ducking") { r = await ponte.evalJsx("editarAplicarKeyframesVolume", [JSON.stringify(j)]); }
      else if (funcao === "nivelar") { r = await ponte.evalJsx("editarAplicarGanho", [JSON.stringify(j)]); }
      else { r = await ponte.evalJsx("editarDesabilitarTrechos", [JSON.stringify(j)]); }
      var det = ponte.parseOk(r);
      registrarAcabamentos(1);
      est.acao("1 acabamento aplicado");
      ui.toast(rotuloAudio(funcao) + ": " + String(det) + " · Ctrl+Z desfaz", "ok");
    } catch (e) {
      if (e !== CANCELADO) {
        ui.toast(erroLeigo(e), "erro");
        mostrarFalhaEstacao("finalizar", e, "Tentar de novo", function () { audioFuncao(funcao, runner); });
      }
    }
    finally { runner.running(false); }
  }
  async function audioEQ(projetoTrabalho) {
    try {
      if (!ponte.disponivel()) { registrarAcabamentos(1); ui.toast("Voz mais limpa aplicada · simulado (dev)", "ok"); return; }
      var dump = JSON.parse(ponte.parseOk(await ponte.evalJsx("editarDumpTimeline", [])));
      var alvos = dump.audio.filter(function (c) { return c.selecionado && c.nodeId; }).map(function (c) { return c.nodeId; });
      if (!alvos.length) {
        return VIBE.recusa.avisar("Selecione os clipes de voz na timeline pra limpar.",
          { tipo: "info", rotulo: "Ler a seleção de novo",
            aoAgir: function () { audioEQ(projetoTrabalho); } });
      }
      if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
        throw new Error("O projeto mudou antes de aplicar a limpeza da voz.");
      }
      ponte.parseOk(await ponte.evalJsx("editarAplicarEQ", [JSON.stringify({ alvoNodeIds: alvos, preset: "voz" })]));
      registrarAcabamentos(1);
      est.acao("1 acabamento aplicado");
      ui.toast("Voz mais limpa aplicada · Ctrl+Z desfaz", "ok");
    } catch (e) {
      ui.toast(erroLeigo(e), "erro");
      mostrarFalhaEstacao("finalizar", e, "Tentar de novo", function () { audioEQ(projetoTrabalho); });
    }
  }

  function quantidadePlanoAudioLivre(funcao, plano) {
    if (funcao === "ducking") { return (plano.keyframes || []).length; }
    if (funcao === "nivelar") { return (plano.ganhos || []).length; }
    return (plano.cortes || []).length;
  }
  function motivoPlanoAudioLivre(funcao) {
    if (funcao === "ducking") { return "não achei fala para abaixar a música"; }
    if (funcao === "nivelar") { return "não achei fala com volume para nivelar"; }
    return "não achei silêncio longo para aparar";
  }
  function textoPlanoAudioLivre(funcao, quantidade) {
    if (funcao === "ducking") { return "música abaixada durante a fala"; }
    if (funcao === "nivelar") { return quantidade + " fala" + (quantidade === 1 ? " nivelada" : "s niveladas"); }
    return quantidade + " silêncio" + (quantidade === 1 ? " aparado" : "s aparados");
  }
  function jsxPlanoAudioLivre(funcao) {
    return funcao === "ducking" ? "editarAplicarKeyframesVolume" :
      funcao === "nivelar" ? "editarAplicarGanho" : "editarDesabilitarTrechos";
  }
  async function rodarTratamentoAudioLivre(preparado) {
    if (!ponte.disponivel()) {
      registrarAcabamentos(4); est.acao("4 tratamentos de áudio simulados");
      return "4 de 4 tratamentos nos 2 áudios selecionados · música abaixada · fala nivelada · silêncios aparados · voz mais limpa · simulado (dev)";
    }
    var projetoTrabalho = await capturarIdentidadeProjeto();
    var memoriaPath = ponte.gravarTmp("memoria_audio_livre.json", JSON.stringify(preparado.memoria || {}));
    var timelinePath = ponte.gravarTmp("timeline_audio_livre.json", JSON.stringify(preparado.dump || {}));
    var funcoes = ["ducking", "nivelar", "aparar"], planos = [], i, ex, plano, n;

    // Primeiro calcula os três planos. Se o cálculo falhar, a timeline ainda não
    // recebeu nenhuma mutação; o motor Python e a assinatura do ducking são os mesmos.
    for (i = 0; i < funcoes.length; i++) {
      ex = await ponte.rodarPython(ponte.BRAIN + "/editar/audio_acabamento.py",
        [memoriaPath, timelinePath, "--funcao", funcoes[i]], function () {}, {});
      plano = ex && (ex.ultimaJson || ex.estimativa || ex.resumo);
      if (!plano) { throw new Error("não consegui calcular " + rotuloAudio(funcoes[i]) + "; nada foi alterado"); }
      n = quantidadePlanoAudioLivre(funcoes[i], plano);
      planos.push({ funcao: funcoes[i], plano: plano, quantidade: n });
    }

    if (!(await projetoDoTrabalhoContinuaAtivo(projetoTrabalho))) {
      throw new Error("O projeto mudou enquanto eu calculava o áudio. Nada foi aplicado; volte ao projeto e tente de novo.");
    }
    var dumpAgora = ponte.jsonDe(await ponte.evalJsx("editarDumpTimeline", []));
    var seqAntes = String((((preparado || {}).dump || {}).seq || {}).sequenceID || "");
    var seqAgora = String(((dumpAgora || {}).seq || {}).sequenceID || "");
    if (seqAntes && seqAgora && seqAntes !== seqAgora) {
      throw new Error("A timeline mudou enquanto eu calculava o áudio. Nada foi aplicado; volte à seleção e tente de novo.");
    }

    var feitos = [], pulados = [], aplicados = 0;
    async function aplicarPlano(item) {
      if (!item.quantidade) { pulados.push(motivoPlanoAudioLivre(item.funcao)); return; }
      var resposta = await ponte.evalJsx(jsxPlanoAudioLivre(item.funcao), [JSON.stringify(item.plano)]);
      ponte.parseOk(resposta); aplicados++;
      feitos.push(textoPlanoAudioLivre(item.funcao, item.quantidade));
    }
    try {
      // Aparar vem por último: ele pode dividir o clipe de voz; nivelamento e EQ
      // precisam mirar o nodeId original enquanto ele ainda está inteiro.
      await aplicarPlano(planos[0]);
      await aplicarPlano(planos[1]);
      ponte.parseOk(await ponte.evalJsx("editarAplicarEQ", [JSON.stringify({
        alvoNodeIds: [preparado.voz.nodeId], preset: "voz"
      })]));
      aplicados++; feitos.push("voz mais limpa");
      await aplicarPlano(planos[2]);
    } catch (eAplicar) {
      if (aplicados) {
        registrarAcabamentos(aplicados); est.acao(aplicados + " de 4 tratamentos de áudio aplicados");
        var motivoAplicacao = (erroLeigo(eAplicar) || "a aplicação falhou")
          .replace(/^Não deu:\s*/i, "").replace(/\.$/, "");
        throw new Error("Tratamento parcial: apliquei " + aplicados + " de 4 nos 2 áudios selecionados; " +
          "parei porque " + motivoAplicacao + " · Ctrl+Z desfaz uma aplicação por vez");
      }
      throw eAplicar;
    }
    registrarAcabamentos(aplicados);
    est.acao(aplicados + " de 4 tratamentos de áudio aplicados");
    return aplicados + " de 4 tratamentos nos 2 áudios selecionados: " + feitos.join(" · ") +
      (pulados.length ? " · não fiz: " + pulados.join("; ") : "") +
      " · Ctrl+Z desfaz uma aplicação por vez";
  }

  VIBE.fluxoAudioLivre = { rodar: rodarTratamentoAudioLivre };

  function rotuloAudio(f) {
    return f === "ducking" ? "Música abaixa na fala" : f === "nivelar" ? "Nivelar volumes" :
      f === "aparar" ? "Aparar respiros" : "Voz mais limpa";
  }

  // ================================================================
  //  F4.8 — portas da etapa 8 «Gerar ideia» da aba Produzir (APPEND)
  // ================================================================
  // A lógica de montagem continua AQUI: rodarDiretor segue com os ~20 gates
  // como última defesa e NENHUMA linha dele muda — a etapa só orquestra
  // (precedente: VIBE.fluxoGrade, «a lógica continua AQUI — o assistente só
  // orquestra»). Este bloco mora no FIM do arquivo de propósito: appends aqui
  // não deslocam linha nenhuma do miolo — nem os callers de Python que o
  // inventário de runtime pina por linha, nem os hooks do forense.

  // A grade REAL de uma camada, pela MESMA leitura do pré-voo de rodarDiretor:
  // markers do editor são a lista guardada na própria camada (não existe
  // grid_<id> na régua pra medir); grade da música é o grid_<id> plantado na
  // timeline — markerNome mantém o nome num lugar só. É este `n` que a etapa
  // mostra como «grade plantada (N marcas)» (SPEC §4.4).
  VIBE.fluxoGrade.lerGridReal = function (camadaId, sequenceId) {
    var mem = ponte.lerMemoria() || {}, camadas = mem.camadas || [], cam = null, i;
    for (i = 0; i < camadas.length; i++) {
      if (String(camadas[i].id) === String(camadaId)) { cam = camadas[i]; break; }
    }
    if (!cam) { return Promise.resolve(null); }
    if (ehCamadaMarkers(cam)) {
      var cortes = cortesDaCamada(cam);
      return Promise.resolve({ n: cortes.length, inicio: cortes[0],
        fim: cortes[cortes.length - 1] });
    }
    // ST (26/08): as guias moram na sequência onde foram plantadas (a ST); a
    // fila pode ter sido disparada com a ORIGEM ativa — mesma família, mesma grade
    var seqReal = String(sequenceId || "");
    var seqPlantio = String((cam.realizacao && cam.realizacao.sequenceId) || "");
    if (seqPlantio && seqPlantio !== seqReal && mesmaFamiliaST(seqPlantio, seqReal)) { seqReal = seqPlantio; }
    return Promise.resolve(ponte.evalJsx("editarLerGrid",
      [markerNome(cam), seqReal])).then(function (bruto) {
      return ponte.jsonDe(bruto);
    });
  };

  // A janela HONESTA da montagem pro painel: mont.montando liga SÍNCRONO na
  // entrada de rodarDiretor (:9591-9593) e só zera no finally do fim REAL
  // (:10347, e :10365 quando um gate de pré-voo recusa) — o promise devolvido
  // por gerarIdeia resolve na ENTREGA do job (registrarPesado, :4194/:4198),
  // muito antes do fim. Quem quiser saber se AINDA está montando pergunta
  // aqui, à mesma flag que trava o duplo-clique — nunca a uma cópia.
  VIBE.montagemUI.montando = function () { return !!(mont && mont.montando); };
  // WP5f (F7): o balanço da última rodada do Diretor nesta sessão (cópia).
  VIBE.montagemUI.ultimoBalanco = function () {
    return (mont && mont.ultimoBalanco) ? copiaDiretor(mont.ultimoBalanco) : null;
  };

  // O classificador de grade que o pré-voo de rodarDiretor usa pra separar
  // markers de música (:9634-9636) — exportado pra etapa 8 contar espaços e
  // marcas EXATAMENTE como o motor filtra, sem copiar a regra.
  VIBE.montagemUI.ehCamadaMarkers = ehCamadaMarkers;

  // Dispara o Diretor a partir da etapa 8. Provisiona `mont` quando a estação
  // Montar nunca renderizou — na aba Produzir ela pode não existir e
  // rodarDiretor explodiria já em mont.montando; se a estação montar depois,
  // ela reatribui `mont` normalmente (lifecycle próprio, fluxo.js:5513).
  // rodarDiretor só lê `.value` do selCam (:9706, :9915) — um objeto simples
  // com a camada escolhida basta; sem escolha, null é seguro porque o default
  // durável é multi:"regiao" (:5988). prog.el/runner.cancelEl entram no host
  // que a etapa mandar — o progresso REAL do fluxo, não uma cópia.
  VIBE.montagemUI.gerarIdeia = function (opts) {
    opts = opts || {};
    if (!mont) {
      mont = { mem: carregarMem(), host: null, ancoras: {}, moveu: {},
        expandido: {}, diretor: null, sequenceId: "", sequenceName: "",
        personalizado: false, entradaAtiva: null, reconciliando: false,
        lifecycle: {} };
    }
    var d = VIBE.diretorSnapshot.resolver({ sequenceId: mont.sequenceId,
      mem: mont.mem, personalizado: mont.personalizado })._diretor;
    // WP5b: quem hospeda o card (a Livre) manda a FONTE = a pool do topo; a
    // escrita é a do seletor «De onde tirar os takes» (d vivo + persistir).
    // WP5f: a pool fechada e os gestos vão em mont.pedidoExtra (prólogo).
    if (opts.fonte === "memoria" || opts.fonte === "selecao") {
      if (String(d.fonte || "") !== opts.fonte) {
        d.fonte = opts.fonte;
        persistirRascunhoDiretor(d, true);
      }
    }
    mont.pedidoExtra = pedidoExtraDe(opts);
    var prog = fxProgresso("ia");
    var runner = novoRunner();
    var selCam = opts.camadaId ? { value: String(opts.camadaId) } : null;
    if (opts.host && opts.host.appendChild) {
      opts.host.appendChild(prog.el);
      opts.host.appendChild(runner.cancelEl);
    }
    // WP5b: o mesmo host recebe a CONFIRMAÇÃO da prévia real. Sem isto ela
    // saía num modal que, fora da estação Montar, ninguém via — e a corrente
    // parava ali para sempre, com o job «rodando» e nenhum erro.
    mont.hostConfirmacao = (opts.host && opts.host.appendChild) ? opts.host : null;
    return rodarDiretor(d, selCam, runner, prog, true);
  };

  // ---- appends da sub-fatia F4.8b (dobras e atalhos da etapa 8) ----

  // As famílias de efeito que o gate de rodarDiretor aceita (:9606-9608
  // recusa efeito ligado sem família) — a MESMA whitelist DIR_FX_FAMILIAS
  // que aplicarReceitaDiretorTexto filtra e diretorConfigAtual relê, com o
  // nome leigo de DIR_FX_NOMES. Exportada pra dobra Acabamento da etapa 8
  // listar EXATAMENTE o que o motor aceita — nunca uma cópia da lista lá.
  VIBE.montagemUI.familiasDeEfeito = function () {
    var saida = [], i, id;
    for (i = 0; i < DIR_FX_FAMILIAS.length; i++) {
      id = DIR_FX_FAMILIAS[i];
      saida.push({ id: id, nome: DIR_FX_NOMES[id] || id });
    }
    return saida;
  };

  // Confirma a receita interpretada do pedido escrito (etapa 8, dobra
  // Observações). O caminho é o MESMO do botão «Confirmar receita» da
  // estação Montar: aplicarReceitaDiretorTexto traduz a receita pro pedido
  // vivo e persistirRascunhoDiretor grava o estado durável inteiro
  // (confirmedInterpretation nasce do empate textoPedidoConfirmado ===
  // textoPedido em estadoDiretorDuravel). O detalhe que morde: a foto
  // re-hidratada ZERA textoPedido enquanto não há confirmação
  // (pedidoInicialSeguro) — por isso o pedido cru é relido de draft.request
  // aqui: confirmar é exatamente o gesto que volta a empatar os dois pro
  // gate «Entenda e confirme a receita do pedido antes de montar». Quem
  // repinta é a etapa; esta porta só grava.
  VIBE.montagemUI.confirmarReceitaDoPedido = function (receita) {
    if (!mont) {
      mont = { mem: carregarMem(), host: null, ancoras: {}, moveu: {},
        expandido: {}, diretor: null, sequenceId: "", sequenceName: "",
        personalizado: false, entradaAtiva: null, reconciliando: false,
        lifecycle: {} };
    }
    var d = VIBE.diretorSnapshot.resolver({ sequenceId: mont.sequenceId,
      mem: mont.mem, personalizado: mont.personalizado })._diretor;
    var projeto = null, drafts = null, draft = null;
    try {
      projeto = VIBE.projectStore && VIBE.projectStore.lerProjeto();
      drafts = projeto && projeto.directorDrafts;
      draft = drafts && drafts.activeId ? drafts.byId[drafts.activeId] : null;
    } catch (eDraftConfirma) {}
    d.textoPedido = String((draft && draft.request) || d.textoPedido || "");
    // Guarda de vazio: se nem o draft nem a foto têm pedido de verdade,
    // NÃO há o que confirmar — gravar confirmação de pedido vazio (ou de
    // uma RAM velha sem pedido) plantaria um confirmedInterpretation órfão
    // no durável. A porta devolve null e não toca em nada.
    if (!d.textoPedido.replace(/^\s+|\s+$/g, "")) { return null; }
    aplicarReceitaDiretorTexto(d, receita);
    d.textoPedidoConfirmado = d.textoPedido;
    return persistirRascunhoDiretor(d, true);
  };

  // ---- appends da fatia F5c (a aterrissagem da FILA AUTOMATIZADA) ----

  // Aterrissa a IDEIA que a corrente gerou headless (elo `ideia` da F5b):
  // wrapper FINO sobre o miolo REAL de aplicarResultadoPendente ação
  // "diretor" — duplicarSeq → aplicarClipsResolvendoMidias → ducking →
  // marcarFeito("montar") — mais o binding realized do project-store (o
  // MESMO vincularEditPlanAoHost do fim de rodarDiretor), que é o que faz a
  // etapa 8 derivar verde sozinha (produzir-ideia.js::planoRealizado).
  // O nomeNovo NÃO viaja congelado no plano da fila: ele nasce AQUI, por
  // proximaIrmaLivre/nomeEdicaoIrma — entre o disparo e a aterrissagem o
  // editor pode ter criado a EDIÇÃO B na mão, e um nome congelado colidiria.
  // Nada toca a sequência original: a cópia nasce ANTES de qualquer corte.
  // ST (26/08): a ideia da fila aterrissa SEMPRE numa sequência de trabalho —
  // a ST da origem que nasceu na configuração (passo música/grade), se ainda
  // está vazia de vídeo; senão uma NOVA, clonada SEM vídeo do modelo (ST mais
  // recente: configs+música+grade) ou da origem. Sem pergunta nenhuma aqui: o
  // formato foi decidido na configuração. Nunca numa decupagem (o jsx recusa).
  VIBE.montagemUI.aterrissarIdeia = function (dados) {
    dados = dados || {};
    var seqId = String(dados.sequenceId || "");
    var seqNome = String(dados.sequenceName || "");
    var clipsPath = String(dados.clipsPath || "");
    var duckingPath = String(dados.duckingPath || "");
    var duckingAlvoNodeId = String(dados.duckingAlvoNodeId || "");
    if (!seqId || !clipsPath) {
      return Promise.reject(new Error("faltou a sequência ou o plano de cortes da ideia"));
    }
    var stApi = VIBE.sequenciaTrabalho;
    var planoP = (stApi && stApi.alvoParaIdeia) ? stApi.alvoParaIdeia({ id: seqId, nome: seqNome })
      : Promise.resolve(null);
    return planoP.then(function (planoST) {
      var baseNome = planoST ? planoST.base : seqNome;
      var origemST = planoST ? planoST.origem : { id: seqId, nome: seqNome };
      var modeloId = (planoST && planoST.modelo && planoST.modelo.id) || seqId;
      var reusar = planoST && planoST.reutilizar;
      return Promise.resolve(proximaIrmaLivre(baseNome)).then(function (letra) {
      var nomeNovo = nomeEdicaoIrma(baseNome, letra);
      var nascer = reusar
        ? Promise.resolve(ponte.ativarSeq({ id: reusar.id, nome: reusar.nome })).then(null, function () { return null; })
          .then(function () { return { id: reusar.id, nome: reusar.nome, aberta: true, ativaId: reusar.id, ativaNome: reusar.nome, reutilizada: true }; })
        : ponte.duplicarSeq(modeloId, nomeNovo).then(function (dup) {
          if (dup && dup.id && stApi && stApi.registrarDuplicata) {
            try { stApi.registrarDuplicata(dup, { origem: origemST, modeloId: modeloId }); } catch (eRegFila) {}
          }
          return dup;
        });
      return nascer.then(function (dup) {
        if (!dup || !dup.id) { throw new Error("não consegui criar a outra versão"); }
        var alvo = { id: dup.id, nome: dup.nome || nomeNovo,
          aberta: dup.aberta === true, reutilizada: dup.reutilizada === true,
          ativaId: String(dup.ativaId || ""), ativaNome: String(dup.ativaNome || "") };
        // o verde da etapa 8 é DERIVADO deste binding — sem plano vinculado
        // a versão nova não entra (o mesmo contrato do fim de rodarDiretor)
        try {
          var store = VIBE.projectStore;
          if (!store || !store.criarEditPlan || !store.vincularEditPlanAoHost) {
            throw new Error("a memória nova do plano não carregou");
          }
          store.criarEditPlan({ targetVersionId: "version_" + letra });
          var projetoNovo = store.lerProjeto ? store.lerProjeto() : null;
          var idPlano = projetoNovo && projetoNovo.editPlans
            ? String(projetoNovo.editPlans.activeId || "") : "";
          if (!idPlano) { throw new Error("o plano não recebeu uma identidade"); }
          store.vincularEditPlanAoHost(idPlano, {
            targetSequenceId: String(alvo.id || ""),
            targetSequenceName: String(alvo.nome || ""),
            state: "realized"
          });
          if (stApi && stApi.marcarIdeia) { try { stApi.marcarIdeia(alvo.id, idPlano); } catch (eMarcaFila) {} }
        } catch (eVinculoIdeia) {
          throw new Error("a versão nasceu, mas não consegui vinculá-la ao plano; " +
            "nada foi montado (" + erroLeigo(eVinculoIdeia) + ")");
        }
        return aplicarClipsResolvendoMidias(alvo.id, alvo.nome, clipsPath).then(function () {
          if (duckingPath) {
            return aplicarDuckingDoRascunho(duckingPath, duckingAlvoNodeId, alvo);
          }
          return null;
        }).then(function () {
          marcarFeito("montar", true);
          return alvo;
        });
      });
      });
    });
  };
})();
