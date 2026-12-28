# -*- coding: utf-8 -*-
"""Camadas de segurança do backup: material de evento é insubstituível.

Nada pode ser apagado, sobrescrito ou dado como copiado sem conferência.
"""
import json
import os

import pytest

from brain import corrente
from brain.ingest import conferir_backup, copiar


# ------------------------------------------------------- nada é sobrescrito
def test_nome_ocupado_por_arquivo_diferente_nunca_e_sobrescrito(tmp_path):
    """Dois cartões com numeração repetida na mesma pasta: o segundo NÃO pode
    destruir o primeiro. Era o risco real — os.replace apagava em silêncio."""
    origem = tmp_path / "cartao2" / "P1054416.MOV"
    origem.parent.mkdir()
    origem.write_bytes(b"material do SEGUNDO cartao")

    destino = tmp_path / "evento" / "P1054416.MOV"
    destino.parent.mkdir()
    destino.write_bytes(b"material do PRIMEIRO cartao")   # trabalho anterior

    r = copiar.copiar_verificado(str(origem), str(destino))

    assert r["status"] == "conflito"
    assert destino.read_bytes() == b"material do PRIMEIRO cartao"   # intacto
    entregue = r["destino"]
    assert entregue != str(destino)
    assert open(entregue, "rb").read() == b"material do SEGUNDO cartao"
    assert "nada foi substituído" in r["conflito"]


def test_destino_ilegivel_nao_e_tratado_como_descartavel(tmp_path, monkeypatch):
    """Se não dá pra ler o que está no destino, o certo é desviar — não
    presumir que é lixo e passar por cima."""
    origem = tmp_path / "a.MOV"; origem.write_bytes(b"novo")
    destino = tmp_path / "d" / "a.MOV"
    destino.parent.mkdir(); destino.write_bytes(b"antigo, ilegivel")

    real = copiar._hash_arquivo

    def falha_no_destino(caminho):
        if caminho == str(destino):
            raise OSError("disco com erro de leitura")
        return real(caminho)

    monkeypatch.setattr(copiar, "_hash_arquivo", falha_no_destino)
    r = copiar.copiar_verificado(str(origem), str(destino))
    assert r["status"] == "conflito"
    assert destino.read_bytes() == b"antigo, ilegivel"       # preservado


def test_nome_livre_encadeia(tmp_path):
    alvo = tmp_path / "P1.MOV"; alvo.write_bytes(b"1")
    (tmp_path / "P1__2.MOV").write_bytes(b"2")
    assert os.path.basename(copiar.nome_livre(str(alvo))) == "P1__3.MOV"


def test_origem_nunca_e_tocada_mesmo_em_conflito(tmp_path):
    origem = tmp_path / "P1.MOV"; origem.write_bytes(b"original")
    destino = tmp_path / "d" / "P1.MOV"
    destino.parent.mkdir(); destino.write_bytes(b"outro")
    antes = origem.stat().st_mtime_ns
    copiar.copiar_verificado(str(origem), str(destino))
    assert origem.read_bytes() == b"original"
    assert origem.stat().st_mtime_ns == antes


# ------------------------------------------------------- auditoria do lote
def test_conferir_lote_aprova_backup_integro(tmp_path):
    mapa = {}
    (tmp_path / "o").mkdir()
    (tmp_path / "d").mkdir()
    for i in range(3):
        o = tmp_path / "o" / "P{}.MOV".format(i)
        o.write_bytes(b"take-" + str(i).encode() * 50)
        d = tmp_path / "d" / "P{}.MOV".format(i)
        d.write_bytes(o.read_bytes())
        mapa[str(o)] = str(d)
    r = conferir_backup.conferir_lote(mapa)
    assert r["veredito"] == "ok"
    assert r["conferidos"] == 3
    assert not r["divergentes"] and not r["faltando"]


