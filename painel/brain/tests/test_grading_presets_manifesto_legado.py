"""Maquina que ja tinha os looks instalados pela versao ANTERIOR do produto.

Aquela versao gravava os presets com outro nome (`VIDEO - <look>`) e anotava as
raizes num manifesto proprio (`.video-manifest.json`) ao lado do arquivo do
Premiere. O `--instalar` de hoje procura a ancora do bin (`ObjectRef="1133"`
colado no `</Items>`) — e a instalacao antiga enfiou itens depois dela. Sem ler
o manifesto antigo, a remocao nao acontece, a ancora nao volta e a instalacao
morre com "nao achei o bin de looks no arquivo do Premiere": o editor fica sem
nenhum look novo.
"""
import json
from pathlib import Path

from brain.cor import grading_presets

SUFIXO_LEGADO = ".video-manifest.json"

# arquivo do Premiere reduzido ao que o instalador enxerga: um preset de fabrica,
# a ancora do bin (`ObjectRef="1133"` colado no `</Items>`) e o fecho do XML.
BASE = """<?xml version="1.0" encoding="UTF-8"?>
<PremiereData Version="3">
  <VideoFilterPreset ObjectID="1133"><Name>De fabrica</Name></VideoFilterPreset>
  <Bin ObjectID="2">
    <Items>
      <Item Index="7" ObjectRef="1133"/>
    </Items>
  </Bin>
</PremiereData>
"""

BASE_USUARIO = """<?xml version="1.0" encoding="UTF-8"?>
<PremiereData Version="3">
  <Tree ObjectRef="1"/>
  <BinTreeItem ObjectID="3">
    <Items Version="1">
      <Item Index="0" ObjectRef="5"/>
    </Items>
    <TreeItemBase>
      <Name>Presets</Name>
      <Node><Properties>
        <HandlerEffects.EffectItemTree.PresetsBin>1</HandlerEffects.EffectItemTree.PresetsBin>
      </Properties></Node>
    </TreeItemBase>
  </BinTreeItem>
  <TreeItem ObjectID="5"><Name>Preset pessoal existente</Name></TreeItem>
</PremiereData>
"""


def _cenario(tmp_path: Path) -> tuple[Path, Path]:
    alvo = tmp_path / "Lumetri Presets.prfpset"
    alvo.write_text(BASE, encoding="utf-8", newline="")
    luts = tmp_path / "luts"
    luts.mkdir()
    for nome in ("look-exemplo-33", "look-exemplo"):
        (luts / (nome + ".cube")).write_text("LUT_3D_SIZE 2\r\n", encoding="utf-8")
    return alvo, luts


def _manifesto_legado(alvo: Path) -> Path:
    return alvo.with_suffix(alvo.suffix + SUFIXO_LEGADO)


def _instalacao_da_versao_anterior(alvo: Path, luts: Path) -> list[str]:
    """Roda o MESMO instalador com as constantes da versao anterior."""
    prefixo, sufixo = grading_presets.PREFIXO, grading_presets.SUFIXO_MANIFESTO
    grading_presets.PREFIXO = "VIDEO - "
    grading_presets.SUFIXO_MANIFESTO = SUFIXO_LEGADO
    try:
        conteudo, nomes, raizes = grading_presets.instalar(
            alvo, grading_presets.looks(luts))
        alvo.write_text(conteudo, encoding="utf-8", newline="")
        grading_presets._manifesto(alvo).write_text(
            json.dumps({"raizes": raizes, "presets": nomes}), encoding="utf-8")
    finally:
        grading_presets.PREFIXO, grading_presets.SUFIXO_MANIFESTO = prefixo, sufixo
    return nomes


def _nomes_de_look(alvo: Path) -> list[str]:
    import re

    texto = alvo.read_text(encoding="utf-8")
    return sorted(n for n in re.findall(r"<Name>([^<]+)</Name>", texto) if " - " in n)


def test_instalar_por_cima_da_versao_anterior_troca_os_looks_sem_duplicar(tmp_path):
    alvo, luts = _cenario(tmp_path)
    antigos = _instalacao_da_versao_anterior(alvo, luts)
    assert antigos == ["VIDEO - look-exemplo-33", "VIDEO - look-exemplo"]

    conteudo, nomes, _ = grading_presets.instalar(alvo, grading_presets.looks(luts))
    alvo.write_text(conteudo, encoding="utf-8", newline="")

    assert nomes == ["DECUPA.VIDEO - look-exemplo-33", "DECUPA.VIDEO - look-exemplo"]
    assert _nomes_de_look(alvo) == [
        "DECUPA.VIDEO - look-exemplo", "DECUPA.VIDEO - look-exemplo-33"
    ], "o look antigo tem que sair; dois nomes para o mesmo .cube confundem o editor"


def test_instalar_apaga_o_manifesto_antigo_so_depois_de_escrever(tmp_path, monkeypatch):
    alvo, luts = _cenario(tmp_path)
    _instalacao_da_versao_anterior(alvo, luts)
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [alvo])

    assert grading_presets.main(["--instalar", "--pasta", str(luts)]) == 0

    assert grading_presets._manifesto(alvo).exists(), "o manifesto de hoje e a fonte unica"
    assert not _manifesto_legado(alvo).exists(), "o manifesto antigo virou lixo confuso"
    assert _nomes_de_look(alvo) == [
        "DECUPA.VIDEO - look-exemplo", "DECUPA.VIDEO - look-exemplo-33"
    ]


def test_desinstalar_tira_tambem_os_looks_da_versao_anterior(tmp_path, monkeypatch):
    alvo, luts = _cenario(tmp_path)
    _instalacao_da_versao_anterior(alvo, luts)
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [alvo])

    assert grading_presets.main(["--desinstalar", "--pasta", str(luts)]) == 0

    assert _nomes_de_look(alvo) == []
    assert not _manifesto_legado(alvo).exists()


def test_manifesto_antigo_apontando_para_o_nada_nao_atrapalha(tmp_path, monkeypatch):
    """Premiere atualizado troca o arquivo inteiro e o manifesto antigo fica orfao."""
    alvo, luts = _cenario(tmp_path)
    _manifesto_legado(alvo).write_text(
        json.dumps({"raizes": [99000, 99001], "presets": ["VIDEO - sumiu"]}),
        encoding="utf-8")
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [alvo])

    assert grading_presets.main(["--instalar", "--pasta", str(luts)]) == 0

    assert _nomes_de_look(alvo) == [
        "DECUPA.VIDEO - look-exemplo", "DECUPA.VIDEO - look-exemplo-33"
    ]
    assert "De fabrica" in alvo.read_text(encoding="utf-8"), \
        "raiz fantasma nao pode levar preset de fabrica junto"


def test_instala_no_arquivo_de_presets_do_usuario_sem_mexer_no_preset_existente(tmp_path):
    alvo, luts = _cenario(tmp_path)
    alvo.write_text(BASE_USUARIO, encoding="utf-8", newline="")

    conteudo, nomes, raizes = grading_presets.instalar(
        alvo, grading_presets.looks(luts)
    )

    assert nomes == ["DECUPA.VIDEO - look-exemplo-33", "DECUPA.VIDEO - look-exemplo"]
    assert "Preset pessoal existente" in conteudo
    assert '<Item Index="1" ObjectRef="' + str(raizes[0]) + '"/>' in conteudo
    assert '<Item Index="2" ObjectRef="' + str(raizes[1]) + '"/>' in conteudo
    assert conteudo.count("DECUPA.VIDEO - ") == 2
