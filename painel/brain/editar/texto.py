# -*- coding: utf-8 -*-
"""Gerador de texto da aba Editar (DECUPA.VIDEO).

Duas tarefas, saida SEMPRE em <pasta>\\textos.json (contrato):
  [{"t": 12.3, "dur": 4.0, "texto": "...", "tipo": "roteiro"}]

  --tarefa roteiro : roteiro de narracao em texto corrido com timestamps (blocos
      do plano se houver, senao do transcript). Grava tambem <pasta>\\roteiro.txt.
  --tarefa tts     : narracao ElevenLabs OPCIONAL. So roda se ELEVENLABS_API_KEY
      estiver no .env; sem key -> AVISO e sai 0. Gera 1 wav por bloco em
      <pasta>\\tts\\.

Uso: py -3.12 brain\\editar\\texto.py <vibe_projeto.json> <pasta>
     --tarefa roteiro|tts [--plano plano.json]
stdout: PROGRESS k/n etapa, AVISO ..., e no fim RESUMO {json}.

A chave do .env NUNCA e impressa nem commitada.
"""
import argparse
import json
import os
import pathlib
import sys

_ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from brain import acervo_selecao as ACERVO_SELECAO

# voz padrao ElevenLabs (multilingue) — pode trocar via ELEVENLABS_VOICE_ID no .env
_VOZ_PADRAO = "EXAVITQu4vr4xnSDxMaL"
_MODELO_TTS = "eleven_multilingual_v2"


# --------------------------------------------------------------- heuristicas
def _lista_do_plano(plano, chaves):
    """1a lista nao-vazia entre 'chaves' dentro do plano (formato tolerante — o
    schema do plano e definido pelo diretor.py em paralelo)."""
    if not isinstance(plano, dict):
        return []
    for k in chaves:
        v = plano.get(k)
        if isinstance(v, list) and v:
            return v
    return []


def roteiro_blocos(fala_manifest, plano):
    """blocos de narracao: prioriza o plano (narracao/roteiro); senao usa o
    transcript inteiro dos takes de fala (fora o lixo)."""
    blocos = _lista_do_plano(
        plano, ("roteiro", "narracao", "narration", "blocos"))
    if blocos:
        out = []
        for it in blocos:
            if isinstance(it, dict):
                t = it.get("t", it.get("start", 0.0)) or 0.0
                txt = it.get("texto") or it.get("text") or ""
                dur = it.get("dur", it.get("duracao", 0.0)) or 0.0
            else:
                t, txt, dur = 0.0, str(it), 0.0
            out.append({"t": round(float(t), 3), "dur": round(float(dur), 3),
                        "texto": str(txt).strip(), "tipo": "roteiro"})
        return out
    out = []
    for tk in (fala_manifest.get("takes") or []):
        if tk.get("pilha") == "lixo":
            continue
        txt = (tk.get("texto") or "").strip()
        if not txt:
            continue
        out.append({"t": round(tk.get("in", 0.0), 3),
                    "dur": round(max(0.0, tk.get("out", 0.0) - tk.get("in", 0.0)), 3),
                    "texto": txt, "tipo": "roteiro"})
    return out


