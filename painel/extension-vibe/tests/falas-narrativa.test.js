"use strict";
/* VIBE.falasNarrativa (Fala 2.0 · F3 do painel): estado da conversa «montar
   narrativa», sem DOM. Livro real (livro-falas.js) sobre a fixture sintética
   manifesto_lote_v2.json num fs em memória; falas-ia.js real (rodarCli) com a
   ponte falsa: rodarPython faz o papel do narrativa_cli.py e grava a saída do
   contrato. Nada de rede, nada de Python.

   Fixture da narrativa: se brain/tests/fixtures/falas/narrativa/proposta-1.json
   (gerada pelo M3 com a CLI real em --seco) existir, o teste de leitura
   bi-grafia também a lê; os fluxos usam propostas montadas aqui a partir dos
   trechos REAIS da projeção (ids do livro), seguindo o contrato. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var raiz = require("./_carregar-vibe.js");
var A = require("./_ambiente-falas.js");

var APP = "C:/app";
var BRAIN = APP + "/brain";
var PASTA = A.PASTA;
var FONTE = path.join(raiz.V4, "falas-narrativa.js");
var FIX_NARR = path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas", "narrativa");
var SEMENTE_TXT = fs.readFileSync(path.join(raiz.RAIZ, "brain", "ia", "catalogo_modelos.json"), "utf8");

function simples(v) { return JSON.parse(JSON.stringify(v)); }
function argDe(args, flag) { var i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; }
function dirDe(p) { return String(p).replace(/\\/g, "/").replace(/\/[^\/]*$/, ""); }

/* motor falso: grava o arquivo do contrato ao lado do plano e devolve o RESUMO */
function motorFalso(amb) {
  return function (script, args) {
    var sub = args[0], plano = argDe(args, "--plano"), dir = plano ? dirDe(plano) : "", saida = "", dado = null;
    var ts = amb.trechos();
    if (amb.pendurar) { return new Promise(function (res) { amb.soltar = res; }); }
    if (sub === "analisar") {
      saida = dir + "/analise.json";
      dado = { schema: 1, pessoas: [{ pessoaId: ts[0].pessoaId, nome: "Pessoa 1", sprite: "", fontes: [ts[0].fonteId], util_s: 10, n_trechos: 3 }],
        minutagem_util_s: 27.8, temas: [{ tema: "começo", trechoIds: [ts[0].id] }], fortes: [ts[0].id], fora_n: 0,
        digesto: ts.map(function (t, i) { return "F" + (i + 1) + "|" + t.duracaoAposCortes + "|P1|" + t.textoEfetivo; }).join("\n"),
        custo_usd: 0.001 };
    } else if (sub === "perguntar") {
      var r = Number(argDe(args, "--rodada"));
      saida = dir + "/perguntas-r" + r + ".json";
      dado = { schema: 1, rodada: r, fim: r >= 2, custo_usd: 0,
        questions: r >= 2 ? [] : [
          { id: "duracao", header: "Duração", question: "Quanto tempo?", multi_select: false, decida_por_mim: true,
            options: [{ label: "20 s", valor_s: 20 }, { label: "15 s", valor_s: 15 }] },
          { id: "abertura", header: "Abertura", question: "Quem abre?", multi_select: false, decida_por_mim: true,
            options: [{ label: "A primeira fala", trecho_ids: [ts[0].id] }, { label: "A última", trecho_ids: [ts[5].id] }] }] };
    } else if (sub === "montar") {
      var n = Number(argDe(args, "--versao"));
      saida = dir + "/proposta-" + n + ".json";
      dado = amb.propostaDoMotor ? amb.propostaDoMotor(n, args) : propostaMinima(ts, n, args);
    } else if (sub === "estimar") {
      return Promise.resolve({ resumo: { ok: true, estado: "pronto", custo_estimado_usd: { montar: 0.02 } }, avisos: [] });
    }
    if (dado) { amb.fs.writeFileSync(saida, JSON.stringify(dado)); }
    return Promise.resolve({ resumo: { ok: true, estado: "pronto", motivo: "", saida: saida, custo_usd: 0.01,
      tokens: { entrada: 100, saida: 20, raciocinio: 5 }, modelos_usados: { grosso: "openai/gpt-6-luna" }, avisos: [] }, avisos: [] });
  };
}

/* proposta mínima do contrato (proposta-<n>.json) com trechos reais:
   bloco 1 em snake_case com palavras_fora completa; bloco 2 em camelCase só com
   runs de um sub-intervalo (sem palavrasFora → o painel deriva os riscos) */
function propostaMinima(ts, n, args) {
  var t1 = ts[2], t2 = ts[4], cd = argDe(args || [], "--contexto-diretor");
  var p2 = t2.palavras, corte = p2[3].start - 0.01;
  return {
    schema: 1, n: n, alvo_s: Number(argDe(args || [], "--alvo-s")) || 10, tolerancia_s: 1, duracao_s: 7.5, dentro: true,
    origem_alvo: cd ? "diretor" : "falas", folga_s: cd ? 3 : 0, contexto_diretor: cd ? { origem: "diretor" } : null,
    partes: [{ id: "abertura", rotulo: "ABERTURA", alvo_s: 4 }, { id: "fecho", rotulo: "FECHO", alvo_s: 4 }],
    blocos: [
      { ordem: 1, parte: "abertura", parte_rotulo: "ABERTURA", papel: "abertura", trecho_id: t1.id, src: t1.src,
        in_s: t1["in"], out_s: t1.out, dur_s: t1.duracaoAposCortes, runs: [{ in_s: t1["in"], out_s: t1.out }],
        pessoa: t1.pessoa, pessoa_id: t1.pessoaId, sprite: "", texto: t1.textoEfetivo,
        palavras_fora: [{ i: 0, word: t1.palavras[0].word, start: t1.palavras[0].start }], pausas_cortadas: [],
        mostrar_pessoa: true },
      { ordem: 2, parte: "fecho", parteRotulo: "FECHO", papel: "Fecho", trechoId: t2.id, src: t2.src,
        inS: corte, outS: t2.out, runs: [{ inS: corte, outS: t2.out }],
        pessoa: t2.pessoa, pessoaId: t2.pessoaId,
        texto: p2.slice(3).map(function (w) { return w.word; }).join(" ") }
    ],
    mudou: n > 1 ? ["ficou 2 s mais curto"] : [], fecho: "", sugestoes: [{ rotulo: "Versão de 40 s", pedido: "versão de 40 s" }],
    dados_juiz: [], emendas: [], custo_usd: 0.01, custos: [], modelos_usados: {}, texto_md: ""
  };
}

