# -*- coding: utf-8 -*-
"""FALAS — `corrente._etapa_fala` publica no livro (spec 2026-08-26 §4.9, plano
Task 1.25): com `plano.resumo.pasta` o comando leva `--livro/--livro-lote/
--livro-rotulo`, `livro.marcar(na_fila)` roda ANTES do pipeline e `erro` depois
da falha; sem pasta, o comportamento antigo fica intocado (pino)."""
import os

from brain import corrente
from brain.falas import livro


def _maestro(tmp_path, com_pasta=True):
    projeto = tmp_path / "_decupar" / "p1"          # a pasta de trabalho do projeto
    projeto.mkdir(parents=True)
    lote = tmp_path / "_decupar" / "lotes" / "2026-08-26T14-02"   # o lote da Fila
    lote.mkdir(parents=True)
    caminho = lote / "corrente.json"
    itens = []
    for i in range(2):
        original = tmp_path / "F{}.MOV".format(i + 1)
        original.write_bytes(b"original")
        itens.append({"caminho": str(original), "probe": {"fps": 29.97}})
    plano = {
        "destino": str(tmp_path), "nomeLote": "evento 1",
        "etapas": {"fala": True}, "fala": {"modo": "todos", "arquivos": []},
        "estado": {"fase": "proxies", "erro": None, "porArquivo": {}},
        "saidas": {},
    }
    if com_pasta:
        plano["resumo"] = {"pasta": str(projeto)}
    corrente.salvar_plano(str(caminho), plano)
    maestro = corrente.Corrente(str(caminho))
    maestro._itens = itens
    return maestro, projeto, lote


def _python_fake(tmp_path, monkeypatch):
    py = tmp_path / "python.exe"
    py.write_bytes(b"exe")
    monkeypatch.setattr(corrente, "resolver_python_narrativa", lambda _r: str(py))


def test_com_pasta_o_cmd_leva_livro_e_marca_na_fila_antes(tmp_path, monkeypatch):
    _python_fake(tmp_path, monkeypatch)
    maestro, projeto, lote = _maestro(tmp_path)
    vistos = {}

    def rodar(rotulo, cmd, cwd):
        vistos["cmd"] = list(cmd)
        vistos["livro"] = livro.ler(projeto)
        return {"ok": True, "xmls": [], "resumo": {"takes": 2}, "motivo": ""}

    maestro._rodar_pipeline = rodar
    assert maestro._etapa_fala() is True
    cmd = vistos["cmd"]
    i = cmd.index("--livro")
    assert cmd[i + 1] == str(projeto)
    assert cmd[cmd.index("--livro-lote") + 1] == "2026-08-26T14-02"
    assert cmd[cmd.index("--livro-rotulo") + 1] == "evento 1 · fila"
    ent = vistos["livro"]["entradas"]["lote:2026-08-26T14-02"]
    assert ent["estado"] == "na_fila", "marcado ANTES de rodar"
    assert ent["rotulo"] == "evento 1 · fila", "a entrada nasce com nome"
    assert sorted(f["arquivo"] for f in ent["fontes"].values()) == ["F1.MOV", "F2.MOV"]
    assert all(f["estado"] == "na_fila" for f in ent["fontes"].values())
    # pipeline ok: a corrente não mexe (quem publica `ok` é o próprio pipeline com --livro)
    assert livro.ler(projeto)["entradas"]["lote:2026-08-26T14-02"]["estado"] == "na_fila"
    por = maestro.plano["estado"]["porArquivo"]
    assert por["F1.MOV"]["fala"] == "ok" and por["F2.MOV"]["fala"] == "ok"


