"use strict";
// wp7b/B2+B6+B7 — o MOTOR do progresso e do relatório (largada.js).
//
// Gravação de 25/08: o cartão da fila mostrava «Decupando movimento ·
// movimento (14/62)» — o `atual` do pipeline vinha com o nome do ELO, não do
// arquivo — e descartava o DETALHE («copiando», «conferindo o backup»,
// «analisando fontes»), a única pista do que o computador estava fazendo.
// A duração do material era sondada e jogada fora, e o relatório de uma fila
// cancelada acusava «Movimento: falhou» de um elo que nunca chegou a rodar.
//
// O que este arquivo trava:
//   - B2: `progressoDoPlano` devolve detalhe, unidade, passe, bytes do LOTE,
//     etaSeg e decorridoSeg; e o rótulo só ganha `atual` quando ele é NOME DE
//     ARQUIVO (nunca o nome do elo/fase que já está no rótulo);
//   - B6: «material: N arquivos · duração» e os 2 passes do backup no
//     relatório final;
//   - B7: numa fila que parou, elo armado que não começou diz «não rodou»
//     (tom neutro) — e plano ANTIGO, sem a seção de tempos, mantém a frase
//     de antes (nada finge saber o que não sabe).
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

function motor() {
  return raiz.carregarVibe(["largada.js"], {}).VIBE.largada;
}
var L = motor();

function planoRodando(fase, progresso, extra) {
  var p = {
    modo: "cartao", selecao: ["A.MOV"], etapas: { backup: true },
    estado: { fase: fase, erro: null, progresso: progresso || {} },
    saidas: {}
  };
  for (var k in (extra || {})) { p[k] = extra[k]; }
  return p;
}
function textos(plano) {
  return L.linhasRelatorio(plano).map(function (l) { return l.tom + ":" + l.texto; });
}

// ------------------------------------------------------------------ B2
test("B2: a cópia devolve detalhe, passe, unidade e os bytes do LOTE inteiro",
  function () {
    var pr = L.progressoDoPlano(planoRodando("copiar", {
      feitos: 12, total: 31, atual: "P1053888.MOV", detalhe: "copiando",
      passo: 1, passos: 2,
      bytesFeitos: 300, bytesTotal: 900, mbps: 180, percentual: 33,
      bytesFeitosLote: 3328599654, bytesTotalLote: 25769803776,
      etaSeg: 240, decorridoSeg: 95
    }));
    assert.equal(pr.etapa, "copiando", "o DETALHE deixa de ser descartado");
    assert.equal(pr.unidade, "arquivos");
    assert.equal(pr.passo, 1);
    assert.equal(pr.passos, 2);
    assert.equal(pr.feito, 12);
    assert.equal(pr.total, 31);
    assert.equal(pr.bytesFeitosLote, 3328599654);
    assert.equal(pr.bytesTotalLote, 25769803776);
    assert.equal(pr.mbps, 180);
    assert.equal(pr.etaSeg, 240);
    assert.equal(pr.decorridoSeg, 95);
    // nome de arquivo É nome de arquivo: entra no rótulo
    assert.equal(pr.atual, "P1053888.MOV");
    assert.equal(pr.rotulo, "Copiando e verificando · P1053888.MOV");
  });

test("B2: o segundo passe do backup é a conferência — mesma unidade, passe 2/2",
  function () {
    var pr = L.progressoDoPlano(planoRodando("copiar", {
      feitos: 30, total: 31, atual: "P1053919.MOV", detalhe: "conferindo o backup",
      passo: 2, passos: 2, bytesFeitosLote: 100, bytesTotalLote: 200
    }));
    assert.equal(pr.etapa, "conferindo o backup");
    assert.equal(pr.unidade, "arquivos");
    assert.equal(pr.passo, 2);
    assert.equal(pr.passos, 2);
  });

test("B2: «Decupando movimento · movimento» morre — o nome do ELO nunca é arquivo",
  function () {
    var pr = L.progressoDoPlano(planoRodando("movimento", {
      feitos: 4, total: 62, atual: "movimento", detalhe: "analisando fontes"
    }));
    assert.equal(pr.atual, "", "o rótulo não repete a fase como se fosse um take");
    assert.equal(pr.rotulo, "Decupando movimento");
    assert.equal(pr.etapa, "analisando fontes");
    assert.equal(pr.unidade, "fontes");
    // e quando o brain já manda vazio (a correção do lado de lá), idem
    var vazio = L.progressoDoPlano(planoRodando("movimento", {
      feitos: 4, total: 62, atual: "", detalhe: "analisando fontes"
    }));
    assert.equal(vazio.rotulo, "Decupando movimento");
  });

