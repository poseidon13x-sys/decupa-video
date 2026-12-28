import inspect
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from scenedetect import ContentDetector, detect

from brain.of.shotcut import detectar_shots


def _clip_dois_cortes(tmp_path):
    p = str(tmp_path / "doiscortes.mp4")
    vw = cv2.VideoWriter(p, cv2.VideoWriter_fourcc(*"mp4v"), 24, (320, 240))
    a = np.zeros((240, 320, 3), np.uint8)
    a[:, ::20] = 255            # listras verticais
    b = np.full((240, 320, 3), 128, np.uint8)
    b[::20, :] = 0              # textura BEM diferente (listras horizontais escuras)
    for _ in range(24):
        vw.write(a)
    for _ in range(24):
        vw.write(b)
    vw.release()
    return p


def _clip_com_intervalo(tmp_path, fps, intervalo_seg, sufixo):
    """Cria três cenas, com o segundo corte a ``intervalo_seg`` do primeiro."""
    p = str(tmp_path / f"cerca-{fps}-{sufixo}.mp4")
    primeiro = round(fps)
    segundo = primeiro + round(fps * intervalo_seg)
    vw = cv2.VideoWriter(p, cv2.VideoWriter_fourcc(*"mp4v"), fps, (96, 64))
    assert vw.isOpened(), "VideoWriter não abriu (codec mp4v ausente?)"
    tons = [0, 255, 64]
    for frame in range(segundo + round(fps)):
        cena = int(frame >= primeiro) + int(frame >= segundo)
        vw.write(np.full((64, 96, 3), tons[cena], np.uint8))
    vw.release()
    return p, primeiro, segundo


def _fps_real(path):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS)
    cap.release()
    return fps


def _inicios_em_frames(path, shots):
    fps = _fps_real(path)
    return [round(inicio * fps) for inicio, _fim in shots]


def _inicios_nativos(path, min_scene_len):
    return [inicio.frame_num for inicio, _fim in detect(
        path, ContentDetector(min_scene_len=min_scene_len)
    )]


def _capturar_detectores(monkeypatch):
    from brain.of import shotcut as modulo

    detectores = []

    def detectar_falso(_path, detector, **_kwargs):
        detectores.append(detector)
        return [(SimpleNamespace(seconds=0.0), SimpleNamespace(seconds=1.0))]

    monkeypatch.setattr(modulo, "detect", detectar_falso)
    return modulo, detectores


class _VideoMetaFalso:
    def __init__(self, fps):
        self.fps = fps

    def get(self, prop):
        if prop == cv2.CAP_PROP_FPS:
            return self.fps
        if prop == cv2.CAP_PROP_FRAME_COUNT:
            return self.fps * 2
        return 0.0

    def release(self):
        pass


def test_acha_dois_shots(tmp_path):
    shots = detectar_shots(_clip_dois_cortes(tmp_path))
    assert len(shots) >= 2
    assert shots[0][0] == 0.0


def test_continuo_eh_um_shot(clip_static):
    shots = detectar_shots(clip_static)
    assert len(shots) == 1


def test_janelas_distantes_nao_viram_um_shot_so(clip_static):
    shots = detectar_shots(clip_static, janelas=[(0.0, 0.3), (0.8, 1.1)])
    assert shots == [(0.0, 0.3), (0.8, 1.1)]


def test_arquivo_inteiro_tenta_detectar_cenas_antes_de_depender_da_contagem(monkeypatch):
    from types import SimpleNamespace
    from brain.of import shotcut as modulo

    chamadas = []
    monkeypatch.setattr(modulo, "detect", lambda path, detector: (
        chamadas.append(path) or [(SimpleNamespace(seconds=1.0), SimpleNamespace(seconds=2.0))]
    ))

    assert modulo.detectar_shots("stream-sem-contagem.mp4") == [(1.0, 2.0)]
    assert chamadas == ["stream-sem-contagem.mp4"]


