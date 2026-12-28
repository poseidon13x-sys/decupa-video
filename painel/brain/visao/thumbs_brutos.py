"""Vinhetas (tiles 4x3) dos ARQUIVOS BRUTOS pra pool de pre-selecao do Decupar Fala
quando ainda nao ha decupagem de movimento (sem sprites de takes).

Uso: py -3.12 brain/visao/thumbs_brutos.py <manifest.json> <pasta_trabalho> \
        [--n 12] [--cols 4] [--cell 320]

Le manifest["clipes"] (proxy > original), gera sprites/brutos/<base>.jpg via
montar_tile (ffmpeg) SE nao existir (cache = idempotente; reabrir e instantaneo)
e emite streaming pro painel:
  PROGRESS k/n gerando vinhetas
  THUMB {"id":..,"src":"<base>","png":"sprites/brutos/<base>.jpg","dur":..}
  RESUMO {"n":N,"mb":X.X}
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from visao.sprite import frame_unico, montar_tile  # noqa: E402


def _p(k, n, etapa):
    print(f"PROGRESS {k}/{n} {etapa}", flush=True)


def rodar(manifest_path, pasta, n_frames, cols, cell_w):
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    clipes = manifest.get("clipes") or []
    outdir = os.path.join(pasta, "sprites", "brutos")
    os.makedirs(outdir, exist_ok=True)

    # fix 2026-07-11 (bug "sem thumbnail no passo 1", formatura exemplo):
    # --frames 1 = miniatura LEVE de 1 frame (~1 s ou 10% da duracao) por
    # arquivo — o tile de 12 frames lia o arquivo 4K INTEIRO por thumb e o
    # passo 1 (que agora roda ANTES dos proxies/decupagem) ficava sem nada.
    # Cache proprio (<base>_1f.jpg) pra nao conflitar com o sprite 4x3 do
    # pool de fala; duracao desconhecida (out_origem=0) NAO pula mais.
    modo_1f = int(n_frames) <= 1
    total = len(clipes)
    feitos = 0
    bytes_total = 0
    for i, c in enumerate(clipes):
        src = c.get("proxy") or c.get("original") or ""
        base = os.path.splitext(os.path.basename(c.get("original") or src))[0]
        dur = max(0.0, float(c.get("out_origem") or 0) - float(c.get("in_origem") or 0))
        nome = base + ("_1f.jpg" if modo_1f else ".jpg")
        png = os.path.join(outdir, nome)
        rel = "sprites/brutos/" + nome
        if not os.path.exists(png):
            if not src or not os.path.exists(src) or (dur <= 0 and not modo_1f):
                _p(i + 1, total, "gerando vinhetas")
                continue
            try:
                if modo_1f:
                    # frame em ~1 s (ou 10% da duracao; teto na metade do clipe)
                    t0 = float(c.get("in_origem") or 0)
                    t = t0 + (min(max(1.0, dur * 0.1), dur * 0.5) if dur > 0 else 1.0)
                    frame_unico(src, t, png, w=cell_w)
                else:
                    montar_tile(src, float(c.get("in_origem") or 0), dur, png,
                                n=n_frames, cols=cols, cell_w=cell_w)
            except Exception:
                _p(i + 1, total, "gerando vinhetas")
                continue
        try:
            bytes_total += os.path.getsize(png)
        except OSError:
            pass
        feitos += 1
        print("THUMB " + json.dumps(
            {"id": c.get("id", i), "src": base, "png": rel, "dur": round(dur, 2),
             "frames": (1 if modo_1f else n_frames)},
            ensure_ascii=False), flush=True)
        _p(i + 1, total, "gerando vinhetas")

    print("RESUMO " + json.dumps(
        {"n": feitos, "mb": round(bytes_total / 1048576, 1)}), flush=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Vinhetas dos brutos (pool de fala).")
    ap.add_argument("manifest")
    ap.add_argument("pasta")
    ap.add_argument("--n", type=int, default=12)
    ap.add_argument("--cols", type=int, default=4)
    ap.add_argument("--cell", type=int, default=320)
    args = ap.parse_args(argv)
    rodar(args.manifest, args.pasta, args.n, args.cols, args.cell)


if __name__ == "__main__":
    main()
