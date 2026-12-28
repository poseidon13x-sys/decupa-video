"""F13b: a borda CLI usa apenas os caches da decupagem e o motor da F13a."""
import json

import pytest

from brain import calibrador_decupagem_cli as CLI
from brain.calibrador_decupagem import avaliar_candidatos


def _serie(segmentos, fps=24.0, passo=2):
    t, mag, h = [], [], []
    frame = 0
    for quantidade, magnitude in segmentos:
        for _ in range(quantidade):
            t.append(round(frame / fps, 6))
            mag.append(float(magnitude))
            h.append(float(magnitude))
            frame += passo
    n = len(t)
    return {
        "fps_video": fps,
        "t": t,
        "mag": mag,
        "h": h,
        "v": [0.0] * n,
        "div": [0.0] * n,
        "blur": [300.0] * n,
        "regvar": [0.02] * n,
    }


def _cache(tmp_path):
    analise = tmp_path / "analise"
    fluxo = analise / "flow_series"
    fluxo.mkdir(parents=True)
    (fluxo / "C001.json").write_text(
        json.dumps(_serie([(12, 3.0), (8, 0.0), (12, 3.0)])),
        encoding="utf-8",
    )
    (analise / "fronteiras.json").write_text(
        json.dumps({"C001": {"shots": [[0.0, 10.0]]}}),
        encoding="utf-8",
    )
    manifesto = tmp_path / "ACERVO_TESTE_manifest.json"
    manifesto.write_text(json.dumps({"projeto_id": "PROJETO-A"}), encoding="utf-8")
    return manifesto


def test_avaliacao_reconstroi_fluxo_do_cache_sem_abrir_midia(tmp_path):
    manifesto = _cache(tmp_path)
    resultado = CLI.avaliar({
        "projeto_id": "PROJETO-A",
        "amostras": [{
            "fonte_id": "EVENTO-1::C001",
            "cache_id": "C001",
            "manifesto": str(manifesto),
            "takes_editor": [
                {"in": 0.0, "out": 1.0},
                {"in": 40 / 24, "out": 64 / 24},
            ],
        }],
    })

    assert resultado["schema"] == 1
    assert resultado["amostra"]["fontes"] == 1
    assert resultado["amostra"]["takes_editor"] == 2
    assert "baseline" in resultado["avaliacoes"]
    assert resultado["recomendado"] in resultado["avaliacoes"]
    assert "nota" not in json.dumps(resultado, ensure_ascii=False).casefold()


def test_varredura_e_deterministica_limitada_e_nao_altera_campos_estruturais():
    primeira = CLI.deltas_candidatos()
    segunda = CLI.deltas_candidatos()

    assert primeira == segunda
    assert primeira["baseline"] == {}
    assert 10 < len(primeira) < 200
    for deltas in primeira.values():
        assert not {"modo", "flow_scale", "flow_step"}.intersection(deltas)


def test_cache_ausente_para_antes_de_qualquer_reanalise_de_original(tmp_path):
    manifesto = tmp_path / "ACERVO_TESTE_manifest.json"
    manifesto.write_text("{}", encoding="utf-8")

    with pytest.raises(CLI.ErroCalibracaoUI, match="análise pronta"):
        CLI.avaliar({
            "projeto_id": "PROJETO-A",
            "amostras": [{
                "fonte_id": "EVENTO-1::C001",
                "cache_id": "C001",
                "manifesto": str(manifesto),
                "takes_editor": [{"in": 0, "out": 1}],
            }],
        })


def test_confirmacao_materializa_o_contrato_versionado_da_f13a():
    avaliacao = avaliar_candidatos(
        [{"fonte_id": "A", "takes_editor": [{"in": 0, "out": 2}]}],
        {
            "baseline": {"A": {"todos": [[0, 1]], "aceitos": [[0, 1]]}},
            "ajustado": {"A": {"todos": [[0, 2]], "aceitos": [[0, 2]]}},
        },
    )

    perfil = CLI.criar_perfil({
        "projeto_id": "PROJETO-A",
        "perfil_id": "perfil-projeto-a",
        "revisao": 3,
        "deltas": {"pause_min": 0.65},
        "avaliacao": avaliacao,
        "candidato": "ajustado",
    })

    assert perfil == {
        "schema": 1,
        "id": "perfil-projeto-a",
        "projeto_id": "PROJETO-A",
        "revisao": 3,
        "preset_base": "bruto",
        "deltas": {"pause_min": 0.65},
        "avaliacao": perfil["avaliacao"],
    }
    assert perfil["avaliacao"]["antes"]["iou_medio"] == pytest.approx(0.5)
    assert perfil["avaliacao"]["depois"]["iou_medio"] == pytest.approx(1.0)
