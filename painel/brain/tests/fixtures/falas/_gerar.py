# -*- coding: utf-8 -*-
"""Gera as fixtures de fala desta pasta (determinístico, sem mídia).

`py -3.12 brain/tests/fixtures/falas/_gerar.py` reescreve:
  manifesto_lote.json      manifesto de fala no shape de pipeline_narrativa (2 fontes, 6 takes)
  C0001.vad.json           VAD lazy do take que nasce sem `pausas`
  retranscrito.json        o mesmo lote re-transcrito: tempos ±0,2 s, índices deslocados,
                           um take com texto mudado, um sumido e um novo
  acervo_com_fala.json     manifesto de movimento mínimo com `anotacoes.fala`
  vibe_projeto_legado.json memória com `decupagens.fala` + `acervos`

Caminhos `G:/…` são fictícios: os testes nunca abrem mídia.
"""
import copy
import json
import os

AQUI = os.path.dirname(os.path.abspath(__file__))
C0001 = "G:/evento exemplo/1/C0001.MP4"
ABERTURA = "G:/evento exemplo/narra/ABERTURA.wav"
DEPO = "G:/evento exemplo/2/DEPOIMENTO_02.MOV"


def palavras(inicio, frase, vicios=(), passo=0.42, dur=0.34):
    out, t = [], inicio
    for i, w in enumerate(frase.split(" ")):
        p = {"word": w, "start": round(t, 3), "end": round(t + dur, 3), "score": 0.9}
        if i in vicios:
            p["vicio"] = True
        out.append(p)
        t += passo
    return out


def take(src, ini, fim, texto, pilha, falante, palavras_=None, pausas=None, **extra):
    t = {"src": src, "in": ini, "out": fim, "pilha": pilha, "grupo": None,
         "texto": texto, "frac_diretor": 0.0, "falante": falante,
         "audio_id": src, "com_audio": True,
         # áudio do arquivo inteiro: a prévia fala a coordenada da fonte (deslocamento 0)
         "preview_in": ini, "preview_out": fim,
         "sprite": ""}
    if palavras_ is not None:
        t["palavras"] = palavras_
    if pausas is not None:
        t["pausas"] = pausas
    t.update(extra)
    return t


def manifesto_lote():
    t0_txt = "É a realização de um éé sonho né porque a gente sempre quis isso"
    t0_pal = palavras(12.0, t0_txt, vicios=(5,))
    # respiro entre «sonho» (i=6) e «né» (i=7)
    t0_pal[7]["start"], t0_pal[7]["end"] = 15.45, 15.79
    for k in range(8, len(t0_pal)):
        t0_pal[k]["start"] = round(t0_pal[k]["start"] + 0.6, 3)
        t0_pal[k]["end"] = round(t0_pal[k]["end"] + 0.6, 3)
    t0 = take("C0001", 12.0, 25.4, t0_txt, "ouro", "SPEAKER_00", t0_pal,
              [{"start": t0_pal[6]["end"], "end": 15.45,
                "dur": round(15.45 - t0_pal[6]["end"], 3), "classe": "respiro", "cortada": False}])
    t1 = take("C0001", 30.0, 36.5, "Obrigado a todos que vieram.", "variacao", "SPEAKER_00",
              palavras(30.0, "Obrigado a todos que vieram."), [])
    # sem `pausas`: pede o VAD lazy (C0001.vad.json)
    t2 = take("C0001", 40.0, 52.0, "A comida estava maravilhosa e o ambiente também",
              "ouro", "SPEAKER_00", palavras(40.0, "A comida estava maravilhosa e o ambiente também"))
    t3 = take("C0001", 60.0, 63.0, "obrigado", "duvida", "SPEAKER_01",
              palavras(60.0, "obrigado"), [])
    # sem `palavras` (só texto): runs = o bloco inteiro
    t4 = take("C0001", 70.0, 75.0, "obrigado", "ouro", "SPEAKER_01", [], [])
    t5 = take("ABERTURA", 0.0, 8.2, "Sejam todos bem-vindos à evento do bem", "ouro", "",
              palavras(0.0, "Sejam todos bem-vindos à evento do bem"), [])
    return {
        "sequencia": {"fps": 29.97, "w": 3840, "h": 2160},
        "originais": {"C0001": C0001, "ABERTURA": ABERTURA},
        "resolucoes": {C0001: [3840, 2160], ABERTURA: [1920, 1080]},
        "orientacoes": {C0001: "paisagem", ABERTURA: "paisagem"},
        "midias": {"C0001": "video", "ABERTURA": "audio"},
        "audios": {"C0001": "analise_fala/audio/C0001.wav",
                   "ABERTURA": "analise_fala/audio/ABERTURA.wav"},
        "takes": [t0, t1, t2, t3, t4, t5],
        "modelo_grupos": "local",
        "diarizacao": True,
    }


