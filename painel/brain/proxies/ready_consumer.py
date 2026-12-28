"""Consumidor serial e best-effort dos sidecars de proxy pronto.

O produtor pode continuar gerando proxies, mas este worker mantém no máximo
um ``decupar_pipeline --somente-analise`` por vez. O próprio pipeline continua
sendo o único escritor de ``flow_series``/``fronteiras.json``/``visao_ritmo``.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from queue import Queue
import subprocess
import sys
import threading
import time

from brain.proxies import ready_sidecar
# a morte por arvore vale igual aqui e na corrente (wp7a)
from brain.util.processos import terminate_tree as _terminate_tree


_WAKE = object()
_CLOSE = object()
DEFAULT_JOIN_TIMEOUT_S = 30 * 60
MAX_JOIN_TIMEOUT_S = 2 * 60 * 60
_WORKDIR_LOCKS: dict[str, threading.Lock] = {}
_WORKDIR_LOCKS_GUARD = threading.Lock()


def _workdir_lock(path: str | os.PathLike[str]) -> threading.Lock:
    key = os.path.normcase(os.path.abspath(os.fspath(path)))
    with _WORKDIR_LOCKS_GUARD:
        return _WORKDIR_LOCKS.setdefault(key, threading.Lock())


def configured_join_timeout(value: object) -> float:
    """Prazo normal configuravel, com default realista e teto defensivo."""
    if value in (None, ""):
        return float(DEFAULT_JOIN_TIMEOUT_S)
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return float(DEFAULT_JOIN_TIMEOUT_S)
    if parsed <= 0:
        return float(DEFAULT_JOIN_TIMEOUT_S)
    return min(float(MAX_JOIN_TIMEOUT_S), max(30.0, parsed))


def _manifest(rows: list[dict], destination: str | os.PathLike[str]) -> dict:
    clipes = []
    for index, row in enumerate(rows):
        # ``load_valid`` ja revalidou caminho, nome e tamanho do proxy. Nao ha
        # fallback para original neste manifesto: sidecar invalido nem entra.
        clipes.append({
            "id": index,
            "nome": Path(row["original"]).name,
            "original": row["original"].replace("\\", "/"),
            "proxy": row["proxy"].replace("\\", "/"),
            "pode_proxy": True,
            "original_seguro": True,
            "aviso_original": None,
            "bytes": int(row["proxy_size"]),
            "fps": 0.0,
            "in_origem": 0.0,
            "out_origem": 0.0,
        })
    return {
        "versao": 2,
        "preset": "bruto",
        "variante_evento": None,
        "gate_blur": False,
        "projeto_dir": os.fspath(destination).replace("\\", "/"),
        "sequencia": None,
        "clipes": clipes,
    }


def _write_manifest(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(
        path.name + ".tmp.{}.{}".format(os.getpid(), threading.get_ident()))
    try:
        with temporary.open("w", encoding="utf-8", newline="\n") as handle:
            json.dump(payload, handle, ensure_ascii=False, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        try:
            temporary.unlink()
        except OSError:
            pass


def run_pipeline(
    cmd: list[str],
    cwd: str,
    cancel_event: threading.Event,
    cancel_path: str,
    *,
    stall_s: float = 10 * 60,
) -> dict:
    """Runner isolado: drena stdout, vigia silencio e aceita cancelamento."""
    env = dict(os.environ)
    env["PYTHONPATH"] = cwd
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    try:
        kwargs = {
            "cwd": cwd, "env": env, "stdout": subprocess.PIPE,
            "stderr": subprocess.STDOUT, "text": True, "encoding": "utf-8",
            "errors": "replace",
            "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0),
        }
        if os.name != "nt":
            kwargs["start_new_session"] = True
        proc = subprocess.Popen(cmd, **kwargs)
    except OSError as exc:
        return {"ok": False, "motivo": "nao iniciou: {}".format(exc)}

    last_activity = [time.monotonic()]

    def drain() -> None:
        if proc.stdout is None:
            return
        for _line in proc.stdout:
            last_activity[0] = time.monotonic()

    reader = threading.Thread(target=drain, daemon=True)
    reader.start()
    motivo = ""
    while proc.poll() is None:
        cancelled = cancel_event.is_set() or (
            bool(cancel_path) and os.path.exists(cancel_path))
        if cancelled:
            motivo = "cancelada"
        elif time.monotonic() - last_activity[0] > stall_s:
            motivo = "sem progresso"
        if motivo:
            _terminate_tree(proc)
            break
        cancel_event.wait(0.1)
    reader.join(timeout=1)
    return {"ok": proc.returncode == 0 and not motivo,
            "motivo": motivo or ("" if proc.returncode == 0
                                   else "codigo {}".format(proc.returncode))}


class ReadyConsumer:
    """Uma fila, um worker e no maximo um subprocesso de analise."""

    def __init__(
        self,
        *,
        ready_dir: str | os.PathLike[str],
        plan_id: str,
        workdir: str | os.PathLike[str],
        destination: str | os.PathLike[str],
        repo: str | os.PathLike[str],
        cancel_path: str = "",
        runner=run_pipeline,
    ) -> None:
        self.ready_dir = Path(ready_dir)
        self.plan_id = str(plan_id)
        self.workdir = Path(workdir)
        self.destination = Path(destination)
        self.repo = Path(repo)
        self.cancel_path = str(cancel_path)
        self.runner = runner
        self._queue: Queue = Queue()
        self._cancel = threading.Event()
        self._closed = False
        self._attempted: set[str] = set()
        self._analysis_lock = _workdir_lock(self.workdir)
        self._summary = {
            "runs": 0, "ready": 0, "failed": 0, "cancelled": False}
        self._thread = threading.Thread(
            target=self._worker, name="decupa-ready-consumer", daemon=True)
        self._thread.start()

    @property
    def is_alive(self) -> bool:
        return self._thread.is_alive()

    def submit(self) -> None:
        if not self._closed:
            self._queue.put(_WAKE)

    def _next_rows(self) -> list[dict]:
        rows = ready_sidecar.load_valid(
            self.ready_dir, plan_id=self.plan_id)
        fresh = [row for row in rows if row["source_id"] not in self._attempted]
        self._attempted.update(row["source_id"] for row in fresh)
        return fresh

    def _worker(self) -> None:
        while True:
            signal = self._queue.get()
            if signal is _CLOSE or self._cancel.is_set():
                return
            rows = self._next_rows()
            if not rows:
                continue
            manifest_path = self.workdir / (
                "manifest_proxy_ready.{}.{}.json".format(os.getpid(), id(self)))
            acquired = False
            while not self._cancel.is_set():
                acquired = self._analysis_lock.acquire(timeout=0.1)
                if acquired:
                    break
            if not acquired:
                return
            try:
                if self._cancel.is_set():
                    return
                try:
                    _write_manifest(manifest_path, _manifest(rows, self.destination))
                    cmd = [
                        sys.executable,
                        str(self.repo / "brain" / "decupar_pipeline.py"),
                        str(manifest_path),
                        str(self.workdir),
                        "--somente-analise",
                    ]
                    result = self.runner(
                        cmd, str(self.repo), self._cancel, self.cancel_path)
                except Exception:
                    result = {"ok": False, "motivo": "falha do consumidor"}
                finally:
                    try:
                        manifest_path.unlink()
                    except OSError:
                        pass
            finally:
                self._analysis_lock.release()
            self._summary["runs"] += 1
            if result.get("ok"):
                self._summary["ready"] += len(rows)
            else:
                self._summary["failed"] += len(rows)
                if result.get("motivo") == "cancelada":
                    self._summary["cancelled"] = True

    def close(
        self,
        cancel: bool = False,
        *,
        timeout_s: float = DEFAULT_JOIN_TIMEOUT_S,
        cancel_grace_s: float = 5.0,
    ) -> dict:
        """Fecha com teto: nunca espera indefinidamente por lock/runner."""
        if not self._closed:
            self._closed = True
            if cancel:
                self._summary["cancelled"] = True
                self._cancel.set()
            self._queue.put(_CLOSE)
        timeout_s = max(0.0, float(timeout_s))
        cancel_grace_s = max(0.0, float(cancel_grace_s))
        self._thread.join(cancel_grace_s if cancel else timeout_s)
        timed_out = self._thread.is_alive()
        if timed_out:
            self._summary["cancelled"] = True
            self._cancel.set()
            self._queue.put(_CLOSE)
            self._thread.join(cancel_grace_s)
        summary = dict(self._summary)
        summary["timed_out"] = timed_out
        summary["joined"] = not self._thread.is_alive()
        return summary
