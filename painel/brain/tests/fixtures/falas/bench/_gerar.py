# -*- coding: utf-8 -*-
"""Gera as fixtures SINTÉTICAS da bancada da fala (determinístico, sem mídia).

`py -3.12 brain/tests/fixtures/falas/bench/_gerar.py` reescreve:
  captura_antes/   o «antes» congelado: falas/livro.json (com as decisões do
                   «dono»), lote-bench/{DECUPADO_FALA_manifest.json,
                   manifest_fala.json, corrente.json, transcripts/*}
  captura_depois/  a célula «depois»: motor novo com vício por palavra
                   (vicio/marcador + vicio_tipo), grupo de retake com variante
                   escolhida, score, falantes, tempo e custo
  gabarito.json    o gabarito manual (mensagens do dono) de exemplo

Falas inventadas e caminhos `G:/…` fictícios: nenhum dado de cliente aqui e os
testes nunca abrem mídia.
"""
import json
import os
import shutil
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", "..", "..", "..", ".."))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain.falas import ids as IDS  # noqa: E402
from brain.falas import livro as LIVRO  # noqa: E402

A001 = "G:/bench ficticio/A001.MP4"
A002 = "G:/bench ficticio/A002.MP4"
LOTE = "lote-bench"
PASSO, DUR = 0.42, 0.30

# (src, in, out, texto, pilha, grupo, inicio das palavras)
TAKES_ANTES = [
    ("A001", 1.0, 6.0, "Então eu acho que o evento foi é muito bom né", "ouro", None, 1.0),
    ("A001", 7.0, 11.0, "A gente fo a gente foi muito bem recebido", "ouro", 1, 7.0),
    ("A001", 12.0, 16.0, "A gente foi muito bem recebido aqui", "lixo", 1, 12.0),
    ("A002", 0.5, 5.5, "O espaço é lindo lindo e a comida também", "ouro", None, 0.5),
    ("A002", 6.0, 14.0, "eu trabalho com a logística eu trabalho com logística há dez anos", "ouro", None, 6.4),
    ("A002", 15.0, 17.0, "Pode passar", "lixo", None, 15.0),
    ("A002", 18.0, 20.0, "Tá gravando", "ouro", None, 18.0),
]


def palavras(inicio, frase, desloc=0.0):
    out, t = [], inicio + desloc
    for w in frase.split(" "):
        out.append({"word": w, "start": round(t, 3), "end": round(t + DUR, 3), "score": 0.9})
        t += PASSO
    return out


def take(src, ini, fim, texto, pilha, grupo, ws, **extra):
    t = {"src": src, "in": ini, "out": fim, "pilha": pilha, "grupo": grupo, "texto": texto,
         "frac_diretor": 0.0, "falante": "", "audio_id": src, "com_audio": True,
         "preview_in": ini, "preview_out": fim, "sprite": "", "palavras": ws}
    t.update(extra)
    return t


def manifesto(takes):
    return {"sequencia": {"w": 3840, "h": 2160, "fps": 59.94},
            "originais": {"A001": A001, "A002": A002},
            "resolucoes": {A001: [3840, 2160], A002: [3840, 2160]},
            "orientacoes": {}, "midias": {"A001": "video", "A002": "video"},
            "audios": {}, "takes": takes, "modelo_grupos": "local", "diarizacao": False}


def transcricoes(takes, extra=None):
    por_src = {}
    for t in takes:
        por_src.setdefault(t["src"], []).append(
            {"start": t["palavras"][0]["start"], "end": t["palavras"][-1]["end"], "text": t["texto"],
             "words": [dict(w, **{}) for w in t["palavras"]]})
    for src, w in (extra or []):
        por_src.setdefault(src, []).append({"start": w["start"], "end": w["end"], "text": w["word"], "words": [w]})
    out = {}
    for src, segs in por_src.items():
        for s in segs:
            for w in s["words"]:
                for k in ("vicio", "marcador", "vicio_tipo", "fora"):
                    w.pop(k, None)
        out[src] = {"segmentos": sorted(segs, key=lambda s: s["start"])}
    return out


def vad(src):
    return {"dur_s": 21.0, "fala": [[0.4, 20.1]],
            "vaos": [{"start": 6.2, "end": 6.4, "dur": 0.2, "classe": "respiro"}] if src == "A002" else [],
            "fillers": []}


