"use strict";
// WP5g — o MOTOR da Fila (largada.js) na parte do Diretor:
//   - `planoRefazendoIdeia`: «completar e refazer a ideia» é o MESMO plano com
//     o argv congelado ganhando --completar-com e a retomada filtrada só no
//     elo `ideia` (wp7c/C3). Conteúdo do plano é do motor; a ponte só grava.
//   - `linhasRelatorio`: a linha «Diretor: …» é DERIVADA do argv congelado —
//     o que o motor recebeu, nunca o que a tela lembra.
var test = require("node:test");
var assert = require("node:assert/strict");
var raiz = require("./_carregar-vibe.js");

function motor() {
  return raiz.carregarVibe(["largada.js"]).VIBE.largada;
}
var ARGS_BASE = ["C:/ev/_decupar/proj1/vibe_projeto.json", "C:/ev/_decupar/proj1",
  "--modo", "batida", "--fonte", "memoria", "--multibpm", "regiao",
  "--camadas", "mk1", "--motor-criativo", "1", "--efeitos", "0",
  "--efeitos-permitidos", "", "--pilhas", "ouro"];

function planoConcluido(args) {
  return {
    idLote: "lote-1", filaId: "producao-lote-1", destino: "C:/ev", modo: "pasta",
    etapas: { backup: false, proxies: false, movimento: true, fala: false,
      resumo: false, ideia: true },
    ideia: { args: (args || ARGS_BASE).slice(), sequenceId: "seq-1", camadaId: "mk1" },
    estado: { fase: "concluida", erro: null, porArquivo: {}, pendencias: [] },
    saidas: {}, relatorio: {}, pid: 123, heartbeat: "2026-08-26T12:00:00.000Z"
  };
}

test("wp5g/G2: «completar e refazer a ideia» acrescenta --completar-com e filtra a retomada no elo ideia",
  function () {
    var L = motor();
    var novo = L.planoRefazendoIdeia(planoConcluido(), { completarCom: ["duvida", "variacao"] });
    assert.ok(novo, "o plano volta pronto pra disparar");
    var i = novo.ideia.args.indexOf("--completar-com");
    assert.ok(i > 0, novo.ideia.args.join(" "));
    assert.equal(novo.ideia.args[i + 1], "duvida,variacao");
    assert.deepEqual(JSON.parse(JSON.stringify(novo.retomada)), { elos: ["ideia"] },
      "wp7c/C3: só a ideia roda de novo — backup, proxies e movimento ficam como estão");
    assert.equal(novo.estado.fase, "retomando");
    assert.equal(novo.estado.erro, null);
    assert.equal(novo.pid, 0);
    assert.equal(novo.heartbeat, "");
    assert.ok(novo.filaId !== "producao-lote-1", "a rodada nova tem identidade própria");
    assert.equal(novo.ideia.args.indexOf("--pilhas") >= 0, true, "«só ouro» continua valendo");
  });

test("wp5g/G2: refazer duas vezes não empilha --completar-com (a última escolha manda)",
  function () {
    var L = motor();
    var um = L.planoRefazendoIdeia(planoConcluido(), { completarCom: ["duvida"] });
    var dois = L.planoRefazendoIdeia(um, { completarCom: ["variacao", "descartado"] });
    var flags = dois.ideia.args.filter(function (a) { return a === "--completar-com"; });
    assert.equal(flags.length, 1, dois.ideia.args.join(" "));
    var i = dois.ideia.args.indexOf("--completar-com");
    assert.equal(dois.ideia.args[i + 1], "variacao,descartado");
  });

test("wp5g/G2: «resumir para caber nos cortes» é o mesmo mecanismo, com --resumir 1",
  function () {
    var L = motor();
    var novo = L.planoRefazendoIdeia(planoConcluido(), { resumir: true });
    assert.ok(novo);
    var i = novo.ideia.args.indexOf("--resumir");
    assert.equal(novo.ideia.args[i + 1], "1", novo.ideia.args.join(" "));
    assert.equal(novo.ideia.args.indexOf("--completar-com"), -1,
      "resumir não inventa reserva: o elenco continua sendo o mesmo");
    assert.deepEqual(JSON.parse(JSON.stringify(novo.retomada)), { elos: ["ideia"] });
    // resumir depois de completar não deixa a flag velha para trás
    var dois = L.planoRefazendoIdeia(
      L.planoRefazendoIdeia(planoConcluido(), { resumir: true }), { completarCom: ["duvida"] });
    assert.equal(dois.ideia.args.indexOf("--resumir"), -1, dois.ideia.args.join(" "));
    assert.equal(dois.ideia.args[dois.ideia.args.indexOf("--completar-com") + 1], "duvida");
  });

test("wp5g/G2: pilha inventada, lista vazia e plano sem argv congelado não viram retomada",
  function () {
    var L = motor();
    assert.equal(L.planoRefazendoIdeia(planoConcluido(), { completarCom: [] }), null);
    assert.equal(L.planoRefazendoIdeia(planoConcluido(), { completarCom: ["ouro", "lixo"] }), null,
      "só as três pilhas de reserva podem completar — ouro já é o elenco");
    assert.equal(L.planoRefazendoIdeia(planoConcluido([]), { completarCom: ["duvida"] }), null);
    assert.equal(L.planoRefazendoIdeia(null, { completarCom: ["duvida"] }), null);
  });

function textoDoRelatorio(L, args) {
  var plano = planoConcluido(args);
  plano.saidas = { ideia: { ok: true, xml: "C:/ev/RASCUNHO_A.xml" } };
  return L.linhasRelatorio(plano).map(function (l) { return l.texto; }).join(" | ");
}

test("wp5g/G5: o relatório da fila diz o que o Diretor recebeu — derivado do argv congelado",
  function () {
    var L = motor();
    var padrao = textoDoRelatorio(L, ARGS_BASE);
    assert.ok(padrao.indexOf(
      "Diretor: só ouro · sem completar · ordem: a IA decide · repetir: não") >= 0, padrao);
    var cheio = textoDoRelatorio(L, ARGS_BASE.concat(
      ["--completar-com", "duvida,variacao", "--repetir", "1", "--ordem", "minha"]));
    assert.ok(cheio.indexOf(
      "Diretor: só ouro · completar com Dúvida, Variação · ordem: a minha · repetir: sim") >= 0,
      cheio);
    var resumido = textoDoRelatorio(L, ARGS_BASE.concat(["--resumir", "1", "--ordem", "minha"]));
    assert.ok(resumido.indexOf("repetir: não · resumido para caber nos cortes") >= 0, resumido);
    var cron = textoDoRelatorio(L, ["a", "b", "--cronologico"]);
    assert.ok(cron.indexOf("ordem: cronológica") >= 0, cron);
    assert.ok(cron.indexOf("Diretor: a decupagem inteira") >= 0,
      "plano antigo, sem --pilhas: o relatório não inventa «só ouro»");
  });

test("wp5g/G5: sem o elo ideia armado não há linha do Diretor", function () {
  var L = motor();
  var plano = planoConcluido();
  plano.etapas.ideia = false;
  var txt = L.linhasRelatorio(plano).map(function (l) { return l.texto; }).join(" | ");
  assert.equal(txt.indexOf("Diretor:"), -1, txt);
});
