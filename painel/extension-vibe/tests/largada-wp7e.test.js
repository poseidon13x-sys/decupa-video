"use strict";
// wp7e — o MOTOR da lista por arquivo, da duração do material e da
// comparação «quanto tempo levou × quanto material era» (largada.js).
//
// Pedido do dono (26/08): a barra de progresso mostrava, arquivo a arquivo,
// o que estava sendo copiado/analisado — e isso sumiu do lugar que ele olha.
// No mesmo lugar só sobrou o tempo de cada etapa, sem a duração do material
// ao lado, que é justamente o que faz o número dizer alguma coisa.
//
// O que este arquivo trava:
//   - E1: `listaPorArquivo` lê o corrente.json (porArquivo + itens +
//     progresso) e devolve nome, frase leiga e um dos 5 estados;
//   - E2: `fmtDuracaoExata` e a linha de material com segundos/min/horas;
//   - E3: `comparacoesComOMaterial` só fala quando tem os DOIS números.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

function motor() {
  return raiz.carregarVibe(["largada.js"], {}).VIBE.largada;
}
var L = motor();

function plano(extra) {
  var p = {
    modo: "cartao", selecao: ["G:\\c\\A.MOV", "G:\\c\\B.MOV", "G:\\c\\C.MOV"],
    etapas: { backup: true, proxies: true, movimento: true },
    estado: { fase: "copiar", erro: null, porArquivo: {}, progresso: {} },
    saidas: {}
  };
  for (var k in (extra || {})) { p[k] = extra[k]; }
  return p;
}
function porNome(lista) {
  var mapa = {};
  for (var i = 0; i < lista.length; i++) { mapa[lista[i].nome] = lista[i]; }
  return mapa;
}

// ------------------------------------------------------------------ E2
test("E2: fmtDuracaoExata fala segundo, minuto e hora — sem «menos de 1 min»",
  function () {
    assert.equal(L.fmtDuracaoExata(0), "0 s");
    assert.equal(L.fmtDuracaoExata(11), "11 s");
    assert.equal(L.fmtDuracaoExata(59), "59 s");
    assert.equal(L.fmtDuracaoExata(60), "1 min");
    assert.equal(L.fmtDuracaoExata(1011), "16 min 51 s");
    assert.equal(L.fmtDuracaoExata(989), "16 min 29 s");
    assert.equal(L.fmtDuracaoExata(3600), "1 h");
    assert.equal(L.fmtDuracaoExata(4320), "1 h 12 min");
    assert.equal(L.fmtDuracaoExata(null), "");
    assert.equal(L.fmtDuracaoExata(-3), "");
  });

test("E2: a linha do material diz vídeos, duração e tamanho — e só o que existe",
  function () {
    var p = plano({ saidas: { material: { arquivos: 31, bytes: 25769803776,
      duracaoSeg: 1011 } } });
    assert.equal(L.linhaMaterial(p), "31 vídeos · 16 min 51 s de material · 24.0 GB");
    // um vídeo só não vira «1 vídeos»
    assert.equal(L.linhaMaterial(plano({ saidas: { material: { arquivos: 1,
      duracaoSeg: 120 } } })), "1 vídeo · 2 min de material");
    // lote antigo, sem a duração medida: mostra o que sabe, sem inventar
    assert.equal(L.linhaMaterial(plano({ saidas: { material: { arquivos: 31,
      bytes: 25769803776, duracaoSeg: 0 } } })), "31 vídeos · 24.0 GB");
    // sem a seção inteira, nada nasce
    assert.equal(L.linhaMaterial(plano()), "");
    assert.equal(L.linhaMaterial({}), "");
  });

