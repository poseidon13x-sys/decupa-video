"""Testes da reclassificacao de takes: parsing de --set, aplicacao de overrides
(inclusive migracao de/para lixo), gravacao na memoria e regeracao do XML."""
import json
import os

from brain import reclassificar as R


def test_parse_set_formas():
    assert R.parse_set("105_0001@12.3=ouro") == {"src": "105_0001", "in": 12.3, "pilha": "ouro"}
    assert R.parse_set("A@4.0:lixo") == {"src": "A", "in": 4.0, "pilha": "lixo"}
    assert R.parse_set("B,7.5,duvida") == {"src": "B", "in": 7.5, "pilha": "duvida"}
    assert R.parse_set("lixo total") is None


def _manifest():
    return {
        "sequencia": {"fps": 24, "w": 1920, "h": 1080},
        "originais_dir": "C:/orig",
        "originais": {"A": "C:/orig/A.mp4", "B": "C:/orig/B.mov"},
        "resolucoes": {},
        "takes": [
            {"src": "A", "in": 10.0, "out": 13.0, "score": 1.2, "pilha": "ouro", "grupo": 1},
            {"src": "A", "in": 20.0, "out": 22.0, "score": 0.3, "pilha": "duvida", "grupo": None},
        ],
        "lixo": [
            {"src": "B", "in": 30.0, "out": 34.0, "motivo": "orcamento"},
        ],
    }


def test_aplicar_overrides_migra_pilhas():
    man = _manifest()
    ovr = [{"src": "A", "in": 10.0, "pilha": "lixo"},    # ouro -> lixo
           {"src": "B", "in": 30.0, "pilha": "ouro"}]    # lixo -> ouro
    novo, n_ap = R.aplicar_overrides(man, ovr)
    assert n_ap == 2
    srcs_takes = {(t["src"], t["in"]): t for t in novo["takes"]}
    srcs_lixo = {(l["src"], l["in"]): l for l in novo["lixo"]}
    # A@10 virou lixo (sem chave pilha), B@30 virou take ouro
    assert ("A", 10.0) in srcs_lixo and "pilha" not in srcs_lixo[("A", 10.0)]
    assert srcs_takes[("B", 30.0)]["pilha"] == "ouro"
    # A@20 intacto
    assert srcs_takes[("A", 20.0)]["pilha"] == "duvida"
    # o original nao e' mutado
    assert man["takes"][0]["pilha"] == "ouro"


def test_aplicar_overrides_sem_mudanca_real():
    man = _manifest()
    novo, n_ap = R.aplicar_overrides(man, [{"src": "A", "in": 10.0, "pilha": "ouro"}])
    assert n_ap == 0   # ja era ouro


def test_gravar_overrides_last_wins():
    mem = {}
    R.gravar_overrides(mem, [{"src": "A", "in": 10.0, "pilha": "duvida"}])
    R.gravar_overrides(mem, [{"src": "A", "in": 10.04, "pilha": "lixo"}])  # mesma chave (round 1)
    ovs = mem["curadoria"]["overrides"]
    assert len(ovs) == 1
    assert ovs[0]["pilha"] == "lixo"
    assert mem["versao"] == 1


def test_override_v2_nao_colide_entre_eventos_nem_por_decimo():
    mem = {}
    R.gravar_overrides(mem, [
        {"v": 2, "eventoId": "c:/evento-a/manifest.json", "orig": "F:/A/C0001.MP4",
         "inFrame": 60, "src": "C0001", "pilha": "ouro"},
        {"v": 2, "eventoId": "c:/evento-b/manifest.json", "orig": "F:/B/C0001.MP4",
         "inFrame": 60, "src": "C0001", "pilha": "variacao"},
        {"v": 2, "eventoId": "c:/evento-a/manifest.json", "orig": "F:/A/C0001.MP4",
         "inFrame": 62, "src": "C0001", "pilha": "lixo"},
    ])
    ovs = mem["curadoria"]["overrides"]
    assert len(ovs) == 3
    assert {(o["eventoId"], o["orig"], o["inFrame"]) for o in ovs} == {
        ("c:/evento-a/manifest.json", "F:/A/C0001.MP4", 60),
        ("c:/evento-b/manifest.json", "F:/B/C0001.MP4", 60),
        ("c:/evento-a/manifest.json", "F:/A/C0001.MP4", 62),
    }


