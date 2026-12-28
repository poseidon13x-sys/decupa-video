"""Testes da lógica pura do briefing v4, executada no JavaScript real do painel."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
BRIEFING_JS = RAIZ / "extension-vibe" / "js" / "v4" / "briefing.js"

HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
let memoria = {};
if (caso === "legado") memoria.falas_marcadas = {};
if (caso === "legado_com_fala") memoria.falas_marcadas = {"cam1/a.mov":true};
let gravacoes = 0;
function merge(base, novo) {
  Object.keys(novo || {}).forEach((k) => {
    const v = novo[k];
    if (v && typeof v === "object" && !Array.isArray(v) &&
        base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) merge(base[k], v);
    else base[k] = v;
  });
  return base;
}
const ponte = {
  lerMemoria: () => memoria,
  salvarMemoria: (patch) => {
    gravacoes++;
    memoria = merge(memoria, JSON.parse(JSON.stringify(patch)));
    return memoria;
  }
};
const contexto = {
  window: {VIBE: {ponte}}, console,
  JSON, Object, Array, Number, String, Error, Math, isFinite
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename: process.argv[2]});
const briefing = contexto.window.VIBE.briefing;
// objetos nascidos dentro do vm têm outro Object.prototype; achata antes de
// comparar com deepStrictEqual (mesmo motivo do test_fila_js só comparar
// valores que já passaram por JSON).
const plano = (v) => v === undefined ? v : JSON.parse(JSON.stringify(v));

if (caso === "responder") {
  briefing.responder("tipoEvento", "casamento");
  briefing.responder("musica", {tipo:"arquivo", path:"F:/musicas/noiva.wav", nome:"noiva.wav"});
  briefing.responder("falasMarcadas", {"cam1/a.mov":true, "cam2/b.mov":false});
  const b = plano(briefing.ler());
  assert.strictEqual(b.tipoEvento, "casamento");
  assert.strictEqual(b.receita, "emocional");
  assert.strictEqual(b.musica.path, "F:/musicas/noiva.wav");
  assert.deepStrictEqual(b.falasMarcadas, {referencia:"falas_marcadas"});
  assert.deepStrictEqual(plano(memoria.falas_marcadas), {"cam1/a.mov":true, "cam2/b.mov":false});
  assert.strictEqual(memoria.briefing.falasMarcadas.dados, undefined);
  assert.strictEqual(briefing.completo(), true);
  assert.deepStrictEqual(plano(briefing.faltam()), []);
} else if (caso === "pular") {
  briefing.pular("musica");
  assert.strictEqual(briefing.ler().puladas.musica.reaparicoes, 0);
  const primeira = briefing.consumir("musica");
  const segunda = briefing.consumir("musica");
  assert.strictEqual(primeira.reaparecer, true);
  assert.strictEqual(segunda.reaparecer, false);
  assert.strictEqual(briefing.ler().puladas.musica.reaparicoes, 1);
  briefing.pular("musica");
  assert.strictEqual(briefing.consumir("musica").reaparecer, false);
} else if (caso === "adiar") {
  assert.strictEqual(briefing.adiar().adiado, true);
  assert.strictEqual(briefing.completo(), false);
  assert.deepStrictEqual(plano(briefing.oQueFalta()), ["tipoEvento", "musica", "falasMarcadas"]);
  briefing.adiar(false);
  assert.strictEqual(briefing.ler().adiado, false);
} else if (caso === "consumir") {
  briefing.responder("tipoEvento", "institucional");
  const antes = gravacoes;
  const uso = plano(briefing.consumir("tipoEvento"));
  assert.deepStrictEqual(uso, {valor:"institucional", origem:"briefing", reaparecer:false});
  assert.strictEqual(briefing.ler().consumidas.tipoEvento, true);
  briefing.consumir("tipoEvento");
  assert.strictEqual(gravacoes, antes + 1);
} else if (caso === "legado") {
  // ONDA D B13: uma secao vazia nao prova que alguma fala foi marcada.
  assert.strictEqual(briefing.ler().falasMarcadas, null);
  assert.strictEqual(briefing.ler("falasMarcadas"), null);
  assert.deepStrictEqual(plano(briefing.faltam()), ["tipoEvento", "musica", "falasMarcadas"]);
} else if (caso === "legado_com_fala") {
  assert.deepStrictEqual(plano(briefing.ler().falasMarcadas), {referencia:"falas_marcadas"});
  assert.deepStrictEqual(plano(briefing.ler("falasMarcadas")), {"cam1/a.mov":true});
  assert.deepStrictEqual(plano(briefing.faltam()), ["tipoEvento", "musica"]);
} else if (caso === "sem_falas") {
  briefing.semFalas();
  assert.deepStrictEqual(plano(briefing.ler().falasMarcadas), {referencia:"projeto_sem_falas"});
  assert.deepStrictEqual(plano(briefing.ler("falasMarcadas")), {semFalas:true});
  assert.deepStrictEqual(plano(briefing.faltam()), ["tipoEvento", "musica"]);
  assert.strictEqual(briefing.completo(), false);
} else if (caso === "falha_salvar") {
  ponte.salvarMemoria = () => { throw new Error("disco bloqueado"); };
  assert.throws(
    () => briefing.responder("tipoEvento", "casamento"),
    /N\u00e3o consegui salvar o briefing/
  );
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar(caso):
    subprocess.run(
        ["node", "-e", HARNESS, caso, str(BRIEFING_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_briefing_responde_deriva_receita_e_nao_duplica_falas():
    _rodar("responder")


def test_pergunta_pulada_reaparece_uma_vez_no_consumo():
    _rodar("pular")


def test_briefing_inteiro_pode_ser_adiado_e_reaberto():
    _rodar("adiar")


def test_consumir_marca_uso_da_resposta_sem_gravar_de_novo():
    _rodar("consumir")


def test_memoria_antiga_vazia_de_falas_nao_conta_como_resposta():
    _rodar("legado")


def test_memoria_antiga_com_fala_marcada_conta_como_resposta():
    _rodar("legado_com_fala")


def test_projeto_sem_falas_conclui_so_a_pergunta_de_falas():
    _rodar("sem_falas")


def test_falha_ao_salvar_briefing_volta_com_mensagem_leiga():
    _rodar("falha_salvar")
