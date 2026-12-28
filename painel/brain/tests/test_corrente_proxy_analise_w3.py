# -*- coding: utf-8 -*-
"""W3: consumidor serial dos sidecars ready, sem abrir originais."""
from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

from brain import corrente
from brain.proxies import ready_consumer, ready_sidecar


def _ready(tmp_path: Path, name: str) -> tuple[Path, Path]:
    original = tmp_path / (name + ".MOV")
    proxy = tmp_path / "Proxies" / (name + "_Proxy.mov")
    proxy.parent.mkdir(exist_ok=True)
    original.write_bytes(b"original")
    proxy.write_bytes(b"proxy")
    ready_sidecar.publish(
        tmp_path / "ready",
        original=original,
        proxy=proxy,
        via="cpu",
        codec="h264",
        plan_id="lote-1",
    )
    return original, proxy


def _pid_alive(pid: int) -> bool:
    if os.name == "nt":
        result = subprocess.run(
            ["tasklist", "/FI", "PID eq {}".format(pid), "/NH"],
            capture_output=True, text=True, timeout=2,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return str(pid) in (result.stdout or "")
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def _kill_exact_tree(pid: int) -> None:
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/T", "/F"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return
    try:
        os.kill(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


def test_w3_consumidor_coalesce_serial_e_manifesto_nunca_aponta_original(tmp_path):
    _ready(tmp_path, "A")
    workdir = tmp_path / "work"
    entrou = threading.Event()
    liberar = threading.Event()
    chamadas = []
    ativos = 0
    max_ativos = 0
    trava = threading.Lock()

    def runner(cmd, cwd, cancel_event, cancel_path):
        nonlocal ativos, max_ativos
        with trava:
            ativos += 1
            max_ativos = max(max_ativos, ativos)
        manifest = json.loads(Path(cmd[2]).read_text(encoding="utf-8"))
        chamadas.append((list(cmd), manifest))
        assert cmd[-1] == "--somente-analise"
        assert all(row["proxy"] and row["proxy"] != row["original"]
                   for row in manifest["clipes"])
        entrou.set()
        liberar.wait(timeout=2)
        with trava:
            ativos -= 1
        return {"ok": True, "motivo": ""}

    consumer = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready",
        plan_id="lote-1",
        workdir=workdir,
        destination=tmp_path,
        repo=Path(corrente.REPO),
        runner=runner,
    )
    consumer.submit()
    assert entrou.wait(timeout=2)
    _ready(tmp_path, "B")
    consumer.submit()
    liberar.set()
    resumo = consumer.close()

    assert max_ativos == 1
    assert len(chamadas) == 2
    assert [len(manifest["clipes"]) for _cmd, manifest in chamadas] == [1, 1]
    assert resumo == {
        "runs": 2, "ready": 2, "failed": 0, "cancelled": False,
        "timed_out": False, "joined": True,
    }
    assert consumer.is_alive is False


def test_w3_cancelamento_mata_worker_e_join_retorna(tmp_path):
    _ready(tmp_path, "A")
    entrou = threading.Event()

    def runner(_cmd, _cwd, cancel_event, _cancel_path):
        entrou.set()
        assert cancel_event.wait(timeout=2)
        return {"ok": False, "motivo": "cancelada"}

    consumer = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready",
        plan_id="lote-1",
        workdir=tmp_path / "work",
        destination=tmp_path,
        repo=Path(corrente.REPO),
        runner=runner,
    )
    consumer.submit()
    assert entrou.wait(timeout=2)
    inicio = time.monotonic()
    resumo = consumer.close(cancel=True)

    assert time.monotonic() - inicio < 2
    assert resumo["cancelled"] is True
    assert consumer.is_alive is False


def test_w3_runner_cancela_subprocesso_real_sem_deixar_join_pendurado(tmp_path):
    cancel = threading.Event()
    timer = threading.Timer(0.1, cancel.set)
    timer.start()
    inicio = time.monotonic()
    try:
        result = ready_consumer.run_pipeline(
            [sys.executable, "-c", "import time; print('vivo'); time.sleep(10)"],
            str(tmp_path), cancel, "", stall_s=2)
    finally:
        timer.cancel()

    assert result == {"ok": False, "motivo": "cancelada"}
    assert time.monotonic() - inicio < 2


def test_w3_runner_cancela_arvore_exata_incluindo_filho(tmp_path):
    child_pid_path = tmp_path / "child.pid"
    code = (
        "import pathlib,subprocess,sys,time; "
        "child=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)']); "
        "pathlib.Path(sys.argv[1]).write_text(str(child.pid)); time.sleep(30)"
    )
    cancel = threading.Event()

    def cancel_when_spawned():
        deadline = time.monotonic() + 2
        while not child_pid_path.exists() and time.monotonic() < deadline:
            time.sleep(0.01)
        cancel.set()

    watcher = threading.Thread(target=cancel_when_spawned)
    watcher.start()
    child_pid = 0
    try:
        result = ready_consumer.run_pipeline(
            [sys.executable, "-c", code, str(child_pid_path)],
            str(tmp_path), cancel, "", stall_s=2)
        watcher.join(timeout=2)
        child_pid = int(child_pid_path.read_text(encoding="utf-8"))
        deadline = time.monotonic() + 2
        while _pid_alive(child_pid) and time.monotonic() < deadline:
            time.sleep(0.02)
        assert result == {"ok": False, "motivo": "cancelada"}
        assert _pid_alive(child_pid) is False
    finally:
        if child_pid and _pid_alive(child_pid):
            _kill_exact_tree(child_pid)


