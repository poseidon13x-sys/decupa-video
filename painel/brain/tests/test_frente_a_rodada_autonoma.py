# -*- coding: utf-8 -*-
"""Regressoes da Frente A da rodada autonoma (R7 + primeiro clique)."""
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FLUXO = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PORTAO = RAIZ / "extension-vibe" / "js" / "v4" / "portao.js"


def _fluxo():
    return FLUXO.read_text(encoding="utf-8")


def _rodar_diretor():
    src = _fluxo()
    inicio = src.index("async function rodarDiretor")
    fim = src.index("// ================================================================\n  //  ESTAÇÃO 3", inicio)
    return src[inicio:fim]


def test_a1_primeiro_clique_trava_e_avisa_antes_do_primeiro_await():
    """O segundo clique do mesmo tick nao atravessa nenhum pre-voo assincrono."""
    corpo = _rodar_diretor()
    primeiro_await = corpo.index("await ")

    assert corpo.index("if (mont.montando) { return; }") < primeiro_await
    assert corpo.index("mont.montando = true;") < primeiro_await
    assert corpo.index("runner.running(true);") < primeiro_await
    assert corpo.index('"Preparando montagem..."') < primeiro_await


def test_a1_erro_ou_cancelamento_sempre_libera_a_trava():
    """Pre-voo recusado e fim/cancelamento do job devolvem o botao ao editor."""
    corpo = _rodar_diretor()

    assert "var entregouParaFila = false;" in corpo
    assert "if (!entregouParaFila)" in corpo
    assert corpo.count("mont.montando = false;") >= 2


def test_a2_portao_so_chama_de_feita_a_grade_realizada():
    """Receita salva e' recuperavel, mas nao prova markers na timeline."""
    js = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window: {VIBE: {}}, Promise, setTimeout, JSON, Array, Number, String, Math, Date};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const d = contexto.window.VIBE.portao.derivarFeitas;
const setup = {concluido: true, origem: {binNodeId: "b1"}};
assert.strictEqual(d({setup: setup, camadas: [{id: "c1"}]}, {}).montar, false);
assert.strictEqual(d({setup: setup, camadas: [{id: "c1", realizacao: {estado: "needs_replant"}}]}, {}).montar, false);
assert.strictEqual(d({setup: setup, camadas: [{id: "c1", realizacao: {estado: "realized", sequenceId: "s1"}}]}, {}).montar, true);
assert.strictEqual(d({setup: setup}, {nav: {feitas: {montar: true}}}).montar, true);
"""
    subprocess.run(
        ["node", "-e", js, str(PORTAO)], cwd=RAIZ, check=True,
        capture_output=True, text=True,
    )


def test_a2_reconcilia_sem_apagar_a_receita_e_oferece_replantio_explicito():
    src = _fluxo()
    inicio = src.index("async function reconciliarGradesNaTimeline")
    fim = src.index("function renderCamadas", inicio)
    reconciliar = src[inicio:fim]

    assert '"needs_replant"' in reconciliar
    assert "definirRealizacao(cam, estadoRealizacao" in reconciliar
    assert "splice(" not in reconciliar
    assert "Recolocar a grade nesta timeline" in src
    assert 'data-btn=\'replantar\'' in src
    assert 'btn === "replantar"' in src


def test_a2_barra_regiao_degenerada_e_deduplica_antes_de_qualquer_jsx():
    src = _fluxo()
    gerar = src[src.index("async function gerarGrid"):src.index("function novoId")]
    reconstruir = src[src.index("async function reconstruirTudo"):src.index("function atualizarSelectDiretor")]
    plantar = src[src.index("async function plantarCamada"):src.index("async function aplicarCamada")]

    assert gerar.index("regiaoValida(r)") < gerar.index("limparGridEmLotes")
    assert reconstruir.index("regiaoValida(regs") < reconstruir.index("garantirEdicaoAtiva")
    assert "camadaNoMesmoInicio" in plantar
    assert "mesmoVinculoCamada" in plantar


def test_a2_vigia_nasce_depois_da_baseline_e_fica_na_sequence_id():
    src = _fluxo()
    entrada = src[src.index("VIBE.estacoes.montar"):src.index("VIBE.fluxoGrade")]
    abertura = entrada[:entrada.index("async function aplicarMarkersDaFatiaSom")]
    vigia = src[src.index("async function vigiar"):src.index("// ---- Diretor IA")]

    assert entrada.index('abrirSomenteLeitura("Abrir Diretor IA")') < entrada.index("reconciliarGradesNaTimeline")
    assert "garantirEdicaoAtiva" not in abertura
    assert "ponte.ativarSeq" not in abertura
    assert entrada.index("reconciliarGradesNaTimeline") < entrada.index("sincronizarAncoras")
    assert entrada.index("sincronizarAncoras") < entrada.index("iniciarVigia")
    assert "sequenceId" in entrada
    assert vigia.index("vigiaContinuaNaSequencia") < vigia.index('evalJsx("editarVigiaCamadas"')