def gravar(caminho, dado):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    with open(caminho, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(dado, fh, ensure_ascii=False, indent=1)
        fh.write("\n")


def antes():
    takes = [take(s, i, o, tx, p, g, palavras(ini, tx)) for s, i, o, tx, p, g, ini in TAKES_ANTES]
    takes[0]["palavras"][7]["vicio"] = True  # o único «vício» que o motor antigo marcava
    return manifesto(takes)


def livro_com_decisoes(man):
    fontes = LIVRO._fontes_do_manifesto(man)
    fonte_por_src = LIVRO._fonte_por_src(man, fontes)
    tids = IDS.ids_dos_takes(man["takes"], fonte_por_src)

    def fora(k, idx):
        ws = man["takes"][k]["palavras"]
        return [{"i": i, "word": ws[i]["word"], "start": ws[i]["start"]} for i in idx]

    def ref(k):
        t = man["takes"][k]
        return {"in": t["in"], "out": t["out"], "texto": t["texto"]}

    t4 = man["takes"][4]["palavras"]
    dec = {
        tids[0]: {"palavrasFora": fora(0, [0, 7, 10]) + [{"i": 99, "word": "xyz", "start": 3.0}],
                  "escolhido": True, "ordem": 2, "ref": ref(0)},
        tids[1]: {"palavrasFora": fora(1, [0, 1, 2]), "ref": ref(1)},
        tids[2]: {"escolhido": True, "ordem": 1, "favorito": True, "ref": ref(2)},
        tids[3]: {"palavrasFora": fora(3, [4, 8]), "escolhido": True, "ordem": 3, "favorito": True,
                  "ref": ref(3)},
        tids[4]: {"palavrasFora": fora(4, [0, 1, 2, 3, 4]), "ref": ref(4),
                  "pausasCortadas": [{"start": 6.2, "end": 6.4}]},
        # decisão cujo trecho sumiu (mesma fonte do A001) — vira pendência
        IDS.fonte_do_id(tids[0]) + ".deadbeef.0": {"escolhido": True, "ordem": 9},
    }
    return {"schema": 1, "projetoId": "bench-ficticio", "versao": 4, "atualizadoEm": "2026-09-25T10:00:00",
            "entradas": {"lote:" + LOTE: {
                "tipo": "lote", "rotulo": "Bench · fila", "manifesto": "G:/bench ficticio/_decupar/lotes/"
                + LOTE + "/DECUPADO_FALA_manifest.json",
                "pastaAnalise": "G:/bench ficticio/_decupar/lotes/" + LOTE + "/analise_fala",
                "impressao": LIVRO.impressao_do_manifesto(man), "acervo": "", "lote": LOTE,
                "publicadoEm": "2026-09-25T09:00:00", "estado": "ok", "erro": "", "fontes": fontes}},
            "decisoes": {"trechos": dec, "pessoas": {},
                         "orfas": [{"trechoId": "0000.1111.0", "fonteId": "0000", "textoAntigo": "texto velho",
                                    "decisao": {"escolhido": True}, "desde": "2026-09-25T09:30:00",
                                    "entradaId": "lote:" + LOTE}]}}, tids


def depois():
    d = 0.05  # o ASR novo desloca os tempos um pouco (dentro dos 0,15 s)
    takes = [take(s, i, o, tx, p, g, palavras(ini, tx, d)) for s, i, o, tx, p, g, ini in TAKES_ANTES]
    for t in takes:
        t["grupo"] = None
    w0 = takes[0]["palavras"]
    w0[0].update(vicio=True, vicio_tipo="marcador")
    w0[7].update(vicio=True, vicio_tipo="hesitacao")
    w0[8].update(vicio=True, vicio_tipo="repeticao")   # corte perigoso: «muito» é conteúdo
    w0[10].update(marcador=True, vicio_tipo="marcador")  # perfil natural: marca e mantém
    for w in takes[1]["palavras"][:3]:
        w.update(vicio=True, vicio_tipo="reinicio")
    takes[3]["palavras"][4].update(vicio=True, vicio_tipo="repeticao")
    hes = {"word": "éé", "start": 6.0, "end": 6.25, "score": 0.5, "vicio": True, "vicio_tipo": "hesitacao"}
    takes[4]["palavras"] = [hes] + takes[4]["palavras"]
    takes[4]["texto"] = "éé " + takes[4]["texto"]
    for w in takes[4]["palavras"][1:6]:
        w.update(vicio=True, vicio_tipo="reinicio")
    # retake: o motor novo junta os dois «a gente foi» e escolhe a versão completa
    takes[1].update(grupo=0, variante={"grupo": 0, "rank": 2, "escolhida": False}, motivo_pilha="variacao",
                    pilha="variacao")
    takes[2].update(grupo=0, variante={"grupo": 0, "rank": 1, "escolhida": True}, motivo_pilha="vencedora",
                    pilha="ouro")
    # grupo fora da zona que o dono revisou (não pode contar como erro)
    takes[5].update(grupo=7)
    takes[6].update(grupo=7)
    for t, s in zip(takes, (0.8, 0.3, 0.9, 0.7, 0.6, 0.1, 0.2)):
        t["score"] = s
    for t, f in zip(takes, ("SPEAKER_00", "SPEAKER_00", "SPEAKER_00", "SPEAKER_01", "SPEAKER_01",
                            "SPEAKER_00", "SPEAKER_00")):
        t["falante"] = f
    man = manifesto(takes)
    man["diarizacao"] = True
    man["custo"] = {"usd": 0.05, "eleven_usd": 0.04, "openrouter_usd": 0.01, "jev_usd": 0.0}
    return man


def corrente(inicio, fim):
    return {"fase": "concluida", "tempos": {"fala": {"inicio": inicio, "fim": fim}}}


def manifest_fala():
    return {"versao": 1, "preset": "bruto", "clipes": [
        {"id": 0, "nome": "A001.MP4", "original": A001, "in_origem": 0.0, "out_origem": 21.0},
        {"id": 1, "nome": "A002.MP4", "original": A002, "in_origem": 0.0, "out_origem": 21.0}]}


def gabarito_manual(man_antes):
    t0 = man_antes["takes"][0]["palavras"]
    t3 = man_antes["takes"][3]["palavras"]
    return {
        "schema": 1, "tipo": "gabarito_fala_manual", "captura": "captura_antes",
        "casos": [
            {"tipo": "sintoma", "descricao": "caso 1: «tirar vícios» não risca nada no antes"},
            {"tipo": "vicio_nao_pego", "arquivo": "A002.MP4", "inicio": 6.0, "fim": 6.3,
             "descricao": "hesitação que a transcrição antiga não escreveu",
             "palavras": [{"arquivo": "A002.MP4", "start": 6.0, "end": 6.25, "word": "éé"}]},
            {"tipo": "vicio_falso", "palavras": [{"arquivo": "A001.MP4", "start": t0[8]["start"],
                                                  "end": t0[8]["end"], "word": "muito"}]},
            {"tipo": "retake_nao_detectado", "descricao": "mesma ideia em dois arquivos",
             "membros": [{"arquivo": "A001.MP4", "in": 1.0, "out": 6.0}, {"arquivo": "A002.MP4", "in": 0.5, "out": 5.5}],
             "melhor": {"arquivo": "A002.MP4", "in": 0.5, "out": 5.5}},
            {"tipo": "descarte_errado", "arquivo": "A002.MP4", "inicio": 15.0, "fim": 17.0},
            {"tipo": "revisado_sem_cortes", "arquivo": "A002.MP4", "inicio": 18.0, "fim": 20.0},
        ],
        "revisados": [],
        "correcoes": [{"arquivo": "A002.MP4", "start": t3[8]["start"], "word": "também", "classe": "marcador"}],
        "notaQualitativa": {"antes": {"nota": 2, "acertos": ["achou o ouro"], "erros": ["não tirou vício"]},
                            "depois": {"nota": None, "acertos": [], "erros": []}},
    }


def gravar_captura(pasta, man, livro_, tempo):
    if os.path.isdir(pasta):
        shutil.rmtree(pasta)
    lote = os.path.join(pasta, LOTE)
    gravar(os.path.join(lote, "DECUPADO_FALA_manifest.json"), man)
    gravar(os.path.join(lote, "manifest_fala.json"), manifest_fala())
    gravar(os.path.join(lote, "corrente.json"), corrente(*tempo))
    extra = [("A002", {"word": "legal", "start": 16.5, "end": 16.8, "score": 0.9})] if livro_ is None else None
    for src, tr in transcricoes(man["takes"], extra).items():
        gravar(os.path.join(lote, "transcripts", src + ".transcript.json"), tr)
        gravar(os.path.join(lote, "transcripts", src + ".vad.json"), vad(src))
    if livro_ is not None:
        gravar(os.path.join(pasta, "falas", "livro.json"), livro_)


def main():
    man_a = antes()
    livro_, _tids = livro_com_decisoes(man_a)
    gravar_captura(os.path.join(AQUI, "captura_antes"), man_a, livro_,
                   ("2026-09-25T02:28:15+00:00", "2026-09-25T03:08:45+00:00"))
    gravar_captura(os.path.join(AQUI, "captura_depois"), depois(), None,
                   ("2026-09-26T12:00:00+00:00", "2026-09-26T12:05:00+00:00"))
    gravar(os.path.join(AQUI, "gabarito.json"), gabarito_manual(man_a))


if __name__ == "__main__":
    main()