// ------------------------------------------------------------------ E3
function planoComTempos(tempos, porArquivo, etapas) {
  return plano({
    etapas: etapas || { backup: true, proxies: true, movimento: true },
    tempos: tempos,
    saidas: {},
    estado: { fase: "concluida", erro: null, porArquivo: porArquivo || {},
      progresso: {} }
  });
}
function iso(min, seg) {
  return new Date(Date.UTC(2026, 7, 26, 9, min, seg || 0)).toISOString();
}
// lote misto de propósito: um proxy gerado e dois que já existiam; um arquivo
// analisado, um pulado por ser fala (mas lido pela fala) e um sem proxy.
var MISTO = {
  "A.MOV": { duracaoSeg: 600, proxy: "ok", movimento: "ritmo_ok" },
  "B.MOV": { duracaoSeg: 300, proxy: "ja_existia", movimento: "pulado_fala",
    fala: "ok" },
  "C.MOV": { duracaoSeg: 200, proxy: "ja_existia", movimento: "sem_proxy" }
};

test("E3: a comparação soma SÓ o material que aquele elo tocou", function () {
  var comparacoes = L.comparacoesComOMaterial(planoComTempos({
    proxies: { inicio: iso(0), fim: iso(1) },
    movimento: { inicio: iso(1), fim: iso(6) },
    fala: { inicio: iso(6), fim: iso(6) }
  }, MISTO, { proxies: true, movimento: true, fala: true }));
  assert.equal(comparacoes.join(" | "),
    // proxies: só A foi CONVERTIDO (10 min) — os «já existia» não custaram
    "proxies: 10 min de material convertidos em 1 min " +
    "(10,0× mais rápido que o tempo real)" +
    // decupagem: A analisado (10 min) + B lido pela fala (5 min); C, sem
    // proxy, ficou de fora
    " | decupagem: 15 min de material analisados em 5 min " +
    "(3,0× mais rápido que o tempo real)", comparacoes.join(" | "));
});

test("E3: o multiplicador vale nos dois sentidos, e o empate tem nome",
  function () {
    function frase(fim, porArquivo) {
      return L.comparacoesComOMaterial(planoComTempos({
        movimento: { inicio: iso(0), fim: fim }
      }, porArquivo, { movimento: true })).join(" | ");
    }
    var um = { "A.MOV": { duracaoSeg: 1011, movimento: "ritmo_ok" } };
    assert.equal(frase(iso(23, 36), um),
      "decupagem: 16 min 51 s de material analisados em 23 min 36 s " +
      "(1,4× mais lento que o tempo real)");
    assert.equal(frase(iso(6, 35), um),
      "decupagem: 16 min 51 s de material analisados em 6 min 35 s " +
      "(2,6× mais rápido que o tempo real)");
    // 1000 s para 1011 s de material: ninguém precisa saber de «1,0×»
    assert.equal(frase(iso(16, 40), um),
      "decupagem: 16 min 51 s de material analisados em 16 min 40 s " +
      "(no ritmo do tempo real)");
  });

test("E3: sem a duração por arquivo (plano de antes), a comparação não nasce",
  function () {
    assert.equal(L.comparacoesComOMaterial(planoComTempos({
      movimento: { inicio: iso(0), fim: iso(6, 35) }
    }, { "A.MOV": { movimento: "ritmo_ok" } }, { movimento: true })).length, 0);
    // e sem o carimbo de fim da etapa também não
    assert.equal(L.comparacoesComOMaterial(planoComTempos({
      movimento: { inicio: iso(0) }
    }, { "A.MOV": { duracaoSeg: 1011, movimento: "ritmo_ok" } },
      { movimento: true })).length, 0);
  });

test("E3: backup, resumo e ideia não se comparam com a duração do material",
  function () {
    assert.equal(L.comparacoesComOMaterial(planoComTempos({
      copiar: { inicio: iso(0), fim: iso(16, 29) },
      resumo: { inicio: iso(17), fim: iso(19) },
      ideia: { inicio: iso(19), fim: iso(23) }
    }, MISTO, { backup: true, resumo: true, ideia: true })).length, 0);
  });

test("E3: `apenas` tranca o elo que a tela ainda não viu fechar", function () {
  var p = planoComTempos({
    proxies: { inicio: iso(0), fim: iso(1) },
    movimento: { inicio: iso(1), fim: iso(6) }
  }, MISTO, { proxies: true, movimento: true });
  assert.equal(L.comparacoesComOMaterial(p, ["proxies"]).length, 1);
  assert.equal(L.comparacoesComOMaterial(p, []).length, 0);
});

