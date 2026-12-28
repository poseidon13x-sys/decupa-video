"""Endurecimento do gerador de XML dos ACERVOS (`gerar_xml`).

Contexto: a biblioteca de acervos vai REGERAR o XML a partir do manifesto (fonte
de verdade) em vez de copiar o XML gravado na decupagem. Antes de ligar a
regeracao, o gerador precisa aguentar o que a regeracao vai jogar nele:

  1. TEXTO ARBITRARIO — o nome do acervo e digitado pelo editor ("Casamento Joao
     & Maria"). Sem escape, o Premiere recusa o XML INTEIRO.
  2. DURACAO DOS MASTERS sem sondagem de midia — com o HD desligado `dur_frames`
     devolve None e o fallback assume. O fallback tem que ser o maior `out` de
     TODOS os clipitems daquele arquivo, nao o do primeiro visto.
  3. NOME DA SEQUENCIA por acervo — nome fixo poe duas timelines homonimas no
     projeto (e o painel apaga a errada).
"""
import json
import xml.etree.ElementTree as ET

import pytest

from brain import decupar_ouro as D
from brain import reclassificar as R
from brain import reorganizar as reorg
from brain import xml_acervo as X


def _pilhas(itens_ouro):
    p = {k: [] for k in D.ORDEM_TRACKS}
    p["ouro"] = itens_ouro
    return p


def _parse(xml):
    """Parseia o XMEML (prova de que o Premiere aceitaria o arquivo)."""
    return ET.fromstring(xml)


# --------------------------------------------------------------------------- #
# 1) escape de texto arbitrario
# --------------------------------------------------------------------------- #

def test_nome_do_acervo_com_e_comercial_gera_xml_valido():
    """`Casamento Joao & Maria` como nome da sequencia: hoje o `&` cru quebra o
    documento inteiro (`not well-formed (invalid token)`) e o Premiere recusa a
    importacao. A fase seguinte passa o nome DIGITADO pelo editor aqui."""
    xml = D.gerar_xml(_pilhas([{"orig": r"C:\o\A.MOV", "in": 0.0, "out": 2.0}]), {},
                      seq_nome="Casamento Joao & Maria")
    raiz = _parse(xml)
    assert raiz.find("./sequence/name").text == "Casamento Joao & Maria"


def test_nome_de_arquivo_e_de_clipitem_com_caracteres_de_markup():
    """`&`, `<` e `>` podem chegar pelo nome do arquivo (basename do original) e
    pelo `nome` do clipitem (que carrega o sujeito vindo da visao)."""
    itens = [{"orig": r"C:\o\Festa & Cia <final>.MOV", "in": 0.0, "out": 2.0,
              "nome": "A_noiva & pai <hero>"}]
    xml = D.gerar_xml(_pilhas(itens), {}, seq_nome="ACERVO_x")
    raiz = _parse(xml)
    assert raiz.find(".//clipitem/name").text == "A_noiva & pai <hero>"
    assert raiz.find(".//clipitem/file/name").text == "Festa & Cia <final>.MOV"


# --------------------------------------------------------------------------- #
# 2) duracao do <file> (master na bin) sem sondagem de midia
# --------------------------------------------------------------------------- #

def _duracao_por_file(xml):
    """{id do <file> -> (duration declarada, maior out usado pelos clipitems)}."""
    raiz = _parse(xml)
    dur, maior_out = {}, {}
    for ci in raiz.iter("clipitem"):
        fid = ci.find("file").get("id")
        maior_out[fid] = max(maior_out.get(fid, 0), int(ci.find("out").text))
        el = ci.find("file/duration")
        if el is not None:
            dur[fid] = int(el.text)
    return {fid: (dur[fid], maior_out[fid]) for fid in dur}


def test_duracao_do_master_cobre_o_maior_out_de_todos_os_clipitems():
    """Com o HD desligado `dur_frames` devolve None e o fallback assume. O <file>
    e' emitido no PRIMEIRO clipitem do arquivo, quando so' o `out` dele foi visto
    — os cortes seguintes, mais tarde na midia, ficam FORA da duracao declarada e
    o master aparece truncado na bin (medido no acervo real: 74 dos 91 <file>).

    O maior `out` pode estar em QUALQUER track: aqui o `<file>` nasce no clipitem
    curto da `duvida` (emitida antes) e o corte tardio esta no `ouro`."""
    orig = r"C:\midia\ausente\A.MOV"      # nao sonda -> exercita o fallback
    pilhas = {k: [] for k in D.ORDEM_TRACKS}
    pilhas["duvida"] = [{"orig": orig, "in": 0.0, "out": 2.0}]
    pilhas["ouro"] = [{"orig": orig, "in": 100.0, "out": 108.0}]
    xml = D.gerar_xml(pilhas, {}, seq_nome="ACERVO_x")
    for fid, (dur, maior_out) in _duracao_por_file(xml).items():
        assert dur >= maior_out, f"{fid}: duration {dur} < maior out {maior_out}"