function montar(opts) {
  opts = opts || {};
  var arquivos = { };
  arquivos[BRAIN + "/ia/catalogo_modelos.json"] = SEMENTE_TXT;
  var k;
  for (k in (opts.arquivos || {})) { if (Object.prototype.hasOwnProperty.call(opts.arquivos, k)) { arquivos[k] = opts.arquivos[k]; } }
  var amb = A.ambiente({ manifesto: "manifesto_lote_v2.json", comLote: opts.comLote, arquivos: arquivos, mem: opts.mem });
  // readdirSync em cima do fs em memória (filhos diretos de uma pasta)
  amb.fs.readdirSync = function (dir) {
    var base = String(dir).replace(/\\/g, "/").replace(/\/+$/, "") + "/", vistos = {}, out = [], p, resto;
    for (p in amb.fs._arquivos) {
      if (Object.prototype.hasOwnProperty.call(amb.fs._arquivos, p) && p.indexOf(base) === 0) {
        resto = p.slice(base.length).split("/")[0];
        if (resto && !vistos[resto]) { vistos[resto] = true; out.push(resto); }
      }
    }
    if (!out.length) { var e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
    return out;
  };
  var V = amb.VIBE;
  V.config = { PROJECT: APP, BRAIN: BRAIN };
  V.ponte.CANCELADO = "__vibe_cancelado__";
  V.ponte.ocupado = function () { return false; };
  amb.chamadas = [];
  var motor = motorFalso(amb);
  V.ponte.rodarPython = function (script, args, aoProgresso, o) {
    amb.chamadas.push({ script: script, args: args.slice(), opts: o });
    if (aoProgresso) { aoProgresso(1, 2, "lendo"); }
    return (opts.rodar || motor)(script, args, aoProgresso, o);
  };
  amb.enviados = 0;
  if (opts.enviar !== false) { amb.T.enviar = function () { amb.enviados++; return Promise.resolve({ ok: true }); }; }
  ["falas-ia.js", "falas-narrativa.js"].forEach(function (nome) {
    var arq = path.join(raiz.V4, nome);
    vm.runInContext(fs.readFileSync(arq, "utf8"), amb.contexto, { filename: arq });
  });
  amb.N = V.falasNarrativa;
  amb.N._relogio(opts.relogio || "2026-09-25T10:00:00.000Z");
  amb.eventos = [];
  amb.N.assinar(function (ev) { amb.eventos.push(ev.tipo); });
  // espião da decidirLote real
  amb.lotes = [];
  var real = amb.L.decidirLote;
  amb.L.decidirLote = function (itens, pasta) { amb.lotes.push(simples(itens)); return real(itens, pasta); };
  if (opts.comLote !== false) { amb.publicarLote(); }
  return amb;
}
function abrir(amb, extra) {
  var o = { entradaId: "lote:L1" }, k;
  for (k in (extra || {})) { if (Object.prototype.hasOwnProperty.call(extra, k)) { o[k] = extra[k]; } }
  return amb.N.abrir(PASTA, o);
}
function narrDir(amb) { return amb.N.pasta(); }

// ------------------------------------------------------------------ pinos do fonte
test("fonte: ES5 estrito, sem DOM, sem rodarPython direto, literal do CLI colado no BRAIN", function () {
  var src = fs.readFileSync(FONTE, "utf8");
  ["=>", "const ", "let ", "async ", "await ", "class ", "`", "Object.assign", ".includes(", "startsWith",
    "Array.from", "finally", "innerHTML", "document.", "createElement", "projectStore"].forEach(function (p) {
    assert.equal(src.indexOf(p), -1, "achou " + p);
  });
  assert.equal(src.indexOf("rodarPython("), -1, "o único rodarPython é o de VIBE.falasIA.rodarCli");
  assert.equal(src.split("ia.rodarCli(").length - 1, 1, "uma chamada a rodarCli");
  var i = src.indexOf('"/falas/narrativa_cli.py"');
  assert.ok(i > 0);
  assert.ok(src.slice(Math.max(0, i - 180), i).indexOf("BRAIN") >= 0, "BRAIN a até 180 caracteres do literal");
  assert.equal(src.split("decidirLote(").length - 1, 2, "decidirLote só no aceitar e no desfazer");
});

// ------------------------------------------------------------------ argsDe (puro)
test("argsDe: analisar leva --acervo ou --entrada e só o modelo grosso", function () {
  var amb = montar({ comLote: false }), N = amb.N;
  var mod = { grosso: "g/1", forte: "f/1", juiz: "j/1" };
  var a = N.argsDe("analisar", { id: "abc", acervo: "Festa", modelos: mod }, { pasta: PASTA, plano: "P/plano.json" });
  assert.deepEqual(simples(a), ["analisar", "--pasta", PASTA, "--plano", "P/plano.json", "--acervo", "Festa",
    "--modelo-grosso", "g/1", "--sessao", "abc"]);
  var b = N.argsDe("analisar", { id: "abc", entradaId: "lote:L1", modelos: mod }, { pasta: PASTA, plano: "P/plano.json", seco: true });
  assert.deepEqual(simples(b), ["analisar", "--pasta", PASTA, "--plano", "P/plano.json", "--entrada", "lote:L1",
    "--modelo-grosso", "g/1", "--sessao", "abc", "--seco"]);
});
test("argsDe: perguntar com --rodada, --alvo-s e --contexto-diretor (@arquivo vence o JSON)", function () {
  var amb = montar({ comLote: false }), N = amb.N;
  var cd = { musica_s: 89, folga_s: 7, batidas_s: [1, 2], blocos: [{ nome: "abre", peso_pct: 50 }], origem: "diretor" };
  var a = N.argsDe("perguntar", { id: "n1", modelos: { grosso: "g/1", forte: "f/1", juiz: "off" } },
    { pasta: PASTA, plano: "P/plano.json", rodada: 2, alvoS: 82, contextoDiretor: cd });
  assert.deepEqual(simples(a), ["perguntar", "--pasta", PASTA, "--plano", "P/plano.json", "--rodada", "2",
    "--modelo-grosso", "g/1", "--sessao", "n1", "--alvo-s", "82", "--contexto-diretor", JSON.stringify(cd)]);
  var b = N.argsDe("perguntar", { id: "n1", contextoDiretor: cd, alvoExterno_s: 82 },
    { pasta: PASTA, plano: "P/plano.json", rodada: 1, contextoDiretorArquivo: "P/contexto-diretor.json" });
  assert.equal(argDe(b, "--alvo-s"), "82", "alvo de fora guardado no plano");
  assert.equal(argDe(b, "--contexto-diretor"), "@P/contexto-diretor.json");
});
test("argsDe: montar leva --versao, --pedido, os 3 modelos, --seed e o alvo com respiros", function () {
  var amb = montar({ comLote: false }), N = amb.N;
  var a = N.argsDe("montar", { id: "n1", modelos: { grosso: "g/1", forte: "f/1", juiz: "off" } },
    { pasta: PASTA, plano: "P/plano.json", versao: 3, pedido: "  mais curto  ", seed: 7, alvoS: 75.44 });
  assert.deepEqual(simples(a), ["montar", "--pasta", PASTA, "--plano", "P/plano.json", "--versao", "3",
    "--pedido", "mais curto", "--modelo-grosso", "g/1", "--modelo-forte", "f/1", "--juiz", "off",
    "--seed", "7", "--sessao", "n1", "--alvo-s", "75.4"]);
  assert.deepEqual(simples(N.argsDe("estimar", { id: "n1" }, { pasta: PASTA, plano: "P/plano.json" })),
    ["estimar", "--pasta", PASTA, "--plano", "P/plano.json"]);
  assert.deepEqual(simples(N.argsDe("listar", { id: "n1" }, { pasta: PASTA, plano: "P/plano.json" })), ["listar", "--pasta", PASTA]);
});

// ------------------------------------------------------------------ ★ / ✕
test("marcar/estadoDe: ★ e ✕ se excluem, null tira, estado inválido recusa, plano.json guarda", function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  abrir(amb);
  assert.equal(N.estadoDe(ts[0].id), null);
  assert.equal(N.marcar(ts[0].id, "obrigatoria").estado, "obrigatoria");
  assert.equal(N.estadoDe(ts[0].id), "obrigatoria");
  assert.equal(N.marcar(ts[0].id, "fora").antes, "obrigatoria");
  assert.equal(N.estadoDe(ts[0].id), "fora", "✕ substitui ★");
  assert.equal(N.marcar(ts[0].id, "talvez").ok, false);
  N.marcar(ts[1].id, "obrigatoria");
  var disco = amb.fs._json(N.caminhoPlano());
  assert.deepEqual(disco.estados, (function () { var o = {}; o[ts[0].id] = "fora"; o[ts[1].id] = "obrigatoria"; return o; })());
  assert.equal(disco.schema, 1);
  assert.ok(/^[0-9a-f]{8}$/.test(disco.id));
  assert.equal(disco.entradaId, "lote:L1");
  N.marcar(ts[0].id, null);
  assert.equal(N.estadoDe(ts[0].id), null);
  assert.ok(amb.eventos.indexOf("marcar") >= 0);
  // reabrir (outro realm lendo o mesmo disco) devolve a mesma narrativa
  N.fechar();
  var p = abrir(amb);
  assert.equal(p.estados[ts[1].id], "obrigatoria");
  assert.equal(N.estadoDe(ts[1].id), "obrigatoria");
  assert.equal(amb.lotes.length, 0, "marcar nunca toca o livro");
});
test("abrir: sem narrativa não cria pasta; nova:true abre outra; listar do mais novo ao mais velho", function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  assert.equal(amb.fs.existsSync(N.caminhoPlano()), false, "a pasta só nasce na primeira gravação");
  N.definir({ alvo_s: "0:20" });
  var p1 = N.atual();
  assert.equal(p1.alvo_s, 20);
  assert.equal(p1.tolerancia_s, 1);
  N._relogio("2026-09-25T11:00:00.000Z");
  abrir(amb, { nova: true });
  N.definir({ alvo_s: "1 min 30" });
  assert.equal(N.atual().alvo_s, 90);
  assert.equal(N.atual().tolerancia_s, 2.7, "±3 % acima de 60 s");
  var l = N.listar();
  assert.equal(l.length, 2);
  assert.notEqual(l[0].id, p1.id);
  assert.equal(abrir(amb).id, l[0].id, "reabre a mais recente do mesmo escopo");
  assert.equal(abrir(amb, { id: p1.id }).id, p1.id);
});