def test_set_json_estruturado_e_aplicacao_por_original_e_frame():
    bruto = json.dumps({
        "v": 2, "eventoId": "evento-a", "orig": "C:/orig/A.mp4",
        "inFrame": 240, "src": "apelido-que-nao-manda", "pilha": "lixo",
    })
    ovs = R.carregar_overrides([], sets_json=[bruto])
    assert ovs == [{
        "v": 2, "eventoId": "evento-a", "orig": "C:/orig/A.mp4",
        "inFrame": 240, "src": "apelido-que-nao-manda", "pilha": "lixo",
    }]
    novo, n_ap = R.aplicar_overrides(_manifest(), ovs, evento_id="evento-a")
    assert n_ap == 1
    assert any(t["src"] == "A" and t["in"] == 10.0 for t in novo["lixo"])


def test_gravar_overrides_preserva_outras_chaves():
    mem = {"versao": 1, "projeto": "x.prproj", "camadas": [{"id": "c1"}]}
    R.gravar_overrides(mem, [{"src": "A", "in": 1.0, "pilha": "ouro"}])
    assert mem["projeto"] == "x.prproj" and mem["camadas"] == [{"id": "c1"}]
    assert "curadoria" in mem


def test_reorganizar_xml_gera_arquivo(tmp_path):
    man = _manifest()
    saida = str(tmp_path / "RECLASS.xml")
    R.reorganizar_xml(man, saida, ordem="cronologica")
    assert os.path.exists(saida)
    xml = open(saida, encoding="utf-8").read()
    assert '<xmeml version="4">' in xml
    # 4 tracks (lixo/duvida/variacao/ouro) + os originais linkados pelo mapa
    assert xml.count("<track>") == 4
    assert "C:/orig/A.mp4" in xml and "C:/orig/B.mov" in xml


def test_cli_main_contrato_stdout(tmp_path, capsys, monkeypatch):
    manp = tmp_path / "DECUPADO_OURO_manifest.json"
    manp.write_text(json.dumps(_manifest()), encoding="utf-8")
    saida = tmp_path / "OUT.xml"
    monkeypatch.setattr("sys.argv", [
        "reclassificar.py", "--manifest", str(manp),
        "--set", "A@20.0=ouro", "--set", "B@30.0=variacao",
        "--reorganizar", "--saida", str(saida), "--ordem", "tema"])
    R.main()
    out = capsys.readouterr().out
    assert "PROGRESS" in out
    assert f"XML {saida}" in out
    assert "RESUMO " in out
    linha = [l for l in out.splitlines() if l.startswith("RESUMO ")][0]
    resumo = json.loads(linha[len("RESUMO "):])
    assert resumo["overrides_aplicados"] == 2
    # memoria escrita ao lado do manifest
    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert len(mem["curadoria"]["overrides"]) == 2
    # manifest regravado com as novas pilhas
    novo = json.loads(manp.read_text(encoding="utf-8"))
    a20 = [t for t in novo["takes"] if t["src"] == "A" and t["in"] == 20.0][0]
    assert a20["pilha"] == "ouro"
    assert any(t["src"] == "B" and t["in"] == 30.0 and t["pilha"] == "variacao"
               for t in novo["takes"])


def test_seq_nome_do_reclass_segue_o_acervo(tmp_path):
    """Com acervos nomeados, dois acervos reclassificados nao podem cair na
    MESMA sequencia: nome fixo poria duas timelines homonimas no projeto e o
    editor nao teria como saber qual e qual."""
    manp = tmp_path / "ACERVO_formatura-monica_manifest.json"
    manp.write_text(json.dumps(_manifest()), encoding="utf-8")
    saida = str(tmp_path / "ACERVO_formatura-monica_RECLASS.xml")
    R.reorganizar_xml(_manifest(), saida, ordem="cronologica", manifest_path=str(manp))
    xml = open(saida, encoding="utf-8").read()
    assert "ACERVO_formatura-monica_RECLASS" in xml
    assert "DECUPADO_OURO_RECLASS" not in xml


def test_seq_nome_do_reclass_legado_nao_muda(tmp_path):
    """INVARIANTE: sem acervo nomeado o nome da sequencia e o de sempre."""
    manp = tmp_path / "DECUPADO_OURO_manifest.json"
    manp.write_text(json.dumps(_manifest()), encoding="utf-8")
    saida = str(tmp_path / "DECUPADO_OURO_RECLASS.xml")
    R.reorganizar_xml(_manifest(), saida, ordem="cronologica", manifest_path=str(manp))
    assert "DECUPADO_OURO_RECLASS" in open(saida, encoding="utf-8").read()


def test_seq_nome_sem_manifest_path_cai_no_legado(tmp_path):
    """Chamada antiga (sem manifest_path) segue funcionando igual."""
    saida = str(tmp_path / "X.xml")
    R.reorganizar_xml(_manifest(), saida, ordem="cronologica")
    assert "DECUPADO_OURO_RECLASS" in open(saida, encoding="utf-8").read()
