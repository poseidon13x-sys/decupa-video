"use strict";
/* Visual da sub-aba FALAS: os contratos de classe/estado de que o CSS e o
   aceite vivo dependem. wp10 (26/08): rodapé dos Escolhidos docado com lista
   dobrável, toggles, folga compacta. Fala 2.0 (25/09, mockup v3): lista com
   «Falas · N trechos» + ordem, busca com lupa, chips de pessoa com miniatura,
   card = miniatura grande + corpo (meta · texto limpo · ▸ ouvir · ⋯) e o
   ajuste fino (Escolher, respiros, vícios, favorita, folga) dentro do ⋯. A
   mecânica (escolher, reordenar, riscar, enviar, ouvir) não muda. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

var CSS = fs.readFileSync(path.join(raiz.RAIZ, "extension-vibe", "css", "v4.css"), "utf8");

function montado() { var amb = A.ambiente(); amb.publicarLote(); amb.montar(); return amb; }
/* o Escolher mora no ⋯ do card (mockup v3) */
function escolher(amb, id) {
  var mais = dom.classe(cardDe(amb, id), "tkf2-mais")[0];
  if (mais.getAttribute("aria-expanded") === "false") { mais.click(); }
  dom.botaoPorTexto(cardDe(amb, id), "Escolher").click(); amb.L._flush(); amb.rodarTimers();
}
function cards(amb) { return dom.tags(amb.host, "article"); }
function cardDe(amb, id) { return cards(amb).filter(function (c) { return c.getAttribute("data-trecho") === id; })[0]; }
function temClasse(no, nome) { return (" " + String(no.className) + " ").indexOf(" " + nome + " ") >= 0; }
function limpo(no) { return dom.texto(no).replace(/\s+/g, " ").trim(); }
function decls(seletor) {
  var re = new RegExp(seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}"), m = re.exec(CSS);
  return m ? m[1] : "";
}

test("lista (mockup v3): «Falas · N trechos» + ordem (select estilizado), busca numa caixa com lupa, chips de pessoa com miniatura e aria-pressed; os filtros antigos saíram da tela", function () {
  var amb = montado(), t = amb.trechos();
  var cab = dom.classe(amb.host, "tkf2-lista-cab")[0];
  assert.ok(cab && dom.classe(cab, "tkf2-tit").length === 1 && dom.classe(cab, "tkf2-n").length === 1);
  var sels = dom.tags(amb.host, "select");
  assert.equal(sels.length, 1, "um select só: a ordem");
  assert.ok(temClasse(sels[0], "tkf2-ordem-sel") && temClasse(sels[0].parentNode, "tkf2-ordem"));
  assert.deepEqual(sels[0].children.map(function (o) { return o.textContent; }), ["mais fortes", "por pessoa", "por clipe", "cronológica"],
    "sem o falasIA, sem o item «Melhores (IA)»");
  assert.equal(dom.classe(amb.host, "tkf-chip").length, 0, "pilhas e «só escolhidos» não moram mais na lista (a dobra separa as pilhas)");
  var caixa = dom.classe(amb.host, "tkf-busca-caixa")[0];
  assert.ok(caixa && temClasse(caixa, "tkf2-busca"), "caixa da busca");
  assert.equal(dom.classe(caixa, "tkf-busca")[0].getAttribute("data-foco"), "busca");
  assert.ok(/pessoa ou tema/.test(dom.classe(caixa, "tkf-busca")[0].placeholder));
  assert.equal(dom.classe(caixa, "ic").length, 1, "lupa");
  var chips = dom.classe(amb.host, "tkf2-pes");
  assert.equal(chips.length, 4, "todas + 3 pessoas");
  assert.equal(limpo(chips[0]), "todas 3");
  assert.equal(chips[0].getAttribute("aria-pressed"), "true");
  chips.slice(1).forEach(function (c) { assert.equal(dom.classe(c, "tkf2-av").length, 1, "miniatura (ou iniciais) no chip"); });
  assert.equal(limpo(dom.classe(chips[1], "tkf2-av")[0]), "P1", "sem sprite: iniciais");
  chips[1].click();
  chips = dom.classe(amb.host, "tkf2-pes");
  assert.equal(chips[1].getAttribute("aria-pressed"), "true");
  assert.equal(chips[0].getAttribute("aria-pressed"), "false");
  assert.equal(amb.T.estado().filtros.pessoa, t[0].pessoaId);
  assert.ok(/appearance:none/.test(decls(".tkf2 .tkf2-ordem-sel")), "select da ordem estilizado no CSS");
  assert.ok(/border-radius:999px/.test(decls(".tkf2 .tkf2-pes")), "chip de pessoa em pílula");
  assert.ok(/width:auto/.test(decls(".tkf .btn")), "nenhum .btn da aba herda a largura 100% do botão genérico");
});

