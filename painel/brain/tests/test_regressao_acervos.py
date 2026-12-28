# -*- coding: utf-8 -*-
"""NÃO-REGRESSÃO da leva de acervos/biblioteca (d96ad8b..8846d10).

Este arquivo não testa a feature nova — testa o que JÁ EXISTIA e não pode ter
mudado: decupar sem nome de acervo, reclassificar, reorganizar, montar com um
acervo só, adotar/copiar uma pasta legada, o gate de proxies e a grade.

A regra que amarra tudo: SEM nome de acervo, o sistema tem que se comportar
byte a byte como antes — arquivo `DECUPADO_OURO_manifest.json`, ponteiro
`decupagens.movimento`, sequência `DECUPADO_OURO`.
"""
import json
import os
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"
FLUXO_JS = V4 / "fluxo.js"
TAKES_JS = V4 / "takes.js"
COLETAR_JSX = RAIZ / "jsx" / "coletar.jsx"


# ===========================================================================
# FLUXO 1 — decupar SEM nome de acervo
# ===========================================================================

def test_sem_nome_de_acervo_o_prefixo_continua_decupado_ouro():
    """O invariante declarado dos planos. ~29 arquivos citam esse literal."""
    from brain import decupar_pipeline as P

    for vazio in ("", None):
        assert P._prefixo_saida("DECUPADO_OURO", vazio, {}) == "DECUPADO_OURO"
        assert P._prefixo_saida("DECUPADO_OURO", vazio, {"X": "ACERVO_x_manifest.json"}) \
            == "DECUPADO_OURO"
    # e o nome do manifesto/XML sai do prefixo, então o literal se mantém
    assert P._prefixo_saida("DECUPADO_OURO", "", {}) + "_manifest.json" \
        == "DECUPADO_OURO_manifest.json"


def test_prefixo_de_outro_slot_nunca_vira_acervo():
    """O Modo Livre (LIVRE_SELECAO) não pode ser sequestrado pela nomeação."""
    from brain import decupar_pipeline as P

    assert P._prefixo_saida("LIVRE_SELECAO", "Formatura", {}) == "LIVRE_SELECAO"
    assert P._prefixo_saida("DECUPADO_FALA", "Formatura", {}) == "DECUPADO_FALA"


def test_sem_acervo_o_ponteiro_gravado_e_decupagens_movimento(tmp_path):
    """Projeto que nunca ouviu falar de acervo continua com o ponteiro de sempre,
    relativo (pasta auto-contida) e com a identidade carimbada."""
    from brain import decupar_pipeline as P

    man = tmp_path / "DECUPADO_OURO_manifest.json"
    man.write_text("{}", encoding="utf-8")

    P._registrar_memoria(str(tmp_path), "movimento", str(man),
                         {"id": "p1", "donoNome": "Casamento.prproj"})

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["decupagens"]["movimento"] == "DECUPADO_OURO_manifest.json"
    assert mem["identidade"]["id"] == "p1"
    assert "acervos" not in mem          # o mapa novo não nasce sem ser pedido


def test_migrar_nao_toca_em_projeto_que_ja_tem_mapa(tmp_path):
    """Idempotência: montar duas vezes não pode reescrever/duplicar o mapa."""
    from brain import acervos as ACV

    vp = tmp_path / "vibe_projeto.json"
    vp.write_text(json.dumps({
        "versao": 1,
        "acervos": {"Formatura": "ACERVO_formatura_manifest.json"},
        "decupagens": {"movimento": "ACERVO_formatura_manifest.json"},
    }), encoding="utf-8")
    antes = vp.read_text(encoding="utf-8")

    assert ACV.migrar(str(tmp_path), nome_projeto="Outro") is False
    assert vp.read_text(encoding="utf-8") == antes


def test_migrar_ignora_projeto_sem_decupagem(tmp_path):
    """Projeto recém-criado (sem ponteiro) não pode ganhar um mapa fantasma."""
    from brain import acervos as ACV

    vp = tmp_path / "vibe_projeto.json"
    vp.write_text(json.dumps({"versao": 1, "decupagens": {}}), encoding="utf-8")

    assert ACV.migrar(str(tmp_path)) is False
    assert "acervos" not in json.loads(vp.read_text(encoding="utf-8"))


