# -*- coding: utf-8 -*-
"""Guarda-corpo do helper UXP que viaja no pacote (fonte em helper-uxp/fonte/, .ccx em
helper-uxp/).

PORTADO NA FASE 8 (docs/mac/PLANO-DE-CORRECAO.md) de
legado-mac-funcional/brain/tests/test_helper_uxp_pacote.py.

Por que este teste existe: o helper do speed ramp é um painel UXP SEPARADO do
painel CEP, e os dois nunca se falam diretamente — a única conversa é por
arquivos numa pasta de gatilho dentro do temp do sistema. O contrato inteiro
cabe numa string: o nome dessa pasta. Um helper de outra linha do produto
instala bonito (pasta criada, registro mesclado, painel abrindo no Premiere)
e mesmo assim NUNCA conversa com o painel, porque vigia a pasta errada: o CEP
grava o trigger, o helper olha pro outro lado, e o speed ramp simplesmente não
acontece — sem erro em tela nenhuma. Este arquivo prova que o helper que viaja
no pacote é o da linha certa.

ADAPTAÇÕES DA REFORMA (o teste é o mesmo; mudaram os endereços e UMA string):

  | legado                             | reforma                                  |
  |------------------------------------|------------------------------------------|
  | fonte do helper em `helper-uxp/`   | `helper-uxp/fonte/` (é de lá que o              |
  |                                    | `scripts/build_helper_ccx.py` monta)     |
  | `.ccx` em `helper-uxp/`            | idem — é o que `install-mac.sh` instala  |
  | ponte CEP em `extension-video/`    | `extension-vibe/js/v4/ponte.js`          |
  | pasta de gatilho `video_s1`        | **`decupa_video_bridge_v1`**             |
  | sonda velha `video-sonda-mac.ccx`  | `vibe-sonda-mac.ccx` (só citada num      |
  |                                    | aviso; nunca passa pro `--install`)      |

O sinal de troca de lado é o mais importante: hoje quem cita `video_s1` é o
`.ccx` do legado — instalar AQUELE arquivo é exatamente a armadilha que este
teste descreve (ver B8 em docs/mac/BUGS-MAC.md).
"""

import json
import re
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FONTE_HELPER = ROOT / "helper-uxp" / "fonte"            # os fontes do plugin UXP
PACOTE_HELPER = ROOT / "helper-uxp"          # onde o .ccx tem que aterrissar
PONTE_CEP = ROOT / "extension-vibe" / "js" / "v4" / "ponte.js"

ARQUIVOS_DO_PLUGIN = ("manifest.json", "index.html", "ponte-speedramp.js")
CCX_DO_HELPER = "DECUPA.VIDEO-Helper.ccx"
GATILHO_CERTO = "decupa_video_bridge_v1"
GATILHO_DE_OUTRA_LINHA = "video_s1"


def test_helper_uxp_viaja_completo_no_pacote():
    assert FONTE_HELPER.is_dir(), "helper-uxp/fonte/ não existe no pacote"

    nomes = {p.name for p in FONTE_HELPER.iterdir() if p.is_file()}
    for arquivo in ARQUIVOS_DO_PLUGIN:
        assert arquivo in nomes, (
            "helper-uxp/fonte/ precisa trazer %s solto (sem subpasta) — é o que o "
            "build_helper_ccx.py empacota na raiz do zip" % arquivo
        )
    assert (PACOTE_HELPER / CCX_DO_HELPER).is_file(), (
        "o .ccx de distribuição precisa viajar junto no pacote "
        "(helper-uxp/%s) — sem ele o passo 8 do install-mac.sh só avisa e o "
        "speed ramp fica indisponível" % CCX_DO_HELPER
    )


def test_ccx_embutido_traz_a_ponte_de_transicao_e_a_capability_atual():
    pacote = PACOTE_HELPER / CCX_DO_HELPER
    with zipfile.ZipFile(pacote) as ccx:
        ponte = ccx.read("ponte-speedramp.js").decode("utf-8")

    assert "transicao_commit.trigger" in ponte, (
        "o CCX versionado não pode ficar atrás da fonte e ignorar transições"
    )
    assert "transicao_commit_v1" in ponte, (
        "o helper empacotado precisa anunciar a capability exigida pelo CEP"
    )


def test_manifest_tem_a_identidade_do_helper_e_nao_e_addon_nativo():
    manifest = json.loads((FONTE_HELPER / "manifest.json").read_text(encoding="utf-8"))

    assert manifest["id"] == "video.decupa.premiere.helper", (
        "o id do manifest é o pluginId do registro premierepro.json e o nome da "
        "pasta instalada; se mudar, instalador e Premiere param de se enxergar"
    )
    assert manifest["version"] == "1.0.0", (
        "a versão do manifest dá nome à pasta do plugin "
        "(video.decupa.premiere.helper_1.0.0)"
    )
    assert "addon" not in manifest, (
        "o helper é JavaScript puro; a chave 'addon' indicaria um addon nativo, "
        "que é outra receita de instalação"
    )


