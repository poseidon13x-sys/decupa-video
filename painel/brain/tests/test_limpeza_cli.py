# -*- coding: utf-8 -*-
"""`brain/falas/limpeza_cli.py` — trocar o perfil de limpeza SEM retranscrever.

Ids dos trechos (`ids.ids_dos_takes`) e impressão do manifesto
(`livro.impressao_do_manifesto`) ficam iguais depois de qualquer troca;
backup `.bak-limpeza-<ts>`; acervo regravado em `anotacoes.fala`; protocolo
PROGRESS + RESUMO com código 0."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from brain.falas import config as CONFIG
from brain.falas import ids, limpeza, limpeza_cli
from brain.falas import livro as LIVRO

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"
RAIZ = Path(__file__).resolve().parents[2]


def _rodar(capsys, *args):
    assert limpeza_cli.main(list(args)) == 0
    saida = capsys.readouterr().out.strip().splitlines()
    assert saida[-1].startswith("RESUMO ")
    return json.loads(saida[-1][len("RESUMO "):]), saida


def _lote(tmp_path):
    pasta_lote = tmp_path / "_decupar" / "lote1"
    pasta_lote.mkdir(parents=True)
    man = pasta_lote / "DECUPADO_FALA_manifest.json"
    shutil.copyfile(FIX / "manifesto_lote.json", man)
    return man


def _identidade(man):
    fontes = LIVRO._fonte_por_src(man, LIVRO._fontes_do_manifesto(man))
    return ids.ids_dos_takes(man["takes"], fontes), LIVRO.impressao_do_manifesto(man)


def _ler(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def _vicios(man):
    return [(k, i) for k, t in enumerate(man["takes"]) for i, w in enumerate(t.get("palavras") or [])
            if w.get("vicio")]


def test_trocar_perfil_mantem_ids_e_impressao(tmp_path, capsys):
    man_p = _lote(tmp_path)
    ids0, imp0 = _identidade(_ler(man_p))
    vistos = {}
    for perfil in ("limpo", "natural", "verbatim", "limpo"):
        res, saida = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", str(man_p), "--perfil", perfil)
        assert res["estado"] == "ok" and res["perfil"] == perfil and res["tipo"] == "lote"
        assert res["takes"] == 6 and res["manifesto"] == str(man_p)
        assert any(l.startswith("PROGRESS ") for l in saida)
        man = _ler(man_p)
        assert _identidade(man) == (ids0, imp0)
        assert man["limpeza"]["perfil"] == perfil
        assert res["vicios"]["depois"] == limpeza.contar_vicios(man)
        vistos.setdefault(perfil, _vicios(man))
        assert _vicios(man) == vistos[perfil]  # voltar ao perfil dá o mesmo resultado
    assert vistos["verbatim"] == []
    assert len(vistos["limpo"]) > len(vistos["natural"]) >= 1
    # cada troca guardou o seu backup (nenhum sobrescrito, mesmo no mesmo segundo)
    baks = sorted(p.name for p in man_p.parent.iterdir() if ".bak-limpeza-" in p.name)
    assert len(baks) == 4


def test_backup_e_nada_muda_nada_grava(tmp_path, capsys):
    man_p = _lote(tmp_path)
    original = man_p.read_bytes()
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", str(man_p), "--perfil", "limpo")
    assert res["backup"] and os.path.basename(res["backup"]).startswith(
        "DECUPADO_FALA_manifest.json.bak-limpeza-")
    assert Path(res["backup"]).read_bytes() == original
    antes = man_p.read_bytes()
    res2, _ = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", str(man_p), "--perfil", "limpo")
    assert res2["estado"] == "ok" and res2["backup"] is None
    assert man_p.read_bytes() == antes


def test_lote_pelo_livro_e_perfil_da_config(tmp_path, capsys):
    man_p = _lote(tmp_path)
    LIVRO.publicar(str(tmp_path), "lote", str(man_p), lote="lote1")
    livro_antes = LIVRO.ler(str(tmp_path))
    CONFIG.gravar(str(tmp_path), {"perfil": "limpo"})
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--lote", "lote1")
    assert res["estado"] == "ok" and res["perfil"] == "limpo"
    assert _ler(man_p)["limpeza"]["perfil"] == "limpo"
    # o livro não precisa reconciliar nada: impressão igual, decisões intactas
    ent = LIVRO.ler(str(tmp_path))["entradas"]["lote:lote1"]
    assert ent["impressao"] == LIVRO.impressao_do_manifesto(_ler(man_p))
    assert LIVRO.ler(str(tmp_path))["decisoes"] == livro_antes["decisoes"]
    # a flag vence a config
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", "lote:lote1", "--perfil", "verbatim")
    assert res["perfil"] == "verbatim" and res["vicios"]["depois"] == 0


def test_acervo_regrava_so_anotacoes_fala(tmp_path, capsys):
    ac = tmp_path / "acervos" / "noivos.json"
    ac.parent.mkdir()
    shutil.copyfile(FIX / "acervo_com_fala.json", ac)
    doc0 = _ler(ac)
    LIVRO.publicar(str(tmp_path), "acervo", str(ac), acervo="noivos")
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--acervo", "noivos", "--perfil", "limpo")
    assert res["estado"] == "ok" and res["tipo"] == "acervo" and res["backup"]
    doc = _ler(ac)
    for k in doc0:
        if k != "anotacoes":
            assert doc[k] == doc0[k], k
    fala0, fala = doc0["anotacoes"]["fala"], doc["anotacoes"]["fala"]
    assert fala["limpeza"]["perfil"] == "limpo"
    assert _identidade(fala) == _identidade(fala0)


def test_acervo_pela_memoria_do_projeto(tmp_path, capsys):
    ac = tmp_path / "noivos.json"
    shutil.copyfile(FIX / "acervo_com_fala.json", ac)
    (tmp_path / "vibe_projeto.json").write_text(
        json.dumps({"acervos": {"noivos": str(ac)}}), encoding="utf-8")
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--acervo", "noivos", "--perfil", "natural")
    assert res["estado"] == "ok" and res["tipo"] == "acervo"


def test_erros_viram_resumo_com_codigo_zero(tmp_path, capsys):
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--lote", "nao-existe")
    assert res["estado"] == "erro" and "lote" in res["erro"]
    res, _ = _rodar(capsys, "--pasta", str(tmp_path))
    assert res["estado"] == "erro"
    ruim = tmp_path / "ruim.json"
    ruim.write_text("{", encoding="utf-8")
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", str(ruim))
    assert res["estado"] == "erro"


def test_pilhas_e_jev_sem_os_modulos_avisam(tmp_path, capsys, monkeypatch):
    man_p = _lote(tmp_path)
    monkeypatch.setitem(sys.modules, "brain.falas.variantes", None)
    monkeypatch.setitem(sys.modules, "brain.ia.jev", None)
    # `from brain.ia import jev` pega o ATRIBUTO do pacote quando outro teste já
    # importou o submódulo: sem tirar o atributo, o teste dependia da ordem.
    import brain.falas
    import brain.ia
    monkeypatch.delattr(brain.falas, "variantes", raising=False)
    monkeypatch.delattr(brain.ia, "jev", raising=False)
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", str(man_p), "--perfil", "natural",
                    "--pilhas", "--jev", "on")
    assert res["estado"] == "ok"
    assert any("pilhas mantidas" in a for a in res["avisos"])
    assert any("jev" in a for a in res["avisos"])
    assert [t["pilha"] for t in _ler(man_p)["takes"]] == \
        [t["pilha"] for t in json.loads((FIX / "manifesto_lote.json").read_text(encoding="utf-8"))["takes"]]


def test_roda_como_script_pelo_caminho(tmp_path):
    """O painel chama `rodarPython(BRAIN + "/falas/limpeza_cli.py", …)`."""
    man_p = _lote(tmp_path)
    env = dict(os.environ, PYTHONUTF8="1")
    r = subprocess.run([sys.executable, str(RAIZ / "brain" / "falas" / "limpeza_cli.py"),
                        "--pasta", str(tmp_path), "--entrada", str(man_p), "--perfil", "limpo"],
                       capture_output=True, text=True, encoding="utf-8", env=env, cwd=str(tmp_path),
                       timeout=120)
    assert r.returncode == 0, r.stderr
    ultima = r.stdout.strip().splitlines()[-1]
    assert ultima.startswith("RESUMO ") and json.loads(ultima[7:])["estado"] == "ok"


def test_jev_on_pergunta_so_o_ambiguo_pelo_cliente_do_jev(tmp_path, capsys, monkeypatch):
    """`--jev on` usa `brain.ia.jev.em_lotes` (aqui falso, sem rede): state = só a
    unidade com o trecho entre [[ ]], pergunta noul em inglês, custo `falas_limpeza`."""
    from brain.ia import jev as JEV
    from brain.tests.test_n1_limpeza_casos import palavras_de
    pal = palavras_de("fomos pra |0.2 a~0.4 |0.3 uma praia linda.")
    man = {"originais": {"X": "G:/x/X.MOV"}, "takes": [
        {"src": "X", "in": 1.0, "out": 3.0, "pilha": "ouro", "texto": " ".join(w["word"] for w in pal),
         "palavras": pal}]}
    man_p = tmp_path / "DECUPADO_FALA_manifest.json"
    man_p.write_text(json.dumps(man, ensure_ascii=False), encoding="utf-8")
    chamadas = []

    def em_lotes_falso(itens, perguntas, **op):
        chamadas.append((itens, [perguntas(i) for i in itens], op))
        return {"itens": {i["id"]: {"ok": True, "respostas": {"cortar": {"tipo": "noul", "valor": 0.91}}}
                          for i in itens}}

    monkeypatch.setattr(JEV, "em_lotes", em_lotes_falso)
    res, _ = _rodar(capsys, "--pasta", str(tmp_path), "--entrada", str(man_p), "--perfil", "natural",
                    "--jev", "on")
    assert res["estado"] == "ok" and not res["avisos"]
    assert len(chamadas) == 1
    itens, perguntas, op = chamadas[0]
    assert [i["state"] for i in itens] == ["fomos pra [[a]] uma praia linda."]
    assert perguntas[0]["cortar"]["type"] == "noul"
    assert "Answer YES" in perguntas[0]["cortar"]["instructions"]
    assert op["ferramenta"] == "falas_limpeza" and op["log"] == str(tmp_path)
    w = _ler(man_p)["takes"][0]["palavras"][2]
    assert w["vicio"] is True and w["vicio_conf"] == 0.91 and w["vicio_regra"] == "hes.alongada+jev"
    assert _ler(man_p)["limpeza"]["jev"] is True