// ------------------------------------------------------------------ respostas
test("responder grava plano.respostas, histórico e o alvo escolhido na pergunta de duração", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  var r = await N.rodar("perguntar");
  assert.equal(r.ok, true);
  assert.equal(r.dado.rodada, 1);
  var p = N.responder(1, [{ id: "duracao", escolhas: ["15 s"] }, { id: "abertura", escolhas: [], decidaPorMim: true }]);
  assert.deepEqual(p.respostas, [{ rodada: 1, respostas: [{ id: "duracao", escolhas: ["15 s"] },
    { id: "abertura", escolhas: [], decidaPorMim: true }] }]);
  assert.equal(p.alvo_s, 15);
  var ult = p.historico[p.historico.length - 1];
  assert.equal(ult.papel, "eu"); assert.equal(ult.tipo, "resposta"); assert.equal(ult.ref, "perguntas-r1.json");
  assert.equal(ult.texto, "15 s · decida por mim");
  // responder de novo a mesma rodada substitui
  p = N.responder(1, [{ id: "duracao", escolhas: [0] }]);
  assert.equal(p.respostas.length, 1);
  assert.equal(p.alvo_s, 20, "índice da opção também vale");
  assert.deepEqual(amb.fs._json(N.caminhoPlano()).respostas, p.respostas);
  assert.deepEqual(simples(N.proximoPasso()), { sub: "perguntar", rodada: 2 });
});

