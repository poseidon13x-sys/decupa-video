# -*- coding: utf-8 -*-
"""F2.2/F2.3 — o pipeline da fala com o passo 2 novo (`asr.transcrever_lote`).

Flags aditivas (`--asr/--perfil/--jev/--modelo-ia/--keyterms/--falantes/
--cache-asr/--manter-na-eleven/--audio-de/--transcricoes-de/--sem-sprites`),
`falas/config.json` quando há `--livro` (flag › config › .env › padrão),
diarização da Eleven dispensando o HF_TOKEN, manifesto/RESUMO com o que o
motor fez. Sem rede (Eleven = fixture), sem GPU (WhisperX = dublê)."""
import json
import os
import sys

import pytest

from brain.narrativa import asr_eleven as ELEVEN
from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (WhisperXFalso, eleven_falso, ler_manifesto,
                                   linha_resumo, palavras, preparar_pipeline,
                                   projeto_fala, transcript_de, vad_de, wav)

VAD_LONGO = {"dur_s": 60.0, "fala": [[0.0, 59.0]], "vaos": [], "fillers": []}


@pytest.fixture
def whisperx_falso(monkeypatch):
    wx = WhisperXFalso()
    monkeypatch.setitem(sys.modules, "whisperx", wx)
    return wx


def test_asr_eleven_pela_flag(tmp_path, monkeypatch, capsys):
    custos = preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    chamadas = eleven_falso(monkeypatch)
    man, pasta, src = projeto_fala(tmp_path)
    P.rodar(man, pasta, "cronologica", "small", asr="eleven", keyterms=["Empresa Exemplo"],
            falantes=2)
    out = capsys.readouterr().out
    saida = ler_manifesto(pasta)
    assert len(chamadas) == 1
    assert chamadas[0]["params"]["keyterms"] == ["Empresa Exemplo"]
    assert chamadas[0]["params"]["num_speakers"] == "2"
    asr = saida["asr"]
    assert asr["modo"] == "eleven" and asr["pedido"] == "eleven"
    assert asr["eleven_modelo"] == "scribe_v2" and asr["whisper_modelo"] == "small"
    assert asr["por_audio"][src]["estado"] == "transcrito"
    assert asr["por_audio"][src]["fonte_asr"] == "eleven"
    assert saida["diarizacao_fonte"] == "eleven" and saida["diarizacao"] is True
    assert saida["custo"]["eleven_usd"] > 0 and saida["custo"]["estimado"] is True
    assert [c[0][0] for c in custos] == ["transcricao_fala"]
    assert "sem HF_TOKEN" not in out, "a Eleven já separou os falantes"
    fontes = [json.loads(l[6:]) for l in out.splitlines() if l.startswith("FONTE ")]
    assert fontes == [{"id": src, "nome": "ENTREVISTA.wav", "elo": "fala",
                       "estado": "transcrito", "fonte_asr": "eleven"}]
    resumo = linha_resumo(out)
    assert resumo["motor"]["asr"] == {"eleven": 1, "whisperx": 0, "cache": 0}
    assert resumo["motor"]["custo_estimado"] is True
    # palavras da Eleven chegam com o falante e o take com os eventos (risos…)
    take = saida["takes"][0]
    assert all(w.get("falante") for w in take["palavras"])
    assert take.get("eventos")
    tempos = json.load(open(os.path.join(pasta, "analise_fala", "tempos.json"),
                            encoding="utf-8"))
    assert {"audio", "transcricao", "vad", "diarizacao", "takes", "grupos",
            "previas", "entrega"} <= set(tempos["etapas"])


def test_config_do_livro_vale_quando_a_flag_nao_vem(tmp_path, monkeypatch, capsys,
                                                   whisperx_falso):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    eleven_falso(monkeypatch)
    projeto = tmp_path / "_decupar" / "p1"
    (projeto / "falas").mkdir(parents=True)
    (projeto / "falas" / "config.json").write_text(json.dumps(
        {"asr": "whisperx", "perfil": "verbatim", "nuvemConsentida": True}), encoding="utf-8")
    man, pasta, src = projeto_fala(tmp_path)
    P.rodar(man, pasta, "cronologica", "small", livro=str(projeto))
    saida = ler_manifesto(pasta)
    assert saida["asr"]["modo"] == "whisperx"
    assert saida["limpeza"]["perfil"] == "verbatim"
    assert saida["asr"]["consentimento_nuvem"] is True
    # cache da transcrição mora no livro (entre lotes do mesmo projeto)
    assert os.listdir(projeto / "falas" / "cache" / "asr")
    assert "sem HF_TOKEN" in capsys.readouterr().out


def test_flag_vence_a_config(tmp_path, monkeypatch, capsys):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    chamadas = eleven_falso(monkeypatch)
    projeto = tmp_path / "_decupar" / "p1"
    (projeto / "falas").mkdir(parents=True)
    (projeto / "falas" / "config.json").write_text(json.dumps(
        {"asr": "whisperx", "perfil": "verbatim"}), encoding="utf-8")
    man, pasta, _src = projeto_fala(tmp_path)
    P.rodar(man, pasta, "cronologica", "small", livro=str(projeto), asr="eleven",
            perfil="limpo")
    saida = ler_manifesto(pasta)
    assert len(chamadas) == 1 and saida["asr"]["modo"] == "eleven"
    assert saida["limpeza"]["perfil"] == "limpo"


