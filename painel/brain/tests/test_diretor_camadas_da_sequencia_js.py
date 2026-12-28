# -*- coding: utf-8 -*-
"""Regressão do 28→81 (e do 23→68): painel e cérebro olham as MESMAS grades.

O painel monta com `camsAtivas` (grades da sequência-alvo) e valida o plano
contra elas; o cérebro, no modo `regiao`, ladrilhava as grades de TODAS as
sequências do projeto. O contrato aqui garante que o painel manda a lista
(`--camadas`) e que o cérebro a aceita e filtra por ela.
"""

from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
DIRETOR_PY = RAIZ / "brain" / "editar" / "diretor.py"


def test_painel_manda_as_grades_da_sequencia_para_o_cerebro():
    codigo = FLUXO_JS.read_text(encoding="utf-8")
    assert 'camadas: camsAtivas.map(function (cAtiva) { return String(cAtiva.id); }),' in codigo, (
        "o painel precisa mandar --camadas com as grades da sequência-alvo — "
        "sem isso o modo regiao volta a ladrilhar grades de outras sequências (28→81)"
    )
    gerador = (FLUXO_JS.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert 'args.push("--camadas", lista(p.camadas).map(str).join(","));' in gerador


def test_cerebro_aceita_e_filtra_pela_lista_do_painel():
    codigo = DIRETOR_PY.read_text(encoding="utf-8")
    assert 'ap.add_argument("--camadas"' in codigo
    assert "def escolher_camadas(vibe, multibpm, ativas=None):" in codigo
    assert 'escolher_camadas(vibe, args.multibpm, ativas=ativas)' in codigo