// ------------------------------------------------------------------ leitura bi-grafia
test("normalizarProposta: snake_case e camelCase viram as duas grafias, runs e mostrar_pessoa", function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  var p = N.normalizarProposta(propostaMinima(ts, 1, []));
  assert.equal(p.blocos[0].trecho_id, ts[2].id); assert.equal(p.blocos[0].trechoId, ts[2].id);
  assert.equal(p.blocos[1].trecho_id, ts[4].id); assert.equal(p.blocos[1].trechoId, ts[4].id);
  assert.equal(p.blocos[1].runs.length, 1);
  assert.equal(p.blocos[1].runs[0].out_s, ts[4].out);
  assert.equal(p.blocos[1].in_s, p.blocos[1].runs[0].in_s);
  assert.equal(p.blocos[1].papel, "fecho");
  assert.equal(p.blocos[1].parte_rotulo, "FECHO");
  assert.equal(p.blocos[1].pessoa_id, ts[4].pessoaId);
  assert.equal(p.blocos[1].palavras_fora, null, "sem palavrasFora → derivar no aceite");
  assert.equal(p.blocos[1].mostrar_pessoa, true, "outra pessoa: primeira aparição");
  assert.ok(Math.abs(p.blocos[1].dur_s - (ts[4].out - p.blocos[1].in_s)) < 1e-6);
  assert.equal(p.origem_alvo, "falas");
  var fixture = path.join(FIX_NARR, "proposta-1.json");
  if (fs.existsSync(fixture)) {
    var real = N.normalizarProposta(JSON.parse(fs.readFileSync(fixture, "utf8")));
    assert.ok(real.blocos.length > 0);
    real.blocos.forEach(function (b) {
      assert.ok(b.trechoId && b.trecho_id === b.trechoId);
      assert.ok(b.runs.length > 0);
    });
  }
});

// ------------------------------------------------------------------ rodar
test("rodar: analisar → perguntar → montar pelo rodarCli, com saídas lidas e histórico da conversa", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  var progresso = [];
  var r = await N.rodar("analisar", { aoProgresso: function (k, n, e) { progresso.push([k, n, e]); } });
  assert.equal(r.ok, true);
  assert.equal(r.estado, "pronto");
  assert.equal(amb.chamadas.length, 1);
  assert.equal(amb.chamadas[0].script, BRAIN + "/falas/narrativa_cli.py");
  assert.equal(amb.chamadas[0].args[0], "analisar");
  assert.equal(argDe(amb.chamadas[0].args, "--entrada"), "lote:L1");
  assert.equal(argDe(amb.chamadas[0].args, "--plano"), N.caminhoPlano());
  assert.equal(argDe(amb.chamadas[0].args, "--modelo-grosso"), "openai/gpt-6-luna", "modelo da preferência (recomendado)");
  assert.equal(argDe(amb.chamadas[0].args, "--modelo-forte"), undefined);
  assert.deepEqual(progresso, [[1, 2, "lendo"]]);
  assert.ok(r.dado && r.dado.digesto);
  await N.rodar("perguntar");
  N.responder(1, [{ id: "duracao", escolhas: ["20 s"] }]);
  var m = await N.rodar("montar");
  assert.equal(m.ok, true);
  assert.equal(argDe(amb.chamadas[2].args, "--versao"), "1");
  assert.equal(argDe(amb.chamadas[2].args, "--modelo-forte"), "anthropic/claude-opus-5.5");
  assert.equal(argDe(amb.chamadas[2].args, "--juiz"), "typesafe/jev-1.13");
  assert.equal(m.dado.blocos[1].trecho_id, amb.trechos()[4].id, "proposta já normalizada");
  var p = N.atual();
  assert.equal(p.propostaAtual, 1);
  assert.deepEqual(p.historico.map(function (h) { return h.papel + ":" + h.tipo + ":" + h.rodada; }),
    ["ia:leu:0", "ia:perguntas:1", "eu:resposta:1", "ia:proposta:1"]);
  assert.equal(p.trabalho.estado, "pronto");
  assert.equal(p.trabalho.sub, "montar");
  assert.deepEqual(p.modelos, { grosso: "openai/gpt-6-luna", forte: "anthropic/claude-opus-5.5", juiz: "typesafe/jev-1.13" });
  // pedido em texto → montar versão 2 com --pedido
  var v2 = await N.texto("mais curto", { rodar: true });
  assert.equal(v2.ok, true);
  assert.equal(argDe(amb.chamadas[3].args, "--pedido"), "mais curto");
  assert.equal(argDe(amb.chamadas[3].args, "--versao"), "2");
  assert.equal(N.propostas().length, 2);
  assert.equal(N.proposta().n, 2);
  assert.deepEqual(N.proposta().mudou, ["ficou 2 s mais curto"]);
  assert.ok(amb.eventos.indexOf("rodando") >= 0 && amb.eventos.indexOf("progresso") >= 0 && amb.eventos.indexOf("pronto") >= 0);
  assert.equal(amb.lotes.length, 0, "rodar nunca toca o livro");
});
test("rodar: um trabalho por vez — o segundo volta «ocupado» sem abrir processo", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  amb.pendurar = true;
  var p1 = N.rodar("analisar");
  var r2 = await N.rodar("analisar");
  assert.equal(r2.ok, false);
  assert.equal(r2.estado, "ocupado");
  assert.equal(amb.chamadas.length, 1);
  assert.equal(N.rodando(), true);
  assert.equal(N.trabalho().estado, "rodando");
  amb.soltar({ resumo: { ok: false, estado: "sem-chave", motivo: "sem chave" }, avisos: [] });
  var r1 = await p1;
  assert.equal(r1.estado, "sem_chave");
  assert.ok(r1.mensagem.indexOf("chave") >= 0);
  assert.equal(N.trabalho().estado, "sem_chave");
  assert.equal(N.rodando(), false);
});
test("rodar: motor diz pronto mas não gravou o arquivo → falhou com mensagem leiga", async function () {
  var amb = montar({ rodar: function () {
    return Promise.resolve({ resumo: { ok: true, estado: "pronto", saida: "" }, avisos: [] });
  } }), N = amb.N;
  abrir(amb);
  var r = await N.rodar("analisar");
  assert.equal(r.ok, false);
  assert.equal(r.estado, "falhou");
  assert.equal(r.mensagem, N.MENSAGENS.sem_arquivo);
});

// ------------------------------------------------------------------ pré-voos
test("pré-voos: sem trechos, todas ✕, alvo < 5 s e alvo > 90 % do útil recusam sem chamar o Python", async function () {
  var vazio = montar({ comLote: false });
  vazio.N.abrir(PASTA, { entradaId: "lote:L1" });
  var r = await vazio.N.rodar("analisar");
  assert.equal(r.estado, "sem_trechos"); assert.equal(r.preVoo, true);
  assert.equal(vazio.chamadas.length, 0);
  var amb = montar(), N = amb.N, ts = amb.trechos();
  abrir(amb);
  N.definir({ alvo_s: 3 });
  assert.equal((await N.rodar("montar")).estado, "alvo_curto");
  N.definir({ alvo_s: 60 });
  var longo = await N.rodar("montar");
  assert.equal(longo.estado, "alvo_longo");
  assert.ok(/90 %/.test(longo.mensagem));
  assert.ok(longo.util_s > 27 && longo.util_s < 28.5, "útil = soma de duracaoAposCortes");
  N.definir({ alvo_s: 20 });
  assert.equal(N.preVoo("montar").ok, true);
  ts.forEach(function (t) { N.marcar(t.id, "fora"); });
  var fora = await N.rodar("analisar");
  assert.equal(fora.estado, "sem_trechos");
  assert.equal(fora.mensagem, N.MENSAGENS.todas_fora);
  assert.equal(amb.chamadas.length, 0);
  assert.ok(amb.eventos.indexOf("recusado") >= 0);
});