test("card (mockup v3): miniatura grande · corpo (meta · texto · ações ▸ ouvir e ⋯); ⋯ abre Escolher → respiros → vícios → favorita → folga compacta", function () {
  var amb = montado(), t = amb.trechos(), c = cardDe(amb, t[0].id);
  assert.ok(temClasse(c, "tkf2-card") && temClasse(c, "tkf-card"));
  assert.ok(temClasse(c.children[0], "tkf2-th") && temClasse(c.children[0], "tkf2-th-g"), "a miniatura é o 1º filho");
  assert.equal(c.children[0].tagName, "BUTTON");
  assert.ok(temClasse(c.children[1], "tkf2-corpo"));
  var meta = dom.classe(c, "tkf-meta")[0];
  assert.equal(dom.classe(meta, "tkf2-quem").length, 1);
  assert.equal(dom.classe(meta, "tkf2-tc").length, 1);
  assert.equal(dom.classe(meta, "tkf-pilha").length, 0, "sem selo de pilha no card (mockup)");
  assert.equal(dom.classe(meta, "tkf-estrela").length, 0, "a estrela de favorito mora no ⋯");
  var acoes = dom.classe(c, "tkf2-acs")[0];
  assert.deepEqual(dom.tags(acoes, "button").map(limpo), ["▸ ouvir", "⋯"], "sem o falasNarrativa, ★/✕ ficam escondidas");
  var mais = dom.classe(acoes, "tkf2-mais")[0];
  assert.equal(mais.getAttribute("aria-expanded"), "false");
  assert.ok(/ajuste fino/.test(mais.title));
  mais.click();
  c = cardDe(amb, t[0].id);
  var fino = dom.classe(c, "tkf2-fino")[0];
  assert.ok(fino, "o bloco dobrável do ajuste fino");
  assert.deepEqual(dom.tags(dom.classe(fino, "tkf2-fino-acoes")[0], "button").map(limpo), ["Escolher", "tirar respiros", "tirar vícios", "☆ favorita"]);
  assert.ok(temClasse(dom.botaoPorTexto(fino, "Escolher"), "tkf-escolher"));
  assert.ok(temClasse(dom.botaoPorTexto(fino, "tirar respiros"), "tkf-toggle"));
  var folgas = dom.classe(fino, "tkf-folgas")[0];
  assert.equal(dom.classe(folgas, "tkf-num").length, 2, "in e out continuam digitáveis, dentro do grupo");
  assert.equal(dom.classe(folgas, "tkf-num")[0].getAttribute("data-foco"), "folga:" + t[0].id + ":folgaIn");
  assert.equal(dom.classe(fino, "tkf-pessoa").length, 1, "renomear a pessoa mora no ⋯");
  // estados acesos: .on acompanha o rótulo com ✓ / ★
  dom.botaoPorTexto(fino, "Escolher").click(); amb.L._flush(); amb.rodarTimers();
  c = cardDe(amb, t[0].id);
  assert.ok(temClasse(c, "escolhido"));
  assert.ok(temClasse(dom.botaoPorTexto(c, "Escolhido ✓"), "on"));
  dom.botaoPorTexto(c, "tirar respiros").click(); amb.L._flush(); amb.rodarTimers();
  c = cardDe(amb, t[0].id);
  assert.ok(temClasse(dom.botaoPorTexto(c, "tirar respiros ✓"), "on"));
  dom.botaoPorTexto(c, "☆ favorita").click(); amb.L._flush(); amb.rodarTimers();
  c = cardDe(amb, t[0].id);
  var estrela = dom.classe(c, "tkf-estrela")[0];
  assert.ok(estrela && temClasse(estrela, "on") && limpo(estrela) === "★ favorita");
  // CSS do mockup: grade 88px + corpo; nota forte em teal; ★/✕ acesos; estados do card
  assert.ok(/grid-template-columns:88px minmax\(0,1fr\)/.test(decls(".tkf2 .tkf-card.tkf2-card")));
  assert.ok(/width:88px/.test(decls(".tkf2 .tkf2-th-g,.tkf2-conversa .tkf2-th-g")));
  assert.ok(/aspect-ratio:16\/9/.test(decls(".tkf2 .tkf2-th,.tkf2-conversa .tkf2-th")));
  assert.ok(/line-through/.test(decls(".tkf2 .tkf2-v")), "vício riscado discreto");
  assert.ok(/inset 3px 0 0/.test(decls(".tkf2 .tkf-card.tkf2-card.no-roteiro")));
  assert.ok(/opacity:\.5/.test(CSS.split(".tkf2 .tkf2-card.fora>.tkf2-th")[1].split("}")[0]));
});

