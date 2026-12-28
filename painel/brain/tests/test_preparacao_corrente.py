# -*- coding: utf-8 -*-
"""Preparação automática — a corrente (maestro): ordem, remap, retomada,
retentativa, trava de sanidade, cancelamento e relatório."""
import json
import os
import sys

import pytest

from brain import corrente
from brain.ingest import copiar as mod_copiar
from brain.ingest import manifesto as mod_manifesto
from brain.proxies import gerar as mod_gerar
from brain.proxies import receita as mod_receita


def _plano_base(tmp_path, modo="cartao", etapas=None, selecao=None):
    origem = tmp_path / "cartao"
    destino = tmp_path / "evento"
    origem.mkdir(exist_ok=True)
    destino.mkdir(exist_ok=True)
    plano = {
        "versao": 1, "criadoEm": "2026-07-26T04:00:00+00:00", "modo": modo,
        "origem": str(origem), "destino": str(destino),
        "selecao": selecao if selecao is not None else [],
        "etapas": etapas or {"backup": modo == "cartao", "proxies": True,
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


def _stub_probe(fps=29.97, dur=5.0):
    return {"fps": fps, "fps_medio": fps, "duracao": dur, "frames": 150,
            "audios": [{"canais": 2, "taxa": 48000}], "timecode": "", "bytes": 10}


@pytest.fixture
def sem_ffmpeg(monkeypatch):
    """Isola a corrente do ffmpeg real: probe/gerar viram stubs controláveis."""
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", _stub_probe()))
    monkeypatch.setattr(mod_receita, "detectar_via", lambda *args, **kwargs: "cpu")

    def fake_gerar(original, probe, escala="metade", via="cpu", **kw):
        alvo = mod_gerar.caminho_proxy(original)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        with open(alvo, "wb") as f:
            f.write(b"proxy")
        return {"status": "ok", "proxy": alvo, "via": via, "motivos": []}
    monkeypatch.setattr(mod_gerar, "gerar_um", fake_gerar)
    return fake_gerar


def test_corrente_cartao_copia_remapeia_e_gera_proxies(tmp_path, sem_ffmpeg):
    caminho, origem, destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"; a.write_bytes(b"take1" * 100)
    b = origem / "P2.MOV"; b.write_bytes(b"take2" * 100)
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    corrente.salvar_plano(caminho, plano)

    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida"
    # remap: o mapa aponta pro DESTINO e os arquivos existem lá
    assert p["mapa"][str(a)] == os.path.join(str(destino), "P1.MOV")
    assert os.path.exists(p["mapa"][str(b)])
    # proxies gerados no destino, nunca no cartão
    assert os.path.exists(os.path.join(str(destino), "Proxies", "P1_Proxy.mov"))
    assert not os.path.exists(os.path.join(str(origem), "Proxies"))
    assert p["relatorio"]["copiados"] == 2
    assert p["relatorio"]["proxies"] == 2
    assert p["aterrissagem"]["estado"] == "pendente"


def test_corrente_modo_pasta_nao_copia(tmp_path, sem_ffmpeg):
    caminho, origem, destino = _plano_base(tmp_path, modo="pasta")
    a = destino / "P1.MOV"; a.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    corrente.salvar_plano(caminho, plano)
    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    p = corrente.carregar_plano(caminho)
    assert p["mapa"] == {str(a): str(a)}   # identidade
    assert p["relatorio"]["proxies"] == 1


def test_corrente_recusa_processar_cartao_sem_backup(tmp_path, sem_ffmpeg):
    caminho, origem, _destino = _plano_base(
        tmp_path, etapas={"backup": False, "proxies": True,
                          "movimento": False, "fala": False})
    video = origem / "P1.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    corrente.salvar_plano(caminho, plano)

    assert corrente.Corrente(caminho).executar() == 1
    salvo = corrente.carregar_plano(caminho)
    assert salvo["mapa"] == {}
    assert salvo["estado"]["fase"] == "erro"
    assert "backup" in salvo["estado"]["erro"].lower()


def test_dois_lotes_no_mesmo_destino_tem_recuperacao_separada(tmp_path):
    caminho_base, _origem, destino = _plano_base(tmp_path, modo="pasta")
    plano = corrente.carregar_plano(caminho_base)
    caminhos = []
    for ident in ("cartao-a", "cartao-b"):
        caminho = destino / "_decupar" / "lotes" / ident / "corrente.json"
        caminho.parent.mkdir(parents=True)
        corrente.salvar_plano(str(caminho), dict(plano, idLote=ident))
        caminhos.append(corrente.Corrente(str(caminho))._workdir)

    assert caminhos == [
        str(destino / "_decupar" / "lotes" / "cartao-a"),
        str(destino / "_decupar" / "lotes" / "cartao-b"),
    ]
    assert caminhos[0] != caminhos[1]


def test_so_backup_e_proxies_termina_sem_decupar(tmp_path, sem_ffmpeg):
    caminho, origem, _destino = _plano_base(
        tmp_path, etapas={"backup": True, "proxies": True,
                          "movimento": False, "fala": False})
    video = origem / "P1.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    corrente.salvar_plano(caminho, plano)

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = lambda *_args: pytest.fail("não deveria decupar")
    assert c.executar() == 0
    salvo = corrente.carregar_plano(caminho)
    assert salvo["estado"]["fase"] == "concluida"
    assert salvo["relatorio"]["copiados"] == 1
    assert salvo["relatorio"]["proxies"] == 1
    assert "resumo_movimento" not in salvo["saidas"]
    assert "resumo_fala" not in salvo["saidas"]


def test_quatro_caixas_rodam_ate_movimento_e_fala_sem_novo_portao(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, _destino = _plano_base(
        tmp_path, etapas={"backup": True, "proxies": True,
                          "movimento": True, "fala": True})
    fala = origem / "FALA.MOV"
    apoio = origem / "APOIO.MOV"
    fala.write_bytes(b"fala")
    apoio.write_bytes(b"apoio")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(fala), str(apoio)]
    plano["fala"] = {"modo": "selecao", "arquivos": [str(fala)]}
    corrente.salvar_plano(caminho, plano)

    existe_real = corrente.os.path.exists
    monkeypatch.setattr(
        corrente.os.path, "exists",
        lambda p: True if ".venv-narrativa" in str(p) else existe_real(p))
    chamadas = []

    def pipeline(rotulo, _cmd, _cwd):
        chamadas.append(rotulo)
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = pipeline
    assert c.executar() == 0
    assert chamadas == ["movimento", "fala"]
    assert corrente.carregar_plano(caminho)["estado"]["fase"] == "concluida"


def test_movimento_entrega_ao_xml_o_formato_medido_do_lote(
        tmp_path, sem_ffmpeg, monkeypatch):
    """O lote S1 media 3840x2160@29,97, mas `gerar_manifest_pasta` deixava
    `sequencia: null`; o pipeline herdava o default Sony 5888x3312."""
    caminho, _origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": True, "movimento": True, "fala": False})
    video = destino / "C2363.MP4"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    corrente.salvar_plano(caminho, plano)

    probe = dict(_stub_probe(), largura=3840, altura=2160)
    monkeypatch.setattr(
        mod_manifesto, "classificar",
        lambda _c, executar=None: ("ok", probe))
    recebido = {}

    def pipeline(rotulo, cmd, _cwd):
        assert rotulo == "movimento"
        recebido.update(json.loads(open(cmd[2], encoding="utf-8").read()))
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = pipeline
    assert c.executar() == 0
    assert recebido["sequencia"] == {
        "w": 3840, "h": 2160, "fps": pytest.approx(29.97),
        "par": 1.0, "fields": 0,
    }


def test_movimento_prefere_formato_da_timeline_ao_tamanho_do_bruto(
        tmp_path, sem_ffmpeg, monkeypatch):
    """A fila nasce numa timeline 4K, embora os originais Panasonic meçam
    5888x3312. A sequência decupada precisa continuar sendo a timeline 4K."""
    caminho, _origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": True, "movimento": True, "fala": False})
    video = destino / "P1054120.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    plano["sequencia"] = {"w": 3840, "h": 2160, "fps": 30000 / 1001}
    corrente.salvar_plano(caminho, plano)

    probe = dict(_stub_probe(), largura=5888, altura=3312, fps=30000 / 1001)
    monkeypatch.setattr(
        mod_manifesto, "classificar",
        lambda _c, executar=None: ("ok", probe))
    recebido = {}

    def pipeline(rotulo, cmd, _cwd):
        assert rotulo == "movimento"
        recebido.update(json.loads(open(cmd[2], encoding="utf-8").read()))
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = pipeline
    assert c.executar() == 0
    assert recebido["sequencia"] == {
        "w": 3840, "h": 2160, "fps": pytest.approx(30000 / 1001),
        "par": 1.0, "fields": 0,
    }
    salvo = corrente.carregar_plano(caminho)
    assert salvo["saidas"]["formato"] == {
        "w": 3840, "h": 2160, "fps": pytest.approx(30000 / 1001),
    }
    assert salvo["saidas"]["formato_material"] == {
        "w": 5888, "h": 3312, "fps": pytest.approx(29.97),
        "arquivos": 1, "variantes": 1,
    }


def test_corrente_prova_prores_e_entrega_a_via_ao_gerador(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano_base(tmp_path, modo="pasta")
    video = destino / "P1.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    plano["preset"] = {"escala": "adaptativa", "encoder": "auto",
                        "codec": "prores"}
    corrente.salvar_plano(caminho, plano)
    chamadas = []
    provas = []

    def detectar(origem=None, probe=None, executar=None, codec="h264"):
        provas.append((origem, probe, codec))
        return "prores_videotoolbox"

    def fake_gerar(original, probe, escala="metade", via="cpu", **kwargs):
        chamadas.append((escala, via, kwargs.get("codec")))
        alvo = mod_gerar.caminho_proxy(original)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        with open(alvo, "wb") as f:
            f.write(b"proxy")
        return {"status": "ok", "proxy": alvo, "via": via, "motivos": []}

    monkeypatch.setattr(mod_receita, "detectar_via", detectar)
    monkeypatch.setattr(mod_gerar, "gerar_um", fake_gerar)
    assert corrente.Corrente(caminho).executar() == 0
    assert provas == [(str(video), _stub_probe(), "prores")]
    assert chamadas == [("adaptativa", "prores_videotoolbox", "prores")]
    salvo = corrente.carregar_plano(caminho)
    assert salvo["saidas"]["formato_proxy"] == "prores"
    assert salvo["saidas"]["aceleracao"] == "prores_videotoolbox"


def test_corrente_colisao_de_nome_nao_sobrescreve(tmp_path, sem_ffmpeg):
    caminho, origem, destino = _plano_base(tmp_path)
    (origem / "100").mkdir(); (origem / "101").mkdir()
    a = origem / "100" / "P1.MOV"; a.write_bytes(b"cartao-100")
    b = origem / "101" / "P1.MOV"; b.write_bytes(b"cartao-101")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    corrente.salvar_plano(caminho, plano)
    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    p = corrente.carregar_plano(caminho)
    destinos = set(p["mapa"].values())
    assert len(destinos) == 2              # ninguém atropelou ninguém
    conteudos = {open(d, "rb").read() for d in destinos}
    assert conteudos == {b"cartao-100", b"cartao-101"}


def test_corrente_retomada_pula_o_que_ja_esta_pronto(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"; a.write_bytes(b"take1")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    corrente.salvar_plano(caminho, plano)
    assert corrente.Corrente(caminho).executar() == 0

    # 2ª rodada: copiar de novo tem que dar ja_existia (nada recopiado)
    chamadas = []
    original = mod_copiar.copiar_verificado
    def espiao(o, d, progresso=None):
        r = original(o, d, progresso)
        chamadas.append(r["status"])
        return r
    monkeypatch.setattr(mod_copiar, "copiar_verificado", espiao)
    assert corrente.Corrente(caminho).executar() == 0
    assert chamadas == []  # mapa já existia e o destino também → nem chamou


def test_corrente_publica_bytes_mbps_e_limita_gravacoes(tmp_path, monkeypatch):
    caminho, _origem, _destino = _plano_base(tmp_path)
    maestro = corrente.Corrente(caminho)
    relogio = iter([10.0, 11.0, 11.1, 11.3, 20.0, 20.4])
    monkeypatch.setattr(corrente.time, "monotonic", lambda: next(relogio))
    fotografias = []
    monkeypatch.setattr(maestro, "_salvar", lambda: fotografias.append(
        dict(maestro.plano["estado"]["progresso"])))

    progresso = maestro._medidor_transferencia(2, 4, "A002.MP4")
    progresso(10 * 1048576, 100 * 1048576)   # primeira fotografia
    progresso(20 * 1048576, 100 * 1048576)   # 100 ms: não grava
    progresso(30 * 1048576, 100 * 1048576)   # 300 ms: grava
    progresso.verificacao(40 * 1048576, 100 * 1048576)
    progresso.verificacao(100 * 1048576, 100 * 1048576)  # final sempre grava

    assert len(fotografias) == 4
    por_arquivo = {
        "feitos": 2, "total": 4, "atual": "A002.MP4", "detalhe": "copiando",
        "bytesFeitos": 10 * 1048576, "bytesTotal": 100 * 1048576,
        "mbps": 10.0, "percentual": 10,
    }
    # Os campos POR ARQUIVO são contrato e não mudam. O wp7b só ACRESCENTA
    # réguas do elo por cima (decorridoSeg e, no backup, o andamento do lote):
    # por isso a foto é conferida campo a campo, não por igualdade do dicionário.
    assert {k: fotografias[0][k] for k in por_arquivo} == por_arquivo
    assert fotografias[0]["decorridoSeg"] >= 0
    assert fotografias[-1]["detalhe"] == "verificando"
    assert fotografias[-1]["bytesFeitos"] == fotografias[-1]["bytesTotal"]
    assert fotografias[-1]["percentual"] == 100


def test_corrente_arquivo_ruim_nao_derruba_o_lote(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano_base(tmp_path)
    bom = origem / "P1.MOV"; bom.write_bytes(b"bom")
    ruim = origem / "P2.MOV"; ruim.write_bytes(b"ruim")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(bom), str(ruim)]
    corrente.salvar_plano(caminho, plano)

    original = mod_copiar.copiar_verificado
    tentativas = {"n": 0}
    def falha_no_ruim(o, d, progresso=None):
        if o.endswith("P2.MOV"):
            tentativas["n"] += 1
            return {"status": "falha", "bytes": 0, "hash": "", "motivo": "cabo ruim"}
        return original(o, d, progresso)
    monkeypatch.setattr(mod_copiar, "copiar_verificado", falha_no_ruim)

    rc = corrente.Corrente(caminho).executar()
    assert rc == 0                          # a corrente SEGUE
    p = corrente.carregar_plano(caminho)
    assert tentativas["n"] == 2             # 1 retentativa
    assert p["estado"]["porArquivo"]["P2.MOV"]["copia"] == "falha"
    assert p["relatorio"]["falhas"]["P2.MOV"] == "cabo ruim"
    assert p["relatorio"]["copiados"] == 1  # o bom passou


def test_corrente_relata_proxy_com_metadado_diferente_sem_chamar_de_falha(
        tmp_path, monkeypatch, sem_ffmpeg):
    """Cosmético relaxado não pode virar silêncio: o proxy conta como pronto e o
    relatório da manhã diz que o metadado ficou diferente."""
    caminho, _origem, destino = _plano_base(tmp_path, modo="pasta")
    video = destino / "P1.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    corrente.salvar_plano(caminho, plano)

    def com_aviso(original, probe, escala="metade", via="cpu", **kw):
        r = sem_ffmpeg(original, probe, escala, via, **kw)
        r["avisos"] = ["matriz de cor diferente (bt709 → smpte170m)"]
        return r
    monkeypatch.setattr(mod_gerar, "gerar_um", com_aviso)

    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert p["relatorio"]["proxies"] == 1
    assert p["relatorio"]["falhas"] == {}
    assert "matriz de cor" in p["relatorio"]["avisos_proxy"]["P1.MOV"]


def test_proxy_existente_validado_prevalece_sobre_contingencia(tmp_path, monkeypatch):
    original = tmp_path / "P1.MOV"
    proxy = tmp_path / "Proxies" / "P1_Proxy.mov"
    original.write_bytes(b"original")
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy")
    monkeypatch.setattr(mod_gerar, "candidatos_existentes",
                        lambda _original: [str(proxy)])
    monkeypatch.setattr(mod_gerar._conf, "conferir",
                        lambda _orig, _proxy: {"veredito": "ok", "avisos": []})
    from brain.ingest import listar as mod_listar
    monkeypatch.setattr(mod_listar, "so_contingencia", lambda _original: True)

    r = mod_gerar.preparar_um(
        str(original), _stub_probe(), sondar=lambda _path: _stub_probe())

    assert r["status"] == "ja_existia"
    assert r["proxy"] == str(proxy)


def test_relatorio_reconcilia_falha_antiga_quando_proxy_final_ja_confere(
        tmp_path, monkeypatch):
    caminho, _origem, destino = _plano_base(tmp_path, modo="pasta")
    original = destino / "P1.MOV"
    original.write_bytes(b"original")
    plano = corrente.carregar_plano(caminho)
    plano["estado"]["porArquivo"] = {
        "P1.MOV": {"proxy": "falha", "motivo": "rename final falhou"}}
    plano["saidas"]["contingencia"] = ["P1.MOV"]
    corrente.salvar_plano(caminho, plano)
    maestro = corrente.Corrente(caminho)
    maestro._itens = [{"caminho": str(original), "probe": _stub_probe()}]
    part = destino / "Proxies" / "P1_Proxy.part.mov"
    part.parent.mkdir()
    part.write_bytes(b"em uso por outro processo")
    monkeypatch.setattr(mod_gerar, "adotar_existente", lambda *args, **kwargs: {
        "status": "ja_existia", "proxy": "P1_Proxy.mov", "avisos": []},
        raising=False)
    monkeypatch.setattr(
        mod_gerar, "preparar_um",
        lambda *args, **kwargs: (_ for _ in ()).throw(
            AssertionError("relatorio nao pode chamar preparacao mutante")))

    maestro._relatorio()

    assert maestro.plano["relatorio"]["proxies"] == 1
    assert maestro.plano["relatorio"]["falhas"] == {}
    assert maestro.plano["relatorio"]["contingencia"] == []
    assert maestro.plano["estado"]["porArquivo"]["P1.MOV"]["proxy"] == "ja_existia"
    assert part.read_bytes() == b"em uso por outro processo"


def test_corrente_trava_de_sanidade_para_com_erro_de_ambiente(tmp_path, monkeypatch):
    caminho, origem, destino = _plano_base(tmp_path, modo="pasta")
    selecao = []
    for i in range(6):
        f = destino / "P{}.MOV".format(i)
        f.write_bytes(b"x")
        selecao.append(str(f))
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = selecao
    corrente.salvar_plano(caminho, plano)
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ilegivel", None))
    rc = corrente.Corrente(caminho).executar()
    assert rc == 1
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "erro"
    assert "ambiente" in p["estado"]["erro"]


def test_corrente_cancelamento_cooperativo(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"; a.write_bytes(b"take")
    b = origem / "P2.MOV"; b.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    corrente.salvar_plano(caminho, plano)

    original = mod_copiar.copiar_verificado
    def cancela_depois_do_primeiro(o, d, progresso=None):
        r = original(o, d, progresso)
        open(caminho + ".cancelar", "w").close()
        return r
    monkeypatch.setattr(mod_copiar, "copiar_verificado", cancela_depois_do_primeiro)
    rc = corrente.Corrente(caminho).executar()
    assert rc == 2
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "cancelada"
    assert not os.path.exists(caminho + ".cancelar")   # flag consumida


def test_corrente_recusa_plano_com_processo_vivo(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano_base(tmp_path)
    monkeypatch.setattr(corrente, "processo_vivo", lambda _pid: True, raising=False)
    plano = corrente.carregar_plano(caminho)
    plano["pid"] = 424242
    plano["heartbeat"] = corrente._agora_iso()
    corrente.salvar_plano(caminho, plano)
    assert corrente.Corrente(caminho).executar() == 3


def test_corrente_reinicia_com_heartbeat_residual_e_pid_morto(tmp_path, sem_ffmpeg):
    caminho, origem, destino = _plano_base(tmp_path)
    plano = corrente.carregar_plano(caminho)
    plano["pid"] = 999999
    plano["heartbeat"] = corrente._agora_iso()
    corrente.salvar_plano(caminho, plano)

    assert corrente.Corrente(caminho).executar() == 0
    assert corrente.carregar_plano(caminho)["estado"]["fase"] == "concluida"


def test_heartbeat_fresco_regua():
    assert corrente.heartbeat_fresco({"heartbeat": corrente._agora_iso()}) is True
    assert corrente.heartbeat_fresco({"heartbeat": "2020-01-01T00:00:00+00:00"}) is False
    assert corrente.heartbeat_fresco({"heartbeat": ""}) is False


def test_movimento_respeita_gate_anti_originais(tmp_path, monkeypatch):
    """Sem proxy no disco e sem etapa de proxies → movimento é PULADO, nunca
    roda análise no bruto."""
    caminho, origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": False, "movimento": True, "fala": False})
    a = destino / "P1.MOV"; a.write_bytes(b"bruto-4k")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    corrente.salvar_plano(caminho, plano)
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", _stub_probe()))
    def nunca(*a, **k):
        raise AssertionError("pipeline não deveria rodar sem proxy")
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline", nunca)
    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    p = corrente.carregar_plano(caminho)
    assert p["saidas"]["resumo_movimento"]["pulado"]
    assert p["saidas"]["movimento_sem_proxy"] == ["P1.MOV"]


def test_movimento_sem_proxy_avisado_analisa_no_original(tmp_path, monkeypatch):
    """wp9: a decisão EXPLÍCITA do editor («Seguir sem proxy — avisado»)
    viaja no plano; só então o movimento analisa o bruto — e o relatório
    diz que foi sem proxy, por decisão dele."""
    caminho, origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": False, "movimento": True, "fala": False})
    a = destino / "P1.MOV"; a.write_bytes(b"bruto-4k")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    plano["semProxyAvisado"] = True
    corrente.salvar_plano(caminho, plano)
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", _stub_probe()))
    visto = {}
    def falso_pipeline(self, rotulo, cmd, cwd):
        with open(cmd[2], encoding="utf-8") as f:
            visto["manifest"] = json.load(f)
        return {"ok": True, "xmls": [], "resumo": {"takes": 0}, "motivo": "", "erro": ""}
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline", falso_pipeline)
    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    clipes = visto["manifest"]["clipes"]
    assert [c["nome"] for c in clipes] == ["P1.MOV"]
    assert clipes[0]["proxy"] is None, "sem proxy a análise cai no original — só por decisão explícita"
    p = corrente.carregar_plano(caminho)
    assert p["saidas"]["movimento_no_original"] == ["P1.MOV"]
    assert p["saidas"]["movimento_sem_proxy"] == []
    assert p["estado"]["porArquivo"]["P1.MOV"].get("movimento") != "sem_proxy"


def test_fala_indisponivel_sem_venv_nao_derruba(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": False, "movimento": False, "fala": True})
    a = destino / "P1.MOV"; a.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    corrente.salvar_plano(caminho, plano)
    monkeypatch.setattr(corrente.os.path, "exists",
                        lambda p: (False if ".venv-narrativa" in str(p)
                                   else os.path.lexists(p)))
    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    p = corrente.carregar_plano(caminho)
    assert "indisponivel" in p["saidas"]["resumo_fala"]


def test_python_da_narrativa_segue_o_contrato_compartilhado(tmp_path):
    contrato = tmp_path / "brain" / "narrativa" / "runtime-paths.json"
    contrato.parent.mkdir(parents=True)
    contrato.write_text(json.dumps({
        "schema": "decupa.video/narrativa-runtime-paths/v1",
        "platforms": {
            "win32": [
                {"id": "remoto", "relative": "../narrativa/current/narrativa/Scripts/python.exe"},
                {"id": "local", "relative": ".venv-narrativa/Scripts/python.exe"},
            ],
        },
    }), encoding="utf-8")
    remoto = tmp_path.parent / "narrativa" / "current" / "narrativa" / "Scripts" / "python.exe"
    remoto.parent.mkdir(parents=True)
    remoto.write_bytes(b"python remoto")

    resolvido = corrente.resolver_python_narrativa(str(tmp_path), plataforma="win32")

    assert resolvido == str(remoto.resolve())


# ---------------------------------------------------------------------------
# F5b — FILA AUTOMATIZADA: elos `resumo` e `ideia` na corrente. A incógnita
# central (risco 2 do plano) é o fio decupagem-fresca → diretor headless: o
# manifest que o movimento deixa na pasta do LOTE precisa entrar no mapa
# `acervos` do vibe_projeto.json do PROJETO (o que resumo_evento_cli.coletar e
# editar/diretor.py leem) — com caminho ABSOLUTO, porque acervos._valor_caminho
# só relativiza manifesto que mora na própria pasta do projeto.
def _plano_fila(tmp_path, etapas, com_projeto=True):
    caminho, origem, destino = _plano_base(tmp_path, modo="pasta", etapas=etapas)
    a = destino / "P1.MOV"
    a.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    plano["nomeLote"] = "CARTÃO A"
    if com_projeto:
        projeto = tmp_path / "projeto"
        projeto.mkdir(exist_ok=True)
        (projeto / "vibe_projeto.json").write_text(
            json.dumps({"versao": 1}), encoding="utf-8")
        plano["resumo"] = {"pasta": str(projeto)}
        plano["ideia"] = {
            "args": [str(projeto / "vibe_projeto.json"), str(projeto / "diretor"),
                     "--modo", "batida", "--fonte", "memoria",
                     "--multibpm", "musica:7", "--camadas", "7",
                     "--opcoes", "1", "--estilo", "padrao", "--narrativa", "arco",
                     "--cpm", "0", "--motor-criativo", "1",
                     "--receita-criativa", "receita.json",
                     "--ousadia-criativa", "0.5", "--efeitos", "0"],
            "sequenceId": "42", "sequenceName": "PÍLULA",
            "nomeNovo": "", "camadaId": "7"}
    else:
        projeto = None
    corrente.salvar_plano(caminho, plano)
    return caminho, projeto


def _pipeline_fila(chamadas, projeto=None, resumo_cli=None, ideia_ok=True,
                   movimento_ok=True):
    """Fake no molde dos testes acima, mas de CLASSE: precisa do self para
    escrever o manifest fresco na pasta de trabalho do lote, como o
    decupar_pipeline real faz."""
    def pipeline(self, rotulo, cmd, _cwd):
        chamadas.append((rotulo, list(cmd)))
        if rotulo == "movimento":
            if not movimento_ok:
                return {"ok": False, "xmls": [], "resumo": None,
                        "motivo": "terminou com código 1"}
            os.makedirs(self._workdir, exist_ok=True)
            man = os.path.join(self._workdir, "DECUPADO_OURO_manifest.json")
            with open(man, "w", encoding="utf-8") as f:
                json.dump({"takes": [{"src": "P1", "in": 0.0, "out": 2.0}]}, f)
            return {"ok": True, "xmls": [], "resumo": {"escolhidos": 1}, "motivo": ""}
        if rotulo == "fala":
            os.makedirs(self._workdir, exist_ok=True)
            man = os.path.join(self._workdir, "DECUPADO_FALA_manifest.json")
            with open(man, "w", encoding="utf-8") as f:
                json.dump({"takes": []}, f)
            return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}
        if rotulo == "resumo":
            padrao = {"ok": True, "xmls": [],
                      "resumo": {"estado": "pronto", "takes_lidos": 1},
                      "motivo": ""}
            return resumo_cli if resumo_cli is not None else padrao
        if rotulo == "ideia":
            if not ideia_ok:
                return {"ok": False, "xmls": [], "resumo": None,
                        "motivo": "terminou com código 1",
                        "erro": "Decupe mais material (aba Preparar) e tente de novo."}
            xml = str(projeto / "diretor" / "RASCUNHO_A.xml")
            return {"ok": True, "xmls": [xml],
                    "resumo": {"modo": "batida", "opcoes": [{"opcao": "A"}]},
                    "motivo": ""}
        raise AssertionError("etapa inesperada: " + rotulo)
    return pipeline


def test_fio_decupagem_fresca_ate_diretor_headless(tmp_path, sem_ffmpeg, monkeypatch):
    """Integração da corrente (risco 2): movimento fresco → acervos.registrar →
    o elo ideia acha o lote pelo NOME, como o diretor.py acharia."""
    from brain import acervos as ACV
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": False, "resumo": True, "ideia": True})
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida"
    assert [r for r, _ in chamadas] == ["movimento", "resumo", "ideia"]

    # o mapa do projeto ganhou o lote fresco, apontando pro manifest REAL
    mapa = ACV.ler_mapa(str(projeto))
    assert "CARTÃO A" in mapa
    resolvidos = ACV.resolver(["CARTÃO A"], mapa, str(projeto))
    assert len(resolvidos) == 1 and os.path.exists(resolvidos[0])
    assert os.path.basename(resolvidos[0]) == "DECUPADO_OURO_manifest.json"
    assert os.path.isabs(mapa["CARTÃO A"])   # fora da pasta do projeto → absoluto
    # ativar=False: o ponteiro ativo do projeto é da aterrissagem, não do headless
    mem = json.loads((projeto / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert "movimento" not in (mem.get("decupagens") or {})

    # o elo resumo rodou o CLI certo, na pasta do PROJETO
    cmd_resumo = dict(chamadas)["resumo"]
    assert cmd_resumo[1].endswith("resumo_evento_cli.py")
    assert cmd_resumo[cmd_resumo.index("--pasta") + 1] == str(projeto)
    assert p["saidas"]["resumo_evento"]["ok"] is True

    # o elo ideia levou os args congelados + --acervo <nomeLote> em runtime
    cmd_ideia = dict(chamadas)["ideia"]
    assert cmd_ideia[1].endswith("diretor.py")
    assert cmd_ideia[2:2 + len(p["ideia"]["args"])] == p["ideia"]["args"]
    assert cmd_ideia[-2:] == ["--acervo", "CARTÃO A"]
    assert p["saidas"]["ideia"]["ok"] is True
    assert p["saidas"]["ideia"]["xml"].endswith("RASCUNHO_A.xml")
    assert p["saidas"]["ideia"]["clipsPath"].endswith("RASCUNHO_A_clips.json")
    assert p["saidas"]["ideia"]["pasta"] == str(projeto / "diretor")
    assert p["aterrissagem"]["ideia"] == "pendente"
    assert p["aterrissagem"]["estado"] == "pendente"


def test_acervo_fresco_com_nome_ocupado_ganha_sufixo_sem_substituir_o_mapa(tmp_path):
    from brain import acervos as ACV
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": False, "movimento": True,
                   "fala": False, "resumo": True, "ideia": False})
    anterior = tmp_path / "anterior" / "DECUPADO_OURO_manifest.json"
    anterior.parent.mkdir()
    anterior.write_text("{}", encoding="utf-8")
    preservado = tmp_path / "preservado" / "manifest.json"
    preservado.parent.mkdir()
    preservado.write_text("{}", encoding="utf-8")
    (projeto / "vibe_projeto.json").write_text(json.dumps({
        "versao": 1,
        "acervos": {"CARTÃO A": str(anterior), "Anterior": str(preservado)},
    }), encoding="utf-8")
    fresco = tmp_path / "fresco" / "DECUPADO_OURO_manifest.json"
    fresco.parent.mkdir()
    fresco.write_text("{}", encoding="utf-8")

    corrente.Corrente(caminho)._registrar_acervo_fresco(str(fresco))

    mapa = ACV.ler_mapa(str(projeto))
    assert mapa == {
        "CARTÃO A": str(anterior),
        "Anterior": str(preservado),
        "CARTÃO A 2": str(fresco.resolve()),
    }
    salvo = corrente.carregar_plano(caminho)
    assert salvo["saidas"]["acervo_fresco"]["nome"] == "CARTÃO A 2"


def test_acervo_fresco_repetido_no_mesmo_manifesto_mantem_o_nome(tmp_path):
    from brain import acervos as ACV
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": False, "movimento": True,
                   "fala": False, "resumo": True, "ideia": False})
    fresco = tmp_path / "fresco" / "DECUPADO_OURO_manifest.json"
    fresco.parent.mkdir()
    fresco.write_text("{}", encoding="utf-8")
    (projeto / "vibe_projeto.json").write_text(json.dumps({
        "versao": 1, "acervos": {"CARTÃO A": str(fresco.resolve())},
    }), encoding="utf-8")

    corrente.Corrente(caminho)._registrar_acervo_fresco(str(fresco))

    assert ACV.ler_mapa(str(projeto)) == {"CARTÃO A": str(fresco.resolve())}
    salvo = corrente.carregar_plano(caminho)
    assert salvo["saidas"]["acervo_fresco"]["nome"] == "CARTÃO A"


def test_ordem_final_resumo_depois_da_fala_e_ideia_por_ultimo(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": True, "resumo": True, "ideia": True})
    plano = corrente.carregar_plano(caminho)
    fala = tmp_path / "evento" / "FALA.MOV"
    fala.write_bytes(b"fala")
    plano["selecao"].append(str(fala))
    # fala por seleção: o take de movimento continua tendo candidato
    plano["fala"] = {"modo": "selecao", "arquivos": [str(fala)]}
    corrente.salvar_plano(caminho, plano)
    existe_real = corrente.os.path.exists
    monkeypatch.setattr(
        corrente.os.path, "exists",
        lambda c: True if ".venv-narrativa" in str(c) else existe_real(c))
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))
    assert corrente.Corrente(caminho).executar() == 0
    assert [r for r, _ in chamadas] == ["movimento", "fala", "resumo", "ideia"]


def test_resumo_recebe_as_transcricoes_frescas_do_lote_sem_copiar_pro_projeto(
        tmp_path, sem_ffmpeg, monkeypatch):
    """O elo passa o manifest fresco explicitamente; não clobbera o projeto."""
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": True, "resumo": True, "ideia": False})
    existe_real = corrente.os.path.exists
    monkeypatch.setattr(
        corrente.os.path, "exists",
        lambda c: True if ".venv-narrativa" in str(c) else existe_real(c))
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))
    assert corrente.Corrente(caminho).executar() == 0
    saida = corrente.carregar_plano(caminho)["saidas"]["resumo_evento"]
    assert saida["ok"] is True
    cmd_resumo = dict(chamadas)["resumo"]
    assert "--manifest-fala" in cmd_resumo
    manifesto = cmd_resumo[cmd_resumo.index("--manifest-fala") + 1]
    assert manifesto.endswith("DECUPADO_FALA_manifest.json")
    assert os.path.dirname(manifesto) != str(projeto)
    assert "sem_transcricoes" not in saida


