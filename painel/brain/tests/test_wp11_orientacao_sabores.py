# -*- coding: utf-8 -*-
"""wp11 (26/08) — os três sabores de orientação passam inteiros pelo brain.

Clipes sintéticos minúsculos (ffmpeg lavfi), um por sabor:
  H    deitado 64×36, sem metadado;
  R90  o MESMO 64×36 com display matrix ±90 (celular/câmera em pé: pixels
       deitados, tag mandando exibir em pé);
  P    retrato verdadeiro 36×64, sem metadado.

Contrato que a aba Takes consome:
  * `manifesto.sondar` lê a rotação da tag (270 ou 90) e as dimensões CRUAS;
  * `xml_acervo._orientacoes` entrega `exibida` já girada (é o que vira
    `resolucoes` no manifesto do acervo);
  * o sprite 4×3 (`montar_tile`) nasce com a célula EM PÉ para R90 e P — o
    ffmpeg autorrotaciona — e a escala é pelo LADO MAIOR, pra célula em pé não
    custar 3× o JPEG de uma deitada.
"""
import os
import subprocess

import pytest

from brain.ingest import manifesto
from brain import xml_acervo
from brain.util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
from brain.visao import sprite


def _roda(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=60,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _ffmpeg_pronto():
    ff = resolver_ffmpeg()
    try:
        r = _roda([ff, "-hide_banner", "-loglevel", "error", "-display_rotation", "90",
                   "-f", "lavfi", "-i", "color=c=black:s=16x16:r=5:d=0.2", "-f", "null", "-"])
    except (OSError, subprocess.TimeoutExpired):
        return False
    return r.returncode == 0 and os.path.basename(resolver_ffprobe()).startswith("ffprobe")


pytestmark = pytest.mark.skipif(not _ffmpeg_pronto(),
                                reason="ffmpeg com -display_rotation não disponível")


def _dimensoes(caminho):
    r = _roda([resolver_ffprobe(), "-v", "error", "-select_streams", "v:0",
               "-show_entries", "stream=width,height", "-of", "csv=p=0", caminho])
    w, h = r.stdout.strip().split(",")[:2]
    return int(w), int(h)


@pytest.fixture(scope="module")
def sabores(tmp_path_factory):
    pasta = tmp_path_factory.mktemp("wp11")
    ff = resolver_ffmpeg()
    base = ["-hide_banner", "-loglevel", "error", "-y"]
    # mpeg4 nativo: o ffmpeg privado do runtime não traz libx264
    codec = ["-c:v", "mpeg4", "-q:v", "3", "-pix_fmt", "yuv420p"]
    h = str(pasta / "H_teste.mp4")
    assert _roda([ff] + base + ["-f", "lavfi", "-i", "testsrc=size=64x36:rate=10", "-t", "1.2"]
                 + codec + [h]).returncode == 0
    r90 = str(pasta / "R90_teste.mp4")
    assert _roda([ff] + base + ["-display_rotation", "-90", "-i", h, "-c", "copy", r90]).returncode == 0
    r90_mais = str(pasta / "R90mais_teste.mp4")
    assert _roda([ff] + base + ["-display_rotation", "90", "-i", h, "-c", "copy", r90_mais]).returncode == 0
    p = str(pasta / "P_teste.mp4")
    assert _roda([ff] + base + ["-f", "lavfi", "-i", "testsrc=size=36x64:rate=10", "-t", "1.2"]
                 + codec + [p]).returncode == 0
    return {"H": h, "R90": r90, "R90+": r90_mais, "P": p, "pasta": str(pasta)}


def test_sonda_le_rotacao_da_tag_e_dimensoes_cruas(sabores):
    h = manifesto.sondar(sabores["H"])
    r90 = manifesto.sondar(sabores["R90"])
    r90_mais = manifesto.sondar(sabores["R90+"])
    p = manifesto.sondar(sabores["P"])
    assert (h["largura"], h["altura"], h["rotacao"]) == (64, 36, 0)
    assert (r90["largura"], r90["altura"], r90["rotacao"]) == (64, 36, 270)
    assert (r90_mais["largura"], r90_mais["altura"], r90_mais["rotacao"]) == (64, 36, 90)
    assert (p["largura"], p["altura"], p["rotacao"]) == (36, 64, 0)


def test_orientacoes_do_manifesto_entregam_exibida_ja_girada(sabores):
    metas = xml_acervo._orientacoes([sabores["H"], sabores["R90"], sabores["R90+"], sabores["P"]])
    assert metas[sabores["H"]]["exibida"] == [64, 36]
    assert metas[sabores["H"]]["proveniencia"] == "dimensions"
    for chave in ("R90", "R90+"):
        meta = metas[sabores[chave]]
        assert meta["codificada"] == [64, 36]
        assert meta["exibida"] == [36, 64], chave
        assert abs(meta["rotacaoMetadado"]) == 90
        assert meta["rotacaoAplicar"] == 0          # o Premiere já aplica a tag
        assert meta["proveniencia"] == "displaymatrix"
    assert metas[sabores["P"]]["exibida"] == [36, 64]
    res = xml_acervo._resolucoes(list(metas), orientacoes=metas)
    assert res[sabores["R90"]] == [36, 64] and res[sabores["H"]] == [64, 36]


@pytest.mark.parametrize("chave, celula", [("H", (64, 36)), ("R90", (36, 64)),
                                            ("R90+", (36, 64)), ("P", (36, 64))])
def test_sprite_4x3_nasce_com_celula_na_orientacao_do_take(sabores, chave, celula):
    saida = os.path.join(sabores["pasta"], "sprite_%s.jpg" % chave.replace("+", "mais"))
    sprite.montar_tile(sabores[chave], 0.0, 1.2, saida, n=12, cols=4, cell_w=64)
    w, h = _dimensoes(saida)
    assert (w // 4, h // 3) == celula, "célula do sprite %s: %dx%d" % (chave, w // 4, h // 3)
    # lado maior = cell_w tanto deitado quanto em pé (orçamento de JPEG igual)
    assert max(w // 4, h // 3) == 64


def test_frame_unico_preserva_orientacao(sabores):
    saida = os.path.join(sabores["pasta"], "frame_r90.jpg")
    sprite.frame_unico(sabores["R90"], 0.3, saida, w=64)
    w, h = _dimensoes(saida)
    assert h > w, "o frame leve do take em pé tem de sair em pé (%dx%d)" % (w, h)
