"use strict";
/* VIBE.falasIA (Fala 2.0 · F2/F4 do painel): catálogo em cascata,
   preferência por papel, perfil, estimativa pura, seletor, Ajustes e rodarCli.
   Nada aqui chama rede nem Python: ponte, ui e fs são falsos. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var dom = require("./_dom-fake.js");

var APP = "C:/app";
var BRAIN = APP + "/brain";
var PASTA = "C:/proj/_decupar/p1";
var CAT_PROJ = APP + "/ia/catalogo_modelos.json";
var CAT_BRAIN = BRAIN + "/ia/catalogo_modelos.json";
var FONTE = path.join(raiz.V4, "falas-ia.js");
var SEMENTE_TXT = fs.readFileSync(path.join(raiz.RAIZ, "brain", "ia", "catalogo_modelos.json"), "utf8");
var SEMENTE = JSON.parse(SEMENTE_TXT);
var OPENROUTER_TXT = fs.readFileSync(path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas",
  "openrouter_modelos.json"), "utf8");

function ambiente(opts) {
  opts = opts || {};
  var arquivos = {}, k;
  if (opts.semente !== false) { arquivos[CAT_BRAIN] = SEMENTE_TXT; }
  for (k in (opts.arquivos || {})) {
    if (Object.prototype.hasOwnProperty.call(opts.arquivos, k)) { arquivos[k] = opts.arquivos[k]; }
  }
  var fsf = fake.criarFs(arquivos), doc = dom.criarDocumento();
  var mem = opts.mem || {}, toasts = [], modais = [], chamadas = [];
  var VIBE = {
    env: { fs: fsf, join: fake.join, dirname: fake.dirname },
    config: { PROJECT: APP, BRAIN: BRAIN },
    ponte: {
      CANCELADO: "__vibe_cancelado__",
      pastaTrabalho: function () { return PASTA; },
      lerMemoria: function () { return mem; },
      salvarMemoria: function (patch) { mesclar(mem, patch); (VIBE.ponte._salvos = VIBE.ponte._salvos || []).push(patch); return mem; },
      ocupado: function () { return !!opts.ocupado; },
      rodarPython: function (script, args, aoProgresso, o) {
        chamadas.push({ script: script, args: args, opts: o });
        if (opts.rodar) { return opts.rodar(script, args, aoProgresso, o); }
        return Promise.resolve({ resumo: { ok: true, estado: "pronto", saida: PASTA + "/x.json" }, avisos: [] });
      }
    },
    ui: {
      toast: function (m, t) { toasts.push([m, t]); },
      modal: function (o) {
        var h = { opts: o, fechado: false,
          escolher: function (cb) { h.fechado = true; if (cb) { cb(); } return true; },
          fechar: function () { h.fechado = true; return true; } };
        modais.push(h);
        return h;
      }
    }
  };
  if (opts.briefing) { VIBE.briefing = { ler: function () { return opts.briefing; } }; }
  if (opts.semPonte) { delete VIBE.ponte; }
  var amb = raiz.carregarVibe(["falas-ia.js"], { document: doc, VIBE: VIBE });
  amb.fs = fsf; amb.doc = doc; amb.mem = mem; amb.toasts = toasts; amb.modais = modais;
  amb.chamadas = chamadas; amb.IA = amb.VIBE.falasIA;
  return amb;
}
function mesclar(base, novo) {
  var k;
  for (k in novo) {
    if (!Object.prototype.hasOwnProperty.call(novo, k)) { continue; }
    if (novo[k] && typeof novo[k] === "object" && !Array.isArray(novo[k]) &&
        base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) { mesclar(base[k], novo[k]); }
    else { base[k] = novo[k]; }
  }
  return base;
}
function simples(v) { return JSON.parse(JSON.stringify(v)); }
function ids(lista) { return lista.map(function (m) { return m.id; }); }

// ------------------------------------------------------------------ pinos
test("pino: recomendados embutidos no JS == recomendados de brain/ia/catalogo_modelos.json", function () {
  var amb = ambiente({ semente: false });
  var emb = amb.IA.embutido();
  assert.deepEqual(simples(emb.recomendados), SEMENTE.recomendados);
  assert.deepEqual(Object.keys(emb.recomendados).sort(),
    ["forte", "forte_alternativa", "grosso", "juiz", "juiz_reserva"]);
  // cada modelo embutido é cópia campo a campo do item da semente
  var porId = {};
  SEMENTE.modelos.forEach(function (m) { porId[m.id] = m; });
  var citados = {};
  Object.keys(SEMENTE.recomendados).forEach(function (k) { citados[SEMENTE.recomendados[k]] = true; });
  assert.deepEqual(ids(emb.modelos).sort(), Object.keys(citados).sort());
  emb.modelos.forEach(function (m) { assert.deepEqual(simples(m), porId[m.id], m.id); });
  // e o motor (brain/falas/config.py) tem os mesmos três padrões
  var cfg = fs.readFileSync(path.join(raiz.RAIZ, "brain", "falas", "config.py"), "utf8");
  ["grosso", "forte", "juiz"].forEach(function (p) {
    assert.ok(cfg.indexOf('"' + p + '": "' + SEMENTE.recomendados[p] + '"') >= 0, p);
  });
});

test("ES5 estrito e um único rodarPython( no módulo", function () {
  var src = fs.readFileSync(FONTE, "utf8");
  ["=>", "const ", "let ", "async ", "await ", "class ", "`", "Object.assign", ".includes(",
    "startsWith", "Array.from", "finally", "innerHTML"].forEach(function (p) {
    assert.equal(src.indexOf(p), -1, "achou " + p);
  });
  assert.equal(src.split("rodarPython(").length - 1, 1);
});

test("ajustes.js: rótulos de custo novos e ponto da seção «IA da fala»", function () {
  var src = fs.readFileSync(path.join(raiz.V4, "ajustes.js"), "utf8");
  [["transcricao_fala", "Transcrição de fala (nuvem)"], ["falas_melhores", "Falas — melhores"],
    ["falas_resumo", "Falas — resumo"], ["falas_narrativa", "Falas — montar narrativa"],
    ["narrativa_juiz", "Falas — juiz (Jev)"], ["falas_grupos", "Falas — agrupar retakes"],
    ["falas_limpeza", "Falas — limpeza (juiz)"], ["falas_variantes", "Falas — retakes (juiz)"],
    ["bancada_fala", "Bancada de fala"], ["resumo_evento", "Resumo do evento"],
    ["narrativa", "Narrativa / roteiro"]].forEach(function (par) {
    assert.ok(src.indexOf(par[0] + ': "' + par[1] + '"') >= 0, par[0]);
  });
  var custos = src.indexOf("montarCustos(wrap);"), ia = src.indexOf("VIBE.falasIA.renderAjustes(wrap)");
  assert.ok(custos > 0 && ia > custos, "a seção vem logo depois dos custos");
});

// ------------------------------------------------------------------ catálogo
test("catálogo em cascata: sem arquivo nenhum → embutido", function () {
  var amb = ambiente({ semente: false });
  var cat = amb.IA.catalogo();
  assert.equal(cat.origem, "embutido");
  assert.equal(cat.modelos.length, 4);
  assert.deepEqual(simples(amb.IA.recomendados()), SEMENTE.recomendados);
});

test("catálogo em cascata: semente do brain quando o projeto não tem o vivo", function () {
  var amb = ambiente();
  var cat = amb.IA.catalogo();
  assert.equal(cat.origem, "brain");
  assert.equal(cat.arquivo, CAT_BRAIN);
  assert.deepEqual(ids(cat.modelos), ids(SEMENTE.modelos));
  assert.equal(amb.IA.achar("anthropic/claude-opus-5.5").raciocinio.obrigatorio, true);
});

test("catálogo em cascata: o vivo do projeto (formato cru da API) vence, recomendados da semente", function () {
  var amb = ambiente({ arquivos: {} });
  amb.fs._por(CAT_PROJ, OPENROUTER_TXT);
  var cat = amb.IA.catalogo({ forcar: true, hoje: "2026-09-25" });
  assert.equal(cat.origem, "projeto");
  var lista = ids(cat.modelos);
  assert.ok(lista.indexOf("novo/modelo-barato") >= 0);
  ["novo/modelo-barato:free", "openrouter/auto", "velho/modelo-que-sai"].forEach(function (id) {
    assert.equal(lista.indexOf(id), -1, id + " devia ter sido descartado");
  });
  var luna = amb.IA.achar("openai/gpt-6-luna", cat);
  assert.equal(luna.preco_in, 0.1);
  assert.equal(luna.preco_out, 0.5);
  assert.equal(luna.raciocinio.padrao_decupa, "xhigh", "o padrão curado da semente (xhigh, dono 25/09) vence o default da API");
  var jev = amb.IA.achar("typesafe/jev-1.13", cat);
  assert.equal(jev.saida, "decisions");
  assert.equal(jev.estruturado, true);
  // modelo curado que a API não trouxe continua, marcado
  assert.equal(amb.IA.achar("openai/gpt-6-sol", cat).na_api, false);
  assert.deepEqual(simples(cat.recomendados), SEMENTE.recomendados);
});

test("catálogo em cascata: vivo ilegível → avisa e usa o do motor", function () {
  var amb = ambiente({ arquivos: {} });
  amb.fs._por(CAT_PROJ, "{ quebrado");
  var cat = amb.IA.catalogo({ forcar: true });
  assert.equal(cat.origem, "brain");
  assert.equal(cat.avisos.length, 1);
  assert.match(cat.avisos[0], /ilegível/);
});

test("recomendado sumido vira o próximo por inteligência, com aviso", function () {
  var cat = simples(SEMENTE);
  cat.modelos = cat.modelos.filter(function (m) { return m.id !== "anthropic/claude-opus-5.5"; });
  var amb = ambiente({ semente: false, arquivos: {} });
  amb.fs._por(CAT_PROJ, JSON.stringify(cat));
  var r = amb.IA.recomendadoPara("forte", amb.IA.catalogo({ forcar: true }));
  assert.equal(r.id, "openai/gpt-6-sol");
  assert.match(r.aviso, /claude-opus-5\.5/);
});

// ------------------------------------------------------------------ preferência e perfil
test("preferência: projeto › falas/config.json › .env › recomendado", function () {
  var amb = ambiente({
    mem: { config: { falasIA: { modelos: { forte: "openai/gpt-6-sol" } } } },
    arquivos: {}
  });
  amb.fs._por(PASTA + "/falas/config.json", { schema: 1, modelos: { forte: "xiaomi/mimo-v2.6-pro", juiz: "off" } });
  amb.fs._por(APP + "/.env", "OPENROUTER_API_KEY=sk-or-x\nFALAS_MODELO_GROSSO=qwen/qwen3.8-flash\nFALAS_MODELO_JUIZ=typesafe/jev-1.13\n");
  var p = amb.IA.preferencia();
  assert.equal(p.forte, "openai/gpt-6-sol");
  assert.equal(p.origem.forte, "projeto");
  assert.equal(p.juiz, "off");
  assert.equal(p.origem.juiz, "config");
  assert.equal(p.grosso, "qwen/qwen3.8-flash");
  assert.equal(p.origem.grosso, "env");
  assert.deepEqual(simples(p.avisos), []);
});

test("preferência: sem nada → recomendados; id desconhecido é ignorado com aviso", function () {
  var amb = ambiente({ mem: { config: { falasIA: { modelos: { grosso: "fantasma/modelo-x" } } } } });
  var p = amb.IA.preferencia();
  assert.equal(p.grosso, SEMENTE.recomendados.grosso);
  assert.equal(p.forte, SEMENTE.recomendados.forte);
  assert.equal(p.juiz, SEMENTE.recomendados.juiz);
  assert.equal(p.origem.grosso, "recomendado");
  assert.equal(p.avisos.length, 1);
  assert.match(p.avisos[0], /fantasma\/modelo-x/);
  assert.equal(amb.IA.rotuloModelos(p), "Luna · Opus 5.5 · Jev");
});

test("definir grava em mem.config.falasIA, recusa id fora do catálogo e avisa os assinantes", function () {
  var amb = ambiente();
  var vistos = [];
  amb.IA.assinar(function (o) { vistos.push(o); });
  var r = amb.IA.definir("forte", "openai/gpt-6-sol");
  assert.equal(r.ok, true);
  assert.deepEqual(simples(amb.VIBE.ponte._salvos[0]), { config: { falasIA: { modelos: { forte: "openai/gpt-6-sol" } } } });
  assert.equal(amb.IA.preferencia().forte, "openai/gpt-6-sol");
  assert.equal(amb.IA.definir("forte", "inventado/modelo").ok, false);
  assert.equal(amb.IA.definir("roteirista", "openai/gpt-6-sol").ok, false);
  assert.equal(amb.IA.definir("juiz", "off").ok, true);
  assert.equal(amb.IA.preferencia().juiz, "off");
  assert.equal(amb.IA.definir("forte", null).ok, true);
  assert.equal(amb.IA.preferencia().origem.forte, "recomendado");
  assert.equal(vistos.length, 3);
  assert.equal(amb.VIBE.ponte._salvos.length, 3, "recusado não grava nada");
});

test("perfil: projeto › falas/config.json › tipo de evento do briefing › natural", function () {
  var amb = ambiente({ briefing: { tipoEvento: "institucional" } });
  assert.equal(amb.IA.perfil(), "limpo");
  assert.equal(amb.IA.perfilDetalhe().origem, "briefing");
  amb.fs._por(PASTA + "/falas/config.json", { perfil: "verbatim" });
  assert.equal(amb.IA.perfil(), "verbatim");
  assert.equal(amb.IA.definirPerfil("natural").ok, true);
  assert.equal(amb.IA.perfilDetalhe().origem, "projeto");
  assert.equal(amb.IA.perfil(), "natural");
  assert.equal(amb.IA.definirPerfil("exagerado").ok, false);
  var sem = ambiente();
  assert.equal(sem.IA.perfil(), "natural");
  assert.equal(sem.IA.perfilDetalhe().origem, "padrao");
  var casamento = ambiente({ mem: { briefing: { tipoEvento: "casamento" } } });
  assert.equal(casamento.IA.perfil(), "natural");
  assert.equal(casamento.IA.perfilDetalhe().origem, "briefing");
});

// ------------------------------------------------------------------ estimativa
var MODELOS_PADRAO = { grosso: "openai/gpt-6-luna", forte: "anthropic/claude-opus-5.5", juiz: "typesafe/jev-1.13" };

test("estimar é puro e determinístico, com a conta à mão de uma etapa", function () {
  var amb = ambiente();
  var cat = amb.IA.catalogo();
  var plano = { modelos: MODELOS_PADRAO, tokens_digesto: 10000, etapas: ["analisar"] };
  var a = amb.IA.estimar(plano, cat), b = amb.IA.estimar(simples(plano), simples(cat));
  assert.deepEqual(simples(a), simples(b));
  assert.deepEqual(simples(plano), { modelos: MODELOS_PADRAO, tokens_digesto: 10000, etapas: ["analisar"] }, "não mexe no plano");
  var e = a.etapas[0];
  assert.equal(e.esforco, "xhigh", "padrão da Luna na conversa da FALAS (dono, 25/09)");
  assert.deepEqual(simples(e.tokens), { entrada: 11200, saida: 1500, raciocinio_min: 16384, raciocinio_max: 32768 });
  // mín: 11200 x 0,10 + (1500+16384) x 0,50 = 10062 (milionésimos de dólar)
  // máx: 14000 x 0,10 + (2250+32768) x 0,50 = 18909
  assert.equal(e.min_usd, 0.010062);
  assert.equal(e.max_usd, 0.018909);
  assert.equal(a.min_usd, 0.010062);
  assert.equal(a.max_usd, 0.018909);
});

test("estimar: faixa por etapa, forte domina, Jev por unidade e juiz desligado some", function () {
  var amb = ambiente();
  var cat = amb.IA.catalogo();
  var est = amb.IA.estimar({ modelos: MODELOS_PADRAO, material: { unidades: 300 } }, cat);
  assert.equal(est.tokens_digesto, 300 * 36);
  assert.deepEqual(simples(est.etapas.map(function (e) { return e.etapa; })), ["analisar", "perguntar", "montar", "juiz"]);
  est.etapas.forEach(function (e) { assert.ok(e.min_usd <= e.max_usd, e.etapa); });
  assert.ok(est.min_usd > 0 && est.min_usd < est.max_usd);
  assert.equal(est.completo, true);
  assert.equal(est.excedeContexto, false);
  assert.ok(est.por_papel.forte.pct >= 70, "o forte é a maior parte: " + est.por_papel.forte.pct);
  var juiz = est.etapas[3];
  assert.equal(juiz.modelo, "typesafe/jev-1.13");
  assert.equal(juiz.esforco, null);
  assert.deepEqual(simples(juiz.chamadas), { min: 23, max: 23 });   // 12 blocos + 11 emendas
  assert.equal(juiz.min_usd, 0.000357);                             // 23 x 370 x 0,042 / 1e6
  var opus = est.etapas[2];
  assert.equal(opus.esforco, "medium");
  var off = amb.IA.estimar({ modelos: { grosso: MODELOS_PADRAO.grosso, forte: MODELOS_PADRAO.forte, juiz: "off" },
    material: { unidades: 300 } }, cat);
  assert.equal(off.etapas.length, 3);
  assert.equal(off.por_papel.juiz, undefined);
  // juiz reserva (Luna) vai sem raciocínio e paga a saída
  var reserva = amb.IA.estimar({ modelos: { grosso: MODELOS_PADRAO.grosso, forte: MODELOS_PADRAO.forte,
    juiz: "openai/gpt-6-luna" }, material: { unidades: 300 }, etapas: ["juiz"] }, cat);
  assert.equal(reserva.etapas[0].esforco, "none");
  assert.ok(reserva.etapas[0].tokens.saida > 0);
});

test("estimar: modelo desconhecido deixa a faixa incompleta; contexto pequeno acusa excedeContexto", function () {
  var amb = ambiente();
  var cat = simples(amb.IA.catalogo());
  var est = amb.IA.estimar({ modelos: { grosso: "fantasma/x", forte: MODELOS_PADRAO.forte, juiz: "off" },
    tokens_digesto: 5000 }, cat);
  assert.equal(est.completo, false);
  assert.equal(est.etapas[0].desconhecido, true);
  assert.equal(est.etapas[0].min_usd, null);
  assert.ok(est.avisos[0].indexOf("fantasma/x") >= 0);
  cat.modelos.push({ id: "curto/modelo", nome: "Curto", estruturado: true, saida: "texto", preco_in: 0.1,
    preco_out: 0.2, contexto: 8000, raciocinio: { obrigatorio: false, esforcos: [], padrao_decupa: null },
    indice_inteligencia: 30 });
  var grande = amb.IA.estimar({ modelos: { grosso: "curto/modelo", forte: "curto/modelo", juiz: "off" },
    tokens_digesto: 6000 }, cat);
  assert.equal(grande.excedeContexto, true);
  assert.equal(grande.etapas[0].excedeContexto, true);
  assert.ok(amb.IA.excedeContexto(6401, { contexto: 8000 }));
  assert.ok(!amb.IA.excedeContexto(6400, { contexto: 8000 }));
});

test("estimar com o catálogo montado da fixture da OpenRouter", function () {
  var amb = ambiente();
  amb.fs._por(CAT_PROJ, OPENROUTER_TXT);
  var cat = amb.IA.catalogo({ forcar: true, hoje: "2026-09-25" });
  var a = amb.IA.estimar({ modelos: MODELOS_PADRAO, material: { trechos: 40 } }, cat);
  var b = amb.IA.estimar({ modelos: MODELOS_PADRAO, material: { trechos: 40 } }, cat);
  assert.deepEqual(simples(a), simples(b));
  assert.equal(a.completo, true);
  assert.equal(a.tokens_digesto, 4400);
  assert.ok(a.max_usd < 1, "narrativa de 40 trechos fica abaixo de 1 dólar: " + a.max_usd);
});

test("formatarPreco / formatarFaixa / precoPorMilhao em pt-BR", function () {
  var IA = ambiente().IA;
  assert.equal(IA.formatarPreco(0.031), "US$ 0,03");
  assert.equal(IA.formatarPreco(0.031, { aprox: true }), "~US$ 0,03");
  assert.equal(IA.formatarPreco(0), "US$ 0,00");
  assert.equal(IA.formatarPreco(0.001), "< US$ 0,01");
  assert.equal(IA.formatarPreco(1234.5), "US$ 1.234,50");
  assert.equal(IA.formatarPreco(null), "—");
  assert.equal(IA.formatarPreco("x"), "—");
  assert.equal(IA.formatarFaixa(0.02, 0.04), "~US$ 0,02–0,04");
  assert.equal(IA.formatarFaixa(0.031, 0.034), "~US$ 0,03");
  assert.equal(IA.formatarFaixa(0.0001, 0.0004), "< US$ 0,01");
  assert.equal(IA.precoPorMilhao({ preco_in: 0.1, preco_out: 0.5 }), "US$ 0,10 / 0,50 por 1M");
  assert.equal(IA.precoPorMilhao({ preco_in: 0.042, preco_out: 0 }), "US$ 0,042 / 0,00 por 1M");
});

test("argsModelos é puro e segue a ordem do motor", function () {
  var IA = ambiente().IA;
  assert.deepEqual(simples(IA.argsModelos(MODELOS_PADRAO)), ["--modelo-grosso", "openai/gpt-6-luna",
    "--modelo-forte", "anthropic/claude-opus-5.5", "--juiz", "typesafe/jev-1.13"]);
  assert.deepEqual(simples(IA.argsModelos({ juiz: "off" }, { perfil: "limpo" })), ["--juiz", "off", "--perfil", "limpo"]);
  assert.deepEqual(simples(IA.argsModelos(null)), []);
});

// ------------------------------------------------------------------ seletor
function catComNaoEstruturado() {
  var cat = simples(SEMENTE);
  cat.modelos.push({ id: "solto/sem-schema", nome: "Sem Schema", papel: ["grosso"], preco_in: 0.01,
    preco_out: 0.02, contexto: 128000, estruturado: false, saida: "texto",
    raciocinio: { obrigatorio: false, esforcos: [], padrao_decupa: null }, indice_inteligencia: 99 });
  return JSON.stringify(cat);
}
function opcoes(modal) {
  return dom.tags(modal.opts.corpoEl, "button").filter(function (b) {
    return (" " + b.className + " ").indexOf(" tkf2-ia-opcao ") >= 0;
  });
}

test("seletor: só estruturados, ordem por inteligência, preço, índice e raciocínio obrigatório", function () {
  var amb = ambiente();
  amb.fs._por(CAT_PROJ, catComNaoEstruturado());
  var h = amb.IA.abrirSeletor("forte", function () {});
  assert.ok(h && h.opts);
  assert.equal(h.opts.cancelar, false);
  var lista = opcoes(h).map(function (b) { return b.getAttribute("data-modelo"); });
  assert.equal(lista.indexOf("solto/sem-schema"), -1, "não estruturado fica de fora mesmo com índice alto");
  assert.equal(lista.indexOf("typesafe/jev-1.13"), -1, "o Jev só aparece no juiz");
  assert.equal(lista[0], "anthropic/claude-opus-5.5");
  assert.equal(lista[1], "openai/gpt-6-sol");
  var opus = opcoes(h)[0], txt = dom.texto(opus);
  assert.ok(txt.indexOf("raciocínio obrigatório") >= 0);
  assert.ok(txt.indexOf("recomendado") >= 0);
  assert.ok(txt.indexOf("em uso") >= 0);
  assert.ok(txt.indexOf("índice 57,6") >= 0);
  assert.ok(txt.indexOf("US$ 4,00 / 20,00 por 1M") >= 0);
  assert.equal(opus.getAttribute("aria-pressed"), "true");
  assert.ok(dom.texto(opcoes(h)[1]).indexOf("alternativa") >= 0);
  var luna = opcoes(h).filter(function (b) { return b.getAttribute("data-modelo") === "openai/gpt-6-luna"; })[0];
  assert.equal(dom.texto(luna).indexOf("raciocínio obrigatório"), -1);
  dom.todos(h.opts.corpoEl).forEach(function (n) { assert.equal(n._html, "", "nada de markup em string"); });
});

test("seletor: escolher grava a preferência, fecha e devolve o id", function () {
  var amb = ambiente();
  var escolhido = null;
  var h = amb.IA.abrirSeletor("forte", function (id, item) { escolhido = [id, item && item.nome]; });
  var sol = opcoes(h).filter(function (b) { return b.getAttribute("data-modelo") === "openai/gpt-6-sol"; })[0];
  sol.click();
  assert.deepEqual(escolhido, ["openai/gpt-6-sol", "GPT-6 Sol"]);
  assert.equal(h.fechado, true);
  assert.equal(amb.mem.config.falasIA.modelos.forte, "openai/gpt-6-sol");
});

test("seletor do juiz: Jev, reserva GPT-6 Luna e «sem juiz»", function () {
  var amb = ambiente();
  var h = amb.IA.abrirSeletor("juiz", null);
  var lista = opcoes(h).map(function (b) { return b.getAttribute("data-modelo"); });
  assert.deepEqual(lista, ["typesafe/jev-1.13", "off"]);
  assert.ok(dom.texto(h.opts.corpoEl).indexOf("reserva: GPT-6 Luna") >= 0);
  opcoes(h)[1].click();
  assert.equal(amb.IA.preferencia().juiz, "off");
  assert.equal(amb.IA.abrirSeletor("inexistente"), null);
});

test("seletor com plano mostra o custo deste material por modelo", function () {
  var amb = ambiente();
  var h = amb.IA.abrirSeletor("grosso", null, { plano: { modelos: MODELOS_PADRAO, material: { unidades: 300 } } });
  assert.ok(dom.texto(opcoes(h)[0]).indexOf("neste material") >= 0);
});

// ------------------------------------------------------------------ Ajustes › IA da fala
test("renderAjustes: três modelos, perfil, privacidade e troca pelo seletor", function () {
  var amb = ambiente({ briefing: { tipoEvento: "institucional" } });
  var host = new dom.Elemento("div", amb.doc);
  var vivo = amb.IA.renderAjustes(host);
  assert.ok(vivo && vivo.el);
  var txt = dom.texto(host);
  assert.ok(txt.indexOf("IA da fala") >= 0);
  assert.ok(txt.indexOf("GPT-6 Luna") >= 0 && txt.indexOf("Claude Opus 5.5") >= 0 && txt.indexOf("Jev 1.13") >= 0);
  assert.ok(txt.indexOf("coleta de dados recusada") >= 0 && txt.indexOf("nenhum áudio sai") >= 0);
  assert.equal(dom.classe(host, "tkf2-ia-linha").length, 4);
  var perfis = dom.tags(host, "button").filter(function (b) { return b.getAttribute("data-perfil"); });
  assert.deepEqual(perfis.map(function (b) { return b.getAttribute("data-perfil") + ":" + b.getAttribute("aria-pressed"); }),
    ["limpo:true", "natural:false", "verbatim:false"]);
  perfis[2].click();
  assert.equal(amb.mem.config.falasIA.perfil, "verbatim");
  var ok = dom.tags(host, "button").filter(function (b) { return b.getAttribute("data-perfil") === "verbatim"; })[0];
  assert.equal(ok.getAttribute("aria-pressed"), "true", "repintou");
  var trocar = dom.botoesPorTexto(host, "trocar");
  assert.equal(trocar.length, 3);
  trocar[0].click();
  assert.equal(amb.modais.length, 1);
  var qwen = opcoes(amb.modais[0]).filter(function (b) { return b.getAttribute("data-modelo") === "qwen/qwen3.8-flash"; })[0];
  qwen.click();
  assert.ok(dom.texto(host).indexOf("Qwen3.8 Flash") >= 0);
  assert.ok(dom.texto(host).indexOf("escolhido neste projeto") >= 0);
  dom.todos(host).forEach(function (n) { assert.equal(n._html, "", "nada de markup em string"); });
  assert.equal(amb.IA.renderAjustes(null), null);
});

// ------------------------------------------------------------------ rodarCli
test("rodarCli: ponte ocupada → recusa com mensagem leiga, sem spawn", async function () {
  var amb = ambiente({ ocupado: true });
  var r = await amb.IA.rodarCli("falas/narrativa_cli.py", ["montar"], null);
  assert.equal(r.ok, false);
  assert.equal(r.estado, "ocupado");
  assert.match(r.mensagem, /outro trabalho rodando/);
  assert.equal(amb.chamadas.length, 0);
  assert.equal(amb.toasts.length, 1);
  var calado = await amb.IA.rodarCli("falas/narrativa_cli.py", [], null, { silencioso: true });
  assert.equal(calado.estado, "ocupado");
  assert.equal(amb.toasts.length, 1);
});

test("rodarCli: um processo por vez também entre duas chamadas do painel", async function () {
  var soltar = null;
  var amb = ambiente({ rodar: function () {
    return new Promise(function (res) { soltar = res; });
  } });
  var p1 = amb.IA.rodarCli("falas/narrativa_cli.py", ["analisar"], null);
  assert.equal(amb.IA.rodando(), true);
  var r2 = await amb.IA.rodarCli("falas/narrativa_cli.py", ["perguntar"], null);
  assert.equal(r2.estado, "ocupado");
  assert.equal(amb.chamadas.length, 1);
  soltar({ resumo: { ok: true, estado: "pronto", saida: "a.json" }, avisos: [] });
  var r1 = await p1;
  assert.equal(r1.ok, true);
  assert.equal(amb.IA.rodando(), false);
});

test("rodarCli: caminho relativo ao BRAIN, args em texto, PROGRESS e envelope do RESUMO", async function () {
  var passos = [];
  var amb = ambiente({ rodar: function (script, args, aoProgresso) {
    aoProgresso(1, 3, "lendo as falas");
    return Promise.resolve({ resumo: { ok: false, estado: "sem-chave", motivo: "sem OPENROUTER_API_KEY",
      custo_usd: 0, tokens: { entrada: 0 }, avisos: ["a"] }, avisos: ["b"] });
  } });
  var r = await amb.IA.rodarCli("falas/narrativa_cli.py", ["montar", "--versao", 2], function (k, n, etapa) {
    passos.push([k, n, etapa]);
  });
  assert.equal(amb.chamadas[0].script, BRAIN + "/falas/narrativa_cli.py");
  assert.deepEqual(simples(amb.chamadas[0].args), ["montar", "--versao", "2"]);
  assert.deepEqual(passos, [[1, 3, "lendo as falas"]]);
  assert.equal(r.ok, false);
  assert.equal(r.estado, "sem_chave");
  assert.match(r.mensagem, /chave da OpenRouter/);
  assert.deepEqual(simples(r.tokens), { entrada: 0, saida: 0, raciocinio: 0 });
  assert.deepEqual(simples(r.avisos), ["a", "b"]);
  var abs = await amb.IA.rodarCli("C:/outro/brain/x_cli.py", [], null);
  assert.equal(amb.chamadas[1].script, "C:/outro/brain/x_cli.py");
  assert.equal(abs.estado, "sem_chave");
});

test("rodarCli: ok:true com estado ≠ pronto = gravou pela reserva (ok continua true)", async function () {
  var resumo = null;
  var amb = ambiente({ rodar: function () { return Promise.resolve({ resumo: resumo, avisos: [] }); } });
  resumo = { ok: true, estado: "sem_credito", saida: PASTA + "/falas/narrativas/n1/proposta-2.json",
    motivo: "acabou o crédito no meio; montei pela reserva" };
  var r = await amb.IA.rodarCli("falas/narrativa_cli.py", ["montar"], null);
  assert.equal(r.ok, true);
  assert.equal(r.estado, "sem_credito");
  assert.equal(r.saida, PASTA + "/falas/narrativas/n1/proposta-2.json");
  assert.equal(r.motivo, "acabou o crédito no meio; montei pela reserva");
  resumo = { ok: false, estado: "sem_credito" };
  r = await amb.IA.rodarCli("falas/narrativa_cli.py", ["montar"], null);
  assert.equal(r.ok, false);
  assert.equal(r.estado, "sem_credito");
  resumo = { ok: true, estado: "pronto", saida: "p.json" };
  r = await amb.IA.rodarCli("falas/narrativa_cli.py", ["montar"], null);
  assert.equal(r.ok, true);
  assert.equal(r.estado, "pronto");
  resumo = { estado: "pronto" };
  r = await amb.IA.rodarCli("falas/narrativa_cli.py", ["montar"], null);
  assert.equal(r.ok, true, "estado pronto sem ok explícito também vale");
});

test("rodarCli nunca rejeita: cancelado, erro, sem RESUMO e sem ponte", async function () {
  var modo = "cancelar";
  var amb = ambiente({ rodar: function () {
    if (modo === "cancelar") { return Promise.reject("__vibe_cancelado__"); }
    if (modo === "erro") { return Promise.reject(new Error("py não encontrado")); }
    if (modo === "duplo") { return Promise.reject(new Error("Já existe um processamento em andamento — espere terminar")); }
    return Promise.resolve({ resumo: null, avisos: [] });
  } });
  var r = await amb.IA.rodarCli("falas/narrativa_cli.py", [], null);
  assert.equal(r.estado, "cancelado");
  modo = "erro";
  r = await amb.IA.rodarCli("falas/narrativa_cli.py", [], null);
  assert.equal(r.estado, "falhou");
  assert.match(r.motivo, /py não encontrado/);
  modo = "duplo";
  r = await amb.IA.rodarCli("falas/narrativa_cli.py", [], null, { silencioso: true });
  assert.equal(r.estado, "ocupado");
  modo = "vazio";
  r = await amb.IA.rodarCli("falas/narrativa_cli.py", [], null);
  assert.equal(r.estado, "falhou");
  var sem = ambiente({ semPonte: true });
  r = await sem.IA.rodarCli("falas/narrativa_cli.py", [], null);
  assert.equal(r.estado, "sem_ponte");
  assert.match(r.mensagem, /Premiere/);
});