def test_fundir_com_acervo_vazio_devolve_a_decupagem_nova_intacta():
    """`somar` num acervo sem conteúdo == `refazer`: nada do novo pode se perder."""
    from brain import acervos as ACV

    novo = {"takes": [{"src": "A"}], "originais": {"A": "F:/x/A.mov"},
            "sequencia": {"fps": 30}, "resolucoes": {"F:/x/A.mov": [1920, 1080]}}
    out, pulados = ACV.fundir({}, novo)

    assert out["takes"] == novo["takes"]
    assert out["originais"] == novo["originais"]
    assert pulados == []


# ===========================================================================
# FLUXO 4 — reclassificar / reorganizar
# ===========================================================================

def test_nome_da_sequencia_de_reclass_no_caso_legado_e_o_de_sempre():
    """Antes era o literal "DECUPADO_OURO_RECLASS". Derivar não pode mudá-lo."""
    from brain import reclassificar as R

    assert R.seq_nome_reclass(None) == "DECUPADO_OURO_RECLASS"
    assert R.seq_nome_reclass("") == "DECUPADO_OURO_RECLASS"
    assert R.seq_nome_reclass("DECUPADO_OURO_manifest.json") == "DECUPADO_OURO_RECLASS"
    assert R.seq_nome_reclass(r"C:\proj\_decupar\DECUPADO_OURO_manifest.json") \
        == "DECUPADO_OURO_RECLASS"
    assert R.seq_nome_reclass("/mnt/p/DECUPADO_OURO_manifest.json") \
        == "DECUPADO_OURO_RECLASS"


def _man_legado(orig_dir, srcs):
    return {
        "sequencia": {"fps": 29.97, "w": 1920, "h": 1080},
        "originais_dir": orig_dir,
        "originais": {s: orig_dir + "/" + s + ".mov" for s in srcs},
        "resolucoes": {orig_dir + "/" + s + ".mov": [1920, 1080] for s in srcs},
        "takes": [{"src": s, "in": 0.0, "out": 2.0, "pilha": "ouro", "score": 0.9}
                  for s in srcs],
        "lixo": [],
    }


def test_reorganizar_xml_legado_carrega_o_nome_de_sequencia_de_sempre(tmp_path):
    """Ponta a ponta: o XML de reclassificação de um projeto sem acervo tem que
    sair com a sequência DECUPADO_OURO_RECLASS, como antes de 6db0635."""
    from brain import reclassificar as R

    man_path = tmp_path / "DECUPADO_OURO_manifest.json"
    man = _man_legado("F:/evento", ["C0001", "C0002"])
    man_path.write_text(json.dumps(man), encoding="utf-8")
    saida = tmp_path / "DECUPADO_OURO_RECLASS.xml"

    R.reorganizar_xml(man, str(saida), "cronologica", manifest_path=str(man_path))

    xml = saida.read_text(encoding="utf-8")
    assert "DECUPADO_OURO_RECLASS" in xml
    assert "ACERVO_" not in xml


def test_reorganizar_xml_sem_manifest_path_nao_quebra(tmp_path):
    """Chamador antigo (3 argumentos) continua válido — o 4º é opcional."""
    from brain import reclassificar as R

    saida = tmp_path / "out.xml"
    R.reorganizar_xml(_man_legado("F:/evento", ["C0001"]), str(saida), "cronologica")
    assert "DECUPADO_OURO_RECLASS" in saida.read_text(encoding="utf-8")


# ===========================================================================
# FLUXO 9 — resolução de original por extensão real (brain/formatos.py)
# ===========================================================================

def test_sem_nada_no_disco_a_resposta_continua_sendo_mov(tmp_path):
    """Manifesto legado sem `originais` e sem disco: comportamento IDÊNTICO ao
    chute antigo. É o que garante que nenhum projeto arquivado mudou de rumo."""
    from brain import formatos as FMT

    FMT.limpar_cache()
    assert FMT.nome_original(str(tmp_path / "nao_existe"), "C0001") == "C0001.MOV"
    assert FMT.nome_original("", "C0001") == "C0001.MOV"
    assert FMT.nome_original(None, "C0001") == "C0001.MOV"
    assert FMT.nome_original(str(tmp_path), "") == ".MOV"


def test_projeto_que_realmente_e_mov_nao_muda_de_extensao(tmp_path):
    """A regressão que mais assusta: material .MOV que passa a resolver pro .mp4
    do proxy ao lado. A ordem de EXTENSOES_VIDEO põe .mov primeiro."""
    from brain import formatos as FMT

    (tmp_path / "C0001.MOV").write_bytes(b"x")
    (tmp_path / "C0001.mp4").write_bytes(b"x")
    FMT.limpar_cache()

    assert FMT.nome_original(str(tmp_path), "C0001") == "C0001.MOV"


