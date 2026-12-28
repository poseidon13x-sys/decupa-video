import json
import xml.etree.ElementTree as ET

import pytest

from brain import acervos, decupar_pipeline as P


def test_sem_acervo_o_prefixo_continua_o_de_hoje():
    """Este é o invariante que segura os 29 arquivos que citam DECUPADO_OURO."""
    assert P._prefixo_saida("DECUPADO_OURO", "", {}) == "DECUPADO_OURO"


def test_prefixo_do_acervo_vem_do_modulo_acervos():
    assert P._prefixo_saida("DECUPADO_OURO", "Formatura Mônica", {}) == "ACERVO_formatura-monica"


def test_prefixo_do_acervo_reusa_registro_existente():
    mapa = {"Formatura Mônica": "ACERVO_formatura-monica_manifest.json"}
    assert P._prefixo_saida("DECUPADO_OURO", "Formatura Mônica", mapa) == "ACERVO_formatura-monica"


def test_livre_selecao_ignora_acervo():
    # o Modo Livre tem campo próprio; acervo não pode sequestrar o prefixo dele
    assert P._prefixo_saida("LIVRE_SELECAO", "Qualquer", {}) == "LIVRE_SELECAO"


def test_prefixo_desvia_de_manifesto_orfao_em_disco(tmp_path):
    """vibe_projeto.json perdido + manifesto em disco: não pode sobrescrever."""
    (tmp_path / "ACERVO_formatura_manifest.json").write_text("{}", encoding="utf-8")
    assert P._prefixo_saida("DECUPADO_OURO", "Formatura", {}, str(tmp_path)) == "ACERVO_formatura_02"


def test_registro_grava_acervo_na_raiz_e_ponteiro_ativo(tmp_path):
    man = tmp_path / "ACERVO_x_manifest.json"
    man.write_text("{}", encoding="utf-8")

    acervos.registrar(str(tmp_path), "Evento X", str(man))

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"] == {"Evento X": "ACERVO_x_manifest.json"}
    assert mem["decupagens"]["movimento"] == "ACERVO_x_manifest.json"


def test_segundo_acervo_nao_apaga_o_primeiro(tmp_path):
    for nome, arq in (("A", "ACERVO_a_manifest.json"), ("B", "ACERVO_b_manifest.json")):
        (tmp_path / arq).write_text("{}", encoding="utf-8")
        acervos.registrar(str(tmp_path), nome, str(tmp_path / arq))

    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"] == {"A": "ACERVO_a_manifest.json", "B": "ACERVO_b_manifest.json"}
    assert mem["decupagens"]["movimento"] == "ACERVO_b_manifest.json"   # o último vira o ativo


def _man(takes, originais, lixo=None, resolucoes=None):
    return {"sequencia": {"fps": 30}, "originais_dir": "F:/ev",
            "originais": originais, "proxies": {},
            "resolucoes": resolucoes if resolucoes is not None else {"F:/ev/a.mov": [1920, 1080]},
            "takes": takes, "lixo": lixo or []}


def test_somar_funde_takes_e_pula_arquivo_repetido():
    velho = _man(
        takes=[{"src": "a", "in": 0, "out": 2}],
        originais={"a": "F:/ev/a.mov"},
        lixo=[{"src": "a", "in": 9, "out": 10}],
    )
    novo = _man(
        takes=[{"src": "a", "in": 5, "out": 6}, {"src": "b", "in": 0, "out": 3}],
        originais={"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"},
        resolucoes={"F:/ev/b.mov": [3840, 2160]},
    )

    out, pulados = P._fundir_manifestos(velho, novo)

    # 'a' já estava no acervo -> os takes novos dele são ignorados
    assert [t["src"] for t in out["takes"]] == ["a", "b"]
    assert [t["in"] for t in out["takes"]] == [0, 0]
    assert pulados == ["a"]
    assert out["originais"] == {"a": "F:/ev/a.mov", "b": "F:/ev/b.mov"}
    assert out["resolucoes"] == {"F:/ev/a.mov": [1920, 1080], "F:/ev/b.mov": [3840, 2160]}
    assert len(out["lixo"]) == 1


def test_somar_em_acervo_vazio_e_igual_a_refazer():
    novo = _man(takes=[{"src": "b", "in": 0, "out": 3}], originais={"b": "F:/ev/b.mov"})
    out, pulados = P._fundir_manifestos({}, novo)
    assert out["takes"] == novo["takes"]
    assert pulados == []


