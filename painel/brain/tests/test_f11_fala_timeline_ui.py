# -*- coding: utf-8 -*-
"""F11: fluxo visível da fala selecionada no Diretor."""
from __future__ import annotations

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_fluxo_js_continua_valido():
    subprocess.run(
        ["node", "--check", str(FLUXO)], cwd=ROOT, check=True,
        capture_output=True, text=True, timeout=30,
    )


def test_diretor_expoe_captura_transcricao_e_adocao_em_botoes():
    js = FLUXO.read_text(encoding="utf-8")
    assert "Usar fala selecionada" in js
    assert 'evalJsx("editarCapturarFalaSelecionada"' in js
    assert "Transcrever/adotar" in js
    assert '"--speech-layer-out"' in js
    assert "A transcrição é pesada" in js
    assert "fala e áudio manuais continuam iguais" in js


def test_rascunho_guarda_entidade_existente_e_montagem_nao_gera_fala_nova():
    js = FLUXO.read_text(encoding="utf-8")
    estado = js[js.index("function estadoDiretorDuravel"):
                js.index("function persistirRascunhoDiretor")]
    assert "d.falaExistente" in estado
    assert 'mode === "existingTimeline"' in estado

    rodar = js[js.index("async function rodarDiretor"):
               js.index("VIBE.estacoes.refinar")]
    # WP1 (26/08): o argv nasce em diretor-args.js — o host só entrega o caminho
    assert "pedido.falaExistentePath = caminhoFalaExistente" in rodar
    args_js = (ROOT / "extension-vibe" / "js" / "v4" / "diretor-args.js").read_text(encoding="utf-8")
    assert 'args.push("--fala-existente", str(p.falaExistentePath))' in args_js
    assert "falaExistente && roteiroFala" not in rodar
    assert "falaExistente ? cj : \"\"" not in rodar, (
        "fala existente não pode acionar ducking")
    assert "somente B-roll acima" in rodar
    assert "cortes, posição, ganho e áudio manuais ficam como estão" in rodar
    assert "fala, cortes, ganho e áudio manuais intactos" in rodar


def test_fala_existente_confere_a_origem_e_monta_na_irma():
    js = FLUXO.read_text(encoding="utf-8")
    rodar = js[js.index("async function rodarDiretor"):
               js.index("VIBE.estacoes.refinar")]
    assert "String(alvo.id) !== String(falaExistente.sequenceId)" in rodar
    assert "irma = true;" in rodar
    assert rodar.index("await ponte.duplicarSeq") < rodar.index("aplicarClipsResolvendoMidias")
