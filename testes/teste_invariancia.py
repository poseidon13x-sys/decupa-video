"""O mesmo movimento tem que dar a mesma medida em qualquer frame rate, resolução ou proporção."""
import os
import subprocess
import sys
import tempfile

import cv2
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "skills", "decupa-optical-flow", "scripts"))
import decupa_of as D  # noqa: E402

CASOS = [("30000/1001", 1280, 720), ("24000/1001", 1280, 720), ("25", 1280, 720), ("50", 1280, 720),
         ("60000/1001", 1280, 720), ("120000/1001", 1280, 720), ("30000/1001", 1920, 1080), ("30000/1001", 3840, 2160)]


def gerar(destino, fps, w, h, dur=4.0):
    """Pan com aceleração suave e tremor de mão, desenhado sobre uma textura fixa."""
    a, _, b = fps.partition("/")
    f = float(a) / float(b or 1)
    tex = cv2.GaussianBlur(np.random.default_rng(7).integers(0, 255, (700, 2000), np.uint8), (0, 0), 3)
    tex = cv2.normalize(tex, None, 0, 255, cv2.NORM_MINMAX)
    p = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "%dx%d" % (w, h), "-r", fps,
                          "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv420p", destino],
                         stdin=subprocess.PIPE)
    e = h / 360.0
    for i in range(int(dur * f)):
        t = i / f
        x = 60 + 55 * t + 14 * np.sin(1.2 * t) + 1.5 * np.sin(2 * np.pi * 2.3 * t)
        y = 100 + 1.2 * np.sin(2 * np.pi * 1.9 * t)
        M = np.float32([[e, 0, -x * e], [0, e, -y * e]])
        p.stdin.write(cv2.warpAffine(tex, M, (w, h), flags=cv2.INTER_LINEAR).tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError("ffmpeg falhou")


def main():
    falhas, ref = 0, None
    with tempfile.TemporaryDirectory() as pasta:
        for k, (fps, w, h) in enumerate(CASOS):
            arq = os.path.join(pasta, "%d.mp4" % k)
            gerar(arq, fps, w, h)
            S = D.serie_movimento(arq)
            m = D.medidas_take(S, 0.3, 3.5)
            r = D.medir_solavanco(arq, 0.3, 3.5, 23.976)
            v = (m["mag_media"], m["direcionalidade"], r["tremor_mao"])
            ref = ref or v
            dif = [abs(x / y - 1) for x, y in zip(v, ref)]
            ok = dif[0] < 0.05 and dif[1] < 0.05 and dif[2] < 0.15
            falhas += not ok
            print("%-6s %-11s %4dx%-4d movimento %.2f  direção %.3f  tremor %.4f" % ("ok" if ok else "FALHOU", fps, w, h, *v))
    print("tudo certo" if not falhas else "%d falha(s)" % falhas)
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