test("E3: etapa PULADA não entra na comparação — número de quem não trabalhou é falso",
  function () {
    var p = planoComTempos({ movimento: { inicio: iso(0), fim: iso(0, 1) } },
      { "A.MOV": { duracaoSeg: 1011, movimento: "ritmo_ok" } },
      { movimento: true });
    p.saidas.resumo_movimento = { pulado: "nenhum arquivo com proxy disponível" };
    assert.equal(L.comparacoesComOMaterial(p).length, 0);
  });

// ------------------------------------------------------------------ E1
test("E1: sem notícia nenhuma, todo arquivo do lote aparece «esperando»",
  function () {
    var lista = L.listaPorArquivo(plano());
    assert.equal(lista.length, 3);
    assert.equal(lista.map(function (i) { return i.nome; }).join(","),
      "A.MOV,B.MOV,C.MOV", "a ordem é a do lote");
    assert.equal(lista.map(function (i) { return i.texto; }).join(","),
      "esperando,esperando,esperando");
    assert.equal(lista.map(function (i) { return i.estado; }).join(","),
      "esperando,esperando,esperando");
  });

test("E1: na cópia o arquivo da vez está «copiando…» e os que fecharam, «copiado»",
  function () {
    var p = plano();
    p.estado.porArquivo = { "A.MOV": { copia: "ok" }, "B.MOV": {} };
    p.estado.progresso = { feitos: 1, total: 3, atual: "B.MOV", detalhe: "copiando" };
    var m = porNome(L.listaPorArquivo(p));
    assert.equal(m["A.MOV"].texto, "copiado");
    assert.equal(m["A.MOV"].estado, "feito");
    assert.equal(m["B.MOV"].texto, "copiando…");
    assert.equal(m["B.MOV"].estado, "andando");
    assert.equal(m["C.MOV"].estado, "esperando");
  });

test("E1: os outros detalhes da vez viram frase leiga (conferir, ler, proxy)",
  function () {
    function frase(fase, detalhe) {
      var p = plano();
      p.estado.fase = fase;
      p.estado.progresso = { feitos: 0, total: 3, atual: "B.MOV", detalhe: detalhe };
      return porNome(L.listaPorArquivo(p))["B.MOV"].texto;
    }
    assert.equal(frase("copiar", "verificando"), "conferindo…");
    assert.equal(frase("copiar", "conferindo o backup"), "conferindo…");
    assert.equal(frase("copiar", "copiando proxy"), "copiando o proxy…");
    assert.equal(frase("manifesto", "lendo metadados"), "lendo…");
    assert.equal(frase("proxies", "gerando proxy"), "gerando o proxy…");
  });

test("E1: o proxy diz se foi GERADO agora ou se já existia — e o que foi pulado",
  function () {
    var p = plano();
    p.estado.fase = "proxies";
    p.estado.porArquivo = {
      "A.MOV": { copia: "ok", proxy: "ok" },
      "B.MOV": { copia: "ok", proxy: "ja_existia" },
      "C.MOV": { copia: "ok", proxy: "dispensado_fala" }
    };
    var m = porNome(L.listaPorArquivo(p));
    assert.equal(m["A.MOV"].texto, "proxy gerado");
    assert.equal(m["A.MOV"].estado, "feito");
    assert.equal(m["B.MOV"].texto, "proxy pronto (já existia)");
    assert.equal(m["B.MOV"].estado, "feito");
    assert.equal(m["C.MOV"].texto, "pulado: só fala");
    assert.equal(m["C.MOV"].estado, "pulado");
  });

test("E1: o erro entra na linha do arquivo, com a palavra «erro:»", function () {
  var p = plano();
  p.estado.fase = "proxies";
  p.estado.porArquivo = {
    "A.MOV": { copia: "falha", motivo: "disco cheio" },
    "B.MOV": { copia: "ok", leitura: "ilegivel" },
    "C.MOV": { copia: "ok", proxy: "falha" }
  };
  var m = porNome(L.listaPorArquivo(p));
  assert.equal(m["A.MOV"].texto, "erro: não consegui copiar");
  assert.equal(m["A.MOV"].estado, "erro");
  assert.equal(m["B.MOV"].texto, "erro: não consegui ler o arquivo");
  assert.equal(m["C.MOV"].texto, "erro: não consegui gerar o proxy");
  assert.equal(m["C.MOV"].estado, "erro");
});