def test_resumo_falha_nao_derruba_a_corrente(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": False,
                   "fala": False, "resumo": True, "ideia": False})
    chamadas = []
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_fila(chamadas, projeto, resumo_cli={
            "ok": False, "xmls": [], "resumo": None,
            "motivo": "terminou com código 1"}))
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida"
    assert "erro" in p["saidas"]["resumo_evento"]


def test_resumo_sem_chave_e_pulado_com_motivo_leigo(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": False,
                   "fala": False, "resumo": True, "ideia": False})
    chamadas = []
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_fila(chamadas, projeto, resumo_cli={
            "ok": True, "xmls": [], "motivo": "",
            "resumo": {"estado": "sem-chave",
                       "recado": "o resumo usa a mesma IA do Diretor e precisa da "
                                 "chave OPENROUTER_API_KEY"}}))
    assert corrente.Corrente(caminho).executar() == 0
    saida = corrente.carregar_plano(caminho)["saidas"]["resumo_evento"]
    assert "chave" in saida["pulado"]
    assert "erro" not in saida


def test_resumo_sem_pasta_do_projeto_e_pulado_sem_spawn(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, _projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": False,
                   "fala": False, "resumo": True, "ideia": False},
        com_projeto=False)

    def nunca(*_a, **_k):
        raise AssertionError("sem pasta do projeto não há o que resumir")
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline", nunca)
    assert corrente.Corrente(caminho).executar() == 0
    saida = corrente.carregar_plano(caminho)["saidas"]["resumo_evento"]
    assert saida["pulado"]


