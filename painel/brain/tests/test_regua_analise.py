"""Portao hermetico da regua de regressao da analise.

So ha geometria e JSONs pequenos construidos no proprio teste. Nenhum caso abre
video, disco externo ou rede.
"""
from copy import deepcopy
import importlib
import json
from pathlib import Path
import subprocess
import sys

import pytest


def _regua():
    # Importacao dentro de cada caso: no RED, todos os testes apontam para a
    # implementacao ausente em vez de a coleta parar no primeiro import.
    return importlib.import_module("brain.regua_analise")


def _fonte(
    fonte_id="S1",
    janela_chave="arquivo_inteiro",
    fps=30.0,
    corte=1.0,
):
    return {
        "chave": f"{fonte_id}::{janela_chave}",
        "fonte_id": fonte_id,
        "arquivo": f"{fonte_id}.MOV",
        "janela_chave": janela_chave,
        "fps_video": fps,
        "amostragem": {
            "quantidade": 7,
            "fps_amostra": 10.0,
            "frame_index": [0, 3, 6, 9, 12, 15, 18],
        },
        "cercas": [[0.0, corte], [corte, 2.0]],
        "takes": [
            {
                "in": 0.0,
                "out": corte,
                "motion_type": "pan_left",
                "nota": 0.9,
                "escolhido": True,
                "ordem_entrega": 0,
            },
            {
                "in": corte,
                "out": 2.0,
                "motion_type": "static",
                "nota": 0.7,
                "escolhido": False,
                "ordem_entrega": None,
            },
        ],
        "features": {
            "mag": 1.0,
            "blur": 100.0,
            "regvar": 0.25,
            "fracao_estatica": 0.25,
        },
        "vlm": {"comparavel": False, "motivo": "sem resposta guardada"},
    }


def _snapshot(*fontes, rota="atual"):
    regua = _regua()
    return {
        "schema": regua.SCHEMA_SNAPSHOT,
        "tipo": "snapshot",
        "metadados": {
            "rota": rota,
            "convencao_corte": regua.CONVENCAO_CORTE,
            "modelo_e8": "fixture-v2",
        },
        "fontes": list(fontes or [_fonte()]),
        "custos": {"estagios_ms": {"onda1": 1000}},
    }


def _comparar(a=None, b=None, limites=None):
    regua = _regua()
    return regua.comparar_snapshots(
        a or _snapshot(_fonte()),
        b or _snapshot(_fonte(), rota="nova"),
        limites_features=limites,
    )


def _fonte_do_laudo(laudo, chave="S1::arquivo_inteiro"):
    return next(f for f in laudo["fontes"] if f["chave"] == chave)


def test_identico_passa_com_folga():
    laudo = _comparar()

    assert laudo["aprovado"] is True
    assert laudo["resultado"] == "APROVADO"
    assert laudo["resumo"]["percentual_preservado"] == 100.0
    fonte = _fonte_do_laudo(laudo)
    assert fonte["takes"]["iou_medio"] == 1.0
    assert all(v["desvio_percentual"] == 0.0 for v in fonte["features"].values())


