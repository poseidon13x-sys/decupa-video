# -*- coding: utf-8 -*-
"""Item 2.2 do QA de 20/jul: "refazer" não refazia de verdade.

Reavaliado depois da regeração do XML (que fechou outros itens): dois defeitos de
MINIATURA sobreviveram, e um é de correção, não só cosmético.

  (a) o laço de sprites fazia `if os.path.exists(alvo): continue` — otimização
      certa pro SOMAR (o sprite compartilhado do acervo antigo vive só na
      biblioteca e não tem como vir da origem nova), mas ERRADA pro refazer: se o
      material novo trouxesse um sprite de mesmo caminho relativo e conteúdo
      diferente, a miniatura VELHA ficava sob o manifesto novo — thumbnail errado.

  (b) o resumo devolvia `copiados` — o contador da RODADA. No refazer do mesmo
      material, tudo já existia, `copiados` dava 0, e o painel dizia "0
      miniaturas" num acervo de 880.

O conserto: a origem, quando tem o sprite, sempre copia (refresca no refazer); e
o resumo passa a contar as miniaturas PRESENTES do acervo, não as da rodada.
"""
import json
from pathlib import Path

from brain import biblioteca as B


def _projeto(tmp_path, nome_pasta, sprite_bytes, src="P1"):
    """Pasta de trabalho com UM take de ouro e um sprite de conteúdo controlado —
    é o conteúdo do sprite que prova se o refazer refrescou ou deixou o velho."""
    pasta = tmp_path / nome_pasta
    (pasta / "sprites" / "takes").mkdir(parents=True)
    dados = {
        "sequencia": {"fps": 23.976023976024, "w": 3840, "h": 2160},
        "originais": {src: "F:/ev/%s.MOV" % src},
        "resolucoes": {"F:/ev/%s.MOV" % src: [3840, 2160]},
        # o rel path do sprite é FIXO ('P1_0.0.jpg') de propósito: os dois projetos
        # referenciam o mesmo caminho, só muda o conteúdo do arquivo
        "takes": [{"src": src, "in": 0, "out": 2, "pilha": "ouro",
                   "sprite": "sprites/takes/P1_0.0.jpg"}],
        "lixo": [],
    }
    (pasta / "DECUPADO_OURO_manifest.json").write_text(json.dumps(dados), encoding="utf-8")
    (pasta / "DECUPADO_OURO.xml").write_text("<xmeml/>", encoding="utf-8")
    (pasta / "sprites" / "takes" / "P1_0.0.jpg").write_bytes(sprite_bytes)
    return pasta


def test_refazer_com_material_diferente_refresca_a_miniatura(tmp_path):
    """(a) o thumbnail não pode ser o velho quando o material foi trocado."""
    raiz = tmp_path / "VIBE Acervos"
    p1 = _projeto(tmp_path, "t1", b"MINIATURA-VELHA")
    B.exportar(str(p1), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    p2 = _projeto(tmp_path, "t2", b"MINIATURA-NOVA")
    B.exportar(str(p2), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz), modo="refazer")

    guardado = (raiz / "FEIRA" / "sprites" / "takes" / "P1_0.0.jpg").read_bytes()
    assert guardado == b"MINIATURA-NOVA", "o refazer deixou a miniatura velha sob o manifesto novo"


def test_refazer_conta_as_miniaturas_do_acervo_nao_so_as_da_rodada(tmp_path):
    """(b) refazer o MESMO material não pode reportar '0 miniaturas' — o número
    que o painel mostra é o do acervo, não o dos arquivos copiados nesta rodada."""
    raiz = tmp_path / "VIBE Acervos"
    pasta = _projeto(tmp_path, "t1", b"jpg")
    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz), modo="refazer")

    assert r["sprites"] == 1, "o acervo tem 1 miniatura; o resumo disse %r" % r["sprites"]


def test_somar_ainda_conta_sprite_que_so_existe_na_biblioteca(tmp_path):
    """Regressão: no somar, o sprite do acervo antigo vive só na biblioteca (a
    origem nova não o tem). Ele continua contando como presente e NÃO pode virar
    'faltando' — cobrá-lo da origem nova o listaria como sumido."""
    raiz = tmp_path / "VIBE Acervos"
    p1 = _projeto(tmp_path, "t1", b"jpg-antigo", src="P1")
    B.exportar(str(p1), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    # material novo, com OUTRO original (P9) e outro sprite
    p2 = tmp_path / "t2"
    (p2 / "sprites" / "takes").mkdir(parents=True)
    dados2 = {
        "sequencia": {"fps": 23.976023976024, "w": 3840, "h": 2160},
        "originais": {"P9": "F:/ev/P9.MOV"},
        "resolucoes": {"F:/ev/P9.MOV": [3840, 2160]},
        "takes": [{"src": "P9", "in": 0, "out": 2, "pilha": "ouro",
                   "sprite": "sprites/takes/P9_0.0.jpg"}],
        "lixo": [],
    }
    (p2 / "DECUPADO_OURO_manifest.json").write_text(json.dumps(dados2), encoding="utf-8")
    (p2 / "DECUPADO_OURO.xml").write_text("<xmeml/>", encoding="utf-8")
    (p2 / "sprites" / "takes" / "P9_0.0.jpg").write_bytes(b"jpg-novo")

    r = B.exportar(str(p2), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz), modo="somar")

    assert r["sprites_faltando"] == [], "sprite do acervo antigo virou faltando: %r" % r["sprites_faltando"]
    assert r["sprites"] == 2, "somar tem 2 miniaturas (a antiga na biblioteca + a nova); disse %r" % r["sprites"]