def test_duracao_do_master_cobre_o_maior_out_dentro_da_mesma_track():
    """Mesmo defeito sem depender da ordem das tracks: dois cortes do mesmo
    arquivo na MESMA pilha, o tardio depois do curto."""
    orig = r"C:\midia\ausente\B.MOV"
    pilhas = _pilhas([{"orig": orig, "in": 0.0, "out": 1.0},
                      {"orig": orig, "in": 300.0, "out": 310.0}])
    xml = D.gerar_xml(pilhas, {}, seq_nome="ACERVO_x")
    for fid, (dur, maior_out) in _duracao_por_file(xml).items():
        assert dur >= maior_out, f"{fid}: duration {dur} < maior out {maior_out}"


# --------------------------------------------------------------------------- #
# 3) nome da sequencia = nome do acervo
# --------------------------------------------------------------------------- #

def _manifest_min():
    return {"sequencia": {"fps": 24, "w": 1920, "h": 1080},
            "originais_dir": "C:/orig",
            "originais": {"A": "C:/orig/A.mp4"},
            "resolucoes": {},
            "takes": [{"src": "A", "in": 1.0, "out": 3.0, "pilha": "ouro", "grupo": 1}],
            "lixo": []}


def test_seq_nome_de_deriva_do_manifesto_do_acervo():
    """Mesma derivacao de reclassificar.seq_nome_reclass, agora compartilhada:
    o nome da SEQUENCIA sai do manifesto, nao de uma constante."""
    assert D.seq_nome_de("C:/p/ACERVO_formatura-monica_manifest.json",
                         "_TEMA") == "ACERVO_formatura-monica_TEMA"
    assert D.seq_nome_de("C:/p/ACERVO_feira_manifest.json") == "ACERVO_feira"


def test_seq_nome_de_cai_no_legado_sem_acervo():
    """INVARIANTE: projeto antigo (sem acervo) nao pode mudar de nome."""
    assert D.seq_nome_de("C:/p/DECUPADO_OURO_manifest.json", "_RECLASS") == "DECUPADO_OURO_RECLASS"
    assert D.seq_nome_de(None, "_RECLASS") == "DECUPADO_OURO_RECLASS"
    assert D.seq_nome_de("", "_TEMA") == "DECUPADO_OURO_TEMA"


def test_reorganizar_nomeia_a_sequencia_pelo_acervo(tmp_path):
    """DEFEITO: reorganizar dois acervos diferentes produzia DUAS timelines com o
    MESMO nome interno (DECUPADO_OURO_TEMA). O painel busca a sequencia por padrao
    de nome — 'trocar pela nova versao' recolhe e apaga a timeline do acervo
    errado, e 'ver na timeline' mexe o cursor na sequencia que estiver aberta."""
    manp = tmp_path / "ACERVO_formatura-monica_manifest.json"
    manp.write_text(json.dumps(_manifest_min()), encoding="utf-8")
    saida = tmp_path / "ACERVO_formatura-monica_TEMA.xml"
    reorg.main_args(str(manp), str(saida), "tema")
    xml = saida.read_text(encoding="utf-8")
    assert "<name>ACERVO_formatura-monica_TEMA</name>" in xml
    assert "DECUPADO_OURO" not in xml


def test_reorganizar_projeto_legado_mantem_o_nome_de_sempre(tmp_path):
    """INVARIANTE: sem acervo nomeado, o nome da sequencia e o de sempre."""
    manp = tmp_path / "DECUPADO_OURO_manifest.json"
    manp.write_text(json.dumps(_manifest_min()), encoding="utf-8")
    saida = tmp_path / "DECUPADO_OURO_CRONOLOGICA.xml"
    reorg.main_args(str(manp), str(saida), "cronologica")
    assert "<name>DECUPADO_OURO_CRONOLOGICA</name>" in saida.read_text(encoding="utf-8")


def test_seq_nome_reclass_continua_com_o_mesmo_contrato():
    """A reclassificacao ja resolvia isso; passou a delegar no helper unico e o
    contrato dela nao pode mudar."""
    assert R.seq_nome_reclass("C:/p/ACERVO_x_manifest.json") == "ACERVO_x_RECLASS"
    assert R.seq_nome_reclass("C:/p/DECUPADO_OURO_manifest.json") == "DECUPADO_OURO_RECLASS"
    assert R.seq_nome_reclass(None) == "DECUPADO_OURO_RECLASS"


