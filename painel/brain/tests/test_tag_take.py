"""Testes da normalizacao da resposta de visao EXPANDIDA (sem rede — so parsing)."""
import json

from brain.visao.tag_take import normalizar, TEMAS, FRAMINGS, BALDES, FOCOS, CAMERAS


def test_resposta_completa_valida():
    txt = json.dumps({"local": "Cozinha", "sujeito": "Chef Emprato", "framing": "close",
                      "balde": "hero", "movimento_motivado": True, "peak_frac": 0.4,
                      "tema": "comida_bebida", "gente": "1"})
    o = normalizar(txt)
    assert o["local"] == "cozinha"
    assert o["sujeito"] == "chef emprato"
    assert o["framing"] == "close"
    assert o["balde"] == "hero"
    assert o["movimento_motivado"] is True
    assert o["peak_frac"] == 0.4
    assert o["tema"] == "comida_bebida"
    assert o["gente"] == "1"


def test_todos_os_campos_presentes():
    o = normalizar("{}")
    assert set(o.keys()) == {"local", "sujeito", "framing", "balde",
                             "movimento_motivado", "peak_frac", "tema", "gente",
                             "cena", "foco", "camera", "subtipo"}
    assert all(v is None for v in o.values())


def test_subtipo_drone_e_enum_estrito_separado_do_movimento_de_camera():
    assert normalizar('{"local":"externo","subtipo":"drone","camera":"orbita"}') == {
        "local": "externo", "sujeito": None, "cena": None, "framing": None,
        "balde": None, "movimento_motivado": None, "peak_frac": None,
        "tema": None, "gente": None, "foco": None, "camera": "orbita",
        "subtipo": "drone",
    }
    assert normalizar('{"local":"externo","subtipo":"terrestre"}')["subtipo"] is None


# ---------------- Onda 2.1: cena / foco / camera ----------------
def test_cena_vira_slug_estavel():
    # id canonico curto: minusculo, espacos/pontuacao viram hifen (chave de fusao)
    assert normalizar('{"cena":"Bar Principal"}')["cena"] == "bar-principal"
    assert normalizar('{"cena":" entrada,  fonte "}')["cena"] == "entrada-fonte"
    assert normalizar('{"cena":"mesa_doces"}')["cena"] == "mesa-doces"
    assert normalizar('{"cena":""}')["cena"] is None
    # acento nao pode variar a chave entre chamadas do modelo
    assert normalizar('{"cena":"Salão Térreo"}')["cena"] == "salao-terreo"


def test_foco_enum_estrito():
    for f in FOCOS:
        assert normalizar(json.dumps({"foco": f}))["foco"] == f
    assert normalizar('{"foco":"Cacando"}')["foco"] == "cacando"
    assert normalizar('{"foco":"desfocado"}')["foco"] == "soft"      # alias
    assert normalizar('{"foco":"blurry"}')["foco"] is None


def test_camera_enum_e_aliases():
    for c in CAMERAS:
        assert normalizar(json.dumps({"camera": c}))["camera"] == c
    assert normalizar('{"camera":"orbital"}')["camera"] == "orbita"
    assert normalizar('{"camera":"dolly"}')["camera"] == "travelling"
    assert normalizar('{"camera":"static"}')["camera"] == "parada"
    assert normalizar('{"camera":"drone"}')["camera"] is None


def test_tema_alias_e_invalido():
    assert normalizar('{"tema":"comida"}')["tema"] == "comida_bebida"
    assert normalizar('{"tema":"Palco"}')["tema"] == "palco_apresentacao"
    assert normalizar('{"tema":"natureza / paisagem"}')["tema"] == "natureza_paisagem"
    assert normalizar('{"tema":"festa"}')["tema"] is None   # nao esta no enum
    for t in TEMAS:
        assert normalizar(json.dumps({"tema": t}))["tema"] == t


def test_gente_normaliza():
    assert normalizar('{"gente":"grupo"}')["gente"] == "grupo"
    assert normalizar('{"gente":"0"}')["gente"] == "0"
    assert normalizar('{"gente":"uma"}')["gente"] == "1"
    assert normalizar('{"gente":"nenhum"}')["gente"] == "0"
    assert normalizar('{"gente":3}')["gente"] == "grupo"
    assert normalizar('{"gente":1}')["gente"] == "1"
    assert normalizar('{"gente":"sei la"}')["gente"] is None


def test_framing_e_balde_estritos():
    assert normalizar('{"framing":"medio"}')["framing"] == "medio"
    assert normalizar('{"framing":"fechado"}')["framing"] is None
    for f in FRAMINGS:
        assert normalizar(json.dumps({"framing": f}))["framing"] == f
    assert normalizar('{"balde":"hero"}')["balde"] == "hero"
    assert normalizar('{"balde":"lixo"}')["balde"] is None   # so hero|cobertura no manifest
    for b in BALDES:
        assert normalizar(json.dumps({"balde": b}))["balde"] == b


def test_peak_frac_clamp():
    assert normalizar('{"peak_frac":1.5}')["peak_frac"] == 1.0
    assert normalizar('{"peak_frac":-0.3}')["peak_frac"] == 0.0
    assert normalizar('{"peak_frac":"0.4"}')["peak_frac"] == 0.4
    assert normalizar('{"peak_frac":"abc"}')["peak_frac"] is None


def test_movimento_motivado():
    assert normalizar('{"movimento_motivado":true}')["movimento_motivado"] is True
    assert normalizar('{"movimento_motivado":"sim"}')["movimento_motivado"] is True
    assert normalizar('{"movimento_motivado":"nao"}')["movimento_motivado"] is False
    assert normalizar('{"movimento_motivado":false}')["movimento_motivado"] is False
    assert normalizar("{}")["movimento_motivado"] is None


def test_json_sujo_e_lixo():
    # texto ao redor do JSON (modelo tagarela)
    o = normalizar('Claro! Aqui: {"tema":"pessoas","gente":"grupo"} — pronto.')
    assert o["tema"] == "pessoas" and o["gente"] == "grupo"
    # nao-json total -> tudo None, sem estourar
    assert all(v is None for v in normalizar("desculpe, nao consigo").values())


def test_aceita_dict():
    assert normalizar({"tema": "veiculos"})["tema"] == "veiculos"