def test_auto_com_consentimento_do_env_e_chave_vai_para_a_nuvem(tmp_path, monkeypatch):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    chamadas = eleven_falso(monkeypatch)
    monkeypatch.setenv("DECUPA_FALA_NUVEM", "1")
    man, pasta, _src = projeto_fala(tmp_path)
    P.rodar(man, pasta, "cronologica", "small")
    saida = ler_manifesto(pasta)
    assert len(chamadas) == 1 and saida["asr"]["modo"] == "eleven"
    assert saida["asr"]["consentimento_nuvem"] is True


def test_auto_sem_consentimento_fica_no_computador(tmp_path, monkeypatch, whisperx_falso):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    chamadas = eleven_falso(monkeypatch)
    man, pasta, _src = projeto_fala(tmp_path)
    P.rodar(man, pasta, "cronologica", "small")
    assert chamadas == []
    assert ler_manifesto(pasta)["asr"]["modo"] == "whisperx"


def test_audio_de_le_de_outra_pasta_e_nunca_escreve_nela(tmp_path, monkeypatch,
                                                        whisperx_falso):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    fora = tmp_path / "outro_lote_audio"
    wav(fora / "ENTREVISTA.wav", valor=9)
    antes = {p: os.path.getmtime(fora / p) for p in os.listdir(fora)}
    monkeypatch.setattr(P, "_wav", lambda *a, **k: pytest.fail("não extrai: o WAV já existe"))
    man, pasta, src = projeto_fala(tmp_path, com_wav=False)
    P.rodar(man, pasta, "cronologica", "small", audio_de=str(fora), asr="whisperx")
    assert {p: os.path.getmtime(fora / p) for p in os.listdir(fora)} == antes
    saida = ler_manifesto(pasta)
    assert saida["asr"]["por_audio"][src]["sha256_audio"] == \
        ELEVEN.sha256_arquivo(str(fora / "ENTREVISTA.wav"))


def test_transcricoes_de_reaproveita_sem_transcrever(tmp_path, monkeypatch):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    monkeypatch.setitem(sys.modules, "whisperx", WhisperXFalso(proibido=True))
    antes = tmp_path / "antes"
    antes.mkdir()
    ws = palavras("A gente chegou cedo e montou tudo.", 0.5)
    (antes / "ENTREVISTA.transcript.json").write_text(json.dumps(transcript_de(ws)),
                                                      encoding="utf-8")
    (antes / "ENTREVISTA.vad.json").write_text(json.dumps(vad_de(ws)), encoding="utf-8")
    man, pasta, src = projeto_fala(tmp_path)
    P.rodar(man, pasta, "cronologica", "small", transcricoes_de=str(antes))
    saida = ler_manifesto(pasta)
    assert saida["asr"]["por_audio"][src]["estado"] == "cache"
    assert saida["takes"][0]["texto"] == "A gente chegou cedo e montou tudo."
    assert sorted(os.listdir(antes)) == ["ENTREVISTA.transcript.json", "ENTREVISTA.vad.json"]


def test_nada_transcrito_vira_erro_leigo_no_main(tmp_path, monkeypatch, capsys):
    preparar_pipeline(monkeypatch, P, vad=VAD_LONGO)
    wx = WhisperXFalso()
    wx.falhas_audio["ENTREVISTA.wav"] = RuntimeError("wav ilegível")
    monkeypatch.setitem(sys.modules, "whisperx", wx)
    man, pasta, _src = projeto_fala(tmp_path)
    monkeypatch.setattr(sys, "argv", ["pipeline_narrativa.py", man, pasta, "--asr", "whisperx"])
    with pytest.raises(SystemExit) as fim:
        P.main()
    assert fim.value.code == 1
    out = capsys.readouterr().out
    assert "ERRO nenhum áudio foi transcrito" in out
    assert not os.path.exists(os.path.join(pasta, "DECUPADO_FALA_manifest.json"))


def test_main_repassa_as_flags_novas(tmp_path, monkeypatch):
    manifest = tmp_path / "m.json"
    manifest.write_text(json.dumps({"clipes": []}), encoding="utf-8")
    vistos = {}
    monkeypatch.setattr(P, "rodar", lambda *a, **kw: vistos.update(kw))
    monkeypatch.setattr(sys, "argv", [
        "pipeline_narrativa.py", str(manifest), str(tmp_path / "lote"),
        "--asr", "eleven", "--perfil", "limpo", "--jev", "off", "--modelo-ia", "x/y",
        "--keyterms", "Empresa Exemplo; Evento Exemplo;", "--falantes", "2", "--cache-asr", "C",
        "--manter-na-eleven", "--audio-de", "A", "--transcricoes-de", "T", "--sem-sprites"])
    P.main()
    assert vistos == {"acervo_manifest": None, "speech_layer_out": None, "livro": None,
                      "livro_rotulo": "", "livro_lote": "", "asr": "eleven",
                      "perfil": "limpo", "jev": "off", "modelo_ia": "x/y",
                      "keyterms": ["Empresa Exemplo", "Evento Exemplo"], "falantes": 2,
                      "cache_asr": "C", "manter_na_eleven": True, "audio_de": "A",
                      "transcricoes_de": "T", "sem_sprites": True}


def test_estimar_pelo_main_ganha_nuvem_usd(tmp_path, monkeypatch, capsys):
    manifest = tmp_path / "m.json"
    manifest.write_text(json.dumps({"clipes": [{"in_origem": 0, "out_origem": 1800}]}),
                        encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["pipeline_narrativa.py", str(manifest),
                                      str(tmp_path / "lote"), "--estimar"])
    P.main()
    linha = capsys.readouterr().out.strip().splitlines()[-1]
    assert linha.startswith("ESTIMATIVA ")
    est = json.loads(linha[len("ESTIMATIVA "):])
    assert est["nuvem_usd"] == 0.11 and est["minutos"] == 30.0