def test_acervo_com_e_comercial_no_nome_da_sequencia_via_reorganizar(tmp_path):
    """Os consertos 1 e 3 se encontram: o nome do acervo vira nome de sequencia,
    e nome de acervo e' texto digitado pelo editor."""
    manp = tmp_path / "ACERVO_casamento-joao-&-maria_manifest.json"
    manp.write_text(json.dumps(_manifest_min()), encoding="utf-8")
    saida = tmp_path / "saida.xml"
    reorg.main_args(str(manp), str(saida), "cronologica")
    raiz = _parse(saida.read_text(encoding="utf-8"))
    assert raiz.find("./sequence/name").text == "ACERVO_casamento-joao-&-maria_CRONOLOGICA"


# --------------------------------------------------------------------------- #
# 4) modulo puro (a biblioteca de acervos nao pode arrastar numpy/visao)
# --------------------------------------------------------------------------- #

def test_xml_acervo_importa_sem_numpy_nem_visao():
    """`brain/biblioteca.py` e' deliberadamente leve (stdlib + acervos). Pra
    REGERAR o XML a partir do manifesto ela precisa de gerar_xml E de
    montar_pilhas (manifesto -> pilhas), e importar decupar_ouro/reorganizar
    arrastaria numpy + brain.of + brain.visao (~0,18 s so' de import). Os dois
    moram no modulo puro.

    O caminho INTEIRO da regeracao e' exercitado aqui (montar_pilhas + gerar_xml),
    nao so' o import: um `import numpy` escondido dentro da funcao passaria por um
    teste que so' importa o modulo."""
    import subprocess
    import sys as _sys
    cod = ("import sys, json; import brain.xml_acervo as X; "
           "man = {'originais': {'A': 'C:/o/A.mp4'}, 'lixo': [], "
           "'takes': [{'src': 'A', 'in': 1.0, 'out': 3.0, 'pilha': 'ouro'}]}; "
           "pilhas, cron = X.montar_pilhas(man, 'cronologica'); "
           "print(','.join(m for m in ('numpy', 'cv2', 'brain.of', 'brain.visao') "
           "if m in sys.modules) or 'LIMPO'); "
           "print(X.gerar_xml(pilhas, {}, seq_nome='t')[:5])")
    r = subprocess.run([_sys.executable, "-c", cod], capture_output=True, text=True,
                       cwd=str(__import__("pathlib").Path(__file__).resolve().parents[2]))
    assert r.returncode == 0, r.stderr
    linhas = r.stdout.split()
    assert linhas[0] == "LIMPO", f"modulo puro arrastou: {linhas[0]}"
    assert linhas[1] == "<?xml"


def test_decupar_ouro_reexporta_os_nomes_do_gerador():
    """Padrao do decupar_pipeline.ErroDeAcervo: a implementacao muda de casa, os
    nomes continuam onde reorganizar/reclassificar/narrativa/pipeline ja chamam."""
    from brain import xml_acervo as X
    for nome in ("gerar_xml", "seq_nome_de", "LABELS", "ORDEM_TRACKS", "TICKS", "_rate",
                 "_resolucoes", "_xml"):
        assert getattr(D, nome) is getattr(X, nome), nome


def test_seq_global_e_o_MESMO_objeto_nos_dois_modulos():
    """SEQ e' global MUTAVEL: decupar_pipeline, reorganizar e reclassificar fazem
    `D.SEQ.update(...)` e o gerador le' o global na hora de emitir. Se a extracao
    tivesse feito uma COPIA, a geometria da sequencia (fps/w/h) do projeto do
    editor pararia de chegar no XML. Ver a nota de divida tecnica no modulo."""
    from brain import xml_acervo as X
    assert D.SEQ is X.SEQ
    orig = dict(D.SEQ)
    try:
        D.SEQ.update({"fps": 25.0, "w": 4096, "h": 2160})
        xml = D.gerar_xml({"ouro": [{"orig": r"C:\o\A.MOV", "in": 0.0, "out": 2.0}]}, {},
                          seq_nome="t")
        raiz = _parse(xml)
        assert raiz.find(".//format/samplecharacteristics/width").text == "4096"
    finally:
        D.SEQ.clear()
        D.SEQ.update(orig)


# --------------------------------------------------------------------------- #
# 5) montar_pilhas (manifesto -> pilhas) no modulo puro, e endurecido
#
# A biblioteca de acervos vai chamar esta funcao com manifesto que ela LEU DO
# DISCO — inclusive manifesto de acervo antigo, meio gravado, ou editado a mao.
# Acesso direto (`man["takes"]`, `pilhas[t["pilha"]]`) vira KeyError cru no
# painel do editor.
# --------------------------------------------------------------------------- #


