# -*- coding: utf-8 -*-
"""FALAS — o livro de falas (`brain/falas/livro.py`): ler/gravar sob trava,
publicar, marcar, decidir, reordenar, manifesto efetivo, roteiro, sincronizar,
migração única de fora/cortada e CLI. Spec 2026-08-26 D1/D4/D7/D10, §5."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from brain import acervos
from brain.falas import ids, livro

RAIZ = Path(__file__).resolve().parents[2]
FIX = RAIZ / "brain" / "tests" / "fixtures" / "falas"


def _copiar_lote(tmp_path, nome="manifesto_lote.json", destino="DECUPADO_FALA_manifest.json"):
    lote = tmp_path / "lotes" / "2026-08-26T14-02"
    lote.mkdir(parents=True, exist_ok=True)
    man = lote / destino
    shutil.copy(FIX / nome, man)
    trd = lote / "analise_fala" / "transcripts"
    trd.mkdir(parents=True, exist_ok=True)
    shutil.copy(FIX / "C0001.vad.json", trd / "C0001.vad.json")
    return man


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


# ------------------------------------------------------------- ler / gravar
def test_ler_sem_arquivo_devolve_livro_vazio(tmp_path):
    l = livro.ler(tmp_path)
    assert l["schema"] == 1
    assert l["entradas"] == {}
    assert l["decisoes"] == {"trechos": {}, "pessoas": {}, "orfas": []}
    assert not (tmp_path / "falas").exists(), "ler nunca cria nada"


def test_publicar_cria_entrada_lote_com_impressao_e_fontes(tmp_path):
    man = _copiar_lote(tmp_path)
    eid = livro.publicar(tmp_path, "lote", str(man), lote="2026-08-26T14-02", rotulo="evento · fila")
    assert eid == "lote:2026-08-26T14-02"
    l = livro.ler(tmp_path)
    ent = l["entradas"][eid]
    assert ent["estado"] == "ok" and ent["erro"] == ""
    assert ent["rotulo"] == "evento · fila"
    assert ent["impressao"] and len(ent["impressao"]) <= 8
    assert ent["manifesto"].replace("\\", "/") == str(man).replace("\\", "/")
    assert ent["pastaAnalise"].endswith("analise_fala")
    fontes = ent["fontes"]
    assert set(fontes) == {ids.fonte_id("G:/evento exemplo/1/C0001.MP4"),
                           ids.fonte_id("G:/evento exemplo/narra/ABERTURA.wav")}
    for f in fontes.values():
        assert f["estado"] == "ok" and f["arquivo"] and f["midia"] in ("video", "audio")
    assert l["versao"] == 1
    assert (tmp_path / "falas" / "livro.json").exists()


def test_publicar_mesma_entrada_atualiza_e_sobe_versao(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1", rotulo="primeiro")
    v1 = livro.ler(tmp_path)["versao"]
    livro.publicar(tmp_path, "lote", str(man), lote="L1", rotulo="segundo")
    l = livro.ler(tmp_path)
    assert len(l["entradas"]) == 1
    assert l["entradas"]["lote:L1"]["rotulo"] == "segundo"
    assert l["versao"] == v1 + 1


def test_gravar_e_atomico_com_bak(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    p = livro.caminho(tmp_path)
    assert not os.path.exists(p + ".bak")
    livro.publicar(tmp_path, "lote", str(man), lote="L2")
    assert os.path.exists(p + ".bak")
    assert not [x for x in os.listdir(os.path.dirname(p)) if ".tmp" in x], "sem tmp sobrando"
    assert len(json.loads(Path(p + ".bak").read_text(encoding="utf-8"))["entradas"]) == 1


def test_bak_vale_quando_o_principal_quebrou(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    livro.publicar(tmp_path, "lote", str(man), lote="L2")
    Path(livro.caminho(tmp_path)).write_text("{ quebrado", encoding="utf-8")
    assert "lote:L1" in livro.ler(tmp_path)["entradas"]


def test_escrita_usa_a_trava(tmp_path, monkeypatch):
    chamadas = []

    def falsa(mp, fn):
        chamadas.append(mp)
        return fn()

    monkeypatch.setattr(acervos, "com_trava", falsa)
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    livro.decidir(tmp_path, "x.y.0", {"escolhido": True}, ref={"in": 0, "out": 1, "texto": ""})
    assert chamadas and all(c == livro.caminho(tmp_path) for c in chamadas)
    assert acervos.com_trava is falsa


def test_com_trava_e_o_alias_publico_da_trava_de_acervos():
    assert acervos.com_trava is acervos._com_trava


def test_dois_processos_nao_perdem_update(tmp_path):
    man = _copiar_lote(tmp_path)
    codigo = ("import sys; sys.path.insert(0, %r); from brain.falas import livro; "
              "livro.marcar(sys.argv[1], sys.argv[2], ['G:/x/%%s.MOV' %% sys.argv[2]], 'na_fila')"
              % str(RAIZ))
    procs = [subprocess.Popen([sys.executable, "-c", codigo, str(tmp_path), "L%d" % i],
                              cwd=RAIZ) for i in range(4)]
    for pr in procs:
        assert pr.wait(timeout=60) == 0
    l = livro.ler(tmp_path)
    assert set(l["entradas"]) == {"lote:L0", "lote:L1", "lote:L2", "lote:L3"}
    assert not os.path.exists(livro.caminho(tmp_path) + ".lock")


# --------------------------------------------------------- marcar / decidir
def test_marcar_na_fila_e_publicar_depois(tmp_path):
    man = _copiar_lote(tmp_path)
    arquivos = ["G:/evento exemplo/1/C0001.MP4", "G:/evento exemplo/narra/ABERTURA.wav"]
    eid = livro.marcar(tmp_path, "L1", arquivos, "na_fila", rotulo="fila 26/08")
    ent = livro.ler(tmp_path)["entradas"][eid]
    assert ent["estado"] == "na_fila" and ent["manifesto"] == "" and ent["impressao"] == ""
    assert all(f["estado"] == "na_fila" for f in ent["fontes"].values())
    assert len(ent["fontes"]) == 2
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    ent = livro.ler(tmp_path)["entradas"][eid]
    assert ent["estado"] == "ok" and ent["rotulo"] == "fila 26/08"
    assert all(f["estado"] == "ok" for f in ent["fontes"].values())
    livro.marcar(tmp_path, "L1", arquivos, "erro", erro="Narrativa não instalada")
    ent = livro.ler(tmp_path)["entradas"][eid]
    assert ent["estado"] == "erro" and ent["erro"] == "Narrativa não instalada"
    assert ent["manifesto"], "marcar erro não apaga o manifesto publicado"


def test_decidir_faz_merge_raso_por_chave(tmp_path):
    ref = {"in": 12.0, "out": 25.4, "texto": "x"}
    livro.decidir(tmp_path, "a.b.0", {"escolhido": True, "ordem": 3}, ref=ref)
    livro.decidir(tmp_path, "a.b.0", {"palavrasFora": [{"i": 3, "word": "éé", "start": 12.3}]}, ref=ref)
    d = livro.ler(tmp_path)["decisoes"]["trechos"]["a.b.0"]
    assert d["escolhido"] is True and d["ordem"] == 3
    assert d["palavrasFora"] == [{"i": 3, "word": "éé", "start": 12.3}]
    assert d["ref"] == ref and d["atualizadoEm"]
    livro.decidir(tmp_path, "a.b.0", {"escolhido": False}, ref=ref)
    d = livro.ler(tmp_path)["decisoes"]["trechos"]["a.b.0"]
    assert d["escolhido"] is False and d["ordem"] is None
    assert d["palavrasFora"], "desescolher não apaga os riscos"
    livro.decidir(tmp_path, "a.b.0", {"folgaIn": 9, "folgaOut": -0.26, "lixo": 1}, ref=ref)
    d = livro.ler(tmp_path)["decisoes"]["trechos"]["a.b.0"]
    assert d["folgaIn"] == 2.0 and d["folgaOut"] == -0.3 and "lixo" not in d


def test_reordenar_grava_ordem_e_renomear_pessoa(tmp_path):
    ref = {"in": 0, "out": 1, "texto": ""}
    for tid in ("a.b.0", "a.c.0", "a.d.0"):
        livro.decidir(tmp_path, tid, {"escolhido": True}, ref=ref)
    livro.reordenar(tmp_path, ["a.d.0", "a.b.0", "a.c.0"])
    dec = livro.ler(tmp_path)["decisoes"]["trechos"]
    assert [dec[t]["ordem"] for t in ("a.d.0", "a.b.0", "a.c.0")] == [0, 1, 2]
    livro.renomear_pessoa(tmp_path, "abc::SPEAKER_00", "Noiva")
    assert livro.ler(tmp_path)["decisoes"]["pessoas"]["abc::SPEAKER_00"] == {"nome": "Noiva"}
    livro.renomear_pessoa(tmp_path, "abc::SPEAKER_00", "  ")
    assert "abc::SPEAKER_00" not in livro.ler(tmp_path)["decisoes"]["pessoas"]


def test_decidir_lote_e_uma_transacao(tmp_path):
    ref = {"in": 0, "out": 1, "texto": ""}
    livro.decidir_lote(tmp_path, [{"id": "a.b.0", "patch": {"escolhido": True}, "ref": ref},
                                  {"id": "a.c.0", "patch": {"favorito": True}, "ref": ref}])
    l = livro.ler(tmp_path)
    assert l["versao"] == 1
    assert l["decisoes"]["trechos"]["a.b.0"]["escolhido"] and l["decisoes"]["trechos"]["a.c.0"]["favorito"]


# ------------------------------------------------- manifesto efetivo / roteiro
def test_manifesto_efetivo_tem_o_shape_do_lote_com_decisoes_aplicadas(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    lista = livro.trechos(tmp_path)
    t0 = lista[0]
    livro.decidir(tmp_path, t0["id"], {"palavrasFora": [{"i": 5, "word": "éé", "start": t0["palavras"][5]["start"]}],
                                       "pausasCortadas": [dict(t0["pausas"][0])], "escolhido": True, "ordem": 0})
    original = json.loads(man.read_text(encoding="utf-8"))
    ef = livro.manifesto_efetivo(tmp_path)
    for chave in original:
        assert chave in ef, chave
    assert len(ef["takes"]) == 6
    take = ef["takes"][0]
    assert take["trecho_id"] == t0["id"] and take["escolhido"] is True and take["ordem"] == 0
    assert take["palavras"][5]["fora"] is True
    assert take["pausas"][0]["cortada"] is True
    assert "éé" not in take["texto_efetivo"] and "éé" in take["texto"]
    assert original["takes"][0]["palavras"][5].get("fora") is None, "o manifesto no disco não muda"
    so = livro.manifesto_efetivo(tmp_path, {"so_escolhidos": True})
    assert [t["trecho_id"] for t in so["takes"]] == [t0["id"]]
    assert livro.manifesto_efetivo(tmp_path, {"acervo": "nao existe"})["takes"] == []



def test_manifesto_efetivo_v2_leva_pessoa_favorito_e_os_blocos_do_motor(tmp_path):
    man = _copiar_lote(tmp_path, "manifesto_lote_v2.json")
    livro.publicar(tmp_path, "lote", str(man), lote="L2")
    lista = livro.trechos(tmp_path)
    livro.renomear_pessoa(tmp_path, lista[3]["pessoaId"], "Madrinha")
    livro.decidir(tmp_path, lista[2]["id"], {"favorito": True})
    original = json.loads(man.read_text(encoding="utf-8"))
    ef = livro.manifesto_efetivo(tmp_path)
    for chave in original:
        assert chave in ef, chave
    assert ef["limpeza"] == original["limpeza"] and ef["asr"] == original["asr"]
    assert ef["diarizacao_fonte"] == "eleven" and ef["custo"] == original["custo"]
    assert len(ef["takes"]) == 6
    for take, bruto in zip(ef["takes"], original["takes"]):
        for chave in ("unidades", "qualidade", "eventos", "motivo_pilha", "sprite"):
            assert take[chave] == bruto[chave], chave
        assert take.get("variante") == bruto.get("variante")
    assert [t["pessoa"] for t in ef["takes"]] == ["Pessoa 1"] * 3 + ["Madrinha"] * 2 + ["Pessoa 1"]
    assert ef["takes"][3]["pessoa_id"] == lista[3]["pessoaId"]
    assert [t["favorito"] for t in ef["takes"]] == [False, False, True, False, False, False]
    # manifesto antigo também ganha pessoa/pessoa_id/favorito
    antigo = _copiar_lote(tmp_path, destino="manifesto_antigo.json")  # não sobrescreve o v2
    livro.publicar(tmp_path, "lote", str(antigo), lote="L1")
    ef1 = livro.manifesto_efetivo(tmp_path, {"lote": "L1"})
    assert ef1["takes"][0]["pessoa"] == "Pessoa 1" and ef1["takes"][0]["favorito"] is False
    assert ef1["takes"][5]["pessoa"] == "Pessoa não identificada"
    assert "limpeza" not in ef1 and "custo" not in ef1


def test_manifesto_efetivo_escopo_por_fontes(tmp_path):
    man = _copiar_lote(tmp_path, "manifesto_lote_v2.json")
    livro.publicar(tmp_path, "lote", str(man), lote="L2")
    lista = livro.trechos(tmp_path)
    fa = ids.fonte_id("G:/casamento ficticio/cam A/C0101.MP4")
    fl = ids.fonte_id("G:/casamento ficticio/audio/LAPELA.wav")
    so_a = livro.manifesto_efetivo(tmp_path, {"fontes": {fa}})
    assert [t["trecho_id"] for t in so_a["takes"]] == [t["id"] for t in lista if t["fonteId"] == fa]
    assert len(so_a["takes"]) == 3
    assert len(livro.manifesto_efetivo(tmp_path, {"fontes": [fa, fl]})["takes"]) == 4
    assert len(livro.manifesto_efetivo(tmp_path, {"fontes": fl})["takes"]) == 1
    assert len(livro.manifesto_efetivo(tmp_path, {"fontes": set()})["takes"]) == 6, "vazio = todas"
    assert len(livro.manifesto_efetivo(tmp_path, {"fontes": None})["takes"]) == 6
    assert livro.manifesto_efetivo(tmp_path, {"fontes": {"naoexiste"}})["takes"] == []
    # combina com so_escolhidos (e a ordem do livro continua mandando)
    livro.reordenar(tmp_path, [lista[5]["id"], lista[2]["id"], lista[3]["id"]])
    so = livro.manifesto_efetivo(tmp_path, {"so_escolhidos": True, "fontes": [fa, fl]})
    assert [t["trecho_id"] for t in so["takes"]] == [lista[5]["id"], lista[2]["id"]]


def test_manifesto_efetivo_soma_o_custo_das_entradas(tmp_path):
    for lote in ("L2", "L3"):
        pasta = tmp_path / "lotes" / lote
        pasta.mkdir(parents=True)
        shutil.copy(FIX / "manifesto_lote_v2.json", pasta / "DECUPADO_FALA_manifest.json")
        livro.publicar(tmp_path, "lote", str(pasta / "DECUPADO_FALA_manifest.json"), lote=lote)
    custo = json.loads((FIX / "manifesto_lote_v2.json").read_text(encoding="utf-8"))["custo"]
    ef = livro.manifesto_efetivo(tmp_path)
    assert ef["custo"] == {k: round(2 * v, 6) for k, v in custo.items()}
    assert livro.manifesto_efetivo(tmp_path, {"lote": "L3"})["custo"] == custo

def test_roteiro_com_escolhidos_segue_a_ordem_do_livro(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    lista = livro.trechos(tmp_path)
    a, b = lista[1], lista[5]
    livro.reordenar(tmp_path, [b["id"], a["id"]])
    r = livro.roteiro(tmp_path, teto=30)
    assert [bl["trechoId"] for bl in r["blocos"]] == [b["id"], a["id"]]
    assert r["teto_s"] == 30.0
    assert all(bl["texto"] for bl in r["blocos"])


def test_roteiro_sem_escolhidos_costura_automatica_com_cliente_fake(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    vistos = {}

    def cliente(itens, seed):
        vistos["itens"] = itens
        vistos["seed"] = seed
        return {"ordem": [i["id"] for i in itens]}

    r = livro.roteiro(tmp_path, teto=12, seed=7, cliente_llm=cliente)
    assert vistos["seed"] == 7
    assert vistos["itens"], "os candidatos são o ouro com palavras"
    assert r["teto_s"] == 12.0
    assert r["blocos"], "costura automática produziu blocos"


# ------------------------------------------------------------- sincronizar
def test_sincronizar_descobre_transcricao_legada_e_acervo_com_fala(tmp_path):
    shutil.copy(FIX / "manifesto_lote.json", tmp_path / "DECUPADO_FALA_manifest.json")
    shutil.copy(FIX / "acervo_com_fala.json", tmp_path / "ACERVO_noivos_manifest.json")
    shutil.copy(FIX / "vibe_projeto_legado.json", tmp_path / "vibe_projeto.json")
    criados = livro.sincronizar(tmp_path)
    assert sorted(criados) == ["acervo:noivos", "transcricao:DECUPADO_FALA_manifest.json"]
    v = livro.ler(tmp_path)["versao"]
    assert sorted(livro.sincronizar(tmp_path)) == sorted(criados)
    assert livro.ler(tmp_path)["versao"] == v, "idempotente: nada muda, nada grava"
    assert len(livro.trechos(tmp_path)) == 8
    assert len(livro.entradas(tmp_path)) == 2


def test_entrada_cujo_manifesto_sumiu_vira_ausente_sem_derrubar_as_outras(tmp_path):
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    livro.publicar(tmp_path, "lote", str(tmp_path / "nao-existe.json"), lote="L2")
    assert livro.ler(tmp_path)["entradas"]["lote:L2"]["estado"] == "ausente"
    assert len(livro.trechos(tmp_path)) == 6
    man.unlink()
    assert livro.trechos(tmp_path) == []
    estados = {e["id"]: e["estado"] for e in livro.entradas(tmp_path)}
    assert estados["lote:L1"] == "ausente"


# ---------------------------------------------------------- migração única
def test_migracao_unica_importa_fora_e_cortada_do_manifesto(tmp_path):
    man = _copiar_lote(tmp_path)
    dado = json.loads(man.read_text(encoding="utf-8"))
    dado["takes"][0]["palavras"][2]["fora"] = True
    dado["takes"][0]["pausas"][0]["cortada"] = True
    man.write_text(json.dumps(dado, ensure_ascii=False, indent=1), encoding="utf-8")
    antes = _sha(man)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    lista = livro.trechos(tmp_path)
    t0 = lista[0]
    d = livro.ler(tmp_path)["decisoes"]["trechos"][t0["id"]]
    assert d["importadaDe"] == "manifesto"
    assert d["palavrasFora"][0]["i"] == 2 and d["pausasCortadas"]
    assert t0["palavras"][2]["fora"] is True and t0["pausas"][0]["cortada"] is True
    # o editor desfaz o risco; publicar de novo NÃO reverte nem duplica
    livro.decidir(tmp_path, t0["id"], {"palavrasFora": []})
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    livro.sincronizar(tmp_path)
    d = livro.ler(tmp_path)["decisoes"]["trechos"][t0["id"]]
    assert d["palavrasFora"] == [] and d["pausasCortadas"]
    assert len(livro.ler(tmp_path)["decisoes"]["trechos"]) == 1
    assert _sha(man) == antes, "o manifesto no disco não muda"


# ---------------------------------------------------------------------- CLI
def _cli(*args):
    r = subprocess.run([sys.executable, "-m", "brain.falas.livro"] + list(args), cwd=RAIZ,
                       capture_output=True, text=True, timeout=120, encoding="utf-8",
                       env=dict(os.environ, PYTHONIOENCODING="utf-8"))
    assert r.returncode == 0, r.stderr
    linha = [x for x in r.stdout.splitlines() if x.startswith("RESUMO ")][-1]
    return json.loads(linha[len("RESUMO "):])


def test_cli_publicar_marcar_projetar_sincronizar(tmp_path):
    man = _copiar_lote(tmp_path)
    r = _cli("marcar", "--pasta", str(tmp_path), "--lote", "L1", "--arquivos",
             "G:/x/A.MOV,G:/x/B.MOV", "--estado", "na_fila")
    assert r == {"entrada": "lote:L1", "arquivos": 2, "estado": "na_fila"}
    r = _cli("publicar", "--pasta", str(tmp_path), "--tipo", "lote", "--manifesto", str(man),
             "--lote", "L1", "--rotulo", "fila")
    assert r == {"entrada": "lote:L1", "estado": "ok"}
    saida = tmp_path / "efetivo.json"
    r = _cli("projetar", "--pasta", str(tmp_path), "--out", str(saida))
    assert r["takes"] == 6 and saida.exists()
    r = _cli("sincronizar", "--pasta", str(tmp_path))
    assert r["total"] == 1
    r = _cli("publicar", "--pasta", str(tmp_path), "--manifesto", str(tmp_path / "nada.json"),
             "--lote", "L9")
    assert r["estado"] == "ausente"
    r = _cli("nada-disso")
    assert "erro" in r


def test_cli_sai_zero_mesmo_com_erro_no_json():
    r = subprocess.run([sys.executable, "-m", "brain.falas.livro", "projetar", "--pasta",
                        "Z:/nao/existe/mesmo", "--out", "Z:/nao/existe/mesmo/x.json"],
                       cwd=RAIZ, capture_output=True, text=True, timeout=120, encoding="utf-8",
                       env=dict(os.environ, PYTHONIOENCODING="utf-8"))
    assert r.returncode == 0
    assert "RESUMO" in r.stdout and "erro" in r.stdout


# ------------------------------------------------ concorrência painel × Python
HARNESS_NODE_DECIDE = r"""
const fs = require("fs"), vm = require("vm"), path = require("path");
const V4 = process.argv[1], PASTA = process.argv[2].split("\\").join("/");
const contexto = {window:{VIBE:{env:{fs, join:(...xs)=>xs.join("/"), dirname:(p)=>path.dirname(p)},
  ponte:{pastaTrabalho:()=>PASTA, lerMemoria:()=>({})}}}, console, JSON, Object, Array, Number,
  String, Math, Date, Error, RegExp, Boolean, isFinite, setTimeout, clearTimeout, process};
