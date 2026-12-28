import json
from pathlib import Path

from brain import corrente
from brain.proxies import ready_sidecar


def _corrente(tmp_path: Path, *, movimento: bool = False) -> corrente.Corrente:
    destino = tmp_path / "evento"
    destino.mkdir()
    plan_path = tmp_path / "corrente.json"
    corrente.salvar_plano(
        str(plan_path),
        {
            "versao": 1,
            "modo": "pasta",
            "destino": str(destino),
            "etapas": {"proxies": True, "movimento": movimento, "fala": False},
            "preset": {"escala": "metade", "encoder": "cpu", "codec": "h264"},
            "estado": {"fase": "criado", "erro": None, "porArquivo": {}},
            "saidas": {},
            "fala": {"modo": "todos", "arquivos": []},
            "idLote": "lote-sidecar",
        },
    )
    return corrente.Corrente(str(plan_path))


def test_corrente_publica_ready_so_depois_do_proxy_final(
    tmp_path: Path, monkeypatch
) -> None:
    worker = _corrente(tmp_path)
    original = tmp_path / "evento" / "CAM_A.MOV"
    original.write_bytes(b"orig")
    worker._itens = [{"caminho": str(original), "probe": {}}]
    proxy = Path(corrente._gerar.caminho_proxy(str(original)))

    monkeypatch.setattr(corrente._receita, "detectar_via", lambda **_kwargs: "cuda")

    def gerar(*_args, **_kwargs):
        proxy.parent.mkdir(parents=True, exist_ok=True)
        proxy.write_bytes(b"proxy-final")
        return {"status": "ok", "proxy": str(proxy), "via": "cuda", "motivos": []}

    monkeypatch.setattr(corrente._gerar, "gerar_um", gerar)

    assert worker._etapa_proxies() is True
    rows = ready_sidecar.load_valid(worker._proxy_ready_dir())
    assert [(row["proxy_name"], row["proxy_size"]) for row in rows] == [
        (proxy.name, len(b"proxy-final"))
    ]
    assert worker.plano["saidas"]["proxy_ready"] == 1


def test_corrente_nao_publica_ready_quando_proxy_falha(
    tmp_path: Path, monkeypatch
) -> None:
    worker = _corrente(tmp_path)
    original = tmp_path / "evento" / "CAM_A.MOV"
    original.write_bytes(b"orig")
    worker._itens = [{"caminho": str(original), "probe": {}}]
    monkeypatch.setattr(corrente._receita, "detectar_via", lambda **_kwargs: "cuda")
    monkeypatch.setattr(
        corrente._gerar,
        "gerar_um",
        lambda *_args, **_kwargs: {
            "status": "falha",
            "proxy": None,
            "via": "cuda",
            "motivos": ["encoder recusou"],
        },
    )

    assert worker._etapa_proxies() is True
    assert ready_sidecar.load_valid(worker._proxy_ready_dir()) == []
    assert worker.plano["saidas"]["proxy_ready"] == 0


def test_movimento_consume_ready_valido_sem_abrir_original(
    tmp_path: Path, monkeypatch
) -> None:
    worker = _corrente(tmp_path, movimento=True)
    original = tmp_path / "evento" / "CAM_A.MOV"
    proxy = tmp_path / "evento" / "Proxies" / "CAM_A_Proxy_1.mov"
    original.write_bytes(b"orig")
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy")
    item = {"caminho": str(original), "probe": {"fps": 30, "duracao": 1}}
    worker._itens = [item]
    ready_sidecar.publish(
        worker._proxy_ready_dir(),
        original=original,
        proxy=proxy,
        via="cuda",
        codec="h264",
        plan_id="lote-sidecar",
    )
    monkeypatch.setattr(corrente._gerar, "caminho_proxy", lambda _path: str(tmp_path / "ausente"))
    monkeypatch.setattr(corrente._gerar, "candidatos_existentes", lambda _path: [])
    monkeypatch.setattr(
        worker,
        "_rodar_pipeline",
        lambda *_args: {"ok": False, "xmls": [], "resumo": None, "motivo": "teste"},
    )

    assert worker._etapa_movimento() is True
    assert worker.plano["saidas"]["movimento_proxy_ready"] == 1
    partial = json.loads((Path(worker._workdir) / "manifest_pasta.json").read_text(encoding="utf-8"))
    assert partial["versao"] == 2
    assert partial["clipes"][0]["original"] == str(original).replace("\\", "/")
    assert partial["clipes"][0]["proxy"] == str(proxy).replace("\\", "/")