def test_ideia_sem_args_e_pulada_nunca_gera_as_cegas(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": False,
                   "fala": False, "resumo": False, "ideia": True})
    plano = corrente.carregar_plano(caminho)
    plano["ideia"] = {"args": []}
    corrente.salvar_plano(caminho, plano)

    def nunca(*_a, **_k):
        raise AssertionError("ideia sem armação não pode gerar às cegas")
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline", nunca)
    assert corrente.Corrente(caminho).executar() == 0
    saida = corrente.carregar_plano(caminho)["saidas"]["ideia"]
    assert saida["pulado"]


def test_ideia_da_fila_gera_roteiro_com_a_fala_fresca_antes_do_diretor(
        tmp_path, sem_ffmpeg, monkeypatch):
    from brain.editar import fala_auto_cli

    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": False,
                   "fala": True, "resumo": False, "ideia": True})
    plano = corrente.carregar_plano(caminho)
    plano["ideia"]["falaDaFila"] = {
        "usar": True, "tetoS": 24, "papel": "camada", "seed": 0}
    corrente.salvar_plano(caminho, plano)

    existe_real = corrente.os.path.exists
    monkeypatch.setattr(
        corrente.os.path, "exists",
        lambda c: True if ".venv-narrativa" in str(c) else existe_real(c))
    chamadas = []
    pipeline_base = _pipeline_fila(chamadas, projeto)

    def pipeline(self, rotulo, cmd, cwd):
        resultado = pipeline_base(self, rotulo, cmd, cwd)
        if rotulo == "fala":
            manifesto = os.path.join(self._workdir,
                                     "DECUPADO_FALA_manifest.json")
            with open(manifesto, "w", encoding="utf-8") as arquivo:
                json.dump({"takes": [{"src": "FALA", "orig": "FALA.MOV",
                                      "in": 1.0, "out": 2.0,
                                      "pilha": "ouro", "texto": "fala real",
                                      "palavras": [{"word": "fala", "start": 1.0,
                                                    "end": 1.4},
                                                   {"word": "real", "start": 1.5,
                                                    "end": 2.0}]}]}, arquivo)
        return resultado

    roteiro = {"teto_s": 24.0, "favoritos": [], "blocos": [{
        "src": "FALA.MOV", "in_s": 1.0, "out_s": 2.0,
        "texto": "fala real", "palavras": [
            {"word": "fala", "start": 1.0, "end": 1.4},
            {"word": "real", "start": 1.5, "end": 2.0}]}]}
    geracoes = []

    def gerar(manifesto, teto_s, *, seed=0, cliente_llm=None):
        geracoes.append((manifesto, teto_s, seed, cliente_llm))
        return roteiro

    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline", pipeline)
    monkeypatch.setattr(fala_auto_cli, "gerar_roteiro_auto", gerar)

    assert corrente.Corrente(caminho).executar() == 0
    assert [rotulo for rotulo, _cmd in chamadas] == ["fala", "ideia"]
    assert len(geracoes) == 1
    assert geracoes[0][0].endswith("DECUPADO_FALA_manifest.json")
    assert geracoes[0][1:3] == (24.0, 0)

    cmd_ideia = dict(chamadas)["ideia"]
    assert cmd_ideia.count("--roteiro-fala") == 1
    roteiro_path = cmd_ideia[cmd_ideia.index("--roteiro-fala") + 1]
    with open(roteiro_path, encoding="utf-8") as arquivo:
        assert json.load(arquivo) == roteiro
    saida = corrente.carregar_plano(caminho)["saidas"]["roteiro_fala_fila"]
    assert saida == {"ok": True, "blocos": 1, "tetoS": 24.0}


