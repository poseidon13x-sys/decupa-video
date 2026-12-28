# -*- coding: utf-8 -*-
"""Encerrar um subprocesso E OS FILHOS DELE — a árvore inteira.

`proc.kill()` mata só o processo que abrimos. O pipeline de decupagem abre
um `ProcessPoolExecutor` e ffmpegs de sprite; o pai morre, os netos ficam
comendo CPU e segurando o arquivo. Aqui a morte é por árvore: `taskkill /T`
no Windows, grupo de processos no macOS/Linux — e, se nada disso funcionar,
`kill()` como último recurso.

Só a árvore do PID que NÓS criamos é atingida — nunca um ffmpeg do editor.
"""
from __future__ import annotations

import os
import signal
import subprocess


def terminate_tree(proc, wait_s: float = 5.0) -> None:
    """Encerra somente a arvore do PID criado por este processo."""
    if proc is None or proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                timeout=wait_s,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        else:
            os.killpg(proc.pid, signal.SIGKILL)
        proc.wait(timeout=wait_s)
        return
    except Exception:
        pass
    try:
        proc.kill()
        proc.wait(timeout=wait_s)
    except Exception:
        pass
