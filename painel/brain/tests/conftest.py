import cv2
import numpy as np
import pytest


def _write_clip(path, frames, fps=24, size=(320, 240)):
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    vw = cv2.VideoWriter(path, fourcc, fps, size)
    assert vw.isOpened(), "VideoWriter nao abriu (codec mp4v ausente?)"
    for f in frames:
        vw.write(f)
    vw.release()


def _base(size=(320, 240)):
    """Textura NÃO-periódica e NÍTIDA (círculos aleatórios com bordas vivas):
    - rastreável pelo Farneback (blobs distintos, sem ambiguidade de abertura);
    - alto blur_score (bordas vivas = Laplaciano alto) -> conta como 'em foco'."""
    rng = np.random.RandomState(42)
    img = np.zeros((size[1], size[0], 3), np.uint8)
    for _ in range(60):
        x, y = int(rng.randint(0, size[0])), int(rng.randint(0, size[1]))
        r = int(rng.randint(6, 16))
        col = tuple(int(c) for c in rng.randint(120, 256, 3))
        cv2.circle(img, (x, y), r, col, -1)
    return img


@pytest.fixture
def clip_pan(tmp_path):
    """Clipe que faz PAN: a textura desliza horizontalmente (3 px/frame)."""
    p = str(tmp_path / "pan.mp4")
    base = _base()
    frames = [np.roll(base, dx, axis=1) for dx in range(0, 90, 3)]
    _write_clip(p, frames)
    return p


@pytest.fixture
def clip_static(tmp_path):
    """Clipe ESTATICO: textura parada."""
    p = str(tmp_path / "static.mp4")
    base = _base()
    _write_clip(p, [base.copy() for _ in range(30)])
    return p


@pytest.fixture
def clip_blur(tmp_path):
    """Clipe BORRADO: textura fora de foco (Gaussiano forte), parado."""
    p = str(tmp_path / "blur.mp4")
    base = cv2.GaussianBlur(_base(), (31, 31), 0)
    _write_clip(p, [base.copy() for _ in range(30)])
    return p
