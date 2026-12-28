# -*- coding: utf-8 -*-
"""A exportação é a única coisa que ESCREVE na biblioteca. O que ela leva (e o
que ela recusa a levar) é o contrato inteiro: manifesto + xml + sprites daquele
manifesto, e NADA do projeto de origem.

MUDANÇA DE CONTRATO (20/jul): o XML **não viaja mais** da origem. Ele é DERIVADO
do manifesto que ficou na biblioteca, na hora da exportação. O manifesto é a
fonte de verdade — o XML é só a projeção importável dele —, e copiar os dois
lados separadamente deixava eles dessincronizados. Medido no acervo real do
editor (FEIRA): o XML entregava 198 clipes no ouro e o manifesto dizia 164;
34 takes que ele DESCARTOU voltariam como ouro na importação."""
import json
import os
import xml.etree.ElementTree as ET

from brain import biblioteca as B


def _clipes_por_pilha(caminho):
    """{pilha -> nomes dos clipitems} do XMEML gravado na biblioteca. As tracks
    saem na ordem do gerador (lixo, duvida, variacao, ouro)."""
    raiz = ET.parse(str(caminho)).getroot()
    tracks = raiz.findall("./sequence/media/video/track")
    return {p: [c.find("name").text for c in tracks[i].findall("clipitem")]
            for i, p in enumerate(("lixo", "duvida", "variacao", "ouro"))}


def _projeto(tmp_path, manifesto="DECUPADO_OURO_manifest.json"):
    """Uma pasta de trabalho realista: manifesto + xml + sprites + o lixo do
    projeto que NÃO pode viajar junto."""
    pasta = tmp_path / "trabalho"
    (pasta / "sprites" / "takes").mkdir(parents=True)
    (pasta / "analise_fala").mkdir()
    dados = {
        "sequencia": {"fps": 23.976023976024, "w": 3840, "h": 2160},
        "originais_dir": "F:/ev",
        "originais": {"P1": "F:/ev/P1.MOV", "P2": "F:/ev/P2.MOV"},
        "proxies": {"P1": "F:/ev/Proxies/P1_Proxy.mov"},
        "resolucoes": {"F:/ev/P1.MOV": [3840, 2160]},
        # `pilha` é obrigatória num manifesto real (`selecionar` só devolve
        # candidato COM pilha) e agora é LIDA: o XML da biblioteca é derivado
        # daqui. A fixture antiga omitia — sobrevivia porque o XML era copiado
        # sem ninguém olhar o conteúdo.
        "takes": [{"src": "P1", "in": 0, "out": 2, "pilha": "ouro",
                   "sprite": "sprites/takes/P1_0.0.jpg"},
                  {"src": "P2", "in": 0, "out": 2, "pilha": "variacao",
                   "sprite": "sprites/takes/P2_0.0.jpg"}],
        "lixo": [{"src": "P1", "in": 9, "out": 10, "sprite": "sprites/takes/P1_9.0.jpg"}],
    }
    (pasta / manifesto).write_text(json.dumps(dados), encoding="utf-8")
    # XML da ORIGEM proposital: conteúdo que NÃO pode aparecer na biblioteca.
    (pasta / manifesto.replace("_manifest.json", ".xml")).write_text("<xmeml/>", encoding="utf-8")
    for nome in ("P1_0.0.jpg", "P2_0.0.jpg", "P1_9.0.jpg", "ORFAO_1.2.jpg"):
        (pasta / "sprites" / "takes" / nome).write_bytes(b"jpg")
    # estado do projeto — nada disto pode chegar na biblioteca
    (pasta / "vibe_projeto.json").write_text('{"identidade":{"id":"DOC1"}}', encoding="utf-8")
    (pasta / "DECUPADO_FALA_manifest.json").write_text("{}", encoding="utf-8")
    (pasta / "analise_fala" / "trechos.json").write_text("{}", encoding="utf-8")
    return pasta