@pytest.mark.parametrize("fps", [29.97, 30.0])
@pytest.mark.parametrize("intervalo_frames", [14, 15, 16])
def test_2997_e_30fps_nao_mudam_nada_no_degrau_da_cerca(
    tmp_path, fps, intervalo_frames,
):
    path, _primeiro, _segundo = _clip_com_intervalo(
        tmp_path, fps, intervalo_frames / fps, f"igual-{intervalo_frames}",
    )

    antigos = _inicios_nativos(path, 15)
    novos = _inicios_em_frames(path, detectar_shots(path))

    assert novos == antigos
    assert inspect.signature(detectar_shots).parameters["corte_min_seg"].default == 0.5


@pytest.mark.parametrize("fps", [30000 / 1001, 30.0])
def test_default_preserva_cerca_nativa_de_15_frames_em_2997_e_30(
    monkeypatch, fps,
):
    modulo, detectores = _capturar_detectores(monkeypatch)
    monkeypatch.setattr(
        modulo.cv2, "VideoCapture", lambda _path: _VideoMetaFalso(fps),
    )

    modulo.detectar_shots("pts-exato.mov", janelas=[(0.0, 1.0)])

    filtro = detectores[0]._flash_filter
    assert filtro._filter_length == 15
    assert filtro._filter_secs is None


@pytest.mark.parametrize("fps", [30000 / 1001, 30.0])
def test_preset_bruto_do_produto_preserva_cerca_nativa_de_15_frames(fps):
    from brain.of.presets import load_preset
    from brain.of.shotcut import _resolver_cerca

    preset = load_preset("bruto")

    assert preset["corte_min_seg"] == 0.5
    assert _resolver_cerca(preset["corte_min_seg"], fps) == 15


def test_24fps_afrouxa_a_cerca_de_0625_para_05(tmp_path):
    path, primeiro, segundo = _clip_com_intervalo(tmp_path, 24.0, 0.54, "afrouxa")

    assert _inicios_nativos(path, 15) == [0, primeiro]
    assert _inicios_em_frames(path, detectar_shots(path)) == [0, primeiro, segundo]


@pytest.mark.parametrize("fps", [23.976, 25.0])
def test_23976_e_25fps_seguem_a_mesma_direcao(tmp_path, fps):
    path, primeiro, segundo = _clip_com_intervalo(tmp_path, fps, 0.54, "afrouxa")

    assert _inicios_nativos(path, 15) == [0, primeiro]
    assert _inicios_em_frames(path, detectar_shots(path)) == [0, primeiro, segundo]


@pytest.mark.parametrize("fps", [50.0, 60.0])
def test_50_e_60fps_apertam_a_cerca_para_05(tmp_path, fps):
    path, primeiro, segundo = _clip_com_intervalo(tmp_path, fps, 0.35, "aperta")

    assert _inicios_nativos(path, 15) == [0, primeiro, segundo]
    assert _inicios_em_frames(path, detectar_shots(path)) == [0, primeiro]


@pytest.mark.parametrize("fps", [24.0, 30.0, 60.0])
def test_mesma_cena_em_qualquer_fps_da_a_mesma_cerca_em_segundos(tmp_path, fps):
    curto, primeiro_curto, _segundo_curto = _clip_com_intervalo(
        tmp_path, fps, 0.45, "curto"
    )
    longo, primeiro_longo, segundo_longo = _clip_com_intervalo(
        tmp_path, fps, 0.55, "longo"
    )

    assert _inicios_em_frames(curto, detectar_shots(curto)) == [0, primeiro_curto]
    assert _inicios_em_frames(longo, detectar_shots(longo)) == [0, primeiro_longo, segundo_longo]
    assert inspect.signature(detectar_shots).parameters["corte_min_seg"].default == 0.5


