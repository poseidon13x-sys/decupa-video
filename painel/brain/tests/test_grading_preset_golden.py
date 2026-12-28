"""O bloco de preset que o Premiere ACEITA — e o lugar onde ele tem que entrar.

A/B ao vivo em 26/08/2026 (Premiere 26.3.2, reiniciado a cada passo): o bloco do
registrador de 07/08 carregou (`getAllLumetriPresetsList()` = 328, os 3 nossos);
o bloco de hoje, no MESMO arquivo, nao carregou (325, zero nossos) e
`applyLumetriPreset` devolvia false.

A bissecao mostrou que o BLOCO nunca foi o problema: ele e byte-identico ao de
07/08 fora `<Name>` e `<PresetUID>`. O que mudou foi o LUGAR. Quando a busca
semantica por `PresetsBin>1` entrou, ela passou a ganhar da ancora — e esse
marcador esta na RAIZ da arvore ("Predefinicoes", ObjectID 3), que so tem PASTAS
dentro. A raiz do preset ficava solta na raiz: presente no arquivo, invisivel
para o Premiere.
"""
from pathlib import Path, PureWindowsPath

from brain.cor import grading_presets

RAIZ = Path(__file__).resolve().parents[2]
GOLDEN = RAIZ / "brain/tests/fixtures/grading-preset-golden-2026-08-07.xml"
# o mesmo caminho ficticio com que a fixture foi gerada: o .cube entra no bloco
# como base64 do caminho, entao ele precisa ser fixo para o teste nao depender da
# maquina
CUBE = PureWindowsPath(r"C:/DECUPA/extension-vibe/assets/luts/look-exemplo-33.cube")
BASE_ID = 40000


def _sem_identidade(texto: str) -> str:
    """Tira o que PODE variar: o nome do preset e o UID derivado dele."""
    import re

    texto = re.sub(r"<Name>(?:VIBE|DECUPA\.VIDEO) - ([^<]*)</Name>",
                   r"<Name>LOOK:\1</Name>", texto)
    return re.sub(
        r"<MZ\.EffectPresets\.PresetUID>[0-9a-f-]+</MZ\.EffectPresets\.PresetUID>",
        "<MZ.EffectPresets.PresetUID>UID</MZ.EffectPresets.PresetUID>", texto)


def _ler(caminho: Path) -> str:
    with open(caminho, encoding="utf-8", newline="") as f:
        return f.read()


def test_o_bloco_de_hoje_e_byte_identico_ao_que_o_premiere_aceitou():
    golden = _ler(GOLDEN)
    hoje = grading_presets.fabricar(grading_presets.Look(CUBE), BASE_ID)

    assert _sem_identidade(hoje) == _sem_identidade(golden), (
        "o bloco divergiu do unico formato que o Premiere provadamente carrega"
    )


def test_o_molde_nao_pode_perder_os_espacos_finais_de_novo():
    """10/08 (66236d0c) limpou 50 espacos finais e o `\t` do fim do molde.

    Nao foi isso que quebrou (o A/B provou que o lugar era a causa), mas o molde
    e um arquivo COPIADO byte a byte de um preset de fabrica: mexer nele por
    estetica e apostar contra um parser que ja recusa ate comentario XML.
    """
    bruto = (RAIZ / "brain/cor/molde_preset_lumetri.xml").read_bytes()

    assert bruto.count(b" \n") == 50, "os espacos finais do preset de fabrica sumiram"
    assert bruto.endswith(b">\n\t"), "o molde termina com tabulacao, sem quebra final"
    assert b"\r\n" not in bruto


# ---------------------------------------------------------------- o LUGAR
_RAIZ_DA_ARVORE = """\
<BinTreeItem ObjectID="3" ClassID="x" Version="1">
\t<HandlerEffects.EffectItemTree.PresetsBin>1</HandlerEffects.EffectItemTree.PresetsBin>
\t<Items Version="1">
\t\t<Item Index="0" ObjectRef="5"/>
\t</Items>
\t<Name>Predefinicoes</Name>
</BinTreeItem>
"""
_PASTA_COM_PRESETS = """\
<BinTreeItem ObjectID="723" ClassID="x" Version="1">
\t<Items Version="1">
\t\t<Item Index="0" ObjectRef="725"/>
\t\t<Item Index="1" ObjectRef="1133"/>
\t</Items>
\t<Name>Rolos de filme</Name>
</BinTreeItem>
"""
_PASTA_VAZIA = """\
<BinTreeItem ObjectID="5" ClassID="x" Version="1">
\t<Items Version="1">
\t</Items>
\t<Name>Predefinicoes de Lumetri</Name>
</BinTreeItem>
"""
_PRESETS = (
    '<TreeItem ObjectID="725"><Name>Fuji</Name></TreeItem>\n'
    '<TreeItem ObjectID="1133"><Name>Kodak</Name></TreeItem>\n'
)
ARVORE = ("<PremiereData Version=\"3\">\n" + _RAIZ_DA_ARVORE + _PASTA_VAZIA
          + _PASTA_COM_PRESETS + _PRESETS + "</PremiereData>\n")


def test_a_raiz_do_preset_entra_na_pasta_dos_presets_nao_na_raiz_da_arvore():
    novo = grading_presets._inserir_referencias(ARVORE, [40000])

    pasta = novo[novo.index('ObjectID="723"'):novo.index("</BinTreeItem>", novo.index('ObjectID="723"'))]
    raiz = novo[novo.index('ObjectID="3"'):novo.index("</BinTreeItem>", novo.index('ObjectID="3"'))]
    assert '<Item Index="2" ObjectRef="40000"/>' in pasta, (
        "o preset tem que ficar ao lado dos presets de fabrica"
    )
    assert "40000" not in raiz, (
        "solto na raiz da arvore o preset existe no arquivo e some da lista do Premiere"
    )


def test_a_pasta_escolhida_e_a_do_preset_que_serviu_de_molde():
    assert grading_presets.MOLDE_IRMAO == 1133
    bin_match = grading_presets._bin_dos_presets(ARVORE)

    assert bin_match is not None
    assert 'ObjectID="723"' in bin_match.group(0)


def test_arquivo_sem_a_ancora_do_molde_cai_na_pasta_com_mais_presets():
    sem_ancora = ARVORE.replace('<Item Index="1" ObjectRef="1133"/>',
                                '<Item Index="1" ObjectRef="725"/>')
    bin_match = grading_presets._bin_dos_presets(sem_ancora)

    assert bin_match is not None
    assert 'ObjectID="723"' in bin_match.group(0), "nunca a raiz, que so tem pastas"


def test_arvore_sem_preset_nenhum_ainda_cai_na_pasta_marcada_pelo_premiere():
    vazia = ("<PremiereData Version=\"3\">\n" + _RAIZ_DA_ARVORE + _PASTA_VAZIA
             + "</PremiereData>\n")
    bin_match = grading_presets._bin_dos_presets(vazia)

    assert bin_match is not None
    assert 'ObjectID="3"' in bin_match.group(0)
