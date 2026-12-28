"""O decupado entra reaproveitando o master: o PLANO que o painel monta nativo.

Hoje o decupado entra por `importFiles(XMEML)` + `consolidateDuplicates()` — o
Premiere SEMPRE re-importa a midia citada no XML, entao cada decupagem duplica os
masters que o projeto do editor ja tinha e a limpeza vem depois (medido 327->302).

A rota nativa nao importa XML: ela acha o master que ja esta no projeto e monta
subclipes em cima dele. Pra isso o cerebro precisa entregar, ao lado do XML, a
MESMA projecao em dados — mesma ordem, mesma track, mesmo in/out, mesmo lugar na
timeline. Se o plano divergir do XML, a rota nativa monta um decupado diferente do
que o editor conhece, calada.

Por isso o teste central aqui NAO e "plano_nativo existe": e' "plano_nativo e
gerar_xml sao a mesma projecao", clipitem por clipitem.
"""
import xml.etree.ElementTree as ET

import pytest

from brain import decupar_ouro as D
from brain import xml_acervo as XA


def _pilhas(**por_pilha):
    p = {k: [] for k in D.ORDEM_TRACKS}
    p.update(por_pilha)
    return p


def _item(orig, entrada, saida, nome=None, midia=None):
    it = {"orig": orig, "in": entrada, "out": saida}
    if nome:
        it["nome"] = nome
    if midia:
        it["midia"] = midia
    return it


# --------------------------------------------------------------------------- #
# 1) o plano e' a MESMA projecao que o XML
# --------------------------------------------------------------------------- #

def _clipitems_do_xml(xml):
    """[(indice_da_track, nome, start, end, in, out)] na ordem do documento."""
    raiz = ET.fromstring(xml)
    saida = []
    for t, track in enumerate(raiz.findall("./sequence/media/video/track")):
        for ci in track.findall("clipitem"):
            saida.append((t, ci.find("name").text,
                          int(ci.find("start").text), int(ci.find("end").text),
                          int(ci.find("in").text), int(ci.find("out").text)))
    return saida


def _clipitems_do_plano(plano):
    saida = []
    for t, track in enumerate(plano["video"]):
        for it in track["itens"]:
            saida.append((t, it["nome"],
                          it["start_f"], it["start_f"] + it["dur_f"],
                          it["in_f"], it["out_f"]))
    return saida


def test_plano_nativo_e_a_mesma_projecao_do_xmeml():
    """Mesma geometria, clipitem por clipitem, nas 4 tracks de pilha."""
    pilhas = _pilhas(
        ouro=[_item(r"C:\o\A.MOV", 1.0, 3.0, nome="A.MOV_noiva"),
              _item(r"C:\o\B.MOV", 0.5, 2.5),
              _item(r"C:\o\A.MOV", 10.0, 12.0)],
        duvida=[_item(r"C:\o\B.MOV", 5.0, 6.0)],
        variacao=[_item(r"C:\o\A.MOV", 20.0, 21.5)],
        lixo=[_item(r"C:\o\C.MOV", 0.0, 4.0)],
    )
    xml = D.gerar_xml(pilhas, {}, seq_nome="DECUPADO_OURO")
    plano = XA.plano_nativo(pilhas, {}, seq_nome="DECUPADO_OURO")
    assert _clipitems_do_plano(plano) == _clipitems_do_xml(xml)


def test_plano_nativo_respeita_a_ordem_preservada_do_modo_tema():
    """`ordenar_cronologico=False` (modo tema) nao pode ser reordenado num lado so."""
    pilhas = _pilhas(ouro=[_item(r"C:\o\Z.MOV", 9.0, 10.0),
                           _item(r"C:\o\A.MOV", 1.0, 2.0)])
    xml = D.gerar_xml(pilhas, {}, seq_nome="ACERVO_x", ordenar_cronologico=False)
    plano = XA.plano_nativo(pilhas, {}, seq_nome="ACERVO_x", ordenar_cronologico=False)
    assert _clipitems_do_plano(plano) == _clipitems_do_xml(xml)
    # e a ordem preservada e' de fato a da lista, nao a cronologica
    assert [it["nome"] for it in plano["video"][3]["itens"]] == ["Z.MOV", "A.MOV"]