test("rodapé docado: lista compacta dobrável (esconder/mostrar a lista), CTA primário com a frase embaixo; o CSS mantém o rodapé sticky e o corpo com folga embaixo", function () {
  var amb = montado(), t = amb.trechos();
  var rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.ok(rod && !temClasse(rod, "com-escolhidos") && !temClasse(rod, "fala-escolhidos"));
  assert.equal(dom.botaoPorTexto(rod, "a lista"), null, "sem escolhidos não há lista pra dobrar");
  var enviar = dom.classe(rod, "tkf-enviar")[0];
  assert.ok(temClasse(enviar, "btn") && temClasse(enviar, "cta") && temClasse(enviar, "fam-tea"), "o CTA é o primário do painel");
  assert.ok(!temClasse(enviar, "btn-mini"));
  assert.ok(temClasse(enviar.parentNode, "tkf-rodape-acoes"));
  assert.equal(dom.classe(enviar.parentNode, "tkf-frase").length, 1, "a frase de contexto mora junto do CTA");
  assert.equal(dom.classe(rod, "tkf-alimenta").length, 1);
  [t[0], t[1]].forEach(function (x) { escolher(amb, x.id); });
  rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.ok(temClasse(rod, "com-escolhidos"));
  assert.equal(dom.classe(rod, "tkf-escolhido").length, 2);
  var li = dom.classe(rod, "tkf-escolhido")[0];
  assert.equal(dom.classe(li, "tkf-escolhido-quem").length, 1);
  assert.equal(dom.classe(li, "tkf-escolhido-frase").length, 1);
  assert.equal(dom.classe(li, "tkf-escolhido-dur").length, 1);
  assert.ok(dom.texto(li).indexOf("1. Pessoa 1 · C0001.MP4") >= 0, dom.texto(li));
  assert.ok(dom.botaoPorTexto(li, "▲") && dom.botaoPorTexto(li, "▼") && dom.botaoPorTexto(li, "tirar"));
  var dobra = dom.botaoPorTexto(rod, "esconder a lista");
  assert.ok(dobra, "com escolhidos a lista pode ser dobrada");
  assert.equal(dobra.getAttribute("aria-expanded"), "true");
  dobra.click();
  rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.equal(dom.classe(rod, "tkf-escolhido").length, 0, "lista dobrada");
  assert.ok(dom.texto(rod).indexOf("Escolhidos (2 · ") >= 0, "a contagem continua");
  assert.equal(dom.classe(rod, "tkf-enviar").length, 1, "o CTA fica");
  assert.equal(amb.T.estado().listaDobrada, true);
  assert.equal(dom.botaoPorTexto(rod, "mostrar a lista").getAttribute("aria-expanded"), "false");
  // a dobra sobrevive à repintura pela assinatura do livro
  escolher(amb, t[2].id);
  rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.equal(dom.classe(rod, "tkf-escolhido").length, 0);
  assert.ok(dom.texto(rod).indexOf("Escolhidos (3 · ") >= 0);
  dom.botaoPorTexto(rod, "mostrar a lista").click();
  rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.equal(dom.classe(rod, "tkf-escolhido").length, 3);
  assert.equal(amb.T.estado().listaDobrada, false);
  // CSS: docado (sticky no fim) + folga embaixo dos grupos + lista que rola por dentro
  assert.ok(/position:sticky/.test(decls(".tkf .tkf-rodape")) && /bottom:0/.test(decls(".tkf .tkf-rodape")), "rodapé docado");
  assert.ok(/padding-bottom:\d+px/.test(decls(".tkf .tkf-grupos")), "folga embaixo dos grupos");
  assert.ok(/max-height:\d+px/.test(decls(".tkf .tkf-escolhidos")) && /overflow:auto/.test(decls(".tkf .tkf-escolhidos")), "lista compacta rola por dentro");
  assert.ok(/padding:7px 14px/.test(decls(".tkf .tkf-rodape .tkf-enviar")), "CTA no tamanho do painel, não gigante");
});

