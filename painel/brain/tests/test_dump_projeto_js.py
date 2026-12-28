# -*- coding: utf-8 -*-
"""Dump de TODAS as sequencias do projeto (usados geral, spec §F2.2)."""
from pathlib import Path

# jsx mora na raiz do repo (jsx/), nao em extension-vibe/jsx (que nao existe).
EDITAR = (Path(__file__).resolve().parents[2] / "jsx" / "editar.jsx").read_text(encoding="utf-8")

def test_dump_projeto_existe_e_marca_ativa():
    assert "function editarDumpProjeto" in EDITAR
    corpo = EDITAR.split("function editarDumpProjeto")[1].split("\nfunction ")[0]
    assert "app.project.sequences" in corpo
    assert "ativaId" in corpo

def test_dump_seq_extraido_e_reusado():
    # o miolo por-sequencia vira helper unico usado pelos dois dumps
    assert EDITAR.count("_dumpUmaSequencia(") >= 2


def test_dump_ignora_sequencias_tecnicas_que_contem_todos_os_takes():
    corpo = EDITAR.split("function editarDumpProjeto")[1].split("\nfunction ")[0]
    assert "_edSequenciaTecnica" in corpo
    assert "continue" in corpo
