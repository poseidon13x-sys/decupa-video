"""Pipeline do botão CORREÇÃO DE COR da aba Livre."""
import argparse
import json
import os
from pathlib import Path
import sys
from urllib.parse import unquote, urlparse

# O CEP inicia o Python com cwd próprio; torne o pacote importável pelo caminho do script.
ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from brain.cor_abc.pipeline import (amostrar, amostrar_ffmpeg, amostrar_sprite, chave_cache,
                                    gerar_resultado_livre, medir_frames,
                                    precisa_ampliar)


def _caminho_local(valor):
    texto = str(valor or "")
    if texto.lower().startswith("file:"):
        parsed = urlparse(texto)
        texto = unquote(parsed.path)
        if os.name == "nt" and texto.startswith("/") and len(texto) > 2 and texto[2] == ":":
            texto = texto[1:]
    return texto


def _ler_cache(pasta, clip):
    alvo = pasta / (chave_cache(clip) + ".json")
    try:
        dados = json.loads(alvo.read_text(encoding="utf-8"))
        return dados.get("medidas"), dados.get("fonte", "cache")
    except (OSError, ValueError, TypeError):
        return None, None


def _gravar_cache(pasta, clip, medidas, fonte):
    pasta.mkdir(parents=True, exist_ok=True)
    alvo = pasta / (chave_cache(clip) + ".json")
    tmp = alvo.with_suffix(".tmp")
    tmp.write_text(json.dumps({"medidas": medidas, "fonte": fonte}, ensure_ascii=False),
                   encoding="utf-8")
    os.replace(tmp, alvo)


def _analisar_clip(clip, cap=None):
    sprite = _caminho_local(clip.get("sprite"))
    if sprite and os.path.isfile(sprite):
        frames = amostrar_sprite(sprite, 3)
        if frames:
            medidas = medir_frames(frames)
            if not precisa_ampliar(medidas):
                return medidas, "miniatura pronta (3 frames)"
            # Sprite ambiguo: confirma dentro do MESMO in/out no video.
    # Uma leitura FFmpeg traz cinco quadros já reduzidos. A análise inicial usa
    # início/meio/fim; se precisar ampliar, os outros dois já estão na memória.
    clip_analise = clip
    cinco = amostrar_ffmpeg(clip_analise, 5)
    usou_proxy = bool(clip.get("analiseMedia") and
                      clip.get("analiseMedia") != clip.get("media"))
    if len(cinco) != 5 and usou_proxy:
        clip_analise = dict(clip)
        clip_analise.pop("analiseMedia", None)
        cinco = amostrar_ffmpeg(clip_analise, 5)
        usou_proxy = False
    via_ffmpeg = len(cinco) == 5
    frames = ([cinco[0], cinco[2], cinco[4]] if via_ffmpeg
              else amostrar(clip_analise, 3, cap=cap))
    if not frames:
        raise ValueError("nenhum frame legível no trecho cortado")
    medidas = medir_frames(frames)
    fonte = "proxy" if usou_proxy else "original"
    fonte += " · FFmpeg reduzido" if via_ffmpeg else " · OpenCV fallback"
    if precisa_ampliar(medidas):
        frames = cinco if via_ffmpeg else amostrar(clip_analise, 5, cap=cap)
        if frames:
            medidas = medir_frames(frames)
            fonte += " · análise ampliada (5 frames)"
    else:
        fonte += " · 3 frames"
    return medidas, fonte


def executar(manifest_path, resultado_path, config_path):
    manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    config = json.loads(Path(config_path).read_text(encoding="utf-8"))
    clips = manifest.get("clips", [])
    if not clips:
        raise ValueError("nenhum take de vídeo selecionado")
    medidas, falhas = {}, []
    cache_dir = Path(resultado_path).parent / "cache_cor_abc"
    print(f"PROGRESS 0/{len(clips)} preparando análise local", flush=True)
    grupos = {}
    for clip in clips:
        chave = str(clip.get("analiseMedia") or clip.get("media") or "")
        grupos.setdefault(chave, []).append(clip)
    indice = 0
    for media, grupo in grupos.items():
        for clip in grupo:
            nome = Path(clip["media"]).name
            fonte = "cache"
            try:
                medida, anterior = _ler_cache(cache_dir, clip)
                if medida is None:
                    medida, fonte = _analisar_clip(clip)
                    _gravar_cache(cache_dir, clip, medida, fonte)
                else:
                    fonte = "cache de cor"
                medidas[clip["id"]] = medida
            except Exception as exc:
                falhas.append({"id": clip["id"], "erro": str(exc)})
                fonte = "falhou"
            indice += 1
            print(f"PROGRESS {indice}/{len(clips)} {fonte} · {nome}", flush=True)
    validos = {**manifest, "clips": [c for c in clips if c["id"] in medidas]}
    resultado = gerar_resultado_livre(validos, medidas, config)
    resultado["sequenciaID"] = manifest.get("sequenciaID", "")
    resultado["falhas"] = falhas
    Path(resultado_path).write_text(
        json.dumps(resultado, ensure_ascii=False, indent=2), encoding="utf-8")
    resumo = {"selecionados": len(clips), "analisados": len(medidas),
              "falhas": len(falhas), "resultado": str(resultado_path),
              "calibragem": resultado["calibragem"]}
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return resumo


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest")
    parser.add_argument("resultado")
    parser.add_argument("config")
    args = parser.parse_args(argv)
    executar(args.manifest, args.resultado, args.config)


if __name__ == "__main__":
    main()
