# -*- coding: utf-8 -*-
"""Trilha virtual: a obra é a TIMELINE, não o arquivo (pedido do editor 02/08/2026).

Sinal SINTÉTICO (numpy) — sem ffmpeg, sem Premiere. Duas "músicas" fabricadas,
cortadas e reordenadas na timeline, exatamente como a edição real da evento.
O que se protege aqui:

  • pedaços do mesmo arquivo = UMA música (decisão do editor), na ordem em que soam;
  • a virada aparece na posição da OBRA, não na do arquivo;
  • áudio de câmera / faixa muda / clipe desabilitado ficam de fora, com aviso;
  • cache: o mesmo arquivo não é analisado duas vezes;
  • sugestão de marcador não repete o que o editor já marcou.

Rodar: py -3.12 -m pytest brain/editar/test_trilha_timeline.py -q
"""
import importlib.util
import os

import numpy as np
import pytest

_AQUI = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location(
    "trilha_timeline", os.path.join(_AQUI, "trilha_timeline.py"))
TT = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(TT)

SR = 22050


def _musica(dur_s, partes):
    """Sinal mono: `partes` = [(t0, t1, amplitude)] com ruído+pulsos por batida."""
    rng = np.random.default_rng(7)
    n = int(dur_s * SR)
    y = np.zeros(n, dtype=np.float32)
    for t0, t1, amp in partes:
        a, b = int(t0 * SR), min(n, int(t1 * SR))
        if b <= a:
            continue
        y[a:b] = (rng.standard_normal(b - a) * amp).astype(np.float32)
        # pulsos de 2 em 2 Hz: dão material de ataque (onset) pro detector
        for p in range(a, b, SR // 2):
            y[p:min(b, p + 400)] += amp * 2.0
    return y


# arquivo A: calmo até 20s, forte depois (a virada mora aos 20s DO ARQUIVO)
A = _musica(40.0, [(0.0, 20.0, 0.05), (20.0, 40.0, 0.5)])
# arquivo B: energia média constante
B = _musica(20.0, [(0.0, 20.0, 0.25)])
FONTES = {"g:/ev/audio/a.wav": A, "g:/ev/audio/b.wav": B}


def _carregar(path):
    return FONTES[str(path).replace("\\", "/").lower()]


def _host():
    """A trilha montada na mão: A(15–25) → B(0–10) → A(25–35), com um vão de 2s."""
    return {
        "sequenceId": "seq-A", "sequenceName": "VIBE ▸ EDIÇÃO A", "fps": 29.97,
        "fim_s": 32.0,
        "clipes": [
            {"track": 0, "path": "G:/ev/audio/a.wav", "nome": "a.wav",
             "startSeq": 0.0, "endSeq": 10.0, "sourceIn": 15.0, "sourceOut": 25.0},
            {"track": 0, "path": "G:/ev/audio/b.wav", "nome": "b.wav",
             "startSeq": 10.0, "endSeq": 20.0, "sourceIn": 0.0, "sourceOut": 10.0},
            {"track": 0, "path": "G:/ev/audio/a.wav", "nome": "a.wav",
             "startSeq": 22.0, "endSeq": 32.0, "sourceIn": 25.0, "sourceOut": 35.0},
            # ruído que NÃO é trilha:
            {"track": 1, "path": "G:/ev/1/P1050001.MOV", "nome": "câmera",
             "startSeq": 0.0, "endSeq": 30.0, "sourceIn": 0.0, "sourceOut": 30.0},
            {"track": 2, "path": "G:/ev/audio/b.wav", "nome": "b.wav (mudo)",
             "startSeq": 0.0, "endSeq": 5.0, "sourceIn": 0.0, "sourceOut": 5.0,
             "trilhaMuda": True},
            {"track": 3, "path": "G:/ev/audio/a.wav", "nome": "a.wav (off)",
             "startSeq": 0.0, "endSeq": 5.0, "sourceIn": 0.0, "sourceOut": 5.0,
             "desabilitado": True},
        ]}


def test_pedacos_do_mesmo_arquivo_sao_uma_musica_so_na_ordem_em_que_soam():
    musicas, avisos = TT.musicas_da_timeline(_host())
    assert [m["nome"] for m in musicas] == ["a.wav", "b.wav"]
    assert len(musicas[0]["trechos"]) == 2, "o mesmo arquivo virou duas músicas"
    assert [t["inicio"] for t in musicas[0]["trechos"]] == [0.0, 22.0]
    assert musicas[0]["trechos"][0]["fonte_in"] == 15.0
    # o que não é trilha some — mas o editor fica sabendo
    assert any("câmeras" in a for a in avisos)
    assert any("muda" in a for a in avisos)
    assert any("desabilitado" in a for a in avisos)


def test_clipe_de_audio_sem_arquivo_nao_some_calado():
    """Medido ao vivo (02/08): uma das duas músicas da edição chegou sem
    `projectItem` e ficou de fora sem ninguém saber. Sumir é aceitável; sumir
    calado, não."""
    host = _host()
    host["clipes"].append({"track": 4, "path": "", "nome": "dopamina.mp3",
                           "startSeq": 22.0, "endSeq": 60.0,
                           "sourceIn": 0.0, "sourceOut": 38.0})
    musicas, avisos = TT.musicas_da_timeline(host)
    assert all(m["nome"] != "dopamina.mp3" for m in musicas)
    assert any("dopamina.mp3" in a and "não consegui identificar" in a for a in avisos), avisos
    # e quem foi resgatado pelo NOME do arquivo também é declarado
    host2 = _host()
    host2["clipes"][0]["achadoPorNome"] = True
    assert any("pelo NOME" in a for a in TT.musicas_da_timeline(host2)[1])


def test_sugestoes_sao_poucas_e_espacadas():
    """A 1ª medição ao vivo devolveu uma sugestão a cada meio segundo — inútil
    pra quem vai olhar a régua e decidir."""
    trilha = {"drops": [10.0, 30.0],
              "musicas": [{"trechos": [{"inicio": 0.0}, {"inicio": 20.0}]}],
              "fills": [{"t": 1.0 + 0.5 * k, "intensidade": 2.5} for k in range(60)]}
    sugestoes = TT.sugerir_cortes(trilha, cortes=[])
    assert len(sugestoes) <= 12, len(sugestoes)
    ts = [s["t"] for s in sugestoes]
    assert all(b - a >= 1.5 for a, b in zip(ts, ts[1:])), ts
    # virada e entrada de música ganham do acento quando brigam pelo mesmo lugar
    assert any(abs(s["t"] - 10.0) < 1e-6 and s["motivo"] == "virada" for s in sugestoes)
    assert any(abs(s["t"] - 20.0) < 1e-6 and "música" in s["motivo"] for s in sugestoes)


def test_assinatura_muda_quando_o_editor_recorta():
    musicas, _ = TT.musicas_da_timeline(_host())
    antes = TT.assinatura(musicas)
    host = _host()
    host["clipes"][0]["sourceOut"] = 24.0        # ele aparou 1s do primeiro pedaço
    depois = TT.assinatura(TT.musicas_da_timeline(host)[0])
    assert antes != depois
    assert TT.assinatura(TT.musicas_da_timeline(_host())[0]) == antes


def test_cache_analisa_cada_arquivo_uma_vez_so(tmp_path):
    chamadas = []

    def carregar(path):
        chamadas.append(path)
        return _carregar(path)

    a1 = TT.analisar_arquivo("G:/ev/audio/a.wav", tmp_path, carregar=carregar)
    assert a1["do_cache"] is False
    a2 = TT.analisar_arquivo("G:/ev/audio/a.wav", tmp_path, carregar=carregar)
    assert a2["do_cache"] is True, "re-analisou o mesmo arquivo"
    assert len(chamadas) == 1
    assert np.allclose(a1["rms"], a2["rms"], atol=1e-5)
    assert abs(a1["dur_s"] - 40.0) < 0.2


def test_a_virada_aparece_na_posicao_da_obra_e_nao_na_do_arquivo(tmp_path):
    trilha, _ = TT.ler_trilha(_host(), tmp_path, carregar=_carregar)
    # a virada mora aos 20s DO ARQUIVO; o pedaço entra na obra a partir de 15s de
    # fonte, então na obra ela cai em ~5s
    assert trilha["drops"], "não achou virada nenhuma"
    assert any(abs(d - 5.0) <= 1.5 for d in trilha["drops"]), trilha["drops"]
    assert trilha["secoes"]["pre_drop"][1] == trilha["drop_s"]
    assert abs(trilha["drop_s"] - 5.0) <= 1.5
    # e a energia sobe de fato depois dela
    passo, v = trilha["energia"]["passo_s"], trilha["energia"]["v"]
    def media(t0, t1):
        return float(np.mean(v[int(t0 / passo):int(t1 / passo)]))
    assert media(6.0, 9.5) > 2 * media(0.5, 4.0)
    assert trilha["coords"] == "timeline"
    assert trilha["dur_s"] == 32.0
    assert (tmp_path / "trilha_obra.json").exists()


def test_o_vao_entre_os_pedacos_vira_silencio(tmp_path):
    trilha, _ = TT.ler_trilha(_host(), tmp_path, carregar=_carregar)
    vaos = [s for s in trilha["silencios"] if s[1] - s[0] >= 1.0]
    assert any(s[0] <= 20.5 and s[1] >= 21.5 for s in vaos), trilha["silencios"]


def test_sugestao_nao_repete_o_que_o_editor_ja_marcou(tmp_path):
    trilha, _ = TT.ler_trilha(_host(), tmp_path, carregar=_carregar)
    virada = trilha["drops"][0]
    livres = TT.sugerir_cortes(trilha, cortes=[])
    assert any(abs(s["t"] - virada) < 1e-6 for s in livres)
    # com um marcador dele em cima da virada, ela sai da lista
    com_marker = TT.sugerir_cortes(trilha, cortes=[virada + 0.1])
    assert not any(abs(s["t"] - virada) < 1e-6 for s in com_marker)
    # e as sugestões nunca vêm coladas umas nas outras
    ts = [s["t"] for s in livres]
    assert all(b - a >= 0.4 for a, b in zip(ts, ts[1:])), ts
    assert {s["motivo"] for s in livres} <= {"virada", "acento",
                                             "entrada da música", "emenda da música"}


def test_timeline_sem_musica_nao_quebra(tmp_path):
    host = {"sequenceId": "s", "fim_s": 12.0, "clipes": [
        {"track": 0, "path": "G:/ev/1/P1050001.MOV", "startSeq": 0, "endSeq": 12,
         "sourceIn": 0, "sourceOut": 12}]}
    trilha, sugestoes = TT.ler_trilha(host, tmp_path, carregar=_carregar)
    assert trilha["musicas"] == [] and sugestoes == []
    assert trilha["dur_s"] == 12.0
    assert any("câmeras" in a for a in trilha["avisos"])


def test_arquivo_offline_nao_derruba_a_leitura(tmp_path):
    host = _host()
    host["clipes"][1]["path"] = "G:/ev/audio/sumiu.wav"
    trilha, _ = TT.ler_trilha(host, tmp_path, carregar=_carregar)
    assert any("sumiu.wav" in a for a in trilha["avisos"])
    assert trilha["drops"], "a música que sobrou tinha que ser lida assim mesmo"


@pytest.mark.parametrize("sobrepoe", [False, True])
def test_sobreposicao_resolve_por_maximo_e_nao_soma(tmp_path, sobrepoe):
    """Crossfade (dois pedaços no mesmo instante) não pode inventar um pico."""
    host = {"sequenceId": "s", "fim_s": 10.0, "clipes": [
        {"track": 0, "path": "G:/ev/audio/b.wav", "startSeq": 0.0, "endSeq": 10.0,
         "sourceIn": 0.0, "sourceOut": 10.0}]}
    if sobrepoe:
        host["clipes"].append(
            {"track": 1, "path": "G:/ev/audio/b.wav", "startSeq": 0.0, "endSeq": 10.0,
             "sourceIn": 0.0, "sourceOut": 10.0})
    musicas, _ = TT.musicas_da_timeline(host)
    an = {"g:/ev/audio/b.wav": TT.analisar_arquivo("G:/ev/audio/b.wav", tmp_path,
                                                   carregar=_carregar)}
    rms, _onset = TT.compor(musicas, an, 10.0)
    assert float(np.mean(rms)) == pytest.approx(
        float(np.mean(TT.compor(TT.musicas_da_timeline(
            {"clipes": host["clipes"][:1]})[0], an, 10.0)[0])), rel=1e-6)
