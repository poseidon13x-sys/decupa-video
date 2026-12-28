# -*- coding: utf-8 -*-
"""F2.1 — resposta da Scribe v2 → transcript.json do DECUPA.

Mesmo schema do WhisperX + campos aditivos; spacing fora; audio_event só em
``eventos``; score = exp(logprob) em [0,1]; falante no rótulo do pyannote;
tempos saneados; regra de segmentos; turnos da diarização."""
import copy
import json
import math
from pathlib import Path

import pytest

from brain.narrativa import asr_eleven as A

FIX = Path(__file__).resolve().parent / "fixtures" / "falas" / "eleven_scribe_v2_pt.json"


@pytest.fixture
def bruto():
    return json.loads(FIX.read_text(encoding="utf-8"))


def _w(texto, ini, fim, falante="speaker_0", lp=-0.01, tipo="word"):
    return {"text": texto, "type": tipo, "start": ini, "end": fim,
            "speaker_id": falante, "logprob": lp}


def _palavras(tr):
    return [w for s in tr["segmentos"] for w in s["words"]]


def test_schema_do_whisperx_mais_campos_aditivos(bruto):
    tr = A.para_transcript(bruto, arquivo="C0001.wav", sha256_audio="ab" * 32)
    for k in ("fonte", "modelo", "versao_conversor", "idioma", "idioma_prob", "dur_s",
              "sha256_audio", "transcription_id", "falantes", "eventos", "segmentos"):
        assert k in tr, k
    assert tr["fonte"] == "eleven" and tr["modelo"] == "scribe_v2"
    assert tr["versao_conversor"] == 1
    assert tr["idioma"] == "por" and tr["idioma_prob"] == pytest.approx(0.9871)
    assert tr["dur_s"] == pytest.approx(34.6)
    assert tr["transcription_id"] == "tx_fixture_0001"
    assert tr["arquivo"] == "C0001.wav" and tr["sha256_audio"] == "ab" * 32
    for s in tr["segmentos"]:
        assert {"start", "end", "text", "words", "falante"} <= set(s)
        for w in s["words"]:
            assert set(w) == {"word", "start", "end", "score", "falante"}
    json.dumps(tr)  # serializável


def test_spacing_fora_e_eventos_a_parte(bruto):
    tr = A.para_transcript(bruto)
    palavras = _palavras(tr)
    n_word = sum(1 for w in bruto["words"] if w["type"] == "word")
    assert len(palavras) == n_word
    assert all(w["word"].strip() == w["word"] and w["word"] for w in palavras)
    textos = " ".join(s["text"] for s in tr["segmentos"])
    assert "(risos)" not in textos and "(aplausos)" not in textos
    assert not any("(" in w["word"] for w in palavras)
    assert [e["tipo"] for e in tr["eventos"]] == ["risos", "aplausos"]
    ev = tr["eventos"][0]
    assert ev["texto"] == "(risos)" and ev["falante"] == "SPEAKER_01"
    assert ev["end"] >= ev["start"]


def test_score_e_exp_logprob_recortado(bruto):
    tr = A.para_transcript(bruto)
    por_texto = {}
    for w in _palavras(tr):
        por_texto.setdefault(w["word"], w)
    assert por_texto["Então,"]["score"] == 1.0          # logprob > 0 recortado
    assert por_texto["é..."]["score"] == pytest.approx(math.exp(-1.35), abs=1e-3)
    assert all(0.0 <= w["score"] <= 1.0 for w in _palavras(tr))
    sem = A.para_transcript({"words": [{"text": "oi", "type": "word", "start": 0, "end": 1}]})
    assert _palavras(sem)[0]["score"] == 0.0


def test_falantes_no_rotulo_do_pyannote(bruto):
    tr = A.para_transcript(bruto)
    assert {w["falante"] for w in _palavras(tr)} == {"SPEAKER_00", "SPEAKER_01"}
    assert [f["id"] for f in tr["falantes"]] == ["SPEAKER_00", "SPEAKER_01"]
    assert sum(f["palavras"] for f in tr["falantes"]) == len(_palavras(tr))
    assert tr["falantes"][1]["fala_s"] > tr["falantes"][0]["fala_s"]
    for s in tr["segmentos"]:
        assert {w["falante"] for w in s["words"]} == {s["falante"]}


def test_segmentos_da_fixture(bruto):
    tr = A.para_transcript(bruto)
    segs = [(s["falante"], len(s["words"]), s["text"][:12]) for s in tr["segmentos"]]
    assert segs == [
        ("SPEAKER_00", 12, "E aí, como é"),      # troca de falante fecha
        ("SPEAKER_01", 30, "Então, é... "),      # frase de 30 palavras com ponto fecha
        ("SPEAKER_01", 6, "Mas deu tudo"),       # vão ≥ 1,0 s fecha
        ("SPEAKER_01", 10, "E o que fico"),
        ("SPEAKER_00", 10, "Hum, e o que"),
        ("SPEAKER_01", 14, "Que vale a p"),
    ]
    for s in tr["segmentos"]:
        assert s["start"] == s["words"][0]["start"] and s["end"] == s["words"][-1]["end"]
        assert s["text"] == " ".join(w["word"] for w in s["words"])