vm.createContext(contexto);
for (const nome of ["fala.js", "livro-falas.js"]) {
  vm.runInContext(fs.readFileSync(path.join(V4, nome), "utf8"), contexto, {filename: nome});
}
const L = contexto.window.VIBE.livroFalas;
for (let i = 0; i < 20; i++) {
  L.decidirLote([{id: "node.trecho." + i, patch: {escolhido: true, ordem: i}, ref: {in: i, out: i + 1, texto: "n" + i}}]);
}
process.stdout.write("OK");
"""


def test_painel_e_python_nao_se_perdem(tmp_path):
    """Node (livro-falas.js, fs real) e Python decidindo em paralelo sobre
    trechos diferentes: os dois lados usam a mesma trava e nenhum patch se perde."""
    man = _copiar_lote(tmp_path)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    v4 = str(RAIZ / "extension-vibe" / "js" / "v4")
    node = subprocess.Popen(["node", "-e", HARNESS_NODE_DECIDE, v4, str(tmp_path)], cwd=RAIZ,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    codigo = ("import sys; sys.path.insert(0, %r); from brain.falas import livro\n"
              "for i in range(20):\n"
              "    livro.decidir(sys.argv[1], 'py.trecho.%%d' %% i, {'favorito': True}, ref={'in': i, 'out': i + 1, 'texto': 'p'})\n"
              % str(RAIZ))
    py = subprocess.Popen([sys.executable, "-c", codigo, str(tmp_path)], cwd=RAIZ,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    out_node, err_node = node.communicate(timeout=120)
    out_py, err_py = py.communicate(timeout=120)
    assert node.returncode == 0, err_node
    assert py.returncode == 0, err_py
    dec = livro.ler(tmp_path)["decisoes"]["trechos"]
    assert all("node.trecho.%d" % i in dec for i in range(20)), sorted(dec)
    assert all("py.trecho.%d" % i in dec for i in range(20)), sorted(dec)
    assert not os.path.exists(livro.caminho(tmp_path) + ".lock")
