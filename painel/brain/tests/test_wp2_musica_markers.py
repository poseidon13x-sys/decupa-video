# -*- coding: utf-8 -*-
"""WP2 — música × markers desacoplados (gravação de 25/08). Pins de fonte:
o comportamento vivo foi provado no Premiere; aqui só se garante que os fios
não voltam a ser ligados do jeito antigo."""
from __future__ import annotations

import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
V4 = ROOT / "extension-vibe" / "js" / "v4"


def _src(nome: str) -> str:
    return (V4 / nome).read_text(encoding="utf-8")


def test_regiao_da_musica_nao_e_truncada_por_grade_de_markers():
    fluxo = _src("fluxo.js")
    assert "function fimBaseDaRegiao(arr, i, horizonte)" in fluxo
    assert "var fimBase = fimBaseDaRegiao(arr, i, horizonte);" in fluxo
    assert "if (!ehCamadaMarkers(arr[j])) { return Number(arr[j].primeiraBatida) || 0; }" in fluxo
    # o jeito antigo (próxima camada, seja ela qual for) não pode voltar
    assert "arr[i + 1].primeiraBatida : (ini + horizonte)" not in fluxo


def test_acoes_nos_markers_do_editor_nao_replantam_a_grade_da_musica():
    fluxo = _src("fluxo.js")
    assert "async function reconstruirTudo(opcoes)" in fluxo
    assert 'if (apenas && !apenas[String(regs[i].cam.id)]) { continue; }' in fluxo
    assert "projetoTrabalho, true, { apenasEsta: true });" in fluxo, \
        "aplicarMarkersDaFatiaSom precisa limitar o replantio à própria camada"


def test_analisar_guarda_a_grade_sem_plantar_e_usar_markers_da_batida_planta():
    fluxo = _src("fluxo.js")
    grade = _src("grade.js")
    musica = _src("produzir-musica.js")
    # wp5e (26/08) SOBRESCREVE o WP2: o modo «manter» não replanta NEM quando as
    # guias já estão na régua — guardar a grade nunca mexe na timeline. A
    # sincronia virou gesto explícito («recolocar as guias»), e o card sabe que
    # ela está pendente comparando a assinatura carimbada no plantio.
    assert 'if (modo === "manter") {' in fluxo
    assert 'if (modo === "manter" && realizacaoDaCamada' not in fluxo,         "«manter» não pode ter mais um ramo que cai no gerarGrid"
    assert 'definirRealizacao(regs[i].cam, "needs_replant", mont.sequenceId);' in fluxo
    assert "function assinaturaGrade(cam)" in fluxo
    assert "assinaturaGrade: assinaturaGrade" in fluxo
    assert "realizacao.grid = assinaturaGrade" in fluxo
    assert "function guiasDesatualizadas(cam)" in musica
    # wp5h: o alarme virou a DICA única do card (uma linha, com a saída ao lado)
    assert "A grade mudou — as guias na régua são da leitura anterior." in musica
    assert 'undefined, { modo: "manter" });' in grade, "o assistente da grade aplica em modo manter"
    # wp5e (26/08, spec §«Decisão do dono — wp5e, onde os markers nascem»):
    # o passo 3 do modal virou «Guardar» e o botão é só «Guardar a grade» — o
    # «na sequência» prometia régua, e o modal não encosta na régua.
    assert "Guardar a grade" in grade
    assert "Guardar a grade na sequência" not in grade
    assert "analisar não planta marker nenhum" in grade
    assert "recolocarGrade: async function (camadaId)" in fluxo
    assert 'var r = await reconstruirTudo({ apenas: [cam.id], modo: "plantar" });' in fluxo
    # wp5e: o botão SOLTO «Usar markers da batida» saiu do card. O plantio
    # continua sendo o mesmo gesto único, agora atrás de «Automático, na
    # batida» em «Onde os cortes vão cair?» (e do «recolocar as guias»).
    assert '"Usar markers da batida"' not in musica
    # wp5h: o chip encurtou («Cortes» é o rótulo da linha), a porta é a mesma
    assert '"🎼 na batida"' in musica
    assert "function colocarGuiasDaBatida()" in musica
    assert '"recolocar as guias"' in musica
    assert "VIBE.fluxoGrade.recolocarGrade(str(camId))" in musica
    assert '{ modo: "manter", apenasEsta: true })' in musica, "marcar drop não replanta a grade inteira"


def test_leitura_dos_markers_do_editor_ignora_as_guias_do_plugin():
    fluxo = _src("fluxo.js")
    assert "async function lerCortesDoEditor(sequenceId)" in fluxo
    assert fluxo.count("await lerCortesDoEditor(") == 2, "os dois pontos que liam a régua inteira"
    assert 'evalJsx("editarLerMarkers",' not in fluxo, "nenhuma leitura crua sobrou no fluxo"
    assert "p && p.semGuias ? p.semGuias(todos) : todos" in fluxo


def test_assinatura_da_trilha_tem_um_formato_so():
    fluxo = _src("fluxo.js")
    som = _src("som.js")
    assert "function marcaHostNormalizada(marca)" in fluxo
    assert "marcaDaTrilhaHost(trilhaAgora) !== marcaHostNormalizada(trilhaMem.marcaHost)" in fluxo
    assert "VIBE.fluxoTrilha.marcaDaTrilhaHost(host)" in som
    assert "marcaHost: JSON.stringify((host || {}).clipes || [])" not in som


def test_grade_com_menos_de_dois_vaos_nunca_e_plantada_ok():
    fluxo = _src("fluxo.js")
    assert 'var estadoRealizacao = (!g.n || Number(g.n) < 3) ? "needs_replant" :' in fluxo


def test_guias_do_plugin_fora_da_regua_marcam_a_grade_e_nao_apagam_nada_do_editor():
    fluxo = _src("fluxo.js")
    som = _src("som.js")
    assert "marcarGuiasForaDaRegua: function (sequenceId)" in fluxo
    assert 'mudou = definirRealizacao(cams[i], "needs_replant", seq) || mudou;' in fluxo
    assert "VIBE.fluxoGrade.marcarGuiasForaDaRegua(ctx.sequenceID)" in som
    assert "editarApagarMarkersLote" not in som, "o painel não apaga mais a régua inteira"
    assert re.search(r'function apagarMeusMarkers\(\)', som)
    assert re.search(r'function apagarGuiasDoPlugin\(\)', som)
