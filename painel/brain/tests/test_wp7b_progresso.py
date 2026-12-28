# -*- coding: utf-8 -*-
"""wp7b — o progresso conta a mesma história em qualquer elo.

O que estes testes seguram:
  * a duração do material medida no manifesto FICA gravada (`saidas.material`)
    — ela existia no probe e era jogada fora;
  * o backup diz em qual dos dois passes está (copiar / conferir) e quanto já
    andou do LOTE, não só do arquivo da vez;
  * «quanto falta» só aparece onde a corrente MEDE (cópia, conferência e
    proxies) e só depois de amostra suficiente — chute vira mentira no rodapé;
  * «há quanto tempo este elo roda» aparece em TODAS as fases;
  * o elo não se repete no nome do arquivo («Decupando movimento · movimento»).
"""
import os

import pytest

from brain import corrente
from brain.ingest import manifesto as mod_manifesto
from brain.proxies import gerar as mod_gerar
from brain.proxies import receita as mod_receita

MB = 1048576
GB = 1073741824


def _plano(tmp_path, modo="cartao", etapas=None, nome="corrente.json"):
    origem = tmp_path / "cartao"
    destino = tmp_path / "evento"
    origem.mkdir(exist_ok=True)
    destino.mkdir(exist_ok=True)
    plano = {
        "versao": 1, "criadoEm": "2026-08-26T04:00:00+00:00", "modo": modo,
        "origem": str(origem), "destino": str(destino), "selecao": [],
        "etapas": etapas or {"backup": modo == "cartao", "proxies": False,
                             "movimento": False, "fala": False},
        "fala": {"modo": "todos", "arquivos": []},
        "preset": {"escala": "metade", "encoder": "libx264"},
        "mapa": {}, "estado": {"fase": "criado", "erro": None, "porArquivo": {}},
        "saidas": {}, "aterrissagem": {"estado": "pendente"},
        "pid": 0, "heartbeat": "",
    }
    caminho = str(tmp_path / nome)
    corrente.salvar_plano(caminho, plano)
    return caminho, origem, destino


def _selecionar(caminho, arquivos):
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a) for a in arquivos]
    corrente.salvar_plano(caminho, plano)


def _espiar(monkeypatch):
    """Todas as fotos do progresso, com a fase em que foram tiradas."""
    fotos = []
    real = corrente.Corrente._progresso

    def espiao(self, feitos, total, atual="", detalhe="", **metricas):
        real(self, feitos, total, atual, detalhe, **metricas)
        fotos.append((str(self.plano["estado"]["fase"]),
                      dict(self.plano["estado"]["progresso"])))

    monkeypatch.setattr(corrente.Corrente, "_progresso", espiao)
    return fotos


@pytest.fixture
def sem_ffmpeg(monkeypatch):
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", {
                            "fps": 30.0, "fps_medio": 30.0, "duracao": 4.0,
                            "largura": 1920, "altura": 1080, "frames": 120,
                            "audios": [], "timecode": "", "bytes": 10}))
    monkeypatch.setattr(mod_receita, "detectar_via", lambda *a, **k: "cpu")

    def fake_gerar(original, probe, escala="metade", via="cpu", **kw):
        alvo = mod_gerar.caminho_proxy(original)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        with open(alvo, "wb") as f:
            f.write(b"proxy")
        return {"status": "ok", "proxy": alvo, "via": via, "motivos": []}

    monkeypatch.setattr(mod_gerar, "gerar_um", fake_gerar)
    return fake_gerar


# ------------------------------------------------------- B1: material medido
def test_manifesto_grava_o_material_com_a_duracao_somada(tmp_path, monkeypatch):
    caminho, _origem, destino = _plano(tmp_path, modo="pasta")
    a = destino / "A.MOV"; a.write_bytes(b"a" * 500)
    b = destino / "B.MOV"; b.write_bytes(b"b" * 300)
    ruim = destino / "C.MOV"; ruim.write_bytes(b"c" * 100)
    _selecionar(caminho, [a, b, ruim])

    duracoes = {"A.MOV": 5.0, "B.MOV": 7.5}

    def classificar(cam, executar=None):
        nome = os.path.basename(cam)
        if nome not in duracoes:
            return "ilegivel", None
        return "ok", {"fps": 30.0, "fps_medio": 30.0, "duracao": duracoes[nome],
                      "largura": 1920, "altura": 1080, "frames": 150,
                      "audios": [], "timecode": "", "bytes": 10}

    monkeypatch.setattr(mod_manifesto, "classificar", classificar)

    assert corrente.Corrente(caminho).executar() == 0
    material = corrente.carregar_plano(caminho)["saidas"]["material"]
    # o ilegível conta como arquivo e como bytes, mas não tem duração
    assert material["arquivos"] == 3
    assert material["bytes"] == 900
    assert material["duracaoSeg"] == pytest.approx(12.5)


def test_material_nao_e_gravado_quando_nao_ha_lote(tmp_path, monkeypatch):
    """Fila só de resumo/ideia (semLote): nada a medir, nada a inventar."""
    caminho, _origem, _destino = _plano(tmp_path, modo="pasta")
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", {"duracao": 9.0}))

    assert corrente.Corrente(caminho).executar() == 0
    assert "material" not in corrente.carregar_plano(caminho)["saidas"]


