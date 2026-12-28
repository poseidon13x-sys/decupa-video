"""WP4b (26/08/2026) — a bin do Premiere como material de verdade.

O card PROXY confere por PASTA (--proxies-camera <pasta>); uma bin não mora
numa pasta, então a conferência passa a aceitar a LISTA de originais e os
proxies já anexados no Premiere (--proxies-lista), com a mesma régua da pasta.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from brain.ingest import proxies_camera  # noqa: E402


def _toca(p: Path, bytes_: int = 16) -> str:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"\0" * bytes_)
    return str(p)


def test_cobertura_de_lista_casa_convencao_e_pares_explicitos(tmp_path: Path) -> None:
    a = _toca(tmp_path / "K" / "A.mp4")
    b = _toca(tmp_path / "K" / "B.mp4")
    c = _toca(tmp_path / "K" / "C.mp4")
    proxy_a = _toca(tmp_path / "K" / "Proxies" / "A_Proxy.mov")          # convenção do DECUPA
    proxy_b = _toca(tmp_path / "longe" / "b_do_premiere.mov")            # anexado no Premiere
    sumido = str(tmp_path / "K" / "SUMIDO.mp4")                          # offline
    r = proxies_camera.cobertura_de_lista(
        [a, b, c, sumido, a.upper() if a.lower() != a.upper() else a],   # repetido (case)
        [{"original": b, "proxy": proxy_b},
         {"original": c, "proxy": c},                                    # original como proxy de si: nunca
         {"original": c, "proxy": str(tmp_path / "nao_existe.mov")}],    # proxy que não existe: nunca
    )
    pares = {p["original"]: (p["proxy"], p["via"]) for p in r["pares"]}
    assert pares[a] == (proxy_a, "decupa")
    assert pares[b] == (proxy_b, "premiere")
    assert r["sem_par"] == [c]
    assert r["ausentes"] == [sumido]
    assert sorted(r["originais"]) == sorted([a, b, c])


def test_cli_proxies_lista_devolve_a_cobertura_da_lista(tmp_path: Path, capsys) -> None:
    from brain import corrente
    a = _toca(tmp_path / "K" / "A.mp4")
    proxy_a = _toca(tmp_path / "K" / "Proxies" / "A_Proxy.mov")
    lista = tmp_path / "lista.json"
    lista.write_text(json.dumps({"originais": [a], "pares": []}), encoding="utf-8")
    projeto = tmp_path / "proj"
    projeto.mkdir()
    assert corrente.main(["--proxies-camera", str(projeto), "--proxies-lista", str(lista)]) == 0
    saida = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert [p["proxy"] for p in saida["pares"]] == [proxy_a]
    assert saida["sem_par"] == []


def test_painel_le_a_bin_pelo_coletar_e_o_plano_carrega_a_identidade() -> None:
    brutos = (ROOT / "extension-vibe" / "js" / "v4" / "produzir-brutos.js").read_text(encoding="utf-8")
    assert "p.coletarManifestBin(nodeId, null, {})" in brutos
    assert "function itensDoMaterial()" in brutos
    assert 'return faltaDoNome();' in brutos
    largada = (ROOT / "extension-vibe" / "js" / "v4" / "largada.js").read_text(encoding="utf-8")
    assert "bin: form.bin && form.bin.nodeId ?" in largada
    fila = (ROOT / "extension-vibe" / "js" / "v4" / "produzir-fila.js").read_text(encoding="utf-8")
    assert "var jaNoProjeto = !!((plano.bin && str(plano.bin.nodeId)) || (plano.acervo && str(plano.acervo.nome)));" in fila
    proxies = (ROOT / "extension-vibe" / "js" / "v4" / "produzir-proxies.js").read_text(encoding="utf-8")
    # regra do dono (26/08): a lista do material passa ANTES pelo Premiere
    # (proxies anexados) e só então vai ao motor — o pin segue o mesmo fio
    assert "comAnexadosNoPremiere(listaDoMaterial(), pasta).then(function (lista) {" in proxies
    assert 'c.proxiesCamera(pasta, pastaProxies || "", lista)' in proxies
    ponte = (ROOT / "extension-vibe" / "js" / "v4" / "ponte.js").read_text(encoding="utf-8")
    assert '"--proxies-lista"' in ponte
    jsx = (ROOT / "jsx" / "criar_sequencia.jsx").read_text(encoding="utf-8")
    assert "app.getCurrentProjectViewSelection" in jsx


# ---------------------------------------------------------- wp9 / D7: par válido
def _probe(w, h, dur):
    return {"largura": w, "altura": h, "duracao": dur, "fps": 30.0, "rotacao": 0}


def test_validar_par_recusa_proxy_maior_ou_de_outra_duracao(tmp_path, monkeypatch):
    """«escolher…» aceitava qualquer arquivo. Regra: resolução ≤ original e
    duração ±1 s; nunca um proxy maior que o original."""
    from brain.ingest import manifesto
    o = _toca(tmp_path / "K" / "A.mp4")
    grande = _toca(tmp_path / "K" / "A_grande.mov")
    curto = _toca(tmp_path / "K" / "A_curto.mov")
    bom = _toca(tmp_path / "K" / "A_bom.mov")
    probes = {o: _probe(3840, 2160, 10.0), grande: _probe(4096, 2160, 10.0),
              curto: _probe(960, 540, 7.0), bom: _probe(960, 540, 10.4)}
    monkeypatch.setattr(manifesto, "sondar", lambda c, executar=None: probes.get(c))
    assert proxies_camera.validar_par(o, grande)["ok"] is False
    assert "maior" in proxies_camera.validar_par(o, grande)["motivo"]
    assert proxies_camera.validar_par(o, curto)["ok"] is False
    assert "dura" in proxies_camera.validar_par(o, curto)["motivo"]
    assert proxies_camera.validar_par(o, bom)["ok"] is True
    assert proxies_camera.validar_par(o, o)["ok"] is False
    assert proxies_camera.validar_par(o, str(tmp_path / "nao.mov"))["ok"] is False


def test_validar_par_sem_sonda_aceita_o_que_existe(tmp_path, monkeypatch):
    from brain.ingest import manifesto
    o = _toca(tmp_path / "K" / "A.mp4")
    p = _toca(tmp_path / "K" / "A_Proxy.mov")
    monkeypatch.setattr(manifesto, "sondar", lambda c, executar=None: None)
    r = proxies_camera.validar_par(o, p)
    assert r["ok"] is True and r["conferido"] is False


def test_cobertura_de_lista_devolve_par_explicito_invalido_com_motivo(tmp_path, monkeypatch):
    from brain.ingest import manifesto
    o = _toca(tmp_path / "K" / "A.mp4")
    grande = _toca(tmp_path / "longe" / "A_do_premiere.mov")
    probes = {o: _probe(1920, 1080, 10.0), grande: _probe(3840, 2160, 10.0)}
    monkeypatch.setattr(manifesto, "sondar", lambda c, executar=None: probes.get(c))
    r = proxies_camera.cobertura_de_lista([o], [{"original": o, "proxy": grande}])
    assert r["pares"] == []
    assert r["sem_par"] == [o]
    assert len(r["invalidos"]) == 1
    assert r["invalidos"][0]["proxy"] == grande and "maior" in r["invalidos"][0]["motivo"]


def test_ordem_do_dono_premiere_anexado_vence_o_par_da_pasta(tmp_path, monkeypatch):
    """26/08: 1) anexado no Premiere → 2) pasta ao lado → 3) pergunta. Com os
    dois existindo, o anexado é o par; o nome da pasta não passa por cima."""
    from brain.ingest import manifesto
    monkeypatch.setattr(manifesto, "sondar", lambda c, executar=None: None)
    a = _toca(tmp_path / "K" / "A.mp4")
    ao_lado = _toca(tmp_path / "K" / "A_Proxy.mov")            # casaria pelo nome (câmera)
    no_premiere = _toca(tmp_path / "longe" / "a_do_premiere.mov")
    r = proxies_camera.cobertura_de_lista([a, ao_lado], [{"original": a, "proxy": no_premiere}])
    pares = {p["original"]: (p["proxy"], p["via"]) for p in r["pares"]}
    assert pares[a] == (no_premiere, "premiere")
    assert r["camera"] == 0
    assert r["sem_par"] == []
    # sem nada anexado, a pasta ao lado continua valendo (passo 2)
    r2 = proxies_camera.cobertura_de_lista([a, ao_lado], [])
    assert {p["original"]: p["via"] for p in r2["pares"]} == {a: "camera"}
