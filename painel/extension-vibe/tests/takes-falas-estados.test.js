"use strict";
/* FALAS — a sub-aba: registro no load, estados vazios/na fila/erro/ausente,
   estado() para o CDP (spec 2026-08-26 §4.3). */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var dom = A.dom;
/* a dobra da lista (mockup v3) guarda o trecho em dúvida da fixture: abrir para contar os 6 */
function abrirDobra(amb) {
  var d = dom.classe(amb.host, "tkf2-dobra")[0];
  if (d && d.getAttribute("aria-expanded") === "false") { d.click(); }
}

test("ao carregar, registra {id:'falas', rotulo:'FALAS'} em takesResumo com contar/montar/desmontar", function () {
  var amb = A.ambiente();
  assert.equal(amb.registros.length, 1);
  var r = amb.registros[0];
  assert.equal(r.id, "falas"); assert.equal(r.rotulo, "FALAS");
  assert.equal(typeof r.contar, "function"); assert.equal(typeof r.montar, "function"); assert.equal(typeof r.desmontar, "function");
  assert.equal(r.contar(amb.view), 0, "sem livro conta 0 e não cria nada");
  assert.equal(amb.fs.existsSync(A.PASTA + "/falas/livro.json"), false);
  amb.publicarLote();
  assert.equal(r.contar(amb.view), 6);
});

test("sem livro: «Nenhuma fala ainda» com dois botões que navegam", function () {
  var amb = A.ambiente({ comLote: false }), host = amb.montar();
  assert.ok(dom.texto(host).indexOf("Nenhuma fala ainda") >= 0);
  var fila = dom.botaoPorTexto(host, "decupar pela Fila"), livre = dom.botaoPorTexto(host, "Decupar fala na Livre");
  assert.ok(fila && livre);
  fila.click(); livre.click();
  assert.deepEqual(A.plano(amb.navs), [["irProduzir", "decup", '[data-etapa="decup"]'], ["irAba", "livre"]]);
  var e = amb.T.estado();
  assert.equal(e.vazio, "sem-livro"); assert.equal(e.montada, true); assert.deepEqual(A.plano(e.trechos), []);
  assert.equal(dom.tags(host, "article").length, 0);
});

test("entrada na fila: grupo «na fila…» sem cards; ok depois de publicar", function () {
  var amb = A.ambiente();
  amb.L.marcar({ lote: "L1", arquivos: ["G:/evento exemplo/1/C0001.MP4", "G:/evento exemplo/narra/ABERTURA.wav"], estado: "na_fila", rotulo: "fila 26/08" });
  var host = amb.montar(), txt = dom.texto(host);
  assert.ok(txt.indexOf("na fila…") >= 0);
  assert.ok(txt.indexOf("C0001.MP4") >= 0 && txt.indexOf("ABERTURA.wav") >= 0);
  assert.equal(dom.tags(host, "article").length, 0);
  assert.ok(txt.indexOf("Nenhuma fala ainda") < 0);
  assert.equal(amb.T.estado().entradas[0].estado, "na_fila");
  amb.publicarLote();
  amb.rodarTimers();
  abrirDobra(amb);
  assert.equal(dom.tags(amb.host, "article").length, 6, "a assinatura do livro repintou com os cards");
  assert.ok(dom.texto(amb.host).indexOf("na fila…") < 0);
});

test("entrada com erro: motivo leigo + «Ajustes» quando a mensagem fala da Narrativa", function () {
  var amb = A.ambiente();
  amb.L.marcar({ lote: "L1", arquivos: ["G:/x/DEPOIMENTO_02.MOV"], estado: "erro", erro: "componente Narrativa não instalado" });
  var host = amb.montar(), txt = dom.texto(host);
  assert.ok(txt.indexOf("erro: «componente Narrativa não instalado»") >= 0);
  var ajustes = dom.botaoPorTexto(host, "Ajustes");
  assert.ok(ajustes);
  ajustes.click();
  assert.deepEqual(A.plano(amb.navs), [["irAba", "config"]]);
  amb.L.marcar({ lote: "L2", arquivos: ["G:/x/OUTRO.MOV"], estado: "erro", erro: "o motor não respondeu" });
  amb.rodarTimers();
  assert.equal(dom.botoesPorTexto(amb.host, "Ajustes").length, 1, "erro que não é da Narrativa não oferece Ajustes");
});

test("entrada ausente (manifesto sumiu): «HD desligado?» + «localizar» religa a entrada", function () {
  var amb = A.ambiente();
  amb.publicarLote();
  delete amb.fs._arquivos[A.MAN];
  var host = amb.montar(), txt = dom.texto(host);
  assert.ok(txt.indexOf("HD desligado? Este acervo mora em " + A.LOTE) >= 0, txt);
  var loc = dom.botaoPorTexto(host, "localizar");
  assert.ok(loc);
  assert.equal(dom.tags(host, "article").length, 0);
  assert.equal(amb.T.estado().entradas[0].estado, "ausente");
  // localizar: o seletor devolve o manifesto em outro disco → entrada religada
  var novo = "K:/copia/DECUPADO_FALA_manifest.json";
  amb.fs._por(novo, A.fixture("manifesto_lote.json"));
  loc.click();
  var inp = amb.doc.body.children[amb.doc.body.children.length - 1];
  assert.equal(inp.type, "file");
  inp.files = [{ path: novo }];
  inp.disparar("change");
  amb.rodarTimers();
  assert.equal(amb.L.entradas()[0].manifesto, novo);
  abrirDobra(amb);
  assert.equal(dom.tags(amb.host, "article").length, 6);
});

test("filtros sem resultado: frase com os filtros ligados + «Limpar os filtros»", function () {
  var amb = A.ambiente();
  amb.publicarLote();
  var host = amb.montar();
  var busca = dom.classe(host, "tkf-busca")[0];
  busca.value = "nada disso"; busca.disparar("change");
  var txt = dom.texto(amb.host);
  assert.ok(txt.indexOf("Nenhum trecho com estes filtros: busca: «nada disso»") >= 0, txt);
  assert.equal(amb.T.estado().vazio, "filtros");
  dom.botaoPorTexto(amb.host, "Limpar os filtros").click();
  assert.equal(amb.T.estado().vazio, "");
  abrirDobra(amb);
  assert.equal(dom.tags(amb.host, "article").length, 6);
});

test("estado() devolve trechos, entradas, filtros, escolhidos e controles; desmontar limpa", function () {
  var amb = A.ambiente();
  amb.publicarLote();
  amb.montar();
  var e = A.plano(amb.T.estado());
  assert.equal(e.montada, true);
  assert.equal(e.trechos.length, 6);
  assert.deepEqual(Object.keys(e.trechos[0]).sort(), ["arquivo", "duracaoAposCortes", "escolhido", "estado", "favorito", "folgaIn", "folgaOut", "id", "ordem", "pessoa", "pilha", "runs", "textoEfetivo"]);
  assert.equal(e.entradas.length, 1);
  assert.deepEqual(e.escolhidos, []);
  assert.equal(e.controles.portaST, false);
  assert.equal(e.controles.enviar.disabled, true);
  assert.equal(e.controles.enviar.frase, amb.T.FRASE_SEM_PORTA);
  assert.equal(e.orfas, 0);
  amb.T._desmontar();
  assert.deepEqual(A.plano(amb.T.estado()), { aba: "falas", montada: false });
});
