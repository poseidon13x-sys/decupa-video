# -*- coding: utf-8 -*-
"""Fala 2.0 N0 — `brain/falas/unidades.py::segmentar` e `roteiro_fala.frases`.

Contrato: cada palavra pertence a exatamente uma unidade (i0 incl., i1 excl.,
contíguas, nenhuma perdida); fronteira = a mesma de `fala_costura._frases`;
`h` = `ids.hash_texto`; flags da unidade."""
import copy
import json
import random
from pathlib import Path

from brain.editar import fala_costura, roteiro_fala
from brain.falas import ids, unidades
from brain.tests.test_n1_limpeza_casos import palavras_de

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"
CAMPOS = {"id", "h", "i0", "i1", "in", "out", "texto", "fecha", "pausa_antes", "pausa_depois", "flags"}


def _takes_fixture():
    man = json.loads((FIX / "manifesto_lote.json").read_text(encoding="utf-8"))
    return [t for t in man["takes"] if t.get("palavras")]


def _aleatorias(semente, n=40):
    rnd = random.Random(semente)
    vocab = ["a", "gente", "foi", "lá", "muito", "bom.", "casa,", "é", "né?", "sonho", "Maria", "que", "de"]
    out, t = [], 0.0
    for _ in range(n):
        dur = rnd.choice([0.1, 0.25, 0.4])
        out.append({"word": rnd.choice(vocab), "start": round(t, 3), "end": round(t + dur, 3)})
        t += dur + rnd.choice([0.0, 0.05, 0.3, 0.45, 0.46, 0.9])
    return out


def _cobre(us, n):
    assert unidades.cobre_tudo(us, n)
    dono = []
    for u in us:
        dono.extend(range(u["i0"], u["i1"]))
    assert dono == list(range(n))


def test_nenhuma_palavra_perdida_em_fixture_e_aleatorias():
    casos = [t["palavras"] for t in _takes_fixture()] + [_aleatorias(s) for s in range(60)]
    for pal in casos:
        us = unidades.segmentar(pal)
        _cobre(us, len(pal))
        for u in us:
            assert set(u) == CAMPOS
            assert u["texto"] == " ".join(w["word"].strip() for w in pal[u["i0"]:u["i1"]])


def test_fronteira_igual_a_fala_costura():
    casos = [t["palavras"] for t in _takes_fixture()] + [_aleatorias(s) for s in range(60)]
    for pal in casos:
        antigas = fala_costura._frases({"palavras": pal})
        novas = roteiro_fala.frases(pal)
        assert novas == antigas
        us = unidades.segmentar(pal)
        assert [pal[u["i0"]:u["i1"]] for u in us] == antigas


def test_frases_publicas_e_constantes():
    assert roteiro_fala.RESPIRACAO_S == fala_costura.RESPIRACAO_S == 0.45
    assert roteiro_fala.FIM_FRASE.pattern == fala_costura._FIM_FRASE.pattern
    assert roteiro_fala.frases([]) == []
    pal = palavras_de("um dois |0.44 três |0.45 quatro. cinco")
    assert [[w["word"] for w in f] for f in roteiro_fala.frases(pal)] == \
        [["um", "dois", "três"], ["quatro."], ["cinco"]]
    # respiro configurável
    assert len(roteiro_fala.frases(pal, respiro_s=0.4)) == 4


def test_campos_tempos_hash_e_pausas():
    pal = palavras_de("Foi lindo. |0.6 A gente amou tudo")
    us = unidades.segmentar(pal)
    assert [u["texto"] for u in us] == ["Foi lindo.", "A gente amou tudo"]
    a, b = us
    assert (a["i0"], a["i1"], b["i0"], b["i1"]) == (0, 2, 2, 6)
    assert a["h"] == ids.hash_texto("Foi lindo.") and a["id"] == a["h"] + ".0"
    assert a["in"] == pal[0]["start"] and a["out"] == pal[1]["end"]
    assert a["fecha"] is True and b["fecha"] is False
    assert a["pausa_antes"] is None and b["pausa_depois"] is None
    assert a["pausa_depois"] == b["pausa_antes"] == 0.6
    # pausa do VAD maior que o vão das palavras prevalece
    vad = [{"start": pal[1]["end"] - 0.02, "end": pal[2]["start"] + 0.03, "dur": 0.65, "classe": "respiro"}]
    us2 = unidades.segmentar(pal, vad)
    assert us2[0]["pausa_depois"] == 0.65 and us2[1]["pausa_antes"] == 0.65


def test_ordinal_de_texto_repetido_e_nao_muta():
    pal = palavras_de("Obrigado. Obrigado. Valeu.")
    antes = copy.deepcopy(pal)
    us = unidades.segmentar(pal)
    assert [u["id"].rsplit(".", 1)[1] for u in us] == ["0", "1", "0"]
    assert us[0]["h"] == us[1]["h"]
    assert pal == antes


def test_vazio_e_palavra_sem_tempo():
    assert unidades.segmentar([]) == []
    assert unidades.segmentar(None) == []
    us = unidades.segmentar([{"word": "oi"}, {"word": "tudo"}])
    _cobre(us, 2)


def _flags(fala):
    return [u["flags"] for u in unidades.segmentar(palavras_de(fala))]


def test_flags():
    assert "inicia_conectivo" in _flags("E a gente foi pra praia.")[0]
    assert "inicia_conectivo" in _flags("Mas ninguém sabia.")[0]
    assert "requer_antecedente" in _flags("Isso foi o mais lindo.")[0]
    assert "requer_antecedente" in _flags("Naquela época a gente namorava.")[0]
    assert "depende_da_pergunta" in _flags("Sim, com certeza.")[0]
    assert "depende_da_pergunta" not in _flags("Simone chegou cedo.")[0]
    f = _flags("a gente foi pra |0.6 a festa foi linda.")
    assert "termina_em_funcional" in f[0] and "incompleta" in f[0]
    assert f[1] == []
    assert "incompleta" in _flags("Eu adoro o pro-")[0]
    # o take que acaba sem fechar a frase: pensamento cortado
    assert "incompleta" in _flags("e aí a gente decidiu")[0]
    assert "termina_em_funcional" not in _flags("Você veio de onde?")[0]
    assert "pista_retake" in _flags("Peraí, deixa eu falar de novo.")[0]
    assert "pista_retake" in _flags("Desculpa.")[0]
    assert "pista_retake" not in _flags("Eu peço desculpa pelo atraso.")[0]


def test_flag_outra_voz_pelo_falante_dominante():
    f = _flags("Como@B foi?@B |0.6 Foi@A na@A faculdade,@A a@A gente@A estudava@A junto.@A")
    assert f[0] == ["outra_voz"]
    assert "outra_voz" not in f[1]
    # sem falante nas palavras não há outra voz
    assert all("outra_voz" not in x for x in _flags("Como foi? |0.6 Foi na faculdade."))