test("E1: no movimento a lista se preenche pelo estado por arquivo do brain",
  function () {
    var p = plano();
    p.estado.fase = "movimento";
    p.estado.progresso = { feitos: 1, total: 3, atual: "", detalhe: "analisando fontes" };
    p.estado.porArquivo = {
      "A.MOV": { proxy: "ja_existia", movimento: "ritmo_ok" },
      "B.MOV": { proxy: "ja_existia", movimento: "movimento_ok" },
      "C.MOV": { proxy: "ja_existia", movimento: "aguardando" }
    };
    var m = porNome(L.listaPorArquivo(p));
    assert.equal(m["A.MOV"].texto, "analisado");
    assert.equal(m["A.MOV"].estado, "feito");
    assert.equal(m["B.MOV"].texto, "analisando movimento…");
    assert.equal(m["B.MOV"].estado, "andando");
    assert.equal(m["C.MOV"].texto, "esperando a análise");
    assert.equal(m["C.MOV"].estado, "esperando");
  });

test("E1: cache, sem proxy, pulado por fala e erro do movimento têm frase própria",
  function () {
    var p = plano();
    p.estado.fase = "movimento";
    p.estado.porArquivo = {
      "A.MOV": { movimento: "cache" },
      "B.MOV": { movimento: "sem_proxy" },
      "C.MOV": { movimento: "erro" }
    };
    var m = porNome(L.listaPorArquivo(p));
    assert.equal(m["A.MOV"].texto, "analisado (já estava)");
    assert.equal(m["A.MOV"].estado, "feito");
    assert.equal(m["B.MOV"].texto, "pulado: sem proxy");
    assert.equal(m["B.MOV"].estado, "pulado");
    assert.equal(m["C.MOV"].texto, "erro: não consegui analisar");
    assert.equal(m["C.MOV"].estado, "erro");
  });

test("E1: a fala é o fato mais recente e ganha do movimento na mesma linha",
  function () {
    var p = plano();
    p.estado.fase = "fala";
    p.estado.porArquivo = {
      "A.MOV": { movimento: "ritmo_ok", fala: "ok" },
      "B.MOV": { movimento: "pulado_fala", fala: "na_fila" },
      "C.MOV": { movimento: "pulado_fala", fala: "erro" }
    };
    var m = porNome(L.listaPorArquivo(p));
    assert.equal(m["A.MOV"].texto, "fala lida");
    assert.equal(m["A.MOV"].estado, "feito");
    assert.equal(m["B.MOV"].texto, "esperando a fala");
    assert.equal(m["B.MOV"].estado, "esperando");
    assert.equal(m["C.MOV"].texto, "erro: não consegui ler a fala");
    assert.equal(m["C.MOV"].estado, "erro");
  });

test("E1: arquivo que só existe no porArquivo (modo pasta, retomada) entra no fim",
  function () {
    var p = plano({ selecao: [] });
    p.estado.porArquivo = { "Z.MOV": { copia: "ok" }, "A.MOV": { copia: "ja_existia" } };
    var lista = L.listaPorArquivo(p);
    assert.equal(lista.map(function (i) { return i.nome; }).join(","), "Z.MOV,A.MOV");
    assert.equal(lista[1].texto, "já estava copiado");
  });

test("E1: fila terminada não tem lista — o que ficou é assunto do relatório",
  function () {
    var p = plano();
    p.estado.fase = "concluida";
    p.estado.porArquivo = { "A.MOV": { copia: "ok" } };
    assert.equal(L.listaPorArquivo(p).length, 0);
    p.estado.fase = "cancelada";
    assert.equal(L.listaPorArquivo(p).length, 0);
  });