test("dock flutuando = UMA linha (contagem · CTA · «mostrar a lista»), sem lista/frase/nota; assentar abre; a escolha do usuário persiste; a folga do corpo = altura do dock", function () {
  var porta = { garantirParaMusica: function () { return Promise.resolve({}); }, ehST: function () { return true; },
    ehDecupagem: function () { return false; }, fraseTrabalho: function () { return "Trabalhando em «X»"; } };
  var amb = A.ambiente({ sequenciaTrabalho: porta }); amb.publicarLote(); amb.montar(); amb.rodarTimers();
  var t = amb.trechos();
  [t[0], t[1]].forEach(function (x) { escolher(amb, x.id); });
  var proto = A.dom.Elemento.prototype, original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () { return { height: temClasse(this, "tkf-rodape") ? (temClasse(this, "compacto") ? 36 : 170) : 0 }; };
  try {
    var e = amb.T.estado();
    assert.equal(e.assentado, true, "sem IntersectionObserver o dock nasce assentado (aberto)");
    assert.equal(e.listaDobrada, null, "automático até o usuário mandar");
    var rod = dom.classe(amb.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod, "aberto") && dom.classe(rod, "tkf-escolhido").length === 2);
    assert.equal(dom.classe(amb.host, "tkf-fim").length, 1, "o sentinela do fim existe depois do rodapé");
    assert.equal(amb.T._assentar(false), false);
    rod = dom.classe(amb.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod, "compacto") && !temClasse(rod, "aberto"));
    assert.equal(rod.children.length, 1, "uma linha só");
    assert.ok(temClasse(rod.children[0], "tkf-rodape-linha"));
    assert.equal(dom.classe(rod, "tkf-escolhido").length, 0, "sem a lista");
    assert.equal(dom.classe(rod, "tkf-alimenta").length, 0, "sem a nota");
    assert.equal(dom.classe(rod, "tkf-frase").length, 0, "sem a frase (o CTA está ligado)");
    assert.deepEqual(dom.tags(rod, "button").map(limpo), ["enviar para a sequência de trabalho", "mostrar a lista"]);
    assert.ok(dom.texto(rod).indexOf("Escolhidos (2 · ") >= 0);
    assert.equal(dom.botaoPorTexto(rod, "enviar para a sequência de trabalho").disabled, false);
    assert.equal(amb.T.estado().listaVisivel, false);
    assert.equal(dom.classe(amb.host, "tkf-grupos")[0].style.paddingBottom, "36px", "folga do corpo = altura do dock compacto");
    // o usuário abre enquanto flutua: fica aberto (e a folga cresce junto)
    dom.botaoPorTexto(rod, "mostrar a lista").click();
    rod = dom.classe(amb.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod, "aberto") && dom.classe(rod, "tkf-escolhido").length === 2);
    assert.equal(amb.T.estado().listaDobrada, false);
    assert.equal(dom.classe(amb.host, "tkf-grupos")[0].style.paddingBottom, "170px");
    amb.T._assentar(true); amb.T._assentar(false);
    rod = dom.classe(amb.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod, "aberto"), "a escolha persiste ao flutuar de novo");
    // assentado: sem folga
    amb.T._assentar(true);
    assert.equal(dom.classe(amb.host, "tkf-grupos")[0].style.paddingBottom, "");
    dom.botaoPorTexto(dom.classe(amb.host, "tkf-rodape")[0], "esconder a lista").click();
    rod = dom.classe(amb.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod, "compacto"), "fechar vale mesmo assentado");
    assert.equal(amb.T.estado().listaDobrada, true);
    // uma repintura inteira (decisão nova, busca sem foco) não perde o estado
    escolher(amb, t[2].id);
    rod = dom.classe(amb.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod, "compacto") && dom.texto(rod).indexOf("Escolhidos (3 · ") >= 0);
    // CTA apagado: o motivo continua visível mesmo na linha compacta
    var amb2 = montado(); amb2.T._assentar(false);
    var rod2 = dom.classe(amb2.host, "tkf-rodape")[0];
    assert.ok(temClasse(rod2, "compacto") && dom.texto(rod2).indexOf(amb2.T.FRASE_SEM_PORTA) >= 0);
  } finally { proto.getBoundingClientRect = original; }
  assert.ok(/padding:4px 10px/.test(decls(".tkf .tkf-rodape.compacto")), "dock compacto no CSS");
  assert.ok(/height:1px/.test(decls(".tkf .tkf-fim")));
});