def test_exporta_manifesto_xml_e_sprites_referenciados(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    destino = raiz / "FEIRA"
    assert (destino / "ACERVO_feira_manifest.json").exists()
    assert (destino / "ACERVO_feira.xml").exists()
    assert (destino / "sprites" / "takes" / "P1_0.0.jpg").exists()
    assert (destino / "sprites" / "takes" / "P2_0.0.jpg").exists()
    assert (destino / "sprites" / "takes" / "P1_9.0.jpg").exists()   # o lixo também tem miniatura
    assert r["takes"] == 2 and r["sprites"] == 3


def test_o_xml_da_biblioteca_e_derivado_do_manifesto_e_nao_copiado_da_origem(tmp_path):
    """O DEFEITO que isto fecha: manifesto e XML eram gravados como dois arquivos
    independentes, e dessincronizavam. No acervo real do editor o XML entregava
    198 clipes no ouro contra 164 no manifesto — 34 takes DESCARTADOS voltavam
    como ouro. Agora o XML é a projeção do manifesto que ficou na biblioteca."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    alvo = raiz / "FEIRA" / "ACERVO_feira.xml"
    assert alvo.read_text(encoding="utf-8") != "<xmeml/>", "o XML da origem viajou"
    pilhas = _clipes_por_pilha(alvo)
    assert pilhas["ouro"] == ["P1"]          # o take que o manifesto diz ser ouro
    assert pilhas["variacao"] == ["P2"]
    assert len(pilhas["lixo"]) == 1          # o descarte também entra, na track dele
    assert pilhas["duvida"] == []


def test_a_sequencia_recebe_o_NOME_que_o_editor_digitou(tmp_path):
    """O nome da sequência é o do acervo, não uma constante: o painel acha a
    timeline por padrão de nome, e dois acervos homônimos fazem 'trocar pela nova
    versão' apagar a timeline do acervo errado. Nome digitado é texto ARBITRÁRIO —
    o `&` cru faria o Premiere recusar a importação inteira."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json",
                   "Casamento João & Maria", str(raiz))

    raiz_xml = ET.parse(r["xml"]).getroot()
    assert raiz_xml.find("./sequence/name").text == "Casamento João & Maria"


def test_a_geometria_da_sequencia_sai_do_manifesto_exportado(tmp_path):
    """`SEQ` é global mutável e o gerador lê fps/w/h dele na hora de emitir. Sem
    o `update`, o XML sairia com a geometria do último acervo gerado na sessão —
    ou com o default 5888x3312 — em vez da do projeto do editor."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    fmt = ET.parse(r["xml"]).getroot().find(".//format/samplecharacteristics")
    assert fmt.find("width").text == "3840" and fmt.find("height").text == "2160"


def test_manifesto_com_pilha_desconhecida_recusa_sem_gravar_nada(tmp_path):
    """A recusa do gerador tem que chegar ANTES de qualquer escrita: um manifesto
    torto não pode deixar a biblioteca com metade da troca feita."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"
    dados = json.loads((pasta / "DECUPADO_OURO_manifest.json").read_text(encoding="utf-8"))
    dados["takes"][0]["pilha"] = "descartado"
    (pasta / "DECUPADO_OURO_manifest.json").write_text(json.dumps(dados), encoding="utf-8")

    try:
        B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
        assert False, "devia ter recusado"
    except ValueError as e:
        assert "descartado" in str(e)
    assert not (raiz / "FEIRA" / "ACERVO_feira_manifest.json").exists()
    assert not (raiz / "FEIRA" / "ACERVO_feira.xml").exists()


def test_nao_leva_sprite_orfao_nem_estado_do_projeto(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    destino = raiz / "FEIRA"
    assert not (destino / "sprites" / "takes" / "ORFAO_1.2.jpg").exists()
    assert not (destino / "vibe_projeto.json").exists()
    assert not (destino / "DECUPADO_FALA_manifest.json").exists()
    assert not (destino / "analise_fala").exists()


def test_carimba_o_nome_de_exibicao_dentro_do_manifesto(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    dados = json.loads((raiz / "FEIRA" / "ACERVO_feira_manifest.json").read_text(encoding="utf-8"))
    assert dados["acervo_nome"] == "FEIRA"
    assert len(dados["takes"]) == 2     # o conteúdo viaja intacto


def test_exportacao_nao_modifica_a_origem(tmp_path):
    pasta = _projeto(tmp_path)
    antes = sorted(os.listdir(pasta))
    conteudo = (pasta / "DECUPADO_OURO_manifest.json").read_text(encoding="utf-8")

    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(tmp_path / "DECUPA.VIDEO Acervos"))

    assert sorted(os.listdir(pasta)) == antes
    assert (pasta / "DECUPADO_OURO_manifest.json").read_text(encoding="utf-8") == conteudo


def test_refazer_substitui_o_acervo_anterior(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"
    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz), modo="refazer")

    dados = json.loads((raiz / "FEIRA" / "ACERVO_feira_manifest.json").read_text(encoding="utf-8"))
    assert r["substituiu"] is True
    assert len(dados["takes"]) == 2     # não duplicou


