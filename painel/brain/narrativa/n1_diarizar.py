# -*- coding: utf-8 -*-
"""N1c — diarização (pyannote 3.3.x): quem fala quando; diretor = falante minoritário.

Precisa de token HuggingFace (grátis) com as condições aceitas em:
  https://huggingface.co/pyannote/speaker-diarization-3.1
  https://huggingface.co/pyannote/segmentation-3.0
Token procurado em: env HF_TOKEN → .env do projeto → ~/.cache/huggingface/token.

Uso:
  .venv-narrativa\\Scripts\\python.exe brain\\narrativa\\n1_diarizar.py <wav>
      [--transcript narrativa_work/transcripts/<nome>.transcript.json]
      [--out narrativa_work/transcripts]

Gera <out>/<nome>.diarizacao.json:
  {"turnos": [{"start","end","falante"}], "tempo_por_falante": {...},
   "falante_minoritario": "SPEAKER_01", "palavras_do_minoritario": [...]}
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

# cache de IA offline: amarra HF/torch/NLTK ao que veio em modelos/ antes de
# qualquer uso do cache HF (torch/pyannote entram lazy dentro de main())
from brain.cache_offline import amarrar_cache  # noqa: E402
amarrar_cache()


def achar_token() -> str | None:
    tok = os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN")
    if tok:
        return tok.strip()
    env = pathlib.Path(__file__).resolve().parents[2] / ".env"
    if env.exists():
        for linha in env.read_text(encoding="utf-8", errors="replace").splitlines():
            if linha.startswith(("HF_TOKEN=", "HUGGING_FACE_HUB_TOKEN=")):
                return linha.split("=", 1)[1].strip().strip('"')
    cache = pathlib.Path.home() / ".cache" / "huggingface" / "token"
    if cache.exists():
        return cache.read_text(encoding="utf-8").strip()
    return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("wav")
    ap.add_argument("--transcript", default=None)
    ap.add_argument("--out", default="narrativa_work/transcripts")
    args = ap.parse_args()

    token = achar_token()
    if not token:
        print("SEM_TOKEN: crie uma conta gratis no HuggingFace, aceite as condicoes de\n"
              "  https://huggingface.co/pyannote/speaker-diarization-3.1 e\n"
              "  https://huggingface.co/pyannote/segmentation-3.0,\n"
              "gere um token em https://huggingface.co/settings/tokens e salve como\n"
              "HF_TOKEN=hf_... no .env do decupar-plugin.", file=sys.stderr)
        sys.exit(2)

    import torch
    from pyannote.audio import Pipeline

    t0 = time.time()
    pipe = Pipeline.from_pretrained("pyannote/speaker-diarization-3.1",
                                    use_auth_token=token)
    if torch.cuda.is_available():
        pipe.to(torch.device("cuda"))
        torch.cuda.reset_peak_memory_stats()
    # pyannote 4.x decodifica caminhos via torchcodec, que exige FFmpeg com
    # DLLs shared (o ffmpeg do WinGet e' estatico -> DecoderNotFoundError).
    # Decodificamos com soundfile e passamos o waveform direto, pulando o decode.
    import soundfile as sf
    dados, sr = sf.read(args.wav, dtype="float32", always_2d=True)  # (T, C)
    dia = pipe({"waveform": torch.from_numpy(dados.T).contiguous(),
                "sample_rate": sr})
    t_total = time.time() - t0
    vram = torch.cuda.max_memory_allocated() / 1048576 if torch.cuda.is_available() else 0

    turnos = [{"start": round(t.start, 3), "end": round(t.end, 3), "falante": f}
              for t, _, f in dia.itertracks(yield_label=True)]
    tempo: dict[str, float] = {}
    for t in turnos:
        tempo[t["falante"]] = tempo.get(t["falante"], 0) + (t["end"] - t["start"])
    tempo = {k: round(v, 1) for k, v in tempo.items()}
    minoritario = min(tempo, key=tempo.get) if len(tempo) > 1 else None

    nome = pathlib.Path(args.wav).stem
    palavras_min = []
    tpath = args.transcript or f"narrativa_work/transcripts/{nome}.transcript.json"
    if minoritario and pathlib.Path(tpath).exists():
        tr = json.loads(pathlib.Path(tpath).read_text(encoding="utf-8"))
        turnos_min = [t for t in turnos if t["falante"] == minoritario]

        def do_minoritario(w):
            meio = (w["start"] + w["end"]) / 2
            return any(t["start"] <= meio <= t["end"] for t in turnos_min)

        palavras_min = [w for s in tr["segmentos"] for w in s["words"]
                        if do_minoritario(w)]

    saida = {"arquivo": args.wav, "tempo_s": round(t_total, 1),
             "vram_pico_mb": round(vram), "turnos": turnos,
             "tempo_por_falante": tempo, "falante_minoritario": minoritario,
             "palavras_do_minoritario": palavras_min}
    out = pathlib.Path(args.out) / f"{nome}.diarizacao.json"
    out.write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")

    texto_min = " ".join(w["word"].strip() for w in palavras_min)[:200]
    print(f"OK {nome}: {len(tempo)} falantes {tempo} | minoritario={minoritario} "
          f"({len(palavras_min)} palavras: \"{texto_min}\") | {t_total:.0f}s, "
          f"VRAM {vram:.0f}MB")


if __name__ == "__main__":
    main()
