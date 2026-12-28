# -*- coding: utf-8 -*-
"""M3 — Intensidade de cada drop na TRILHA (fiação de produção, numpy lazy).

HIERARQUIA DA MÚSICA (spec §2): o drop mais FORTE recebe o tratamento maior. "Forte" =
ENERGIA da seção do drop na trilha. Este módulo mede isso REUSANDO `rms_curva` do
`brain/editar/analisar_trilha.py` (import por caminho — NÃO modifica aquele arquivo e não
depende de `brain/editar/__init__.py`, que não existe).

A ENGINE (`partitura.py`) NÃO importa este módulo: ela lê a intensidade já pronta de
`musica["drops"]` (cada drop pode trazer `intensidade`). É o caller de PRODUÇÃO que chama
`enriquecer_drops(musica, audio_path)` pra carimbar as intensidades antes de gerar. Assim o
core fica puro/testável (sem numpy) e a medição fica isolada aqui.

Uso (produção):
    from brain.diretor_criativo import intensidade_drops as idrop
    musica = idrop.enriquecer_drops(musica, r"C:\\...\\trilha.wav")
"""
from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

_AT_PATH = Path(__file__).resolve().parent.parent / "editar" / "analisar_trilha.py"


def _analisar_trilha():
    """Carrega `analisar_trilha` por caminho (lazy — puxa numpy só quando medir de fato).
    NÃO cria pacote em brain/editar; usa importlib pra reusar o módulo como está."""
    spec = importlib.util.spec_from_file_location("_at_diretor", str(_AT_PATH))
    if spec is None or spec.loader is None:                       # pragma: no cover
        raise ImportError(f"não achei analisar_trilha em {_AT_PATH}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _tempos_drops(drops: list[Any]) -> list[float]:
    """Normaliza a lista de drops (número ou {'t':..}) só pros tempos (s), ordenados."""
    ts = []
    for d in drops:
        if isinstance(d, dict):
            ts.append(float(d.get("t")))
        else:
            ts.append(float(d))
    return sorted(ts)


def medir_intensidade(y, sr: float, drops: list[Any], dur: float,
                      fade_s: float | None = None) -> list[float]:
    """Intensidade (0..1) de cada drop = RMS MÉDIO da SEÇÃO do drop (do drop até o próximo
    drop, ou até `fade_s`/fim). Normalizado pelo máximo entre as seções (o drop mais forte
    vira ~1.0). `y` = amostras mono (np.ndarray), `sr` = taxa. Reusa `rms_curva`.

    Puro em relação a I/O: recebe as amostras já carregadas (o teste passa um sinal
    sintético; produção passa `analisar_trilha.carregar(path)`)."""
    at = _analisar_trilha()
    rms_lin, fps_rms = at.rms_curva(y)
    ts = _tempos_drops(drops)
    if not ts:
        return []
    fronteiras = ts + [float(fade_s) if fade_s else float(dur)]
    energias = []
    for i, t0 in enumerate(ts):
        t1 = fronteiras[i + 1]
        a = max(0, int(t0 * fps_rms))
        b = min(len(rms_lin), int(max(t1, t0 + 1e-3) * fps_rms))
        seg = rms_lin[a:b]
        energias.append(float(seg.mean()) if len(seg) else 0.0)
    pico = max(energias) if energias else 0.0
    return [round(e / pico, 4) if pico > 0 else 0.0 for e in energias]


def enriquecer_drops(musica: dict[str, Any], audio_path: str) -> dict[str, Any]:
    """Carrega a trilha e carimba `intensidade` em cada drop de `musica["drops"]`
    (formato novo). Retorna uma CÓPIA da música (não muta a entrada). Se `drops` não
    existir mas houver `drop_s`, cria a lista de 1. Erros de áudio NÃO levantam:
    devolvem a música com um aviso em `musica['_aviso_intensidade']`."""
    m = dict(musica)
    drops = m.get("drops")
    if drops is None and isinstance(m.get("drop_s"), (int, float)):
        drops = [float(m["drop_s"])]
    if not drops:
        return m
    try:
        at = _analisar_trilha()
        y = at.carregar(audio_path)
        dur = len(y) / at.SR
        inten = medir_intensidade(y, at.SR, drops, dur, m.get("secoes", {})
                                  .get("fade", [None, None])[0] if m.get("secoes") else None)
    except Exception as e:                                        # pragma: no cover
        m["_aviso_intensidade"] = f"não consegui medir intensidade dos drops: {e}"
        return m
    ts = _tempos_drops(drops)
    m["drops"] = [{"t": round(t, 3), "intensidade": inten[i]} for i, t in enumerate(ts)]
    return m