def test_somar_recusa_colisao_de_src_com_caminhos_diferentes():
    """Dois cartões com C0001.MP4: o schema chaveia `originais` por `src`, então não
    há como os dois conviverem. Fundir corromperia (o take velho passaria a apontar
    pro arquivo novo) -> falha alto, com mensagem que o painel mostra ao editor."""
    velho = _man(takes=[{"src": "C0001", "in": 0, "out": 2}],
                 originais={"C0001": "F:/CARD1/C0001.MP4"})
    novo = _man(takes=[{"src": "C0001", "in": 7, "out": 9}],
                originais={"C0001": "F:/CARD2/C0001.MP4"})

    with pytest.raises(P.ErroDeAcervo) as e:
        P._fundir_manifestos(velho, novo)
    assert "C0001" in str(e.value)
    assert "acervos separados" in str(e.value)


def test_somar_pula_arquivo_repetido_de_verdade_sem_erro():
    """Mesmo src E mesmo caminho = o MESMO arquivo: pular continua certo."""
    velho = _man(takes=[{"src": "a", "in": 0, "out": 2}], originais={"a": "F:/ev/a.mov"})
    novo = _man(takes=[{"src": "a", "in": 5, "out": 6}], originais={"a": "F:/ev/a.mov"})
    out, pulados = P._fundir_manifestos(velho, novo)
    assert pulados == ["a"] and [t["in"] for t in out["takes"]] == [0]


def test_somar_compara_caminho_normalizado():
    """Barra invertida do Windows não pode virar falsa colisão."""
    velho = _man(takes=[], originais={"a": "F:\\ev\\a.mov"})
    novo = _man(takes=[], originais={"a": "F:/ev/a.mov"})
    out, pulados = P._fundir_manifestos(velho, novo)
    assert pulados == ["a"]


def test_somar_preserva_o_nome_de_exibicao_do_acervo():
    velho = _man(takes=[], originais={})
    velho["acervo_nome"] = "Formatura Mônica"
    out, _ = P._fundir_manifestos(velho, _man(takes=[], originais={}))
    assert out["acervo_nome"] == "Formatura Mônica"


def test_ler_para_somar_devolve_o_manifesto_do_disco(tmp_path):
    man = tmp_path / "ACERVO_x_manifest.json"
    man.write_text(json.dumps({"takes": [{"src": "a"}]}), encoding="utf-8")
    assert P._ler_manifesto_para_somar(str(man))["takes"] == [{"src": "a"}]


# ---------------------------------------------------------------------------
# A entrega da decupagem: manifesto + XML.
#
# O XML era gravado ANTES da fusão dos manifestos, então `ACERVO_<slug>.xml`
# saía com só a decupagem NOVA enquanto o manifesto ao lado dele listava o
# acervo INTEIRO. O acervo já nascia torto, antes de chegar na biblioteca — o
# próprio código admitia a limitação em acervos.fundir.
# ---------------------------------------------------------------------------


def _clipes(xml_path):
    """Nomes dos clipitems do XMEML, de todas as tracks."""
    raiz = ET.parse(str(xml_path)).getroot()
    return sorted(c.find("name").text for c in raiz.iter("clipitem"))


def _entrega(takes, originais, seq=None):
    d = _man(takes=takes, originais=originais,
             resolucoes={p: [1920, 1080] for p in originais.values()})
    d["sequencia"] = seq or {"fps": 30, "w": 1920, "h": 1080}
    return d