def test_valor_vem_do_preset_e_do_env_nao_de_literal(monkeypatch, tmp_path):
    from brain import decupar_pipeline as pipeline
    from brain.of.presets import load_preset

    preset = load_preset("bruto", deltas={"corte_min_seg": 0.72})
    assert preset["corte_min_seg"] == 0.72

    recebidos = []
    monkeypatch.setattr(pipeline, "_dur_fps", lambda _path: (2.0, 30.0))
    monkeypatch.setattr(pipeline, "analisar_fluxo", lambda *_args, **_kwargs: {
        "fps": 30.0,
        "frames": [{
            "frame_index": 0,
            "magnitude": 1.0,
            "mean_h": 0.1,
            "mean_v": 0.2,
            "divergence": 0.3,
            "blur": 100.0,
            "region_magnitudes": [1.0],
        }],
    })
    monkeypatch.setattr(pipeline, "detectar_shots", lambda _path, **kwargs: (
        recebidos.append(kwargs["corte_min_seg"]) or [(0.0, 2.0)]
    ))
    monkeypatch.setattr(pipeline, "montar_takes", lambda *_args: [{
        "in": 0.0, "out": 2.0, "motion_type": "static", "confidence": 1.0,
    }])
    pipeline._mov_worker({"id": "A", "analise": str(tmp_path / "a.mp4")}, preset)
    pipeline._mov_worker({
        "id": "B",
        "analise": str(tmp_path / "b.mp4"),
        "janelas": [(0.0, 1.0)],
    }, preset)
    assert recebidos == [0.72, 0.72]

    modulo, detectores = _capturar_detectores(monkeypatch)
    monkeypatch.setenv("DECUPAR_CORTE_MIN_SEG", "0.81")
    modulo.detectar_shots("calibracao-env.mp4")
    modulo.detectar_shots("calibracao-explicita.mp4", corte_min_seg=0.72)
    assert [d._flash_filter._filter_secs for d in detectores] == [0.81, 0.72]


def test_default_da_assinatura_vale_para_chamador_sem_preset(monkeypatch):
    from brain.of import shotcut as modulo

    parametro = inspect.signature(modulo.detectar_shots).parameters["corte_min_seg"]
    assert parametro.default == 0.5

    modulo, detectores = _capturar_detectores(monkeypatch)
    modulo.detectar_shots("chamador-sem-preset.mp4")
    assert detectores[0]._flash_filter._filter_secs == 0.5


def test_vfr_usa_fps_medio_e_mantem_meio_segundo(monkeypatch):
    modulo, detectores = _capturar_detectores(monkeypatch)

    modulo.detectar_shots("captura-vfr-com-fps-medio.mp4")

    filtro = detectores[0]._flash_filter
    assert filtro._filter_secs == 0.5
    assert filtro._filter_length == 0


@pytest.mark.parametrize("fps", [25.0, 50.0])
def test_fps_vem_do_arquivo_sem_configuracao(tmp_path, fps):
    path, primeiro, segundo = _clip_com_intervalo(tmp_path, fps, 0.52, "fps-arquivo")

    assert _fps_real(path) == pytest.approx(fps, rel=1e-3)
    assert _inicios_em_frames(path, detectar_shots(path)) == [0, primeiro, segundo]
    assert inspect.signature(detectar_shots).parameters["corte_min_seg"].default == 0.5


def test_float_vai_como_float_pro_detector(monkeypatch):
    modulo, detectores = _capturar_detectores(monkeypatch)

    modulo.detectar_shots("unidade-nativa.mp4")

    filtro = detectores[0]._flash_filter
    assert filtro._filter_secs == 0.5
    assert filtro._filter_length == 0


def test_janelas_recebem_a_mesma_cerca(monkeypatch, clip_static):
    modulo, detectores = _capturar_detectores(monkeypatch)

    modulo.detectar_shots(clip_static, janelas=[(0.0, 0.3), (0.8, 1.1)])

    assert len(detectores) == 2
    assert [detector._flash_filter._filter_secs for detector in detectores] == [0.5, 0.5]


def test_rollback_de_emergencia_volta_aos_15_frames(monkeypatch):
    modulo, detectores = _capturar_detectores(monkeypatch)
    monkeypatch.setenv("DECUPAR_CORTE_MIN_FRAMES", "15")

    modulo.detectar_shots("diagnostico-rollback.mp4", corte_min_seg=0.9)

    filtro = detectores[0]._flash_filter
    assert filtro._filter_length == 15
    assert filtro._filter_secs is None