def test_material_mp4_para_de_entrar_offline(tmp_path):
    """O motivo da mudança (d96ad8b): antes virava C0001.MOV, que não existe."""
    from brain import formatos as FMT

    (tmp_path / "C0001.MP4").write_bytes(b"x")
    FMT.limpar_cache()

    assert FMT.nome_original(str(tmp_path), "C0001") == "C0001.MP4"


def test_o_dicionario_originais_continua_mandando(tmp_path):
    """`formatos` é SÓ o fallback: quem tem o mapa não pode nem tocar no disco."""
    from brain import reorganizar as REORG

    (tmp_path / "C0001.mp4").write_bytes(b"x")     # isca: existe e não deve vencer
    man = {"originais": {"C0001": "G:/mestre/C0001.mov"},
           "originais_dir": str(tmp_path)}

    assert REORG._orig_path(man, "C0001") == "G:/mestre/C0001.mov"


def test_fallback_do_reorganizar_sem_disco_e_o_de_antes(tmp_path):
    from brain import formatos as FMT
    from brain import reorganizar as REORG

    FMT.limpar_cache()
    man = {"originais": {}, "originais_dir": str(tmp_path / "sumiu")}
    assert REORG._orig_path(man, "C0001").replace("\\", "/").endswith("/C0001.MOV")


def test_fallback_do_autofill_sem_disco_e_o_de_antes():
    from brain import formatos as FMT
    from brain.editar import autofill as AF

    FMT.limpar_cache()
    assert AF._full_path("C0001", {}, "Z:/pasta/inexistente") \
        == "Z:/pasta/inexistente/C0001.MOV"
    # sem originais_dir o comportamento também é o antigo: devolve o src cru
    assert AF._full_path("C0001", {}, "") == "C0001"


def test_indice_de_pasta_nao_derruba_montagem_com_drive_desconectado():
    """`nome_original` é chamado por take: uma OSError ali derrubaria a montagem
    inteira. Tem que cair no legado, calada."""
    from brain import formatos as FMT

    FMT.limpar_cache()
    assert FMT.nome_original("\\\\servidor-que-nao-existe\\share", "C0001") == "C0001.MOV"


# ===========================================================================
# FLUXO 5 — montar com UM acervo só
# ===========================================================================

def test_um_manifesto_so_e_identico_ao_pool_movimento_direto(tmp_path):
    """`_pool_de_acervos` com um caminho tem que ser indistinguível do caminho
    inline que existia antes de 7dcdc67, inclusive nas resoluções e na sequência."""
    from brain.editar import diretor as D

    p = tmp_path / "DECUPADO_OURO_manifest.json"
    man = _man_legado("F:/evento", ["C0001", "C0002", "C0003"])
    p.write_text(json.dumps(man), encoding="utf-8")

    pool, res, seqs = D._pool_de_acervos([str(p)])

    lido = json.loads(p.read_text(encoding="utf-8"))
    D._enriquecer_hora_gravacao(lido)
    esp_pool, esp_res = D.pool_movimento(lido, pilhas=("ouro", "variacao", "duvida"))
    assert pool == esp_pool
    assert res == esp_res
    assert seqs == [man["sequencia"]]


def test_manifesto_torto_com_sequencia_que_nao_e_dict_nao_derruba(tmp_path):
    """A leitura de fps entrou no caminho de TODA montagem. Manifesto antigo com
    `sequencia` estranha não pode virar TypeError no meio do trabalho dele."""
    from brain.editar import diretor as D

    p = tmp_path / "DECUPADO_OURO_manifest.json"
    man = _man_legado("F:/evento", ["C0001"])
    man["sequencia"] = "29.97"        # string, não dict
    p.write_text(json.dumps(man), encoding="utf-8")

    pool, _, seqs = D._pool_de_acervos([str(p)])
    assert len(pool) == 1
    assert seqs == ["29.97"]          # segue subindo; o filtro isinstance é lá na frente


def test_seq_mans_filtra_o_que_nao_e_dict_antes_de_virar_formato():
    """Antes, um manifesto sem `sequencia` empurrava None pra lista. O filtro
    `isinstance(s, dict)` no main é o que segurava — e continua lá."""
    src = (RAIZ / "brain" / "editar" / "diretor.py").read_text(encoding="utf-8")
    assert "[s for s in seq_mans if isinstance(s, dict)]" in src