def test_movimento_adota_proxy_legado_validado_sem_sidecar(
    tmp_path: Path, monkeypatch
) -> None:
    worker = _corrente(tmp_path, movimento=True)
    original = tmp_path / "evento" / "CAM_A.MOV"
    proxy = tmp_path / "evento" / "Proxies" / "CAM_A_Proxy_1.mov"
    original.write_bytes(b"orig")
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy")
    worker._itens = [
        {"caminho": str(original), "probe": {"fps": 30, "duracao": 1}}
    ]
    monkeypatch.setattr(
        corrente._gerar,
        "preparar_um",
        lambda *_args, **_kwargs: {
            "status": "ja_existia",
            "proxy": str(proxy),
            "via": "cpu",
            "motivos": [],
        },
    )
    monkeypatch.setattr(
        worker,
        "_rodar_pipeline",
        lambda *_args: {"ok": False, "xmls": [], "resumo": None, "motivo": "teste"},
    )

    assert worker._etapa_movimento() is True
    partial = json.loads(
        (Path(worker._workdir) / "manifest_pasta.json").read_text(encoding="utf-8")
    )
    assert partial["clipes"][0]["proxy"] == str(proxy).replace("\\", "/")
    assert worker.plano["saidas"]["movimento_sem_proxy"] == []


def test_movimento_consume_proxy_externo_explicitamente_vinculado(
    tmp_path: Path, monkeypatch
) -> None:
    worker = _corrente(tmp_path, movimento=True)
    original = tmp_path / "evento" / "CAM_A.MOV"
    proxy = tmp_path / "proxies de outro projeto" / "CAM_A_Proxy.mov"
    original.write_bytes(b"orig")
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy")
    worker._itens = [
        {"caminho": str(original), "probe": {"fps": 30, "duracao": 1}}
    ]
    worker.plano["proxyPares"] = [
        {"original": str(original), "proxy": str(proxy)}
    ]
    validacoes = []
    monkeypatch.setattr(
        corrente._gerar,
        "adotar_caminho",
        lambda orig, prox, _probe, via: validacoes.append((orig, prox, via)) or {
            "status": "ja_existia", "proxy": prox, "via": via, "motivos": []
        },
    )
    monkeypatch.setattr(
        corrente._gerar,
        "preparar_um",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(
            AssertionError("o mapa explícito não pode cair na descoberta por pasta")
        ),
    )
    monkeypatch.setattr(
        worker,
        "_rodar_pipeline",
        lambda *_args: {"ok": False, "xmls": [], "resumo": None, "motivo": "teste"},
    )

    assert worker._etapa_movimento() is True
    partial = json.loads(
        (Path(worker._workdir) / "manifest_pasta.json").read_text(encoding="utf-8")
    )
    assert partial["clipes"][0]["proxy"] == str(proxy).replace("\\", "/")
    assert worker.plano["saidas"]["movimento_sem_proxy"] == []
    assert validacoes == [(str(original), str(proxy), "vinculo_premiere")]


def test_adotar_caminho_valida_exatamente_o_proxy_informado(tmp_path: Path) -> None:
    original = tmp_path / "CAM_A.MOV"
    proxy = tmp_path / "fora" / "CAM_A_Proxy.mov"
    original.write_bytes(b"orig")
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy")
    probe = {"fps": 30, "duracao": 1, "frames": 30}
    sondados = []

    adotado = corrente._gerar.adotar_caminho(
        str(original), str(proxy), probe, "vinculo_premiere",
        sondar=lambda caminho: sondados.append(caminho) or dict(probe),
    )

    assert adotado and adotado["proxy"] == str(proxy)
    assert sondados == [str(proxy)]


def test_movimento_recusa_proxy_legado_nao_validado(
    tmp_path: Path, monkeypatch
) -> None:
    worker = _corrente(tmp_path, movimento=True)
    original = tmp_path / "evento" / "CAM_A.MOV"
    proxy = tmp_path / "evento" / "Proxies" / "CAM_A_Proxy_1.mov"
    original.write_bytes(b"orig")
    proxy.parent.mkdir()
    proxy.write_bytes(b"nao-validado")
    worker._itens = [
        {"caminho": str(original), "probe": {"fps": 30, "duracao": 1}}
    ]
    monkeypatch.setattr(corrente._gerar, "preparar_um", lambda *_args, **_kwargs: None)
    chamado = {"pipeline": False}

    def pipeline(*_args):
        chamado["pipeline"] = True
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    monkeypatch.setattr(worker, "_rodar_pipeline", pipeline)

    assert worker._etapa_movimento() is True
    assert chamado["pipeline"] is False
    assert worker.plano["saidas"]["movimento_sem_proxy"] == [original.name]
    assert "pulado" in worker.plano["saidas"]["resumo_movimento"]
