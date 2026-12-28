"""F13a — contratos puros do calibrador e do perfil por projeto.

Todos os sinais de movimento desta suíte são sintéticos. Nenhum teste abre mídia
do editor nem depende de F:/ ou G:/.
"""
import copy
import json
import os
import sys

import pytest

from brain import decupar_pipeline as P
from brain.calibrador_decupagem import (
    avaliar_candidatos,
    avaliar_deltas,
    criar_perfil_versionado,
)
from brain.of.presets import (
    ErroPerfilDecupagem,
    load_preset,
    normalizar_perfil_decupagem,
)


def _intervalos(*pares):
    return [{"in": a, "out": b} for a, b in pares]


def _candidato(**por_fonte):
    return {
        fonte: {"todos": intervalos, "aceitos": intervalos}
        for fonte, intervalos in por_fonte.items()
    }


def _region(mag, par=0.05):
    return [mag + par, mag - par] * 4


def _fluxo_sintetico(segmentos):
    """segmentos = (quantidade, magnitude, eixo-h); fps=24, passo=2."""
    frames = []
    indice = 0
    for quantidade, magnitude, horizontal in segmentos:
        for _ in range(quantidade):
            frames.append({
                "frame_index": indice,
                "magnitude": float(magnitude),
                "mean_h": float(horizontal),
                "mean_v": 0.0,
                "divergence": 0.0,
                "region_magnitudes": _region(float(magnitude)),
                "blur": 300.0,
            })
            indice += 2
    return {"fps": 24.0, "frames": frames}


def _perfil(projeto_id="PROJETO-A", revisao=2, deltas=None):
    return {
        "schema": 1,
        "id": "perfil-cirurgia",
        "projeto_id": projeto_id,
        "revisao": revisao,
        "preset_base": "bruto",
        "deltas": deltas or {"pause_min": 0.7, "smoothing_window": 6},
    }


def test_avalia_iou_merges_extras_perdidos_e_compara_antes_depois_sem_nota():
    amostras = [
        {"fonte_id": "A", "takes_editor": _intervalos((0, 2), (2, 4))},
        {"fonte_id": "B", "takes_editor": _intervalos((0, 2))},
    ]
    candidatos = {
        "baseline": _candidato(A=_intervalos((0, 4), (6, 7)), B=[]),
        "ajustado": _candidato(
            A=_intervalos((0, 2), (2, 4)),
            B=_intervalos((0, 2), (5, 6)),
        ),
    }

    resultado = avaliar_candidatos(amostras, candidatos, baseline="baseline")

    antes = resultado["avaliacoes"]["baseline"]
    depois = resultado["avaliacoes"]["ajustado"]
    assert antes["merges"] == 1
    assert antes["extras"] == 1
    assert antes["perdidos"] == 1
    assert depois["iou_medio"] == pytest.approx(1.0)
    assert depois["merges"] == 0
    assert depois["extras"] == 1
    assert depois["perdidos"] == 0
    assert resultado["recomendado"] == "ajustado"
    assert resultado["comparacao"]["iou_medio"] > 0
    assert resultado["comparacao"]["merges"] == -1
    assert "nota" not in json.dumps(resultado, ensure_ascii=False).casefold()


def test_iou_maior_nao_pode_esconder_merge_ou_extra_novo():
    amostras = [{"fonte_id": "A", "takes_editor": _intervalos((0, 2), (2, 4))}]
    candidatos = {
        "baseline": _candidato(A=_intervalos((0, 0.8), (3.2, 4))),
        # IoU médio sobe de 0,4 para 0,5, mas juntou os dois takes do editor.
        "perigoso_merge": _candidato(A=_intervalos((0, 4))),
        # IoU chega a 1, porém cria um take que o editor não marcou.
        "perigoso_extra": _candidato(A=_intervalos((0, 2), (2, 4), (8, 9))),
    }

    resultado = avaliar_candidatos(amostras, candidatos, baseline="baseline")

    assert resultado["avaliacoes"]["perigoso_merge"]["iou_medio"] > resultado["avaliacoes"]["baseline"]["iou_medio"]
    assert "merges" in resultado["avaliacoes"]["perigoso_merge"]["bloqueios"]
    assert "extras" in resultado["avaliacoes"]["perigoso_extra"]["bloqueios"]
    assert resultado["recomendado"] == "baseline"