def test_aviso_de_fps_nao_dispara_em_montagem_de_um_acervo(tmp_path, capsys):
    """Aviso novo em montagem antiga = ruído que ele vai aprender a ignorar."""
    from brain.editar import diretor as D

    p = tmp_path / "DECUPADO_OURO_manifest.json"
    p.write_text(json.dumps(_man_legado("F:/evento", ["C0001", "C0002"])),
                 encoding="utf-8")

    D._pool_de_acervos([str(p)])
    assert "AVISO" not in capsys.readouterr().out


def test_join_orig_legado_bate_com_o_chute_antigo():
    from brain import formatos as FMT
    from brain.editar import diretor as D

    FMT.limpar_cache()
    assert D._join_orig("Z:/pasta/inexistente", "C0001") == "Z:/pasta/inexistente/C0001.MOV"
    assert D._join_orig("", "C0001") == "C0001.MOV"
    assert D._join_orig("Z:/nada", "C0001", ".mxf") == "Z:/nada/C0001.mxf"


# ===========================================================================
# FLUXOS 2/3/6/7/8 — fiação do painel (ES5 no CEP: guarda estática)
# ===========================================================================

def test_unificar_tem_um_chamador_so_e_ele_passa_a_lista_de_fontes():
    """Assinatura mudou p/ multi-evento (spec 2026-07-20-eventos-na-aba-takes):
    unificar(fontesMov, pastaFala, fala) = 3 args. Chamador esquecido na assinatura
    velha = grade de takes cinza. O invariante segue: UM chamador só."""
    src = TAKES_JS.read_text(encoding="utf-8")
    chamadas = re.findall(r"[^.\w]unificar\s*\(([^;]*?)\)\s*;", src)
    assert len(chamadas) == 1, chamadas
    # vírgulas de TOPO (as de dentro de pastaDoManifest(...) não contam)
    prof, virgulas = 0, 0
    for ch in chamadas[0]:
        if ch == "(":
            prof += 1
        elif ch == ")":
            prof -= 1
        elif ch == "," and prof == 0:
            virgulas += 1
    assert virgulas == 2, "unificar tem que receber 3 argumentos (fontesMov, pastaFala, fala): " + chamadas[0]




def test_gate_de_proxies_da_decupagem_recebe_manifesto_de_coleta():
    """A renomeação só vale se cada ponta receber o formato certo. Os 3 pontos da
    decupagem passam `manifest` (o da coleta, com .clipes) — não o da decupagem."""
    src = FLUXO_JS.read_text(encoding="utf-8")
    assert src.count("anexarProxiesDaColeta(manifest)") == 3
    assert "anexarProxiesDaColeta(entrega" not in src
    assert "anexarProxiesDaColeta(resumo" not in src


def test_importar_decupado_com_dois_argumentos_continua_caindo_no_dia():
    """Chamada antiga (xml, ativar): `nomeBin` chega undefined e NÃO pode virar a
    string "undefined" como nome de bin."""
    src = COLETAR_JSX.read_text(encoding="utf-8")
    corpo = src[src.index("$.global.importarDecupado"):]
    assert 'String(nomeBin || "")' in corpo
    assert "if (!rotulo) {" in corpo
    assert "getFullYear()" in corpo


def test_so_a_importacao_de_acervo_manda_nome_de_bin():
    """Todo caminho de decupagem/adoção continua com 2 argumentos = sub-bin do dia."""
    src = PONTE_JS.read_text(encoding="utf-8") + FLUXO_JS.read_text(encoding="utf-8")
    # a CHAMADA do acervo usa `xmlPath`; a DECLARAÇÃO da função usa `xml` — filtrar
    # por xmlPath isola a chamada (o rótulo da bin agora é `nomeBin`, saneado no 2.5)
    tres_args = [c for c in re.findall(r"importarXml\(\s*[^;()]*?,[^;()]*?,[^;()]*?\)", src)
                 if "xmlPath" in c]
    assert len(tres_args) == 1, tres_args
    assert "xmlPath, false, nomeBin" in tres_args[0]  # e é a importação de acervo, com bin saneada