def test_ideia_da_fila_para_sem_diretor_quando_a_fala_nao_gera_roteiro_util(
        tmp_path, sem_ffmpeg, monkeypatch):
    from brain.editar import fala_auto_cli

    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": False,
                   "fala": True, "resumo": False, "ideia": True})
    plano = corrente.carregar_plano(caminho)
    plano["ideia"]["falaDaFila"] = {
        "usar": True, "tetoS": 24, "papel": "camada", "seed": 0}
    corrente.salvar_plano(caminho, plano)

    existe_real = corrente.os.path.exists
    monkeypatch.setattr(
        corrente.os.path, "exists",
        lambda c: True if ".venv-narrativa" in str(c) else existe_real(c))
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))

    def sem_ouro(*_args, **_kwargs):
        raise ValueError("não achei nenhum trecho de fala ouro neste projeto")

    monkeypatch.setattr(fala_auto_cli, "gerar_roteiro_auto", sem_ouro)
    assert corrente.Corrente(caminho).executar() == 0
    assert [rotulo for rotulo, _cmd in chamadas] == ["fala"]
    saida = corrente.carregar_plano(caminho)["saidas"]["ideia"]
    assert "fala" in saida["pulado"].lower()
    assert "roteiro" in saida["pulado"].lower()


def test_ideia_pulada_quando_o_movimento_do_lote_falhou(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": False, "resumo": False, "ideia": True})
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto, movimento_ok=False))
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert [r for r, _ in chamadas] == ["movimento"]   # a ideia nem foi spawnada
    assert "movimento" in p["saidas"]["ideia"]["pulado"]