def test_montar_pilhas_mora_no_modulo_puro():
    """Mesmo padrao da extracao do gerador: a implementacao muda de casa, o nome
    continua onde `reorganizar` e `reclassificar` ja chamam."""
    from brain import xml_acervo as X
    assert reorg.montar_pilhas is X.montar_pilhas


def test_montar_pilhas_sem_takes_e_sem_lixo_devolve_pilhas_vazias():
    """Manifesto sem as listas nao e' corrupcao — acervo pode nao ter lixo, e a
    fusao de um acervo vazio nao carrega `takes`. Tem que sair pilha vazia, nao
    KeyError."""
    from brain import xml_acervo as X
    pilhas, cron = X.montar_pilhas({"originais": {}}, "cronologica")
    assert sorted(pilhas) == sorted(X.ORDEM_TRACKS)
    assert sum(len(v) for v in pilhas.values()) == 0
    assert cron is True


def test_montar_pilhas_com_pilha_desconhecida_recusa_em_portugues():
    """Pilha que nao existe no XMEML de 4 tracks: parar e DIZER e' melhor que
    KeyError cru — e melhor que chutar uma track, que poria material descartado
    de volta no ouro."""
    from brain import xml_acervo as X
    man = {"originais": {"A": "C:/o/A.mp4"}, "lixo": [],
           "takes": [{"src": "A", "in": 1.0, "out": 3.0, "pilha": "descartado"}]}
    with pytest.raises(ValueError) as e:
        X.montar_pilhas(man, "cronologica")
    msg = str(e.value)
    assert "descartado" in msg and "A" in msg
    assert "lixo/duvida/variacao/ouro" in msg


def test_montar_pilhas_com_take_sem_pilha_recusa_em_portugues():
    """`selecionar` so' devolve candidato COM pilha, entao take sem pilha e'
    manifesto corrompido/editado a mao. Mesma recusa."""
    from brain import xml_acervo as X
    man = {"originais": {"A": "C:/o/A.mp4"}, "lixo": [],
           "takes": [{"src": "A", "in": 1.0, "out": 3.0}]}
    with pytest.raises(ValueError) as e:
        X.montar_pilhas(man, "cronologica")
    assert "sem pilha" in str(e.value)


def test_montar_pilhas_separa_lixo_de_takes_e_preserva_a_ordem_tema():
    """Contrato de sempre, agora coberto no modulo novo: `lixo` e' lista propria
    (nao tem campo `pilha`), e em modo tema a ordenacao e' por grupo."""
    from brain import xml_acervo as X
    man = {"originais": {"A": "C:/o/A.mp4", "B": "C:/o/B.mp4"},
           "takes": [{"src": "A", "in": 1.0, "out": 3.0, "pilha": "ouro", "grupo": 2},
                     {"src": "B", "in": 0.0, "out": 2.0, "pilha": "ouro", "grupo": 1}],
           "lixo": [{"src": "A", "in": 9.0, "out": 10.0}]}
    pilhas, cron = X.montar_pilhas(man, "tema")
    assert cron is False
    assert [i["_src"] for i in pilhas["ouro"]] == ["B", "A"]
    assert len(pilhas["lixo"]) == 1


def _manifesto_vertical(com_audio=True, com_displaymatrix=True):
    original = "C:/orig/P1054884_FALA_VERTICAL.mp4"
    orientacao = {
        "codificada": [1920, 1080],
        "exibida": [1080, 1920] if com_displaymatrix else [1920, 1080],
        "rotacaoMetadado": -90 if com_displaymatrix else 0,
        "rotacaoAplicar": 0,
        "proveniencia": "displaymatrix" if com_displaymatrix else "dimensions",
        "degradado": False,
    }
    return {
        "sequencia": {"fps": 30000 / 1001, "w": 1080, "h": 1920},
        "originais": {"P1054884": original},
        "resolucoes": {original: [1080, 1920]},
        "orientacoes": {original: orientacao},
        "midias": {"P1054884": "video"},
        "audios": {"P1054884": com_audio},
        "takes": [{"src": "P1054884", "in": 1.0, "out": 3.0,
                   "pilha": "ouro", "grupo": 1,
                   "com_audio": com_audio}],
        "lixo": [],
    }


