"""Tarefa 19 (Lote F, dieta do instalador): funcionalidades que dependem dos
componentes remotos (Narrativa e transições) precisam checar o estado real
(VIBE.componentesRemotos, Tarefa 17) e mostrar um CTA — nunca deixar o
processo estourar um erro genérico de "spawn ENOENT" ou seguir com um
catálogo ausente.

Call-sites reais confirmados por leitura de código antes de implementar
(nenhum em narracao.js/fala.js, ao contrário do palpite do rascunho do
plano -- esses dois usam ElevenLabs, um serviço em nuvem, sem dependência
do runtime Narrativa local):

- fluxo.js `rodarDecupagem(tipo, ...)`, ramo `tipo === "fala"` -- decupagem
  por fala roda `brain/narrativa/pipeline_narrativa.py` com `{venv:true}`.
- fluxo.js `transcreverVozPedido` -- transcreve o pedido de voz do Diretor
  IA via `brain/narrativa/transcrever_pedido_cli.py` com `{venv:true}`.
- fluxo.js botão "Transcrever/adotar" da timeline de fala -- roda
  `pipeline_narrativa.py --speech-layer-out` com `{venv:true}`.
- livre.js `_dsRodarEtapasOpcionais`, ramo `escolha.fazer_fala` -- mesma
  `pipeline_narrativa.py` com `{venv:true}`, disparada pela Decupagem
  Seletiva.
- portas.js `VIBE.acoes.transicoes.rodar` -- usa o catálogo de transições
  proprietárias (agora um componente remoto, D7 do plano).
"""

from __future__ import annotations

from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO_JS = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
PORTAS_JS = ROOT / "extension-vibe" / "js" / "v4" / "portas.js"


def test_decupagem_por_fala_exige_narrativa_antes_de_rodar_o_pipeline() -> None:
    source = FLUXO_JS.read_text(encoding="utf-8")
    inicio = source.index('if (tipo === "fala") {')
    fim = source.index(
        'return ponte.rodarPython(ponte.BRAIN + "/narrativa/pipeline_narrativa.py"'
    )
    trecho = source[inicio:fim]
    assert "VIBE.componentesRemotos" in trecho
    assert "exigirNarrativa" in trecho
    assert "CANCELADO" in trecho


def test_transcricao_de_voz_pedido_exige_narrativa() -> None:
    source = FLUXO_JS.read_text(encoding="utf-8")
    inicio = source.index("function transcreverVozPedido(btnVoz) {")
    fim = source.index(
        'ponte.rodarPython(ponte.BRAIN + "/narrativa/transcrever_pedido_cli.py"'
    )
    trecho = source[inicio:fim]
    assert "VIBE.componentesRemotos" in trecho
    assert "exigirNarrativa" in trecho


def test_transcrever_adotar_fala_timeline_exige_narrativa() -> None:
    source = FLUXO_JS.read_text(encoding="utf-8")
    inicio = source.index('"Transcrever/adotar"')
    fim = source.index(
        '[entrada, pastaFala, "--ordem", "cronologica", "--speech-layer-out", saida]'
    )
    trecho = source[inicio:fim]
    assert "VIBE.componentesRemotos" in trecho
    assert "exigirNarrativa" in trecho


def test_decupagem_seletiva_fala_acervo_exige_narrativa() -> None:
    source = LIVRE_JS.read_text(encoding="utf-8")
    inicio = source.index("if (escolha.fazer_fala) {")
    # a função helper _dsArgsFalaAcervo é DEFINIDA antes deste ramo e só é
    # CHAMADA aqui -- procura a chamada a partir de `inicio`, não a primeira
    # ocorrência do nome no arquivo (que seria a definição, antes do ramo).
    fim = source.index("_dsArgsFalaAcervo(manifestPath, pasta, acervoPath)", inicio)
    trecho = source[inicio:fim]
    assert "VIBE.componentesRemotos" in trecho
    assert "exigirNarrativa" in trecho


def test_acao_transicoes_exige_o_componente_remoto_de_transicoes() -> None:
    source = PORTAS_JS.read_text(encoding="utf-8")
    inicio = source.index("VIBE.acoes.transicoes = {")
    # "var mem = memTr();" também aparece em outra ação mais acima no
    # arquivo -- procura a partir de `inicio`, não a primeira do arquivo.
    fim = source.index("var mem = memTr();", inicio)
    trecho = source[inicio:fim]
    assert "VIBE.componentesRemotos" in trecho
    assert "exigirTransicoes" in trecho