def test_adocao_le_a_pasta_de_destino_antes_E_depois_de_copiar():
    """Ordem load-bearing, agora com DUAS leituras (item 1.6, 20/jul).

    A de DEPOIS é a original: sem ela o ponteiro `decupagens.movimento` nunca
    seria gravado numa adoção pra pasta nova, e a decupagem adotada sumiria da
    UI. A de ANTES é o conserto: sem a foto do destino, a varredura pós-cópia
    mistura o que chegou com o que já era do projeto — o ativo virava um acervo
    pré-existente, o resumo somava takes alheios e a colisão de nome passava
    batida.

    Este teste é a ORDEM. O comportamento está em test_adocao_com_acervo.py."""
    src = PONTE_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function adotarDecupagem"):src.index("//  MOCKS de dev")]
    copia = corpo.index("copiarArvore(pastaOrigem, destino")
    foto = corpo.index("var movsAntes = manifestosDeMovimento(destino)")
    depois = corpo.index("var movsDestino = manifestosDeMovimento(destino)")
    assert foto < copia, "a foto do destino tem que vir ANTES da cópia"
    assert copia < depois, "a leitura do resultado tem que vir DEPOIS da cópia"
    # e o que chegou é a DIFERENÇA entre as duas, não a pasta inteira
    assert "jaTinha[movsDestino[iN]]" in corpo, \
        "o ativo/resumo voltaram a sair da varredura inteira do destino"


def test_base_da_decupagem_cai_em_decupado_ouro_sem_ponteiro():
    """Projeto sem memória/sem ponteiro: as duas gêmeas voltam ao literal antigo."""
    for arq, fn in ((FLUXO_JS, "baseDecupagem"), (TAKES_JS, "baseMovimento")):
        src = arq.read_text(encoding="utf-8")
        corpo = src[src.index("function " + fn):]
        corpo = corpo[:corpo.index("\n  }") + 4]
        assert 'return "DECUPADO_OURO";' in corpo, fn
        assert "catch (e)" in corpo, fn + " tem que engolir memória ilegível"


def test_fala_nunca_deriva_do_ponteiro_de_movimento():
    """A fala tem UM manifesto por projeto; derivá-la do acervo ativo apontaria
    o XML da fala pro arquivo de movimento."""
    src = FLUXO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function baseDecupagem"):]
    corpo = corpo[:corpo.index("\n  }") + 4]
    assert 'if (tipoDec === "fala") { return "DECUPADO_FALA"; }' in corpo


def test_grade_na_batida_continua_sendo_o_botao_principal():
    """d5c9242 reviveu o modo manual DENTRO de renderAddGrade. O caminho de
    sempre (assistente) tem que continuar primeiro e ser o CTA."""
    src = FLUXO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function renderAddGrade"):src.index("function abrirAssistenteGrade")]
    assert corpo.index('ui.botao("Grade na batida"') < corpo.index("renderGradeManual()")
    assert "cta: true" in corpo.split("renderGradeManual()")[0]
    assert "abrirAssistenteGrade(null)" in corpo
    # o manual nasce FECHADO — não pode roubar a tela de quem sempre usou o assistente
    assert 'manual.className = "fx-manual hidden"' in corpo


def test_modo_manual_da_grade_nao_derruba_a_tela_de_montar():
    """renderGradeManual() é chamada sem try/catch dentro de renderAddGrade: se
    ela levantar, a aba Montar inteira some. Esta guarda trava o que ela pode
    tocar — tudo com queda — pra a falha não nascer de um `mont.mem` ausente."""
    src = FLUXO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function renderGradeManual"):src.index("// Gate de API nativa")]
    assert "(mont && mont.mem && mont.mem.config) || {}" in corpo


def test_grade_manual_com_duracao_digitada_em_branco_nao_vai_ao_horizonte():
    """Mesma armadilha que o fix M1 matou em regioes(): 'digitada' sem número
    fazia a grade nascer até +5 min."""
    src = FLUXO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function extraGradeManual"):src.index("VIBE.gradeManual")]
    assert 'if (modo === "digitada" && !(seg > 0)) { modo = "proxima"; seg = 0; }' in corpo