@pytest.mark.parametrize("quantidade", [1, 7])
def test_amostra_usa_a_quantidade_recebida_sem_constante_magica(quantidade):
    takes = _intervalos(*[(float(i), float(i + 1)) for i in range(quantidade)])
    amostras = [{"fonte_id": "A", "takes_editor": takes}]
    resultado = avaliar_candidatos(
        amostras,
        {"baseline": _candidato(A=takes)},
        baseline="baseline",
    )

    assert resultado["amostra"]["takes_editor"] == quantidade
    assert resultado["amostra"]["fontes"] == 1
    assert "quantidade_minima" not in resultado["amostra"]


def test_varredura_reutilizavel_roda_sobre_fluxo_sintetico_sem_caminho_de_midia():
    fluxo = _fluxo_sintetico([
        (12, 3.0, 3.0),
        (8, 0.0, 0.0),
        (12, 3.0, 3.0),
    ])
    amostras = [{
        "fonte_id": "A",
        "takes_editor": _intervalos((0.0, 1.0), (40 / 24, 64 / 24)),
        "fluxo": fluxo,
        "shots": [(0.0, 10.0)],
    }]

    resultado = avaliar_deltas(
        amostras,
        {"baseline": {}, "junta_pausa": {"pause_min": 2.0}},
        baseline="baseline",
    )

    assert resultado["avaliacoes"]["baseline"]["merges"] == 0
    assert resultado["avaliacoes"]["junta_pausa"]["merges"] == 1
    assert "merges" in resultado["avaliacoes"]["junta_pausa"]["bloqueios"]
    assert resultado["deltas_recomendados"] == {}


def test_perfil_versionado_guarda_so_deltas_e_comparacao_reproduzivel():
    amostras = [{"fonte_id": "A", "takes_editor": _intervalos((0, 2))}]
    avaliacao = avaliar_candidatos(
        amostras,
        {
            "baseline": _candidato(A=_intervalos((0, 1))),
            "ajustado": _candidato(A=_intervalos((0, 2))),
        },
        baseline="baseline",
    )

    perfil = criar_perfil_versionado(
        projeto_id="PROJETO-A",
        perfil_id="perfil-cirurgia",
        revisao=3,
        deltas={"pause_min": 0.7},
        avaliacao=avaliacao,
        candidato="ajustado",
    )

    assert perfil["schema"] == 1
    assert perfil["projeto_id"] == "PROJETO-A"
    assert perfil["revisao"] == 3
    assert perfil["preset_base"] == "bruto"
    assert perfil["deltas"] == {"pause_min": 0.7}
    assert perfil["avaliacao"]["antes"]["iou_medio"] == pytest.approx(0.5)
    assert perfil["avaliacao"]["depois"]["iou_medio"] == pytest.approx(1.0)
    assert "static_threshold" not in perfil["deltas"]


def test_deltas_nao_mutam_bruto_e_perfil_de_outro_projeto_e_recusado():
    bruto_antes = load_preset("bruto")
    ajustado = load_preset("bruto", deltas={"pause_min": 0.9})
    bruto_depois = load_preset("bruto")

    assert ajustado["pause_min"] == 0.9
    assert bruto_depois == bruto_antes
    assert bruto_depois["pause_min"] != ajustado["pause_min"]
    with pytest.raises(ErroPerfilDecupagem, match="outro projeto"):
        normalizar_perfil_decupagem(_perfil("PROJETO-A"), projeto_id="PROJETO-B")
    with pytest.raises(ErroPerfilDecupagem, match="não pode alterar"):
        load_preset("bruto", deltas={"modo": "outro"})


