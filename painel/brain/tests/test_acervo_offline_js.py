# -*- coding: utf-8 -*-
"""Detecção de mídia offline + relink manual (30/07): o HD dos originais era D:
e virou I: — a grade ficava linda (sprites são locais) e a verdade só explodia
no clique, com o toast enganoso "importei mas não achei o item". Contratos:
o módulo puro varre em lotes e resume por evento; a decisão de caminho vem do
resolvedor único do Premiere; o painel liga selo+faixa e trata o erro com o
gesto de localizar/relink; detecção automática, relink manual."""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "acervo-offline.js"
TAKES_JS = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
TAKES_JSX = (RAIZ / "jsx" / "takes.jsx").read_text(encoding="utf-8")
INDEX = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const O = VIBE.acervoOffline;
const caso = process.argv[2];

const vivos = {
  "i:/hd/evento/1/a0001.mov": true,
  "f:/outro/b0001.mov": true
};
function existe(p) { return !!vivos[String(p).replace(/\\/g, "/").toLowerCase()]; }
function sync(fn) { fn(); }   // agendador injetável: roda os lotes na hora

const takes = [
  { origAbs: "D:\\hd\\EVENTO\\1\\A0001.MOV", eventoId: "ev1", evento: "CLIENTE",
    eventoManifesto: "c:/bib/CLIENTE/ACERVO_cliente_manifest.json" },
  { origAbs: "D:/hd/EVENTO/2/A0002.MOV", eventoId: "ev1", evento: "CLIENTE",
    eventoManifesto: "c:/bib/CLIENTE/ACERVO_cliente_manifest.json" },
  { origAbs: "I:/hd/EVENTO/1/A0001.MOV", eventoId: "ev1", evento: "CLIENTE",
    eventoManifesto: "c:/bib/CLIENTE/ACERVO_cliente_manifest.json" },
  { origAbs: "F:/outro/B0001.MOV", eventoId: "ev2", evento: "OUTRO",
    eventoManifesto: "c:/bib/OUTRO/ACERVO_outro_manifest.json" }
];

