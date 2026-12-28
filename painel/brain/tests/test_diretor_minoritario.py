# -*- coding: utf-8 -*-
"""F2.3 — `_quem_e_diretor`: o falante minoritário só é o diretor atrás da
câmera (falas dele → lixo) se falar < 25 % do tempo, em turnos curtos
(mediana ≤ 6 s) e fazendo perguntas (≥ 40 % dos turnos). Um casal 55/45 ou um
2º entrevistado que narra NÃO é diretor: as palavras dele viram `outra_voz`
(marcador, o perfil natural não corta). `ha_entrevistador` da config força."""
import json

from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, palavras, preparar_pipeline,
                                   projeto_fala, transcript_de)


def _turnos(falante, inicio, duracoes, vao=0.5):
    out, t = [], inicio
    for d in duracoes:
        out.append({"start": round(t, 3), "end": round(t + d, 3), "falante": falante})
        t += d + vao
    return out, t


def _palavras_do_turno(turno, frase):
    return palavras(frase, turno["start"] + 0.05, passo=0.3, dur=0.2)


def test_casal_55_45_ninguem_e_diretor():
    a, t = _turnos("SPEAKER_00", 0.0, [11.0] * 5)
    b, _ = _turnos("SPEAKER_01", t, [9.0] * 5)
    ws = [w for x in a + b for w in _palavras_do_turno(x, "a gente se conheceu na faculdade")]
    assert P._quem_e_diretor(a + b, ws) is None
    assert P._quem_e_diretor(a + b, ws, ha_entrevistador=True) == "SPEAKER_01"


def test_entrevistador_com_10_por_cento_de_perguntas_e_diretor():
    turnos, palavras_todas, t = [], [], 0.0
    for i in range(4):
        e, t = _turnos("SPEAKER_01", t, [2.5])
        r, t = _turnos("SPEAKER_00", t, [22.0])
        turnos += e + r
        palavras_todas += _palavras_do_turno(e[0], "e como foi o primeiro dia?")
        palavras_todas += _palavras_do_turno(r[0], "foi muito corrido mas deu certo")
    info = P._analise_falantes(turnos, palavras_todas)
    assert info["minoritario"] == "SPEAKER_01" and info["frac_tempo"] < 0.25
    assert info["frac_perguntas"] == 1.0
    assert P._quem_e_diretor(turnos, palavras_todas) == "SPEAKER_01"
    assert P._quem_e_diretor(turnos, palavras_todas, ha_entrevistador=False) is None


def test_pergunta_sem_interrogacao_tambem_conta():
    e, t = _turnos("SPEAKER_01", 0.0, [2.0, 2.0])
    r, _ = _turnos("SPEAKER_00", t, [30.0])
    ws = (_palavras_do_turno(e[0], "conta pra gente do começo")
          + _palavras_do_turno(e[1], "o que você sentiu")
          + _palavras_do_turno(r[0], "eu senti muita coisa"))
    assert P._quem_e_diretor(e + r, ws) == "SPEAKER_01"


def test_segundo_entrevistado_narrando_20_por_cento_nao_e_diretor():
    n, t = _turnos("SPEAKER_01", 0.0, [10.0, 10.0])
    r, _ = _turnos("SPEAKER_00", t, [40.0, 40.0])
    ws = [w for x in n + r for w in _palavras_do_turno(x, "a gente montou o palco inteiro")]
    info = P._analise_falantes(n + r, ws)
    assert 0.15 < info["frac_tempo"] < 0.25 and info["mediana_turno_s"] > 6
    assert P._quem_e_diretor(n + r, ws) is None


def test_um_falante_so_nao_tem_diretor():
    a, _ = _turnos("SPEAKER_00", 0.0, [5.0, 5.0])
    assert P._quem_e_diretor(a, []) is None
    assert P._quem_e_diretor([], []) is None