def vad_c0001():
    # coordenadas da prévia == coordenadas da fonte (áudio do arquivo inteiro);
    # só o take 2 (40–52 s, sem `pausas`) consome isto
    return {"schema": 1, "vaos": [
        {"start": 41.0, "end": 41.1, "classe": "micro"},          # micro: fica de fora
        {"start": 45.0, "end": 45.6, "classe": "respiro"},
        {"start": 48.0, "end": 49.5, "classe": "pausa_longa"},
        {"start": 55.0, "end": 56.0, "classe": "respiro"},        # fora da janela do take
    ]}


def retranscrito():
    m = copy.deepcopy(manifesto_lote())
    t0, t1, t2, t3, t4, t5 = m["takes"]
    # T0: mesmo texto, tempos +0,2 s
    for w in t0["palavras"]:
        w["start"] = round(w["start"] + 0.2, 3)
        w["end"] = round(w["end"] + 0.2, 3)
    for p in t0["pausas"]:
        p["start"] = round(p["start"] + 0.2, 3)
        p["end"] = round(p["end"] + 0.2, 3)
    t0["in"] = round(t0["in"] + 0.2, 3)
    t0["out"] = round(t0["out"] + 0.2, 3)
    t0["preview_in"] = round(t0["preview_in"] + 0.2, 3)
    t0["preview_out"] = round(t0["preview_out"] + 0.2, 3)
    # T1: mesmo texto normalizado, índices deslocados (token só de pontuação no início)
    t1["texto"] = "— Obrigado a todos que vieram."
    t1["palavras"] = [{"word": "—", "start": 29.9, "end": 29.95, "score": 0.5}] + t1["palavras"]
    t1["in"] = 29.9
    # T2: texto mudou um pouco (Jaccard alto, mesma janela de tempo)
    t2["texto"] = "A comida estava maravilhosa mesmo e o ambiente também"
    t2["palavras"] = palavras(40.0, t2["texto"])
    # T3 some; T4 e T5 ficam; T6 é novo
    t6 = take("C0001", 80.0, 84.0, "E até a próxima", "variacao", "SPEAKER_00",
              palavras(80.0, "E até a próxima"), [])
    m["takes"] = [t0, t1, t2, t4, t5, t6]
    return m


def acervo_com_fala():
    fala = {
        "sequencia": {"fps": 29.97, "w": 3840, "h": 2160},
        "originais": {"DEPOIMENTO_02": DEPO},
        "midias": {"DEPOIMENTO_02": "video"},
        "audios": {"DEPOIMENTO_02": "analise_fala/audio/DEPOIMENTO_02.wav"},
        "takes": [
            take("DEPOIMENTO_02", 3.0, 9.5, "Foi um dia inesquecível pra gente", "ouro",
                 "SPEAKER_00", palavras(3.0, "Foi um dia inesquecível pra gente"), []),
            take("DEPOIMENTO_02", 15.0, 19.0, "Voltamos no ano que vem", "variacao",
                 "SPEAKER_00", palavras(15.0, "Voltamos no ano que vem"), []),
        ],
    }
    return {
        "schema_version": 2,
        "acervo_nome": "noivos",
        "sequencia": {"fps": 29.97},
        "originais": {"IMAGEM": "G:/evento exemplo/2/IMAGEM.MOV", "DEPOIMENTO_02": DEPO},
        "takes": [
            {"src": "IMAGEM", "in": 0, "out": 3, "pilha": "ouro"},
            {"src": "DEPOIMENTO_02", "in": 3, "out": 9.5, "pilha": "ouro"},
        ],
        "lixo": [],
        "movimento": {"estado": "concluido", "vazio": False},
        "anotacoes": {"fala": fala},
    }


def vibe_projeto_legado():
    return {
        "versao": 1,
        "identidade": {"id": "teste-falas", "donoNome": "teste 2"},
        "decupagens": {"fala": "DECUPADO_FALA_manifest.json",
                       "movimento": "ACERVO_noivos_manifest.json"},
        "acervos": {"noivos": "ACERVO_noivos_manifest.json"},
    }


def gravar(nome, dado):
    with open(os.path.join(AQUI, nome), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(dado, fh, ensure_ascii=False, indent=1)
        fh.write("\n")


if __name__ == "__main__":
    gravar("manifesto_lote.json", manifesto_lote())
    gravar("C0001.vad.json", vad_c0001())
    gravar("retranscrito.json", retranscrito())
    gravar("acervo_com_fala.json", acervo_com_fala())
    gravar("vibe_projeto_legado.json", vibe_projeto_legado())
    print("fixtures de fala gravadas em", AQUI)
