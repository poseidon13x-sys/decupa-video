"""Contrato do caminho real Diretor -> partitura -> JSX de efeitos."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FLUXO = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_fluxo_js_sintaxe_valida():
    subprocess.run(["node", "--check", str(FLUXO)], cwd=RAIZ, check=True,
                   capture_output=True, text=True)


def test_diretor_aplica_clips_antes_dos_efeitos_e_expoe_partitura():
    js = FLUXO.read_text(encoding="utf-8")
    pos_clips = js.index("await aplicarClipsResolvendoMidias")
    pos_ativa = js.index("await ponte.ativarSeq", pos_clips)
    pos_fx = js.index("aplicarEfeitosDiretor", pos_ativa)
    assert pos_clips < pos_ativa < pos_fx
    assert 'efeitos: { ligado: !!(d.efeitos && d.efeitos.ligado),' in js
    assert 'permitidos: (d.efeitos && d.efeitos.permitidos) || [] },' in js
    import pathlib
    gerador = (pathlib.Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4"
               / "diretor-args.js").read_text(encoding="utf-8")
    assert '"--efeitos", efeitos.ligado === true ? "1" : "0",' in gerador
    assert '"--efeitos-permitidos", lista(efeitos.permitidos).map(str).join(","));' in gerador
    assert 'ponte.JSX + "/efeitos.jsx"' in js
    assert "function revisarEfeitosDiretor" in js
    assert "fx.ativo = false" in js
    assert 'env.fs.writeFileSync(path, JSON.stringify(plano' in js
    assert "_fxDiretorAgregar(resumo, rr)" in js
    assert "resumo.residuos += residuos" in js
    assert "resumo.avisos.push(aviso)" in js
    assert "var alertaFx = _fxDiretorAlerta(resFx)" in js
    assert 'ui.toast(alertaFx, "info")' in js