// ------------------------------------------------------------------ aceitar / desfazer
async function comProposta(amb) {
  abrir(amb);
  await amb.N.rodar("analisar");
  return amb.N.rodar("montar", { versao: 1 });
}
test("aceitar: UMA decidirLote com escolhido+ordem+riscos e aprovada.json com aprovadaEm e origem_alvo", async function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  await comProposta(amb);
  var r = await N.aceitar();
  assert.equal(r.ok, true);
  assert.equal(r.itens, 2);
  assert.equal(amb.lotes.length, 1, "uma decidirLote só");
  var lote = amb.lotes[0];
  assert.deepEqual(lote.map(function (i) { return i.id; }), [ts[2].id, ts[4].id]);
  assert.equal(lote[0].patch.escolhido, true); assert.equal(lote[0].patch.ordem, 0);
  assert.equal(lote[1].patch.ordem, 1);
  assert.deepEqual(lote[0].patch.palavrasFora, [{ i: 0, word: ts[2].palavras[0].word, start: ts[2].palavras[0].start }]);
  assert.deepEqual(lote[1].patch.palavrasFora.map(function (m) { return m.i; }), [0, 1, 2], "sub-intervalo = riscos das palavras fora");
  assert.equal(lote[0].ref.texto, ts[2].texto);
  var depois = amb.trechos();
  assert.equal(depois[2].escolhido, true); assert.equal(depois[2].ordem, 0);
  assert.equal(depois[4].escolhido, true); assert.equal(depois[4].ordem, 1);
  assert.ok(depois[4].duracaoAposCortes < ts[4].duracaoAposCortes);
  var aprov = amb.fs._json(N.pasta() + "/aprovada.json");
  assert.equal(aprov.aprovadaEm, "2026-09-25T10:00:00.000Z");
  assert.equal(aprov.origem_alvo, "falas");
  assert.equal(aprov.narrativa, N.atual().id);
  assert.equal(aprov.blocos.length, 2);
  assert.equal(aprov.blocos[1].trechoId, ts[4].id, "a proposta inteira, como veio do motor");
  assert.equal(N.atual().aprovadaEm, aprov.aprovadaEm);
  assert.equal(N.atual().propostaAtual, 1);
  assert.equal(N.podeDesfazer(), true);
  assert.equal(amb.enviados, 0);
});
test("aceitar substitui os escolhidos antigos; desfazerAceite restaura o livro e apaga aprovada.json", async function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  amb.L.decidirLote([{ id: ts[0].id, patch: { escolhido: true, ordem: 0, palavrasFora: [{ i: 1, word: ts[0].palavras[1].word, start: ts[0].palavras[1].start }] } }]);
  amb.lotes.length = 0;
  var antes = simples(amb.trechos());
  await comProposta(amb);
  await N.aceitar(null, { modo: "substituir" });
  assert.equal(amb.lotes.length, 1);
  assert.equal(amb.trechos()[0].escolhido, false, "fora da proposta = sai dos escolhidos");
  var d = N.desfazerAceite();
  assert.equal(d.ok, true);
  assert.equal(amb.lotes.length, 2);
  var agora = amb.trechos();
  [0, 2, 4].forEach(function (i) {
    assert.equal(agora[i].escolhido, antes[i].escolhido, "escolhido " + i);
    assert.equal(agora[i].ordem, antes[i].ordem, "ordem " + i);
    assert.equal(agora[i].textoEfetivo, antes[i].textoEfetivo, "riscos " + i);
  });
  assert.equal(amb.fs.existsSync(N.pasta() + "/aprovada.json"), false);
  assert.equal(amb.fs.existsSync(N.pasta() + "/aprovada.json.bak"), false);
  assert.equal(N.atual().aprovadaEm, undefined);
  assert.equal(N.podeDesfazer(), false);
  assert.equal(N.desfazerAceite().estado, "sem_desfazer");
});
test("aceitar somar: a proposta entra depois dos escolhidos que já existiam", async function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  amb.L.decidirLote([{ id: ts[0].id, patch: { escolhido: true, ordem: 0 } }]);
  await comProposta(amb);
  await N.aceitar(null, { modo: "somar" });
  var t = amb.trechos();
  assert.equal(t[0].escolhido, true); assert.equal(t[0].ordem, 0);
  assert.equal(t[2].ordem, 1); assert.equal(t[4].ordem, 2);
});
test("aceitar recusa id que não existe no livro (sem decidirLote e sem aprovada.json)", async function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  await comProposta(amb);
  var prop = propostaMinima(ts, 9, []);
  prop.blocos[1].trechoId = "inventado.00000000.0";
  var r = await N.aceitar(prop);
  assert.equal(r.ok, false);
  assert.equal(r.estado, "trecho_sumiu");
  assert.deepEqual(simples(r.faltando), ["inventado.00000000.0"]);
  assert.equal(amb.lotes.length, 0);
  assert.equal(amb.fs.existsSync(N.pasta() + "/aprovada.json"), false);
});
test("aceitar com enviar:true chama VIBE.takesFalas.enviar depois de gravar", async function () {
  var amb = montar(), N = amb.N;
  await comProposta(amb);
  var r = await N.aceitar(null, { enviar: true });
  assert.equal(r.enviado, true);
  assert.equal(amb.enviados, 1);
  assert.equal(amb.lotes.length, 1);
  assert.ok(amb.eventos.indexOf("enviado") >= 0);
});

