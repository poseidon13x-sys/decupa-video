# -*- coding: utf-8 -*-
"""N1b — VAD (Silero) + respiros + fillers pt-BR sobre o transcript do N1a.

Uso:
  .venv-narrativa\\Scripts\\python.exe brain\\narrativa\\n1_vad_fillers.py <wav>
      [--transcript narrativa_work/transcripts/<nome>.transcript.json]
      [--out narrativa_work/transcripts]

Gera <out>/<nome>.vad.json:
  {"fala": [[ini,fim],...], "vaos": [{"start","end","dur","classe"}],
   "fillers": [{"word","start","end","motivo"}]}

Classes de vão (entre trechos de fala): "micro" (<0,15s, ignora),
"respiro" (0,15–1,2s), "pausa_longa" (>1,2s — candidata a corte).
Fillers: léxico inequívoco (éé, ãh, hum…) + "é"/"assim" isolados entre pausas.
"""
import argparse
import json
import pathlib

FILLERS_SEMPRE = {
    "éé", "ééé", "ãh", "ãhn", "ah…", "hum", "hã", "aham", "uhum", "ééh", "eeh", "ehh",
}
FILLERS_SE_ISOLADO = {"é", "eh", "ah", "assim", "tipo", "né"}  # só entre pausas
PAUSA_ISOLA = 0.30  # s de silêncio antes E depois pra promover filler ambíguo


def _ler_audio_16k(wav: str):
    """Decodifica o WAV com soundfile e devolve um tensor mono 1-D a 16kHz —
    o mesmo shape que silero_vad.read_audio() devolvia. torchaudio>=2.9
    exige TorchCodec pra decodificar POR CAMINHO (torchaudio.load), e
    TorchCodec foi excluído de propósito do lock da Narrativa (ver
    docs/release/NARRATIVA-RUNTIME-WINDOWS-X64-2026-08-13.md — "TorchCodec
    confirmado ausente" é critério de PASS do smoke test; o FFmpeg do WinGet
    é estático e quebraria com DecoderNotFoundError mesmo se TorchCodec
    fosse instalado, ver n1_diarizar.py). O pipeline já entrega PCM mono
    16kHz (pipeline_narrativa.py, ffmpeg -ac 1 -ar 16000) — resample aqui é
    só fallback defensivo. Mesmo padrão já usado por n1_diarizar.py e
    pipeline_narrativa.py:_diarizar_lote.
    """
    import torch
    import soundfile as sf

    dados, sr = sf.read(wav, dtype="float32", always_2d=True)  # (T, C)
    audio = torch.from_numpy(dados.T).contiguous()              # (C, T)
    if audio.ndim > 1 and audio.size(0) > 1:
        audio = audio.mean(dim=0, keepdim=True)
    if sr != 16000:
        import torchaudio
        audio = torchaudio.transforms.Resample(sr, 16000)(audio)
    return audio.squeeze(0)


def rodar_vad(wav: str):
    from silero_vad import load_silero_vad, get_speech_timestamps

    model = load_silero_vad()
    audio = _ler_audio_16k(wav)
    ts = get_speech_timestamps(audio, model, sampling_rate=16000,
                               return_seconds=True)
    dur_total = len(audio) / 16000.0
    fala = [[round(t["start"], 3), round(t["end"], 3)] for t in ts]
    return fala, dur_total


def classificar_vaos(fala, dur_total):
    vaos = []
    pontos = [0.0] + [x for seg in fala for x in seg] + [dur_total]
    # vãos = intervalos FORA da fala: antes do 1º, entre segs, depois do último
    livres = []
    if fala:
        if fala[0][0] > 0:
            livres.append((0.0, fala[0][0]))
        for a, b in zip(fala, fala[1:]):
            livres.append((a[1], b[0]))
        if fala[-1][1] < dur_total:
            livres.append((fala[-1][1], dur_total))
    else:
        livres.append((0.0, dur_total))
    for ini, fim in livres:
        d = fim - ini
        if d < 0.15:
            classe = "micro"
        elif d <= 1.2:
            classe = "respiro"
        else:
            classe = "pausa_longa"
        vaos.append({"start": round(ini, 3), "end": round(fim, 3),
                     "dur": round(d, 3), "classe": classe})
    return vaos


def achar_fillers(transcript):
    palavras = [w for s in transcript["segmentos"] for w in s["words"]]
    fillers = []
    for i, w in enumerate(palavras):
        txt = w["word"].strip().strip(".,!?…").lower()
        if txt in FILLERS_SEMPRE:
            fillers.append({**w, "motivo": "lexico"})
            continue
        if txt in FILLERS_SE_ISOLADO:
            antes = palavras[i - 1]["end"] if i > 0 else 0.0
            depois = palavras[i + 1]["start"] if i + 1 < len(palavras) else w["end"] + 9
            if (w["start"] - antes) >= PAUSA_ISOLA and (depois - w["end"]) >= PAUSA_ISOLA:
                fillers.append({**w, "motivo": "isolado-entre-pausas"})
    return fillers


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("wav")
    ap.add_argument("--transcript", default=None)
    ap.add_argument("--out", default="narrativa_work/transcripts")
    args = ap.parse_args()
    nome = pathlib.Path(args.wav).stem
    tpath = args.transcript or f"narrativa_work/transcripts/{nome}.transcript.json"
    transcript = json.loads(pathlib.Path(tpath).read_text(encoding="utf-8"))

    fala, dur_total = rodar_vad(args.wav)
    vaos = classificar_vaos(fala, dur_total)
    fillers = achar_fillers(transcript)

    saida = {"arquivo": args.wav, "dur_s": round(dur_total, 2), "fala": fala,
             "vaos": vaos, "fillers": fillers}
    out = pathlib.Path(args.out) / f"{nome}.vad.json"
    out.write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")

    n_resp = sum(1 for v in vaos if v["classe"] == "respiro")
    n_long = sum(1 for v in vaos if v["classe"] == "pausa_longa")
    t_fala = sum(b - a for a, b in fala)
    print(f"OK {nome}: {dur_total:.0f}s total, {t_fala:.0f}s de fala em "
          f"{len(fala)} trechos | {n_resp} respiros, {n_long} pausas longas, "
          f"{len(fillers)} fillers")


if __name__ == "__main__":
    main()
