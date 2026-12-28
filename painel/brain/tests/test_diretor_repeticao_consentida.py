# -*- coding: utf-8 -*-
"""Pool menor que a grade de markers não é beco: com consentimento do editor
(flag --permitir-repeticao) o motor preenche todos os vãos repetindo takes com
recorte deslocado; sem ela, o consumo único continua mandando.

PORTADO NA FASE 8 (docs/mac/PLANO-DE-CORRECAO.md) de
legado-mac-funcional/brain/tests/test_diretor_repeticao_consentida.py.

Estado na reforma (checado ao portar):
  - O MOTOR sobreviveu inteiro: `brain/editar/montador.py::_atribuir` ainda
    decide por `reuso == "nunca" and not perfil.get("permitir_repeticao")`, e
    `_atribuir_legado` continua sendo o regime que repete com recorte deslocado.
    As duas primeiras provas rodam de verdade.
  - As BORDAS sumiram: `brain/editar/diretor.py` não tem mais a flag de CLI
    `--permitir-repeticao` (só usa `permitir_repeticao: False` internamente, em
    diretor.py:1171) e `extension-vibe/js/v4/fluxo.js` não tem mais o diálogo de
    consentimento (`repeticaoConsentida`, "Menos takes do que espaços",
    `"--permitir-repeticao", "1"`). Sem borda, o editor não tem como consentir:
    as duas últimas provas ficam com `@pytest.mark.skip`.
"""

from pathlib import Path

import pytest

from brain.editar import diretor as D
from brain.editar import montador as M

RAIZ = Path(__file__).resolve().parents[2]


def _cam_markers(cortes):
    return {"id": "mk", "tipoGrade": "markers", "cutTimes": cortes,
            "primeiraBatida": cortes[0]}


def _take(nome, dur):
    return {"orig": nome, "src": nome, "nome": nome, "in": 0.0, "out": dur,
            "score": 0.8}


SEQ = {"fps": 30.0}


def test_sem_consentimento_vao_curto_e_absorvido_e_some_o_corte():
    # 4 vãos (10/10/6/6): sem consentimento o motor alonga o clipe anterior no
    # vão curto — o corte do marker SOME (bug medido: 29 cortes pra 32 espaços).
    cam = _cam_markers([0, 10, 20, 26, 32])
    pool = [_take("A.mov", 30.0), _take("B.mov", 30.0)]
    perfil = M.carregar_perfil({})
    clips, _, _ = D.montar_batida([cam], pool, perfil, "padrao", 7, SEQ)
    assert len(clips[0]) < 4, "sem consentimento o vão vira extensão, não corte"


def test_com_consentimento_preenche_todos_os_vaos_repetindo():
    cam = _cam_markers([0, 10, 20, 30, 40])
    pool = [_take("A.mov", 30.0), _take("B.mov", 30.0)]
    perfil = M.carregar_perfil({})
    perfil["permitir_repeticao"] = True
    clips, _, _ = D.montar_batida([cam], pool, perfil, "padrao", 7, SEQ)
    assert len(clips[0]) == 4, "com repetição consentida todo vão vira corte"
    fontes = [c["src"] for c in clips[0]]
    assert len(set(fontes)) < len(fontes), "tem que repetir take"
    # a repetição entra com recorte diferente (não é o mesmo trecho colado)
    por_fonte = {}
    for c in clips[0]:
        por_fonte.setdefault(c["src"], []).append((c["in_f"], c["out_f"]))
    repetido = [v for v in por_fonte.values() if len(v) > 1]
    assert repetido and any(len(set(v)) > 1 for v in repetido), \
        "repetição deve deslocar o recorte"


@pytest.mark.skip(reason="recurso removido na reforma — decisão pendente, "
                         "ver docs/mac/BUGS-MAC.md: a flag de CLI "
                         "--permitir-repeticao saiu de brain/editar/diretor.py "
                         "e o consentimento saiu do painel (fluxo.js)")
def test_flag_cli_e_o_consentimento_no_painel_existem():
    fonte = (RAIZ / "brain" / "editar" / "diretor.py").read_text(encoding="utf-8")
    assert "--permitir-repeticao" in fonte
    assert 'perfil["permitir_repeticao"] = True' in fonte
    fluxo = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
    assert "Menos takes do que espaços" in fluxo
    assert '"--permitir-repeticao", "1"' in fluxo
    assert "reler meus markers" in fluxo


@pytest.mark.skip(reason="recurso removido na reforma — decisão pendente, "
                         "ver docs/mac/BUGS-MAC.md: `var repeticaoConsentida` "
                         "não existe mais em extension-vibe/js/v4/fluxo.js")
def test_painel_so_repete_com_menos_cortes_que_espacos():
    fluxo = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
    inicio = fluxo.index("var repeticaoConsentida = false;")
    fim = fluxo.index("var previaCtl = null", inicio)
    trecho = fluxo[inicio:fim]
    assert "validacaoMarkers.encontrados < validacaoMarkers.esperados" in trecho
    assert 'ok: "reler meus markers"' in trecho
    assert "Não ofereci montar" in trecho
