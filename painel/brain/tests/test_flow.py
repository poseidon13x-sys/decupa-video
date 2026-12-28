from brain.of.flow import analisar_fluxo, blur_score


def _vigiar_capturas(monkeypatch):
    from brain.of import flow as modulo

    captura_real = modulo.cv2.VideoCapture
    capturas = []

    class CapturaVigiada:
        def __init__(self, path):
            self._captura = captura_real(path)
            self.reads = 0
            self.grabs = 0
            self.retrieves = 0
            capturas.append(self)

        def isOpened(self):
            return self._captura.isOpened()

        def get(self, campo):
            return self._captura.get(campo)

        def set(self, campo, valor):
            return self._captura.set(campo, valor)

        def read(self):
            self.reads += 1
            return self._captura.read()

        def grab(self):
            self.grabs += 1
            return self._captura.grab()

        def retrieve(self):
            self.retrieves += 1
            return self._captura.retrieve()

        def release(self):
            return self._captura.release()

    monkeypatch.setattr(modulo.cv2, "VideoCapture", CapturaVigiada)
    return capturas


def _assert_series_bit_identicas(serie_a, serie_b):
    assert serie_a["fps"] == serie_b["fps"]
    assert len(serie_a["frames"]) == len(serie_b["frames"])
    for frame_a, frame_b in zip(serie_a["frames"], serie_b["frames"]):
        assert frame_a.keys() == frame_b.keys()
        for campo in frame_a:
            assert frame_a[campo] == frame_b[campo]


def test_pan_tem_magnitude_horizontal(clip_pan):
    res = analisar_fluxo(clip_pan, flow_scale=480, flow_step=2)
    assert res["fps"] == 24
    assert len(res["frames"]) > 0
    h = sum(abs(fr["mean_h"]) for fr in res["frames"])
    v = sum(abs(fr["mean_v"]) for fr in res["frames"])
    assert h > v


def test_static_tem_magnitude_baixa(clip_static):
    res = analisar_fluxo(clip_static, flow_scale=480, flow_step=2)
    mag = sum(fr["magnitude"] for fr in res["frames"]) / len(res["frames"])
    assert mag < 0.5


def test_janelas_distantes_so_leem_seus_frames_e_nao_o_buraco(clip_pan):
    res = analisar_fluxo(clip_pan, flow_scale=480, flow_step=2,
                         janelas=[(0.0, 0.30), (0.80, 1.10)])
    assert res["frames"]
    assert all((0 <= f["frame_index"] < 8) or (20 <= f["frame_index"] < 27)
               for f in res["frames"])


def test_grab_produz_serie_identica_ao_read(monkeypatch, clip_pan):
    capturas = _vigiar_capturas(monkeypatch)

    monkeypatch.setenv("DECUPAR_FLOW_GRAB", "0")
    serie_read = analisar_fluxo(clip_pan, flow_scale=480, flow_step=2)
    monkeypatch.setenv("DECUPAR_FLOW_GRAB", "1")
    serie_grab = analisar_fluxo(clip_pan, flow_scale=480, flow_step=2)

    _assert_series_bit_identicas(serie_read, serie_grab)
    assert capturas[0].reads > 0
    assert capturas[0].grabs == capturas[0].retrieves == 0
    assert capturas[1].reads == 0
    assert capturas[1].grabs > capturas[1].retrieves > 0


def test_grab_respeita_a_fase_por_janela(monkeypatch, clip_pan):
    monkeypatch.delenv("DECUPAR_FLOW_GRAB", raising=False)
    capturas = _vigiar_capturas(monkeypatch)

    res = analisar_fluxo(clip_pan, flow_scale=480, flow_step=2,
                         janelas=[(0.0, 0.30), (0.80, 1.10)])

    assert [f["frame_index"] for f in res["frames"]] == [2, 4, 6, 22, 24, 26]
    assert capturas[0].reads == 0
    assert capturas[0].grabs == 15
    assert capturas[0].retrieves == 8


def test_step_1_nao_regride(monkeypatch, clip_pan):
    monkeypatch.delenv("DECUPAR_FLOW_GRAB", raising=False)
    capturas = _vigiar_capturas(monkeypatch)

    res = analisar_fluxo(clip_pan, flow_scale=480, flow_step=1)

    assert len(res["frames"]) == 29
    assert capturas[0].reads == 0
    assert capturas[0].retrieves == 30


def test_retrieve_falho_encerra_como_read_falho(monkeypatch):
    from brain.of import flow as modulo

    chamadas = []

    class Captura:
        def isOpened(self): return True
        def get(self, campo):
            if campo == modulo.cv2.CAP_PROP_FPS: return 24.0
            if campo == modulo.cv2.CAP_PROP_FRAME_COUNT: return 1.0
            return 0.0
        def set(self, *_args): return True
        def read(self): chamadas.append("read"); return False, None
        def grab(self): chamadas.append("grab"); return True
        def retrieve(self): chamadas.append("retrieve"); return False, None
        def release(self): chamadas.append("release")

    monkeypatch.delenv("DECUPAR_FLOW_GRAB", raising=False)
    monkeypatch.setattr(modulo.cv2, "VideoCapture", lambda _path: Captura())

    res = modulo.analisar_fluxo("retrieve-falho.mp4", flow_scale=8, flow_step=1)

    assert res["frames"] == []
    assert chamadas == ["grab", "retrieve", "release"]


def test_stream_sem_contagem_de_frames_continua_lido(monkeypatch):
    import numpy as np
    from brain.of import flow as modulo

    class Captura:
        def __init__(self):
            self.frames = [np.zeros((8, 8, 3), dtype=np.uint8),
                           np.ones((8, 8, 3), dtype=np.uint8)]
            self.pendente = None
            self.reads = 0
            self.grabs = 0
            self.retrieves = 0
        def isOpened(self): return True
        def get(self, campo):
            if campo == modulo.cv2.CAP_PROP_FPS: return 24.0
            if campo == modulo.cv2.CAP_PROP_FRAME_COUNT: return 0.0
            return 0.0
        def set(self, *_args): return True
        def read(self):
            self.reads += 1
            return (True, self.frames.pop(0)) if self.frames else (False, None)
        def grab(self):
            self.grabs += 1
            if not self.frames:
                return False
            self.pendente = self.frames.pop(0)
            return True
        def retrieve(self):
            self.retrieves += 1
            return True, self.pendente
        def release(self): return None

    captura = Captura()
    monkeypatch.delenv("DECUPAR_FLOW_GRAB", raising=False)
    monkeypatch.setattr(modulo.cv2, "VideoCapture", lambda _path: captura)
    res = modulo.analisar_fluxo("stream-sem-contagem.mp4", flow_scale=8, flow_step=1)
    assert len(res["frames"]) == 1
    assert captura.reads == 0
    assert captura.grabs == 3
    assert captura.retrieves == 2


def test_flag_desligada_volta_ao_read(monkeypatch, clip_static):
    capturas = _vigiar_capturas(monkeypatch)

    monkeypatch.delenv("DECUPAR_FLOW_GRAB", raising=False)
    analisar_fluxo(clip_static, flow_scale=480, flow_step=2)
    monkeypatch.setenv("DECUPAR_FLOW_GRAB", "0")
    analisar_fluxo(clip_static, flow_scale=480, flow_step=2)

    assert capturas[0].reads == 0
    assert capturas[0].grabs > 0
    assert capturas[1].reads > 0
    assert capturas[1].grabs == capturas[1].retrieves == 0


def test_blur_score_baixo_em_clipe_borrado(clip_blur, clip_static):
    assert blur_score(clip_blur) < blur_score(clip_static)