def test_ideia_descarta_acervo_contaminado_dos_args_congelados(
        tmp_path, sem_ffmpeg, monkeypatch):
    """M1 (review): o rodarDiretor emite um `--acervo` por nome marcado; se a
    armação congelar o plano com `--acervo` de OUTRO lote, o diretor
    (action=append) montaria com os DOIS acervos — pílula misturando material
    em silêncio. O acervo do elo ideia é SEMPRE o lote fresco: qualquer
    `--acervo` (com o valor par) é descartado dos args congelados."""
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": False, "resumo": False, "ideia": True})
    plano = corrente.carregar_plano(caminho)
    plano["ideia"]["args"] += ["--acervo", "Lote antigo", "--acervo", "Outro lote"]
    corrente.salvar_plano(caminho, plano)
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))
    assert corrente.Corrente(caminho).executar() == 0
    cmd_ideia = dict(chamadas)["ideia"]
    assert cmd_ideia.count("--acervo") == 1
    assert "Lote antigo" not in cmd_ideia
    assert "Outro lote" not in cmd_ideia
    assert cmd_ideia[-2:] == ["--acervo", "CARTÃO A"]
    assert corrente.carregar_plano(caminho)["saidas"]["ideia"]["ok"] is True


def test_ideia_da_fila_respeita_acervo_existente_escolhido(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": False, "movimento": False,
                   "fala": False, "resumo": False, "ideia": True})
    plano = corrente.carregar_plano(caminho)
    plano["ideia"]["fonte"] = {
        "tipo": "acervo_existente", "acervo": "Acervo antigo"}
    corrente.salvar_plano(caminho, plano)
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))

    assert corrente.Corrente(caminho)._etapa_ideia() is True
    cmd = dict(chamadas)["ideia"]
    assert cmd[-2:] == ["--acervo", "Acervo antigo"]
    assert "CARTÃO A" not in cmd


