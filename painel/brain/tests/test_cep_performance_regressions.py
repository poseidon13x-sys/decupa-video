"""Regressoes de desempenho das pontes sincronas CEP -> Premiere."""

import json
from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"
PROXIES = ROOT / "jsx" / "proxies.jsx"
CRIAR = ROOT / "jsx" / "criar_sequencia.jsx"
EDITAR = ROOT / "jsx" / "editar.jsx"
LIVRE = ROOT / "jsx" / "livre.jsx"
EFEITOS = ROOT / "jsx" / "efeitos.jsx"
COLETAR = ROOT / "jsx" / "coletar.jsx"
TAKES = ROOT / "jsx" / "takes.jsx"
BENCH = Path(__file__).with_name("cep_performance_benchmark.js")


def texto(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def trecho(source: str, inicio: str, fim: str) -> str:
    return source[source.index(inicio) : source.index(fim, source.index(inicio))]


def test_proxy_usa_uma_passagem_e_nao_reconsulta_clipes_prontos():
    proc = subprocess.run(
        ["node", str(BENCH), "266"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    medido = json.loads(proc.stdout)

    assert medido["payload"]["total"] == 266
    assert medido["payload"]["comProxy"] == 266
    assert medido["calls"] == {"media": 266, "proxy": 266, "can": 0}
    assert medido["totalChamadas"] == 532


def test_vigia_de_proxy_reconsulta_somente_os_pendentes_do_inventario():
    proc = subprocess.run(
        ["node", str(BENCH), "266", "200"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    medido = json.loads(proc.stdout)

    assert medido["payload"]["comProxy"] == 200
    assert medido["payload"]["semProxy"] == 66
    assert medido["repeatPayload"]["comProxy"] == 266
    assert medido["repeatCalls"] == {"media": 0, "proxy": 66, "can": 0}


def test_wizard_reaproveita_snapshot_e_so_mostra_botao_quando_falta_proxy():
    fluxo = texto(FLUXO)
    wizard = trecho(fluxo, "function wizPasso3", "function fmtDoSetup")
    rede = trecho(fluxo, "function redeProxies", "function _redeProxies")

    assert "statusProxiesWizard(wiz.scan)" in wizard
    assert "cardProx.appendChild(statusProxEl)" in wizard
    assert 'statusProx.estado !== "pronto"' in wizard
    assert "ponte.proxies.varrer(wiz.bin.nodeId, false)" in wizard
    assert "ponte.proxies.varrer(wiz.bin.nodeId, true)" not in wizard
    assert "ponte.proxies.varrer" not in rede


def test_scan_de_material_semeia_o_cache_compartilhado_de_proxies():
    criar = texto(CRIAR)
    scan = trecho(criar, "function scanMaterialBin", "function importarPastaParaBin")

    assert "$.global._pxInventarioCache" in scan
    assert "_csProjetoChave()" in scan
    assert "mediaPath" in scan


def test_vigia_de_musica_so_le_caminho_quando_a_chave_exige():
    editar = texto(EDITAR)
    vigia = trecho(editar, "function editarVigiaCamadas", "/* ---------------- DUMP")

    assert "querNode" in vigia
    assert "querPath" in vigia
    assert "if (precisaCaminho)" in vigia
    assert "if (faltam <= 0) { break; }" in vigia


def test_montagem_do_diretor_indexa_midias_uma_vez_por_lote():
    criar = texto(CRIAR)
    aplicar = trecho(criar, "function criarAplicarClips", "/* Fail-safe do pos-aplicador")

    assert "var indiceMidias = _indexarMidiasProjeto();" in aplicar
    assert "_itemPorMedia(String(c.orig), indiceMidias)" in aplicar


def test_preenchimentos_indexam_projeto_e_ocupacao_uma_vez():
    editar = texto(EDITAR)
    inserir = trecho(editar, "function editarInserirClipes(", "function editarInserirClipesNaTrack")
    preencher = trecho(editar, "function editarInserirClipesNaTrack", "function editarAplicarKeyframesVolume")

    assert "var sessaoMidia = midiaCriarSessao()" in inserir
    assert "_acharOuImportar(it.path, sessaoMidia)" in inserir
    assert "var sessaoMidia = midiaCriarSessao()" in preencher
    assert "var ocupacao = _indexarOcupacaoVideo(seq);" in preencher
    assert "_acharOuImportar(it.path, sessaoMidia)" in preencher


def test_operacoes_de_batida_indexam_tracks_antes_do_lote():
    livre = texto(LIVRE)
    mover = trecho(livre, "function livreMoverClipesBatida", "/* ------------------------------------------------------------------ CORTE")
    cortar = trecho(livre, "function livreCortarClipesBatida", "/* ------------------------------------------------------------------ DECUPAR")

    assert "var indice = _lvIndexarVideo(seq);" in mover
    assert "_lvClipeIndexado(indice" in mover
    assert "var indice = _lvIndexarVideo(seq);" in cortar
    assert "_lvLimitesIndexados(indice" in cortar


def test_limpeza_de_efeitos_indexa_usos_uma_vez_por_varredura():
    efeitos = texto(EFEITOS)
    limpar = trecho(efeitos, "function _fxCleanAutoBin", "function _fxTrackFree")

    assert "var usados = _fxUsedNodeIds();" in limpar
    assert "_fxProjectItemUsed(owned[i], usados)" in limpar
    assert "_fxDeleteProjectItem(owned[i], usados)" in limpar


def test_bins_sao_agregadas_em_uma_unica_arvore_e_takes_usa_busca_nativa():
    criar = texto(CRIAR)
    listar = trecho(criar, "function listarBins", "function _csBinPorNodeId")
    takes = texto(TAKES)
    abrir = trecho(takes, "function takesAbrirNoSource", "function _takesAnexarProxy")

    assert "_csInventariarBins" in listar
    assert "_csBinWalk" not in listar
    assert "midiaResolver(path)" in abrir


def test_manifest_da_bin_para_na_bin_certa_e_nao_pergunta_canproxy_de_quem_ja_tem():
    coletar = texto(COLETAR)
    trecho_bin = trecho(coletar, "$.global.coletarManifestDaBin", "/*\n * importarDecupado")

    assert "function acharBin" in trecho_bin
    assert "var acc = []" not in trecho_bin
    assert "podeProxy: proxy ? true : _colPodeProxy(ch)" in trecho_bin
