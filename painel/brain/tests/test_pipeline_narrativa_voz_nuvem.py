# -*- coding: utf-8 -*-
"""Bancada DEPOIMENTOS 25/09: com a Eleven, palavra fora do VAD do Silero não some.

Com ASR de nuvem (transcript `fonte: "eleven"`), os intervalos de voz que
cortam os takes = VAD ∪ intervalos das palavras da Eleven com confiança >= 0,5
(agrupadas por vão <= 1,2 s). Com WhisperX (local) nada muda: só o VAD.
O VAD continua sendo quem classifica pausas/respiros."""
from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, palavras, preparar_pipeline, projeto_fala,
                                   transcript_de)


def _vad(*segs, dur=30.0, vaos=None):
    return {"dur_s": dur, "fala": [list(s) for s in segs], "vaos": vaos or [], "fillers": []}


def _eleven(*blocos):
    tr = transcript_de(*blocos)
    tr["fonte"] = "eleven"
    return tr


def _todas(takes):
    return [(w["start"], w["word"]) for t in takes for w in t["palavras"]]


def test_palavra_fora_do_vad_entra_num_trecho_com_a_eleven():
    dentro = palavras("A gente começou em dois mil e dez.", 0.0)
    fora = palavras("E foi muito bom mesmo.", 10.0)       # o Silero não ouviu
    vad = _vad([dentro[0]["start"], dentro[-1]["end"]])
    takes = P._takes_de_fala(_eleven(dentro, fora), vad)
    assert len(takes) == 2
    assert _todas(takes) == [(w["start"], w["word"]) for w in dentro + fora]
    assert takes[1]["texto"] == "E foi muito bom mesmo."


def test_com_whisperx_so_o_vad_como_sempre():
    dentro = palavras("A gente começou em dois mil e dez.", 0.0)
    fora = palavras("E foi muito bom mesmo.", 10.0)
    vad = _vad([dentro[0]["start"], dentro[-1]["end"]])
    takes = P._takes_de_fala(transcript_de(dentro, fora), vad)
    assert len(takes) == 1 and takes[0]["texto"] == "A gente começou em dois mil e dez."


def test_palavra_de_confianca_baixa_nao_abre_voz():
    dentro = palavras("A gente começou em dois mil e dez.", 0.0)
    ruido = palavras("hã", 10.0)
    ruido[0]["score"] = 0.3
    vad = _vad([dentro[0]["start"], dentro[-1]["end"]])
    takes = P._takes_de_fala(_eleven(dentro, ruido), vad)
    assert [t["texto"] for t in takes] == ["A gente começou em dois mil e dez."]


def test_palavra_colada_ao_vad_junta_no_mesmo_take():
    dentro = palavras("A gente começou em dois mil e dez", 0.0)
    colada = palavras("com três pessoas.", dentro[-1]["end"] + 0.9)   # vão 0,9 s <= 1,2 s
    vad = _vad([dentro[0]["start"], dentro[-1]["end"]])
    takes = P._takes_de_fala(_eleven(dentro, colada), vad)
    assert len(takes) == 1
    assert takes[0]["texto"].endswith("com três pessoas.")


def test_intervalos_das_palavras_agrupam_por_vao_do_take():
    ws = palavras("um dois", 0.0) + palavras("três", 1.8) + palavras("quatro", 5.0)   # vãos 1,15 e 2,95
    assert P._intervalos_das_palavras(ws) == [[0.0, 2.05], [5.0, 5.25]]


def test_pausa_fim_ate_a_proxima_palavra_ou_o_fim_do_audio():
    a = palavras("A gente começou em dois mil e dez.", 0.0)
    b = palavras("E foi muito bom", 10.0)
    vad = _vad([a[0]["start"], a[-1]["end"]], [b[0]["start"], b[-1]["end"]],
               dur=b[-1]["end"] + 0.2)
    t0, t1 = P._takes_de_fala(transcript_de(a, b), vad)
    assert t0["pausa_fim"] == round(b[0]["start"] - a[-1]["end"], 3)
    assert t1["pausa_fim"] == 0.2


def test_pipeline_com_eleven_nao_perde_palavra_confiavel(tmp_path, monkeypatch):
    dentro = palavras("A gente começou a empresa em dois mil e dez.", 0.0)
    fora = palavras("Hoje somos quarenta pessoas no time.", 12.0)
    vad = _vad([dentro[0]["start"], dentro[-1]["end"]], dur=20.0,
               vaos=[{"start": dentro[-1]["end"], "end": 12.0, "dur": 7.6, "classe": "longo"}])
    preparar_pipeline(monkeypatch, P, chave_openrouter=None)
    man, pasta, _src = projeto_fala(tmp_path, transcript=_eleven(dentro, fora), vad=vad)
    P.rodar(man, pasta, "cronologica", "small", sem_sprites=True)
    takes = ler_manifesto(pasta)["takes"]
    nos_takes = [w["word"] for t in takes for w in t["palavras"]]
    assert nos_takes == [w["word"] for w in dentro + fora], "nenhuma palavra ficou de fora"
    assert all(t["pilha"] != "lixo" for t in takes)