def test_ideia_da_fila_respeita_selecao_da_timeline_congelada(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": False, "movimento": False,
                   "fala": False, "resumo": False, "ideia": True})
    timeline = tmp_path / "timeline-fila.json"
    timeline.write_text("{}", encoding="utf-8")
    plano = corrente.carregar_plano(caminho)
    plano["ideia"]["fonte"] = {
        "tipo": "selecao_timeline", "timelinePath": str(timeline),
        "timelineTotal": 2}
    corrente.salvar_plano(caminho, plano)
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))

    assert corrente.Corrente(caminho)._etapa_ideia() is True
    cmd = dict(chamadas)["ideia"]
    assert cmd[cmd.index("--fonte") + 1] == "selecao"
    assert cmd[cmd.index("--timeline") + 1] == str(timeline)
    assert "--acervo" not in cmd


def test_movimento_e_fala_da_fila_respeitam_janelas_da_selecao(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, _origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"backup": False, "proxies": False, "movimento": True,
                "fala": True, "resumo": False, "ideia": False})
    video = destino / "P1054686.MOV"
    video.write_bytes(b"take")
    timeline = tmp_path / "timeline-fila.json"
    timeline.write_text(json.dumps({"clipes": [{
        "original": str(video), "proxy": "", "fonteId": "node-1",
        "janelas": [{"in": 4.5, "out": 8.1}, {"in": 12.0, "out": 13.5}],
    }]}), encoding="utf-8")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    plano["semProxyAvisado"] = True
    plano["fonte"] = {"tipo": "selecao_timeline", "timelinePath": str(timeline),
                       "timelineTotal": 2}
    corrente.salvar_plano(caminho, plano)
    existe_real = corrente.os.path.exists
    monkeypatch.setattr(corrente.os.path, "exists",
                        lambda p: True if ".venv-narrativa" in str(p) else existe_real(p))
    recebidos = {}

    def pipeline(rotulo, cmd, _cwd):
        recebidos[rotulo] = {
            "cmd": list(cmd),
            "manifesto": json.loads(open(cmd[2], encoding="utf-8").read()),
        }
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = pipeline
    assert c.executar() == 0
    esperado = [{"in": 4.5, "out": 8.1}, {"in": 12.0, "out": 13.5}]
    assert recebidos["movimento"]["manifesto"]["clipes"][0]["janelas"] == esperado
    assert recebidos["movimento"]["manifesto"]["clipes"][0]["fonteId"] == "node-1"
    # sem a flag: decupar_pipeline recusa `--entrada-selecao` sem
    # `--acervo` + `--registrar-sem-ativar` (e esses dois mudariam o nome
    # da entrega e registrariam o acervo fora de _registrar_acervo_fresco)
    assert "--entrada-selecao" not in recebidos["movimento"]["cmd"]
    assert "--acervo" not in recebidos["movimento"]["cmd"]
    assert "--ordem" not in recebidos["movimento"]["cmd"]
    assert recebidos["fala"]["manifesto"]["clipes"][0]["janelas"] == esperado


def test_manifesto_comum_nao_ganha_janelas_nem_flag_de_selecao(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, _origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"backup": False, "proxies": False, "movimento": True,
                "fala": False, "resumo": False, "ideia": False})
    video = destino / "P1.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    plano["semProxyAvisado"] = True
    corrente.salvar_plano(caminho, plano)
    recebido = {}

    def pipeline(_rotulo, cmd, _cwd):
        recebido["cmd"] = list(cmd)
        recebido["manifesto"] = json.loads(open(cmd[2], encoding="utf-8").read())
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = pipeline
    assert c.executar() == 0
    assert "janelas" not in recebido["manifesto"]["clipes"][0]
    assert "--entrada-selecao" not in recebido["cmd"]


def test_ideia_falha_vai_pro_relatorio_e_corrente_segue(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": False, "resumo": False, "ideia": True})
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto, ideia_ok=False))
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida"
    assert "Decupe mais material" in p["saidas"]["ideia"]["erro"]
    assert p["aterrissagem"].get("ideia") != "pendente"


def test_rodar_pipeline_captura_linha_erro_leiga(tmp_path):
    """O diretor recusa com `SystemExit(\"ERRO <frase leiga>\")`; a corrente
    guarda a frase, não só o código de saída."""
    caminho, _origem, _destino = _plano_base(tmp_path, modo="pasta")
    c = corrente.Corrente(caminho)
    r = c._rodar_pipeline(
        "ideia",
        [sys.executable, "-c",
         "import sys; print('ERRO monte mais material'); sys.exit(1)"],
        str(tmp_path))
    assert r["ok"] is False
    assert r["erro"] == "monte mais material"


