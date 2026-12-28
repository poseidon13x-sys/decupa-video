# -*- coding: utf-8 -*-
"""Enriquece manifestos de fala ANTIGOS com word-level, SEM re-decupar.

Contexto: ate 18/jul/2026 o pipeline de producao gravava o DECUPADO_FALA_manifest.json
SEM o campo `palavras` (word-level do WhisperX), mesmo o transcript ja existindo em
analise_fala/transcripts/<src>.transcript.json. Sem word-level o painel DECUPA.VIDEO colapsa
o trecho inteiro em "1 palavra gigante" e o editor nao consegue riscar palavra por
palavra. Este modulo conserta manifestos JA gerados, reusando o transcript.

Para cada take, casa as palavras do transcript do mesmo `src`:
  (a) por TEMPO: palavras cujo midpoint cai em [take.in, take.out];
  (b) senao, por TEXTO: o sub-run CONTIGUO cujo texto reconstruido bate EXATAMENTE
      com take.texto (desempate por proximidade temporal das pontas).
Se nada reconstruir o texto, o take fica SEM palavras (nunca corrompe) e entra no
relatorio. Grava backup dedicado antes de reescrever; idempotente; escrita atomica.

CLI:
  py -3.12 -m brain.narrativa.enriquecer_manifesto_fala <pasta_do_decupar> [--dry-run]
"""
import argparse
import datetime
import json
import os
import shutil

MANIFEST_NOME = "DECUPADO_FALA_manifest.json"


def _texto_palavras(palavras):
    return " ".join(str(w.get("word", "")).strip() for w in palavras)


def _midpoint(w):
    return (float(w["start"]) + float(w["end"])) / 2.0


def _carregar_words(trd, src):
    """Palavras word-level (achatadas dos segmentos) do transcript do src, ou None."""
    if not src:
        return None
    caminho = os.path.join(trd, str(src) + ".transcript.json")
    if not os.path.exists(caminho):
        return None
    with open(caminho, encoding="utf-8") as fh:
        transcript = json.load(fh)
    return [w for seg in transcript.get("segmentos", [])
            for w in seg.get("words", []) if "start" in w and "end" in w]


def casar_palavras(words_src, take):
    """Devolve as palavras word-level do take, ou None se nao reconstruir o texto."""
    alvo = str(take.get("texto", "")).strip()
    if not alvo or not words_src:
        return None
    ini = float(take["in"])
    fim = float(take["out"])
    # (a) janela temporal
    cand = [w for w in words_src if ini <= _midpoint(w) <= fim]
    if _texto_palavras(cand) == alvo:
        return cand
    # (b) sub-run contiguo por texto
    toks_alvo = alvo.split()
    n = len(toks_alvo)
    if n == 0 or n > len(words_src):
        return None
    toks = [str(w.get("word", "")).strip() for w in words_src]
    melhores = []
    for i in range(0, len(toks) - n + 1):
        run = words_src[i:i + n]
        if toks[i:i + n] == toks_alvo and _texto_palavras(run) == alvo:
            melhores.append(run)
    if not melhores:
        return None
    melhores.sort(key=lambda run: abs(float(run[0]["start"]) - ini)
                  + abs(float(run[-1]["end"]) - fim))
    return melhores[0]


def enriquecer(pasta, escrever=True):
    """Adiciona `palavras` aos takes do manifesto de <pasta>. Retorna o relatorio."""
    man_path = os.path.join(pasta, MANIFEST_NOME)
    if not os.path.exists(man_path):
        raise FileNotFoundError(man_path)
    with open(man_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    trd = os.path.join(pasta, "analise_fala", "transcripts")
    takes = manifest.get("takes", [])

    cache = {}

    def words_de(src):
        if src not in cache:
            cache[src] = _carregar_words(trd, src)
        return cache[src]

    rel = {"total": len(takes), "enriquecidos": 0, "ja_tinham": 0,
           "nao_bateram": [], "sem_transcript": [], "backup": None}
    mudou = False
    for take in takes:
        if take.get("palavras"):
            rel["ja_tinham"] += 1
            continue
        ws = words_de(take.get("src"))
        if ws is None:
            rel["sem_transcript"].append(take.get("src"))
            continue
        casadas = casar_palavras(ws, take)
        if casadas is None:
            rel["nao_bateram"].append(
                {"src": take.get("src"), "in": take.get("in"),
                 "out": take.get("out"), "texto": str(take.get("texto", ""))[:80]})
            continue
        take["palavras"] = [dict(w) for w in casadas]
        rel["enriquecidos"] += 1
        mudou = True

    if escrever and mudou:
        carimbo = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        bak = man_path + ".bak-palavras-" + carimbo
        shutil.copyfile(man_path, bak)
        rel["backup"] = bak
        tmp = man_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(manifest, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, man_path)
    return rel


def _main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("pasta", help="pasta _decupar/<uuid> com DECUPADO_FALA_manifest.json")
    ap.add_argument("--dry-run", action="store_true",
                    help="so relata, nao grava (nem backup)")
    args = ap.parse_args()
    rel = enriquecer(args.pasta, escrever=not args.dry_run)
    print(json.dumps(rel, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    _main()