def test_pipeline_default_mantem_cache_historico_e_perfil_ganha_cache_isolado(tmp_path):
    analise = str(tmp_path / "analise")
    perfil = normalizar_perfil_decupagem(_perfil(), projeto_id="PROJETO-A")

    assert P._caminho_fronteiras(analise, None) == os.path.join(analise, "fronteiras.json")
    caminho_1 = P._caminho_fronteiras(analise, perfil)
    caminho_2 = P._caminho_fronteiras(analise, copy.deepcopy(perfil))
    assert caminho_1 == caminho_2
    assert caminho_1 != os.path.join(analise, "fronteiras.json")
    assert "perfis_decupagem" in caminho_1


def test_pipeline_le_perfil_valida_dono_e_recusa_original_sem_gate(tmp_path):
    perfil_path = tmp_path / "perfil.json"
    perfil_path.write_text(json.dumps(_perfil()), encoding="utf-8")
    manifest = {"projeto_id": "PROJETO-A"}
    perfil = P._resolver_perfil_decupagem(str(perfil_path), manifest)
    fontes_original = P.fontes_selecao([{"original": "C:/fixture/original.mov", "proxy": None}])
    fontes_proxy = P.fontes_selecao([{
        "original": "C:/fixture/original.mov",
        "proxy": "C:/fixture/proxy.mp4",
    }])

    assert perfil["id"] == "perfil-cirurgia"
    with pytest.raises(ErroPerfilDecupagem, match="proxy"):
        P._validar_gate_midias_perfil(fontes_original, perfil, permitir_originais=False)
    P._validar_gate_midias_perfil(fontes_original, perfil, permitir_originais=True)
    P._validar_gate_midias_perfil(fontes_proxy, perfil, permitir_originais=False)
    assert P._resolver_perfil_decupagem(None, manifest) is None


def test_manifesto_carimba_perfil_e_fusao_preserva_origem_de_cada_fonte():
    perfil = normalizar_perfil_decupagem(_perfil(), projeto_id="PROJETO-A")
    novo = {"originais": {"B": "C:/fixture/B.mov"}, "takes": [], "lixo": []}
    P._carimbar_perfil_decupagem(novo, perfil, ["B"])

    assert novo["perfil_decupagem"]["schema"] == 1
    assert novo["perfil_decupagem"]["aplicacoes"][0]["perfil_id"] == "perfil-cirurgia"
    assert novo["perfil_decupagem"]["aplicacoes"][0]["revisao"] == 2
    assert novo["perfil_decupagem"]["aplicacoes"][0]["fontes"] == ["B"]

    velho = {"originais": {"A": "C:/fixture/A.mov"}, "takes": [], "lixo": []}
    combinado = P._combinar_perfis_decupagem(velho, novo)
    aplicacoes = combinado["aplicacoes"]
    assert any(a.get("baseline") is True and a["fontes"] == ["A"] for a in aplicacoes)
    assert any(a.get("perfil_id") == "perfil-cirurgia" and a["fontes"] == ["B"] for a in aplicacoes)


def test_cli_repassa_perfil_e_gate_explicito_sem_mudar_chamada_padrao(monkeypatch, tmp_path):
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"projeto_id": "PROJETO-A", "clipes": []}), encoding="utf-8")
    perfil = tmp_path / "perfil.json"
    perfil.write_text(json.dumps(_perfil()), encoding="utf-8")
    chamadas = []
    monkeypatch.setattr(P, "rodar", lambda *args, **kwargs: chamadas.append((args, kwargs)))
    monkeypatch.setattr(sys, "argv", [
        "decupar_pipeline.py", str(manifest), str(tmp_path), "--orc-ouro-min", "1",
        "--perfil-decupagem", str(perfil), "--permitir-original-perfil",
    ])

    P.main()

    _args, kwargs = chamadas[0]
    assert kwargs["perfil_decupagem"] == str(perfil)
    assert kwargs["permitir_originais_perfil"] is True