def test_plano_nativo_carimba_o_mesmo_fit_do_xmeml():
    original = r"C:\o\C2414.MOV"
    orientacoes = {original: {
        "codificada": [3840, 2160], "exibida": [2160, 3840],
        "rotacaoMetadado": 90, "rotacaoAplicar": 0,
        "proveniencia": "displaymatrix", "degradado": False,
    }}
    anterior = dict(XA.SEQ)
    try:
        XA.SEQ.update({"fps": 29.97, "w": 3840, "h": 2160})
        plano = XA.plano_nativo(
            _pilhas(ouro=[_item(original, 0.0, 2.0)]),
            {original: [2160, 3840]}, seq_nome="DECUPADO_OURO",
            orientacoes=orientacoes)
    finally:
        XA.SEQ.clear()
        XA.SEQ.update(anterior)
    enquadramento = plano["video"][3]["itens"][0]["enquadramento"]
    assert enquadramento["politica"] == "ajustar"
    assert enquadramento["escala"] == pytest.approx(56.25, abs=1e-6)
    assert enquadramento["rotacao"] == -90


def test_plano_nativo_omite_enquadramento_noop():
    original = r"C:\o\HORIZONTAL.MOV"
    orientacoes = {original: {
        "codificada": [1920, 1080], "exibida": [1920, 1080],
        "rotacaoMetadado": 0, "rotacaoAplicar": 0,
        "proveniencia": "dimensions", "degradado": False,
    }}
    seq = {"fps": 29.97, "w": 1920, "h": 1080}

    plano = XA.plano_nativo(
        _pilhas(ouro=[_item(original, 0.0, 2.0)]),
        {original: [1920, 1080]}, seq_nome="DECUPADO_OURO",
        seq=seq, orientacoes=orientacoes)

    assert "enquadramento" not in plano["video"][3]["itens"][0]
    assert XA._motion_xml(original, orientacoes, seq=seq) == ""


def test_plano_nativo_vertical_continua_com_enquadramento():
    original = r"C:\o\VERTICAL.MOV"
    orientacoes = {original: {
        "codificada": [1080, 1920], "exibida": [1080, 1920],
        "rotacaoMetadado": 0, "rotacaoAplicar": 0,
        "proveniencia": "dimensions", "degradado": False,
    }}

    plano = XA.plano_nativo(
        _pilhas(ouro=[_item(original, 0.0, 2.0)]),
        {original: [1080, 1920]}, seq_nome="DECUPADO_OURO",
        seq={"fps": 29.97, "w": 1920, "h": 1080},
        orientacoes=orientacoes)

    enquadramento = plano["video"][3]["itens"][0]["enquadramento"]
    assert enquadramento["aplicar"] is True
    assert enquadramento["politica"] == "ajustar"
    assert enquadramento["escala"] == pytest.approx(56.25)


def test_motion_xml_usa_o_bloco_unico_validado_nas_duas_plataformas():
    original = "/Users/x/C2414.MOV"
    orientacoes = {original: {
        "codificada": [3840, 2160], "exibida": [2160, 3840],
        "rotacaoMetadado": 90, "rotacaoAplicar": 0,
        "proveniencia": "rotate_tag", "degradado": False,
    }}
    esperado = (
        '<filter><effect><name>Basic Motion</name><effectid>basic</effectid>'
        '<effectcategory>motion</effectcategory><effecttype>motion</effecttype>'
        '<mediatype>video</mediatype><parameter><parameterid>scale</parameterid>'
        '<name>Scale</name><value>28.125</value><valuemin>0</valuemin>'
        '<valuemax>1000</valuemax></parameter><parameter>'
        '<parameterid>rotation</parameterid><name>Rotation</name><value>-90</value>'
        '<valuemin>-8640</valuemin><valuemax>8640</valuemax>'
        '</parameter></effect></filter>'
    )

    assert XA._motion_xml(
        original, orientacoes, seq={"fps": 29.97, "w": 1920, "h": 1080},
    ) == esperado