// ------------------------------------------------------------------ contrato com o Diretor
test("Diretor: contexto vira @contexto-diretor.json, origemAlvo «diretor» e respiros = alvo × 0,92 sem acumular", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  var cd = { musica_s: 25, folga_s: 3, batidas_s: [0.5, 1.0], blocos: [{ nome: "Abre", peso_pct: 40 }, { nome: "Fecha", peso_pct: 60 }], origem: "diretor" };
  var r = await N.rodar("montar", { contextoDiretor: cd });
  assert.equal(r.ok, true);
  var args = amb.chamadas[1].args;
  assert.equal(argDe(args, "--contexto-diretor"), "@" + N.pasta() + "/contexto-diretor.json");
  assert.deepEqual(amb.fs._json(N.pasta() + "/contexto-diretor.json"), cd);
  assert.equal(argDe(args, "--alvo-s"), undefined, "sem --alvo-s o motor usa música − folga");
  assert.equal(N.origemAlvo(), "diretor");
  assert.deepEqual(simples(N.contextoDiretor()), cd);
  assert.deepEqual(simples(N.alvoDoDiretor()), { alvo_s: 22, musica_s: 25, folga_s: 3 });
  var r2 = await N.regerarComRespiros();
  assert.equal(r2.ok, true);
  var a2 = amb.chamadas[2].args;
  assert.equal(a2[0], "montar");
  assert.equal(argDe(a2, "--alvo-s"), "20.2", "22 × 0,92");
  assert.equal(argDe(a2, "--contexto-diretor"), "@" + N.pasta() + "/contexto-diretor.json");
  assert.equal(argDe(a2, "--versao"), "2");
  await N.regerarComRespiros();
  assert.equal(argDe(amb.chamadas[3].args, "--alvo-s"), "20.2", "respiros não acumula");
  assert.equal(N.atual().trabalho.respiros, undefined);
  // aprovada.json leva origem_alvo = diretor
  await N.aceitar();
  assert.equal(amb.fs._json(N.pasta() + "/aprovada.json").origem_alvo, "diretor");
});
test("Diretor: --alvo-s de fora fica no plano e vence nas rodadas seguintes; respiros parte dele", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  await N.rodar("montar", { alvoS: 18, contextoDiretor: { musica_s: 25, folga_s: 3, blocos: [], origem: "diretor" } });
  assert.equal(argDe(amb.chamadas[1].args, "--alvo-s"), "18");
  await N.rodar("montar");
  assert.equal(argDe(amb.chamadas[2].args, "--alvo-s"), "18");
  assert.equal(N.alvoDoDiretor().alvo_s, 18);
  await N.regerarComRespiros();
  assert.equal(argDe(amb.chamadas[3].args, "--alvo-s"), "16.6");
});

// ------------------------------------------------------------------ reload
function realmNovo(amb) {
  var copia = {}, k;
  for (k in amb.fs._arquivos) { if (Object.prototype.hasOwnProperty.call(amb.fs._arquivos, k)) { copia[k] = amb.fs._arquivos[k]; } }
  var novo = montar({ arquivos: copia }), stat = novo.fs.statSync, escritos = {};
  // o disco de verdade guarda o mtime: arquivo que o realm novo não regravou
  // mantém o mtime do realm antigo
  var escrever = novo.fs.writeFileSync, renomear = novo.fs.renameSync;
  novo.fs.writeFileSync = function (p, c) { escritos[String(p)] = true; return escrever(p, c); };
  novo.fs.renameSync = function (a, b) { escritos[String(b)] = true; return renomear(a, b); };
  novo.fs.statSync = function (p) {
    if (!escritos[String(p)] && amb.fs.existsSync(p) && novo.fs.existsSync(p)) { return amb.fs.statSync(p); }
    return stat(p);
  };
  return novo;
}
test("reload: trabalho «rodando» cuja saída chegou é adotado ao abrir", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  amb.pendurar = true;
  N.rodar("montar");                                  // o painel «recarrega» no meio
  assert.equal(amb.fs._json(N.caminhoPlano()).trabalho.estado, "rodando");
  var dir = N.pasta();
  amb.fs.writeFileSync(dir + "/proposta-1.json", JSON.stringify(propostaMinima(amb.trechos(), 1, [])));
  var novo = realmNovo(amb);
  var p = novo.N.abrir(PASTA, { entradaId: "lote:L1" });
  assert.equal(p.trabalho.estado, "pronto");
  assert.equal(p.trabalho.adotado, true);
  assert.equal(p.propostaAtual, 1);
  assert.equal(p.historico[p.historico.length - 1].tipo, "proposta");
  assert.ok(novo.eventos.indexOf("adotado") >= 0);
  assert.equal(novo.chamadas.length, 0);
  assert.equal(novo.N.proposta().blocos.length, 2);
});
test("reload: trabalho «rodando» sem saída vira «interrompido» com mensagem leiga", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  amb.pendurar = true;
  N.rodar("perguntar");
  var novo = realmNovo(amb);
  var p = novo.N.abrir(PASTA, { entradaId: "lote:L1" });
  assert.equal(p.trabalho.estado, "interrompido");
  assert.equal(p.trabalho.motivo, novo.N.MENSAGENS.interrompido);
  assert.equal(p.trabalho.rodada, 1);
  assert.ok(novo.eventos.indexOf("interrompido") >= 0);
  // rodar de novo funciona
  var r = await novo.N.rodar("perguntar");
  assert.equal(r.ok, true);
  assert.equal(argDe(novo.chamadas[0].args, "--rodada"), "1");
});
test("reload: analise.json antiga não é confundida com a nova (mtime de antes do trabalho)", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  amb.pendurar = true;
  N.rodar("analisar");
  var novo = realmNovo(amb);
  assert.equal(novo.N.abrir(PASTA, { entradaId: "lote:L1" }).trabalho.estado, "interrompido");
});

