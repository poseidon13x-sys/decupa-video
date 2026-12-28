/* DECUPA.VIDEO v4 — falas-narrativa-ui.js
   A CONVERSA da sub-aba FALAS (Fala 2.0 · F3 do painel, fase P3): «Montar o
   vídeo». Contrato visual = mockup v3 aprovado
   (docs/superpowers/specs/mockups-2026-09-25/falas-2.html, seção «conversa»,
   momentos 1 e 2): cabeçalho (título · «2 de 3 respondidas» com pips ou o
   resumo «1 min · <destino>» · custo «até agora US$ 0,03»; com
   alvo do Diretor, a linha «alvo vindo do Diretor: …» e «regerar com
   respiros»), a mensagem «IA · leu os N clipes» (rostos, números, temas), as
   perguntas como chips (uma escolha por grupo, «decida por mim» tracejado,
   opção com fala real = miniatura + duração), as mensagens do editor, as
   propostas empilhadas («mudou: …», partes, blocos com miniatura), a resposta
   à proposta atual (fecho da IA, chips, Aprovar e enviar / Aprovar / Copiar
   texto, desfazer), o progresso do trabalho com «cancelar» e o campo de
   texto que responde ou pede («Montar ▸ ~US$» · «modelos: … ⚙»).

   Sem estado próprio de negócio: tudo vem de VIBE.falasNarrativa (plano +
   arquivos do motor) e de VIBE.falasIA (modelos, preço). Repinta pela
   assinatura do falasNarrativa, por partes: o campo de texto é criado UMA vez
   por montagem e nunca é recriado (o que a pessoa digita não some quando o
   motor responde); os botões têm data-foco e recebem o foco de volta.

   Montagem: VIBE.falasNarrativaUI.montar(host, api) — takes-falas.js chama no
   nó div.tkf2-conversa com a api da lista (escopo, trechos, trecho,
   miniatura, focarTrecho, …). Sem api (teste isolado), a miniatura vira o
   placeholder de iniciais numa cor por pessoa e o escopo vem da ponte.

   Botões: todos nascem na fábrica botao(rótulo, classes, ação, dados), com o
   crachá data-btn = ação e os parâmetros em data-*; o clique vai para UM
   despachante (ACOES[data-btn]). Nenhum HTML montado com dado: texto de IA
   (temas, perguntas, opções, fecho, sugestões, mudou, falas) só por
   textContent. CSS: v4.css, regras .tkf2-cv* (prefixo tkf2-). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var CORES = 8;              // placeholder da miniatura: uma cor por pessoa (tkf2-cor-0..7)
  var MAX_ROSTOS = 8;         // mockup: 8 rostos + «+N outras»
  var MAX_TEMAS = 6;
  var MAX_PIPS = 9;
  var PAPEIS = ["grosso", "forte", "juiz"];
  var ROTULO_PAPEL = { grosso: "Rascunho", forte: "Montagem", juiz: "Juiz" };
  var ETAPA_PADRAO = { analisar: "lendo as falas", perguntar: "pensando nas perguntas", montar: "montando a proposta",
    estimar: "estimando o custo", listar: "listando" };
  var TXT = {
    titulo: "Montar o vídeo",
    aria: "conversa: montar o vídeo",
    custoTitulo: "gasto de IA nesta conversa",
    naoLi: "Ainda não li as falas deste material.",
    naoLiResto: "Posso ler agora (quem fala, os temas, as mais fortes) e perguntar só o que faltar. Ou toque em Montar e eu decido o resto.",
    ler: "Ler as falas ▸",
    fim: "Já sei o suficiente. Toque em Montar quando quiser.",
    placeholder: "responder ou pedir algo… ex.: «mais curto» ou «tira a última fala»",
    placeholderTrocar: "qual fala trocar? ex.: «troca a 2ª por outra da mesma pessoa»",
    rotuloEntrada: "Responder ou pedir algo",
    dica: "escreva à vontade: a IA usa o que você disse junto com as respostas acima",
    montar: "Montar ▸ ",
    montarTitulo: "monta a proposta; o que ficar sem resposta, a IA decide",
    enviar: "Enviar",
    vazio: "Escreva o que você quer mudar.",
    taBom: "Tá bom assim?",
    taBomResto: " Você pode responder com opções ou escrever.",
    semProposta: "Ainda não tem proposta para aprovar.",
    copiado: "Texto da proposta copiado.",
    naoCopiou: "Não consegui copiar sozinho: selecione o texto abaixo e copie.",
    desfeito: "Desfeito: as falas voltaram como estavam antes de aprovar.",
    reserva: "Uma etapa da IA não respondeu e eu usei a reserva; o resultado está aqui mesmo assim.",
    interrompido: "O painel recarregou no meio do trabalho e o resultado não chegou. Nada foi mudado — é só rodar de novo.",
    contexto: "O material ficou grande demais para o modelo escolhido: marque menos falas (✕ fora nos cards) ou troque o modelo.",
    cancelado: "Cancelado. Nada foi gravado desta vez.",
    semJuiz: "O juiz não conferiu esta proposta (desligado ou sem resposta)."
  };
  var ERROS = {
    sem_chave: "Falta a chave da OpenRouter em Ajustes › Chaves de IA.",
    sem_credito: "A conta da OpenRouter ficou sem crédito. Coloque crédito e tente de novo.",
    modelo_indisponivel: "O modelo escolhido não está disponível agora. Troque o modelo em «modelos».",
    ocupado: "Tem outro trabalho rodando agora. Quando ele terminar, tente de novo.",
    sem_trechos: "Não achei falas neste material para montar.",
    json_invalido: "A IA respondeu algo que não deu para ler. Tente de novo.",
    sem_ponte: "O painel não conseguiu falar com o motor agora.",
    falhou: "Não deu certo desta vez. Tente de novo."
  };

  var _vivo = null;           // a montagem que está na tela

  // ---------------------------------------------------------------- utilidades
  function N() { var n = VIBE.falasNarrativa; return n && typeof n.abrir === "function" ? n : null; }
  function IA() { return VIBE.falasIA || null; }
  function tem(obj, fn) { return !!(obj && typeof obj[fn] === "function"); }
  function chamar(obj, fn, args, padrao) {
    if (!tem(obj, fn)) { return padrao; }
    try { return obj[fn].apply(obj, args || []); } catch (e) { return padrao; }
  }
  function texto(v) { return String(v == null ? "" : v); }
  function num(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") { return null; }
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function ehObjeto(v) { return !!v && typeof v === "object" && !ehLista(v); }
  function lista(v) { return ehLista(v) ? v : []; }
  function aparar(s) { return texto(s).replace(/^\s+|\s+$/g, ""); }
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = texto(conteudo); }
    return e;
  }
  function add(pai, filho) { if (pai && filho) { pai.appendChild(filho); } return filho; }
  function limpar(no) { while (no && no.firstChild) { no.removeChild(no.firstChild); } }
  /* fábrica de TODOS os botões da conversa: crachá data-btn = ação, parâmetros
     em data-*, clique no despachante único (ACOES) */
  function botao(rotulo, classe, acao, dados) {
    var b = el("button", classe, rotulo), k;
    b.type = "button";
    b.setAttribute("data-btn", acao);
    for (k in (dados || {})) { if (dados.hasOwnProperty(k)) { b.setAttribute("data-" + k, texto(dados[k])); } }
    b.addEventListener("click", function (ev) { despachar(b, ev); });
    return b;
  }
  function dado(b, k) { try { return b && b.getAttribute ? b.getAttribute("data-" + k) : null; } catch (e) { return null; } }
  function pressionado(b, on) { b.setAttribute("aria-pressed", on ? "true" : "false"); return b; }
  function toast(msg, tipo) { try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, tipo || "info"); } } catch (e) {} }
  function erro(e) { toast(texto((e && e.message) || e || ERROS.falhou).replace(/^ERRO[: ]*/i, ""), "erro"); }
  function depois(fn) { try { setTimeout(fn, 0); } catch (e) { fn(); } }

  // ---------------------------------------------------------------- formatos
  function dec(v, casas) { return Number(v).toFixed(casas).replace(".", ","); }
  /* 11,1 s */
  function fmtS(s) { var n = num(s); return n === null ? "—" : dec(Math.round(n * 10) / 10, 1) + " s"; }
  /* 0:14 · 1:00 · 1:02:03 */
  function mmss(s) {
    var t = Math.max(0, Math.round(num(s) || 0)), h = Math.floor(t / 3600), m = Math.floor((t - h * 3600) / 60), r = t % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (r < 10 ? "0" : "") + r;
  }
  /* alvo em fala de gente: 40 s · 1 min · 1:30 */
  function fmtAlvo(s) {
    var n = num(s);
    if (n === null) { return ""; }
    if (n < 60) { return Math.round(n) + " s"; }
    if (Math.round(n) % 60 === 0) { return Math.round(n) / 60 + " min"; }
    return mmss(n);
  }
  /* minutagem de voz: 27,8 s · 16,7 min */
  function fmtVoz(s) { var n = num(s) || 0; return n < 60 ? fmtS(n) : dec(Math.round(n / 6) / 10, 1) + " min"; }
  function pct(v) { var n = num(v); return n === null ? "—" : Math.round(n * 100) + " %"; }
  function plural(n, um, varios) { return n + " " + (n === 1 ? um : varios); }
  function preco(usd, opts) {
    var ia = IA();
    if (tem(ia, "formatarPreco")) { try { return ia.formatarPreco(usd, opts); } catch (e) {} }
    return (opts && opts.aprox ? "~" : "") + "US$ " + dec(num(usd) || 0, 2);
  }
  function faixa(min, max) {
    var ia = IA();
    if (tem(ia, "formatarFaixa")) { try { return ia.formatarFaixa(min, max); } catch (e) {} }
    return preco(max, { aprox: true });
  }
  function semExtensao(s) { return texto(s).replace(/\\/g, "/").replace(/^.*\//, "").replace(/\.[^.]+$/, ""); }
  /* as 5 primeiras palavras, para citar uma fala sem repetir o texto inteiro */
  function eco(t) {
    var p = aparar(t).split(/\s+/).filter(Boolean);
    return p.slice(0, 5).join(" ") + (p.length > 5 ? "…" : "");
  }
  function normalizar(s) {
    s = texto(s).toLowerCase();
    var de = "áàâãäéèêëíìîïóòôõöúùûüç", para = "aaaaaeeeeiiiiooooouuuuc", out = "", i, j;
    for (i = 0; i < s.length; i++) { j = de.indexOf(s.charAt(i)); out += j >= 0 ? para.charAt(j) : s.charAt(i); }
    return out.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").replace(/^ | $/g, "");
  }

  // ---------------------------------------------------------------- lista (api do takes-falas)
  function api(v) { return v && v.api ? v.api : null; }
  function escopo(v) {
    var a = api(v), e = null;
    if (a && typeof a.escopo === "function") { try { e = a.escopo(); } catch (x) { e = null; } }
    if (!ehObjeto(e)) { e = {}; }
    if (!e.pasta) { e.pasta = texto(chamar(VIBE.ponte, "pastaTrabalho", [], "")); }
    return { pasta: texto(e.pasta).replace(/\\/g, "/"), acervo: texto(e.acervo || ""), entradaId: texto(e.entradaId || "") };
  }
  function trechos(v) {
    var a = api(v), l = null;
    if (a && typeof a.trechos === "function") { try { l = a.trechos(); } catch (e) { l = null; } }
    // a FALAS monta a conversa antes da 1ª pintura da lista: lista ainda vazia = lê o livro
    if (!ehLista(l) || !l.length) { l = chamar(VIBE.livroFalas, "trechos", [null, escopo(v).pasta], null); }
    return ehLista(l) ? l : [];
  }
  function trecho(v, id) {
    var a = api(v), t = null, l, i;
    if (!id) { return null; }
    if (a && typeof a.trecho === "function") { try { t = a.trecho(id); } catch (e) { t = null; } }
    if (t) { return t; }
    l = trechos(v);
    for (i = 0; i < l.length; i++) { if (l[i] && l[i].id === id) { return l[i]; } }
    return null;
  }
  function durTrecho(t) {
    var d = num(t && (t.duracaoAposCortes != null ? t.duracaoAposCortes : t.duracao));
    if (d === null && t) { d = (num(t.out) || 0) - (num(t["in"]) || 0); }
    return d || 0;
  }
  /* placeholder da miniatura sem a api: iniciais numa cor por pessoa (mesma regra do takes-falas) */
  function corDe(id) {
    var s = texto(id), h = 0, i;
    for (i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) % 100003; }
    return h % CORES;
  }
  function iniciais(nome) {
    var partes = aparar(nome).split(/[^0-9A-Za-zÀ-ÿ]+/).filter(Boolean);
    if (!partes.length) { return "?"; }
    if (partes.length > 1 && /^\d+$/.test(partes[1])) { return (partes[0].charAt(0) + partes[1]).toUpperCase().slice(0, 3); }
    return partes[0].slice(0, 2).toUpperCase();
  }
  /* t = trecho, bloco (trechoId) ou pessoa {pessoa, pessoaId, sprite};
     opts {tamanho:'g'|'m'|'p', clicavel} — a do takes-falas quando a api existe */
  function miniatura(v, t, opts) {
    var a = api(v), no = null, tam;
    opts = opts || {};
    t = t || {};
    if (a && typeof a.miniatura === "function") { try { no = a.miniatura(t, opts); } catch (e) { no = null; } }
    if (no) { return no; }
    tam = opts.tamanho || "m";
    no = el("span", "tkf2-th tkf2-th-" + tam + " tkf2-cor-" + corDe(t.pessoaId || t.pessoa_id || t.pessoa || t.nome),
      iniciais(t.pessoa || t.nome));
    no.setAttribute("aria-hidden", "true");
    return no;
  }
  function focarTrecho(v, id) {
    var a = api(v);
    if (a && typeof a.focarTrecho === "function") { try { return a.focarTrecho(id); } catch (e) { return false; } }
    return chamar(VIBE.takesFalas, "focarTrecho", [id], false);
  }

  // ---------------------------------------------------------------- montar / desmontar
  function montar(host, apiDaLista) {
    if (_vivo) { desmontar(); }
    if (!host || !host.appendChild) { return null; }
    var v = { host: host, api: apiDaLista || null, nos: {}, soltar: [], escolhas: {}, perguntou: {}, porque: {},
      trab: null, erro: null, aviso: null, modelosAberto: false, aceitando: false, encadear: false,
      trocando: false, ultimoAceite: null, modoPendente: null, modalModo: null };
    var n = N(), e, sol;
    _vivo = v;
    limpar(host);
    if (!n) { return v; }                       // sem o módulo do motor: a conversa não aparece
    e = escopo(v);
    try { n.abrir(e.pasta, { acervo: e.acervo, entradaId: e.entradaId }); } catch (x) {}
    construir(v);
    if (tem(n, "assinar")) { sol = n.assinar(function (ev) { aoEvento(v, ev); }); if (typeof sol === "function") { v.soltar.push(sol); } }
    if (tem(IA(), "assinar")) {
      sol = IA().assinar(function () { if (_vivo === v) { pintar(v); } });
      if (typeof sol === "function") { v.soltar.push(sol); }
    }
    pintar(v);
    return v;
  }
  function desmontar() {
    var v = _vivo, i;
    if (!v) { return; }
    for (i = 0; i < v.soltar.length; i++) { try { v.soltar[i](); } catch (e) {} }
    v.soltar = [];
    try { if (v.modalModo && v.modalModo.fechar) { v.modalModo.fechar(); } } catch (e2) {}
    limpar(v.host);
    _vivo = null;
  }
  /* a FALAS monta a conversa num nó que ainda vai entrar no documento: vale a montagem viva, não isConnected */
  function conectado(v) { return !!(v && _vivo === v && v.host); }
  function repintar() { if (_vivo) { pintar(_vivo); } }

  /* a estrutura fixa: cabeçalho, fio da conversa e linha do trabalho são
     repintados; o compositor (campo de texto) nasce aqui e nunca é recriado */
  function construir(v) {
    var raiz = el("section", "tkf2-cv"), nos = v.nos;
    raiz.setAttribute("aria-label", TXT.aria);
    nos.raiz = raiz;
    nos.cab = add(raiz, el("header", "tkf2-cv-cab"));
    nos.fio = add(raiz, el("div", "tkf2-cv-fio"));
    nos.trab = add(raiz, el("div", "tkf2-cv-trab"));
    nos.trab.setAttribute("aria-live", "polite");
    nos.compor = add(raiz, compositor(v));
    v.host.appendChild(raiz);
  }

  // ---------------------------------------------------------------- eventos do motor
  function aoEvento(v, ev) {
    if (!conectado(v)) { return; }
    var t = ev && ev.tipo;
    if (t === "rodando") {
      v.trab = { sub: ev.sub, n: ev.n, k: 0, total: 0, etapa: "" };
      v.erro = null; v.aviso = null;
    } else if (t === "progresso") {
      if (!v.trab) { v.trab = { sub: ev.sub, n: null }; }
      v.trab.k = num(ev.k) || 0; v.trab.total = num(ev.n) || 0; v.trab.etapa = texto(ev.etapa);
      pintarTrab(v); atualizarCompor(v);
      return;
    } else if (t === "cancelando") {
      if (v.trab) { v.trab.cancelando = true; }
      pintarTrab(v);
      return;
    } else if (t === "pronto" || t === "falhou") {
      v.trab = null;
      aoTerminar(v, ev.sub, ev.envelope || {});
    } else if (t === "recusado") {
      v.trab = null;
      v.erro = ev.envelope || { estado: "falhou" };
    } else if (t === "adotado" || t === "interrompido" || t === "aberto") {
      v.trab = null;
    }
    pintar(v);
  }
  function aoTerminar(v, sub, env) {
    if (!env.ok) { v.erro = env; v.aviso = null; v.encadear = false; return; }
    v.erro = null;
    v.aviso = env.estado && env.estado !== "pronto" ? env : null;
    if (sub === "analisar" && v.encadear) {
      v.encadear = false;
      depois(function () { if (_vivo === v) { seguirPerguntando(v); } });
    }
  }
  /* depois da leitura (ou de uma rodada respondida), a próxima rodada de perguntas —
     só enquanto não há proposta e a IA não disse «fim» */
  function seguirPerguntando(v, rodada) {
    var n = N(), passo = chamar(n, "proximoPasso", [], null), plano = chamar(n, "atual", [], null) || {};
    if (!passo || passo.sub !== "perguntar" || chamar(n, "ultimaVersao", [], 0) > 0 || plano.fimPerguntas) { return null; }
    if (rodada && passo.rodada !== rodada) { return null; }
    if (v.perguntou[passo.rodada]) { return null; }
    v.perguntou[passo.rodada] = true;
    return chamar(n, "rodar", ["perguntar", { rodada: passo.rodada }], null);
  }
  function rodando(v) { return !!(v.trab || chamar(N(), "rodando", [], false)); }

  // ---------------------------------------------------------------- foco e pintura
  function ativo() { try { return document.activeElement || null; } catch (e) { return null; } }
  function dentroDe(no, pai) {
    var k = 0;
    while (no && k < 200) { if (no === pai) { return true; } no = no.parentNode; k++; }
    return false;
  }
  function chaveDeFoco(no) { try { return no && no.getAttribute ? (no.getAttribute("data-foco") || "") : ""; } catch (e) { return ""; } }
  /* o botão com foco (teclado) volta a ter foco depois da repintura; o campo de
     texto mora no compositor, que nunca é recriado */
  function capturarFoco(v) {
    var a = ativo(), c = chaveDeFoco(a);
    if (!a || !c || dentroDe(a, v.nos.compor) || !dentroDe(a, v.nos.raiz)) { return null; }
    return c;
  }
  function acharFoco(no, chave) {
    var i, achado;
    if (!no) { return null; }
    if (chaveDeFoco(no) === chave) { return no; }
    for (i = 0; i < (no.children || []).length; i++) { achado = acharFoco(no.children[i], chave); if (achado) { return achado; } }
    return null;
  }
  function restaurarFoco(v, chave) {
    if (!chave) { return; }
    var alvo = acharFoco(v.nos.raiz, chave);
    try { if (alvo && alvo.focus) { alvo.focus(); } } catch (e) {}
  }
  function comFoco(b, chave) { b.setAttribute("data-foco", chave); return b; }
  function pintar(v) {
    if (!conectado(v) || !v.nos.raiz) { return; }
    var foco = capturarFoco(v);
    pintarCab(v);
    pintarFio(v);
    pintarTrab(v);
    atualizarCompor(v);
    restaurarFoco(v, foco);
  }

  // ---------------------------------------------------------------- respostas (chips)
  function numeroDe(h, re) { var m = re.exec(texto(h && h.ref)); return m ? Number(m[1]) : (Number(h && h.rodada) | 0); }
  function respostaSalva(plano, r, qid) {
    var rs = lista(plano && plano.respostas), i, j, it;
    for (i = 0; i < rs.length; i++) {
      if ((Number(rs[i] && rs[i].rodada) | 0) !== r) { continue; }
      for (j = 0; j < lista(rs[i].respostas).length; j++) {
        it = rs[i].respostas[j];
        if (it && texto(it.id) === qid) {
          return { escolhas: lista(it.escolhas).slice(), decidaPorMim: !!(it.decidaPorMim || it.decida_por_mim), outro: it.outro };
        }
      }
    }
    return null;
  }
  function rodadaRespondida(plano, r) {
    var rs = lista(plano && plano.respostas), i;
    for (i = 0; i < rs.length; i++) { if ((Number(rs[i] && rs[i].rodada) | 0) === r) { return true; } }
    return false;
  }
  function selecao(v, plano, r, qid) { return (v.escolhas[r] && v.escolhas[r][qid]) || respostaSalva(plano, r, qid); }
  function temEscolha(sel) { return !!(sel && (sel.decidaPorMim || lista(sel.escolhas).length || sel.outro)); }
  function rotuloDaEscolha(e, q) {
    var op = typeof e === "number" ? lista(q && q.options)[e] : null;
    return op ? texto(op.label) : texto(e);
  }
  function marcada(sel, q, j) {
    var es = lista(sel && sel.escolhas), lab = texto((lista(q.options)[j] || {}).label), i;
    if (!sel || sel.decidaPorMim) { return false; }
    for (i = 0; i < es.length; i++) { if (es[i] === j || texto(es[i]) === lab) { return true; } }
    return false;
  }
  function rodadas() {
    var n = N(), ult = chamar(n, "ultimaRodada", [], 0) || 0, out = [], r, pg;
    for (r = 1; r <= ult; r++) { pg = chamar(n, "perguntas", [r], null); if (pg) { out.push({ r: r, pg: pg }); } }
    return out;
  }
  function contarRespostas(v, plano) {
    var rs = rodadas(), total = 0, feitas = 0, i, j, qs;
    for (i = 0; i < rs.length; i++) {
      qs = lista(rs[i].pg.questions);
      for (j = 0; j < qs.length; j++) { total++; if (temEscolha(selecao(v, plano, rs[i].r, texto(qs[j].id)))) { feitas++; } }
    }
    return { total: total, feitas: feitas };
  }
  /* «1 min · <destino>»: o alvo e o destino já decididos */
  function resumoDoPedido(v, plano, props) {
    var ult = props[props.length - 1] || {}, alvo = num(plano.alvo_s), partes = [], rs = rodadas(), uso = "", i, j, q, sel;
    if (alvo === null) { alvo = num(ult.alvo_s); }
    if (alvo !== null) { partes.push(fmtAlvo(alvo)); }
    for (i = 0; i < rs.length && !uso; i++) {
      for (j = 0; j < lista(rs[i].pg.questions).length; j++) {
        q = rs[i].pg.questions[j];
        if (texto(q && q.id) !== "uso") { continue; }
        sel = selecao(v, plano, rs[i].r, "uso");
        if (sel && !sel.decidaPorMim && lista(sel.escolhas).length) { uso = rotuloDaEscolha(sel.escolhas[0], q); }
      }
    }
    if (uso) { partes.push(uso.charAt(0).toLowerCase() + uso.slice(1)); }
    return partes.join(" · ");
  }

  // ---------------------------------------------------------------- cabeçalho
  function pintarCab(v) {
    var c = v.nos.cab, n = N(), plano = chamar(n, "atual", [], null) || {}, props = chamar(n, "propostas", [], []) || [];
    var cont, res, custo, ct;
    limpar(c);
    add(c, el("h2", "tkf2-cv-tit", TXT.titulo));
    if (props.length) {
      res = resumoDoPedido(v, plano, props);
      if (res) { add(c, el("span", "tkf2-cv-resumo", res)); }
    } else {
      cont = contarRespostas(v, plano);
      if (cont.total) { add(c, progresso(cont)); }
    }
    custo = chamar(n, "custoReal", [], null);
    ct = add(c, el("span", "tkf2-cv-custo", "até agora " + (custo && custo.texto ? custo.texto : preco(0))));
    ct.title = TXT.custoTitulo;
    if (chamar(n, "origemAlvo", [], "falas") === "diretor") { add(c, linhaDiretor(v)); }
  }
  function progresso(cont) {
    var p = el("span", "tkf2-cv-prog"), pips = add(p, el("span", "tkf2-cv-pips")), i;
    p.setAttribute("aria-live", "polite");
    pips.setAttribute("aria-hidden", "true");
    for (i = 0; i < Math.min(cont.total, MAX_PIPS); i++) { add(pips, el("i", i < cont.feitas ? "on" : "")); }
    add(p, el("span", "tkf2-cv-prog-tx", cont.feitas + " de " + cont.total + " respondidas"));
    return p;
  }
  /* «alvo vindo do Diretor: 1:22 (música 1:29 − folga 0:07)» + «regerar com respiros» */
  function linhaDiretor(v) {
    var d = chamar(N(), "alvoDoDiretor", [], null) || {}, linha = el("div", "tkf2-cv-diretor"), frase, b;
    frase = "alvo vindo do Diretor: " + (num(d.alvo_s) !== null ? mmss(d.alvo_s) : "—");
    if (num(d.musica_s) !== null) { frase += " (música " + mmss(d.musica_s) + " − folga " + mmss(d.folga_s || 0) + ")"; }
    add(linha, el("span", "tkf2-cv-diretor-tx", frase));
    b = add(linha, comFoco(botao("regerar com respiros", "tkf2-cv-sug", "respiros"), "respiros"));
    b.title = "monta de novo com 8 % de respiro entre as falas (alvo × 0,92)";
    b.disabled = rodando(v);
    return linha;
  }

  // ---------------------------------------------------------------- fio da conversa
  function msg(quem) {
    var m = el("div", "tkf2-cv-msg tkf2-cv-" + quem), q;
    if (quem === "ia") { q = add(m, el("span", "tkf2-cv-quem")); add(q, el("b", null, "IA")); m._quem = q; }
    return m;
  }
  function msgEu(t) { var m = msg("eu"); m.textContent = texto(t); return m; }
  function anterior(props, k) {
    var melhor = null, i;
    for (i = 0; i < props.length; i++) { if (props[i].n < k && (!melhor || props[i].n > melhor.n)) { melhor = props[i]; } }
    return melhor;
  }
  function pintarFio(v) {
    var f = v.nos.fio, n = N(), plano = chamar(n, "atual", [], null) || {}, h = lista(plano.historico);
    var props = chamar(n, "propostas", [], []) || [], porN = {}, feitos = {}, a = chamar(n, "analise", [], null);
    var atualN = num(plano.propostaAtual), i, x, k, temLeu = false;
    limpar(f);
    for (i = 0; i < props.length; i++) { porN[props[i].n] = props[i]; }
    if (atualN === null && props.length) { atualN = props[props.length - 1].n; }
    for (i = 0; i < h.length; i++) { if (h[i] && h[i].papel === "ia" && h[i].tipo === "leu") { temLeu = true; } }
    if (!a && !props.length && !(chamar(n, "ultimaRodada", [], 0) > 0) && !rodando(v)) { add(f, msgInicial(v)); }
    if (a && !temLeu) { add(f, msgLeu(v, a)); feitos.leu = true; }
    for (i = 0; i < h.length; i++) {
      x = h[i] || {};
      if (x.papel === "ia" && x.tipo === "leu") {
        if (a && !feitos.leu) { feitos.leu = true; add(f, msgLeu(v, a)); }
      } else if (x.papel === "ia" && x.tipo === "perguntas") {
        k = numeroDe(x, /perguntas-r(\d+)\.json$/);
        if (!feitos["r" + k]) { feitos["r" + k] = true; add(f, msgPerguntas(v, plano, k)); }
      } else if (x.papel === "ia" && x.tipo === "proposta") {
        k = numeroDe(x, /proposta-(\d+)\.json$/);
        if (porN[k] && !feitos["p" + k]) { feitos["p" + k] = true; add(f, msgProposta(v, plano, porN[k], anterior(props, k), k === atualN)); }
      } else if (x.papel === "eu" && x.tipo === "resposta") {
        add(f, msgEu(textoDaResposta(plano, x)));
      } else if (x.papel === "eu" && x.tipo === "texto" && aparar(x.texto)) {
        add(f, msgEu(x.texto));
      }
    }
    // proposta no disco que o histórico não cita (motor rodado por fora): vai no fim
    for (i = 0; i < props.length; i++) {
      if (!feitos["p" + props[i].n]) { add(f, msgProposta(v, plano, props[i], anterior(props, props[i].n), props[i].n === atualN)); }
    }
  }
  /* «10 s · o resto você decide» — o que o editor respondeu na rodada */
  function textoDaResposta(plano, x) {
    var r = numeroDe(x, /perguntas-r(\d+)\.json$/), pg = chamar(N(), "perguntas", [r], null), rs = lista(plano.respostas);
    var itens = null, labels = [], decida = 0, i, j, it, q;
    for (i = 0; i < rs.length; i++) { if ((Number(rs[i] && rs[i].rodada) | 0) === r) { itens = lista(rs[i].respostas); } }
    if (!itens) { return texto(x.texto); }
    for (i = 0; i < itens.length; i++) {
      it = itens[i] || {}; q = null;
      for (j = 0; pg && j < lista(pg.questions).length; j++) { if (texto(pg.questions[j].id) === texto(it.id)) { q = pg.questions[j]; } }
      if (it.decidaPorMim || it.decida_por_mim) { decida++; continue; }
      for (j = 0; j < lista(it.escolhas).length; j++) { labels.push(rotuloDaEscolha(it.escolhas[j], q)); }
      if (it.outro) { labels.push(texto(it.outro)); }
    }
    if (!decida) { return labels.join(", ") || texto(x.texto); }
    return labels.length ? labels.join(", ") + " · o resto você decide" : "você decide";
  }
  function estimativaDe(etapas) {
    var e = chamar(N(), "estimativa", [], null), min = 0, max = 0, achou = false, i, et;
    if (!e) { return ""; }
    if (!etapas) { return texto(e.texto); }
    for (i = 0; i < lista(e.etapas).length; i++) {
      et = e.etapas[i];
      if (et && etapas.indexOf(et.etapa) >= 0) { min += num(et.min_usd) || 0; max += num(et.max_usd) || 0; achou = true; }
    }
    return achou ? faixa(min, max) : texto(e.texto);
  }
  function msgInicial(v) {
    var m = msg("ia"), box = add(m, el("div", "tkf2-cv-leu")), b, p;
    add(box, el("p", "tkf2-cv-numeros tkf2-cv-forte", TXT.naoLi));
    add(box, el("p", "tkf2-cv-numeros", TXT.naoLiResto));
    b = add(box, comFoco(botao(null, "tkf2-cv-btn tkf2-cv-sec", "ler"), "ler"));
    add(b, el("span", null, TXT.ler));
    p = estimativaDe(["analisar", "perguntar"]);
    if (p) { add(b, el("span", "tkf2-cv-preco-g", p)); }
    b.disabled = rodando(v);
    return m;
  }

  // ---------------------------------------------------------------- «IA · leu os N clipes»
  function contarClipes(v, a) {
    var vistos = {}, n = 0, ps = lista(a.pessoas), ts, i, j, f;
    for (i = 0; i < ps.length; i++) {
      for (j = 0; j < lista(ps[i].fontes).length; j++) { f = texto(ps[i].fontes[j]); if (f && !vistos[f]) { vistos[f] = true; n++; } }
    }
    if (n) { return n; }
    ts = trechos(v);
    for (i = 0; i < ts.length; i++) { f = texto(ts[i].fonteId || ts[i].arquivo || ts[i].src); if (f && !vistos[f]) { vistos[f] = true; n++; } }
    return n;
  }
  /* o rosto da pessoa: o quadro de uma fala dela (spriteAbs da projeção) */
  function rostoDe(v, p) {
    var ts = trechos(v), id = texto(p.pessoaId || p.pessoa_id), i, c, k;
    for (i = 0; i < ts.length; i++) {
      if (id && ts[i] && ts[i].pessoaId === id) {
        c = {};
        for (k in ts[i]) { if (ts[i].hasOwnProperty(k)) { c[k] = ts[i][k]; } }
        if (p.nome) { c.pessoa = texto(p.nome); }      // o nome que a leitura mostra ao lado
        return c;
      }
    }
    return { pessoa: texto(p.nome), pessoaId: id, sprite: texto(p.sprite) };
  }
  /* frase com trechos em negrito: [["b", "3 pessoas"], " · ", …] — tudo textContent */
  function frase(classe, partes) {
    var p = el("p", classe), i;
    for (i = 0; i < partes.length; i++) {
      if (ehLista(partes[i])) { add(p, el(partes[i][0], null, partes[i][1])); } else { add(p, el("span", null, partes[i])); }
    }
    return p;
  }
  function msgLeu(v, a) {
    var m = msg("ia"), ps = lista(a.pessoas).filter(function (p) { return p && !p.voz_fora; }), box, ul, li, i, clipes, temas, fortes;
    clipes = contarClipes(v, a);
    add(m._quem, el("span", null, " · leu " + (clipes === 1 ? "1 clipe" : "os " + clipes + " clipes")));
    box = add(m, el("div", "tkf2-cv-leu"));
    if (ps.length) {
      ul = add(box, el("ul", "tkf2-cv-rostos"));
      ul.setAttribute("aria-label", "quem aparece");
      for (i = 0; i < ps.length && i < MAX_ROSTOS; i++) {
        li = add(ul, el("li", "tkf2-cv-rosto"));
        add(li, miniatura(v, rostoDe(v, ps[i]), { tamanho: "p", clicavel: false }));
        add(li, el("span", "tkf2-cv-nome", ps[i].nome || "?"));
      }
      if (ps.length > MAX_ROSTOS) {
        li = add(ul, el("li", "tkf2-cv-rosto"));
        add(li, el("span", "tkf2-th tkf2-th-p", "+" + (ps.length - MAX_ROSTOS))).setAttribute("aria-hidden", "true");
        add(li, el("span", "tkf2-cv-nome", "outras"));
      }
    }
    fortes = lista(a.fortes).length;
    var partes = [["b", plural(ps.length, "pessoa", "pessoas")], " · ", ["b", fmtVoz(a.minutagem_util_s)], " de voz · ",
      ["b", String(fortes)], fortes === 1 ? " fala forte" : " falas fortes"];
    if (num(a.fora_n) > 0) { partes.push(" · ", ["b", String(num(a.fora_n))], " trechos são de quem grava (fora)"); }
    add(box, frase("tkf2-cv-numeros", partes));
    temas = lista(a.temas).map(function (t) { return aparar(ehObjeto(t) ? t.tema : t); }).filter(Boolean).slice(0, MAX_TEMAS);
    if (temas.length) {
      partes = [["span", "Temas"], ["b", temas[0]]];
      if (temas.length > 1) { partes.push(" · " + temas.slice(1).join(" · ")); }
      var pt = add(box, frase("tkf2-cv-temas", partes));
      pt.children[0].className = "tkf2-cv-rot";
    }
    return m;
  }

  // ---------------------------------------------------------------- perguntas
  function msgPerguntas(v, plano, r) {
    var pg = chamar(N(), "perguntas", [r], null), m, box, qs, i;
    if (!pg) { return null; }
    m = msg("ia");
    qs = lista(pg.questions);
    if (!qs.length) { if (pg.fim) { add(m, el("p", "tkf2-cv-fecho", TXT.fim)); } return m; }
    box = add(m, el("div", "tkf2-cv-pergs"));
    for (i = 0; i < qs.length; i++) { if (ehObjeto(qs[i])) { add(box, pergunta(v, plano, r, qs[i])); } }
    return m;
  }
  function pergunta(v, plano, r, q) {
    var qid = texto(q.id), sel = selecao(v, plano, r, qid), d = el("div", "tkf2-cv-perg" + (temEscolha(sel) ? " ok" : ""));
    var p = add(d, el("p", "tkf2-cv-q")), g, j, b;
    d.setAttribute("data-rodada", String(r));
    add(p, el("b", null, q.question || q.header || qid));
    g = add(d, el("div", "tkf2-cv-opcoes"));
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", texto(q.header || qid));
    for (j = 0; j < lista(q.options).length; j++) { add(g, opcao(v, r, q, j, sel)); }
    if (q.decida_por_mim !== false) {
      b = add(g, comFoco(botao("decida por mim", "tkf2-cv-op tkf2-cv-deixa", "responder", { rodada: r, q: qid, op: -1 }),
        "r" + r + ":" + qid + ":-1"));
      pressionado(b, !!(sel && sel.decidaPorMim));
    }
    return d;
  }
  /* opção da pergunta; com trecho_ids reais, vira «fala»: miniatura + rótulo + duração */
  function opcao(v, r, q, j, sel) {
    var op = lista(q.options)[j] || {}, ids = lista(op.trecho_ids || op.trechoIds), ts = [], dur = 0, k, t, b;
    for (k = 0; k < ids.length; k++) { t = trecho(v, texto(ids[k])); if (t) { ts.push(t); dur += durTrecho(t); } }
    b = comFoco(botao(null, "tkf2-cv-op" + (ts.length ? " tkf2-cv-fala" : ""), "responder", { rodada: r, q: texto(q.id), op: j }),
      "r" + r + ":" + texto(q.id) + ":" + j);
    if (ts.length) { add(b, miniatura(v, ts[0], { tamanho: "p", clicavel: false })); }
    add(b, el("span", "tkf2-cv-op-rot", op.label));
    if (ts.length) { add(b, el("span", "tkf2-cv-dur", fmtS(dur))); }
    if (op.description) { b.title = texto(op.description); }
    return pressionado(b, marcada(sel, q, j));
  }

  // ---------------------------------------------------------------- propostas
  function pessoasDe(p) {
    var vistos = {}, n = 0, i, c;
    for (i = 0; i < p.blocos.length; i++) { c = p.blocos[i].pessoa_id || p.blocos[i].pessoa; if (!vistos[c]) { vistos[c] = true; n++; } }
    return n;
  }
  /* partes na ordem da proposta; bloco de parte desconhecida vai no fim, sob o próprio rótulo */
  function gruposDe(p) {
    var ids = [], grupos = [], extra = {}, ordem = [], i, j, b, rot;
    for (i = 0; i < lista(p.partes).length; i++) {
      if (!ehObjeto(p.partes[i])) { continue; }
      ids.push(texto(p.partes[i].id));
      grupos.push({ id: texto(p.partes[i].id), rotulo: texto(p.partes[i].rotulo || p.partes[i].papel || p.partes[i].id), blocos: [] });
    }
    for (i = 0; i < p.blocos.length; i++) {
      b = p.blocos[i]; j = ids.indexOf(texto(b.parte));
      if (j >= 0) { grupos[j].blocos.push(b); continue; }
      rot = texto(b.parte_rotulo || b.papel);
      if (!extra.hasOwnProperty(rot)) { extra[rot] = { id: texto(b.parte), rotulo: rot, blocos: [] }; ordem.push(rot); }
      extra[rot].blocos.push(b);
    }
    grupos = grupos.filter(function (g) { return g.blocos.length > 0; });
    for (i = 0; i < ordem.length; i++) { grupos.push(extra[ordem[i]]); }
    return grupos;
  }
  /* «entrou» (não estava na anterior) · «subiu»/«desceu» (mudou de parte) */
  function mapaDeGrupos(p) {
    var g = p ? gruposDe(p) : [], m = { n: g.length, de: {} }, i, j;
    for (i = 0; i < g.length; i++) { for (j = 0; j < g[i].blocos.length; j++) { m.de[g[i].blocos[j].trechoId] = i; } }
    return m;
  }
  /* subiu/desceu só quando as duas propostas têm o mesmo número de partes */
  function seloDe(tid, grupo, nGrupos, mapaAnt) {
    if (!mapaAnt) { return ""; }
    if (!mapaAnt.de.hasOwnProperty(tid)) { return "entrou"; }
    if (mapaAnt.n !== nGrupos) { return ""; }
    if (grupo < mapaAnt.de[tid]) { return "subiu"; }
    return grupo > mapaAnt.de[tid] ? "desceu" : "";
  }
  function msgProposta(v, plano, p, ant, atual) {
    var m = msg("ia"), box = add(m, el("div", "tkf2-cv-proposta" + (atual ? " atual" : ""))), pc, tot, grupos, i, j, ordem = 0, mud, mapa;
    box.setAttribute("data-n", String(p.n));
    pc = add(box, el("div", "tkf2-cv-pc"));
    add(pc, el("h3", null, "Proposta " + p.n));
    add(pc, el("span", "tkf2-cv-n", plural(p.blocos.length, "fala", "falas") + " · " + plural(pessoasDe(p), "pessoa", "pessoas")));
    tot = add(pc, el("span", "tkf2-cv-total" + (p.fora_da_tolerancia ? " tkf2-cv-fora-tol" : "")));
    add(tot, el("b", null, fmtS(p.duracao_s)));
    if (num(p.alvo_s) !== null) { add(tot, el("span", null, "alvo " + mmss(p.alvo_s))); }
    if (p.fora_da_tolerancia) { tot.title = p.fora_da_tolerancia === "abaixo" ? "ficou abaixo do alvo" : "ficou acima do alvo"; }
    if (p.mudou.length) {
      mud = add(box, el("p", "tkf2-cv-mudou"));
      add(mud, el("b", null, "mudou:"));
      add(mud, el("span", null, lista(p.mudou).map(texto).join(" · ")));
    }
    grupos = gruposDe(p);
    mapa = ant ? mapaDeGrupos(ant) : null;
    for (i = 0; i < grupos.length; i++) {
      add(box, el("div", "tkf2-cv-parte", grupos[i].rotulo.toUpperCase()));
      for (j = 0; j < grupos[i].blocos.length; j++) {
        ordem++;
        add(box, bloco(v, grupos[i].blocos[j], ordem, seloDe(grupos[i].blocos[j].trechoId, i, grupos.length, mapa)));
      }
    }
    if (atual) { respostaAProposta(v, plano, p, m); }
    return m;
  }
  function bloco(v, b, ordem, selo) {
    var d = el("div", "tkf2-cv-bl" + (selo === "entrou" ? " entrou" : "")), f, meta, dur, t;
    t = trecho(v, b.trechoId);
    d.setAttribute("data-trecho", b.trechoId);
    add(d, el("span", "tkf2-cv-i", String(ordem)));
    add(d, miniatura(v, t || b, { tamanho: "m", clicavel: true }));
    f = add(d, comFoco(botao(null, "tkf2-cv-f", "focar", { trecho: b.trechoId }), "focar:" + b.trechoId));
    f.title = "mostrar esta fala na lista";
    add(f, el("span", "tkf2-cv-ftx", b.texto));
    meta = add(f, el("small", "tkf2-cv-fmeta"));
    add(meta, el("span", null, (b.pessoa || "?") + " · " + (b.src || semExtensao(t && t.arquivo)) + " " + mmss(b.in_s)));
    if (selo) { add(meta, el("span", "tkf2-cv-selo " + selo, selo)); }
    dur = add(d, el("span", "tkf2-cv-d" + (b.aviso || !t ? " al" : ""), fmtS(b.dur_s) + (b.aviso || !t ? " ⚠" : "")));
    if (b.aviso) { dur.title = texto(b.aviso); }
    else if (!t) { dur.title = "esta fala não está mais no livro (a transcrição mudou): monte de novo"; }
    return d;
  }

  // ---------------------------------------------------------------- resposta à proposta atual
  function foiAprovada(plano, p) {
    return !!(plano && plano.aprovadaEm && ehObjeto(plano.desfazer) && Number(plano.desfazer.n) === Number(p.n));
  }
  /* «Mais curto (40 s)» ≈ 2/3 do alvo, em múltiplos de 5 s */
  function alvoCurto(alvo) {
    var c = Math.round(alvo * 0.67 / 5) * 5;
    if (c >= alvo || c < 5) { c = Math.round(alvo * 0.67); }
    return Math.max(5, c);
  }
  var FIXOS = ["aprovar", "aprovar assim", "mais emocao", "trocar uma fala", "outra ideia"];
  function respostaAProposta(v, plano, p, m) {
    var ocupado = rodando(v) || v.aceitando, alvo = num(p.alvo_s), g, ac, sg, b, q, i, s, rot, enviado;
    if (p.fecho) { add(m, el("p", "tkf2-cv-fecho", p.fecho)); }
    else { q = add(m, el("p", "tkf2-cv-q")); add(q, el("b", null, TXT.taBom)); add(q, el("span", null, TXT.taBomResto)); }
    if (foiAprovada(plano, p)) {
      enviado = v.ultimoAceite && v.ultimoAceite.enviado && Number(v.ultimoAceite.n) === Number(p.n);
      ac = add(m, el("div", "tkf2-cv-acoes tkf2-cv-aprovada"));
      add(ac, el("span", "tkf2-cv-ok", "Aprovada: " + plural(p.blocos.length, "fala virou escolhida", "falas viraram escolhidas") +
        (enviado ? " e foram pra sequência" : "")));
      b = add(ac, comFoco(botao("desfazer", "tkf2-cv-btn tkf2-cv-ghost", "desfazer"), "desfazer"));
      b.disabled = ocupado;
    } else {
      g = add(m, el("div", "tkf2-cv-opcoes"));
      g.setAttribute("role", "group");
      g.setAttribute("aria-label", "resposta à proposta " + p.n);
      add(g, comFoco(botao("Aprovar", "tkf2-cv-op", "aprovar"), "op-aprovar")).disabled = ocupado;
      if (alvo !== null && alvo >= 8) {
        add(g, comFoco(botao("Mais curto (" + fmtAlvo(alvoCurto(alvo)) + ")", "tkf2-cv-op", "pedir",
          { pedido: "versão de " + alvoCurto(alvo) + " s" }), "op-curto")).disabled = ocupado;
      }
      add(g, comFoco(botao("Mais emoção", "tkf2-cv-op", "pedir", { pedido: "mais emoção" }), "op-emocao")).disabled = ocupado;
      add(g, comFoco(botao("Trocar uma fala…", "tkf2-cv-op", "trocar"), "op-trocar")).disabled = ocupado;
      if (v.modoPendente && Number(v.modoPendente.n) === Number(p.n) && !v.modalModo) { add(m, modoInline(v)); }
      ac = add(m, el("div", "tkf2-cv-acoes"));
      add(ac, comFoco(botao("Aprovar e enviar pra sequência", "tkf2-cv-btn tkf2-cv-cta", "aprovar-enviar"), "aprovar-enviar")).disabled = ocupado;
      add(ac, comFoco(botao("Aprovar (vira escolhidos)", "tkf2-cv-btn tkf2-cv-sec", "aprovar"), "aprovar")).disabled = ocupado;
      add(ac, comFoco(botao("Copiar texto", "tkf2-cv-btn tkf2-cv-ghost", "copiar"), "copiar"));
    }
    sg = el("div", "tkf2-cv-sugs");
    if (lista(p.dados_juiz).length || lista(p.emendas).length) {
      b = add(sg, comFoco(botao(v.porque[p.n] ? "esconder por que a IA escolheu" : "ver por que a IA escolheu cada uma",
        "tkf2-cv-sug", "porque", { n: p.n }), "porque"));
      b.setAttribute("aria-expanded", v.porque[p.n] ? "true" : "false");
    }
    for (i = 0; i < lista(p.sugestoes).length; i++) {
      s = p.sugestoes[i];
      rot = aparar(ehObjeto(s) ? s.rotulo : s);
      if (!rot || FIXOS.indexOf(normalizar(rot)) >= 0) { continue; }
      add(sg, comFoco(botao(rot, "tkf2-cv-sug", "pedir", { pedido: aparar(ehObjeto(s) && s.pedido ? s.pedido : rot) }), "sug:" + i)).disabled = ocupado;
    }
    if (sg.children.length) { add(m, sg); }
    if (v.porque[p.n]) { add(m, porQue(p)); }
  }
  function modoInline(v) {
    var k = v.modoPendente.fora, box = el("div", "tkf2-cv-modo"), row;
    add(box, el("p", "tkf2-cv-q", fraseModo(k)));
    row = add(box, el("div", "tkf2-cv-acoes"));
    add(row, comFoco(botao("substituir", "tkf2-cv-btn tkf2-cv-sec", "modo-substituir"), "modo-substituir"));
    add(row, comFoco(botao("somar", "tkf2-cv-btn tkf2-cv-sec", "modo-somar"), "modo-somar"));
    add(row, comFoco(botao("cancelar", "tkf2-cv-btn tkf2-cv-ghost", "modo-cancelar"), "modo-cancelar"));
    return box;
  }
  function fraseModo(k) {
    return "Você já tem " + plural(k, "fala escolhida", "falas escolhidas") + " fora desta proposta. " +
      "Substituir: ficam só as falas da proposta. Somar: a proposta entra depois das que já estão.";
  }
  function juizDe(dj, b) {
    var i, primeiro = null;
    for (i = 0; i < dj.length; i++) {
      if (!dj[i] || texto(dj[i].trecho_id || dj[i].trechoId) !== b.trechoId) { continue; }
      if (texto(dj[i].parte) === b.parte) { return dj[i]; }
      if (!primeiro) { primeiro = dj[i]; }
    }
    return primeiro;
  }
  /* «ver por que a IA escolheu cada uma»: dados do juiz e emendas, em palavras */
  function porQue(p) {
    var box = el("div", "tkf2-cv-porque"), dj = lista(p.dados_juiz), em = lista(p.emendas), nomes = {}, i, b, d, l, e, partes;
    box.setAttribute("aria-label", "por que a IA escolheu cada fala");
    if (!dj.length && !em.length) { add(box, el("p", null, TXT.semJuiz)); return box; }
    for (i = 0; i < p.blocos.length; i++) {
      b = p.blocos[i]; nomes[b.trechoId] = b.pessoa || "?"; d = juizDe(dj, b);
      l = add(box, el("p", "tkf2-cv-porque-l"));
      add(l, el("b", null, (i + 1) + ". " + (b.pessoa || "?") + " «" + eco(b.texto) + "»"));
      if (!d) { add(l, el("span", null, " · sem nota do juiz")); continue; }
      partes = [" · se sustenta sozinha " + pct(d.autossuficiente), "serve à parte " + pct(d.serve_ao_beat),
        "força " + (num(d.forca) === null ? "—" : dec(num(d.forca), 1)) + " de 4"];
      if (num(d.precisa_de_contexto) !== null) { partes.push("precisa de contexto " + pct(d.precisa_de_contexto)); }
      add(l, el("span", null, partes.join(" · ")));
    }
    em = em.filter(function (x) { return x && nomes.hasOwnProperty(texto(x.de)) && nomes.hasOwnProperty(texto(x.para)); });
    if (em.length) {
      add(box, el("div", "tkf2-cv-parte", "EMENDAS"));
      for (i = 0; i < em.length; i++) {
        e = em[i];
        add(box, el("p", "tkf2-cv-porque-l", nomes[texto(e.de)] + " → " + nomes[texto(e.para)] + ": faz sentido " +
          (num(e.faz_sentido) === null ? "—" : dec(num(e.faz_sentido), 2))));
      }
    }
    return box;
  }

  // ---------------------------------------------------------------- trabalho, erro, aviso
  function marcaTrabalho() { var w = chamar(N(), "trabalho", [], null); return w ? texto(w.estado) + "|" + texto(w.terminadoEm) : ""; }
  function erroPersistido(v) {
    var w = chamar(N(), "trabalho", [], null), e;
    if (!w || !w.estado || v.dispensado === marcaTrabalho()) { return null; }
    e = texto(w.estado);
    if (e === "pronto" || e === "rodando") { return null; }
    if (e === "interrompido") { return { estado: e, mensagem: texto(w.motivo) || TXT.interrompido }; }
    return w.motivo ? { estado: e, mensagem: texto(w.motivo) } : null;
  }
  function avisoPersistido(v) {
    var w = chamar(N(), "trabalho", [], null), e = texto(w && w.estado);
    if (!w || !e || w.motivo || v.dispensado === marcaTrabalho()) { return null; }
    return e === "pronto" || e === "rodando" || e === "interrompido" ? null : { estado: e };
  }
  function mensagemDe(env) {
    var e = texto(env && env.estado);
    if (e === "contexto_excedido") { return TXT.contexto; }
    if (e === "cancelado") { return texto(env.mensagem) || TXT.cancelado; }
    if (e === "interrompido") { return texto(env.mensagem) || TXT.interrompido; }
    return texto(env && (env.mensagem || env.motivo)) || ERROS[e] || ERROS.falhou;
  }
  function pintarTrab(v) {
    var t = v.nos.trab, n = N(), tr = v.trab, w, linha, bar, env, avs;
    if (!t) { return; }
    limpar(t);
    if (!tr && chamar(n, "rodando", [], false)) {
      w = chamar(n, "trabalho", [], null) || {};
      tr = { sub: w.sub, k: w.progresso ? w.progresso.k : 0, total: w.progresso ? w.progresso.n : 0,
        etapa: w.progresso ? w.progresso.etapa : "", cancelando: !!w.cancelando };
    }
    if (tr) {
      linha = add(t, el("div", "tkf2-cv-rodando"));
      add(linha, el("span", "tkf2-cv-ponto")).setAttribute("aria-hidden", "true");
      add(linha, el("span", "tkf2-cv-etapa", "IA · " + (tr.etapa || ETAPA_PADRAO[tr.sub] || "trabalhando") +
        (tr.total ? " (" + tr.k + " de " + tr.total + ")" : "") + "…"));
      if (tr.cancelando) { add(linha, el("span", "tkf2-cv-mut", "cancelando…")); }
      else if (tem(n, "cancelar")) { add(linha, comFoco(botao("cancelar", "tkf2-cv-btn tkf2-cv-mini", "cancelar"), "cancelar")); }
      bar = add(t, el("div", "tkf2-cv-barra"));
      add(bar, el("i")).style.width = (tr.total ? Math.round(100 * Math.min(1, tr.k / tr.total)) : 8) + "%";
      return;
    }
    env = v.erro || erroPersistido(v);
    avs = env ? null : (v.aviso || avisoPersistido(v));
    if (env) { add(t, caixaErro(env)); }
    else if (avs) { add(t, caixaAviso(avs)); }
  }
  function caixaErro(env) {
    var box = el("div", "tkf2-cv-erro"), e = texto(env.estado), x;
    box.setAttribute("data-estado", e);
    add(box, el("span", "tkf2-cv-erro-tx", mensagemDe(env)));
    if (e === "sem_chave" || e === "sem_credito") { add(box, comFoco(botao("abrir Ajustes", "tkf2-cv-lk", "ajustes"), "ajustes")); }
    if (e === "modelo_indisponivel" || e === "contexto_excedido") {
      add(box, comFoco(botao("trocar os modelos", "tkf2-cv-lk", "modelos-abrir"), "modelos-abrir"));
    }
    x = add(box, comFoco(botao("✕", "tkf2-cv-fechar", "dispensar"), "dispensar"));
    x.setAttribute("aria-label", "dispensar o aviso");
    return box;
  }
  function caixaAviso(env) {
    var box = el("div", "tkf2-cv-aviso"), motivo = texto(env.mensagem || env.motivo) || ERROS[texto(env.estado)] || "", x;
    box.setAttribute("data-estado", texto(env.estado));
    add(box, el("span", "tkf2-cv-erro-tx", "Saiu pela reserva" + (motivo ? " — " + motivo.replace(/\.$/, "") : "") +
      ". O resultado aqui foi feito sem essa etapa da IA."));
    x = add(box, comFoco(botao("✕", "tkf2-cv-fechar", "dispensar"), "dispensar"));
    x.setAttribute("aria-label", "dispensar o aviso");
    return box;
  }

  // ---------------------------------------------------------------- compositor (campo de texto)
  function compositor(v) {
    var c = el("div", "tkf2-cv-compor"), ent = add(c, el("div", "tkf2-cv-entrada")), lab, inp, b, dica, ch;
    lab = add(ent, el("label", "tkf2-cv-sr", TXT.rotuloEntrada));
    lab.setAttribute("for", "tkf2-cv-entrada");
    inp = add(ent, document.createElement("input"));
    inp.type = "text"; inp.id = "tkf2-cv-entrada"; inp.className = "tkf2-cv-campo";
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("data-foco", "entrada");
    inp.setAttribute("placeholder", TXT.placeholder);
    inp.addEventListener("keydown", function (ev) {
      if (ev && (ev.key === "Enter" || ev.keyCode === 13)) {
        if (ev.preventDefault) { ev.preventDefault(); }
        try { acaoMontar(v); } catch (e) { erro(e); }
      }
    });
    b = add(ent, botao(null, "tkf2-cv-btn tkf2-cv-cta", "montar"));
    v.nos.montarRot = add(b, el("span", null, TXT.montar));
    v.nos.montarPreco = add(b, el("span", "tkf2-cv-preco", ""));
    dica = add(c, el("div", "tkf2-cv-dica"));
    add(dica, el("span", null, TXT.dica));
    ch = add(dica, botao(null, "tkf2-cv-modelos", "modelos"));
    ch.title = "trocar os modelos";
    add(ch, el("span", "tkf2-cv-k", "modelos:"));
    v.nos.modelosRot = add(ch, el("span", null, ""));
    add(ch, el("span", null, "⚙︎")).setAttribute("aria-hidden", "true");
    v.nos.modelosLinha = add(c, el("div", "tkf2-cv-modelos-linha"));
    v.nos.entrada = inp; v.nos.montar = b; v.nos.chipModelos = ch;
    return c;
  }
  function atualizarCompor(v) {
    var n = N(), ia = IA(), temProp = (chamar(n, "ultimaVersao", [], 0) || 0) > 0, b = v.nos.montar, rot, ph;
    if (!b) { return; }
    b.className = "tkf2-cv-btn " + (temProp ? "tkf2-cv-sec" : "tkf2-cv-cta");
    v.nos.montarRot.textContent = temProp ? TXT.enviar : TXT.montar;
    v.nos.montarPreco.textContent = temProp ? "" : estimativaDe(null);
    b.title = temProp ? "manda o que você escreveu e monta a próxima proposta" : TXT.montarTitulo;
    b.disabled = rodando(v) || v.aceitando;
    rot = chamar(ia, "rotuloModelos", [], "");
    v.nos.modelosRot.textContent = " " + (rot || "padrão") + " ";
    v.nos.chipModelos.setAttribute("aria-expanded", v.modelosAberto ? "true" : "false");
    ph = v.trocando ? TXT.placeholderTrocar : TXT.placeholder;
    v.nos.entrada.setAttribute("placeholder", ph);
    v.nos.entrada.placeholder = ph;
    pintarModelos(v);
  }
  function pintarModelos(v) {
    var linha = v.nos.modelosLinha, ia = IA(), pref, cat, i, papel, nome;
    limpar(linha);
    linha.hidden = !v.modelosAberto;
    if (!v.modelosAberto) { return; }
    pref = chamar(ia, "preferencia", [], null) || {};
    cat = chamar(ia, "catalogo", [], null);
    for (i = 0; i < PAPEIS.length; i++) {
      papel = PAPEIS[i];
      nome = chamar(ia, "nomeCurto", [pref[papel], cat], "") || texto(pref[papel]) || "padrão";
      add(linha, comFoco(botao(ROTULO_PAPEL[papel] + ": " + nome, "tkf2-cv-sug", "modelo", { papel: papel }), "modelo:" + papel))
        .title = "trocar o modelo de " + ROTULO_PAPEL[papel].toLowerCase();
    }
  }

  // ---------------------------------------------------------------- ações (despachante único por data-btn)
  function despachar(b, ev) {
    var acao = dado(b, "btn"), fn = ACOES.hasOwnProperty(acao) ? ACOES[acao] : null;
    if (!fn || !_vivo || (b && b.disabled)) { return; }
    try { fn(_vivo, b, ev); } catch (e) { erro(e); }
  }
  var ACOES = {
    responder: function (v, b) { escolherOpcao(v, Number(dado(b, "rodada")) | 0, texto(dado(b, "q")), Number(dado(b, "op"))); },
    montar: function (v) { acaoMontar(v); },
    ler: function (v) { v.encadear = true; v.erro = null; v.dispensado = marcaTrabalho(); return chamar(N(), "rodar", ["analisar", {}], null); },
    pedir: function (v, b) { pedir(v, texto(dado(b, "pedido"))); },
    trocar: function (v) { v.trocando = true; atualizarCompor(v); try { v.nos.entrada.focus(); } catch (e) {} },
    focar: function (v, b) { focarTrecho(v, texto(dado(b, "trecho"))); },
    aprovar: function (v) { aprovar(v, false); },
    "aprovar-enviar": function (v) { aprovar(v, true); },
    copiar: function (v) { copiar(v); },
    desfazer: function (v) { desfazer(v); },
    porque: function (v, b) { var k = texto(dado(b, "n")); v.porque[k] = !v.porque[k]; pintar(v); },
    respiros: function (v) { v.erro = null; v.dispensado = marcaTrabalho(); return chamar(N(), "regerarComRespiros", [{}], null); },
    cancelar: function () {
      var r = chamar(N(), "cancelar", [], null);
      if (r && !r.ok) { toast(r.mensagem || ERROS.falhou, "erro"); }
    },
    modelos: function (v) { v.modelosAberto = !v.modelosAberto; atualizarCompor(v); },
    "modelos-abrir": function (v) { v.modelosAberto = true; atualizarCompor(v); try { v.nos.chipModelos.focus(); } catch (e) {} },
    modelo: function (v, b) { abrirModelo(v, texto(dado(b, "papel"))); },
    ajustes: function () { if (VIBE.nav && typeof VIBE.nav.irAba === "function") { VIBE.nav.irAba("config"); } },
    dispensar: function (v) { v.erro = null; v.aviso = null; v.dispensado = marcaTrabalho(); pintarTrab(v); },
    "modo-substituir": function (v) { escolherModo(v, "substituir"); },
    "modo-somar": function (v) { escolherModo(v, "somar"); },
    "modo-cancelar": function (v) { escolherModo(v, null); }
  };

  // ---------------------------------------------------------------- fluxos
  /* chip de pergunta: uma escolha por grupo (ou várias, se multi_select); a
     rodada completa vai para o plano (responder) e puxa a próxima rodada */
  function escolherOpcao(v, r, qid, j) {
    var n = N(), pg = chamar(n, "perguntas", [r], null), plano = chamar(n, "atual", [], null) || {}, q = null, atual, sel, lab, es, i, todas;
    for (i = 0; pg && i < lista(pg.questions).length; i++) { if (texto(pg.questions[i].id) === qid) { q = pg.questions[i]; } }
    if (!q) { return; }
    atual = selecao(v, plano, r, qid);
    if (!(j >= 0)) { sel = { escolhas: [], decidaPorMim: true }; }
    else {
      lab = texto((lista(q.options)[j] || {}).label);
      if (q.multi_select) {
        es = atual && !atual.decidaPorMim ? lista(atual.escolhas).map(function (e) { return rotuloDaEscolha(e, q); }) : [];
        i = es.indexOf(lab);
        if (i >= 0) { es.splice(i, 1); } else { es.push(lab); }
        sel = { escolhas: es };
      } else { sel = { escolhas: [lab] }; }
    }
    if (!v.escolhas[r]) { v.escolhas[r] = {}; }
    v.escolhas[r][qid] = sel;
    todas = lista(pg.questions).every(function (x) { return temEscolha(selecao(v, plano, r, texto(x.id))); });
    if (!todas && !rodadaRespondida(plano, r)) { pintar(v); return; }
    responderRodada(v, r, pg, false);
    if (todas && !pg.fim) { seguirPerguntando(v, r + 1); }
    pintar(v);
  }
  function responderRodada(v, r, pg, completar) {
    var plano = chamar(N(), "atual", [], null) || {}, out = [], qs = lista(pg && pg.questions), i, sel, it;
    for (i = 0; i < qs.length; i++) {
      sel = selecao(v, plano, r, texto(qs[i].id));
      if (temEscolha(sel)) {
        it = { id: texto(qs[i].id), escolhas: lista(sel.escolhas).slice() };
        if (sel.decidaPorMim) { it.decidaPorMim = true; }
        if (sel.outro) { it.outro = texto(sel.outro); }
        out.push(it);
      } else if (completar) { out.push({ id: texto(qs[i].id), escolhas: [], decidaPorMim: true }); }
    }
    if (!out.length) { return; }
    delete v.escolhas[r];
    chamar(N(), "responder", [r, out], null);
  }
  /* Montar antes de responder tudo: o que faltou vira «decida por mim» */
  function completarRespostas(v) {
    var plano = chamar(N(), "atual", [], null) || {}, rs = rodadas(), i;
    for (i = 0; i < rs.length; i++) {
      if (!rodadaRespondida(plano, rs[i].r) && lista(rs[i].pg.questions).length) { responderRodada(v, rs[i].r, rs[i].pg, true); }
    }
  }
  function acaoMontar(v) {
    var n = N(), t, temProp;
    if (!n || !v || !v.nos.entrada) { return null; }
    t = aparar(v.nos.entrada.value);
    temProp = (chamar(n, "ultimaVersao", [], 0) || 0) > 0;
    if (rodando(v)) { toast(ERROS.ocupado, "info"); return null; }
    if (temProp && !t) { toast(TXT.vazio, "info"); try { v.nos.entrada.focus(); } catch (e) {} return null; }
    completarRespostas(v);
    v.erro = null; v.trocando = false; v.dispensado = marcaTrabalho();
    if (t) { chamar(n, "texto", [t], null); v.nos.entrada.value = ""; }
    return chamar(n, "rodar", ["montar", t ? { pedido: t } : {}], null);
  }
  function pedir(v, pedido) {
    var n = N();
    pedido = aparar(pedido);
    if (!n || !pedido) { return null; }
    if (rodando(v)) { toast(ERROS.ocupado, "info"); return null; }
    v.erro = null; v.dispensado = marcaTrabalho();
    chamar(n, "texto", [pedido], null);
    return chamar(n, "rodar", ["montar", { pedido: pedido }], null);
  }
  function propostaAtual() { return chamar(N(), "propostaAtual", [], null); }
  /* escolhidos do livro INTEIRO que não estão na proposta (o «substituir» desmarca todos eles) */
  function escolhidosFora(v, p) {
    var ids = p.blocos.map(function (b) { return b.trechoId; }), l = chamar(VIBE.livroFalas, "trechos", [null, escopo(v).pasta], null);
    if (!ehLista(l)) { l = trechos(v); }
    return l.filter(function (t) { return t && t.escolhido && ids.indexOf(t.id) < 0; });
  }
  function aprovar(v, enviar) {
    var p = propostaAtual(), fora, corpo, ui = VIBE.ui;
    if (!p || !lista(p.blocos).length) { toast(TXT.semProposta, "info"); return null; }
    fora = escolhidosFora(v, p);
    if (!fora.length) { return aceitarCom(v, p, enviar, "substituir"); }
    v.modoPendente = { n: p.n, enviar: !!enviar, fora: fora.length };
    v.modalModo = null;
    if (ui && typeof ui.modal === "function") {
      corpo = el("div", "tkf2-cv-modo");
      add(corpo, el("p", null, fraseModo(fora.length)));
      add(corpo, botao("somar", "btn sec tkf2-cv-somar", "modo-somar"));
      try {
        v.modalModo = ui.modal({ titulo: "Já tem falas escolhidas", corpoEl: corpo, ok: "substituir", cancelar: "cancelar",
          unico: "falas-narrativa-modo",
          aoOk: function () { v.modalModo = null; escolherModo(v, "substituir"); },
          aoCancelar: function () { v.modalModo = null; escolherModo(v, null); } }) || null;
      } catch (e) { v.modalModo = null; }
    }
    pintar(v);
    return null;
  }
  function escolherModo(v, modo) {
    var pend = v.modoPendente, h = v.modalModo, p;
    v.modoPendente = null; v.modalModo = null;
    if (h && h.fechar) { try { h.fechar(); } catch (e) {} }
    if (!pend || !modo) { pintar(v); return null; }
    p = propostaAtual();
    if (!p || Number(p.n) !== Number(pend.n)) { pintar(v); return null; }
    return aceitarCom(v, p, pend.enviar, modo);
  }
  function aceitarCom(v, p, enviar, modo) {
    var n = N();
    v.aceitando = true;
    pintar(v);
    return Promise.resolve(chamar(n, "aceitar", [p, { enviar: !!enviar, modo: modo }], null)).then(function (r) {
      v.aceitando = false;
      if (!r || !r.ok) { v.erro = r || { estado: "falhou" }; toast(mensagemDe(v.erro), "erro"); }
      else {
        v.erro = null; v.ultimoAceite = r;
        toast("Aprovada: " + plural(r.itens, "fala virou escolhida", "falas viraram escolhidas") + ".", "ok");
        if (r.avisoEnvio) { toast(r.avisoEnvio, "info"); }
        if (r.erroEnvio) { toast("Aprovei, mas não consegui mandar pra sequência: " + r.erroEnvio, "erro"); }
      }
      if (_vivo === v) { pintar(v); }
      return r;
    }, function (e) { v.aceitando = false; erro(e); if (_vivo === v) { pintar(v); } return null; });
  }
  function desfazer(v) {
    var r = chamar(N(), "desfazerAceite", [], null);
    if (r && r.ok) { v.ultimoAceite = null; toast(TXT.desfeito, "ok"); }
    else { toast(mensagemDe(r || { estado: "falhou" }), "erro"); }
    pintar(v);
    return r;
  }
  function copiarTexto(t) {
    var ta, ok = false;
    try {
      ta = document.createElement("textarea");
      ta.value = t;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      if (ta.select) { ta.select(); }
      ok = !!(typeof document.execCommand === "function" && document.execCommand("copy"));
      document.body.removeChild(ta);
    } catch (e) { ok = false; }
    if (!ok) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t); ok = true; }
      } catch (e2) { ok = false; }
    }
    return ok;
  }
  function copiar(v) {
    var p = propostaAtual(), t = p ? texto(chamar(N(), "textoRoteiro", [p], "")) : "";
    if (!t) { toast(TXT.semProposta, "info"); return false; }
    v.copiado = t;
    if (copiarTexto(t)) { toast(TXT.copiado, "ok"); return true; }
    if (VIBE.ui && typeof VIBE.ui.modal === "function") {
      try { VIBE.ui.modal({ titulo: "Texto da proposta", corpo: TXT.naoCopiou + "\n\n" + t, cancelar: false, ok: "fechar" }); } catch (e) {}
    } else { toast(TXT.naoCopiou, "info"); }
    return false;
  }
  function abrirModelo(v, papel) {
    var ia = IA(), est, pref;
    if (!tem(ia, "abrirSeletor") || PAPEIS.indexOf(papel) < 0) { toast("A lista de modelos não abriu agora.", "erro"); return null; }
    est = chamar(N(), "estimativa", [], null);
    pref = chamar(ia, "preferencia", [], null) || {};
    return ia.abrirSeletor(papel, function () { if (_vivo === v) { pintar(v); } },
      { plano: { modelos: { grosso: pref.grosso, forte: pref.forte, juiz: pref.juiz }, material: { caracteres: est ? est.caracteres : 0 } } });
  }

  // ---------------------------------------------------------------- API
  VIBE.falasNarrativaUI = {
    montar: montar,
    desmontar: desmontar,
    repintar: repintar,
    /* retrato para testes e para o roteiro CDP do aceite vivo */
    estado: function () {
      var v = _vivo;
      if (!v) { return { montado: false }; }
      return { montado: !!v.nos.raiz, rodando: rodando(v), trabalho: v.trab ? JSON.parse(JSON.stringify(v.trab)) : null,
        erro: v.erro ? texto(v.erro.estado) : "", aviso: v.aviso ? texto(v.aviso.estado) : "", modelosAberto: v.modelosAberto,
        trocando: v.trocando, aceitando: v.aceitando, modoPendente: v.modoPendente ? JSON.parse(JSON.stringify(v.modoPendente)) : null,
        escolhas: JSON.parse(JSON.stringify(v.escolhas)), copiado: texto(v.copiado) };
    },
    TEXTOS: JSON.parse(JSON.stringify(TXT)),
    _fmt: { fmtS: fmtS, mmss: mmss, fmtAlvo: fmtAlvo, fmtVoz: fmtVoz, eco: eco, alvoCurto: alvoCurto }
  };
})();
