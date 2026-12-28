# -*- coding: utf-8 -*-
"""Fala 2.0 é ADITIVA no `DECUPADO_FALA_manifest.json` e no RESUMO.

As chaves e os tipos antigos continuam iguais (o painel, o livro e o Resumo do
evento leem esse formato), `texto == join(palavras)`, os ids de trecho
(`falas.ids.ids_dos_takes`) não mudam e o RESUMO mantém as 4 faixas com
`{takes, min}`. O que é novo entra do lado: `unidades`, marcas de vício por
palavra, `limpeza`, `asr`, `diarizacao_fonte`, `custo`, `motor`."""
import os

from brain.falas import ids as IDS
from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, linha_resumo, palavras,
                                   preparar_pipeline, projeto_fala, transcript_de, vad_de)

B1 = palavras("Eu gosto muito disso aqui.", 0.0)
B2 = palavras("Então, éé a gente foi lá, né, e deu certo.", 4.0)
B3 = palavras("Tudo bem.", 10.0)

CHAVES_TAKE = {"src": str, "in": float, "out": float, "pilha": str, "texto": str,
               "frac_diretor": float, "falante": str, "audio_id": str, "com_audio": bool,
               "preview_in": float, "preview_out": float, "pausas": list, "palavras": list}
CHAVES_TOPO = {"sequencia": dict, "originais": dict, "resolucoes": dict,
               "orientacoes": dict, "midias": dict, "audios": dict, "takes": list,
               "modelo_grupos": str, "diarizacao": bool}


def _rodar(tmp_path, monkeypatch, capsys, **kw):
    preparar_pipeline(monkeypatch, P)
    man, pasta, src = projeto_fala(tmp_path, "ENTREVISTA.wav",
                                   transcript=transcript_de(B1, B2, B3),
                                   vad=vad_de(B1, B2, B3))
    P.rodar(man, pasta, "cronologica", "small", **kw)
    return ler_manifesto(pasta), linha_resumo(capsys.readouterr().out), src, pasta


def test_chaves_e_tipos_antigos_iguais(tmp_path, monkeypatch, capsys):
    saida, _resumo, src, _pasta = _rodar(tmp_path, monkeypatch, capsys)
    for chave, tipo in CHAVES_TOPO.items():
        assert isinstance(saida[chave], tipo), chave
    assert len(saida["takes"]) == 3
    for take in saida["takes"]:
        for chave, tipo in CHAVES_TAKE.items():
            assert isinstance(take[chave], tipo), (chave, take[chave])
        assert take["grupo"] is None or isinstance(take["grupo"], int)
        assert take["sprite"] is None            # fonte só-áudio
        assert take["src"] == src
        for w in take["palavras"]:
            assert {"word", "start", "end", "score"} <= set(w)


def test_texto_e_exatamente_o_join_das_palavras_e_os_tempos_nao_mudam(
        tmp_path, monkeypatch, capsys):
    saida, _r, _src, _p = _rodar(tmp_path, monkeypatch, capsys)
    originais = {(w["word"], w["start"], w["end"], w["score"]) for w in B1 + B2 + B3}
    for take in saida["takes"]:
        assert take["texto"] == " ".join(str(w["word"]).strip() for w in take["palavras"])
        for w in take["palavras"]:
            assert (w["word"], w["start"], w["end"], w["score"]) in originais
    textos = [t["texto"] for t in saida["takes"]]
    assert textos == [" ".join(w["word"] for w in b) for b in (B1, B2, B3)]


def test_ids_de_trecho_iguais_aos_do_motor_antigo(tmp_path, monkeypatch, capsys):
    saida, _r, src, _p = _rodar(tmp_path, monkeypatch, capsys)
    fonte_por_src = {src: IDS.normalizar_fonte(saida["originais"][src])}
    # o motor antigo gravava o MESMO src/in/texto (a limpeza só marca palavras)
    antigos = [{"src": src, "in": round(max(0.0, b[0]["start"] - P.PAD_IN_S), 3),
                "texto": " ".join(w["word"] for w in b)} for b in (B1, B2, B3)]
    assert IDS.ids_dos_takes(saida["takes"], fonte_por_src) == \
        IDS.ids_dos_takes(antigos, fonte_por_src)


def test_resumo_mantem_as_faixas_e_ganha_motor(tmp_path, monkeypatch, capsys):
    _saida, resumo, _src, _p = _rodar(tmp_path, monkeypatch, capsys)
    for faixa in P.D.ORDEM_TRACKS:
        assert set(resumo[faixa]) == {"takes", "min"}
    assert sum(resumo[f]["takes"] for f in P.D.ORDEM_TRACKS) == 3
    motor = resumo["motor"]
    assert set(motor) == {"asr", "perfil", "vicios", "retakes", "jev", "custo_usd",
                          "custo_estimado", "tempo_s"}
    assert motor["asr"] == {"eleven": 0, "whisperx": 0, "cache": 1}
    assert motor["perfil"] == "natural"
    assert motor["vicios"]["vicio"] >= 1                 # «éé»
    assert motor["custo_usd"] == 0.0


def test_campos_novos_entram_do_lado(tmp_path, monkeypatch, capsys):
    saida, _r, src, pasta = _rodar(tmp_path, monkeypatch, capsys)
    assert saida["limpeza"]["perfil"] == "natural" and saida["limpeza"]["versao"] >= 1
    assert saida["asr"]["por_audio"][src]["estado"] == "cache"
    assert saida["diarizacao_fonte"] is None
    assert set(saida["custo"]) == {"usd", "estimado", "eleven_usd", "openrouter_usd",
                                   "jev_usd"}
    for take in saida["takes"]:
        us = take["unidades"]
        assert us and us[0]["i0"] == 0 and us[-1]["i1"] == len(take["palavras"])
    assert os.path.exists(os.path.join(pasta, "analise_fala", "tempos.json"))


def test_estimativa_ganha_nuvem_usd_sem_perder_as_antigas():
    est = P.estimar({"clipes": [{"in_origem": 0, "out_origem": 3600}]})
    assert est["minutos"] == 60.0 and est["pico_mb"] == 120.0 and est["perm_mb"] == 3.0
    assert est["nuvem_usd"] == 0.22
    assert P.estimar({"clipes": [{"in_origem": 0, "out_origem": 3600}]},
                     ["Empresa Exemplo"])["nuvem_usd"] == 0.27


def test_marcar_vicios_antigo_continua_exportado():
    ws = [{"word": "éé", "start": 1.0, "end": 1.2}]
    P._marcar_vicios(ws, [{"start": 1.0, "end": 1.2}])
    assert ws[0]["vicio"] is True
