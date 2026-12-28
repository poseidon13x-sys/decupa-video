import json
import os
from pathlib import Path

import pytest

from brain.proxies import ready_sidecar


def test_ready_sidecar_e_atomico_e_inventaria_sem_hash(tmp_path: Path) -> None:
    original = tmp_path / "CAM_A.MOV"
    proxy = tmp_path / "Proxies" / "CAM_A_Proxy.mov"
    original.write_bytes(b"orig")
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy-pronto")
    ready_dir = tmp_path / "analise" / "proxy_ready"

    path = ready_sidecar.publish(
        ready_dir,
        original=original,
        proxy=proxy,
        via="cuda",
        codec="h264",
        plan_id="lote-a",
    )

    payload = json.loads(path.read_text(encoding="utf-8"))
    assert payload == {
        "schema_version": 1,
        "status": "ready",
        "source_id": ready_sidecar.source_id(original),
        "original": str(original.resolve()),
        "proxy": str(proxy.resolve()),
        "proxy_name": proxy.name,
        "proxy_size": len(b"proxy-pronto"),
        "via": "cuda",
        "codec": "h264",
        "plan_id": "lote-a",
    }
    assert "sha" not in path.read_text(encoding="utf-8").casefold()
    assert list(ready_dir.glob("*.tmp*")) == []
    assert ready_sidecar.load_valid(ready_dir, plan_id="lote-a") == [payload]
    assert ready_sidecar.load_valid(ready_dir, plan_id="outro-lote") == []


def test_ready_sidecar_invalido_ou_proxy_alterado_nao_e_consumido(
    tmp_path: Path,
) -> None:
    original = tmp_path / "CAM_A.MOV"
    proxy = tmp_path / "CAM_A_Proxy.mov"
    original.write_bytes(b"orig")
    proxy.write_bytes(b"proxy")
    ready_dir = tmp_path / "ready"
    path = ready_sidecar.publish(
        ready_dir, original=original, proxy=proxy, via="cpu", codec="h264"
    )

    proxy.write_bytes(b"proxy mudou")
    assert ready_sidecar.load_valid(ready_dir) == []

    path.write_text("{quebrado", encoding="utf-8")
    assert ready_sidecar.load_valid(ready_dir) == []


def test_falha_antes_de_proxy_final_nao_publica_sidecar(tmp_path: Path) -> None:
    original = tmp_path / "CAM_A.MOV"
    original.write_bytes(b"orig")
    ready_dir = tmp_path / "ready"

    try:
        ready_sidecar.publish(
            ready_dir,
            original=original,
            proxy=tmp_path / "CAM_A_Proxy.mov",
            via="cuda",
            codec="h264",
        )
    except ready_sidecar.ReadySidecarError:
        pass
    else:
        raise AssertionError("proxy ausente nao pode publicar ready")

    assert not ready_dir.exists()


def test_proxy_fora_da_arvore_da_fonte_nao_publica(tmp_path: Path) -> None:
    fonte_dir = tmp_path / "fontes"
    outro_dir = tmp_path / "fora"
    fonte_dir.mkdir()
    outro_dir.mkdir()
    original = fonte_dir / "CAM_A.MOV"
    proxy = outro_dir / "CAM_A_Proxy.mov"
    original.write_bytes(b"orig")
    proxy.write_bytes(b"proxy")

    with pytest.raises(ready_sidecar.ReadySidecarError):
        ready_sidecar.publish(
            tmp_path / "ready",
            original=original,
            proxy=proxy,
            via="cpu",
            codec="h264",
            plan_id="lote-a",
        )


def test_proxy_symlink_nao_publica(tmp_path: Path) -> None:
    original = tmp_path / "CAM_A.MOV"
    target = tmp_path / "target.mov"
    proxy = tmp_path / "CAM_A_Proxy.mov"
    original.write_bytes(b"orig")
    target.write_bytes(b"proxy")
    try:
        proxy.symlink_to(target)
    except (OSError, NotImplementedError) as exc:
        pytest.skip("host sem permissao para symlink: {}".format(exc))

    assert os.path.islink(proxy)
    with pytest.raises(ready_sidecar.ReadySidecarError):
        ready_sidecar.publish(
            tmp_path / "ready",
            original=original,
            proxy=proxy,
            via="cpu",
            codec="h264",
            plan_id="lote-a",
        )
