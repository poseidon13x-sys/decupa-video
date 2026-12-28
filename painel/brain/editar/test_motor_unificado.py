# -*- coding: utf-8 -*-
"""Motor Unificado (spec 2026-07-16) — Fase 1: curadoria afinada."""
from __future__ import annotations

import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from brain.editar import diretor as D  # noqa: E402


def test_cpm_da_receita_usa_densidade_maxima():
    receita = {"arco": {"densidade_por_secao_cpm":
                        {"drop": 60.0, "fade": 35.0, "pre_drop": 45.0}}}
    assert D._cpm_da_receita(receita) == 60.0


def test_cpm_da_receita_sem_receita_devolve_none():
    assert D._cpm_da_receita(None) is None
    assert D._cpm_da_receita({}) is None
    assert D._cpm_da_receita({"arco": {"densidade_por_secao_cpm": {}}}) is None


# ---------------------- Fase 3: falas / institucional ----------------------

def test_musica_recortada_preserva_grid_e_drops():
    from brain.editar import diretor_criativo_institucional as DCI
    m = {"bpm": 120, "fase_s": 0.1, "dur_s": 100.0,
         "drops": [{"t": 30.0, "intensidade": 1.0}, {"t": 80.0, "intensidade": 0.5}],
         "secoes": {"pre_drop": [0.0, 30.0], "drop": [30.0, 90.0], "fade": [90.0, 100.0]},
         "fills": [{"t": 20.0}, {"t": 60.0}],
         "onsets_harmonicos": [10.0, 35.0, 70.0]}
    r = DCI.musica_recortada(m, 25.0, 75.0)
    assert r["dur_s"] == 50.0
    assert [d["t"] for d in r["drops"]] == [5.0]          # 30-25; o de 80 saiu
    assert r["secoes"]["drop"] == [5.0, 50.0]
    assert r["onsets_harmonicos"] == [10.0, 45.0]
    periodo = 60.0 / 120
    assert abs((r["fase_s"] - ((0.1 - 25.0) % periodo)) % periodo) < 1e-9


def test_musica_recortada_aceita_drops_e_fills_escalares():
    """Regressão da prova real (formatura): no vibe_projeto.json real, drops e
    fills são NÚMEROS ([69.613]), não dicts — o recorte tem que aceitar os dois
    formatos, como o motor (`partitura._ler_drops`) já aceita."""
    from brain.editar import diretor_criativo_institucional as DCI
    m = {"bpm": 93, "fase_s": 0.115, "dur_s": 251.45,
         "drops": [69.613],
         "secoes": {"pre_drop": [0.0, 69.613], "drop": [69.613, 234.775],
                    "fade": [234.775, 251.455]},
         "fills": [30.0, 80.0]}
    r = DCI.musica_recortada(m, 60.0, 120.0)
    assert r["dur_s"] == 60.0
    assert r["drops"] == [9.613]
    assert r["fills"] == [20.0]


def test_fala_janelas_reexportadas():
    from brain.editar import fala_janelas as FJ
    assert D.segmentar_fala is FJ.segmentar_fala
    assert D.janelas_fala is FJ.janelas_fala


def _ctx_institucional():
    from brain.diretor_criativo.tests.conftest import receita as _rec
    receita = _rec.__wrapped__()
    pool = [{"src": f"B{i:03d}", "in": 0.0, "out": 4.0, "score": 0.8,
             "orig": f"F:/B{i:03d}.MOV", "tema": "pessoas", "tier": 0}
            for i in range(120)]
    falas = [{"src": "F001", "in": 10.0, "out": 22.0, "score": 1.0,
              "orig": "F:/F001.MOV", "pilha": "ouro"},
             {"src": "F002", "in": 5.0, "out": 14.0, "score": 1.0,
              "orig": "F:/F002.MOV", "pilha": "ouro"}]
    cam = {"id": "c1", "bpm": 120, "primeiraBatida": 0.0,
           "fonteAudio": "C:/tmp/trilha.mp3",
           "musica": {"bpm": 120, "dur_s": 90.0, "fase_s": 0.0,
                      "drop_s": 40.0, "offset_timeline": 0.0,
                      "fim_timeline": 90.0,
                      "secoes": {"pre_drop": [0.0, 40.0],
                                 "drop": [40.0, 80.0], "fade": [80.0, 90.0]}}}
    return {"modo": "institucional", "camadas": [cam],
            "seq": {"fps": 30.0, "w": 1920, "h": 1080},
            "pool": pool, "falapool": falas, "vads_fala": {},
            "resolucoes": {}, "pasta": ".",
            "perfil": {"alvo_expor_fala": 0.35}}, receita


def test_gravar_institucional_fala_audivel_e_efeitos_fora_da_fala(tmp_path):
    from brain.editar import diretor_criativo_adapter as adapter
    from brain.editar import diretor_criativo_institucional as DCI
    contexto, receita = _ctx_institucional()
    contexto["pasta"] = str(tmp_path)
    saida = DCI.executar_institucional(contexto, receita, seed=1)
    capturado = {}

    def _fx(clips, camadas, fps, letra, seed, estilo, **kw):
        capturado["clips"] = list(clips)
        return {"schema_version": 2, "eventos": []}

    resumo = adapter.gravar_saida_atual(
        saida, contexto, "A",
        {"seed": 1, "estilo": "padrao", "rotulo": "t", "narrativa": "arco"},
        planejar_efeitos=_fx)
    assert resumo["motor"] == "diretor_criativo"
    xml = (tmp_path / "RASCUNHO_A.xml").read_text(encoding="utf-8")
    assert xml.count("<track>") >= 3       # V1 + V2 + áudio
    zonas = saida["meta"]["zonas_fala"]
    for c in capturado["clips"]:           # nenhum efeito planejado sobre fala
        assert not any(a - 1e-6 <= c["start"] < b for a, b in zonas)


def test_rodar_opcao_criativo_roteia_institucional(monkeypatch):
    import brain.editar.diretor_criativo_institucional as DCI
    chamado = {}

    def _fake_exec(ctx, receita, **kw):
        chamado["institucional"] = True
        raise RuntimeError("stop")   # não precisa ir até o fim

    monkeypatch.setattr(DCI, "executar_institucional", _fake_exec)
    ctx = {"modo": "institucional", "motor_criativo": True,
           "receita_criativa": {"x": 1}, "falapool": [{"src": "f"}],
           "ousadia_criativa": 0.5}
    try:
        D._rodar_opcao_criativo("A", {"seed": 1}, ctx)
    except RuntimeError:
        pass
    assert chamado.get("institucional")


def test_institucional_criativo_falas_verbatim_e_sem_repeticao():
    from brain.editar import diretor_criativo_institucional as DCI
    contexto, receita = _ctx_institucional()
    saida = DCI.executar_institucional(contexto, receita, seed=1)
    assert saida["motor"] == "diretor_criativo"
    falas = [c for c in saida["clips"] if c.get("audio") == "fala"]
    assert len(falas) >= 2, "as 2 falas precisam estar na montagem"
    for c in falas:
        assert c["track"] == 0
    broll = [c for c in saida["clips"] if c.get("audio") != "fala"]
    ids = [c["take_id"] for c in broll]
    assert len(ids) == len(set(ids)), "B-roll repetiu take"
    zonas = saida["meta"]["zonas_fala"]
    assert len(zonas) == 2 and all(b > a for a, b in zonas)
