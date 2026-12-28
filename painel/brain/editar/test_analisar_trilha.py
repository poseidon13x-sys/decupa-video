# -*- coding: utf-8 -*-
"""Testes do analisar_trilha.py (base + --completa).

Rodar: py -3.12 -m pytest brain/editar/test_analisar_trilha.py -q

Dois blocos:
  1) SINTÉTICO (numpy, sem I/O): trem de cliques a 120 BPM com "drop" de energia
     no meio e dois compassos com fill (roll na 2ª metade). Confere bpm~120,
     drop no downbeat certo e os fills detectados.
  2) REGRESSÃO REAL (FESTAS.wav, se existir): roda a CLI de verdade (ffmpeg +
     --completa) e confere sugestao==123, fase~0,3s e o JSON completo válido.
"""
import importlib.util
import json
import os
import subprocess
import sys

import numpy as np
import pytest

# ---- carrega o módulo sob teste pelo caminho (mesma pasta) ----
_AQUI = os.path.dirname(os.path.abspath(__file__))
_MOD = os.path.join(_AQUI, "analisar_trilha.py")
_spec = importlib.util.spec_from_file_location("analisar_trilha", _MOD)
at = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(at)

FESTAS = r"C:\Users\editor\Desktop\AUDIOS PILULAS\FESTAS.wav"