def test_conferir_lote_pega_arquivo_faltando_e_corrompido(tmp_path):
    o1 = tmp_path / "o1.MOV"; o1.write_bytes(b"inteiro")
    d1 = tmp_path / "d1.MOV"; d1.write_bytes(b"inteiro")
    o2 = tmp_path / "o2.MOV"; o2.write_bytes(b"conteudo bom")
    d2 = tmp_path / "d2.MOV"; d2.write_bytes(b"conteudo RUI")   # mesmo tamanho
    o3 = tmp_path / "o3.MOV"; o3.write_bytes(b"nao copiado")
    d3 = tmp_path / "d3.MOV"                                    # nem existe

    r = conferir_backup.conferir_lote({str(o1): str(d1), str(o2): str(d2), str(o3): str(d3)})
    assert r["veredito"] == "problemas"
    assert r["conferidos"] == 1
    assert [x["nome"] for x in r["divergentes"]] == ["o2.MOV"]
    assert [x["nome"] for x in r["faltando"]] == ["o3.MOV"]


def test_manifesto_permite_reconferir_sem_o_cartao(tmp_path):
    (tmp_path / "o").mkdir(); (tmp_path / "d").mkdir()
    o = tmp_path / "o" / "P1.MOV"; o.write_bytes(b"take de evento")
    d = tmp_path / "d" / "P1.MOV"; d.write_bytes(b"take de evento")
    trabalho = str(tmp_path / "d" / "_decupar")

    r = conferir_backup.conferir_lote({str(o): str(d)})
    caminho = conferir_backup.gravar_manifesto(trabalho, r)
    assert os.path.exists(caminho)
    man = json.loads(open(caminho, encoding="utf-8").read())
    assert man["arquivos"][0]["hash"]

    o.unlink()                                    # cartão foi embora
    assert conferir_backup.reconferir_do_manifesto(trabalho)["veredito"] == "ok"

    d.write_bytes(b"take corrompido")             # bit rot / disco ruim
    depois = conferir_backup.reconferir_do_manifesto(trabalho)
    assert depois["veredito"] == "problemas"
    assert depois["divergentes"][0]["nome"] == "P1.MOV"


def test_cli_reconferir_e_a_porta_do_painel_pro_manifesto(tmp_path, capsys):
    """«Conferir o backup de novo» (decisão 26.b): o motor existia e nenhuma
    tela o alcançava. A porta é um argumento do CLI que a corrente já tem."""
    (tmp_path / "d").mkdir()
    d = tmp_path / "d" / "P1.MOV"; d.write_bytes(b"take de evento")
    trabalho = str(tmp_path / "d" / "_decupar")
    conferir_backup.gravar_manifesto(
        trabalho, conferir_backup.conferir_lote({str(d): str(d)}))

    assert corrente.main(["--reconferir", trabalho]) == 0
    saida = json.loads(capsys.readouterr().out.strip())
    assert saida["veredito"] == "ok"
    assert saida["total"] == 1 and saida["conferidos"] == 1

    d.write_bytes(b"take corrompido")
    assert corrente.main(["--reconferir", trabalho]) == 0
    ruim = json.loads(capsys.readouterr().out.strip())
    assert ruim["veredito"] == "problemas"
    assert ruim["divergentes"][0]["nome"] == "P1.MOV"


def test_cli_reconferir_sem_manifesto_explica_em_portugues(tmp_path, capsys):
    assert corrente.main(["--reconferir", str(tmp_path)]) == 2
    erro = capsys.readouterr().err
    assert "registro do backup" in erro
    assert "Traceback" not in erro


def test_sem_origem_ainda_confere_o_destino(tmp_path):
    d = tmp_path / "d.MOV"; d.write_bytes(b"x")
    r = conferir_backup.conferir_lote({str(tmp_path / "sumiu.MOV"): str(d)})
    assert r["veredito"] == "ok_sem_origem"
    assert r["conferidos"] == 1