def test_reorganizar_roundtrip_preserva_audio_orientacao_e_sequencia_do_manifesto(
        tmp_path):
    """RED fisico A13: regenerar o XML nao pode voltar ao canvas aberto no
    Premiere, perder o displaymatrix nem transformar o take em video mudo."""
    man = _manifesto_vertical(com_audio=True, com_displaymatrix=True)
    manp = tmp_path / "DECUPADO_FALA_manifest.json"
    saida = tmp_path / "DECUPADO_FALA_CRONOLOGICA.xml"
    manp.write_text(json.dumps(man), encoding="utf-8")

    global_antes = dict(D.SEQ)
    try:
        # Simula uma sequencia preexistente e incompatível no projeto aberto.
        D.SEQ.update({"fps": 24.0, "w": 5888, "h": 3312})
        reorg.main_args(str(manp), str(saida), "cronologica")
    finally:
        D.SEQ.clear()
        D.SEQ.update(global_antes)

    raiz = _parse(saida.read_text(encoding="utf-8"))
    formato = raiz.find("./sequence/media/video/format/samplecharacteristics")
    assert formato.findtext("width") == "1080"
    assert formato.findtext("height") == "1920"
    video = raiz.find("./sequence/media/video/track[4]/clipitem")
    parametros = {p.findtext("parameterid"): p.findtext("value")
                  for p in video.findall("./filter/effect/parameter")}
    # O displaymatrix -90 precisa virar Motion +90; copiar o sinal deixou a
    # pessoa de cabeça para baixo na prova física A16.
    assert parametros["rotation"] == "90"
    assert parametros["scale"] == "100"
    assert raiz.find("./sequence/media/audio/track[4]/clipitem") is not None


def test_roundtrip_video_sem_audio_nao_cria_track_e_sem_displaymatrix_fica_rot0():
    man = _manifesto_vertical(com_audio=False, com_displaymatrix=False)
    pilhas, cronologico = X.montar_pilhas(man, "cronologica")
    xml = X.gerar_xml(pilhas, man["resolucoes"], seq_nome="ROUNDTRIP",
                      ordenar_cronologico=cronologico, seq=man["sequencia"],
                      orientacoes=man["orientacoes"])
    raiz = _parse(xml)
    assert raiz.find("./sequence/media/audio") is None
    video = raiz.find("./sequence/media/video/track[4]/clipitem")
    parametros = {p.findtext("parameterid"): p.findtext("value")
                  for p in video.findall("./filter/effect/parameter")}
    assert parametros["rotation"] == "0"


# ---------------------------------------------------------------------------
# Acento no nome do clipe: TRANSLITERAR, nunca apagar
#
# Instrucao do editor (20/jul), verbatim: "c cedilha vira c, e sem circunflexo
# til agudo, nao pode quebrar em outras linguas, etc."
#
# O codigo antigo (`ord(ch) < 128`) APAGAVA o caractere: "cobranca" com cedilha
# virava "cobrana", "anfitriao" com til virava "anfitrio". Medido no acervo real
# do editor: 48 dos 567 sujeitos tem acento.
# ---------------------------------------------------------------------------


def test_acento_do_portugues_vira_a_letra_base_e_nao_some():
    from brain import xml_acervo as X
    assert X.sujeito_ascii("carro e posto de cobrança") == "carro-e-posto-de-cobra"
    assert X.sujeito_ascii("anfitrião") == "anfitriao"
    assert X.sujeito_ascii("segurança") == "seguranca"
    assert X.sujeito_ascii("Ação Coração") == "Acao-Coracao"


def test_nao_quebra_em_outras_linguas():
    """O que nao tem equivalente ASCII e' PRESERVADO, nao apagado — senao um
    sujeito inteiro em outra lingua viraria nome vazio."""
    from brain import xml_acervo as X
    assert X.sujeito_ascii("Москва") == "Москва"
    assert X.sujeito_ascii("東京") == "東京"
    assert X.sujeito_ascii("naïve café") == "naive-cafe"


def test_contrato_antigo_preservado_espaco_vira_traco_e_corta_em_22():
    from brain import xml_acervo as X
    assert X.sujeito_ascii("convidados conversando") == "convidados-conversando"
    assert len(X.sujeito_ascii("a" * 50)) == 22
    assert X.sujeito_ascii("") == ""
    assert X.sujeito_ascii(None) == ""


def test_sujeito_com_e_comercial_sobrevive_ao_escape_no_xml_final():
    """A transliteracao NAO escapa XML — quem escapa e' `_xml` na emissao.
    Este teste prova que os dois convivem sem duplicar entidade."""
    from brain import xml_acervo as X
    assert X.sujeito_ascii("noiva & pai") == "noiva-&-pai"
    assert X._xml(X.sujeito_ascii("noiva & pai")) == "noiva-&amp;-pai"