def test_o_xml_da_decupagem_sai_do_manifesto_FUNDIDO(tmp_path):
    """O DEFEITO da raiz: somar gravava o XML só com a decupagem nova. O editor
    importava a parte B de um acervo cujo manifesto tinha A e B."""
    velho = _entrega([{"src": "a", "in": 0, "out": 2, "pilha": "ouro"}],
                     {"a": "F:/ev/a.mov"})
    (tmp_path / "ACERVO_x_manifest.json").write_text(json.dumps(velho), encoding="utf-8")
    novo = _entrega([{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                    {"b": "F:/ev/b.mov"})

    man_path, xml_path, dados, pulados = P._gravar_entrega(
        str(tmp_path), "ACERVO_x", novo, "cronologica", somar=True)

    assert [t["src"] for t in dados["takes"]] == ["a", "b"]
    assert _clipes(xml_path) == ["a", "b"], "o XML importável só tem a última parte"
    assert pulados == []


def test_sem_somar_o_xml_reflete_a_decupagem_deste_run(tmp_path):
    """INVARIANTE: fora do modo somar nada muda — o XML é a decupagem que acabou
    de sair."""
    novo = _entrega([{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                    {"b": "F:/ev/b.mov"})

    man_path, xml_path, dados, pulados = P._gravar_entrega(
        str(tmp_path), "ACERVO_x", novo, "cronologica")

    assert _clipes(xml_path) == ["b"]
    assert json.loads(open(man_path, encoding="utf-8").read())["takes"][0]["src"] == "b"


def test_a_sequencia_da_decupagem_recebe_o_nome_do_acervo(tmp_path):
    """O call site do pipeline chamava `gerar_xml` SEM `seq_nome`, então toda
    decupagem saía com a sequência chamada DECUPADO_OURO — inclusive as de
    acervo. Duas timelines homônimas no projeto, e o painel acha a sequência por
    padrão de nome."""
    novo = _entrega([{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                    {"b": "F:/ev/b.mov"})

    _m, xml_path, _d, _p = P._gravar_entrega(str(tmp_path), "ACERVO_x", novo, "cronologica")

    assert ET.parse(str(xml_path)).getroot().find("./sequence/name").text == "ACERVO_x"


def test_decupagem_sem_acervo_mantem_o_nome_de_sempre(tmp_path):
    """INVARIANTE: projeto sem acervo nomeado continua DECUPADO_OURO."""
    novo = _entrega([{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                    {"b": "F:/ev/b.mov"})

    _m, xml_path, _d, _p = P._gravar_entrega(str(tmp_path), "DECUPADO_OURO", novo, "cronologica")

    assert ET.parse(str(xml_path)).getroot().find("./sequence/name").text == "DECUPADO_OURO"


def test_a_geometria_do_xml_segue_o_manifesto_que_foi_gravado(tmp_path):
    """`fundir` mantém a `sequencia` do acervo VELHO. Gerando antes da fusão, o
    XML saía com a geometria da decupagem NOVA e o manifesto ao lado declarava
    outra — o XML tem que projetar o manifesto que ficou no disco."""
    velho = _entrega([{"src": "a", "in": 0, "out": 2, "pilha": "ouro"}],
                     {"a": "F:/ev/a.mov"}, seq={"fps": 30, "w": 4096, "h": 2160})
    (tmp_path / "ACERVO_x_manifest.json").write_text(json.dumps(velho), encoding="utf-8")
    novo = _entrega([{"src": "b", "in": 0, "out": 3, "pilha": "ouro"}],
                    {"b": "F:/ev/b.mov"}, seq={"fps": 30, "w": 1280, "h": 720})

    _m, xml_path, dados, _p = P._gravar_entrega(
        str(tmp_path), "ACERVO_x", novo, "cronologica", somar=True)

    fmt = ET.parse(str(xml_path)).getroot().find(".//format/samplecharacteristics")
    assert dados["sequencia"]["w"] == 4096
    assert fmt.find("width").text == "4096"


def test_colisao_de_cartao_no_somar_nao_grava_xml_nem_manifesto(tmp_path):
    """A recusa da fusão continua subindo pro `rodar` (que imprime ABORT e sai
    com 3) — e agora nada é gravado: o XML era escrito ANTES e ficava pra trás."""
    velho = _entrega([{"src": "C0001", "in": 0, "out": 2, "pilha": "ouro"}],
                     {"C0001": "F:/CARD1/C0001.MP4"})
    (tmp_path / "ACERVO_x_manifest.json").write_text(json.dumps(velho), encoding="utf-8")
    antes = (tmp_path / "ACERVO_x_manifest.json").read_text(encoding="utf-8")
    novo = _entrega([{"src": "C0001", "in": 7, "out": 9, "pilha": "ouro"}],
                    {"C0001": "F:/CARD2/C0001.MP4"})

    with pytest.raises(P.ErroDeAcervo):
        P._gravar_entrega(str(tmp_path), "ACERVO_x", novo, "cronologica", somar=True)

    assert not (tmp_path / "ACERVO_x.xml").exists()
    assert (tmp_path / "ACERVO_x_manifest.json").read_text(encoding="utf-8") == antes


def test_ler_para_somar_aborta_em_vez_de_virar_refazer(tmp_path):
    """Leitura falha (lock do antivírus/Premiere, drive de rede) não pode virar
    'refazer' em silêncio — isso substituiria um acervo bom."""
    man = tmp_path / "ACERVO_x_manifest.json"
    man.write_text("{lixo nao e json", encoding="utf-8")
    with pytest.raises(P.ErroDeAcervo) as e:
        P._ler_manifesto_para_somar(str(man))
    assert "refazer" in str(e.value)