// ------------------------------------------------------------------ texto, custo, fila
test("textoRoteiro: rótulo da parte em maiúsculas + uma fala por linha (espelho de roteiro_md.texto_puro)", function () {
  var amb = montar(), N = amb.N, ts = amb.trechos();
  var prop = propostaMinima(ts, 1, []);
  prop.blocos.push({ ordem: 3, parte: "extra", parte_rotulo: "Depois", trecho_id: ts[0].id, in_s: ts[0]["in"], out_s: ts[0].out, texto: "  " + ts[0].textoEfetivo + " " });
  assert.equal(N.textoRoteiro(prop), ["ABERTURA", ts[2].textoEfetivo, "", "FECHO", prop.blocos[1].texto, "", "DEPOIS", ts[0].textoEfetivo].join("\n"));
  assert.equal(N.textoRoteiro(null), "");
});
test("custoReal: soma custos.jsonl só das linhas desta narrativa", function () {
  var amb = montar(), N = amb.N;
  var id = abrir(amb).id;
  var linhas = [
    { ferramenta: "falas_narrativa", modelo: "g", unidade: "usd", valor: 0.012, detalhe: { narrativa: id, etapa: "analisar" } },
    { ferramenta: "falas_narrativa", modelo: "f", unidade: "usd", valor: 0.03, detalhe: { narrativa: id, etapa: "partes" } },
    { ferramenta: "narrativa_juiz", modelo: "typesafe/jev-1.13", unidade: "usd", valor: 0.001, detalhe: { narrativa: id, etapa: "juiz" } },
    { ferramenta: "falas_narrativa", modelo: "g", unidade: "usd", valor: 9, detalhe: { narrativa: "outra", etapa: "analisar" } },
    { ferramenta: "transcricao_fala", modelo: "x", unidade: "chars", valor: 500, detalhe: { narrativa: id } }
  ].map(function (l) { return JSON.stringify(l); }).join("\n") + "\nlinha quebrada\n";
  amb.fs.writeFileSync(APP + "/custos.jsonl", linhas);
  var c = N.custoReal();
  assert.equal(c.chamadas, 3);
  assert.ok(Math.abs(c.usd - 0.043) < 1e-9);
  assert.ok(Math.abs(c.porFerramenta.narrativa_juiz - 0.001) < 1e-9);
  assert.ok(Math.abs(c.porEtapa.partes - 0.03) < 1e-9);
  assert.equal(c.texto, amb.VIBE.falasIA.formatarPreco(c.usd));
});
test("fila: tipo «narrativa» via VIBE.livreNaFila; fila que recusa o tipo cai no inline", async function () {
  var amb = montar(), N = amb.N, pedidos = [];
  amb.VIBE.fila = {};
  amb.VIBE.livreNaFila = function (dados, executar) {
    pedidos.push({ id: dados.id, tipo: dados.tipo, rotulo: dados.rotulo });
    return Promise.resolve().then(function () { return executar({ prog: dados.prog }); });
  };
  abrir(amb);
  var r = await N.rodar("analisar");
  assert.equal(r.ok, true);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].tipo, "narrativa");
  assert.ok(pedidos[0].id.indexOf("narrativa-" + N.atual().id + "-analisar") === 0);
  amb.VIBE.livreNaFila = function () { throw new Error("Esse tipo de trabalho não pertence à fila."); };
  var r2 = await N.rodar("perguntar");
  assert.equal(r2.ok, true, "sem a fila, roda inline");
  assert.equal(amb.chamadas.length, 2);
});
test("estimativa: VIBE.falasIA.estimar sobre o digesto da análise, com a faixa formatada", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  var e0 = N.estimativa();
  assert.ok(e0 && e0.caracteres > 0, "antes da análise: texto do livro");
  await N.rodar("analisar");
  var e = N.estimativa();
  assert.equal(e.caracteres, N.analise().digesto.length);
  assert.ok(e.max_usd >= e.min_usd);
  assert.equal(e.texto, amb.VIBE.falasIA.formatarFaixa(e.min_usd, e.max_usd));
});
test("duracaoDe/tolerancia: formatos leigos de duração", function () {
  var N = montar({ comLote: false }).N;
  assert.equal(N.duracaoDe("0:40"), 40);
  assert.equal(N.duracaoDe("1 min"), 60);
  assert.equal(N.duracaoDe("1min30"), 90);
  assert.equal(N.duracaoDe("1,5 min"), 90);
  assert.equal(N.duracaoDe("45 s"), 45);
  assert.equal(N.duracaoDe("abc"), null);
  assert.equal(N.tolerancia(40), 1);
  assert.equal(N.tolerancia(120), 3.6);
});

