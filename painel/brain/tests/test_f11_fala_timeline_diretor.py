# -*- coding: utf-8 -*-
"""F11: o Diretor entrega apenas a cobertura da fala manual existente."""
from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

from brain.editar import diretor as D


def _fala():
    return {
        "mode": "existingTimeline", "status": "ready",
        "sequenceId": "seq-A", "fps": 25,
        "cuts": [
            {"id": "c1", "timelineStart": 10.0, "timelineEnd": 14.0,
             "videoTrack": 1, "audioTrack": 0},
            {"id": "c2", "timelineStart": 14.0, "timelineEnd": 18.0,
             "videoTrack": 1, "audioTrack": 0},
            {"id": "c3", "timelineStart": 18.0, "timelineEnd": 22.0,
             "videoTrack": 2, "audioTrack": 0},
        ],
        "seams": [
            {"id": "s1", "at": 14.0, "required": True},
            {"id": "s2", "at": 18.0, "required": True},
        ],
        "transcript": {"text": "fala manual", "segments": []},
    }


def _camada():
    return {
        "id": "mus-1", "bpm": 60.0, "primeiraBatida": 10.0,
        "duracaoModo": "digitada", "duracaoValor": 12.0,
        "musica": {"offset_timeline": 10.0, "dur_s": 12.0},
    }


def _vtracks():
    clips = []
    for indice in range(6):
        inicio = indice * 50
        clips.append({
            "orig": "B%02d.mov" % indice, "in_f": 750, "out_f": 800,
            "start_f": inicio, "end_f": inicio + 50,
            "audio": "nenhum", "src": "b%02d" % indice,
        })
    return [clips]


def _ctx(tmp_path: Path):
    return {
        "modo": "institucional", "camadas": [_camada()],
        "perfil": {"alvo_expor_fala": 0.45},
        "seq": {"fps": 25.0, "w": 1920, "h": 1080},
        "pool": [{"orig": "B00.mov", "src": "b00", "in": 30, "out": 32}],
        "falapool": [{"orig": "PROIBIDO.mov", "in": 0, "out": 3}],
        "vads_fala": {}, "resolucoes": {}, "pasta": str(tmp_path),
        "generativo": False, "motor_criativo": False,
        "efeitos_on": False, "efeitos_permitidos": [],
        "roteiro_fala": {"nunca": "chamar"}, "fala_existente": _fala(),
        "so_fills": False,
    }


def test_carregador_recusa_camada_nao_pronta_e_adota_json_pronto(tmp_path):
    caminho = tmp_path / "fala.json"
    caminho.write_text(json.dumps(_fala()), encoding="utf-8")

    camada = D.carregar_fala_existente(str(caminho))

    assert camada["sequenceId"] == "seq-A"
    assert camada["transcript"]["text"] == "fala manual"
    incompleta = _fala()
    incompleta["status"] = "captured"
    try:
        D.carregar_fala_existente(incompleta)
    except ValueError as exc:
        assert "transcrita" in str(exc)
    else:  # pragma: no cover - deixa a falha legível
        raise AssertionError("uma captura sem transcrição foi aceita")


def test_diretor_classico_nunca_recria_fala_e_grava_so_video_acima(
        tmp_path, monkeypatch):
    ctx = _ctx(tmp_path)
    monkeypatch.setattr(D, "montar_batida", lambda *a, **k: (
        _vtracks(), [], {"blocos": [{"camada": "mus-1", "inicio_s": 0.0}]}))
    monkeypatch.setattr(D, "montar_institucional", lambda *a, **k: (
        (_ for _ in ()).throw(AssertionError("não pode montar fala nova"))))
    monkeypatch.setattr(D.FM, "aplicar_roteiro_fala", lambda *a, **k: (
        (_ for _ in ()).throw(AssertionError("não pode chamar aplicar_fala"))))
    monkeypatch.setattr(D.M, "montar_xmeml", lambda *a, **k: "<xmeml/>")

    D.rodar_opcao("A", {
        "estilo": "padrao", "seed": 101, "narrativa": "arco",
        "rotulo": "padrão · arco",
    }, ctx)

    dados = json.loads((tmp_path / "RASCUNHO_A_clips.json").read_text("utf-8"))
    assert dados["applicationMode"] == "speechOverlay"
    assert dados["sequenceId"] == "seq-A"
    assert dados["targetVideoTrack"] == 3
    assert dados["clips"]
    assert all(c["audio"] == "nenhum" and c["track"] == 3
               for c in dados["clips"])
    assert "ducking" not in dados
    assert not any(c.get("orig") == "PROIBIDO.mov" for c in dados["clips"])


def test_diretor_criativo_usa_receita_visual_sem_entrar_no_institucional(
        tmp_path, monkeypatch):
    ctx = _ctx(tmp_path)
    ctx.update({
        "motor_criativo": True,
        "receita_criativa": {"perfil": {"alvo_expor_fala": 0.50}},
        "receita_criativa_erro": None,
        "ousadia_criativa": 0.5,
    })
    receita_clips = []
    for indice, inicio in enumerate(range(10, 22, 2)):
        receita_clips.append({
            "orig": "C%02d.mov" % indice, "in": 0.0, "out": 2.0,
            "start": float(inicio), "end": float(inicio + 2),
            "dur_timeline_s": 2.0, "track": 0, "audio": "nenhum",
        })
    prova = {}

    def executar(ctx_receita, *args, **kwargs):
        prova["modo_receita"] = ctx_receita["modo"]
        return {"clips": receita_clips, "eventos_ritmo": [{"id": "r1"}],
                "partitura": {"eventos": []}, "meta": {}}

    def gravar(resultado, contexto, letra, cfg, **kwargs):
        prova["resultado"] = resultado
        return {"opcao": letra}

    monkeypatch.setattr(D, "DC", SimpleNamespace(
        executar=executar, gravar_saida_atual=gravar))

    D._rodar_opcao_criativo("A", {
        "estilo": "padrao", "seed": 101, "rotulo": "receita",
    }, ctx)

    assert prova["modo_receita"] == "batida"
    assert prova["resultado"]["applicationMode"] == "speechOverlay"
    assert prova["resultado"]["eventos_ritmo"] == []
    assert all(c["audio"] == "nenhum" and c["track"] == 3
               for c in prova["resultado"]["clips"])
