"""Contrato comercial da biblioteca instalada de Transições."""

from __future__ import annotations

import json
import re
import hashlib
import shutil
from pathlib import Path, PurePosixPath

import pytest


RAIZ = Path(__file__).resolve().parents[2]
PORTAS_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portas.js"
TRANSICOES = RAIZ / "transicoes"
CATALOGO = TRANSICOES / "catalogo_transicoes.json"

QUANTIDADES = {"overlays": 7, "thumbs": 7, "sfx": 24}
MARCAS_PROIBIDAS = ("artgrid", "vibe", "decupa.ai")

def _catalogo() -> dict:
    return json.loads(CATALOGO.read_text(encoding="utf-8-sig"))


def _relativo_seguro(valor: str) -> bool:
    caminho = PurePosixPath(valor)
    return (
        isinstance(valor, str)
        and bool(valor)
        and "\\" not in valor
        and not valor.startswith("/")
        and not re.match(r"^[A-Za-z]:[/\\]", valor)
        and ".." not in caminho.parts
        and not caminho.is_absolute()
    )


@pytest.fixture(scope="module")
def biblioteca_no_disco(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A raiz da biblioteca de Transições que as conferências de disco leem.

    A mídia pesada mora em `transicoes/lib` e fica FORA do repositório por
    desenho (.gitignore, linha "transicoes/lib/": "biblioteca audiovisual e
    instalada separadamente; catalogo/thumbs ficam no git"). Ela chega na
    máquina do editor como componente remoto, pelo instalador. Num checkout
    limpo esses arquivos simplesmente não existem — e as conferências abaixo
    passariam a acusar ausência de megabytes em vez de defeito de contrato,
    que é o que elas existem para vigiar.

    Então: se a biblioteca real está instalada, é ela que responde (a
    vigilância continua caindo sobre os bytes de verdade). Se não está, o
    disco é FINGIDO — o que o repositório versiona (o catálogo e as 77
    miniaturas) é copiado como está, e só a mídia ausente é materializada,
    vazia, a partir do próprio catálogo. O que se vigia segue igual: catálogo
    íntegro, caminhos portáteis, uma referência por arquivo, nada de mídia
    sobrando e nenhuma identidade de terceiro.
    """
    if (TRANSICOES / "lib").is_dir():
        return TRANSICOES

    raiz = tmp_path_factory.mktemp("transicoes-fingida")
    for caminho in TRANSICOES.rglob("*"):
        if caminho.is_file():
            destino = raiz / caminho.relative_to(TRANSICOES)
            destino.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(caminho, destino)

    catalogo = _catalogo()
    for item in [*catalogo.get("overlays", []), *catalogo.get("sfx", [])]:
        relativo = item.get("file")
        # Caminho torto não é materializado: quem denuncia isso é o teste
        # (_relativo_seguro), não a fixture escrevendo fora do diretório
        # temporário porque o catálogo mandou.
        if not isinstance(relativo, str) or not _relativo_seguro(relativo):
            continue
        destino = raiz / PurePosixPath(relativo)
        destino.parent.mkdir(parents=True, exist_ok=True)
        if not destino.exists():
            destino.write_bytes(b"")
    return raiz


def test_catalogo_de_transicoes_vem_da_raiz_configurada():
    codigo = PORTAS_JS.read_text(encoding="utf-8")

    assert 'cfg.PROJECT + "/transicoes/catalogo_transicoes.json"' in codigo
    assert "C:/Users/" not in codigo


def test_biblioteca_instalada_tem_a_selecao_proprietaria_exata(biblioteca_no_disco: Path):
    catalogo = _catalogo()

    assert set(catalogo) == {"overlays", "sfx"}
    assert len(catalogo["overlays"]) == QUANTIDADES["overlays"]
    assert len(catalogo["sfx"]) == QUANTIDADES["sfx"]
    assert len(list((biblioteca_no_disco / "lib" / "overlays").glob("*.mp4"))) == QUANTIDADES["overlays"]
    assert len(list((biblioteca_no_disco / "thumbs").glob("*.jpg"))) == QUANTIDADES["thumbs"]
    assert len(list((biblioteca_no_disco / "lib" / "sfx").glob("*.wav"))) == QUANTIDADES["sfx"]


def test_catalogo_proprietario_tem_campos_paths_e_arquivos_validos(biblioteca_no_disco: Path):
    catalogo = _catalogo()
    ids: set[str] = set()
    referencias: set[str] = set()

    for item in catalogo["overlays"]:
        assert {"id", "file", "thumb", "dur", "tags", "w", "h", "licenca"} <= set(item)
        assert item["licenca"] == "propria"
        assert item["id"].casefold() not in ids
        ids.add(item["id"].casefold())
        for campo, prefixo, extensao in (
            ("file", "lib/overlays/", ".mp4"),
            ("thumb", "thumbs/", ".jpg"),
        ):
            relativo = item[campo]
            assert _relativo_seguro(relativo)
            assert relativo.startswith(prefixo) and relativo.endswith(extensao)
            assert relativo not in referencias
            referencias.add(relativo)
            assert (biblioteca_no_disco / PurePosixPath(relativo)).is_file()

    for item in catalogo["sfx"]:
        assert {"id", "file", "dur", "categoria", "grupo", "attack", "desc", "licenca"} <= set(item)
        assert item["licenca"] == "propria"
        assert item["grupo"] == "transicao"
        assert item["categoria"] in {"whoosh", "impacto", "click", "riser"}
        assert item["id"].casefold() not in ids
        ids.add(item["id"].casefold())
        relativo = item["file"]
        assert _relativo_seguro(relativo)
        assert relativo.startswith("lib/sfx/") and relativo.endswith(".wav")
        assert relativo not in referencias
        referencias.add(relativo)
        assert (biblioteca_no_disco / PurePosixPath(relativo)).is_file()

    assert len(referencias) == sum(QUANTIDADES.values())






def test_nao_ha_midia_extra_ou_identidade_terceira_na_biblioteca_ativa(
    biblioteca_no_disco: Path,
):
    catalogo = _catalogo()
    texto = json.dumps(catalogo, ensure_ascii=False).casefold()
    assert all(marca not in texto for marca in MARCAS_PROIBIDAS)

    arquivos = {
        relativo
        for relativo in (
            caminho.relative_to(biblioteca_no_disco).as_posix()
            for caminho in biblioteca_no_disco.rglob("*")
            if caminho.is_file()
        )
        if relativo != CATALOGO.name
    }
    referenciados = {
        valor
        for item in [*catalogo["overlays"], *catalogo["sfx"]]
        for valor in (item.get("file"), item.get("thumb"))
        if valor
    }
    assert arquivos == referenciados