// ------------------------------------------------------------------ fixture real do motor (M3, CLI em --seco)
function comFixtureDoMotor(extraArquivos) {
  var dir = PASTA + "/falas/narrativas/narrativa-exemplo", arquivos = {}, k;
  ["plano.json", "analise.json", "perguntas-r1.json", "proposta-1.json", "proposta-2.json"].forEach(function (nome) {
    arquivos[dir + "/" + nome] = fs.readFileSync(path.join(FIX_NARR, nome), "utf8");
  });
  for (k in (extraArquivos || {})) { if (Object.prototype.hasOwnProperty.call(extraArquivos, k)) { arquivos[dir + "/" + k] = extraArquivos[k]; } }
  var amb = montar({ arquivos: arquivos });
  amb.dirFixture = dir;
  return amb;
}
var TEM_FIXTURE_MOTOR = fs.existsSync(path.join(FIX_NARR, "proposta-2.json")) && fs.existsSync(path.join(FIX_NARR, "plano.json"));
test("fixture do motor: plano/analise/perguntas/propostas reais lidos; aceitar a proposta 2 no livro", { skip: !TEM_FIXTURE_MOTOR }, async function () {
  var amb = comFixtureDoMotor(), N = amb.N;
  var p = N.abrir(PASTA, { id: "narrativa-exemplo" });
  assert.equal(p.id, "narrativa-exemplo");
  assert.equal(p.propostaAtual, 2);
  assert.equal(N.ultimaVersao(), 2, "versão pelo nome do arquivo, não pela volta da conversa");
  assert.equal(N.ultimaRodada(), 1);
  assert.equal(N.propostas().length, 2);
  assert.ok(N.analise().temas.length >= 0 && typeof N.analise().digesto === "string");
  assert.equal(N.perguntas(1).questions[0].id, "duracao");
  var atual = N.propostaAtual();
  assert.equal(atual.n, 2);
  assert.ok(atual.mudou.length > 0, "a v2 traz «mudou»");
  var ids = amb.trechos().map(function (t) { return t.id; });
  atual.blocos.forEach(function (b) { assert.ok(ids.indexOf(b.trechoId) >= 0, "id do livro: " + b.trechoId); });
  assert.equal(N.estadoDe("9a88700c.beae625d.0"), "fora");
  assert.deepEqual(simples(N.proximoPasso()), { sub: "montar", versao: 3 });
  var r = await N.aceitar();
  assert.equal(r.ok, true);
  assert.equal(r.itens, atual.blocos.length);
  assert.equal(amb.lotes.length, 1);
  var porId = {};
  amb.trechos().forEach(function (t) { porId[t.id] = t; });
  atual.blocos.forEach(function (b, i) {
    var t = porId[b.trechoId];
    assert.equal(t.escolhido, true); assert.equal(t.ordem, i);
    if (b.palavras_fora.length) {
      // com riscos, o livro reproduz o bloco do motor: mesmos runs (± 10 ms)
      assert.equal(t.runs.length, b.runs.length, b.trechoId);
      t.runs.forEach(function (run, j) {
        assert.ok(Math.abs(run["in"] - b.runs[j].in_s) < 0.011 && Math.abs(run.out - b.runs[j].out_s) < 0.011, b.trechoId);
      });
    } else {
      // sem risco, a projeção do livro vale o take INTEIRO (in→out com as folgas da
      // transcrição) e cobre o run do motor (que é pela 1ª/última palavra)
      assert.equal(t.runs.length, 1, b.trechoId);
      assert.ok(t.runs[0]["in"] <= b.runs[0].in_s + 1e-6 && t.runs[0].out >= b.runs[b.runs.length - 1].out_s - 1e-6, b.trechoId);
    }
  });
  var aprov = amb.fs._json(amb.dirFixture + "/aprovada.json");
  assert.equal(aprov.n, 2); assert.equal(aprov.origem_alvo, "falas"); assert.ok(aprov.aprovadaEm);
  assert.equal(N.textoRoteiro().split("\n")[0], atual.partes[0].rotulo.toUpperCase());
});
test("fixture do motor: proposta do Diretor → origem «diretor», cabeçalho e respiros sobre música − folga", { skip: !TEM_FIXTURE_MOTOR }, async function () {
  var plano = JSON.parse(fs.readFileSync(path.join(FIX_NARR, "plano.json"), "utf8"));
  plano.propostaAtual = 3;
  plano.historico.push({ papel: "ia", tipo: "proposta", rodada: 2, ref: "proposta-3.json" });
  var extra = { "proposta-3.json": fs.readFileSync(path.join(FIX_NARR, "proposta-diretor.json"), "utf8") };
  var amb = comFixtureDoMotor(extra), N = amb.N;
  amb.fs._por(amb.dirFixture + "/plano.json", plano);
  N.abrir(PASTA, { id: "narrativa-exemplo" });
  assert.equal(N.origemAlvo(), "diretor");
  assert.deepEqual(simples(N.alvoDoDiretor()), { alvo_s: 12, musica_s: 14, folga_s: 2 });
  var p = N.propostaAtual();
  assert.equal(p.blocos.filter(function (b) { return b.mostrar_pessoa; }).length,
    Object.keys(p.blocos.reduce(function (o, b) { o[b.pessoa_id] = 1; return o; }, {})).length);
  var r = await N.regerarComRespiros({ seco: true });
  assert.equal(r.ok, true);
  var args = amb.chamadas[0].args;
  assert.equal(argDe(args, "--alvo-s"), "11", "12 × 0,92 = 11,04");
  assert.equal(argDe(args, "--versao"), "4");
  assert.equal(argDe(args, "--contexto-diretor"), "@" + amb.dirFixture + "/contexto-diretor.json");
  assert.equal(amb.fs._json(amb.dirFixture + "/contexto-diretor.json").musica_s, 14);
  assert.ok(args.indexOf("--seco") > 0);
});
test("rodar estimar: consulta sem «trabalho» no plano; texto() sem rodar só entra na conversa", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  var r = await N.rodar("estimar");
  assert.equal(r.ok, true);
  assert.equal(r.resumo.custo_estimado_usd.montar, 0.02);
  assert.equal(N.trabalho(), null);
  assert.deepEqual(simples(amb.chamadas[0].args), ["estimar", "--pasta", PASTA, "--plano", N.caminhoPlano()]);
  var p = N.texto("  quero começar pela primeira fala ");
  assert.equal(p.historico[p.historico.length - 1].tipo, "texto");
  assert.equal(N.ultimoTexto(), "quero começar pela primeira fala");
  assert.equal(amb.chamadas.length, 1, "texto sem {rodar} não chama o motor");
});

// ------------------------------------------------------------------ cancelar (contrato do narrativa_cli.py)
test("cancelar: sem trabalho em curso recusa com mensagem leiga e não grava nada", function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  var r = N.cancelar();
  assert.deepEqual(simples(r), { ok: false, estado: "nada_rodando", mensagem: N.MENSAGENS.nada_rodando });
  assert.equal(amb.fs.existsSync(N.pasta() + "/cancelar"), false);
});
test("cancelar: com rodando grava o arquivo vazio, marca o trabalho e notifica; envelope «cancelado» limpa o arquivo", async function () {
  var amb = montar(), N = amb.N, cancelando = [];
  abrir(amb);
  await N.rodar("analisar");
  N.assinar(function (ev) { if (ev.tipo === "cancelando") { cancelando.push({ sub: ev.sub, n: ev.n }); } });
  amb.pendurar = true;
  var p = N.rodar("montar");
  var r = N.cancelar();
  assert.deepEqual(simples(r), { ok: true, estado: "cancelando" });
  assert.equal(amb.fs.readFileSync(N.pasta() + "/cancelar"), "", "arquivo VAZIO na pasta da narrativa");
  assert.equal(amb.fs._json(N.caminhoPlano()).trabalho.cancelando, true);
  assert.deepEqual(cancelando, [{ sub: "montar", n: 1 }]);
  // o processo morreu antes de apagar o arquivo: o painel apaga
  await new Promise(function (r) { setTimeout(r, 0); });   // o spawn sai num tick depois
  amb.soltar({ resumo: { ok: false, estado: "cancelado", motivo: "você cancelou; nada foi gravado desta vez" }, avisos: [] });
  var env = await p;
  assert.equal(env.ok, false);
  assert.equal(env.estado, "cancelado");
  assert.equal(amb.fs.existsSync(N.pasta() + "/cancelar"), false);
  var t = N.trabalho();
  assert.equal(t.estado, "cancelado");
  assert.equal(t.motivo, env.mensagem);
  assert.equal(t.cancelando, undefined);
  assert.equal(N.atual().propostaAtual, null, "nada foi gravado");
  assert.ok(amb.eventos.indexOf("falhou") >= 0);
  assert.equal(N.cancelar().estado, "nada_rodando");
});
test("cancelar: arquivo «cancelar» que sobrou não para o trabalho seguinte", async function () {
  var amb = montar(), N = amb.N;
  abrir(amb);
  await N.rodar("analisar");
  amb.fs.writeFileSync(N.pasta() + "/cancelar", "");
  amb.pendurar = true;
  N.rodar("perguntar");
  assert.equal(amb.fs.existsSync(N.pasta() + "/cancelar"), false);
});