def test_ponto_com_menos_de_20_palavras_nao_fecha():
    b = {"words": [_w("Oi.", 0.0, 0.3), _w("Tudo", 0.4, 0.6), _w("bem?", 0.7, 0.9)]}
    assert len(A.para_transcript(b)["segmentos"]) == 1
    ws = [_w("p%d" % i, i * 0.3, i * 0.3 + 0.2) for i in range(19)] + [_w("fim.", 5.7, 5.9)]
    ws.append(_w("depois", 6.0, 6.2))
    segs = A.para_transcript({"words": ws})["segmentos"]
    assert [len(s["words"]) for s in segs] == [20, 1]


def test_vao_exatamente_de_um_segundo_abre_segmento():
    b = {"words": [_w("a", 0.0, 0.5), _w("b", 1.5, 1.7), _w("c", 2.0, 2.2)]}
    assert [len(s["words"]) for s in A.para_transcript(b)["segmentos"]] == [1, 2]


def test_tempos_saneados():
    b = {"words": [
        _w("um", -0.2, 0.3),
        _w("dois", 0.2, 0.25),       # começa antes do fim do anterior
        _w("tres", 0.1, 0.05),       # volta no tempo e termina antes de começar
        {"text": "quatro", "type": "word", "speaker_id": "speaker_0"},   # sem tempos
        _w("cinco", 1.0, 1.0),       # duração zero
        _w("  ", 1.1, 1.2),          # texto vazio some
    ]}
    ws = _palavras(A.para_transcript(b))
    assert [w["word"] for w in ws] == ["um", "dois", "tres", "quatro", "cinco"]
    assert ws[0]["start"] == 0.0
    for a, c in zip(ws, ws[1:]):
        assert c["start"] >= a["end"] and c["start"] >= a["start"]
    for w in ws:
        assert w["end"] >= round(w["start"] + 0.02, 3) - 1e-9


def test_fixture_sai_monotonica(bruto):
    ws = _palavras(A.para_transcript(bruto))
    for a, c in zip(ws, ws[1:]):
        assert c["start"] >= a["end"]
    assert all(w["end"] - w["start"] >= 0.02 - 1e-9 for w in ws)


def test_nao_altera_a_resposta_bruta(bruto):
    antes = copy.deepcopy(bruto)
    A.para_transcript(bruto)
    A.turnos(bruto)
    assert bruto == antes


def test_meta_de_envio_entra_no_transcript(bruto):
    bruto["_decupa"] = {"arquivo": "x.wav", "sha256_audio": "cd" * 32, "latencia_ms": 1234}
    tr = A.para_transcript(bruto)
    assert tr["arquivo"] == "x.wav" and tr["sha256_audio"] == "cd" * 32
    assert tr["latencia_ms"] == 1234


def test_sem_diarizacao_falante_nulo_e_sem_turnos():
    b = {"words": [{"text": "oi", "type": "word", "start": 0, "end": 0.3, "logprob": 0}]}
    tr = A.para_transcript(b)
    assert tr["falantes"] == [] and tr["segmentos"][0]["falante"] is None
    assert A.turnos(b) == {"fonte": "eleven", "turnos": []}
    assert tr["dur_s"] == pytest.approx(0.3)


def test_resposta_vazia():
    tr = A.para_transcript({"language_code": "por", "words": []})
    assert tr["segmentos"] == [] and tr["eventos"] == [] and tr["dur_s"] == 0.0


def test_multicanal_junta_os_canais():
    b = {"transcripts": [
        {"language_code": "por", "words": [_w("canal", 1.0, 1.3, "speaker_1")]},
        {"language_code": "por", "words": [_w("zero", 0.0, 0.4, "speaker_0")]},
    ], "audio_duration_secs": 2.0}
    tr = A.para_transcript(b)
    assert [w["word"] for w in _palavras(tr)] == ["zero", "canal"]
    assert tr["idioma"] == "por"


def test_turnos_da_fixture(bruto):
    t = A.turnos(bruto)
    assert t["fonte"] == "eleven"
    assert [x["falante"] for x in t["turnos"]] == [
        "SPEAKER_00", "SPEAKER_01", "SPEAKER_01", "SPEAKER_00", "SPEAKER_01"]
    # o riso e a frase seguinte (vão < 1 s) ficam no mesmo turno; o vão de 1,4 s separa
    assert t["turnos"][1]["start"] == pytest.approx(4.822)
    assert t["turnos"][1]["end"] == pytest.approx(19.131)
    for x in t["turnos"]:
        assert set(x) == {"start", "end", "falante"} and x["end"] > x["start"]


def test_turnos_juntam_vao_de_ate_um_segundo():
    b = {"words": [_w("a", 0.0, 0.5), _w("b", 1.5, 1.7), _w("c", 2.8, 3.0),
                   _w("d", 3.1, 3.3, "speaker_2")]}
    t = A.turnos(b)["turnos"]
    assert [(x["start"], x["end"], x["falante"]) for x in t] == [
        (0.0, 1.7, "SPEAKER_00"), (2.8, 3.0, "SPEAKER_00"), (3.1, 3.3, "SPEAKER_02")]