# ------------------------------------------------------------- no pipeline
def _rodar(tmp_path, monkeypatch, blocos, turnos, **kw):
    preparar_pipeline(monkeypatch, P)
    tr = transcript_de(*blocos)
    vad = {"dur_s": 200.0, "fala": [[b[0]["start"], b[-1]["end"]] for b in blocos],
           "vaos": [], "fillers": []}
    man, pasta, src = projeto_fala(tmp_path, transcript=tr, vad=vad,
                                   diarizacao={"turnos": turnos})
    P.rodar(man, pasta, "cronologica", "small", **kw)
    return ler_manifesto(pasta), src


def test_pipeline_perguntas_do_diretor_vao_para_o_lixo(tmp_path, monkeypatch):
    blocos, turnos, t = [], [], 0.0
    for i in range(3):
        e, t = _turnos("SPEAKER_01", t, [2.5], vao=3.0)
        r, t = _turnos("SPEAKER_00", t, [20.0], vao=3.0)
        turnos += e + r
        blocos.append(_palavras_do_turno(e[0], "e como foi aquele dia?"))
        blocos.append(_palavras_do_turno(r[0], "foi lindo demais a gente chorou muito"))
    saida, src = _rodar(tmp_path, monkeypatch, blocos, turnos)
    assert saida["asr"]["por_audio"][src]["diretor"] == "SPEAKER_01"
    perguntas = [t for t in saida["takes"] if t["texto"].endswith("?")]
    assert perguntas and all(t["pilha"] == "lixo" and t["frac_diretor"] == 1.0
                             for t in perguntas)
    respostas = [t for t in saida["takes"] if not t["texto"].endswith("?")]
    assert all(t["pilha"] != "lixo" for t in respostas)


def test_pipeline_narrador_minoritario_vira_outra_voz_marcador(tmp_path, monkeypatch):
    # R fala 80 %; N (20 %, turnos longos, sem perguntas) entra NO MEIO de um take de R
    r1 = {"start": 0.0, "end": 30.0, "falante": "SPEAKER_00"}
    n1 = {"start": 30.2, "end": 40.0, "falante": "SPEAKER_01"}
    r2 = {"start": 60.0, "end": 100.0, "falante": "SPEAKER_00"}
    n2 = {"start": 110.0, "end": 120.0, "falante": "SPEAKER_01"}
    ws_r1 = palavras("eu cheguei cedo e montei o som com a equipe toda", 20.0, passo=0.9)
    ws_n1 = palavras("e depois ajeitamos toda luz do palco", 30.3, passo=0.5)
    ws_r2 = palavras("no fim deu tudo certo", 60.5, passo=0.5)
    ws_n2 = palavras("a festa foi linda", 110.5, passo=0.5)
    saida, src = _rodar(tmp_path, monkeypatch, [ws_r1 + ws_n1, ws_r2, ws_n2],
                        [r1, n1, r2, n2])
    assert saida["asr"]["por_audio"][src]["diretor"] is None
    misto = saida["takes"][0]
    assert misto["pilha"] != "lixo" and misto["frac_diretor"] == 0.0
    do_n = [w for w in misto["palavras"] if w.get("falante") == "SPEAKER_01"]
    assert do_n and all(w.get("vicio_tipo") == "outra_voz" and w.get("marcador")
                        and not w.get("vicio") for w in do_n)
    assert misto["texto"] == " ".join(w["word"] for w in ws_r1 + ws_n1)


def test_pipeline_ha_entrevistador_da_config_forca(tmp_path, monkeypatch):
    projeto = tmp_path / "_decupar" / "p1"
    (projeto / "falas").mkdir(parents=True)
    (projeto / "falas" / "config.json").write_text(
        json.dumps({"ha_entrevistador": True, "asr": "whisperx"}), encoding="utf-8")
    n, t = _turnos("SPEAKER_01", 0.0, [10.0], vao=3.0)
    r, _ = _turnos("SPEAKER_00", t, [40.0])
    blocos = [_palavras_do_turno(n[0], "a gente montou tudo"),
              _palavras_do_turno(r[0], "e no fim deu certo")]
    saida, src = _rodar(tmp_path, monkeypatch, blocos, n + r, livro=str(projeto))
    assert saida["asr"]["por_audio"][src]["diretor"] == "SPEAKER_01"
    assert saida["takes"][0]["pilha"] == "lixo"