def test_motion_xml_horizontal_igual_e_noop():
    original = "/Users/x/HORIZONTAL.MOV"
    orientacoes = {original: {
        "codificada": [1920, 1080], "exibida": [1920, 1080],
        "rotacaoMetadado": 0, "rotacaoAplicar": 0,
        "proveniencia": "dimensions", "degradado": False,
    }}

    assert XA._motion_xml(
        original, orientacoes, seq={"fps": 29.97, "w": 1920, "h": 1080},
    ) == ""


@pytest.mark.parametrize(
    ("original", "esperado"),
    [
        ("/Users/x/pasta com espaço/a.MP4",
         "file://localhost/Users/x/pasta%20com%20espa%C3%A7o/a.MP4"),
        (r"C:\m\pasta com espaço\a.MP4",
         "file://localhost/C:/m/pasta%20com%20espa%C3%A7o/a.MP4"),
    ],
)
def test_pathurl_xmeml_tem_uma_barra_no_posix_e_preserva_windows(
        original, esperado):
    texto = XA.gerar_xml(
        _pilhas(ouro=[_item(original, 0.0, 1.0)]),
        {original: [1920, 1080]},
    )

    assert ET.fromstring(texto).findtext(".//clipitem/file/pathurl") == esperado


def test_plano_nativo_leva_as_tracks_de_audio_quando_existem():
    pilhas = _pilhas(ouro=[_item(r"C:\o\A.MOV", 1.0, 3.0),
                           _item(r"C:\o\A.WAV", 0.0, 2.0, midia="audio")])
    plano = XA.plano_nativo(pilhas, {}, seq_nome="DECUPADO_OURO")
    assert [it["nome"] for it in plano["video"][3]["itens"]] == ["A.MOV"]
    assert [it["nome"] for it in plano["audio"][3]["itens"]] == ["A.WAV"]


def test_plano_sem_audio_nao_inventa_tracks_de_audio():
    plano = XA.plano_nativo(_pilhas(ouro=[_item(r"C:\o\A.MOV", 1.0, 3.0)]), {},
                            seq_nome="DECUPADO_OURO")
    assert plano["audio"] == []


# --------------------------------------------------------------------------- #
# 2) o plano diz QUAIS masters a rota nativa precisa — cada um UMA vez
# --------------------------------------------------------------------------- #

def test_cada_master_aparece_uma_unica_vez_na_lista_de_midias():
    """O coracao do bloco: 3 takes do mesmo arquivo pedem 1 master, nao 3. E' o que
    permite ao jsx conferir/importar a midia uma vez em vez de por take."""
    pilhas = _pilhas(ouro=[_item(r"C:\o\A.MOV", 1.0, 2.0),
                           _item(r"C:\o\A.MOV", 5.0, 6.0),
                           _item(r"C:\o\B.MOV", 0.0, 1.0)],
                     lixo=[_item(r"C:\o\A.MOV", 9.0, 9.5)])
    plano = XA.plano_nativo(pilhas, {}, seq_nome="DECUPADO_OURO")
    assert plano["midias"] == [r"C:\o\A.MOV", r"C:\o\B.MOV"]


def test_o_plano_carrega_a_geometria_da_sequencia():
    """Sem fps/w/h o jsx nao consegue criar a sequencia com o formato do XMEML."""
    plano = XA.plano_nativo(_pilhas(ouro=[_item(r"C:\o\A.MOV", 0.0, 1.0)]), {},
                            seq_nome="DECUPADO_OURO")
    assert plano["seq"]["nome"] == "DECUPADO_OURO"
    assert plano["seq"]["fps"] == XA.SEQ["fps"]
    assert plano["seq"]["w"] == XA.SEQ["w"]
    assert plano["seq"]["h"] == XA.SEQ["h"]


def test_cada_track_do_plano_diz_a_pilha_e_o_rotulo_de_cor_do_xml():
    """A identidade da pilha e' a TRACK (V1 lixo ... V4 ouro), igual ao XMEML; a cor
    viaja pelo NOME do rotulo, o mesmo que o XML escreve em <label2>."""
    plano = XA.plano_nativo(_pilhas(), {}, seq_nome="DECUPADO_OURO")
    assert [t["pilha"] for t in plano["video"]] == list(XA.ORDEM_TRACKS)
    assert [t["label"] for t in plano["video"]] == [XA.LABELS[p] for p in XA.ORDEM_TRACKS]