def test_falha_marca_erro_com_o_motivo(tmp_path, monkeypatch):
    _python_fake(tmp_path, monkeypatch)
    maestro, projeto, lote = _maestro(tmp_path)
    maestro._rodar_pipeline = lambda *_a: {
        "ok": False, "xmls": [], "resumo": None, "motivo": "componente Narrativa não instalado"}
    assert maestro._etapa_fala() is True
    ent = livro.ler(projeto)["entradas"]["lote:2026-08-26T14-02"]
    assert ent["estado"] == "erro" and ent["erro"] == "componente Narrativa não instalado"
    assert all(f["estado"] == "erro" for f in ent["fontes"].values())
    por = maestro.plano["estado"]["porArquivo"]
    assert por["F1.MOV"]["fala"] == "erro"


def test_sem_pasta_de_trabalho_o_comportamento_antigo_fica_intocado(tmp_path, monkeypatch):
    _python_fake(tmp_path, monkeypatch)
    maestro, projeto, lote = _maestro(tmp_path, com_pasta=False)
    vistos = {}
    maestro._rodar_pipeline = lambda rotulo, cmd, cwd: vistos.update({"cmd": list(cmd)}) or {
        "ok": True, "xmls": [], "resumo": {}, "motivo": ""}
    assert maestro._etapa_fala() is True
    assert "--livro" not in vistos["cmd"]
    assert not (projeto / "falas").exists()
    assert maestro.plano["estado"]["porArquivo"]["F1.MOV"]["fala"] == "ok"


def test_pasta_que_nao_existe_e_livro_quebrado_nunca_derrubam_a_fila(tmp_path, monkeypatch):
    _python_fake(tmp_path, monkeypatch)
    maestro, projeto, lote = _maestro(tmp_path)
    maestro.plano["resumo"]["pasta"] = str(tmp_path / "nao" / "existe")
    vistos = {}
    maestro._rodar_pipeline = lambda rotulo, cmd, cwd: vistos.update({"cmd": list(cmd)}) or {
        "ok": True, "xmls": [], "resumo": {}, "motivo": ""}
    assert maestro._etapa_fala() is True
    assert "--livro" not in vistos["cmd"]
    # livro que explode ao marcar: a fila segue
    maestro2, projeto2, _ = _maestro(tmp_path / "b")
    monkeypatch.setattr(livro, "marcar", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("disco cheio")))
    maestro2._rodar_pipeline = lambda *_a: {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}
    assert maestro2._etapa_fala() is True


# ---------------------------------------------------------------- fala 2.0
# FONTE com `elo: "fala"` (asr.py) vai para porArquivo[nome].fala e NUNCA para
# a lista `itens` do movimento; o comando da fala NÃO muda (as escolhas do
# motor vêm do falas/config.json do livro); corrente.log guarda o que o
# pipeline imprimiu, ao lado do corrente.json.

def test_o_comando_da_fala_nao_ganha_flags_novas(tmp_path, monkeypatch):
    _python_fake(tmp_path, monkeypatch)
    maestro, projeto, lote = _maestro(tmp_path)
    vistos = {}
    maestro._rodar_pipeline = lambda rotulo, cmd, cwd: vistos.update({"cmd": list(cmd)}) or {
        "ok": True, "xmls": [], "resumo": {}, "motivo": ""}
    maestro._etapa_fala()
    cmd = vistos["cmd"]
    assert cmd[1].replace("\\", "/").endswith("brain/narrativa/pipeline_narrativa.py")
    assert cmd[4:] == ["--livro", str(projeto), "--livro-lote", "2026-08-26T14-02",
                       "--livro-rotulo", "evento 1 · fila"]


