/* DECUPA.VIDEO v4 — briefing-ui.js
   Cara do briefing de projeto: cartão só no projeto virgem, chip quando adiado
   e perguntas reaproveitáveis nos pontos de uso. A memória continua inteira
   em briefing.js; este módulo só desenha e liga os botões. */
// ÓRFÃO CARREGADO desde o cutover F6 (B1/B2): morreu a superfície do cartão —
// VIBE.briefingUI.el() é o ÚNICO jeito de criar o host, e ninguém mais o chama,
// então montarCartao/montarChip/montarResumo ficaram inalcançáveis (render()
// sobrevive como no-op: só limpa um host que ninguém monta). A perda real é
// ~zero: cartão, chip e resumo estão DESLIGADOS desde 31/07 por decisão do
// editor · substituto vivo: as perguntas inline nos pontos de uso e a etapa 7
// «Resumo do evento» (produzir-resumo.js) · continua vivo no arquivo:
// perguntaEvento/perguntaMusica/perguntaFalas (chamadas por fluxo.js),
// projetoPronto (nav.js) e as funções puras modelo/projetoVirgem, travadas por
// teste — são elas a receita de religar o cartão. Nada aqui é apagado sem o
// dono ver a lista: ela mora em brain/tests/test_orfaos_declarados.py e no
// roteiro docs/ux-produzir/ROTEIRO-ACEITE-CUTOVER-F6.md.
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var briefing = VIBE.briefing, ponte = VIBE.ponte, ui = VIBE.ui;
  var host = null, projetoResolvido = !(VIBE.env && VIBE.env.isCEP), perguntaEmTroca = null,
      perguntaCursor = null, emRevisao = false;
  var ORDEM_PERGUNTAS = ["tipoEvento", "musica", "falasMarcadas"];

  function h(tag, classe, texto) {
    var el = document.createElement(tag);
    if (classe) { el.className = classe; }
    if (texto != null) { el.textContent = texto; }
    return el;
  }
  function botao(texto, classe) {
    var b = h("button", classe || "btn-mini", texto); b.type = "button"; return b;
  }
  function nomeArquivo(path) {
    return String(path || "").replace(/\\/g, "/").split("/").pop() || "música escolhida";
  }
  function statusMusica(musica) {
    if (!musica) { return ""; }
    if (musica.estado === "aplicada") { return "aplicada"; }
    if (musica.tipo === "timeline") { return "clipe encontrado na timeline"; }
    return "arquivo escolhido (ainda fora do projeto)";
  }
  function proximaPergunta(pulou, faltando) {
    var i = ORDEM_PERGUNTAS.indexOf(pulou), j, p;
    faltando = faltando || briefing.faltam();
    for (j = i + 1; j < ORDEM_PERGUNTAS.length; j++) {
      p = ORDEM_PERGUNTAS[j]; if (faltando.indexOf(p) >= 0) { return p; }
    }
    for (j = 0; j < i; j++) {
      p = ORDEM_PERGUNTAS[j]; if (faltando.indexOf(p) >= 0) { return p; }
    }
    return faltando[0] || null;
  }
  function projetoVirgem(mem) {
    mem = mem && typeof mem === "object" ? mem : {};
    for (var k in mem) {
      if (mem.hasOwnProperty(k) && k !== "briefing" && k !== "identidade") { return false; }
    }
    return true;
  }
  // linha-resumo da porta permanente: "📋 briefing: formatura · música ✓ · falas ✓ — rever"
  function textoResumo(b) {
    b = b || {};
    var nomes = { formatura: "formatura", festa: "festa", casamento: "casamento", institucional: "institucional" };
    var falas = (b.falasMarcadas && b.falasMarcadas.referencia === "projeto_sem_falas")
      ? "sem falas ✓" : "falas ✓";
    return "📋 briefing: " + (nomes[b.tipoEvento] || b.tipoEvento || "?") +
      " · música ✓ · " + falas + " — rever";
  }
  // Função pura: decide D1/D2 e o texto do chip só com memória + faltam().
  function modelo(mem, estadoBriefing, faltando, naComecar) {
    faltando = faltando instanceof Array ? faltando : [];
    var virgem = projetoVirgem(mem), completo = faltando.length === 0;
    var respondidas = Math.max(0, 3 - faltando.length);
    var adiado = !!(estadoBriefing && estadoBriefing.adiado);
    var podeMostrar = virgem || naComecar === true;
    return {
      virgem: virgem,
      mostrarCartao: podeMostrar && !completo && !adiado,
      mostrarChip: podeMostrar && !completo && adiado,
      // porta permanente (adendo 17/jul): briefing completo NÃO some mais no
      // Começar — vira linha-resumo clicável que reabre o cartão em revisão
      // (o cartão promete "você pode trocar qualquer resposta depois").
      mostrarResumo: naComecar === true && completo,
      respondidas: respondidas,
      textoChip: "📋 briefing " + respondidas + "/3 — reabrir",
      textoResumo: textoResumo(estadoBriefing)
    };
  }
  function toast(msg, tipo) {
    try { if (ui && ui.toast) { ui.toast(msg, tipo || "info"); } }
      catch (e) { try { console.warn("[DECUPA.VIDEO briefing]", msg); } catch (e2) { return; } }
  }
  function tentarAcao(acao, mensagem) {
    try { return acao(); }
    catch (e) {
      toast((e && e.message) || mensagem || "Não consegui guardar essa resposta.", "erro");
      return null;
    }
  }
  function responderMusicaTimeline(aoResponder) {
    Promise.resolve().then(function () { return ponte.evalJsx("editarTrilhaSelecionada", []); }).then(function (raw) {
      var info = ponte.jsonDe(raw);
      if (!info || !info.path) { throw new Error("Selecione um clipe de música na timeline."); }
      info.tipo = "timeline"; info.nome = info.nome || nomeArquivo(info.path);
      var salvo = tentarAcao(function () { return briefing.responder("musica", info); }, "Não consegui salvar a música.");
      if (!salvo) { return; }
      if (aoResponder) { aoResponder(info); }
      render();
    }).catch(function (e) {
      toast((e && e.message) || "Selecione um clipe de música na timeline.", "info");
    });
  }
  function escolherMusicaArquivo(aoResponder) {
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = "audio/*,.wav,.mp3,.aif,.aiff,.m4a"; inp.style.display = "none";
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0], path = f && (f.path || f.name);
      try {
        if (path) {
          var info = { tipo: "arquivo", path: path, nome: f.name || nomeArquivo(path) };
          var salvo = tentarAcao(function () { return briefing.responder("musica", info); }, "Não consegui salvar a música.");
          if (!salvo) { return; }
          if (aoResponder) { aoResponder(info); }
          render();
        }
      } catch (e) { toast((e && e.message) || "Não consegui escolher a música.", "erro"); }
      finally { if (inp.parentNode) { inp.parentNode.removeChild(inp); } }
    });
    document.body.appendChild(inp); inp.click();
  }
  function perguntaCab(numero, texto, pergunta, comDepois) {
    var q = h("div", "bf-q"), qt = h("div", "bf-qt");
    qt.appendChild(h("span", null, numero + " · " + texto));
    if (comDepois) {
      var depois = botao("Agora não", "btn-mini bf-depois");
      depois.addEventListener("click", function () {
        tentarAcao(function () {
          briefing.pular(pergunta); perguntaEmTroca = null;
          perguntaCursor = proximaPergunta(pergunta, briefing.faltam()); render();
        },
          "Não consegui guardar que você vai responder depois.");
      });
      qt.appendChild(depois);
    }
    q.appendChild(qt); return q;
  }
  function perguntaEvento(aoResponder, comDepois) {
    var q = perguntaCab("1", "Que evento é esse?", "tipoEvento", comDepois !== false);
    var op = h("div", "bf-op"), atual = null;
    try { atual = briefing.ler("tipoEvento"); } catch (e) {}
    [["🎓 formatura", "formatura"], ["🎉 festa", "festa"], ["💍 casamento", "casamento"], ["🏢 institucional", "institucional"]]
      .forEach(function (item) {
        var b = botao(item[0], "bf-chip-op" + (atual === item[1] ? " on" : ""));
        b.addEventListener("click", function () {
          tentarAcao(function () {
            briefing.responder("tipoEvento", item[1]);
            perguntaEmTroca = null;
            if (aoResponder) { aoResponder(item[1]); }
            render();
          }, "Não consegui salvar o tipo de evento.");
        });
        op.appendChild(b);
      });
    q.appendChild(op);
    q.appendChild(h("small", null, "escolhe a receita de edição (ritmo de corte, transições, texto) — dá pra trocar depois"));
    return q;
  }
  function perguntaMusica(aoResponder, comDepois) {
    var q = perguntaCab("2", "Qual é a música?", "musica", comDepois !== false);
    var op = h("div", "bf-op"), atual = null;
    try { atual = briefing.ler("musica"); } catch (e) {}
    if (atual && atual.path) {
      var valor = h("span", "bf-resposta", nomeArquivo(atual.path));
      valor.appendChild(h("span", "bf-origem", statusMusica(atual))); op.appendChild(valor);
    }
    var arquivo = botao("📁 escolher arquivo…", "bf-btn");
    arquivo.addEventListener("click", function () { escolherMusicaArquivo(aoResponder); });
    var timeline = botao("usar o clipe selecionado na timeline", "bf-btn");
    timeline.addEventListener("click", function () { responderMusicaTimeline(aoResponder); });
    op.appendChild(arquivo); op.appendChild(timeline); q.appendChild(op);
    q.appendChild(h("small", null, "alimenta a grade de batidas e o Diretor — você não vai precisar apontar de novo"));
    return q;
  }
  function perguntaFalas(aoResponder, comDepois) {
    var q = perguntaCab("3", "Marcar o que é FALA", "falasMarcadas", comDepois !== false);
    var op = h("div", "bf-op"), abrir = botao("Ir para Montar ▸ Fala", "bf-btn cta");
    abrir.addEventListener("click", function () {
      tentarAcao(function () {
        if (VIBE.nav && VIBE.nav.irMontarFala) { VIBE.nav.irMontarFala(); }
        else { toast("Abra Montar ▸ Fala para marcar os arquivos.", "info"); }
      }, "Não consegui abrir Montar ▸ Fala.");
    });
    var sem = botao("Este projeto não tem falas", "bf-btn");
    sem.addEventListener("click", function () {
      tentarAcao(function () {
        briefing.semFalas(); perguntaEmTroca = null; perguntaCursor = null;
        if (aoResponder) { aoResponder(); }
        render();
      }, "Não consegui salvar que este projeto não tem falas.");
    });
    op.appendChild(abrir); op.appendChild(sem); q.appendChild(op);
    q.appendChild(h("small", null, "leva ao único lugar que marca os arquivos e mostra a transcrição"));
    return q;
  }
  function resumoResposta(pergunta, b) {
    var nomes = { formatura: "formatura", festa: "festa", casamento: "casamento", institucional: "institucional" };
    var texto = pergunta === "tipoEvento" ? "Evento: " + (nomes[b.tipoEvento] || b.tipoEvento) :
      pergunta === "musica" ? "Música: " + statusMusica(b.musica) :
      (b.falasMarcadas && b.falasMarcadas.referencia === "projeto_sem_falas" ?
        "Falas: projeto sem falas" : "Falas: marcadas");
    var linha = h("div", "bf-resumo-resposta bf-ajuste");
    linha.appendChild(h("span", null, texto + " · "));
    var trocar = botao("trocar", "btn-mini");
    trocar.addEventListener("click", function () { perguntaEmTroca = pergunta; render(); });
    linha.appendChild(trocar);
    return linha;
  }
  function montarCartao(revisao) {
    var card = h("section", "bf"), cab = h("div", "bf-cab");
    cab.appendChild(h("span", "bf-t", revisao
      ? "Briefing do projeto — rever respostas" : "Preparar projeto — 1 minuto"));
    if (revisao) {
      var fechar = botao("fechar", "btn-mini bf-pular");
      fechar.addEventListener("click", function () {
        emRevisao = false; perguntaEmTroca = null; perguntaCursor = null; render();
      });
      cab.appendChild(fechar);
    } else {
      var adiar = botao("Responder depois", "btn-mini bf-pular");
      adiar.addEventListener("click", function () {
        tentarAcao(function () { briefing.adiar(); perguntaEmTroca = null; render(); },
          "Não consegui guardar o briefing para depois.");
      });
      cab.appendChild(adiar);
    }
    card.appendChild(cab);
    var sub = h("div", "bf-sub");
    sub.textContent = revisao
      ? "Troque o que quiser — a resposta vale para todo o plugin."
      : "Uma pergunta por vez. Você pode trocar qualquer resposta depois.";
    card.appendChild(sub);
    var b = briefing.ler(), faltando = briefing.faltam(), atual = perguntaEmTroca || perguntaCursor || faltando[0];
    if (b.tipoEvento && atual !== "tipoEvento") { card.appendChild(resumoResposta("tipoEvento", b)); }
    if (b.musica && atual !== "musica") { card.appendChild(resumoResposta("musica", b)); }
    if (b.falasMarcadas && atual !== "falasMarcadas") { card.appendChild(resumoResposta("falasMarcadas", b)); }
    var terminou = function () { perguntaEmTroca = null; perguntaCursor = null; };
    if (atual === "tipoEvento") { card.appendChild(perguntaEvento(terminou, true)); }
    else if (atual === "musica") { card.appendChild(perguntaMusica(terminou, true)); }
    else if (atual === "falasMarcadas") { card.appendChild(perguntaFalas(terminou, true)); }
    card.appendChild(h("div", "bf-pe", "As respostas ficam salvas neste projeto."));
    return card;
  }
  function montarChip(m) {
    var linha = h("div", "bf-chip-linha"), chip = botao(m.textoChip, "bf-chip");
    chip.addEventListener("click", function () {
      tentarAcao(function () { briefing.adiar(false); perguntaCursor = null; render(); }, "Não consegui reabrir o briefing.");
    });
    linha.appendChild(chip); return linha;
  }
  // porta permanente: com o briefing completo o cartão não some — vira esta
  // linha compacta; "rever" reabre o cartão em modo revisão (trocar respostas).
  function montarResumo(m) {
    var linha = h("div", "bf-chip-linha"), chip = botao(m.textoResumo, "bf-chip");
    chip.addEventListener("click", function () { emRevisao = true; render(); });
    linha.appendChild(chip); return linha;
  }
  function render() {
    // Cartão/chip/resumo DESLIGADOS (decisão do editor 31/07 — conflito 10 da
    // auditoria de 29/07: ele nunca usa e o cartão só poluía o Começar). O
    // módulo continua vivo: briefing.js segue a fonte única e as perguntas
    // (fala/música/evento) continuam INLINE nos pontos de uso, via
    // perguntaFalas/perguntaMusica/perguntaEvento. Religar é voltar a montar
    // cartao/chip/resumo aqui — modelo() segue puro e testado pra isso.
    if (!host) { return; }
    host.innerHTML = "";
    host.className = "bf-host hidden";
  }
  function projetoPronto() { projetoResolvido = true; render(); }
  function el() {
    if (!host) { host = h("div", "bf-host hidden"); }
    render(); return host;
  }

  VIBE.briefingUI = {
    el: el, render: render, projetoPronto: projetoPronto, modelo: modelo, projetoVirgem: projetoVirgem,
    perguntaEvento: perguntaEvento, perguntaMusica: perguntaMusica, perguntaFalas: perguntaFalas
  };
})();