def _mmss(t):
    t = max(0.0, float(t))
    return "%02d:%05.2f" % (int(t // 60), t % 60)


def escrever_roteiro_txt(blocos, path):
    """roteiro de narracao em texto corrido com timestamps [mm:ss]."""
    linhas = []
    for b in blocos:
        txt = b.get("texto", "").strip()
        if txt:
            linhas.append("[%s] %s" % (_mmss(b.get("t", 0.0)), txt))
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n\n".join(linhas) + ("\n" if linhas else ""))


# ------------------------------------------------------------------ .env / TTS
def _caminhos_env():
    """.env consultados, em ordem: raiz do repo (pelo caminho deste modulo) e o
    do cwd. DECUPAR_DOTENV aponta um .env alternativo e SUBSTITUI os dois — e a
    unica costura pros testes isolarem o .env real (mudar de cwd nao basta)."""
    alt = os.environ.get("DECUPAR_DOTENV")
    if alt:
        return [alt]
    aqui = os.path.dirname(os.path.abspath(__file__))
    return [os.path.normpath(os.path.join(aqui, "..", "..", ".env")),
            os.path.join(os.getcwd(), ".env")]


def ler_env(nome):
    """le uma chave do ambiente ou do .env da raiz do repo. Nunca imprime valor."""
    v = os.environ.get(nome)
    if v:
        return v.strip()
    for p in _caminhos_env():
        try:
            with open(p, encoding="utf-8") as f:
                for ln in f:
                    ln = ln.strip()
                    if not ln or ln.startswith("#") or "=" not in ln:
                        continue
                    k, val = ln.split("=", 1)
                    if k.strip() == nome:
                        return val.strip().strip("\"'")
        except OSError:
            pass
    return None


def _tts_elevenlabs(texto, key, voz, out_wav):
    """POST na API ElevenLabs pedindo PCM 24k mono, empacota em WAV (stdlib).
    Best-effort: rede/HTTP; erros sobem pro chamador tratar."""
    import urllib.request
    import wave
    url = ("https://api.elevenlabs.io/v1/text-to-speech/%s"
           "?output_format=pcm_24000" % voz)
    corpo = json.dumps({"text": texto, "model_id": _MODELO_TTS}).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="POST", headers={
        "xi-api-key": key, "Content-Type": "application/json",
        "Accept": "audio/pcm"})
    with urllib.request.urlopen(req, timeout=180) as r:
        pcm = r.read()
    with wave.open(out_wav, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(pcm)
    return len(pcm)


# ------------------------------------------------------------------------ CLI
def _carregar(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _resolver(base_dir, p):
    if not p:
        return None
    return p if os.path.isabs(p) else os.path.normpath(os.path.join(base_dir, p))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Gerador de texto da aba Editar.")
    ap.add_argument("vibe")
    ap.add_argument("pasta")
    ap.add_argument("--tarefa", required=True,
                    choices=["roteiro", "tts"])
    ap.add_argument("--plano", default="")
    args = ap.parse_args(argv)

    print("PROGRESS 1/3 lendo memoria", flush=True)
    vibe = _carregar(args.vibe)
    base = os.path.dirname(os.path.abspath(args.vibe))
    os.makedirs(args.pasta, exist_ok=True)

    dec = vibe.get("decupagens") or {}
    movimento_path = _resolver(base, dec.get("movimento"))
    movimento = (_carregar(movimento_path)
                 if (movimento_path and os.path.exists(movimento_path)) else None)
    fala = ACERVO_SELECAO.fala_do_acervo(
        movimento, os.path.dirname(movimento_path) if movimento_path else base, dec)
    fala = fala if isinstance(fala, dict) else {}
    plano = _carregar(args.plano) if (args.plano and os.path.exists(args.plano)) else None

    saida = os.path.join(args.pasta, "textos.json")
    resumo = {"textos": saida, "tarefa": args.tarefa}

    if args.tarefa == "roteiro":
        print("PROGRESS 2/3 montando roteiro de narracao", flush=True)
        textos = roteiro_blocos(fala, plano)
        rot_txt = os.path.join(args.pasta, "roteiro.txt")
        escrever_roteiro_txt(textos, rot_txt)
        resumo["roteiro_txt"] = rot_txt
        resumo["n"] = len(textos)
        if not textos:
            print("AVISO nenhum transcript nem plano — roteiro vazio", flush=True)

    else:  # tts
        print("PROGRESS 2/3 preparando blocos de narracao", flush=True)
        textos = roteiro_blocos(fala, plano)
        key = ler_env("ELEVENLABS_API_KEY")
        if not key:
            print("AVISO ELEVENLABS_API_KEY ausente no .env — TTS pulado "
                  "(roteiro gravado sem audio)", flush=True)
            resumo["tts"] = "pulado"
            resumo["n"] = len(textos)
        else:
            voz = ler_env("ELEVENLABS_VOICE_ID") or _VOZ_PADRAO
            tts_dir = os.path.join(args.pasta, "tts")
            os.makedirs(tts_dir, exist_ok=True)
            feitos = 0
            for i, b in enumerate(textos):
                if not b.get("texto", "").strip():
                    continue
                wav = os.path.join(tts_dir, "bloco_%03d.wav" % i)
                try:
                    _tts_elevenlabs(b["texto"], key, voz, wav)
                    b["wav"] = wav
                    feitos += 1
                    print("PROGRESS %d/%d bloco sintetizado" % (i + 1, len(textos)),
                          flush=True)
                except Exception as e:  # rede/HTTP/erro da API — nao derruba tudo
                    print("AVISO falha no TTS do bloco %d: %s" % (i, e), flush=True)
            resumo["tts"] = "ok"
            resumo["n_wavs"] = feitos
            resumo["n"] = len(textos)

    print("PROGRESS 3/3 gravando textos.json", flush=True)
    with open(saida, "w", encoding="utf-8") as f:
        json.dump(textos, f, ensure_ascii=False, indent=1)
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
