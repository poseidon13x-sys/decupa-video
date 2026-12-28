from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
NAV_JS = RAIZ / "extension-vibe" / "js" / "v4" / "nav.js"


def test_titulo_da_ferramenta_usa_nome_real_da_ferramenta():
    codigo = NAV_JS.read_text(encoding="utf-8")

    assert 'cab.appendChild(ui.h("h2", "gen-tool-titulo", ferr.nome));' in codigo
    assert 'cab.appendChild(ui.h("h2", "gen-tool-titulo", "Gerar transição IA"));' not in codigo