# =========================== sintético ===========================
def _click(amp, dur_s=0.046, freq=1500.0):
    """Tique curto (rajada de seno em janela de Hann) — gera bastante fluxo espectral
    (onset). ~46ms espalha o ataque por ~2 frames FFT: sem isso, cliques em posições
    fracionárias de hop criam um padrão alternado que engana o autocorr pra meia-batida
    (120→60). Espalhado, o BPM sai limpo em ~120."""
    n = int(dur_s * at.SR)
    t = np.arange(n) / at.SR
    return (amp * np.hanning(n) * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def _sintetico(bpm=120.0, n_bars=16, drop_bar=8, fill_bars=(10, 13), dur_total=32.0):
    """Trem de cliques 4/4: metade calma, 'drop' (energia sobe) no downbeat drop_bar,
    e rolls na 2ª metade dos fill_bars. Fase (offset) = 0 pra grade limpa."""
    periodo = 60.0 / bpm            # 0.5s
    bar = 4.0 * periodo             # 2.0s
    y = np.zeros(int(dur_total * at.SR), dtype=np.float32)

    def por(t, sinal):
        i = int(round(t * at.SR))
        j = min(len(y), i + len(sinal))
        if i < len(y):
            y[i:j] += sinal[: j - i]

    for compasso in range(n_bars):
        amp = 0.12 if compasso < drop_bar else 1.0     # drop = salto de energia
        base = compasso * bar
        for batida in range(4):
            por(base + batida * periodo, _click(amp))
        if compasso in fill_bars:
            # roll na 2ª metade do compasso: MAIS onsets, mas amplitude menor
            # (fill real é denso em transientes, não mais alto que o drop em RMS).
            for off in (1.125, 1.375, 1.625, 1.875):
                por(base + off, _click(0.4))
    return y, periodo, bar


def test_bpm_sintetico():
    y, _, _ = _sintetico()
    flux = at.onset_env(y)
    bpm = at.detectar_bpm(flux)
    assert abs(bpm - 120.0) < 3.0, f"bpm detectado {bpm:.2f} longe de 120"


def test_drop_no_lugar_certo():
    y, periodo, bar = _sintetico(drop_bar=8)
    flux = at.onset_env(y)
    fase = at.fase_do_beat(flux, 120.0)
    dur = len(y) / at.SR
    comp = at.analise_completa(y, flux, dur, 120.0, fase)
    # drop no downbeat do compasso 8 => t = 8 * 2.0 = 16.0s (tolerância < 1 batida)
    assert abs(comp["drop_s"] - 16.0) <= periodo, f"drop_s={comp['drop_s']} != ~16.0"


def test_fills_detectados():
    # fills nos compassos 10 e 13 => começam em t = 20.0s e 26.0s.
    y, _, bar = _sintetico(fill_bars=(10, 13))
    flux = at.onset_env(y)
    fase = at.fase_do_beat(flux, 120.0)
    dur = len(y) / at.SR
    comp = at.analise_completa(y, flux, dur, 120.0, fase)
    # asserção por TEMPO (o nº do compasso é convenção da grade ancorada no drop;
    # o que importa é o fill cair no compasso certo — t≈20,0s e ≈26,0s).
    tempos = [f["t"] for f in comp["fills"]]
    for alvo in (20.0, 26.0):
        assert any(abs(t - alvo) < 0.3 for t in tempos), \
            f"faltou fill perto de {alvo}s (achou {tempos})"
    for f in comp["fills"]:
        assert f["intensidade"] >= 1.3            # listagem só >= 1.3
    # compassos normais (sem roll), ex.: t≈18s e ≈22s, NÃO viram fill
    for normal in (18.0, 22.0):
        assert all(abs(t - normal) >= 0.3 for t in tempos), \
            f"compasso normal em {normal}s virou fill indevidamente ({tempos})"


def test_secoes_validas_e_monotonicas():
    y, _, _ = _sintetico()
    flux = at.onset_env(y)
    fase = at.fase_do_beat(flux, 120.0)
    dur = len(y) / at.SR
    comp = at.analise_completa(y, flux, dur, 120.0, fase)
    s = comp["secoes"]
    assert set(s) == {"pre_drop", "drop", "fade"}
    pd, dr, fd = s["pre_drop"], s["drop"], s["fade"]
    assert pd[0] == 0.0
    assert pd[1] == comp["drop_s"] == dr[0]        # continuidade pre_drop->drop
    assert dr[1] == fd[0]                           # continuidade drop->fade
    assert 0.0 <= dr[0] <= dr[1] <= fd[1] <= round(dur, 3) + 1e-6   # monotônico


# =================== regressão real (FESTAS.wav) ===================
def _rodar_cli(args):
    """Roda a CLI com o mesmo interpretador e devolve o JSON da última linha."""
    out = subprocess.run([sys.executable, _MOD] + args,
                         capture_output=True, text=True, timeout=600)
    assert out.returncode == 0, f"CLI falhou: {out.stderr[-400:]}"
    linha = [l for l in out.stdout.strip().splitlines() if l.strip()][-1]
    return json.loads(linha)


def test_completa_nao_quebra_base_sintetico(tmp_path):
    """CLI real sobre um WAV sintético: base intacta; --completa só ADICIONA campos."""
    import wave
    y, _, _ = _sintetico()
    wav = str(tmp_path / "sint.wav")
    yint = (np.clip(y, -1.0, 1.0) * 32767.0).astype("<i2")
    with wave.open(wav, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(at.SR)
        w.writeframes(yint.tobytes())

    base = _rodar_cli([wav])
    comp = _rodar_cli([wav, "--completa"])
    chaves_base = {"bpm_bruto", "sugestao", "oitavas", "fase_s", "pico_onset_s", "dur_s"}
    assert chaves_base <= set(base)
    assert "drop_s" not in base and "secoes" not in base and "fills" not in base
    # --completa preserva a base e só soma
    assert chaves_base <= set(comp)
    assert {"drop_s", "secoes", "fills"} <= set(comp)
    for k in chaves_base:
        assert comp[k] == base[k], f"campo base '{k}' mudou com --completa"


@pytest.mark.skipif(not os.path.exists(FESTAS), reason="FESTAS.wav ausente")
def test_festas_regressao():
    j = _rodar_cli([FESTAS, "--completa"])
    assert j["sugestao"] == 123, f"sugestao={j['sugestao']} (esperado 123)"
    assert abs(j["fase_s"] - 0.3) < 0.1, f"fase_s={j['fase_s']} (esperado ~0,3)"
    # JSON --completa válido e coerente
    assert set(j["secoes"]) == {"pre_drop", "drop", "fade"}
    dr = j["secoes"]["drop"]
    assert j["drop_s"] == dr[0]
    assert 0.0 < j["drop_s"] < dr[1] <= j["dur_s"] + 1e-6
    assert isinstance(j["fills"], list)
    for f in j["fills"]:                          # se houver fills, formato certo
        assert {"compasso", "t", "intensidade"} == set(f)
        assert f["intensidade"] >= 1.3
    # o drop real da FESTAS é ~7,7s (âncora conhecida do CLIENTE)
    assert abs(j["drop_s"] - 7.7) < 1.0, f"drop_s={j['drop_s']} longe de ~7,7s"
