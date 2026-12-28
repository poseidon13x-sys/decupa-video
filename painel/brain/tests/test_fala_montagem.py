# -*- coding: utf-8 -*-
"""Integração opcional da fala no rascunho final das receitas."""
from __future__ import annotations

import json
from copy import deepcopy
from types import SimpleNamespace

from brain.editar import diretor
from brain.editar import diretor_criativo_adapter as adapter
from brain.editar.fala_montagem import carregar_roteiro_fala


FPS = 30.0


def _clip_base():
    return {
        "orig": "B-roll.mov", "in": 0.0, "out": 2.0,
        "start": 0.0, "end": 2.0, "dur_timeline_s": 2.0,
        "_start_f": 0, "_dur_f": 60,
        "track": 0, "audio": "nenhum", "take_id": "base",
        "movimento": "corte", "ritmo": None,
    }


def _roteiro():
    return {
        "teto_s": 4.0,
        "blocos": [
            {
                "src": "Fala 1.mov", "in_s": 1.0, "out_s": 2.0,
                "palavras": [{"word": "fala", "start": 1.0, "end": 2.0}],
                "texto": "fala", "destino": None,
            },
            {
                "src": "Fala 2.mov", "in_s": 3.0, "out_s": 4.0,
                "palavras": [{"word": "seguida", "start": 3.0, "end": 4.0}],
                "texto": "seguida", "destino": None,
            },
        ],
        "favoritos": [],
    }


def _camada():
    return {
        "bpm": 120.0,
        "primeiraBatida": 0.0,
        "musica": {
            "offset_timeline": 0.0,
            "dur_s": 2.0,
            "fim_timeline": 2.0,
        },
    }


def _ctx_classico(tmp_path, roteiro_fala=None):
    return {
        "modo": "batida", "perfil": {}, "seq": {"fps": FPS},
        "pool": [], "camadas": [_camada()], "resolucoes": {},
        "pasta": str(tmp_path), "motor_criativo": False,
        "generativo": False, "efeitos_on": False, "efeitos_permitidos": [],
        "roteiro_fala": roteiro_fala,
    }


def _isolar_motor_classico(monkeypatch):
    base = _clip_base()
    monkeypatch.setattr(diretor, "ordenar_pool", lambda pool, narrativa, perfil: pool)
    monkeypatch.setattr(
        diretor, "montar_batida",
        lambda *args, **kwargs: ([[{"orig": "ignorado"}]], [], {}),
    )
    monkeypatch.setattr(diretor.M, "montar_xmeml", lambda *args, **kwargs: "<xmeml/>")
    monkeypatch.setattr(
        diretor, "clips_para_timeline",
        lambda *args, **kwargs: [deepcopy(base)],
    )
    monkeypatch.setattr(
        diretor, "planejar_efeitos",
        lambda *args, **kwargs: {"efeitos": []},
    )
    return base


def _rodar_classico(tmp_path, monkeypatch, roteiro_fala=None):
    base = _isolar_motor_classico(monkeypatch)
    cfg = {
        "estilo": "padrao", "seed": 101, "narrativa": "arco",
        "rotulo": "teste",
    }
    diretor.rodar_opcao("A", cfg, _ctx_classico(tmp_path, roteiro_fala))
    dados = json.loads(
        (tmp_path / "RASCUNHO_A_clips.json").read_text(encoding="utf-8")
    )
    return base, dados


def test_diretor_com_roteiro_injeta_fala_contigua_e_ducking(tmp_path, monkeypatch):
    base, dados = _rodar_classico(tmp_path, monkeypatch, _roteiro())

    falas = [clip for clip in dados["clips"] if clip["audio"] == "fala"]
    assert dados["clips"][0] == base
    assert len(falas) == 2 and {clip["track"] for clip in falas} == {1}
    assert falas[0]["_start_f"] + falas[0]["_dur_f"] == falas[1]["_start_f"]
    assert dados["zonas_fala"] == [[0.0, 1.0], [1.0, 2.0]]
    assert dados["ducking"]