# ------------------------------------------------------- espaço em disco
def test_cabe_recusa_quando_falta_espaco(tmp_path, monkeypatch):
    monkeypatch.setattr(conferir_backup, "espaco_livre", lambda p: 10 * 1073741824)
    assert conferir_backup.cabe(str(tmp_path), 5 * 1073741824)["cabe"] is True
    assert conferir_backup.cabe(str(tmp_path), 86 * 1073741824)["cabe"] is False


# ------------------------------------------------------- integração
def _plano(tmp_path, origem, destino, selecao):
    plano = {
        "versao": 1, "criadoEm": "2026-07-26T21:00:00+00:00", "modo": "cartao",
        "origem": str(origem), "destino": str(destino), "selecao": selecao,
        "etapas": {"proxies": False, "movimento": False, "fala": False},
        "fala": {"modo": "todos", "arquivos": []},
        "preset": {"escala": "metade", "encoder": "libx264"},
        "mapa": {}, "estado": {"fase": "criado", "erro": None, "porArquivo": {}},
        "saidas": {}, "aterrissagem": {"estado": "pendente"}, "pid": 0, "heartbeat": "",
    }
    caminho = str(tmp_path / "corrente.json")
    corrente.salvar_plano(caminho, plano)
    return caminho


def test_corrente_confere_o_backup_e_grava_o_manifesto(tmp_path):
    origem = tmp_path / "cartao"; origem.mkdir()
    destino = tmp_path / "evento"; destino.mkdir()
    sel = []
    for i in range(2):
        f = origem / "P{}.MOV".format(i)
        f.write_bytes(b"take " + str(i).encode() * 100)
        sel.append(str(f))
    caminho = _plano(tmp_path, origem, destino, sel)

    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    b = p["saidas"]["backup"]
    assert b["veredito"] == "ok"
    assert b["conferidos"] == 2 and b["total"] == 2
    assert os.path.exists(os.path.join(str(destino), "_decupar", "backup_manifest.json"))


def test_corrente_para_quando_o_backup_nao_fecha(tmp_path, monkeypatch):
    """Backup furado NÃO deve virar decupagem: melhor parar e avisar do que
    entregar material incompleto como se estivesse pronto."""
    origem = tmp_path / "cartao"; origem.mkdir()
    destino = tmp_path / "evento"; destino.mkdir()
    f = origem / "P1.MOV"; f.write_bytes(b"take")
    caminho = _plano(tmp_path, origem, destino, [str(f)])

    real = conferir_backup.conferir_lote
    # wp7a: conferir_lote ganhou cancelado/hashes/progresso_bytes — o dublê
    # aceita os extras e continua respondendo o veredito ruim.
    monkeypatch.setattr(
        corrente._conferir_backup, "conferir_lote",
        lambda mapa, prog=None, **kw: dict(real(mapa, prog),
                                           veredito="problemas",
                                           divergentes=[{"nome": "P1.MOV", "motivo": "conteúdo diferente"}]))
    rc = corrente.Corrente(caminho).executar()
    assert rc == 1
    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "erro"
    assert "backup não fechou" in p["estado"]["erro"]
    assert "mantenha o cartão" in p["estado"]["erro"].lower()


def test_corrente_recusa_comecar_sem_espaco(tmp_path, monkeypatch):
    origem = tmp_path / "cartao"; origem.mkdir()
    destino = tmp_path / "evento"; destino.mkdir()
    f = origem / "P1.MOV"; f.write_bytes(b"take grande")
    caminho = _plano(tmp_path, origem, destino, [str(f)])
    monkeypatch.setattr(corrente._conferir_backup, "espaco_livre", lambda p: 1)

    assert corrente.Corrente(caminho).executar() == 1
    p = corrente.carregar_plano(caminho)
    assert "Espaço insuficiente" in p["estado"]["erro"]
    assert "Nada foi copiado" in p["estado"]["erro"]
    assert not list(destino.glob("*.MOV"))