def test_fala_por_caminho_nao_colide_com_take_homonimo_e_fica_fora_do_movimento(
        tmp_path, sem_ffmpeg, monkeypatch):
    """Dois P1.MOV em pastas diferentes são takes diferentes. O selecionado para
    fala continua copiado/proxado, mas só entra pela análise de Fala."""
    caminho, origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": True, "movimento": True, "fala": True})
    a = destino / "100" / "P1.MOV"
    b = destino / "101" / "P1.MOV"
    a.parent.mkdir()
    b.parent.mkdir()
    a.write_bytes(b"fala")
    b.write_bytes(b"movimento")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    plano["fala"] = {"modo": "selecao", "arquivos": [str(a)]}
    corrente.salvar_plano(caminho, plano)

    chamadas = {}
    existe_real = corrente.os.path.exists
    monkeypatch.setattr(
        corrente.os.path, "exists",
        lambda p: True if ".venv-narrativa" in str(p) else existe_real(p))
    monkeypatch.setattr(
        mod_manifesto, "gerar_manifest_pasta",
        lambda itens, _dest: {"itens": [i["caminho"] for i in itens]})

    def pipeline(tipo, cmd, cwd):
        man = json.loads(open(cmd[2], encoding="utf-8").read())
        chamadas[tipo] = man["itens"]
        return {"ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    c = corrente.Corrente(caminho)
    c._rodar_pipeline = pipeline
    assert c.executar() == 0
    assert chamadas["fala"] == [str(a)]
    assert chamadas["movimento"] == [str(b)]
    salvo = corrente.carregar_plano(caminho)
    assert salvo["saidas"]["movimento_fala_pulados"] == [str(a)]


# ---------------------------------------------------------------------------
# Tempos por etapa (pedido do dono, pós-F5): carimbos `inicio`/`fim` por elo +
# `iniciadoEm` global — verdade no plano em disco. SEM ETA: só medição do que
# JÁ passou, pro editor comparar com o tempo que ELE levaria à mão.
ELOS_MEDIDOS = ("copiar", "manifesto", "proxies", "movimento", "fala",
                "resumo", "ideia")


def test_corrente_carimba_iniciado_em_e_tempos_de_cada_elo(tmp_path, sem_ffmpeg):
    from datetime import datetime as DT
    caminho, origem, _destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"
    a.write_bytes(b"take1")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    corrente.salvar_plano(caminho, plano)
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    DT.fromisoformat(p["iniciadoEm"])            # ISO válido, no molde do resto
    for elo in ELOS_MEDIDOS:
        carimbo = p["tempos"][elo]
        ini = DT.fromisoformat(carimbo["inicio"])
        fim = DT.fromisoformat(carimbo["fim"])
        assert fim >= ini, elo                   # fim SEMPRE carimbado
    # elo pulado (movimento não armado neste plano) fica com duração zero —
    # nunca um tempo inventado
    pulado = p["tempos"]["movimento"]
    dur = DT.fromisoformat(pulado["fim"]) - DT.fromisoformat(pulado["inicio"])
    assert dur.total_seconds() <= 1


def test_corrente_carimba_fim_mesmo_quando_o_elo_falha(tmp_path, sem_ffmpeg):
    caminho, origem, _destino = _plano_base(
        tmp_path, etapas={"backup": False, "proxies": True,
                          "movimento": False, "fala": False})
    video = origem / "P1.MOV"
    video.write_bytes(b"take")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(video)]
    corrente.salvar_plano(caminho, plano)
    assert corrente.Corrente(caminho).executar() == 1   # cartão sem backup: erro
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "erro"
    assert p["tempos"]["copiar"]["inicio"]
    assert p["tempos"]["copiar"]["fim"]                 # fim inclusive na falha
    assert "manifesto" not in p["tempos"]               # o que nem começou não carimba


def test_corrente_retomada_preserva_o_iniciado_em_original(tmp_path, sem_ffmpeg):
    caminho, origem, _destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"
    a.write_bytes(b"take1")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    corrente.salvar_plano(caminho, plano)
    assert corrente.Corrente(caminho).executar() == 0
    plano = corrente.carregar_plano(caminho)
    plano["iniciadoEm"] = "2020-01-01T00:00:00+00:00"   # sentinela: 1ª rodada
    corrente.salvar_plano(caminho, plano)
    assert corrente.Corrente(caminho).executar() == 0   # retomada do MESMO plano
    p = corrente.carregar_plano(caminho)
    assert p["iniciadoEm"] == "2020-01-01T00:00:00+00:00", \
        "«começou às» é o PRIMEIRO início — a retomada não recarimba"
    # e os carimbos por elo preservam a rodada que trabalhou (teste abaixo)
    assert p["tempos"]["copiar"]["fim"] > p["iniciadoEm"]


def test_retomada_preserva_a_medicao_do_elo_que_trabalhou(
        tmp_path, sem_ffmpeg, monkeypatch):
    """Review (média): na retomada os elos já ok re-rodam pulando o pronto —
    em segundos. Recarimbá-los apagaria a medição real («decupagem menos de
    1 min» pra uma análise de 40 min). Só remede quem re-roda DE VERDADE:
    elo sem carimbo completo ou cuja saída anterior foi erro/pulado."""
    caminho, projeto = _plano_fila(
        tmp_path, {"backup": False, "proxies": True, "movimento": True,
                   "fala": False, "resumo": False, "ideia": True})
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto, ideia_ok=False))
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert "erro" in p["saidas"]["ideia"]
    # sentinelas: a rodada 1 «levou 40 min» no movimento e 18 no proxy
    p["tempos"]["movimento"] = {"inicio": "2026-08-19T09:00:00+00:00",
                                "fim": "2026-08-19T09:40:00+00:00"}
    p["tempos"]["proxies"] = {"inicio": "2026-08-19T08:42:00+00:00",
                              "fim": "2026-08-19T09:00:00+00:00"}
    p["tempos"]["ideia"] = {"inicio": "2020-01-01T00:00:00+00:00",
                            "fim": "2020-01-01T00:00:00+00:00"}
    corrente.salvar_plano(caminho, p)
    # retomada: agora a ideia dá certo (re-roda de verdade); o resto pula
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto, ideia_ok=True))
    assert corrente.Corrente(caminho).executar() == 0
    p2 = corrente.carregar_plano(caminho)
    assert p2["saidas"]["ideia"]["ok"] is True
    assert p2["tempos"]["movimento"] == {
        "inicio": "2026-08-19T09:00:00+00:00",
        "fim": "2026-08-19T09:40:00+00:00"}, \
        "a medição da rodada que trabalhou é a que fica"
    assert p2["tempos"]["proxies"]["fim"] == "2026-08-19T09:00:00+00:00"
    assert p2["tempos"]["ideia"]["inicio"] != "2020-01-01T00:00:00+00:00", \
        "elo que falhou re-roda de verdade — este SIM é remedido"


def test_python_da_narrativa_aceita_base_localappdata(tmp_path, monkeypatch):
    """Dev-install (painel rodando do worktree): o projectRoot NAO tem
    .venv-narrativa nem narrativa_root irmao, mas a Narrativa real vive em
    %LOCALAPPDATA%/DECUPA.VIDEO/current. O contrato aceita candidatos com
    "base": "localappdata" e o motor os resolve antes do fallback local."""
    repo = tmp_path / "repo"
    contrato = repo / "brain" / "narrativa" / "runtime-paths.json"
    contrato.parent.mkdir(parents=True)
    contrato.write_text(json.dumps({
        "schema": "decupa.video/narrativa-runtime-paths/v1",
        "platforms": {"win32": [
            {"id": "remoto", "relative": "../narrativa/current/narrativa/Scripts/python.exe"},
            {"id": "instalado", "base": "localappdata",
             "relative": "DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe"},
            {"id": "local", "relative": ".venv-narrativa/Scripts/python.exe"},
        ]},
    }), encoding="utf-8")
    local_app = tmp_path / "LocalAppData"
    instalado = (local_app / "DECUPA.VIDEO" / "current" / ".venv-narrativa"
                 / "Scripts" / "python.exe")
    instalado.parent.mkdir(parents=True)
    instalado.write_bytes(b"python instalado")
    monkeypatch.setenv("LOCALAPPDATA", str(local_app))

    resolvido = corrente.resolver_python_narrativa(str(repo), plataforma="win32")
    assert resolvido == str(instalado.resolve())

    # sem nada instalado, o ultimo candidato (local) continua sendo o relatado
    instalado.unlink()
    esperado = (repo / ".venv-narrativa" / "Scripts" / "python.exe").resolve()
    assert corrente.resolver_python_narrativa(str(repo), plataforma="win32") == str(esperado)