test("B2: cada sub-etapa conta a SUA unidade — fontes, candidatos, takes, passos",
  function () {
    function unidade(fase, detalhe) {
      return L.progressoDoPlano(planoRodando(fase, {
        feitos: 1, total: 2, atual: "", detalhe: detalhe })).unidade;
    }
    assert.equal(unidade("movimento", "pontuando candidatos"), "candidatos");
    assert.equal(unidade("movimento", "analisando takes com IA"), "takes");
    assert.equal(unidade("movimento", "montando entrega"), "takes");
    assert.equal(unidade("movimento", "classificando takes"), "passos");
    assert.equal(unidade("movimento", "gravando resultado"), "passos");
    assert.equal(unidade("proxies", "gerando proxy"), "arquivos");
    assert.equal(unidade("manifesto", "lendo metadados"), "arquivos");
    assert.equal(unidade("resumo", ""), "passos");
    assert.equal(unidade("ideia", ""), "passos");
    // sub-etapa que ninguém mapeou fica SEM unidade em vez de inventar uma
    assert.equal(unidade("movimento", "coisa nova do motor"), "");
  });

test("B2: sem ETA medida o campo é null — a tela não pode inventar um número",
  function () {
    var pr = L.progressoDoPlano(planoRodando("movimento", {
      feitos: 4, total: 62, atual: "", detalhe: "analisando fontes",
      decorridoSeg: 300
    }));
    assert.equal(pr.etaSeg, null, "movimento não tem ETA");
    assert.equal(pr.decorridoSeg, 300, "o que passou, sim — é medição");
  });

test("B2: plano ANTIGO (sem os campos novos) devolve zeros, nunca undefined",
  function () {
    var pr = L.progressoDoPlano(planoRodando("proxies", {
      feitos: 4, total: 10, atual: "P1.MOV" }));
    assert.equal(pr.passo, 0);
    assert.equal(pr.passos, 0);
    assert.equal(pr.bytesTotalLote, 0);
    assert.equal(pr.decorridoSeg, 0);
    assert.equal(pr.etaSeg, null);
    assert.equal(pr.unidade, "arquivos", "a fase basta quando não há detalhe");
    assert.ok(pr.rotulo.indexOf("Gerando proxies") === 0, pr.rotulo);
  });

test("B2: fmtBytes continua sendo o helper exportado do motor", function () {
  assert.equal(typeof L.fmtBytes, "function");
  assert.equal(L.fmtBytes(1073741824), "1.0 GB");
  assert.equal(L.fmtBytes(25769803776), "24.0 GB");
  assert.equal(L.fmtBytes(188743680), "180 MB");
});

// ------------------------------------------------------------------ B6
// wp7e/E2 mudou o TEXTO desta linha (de propósito, pedido do dono de 26/08):
// «material: 31 arquivos · 2h 40min» virou «31 vídeos · 2 h 40 min de material
// · 24.0 GB» — a duração com segundos é o número que ele quer comparar com o
// tempo de cada etapa, e o peso do lote entrou junto. E duração ZERO deixou de
// apagar a linha inteira: mostra-se o que se sabe. A intenção do wp7b fica de
// pé: sem `saidas.material`, nada nasce.
test("B6+wp7e/E2: «N vídeos · duração de material · tamanho» abre o relatório",
  function () {
    var base = { modo: "pasta", etapas: {}, estado: { fase: "concluida" },
      relatorio: {}, saidas: { material: { arquivos: 31, bytes: 25769803776,
        duracaoSeg: 9600 } } };
    var linhas = textos(base);
    assert.equal(linhas[0], "ok:31 vídeos · 2 h 40 min de material · 24.0 GB",
      linhas.join(" | "));
    assert.equal(L.linhaMaterial(base), "31 vídeos · 2 h 40 min de material · 24.0 GB");
    // sem a duração medida, o resto continua sendo dito — nada é inventado
    base.saidas.material = { arquivos: 31, bytes: 25769803776, duracaoSeg: 0 };
    assert.equal(L.linhaMaterial(base), "31 vídeos · 24.0 GB");
    assert.equal(textos(base).join(" | ").indexOf("de material"), -1);
    // plano antigo, sem a seção inteira: OMITE
    delete base.saidas.material;
    assert.equal(L.linhaMaterial(base), "");
    // um arquivo só não vira «1 vídeos»
    assert.equal(L.linhaMaterial({ saidas: { material: { arquivos: 1, duracaoSeg: 120 } } }),
      "1 vídeo · 2 min de material");
  });

