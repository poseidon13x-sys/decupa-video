# -*- coding: utf-8 -*-
"""Jitter no backoff do juiz de visão (429).

O hold COLETIVO é intencional e fica: quando um thread leva 429, todos param até
`_HOLD["ate"]`. O problema é que a espera era determinística — `(2 ** i) * 2` —
então os N threads acordavam no MESMO milissegundo e batiam na OpenRouter em
rajada, provocando um novo 429 em cascata. Jitter espalha o despertar.

Nada aqui dorme de verdade: a conta virou função pura `_espera_com_jitter(i)`.
"""

from __future__ import annotations

import pytest

from brain.visao import juiz_openrouter as juiz

JITTER_MAX = 0.25   # espera fica em [base, base * 1.25)


def _base(i):
    return (2 ** i) * 2


def test_a_funcao_pura_existe():
    assert hasattr(juiz, "_espera_com_jitter"), (
        "a conta do backoff precisa sair de dentro do _post pra poder ser testada "
        "sem dormir e sem bater na API"
    )


@pytest.mark.parametrize("i", [0, 1, 2, 3, 4])
def test_espera_fica_na_ordem_de_grandeza_de_antes(i):
    """Jitter não pode virar mudança de política: piso = a espera de hoje."""
    for _ in range(200):
        espera = juiz._espera_com_jitter(i)
        assert _base(i) <= espera <= _base(i) * (1 + JITTER_MAX), (
            "espera %r fora de [%r, %r] para i=%d"
            % (espera, _base(i), _base(i) * (1 + JITTER_MAX), i)
        )


def test_duas_esperas_da_mesma_tentativa_nao_sao_identicas():
    """O ponto do fix: com `random` REAL (sem mock), a mesma tentativa `i` não
    pode devolver sempre o mesmo número — é isso que evita a rajada sincronizada."""
    amostras = {juiz._espera_com_jitter(3) for _ in range(50)}
    assert len(amostras) > 1, (
        "todas as 50 esperas para i=3 deram o mesmo valor (%r): sem jitter, os "
        "threads voltam a acordar juntos e provocam novo 429" % amostras
    )


def test_o_ramo_de_rede_tambem_espalha():
    """URLError/TimeoutError usavam a mesma conta determinística e o mesmo
    problema de rajada — não adianta espalhar só o 429."""
    fonte = juiz._post.__code__.co_consts
    import inspect
    texto = inspect.getsource(juiz._post)
    corpo_rede = texto.split("except (urllib.error.URLError, TimeoutError)")[-1]
    assert "_espera_com_jitter" in corpo_rede, (
        "o ramo URLError/TimeoutError continua com a espera determinística:\n"
        + corpo_rede.strip()[:300]
    )
    assert fonte is not None   # guarda contra o teste virar no-op silencioso


def test_o_hold_coletivo_continua_de_pe():
    """Regressão: o fix é jitter, NÃO é soltar os threads. Se o hold sumir, a
    rajada volta pior do que era."""
    import inspect
    texto = inspect.getsource(juiz._post)
    assert "_HOLD_LOCK" in texto and '_HOLD["ate"]' in texto, (
        "o backoff coletivo do 429 foi removido junto com o fix do jitter"
    )


def test_chave_vazia_no_env_file_e_tratada_como_ausente(tmp_path, monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setattr(juiz, "_ROOT", str(tmp_path))
    (tmp_path / ".env").write_text("OPENROUTER_API_KEY=\n", encoding="utf-8")

    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY nao encontrada"):
        juiz._key()


def test_chave_so_com_espacos_no_ambiente_tambem_e_ausente(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "   ")
    monkeypatch.setattr(juiz, "_ROOT", str(tmp_path))

    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY nao encontrada"):
        juiz._key()
