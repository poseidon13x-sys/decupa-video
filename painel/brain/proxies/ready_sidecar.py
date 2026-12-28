"""Contrato pequeno e recuperavel entre proxy promovido e analise.

O sidecar nunca prova conteudo por hash. Ele registra somente identidade logica
do caminho e inventario fisico barato (nome e tamanho) depois que o proxy
final ja existe. Quem consome revalida esses campos antes de confiar no evento.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import stat
import threading


class ReadySidecarError(RuntimeError):
    pass


_FIELDS = {
    "schema_version",
    "status",
    "source_id",
    "original",
    "proxy",
    "proxy_name",
    "proxy_size",
    "via",
    "codec",
    "plan_id",
}


_PROXY_EXTENSIONS = ("mov", "mp4", "m4v", "mxf", "avi", "mkv")


def _absolute(path: str | os.PathLike[str]) -> Path:
    return Path(os.path.abspath(os.path.normpath(os.fspath(path))))


def _canonical(path: str | os.PathLike[str]) -> str:
    return os.path.normcase(str(_absolute(path)))


def source_id(original: str | os.PathLike[str]) -> str:
    """ID por string de caminho; nunca abre nem percorre o arquivo de midia."""
    digest = hashlib.sha256(_canonical(original).encode("utf-8")).hexdigest()[:16]
    stem = Path(original).stem
    safe = "".join(char if char.isalnum() or char in "-_" else "-" for char in stem)
    return (safe.strip("-")[:48] or "fonte") + "--" + digest


def _is_reparse(path: Path) -> bool:
    try:
        info = path.lstat()
    except OSError:
        return False
    return bool(
        path.is_symlink()
        or (
            os.name == "nt"
            and getattr(info, "st_file_attributes", 0)
            & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
        )
    )


def _regular_file(path: Path) -> bool:
    return path.is_file() and not _is_reparse(path)


def _proxy_belongs_to_original(original: Path, proxy: Path) -> bool:
    if not _regular_file(original) or not _regular_file(proxy):
        return False
    original_parent = original.parent
    allowed_parents = {original_parent, original_parent / "Proxies"}
    if os.path.normcase(str(proxy.parent)) not in {
        os.path.normcase(str(parent)) for parent in allowed_parents
    }:
        return False
    # Um junction em ``Proxies`` poderia parecer local e apontar para fora.
    if proxy.parent != original_parent and _is_reparse(proxy.parent):
        return False
    pattern = re.compile(
        re.escape(original.stem) + r"_Proxy(?:_\d+)?\.(?:" +
        "|".join(_PROXY_EXTENSIONS) + r")$",
        re.IGNORECASE,
    )
    return bool(pattern.fullmatch(proxy.name))


def publish(
    ready_dir: str | os.PathLike[str],
    *,
    original: str | os.PathLike[str],
    proxy: str | os.PathLike[str],
    via: str,
    codec: str,
    plan_id: str = "",
) -> Path:
    original_path = _absolute(original)
    proxy_path = _absolute(proxy)
    if not _proxy_belongs_to_original(original_path, proxy_path):
        raise ReadySidecarError("proxy final ausente, inseguro ou fora da fonte")
    proxy_stat = proxy_path.stat()
    payload = {
        "schema_version": 1,
        "status": "ready",
        "source_id": source_id(original_path),
        "original": str(original_path),
        "proxy": str(proxy_path),
        "proxy_name": proxy_path.name,
        "proxy_size": proxy_stat.st_size,
        "via": str(via or "cpu"),
        "codec": "prores" if str(codec).casefold() == "prores" else "h264",
        "plan_id": str(plan_id or ""),
    }
    root = Path(ready_dir)
    root.mkdir(parents=True, exist_ok=True)
    destination = root / (payload["source_id"] + ".json")
    temporary = destination.with_name(
        destination.name + ".tmp.{}.{}".format(os.getpid(), threading.get_ident())
    )
    try:
        with temporary.open("w", encoding="utf-8", newline="\n") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, destination)
    except OSError as exc:
        try:
            temporary.unlink()
        except OSError:
            pass
        raise ReadySidecarError("nao foi possivel publicar proxy ready") from exc
    return destination


def _validated(payload: object, *, plan_id: str | None = None) -> dict | None:
    if not isinstance(payload, dict) or set(payload) != _FIELDS:
        return None
    if payload.get("schema_version") != 1 or payload.get("status") != "ready":
        return None
    original = payload.get("original")
    proxy = payload.get("proxy")
    if not isinstance(original, str) or not original or not isinstance(proxy, str) or not proxy:
        return None
    original_path = Path(original)
    proxy_path = Path(proxy)
    if (
        not original_path.is_absolute()
        or not proxy_path.is_absolute()
        or not _proxy_belongs_to_original(original_path, proxy_path)
    ):
        return None
    try:
        proxy_stat = proxy_path.stat()
    except OSError:
        return None
    if payload.get("source_id") != source_id(original):
        return None
    if payload.get("proxy_name") != proxy_path.name:
        return None
    if payload.get("proxy_size") != proxy_stat.st_size:
        return None
    if payload.get("codec") not in {"h264", "prores"}:
        return None
    if not isinstance(payload.get("via"), str) or not payload["via"]:
        return None
    if not isinstance(payload.get("plan_id"), str):
        return None
    if plan_id is not None and payload["plan_id"] != plan_id:
        return None
    return payload


def load_valid(
    ready_dir: str | os.PathLike[str], *, plan_id: str | None = None
) -> list[dict]:
    root = Path(ready_dir)
    try:
        paths = sorted(root.glob("*.json"), key=lambda path: path.name.casefold())
    except OSError:
        return []
    valid = []
    for path in paths:
        if not _regular_file(path):
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError):
            continue
        checked = _validated(payload, plan_id=plan_id)
        if checked is not None:
            valid.append(checked)
    return valid
