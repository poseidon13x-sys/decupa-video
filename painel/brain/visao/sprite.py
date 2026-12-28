"""Amostragem de frames de um take pra alimentar o juiz de visao. Amostra por TEMPO
real (fps=N/dur) -> slow-mo aparece suave, sem artefato 'cortado'. Le do proxy ou do
original indistintamente (o proxy e real-time, mesma duracao)."""
import os
import subprocess

try:
    from brain.util.ffmpeg import resolver_ffmpeg
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffmpeg
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffmpeg():
            return "ffmpeg"

TILE_COLS = 4
TILE_ROWS = 3
TILE_FRAMES = TILE_COLS * TILE_ROWS


def _run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def extrair_frames(src, in_s, dur_s, outdir, n=16, w=1024):
    """N frames uniformes ao longo de [in_s, in_s+dur_s], largura w. -> lista de jpgs."""
    os.makedirs(outdir, exist_ok=True)
    for f in os.listdir(outdir):
        if f.startswith("f_"):
            os.remove(os.path.join(outdir, f))
    fps = max(n / max(dur_s, 0.1), 0.1)
    _run([resolver_ffmpeg(), "-y", "-ss", f"{in_s:.3f}", "-t", f"{dur_s:.3f}", "-i", src,
          "-vf", f"fps={fps:.4f},scale={w}:-2", "-frames:v", str(n), "-q:v", "3",
          os.path.join(outdir, "f_%02d.jpg")])
    return sorted(os.path.join(outdir, f) for f in os.listdir(outdir) if f.startswith("f_"))


def frame_unico(src, t_s, out_jpg, w=320):
    """1 frame leve em t_s (seek rapido: -ss ANTES do -i sai em ms mesmo em 4K).

    E a miniatura do passo 1 'marque o que e FALA' (fix 2026-07-11): o tile de
    12 frames lia o arquivo INTEIRO por thumb — num projeto virgem (sem sprite
    de decupagem) o editor ficava minutos sem thumbnail nenhuma."""
    os.makedirs(os.path.dirname(out_jpg), exist_ok=True)
    _run([resolver_ffmpeg(), "-y", "-ss", f"{max(0.0, t_s):.3f}", "-i", src,
          "-vf", f"scale={w}:-2", "-frames:v", "1", "-q:v", "4", out_jpg])
    return out_jpg


def escala_lado_maior(lado):
    """Filtro `scale` que fixa o LADO MAIOR do frame em `lado` px (wp11, 26/08).

    O ffmpeg autorrotaciona pela display matrix antes dos filtros, entao iw/ih
    ja sao as dimensoes EXIBIDAS: um take gravado em pe (celular/camera na
    vertical, ou retrato de verdade) sai com a celula em pe, inteira, sem
    esticar nem recortar. Fixar so a largura (`scale=W:-2`) fazia a celula em
    pe custar 3x o JPEG de uma deitada (W x 1,78W) sem ganhar nitidez util."""
    lado = int(lado)
    return f"scale=w='if(gt(iw,ih),{lado},-2)':h='if(gt(iw,ih),-2,{lado})'"


def montar_tile(src, in_s, dur_s, out_png, n=16, cols=4, cell_w=512):
    """Contact-sheet cols x rows num unico PNG (pra modelos so-imagem).

    `cell_w` e o lado MAIOR da celula: deitada = cell_w de largura; em pe =
    cell_w de altura (a proporcao do take e sempre preservada)."""
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    fps = max(n / max(dur_s, 0.1), 0.1)
    rows = (n + cols - 1) // cols
    _run([resolver_ffmpeg(), "-y", "-ss", f"{in_s:.3f}", "-t", f"{dur_s:.3f}", "-i", src,
          "-vf", f"fps={fps:.4f},{escala_lado_maior(cell_w)},tile={cols}x{rows}",
          "-frames:v", "1", "-q:v", "3", out_png])
    return out_png