def test_w3_close_tem_teto_e_resumo_honesto_se_runner_nao_retorna(tmp_path):
    _ready(tmp_path, "A")
    entrou = threading.Event()
    liberar = threading.Event()

    def runner(_cmd, _cwd, _cancel_event, _cancel_path):
        entrou.set()
        liberar.wait(timeout=2)  # simula API/runner que ignora cancelamento
        return {"ok": True, "motivo": ""}

    consumer = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready", plan_id="lote-1",
        workdir=tmp_path / "work", destination=tmp_path,
        repo=Path(corrente.REPO), runner=runner)
    consumer.submit()
    assert entrou.wait(timeout=2)
    inicio = time.monotonic()
    try:
        resumo = consumer.close(timeout_s=0.05, cancel_grace_s=0.05)
        assert time.monotonic() - inicio < 0.5
        assert resumo["timed_out"] is True
        assert resumo["joined"] is False
        assert resumo["cancelled"] is True
    finally:
        liberar.set()


def test_w3_prazo_normal_default_realista_configuravel_e_limitado():
    assert ready_consumer.configured_join_timeout(None) == 30 * 60
    assert ready_consumer.configured_join_timeout("90") == 90
    assert ready_consumer.configured_join_timeout("999999") == 2 * 60 * 60
    assert ready_consumer.configured_join_timeout("invalido") == 30 * 60


def test_w3_runner_saudavel_fecha_dentro_de_limite_curto_injetado(tmp_path):
    _ready(tmp_path, "A")
    consumer = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready", plan_id="lote-1",
        workdir=tmp_path / "work", destination=tmp_path,
        repo=Path(corrente.REPO),
        runner=lambda *_args: {"ok": True, "motivo": ""})
    consumer.submit()

    resumo = consumer.close(timeout_s=0.2, cancel_grace_s=0.05)

    assert resumo["timed_out"] is False
    assert resumo["joined"] is True
    assert resumo["cancelled"] is False


def test_w3_close_cancela_worker_que_espera_trava_do_workdir(tmp_path):
    original, proxy = _ready(tmp_path, "A")
    other_ready = tmp_path / "ready-2"
    ready_sidecar.publish(
        other_ready, original=original, proxy=proxy, via="cpu", codec="h264",
        plan_id="lote-2")
    entrou = threading.Event()
    liberar = threading.Event()
    segunda_rodou = threading.Event()

    def first_runner(*_args):
        entrou.set()
        liberar.wait(timeout=2)
        return {"ok": True, "motivo": ""}

    def second_runner(*_args):
        segunda_rodou.set()
        return {"ok": True, "motivo": ""}

    common = dict(workdir=tmp_path / "same", destination=tmp_path,
                  repo=Path(corrente.REPO))
    first = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready", plan_id="lote-1",
        runner=first_runner, **common)
    second = ready_consumer.ReadyConsumer(
        ready_dir=other_ready, plan_id="lote-2",
        runner=second_runner, **common)
    first.submit()
    assert entrou.wait(timeout=2)
    second.submit()
    try:
        resumo = second.close(cancel=True, timeout_s=0.2, cancel_grace_s=0.2)
        assert resumo["joined"] is True
        assert resumo["timed_out"] is False
        assert segunda_rodou.is_set() is False
    finally:
        liberar.set()
        first.close(timeout_s=1, cancel_grace_s=0.2)


def test_w3_dois_consumidores_do_mesmo_workdir_nunca_rodam_juntos(tmp_path):
    original, proxy = _ready(tmp_path, "A")
    other_ready = tmp_path / "ready-2"
    ready_sidecar.publish(
        other_ready, original=original, proxy=proxy, via="cpu", codec="h264",
        plan_id="lote-2")
    entrou = threading.Event()
    liberar = threading.Event()
    trava = threading.Lock()
    ativos = 0
    max_ativos = 0
    chamadas = 0

    def runner(_cmd, _cwd, _cancel_event, _cancel_path):
        nonlocal ativos, max_ativos, chamadas
        with trava:
            ativos += 1
            chamadas += 1
            max_ativos = max(max_ativos, ativos)
            primeira = chamadas == 1
        if primeira:
            entrou.set()
            liberar.wait(timeout=2)
        with trava:
            ativos -= 1
        return {"ok": True, "motivo": ""}

    common = dict(workdir=tmp_path / "mesmo-workdir", destination=tmp_path,
                  repo=Path(corrente.REPO), runner=runner)
    one = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready", plan_id="lote-1", **common)
    two = ready_consumer.ReadyConsumer(
        ready_dir=other_ready, plan_id="lote-2", **common)
    one.submit()
    two.submit()
    assert entrou.wait(timeout=2)
    time.sleep(0.05)
    assert max_ativos == 1
    liberar.set()
    one.close()
    two.close()
    assert chamadas == 2
    assert max_ativos == 1