def test_somar_junta_o_material_novo_e_pula_o_repetido(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"
    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    # segunda pasta: um arquivo repetido (P1) e um novo (P9)
    outra = tmp_path / "trabalho2"
    (outra / "sprites" / "takes").mkdir(parents=True)
    (outra / "DECUPADO_OURO_manifest.json").write_text(json.dumps({
        "originais": {"P1": "F:/ev/P1.MOV", "P9": "F:/ev/P9.MOV"},
        "proxies": {}, "resolucoes": {}, "lixo": [],
        "takes": [{"src": "P1", "in": 4, "out": 5, "pilha": "ouro",
                   "sprite": "sprites/takes/P1_4.0.jpg"},
                  {"src": "P9", "in": 0, "out": 2, "pilha": "ouro",
                   "sprite": "sprites/takes/P9_0.0.jpg"}],
    }), encoding="utf-8")
    for nome in ("P1_4.0.jpg", "P9_0.0.jpg"):
        (outra / "sprites" / "takes" / nome).write_bytes(b"jpg")

    r = B.exportar(str(outra), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz), modo="somar")

    destino = raiz / "FEIRA"
    dados = json.loads((destino / "ACERVO_feira_manifest.json").read_text(encoding="utf-8"))
    assert [t["src"] for t in dados["takes"]] == ["P1", "P2", "P9"]
    assert r["pulados"] == ["P1"]
    assert (destino / "sprites" / "takes" / "P9_0.0.jpg").exists()
    # o sprite do P1 que já estava na biblioteca continua lá e NÃO entra em faltando
    assert (destino / "sprites" / "takes" / "P1_0.0.jpg").exists()
    assert r["sprites_faltando"] == []


