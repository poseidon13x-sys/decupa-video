import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MODULO = ROOT / "extension-vibe" / "js" / "v4" / "diretor-snapshot.js"
V4 = MODULO.parent


def _fonte():
    return MODULO.read_text(encoding="utf-8")


def test_diretor_snapshot_e_es5_estrito():
    src = _fonte()
    assert '"use strict"' in src
    for proibido in (r"\blet\s", r"\bconst\s", r"=>", r"\bclass\s"):
        assert not re.search(proibido, src), proibido
    assert "VIBE.diretorSnapshot" in src


def test_diretor_snapshot_contrato_de_campos():
    src = _fonte()
    campos = re.search(r"CAMPOS\s*=\s*\[(.*?)\]", src, re.S)
    assert campos, "CAMPOS precisa declarar o contrato do snapshot"
    assert re.findall(r'"([a-zA-Z]+)"', campos.group(1)) == [
        "sequenceId", "fonte", "origem", "musica", "markers", "ordem", "receita",
        "ousadia", "efeitos", "fala", "pedido", "acabamento", "qualidade", "destino",
    ]
    for trecho in ("origemInicialDiretor(", "diretorConfigAtual(",
                   "VIBE.diretorArgs.montar(", "salvarOrigemCortes(",
                   "salvarRascunhoDiretor("):
        assert trecho in src


def test_telas_nao_leem_origem_legada_fora_da_migracao():
    permitidos = {"fluxo.js", "project-store.js", "diretor-snapshot.js"}
    achados = []
    for arquivo in V4.glob("*.js"):
        if arquivo.name in permitidos:
            continue
        src = arquivo.read_text(encoding="utf-8")
        for numero, linha in enumerate(src.splitlines(), 1):
            if "diretorCutOrigin" in linha and not linha.lstrip().startswith("//"):
                achados.append(f"{arquivo.name}:{numero}: {linha.strip()}")
    assert not achados, "leituras/escritas legadas fora da migração:\n" + "\n".join(achados)