# ------------------------------------------- B2: dois passes e régua do lote
def test_copia_e_conferencia_dizem_em_qual_passe_estao(tmp_path, sem_ffmpeg,
                                                       monkeypatch):
    caminho, origem, _destino = _plano(tmp_path, modo="cartao")
    arquivos = []
    for i in range(3):
        f = origem / "P{}.MOV".format(i)
        f.write_bytes(b"take" * (200 + i))
        arquivos.append(f)
    _selecionar(caminho, arquivos)
    fotos = _espiar(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0

    copiando = [p for f, p in fotos if p.get("detalhe") == "copiando"]
    conferindo = [p for f, p in fotos if p.get("detalhe") == "conferindo o backup"]
    assert copiando and conferindo

    assert all(p["passo"] == 1 and p["passos"] == 2 for p in copiando)
    assert all(p["passo"] == 2 and p["passos"] == 2 for p in conferindo)

    # a régua do LOTE só anda pra frente e fecha no total
    for lista in (copiando, conferindo):
        andados = [p["bytesFeitosLote"] for p in lista]
        assert andados == sorted(andados)
        assert all(p["bytesTotalLote"] > 0 for p in lista)
    fim = [p for f, p in fotos
           if f == "copiar" and p.get("detalhe") == "conferindo o backup"][-1]
    assert fim["bytesFeitosLote"] == fim["bytesTotalLote"]
    # os campos POR ARQUIVO continuam existindo do lado dos do lote
    assert "bytesFeitos" in copiando[0] and "bytesTotal" in copiando[0]


def test_fora_do_backup_ninguem_fala_em_passe(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, _origem, destino = _plano(
        tmp_path, modo="pasta",
        etapas={"backup": False, "proxies": True, "movimento": False, "fala": False})
    video = destino / "P1.MOV"; video.write_bytes(b"take")
    _selecionar(caminho, [video])
    fotos = _espiar(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0
    assert not [p for f, p in fotos if "passo" in p]


# --------------------------------------------------------------- B4: o «falta»
def test_eta_da_copia_so_aparece_depois_da_amostra(tmp_path, monkeypatch):
    caminho, _origem, _destino = _plano(tmp_path)
    maestro = corrente.Corrente(caminho)
    relogio = {"t": 1000.0}
    monkeypatch.setattr(corrente.time, "monotonic", lambda: relogio["t"])
    fotos = []
    monkeypatch.setattr(maestro, "_salvar", lambda: fotos.append(
        dict(maestro.plano["estado"]["progresso"])))

    maestro.plano["estado"]["fase"] = "copiar"
    maestro._lote = corrente.ReguaDoLote(4 * GB, passo=1, passos=2)
    medir = maestro._medidor_transferencia(0, 4, "A.MOV")

    relogio["t"] = 1002.0                      # 2 s: relógio curto demais
    medir(100 * MB, 1024 * MB)
    assert "etaSeg" not in fotos[-1]
    assert fotos[-1]["passo"] == 1 and fotos[-1]["passos"] == 2
    assert fotos[-1]["bytesFeitosLote"] == 100 * MB
    assert fotos[-1]["bytesTotalLote"] == 4 * GB

    relogio["t"] = 1006.0                      # 6 s, mas só 200 MB andados
    medir(200 * MB, 1024 * MB)
    assert "etaSeg" not in fotos[-1]

    relogio["t"] = 1010.0                      # 10 s e 1 GB: dá pra estimar
    medir(1024 * MB, 1024 * MB)
    # taxa = 1 GB / 10 s; faltam 3 GB → 30 s
    assert fotos[-1]["etaSeg"] == 30


def test_proxies_estimam_so_depois_de_dois_arquivos_gerados(
        tmp_path, monkeypatch):
    caminho, _origem, destino = _plano(
        tmp_path, modo="pasta",
        etapas={"backup": False, "proxies": True, "movimento": False, "fala": False})
    arquivos = []
    for nome in ("A.MOV", "B.MOV", "C.MOV", "D.MOV"):
        f = destino / nome
        f.write_bytes(b"take")
        arquivos.append(f)
    _selecionar(caminho, arquivos)

    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", {
                            "fps": 30.0, "fps_medio": 30.0, "duracao": 4.0,
                            "largura": 1920, "altura": 1080, "frames": 120,
                            "audios": [], "timecode": "", "bytes": 10}))
    monkeypatch.setattr(mod_receita, "detectar_via", lambda *a, **k: "cpu")
    relogio = {"t": 500.0}
    monkeypatch.setattr(corrente.time, "monotonic", lambda: relogio["t"])

    def fake_gerar(original, probe, escala="metade", via="cpu", **kw):
        alvo = mod_gerar.caminho_proxy(original)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        with open(alvo, "wb") as f:
            f.write(b"proxy")
        if os.path.basename(original) == "A.MOV":
            return {"status": "ja_existia", "proxy": alvo, "via": via, "motivos": []}
        relogio["t"] += 10.0                   # cada proxy gerado leva 10 s
        return {"status": "ok", "proxy": alvo, "via": via, "motivos": []}

    monkeypatch.setattr(mod_gerar, "gerar_um", fake_gerar)
    fotos = _espiar(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0
    proxies = [p for f, p in fotos if f == "proxies"]
    assert proxies

    # A não gerou nada (já existia) e B é a 1ª amostra: nada de estimativa
    assert all("etaSeg" not in p for p in proxies if p["feitos"] <= 2)
    # com B e C medidos (10 s cada), falta 1 arquivo → 10 s
    com_eta = [p for p in proxies if "etaSeg" in p]
    assert com_eta, "os proxies nunca estimaram"
    assert com_eta[0]["feitos"] == 3
    assert com_eta[0]["etaSeg"] == 10


def test_elos_sem_medicao_nunca_publicam_eta(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, _destino = _plano(
        tmp_path, modo="cartao",
        etapas={"backup": True, "proxies": True, "movimento": False, "fala": False})
    video = origem / "P1.MOV"; video.write_bytes(b"take" * 50)
    _selecionar(caminho, [video])
    fotos = _espiar(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0
    for fase, prog in fotos:
        if fase not in ("copiar", "proxies"):
            assert "etaSeg" not in prog, fase


# ------------------------------------------- B4: há quanto tempo o elo roda
def test_toda_foto_diz_ha_quanto_tempo_o_elo_roda(tmp_path, sem_ffmpeg,
                                                  monkeypatch):
    caminho, origem, _destino = _plano(
        tmp_path, modo="cartao",
        etapas={"backup": True, "proxies": True, "movimento": False, "fala": False})
    video = origem / "P1.MOV"; video.write_bytes(b"take" * 50)
    _selecionar(caminho, [video])
    fotos = _espiar(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0
    assert fotos
    for fase, prog in fotos:
        assert "decorridoSeg" in prog, fase
        assert isinstance(prog["decorridoSeg"], int)
        assert prog["decorridoSeg"] >= 0


# ------------------------------------------ B2: o elo não vira nome de arquivo
def test_progresso_do_pipeline_nao_repete_o_elo_no_lugar_do_arquivo(tmp_path):
    caminho, _origem, _destino = _plano(tmp_path, modo="pasta")
    maestro = corrente.Corrente(caminho)
    maestro.plano["estado"]["fase"] = "movimento"

    maestro._progresso_pipeline("movimento", "14/62 analisando fontes")

    prog = maestro.plano["estado"]["progresso"]
    assert prog["atual"] == ""                 # era «movimento» duas vezes
    assert prog["detalhe"] == "analisando fontes"
    assert prog["feitos"] == 14 and prog["total"] == 62


def test_verificacao_nao_faz_a_regua_do_lote_andar_para_tras(tmp_path, monkeypatch):
    """Aceite vivo do wp7b: durante «verificando» o lote voltava atrás.

    A releitura que confere o arquivo é trabalho do MESMO arquivo — o lote
    mostrava os bytes relidos («1,2 GB de 5 GB» virava «134 MB») e o «falta»
    sumia e voltava dobrado. A régua do lote conta só o que foi gravado."""
    caminho, _origem, _destino = _plano(tmp_path)
    maestro = corrente.Corrente(caminho)
    relogio = {"t": 0.0}
    monkeypatch.setattr(corrente.time, "monotonic", lambda: relogio["t"])
    fotos = []
    monkeypatch.setattr(maestro, "_salvar", lambda: fotos.append(
        dict(maestro.plano["estado"]["progresso"])))

    arquivo = 2 * GB
    maestro.plano["estado"]["fase"] = "copiar"
    maestro._lote = corrente.ReguaDoLote(2 * arquivo, passo=1, passos=2)

    for i in range(2):
        nome = "P{}.MOV".format(i)
        medir = maestro._medidor_transferencia(i, 2, nome)
        for pedaco in (1, 2, 3, 4):                 # copiando
            relogio["t"] += 6.0
            medir(pedaco * arquivo // 4, arquivo)
        for pedaco in (1, 2, 3, 4):                 # verificando (releitura)
            relogio["t"] += 3.0
            medir.verificacao(pedaco * arquivo // 4, arquivo)
        maestro._lote.fechar(arquivo)
        maestro._progresso(i + 1, 2, nome, "")

    andados = [f["bytesFeitosLote"] for f in fotos]
    assert andados == sorted(andados), andados      # nunca anda pra trás
    assert andados[-1] == 2 * arquivo               # e fecha no lote inteiro

    verificando = [f for f in fotos if f["detalhe"] == "verificando"]
    assert verificando
    # o lote fica parado no arquivo inteiro; o POR ARQUIVO mostra a releitura
    assert all(f["bytesFeitosLote"] % arquivo == 0 for f in verificando)
    assert verificando[0]["bytesFeitos"] < verificando[-1]["bytesFeitos"]

    etas = [f.get("etaSeg") for f in fotos]
    primeiro = next(i for i, e in enumerate(etas) if e is not None)
    assert all(e is not None for e in etas[primeiro:]), etas