test("«tirar» no rodapé, favorita e «tirar respiros» (no ⋯) redesenham mesmo com a busca focada (repintura parcial: o campo é o mesmo nó, com foco; o título da contagem acompanha)", function () {
  var amb = montado(); amb.rodarTimers();
  var t = amb.trechos();
  [t[0], t[1], t[2]].forEach(function (x) { escolher(amb, x.id); });
  var inp = dom.classe(amb.host, "tkf-busca")[0];
  assert.ok(dom.classe(amb.host, "tkf-conta")[0].title.indexOf("3 escolhidos") >= 0);
  inp.focus();
  assert.equal(amb.doc.activeElement, inp);
  var rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.equal(dom.classe(rod, "tkf-escolhido").length, 3);
  var idTirado = amb.T.estado().escolhidos[0];
  dom.botaoPorTexto(dom.classe(rod, "tkf-escolhido")[0], "tirar").click();
  amb.L._flush();
  assert.ok(amb.rodarTimers() >= 1, "a decisão agendou a repintura parcial (não ficou adiada até o blur)");
  rod = dom.classe(amb.host, "tkf-rodape")[0];
  assert.ok(dom.texto(rod).indexOf("Escolhidos (2 · ") >= 0, dom.texto(rod));
  assert.equal(dom.classe(rod, "tkf-escolhido").length, 2);
  assert.equal(amb.L.escolhidos().length, 2);
  assert.ok(dom.botaoPorTexto(cardDe(amb, idTirado), "Escolher") && !dom.botaoPorTexto(cardDe(amb, idTirado), "Escolhido ✓"), "o card correspondente apagou");
  assert.equal(dom.classe(amb.host, "tkf-busca")[0], inp, "a busca é o mesmo nó");
  assert.equal(amb.doc.activeElement, inp, "…e continua com o foco");
  assert.equal(dom.classe(amb.host, "tkf-busca-caixa")[0], inp.parentNode, "a caixa da busca não foi recriada");
  assert.ok(dom.classe(amb.host, "tkf-conta")[0].title.indexOf("2 escolhidos") >= 0, "…mas a contagem acompanha");
  // favorita e «tirar respiros» no ⋯ do card também acendem com a busca focada
  var alvo = t[0].id, c = cardDe(amb, alvo);
  dom.botaoPorTexto(c, "☆ favorita").click(); amb.L._flush(); amb.rodarTimers();
  c = cardDe(amb, alvo);
  assert.ok(temClasse(dom.classe(c, "tkf-estrela")[0], "on") && limpo(dom.classe(c, "tkf-estrela")[0]) === "★ favorita");
  dom.botaoPorTexto(c, "tirar respiros").click(); amb.L._flush(); amb.rodarTimers();
  c = cardDe(amb, alvo);
  assert.ok(temClasse(dom.botaoPorTexto(c, "tirar respiros ✓"), "on"));
  assert.equal(amb.doc.activeElement, inp);
  assert.ok(/border:1px solid var\(--linha2\)/.test(decls(".tkf .tkf-toggle")), "toggle «off» com contorno (lê como clicável)");
  assert.ok(/rgba\(var\(--rgb-tea\),\.16\)/.test(decls(".tkf .tkf-toggle.on")), "toggle «on» preenchido em teal");
});
