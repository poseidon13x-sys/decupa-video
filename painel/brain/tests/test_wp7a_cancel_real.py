# -*- coding: utf-8 -*-
"""wp7a — o «pare» chega de verdade no que está em voo.

Antes: o flag `.cancelar` só era lido nas fronteiras das etapas, então um
ffmpeg de 40 minutos (ou um pipeline mudo) continuava rodando depois de o
editor pedir para parar. Aqui provamos o contrário: o vigia mata a árvore em
voo, o proxy cortado no meio não vira falha nem sobra truncado no disco, a
conferência do backup para entre arquivos e o recibo diz onde parou.
"""
from __future__ import annotations

import os
import sys
import threading
import time

import pytest

from brain import corrente
from brain.ingest import conferir_backup as mod_conferir
from brain.ingest import manifesto as mod_manifesto
from brain.proxies import gerar as mod_gerar
from brain.proxies import receita as mod_receita
from brain.util import processos as mod_processos


def _stub_probe(fps=29.97, dur=5.0):
    return {"fps": fps, "fps_medio": fps, "duracao": dur, "frames": 150,
            "audios": [{"canais": 2, "taxa": 48000}], "timecode": "", "bytes": 10}


@pytest.fixture
def sem_ffmpeg(monkeypatch):
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", _stub_probe()))
    monkeypatch.setattr(mod_receita, "detectar_via", lambda *a, **kw: "cpu")


def _plano(tmp_path, modo="pasta", etapas=None, selecao=None):
    origem = tmp_path / "cartao"
    destino = tmp_path / "evento"
    origem.mkdir(exist_ok=True)
    destino.mkdir(exist_ok=True)
    plano = {
        "versao": 1, "criadoEm": "2026-08-26T04:00:00+00:00", "modo": modo,
        "origem": str(origem), "destino": str(destino),
        "selecao": selecao if selecao is not None else [],
        "etapas": etapas or {"backup": modo == "cartao", "proxies": False,
                             "movimento": False, "fala": False},
        "fala": {"modo": "todos", "arquivos": []},
        "preset": {"escala": "metade", "encoder": "libx264"},
        "mapa": {}, "estado": {"fase": "criado", "erro": None, "porArquivo": {}},
        "saidas": {}, "aterrissagem": {"estado": "pendente"},
        "pid": 0, "heartbeat": "",
    }
    caminho = str(tmp_path / "corrente.json")
    corrente.salvar_plano(caminho, plano)
    return caminho, origem, destino


class _ProcFalso:
    def __init__(self):
        self.pid = 4242
        self.morto = False

    def poll(self):
        return 0 if self.morto else None

    def wait(self, timeout=None):
        return 0


# ----------------------------------------------------- A1: vigia + A6: recibo
def test_vigia_mata_o_que_esta_em_voo_e_o_recibo_diz_onde_parou(tmp_path, monkeypatch):
    """O vigia não espera a etapa terminar: mata ffmpeg e árvore do pipeline.
    Quem CONSOME o flag continua sendo só o `_abortar_se_cancelada()`."""
    caminho, _origem, _destino = _plano(tmp_path)
    c = corrente.Corrente(caminho)
    mortes = {"ffmpeg": 0, "arvore": []}
    monkeypatch.setattr(corrente._gerar, "cancelar_ffmpegs_ativos",
                        lambda: mortes.__setitem__("ffmpeg", mortes["ffmpeg"] + 1))
    monkeypatch.setattr(corrente._processos, "terminate_tree",
                        lambda proc, **kw: mortes["arvore"].append(proc))
    proc = _ProcFalso()
    c._proc = proc

    vigia = threading.Thread(target=c._vigia_cancel, daemon=True)
    vigia.start()
    try:
        open(caminho + ".cancelar", "w").close()
        assert c._cancel_event.wait(timeout=3)
        prazo = time.monotonic() + 3
        while time.monotonic() < prazo and not mortes["arvore"]:
            time.sleep(0.05)
        assert mortes["ffmpeg"] >= 1
        assert proc in mortes["arvore"]
        # o vigia NÃO consome o flag — isso é da fronteira segura
        assert os.path.exists(caminho + ".cancelar")
    finally:
        c._parar_hb.set()
        vigia.join(timeout=3)

    est = c.plano["estado"]
    est["fase"] = "proxies"
    c._elo_atual = "proxies"
    est["progresso"] = {"feitos": 11, "total": 31, "atual": "P1053888.MOV",
                        "detalhe": "gerando proxy"}
    assert c._abortar_se_cancelada() is True
    assert est["fase"] == "cancelada" and est["erro"] is None
    assert est["paradaEm"] == {
        "elo": "proxies", "atual": "P1053888.MOV", "feitos": 11, "total": 31,
        "detalhe": "gerando proxy", "em": est["paradaEm"]["em"]}
    assert est["paradaEm"]["em"]
    assert not os.path.exists(caminho + ".cancelar")