# ===========================================================================
# FLUXO 2 — adoção/cópia levando todos os acervos (execução real no node)
# ===========================================================================

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];
function norm(p) { return String(p).replace(/\\/g, "/").replace(/\/+$/, ""); }
const files = {}, dirs = {};
const fakeFs = {
  mkdirSync: function () {},
  existsSync: function (p) {
    p = norm(p);
    return Object.prototype.hasOwnProperty.call(files, p) ||
           Object.prototype.hasOwnProperty.call(dirs, p);
  },
  writeFileSync: function (p, d) { files[norm(p)] = String(d); },
  readFileSync: function (p) {
    p = norm(p);
    if (!Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return files[p];
  },
  copyFileSync: function () {}, renameSync: function () {}, unlinkSync: function () {},
  rmSync: function () {},
  readdirSync: function (p) {
    p = norm(p);
    if (!Object.prototype.hasOwnProperty.call(dirs, p)) { throw new Error("ENOENT " + p); }
    return dirs[p].slice();
  },
  statSync: function (p) {
    p = norm(p);
    const ehDir = Object.prototype.hasOwnProperty.call(dirs, p);
    if (!ehDir && !Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return { isDirectory: function () { return ehDir; },
      mtime: { getTime: function () { return 1700000000000; } }, size: 1 };
  }
};
const lsStore = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem: function (k, v) { lsStore[k] = String(v); },
  removeItem: function (k) { delete lsStore[k]; },
  key: function (i) { return Object.keys(lsStore)[i] || null; },
  get length() { return Object.keys(lsStore).length; }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/g, "/"); }
const VIBE = {
  env: {fs: fakeFs, path: {}, isCEP: true, isMac: false,
    cep: {evalScript: function (s, cb) { setTimeout(function () { cb("__lixo__"); }, 1); }},
    join: join, os: {homedir: function () { return "C:/Users/dev"; }},
    dirname: function (p) { return norm(p).replace(/\/[^\/]+$/, ""); }},
  config: {TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
    PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]},
  estado: {dados: function () { return {}; }, patch: function () {}, definirProjeto: function () {}}
};
const window = {
  VIBE: VIBE, localStorage: localStorage,
  cep_node: {require: function () { return {execFileSync: function () { return "python\n"; },
    spawn: function () { throw new Error("sem spawn no teste"); }, exec: function () {},
    execSync: function () { return ""; }}; }},
  addEventListener: function () {}, confirm: function () { return true; }
};
window.window = window;
globalThis.window = window;
globalThis.localStorage = localStorage;
vm.runInThisContext(fsReal.readFileSync(pontePath, "utf8"), {filename: pontePath});
const ponte = VIBE.ponte;
"""


def _node(corpo):
    r = subprocess.run(["node", "-e", HARNESS + corpo, str(PONTE_JS)],
                       cwd=str(RAIZ), capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def test_pasta_legada_pura_continua_achando_so_o_decupado_ouro():
    """Projeto de antes dos acervos: o varredor tem que devolver exatamente o
    literal de sempre — nem a mais, nem a menos."""
    _node(r"""
const P = "C:/proj/_decupar";
dirs[P] = ["DECUPADO_OURO_manifest.json", "DECUPADO_OURO.xml",
           "DECUPADO_FALA_manifest.json", "vibe_projeto.json", "sprites"];
files[P + "/DECUPADO_OURO_manifest.json"] = "{}";
assert.deepStrictEqual(ponte.manifestosDeMovimento(P), ["DECUPADO_OURO_manifest.json"]);
""")


def test_varredor_poe_o_legado_primeiro_e_os_acervos_em_ordem_estavel():
    """O ponteiro do ativo é o ÚLTIMO da lista; ordem instável = ativo sorteado
    a cada adoção."""
    _node(r"""
const P = "C:/proj/_decupar";
dirs[P] = ["ACERVO_zulu_manifest.json", "DECUPADO_OURO_manifest.json",
           "ACERVO_alfa_manifest.json", "ACERVO_alfa.xml", "leiame.txt"];
files[P + "/DECUPADO_OURO_manifest.json"] = "{}";
assert.deepStrictEqual(ponte.manifestosDeMovimento(P), [
  "DECUPADO_OURO_manifest.json", "ACERVO_alfa_manifest.json", "ACERVO_zulu_manifest.json"]);
""")


def test_varredor_nao_confunde_manifesto_de_fala_nem_arquivo_parecido():
    _node(r"""
const P = "C:/proj/_decupar";
dirs[P] = ["DECUPADO_FALA_manifest.json", "ACERVO__manifest.json",
           "ACERVO_x_manifest.json.bak", "acervo_y_manifest.json",
           "ACERVO_y_manifest.json"];
assert.deepStrictEqual(ponte.manifestosDeMovimento(P),
  ["ACERVO_y_manifest.json", "acervo_y_manifest.json"].sort());
""")


def test_pasta_inacessivel_nao_derruba_a_adocao():
    """Drive desconectado no meio da adoção: lista vazia, não exceção."""
    _node(r"""
assert.deepStrictEqual(ponte.manifestosDeMovimento("Z:/sumiu"), []);
""")