def test_ponte_do_helper_vigia_a_pasta_de_gatilho_certa():
    fonte = (FONTE_HELPER / "ponte-speedramp.js").read_text(encoding="utf-8")

    assert re.search(r'"[^"\r\n]*' + GATILHO_CERTO + r'[^"\r\n]*"', fonte), (
        "a ponte do helper precisa citar a pasta de gatilho %s num literal JS"
        % GATILHO_CERTO
    )
    for arquivo in ARQUIVOS_DO_PLUGIN:
        conteudo = (FONTE_HELPER / arquivo).read_text(encoding="utf-8")
        assert GATILHO_DE_OUTRA_LINHA not in conteudo, (
            "%s cita a pasta de gatilho de outra linha do produto: assim "
            "o helper instala bonito e nunca conversa com o painel" % arquivo
        )


def test_ponte_do_cep_usa_a_mesma_pasta_de_gatilho_do_helper():
    cep = PONTE_CEP.read_text(encoding="utf-8")

    assert '"%s"' % GATILHO_CERTO in cep, (
        "o painel CEP mudou a pasta de gatilho do speed ramp; a ponte do helper "
        "que viaja no pacote precisa ser atualizada junto"
    )




def test_ponte_deriva_o_temp_do_sistema_e_prepara_a_pasta_no_uxp_real(tmp_path):
    """Regressão dos erros medidos no UXP real (17/08): 'Could not find an
    entry of file:///...' e 'fs.mkdirSync is not a function'. O UXP não tem
    os/process nem mkdirSync/existsSync; a ponte precisa derivar o temp do
    sistema via getTemporaryFolder().nativePath (padrão B47) e preparar a
    pasta com ancestral existente + createFolder (padrão S5)."""
    import subprocess

    ponte = FONTE_HELPER / "ponte-speedramp.js"
    harness = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");

const intervals = [];
const dirs = new Set();
const files = new Map();
dirs.add(process.argv[2].replace(/\\/g, "/"));

function entradaArquivo(p) {
  return {
    read: async () => { if (!files.has(p)) throw new Error("ausente: " + p); return files.get(p); },
    delete: async () => { files.delete(p); }
  };
}
function entradaPasta(p) {
  return {
    createFolder: async (nome) => { dirs.add(p + "/" + nome); return entradaPasta(p + "/" + nome); },
    createFile: async (nome) => ({ write: async (t) => { files.set(p + "/" + nome, String(t)); } })
  };
}

const lfs = {
  getTemporaryFolder: async () => ({
    nativePath: process.argv[2] + "/Adobe/UXP/PluginsStorage/PPRO/26/Developer/video.decupa.premiere.helper/PluginData"
  }),
  getEntryWithUrl: async (url) => {
    const p = url.replace(/^file:\//, "");
    if (files.has(p)) return entradaArquivo(p);
    if (dirs.has(p)) return entradaPasta(p);
    throw new Error("Could not find an entry of 'file:///" + p + "'");
  }
};

// superfície fs medida no UXP (S1): sem existsSync/mkdirSync/statSync.
const fsFake = {
  readFileSync: (p) => { if (!files.has(p)) throw new Error("ausente: " + p); return files.get(p); },
  writeFileSync: (p, t) => { files.set(p, String(t)); },
  lstatSync: (p) => { if (!files.has(p) && !dirs.has(p)) throw new Error("ausente: " + p); },
  readdirSync: () => [],
  unlinkSync: () => { throw new Error("B14: nao apaga"); }
};

function mockRequire(nome) {
  if (nome === "process") return {env:{}};
  if (nome === "os") return {};
  if (nome === "fs") return fsFake;
  if (nome === "uxp") return {storage:{localFileSystem:lfs}};
  if (nome === "premierepro") return {Project:{getActiveProject: async () => null}};
  throw new Error("modulo inesperado: " + nome);
}

const contexto = {
  document:{getElementById:() => null}, console, require:mockRequire,
  Promise, JSON, Object, Array, Number, String, Boolean, Error, Math, Date, RegExp,
  Set, Map,
  setTimeout:() => 0, setInterval:(fn) => { intervals.push(fn); return intervals.length; }
};
vm.createContext(contexto);
vm.runInContext(fsReal.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});

(async () => {
  intervals[0]();
  await new Promise((r) => setTimeout(r, 100));
  const temp = process.argv[2].replace(/\\/g, "/");
  assert.ok(dirs.has(temp + "/decupa_video_bridge_v1"),
    "a ponte precisa criar decupa_video_bridge_v1 na raiz derivada do temp do sistema");
  const heartbeat = [...files.keys()].find((k) => k.endsWith("speed_ramp_helper_heartbeat.json"));
  assert.ok(heartbeat, "o heartbeat precisa ser gravado no UXP real");
  assert.strictEqual(heartbeat.indexOf(temp + "/decupa_video_bridge_v1/"), 0,
    "o heartbeat precisa morar na pasta derivada, nao no fallback C:/");
  assert.strictEqual(JSON.parse(files.get(heartbeat)).pronto, true);
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
"""
    subprocess.run(
        ["node", "-e", harness, str(ponte), str(tmp_path)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