if (caso === "varre") {
  let flagsVistos = null, resVisto = null;
  O.varrer(takes, existe, { lote: 2, agendar: sync,
    aoFim: function (flags, res) { flagsVistos = flags; resVisto = res; } });
  assert.deepStrictEqual(flagsVistos, [true, true, false, false],
    "offline = original que nao existe; barra invertida normaliza");
  assert.strictEqual(resVisto.offline, 2);
  const ev1 = resVisto.porEvento.ev1;
  assert.strictEqual(ev1.total, 3);
  assert.strictEqual(ev1.offline, 2);
  assert.strictEqual(ev1.nome, "CLIENTE");
  assert.strictEqual(ev1.manifesto, "c:/bib/CLIENTE/ACERVO_cliente_manifest.json");
  assert.strictEqual(ev1.exemplo, "D:\\hd\\EVENTO\\1\\A0001.MOV",
    "um exemplo offline ancora o relink");
  assert.strictEqual(O.canon(ev1.prefixo), "d:/hd/evento",
    "ultimo local conhecido = prefixo comum dos offline");
  assert.strictEqual(resVisto.porEvento.ev2.offline, 0);
  console.log("OK");
} else if (caso === "aborta") {
  let chamado = false;
  O.varrer(takes, existe, { lote: 1, agendar: sync,
    aindaVale: function () { return false; },   // projeto trocou no meio
    aoFim: function () { chamado = true; } });
  assert.strictEqual(chamado, false, "varredura abandonada nao conclui nem avisa");
  console.log("OK");
} else if (caso === "proxy") {
  // wp9: proxy fora do lugar conta à parte (o original está lá)
  const comProxy = [
    { origAbs: "I:/hd/EVENTO/1/A0001.MOV", proxyAbs: "I:/hd/EVENTO/1/Proxies/A0001_Proxy.mov",
      eventoId: "ev1", evento: "CLIENTE" },
    { origAbs: "F:/outro/B0001.MOV", proxyAbs: "F:/outro/Proxies/B0001_Proxy.mov",
      eventoId: "ev2", evento: "OUTRO" },
    { origAbs: "F:/outro/B0001.MOV", eventoId: "ev2", evento: "OUTRO" }
  ];
  const vivosPx = { "i:/hd/evento/1/a0001.mov": true, "f:/outro/b0001.mov": true,
    "f:/outro/proxies/b0001_proxy.mov": true };
  let flagsV = null, pxV = null, resV = null;
  O.varrer(comProxy, function (p) { return !!vivosPx[String(p).replace(/\\/g, "/").toLowerCase()]; },
    { lote: 2, agendar: sync, aoFim: function (flags, res, proxyFlags) { flagsV = flags; resV = res; pxV = proxyFlags; } });
  assert.deepStrictEqual(flagsV, [false, false, false], "originais todos no lugar");
  assert.deepStrictEqual(pxV, [true, false, false], "so o proxy do CLIENTE sumiu; take sem proxy nao conta");
  assert.strictEqual(resV.offline, 0);
  assert.strictEqual(resV.proxyOffline, 1);
  assert.strictEqual(resV.porEvento.ev1.proxyOffline, 1);
  assert.strictEqual(resV.porEvento.ev2.proxyOffline, 0);
  console.log("OK");
} else if (caso === "prefixo") {
  assert.strictEqual(O.prefixoComum([]), "");
  assert.strictEqual(O.prefixoComum(["D:/a/b/c.mov"]), "D:/a/b/c.mov");
  assert.strictEqual(O.canon(O.prefixoComum(["D:\\a\\b\\c.mov", "d:/a/b/d.mov", "D:/a/x/e.mov"])), "d:/a");
  assert.strictEqual(O.prefixoComum(["D:/a/c.mov", "E:/a/c.mov"]), "",
    "sem raiz comum nao inventa prefixo");
  console.log("OK");
}
"""


def _rodar(caso):
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD), caso],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_varredura_marca_offline_e_resume_por_evento():
    _rodar("varre")


def test_varredura_abandonada_fica_calada():
    _rodar("aborta")


def test_wp9_proxy_fora_do_lugar_conta_a_parte():
    _rodar("proxy")


def test_wp9_takes_mostra_proxies_fora_do_lugar_com_gesto_e_aviso():
    """item 6: a faixa por acervo, o selo no card e o aviso único ao abrir."""
    assert "proxies fora do lugar" in TAKES_JS
    assert "Gerar / localizar (PROXY)" in TAKES_JS
    assert "tk-proxy-off-selo" in TAKES_JS
    assert "_proxyOffline" in TAKES_JS
    assert "O proxy deste take está fora do lugar" in TAKES_JS


def test_prefixo_comum_e_o_ultimo_local_conhecido():
    _rodar("prefixo")


def test_modulo_novo_e_es5_estrito():
    src = MOD.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_modulo_antes_do_consumidor():
    assert INDEX.index("js/v4/acervo-offline.js") < INDEX.index("js/v4/takes.js")


def test_jsx_nunca_importa_caminho_inexistente():
    """A 9C removeu o guard duplicado que protegia justamente a recusa falsa:
    agora conferir e importar usam o mesmo resultado de midia.jsx."""
    corpo = TAKES_JSX.split("function takesImportarEAbrirNoSource")[1].split("\nfunction ")[0]
    assert "midiaAcharOuImportar" in corpo
    assert "app.project.importFiles" not in corpo
    assert "new File(String(proxyPath))" in corpo, "proxy inexistente nao anexa"
    corpo_abrir = TAKES_JSX.split("function takesAbrirNoSource")[1].split("\nfunction ")[0]
    assert "midiaResolver(path)" in corpo_abrir
    assert "resolvido.final" in corpo_abrir


def test_painel_liga_selo_faixa_e_gesto_de_relink():
    assert "atualizarOffline(view)" in TAKES_JS
    assert "tk-offline-selo" in TAKES_JS
    assert "tk-off-faixa" in TAKES_JS
    assert "Localizar arquivo" in TAKES_JS
    # o erro offline vira conversa com gesto, nos DOIS cliques (Source e timeline)
    assert TAKES_JS.count("tratarErroOffline(view, t, e)") >= 2
    # motor: prévia antes de gravar; aplicar leva a memória do projeto junto
    assert "acervo_relink.py" in TAKES_JS
    assert '"--exemplo"' in TAKES_JS and '"--pasta"' in TAKES_JS
    assert '"--aplicar"' in TAKES_JS and '"--memoria"' in TAKES_JS
    # decisão do editor 30/07: detectar é automático, religar é manual (prévia + ok)
    assert "Religar agora" in TAKES_JS