def test_w3_crash_antes_do_cache_reenvia_sidecar_na_retomada(tmp_path):
    _ready(tmp_path, "A")

    def crash(*_args):
        raise RuntimeError("queda simulada")

    first = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready", plan_id="lote-1",
        workdir=tmp_path / "work", destination=tmp_path,
        repo=Path(corrente.REPO), runner=crash)
    first.submit()
    assert first.close()["failed"] == 1

    retomados = []

    def retomada(cmd, _cwd, _cancel_event, _cancel_path):
        retomados.extend(json.loads(Path(cmd[2]).read_text(
            encoding="utf-8"))["clipes"])
        return {"ok": True, "motivo": ""}

    second = ready_consumer.ReadyConsumer(
        ready_dir=tmp_path / "ready", plan_id="lote-1",
        workdir=tmp_path / "work", destination=tmp_path,
        repo=Path(corrente.REPO), runner=retomada)
    second.submit()
    assert second.close()["ready"] == 1
    assert [Path(row["proxy"]).name for row in retomados] == ["A_Proxy.mov"]


def test_w3_corrente_fecha_consumidor_antes_da_etapa_movimento(
        tmp_path, monkeypatch):
    originals = [tmp_path / "A.MOV", tmp_path / "B.MOV"]
    for original in originals:
        original.write_bytes(b"original")
    plano_path = tmp_path / "corrente.json"
    plano = {
        "idLote": "lote-1", "destino": str(tmp_path), "modo": "pasta",
        "etapas": {"proxies": True, "movimento": True, "fala": False},
        "preset": {"encoder": "cpu", "escala": "metade", "codec": "h264"},
        "estado": {"fase": "manifesto", "erro": None, "porArquivo": {}},
        "saidas": {}, "mapa": {str(path): str(path) for path in originals},
    }
    corrente.salvar_plano(str(plano_path), plano)
    c = corrente.Corrente(str(plano_path))
    c._itens = [{"caminho": str(path), "probe": {"duracao": 1, "fps": 30}}
                for path in originals]
    estado = {"closed": False, "submits": 0}

    class FakeConsumer:
        def __init__(self, **_kwargs):
            pass

        def submit(self):
            estado["submits"] += 1

        def close(self, cancel=False, **_kwargs):
            estado["closed"] = True
            return {"runs": 0, "ready": 0, "failed": 0,
                    "cancelled": bool(cancel)}

    def gerar(original_path, _probe, *_args, **_kwargs):
        if Path(original_path).name == "B.MOV":
            # O primeiro ready ja foi entregue ao worker e o produtor seguiu,
            # sem esperar o close/join que so ocorre antes de Movimento.
            assert estado == {"closed": False, "submits": 1}
        proxy = Path(corrente._gerar.caminho_proxy(original_path))
        proxy.parent.mkdir(exist_ok=True)
        proxy.write_bytes(b"proxy")
        return {"status": "ok", "proxy": str(proxy), "via": "cpu", "motivos": []}

    monkeypatch.setenv("DECUPAR_PROXY_READY_WARM", "1")
    monkeypatch.setattr(corrente._ready_consumer, "ReadyConsumer", FakeConsumer)
    monkeypatch.setattr(corrente._gerar, "gerar_um", gerar)
    monkeypatch.setattr(corrente._receita, "normalizar_via", lambda _via: "cpu")

    assert c._etapa_proxies() is True
    assert estado == {"closed": True, "submits": 2}

    def pipeline(_rotulo, _cmd, _cwd):
        assert estado["closed"] is True
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c._rodar_pipeline = pipeline
    assert c._etapa_movimento() is True


def test_w3_corrente_nao_inicia_movimento_se_timeout_forcou_cancelamento(
        tmp_path, monkeypatch):
    plano_path = tmp_path / "corrente.json"
    corrente.salvar_plano(str(plano_path), {
        "idLote": "lote-1", "destino": str(tmp_path), "modo": "pasta",
        "etapas": {"proxies": True, "movimento": True, "fala": False},
        "preset": {"encoder": "cpu", "escala": "metade", "codec": "h264"},
        "estado": {"fase": "manifesto", "erro": None, "porArquivo": {}},
        "saidas": {}, "mapa": {},
    })

    class StuckConsumer:
        def __init__(self, **_kwargs):
            pass

        def submit(self):
            raise AssertionError("sem fontes nao deve haver submit")

        def close(self, **_kwargs):
            return {"runs": 0, "ready": 0, "failed": 0, "cancelled": True,
                    "timed_out": True, "joined": True}

    monkeypatch.setenv("DECUPAR_PROXY_READY_WARM", "1")
    monkeypatch.setattr(corrente._ready_consumer, "ReadyConsumer", StuckConsumer)
    c = corrente.Corrente(str(plano_path))
    c._itens = []

    assert c._etapa_proxies() is False
    assert c.plano["estado"]["fase"] == "erro"
    assert "dois escritores" in c.plano["estado"]["erro"]