# --------------------------------------------------------------------------- #
# 3) o plano vai pro disco junto do XML, da MESMA fonte
# --------------------------------------------------------------------------- #

def test_entrega_grava_o_plano_ao_lado_do_xml(tmp_path):
    """`_gravar_entrega` projeta o manifesto em XML; agora projeta tambem o plano —
    das MESMAS `pilhas`, senao os dois divergem com o tempo."""
    import json

    from brain import decupar_pipeline as P

    man = {
        "originais": {"C0001": str(tmp_path / "C0001.MOV")},
        "takes": [{"src": "C0001", "in": 1.0, "out": 3.0, "pilha": "ouro"}],
        "lixo": [],
        "sequencia": {"fps": 29.97, "w": 1920, "h": 1080},
        "resolucoes": {},
    }
    man_path, xml_path, _dados, _pulados = P._gravar_entrega(
        str(tmp_path), "DECUPADO_OURO", man, "cronologica")
    plano_path = str(tmp_path / "DECUPADO_OURO_plano.json")
    import os
    assert os.path.exists(plano_path), "a entrega nao gravou o plano nativo"
    plano = json.loads(open(plano_path, encoding="utf-8").read())
    assert plano["seq"]["nome"] == "DECUPADO_OURO"
    assert plano["midias"] == [str(tmp_path / "C0001.MOV")]
    assert len(plano["video"][3]["itens"]) == 1


def test_entrega_leva_enquadramento_ao_plano_antes_da_rota_nativa(tmp_path):
    import json

    from brain import decupar_pipeline as P

    original = str(tmp_path / "VERTICAL.MOV")
    man = {
        "originais": {"VERTICAL": original},
        "takes": [{"src": "VERTICAL", "in": 0.0, "out": 1.0, "pilha": "ouro"}],
        "lixo": [],
        "sequencia": {"fps": 29.97, "w": 1080, "h": 1920},
        "resolucoes": {original: [1080, 1920]},
        "orientacoes": {original: {
            "codificada": [1920, 1080], "exibida": [1080, 1920],
            "rotacaoMetadado": -90, "rotacaoAplicar": 90,
            "proveniencia": "displaymatrix", "degradado": False,
        }},
    }

    P._gravar_entrega(str(tmp_path), "DECUPADO_OURO", man, "cronologica")
    plano = json.loads((tmp_path / "DECUPADO_OURO_plano.json").read_text(
        encoding="utf-8"))
    enquadramento = plano["video"][3]["itens"][0]["enquadramento"]
    assert enquadramento["aplicar"] is True
    assert enquadramento["politica"] == "ajustar"
    assert enquadramento["rotacao"] == 90


def test_plano_que_nao_conseguiu_ser_gravado_nao_fica_velho_no_disco(tmp_path,
                                                                    monkeypatch):
    """Se a gravacao do plano falhar, o plano da rodada ANTERIOR nao pode ficar ao
    lado do XML novo: a rota nativa monta o que o plano diz, e o editor veria o
    decupado antigo calado. Sem plano ela cai na rota XMEML, que le' o XML novo."""
    import os

    from brain import decupar_pipeline as P

    plano_path = tmp_path / "DECUPADO_OURO_plano.json"
    plano_path.write_text('{"velho": true}', encoding="utf-8")

    real = P._escrever_json_atomico

    def falha_so_no_plano(path, dados, **kw):
        if str(path).endswith("_plano.json"):
            raise OSError("disco cheio")
        return real(path, dados, **kw)

    monkeypatch.setattr(P, "_escrever_json_atomico", falha_so_no_plano)

    man = {
        "originais": {"C0001": str(tmp_path / "C0001.MOV")},
        "takes": [{"src": "C0001", "in": 1.0, "out": 3.0, "pilha": "ouro"}],
        "lixo": [], "sequencia": {"fps": 29.97, "w": 1920, "h": 1080},
        "resolucoes": {},
    }
    P._gravar_entrega(str(tmp_path), "DECUPADO_OURO", man, "cronologica")

    assert not os.path.exists(plano_path), \
        "o plano velho sobreviveu ao XML novo — a rota nativa montaria o decupado antigo"
    assert os.path.exists(tmp_path / "DECUPADO_OURO.xml"), "a entrega caiu junto"