def test_fronteira_deslocada_um_frame_passa():
    base = _fonte()
    nova = _fonte(corte=1.0 + 1.0 / 30.0)

    laudo = _comparar(_snapshot(base), _snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is True
    assert _fonte_do_laudo(laudo)["cercas"]["maior_desvio_frames"] == pytest.approx(1.0)


def test_um_corte_a_mais_reprova():
    nova = _fonte()
    nova["cercas"] = [[0.0, 0.5], [0.5, 1.0], [1.0, 2.0]]

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    assert _fonte_do_laudo(laudo)["cercas"]["contagem_igual"] is False


def test_um_corte_a_menos_reprova():
    nova = _fonte()
    nova["cercas"] = [[0.0, 2.0]]

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    assert _fonte_do_laudo(laudo)["cercas"]["quantidade_nova"] == 0


def test_fronteira_deslocada_meio_segundo_reprova():
    nova = _fonte(corte=1.5)

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    fonte = _fonte_do_laudo(laudo)
    assert fonte["cercas"]["dentro_da_tolerancia"] is False
    assert fonte["cercas"]["maior_desvio_frames"] == pytest.approx(15.0)
    assert any("fronteira" in erro.casefold() for erro in fonte["erros"])


def test_take_a_mais_reprova():
    nova = _fonte()
    nova["takes"] = [
        dict(nova["takes"][0], out=0.5),
        dict(nova["takes"][0], **{"in": 0.5, "out": 1.0, "escolhido": False,
                                  "ordem_entrega": None}),
        nova["takes"][1],
    ]

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    assert _fonte_do_laudo(laudo)["takes"]["contagem_igual"] is False


def test_take_a_menos_reprova():
    nova = _fonte()
    nova["takes"] = [dict(nova["takes"][0], out=2.0)]

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    assert _fonte_do_laudo(laudo)["takes"]["quantidade_nova"] == 1


def test_motion_type_diferente_reprova():
    nova = _fonte()
    nova["takes"][0]["motion_type"] = "dolly_in"

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    motion = _fonte_do_laudo(laudo)["motion_type"]
    assert motion["iguais"] is False
    assert motion["divergencias"][0]["atual"] == "pan_left"


def test_limite_de_feature_e_parametro_nao_literal():
    nova = _fonte()
    nova["features"]["mag"] = 1.10

    folgado = _comparar(b=_snapshot(nova, rota="nova"), limites={"mag": 15.0})
    rigido = _comparar(b=_snapshot(nova, rota="nova"), limites={"mag": 5.0})

    assert _fonte_do_laudo(folgado)["features"]["mag"]["fora_do_limite"] is False
    assert _fonte_do_laudo(rigido)["features"]["mag"]["fora_do_limite"] is True
    assert _fonte_do_laudo(rigido)["features"]["mag"]["limite_percentual"] == 5.0


def test_feature_fora_do_limite_com_saida_identica_vira_aviso():
    nova = _fonte()
    nova["features"]["blur"] = 120.0

    laudo = _comparar(b=_snapshot(nova, rota="nova"), limites={"blur": 10.0})

    assert laudo["aprovado"] is True
    fonte = _fonte_do_laudo(laudo)
    assert fonte["features"]["blur"]["fora_do_limite"] is True
    assert any("blur" in aviso for aviso in fonte["avisos"])


def test_saida_diferente_reprova_mesmo_com_features_dentro():
    nova = _fonte(corte=1.5)
    nova["features"]["mag"] = 1.001

    laudo = _comparar(
        b=_snapshot(nova, rota="nova"),
        limites={"mag": 50.0, "blur": 50.0, "regvar": 50.0,
                 "fracao_estatica": 50.0},
    )

    assert laudo["aprovado"] is False
    assert _fonte_do_laudo(laudo)["features"]["mag"]["fora_do_limite"] is False


def test_escolhidos_diferentes_reprovam():
    nova = _fonte()
    nova["takes"][0].update({"escolhido": False, "ordem_entrega": None})
    nova["takes"][1].update({"escolhido": True, "ordem_entrega": 0})

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    entrega = _fonte_do_laudo(laudo)["entrega"]
    assert entrega["conjunto_igual"] is False
    assert entrega["saíram"] and entrega["entraram"]


def test_ordem_dos_escolhidos_diferente_e_reportada():
    base = _fonte()
    base["takes"][1].update({"escolhido": True, "ordem_entrega": 1})
    nova = deepcopy(base)
    nova["takes"][0]["ordem_entrega"] = 1
    nova["takes"][1]["ordem_entrega"] = 0

    laudo = _comparar(_snapshot(base), _snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is True
    entrega = _fonte_do_laudo(laudo)["entrega"]
    assert entrega["conjunto_igual"] is True
    assert entrega["ordem_igual"] is False
    assert any("ordem" in aviso.casefold() for aviso in _fonte_do_laudo(laudo)["avisos"])


def test_ordem_global_entre_fontes_diferente_e_reportada():
    a_atual = _fonte("A")
    b_atual = _fonte("B")
    a_atual["takes"][0]["ordem_entrega"] = 0
    b_atual["takes"][0]["ordem_entrega"] = 1
    a_nova = deepcopy(a_atual)
    b_nova = deepcopy(b_atual)
    a_nova["takes"][0]["ordem_entrega"] = 1
    b_nova["takes"][0]["ordem_entrega"] = 0

    laudo = _comparar(
        _snapshot(a_atual, b_atual),
        _snapshot(a_nova, b_nova, rota="nova"),
    )

    assert laudo["aprovado"] is True
    assert _fonte_do_laudo(laudo, "A::arquivo_inteiro")["entrega"]["ordem_igual"] is False
    assert _fonte_do_laudo(laudo, "B::arquivo_inteiro")["entrega"]["ordem_igual"] is False
    assert sum("ordem" in aviso.casefold() for aviso in laudo["avisos"]) == 2


def test_amostragem_diferente_reprova_sem_tolerancia():
    nova = _fonte()
    nova["amostragem"]["frame_index"][3] += 1

    laudo = _comparar(b=_snapshot(nova, rota="nova"))

    assert laudo["aprovado"] is False
    amostragem = _fonte_do_laudo(laudo)["amostragem"]
    assert amostragem["frame_index_iguais"] is False
    assert amostragem["aprovada"] is False


def test_fps_amostra_vem_do_stride_real_sem_misturar_buraco_de_janela():
    regua = _regua()
    frames = [
        {"frame_index": 6},
        {"frame_index": 12},
        {"frame_index": 18},
        {"frame_index": 600},
        {"frame_index": 606},
    ]

    assert regua._fps_amostra(60.0, frames) == 10.0


def test_serie_vazia_ou_arquivo_faltando_reprova_com_recado_leigo(tmp_path):
    vazia = _fonte()
    vazia["amostragem"].update({"quantidade": 0, "frame_index": []})
    laudo = _comparar(b=_snapshot(vazia, rota="nova"))
    assert laudo["aprovado"] is False
    assert any("série" in erro.casefold() and "vazia" in erro.casefold()
               for erro in _fonte_do_laudo(laudo)["erros"])

    material = tmp_path / "material"
    material.mkdir()
    (material / "regua-material.json").write_text(json.dumps({
        "fontes": [{"id": "S1", "analise": "nao-existe.mov"}],
    }), encoding="utf-8")
    with pytest.raises(_regua().ErroRegua, match="Não encontrei o arquivo"):
        _regua().capturar_material(material, rota="atual")


def test_janelas_sao_comparadas_por_janela_chave():
    inteira = _fonte(janela_chave="arquivo_inteiro", corte=1.0)
    janela = _fonte(janela_chave="0.500-1.500", corte=0.75)
    base = _snapshot(inteira, janela)
    # Ordem invertida: casamento por posicao misturaria os dois casos.
    nova = _snapshot(deepcopy(janela), deepcopy(inteira), rota="nova")

    laudo = _comparar(base, nova)

    assert laudo["aprovado"] is True
    assert {f["chave"] for f in laudo["fontes"]} == {
        "S1::arquivo_inteiro", "S1::0.500-1.500",
    }


def test_laudo_json_tem_o_esquema_esperado(tmp_path):
    regua = _regua()
    laudo = _comparar()
    saida = tmp_path / "laudo.json"

    regua.escrever_json(saida, laudo)
    gravado = json.loads(saida.read_text(encoding="utf-8"))

    assert gravado["schema"] == regua.SCHEMA_COMPARACAO
    assert set(gravado) == {
        "schema", "tipo", "metadados", "resultado", "aprovado",
        "resumo", "fontes", "custos", "avisos", "erros",
    }
    assert gravado["metadados"]["convencao_corte"] == "fronteira_interior"
    assert set(gravado["fontes"][0]) == {
        "chave", "fonte_id", "janela_chave", "aprovado", "amostragem",
        "cercas", "takes", "motion_type", "features", "entrega", "vlm",
        "custos", "avisos", "erros",
    }


def test_cli_comparar_grava_laudo_e_sinaliza_reprovacao(tmp_path):
    regua = _regua()
    atual = tmp_path / "atual.json"
    nova = tmp_path / "nova.json"
    saida = tmp_path / "comparacao.json"
    regua.escrever_json(atual, _snapshot(_fonte()))
    regua.escrever_json(nova, _snapshot(_fonte(corte=1.5), rota="nova"))

    codigo = regua.main([
        "--comparar", str(atual), str(nova), "--saida", str(saida),
    ])

    assert codigo == 1
    assert json.loads(saida.read_text(encoding="utf-8"))["resultado"] == "REPROVADO"


def test_cli_roda_pelo_caminho_do_script(tmp_path):
    regua = _regua()
    atual = tmp_path / "atual.json"
    nova = tmp_path / "nova.json"
    regua.escrever_json(atual, _snapshot(_fonte()))
    regua.escrever_json(nova, _snapshot(_fonte(), rota="nova"))

    resultado = subprocess.run(
        [sys.executable, str(Path(regua.__file__)), "--comparar", str(atual), str(nova)],
        cwd=tmp_path,
        check=False,
        capture_output=True,
        text=True,
    )

    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
    assert '"resultado": "APROVADO"' in resultado.stdout


def test_captura_de_campo_preserva_indices_takes_entrega_e_janelas(tmp_path, monkeypatch):
    regua = _regua()
    import cv2
    from brain.of import coalescer, flow, presets, shotcut

    video = tmp_path / "S1.MOV"
    video.write_bytes(b"stub hermetico; o cv2 esta simulado")

    class CapturaFalsa:
        def isOpened(self):
            return True

        def get(self, chave):
            return {
                cv2.CAP_PROP_FPS: 30.0,
                cv2.CAP_PROP_FRAME_COUNT: 60.0,
            }.get(chave, 0.0)

        def release(self):
            return None

    frames = [
        {
            "frame_index": i,
            "magnitude": 0.1 if i < 9 else 1.0,
            "blur": 100.0 + i,
            "region_magnitudes": [1.0, 2.0, 3.0],
        }
        for i in (0, 3, 6, 9, 12, 15, 18)
    ]
    monkeypatch.setattr(cv2, "VideoCapture", lambda _path: CapturaFalsa())
    monkeypatch.setattr(
        flow, "analisar_fluxo",
        lambda _path, flow_scale, target_fps, janelas=None: {"fps": 30.0, "frames": frames},
    )
    monkeypatch.setattr(shotcut, "detectar_shots", lambda _path, janelas=None: [(0.0, 1.0), (1.0, 2.0)])
    monkeypatch.setattr(presets, "load_preset", lambda _nome: {"static_threshold": 0.5})
    monkeypatch.setattr(
        coalescer, "montar_takes",
        lambda _fluxo, shots, _preset: [
            {"in": a, "out": b, "motion_type": "pan_left", "confidence": 0.9}
            for a, b in shots
        ],
    )

    inteira = regua._capturar_fonte(
        tmp_path,
        {"id": "S1", "proxy": "S1.MOV"},
        [{"fonteId": "S1", "in": 0.0, "out": 1.0, "score": 0.88}],
        True,
    )
    janela = regua._capturar_fonte(
        tmp_path,
        {"id": "S1", "proxy": "S1.MOV", "janelas": [[0.2, 0.8]],
         "janela_chave": "janela-teste"},
        [],
        False,
    )

    assert inteira["via_analise"] == "proxy"
    assert inteira["amostragem"]["frame_index"] == [0, 3, 6, 9, 12, 15, 18]
    assert inteira["features"]["fracao_estatica"] == pytest.approx(3 / 7)
    assert inteira["takes"][0]["escolhido"] is True
    assert inteira["takes"][0]["nota"] == 0.88
    assert janela["janela_chave"] == "janela-teste"
    assert janela["takes"] == [{
        "in": 0.2, "out": 0.8, "motion_type": "pan_left", "confidence": 0.9,
    }]


def test_capturar_material_respeita_rota_e_le_ultimo_run_log(tmp_path, monkeypatch):
    regua = _regua()
    material = tmp_path / "material-referencia"
    material.mkdir()
    (material / "regua-material.json").write_text(json.dumps({
        "run_log": "analise/run_log.jsonl",
        "fontes": [{
            "id": "S1",
            "rotas": {
                "atual": {"analise": "proxy-atual.mp4"},
                "nova": {"analise": "proxy-novo.mp4"},
            },
        }],
    }), encoding="utf-8")
    analise = material / "analise"
    analise.mkdir()
    (analise / "run_log.jsonl").write_text("\n".join([
        json.dumps({"fase": "inicio"}),
        json.dumps({"fase": "onda1", "dt_ms": 999}),
        json.dumps({"fase": "inicio"}),
        json.dumps({"fase": "onda1", "dt_ms": 123}),
        json.dumps({"fase": "entrega", "dt_ms": 45}),
        "linha quebrada",
    ]), encoding="utf-8")
    recebidos = []

    def capturar(_material, item, _entrega, _disponivel):
        recebidos.append(item["analise"])
        return _fonte()

    monkeypatch.setattr(regua, "_capturar_fonte", capturar)

    snapshot = regua.capturar_material(material, "nova")

    assert recebidos == ["proxy-novo.mp4"]
    assert snapshot["schema"] == regua.SCHEMA_SNAPSHOT
    assert snapshot["metadados"]["material"] == "material-referencia"
    assert snapshot["custos"]["estagios_ms"] == {"onda1": 123.0, "entrega": 45.0}


def test_require_entrega_e_custos_recusa_snapshot_incompleto(tmp_path, monkeypatch):
    regua = _regua()
    material = tmp_path / "material-referencia"
    material.mkdir()
    (material / "regua-material.json").write_text(json.dumps({
        "fontes": [{"id": "S1", "analise": "proxy.mp4"}],
    }), encoding="utf-8")

    def capturar(_material, _item, _entrega, _disponivel):
        fonte = _fonte()
        fonte["entrega_disponivel"] = False
        for take in fonte["takes"]:
            take.pop("escolhido", None)
            take.pop("ordem_entrega", None)
        return fonte

    monkeypatch.setattr(regua, "_capturar_fonte", capturar)

    assert regua.capturar_material(material, "atual")["custos"]["estagios_ms"] == {}
    with pytest.raises(regua.ErroRegua, match="manifesto de entrega"):
        regua.capturar_material(material, "atual", require_entrega=True)
    with pytest.raises(regua.ErroRegua, match="run_log.jsonl"):
        regua.capturar_material(material, "atual", require_custos=True)


def test_require_entrega_recusa_manifesto_sem_nenhum_take_escolhido():
    regua = _regua()
    snapshot = _snapshot(_fonte())
    for fonte in snapshot["fontes"]:
        fonte["entrega_disponivel"] = True
        for take in fonte["takes"]:
            take["escolhido"] = False
            take["ordem_entrega"] = None

    with pytest.raises(regua.ErroRegua, match="manifesto de entrega"):
        regua._exigir_snapshot_completo(
            snapshot,
            require_entrega=True,
            require_custos=False,
        )


def test_cli_require_entrega_e_custos_tambem_vale_na_comparacao(tmp_path):
    regua = _regua()
    atual = tmp_path / "atual.json"
    novo = tmp_path / "novo.json"
    incompleto = _snapshot(_fonte())
    for fonte in incompleto["fontes"]:
        fonte["entrega_disponivel"] = False
        for take in fonte["takes"]:
            take.pop("escolhido", None)
            take.pop("ordem_entrega", None)
    incompleto["custos"] = {"estagios_ms": {}}
    atual.write_text(json.dumps(incompleto), encoding="utf-8")
    novo.write_text(json.dumps(incompleto), encoding="utf-8")

    assert regua.main(["--comparar", str(atual), str(novo)]) == 0
    assert regua.main([
        "--comparar", str(atual), str(novo), "--require-entrega",
    ]) == 2
    assert regua.main([
        "--comparar", str(atual), str(novo), "--require-custos",
    ]) == 2


def test_carimbo_registra_ffmpeg_efetivo_e_flags_que_mudam_a_rota(monkeypatch):
    regua = _regua()
    monkeypatch.setattr(regua, "_ffmpeg_info", lambda: {
        "caminho": "C:/produto/ffmpeg.exe",
        "origem": "runtime_privado",
        "versao": "ffmpeg version 8.1",
    })
    monkeypatch.setenv("DECUPAR_LEITOR", "ffmpeg")
    monkeypatch.setenv("DECUPAR_CORTE_MIN_FRAMES", "15")
    monkeypatch.setenv("DECUPAR_CHAVE_QUE_NAO_E_CONTRATO", "nao-vazar")

    carimbo = regua._carimbo()

    assert carimbo["ffmpeg"] == {
        "caminho": "C:/produto/ffmpeg.exe",
        "origem": "runtime_privado",
        "versao": "ffmpeg version 8.1",
    }
    assert carimbo["ambiente_decupa"] == {
        "DECUPAR_CORTE_MIN_FRAMES": "15",
        "DECUPAR_LEITOR": "ffmpeg",
    }


def test_vlm_so_veta_quando_o_gate_da_fatia_7b_esta_ativo():
    atual = _fonte()
    nova = _fonte()
    atual["vlm"] = {"comparavel": True, "resposta": {"ritmo": "calmo"}}
    nova["vlm"] = {"comparavel": True, "resposta": {"ritmo": "intenso"}}

    aviso = _regua().comparar_snapshots(_snapshot(atual), _snapshot(nova, rota="nova"))
    veto = _regua().comparar_snapshots(
        _snapshot(atual), _snapshot(nova, rota="nova"), gate_vlm=True,
    )

    assert aviso["aprovado"] is True
    assert _fonte_do_laudo(aviso)["vlm"]["igual"] is False
    assert veto["aprovado"] is False


def test_fonte_ausente_e_modelo_e8_diferente_ficam_explicitos():
    base = _snapshot(_fonte())
    sem_fonte = _snapshot(rota="nova")
    sem_fonte["fontes"] = []
    ausente = _regua().comparar_snapshots(base, sem_fonte)
    assert ausente["aprovado"] is False
    assert "Não encontrei a fonte" in ausente["fontes"][0]["erros"][0]

    nova = _snapshot(_fonte(), rota="nova")
    nova["metadados"]["modelo_e8"] = "outro-modelo"
    modelo = _regua().comparar_snapshots(base, nova)
    assert modelo["aprovado"] is True
    assert _fonte_do_laudo(modelo)["entrega"]["notas_comparaveis"] is False
    assert any("modelo e8" in aviso for aviso in _fonte_do_laudo(modelo)["avisos"])


def test_limites_aceitam_formato_do_pre_passo_e_cli_recusa_entrada_incompleta(tmp_path):
    regua = _regua()
    limites = tmp_path / "limites.json"
    limites.write_text(json.dumps({
        "limites_features": {
            "mag": {"max_desvio_percentual": 3.5},
            "blur": {"limite_percentual": 8},
        },
    }), encoding="utf-8")

    assert regua.carregar_limites(limites) == {"mag": 3.5, "blur": 8.0}
    with pytest.raises(regua.ErroRegua, match="percentual positivo"):
        regua.carregar_limites({"mag": -1})
    assert regua.main([]) == 2


def test_degenerados_da_regua_cobertura_continuam_valendo():
    resultado = _regua().validar_degenerados_cobertura()

    assert resultado == {
        "exato": {"A_estrela": 1.0, "splits": 0, "merges": 0},
        "gigante": {"A_estrela": 0.0, "splits": 2},
        "picotado": {"A_estrela": 0.0},
    }
