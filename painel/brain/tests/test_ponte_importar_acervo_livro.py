# -*- coding: utf-8 -*-
"""FALAS — `ponte.importarAcervo` publica no livro de falas quando o acervo
trazido carrega `anotacoes.fala` (spec 2026-08-26 §4.1 «quem publica», plano
Task 1.24): UMA chamada guardada a `VIBE.livroFalas.publicar({tipo:"acervo"})`;
sem fala, nada é chamado; livro que explode não derruba a adoção."""
from brain.tests.test_biblioteca_ui import PONTE_JS, _rodar


def test_acervo_com_fala_publica_uma_vez_e_sem_fala_nao_publica():
    _rodar(r"""
const R = "C:/Users/dev/Documents/DECUPA.VIDEO Acervos";
const MAN = R + "/NOIVOS/ACERVO_noivos_manifest.json";
const SEM = R + "/SEM/ACERVO_sem_manifest.json";
dirs[R] = ["NOIVOS", "SEM"]; dirs[R + "/NOIVOS"] = ["ACERVO_noivos_manifest.json"]; dirs[R + "/SEM"] = ["ACERVO_sem_manifest.json"];
files[MAN] = JSON.stringify({acervo_nome: "noivos", takes: [{src: "a"}], lixo: [], originais: {a: "F:/ev/a.MOV"}, proxies: {},
  anotacoes: {fala: {originais: {a: "F:/ev/a.MOV"}, takes: [{src: "a", in: 1, out: 4, texto: "oi"}]}}});
files[SEM] = JSON.stringify({acervo_nome: "sem", takes: [], lixo: [], originais: {}, proxies: {}, anotacoes: {}});
ponte.salvarMemoria = function (patch) { return patch; };
ponte.importarXml = function () { return Promise.resolve("VIBE X"); };
const publicados = [];
VIBE.livroFalas = { publicar: function (opts) { publicados.push(opts); return "acervo:" + opts.acervo; } };
ponte.importarAcervo(MAN).then(function () {
  assert.strictEqual(publicados.length, 1, "uma chamada");
  assert.deepStrictEqual(publicados[0], {tipo: "acervo", manifesto: MAN, acervo: "noivos", rotulo: "noivos"});
  return ponte.importarAcervo(SEM);
}).then(function (r) {
  assert.strictEqual(publicados.length, 1, "acervo sem anotacoes.fala não publica");
  assert.strictEqual(r.nome, "sem");
  // livro que explode não derruba a adoção
  VIBE.livroFalas = { publicar: function () { throw new Error("disco cheio"); } };
  return ponte.importarAcervo(MAN);
}).then(function (r) {
  assert.strictEqual(r.nome, "noivos");
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


def test_a_chamada_no_ponte_e_uma_so_e_guardada():
    src = PONTE_JS.read_text(encoding="utf-8")
    corpo = src.split("function importarAcervo")[1].split("\n  function ")[0]
    assert corpo.count("VIBE.livroFalas.publicar(") == 1
    assert src.count("livroFalas.publicar(") == 1, "só a rota de adoção publica pelo ponte"
    trecho = corpo[corpo.index("livroFalas.publicar(") - 400:corpo.index("livroFalas.publicar(")]
    assert "try {" in trecho and "anotacoes.fala" in trecho
