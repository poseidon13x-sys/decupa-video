# -*- coding: utf-8 -*-
"""N1a — transcrição word-level (WhisperX) dos takes de teste.

Uso:
  .venv-narrativa\\Scripts\\python.exe brain\\narrativa\\n1_transcrever.py <wav...>
      [--modelo large-v3] [--out narrativa_work/transcripts]

Para cada WAV gera <out>/<nome>.transcript.json:
  {"arquivo", "modelo", "device", "compute", "dur_s", "tempo_transcricao_s",
   "tempo_alinhamento_s", "vram_pico_mb", "segmentos": [{"start","end","text",
   "words": [{"word","start","end","score"}]}]}

O device/precisão caem em cascata: cuda+float16 → cuda+int8_float16 → cpu+int8
(a mesma do pipeline de produção, `asr.CASCATA`).
"""
import argparse
import json
import os
import pathlib
import sys
import time

_ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

# cache de IA offline: amarra HF/torch/NLTK ao que veio em modelos/ ANTES dos
# imports pesados (huggingface_hub captura HF_HOME no próprio import)
from brain.cache_offline import amarrar_cache  # noqa: E402
amarrar_cache()

# ctranslate2 precisa achar as DLLs que o torch embute: cuDNN pelo
# add_dll_directory e o cuBLAS pelo PATH (carregado por nome) — os dois em
# `asr.preparar_dlls_torch`, o mesmo do pipeline de produção.
from brain.narrativa.asr import preparar_dlls_torch  # noqa: E402

try:
    import torch
except Exception:
    torch = None
if torch is not None:
    preparar_dlls_torch(torch)


def transcrever(wav: str, modelo: str, out_dir: pathlib.Path) -> dict:
    import whisperx

    from brain.narrativa.asr import cascata, liberar

    tentativas = cascata(torch)
    ultimo_erro = None
    for device, compute in tentativas:
        model = align_model = None
        try:
            if device == "cuda":
                torch.cuda.reset_peak_memory_stats()
            t0 = time.time()
            # vad_method="silero": o checkpoint pyannote embutido do whisperx
            # não carrega no torch>=2.6 (weights_only); silero já é o nosso VAD
            model = whisperx.load_model(modelo, device, compute_type=compute,
                                        language="pt", vad_method="silero")
            audio = whisperx.load_audio(wav)
            res = model.transcribe(audio, batch_size=8, language="pt")
            t_trans = time.time() - t0
            # o modelo de transcrição sai da VRAM antes do alinhamento
            model = None
            liberar(torch)

            t1 = time.time()
            align_model, meta = whisperx.load_align_model(language_code="pt", device=device)
            res = whisperx.align(res["segments"], align_model, meta, audio, device,
                                 return_char_alignments=False)
            t_align = time.time() - t1

            vram = (torch.cuda.max_memory_allocated() / 1048576) if device == "cuda" else 0
            dur = len(audio) / 16000.0
            saida = {
                "arquivo": wav,
                "modelo": modelo,
                "device": device,
                "compute": compute,
                "dur_s": round(dur, 2),
                "tempo_transcricao_s": round(t_trans, 1),
                "tempo_alinhamento_s": round(t_align, 1),
                "vram_pico_mb": round(vram),
                "segmentos": [
                    {
                        "start": round(s.get("start", 0), 3),
                        "end": round(s.get("end", 0), 3),
                        "text": s.get("text", "").strip(),
                        "words": [
                            {"word": w.get("word"), "start": round(w["start"], 3),
                             "end": round(w["end"], 3), "score": round(w.get("score", 0), 3)}
                            for w in s.get("words", []) if "start" in w
                        ],
                    }
                    for s in res["segments"]
                ],
            }
            nome = pathlib.Path(wav).stem
            dest = out_dir / f"{nome}.transcript.json"
            dest.write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")
            n_pal = sum(len(s["words"]) for s in saida["segmentos"])
            print(f"OK {nome}: {dur:.0f}s de audio, {len(saida['segmentos'])} segmentos, "
                  f"{n_pal} palavras | {device}/{compute} | transcricao {t_trans:.1f}s + "
                  f"alinhamento {t_align:.1f}s | VRAM pico {vram:.0f}MB")
            return saida
        except Exception as e:  # noqa: BLE001 — cascata deliberada de fallback
            model = align_model = None
            liberar(torch)
            ultimo_erro = e
            print(f"AVISO {device}/{compute} falhou: {e}", file=sys.stderr)
    raise RuntimeError(f"todas as tentativas falharam; ultimo erro: {ultimo_erro}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("wavs", nargs="+")
    ap.add_argument("--modelo", default="large-v3")
    ap.add_argument("--out", default="narrativa_work/transcripts")
    args = ap.parse_args()
    out_dir = pathlib.Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    for wav in args.wavs:
        transcrever(wav, args.modelo, out_dir)


if __name__ == "__main__":
    main()