def test_somar_com_src_repetido_de_outra_pasta_recusa_sem_gravar(tmp_path):
    """A recusa de colisão da `acervos.fundir` tem que chegar inteira na
    biblioteca: fundir dois cartões com C0001 faria o take antigo apontar pro
    arquivo novo, e o acervo bom já estaria sobrescrito no disco."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"
    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
    alvo = raiz / "FEIRA" / "ACERVO_feira_manifest.json"
    antes = alvo.read_text(encoding="utf-8")

    outra = tmp_path / "trabalho3"
    outra.mkdir()
    (outra / "DECUPADO_OURO_manifest.json").write_text(json.dumps({
        "originais": {"P1": "G:/OUTRO_CARTAO/P1.MOV"}, "proxies": {},
        "resolucoes": {}, "lixo": [], "takes": [{"src": "P1", "in": 0, "out": 1}],
    }), encoding="utf-8")

    try:
        B.exportar(str(outra), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz), modo="somar")
        assert False, "devia ter recusado"
    except B.ErroDeAcervo as e:
        assert "P1" in str(e)
    assert alvo.read_text(encoding="utf-8") == antes


def test_sprite_sumido_da_origem_e_reportado_sem_quebrar(tmp_path):
    pasta = _projeto(tmp_path)
    os.remove(pasta / "sprites" / "takes" / "P2_0.0.jpg")

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(tmp_path / "DECUPA.VIDEO Acervos"))

    assert r["sprites_faltando"] == ["sprites/takes/P2_0.0.jpg"]
    assert r["sprites"] == 2


def test_manifesto_de_acervo_ja_nomeado_tambem_exporta(tmp_path):
    pasta = _projeto(tmp_path, manifesto="ACERVO_formatura_manifest.json")

    r = B.exportar(str(pasta), "ACERVO_formatura_manifest.json", "Formatura Mônica",
                   str(tmp_path / "DECUPA.VIDEO Acervos"))

    destino = tmp_path / "DECUPA.VIDEO Acervos" / "Formatura Mônica"
    assert (destino / "ACERVO_formatura-monica_manifest.json").exists()
    assert (destino / "ACERVO_formatura-monica.xml").exists()
    assert r["destino"] == str(destino)


def test_nome_com_caractere_proibido_no_windows_vira_pasta_valida():
    assert B.pasta_segura('FEIRA: 2026/2027') == "FEIRA 2026 2027"
    assert B.pasta_segura("  NOITE  B2B  ") == "NOITE B2B"
    assert B.pasta_segura("///") == "acervo"      # sobrou nada -> slug
    assert B.pasta_segura("CON") == "CON_"        # reservado do Windows -> sufixo (slug 'con' seria reservado igual)


def test_manifesto_inexistente_da_erro_claro(tmp_path):
    try:
        B.exportar(str(tmp_path), "NAO_EXISTE_manifest.json", "X", str(tmp_path / "lib"))
        assert False, "devia ter levantado"
    except ValueError as e:
        assert "manifesto" in str(e).lower()


def test_raiz_padrao_e_documents_vibe_acervos():
    assert B.raiz_padrao().replace("\\", "/").endswith("Documents/DECUPA.VIDEO Acervos")


import subprocess
import sys as _sys

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(B.__file__)), "biblioteca.py")


def test_cli_imprime_resumo_e_progresso(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"

    r = subprocess.run([_sys.executable, SCRIPT,
                        "--pasta", str(pasta),
                        "--manifesto", "DECUPADO_OURO_manifest.json",
                        "--nome", "FEIRA",
                        "--raiz", str(raiz)],
                       capture_output=True, text=True, encoding="utf-8")

    assert r.returncode == 0, r.stderr
    linhas = [l for l in r.stdout.splitlines() if l.startswith("RESUMO ")]
    assert len(linhas) == 1
    resumo = json.loads(linhas[0][len("RESUMO "):])
    assert resumo["nome"] == "FEIRA"
    assert resumo["takes"] == 2
    assert resumo["manifesto"].endswith("ACERVO_feira_manifest.json")
    assert any(l.startswith("PROGRESS ") for l in r.stdout.splitlines())


def test_cli_com_manifesto_ausente_sai_com_erro_legivel(tmp_path):
    r = subprocess.run([_sys.executable, SCRIPT,
                        "--pasta", str(tmp_path), "--manifesto", "SUMIU_manifest.json",
                        "--nome", "X", "--raiz", str(tmp_path / "lib")],
                       capture_output=True, text=True, encoding="utf-8")

    assert r.returncode != 0
    assert "manifesto" in (r.stderr or "").lower()


def test_cli_com_colisao_de_cartao_sai_com_erro_do_editor(tmp_path):
    """ErroDeAcervo tambem tem que virar saida legivel: se escapasse como
    traceback, o painel mostraria pilha de Python pro editor."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "DECUPA.VIDEO Acervos"
    subprocess.run([_sys.executable, SCRIPT, "--pasta", str(pasta),
                    "--manifesto", "DECUPADO_OURO_manifest.json",
                    "--nome", "FEIRA", "--raiz", str(raiz)],
                   capture_output=True, text=True, encoding="utf-8")

    outra = tmp_path / "trabalho9"
    outra.mkdir()
    (outra / "DECUPADO_OURO_manifest.json").write_text(json.dumps({
        "originais": {"P1": "G:/OUTRO/P1.MOV"}, "proxies": {}, "resolucoes": {},
        "lixo": [], "takes": [{"src": "P1", "in": 0, "out": 1}],
    }), encoding="utf-8")

    r = subprocess.run([_sys.executable, SCRIPT, "--pasta", str(outra),
                        "--manifesto", "DECUPADO_OURO_manifest.json",
                        "--nome", "FEIRA", "--raiz", str(raiz), "--modo", "somar"],
                       capture_output=True, text=True, encoding="utf-8")

    assert r.returncode != 0
    assert "Traceback" not in (r.stderr or "")
    assert "acervos separados" in (r.stderr or "")