def test_fonte_da_fala_vai_para_porarquivo_e_nao_para_os_itens(tmp_path, monkeypatch):
    _python_fake(tmp_path, monkeypatch)
    maestro, projeto, lote = _maestro(tmp_path)
    maestro.plano["estado"]["itens"] = [{"id": "F1", "nome": "F1.MOV", "estado": "movimento_ok"}]
    maestro.plano["estado"]["porArquivo"] = {"F1.MOV": {"fala": "na_fila", "movimento": "movimento_ok"},
                                             "F2.MOV": {"fala": "na_fila"}}
    maestro._evento_fonte({"id": "F1", "nome": "F1.MOV", "elo": "fala",
                           "estado": "transcrito", "fonte_asr": "eleven"})
    por = maestro.plano["estado"]["porArquivo"]
    assert por["F1.MOV"]["fala"] == "transcrito" and por["F1.MOV"]["fala_asr"] == "eleven"
    assert por["F1.MOV"]["movimento"] == "movimento_ok"
    assert maestro.plano["estado"]["itens"][0]["estado"] == "movimento_ok", \
        "a fala nunca pinta a lista do movimento"
    # erro de uma janela não é apagado por outra janela do mesmo arquivo
    maestro._evento_fonte({"id": "F2__j1", "nome": "F2.MOV", "elo": "fala", "estado": "erro",
                           "fonte_asr": "whisperx"})
    maestro._evento_fonte({"id": "F2__j2", "nome": "F2.MOV", "elo": "fala", "estado": "cache",
                           "fonte_asr": "eleven"})
    assert por["F2.MOV"]["fala"] == "erro"
    # arquivo que a etapa não pôs na lista não é inventado
    maestro._evento_fonte({"id": "X", "nome": "X.MOV", "elo": "fala", "estado": "cache"})
    assert "X.MOV" not in por
    # estado desconhecido é ignorado
    maestro._evento_fonte({"id": "F1", "nome": "F1.MOV", "elo": "fala", "estado": "ouro"})
    assert por["F1.MOV"]["fala"] == "transcrito"
    # corrente.json gravado com o espelho
    salvo = corrente.carregar_plano(str(lote / "corrente.json"))
    assert salvo["estado"]["porArquivo"]["F1.MOV"]["fala"] == "transcrito"


def test_fonte_do_movimento_continua_como_antes(tmp_path, monkeypatch):
    maestro, projeto, lote = _maestro(tmp_path)
    maestro.plano["estado"]["itens"] = [{"id": "F1", "nome": "F1.MOV", "estado": "aguardando"}]
    maestro._evento_fonte({"id": "F1", "estado": "movimento_ok"})
    assert maestro.plano["estado"]["itens"][0]["estado"] == "movimento_ok"
    assert maestro.plano["estado"]["porArquivo"]["F1.MOV"]["movimento"] == "movimento_ok"


def test_corrente_log_guarda_a_saida_do_pipeline(tmp_path, monkeypatch):
    import json as _json
    import sys as _sys
    maestro, projeto, lote = _maestro(tmp_path)
    maestro.plano["estado"]["porArquivo"] = {"F1.MOV": {"fala": "na_fila"}}
    evento = _json.dumps({"id": "F1", "nome": "F1.MOV", "elo": "fala",
                          "estado": "transcrito", "fonte_asr": "whisperx"})
    codigo = ("import sys; print('PROGRESS 0/1 transcrevendo F1.MOV (WhisperX · CPU)'); "
              "print('FONTE ' + sys.argv[1]); print('AVISO algo leigo', file=sys.stderr); "
              "print('RESUMO {}')")
    r = maestro._rodar_pipeline("fala", [_sys.executable, "-c", codigo, evento], str(tmp_path))
    assert r["ok"] is True
    log = (lote / "corrente.log").read_text(encoding="utf-8")
    assert "fala · tentativa 1" in log
    assert "PROGRESS 0/1 transcrevendo F1.MOV (WhisperX · CPU)" in log
    assert "AVISO algo leigo" in log, "stderr também vai para o diário"
    assert "== fim · fala · código 0" in log
    assert maestro.plano["estado"]["porArquivo"]["F1.MOV"]["fala"] == "transcrito"


def test_corrente_log_que_nao_grava_nao_derruba_a_fila(tmp_path, monkeypatch):
    import sys as _sys
    maestro, projeto, lote = _maestro(tmp_path)
    (lote / "corrente.log").mkdir()          # vira pasta: abrir para escrever falha
    r = maestro._rodar_pipeline("fala", [_sys.executable, "-c", "print('RESUMO {}')"],
                                str(tmp_path))
    assert r["ok"] is True and r["resumo"] == {}
