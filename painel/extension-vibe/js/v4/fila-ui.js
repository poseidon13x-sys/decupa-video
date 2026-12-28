/* DECUPA.VIDEO v4 — fila-ui.js
   Cara da fila única: uma faixa entre o conteúdo e o dock ★, compartilhada
   pelas três abas. Cancelar, continuar e repetir voltam ao fluxo que disparou. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var fila = VIBE.fila, ponte = VIBE.ponte;
  var host = null, aberto = false;

  function copiar(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function temEtapa(trab) {
    return !!(trab && String(trab.etapa || "").replace(/^\s+|\s+$/g, ""));
  }
  function etapaTerminando(trab) {
    var p = (trab && trab.progresso) || {}, total = Number(p.total) || 0;
    return temEtapa(trab) && trab.estado === "rodando" && total > 0 &&
      (Number(p.feito) || 0) >= total;
  }
  function pct(trab) {
    var p = (trab && trab.progresso) || {}, total = Number(p.total) || 0;
    if (etapaTerminando(trab)) { return 99; }
    return total > 0 ? Math.max(0, Math.min(100, Math.round((Number(p.feito) || 0) * 100 / total))) : 0;
  }
  function textoProgresso(trab) {
    if (!temEtapa(trab)) { return ""; }
    var prefixo = trab.etapaIndice && trab.etapaTotal ?
      ("etapa " + trab.etapaIndice + "/" + trab.etapaTotal + " — ") : "";
    // wp7b/B4: no job producao o tempo que falta é dito UMA vez, por
    // tempoRestante — repetir aqui punha dois relógios na mesma linha.
    var eta = trab.tipo !== "producao" && trab.etaSeg > 0
      ? " · faltam ~" + formatarSegundos(trab.etaSeg) : "";
    return prefixo + String(trab.etapa) + " · " + pct(trab) + "%" +
      (trab.arquivoAtual ? " · " + trab.arquivoAtual : "") + eta;
  }
  // Escreve uma estimativa que JÁ existe em segundos. Não estima nada: quem
  // decide se há estimativa é o chamador.
  function textoEta(segundos) {
    var s = Math.max(1, Math.round(Number(segundos) || 0));
    if (s < 60) { return "menos de 1 min restante"; }
    var minutos = Math.max(1, Math.round(s / 60));
    if (minutos < 60) { return "cerca de " + minutos + " min restantes"; }
    var horas = Math.floor(minutos / 60), resto = minutos % 60;
    return "cerca de " + horas + " h" + (resto ? " " + resto + " min" : "") + " restantes";
  }
  // Duas réguas diferentes, preservadas das duas linhas de trabalho: esta
  // estima o QUE FALTA a partir do progresso do trabalho; `formatarSegundos`
  // (abaixo) só escreve uma duração que já veio pronta do executor.
  function tempoRestante(trab, agoraMs) {
    // wp7b/B4: o job da FILA AUTOMATIZADA nunca extrapola. A régua local dividia
    // o tempo do job INTEIRO pelo progresso da sub-etapa da vez — e a
    // conferência do backup, que começa em 0% depois de 40 min de cópia,
    // virava «cerca de 6 h restantes». Ou o brain mediu (cópia/conferência/
    // proxies, depois da amostra) e manda etaSeg, ou a tela diz só o tempo
    // que JÁ passou: medição, nunca previsão.
    if (trab && trab.tipo === "producao") {
      if (Number(trab.etaSeg) > 0) { return textoEta(trab.etaSeg); }
      var seg = Number(trab.decorridoSeg) || 0;
      if (!seg) {
        var nasceu = Number(trab.iniciadoEm || trab.criadoEm) || 0;
        var passou = Number(agoraMs == null ? Date.now() : agoraMs) - nasceu;
        seg = nasceu > 0 && passou > 0 ? Math.round(passou / 1000) : 0;
      }
      return tempoDecorrido(seg);
    }
    var p = (trab && trab.progresso) || {}, feito = Number(p.feito) || 0;
    var total = Number(p.total) || 0, inicio = Number(trab && (trab.iniciadoEm || trab.criadoEm)) || 0;
    if (!total || feito <= 0 || !inicio) { return "calculando tempo…"; }
    if (feito >= total) { return "finalizando…"; }
    var decorrido = Math.max(0, Number(agoraMs == null ? Date.now() : agoraMs) - inicio);
    if (decorrido < 1000) { return "calculando tempo…"; }
    return textoEta(Math.max(1, Math.round((decorrido / feito) * (total - feito) / 1000)));
  }
  function formatarSegundos(seg) {
    seg = Math.max(0, Math.round(Number(seg) || 0));
    if (seg < 60) { return seg + "s"; }
    var min = Math.floor(seg / 60), resto = seg % 60;
    return min + "min" + (resto ? " " + resto + "s" : "");
  }
  function tempoDecorrido(seg) { return "decorrido " + formatarSegundos(seg); }
  function nome(trab) {
    if (!trab) { return "trabalho"; }
    // Fala 2.0 (25/09): a conversa da FALAS (falas-narrativa.js) na fila
    if (trab.tipo === "narrativa") { return "Montando narrativa" + (temEtapa(trab) ? ": " + String(trab.etapa) : ""); }
    if (temEtapa(trab)) {
      var base = trab.tipo === "proxies" ? "acompanhando" :
        trab.tipo === "transcricao" ? "transcrevendo" :
        trab.tipo === "movimento" ? "decupando" :
        trab.tipo === "thumbs" ? "criando miniaturas" :
        trab.tipo === "diretor" ? "montando com o Diretor" : "trabalho";
      return base + ": " + String(trab.etapa);
    }
    return trab.tipo === "proxies" ? (/criando proxies/.test(trab.rotulo || "") ? "criando proxies" : String(trab.rotulo || "vigiando proxies")) :
      trab.tipo === "transcricao" ? (/esperando os proxies/.test(trab.rotulo || "") ? trab.rotulo : "transcrevendo fala") :
      trab.tipo === "movimento" ? "decupando movimento" :
      trab.tipo === "thumbs" ? "criando miniaturas" :
      trab.tipo === "diretor" ? "montando com o Diretor" : String(trab.rotulo || "trabalho");
  }
  function contagem(trab, detalhe) {
    var p = (trab && trab.progresso) || {}, feito = Number(p.feito) || 0, total = Number(p.total) || 0;
    if (!total) { return ""; }
    if (etapaTerminando(trab)) { return "finalizando\u2026"; }
    if (new RegExp("\\(" + feito + "/" + total + "\\)").test(String((trab && trab.rotulo) || ""))) { return ""; }
    return detalhe ? (feito + " de " + total) : ("(" + feito + "/" + total + ")");
  }
  // wp7b/B5: a grade «N de M processados» é a régua POR ARQUIVO. Nas
  // sub-etapas que contam outra coisa (takes, candidatos, passos) ela mentia
  // — mostrava uma lista de arquivos parada ao lado de «1455 de 2000».
  var SUBETAPA_POR_ARQUIVO = {
    "copiando": true,
    "verificando": true,
    "conferindo o backup": true,
    "gerando proxy": true,
    "lendo metadados": true,
    "analisando fontes": true
  };
  function mostraArquivos(trab) {
    if (!trab || !(trab.itens instanceof Array) || !trab.itens.length) { return false; }
    if (!temEtapa(trab)) { return true; }
    return SUBETAPA_POR_ARQUIVO[String(trab.etapa)] === true;
  }
  function resumoItens(trab) {
    var itens = trab && trab.itens instanceof Array ? trab.itens : [];
    var feitos = 0, erros = 0;
    for (var i = 0; i < itens.length; i++) {
      if (itens[i].estado === "ritmo_ok" || itens[i].estado === "cache" || itens[i].estado === "erro") { feitos++; }
      if (itens[i].estado === "erro") { erros++; }
    }
    return { feitos: feitos, total: itens.length, erros: erros };
  }
  function origem(trab, longa) {
    if (trab && trab.origem === "corrente") {
      return longa ? "mandada pela corrente (decupar sozinho)" : "pela corrente";
    }
    return "você mandou";
  }
  function porDataDesc(a, b) { return (b.atualizadoEm || 0) - (a.atualizadoEm || 0); }

  // Função pura: contrato testável de prioridade, cor e vazio da faixa.
  function modelo(lista, pausada, vistas) {
    lista = lista instanceof Array ? lista : []; vistas = vistas || {};
    var rodando = null, pendentes = [], interrompidos = [], falhas = [];
    for (var i = 0; i < lista.length; i++) {
      var t = lista[i];
      if (t.estado === "rodando" && !rodando) { rodando = t; }
      else if (t.estado === "na_fila") { pendentes.push(t); }
      else if (t.estado === "interrompido") { interrompidos.push(t); }
      else if (t.estado === "falha" && !vistas[t.id]) { falhas.push(t); }
    }
    if (rodando) { return { estado: "rodando", atual: copiar(rodando), proximos: copiar(pendentes), falhas: copiar(falhas) }; }
    if (interrompidos.length) {
      interrompidos.sort(porDataDesc);
      return { estado: "interrompido", atual: copiar(interrompidos[0]), proximos: copiar(pendentes), falhas: copiar(falhas) };
    }
    if (pausada && pendentes.length) { return { estado: "pausada", atual: copiar(pendentes[0]), proximos: copiar(pendentes.slice(1)), falhas: copiar(falhas) }; }
    if (falhas.length) {
      falhas.sort(porDataDesc);
      return { estado: "falha", atual: copiar(falhas[0]), proximos: copiar(pendentes), falhas: copiar(falhas) };
    }
    if (pendentes.length) { return { estado: "esperando", atual: copiar(pendentes[0]), proximos: copiar(pendentes.slice(1)), falhas: [] }; }
    return { estado: "vazia", atual: null, proximos: [], falhas: [] };
  }

  function vistasSalvas() {
    var vistas = {};
    try {
      vistas = ((ponte.lerMemoria() || {}).filaUI || {}).falhasVistas || {};
      var ids = {}, lista = fila && fila.listar ? fila.listar() : [];
      for (var i = 0; i < lista.length; i++) { ids[lista[i].id] = true; }
      var mudou = false;
      for (var k in vistas) {
        if (vistas.hasOwnProperty(k) && !ids[k]) { delete vistas[k]; mudou = true; }
      }
      if (mudou) {
        try { ponte.salvarMemoria({ filaUI: { falhasVistas: vistas } }); }
        catch (eSalvar) { toast("não consegui salvar quais falhas você já viu — confira se o projeto está salvo.", "info"); }
      }
    } catch (e) {}
    return vistas;
  }
  function marcarFalhasVistas(lista, atual) {
    var vistas = vistasSalvas();
    var grupo = String((atual && atual.id) || "").replace(/-(proxies|transcricao|movimento)$/, "");
    for (var i = 0; i < lista.length; i++) {
      var mesmoGrupo = grupo && String(lista[i].id || "").indexOf(grupo + "-") === 0;
      if (lista[i].estado === "falha" && (lista[i].id === atual.id || mesmoGrupo)) { vistas[lista[i].id] = true; }
    }
    for (var kPoda in vistas) {
      if (vistas.hasOwnProperty(kPoda) && !lista.some(function (t) { return t.id === kPoda; })) { delete vistas[kPoda]; }
    }
    try { ponte.salvarMemoria({ filaUI: { falhasVistas: vistas } }); }
    catch (e) { toast("não consegui salvar quais falhas você já viu — confira se o projeto está salvo.", "info"); }
  }
  function marcarFalhasDaEstacao(estacao) {
    var lista = fila && fila.listar ? fila.listar() : [], vistas = vistasSalvas();
    for (var i = 0; i < lista.length; i++) {
      var t = lista[i], mesma = estacao === "montar" ? t.tipo === "diretor" : t.tipo !== "diretor";
      if (t.estado === "falha" && mesma) { vistas[t.id] = true; }
    }
    try { ponte.salvarMemoria({ filaUI: { falhasVistas: vistas } }); }
    catch (e) { toast("não consegui atualizar a fila — confira se o projeto está salvo.", "info"); }
  }
  function h(tag, classe, texto) {
    var el = document.createElement(tag);
    if (classe) { el.className = classe; }
    if (texto != null) { el.textContent = texto; }
    return el;
  }
  function botao(texto, classe) { var b = h("button", classe || "btn-mini", texto); b.type = "button"; return b; }
  function hora(ms) {
    if (!ms) { return ""; }
    try { return new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
  }
  function proximoTexto(m) { return m.proximos.length ? (" · depois: " + nome(m.proximos[0])) : ""; }
  function toast(msg, tipo) { try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, tipo || "info"); } } catch (e) {} }
  // Cutover F6: um trabalho da fila não volta mais pra uma «estação» — ele
  // volta pra ETAPA da linha da aba Produzir que é dona dele. O nome é o que o
  // editor lê na própria linha, pra faixa dizer onde ir sem inventar jargão.
  function estacaoDoTrabalho(trab) {
    if (trab && trab.tipo === "diretor") { return { etapa: "ideia", nome: "Gerar ideia" }; }
    // a narrativa nasce na conversa da FALAS: «abrir a etapa» leva a Takes › FALAS
    if (trab && trab.tipo === "narrativa") { return { etapa: "falas", nome: "Takes › FALAS", falas: true }; }
    return { etapa: "decup", nome: "Decupagem" };
  }
  // uma porta só pra fila inteira: a aba abre a etapa certa, já expandida, e
  // rola a tela até ela. Sem a porta (aba ausente), a rede de migração do
  // nav.js aterrissa o editor numa tela que existe.
  function levarParaEtapaDoTrabalho(alvo) {
    var nav = VIBE.nav || {};
    if (alvo && alvo.falas) {
      try { if (VIBE.takesFalas && VIBE.takesFalas.abrirEm) { VIBE.takesFalas.abrirEm({}); } } catch (eFalas) {}
      if (nav.irAba) { nav.irAba("takes"); }
      return;
    }
    if (nav.irProduzir && nav.irProduzir(alvo.etapa, '[data-etapa="' + alvo.etapa + '"]')) { return; }
    if (nav.irAba) { nav.irAba("produzir"); }
  }
  function montarItens(trab) {
    var itens = trab && trab.itens instanceof Array ? trab.itens : [];
    if (!itens.length || !mostraArquivos(trab)) { return null; }
    var resumo = resumoItens(trab), bloco = h("div", "fq-arquivos");
    var cab = h("div", "fq-arquivos-cab");
    cab.appendChild(h("b", null, "PROGRESSO POR ARQUIVO"));
    // o contador ia no lugar da CLASSE (h(tag, classe, texto)) — a régua por
    // arquivo existia no DOM como nome de classe e nunca chegava aos olhos
    cab.appendChild(h("span", null, resumo.feitos + " de " + resumo.total + " processados" +
      (resumo.erros ? " · " + resumo.erros + " com erro" : "")));
    bloco.appendChild(cab);
    var grade = h("div", "fq-arquivos-grade");
    var classes = { movimento_ok: " analisando", ritmo_ok: " pronto", cache: " cache", erro: " erro" };
    var titulos = {
      aguardando: "aguardando",
      movimento_ok: "movimento lido; conferindo ritmo",
      ritmo_ok: "processado",
      cache: "já estava processado",
      erro: "não consegui processar"
    };
    for (var i = 0; i < itens.length; i++) {
      var item = itens[i], box = h("span", "fq-arquivo" + (classes[item.estado] || ""), item.nome || item.id);
      box.title = (item.nome || item.id) + " · " + (titulos[item.estado] || "aguardando");
      grade.appendChild(box);
    }
    bloco.appendChild(grade);
    return bloco;
  }

  function montarDetalhe(m) {
    var det = h("section", "fq-det"), cab = h("div", "fq-det-cab");
    cab.appendChild(h("span", "fq-det-t", "FILA — O QUE O COMPUTADOR ESTÁ FAZENDO"));
    var fechar = botao("▾ fechar", "btn-mini fq-fechar");
    fechar.addEventListener("click", function () { aberto = false; render(); });
    cab.appendChild(fechar); det.appendChild(cab);

    var atual = m.atual, agora = h("div", "fq-agora"), l1 = h("div", "fq-agora-l1");
    var etapaTexto = textoProgresso(atual);
    var rot = h("span", null, "⚙ " + (etapaTexto || nome(atual))), c = contagem(atual, true);
    if (!etapaTexto && c) { rot.appendChild(h("b", null, " — arquivo " + c)); }
    l1.appendChild(rot);
    if (!etapaTexto) { l1.appendChild(h("span", null, pct(atual) + "%")); }
    agora.appendChild(l1);
    var barra = h("div", "fq-det-barra"), barraI = h("i");
    barraI.style.width = pct(atual) + "%"; barra.appendChild(barraI); agora.appendChild(barra);
    agora.appendChild(h("div", "fq-quem", (hora(atual.criadoEm) ? "começou " + hora(atual.criadoEm) + " · " : "") +
      (atual.decorridoSeg > 0 ? tempoDecorrido(atual.decorridoSeg) + " · " : "") + origem(atual, true)));
    det.appendChild(agora);
    var arquivos = montarItens(atual);
    if (arquivos) { det.appendChild(arquivos); }

    if (m.estado === "rodando") {
      var ac = h("div", "fq-cancelar"), fluxos = VIBE.filaFluxos;
      var info = fluxos && fluxos.cancelamento ? fluxos.cancelamento(atual) : null, apoio;
      if (info && info.pode) {
        var cancelar = botao("\u2715 cancelar " + (atual.tipo === "proxies" ? "o vigia" : atual.tipo === "transcricao" ? "a transcri\u00e7\u00e3o" : atual.tipo === "diretor" ? "o Diretor" : atual.tipo === "producao" ? "a fila" : "a decupagem"), "btn-mini fq-cancelar-btn");
        cancelar.addEventListener("click", function () {
          var r = VIBE.filaFluxos.cancelar(atual);
          cancelar.disabled = true; cancelar.textContent = r && r.parou ? "parando…" : "não consegui parar";
          if (r && r.mensagem) { apoio.textContent = r.mensagem; }
        });
        ac.appendChild(cancelar);
      } else {
        var indisponivel = botao("n\u00e3o d\u00e1 pra parar aqui", "btn-mini fq-cancelar-btn");
        indisponivel.disabled = true; ac.appendChild(indisponivel);
      }
      apoio = h("small", null, info && info.texto ? info.texto :
        "Este trabalho n\u00e3o exp\u00f5e uma parada segura neste painel.");
      ac.appendChild(apoio); det.appendChild(ac);
    }

    if (m.proximos.length) {
      det.appendChild(h("div", "fq-prox-t", "NA FILA, DEPOIS (nesta ordem)"));
      for (var i = 0; i < m.proximos.length; i++) {
        var p = m.proximos[i], item = h("div", "fq-item");
        item.appendChild(h("span", "fq-n", (i + 1) + "."));
        item.appendChild(h("span", null, nome(p) + (contagem(p, false) ? " " + contagem(p, false) : "")));
        item.appendChild(h("span", "fq-quem2", origem(p, false))); det.appendChild(item);
      }
    }
    det.appendChild(h("div", "fq-serial", "Um de cada vez, pra não travar o PC. Fechou o Premiere no meio? Ao reabrir, a corrente pergunta antes de retomar."));
    return det;
  }

  function montarFaixa(m, lista) {
    var faixa = h("div", "fq" + (m.estado === "falha" ? " warn" : "") + (m.estado === "pausada" ? " pausada" : ""));
    if (m.estado === "interrompido") {
      faixa.className += " warn";
      faixa.appendChild(h("span", "fq-ic", "⚠"));
      faixa.appendChild(h("span", "fq-txt", String(m.atual.erro || "O painel fechou antes de terminar este trabalho.")));
      faixa.appendChild(h("small", "fq-motivo", "Abra a etapa onde ele nasceu e rode de novo para continuar."));
      // sem esta saída o trabalho parado ficava preso 48h; tirar da fila o descarta
      // na hora (some da barra e libera a vaga pro próximo).
      var tirar = botao("✕ tirar da fila", "btn-mini fq-x");
      tirar.setAttribute("title", "Tira este trabalho parado da fila");
      tirar.addEventListener("click", function () {
        if (fila && fila.descartar) { fila.descartar(m.atual.id); }
        render();
      });
      faixa.appendChild(tirar);
      return faixa;
    }
    if (m.estado === "falha") {
      faixa.appendChild(h("span", "fq-ic", "⚠"));
      faixa.appendChild(h("span", "fq-txt", String(m.atual.erro || "Não consegui concluir este trabalho.")));
      var estacao = estacaoDoTrabalho(m.atual);
      faixa.appendChild(h("small", "fq-motivo", "A recuperação fica no cartão da etapa «" + estacao.nome + "»."));
      if (VIBE.filaFluxos && VIBE.filaFluxos.podeReimportar && VIBE.filaFluxos.podeReimportar(m.atual)) {
        var importar = botao("importar XML", "btn-mini fq-acao");
        importar.addEventListener("click", function () {
          importar.disabled = true;
          Promise.resolve(VIBE.filaFluxos.reimportar(m.atual)).then(function (ok) {
            if (!ok) { importar.disabled = false; }
            render();
          }, function () {
            importar.disabled = false;
            toast("Ainda não consegui importar o XML. Tente de novo.", "erro");
          });
        });
        faixa.appendChild(importar);
      }
      // «Estação» era o jargão da casca velha: desde o cutover F6 o clique
      // abre uma ETAPA da linha da aba Produzir, e a linha logo acima já diz
      // qual («A recuperação fica no cartão da etapa …»).
      var abrir = botao("abrir a etapa", "btn-mini fq-acao");
      abrir.addEventListener("click", function () { levarParaEtapaDoTrabalho(estacao); });
      faixa.appendChild(abrir);
      var disp = botao("✕", "btn-mini fq-x"); disp.setAttribute("title", "Ok, entendi");
      disp.addEventListener("click", function () {
        marcarFalhasVistas(lista, m.atual);
        if (VIBE.filaFluxos && VIBE.filaFluxos.dispensarFalha) { VIBE.filaFluxos.dispensarFalha(m.atual); }
        render();
      });
      faixa.appendChild(disp); return faixa;
    }

    var abre = botao("", "fq-abre");
    abre.appendChild(h("span", "fq-ic", m.estado === "pausada" ? "Ⅱ" : "⚙"));
    var txtEtapa = textoProgresso(m.atual);
    var txt = (txtEtapa || (nome(m.atual) + (contagem(m.atual, false) ? " " + contagem(m.atual, false) : ""))) +
      " · " + tempoRestante(m.atual) + " · " + origem(m.atual, false) + proximoTexto(m);
    if (m.estado === "pausada") { txt = "fila pausada · próximo: " + nome(m.atual) + " · " + origem(m.atual, false); }
    abre.appendChild(h("span", "fq-txt", txt));
    abre.appendChild(h("span", "fq-mais", aberto ? "detalhe aberto ▾" :
      ((m.proximos.length ? "+" + m.proximos.length + " na fila · " : "") + "detalhe ▴")));
    abre.addEventListener("click", function () { aberto = !aberto; render(); }); faixa.appendChild(abre);
    if (m.falhas && m.falhas.length) {
      var falhas = m.falhas.slice(0).sort(porDataDesc), falha = falhas[0];
      var qtdFalhas = falhas.length, resolverFalha = botao(
        "⚠ " + qtdFalhas + (qtdFalhas === 1 ? " falhou · resolver" : " falharam · resolver"),
        "btn-mini fq-falha-global");
      resolverFalha.setAttribute("title", String(falha.erro || "Abra a tela de origem para resolver."));
      resolverFalha.addEventListener("click", function () {
        levarParaEtapaDoTrabalho(estacaoDoTrabalho(falha));
      });
      faixa.appendChild(resolverFalha);
    }
    if (m.estado === "pausada") {
      var continuar = botao("▶ continuar", "btn-mini fq-continuar");
      continuar.addEventListener("click", function () {
        var r = VIBE.filaFluxos && VIBE.filaFluxos.continuar ? VIBE.filaFluxos.continuar(m.atual) : false;
        if (r === false) {
          toast(m.atual.tipo === "diretor"
            ? "Esta montagem perdeu a ligação com o Diretor. Tire-a da fila e rode de novo em Produzir ▸ Gerar ideia."
            : "Não achei de onde este trabalho começou. Abra Produzir ▸ Brutos para continuar.", "erro");
        }
      });
      faixa.appendChild(continuar);
    }
    var barra = h("div", "fq-barra"), bi = h("i"); bi.style.width = pct(m.atual) + "%";
    barra.appendChild(bi); faixa.appendChild(barra); return faixa;
  }

  function render(lista, pausada) {
    if (!host) { return; }
    lista = lista || (fila ? fila.listar() : []);
    pausada = pausada == null ? (fila && fila.pausada()) : pausada;
    var m = modelo(lista, pausada, vistasSalvas()); host.innerHTML = "";
    host.className = "fq-host" + (m.estado === "vazia" ? " hidden" : "");
    if (m.estado === "vazia") { aberto = false; return; }
    if (aberto && m.estado !== "falha") { host.appendChild(montarDetalhe(m)); }
    host.appendChild(montarFaixa(m, lista));
  }
  function el() {
    if (host) { return host; }
    host = h("div", "fq-host hidden");
    // No CEP, a primeira pintura espera a identidade e o corrente.json vivo.
    // Assim nenhum retrato salvo aparece por um instante acima do estado real.
    if (fila && fila.pronto && VIBE.env && VIBE.env.isCEP) {
      Promise.resolve(fila.pronto()).then(function () {
        if (VIBE.filaFluxos && VIBE.filaFluxos.sincronizarPreparacao) {
          VIBE.filaFluxos.sincronizarPreparacao();
        }
        // A assinatura pertence ao shell global e vive até o painel fechar;
        // trocar Fluxo/Livre/Takes não recria host nem ouvinte.
        if (fila && fila.assinar) { fila.assinar(render); }
        render();
      });
    } else {
      if (VIBE.filaFluxos && VIBE.filaFluxos.sincronizarPreparacao) {
        VIBE.filaFluxos.sincronizarPreparacao();
      }
      if (fila && fila.assinar) { fila.assinar(render); }
      render();
    }
    return host;
  }
  function abrirFila() {
    aberto = true;
    render();
    try { if (host && host.scrollIntoView) { host.scrollIntoView({ block: "nearest" }); } } catch (e) {}
  }

  VIBE.filaUI = { el: el, render: render, modelo: modelo, nome: nome, pct: pct, textoProgresso: textoProgresso,
    tempoRestante: tempoRestante, formatarSegundos: formatarSegundos,
    tempoDecorrido: tempoDecorrido, textoEta: textoEta,
    contagem: contagem, mostraArquivos: mostraArquivos, resumoItens: resumoItens,
    abrir: abrirFila, marcarFalhasDaEstacao: marcarFalhasDaEstacao };
})();