test("B6: o backup conferido diz que foram DOIS passes — sem apagar o veredito",
  function () {
    var linhas = textos({
      modo: "cartao", etapas: { backup: true }, estado: { fase: "concluida" },
      selecao: ["a", "b"], relatorio: {},
      saidas: { backup: { veredito: "ok", conferidos: 31, total: 31 } }
    });
    var junto = linhas.join(" | ");
    assert.ok(junto.indexOf("ok:Backup conferido: 31 de 31 arquivos íntegros") >= 0, junto);
    assert.ok(junto.indexOf("o cartão pode ser esvaziado com segurança") >= 0, junto);
    assert.ok(junto.indexOf("Backup conferido em 2 passes: cópia verificada + " +
      "conferência do destino") >= 0, junto);
    // sem auditoria (plano antigo, cópia simples) a linha dos 2 passes não nasce
    var simples = textos({ modo: "cartao", etapas: { backup: true },
      estado: { fase: "concluida" }, selecao: ["a", "b"], relatorio: { copiados: 2 },
      saidas: {} }).join(" | ");
    assert.ok(simples.indexOf("2 passes") === -1, simples);
  });

// ------------------------------------------------------------------ B7
function planoCancelado(extra) {
  var p = {
    modo: "pasta", etapas: { proxies: true, movimento: true, fala: true,
      resumo: true, ideia: true },
    estado: { fase: "cancelada", erro: null },
    relatorio: { proxies: 2 },
    // a corrente carimba `inicio` ao ENTRAR no elo: proxies rodou (e foi
    // cortado), movimento/fala/resumo/ideia o laço nunca alcançou
    tempos: { copiar: { inicio: "2026-08-26T09:00:00", fim: "2026-08-26T09:00:00" },
      manifesto: { inicio: "2026-08-26T09:00:00", fim: "2026-08-26T09:01:00" },
      proxies: { inicio: "2026-08-26T09:01:00", fim: "2026-08-26T09:04:00" } },
    saidas: {}
  };
  for (var k in (extra || {})) { p[k] = extra[k]; }
  return p;
}

test("B7: elo que a fila nunca alcançou diz «não rodou», não «falhou»", function () {
  var p = planoCancelado();
  var em = L.estadoEtapa(p, "movimento");
  assert.equal(em.estado, "não rodou");
  assert.equal(em.causa, "a fila parou antes");
  assert.equal(L.estadoEtapa(p, "fala").estado, "não rodou");
  var junto = textos(p).join(" | ");
  assert.ok(junto.indexOf("aviso:Movimento: não rodou — a fila parou antes") >= 0, junto);
  assert.ok(junto.indexOf("aviso:Fala: não rodou — a fila parou antes") >= 0, junto);
  assert.ok(junto.indexOf("Movimento: falhou") === -1,
    "acusar erro de quem não rodou é a mentira que o wp7a encontrou: " + junto);
  assert.ok(junto.indexOf("erro:") === -1, "tom neutro, nunca vermelho: " + junto);
  // resumo e ideia são elos da fila (estadoElo) — mesmo critério
  assert.ok(junto.indexOf("aviso:Resumo do evento: não rodou — a fila parou antes") >= 0, junto);
  assert.ok(junto.indexOf("aviso:Ideia: não rodou — a fila parou antes") >= 0, junto);
});

test("B7: o elo que ESTAVA rodando quando pararam continua «falhou»", function () {
  var p = planoCancelado();
  p.tempos.movimento = { inicio: "2026-08-26T09:04:00", fim: "2026-08-26T09:06:00" };
  var em = L.estadoEtapa(p, "movimento");
  assert.equal(em.estado, "falhou", "esse foi interrompido de verdade");
  assert.equal(em.causa, "a preparação foi cancelada antes de confirmar resultado");
  assert.equal(L.estadoEtapa(p, "fala").estado, "não rodou", "o de depois, não");
});

test("B7: elo com saída própria manda mais que o carimbo — pulado e erro ficam",
  function () {
    var p = planoCancelado({ saidas: {
      resumo_movimento: { pulado: "nenhum arquivo com proxy disponível para análise" },
      resumo_fala: { erro: "motor indisponível" } } });
    assert.equal(L.estadoEtapa(p, "movimento").estado, "pulado");
    assert.equal(L.estadoEtapa(p, "fala").estado, "falhou");
  });

test("B7: plano ANTIGO, sem a seção de tempos, mantém a frase de antes", function () {
  var p = planoCancelado();
  delete p.tempos;
  assert.equal(L.estadoEtapa(p, "movimento").estado, "falhou",
    "sem carimbo nenhum não dá pra saber se rodou — e o pin do F9B depende disso");
  p.tempos = {};
  assert.equal(L.estadoEtapa(p, "movimento").estado, "falhou");
});

test("B7: fila CONCLUÍDA não ganha «não rodou» — lá o terminal continua sendo falhou",
  function () {
    var p = planoCancelado();
    p.estado.fase = "concluida";
    assert.equal(L.estadoEtapa(p, "movimento").estado, "falhou");
    assert.equal(L.estadoEtapa(p, "movimento").causa,
      "a etapa terminou sem confirmar resultado");
  });