def test_diretor_sem_roteiro_preserva_saida_exata(tmp_path, monkeypatch):
    base, dados = _rodar_classico(tmp_path, monkeypatch)

    # WP5f (F7): o JSON dos clipes ganhou o `balanco` (o que o card diz em leigo:
    # vãos vazios, sobra, quem ficou de fora). Sem roteiro de fala, os clipes e
    # o fps continuam EXATOS — e nenhuma outra chave (ducking, zonas) aparece.
    assert dados["fps"] == FPS and dados["clips"] == [base]
    assert set(dados) == {"fps", "clips", "balanco"}
    assert dados["balanco"]["vaos_vazios"] == [] and dados["balanco"]["fora"] == []


def test_adapter_aplica_mesma_camada_sem_alterar_caminho_desligado(monkeypatch):
    base = _clip_base()
    take = SimpleNamespace(id="take-1")
    adaptado = {
        "seq": {"fps": FPS}, "takes": [take], "info_adaptacao": {},
        "receita": {}, "musica": _camada()["musica"], "camada": _camada(),
        "blocos": [{"musica": dict(_camada()["musica"], bpm=120.0),
                     "camada": _camada(), "ancora": 0.0}],
    }
    monkeypatch.setattr(adapter, "adaptar_contexto_atual", lambda *args, **kwargs: adaptado)
    monkeypatch.setattr(
        adapter.partitura, "gerar_partitura",
        lambda *args, **kwargs: {"eventos": [{"take_id": "take-1"}], "meta": {}},
    )
    monkeypatch.setattr(
        adapter, "partitura_para_contrato_atual",
        lambda *args, **kwargs: {"clips": [deepcopy(base)], "eventos_ritmo": []},
    )

    sem_fala = adapter.executar({"roteiro_fala": None}, {}, seed=3)
    com_fala = adapter.executar({"roteiro_fala": _roteiro(), "perfil": {}}, {}, seed=3)

    assert "ducking" not in sem_fala and "zonas_fala" not in sem_fala
    assert sem_fala["clips"] == [base]
    falas = [clip for clip in com_fala["clips"] if clip["audio"] == "fala"]
    assert len(falas) == 2 and com_fala["ducking"]
    assert com_fala["zonas_fala"] == [[0.0, 1.0], [1.0, 2.0]]


def test_adapter_ancora_motor_avancado_no_inicio_visivel_da_musica_recortada():
    camada = _camada()
    camada["clipeMusicaStartSeq"] = 0.0
    camada["musica"].update({
        "sourceIn": 66.43446341463415,
        "sourceOut": 92.28812195121951,
        "offset_timeline": -66.43446341463415,
    })
    takes, _ = adapter.takes_do_pool_atual([{
        "id": "take-1", "orig": "B-roll.mov", "src": "B-roll.mov",
        "in": 0.0, "out": 3.0,
    }], fps_timeline=FPS)
    plano = {"eventos": [{
        "take_id": "take-1", "t_timeline_s": 0.0,
        "dur_timeline_s": 1.0, "in_s": 0.0, "out_s": 1.0,
    }]}

    saida = adapter.partitura_para_contrato_atual(
        plano, takes, camada, fps=FPS)

    assert saida["clips"][0]["start"] == 0.0
    assert saida["clips"][0]["_start_f"] == 0


def test_adapter_limita_duracao_ao_fim_da_janela_visivel():
    camada = _camada()
    camada.update({
        "duracaoModo": "digitada", "duracaoValor": 60.0,
        "clipeMusicaStartSeq": 4.0,
    })
    camada["musica"].update({
        "sourceIn": 12.0, "offset_timeline": -8.0,
        "fim_timeline": 54.0,
    })

    musica = adapter.musica_da_camada(
        camada, {"fps": FPS, "w": 1920, "h": 1080})

    assert adapter._ancora_timeline(camada) == 4.0
    assert musica["dur_s"] == 50.0


def test_rota_aceita_caminho_json_de_roteiro(tmp_path):
    caminho = tmp_path / "roteiro.json"
    caminho.write_text(json.dumps(_roteiro()), encoding="utf-8")

    assert carregar_roteiro_fala(str(caminho)) == _roteiro()