def test_aborta_pelo_evento_mesmo_com_o_flag_ja_consumido(tmp_path):
    """O flag some no primeiro aborto; o evento é a memória do pedido."""
    caminho, _origem, _destino = _plano(tmp_path)
    c = corrente.Corrente(caminho)
    c._cancel_event.set()
    assert not os.path.exists(caminho + ".cancelar")
    assert c._abortar_se_cancelada() is True
    assert c.plano["estado"]["fase"] == "cancelada"


# ---------------------------------------------------- A2: proxy cortado ao meio
def test_proxy_cortado_no_meio_nao_deixa_arquivo_parcial_nem_vira_falha(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, _origem, destino = _plano(
        tmp_path, modo="pasta",
        etapas={"backup": False, "proxies": True, "movimento": False, "fala": False})
    a = destino / "P1.MOV"; a.write_bytes(b"take um")
    b = destino / "P2.MOV"; b.write_bytes(b"take dois")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    corrente.salvar_plano(caminho, plano)

    c = corrente.Corrente(caminho)
    chamadas = []
    parciais = []

    def gerar_lento(original, probe, escala="metade", via="cpu", **kw):
        chamadas.append(original)
        alvo = mod_gerar.caminho_proxy(original)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        part = os.path.splitext(alvo)[0] + ".part.mov"
        with open(part, "wb") as f:            # transcodificação pela metade
            f.write(b"proxy truncado")
        parciais.append(part)
        open(caminho + ".cancelar", "w").close()
        assert c._cancel_event.wait(timeout=5), "o vigia não viu o pedido de parar"
        return {"status": "falha", "proxy": None, "via": via,
                "motivos": ["ffmpeg morto no meio"]}

    monkeypatch.setattr(mod_gerar, "gerar_um", gerar_lento)

    assert c.executar() == 2
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "cancelada"
    assert p["estado"]["paradaEm"]["elo"] == "proxies"
    assert len(chamadas) == 1, "cancelada não pede retentativa"
    fa = p["estado"]["porArquivo"]["P1.MOV"]
    assert fa["proxy"] == "cancelado"
    assert "proxy_via" not in fa
    assert "P1.MOV" not in (p["saidas"].get("contingencia") or [])
    for part in parciais:
        assert not os.path.exists(part), "proxy truncado ficou no disco"
    assert not os.path.exists(mod_gerar.caminho_proxy(str(a)))


# ------------------------------------------------- A3: pipeline sem readline
def test_rodar_pipeline_cancela_subprocesso_silencioso_em_menos_de_2s(tmp_path):
    caminho, _origem, _destino = _plano(tmp_path)
    c = corrente.Corrente(caminho)
    gatilho = threading.Timer(0.2, lambda: open(caminho + ".cancelar", "w").close())
    gatilho.start()
    comeco = time.monotonic()
    try:
        r = c._rodar_pipeline(
            "ideia", [sys.executable, "-c", "import time; time.sleep(60)"],
            str(tmp_path))
    finally:
        gatilho.cancel()
    levou = time.monotonic() - comeco
    assert r["motivo"] == "cancelada"
    assert r["ok"] is False
    assert levou < 2.0, "o laço ficou preso no readline do processo mudo"
    assert c._proc is None


def test_rodar_pipeline_ainda_le_os_eventos_do_pipeline(tmp_path):
    """A troca do readline pela fila não pode comer PROGRESS/XML/RESUMO/ERRO."""
    caminho, _origem, _destino = _plano(tmp_path)
    c = corrente.Corrente(caminho)
    r = c._rodar_pipeline(
        "movimento",
        [sys.executable, "-c",
         "print('PROGRESS 2/5 analisando fontes');"
         "print('XML C:/saida/um.xml');"
         "print('RESUMO {\"ok\": true}')"],
        str(tmp_path))
    assert r["ok"] is True
    assert r["xmls"] == ["C:/saida/um.xml"]
    assert r["resumo"] == {"ok": True}
    prog = c.plano["estado"]["progresso"]
    assert prog["feitos"] == 2 and prog["total"] == 5
    assert prog["detalhe"] == "analisando fontes"


# --------------------------------------- A4: conferência cancelável e sem reler
def test_conferir_lote_para_entre_arquivos_quando_o_editor_cancela(tmp_path):
    mapa = {}
    (tmp_path / "o").mkdir(); (tmp_path / "d").mkdir()
    for i in range(3):
        o = tmp_path / "o" / "P{}.MOV".format(i)
        o.write_bytes(b"take-" + str(i).encode() * 50)
        d = tmp_path / "d" / "P{}.MOV".format(i)
        d.write_bytes(o.read_bytes())
        mapa[str(o)] = str(d)

    feitos = {"n": 0}

    def cancelado():
        return feitos["n"] >= 1

    r = mod_conferir.conferir_lote(
        mapa, lambda f, t, res: feitos.__setitem__("n", f), cancelado=cancelado)
    assert r["veredito"] == "cancelada"
    assert r["conferidos"] == 1 and r["total"] == 3


def test_conferir_par_com_hash_esperado_nao_abre_a_origem(tmp_path, monkeypatch):
    """A origem já foi lida e comparada na cópia; reler o cartão inteiro de
    novo dobrava o tempo do backup sem responder nada novo."""
    o = tmp_path / "P1.MOV"; o.write_bytes(b"take de evento")
    d = tmp_path / "P1_destino.MOV"; d.write_bytes(b"take de evento")
    esperado = mod_conferir._hash_arquivo(str(d))

    lidos = []
    real = mod_conferir._hash_arquivo

    def espiao(caminho, progresso=None):
        lidos.append(caminho)
        return real(caminho, progresso) if progresso else real(caminho)

    monkeypatch.setattr(mod_conferir, "_hash_arquivo", espiao)
    r = mod_conferir.conferir_par(str(o), str(d), hash_esperado=esperado)
    assert r["ok"] is True
    assert r["hash"] == esperado
    assert lidos == [str(d)], "a origem foi relida à toa"

    lidos.clear()
    ruim = mod_conferir.conferir_par(str(o), str(d), hash_esperado="0" * 32)
    assert ruim["ok"] is False
    assert lidos == [str(d)]

    lidos.clear()                       # sem hash esperado: plano antigo
    velho = mod_conferir.conferir_par(str(o), str(d))
    assert velho["ok"] is True
    assert sorted(lidos) == sorted([str(d), str(o)])


def test_corrente_guarda_o_hash_da_copia_e_a_auditoria_nao_rele_o_cartao(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano(tmp_path, modo="cartao")
    sel = []
    for i in range(2):
        f = origem / "P{}.MOV".format(i)
        f.write_bytes(b"take " + str(i).encode() * 2000)
        sel.append(str(f))
    (origem / "Proxies").mkdir()
    (origem / "Proxies" / "P0_Proxy.mov").write_bytes(b"proxy do cartao" * 100)
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = sel
    corrente.salvar_plano(caminho, plano)

    lidos = []
    real = mod_conferir._hash_arquivo

    def espiao(cam, progresso=None):
        lidos.append(cam)
        return real(cam, progresso) if progresso else real(cam)

    monkeypatch.setattr(mod_conferir, "_hash_arquivo", espiao)

    fotos = []
    real_progresso = corrente.Corrente._progresso

    def espiar_progresso(self, feitos, total, atual="", detalhe="", **metricas):
        real_progresso(self, feitos, total, atual, detalhe, **metricas)
        fotos.append(dict(self.plano["estado"]["progresso"]))

    monkeypatch.setattr(corrente.Corrente, "_progresso", espiar_progresso)

    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert p["saidas"]["backup"]["veredito"] == "ok"

    fa = p["estado"]["porArquivo"]["P0.MOV"]
    assert len(fa["hash"]) == 32 and fa["bytes"] > 0
    assert len(fa["proxy_hash"]) == 32 and fa["proxy_bytes"] > 0
    assert p["estado"]["porArquivo"]["P1.MOV"]["hash"]

    # a auditoria releu só o destino
    assert lidos, "a auditoria não conferiu nada"
    for cam in lidos:
        assert str(destino) in cam, "a auditoria releu o cartão: " + cam

    conferindo = [f for f in fotos if f.get("detalhe") == "conferindo o backup"]
    assert conferindo, "a conferência não publicou progresso"
    assert conferindo[-1]["bytesTotal"] > 0
    assert conferindo[-1]["bytesFeitos"] == conferindo[-1]["bytesTotal"]
    assert conferindo[-1]["percentual"] == 100


def test_corrente_cancelada_na_conferencia_nao_vira_erro(tmp_path, sem_ffmpeg,
                                                         monkeypatch):
    caminho, origem, _destino = _plano(tmp_path, modo="cartao")
    sel = []
    for i in range(3):
        f = origem / "P{}.MOV".format(i)
        f.write_bytes(b"take " + str(i).encode())
        sel.append(str(f))
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = sel
    corrente.salvar_plano(caminho, plano)

    real = mod_conferir.conferir_par

    def cancela_no_primeiro(origem_, destino_, **kw):
        open(caminho + ".cancelar", "w").close()
        return real(origem_, destino_, **kw)

    monkeypatch.setattr(mod_conferir, "conferir_par", cancela_no_primeiro)
    assert corrente.Corrente(caminho).executar() == 2
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "cancelada"
    assert p["estado"]["erro"] is None
    assert p["estado"]["paradaEm"]["elo"] == "copiar"
    assert "backup" not in p["saidas"], "auditoria pela metade não vira veredito"


# ------------------------------------------------------------- util partilhado
def test_terminate_tree_e_um_util_partilhado(tmp_path):
    from brain.proxies import ready_consumer

    assert ready_consumer._terminate_tree is mod_processos.terminate_tree
    proc = mod_processos.subprocess.Popen(
        [sys.executable, "-c", "import time; time.sleep(60)"])
    comeco = time.monotonic()
    mod_processos.terminate_tree(proc)
    assert proc.poll() is not None
    assert time.monotonic() - comeco < 8