def test_contrato_real_cobre_narrativa_instalada_fora_do_repo(monkeypatch):
    """Guarda do JSON de verdade: no Windows tem que existir um candidato que
    aponte pra instalacao em %LOCALAPPDATA%/DECUPA.VIDEO (dev-install), e o
    ultimo candidato segue sendo o local do repo (e o que o motor relata)."""
    monkeypatch.setenv("LOCALAPPDATA", "C:/Users/alguem/AppData/Local")
    caminhos = [c.replace("\\", "/") for c in
                corrente.caminhos_python_narrativa(corrente.REPO, plataforma="win32")]
    assert any(c.endswith(
        "AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe")
        for c in caminhos), caminhos
    assert caminhos[-1] == corrente.REPO.replace("\\", "/") + "/.venv-narrativa/Scripts/python.exe"


# ---------------------------------------------------------------------------
# WP3 (gravação de 25/08): o backup copiava só os originais, `proxyPares`
# ficava apontando pro cartão e a etapa de proxies regerava tudo no destino.
# Agora o backup leva os proxies junto, remapeia os pares e a etapa ADOTA o
# par antes de pensar em gerar.
def _adocao_sem_ffprobe(monkeypatch):
    """adotar_caminho de verdade sonda com ffprobe; aqui vale o par que existe
    em disco e não é o próprio original (a mesma regra de identidade)."""
    def adotar(original, proxy, probe, via="cpu", sondar=None):
        if (os.path.normcase(os.path.abspath(original)) ==
                os.path.normcase(os.path.abspath(proxy))):
            return None
        if not os.path.isfile(proxy) or os.path.getsize(proxy) == 0:
            return None
        return {"status": "ja_existia", "proxy": proxy, "via": via, "motivos": [], "avisos": []}
    monkeypatch.setattr(mod_gerar, "adotar_caminho", adotar)
    monkeypatch.setattr(mod_gerar, "adotar_existente",
                        lambda original, probe, via="cpu", sondar=None: None)


def test_backup_leva_os_proxies_do_cartao_e_remapeia_os_pares(tmp_path, sem_ffmpeg, monkeypatch):
    _adocao_sem_ffprobe(monkeypatch)
    gerou = []
    real_fake = sem_ffmpeg
    monkeypatch.setattr(mod_gerar, "gerar_um",
                        lambda *a, **kw: (gerou.append(a[0]), real_fake(*a, **kw))[1])
    caminho, origem, destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"; a.write_bytes(b"take1" * 100)
    b = origem / "P2.MOV"; b.write_bytes(b"take2" * 100)
    (origem / "Proxies").mkdir()
    pa = origem / "Proxies" / "P1_Proxy.mov"; pa.write_bytes(b"proxy1" * 10)
    pb = origem / "Proxies" / "P2_Proxy.mov"; pb.write_bytes(b"proxy2" * 10)
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    # o painel casou só o P1 explicitamente; o P2 tem proxy pela convenção
    plano["proxyPares"] = [{"original": str(a), "proxy": str(pa)}]
    corrente.salvar_plano(caminho, plano)

    rc = corrente.Corrente(caminho).executar()
    assert rc == 0
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida"
    # os proxies foram junto, na mesma convenção (<destino>\Proxies\<nome>)
    assert os.path.exists(os.path.join(str(destino), "Proxies", "P1_Proxy.mov"))
    assert os.path.exists(os.path.join(str(destino), "Proxies", "P2_Proxy.mov"))
    # os pares agora apontam pro DESTINO — os dois
    pares = {os.path.basename(x["original"]): x for x in p["proxyPares"]}
    assert set(pares) == {"P1.MOV", "P2.MOV"}
    assert pares["P1.MOV"]["original"] == p["mapa"][str(a)]
    assert pares["P1.MOV"]["proxy"] == os.path.join(str(destino), "Proxies", "P1_Proxy.mov")
    assert pares["P2.MOV"]["proxy"] == os.path.join(str(destino), "Proxies", "P2_Proxy.mov")
    # nada foi regerado: a etapa adotou os pares copiados
    assert gerou == []
    assert p["estado"]["porArquivo"]["P1.MOV"]["proxy"] == "ja_existia"
    assert p["estado"]["porArquivo"]["P2.MOV"]["proxy"] == "ja_existia"
    assert p["saidas"]["proxies_copiados"] == 2
    # o manifesto registra os proxies (o backup pode ser reconferido inteiro)
    manifesto = json.load(open(os.path.join(
        corrente.Corrente(caminho)._workdir, "backup_manifest.json"), encoding="utf-8"))
    nomes = {x["nome"] for x in manifesto["arquivos"]}
    assert {"P1.MOV", "P2.MOV", "P1_Proxy.mov", "P2_Proxy.mov"} <= nomes
    assert manifesto["proxies"] == 2


def test_etapa_proxies_adota_par_explicito_fora_da_convencao(tmp_path, sem_ffmpeg, monkeypatch):
    """Modo pasta: o par apontado pelo painel (nome/pasta fora da convenção
    <base>_Proxy.mov) vale antes de gerar."""
    _adocao_sem_ffprobe(monkeypatch)
    gerou = []
    real_fake = sem_ffmpeg
    monkeypatch.setattr(mod_gerar, "gerar_um",
                        lambda *a, **kw: (gerou.append(a[0]), real_fake(*a, **kw))[1])
    caminho, origem, destino = _plano_base(tmp_path, modo="pasta")
    a = destino / "C0001.MP4"; a.write_bytes(b"take")
    (destino / "Sub").mkdir()
    sub = destino / "Sub" / "C0001S01.MP4"; sub.write_bytes(b"sony sub")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    plano["proxyPares"] = [{"original": str(a), "proxy": str(sub)}]
    corrente.salvar_plano(caminho, plano)

    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert gerou == []
    assert p["estado"]["porArquivo"]["C0001.MP4"]["proxy"] == "ja_existia"
    assert p["estado"]["porArquivo"]["C0001.MP4"]["proxy_via"] == "vinculo"


def test_par_com_o_proprio_original_nao_e_copiado_nem_adotado(tmp_path, sem_ffmpeg, monkeypatch):
    """Gravação de 25/08 (cenário O): «escolher…» aceitou P1053888.MOV como
    proxy dele mesmo. A corrente recusa o par e gera de verdade."""
    _adocao_sem_ffprobe(monkeypatch)
    gerou = []
    real_fake = sem_ffmpeg
    monkeypatch.setattr(mod_gerar, "gerar_um",
                        lambda *a, **kw: (gerou.append(a[0]), real_fake(*a, **kw))[1])
    caminho, origem, destino = _plano_base(tmp_path)
    a = origem / "P1.MOV"; a.write_bytes(b"take1" * 100)
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a)]
    plano["proxyPares"] = [{"original": str(a), "proxy": str(a)}]
    corrente.salvar_plano(caminho, plano)

    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert not os.path.exists(os.path.join(str(destino), "Proxies", "P1.MOV"))
    assert p["proxyPares"] == [], "par inválido não sobrevive ao backup"
    assert [os.path.basename(x) for x in gerou] == ["P1.MOV"]
    assert p["estado"]["porArquivo"]["P1.MOV"]["proxy"] == "ok"


def test_take_so_de_fala_nao_ganha_proxy(tmp_path, sem_ffmpeg, monkeypatch):
    """Cenário C da gravação de 25/08: o take de fala entrava na conta de
    proxy pendente. Fala transcreve o áudio; o movimento já pula o arquivo."""
    gerou = []
    real_fake = sem_ffmpeg
    monkeypatch.setattr(mod_gerar, "gerar_um",
                        lambda *a, **kw: (gerou.append(a[0]), real_fake(*a, **kw))[1])
    caminho, origem, destino = _plano_base(
        tmp_path, modo="pasta",
        etapas={"proxies": True, "movimento": False, "fala": False})
    a = destino / "P1.MOV"; a.write_bytes(b"take")
    b = destino / "ENTREVISTA.MOV"; b.write_bytes(b"fala")
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a), str(b)]
    plano["fala"] = {"modo": "selecao", "arquivos": [str(b)]}
    corrente.salvar_plano(caminho, plano)

    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert [os.path.basename(x) for x in gerou] == ["P1.MOV"]
    assert p["estado"]["porArquivo"]["ENTREVISTA.MOV"]["proxy"] == "dispensado_fala"
    assert p["saidas"]["proxies_dispensados_fala"] == 1
