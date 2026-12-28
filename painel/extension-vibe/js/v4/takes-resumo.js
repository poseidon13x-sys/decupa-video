/* DECUPA.VIDEO v4 — takes-resumo.js
   Sub-aba «Resumo do evento» dentro da aba Takes.

   O editor abre um projeto com 300 takes decupados e não faz ideia do que é o
   material. Esta sub-aba mostra uma interpretação escrita pela IA a partir do
   que a decupagem JÁ viu (nenhuma passada de visão nova, custo de imagem zero)
   — o que aconteceu, em ordem, com citações que apontam para takes de verdade.

   Spec: docs/ux-produzir/FEATURE-RESUMO-EVENTO.md §7 (e a EMENDA do §9).

   Três coisas que este módulo NÃO faz, de propósito:
     - não dispara sozinho no meio da decupagem (emenda da decisão 26.d): quem
       gera é o botão do editor, e mais nada;
     - não bloqueia nada: sem takes, sem chave de IA ou com a IA fora do ar, a
       aba Takes continua funcionando igual — os 7 estados são anúncio ou
       sugestão, nunca porteiro (decisão 20);
     - não reescreve a aba Takes: a única costura de produção lá é
       VIBE.views.takes.buscarPorFonte(src), que a citação clicável usa.

   O motor é brain/resumo_evento_cli.py, que sai SEMPRE com código 0 e diz o
   que aconteceu no RESUMO da última linha — quem decide o que mostrar é aqui. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PASTA_ANALISE = "analise";           // já herda backup e migração do projeto
  var ARQUIVO_JSON = "resumo-evento.json";
  var CHAVE_IA = "OPENROUTER_API_KEY";     // a mesma chave do Diretor

  // ---------------------------------------------------------------- DOM enxuto
  // Mesmo espírito do som-ui.js: o módulo monta os próprios elementos por
  // textContent (dado de LLM nunca entra por innerHTML sem passar pelo
  // renderizador, que escapa antes de qualquer coisa).
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = String(conteudo); }
    return e;
  }
  function botao(rotulo, classe, aoClicar) {
    var b = el("button", classe, rotulo);
    b.type = "button";
    if (aoClicar) {
      b.addEventListener("click", function () {
        try { aoClicar(); } catch (e) {}
      });
    }
    return b;
  }
  function chamar(fn, arg) {
    if (typeof fn !== "function") { return false; }
    try { fn(arg); } catch (e) {}
    return true;
  }
  function toast(mensagem, tipo) {
    try {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, tipo || "info"); }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- estilo .tkr-
  // Só tokens que já existem no único :root do painel (v4.css). O chip de
  // citação e as sub-abas são a receita exata do .som-modo.on — teal já é o
  // acento da aba Takes, nenhuma cor nova entra no painel.
  function injetarCss() {
    if (!document.getElementById || document.getElementById("tkr-css")) { return; }
    var s = document.createElement("style");
    s.id = "tkr-css";
    s.textContent = [
      // três ou mais sub-abas (Takes · Resumo · FALAS) cabem numa linha só:
      // o .som-modos nasceu com duas colunas fixas
      ".tkr-subabas{margin:0 0 9px;grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:1fr;}",
      ".tkr-conta{color:var(--mut);font-weight:600;}",
      ".tkr-host{margin-bottom:10px;}",
      /* wp10: com uma sub-aba registrada aberta (FALAS), TUDO da aba Takes que
         mora no mesmo corpo some — inclusive o que a Takes pendura DEPOIS de
         montarSubAba (busca, filtros, grid, rodapé fixo). mostrarIrmaos só
         alcança quem já existia no clique; a classe no corpo alcança todos. */
      ".tkr-so-subaba>*:not(.tkr-subabas):not(.tkr-host){display:none!important;}",
      ".tkr-doc{background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio);",
      "  padding:10px 11px;color:var(--txt);font-size:12px;line-height:1.55;}",
      ".tkr-doc h3{color:var(--txt-tit);font-size:13px;font-weight:800;margin:0 0 4px;}",
      ".tkr-doc h4{color:var(--txt-tit);font-size:12px;font-weight:750;margin:12px 0 5px;",
      "  padding-top:8px;border-top:1px solid var(--linha2);}",
      ".tkr-doc h4:first-of-type{border-top:0;padding-top:0;margin-top:7px;}",
      ".tkr-doc h5{color:var(--txt);font-size:11.5px;font-weight:700;margin:9px 0 4px;}",
      ".tkr-doc p{margin:0 0 7px;}",
      ".tkr-doc ul,.tkr-doc ol{margin:0 0 7px;padding-left:15px;}",
      ".tkr-doc li{margin:0 0 5px;}",
      ".tkr-doc blockquote{margin:0 0 9px;padding:2px 0 2px 8px;color:var(--mut2);font-size:10.5px;",
      "  border-left:2px solid rgba(var(--rgb-tea),.4);}",
      ".tkr-doc code{font-family:var(--mono);font-size:11px;color:var(--cor-tea2);}",
      ".tkr-doc strong{color:var(--txt-tit);}",
      ".tkr-doc hr{border:0;border-top:1px solid var(--linha2);margin:11px 0 7px;}",
      /* o rodapé de proveniência é sempre o parágrafo logo depois do --- */
      ".tkr-doc hr+p{color:var(--mut);font-size:10px;line-height:1.45;}",
      ".tkr-doc hr+p em{font-style:italic;}",
      ".tkr-cit{display:inline-block;border:1px solid rgba(var(--rgb-tea),.42);",
      "  background:rgba(var(--rgb-tea),.1);color:var(--cor-tea2);border-radius:5px;",
      "  padding:0 5px;margin:0 1px;font-family:var(--mono);font-size:10px;font-weight:700;",
      "  white-space:nowrap;cursor:pointer;}",
      ".tkr-cit:hover{background:rgba(var(--rgb-tea),.2);}",
      ".tkr-cartao{background:var(--bg2);border:1px solid var(--linha2);border-radius:var(--raio);",
      "  padding:11px 12px;}",
      ".tkr-cartao-t{color:var(--txt-tit);font-size:11.5px;font-weight:750;margin-bottom:3px;}",
      ".tkr-cartao-d{color:var(--mut2);font-size:10.5px;line-height:1.5;}",
      ".tkr-cartao.ruim .tkr-cartao-t{color:#ff9c8a;}",
      ".tkr-acoes{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px;}",
      ".tkr-acervo{margin:0 0 9px;padding:8px 9px;border:1px solid var(--linha2);border-radius:var(--raio);}",
      ".tkr-acervo-t{color:var(--txt-tit);font-size:11px;font-weight:750;}",
      ".tkr-acervo-d{color:var(--mut);font-size:10px;line-height:1.4;margin-top:2px;}",
      ".tkr-acervo-lista{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;}",
      ".tkr-acervo-btn{border:1px solid var(--linha2);background:var(--bg2);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:4px 8px;font:inherit;font-size:10px;cursor:pointer;}",
      ".tkr-acervo-btn.on{border-color:var(--cor-tea);color:var(--cor-tea2);background:rgba(var(--rgb-tea),.1);}",
      ".tkr-cta{width:100%;justify-content:center;}",
      /* faixa de sugestão: o roxo do padrão de sugestão dos mockups do estudo */
      ".tkr-sug{border:1px solid rgba(var(--rgb-vio),.55);background:rgba(var(--rgb-vio),.08);",
      "  border-radius:8px;padding:7px 9px;margin:0 0 8px;color:var(--txt);font-size:11px;",
      "  line-height:1.45;}",
      ".tkr-sug .tkr-acoes{margin-top:6px;}",
      ".tkr-prog{height:5px;border-radius:3px;background:var(--linha2);overflow:hidden;margin:8px 0 0;}",
      ".tkr-prog-fita{display:block;height:100%;background:linear-gradient(90deg,var(--cor-tea),var(--cor-tea2));}",
      /* Fala 2.0 (mockup v3, momento 3): a linha da fonte da fala, «Quem disse
         o quê» com a miniatura do take e «Por tema» com a pilha de rostos.
         Montados pelo CÓDIGO a partir do .json (textContent), nunca pelo md. */
      ".tkr-md-resto>h4:first-of-type,.tkr-doc .tkr-sec>h4{border-top:1px solid var(--linha2);",
      "  padding-top:8px;margin-top:12px;}",
      ".tkr-fonte{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;margin:6px 0 8px;",
      "  padding:8px 10px;border-radius:var(--raio);background:var(--bg3,var(--bg2));",
      "  border:1px solid var(--linha2);color:var(--mut);font-size:11px;line-height:1.4;}",
      ".tkr-fonte-ok{font-weight:700;color:var(--cor-tea2);}",
      ".tkr-fonte b{font-weight:600;color:var(--txt);}",
      ".tkr-mono{font-family:var(--mono);font-variant-numeric:tabular-nums;}",
      ".tkr-fonte .tkr-acoes{margin:0 0 0 auto;gap:4px;}",
      ".tkr-doc .tkr-quem-lista,.tkr-doc .tkr-temas{list-style:none;margin:0 -6px 7px;padding:0;display:grid;gap:2px;}",
      ".tkr-doc .tkr-quem-lista li,.tkr-doc .tkr-temas li{margin:0;}",
      ".tkr-quem{display:grid;grid-template-columns:56px minmax(0,1fr) auto;align-items:center;gap:12px;",
      "  width:100%;padding:6px;border:0;border-radius:8px;background:transparent;color:inherit;",
      "  font:inherit;text-align:left;cursor:pointer;}",
      ".tkr-quem:hover{background:var(--bg3,rgba(255,255,255,.04));}",
      ".tkr-quem-f{display:block;min-width:0;font-size:12px;line-height:1.4;color:var(--txt-tit);}",
      ".tkr-quem-f small{display:block;margin-top:2px;font-size:10px;color:var(--mut);}",
      ".tkr-chev{font-size:15px;line-height:1;color:var(--mut2);}",
      ".tkr-quem-mais{color:var(--mut);font-size:10px;margin:0 0 7px;}",
      ".tkr-th,.tkr-av{--h:210;--s:8%;display:inline-grid;place-items:center;flex:none;overflow:hidden;",
      "  color:rgba(255,255,255,.9);font-weight:700;line-height:1;text-shadow:0 1px 2px rgba(0,0,0,.45);",
      "  background:linear-gradient(155deg,hsl(var(--h),var(--s),38%),hsl(var(--h),var(--s),15%));",
      "  box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);}",
      ".tkr-th{width:56px;aspect-ratio:16/9;border-radius:5px;font-size:10px;letter-spacing:.06em;}",
      ".tkr-av{width:18px;height:18px;border-radius:50%;font-size:7.5px;}",
      ".tkr-com-quadro{background-color:#000;background-repeat:no-repeat;}",
      /* wp11: take em pé/quadrado = caixa escura + a célula inteira dentro, sem esticar */
      ".tkr-th.tkr-vert,.tkr-av.tkr-vert{position:relative;background:#0c0c0f;}",
      ".tkr-quadro{position:absolute;top:0;bottom:0;left:50%;transform:translateX(-50%);display:grid;",
      "  place-items:center;height:100%;max-width:100%;pointer-events:none;",
      "  background:linear-gradient(155deg,hsl(var(--h),var(--s),38%),hsl(var(--h),var(--s),15%));}",
      ".tkr-quadro.tkr-com-quadro{background-color:#000;background-repeat:no-repeat;}",
      ".tkr-cor-0{--h:212;--s:30%}.tkr-cor-1{--h:322;--s:24%}.tkr-cor-2{--h:30;--s:34%}",
      ".tkr-cor-3{--h:152;--s:24%}.tkr-cor-4{--h:266;--s:24%}.tkr-cor-5{--h:188;--s:30%}",
      ".tkr-cor-6{--h:6;--s:30%}.tkr-cor-7{--h:50;--s:30%}",
      ".tkr-doc .tkr-temas{gap:8px;margin:0 0 7px;}",
      ".tkr-temas li{display:grid;grid-template-columns:minmax(0,11.5em) minmax(0,1fr);align-items:center;",
      "  gap:4px 12px;font-size:11.5px;}",
      ".tkr-tema{font-weight:600;color:var(--txt);}",
      ".tkr-gente{display:inline-flex;align-items:center;gap:8px;min-width:0;font-size:10.5px;color:var(--mut);}",
      ".tkr-pilha{display:inline-flex;flex:none;gap:4px;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // ================================================================ markdown
  // Subconjunto pequeno de propósito (§7.3). A ORDEM é contrato de segurança:
  // escapar & < > " ANTES de qualquer transformação. O texto vem de uma IA
  // escrevendo em cima de transcrição de gente falando — entrada não confiável
  // num painel CEP com Node ligado. O que o renderizador não conhece (tabela,
  // imagem, HTML, link http) não vira tag: cai para parágrafo ou texto puro.
  // A crase e o marcador interno nascem de String.fromCharCode: o painel é ES5
  // estrito e o gate proíbe a crase dentro do arquivo. O marcador é um
  // caractere de controle que o escape tira da entrada — ninguém forja um.
  var CRASE = String.fromCharCode(96);
  var MARCA = String.fromCharCode(1);
  var RE_CODIGO = new RegExp(CRASE + "([^" + CRASE + "\\n]+)" + CRASE, "g");
  var RE_FORTE = /\*\*([^*\n]+)\*\*/g;
  var RE_ITALICO_A = /(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g;
  var RE_ITALICO_B = /(^|[^_\w])_([^_\n]+)_(?![_\w])/g;
  var RE_LINK = /\[([^\]\n]*)\]\(([^)\n]*)\)/g;
  var RE_MARCA = new RegExp(MARCA + "(\\d+)" + MARCA, "g");
  var RE_TITULO = /^(#{1,6})\s+(.*)$/;
  var RE_LINHA = /^(?:-{3,}|\*{3,}|_{3,})$/;
  var RE_ITEM = /^[-*+]\s+(.*)$/;
  var RE_ITEM_NUM = /^\d+[.)]\s+(.*)$/;
  var RE_CITACAO_BLOCO = /^&gt;\s?/;      // o marcador ">" já chega escapado
  // id de trecho do livro (brain/falas/ids.py: "<fonte>.<hash>.<ordinal>")
  var RE_TRECHO = /^[A-Za-z0-9][A-Za-z0-9._:\-]{0,159}$/;

  function escapar(txt) {
    return String(txt == null ? "" : txt)
      .split(MARCA).join(" ")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function enfeitar(txt) {
    var t = String(txt == null ? "" : txt);
    t = t.replace(RE_CODIGO, "<code>$1</code>");
    t = t.replace(RE_FORTE, "<strong>$1</strong>");
    // o cerco de \w dos dois lados evita que nome de arquivo (C_01_A) vire itálico
    t = t.replace(RE_ITALICO_A, "$1<em>$2</em>");
    t = t.replace(RE_ITALICO_B, "$1<em>$2</em>");
    return t;
  }

  // [texto](take:REF) vira BOTÃO (não âncora: não há para onde navegar).
  // Link http vira texto puro — link externo clicável dentro do CEP é footgun.
  // A citação sai de cena antes das ênfases para o REF chegar inteiro no
  // data-src, e volta depois.
  function inline(txt) {
    var guardados = [];
    var t = String(txt == null ? "" : txt).replace(RE_LINK, function (todo, rotulo, destino) {
      var alvo = String(destino || ""), html;
      if (/^take:/i.test(alvo)) {
        // data-btn é o crachá que o painel já usa para botão nascido de HTML
        // com clique delegado (mesmo par de fluxo.js: data-btn + closest)
        html = '<button type="button" class="tkr-cit" data-btn="citacao" data-src="' +
          alvo.replace(/^take:/i, "") + '">' + enfeitar(rotulo) + '</button>';
      } else if (/^fala:/i.test(alvo) && RE_TRECHO.test(alvo.replace(/^fala:/i, ""))) {
        // Fala 2.0: [Pessoa · 0:12](fala:<trechoId>) abre o trecho na FALAS.
        // O id passa pela régua RE_TRECHO (letras, dígitos, . _ : -) — id que
        // não é id vira texto puro, e nada do destino chega cru no atributo.
        html = '<button type="button" class="tkr-cit tkr-cit-fala" data-btn="fala" data-trecho="' +
          alvo.replace(/^fala:/i, "") + '">' + enfeitar(rotulo) + '</button>';
      } else {
        html = enfeitar(rotulo);
      }
      guardados.push(html);
      return MARCA + (guardados.length - 1) + MARCA;
    });
    t = enfeitar(t);
    return t.replace(RE_MARCA, function (todo, i) {
      var pronto = guardados[Number(i)];
      return pronto == null ? todo : pronto;
    });
  }

  function mdParaHtml(md) {
    var linhas = escapar(md).split(/\r?\n/);
    var saida = [], acumulado = [], tipo = "", i, linha, achado, nivel;

    function fechar() {
      if (!acumulado.length) { tipo = ""; return; }
      if (tipo === "ul" || tipo === "ol") {
        saida.push("<" + tipo + ">" + acumulado.join("") + "</" + tipo + ">");
      } else if (tipo === "quote") {
        saida.push("<blockquote>" + inline(acumulado.join(" ")) + "</blockquote>");
      } else {
        saida.push("<p>" + inline(acumulado.join(" ")) + "</p>");
      }
      acumulado = [];
      tipo = "";
    }
    function juntar(novoTipo, pedaco) {
      if (tipo !== novoTipo) { fechar(); tipo = novoTipo; }
      acumulado.push(pedaco);
    }

    for (i = 0; i < linhas.length; i++) {
      linha = String(linhas[i]).replace(/^\s+|\s+$/g, "");
      if (!linha) { fechar(); continue; }
      if (RE_LINHA.test(linha)) { fechar(); saida.push("<hr>"); continue; }
      achado = RE_TITULO.exec(linha);
      if (achado) {
        fechar();
        // rebaixados: h1 num painel de 380px é ruído. Mais fundo que ### para em h5.
        nivel = Math.min(achado[1].length, 3) + 2;
        saida.push("<h" + nivel + ">" + inline(achado[2]) + "</h" + nivel + ">");
        continue;
      }
      if (RE_CITACAO_BLOCO.test(linha)) {
        juntar("quote", linha.replace(RE_CITACAO_BLOCO, ""));
        continue;
      }
      achado = RE_ITEM.exec(linha);
      if (achado) { juntar("ul", "<li>" + inline(achado[1]) + "</li>"); continue; }
      achado = RE_ITEM_NUM.exec(linha);
      if (achado) { juntar("ol", "<li>" + inline(achado[1]) + "</li>"); continue; }
      juntar("p", linha);
    }
    fechar();
    return saida.join("");
  }

  // ================================================================ assinatura
  // O .json guarda a assinatura do material: a lista de "<src>@<in com 1
  // decimal>" — a mesma identidade de take que o motor usa. O painel monta a
  // mesma lista com os takes que tem em memória e conta quantos são NOVOS.
  //
  // Só conta novidade: a aba mostra um recorte (os acervos marcados) e o motor
  // lê o projeto inteiro, então take que sumiu do recorte não pode virar
  // sugestão fantasma. Fala e descartados ficam de fora porque o motor não os
  // lê — contá-los deixaria a sugestão 💡 acesa para sempre.
  function ehDoResumo(t) {
    return !!t && t.origem !== "fala" && t.pilha !== "lixo";
  }
  function takesDoResumo(takes) {
    var lista = [], i;
    takes = takes || [];
    for (i = 0; i < takes.length; i++) {
      if (ehDoResumo(takes[i])) { lista.push(takes[i]); }
    }
    return lista;
  }
  function chaveDoTake(t) {
    return String((t && t.src) || "") + "@" + (Number(t && t["in"]) || 0).toFixed(1);
  }
  function novidades(assinatura, takes) {
    var vistos = {}, lista, i, chave, nome, novos = 0, acervos = [];
    assinatura = assinatura || [];
    // resumo gravado sem a lista (schema antigo ou .json editado à mão): o
    // painel não tem como saber o que ele viu, então NÃO sugere nada. Chutar
    // «68 takes novos» em cima de nada seria mentira.
    if (!assinatura.length) { return { novos: 0, acervos: [] }; }
    for (i = 0; i < assinatura.length; i++) { vistos[String(assinatura[i])] = 1; }
    lista = takesDoResumo(takes);
    for (i = 0; i < lista.length; i++) {
      chave = chaveDoTake(lista[i]);
      if (vistos[chave]) { continue; }
      novos++;
      nome = String(lista[i].evento || "").replace(/^\s+|\s+$/g, "");
      if (nome && acervos.indexOf(nome) < 0) { acervos.push(nome); }
    }
    return { novos: novos, acervos: acervos };
  }
  function novosDesde(assinatura, takes) {
    return novidades(assinatura, takes).novos;
  }

  // ------------------------------------------------------- o material no disco
  // A etapa 7 da aba Produzir precisa enxergar os takes SEM a aba Takes montada
  // (a lista em RAM é da view). Este leitor espelha coletar() do CLI
  // (brain/resumo_evento_cli.py:220-246): o mapa mem.acervos ({nome: manifest},
  // brain/acervos.py::ler_mapa) e, sem ele, o legado mem.decupagens.movimento ->
  // DECUPADO_OURO_manifest.json. Cada registro sai só com {src, in, evento} —
  // SEM origem/pilha DE PROPÓSITO: o motor lê os manifests inteiros (fichas_de),
  // e o filtro ehDoResumo existe pra lista em RAM da aba Takes (que mistura
  // origem «fala» e pilha «lixo»). Copiar pilha pra cá reativaria o filtro por
  // acidente e a conta de «novos» nunca fecharia (risco R4). A identidade segue
  // a receita do CLI ("%s@%.1f" ~ src@in.toFixed(1)) com UMA fresta conhecida:
  // no empate exato de .25 o Python arredonda pra baixo (half-even) e o
  // toFixed pra cima — um take com in assim pode acender um «novo» fantasma
  // que regerar não apaga (pendência 3 do roteiro F4.7; alinhar é fatia própria).
  function ehAbsoluto(caminho) {
    return /^([A-Za-z]:[\\\/]|\\\\|\/)/.test(String(caminho || ""));
  }
  function caminhoNoProjeto(env, pasta, caminho) {
    caminho = String(caminho || "");
    return ehAbsoluto(caminho) ? caminho : env.join(String(pasta), caminho);
  }
  function lerJson(env, caminho) {
    var dado;
    try {
      if (!env.fs.existsSync(caminho)) { return null; }
      dado = JSON.parse(env.fs.readFileSync(caminho, "utf8"));
    } catch (e) { return null; }
    return (dado && typeof dado === "object") ? dado : null;
  }
  function manifestosDoProjeto(pasta) {
    var env = VIBE.env, mem = null, mapa, lista = [], nome, alvo, candidatos, i, caminho;
    if (!pasta || !env || !env.fs || !env.join) { return []; }
    try {
      mem = (VIBE.ponte && VIBE.ponte.lerMemoria) ? VIBE.ponte.lerMemoria() : null;
    } catch (e) { mem = null; }
    mapa = (mem && mem.acervos && typeof mem.acervos === "object") ? mem.acervos : {};
    for (nome in mapa) {
      if (!Object.prototype.hasOwnProperty.call(mapa, nome)) { continue; }
      lista.push({ nome: String(nome), caminho: caminhoNoProjeto(env, pasta, mapa[nome]) });
    }
    if (!lista.length) {
      alvo = (mem && mem.decupagens) ? mem.decupagens.movimento : "";
      candidatos = [alvo, "DECUPADO_OURO_manifest.json"];
      for (i = 0; i < candidatos.length; i++) {
        if (!candidatos[i]) { continue; }
        caminho = caminhoNoProjeto(env, pasta, candidatos[i]);
        try {
          if (env.fs.existsSync(caminho)) { lista.push({ nome: "", caminho: caminho }); break; }
        } catch (eLegado) {}
      }
    }
    return lista;
  }
  function takesNoDisco(pasta, acervo) {
    var arquivos = manifestosDoProjeto(pasta), env = VIBE.env;
    var saida = [], i, j, manifesto, takes, t, src, nome;
    for (i = 0; i < arquivos.length; i++) {
      if (acervo && String(arquivos[i].nome) !== String(acervo)) { continue; }
      manifesto = lerJson(env, arquivos[i].caminho);
      if (!manifesto) { continue; }
      // o nome de exibição do evento: acervo_nome do manifesto e, sem ele, a
      // chave do mapa — a mesma precedência de _nome_do_acervo do CLI
      nome = String(manifesto.acervo_nome || "").replace(/^\s+|\s+$/g, "") ||
        arquivos[i].nome;
      takes = (manifesto.takes instanceof Array) ? manifesto.takes : [];
      for (j = 0; j < takes.length; j++) {
        t = takes[j];
        if (!t || typeof t !== "object") { continue; }
        src = String(t.src || t.fonteId || "");
        if (!src) { continue; }
        saida.push({ src: src, "in": Number(t["in"]) || 0, evento: nome });
      }
    }
    return saida;
  }

  function idDoManifesto(caminho) {
    var base = String(caminho || "").replace(/\\/g, "/").split("/").pop();
    return base.replace(/\.json$/i, "");
  }
  function acervosDaPasta(pasta) {
    var lista = manifestosDoProjeto(pasta), out = [], i;
    for (i = 0; i < lista.length; i++) {
      out.push({ nome: String(lista[i].nome || "Acervo legado"),
        id: idDoManifesto(lista[i].caminho), caminho: String(lista[i].caminho || "") });
    }
    return out;
  }
  function caminhoResumo(pasta, acervo) {
    var env = VIBE.env, lista, i, base;
    if (!env || !env.join) { return ""; }
    if (!acervo) {
      return env.join(env.join(String(pasta), PASTA_ANALISE), ARQUIVO_JSON);
    }
    lista = acervosDaPasta(pasta);
    for (i = 0; i < lista.length; i++) {
      if (lista[i].nome === String(acervo)) {
        base = env.join(env.join(env.join(String(pasta), PASTA_ANALISE), "acervos"),
          lista[i].id);
        return env.join(base, ARQUIVO_JSON);
      }
    }
    return "";
  }

  // ======================================================= a fala do livro
  // Fala 2.0 (F4): o motor lê a fala do LIVRO de falas (--fala-livro, contrato
  // do M4 em brain/resumo_evento_cli.py). O painel só decide QUAL fonte pedir
  // e compara a assinatura das escolhidas; quem lê e cita é o motor.
  var FONTES_FALA = ["acervo", "escolhidos", "nenhuma"];
  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function aparar(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, ""); }
  // 56 -> "0:56"; 72 -> "1:12"; 3725 -> "1:02:05" (a mesma régua do motor)
  function fmtMinSeg(s) {
    var total = Math.max(0, Math.round(Number(s) || 0));
    var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), r = total % 60;
    function dois(n) { return (n < 10 ? "0" : "") + n; }
    return h ? h + ":" + dois(m) + ":" + dois(r) : m + ":" + dois(r);
  }
  function entradasDoLivro(pasta) {
    var L = VIBE.livroFalas, lista;
    if (!pasta || !L || typeof L.entradas !== "function") { return []; }
    try { lista = L.entradas(pasta); } catch (e) { lista = []; }
    return ehLista(lista) ? lista : [];
  }
  function temEntradaDoAcervo(entradas, acervo) {
    var i;
    if (!acervo) { return entradas.length > 0; }
    for (i = 0; i < entradas.length; i++) {
      if (entradas[i] && aparar(entradas[i].acervo) === aparar(acervo)) { return true; }
    }
    return false;
  }
  // O retrato do livro que a tela precisa: se há livro, se há entrada deste
  // acervo, quantas falas escolhidas (e quanto tempo útil) e a assinatura
  // delas NA ORDEM DO LIVRO — a mesma receita de assinatura_fala() do motor:
  // "<trechoId>@<hashTexto(texto efetivo)>", só as de texto efetivo não vazio,
  // sem repetir trecho. Sem hashTexto a assinatura fica null (nada a comparar).
  function livroDoResumo(pasta, acervo) {
    var L = VIBE.livroFalas, F = VIBE.falaCompleta, ents = entradasDoLivro(pasta);
    var out = { temLivro: ents.length > 0, temAcervo: temEntradaDoAcervo(ents, acervo),
      n: 0, util_s: 0, assinatura: null };
    var esc = [], vistos = {}, i, t, txt, marcas = [], hash = !!(F && typeof F.hashTexto === "function");
    if (!out.temLivro || typeof L.escolhidos !== "function") { return out; }
    try { esc = L.escolhidos(null, pasta) || []; } catch (e) { esc = []; }
    for (i = 0; i < esc.length; i++) {
      t = esc[i];
      if (!t || !t.id || vistos[t.id]) { continue; }
      txt = aparar(t.textoEfetivo);
      if (!txt) { continue; }
      vistos[t.id] = 1;
      out.n++;
      out.util_s += Number(t.duracaoAposCortes) || 0;
      if (hash) { marcas.push(String(t.id) + "@" + F.hashTexto(txt)); }
    }
    out.util_s = Math.round(out.util_s * 1000) / 1000;
    out.assinatura = hash ? marcas : null;
    return out;
  }
  // Sem opção explícita: o resumo que já está no disco manda (refazer não troca
  // a fonte por baixo do editor); senão, «acervo» quando o livro tem entrada
  // deste acervo; sem livro, "" = o pedido de sempre (legado byte a byte).
  function modoPadrao(pasta, acervo) {
    var ents = entradasDoLivro(pasta), anterior, fonte;
    if (!ents.length) { return ""; }
    anterior = ler(pasta, acervo);
    fonte = String((anterior && anterior.fala_fonte) || "");
    if (fonte === "escolhidos" || fonte === "nenhuma") { return fonte; }
    return temEntradaDoAcervo(ents, acervo) ? "acervo" : "";
  }
  function modoDoPedido(pasta, acervo, opcoes) {
    var pedido;
    if (opcoes && Object.prototype.hasOwnProperty.call(opcoes, "falaLivro")) {
      pedido = String(opcoes.falaLivro == null ? "" : opcoes.falaLivro);
      return FONTES_FALA.indexOf(pedido) >= 0 ? pedido : "";
    }
    return modoPadrao(pasta, acervo);
  }
  // A faixa «as falas escolhidas mudaram» só acende com as DUAS listas na mão:
  // resumo sem fala_assinatura (antigo) ou livro sem hash não viram sugestão.
  function falasMudaram(dados, livro) {
    if (!dados || dados.fala_fonte !== "escolhidos") { return false; }
    if (!ehLista(dados.fala_assinatura) || !livro || !livro.temLivro || !ehLista(livro.assinatura)) {
      return false;
    }
    return dados.fala_assinatura.join("|") !== livro.assinatura.join("|");
  }
  function idsDaAssinatura(lista) {
    var out = [], i;
    for (i = 0; i < (ehLista(lista) ? lista.length : 0); i++) {
      out.push(String(lista[i]).split("@")[0]);
    }
    return out;
  }
  // «as 8 do roteiro aprovado»: as escolhidas deste resumo são, na mesma
  // ordem, os blocos da aprovada.json mais recente (falas/narrativas/<id>/,
  // contrato da conversa). Qualquer diferença = «as N escolhidas», sem enfeite.
  function roteiroAprovado(pasta, dados) {
    var N = VIBE.falasNarrativa, env = VIBE.env, ids = idsDaAssinatura(dados && dados.fala_assinatura);
    var lista = [], melhor = null, i, dado, blocos, deles = [], raiz;
    if (!ids.length || !pasta || !N || typeof N.listar !== "function" || !env || !env.join || !env.fs) {
      return false;
    }
    try { lista = N.listar(pasta) || []; } catch (e) { lista = []; }
    for (i = 0; i < lista.length; i++) {
      if (lista[i] && lista[i].aprovadaEm && lista[i].id &&
          (!melhor || String(lista[i].aprovadaEm) > String(melhor.aprovadaEm))) { melhor = lista[i]; }
    }
    if (!melhor) { return false; }
    raiz = env.join(env.join(String(pasta), "falas"), "narrativas");
    dado = lerJson(env, env.join(env.join(raiz, String(melhor.id)), "aprovada.json"));
    blocos = (dado && ehLista(dado.blocos)) ? dado.blocos.slice(0) : [];
    blocos.sort(function (a, b) {
      var oa = Number(a && a.ordem), ob = Number(b && b.ordem);
      return (isFinite(oa) && isFinite(ob)) ? oa - ob : 0;
    });
    for (i = 0; i < blocos.length; i++) {
      if (blocos[i]) { deles.push(String(blocos[i].trechoId || blocos[i].trecho_id || "")); }
    }
    return deles.length > 0 && deles.join("|") === ids.join("|");
  }

  // ================================================================ os 7 estados
  // Nenhum deles bloqueia coisa alguma na aba Takes (decisão 2 + decisão 20).
  function estado(ctx) {
    ctx = ctx || {};
    var dados = ctx.dados;
    var temResumo = !!(dados && dados.md);
    if (ctx.gerando) { return "gerando"; }
    if (ctx.semChave) { return "sem-chave"; }      // a tentativa voltou sem chave
    if (ctx.erro) { return "falhou"; }
    if (!temResumo) {
      if (!takesDoResumo(ctx.takes).length) { return "sem-decupagem"; }
      if (ctx.temChave === false) { return "sem-chave"; }
      return "sem-resumo";
    }
    if (!ctx.okAssim && novosDesde(dados.assinatura, ctx.takes) > 0) { return "desatualizado"; }
    return "pronto";
  }

  // ================================================================ leitura
  function ler(pasta, acervo) {
    var env = VIBE.env, caminho, bruto, dado, lista;
    if (!pasta || !env || !env.fs || !env.join) { return null; }
    try {
      caminho = caminhoResumo(pasta, acervo);
      if (!caminho) { return null; }
      if (!env.fs.existsSync(caminho)) {
        // Compatibilidade: projetos antigos gravavam um único resumo global.
        // Ele só é atribuível com segurança quando há exatamente um acervo.
        lista = acervo ? acervosDaPasta(pasta) : [];
        if (!acervo || lista.length !== 1) { return null; }
        caminho = caminhoResumo(pasta, "");
        if (!env.fs.existsSync(caminho)) { return null; }
      }
      bruto = env.fs.readFileSync(caminho, "utf8");
      dado = JSON.parse(bruto);
    } catch (e) { return null; }
    if (!dado || typeof dado !== "object" || !dado.md) { return null; }
    return dado;
  }

  function temChaveDaIA() {
    try {
      if (VIBE.ajustes && VIBE.ajustes.lerChave) { return !!VIBE.ajustes.lerChave(CHAVE_IA); }
    } catch (e) {}
    return true;   // sem como conferir, o painel não acusa o editor de nada
  }

  function pastaDoProjeto(view) {
    var pasta = String((view && view.pasta) || "");
    if (pasta) { return pasta; }
    try {
      if (VIBE.ponte && VIBE.ponte.pastaTrabalho) { return String(VIBE.ponte.pastaTrabalho() || ""); }
    } catch (e) {}
    return "";
  }

  function irParaDecupagem() {
    // o mesmo gesto que o estado vazio da aba Takes já usa
    try {
      var nav = VIBE.nav || {};
      if (nav.irProduzir && nav.irProduzir("decup", '[data-etapa="decup"]')) { return; }
      if (nav.irAba) { nav.irAba("produzir"); }
    } catch (e) {}
  }

  // ================================================================ render
  function cartao(titulo, detalhe, classe) {
    var box = el("div", "tkr-cartao" + (classe ? " " + classe : ""));
    if (titulo) { box.appendChild(el("div", "tkr-cartao-t", titulo)); }
    if (detalhe) { box.appendChild(el("div", "tkr-cartao-d", detalhe)); }
    return box;
  }
  function acoes(botoes) {
    var linha = el("div", "tkr-acoes"), i;
    for (i = 0; i < botoes.length; i++) {
      if (botoes[i]) { linha.appendChild(botoes[i]); }
    }
    return linha;
  }
  function plural(n, um, muitos) {
    return String(n) + " " + (Number(n) === 1 ? um : muitos);
  }

  // ------------------------------------------------ miniatura (placeholder próprio)
  // Mesma receita da FALAS (takes-falas.js), sem depender dela: o sprite da
  // fala é um tile 4×3 e a miniatura mostra o 6º quadro; sem sprite, as
  // iniciais na cor da pessoa (a mesma conta de cor, então a pessoa tem a
  // mesma cor nas duas sub-abas).
  var CORES = 8;
  function corDe(chave) {
    var s = String(chave == null ? "" : chave), h = 0, i;
    for (i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) % 100003; }
    return h % CORES;
  }
  function iniciais(nome) {
    var partes = aparar(nome).split(/[^0-9A-Za-zÀ-ÿ]+/).filter(Boolean);
    if (!partes.length) { return "?"; }
    if (partes.length > 1 && /^\d+$/.test(partes[1])) {
      return (partes[0].charAt(0) + partes[1]).toUpperCase().slice(0, 3);
    }
    return partes[0].slice(0, 2).toUpperCase();
  }
  function spriteValido(sprite) {
    return !!(sprite && /^([A-Za-z]:\/|\/)/.test(String(sprite).replace(/\\/g, "/")));
  }
  function urlArquivo(caminho) {
    try {
      if (VIBE.falaEditor && VIBE.falaEditor.urlArquivo) { return String(VIBE.falaEditor.urlArquivo(caminho)); }
    } catch (e) {}
    return encodeURI("file:///" + String(caminho || "").replace(/\\/g, "/").replace(/^\/+/, ""))
      .replace(/#/g, "%23").replace(/\?/g, "%3F");
  }
  function pintarQuadro(no, sprite) {
    var url = urlArquivo(sprite).replace(/'/g, "%27").replace(/\(/g, "%28").replace(/\)/g, "%29");
    no.style.backgroundImage = "url('" + url + "')";
    no.style.backgroundSize = "400% 300%";
    no.style.backgroundPosition = "33.333% 50%";
    no.className += " tkr-com-quadro";
  }
  // ---- orientação (regra wp11 da aba Takes: take EM PÉ aparece inteiro, nunca
  // esticado nem com zoom) — a MESMA política de takes-falas.js::montarQuadro.
  // O .json do resumo não traz resolução: a célula do sprite 4×3 é medida uma
  // vez por window.Image (célula = largura/4 × altura/3, proporção 3W/4H) e as
  // miniaturas em pé já na tela são refeitas no lugar. Sem Image (teste, DOM
  // fake), fica o caminho síncrono de sempre.
  var _dimsSprite = {}, _medindo = {};
  function medirSprite(sprite, aoMedir) {
    var I = null, img;
    try { I = window.Image || null; } catch (e) { I = null; }
    if (typeof I !== "function" || !sprite || _dimsSprite[sprite]) { return; }
    if (_medindo[sprite]) { _medindo[sprite].push(aoMedir); return; }
    _medindo[sprite] = [aoMedir];
    try {
      img = new I();
      img.onload = function () {
        var w = Number(img.naturalWidth) || 0, h = Number(img.naturalHeight) || 0;
        var fila = _medindo[sprite] || [], i;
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
  // deitado (ou sem medida) = o quadro cobre a caixa; em pé/quadrado = .tkr-vert:
  // caixa escura e, dentro, a célula inteira na proporção real (span.tkr-quadro)
  function montarQuadro(no, nome, sprite, d) {
    var orient = orientacaoDe(d), dentro;
    no.textContent = "";
    no.style.backgroundImage = ""; no.style.backgroundSize = ""; no.style.backgroundPosition = "";
    no.className = String(no.className || "").replace(/(^|\s)tkr-(vert|com-quadro)(?=\s|$)/g, "");
    if (orient) { no.setAttribute("data-orientacao", orient); }
    if (orient !== "vertical" && orient !== "quadrado") {
      if (sprite) { pintarQuadro(no, sprite); } else { no.textContent = iniciais(nome); }
      return no;
    }
    no.className += " tkr-vert";
    dentro = el("span", "tkr-quadro");
    dentro.setAttribute("aria-hidden", "true");
    dentro.style.aspectRatio = d.largura + " / " + d.altura;
    if (sprite) { pintarQuadro(dentro, sprite); } else { dentro.textContent = iniciais(nome); }
    no.appendChild(dentro);
    return no;
  }
  function miniatura(sprite, nome, chave, classe) {
    var no = el("span", classe + " tkr-cor-" + corDe(chave || nome));
    no.setAttribute("aria-hidden", "true");
    if (!spriteValido(sprite)) { sprite = ""; }
    montarQuadro(no, nome, sprite, sprite ? (_dimsSprite[sprite] || null) : null);
    if (sprite && !_dimsSprite[sprite]) {
      medirSprite(sprite, function (medida) {
        if (orientacaoDe(medida) !== "horizontal" && conectado(no)) { montarQuadro(no, nome, sprite, medida); }
      });
    }
    return no;
  }
  function cortar(txt, limite) {
    var t = aparar(txt);
    return t.length <= limite ? t : t.slice(0, limite).replace(/\s+$/, "") + "…";
  }

  // ------------------------------------------------ o .md em três pedaços
  // Com o .json do livro, «Quem disse o quê» e «Por tema» são montados pelo
  // código (a miniatura e a pilha de rostos não cabem no markdown, e o md
  // nunca recebe HTML). O md continua sendo a fonte do resto: título, Visão
  // geral e as outras seções, na ordem dele. Os «### Por pessoa/Por tema» do
  // md só saem da tela quando o bloco do código os substitui de fato.
  function dividirMd(md, tirar) {
    var linhas = String(md == null ? "" : md).split(/\r?\n/);
    var partes = { titulo: [], visao: [], resto: [] }, fase = "titulo", pulando = false;
    var i, cru, achado, nivel, nome;
    tirar = tirar || {};
    for (i = 0; i < linhas.length; i++) {
      cru = linhas[i];
      achado = RE_TITULO.exec(aparar(cru));
      nivel = achado ? achado[1].length : 0;
      nome = achado ? aparar(achado[2]).toLowerCase() : "";
      if (pulando) {
        if ((nivel && nivel <= 3) || RE_LINHA.test(aparar(cru))) { pulando = false; }
        else { continue; }
      }
      if (nivel === 3 && ((tirar.pessoa && nome === "por pessoa") || (tirar.tema && nome === "por tema"))) {
        pulando = true;
        continue;
      }
      if (nivel === 2 || nivel === 1) {
        if (fase === "titulo" && nivel === 2) { fase = "visao"; }
        else if (fase === "visao") { fase = "resto"; }
      }
      partes[fase].push(cru);
    }
    return { titulo: partes.titulo.join("\n"), visao: partes.visao.join("\n"),
      resto: partes.resto.join("\n") };
  }
  function pedacoMd(doc, md, classe) {
    if (!aparar(md)) { return; }
    var d = el("div", "tkr-md " + classe);
    d.innerHTML = mdParaHtml(md);
    doc.appendChild(d);
  }

  // ------------------------------------------------ a fonte da fala (momento 3)
  function linhaFonte(ctx) {
    var dados = ctx.dados || {}, livro = ctx.livro || {}, esc = dados.fala_escopo || {};
    var fonte = String(dados.fala_fonte || ""), nEsc = Number(livro.n) || 0;
    var box = el("div", "tkr-fonte"), frase = el("span", "tkr-fonte-txt"), botoes = [], n, nome, ok;
    if (fonte === "escolhidos") {
      ok = el("span", "tkr-fonte-ok", "✓");
      ok.setAttribute("aria-hidden", "true");
      box.appendChild(ok);
      n = Number(esc.n_falas) || 0;
      frase.appendChild(el("span", "", "Falas: "));
      if (n > 0) {
        frase.appendChild(el("b", "", ctx.roteiroAprovado ? "as " + n + " do roteiro aprovado" :
          (n === 1 ? "a escolhida" : "as " + n + " escolhidas")));
        frase.appendChild(el("span", "tkr-mono", " (" + fmtMinSeg(esc.util_s) + ")"));
      } else {
        frase.appendChild(el("b", "", "nenhuma escolhida ainda"));
      }
      if (livro.temLivro) { botoes.push(botaoVoltar(ctx)); }
    } else if (fonte === "acervo") {
      nome = aparar(esc.acervo) || aparar(ctx.acervo);
      frase.appendChild(el("span", "", "Fala: " +
        (nome ? "do acervo «" + nome + "»" : "do livro de falas inteiro")));
      if (nEsc > 0) { botoes.push(botaoEscolhidas(ctx, nEsc, livro.util_s)); }
    } else if (fonte === "nenhuma") {
      frase.appendChild(el("span", "", "Fala: ficou de fora deste resumo"));
      if (nEsc > 0) { botoes.push(botaoEscolhidas(ctx, nEsc, livro.util_s)); }
      if (livro.temLivro) { botoes.push(botaoVoltar(ctx)); }
    } else {
      // resumo de antes do livro: só vale a linha se há escolhidas para usar
      if (nEsc <= 0) { return null; }
      frase.appendChild(el("span", "", "Fala: este resumo é de antes do livro de falas"));
      botoes.push(botaoEscolhidas(ctx, nEsc, livro.util_s));
    }
    box.appendChild(frase);
    if (botoes.length) { box.appendChild(acoes(botoes)); }
    return box;
  }
  function botaoEscolhidas(ctx, n, util) {
    var b = botao("usar as falas escolhidas (" + n + " · " + fmtMinSeg(util) + ")", "btn-mini",
      function () { chamar(ctx.aoUsarEscolhidas); });
    b.title = "refaz o resumo só com as falas que você escolheu na FALAS, na sua ordem";
    return b;
  }
  function botaoVoltar(ctx) {
    var b = botao("voltar ao acervo", "btn-mini", function () { chamar(ctx.aoVoltarAcervo); });
    b.title = "refaz o resumo com as falas do acervo inteiro";
    return b;
  }
  function faixaFalas(ctx) {
    var faixa = el("div", "tkr-sug tkr-sug-falas");
    faixa.appendChild(el("span", "tkr-sug-txt", "💡 As falas escolhidas mudaram desde este resumo."));
    faixa.appendChild(acoes([
      botao("Refazer com as escolhidas", "btn-mini", function () { chamar(ctx.aoUsarEscolhidas); }),
      botao("Ok assim", "btn-mini", function () { chamar(ctx.aoOkAssimFala); })
    ]));
    return faixa;
  }

  // ------------------------------------------------ «Quem disse o quê» / «Por tema»
  var MAX_QUEM = 8, MAX_TEMAS = 6, MAX_ROSTOS = 4;
  function falaValida(f) { return !!(f && RE_TRECHO.test(String(f.trechoId || ""))); }
  function primeiraFala(p) {
    var lista = (p && ehLista(p.falas)) ? p.falas : [], i;
    for (i = 0; i < lista.length; i++) { if (falaValida(lista[i])) { return lista[i]; } }
    return null;
  }
  function linhaQuem(ctx, p, f, primeira) {
    var id = String(f.trechoId), nome = aparar(p.pessoa || f.pessoa) || "Pessoa não identificada";
    var li = el("li", "");
    var b = botao(null, "tkr-quem", function () { citarFala(ctx, id); });
    var corpo = el("span", "tkr-quem-f", "«" + cortar(f.texto, 160) + "»");
    var chev = el("span", "tkr-chev", "›");
    b.setAttribute("data-trecho", id);
    b.setAttribute("aria-label", nome + ": «" + cortar(f.texto, 160) + "» — abrir o trecho na FALAS");
    b.title = plural(Number(p.n_falas) || 1, "fala", "falas") + " · " +
      fmtMinSeg(p.util_s) + " de fala útil";
    corpo.appendChild(el("small", "", nome + (primeira ? " · abre o trecho na FALAS" : "")));
    chev.setAttribute("aria-hidden", "true");
    b.appendChild(miniatura(p.sprite || f.sprite, nome, p.pessoaId || f.pessoaId || nome, "tkr-th"));
    b.appendChild(corpo);
    b.appendChild(chev);
    li.appendChild(b);
    return li;
  }
  function blocoQuem(ctx) {
    var lista = ehLista(ctx.dados && ctx.dados.falas_por_pessoa) ? ctx.dados.falas_por_pessoa : [];
    var sec, ul, i, f, n = 0, sobra = 0;
    if (!lista.length) { return null; }
    sec = el("div", "tkr-sec tkr-sec-quem");
    sec.appendChild(el("h4", "tkr-rot", "Quem disse o quê"));
    ul = el("ul", "tkr-quem-lista");
    for (i = 0; i < lista.length; i++) {
      f = primeiraFala(lista[i]);
      if (!f) { continue; }
      if (n >= MAX_QUEM) { sobra++; continue; }
      ul.appendChild(linhaQuem(ctx, lista[i], f, n === 0));
      n++;
    }
    if (!n) { return null; }
    sec.appendChild(ul);
    if (sobra) { sec.appendChild(el("div", "tkr-quem-mais", "+ " + plural(sobra, "pessoa", "pessoas") + " com fala neste resumo")); }
    return sec;
  }
  function linhaTema(tema) {
    var falas = ehLista(tema.falas) ? tema.falas : [], vistos = {}, pessoas = [], i, f, chave;
    var li = el("li", ""), gente = el("span", "tkr-gente"), pilha = el("span", "tkr-pilha"), nomes = [];
    for (i = 0; i < falas.length; i++) {
      f = falas[i];
      if (!f) { continue; }
      chave = String(f.pessoaId || f.pessoa || "");
      if (!chave || vistos[chave]) { continue; }
      vistos[chave] = 1;
      pessoas.push(f);
    }
    li.appendChild(el("span", "tkr-tema", aparar(tema.tema)));
    if (aparar(tema.texto)) { li.title = aparar(tema.texto); }
    pilha.setAttribute("aria-hidden", "true");
    for (i = 0; i < pessoas.length; i++) {
      if (i < MAX_ROSTOS) {
        pilha.appendChild(miniatura(pessoas[i].sprite, pessoas[i].pessoa,
          pessoas[i].pessoaId || pessoas[i].pessoa, "tkr-av"));
      }
      if (i < 3) { nomes.push(aparar(pessoas[i].pessoa) || "Pessoa não identificada"); }
    }
    if (pessoas.length) { gente.appendChild(pilha); }
    gente.appendChild(el("span", "", nomes.join(", ") + (pessoas.length > 3 ? " +" + (pessoas.length - 3) : "")));
    li.appendChild(gente);
    return li;
  }
  function blocoTemas(ctx) {
    var lista = ehLista(ctx.dados && ctx.dados.falas_temas) ? ctx.dados.falas_temas : [];
    var sec, ul, i, n = 0;
    for (i = 0; i < lista.length; i++) { if (lista[i] && aparar(lista[i].tema)) { n++; } }
    if (!n) { return null; }
    sec = el("div", "tkr-sec tkr-sec-temas");
    sec.appendChild(el("h4", "tkr-rot", "Por tema"));
    ul = el("ul", "tkr-temas");
    for (i = 0, n = 0; i < lista.length && n < MAX_TEMAS; i++) {
      if (!lista[i] || !aparar(lista[i].tema)) { continue; }
      ul.appendChild(linhaTema(lista[i]));
      n++;
    }
    sec.appendChild(ul);
    return sec;
  }
  // a citação de fala: quem montou a sub-aba sabe trocar para a FALAS; sem
  // ele (render solto), o foco direto da FALAS (que se abre sozinha depois)
  function citarFala(ctx, trechoId) {
    var id = String(trechoId == null ? "" : trechoId);
    if (!RE_TRECHO.test(id)) { return; }
    if (chamar(ctx && ctx.aoCitarFala, id)) { return; }
    try {
      if (VIBE.takesFalas && VIBE.takesFalas.focarTrecho) { VIBE.takesFalas.focarTrecho(id); }
    } catch (e) {}
  }

  function cartaoSemDecupagem(ctx) {
    var box = cartao("Ainda não há takes decupados",
      "O resumo nasce da decupagem — quando ela rodar, ele aparece aqui.");
    box.appendChild(acoes([botao("Ir para Produzir ▸ Decupagem", "btn-mini", function () {
      if (!chamar(ctx.aoDecupagem)) { irParaDecupagem(); }
    })]));
    return box;
  }

  function cartaoConvite(ctx, quantos) {
    var frase = "Lê " + (quantos === 1 ? "o take já decupado" :
      "os " + quantos + " takes já decupados") +
      " e escreve uma interpretação do que aconteceu · leva ~1 min · " +
      "custa menos de 5 centavos.";
    var box = cartao("", frase);
    box.appendChild(acoes([botao("Gerar resumo deste acervo", "btn cta fam-ia tkr-cta",
      function () { chamar(ctx.aoGerar, false); })]));
    return box;
  }

  function cartaoGerando(ctx) {
    var k = Number(ctx.progressoK) || 0, n = Number(ctx.progressoN) || 0;
    var box = cartao("Lendo seus takes…", ctx.progresso || "começando");
    var barra = el("div", "tkr-prog");
    var fita = el("span", "tkr-prog-fita");
    fita.style.width = (n > 0 ? Math.max(4, Math.min(100, Math.round(k * 100 / n))) : 8) + "%";
    barra.appendChild(fita);
    box.appendChild(barra);
    box.appendChild(acoes([botao("Cancelar", "btn-mini", function () {
      chamar(ctx.aoCancelar);
    })]));
    return box;
  }

  function cartaoSemChave(ctx) {
    var box = cartao("Precisa da chave da IA",
      "O resumo usa a mesma IA do Diretor e precisa da chave " + CHAVE_IA +
      ". Nada mais da aba Takes depende disso.");
    box.appendChild(acoes([botao("Abrir Configurações", "btn-mini", function () {
      if (chamar(ctx.aoChave)) { return; }
      try {
        if (VIBE.recusa && VIBE.recusa.ir) { VIBE.recusa.ir("config", { foco: ".ajt-key" }); }
      } catch (e) {}
    })]));
    return box;
  }

  function cartaoFalhou(ctx) {
    var box = cartao("Não consegui gerar o resumo agora",
      String(ctx.erro || "a IA não respondeu desta vez."), "ruim");
    box.appendChild(el("div", "tkr-cartao-d",
      "Seus takes estão intactos — e o resumo anterior, se houver, continua aqui."));
    box.appendChild(acoes([botao("Tentar de novo", "btn-mini", function () {
      chamar(ctx.aoGerar, true);
    })]));
    return box;
  }

  function faixaSugestao(ctx) {
    var conta = novidades(ctx.dados && ctx.dados.assinatura, ctx.takes);
    var frase = "💡 " + plural(conta.novos, "take novo", "takes novos") +
      " desde este resumo";
    if (conta.acervos.length === 1) {
      frase += " (o acervo «" + conta.acervos[0] + "» foi decupado depois)";
    }
    var faixa = el("div", "tkr-sug");
    faixa.appendChild(el("span", "tkr-sug-txt", frase + "."));
    faixa.appendChild(acoes([
      botao("Refazer resumo", "btn-mini", function () { chamar(ctx.aoGerar, true); }),
      botao("Ok assim", "btn-mini", function () { chamar(ctx.aoOkAssim); })
    ]));
    return faixa;
  }

  function documento(ctx) {
    var dados = ctx.dados;
    if (!dados || !dados.md) { return null; }
    var doc = el("div", "tkr-doc");
    var fonte = linhaFonte(ctx), quem = blocoQuem(ctx), temas = blocoTemas(ctx), partes;
    if (!fonte && !quem && !temas) {
      doc.innerHTML = mdParaHtml(dados.md);        // o resumo de sempre, inteiro
    } else {
      // Fala 2.0 (mockup v3, momento 3): título · fonte da fala · Visão geral ·
      // Quem disse o quê · Por tema · o resto do md, nesta ordem
      partes = dividirMd(dados.md, { pessoa: !!quem, tema: !!temas });
      pedacoMd(doc, partes.titulo, "tkr-md-titulo");
      if (fonte) { doc.appendChild(fonte); }
      pedacoMd(doc, partes.visao, "tkr-md-visao");
      if (quem) { doc.appendChild(quem); }
      if (temas) { doc.appendChild(temas); }
      pedacoMd(doc, partes.resto, "tkr-md-resto");
    }
    // delegação: 1 ouvinte por pintura, e o chip não precisa existir no DOM
    // na hora de montar. O clique vira busca por arquivo na própria aba Takes;
    // a citação de FALA (data-btn="fala") abre o trecho na sub-aba FALAS.
    doc.addEventListener("click", function (ev) {
      var alvo = ev && ev.target, chip = null, ref, trecho;
      try { chip = (alvo && alvo.closest) ? alvo.closest("[data-btn]") : null; }
      catch (eFechar) { chip = null; }
      while (!chip && alvo && alvo !== doc) {      // sem closest, sobe na mão
        if (alvo.getAttribute && alvo.getAttribute("data-btn")) { chip = alvo; break; }
        alvo = alvo.parentNode;
      }
      if (!chip || !chip.getAttribute) { return; }
      trecho = chip.getAttribute("data-btn") === "fala" ? chip.getAttribute("data-trecho") : null;
      if (trecho) { citarFala(ctx, trecho); return; }
      ref = chip.getAttribute("data-src");
      if (ref) { chamar(ctx.aoCitar, ref); }
    });
    return doc;
  }

  function seletorAcervos(ctx) {
    var lista = ctx.acervos instanceof Array ? ctx.acervos : [];
    if (!lista.length) { return null; }
    var box = el("div", "tkr-acervo");
    box.appendChild(el("div", "tkr-acervo-t", "Resumo por acervo"));
    box.appendChild(el("div", "tkr-acervo-d",
      "Cada acervo representa uma decupagem/evento. Escolha qual deseja resumir ou refazer."));
    var botoes = el("div", "tkr-acervo-lista"), i, nome;
    for (i = 0; i < lista.length; i++) {
      nome = String(lista[i] && lista[i].nome != null ? lista[i].nome : lista[i]);
      (function (alvo) {
        botoes.appendChild(botao(alvo,
          "tkr-acervo-btn" + (alvo === String(ctx.acervo || "") ? " on" : ""),
          function () { chamar(ctx.aoSelecionarAcervo, alvo); }));
      })(nome);
    }
    box.appendChild(botoes);
    return box;
  }

  function render(host, ctx) {
    if (!host || !host.appendChild) { return; }
    ctx = ctx || {};
    injetarCss();
    host.innerHTML = "";
    var qual = ctx.estado || estado(ctx);
    var doc, seletor = seletorAcervos(ctx);
    if (seletor) { host.appendChild(seletor); }
    if (qual === "sem-decupagem") { host.appendChild(cartaoSemDecupagem(ctx)); return; }
    if (qual === "gerando") { host.appendChild(cartaoGerando(ctx)); return; }
    if (qual === "sem-resumo") {
      host.appendChild(cartaoConvite(ctx, takesDoResumo(ctx.takes).length));
      return;
    }
    if (qual === "sem-chave") { host.appendChild(cartaoSemChave(ctx)); }
    if (qual === "falhou") { host.appendChild(cartaoFalhou(ctx)); }
    if (qual === "desatualizado") { host.appendChild(faixaSugestao(ctx)); }
    // Fala 2.0: as escolhidas do livro mudaram (risco, ordem, entra/sai) desde
    // este resumo — sugestão, nunca gate; o resumo antigo fica inteiro abaixo
    if (!ctx.okAssimFala && falasMudaram(ctx.dados, ctx.livro)) { host.appendChild(faixaFalas(ctx)); }
    // o resumo antigo NUNCA some por causa de falha ou de material novo:
    // não desbota, não vira selo "pronto" que mente — continua inteiro
    doc = documento(ctx);
    if (doc) { host.appendChild(doc); }
    if (qual === "pronto") {
      host.appendChild(acoes([botao("Refazer resumo", "btn-mini", function () {
        chamar(ctx.aoGerar, true);
      })]));
    }
  }

  // ============================================== a geração (estado de MÓDULO)
  // A geração leva de 15 s a 2,5 min. Nesse tempo o editor sai da aba Takes e
  // volta, ou a decupagem repinta a aba sozinha — e a sub-aba é montada de
  // novo. Se o que está rodando morresse no closure da montagem, o progresso e
  // o «Cancelar» sumiriam da tela no meio do trabalho, contra o estado 3 do
  // §7.5. Então o que está rodando (e o que a última rodada produziu) mora
  // AQUI, e cada montagem da sub-aba é só uma janela para este estado.
  var _geracao = { rodando: false, pasta: "", acervo: "", progresso: "",
    k: 0, n: 0, saida: null };
  var _viva = null;      // a montagem da sub-aba que está na tela agora
  var _ouvintes = [];    // quem mais quer as notícias (a etapa 7 da aba Produzir)

  function conectado(no) {
    if (!no) { return false; }
    if (typeof no.isConnected === "boolean") { return no.isConnected; }
    try {
      if (typeof document !== "undefined" && document.contains) {
        return !!document.contains(no);
      }
    } catch (e) {}
    return true;         // sem como conferir, pintar é o menos pior
  }

  // só a montagem viva E ainda dentro do documento é tocada: DOM de uma
  // montagem antiga fica quieto (repintar tela morta não ajuda ninguém)
  function avisarViva(gesto) {
    if (!_viva || !conectado(_viva.host)) { return false; }
    try { gesto(_viva); } catch (e) {}
    return true;
  }

  // Toda notícia da geração passa por aqui: a montagem viva da sub-aba (como
  // sempre foi) E o anel de ouvintes — a etapa 7 da aba Produzir assina pra
  // repintar a linha sem adivinhar. Ouvinte quebrado não derruba os demais.
  function notificar(gesto) {
    avisarViva(gesto);
    var fila = _ouvintes.slice(), i;
    for (i = 0; i < fila.length; i++) {
      try { fila[i](); } catch (e) {}
    }
  }
  function assinarGeracao(fn) {
    if (typeof fn === "function") { _ouvintes.push(fn); }
    return function () {
      var i = _ouvintes.indexOf(fn);
      if (i >= 0) { _ouvintes.splice(i, 1); }
    };
  }

  function geracaoDaPasta(pasta, acervo) {
    return !!(_geracao.rodando && _geracao.pasta === String(pasta || "") &&
      (!acervo || _geracao.acervo === String(acervo || "")));
  }
  function saidaDaPasta(pasta, acervo) {
    var saida = _geracao.saida;
    return (saida && saida.pasta === String(pasta || "") &&
      saida.acervo === String(acervo || "")) ? saida : null;
  }
  // A janela que a etapa 7 enxerga: um snapshot POR PASTA do singleton.
  // Progresso e k/n só valem quando é ESTA pasta que está rodando — senão os
  // números de um projeto vazariam pra linha de outro.
  function geracao(pasta, acervo) {
    var rodando = geracaoDaPasta(pasta, acervo);
    return {
      rodando: rodando,
      progresso: rodando ? _geracao.progresso : "",
      k: rodando ? _geracao.k : 0,
      n: rodando ? _geracao.n : 0,
      saida: saidaDaPasta(pasta, acervo)
    };
  }
  function guardarSaida(pasta, acervo, dados, erro, semChave) {
    _geracao.saida = { pasta: String(pasta || ""), acervo: String(acervo || ""),
      dados: dados || null,
      erro: erro || "", semChave: !!semChave };
  }
  function encerrarGeracao() {
    _geracao.rodando = false;
    _geracao.pasta = "";
    _geracao.acervo = "";
    _geracao.progresso = "";
    _geracao.k = 0;
    _geracao.n = 0;
  }
  function recado(pasta, acervo, motivo) {
    guardarSaida(pasta, acervo, null, motivo, false);
    notificar(function (m) { m.recarregar(); });
  }

  // A ponte roda UM Python por vez. Se há trabalho rodando, o resumo ESPERA:
  // nunca derruba o que está rodando nem enfileira à força (§9 da spec).
  // opcoes.falaLivro (Fala 2.0): "acervo" | "escolhidos" | "nenhuma" vai como
  // --fala-livro; "" pede o resumo de sempre. Sem a chave, modoPadrao decide
  // (livro com entrada do acervo = "acervo"; sem livro = o pedido de sempre,
  // byte a byte). Com --fala-livro, as decisões pendentes do livro são
  // gravadas ANTES (L()._flush()): o motor lê o livro do disco.
  function argsDoResumo(pasta, acervo, forcar, modo) {
    var args = ["--pasta", String(pasta)];
    if (acervo) { args.push("--acervo", acervo); }
    if (forcar) { args.push("--forcar"); }
    if (modo) { args.push("--fala-livro", modo); }
    return args;
  }
  function gerar(pasta, acervo, forcar, opcoes) {
    var ponte = VIBE.ponte;
    var brain = (VIBE.config && VIBE.config.BRAIN) || (ponte && ponte.BRAIN) || "";
    var args, modo;
    // Compatibilidade com callers antigos: gerar(pasta, forcar[, opcoes]).
    if (typeof acervo === "boolean") { opcoes = forcar; forcar = acervo; acervo = ""; }
    if (!opcoes || typeof opcoes !== "object") { opcoes = null; }
    acervo = String(acervo || "");
    if (_geracao.rodando) { return; }
    if (!ponte || !ponte.rodarPython || !brain) {
      recado(pasta, acervo, "o resumo precisa do Premiere aberto para rodar.");
      return;
    }
    if (!pasta) {
      recado(pasta, acervo, "não achei a pasta de trabalho deste projeto.");
      return;
    }
    try {
      if (ponte.ocupado && ponte.ocupado()) {
        toast("Tem outro trabalho rodando agora. Quando ele terminar, clique de " +
          "novo — nada foi cancelado nem enfileirado.", "info");
        return;
      }
    } catch (e) {}
    _geracao.rodando = true;
    _geracao.pasta = String(pasta);
    _geracao.acervo = acervo;
    _geracao.progresso = "lendo os takes decupados";
    _geracao.k = 0;
    _geracao.n = 0;
    _geracao.saida = null;        // rodada nova: o resultado velho não vale mais
    notificar(function (m) { m.recarregar(); });
    modo = modoDoPedido(pasta, acervo, opcoes);
    if (modo) {
      try { if (VIBE.livroFalas && VIBE.livroFalas._flush) { VIBE.livroFalas._flush(); } } catch (eFlush) {}
    }
    args = argsDoResumo(pasta, acervo, forcar, modo);
    // o literal fica colado no BRAIN de propósito: é assim que o inventário de
    // runtime (scripts/python_runtime_inventory.py) descobre o entrypoint.
    ponte.rodarPython(brain + "/resumo_evento_cli.py", args, function (k, n, etapa) {
      if (!_geracao.rodando) { return; }
      _geracao.k = k;
      _geracao.n = n;
      if (etapa) { _geracao.progresso = etapa; }
      notificar(function (m) { m.pintar(); });
    }).then(function (retorno) { concluir(pasta, acervo, retorno); },
      function (erro) { falhar(pasta, acervo, erro); });
  }

  // O motor sai SEMPRE com código 0 e diz no RESUMO o que aconteceu.
  function concluir(pasta, acervo, retorno) {
    var resumo = (retorno && retorno.resumo) || null;
    var qual = resumo && resumo.estado;
    encerrarGeracao();
    if (qual === "pronto") {
      guardarSaida(pasta, acervo, resumo, "", false);
      toast("Resumo do acervo pronto.", "ok");
    } else if (qual === "sem-takes") {
      guardarSaida(pasta, acervo, null, "", false);
    } else if (qual === "sem-chave") {
      guardarSaida(pasta, acervo, null, "", true);
    } else if (qual === "falhou") {
      guardarSaida(pasta, acervo, null,
        String((resumo && resumo.motivo) || "a IA não respondeu desta vez."), false);
    } else {
      guardarSaida(pasta, acervo, null,
        "o resumo terminou sem dizer o que aconteceu.", false);
    }
    notificar(function (m) { m.recarregar(); });
  }

  function falhar(pasta, acervo, erro) {
    encerrarGeracao();
    if (VIBE.ponte && erro === VIBE.ponte.CANCELADO) {
      guardarSaida(pasta, acervo, null, "", false);   // cancelar é gesto do editor, não falha
    } else {
      guardarSaida(pasta, acervo, null, String((erro && erro.message) || erro ||
        "não consegui falar com o motor do resumo.").slice(0, 240), false);
    }
    notificar(function (m) { m.recarregar(); });
  }

  function cancelar() {
    var p;
    if (!_geracao.rodando || !VIBE.ponte || !VIBE.ponte.cancelar) { return; }
    _geracao.progresso = "cancelando…";
    notificar(function (m) { m.pintar(); });
    try {
      p = VIBE.ponte.cancelar();
      if (p && p.then) { p.then(function () {}, function () {}); }
    } catch (e) {}
  }

  // ================================================================ a sub-aba
  // Duas opções no topo do corpo da aba Takes, acima da busca: «Takes» e
  // «Resumo do evento». Trocar para o resumo esconde busca+filtros+grid e
  // mostra o texto; voltar devolve a aba exatamente como estava. Nada do
  // comportamento da aba Takes muda — ela só ganha um vizinho.

  // O «ver na aba Takes» da etapa 7 arma esta flag ANTES de navegar: a próxima
  // montagem da sub-aba nasce direto no «Resumo do evento» (onde o texto mora),
  // não no grid. Consumida uma vez — a montagem seguinte volta ao normal.
  var _abrirEm = null;
  function abrirEm(id, opts) { _abrirEm = { id: String(id || ""), opts: opts || {} }; }
  function abrirNoResumo(acervo) { abrirEm("resumo", { acervo: String(acervo || "") }); }

  // Registro PLUGÁVEL de sub-abas (spec FALAS 2026-08-26 §4.3): quem quiser uma
  // terceira opção na barra se registra com {id, rotulo, contar(view),
  // montar(host, view, api, abertura), desmontar()}. A barra pinta «Takes» ·
  // «Resumo do evento» · registradas, nesta ordem. Id repetido substitui.
  // Módulo registrado que lança nunca derruba a aba (mesmo try/catch de chamar()).
  var _registro = [];
  function registrarSubAba(def) {
    if (!def || !def.id) { return false; }
    var id = String(def.id), i;
    if (id === "takes" || id === "resumo") { return false; }
    for (i = 0; i < _registro.length; i++) {
      if (_registro[i].id === id) { _registro[i] = def; return true; }
    }
    _registro.push(def);
    return true;
  }
  function subAbasRegistradas() { return _registro.slice(0); }

  function montarSubAba(body, view) {
    if (!body || !body.appendChild || typeof document === "undefined") { return null; }
    injetarCss();
    // o que é DESTA montagem: a aba escolhida, o que já foi lido e se o editor
    // dispensou a sugestão. O que está gerando é do módulo (acima).
    var vivo = { aba: "takes", dados: null, lido: false,
      erro: "", semChave: false, okAssim: false, okAssimFala: false, acervo: "" };

    var barra = el("div", "tkr-subabas som-modos");
    barra.setAttribute("role", "tablist");
    barra.setAttribute("aria-label", "O que mostrar na aba Takes");
    var host = el("div", "tkr-host");
    host.id = "tkr-painel";
    host.setAttribute("role", "tabpanel");
    host.style.display = "none";

    var abaTakes = botao("Takes", "som-modo on", function () { trocar("takes"); });
    abaTakes.appendChild(el("span", "tkr-conta",
      " · " + ((view && view.takes) || []).length));
    var abaResumo = botao("Resumo do evento", "som-modo", function () { trocar("resumo"); });
    // as fixas + as registradas: cada registrada ganha o próprio host (trocar
    // de sub-aba não pode limpar o DOM da outra) e é montada só quando aberta
    var abas = [
      { id: "takes", botao: abaTakes, host: null },
      { id: "resumo", botao: abaResumo, host: host }
    ];
    _registro.forEach(function (def) {
      var id = String(def.id), n = null;
      try { n = typeof def.contar === "function" ? def.contar(view) : null; } catch (eConta) { n = null; }
      var b = botao(String(def.rotulo || id), "som-modo", function () { trocar(id); });
      if (typeof n === "number" && isFinite(n) && n > 0) { b.appendChild(el("span", "tkr-conta", " · " + n)); }
      var h = el("div", "tkr-host tkr-host-" + id);
      h.id = "tkr-painel-" + id;
      h.setAttribute("role", "tabpanel");
      h.style.display = "none";
      abas.push({ id: id, botao: b, host: h, def: def, montada: false });
    });
    abas.forEach(function (aba) {
      aba.botao.setAttribute("role", "tab");
      aba.botao.setAttribute("aria-controls", aba.host ? (aba.host.id || "tkr-painel-" + aba.id) : "tkr-painel");
      barra.appendChild(aba.botao);
    });
    body.insertBefore(barra, body.firstChild || null);
    abas.forEach(function (aba) { if (aba.host) { body.appendChild(aba.host); } });
    pintarAbas();

    function abaPorId(id) {
      var i;
      for (i = 0; i < abas.length; i++) { if (abas[i].id === id) { return abas[i]; } }
      return null;
    }
    function pintarAbas() {
      abas.forEach(function (aba) {
        aba.botao.className = "som-modo" + (vivo.aba === aba.id ? " on" : "");
        aba.botao.setAttribute("aria-selected", vivo.aba === aba.id ? "true" : "false");
      });
    }

    // esconder guardando o valor que estava lá: quem já estava escondido pela
    // própria aba Takes continua escondido quando o editor volta
    function mostrarIrmaos(ver) {
      var filhos = body.children || [], i, no, ehHost;
      for (i = 0; i < filhos.length; i++) {
        no = filhos[i];
        ehHost = abas.some(function (aba) { return aba.host === no; });
        if (no === barra || ehHost || !no.style) { continue; }
        if (ver) {
          if (no._tkrEscondido) {
            no.style.display = no._tkrDisplay || "";
            no._tkrEscondido = false;
          }
        } else if (!no._tkrEscondido) {
          no._tkrDisplay = no.style.display || "";
          no.style.display = "none";
          no._tkrEscondido = true;
        }
      }
    }

    // a classe no corpo é o que esconde o que a Takes pendura DEPOIS desta
    // montagem (abrirEm é consumido antes de existir busca/grid) — ver .tkr-so-subaba
    function marcarCorpo(soSubAba) {
      var atual = String(body.className || "").replace(/\s*\btkr-so-subaba\b/g, "").replace(/^\s+/, "");
      body.className = soSubAba ? (atual ? atual + " " : "") + "tkr-so-subaba" : atual;
    }

    function trocar(qual, abertura) {
      var alvo = abaPorId(String(qual || "")) || abaPorId("takes"), anterior = abaPorId(vivo.aba);
      if (anterior && anterior.def && anterior !== alvo && anterior.montada) {
        anterior.montada = false;
        try { if (typeof anterior.def.desmontar === "function") { anterior.def.desmontar(); } } catch (eDes) {}
      }
      vivo.aba = alvo.id;
      pintarAbas();
      mostrarIrmaos(vivo.aba === "takes");
      marcarCorpo(vivo.aba !== "takes");
      abas.forEach(function (aba) { if (aba.host) { aba.host.style.display = aba === alvo ? "" : "none"; } });
      if (alvo.id === "resumo") { abrir(); return; }
      if (alvo.def && !alvo.montada) {
        alvo.montada = true;
        try {
          if (typeof alvo.def.montar === "function") { alvo.def.montar(alvo.host, view, api, abertura || null); }
        } catch (eMon) {}
      }
    }

    function pasta() { return pastaDoProjeto(view); }
    function listaAcervos() {
      var lista = acervosDaPasta(pasta()), nomes = [], i, nome;
      for (i = 0; i < lista.length; i++) { nomes.push(lista[i].nome); }
      if (!nomes.length) {
        for (i = 0; i < ((view && view.takes) || []).length; i++) {
          nome = String(view.takes[i].evento || "");
          if (nome && nomes.indexOf(nome) < 0) { nomes.push(nome); }
        }
      }
      return nomes;
    }
    function garantirAcervo() {
      var lista = listaAcervos();
      if (!vivo.acervo && lista.length) { vivo.acervo = lista[0]; }
      return lista;
    }
    function takesDoAcervoAtual() {
      var todos = (view && view.takes) || [], out = [], i, etiquetados = 0;
      if (!vivo.acervo) { return todos; }
      for (i = 0; i < todos.length; i++) {
        if (String(todos[i].evento || "")) { etiquetados++; }
        if (String(todos[i].evento || "") === vivo.acervo) { out.push(todos[i]); }
      }
      // Acervos de versões antigas não tinham o campo evento nos cards.
      return etiquetados ? out : todos;
    }

    // o resultado da última rodada (que pode ter começado em OUTRA montagem)
    // manda; sem ele, vale o que está no disco. Falha nunca apaga o que existe:
    // saída sem dados cai de volta no resumo gravado.
    function carregar() {
      garantirAcervo();
      var saida = saidaDaPasta(pasta(), vivo.acervo);
      vivo.lido = true;
      vivo.erro = saida ? saida.erro : "";
      vivo.semChave = saida ? saida.semChave : false;
      vivo.dados = (saida && saida.dados) || ler(pasta(), vivo.acervo);
    }
    function recarregar() {
      vivo.lido = false;
      vivo.okAssim = false;
      vivo.okAssimFala = false;
      carregar();
      pintar();
    }
    function abrir() {
      if (!vivo.lido) { carregar(); }
      pintar();
    }

    function pintar() {
      var gerando = geracaoDaPasta(pasta(), vivo.acervo), comResumo = !!(vivo.dados && vivo.dados.md);
      // o retrato do livro só é lido quando há resumo na tela (a linha da
      // fonte e a faixa das escolhidas); durante a geração, nada de projeção
      var livro = (!gerando && comResumo) ? livroDoResumo(pasta(), vivo.acervo) : null;
      render(host, {
        takes: takesDoAcervoAtual(), acervos: garantirAcervo(), acervo: vivo.acervo,
        dados: vivo.dados,
        gerando: gerando,
        progresso: _geracao.progresso,
        progressoK: _geracao.k, progressoN: _geracao.n,
        erro: vivo.erro, semChave: vivo.semChave, okAssim: vivo.okAssim,
        okAssimFala: vivo.okAssimFala,
        temChave: temChaveDaIA(),
        livro: livro,
        roteiroAprovado: !!(livro && vivo.dados.fala_fonte === "escolhidos" &&
          roteiroAprovado(pasta(), vivo.dados)),
        aoGerar: function (forcar) { gerar(pasta(), vivo.acervo, forcar); },
        // «usar as falas escolhidas» e o «Refazer» da faixa: escolhidos, forçado
        aoUsarEscolhidas: function () {
          gerar(pasta(), vivo.acervo, true, { falaLivro: "escolhidos" });
        },
        // «voltar ao acervo»: sem entrada deste acervo no livro, o pedido de sempre
        aoVoltarAcervo: function () {
          var modo = temEntradaDoAcervo(entradasDoLivro(pasta()), vivo.acervo) ? "acervo" : "";
          gerar(pasta(), vivo.acervo, true, { falaLivro: modo });
        },
        aoSelecionarAcervo: function (nome) {
          vivo.acervo = String(nome || ""); vivo.lido = false; vivo.okAssim = false;
          vivo.okAssimFala = false;
          carregar(); pintar();
        },
        aoCancelar: cancelar,
        aoOkAssim: function () { vivo.okAssim = true; pintar(); },
        aoOkAssimFala: function () { vivo.okAssimFala = true; pintar(); },
        aoCitar: citar,
        aoCitarFala: citarNaFalas
      });
    }

    // [Pessoa · 0:12](fala:<trechoId>) e «Quem disse o quê»: troca para a
    // sub-aba FALAS já no trecho (abertura {trechoId} = a mesma de
    // VIBE.takesFalas.abrirEm: realça, abre dobra/família e rola até o card).
    // Sem a FALAS registrada neste painel, avisa em vez de fingir.
    function citarNaFalas(trechoId) {
      var id = String(trechoId == null ? "" : trechoId);
      if (!id) { return; }
      if (abaPorId("falas")) { trocar("falas", { trechoId: id }); return; }
      toast("A aba FALAS não está disponível neste painel — o trecho não pôde ser aberto.", "info");
    }

    // §7.4: a citação não rola até o take (o card não tem id no DOM e o grid
    // é preguiçoso) — ela cai na busca que a aba Takes já tem, que casa pelo
    // NOME DO ARQUIVO. Rótulo honesto: filtra por arquivo, não pelo take
    // exato; se o arquivo virou 5 takes, os 5 aparecem.
    function citar(src) {
      var alvo = String(src == null ? "" : src), achou = false;
      if (!alvo) { return; }
      // o grid volta a aparecer ANTES de refiltrar: repintar escondido faria as
      // miniaturas nascerem sem largura
      trocar("takes");
      try {
        achou = !!(VIBE.views && VIBE.views.takes && VIBE.views.takes.buscarPorFonte &&
          VIBE.views.takes.buscarPorFonte(alvo));
      } catch (e) { achou = false; }
      if (achou) {
        toast("Mostrando os takes de " + alvo +
          " — o botão «limpar filtros» traz todos de volta.", "info");
      }
    }

    var api = { host: host, barra: barra, trocar: trocar, pintar: pintar,
      recarregar: recarregar, aba: function () { return vivo.aba; } };
    _viva = api;     // a montagem mais nova é quem recebe as notícias da geração
    if (_abrirEm) {
      var pedido = _abrirEm;
      _abrirEm = null;
      if (pedido.id === "resumo") {
        if (pedido.opts.acervo) { vivo.acervo = pedido.opts.acervo; }
        trocar("resumo");
      } else if (abaPorId(pedido.id)) {
        trocar(pedido.id, pedido.opts);
      }
    }
    return api;
  }

  VIBE.takesResumo = {
    ler: ler,
    estado: estado,
    novosDesde: novosDesde,
    mdParaHtml: mdParaHtml,
    render: render,
    montarSubAba: montarSubAba,
    // as portas da etapa 7 da aba Produzir (F4.7): o motor continua aqui, com
    // UM call site de rodarPython — a etapa só fala por estas janelas
    gerar: gerar,
    cancelar: cancelar,
    geracao: geracao,
    assinarGeracao: assinarGeracao,
    takesNoDisco: takesNoDisco,
    acervosDaPasta: acervosDaPasta,
    caminhoResumo: caminhoResumo,
    abrirNoResumo: abrirNoResumo,
    // registro plugável de sub-abas (FALAS se registra aqui)
    registrarSubAba: registrarSubAba,
    subAbasRegistradas: subAbasRegistradas,
    abrirEm: abrirEm,
    // Fala 2.0 (F4): o retrato do livro que a tela usa, a régua da faixa das
    // escolhidas e os pedaços do md — portas puras para testes e CDP
    livroDoResumo: livroDoResumo,
    falasMudaram: falasMudaram,
    dividirMd: dividirMd,
    fmtMinSeg: fmtMinSeg,
    _modoDoPedido: modoDoPedido,
    _argsDoResumo: argsDoResumo
  };
})();
