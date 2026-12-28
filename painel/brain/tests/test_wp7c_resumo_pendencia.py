# -*- coding: utf-8 -*-
"""wp7c — o resumo tem segunda chance, e o que falhou no fim é dito em voz alta.

O que estes testes seguram:
  * quando a IA responde fora do formato combinado, o CLI pede UMA vez de novo
    mostrando o que ela respondeu (C1) — e o caminho feliz não gasta um
    centavo a mais;
  * o pedido de reparo cabe no teto duro de chamadas: sem folga, ninguém
    repara;
  * reparo que também não vem legível — ou que volta sem o que foi pedido —
    cai no comportamento de sempre: o trecho é descartado ou a rodada falha;
  * a fila que termina com o resumo (ou a ideia) falhado grava a pendência no
    estado e no relatório, sem trocar a fase «concluída» (C2);
  * «refazer resumo» roda SÓ o resumo, preserva o resto e limpa o pedido (C3).

NENHUM teste desta suíte fala com IA de verdade: todo transporte é falso.
"""
import json
import os

import pytest

from brain import corrente
from brain import resumo_evento_cli as CLI
from brain.tests.test_resumo_evento_cli import _projeto, _resumo, _take
from brain.tests.test_resumo_evento_saida import _LLM, _costura, _mapa
from brain.tests.test_preparacao_corrente import (  # noqa: F401 (fixture)
    _pipeline_fila, _plano_fila, sem_ffmpeg)
from brain.tests.apoio import openrouter_falso

LIXO = "desculpe, não consigo ajudar com isso"
PEDI_DE_NOVO = "pedi de novo"


@pytest.fixture(autouse=True)
def _sem_ledger(monkeypatch):
    """Nenhum teste encosta no custos.jsonl de verdade da raiz do repo."""
    registros = []
    monkeypatch.setattr(CLI.custos, "registrar",
                        lambda *a, **kw: registros.append((a, kw)) or True)
    return registros


@pytest.fixture(autouse=True)
def _sem_rede(monkeypatch):
    """Trava de segurança: nenhuma suíte fala com a OpenRouter de verdade.

    O servidor de mentira do apoio (127.0.0.1) passa — é ele que prova o
    reparo de ponta a ponta, sem sair da máquina."""
    real = CLI.urllib.request.urlopen

    def _guarda(pedido, *a, **kw):
        alvo = str(getattr(pedido, "full_url", pedido))
        if "127.0.0.1" not in alvo and "localhost" not in alvo:
            raise AssertionError("teste tentou falar com a rede de verdade")
        return real(pedido, *a, **kw)

    monkeypatch.setattr(CLI.urllib.request, "urlopen", _guarda)


def _rodar(pasta, args, chamar, capsys):
    """-> (código, linhas do stdout, stderr inteiro)."""
    codigo = CLI.main(["--pasta", str(pasta)] + list(args), chamar=chamar)
    capturado = capsys.readouterr()
    linhas = [l for l in capturado.out.splitlines() if l.strip()]
    return codigo, linhas, capturado.err


def _dois_takes():
    return [_take(src="C001", cena_uid="a@1", timestamp_gravacao=1755500000.0),
            _take(src="C002", cena_uid="b@2", timestamp_gravacao=1755500600.0)]


def _muitos_takes(n=70):
    base = 1755500000.0
    return [_take(src="C%03d" % i, cena_uid="cena@%d" % i,
                  timestamp_gravacao=base + i * 30) for i in range(n)]


# ------------------------------------------------------- C1 reparo no CLI

def test_bloco_unico_fora_do_formato_ganha_um_pedido_de_reparo(
        tmp_path, capsys, _sem_ledger):
    """Conversa em volta do JSON é o tropeço mais comum da IA. Em vez de
    devolver «resposta inválida» na cara do editor, o CLI pede de novo — uma
    vez — mostrando à IA o que ela mesma respondeu."""
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM(LIXO, _costura())

    _codigo, linhas, erro = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert saida["estado"] == "pronto"
    assert len(llm.chamadas) == 2, "uma tentativa + um reparo, nada além"
    reparo = llm.chamadas[1]
    assert reparo["sistema"] == llm.chamadas[0]["sistema"]
    assert reparo["usuario"].startswith(
        "Sua resposta anterior não veio no formato combinado")
    assert "Devolva SOMENTE o JSON pedido, sem texto em volta." in reparo["usuario"]
    # o pedido original vai INTEIRO de novo: resposta vazia ou cortada não tem
    # o que reformatar, e sem o dossiê na frente a IA não teria como acertar
    assert "Pedido original:" in reparo["usuario"]
    assert llm.chamadas[0]["usuario"] in reparo["usuario"]
    assert "T1 | " in reparo["usuario"], "o dossiê volta junto"
    assert LIXO in reparo["usuario"], "a IA precisa ver o que respondeu"
    # o reparo é uma chamada como as outras: entra na conta e no livro-razão
    assert saida["chamadas"] == 2
    assert len(_sem_ledger) == 2
    assert [a[0] for a, _kw in _sem_ledger] == ["resumo_evento", "resumo_evento"]
    # o recado do bastidor fica no log; o stdout continua sendo só o protocolo
    assert erro.count(PEDI_DE_NOVO) == 1
    for linha in linhas:
        assert linha.startswith(("PROGRESS ", "AVISO ", "RESUMO ")), linha
    assert PEDI_DE_NOVO not in "\n".join(linhas)


def test_resposta_anterior_vai_truncada_no_pedido_de_reparo(tmp_path, capsys):
    """Mandar de volta um textão inteiro sairia caro sem ajudar: o pedido leva
    só o começo da resposta torta."""
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM("x" * 9000, _costura())

    _codigo, linhas, _erro = _rodar(pasta, [], llm, capsys)

    assert _resumo(linhas)["estado"] == "pronto"
    pedido = llm.chamadas[1]["usuario"]
    eco = pedido.split("Sua resposta anterior (truncada):")[1].strip()
    assert len(eco) == CLI.LIMITE_ECO_REPARO
    assert llm.chamadas[0]["usuario"] in pedido, "o pedido original não é truncado"


def test_reparo_no_bloco_do_map_reduce_salva_o_trecho(tmp_path, capsys):
    """Evento grande: o bloco que veio torto é repescado em vez de sumir."""
    pasta = _projeto(tmp_path, _muitos_takes())
    llm = _LLM(LIXO, _mapa(), _mapa(), _costura())

    _codigo, linhas, erro = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert saida["estado"] == "pronto"
    assert len(llm.chamadas) == 4, "2 blocos + 1 reparo + costura"
    assert saida["blocos_descartados"] == 0, "o trecho foi salvo pelo reparo"
    assert erro.count(PEDI_DE_NOVO) == 1
    assert not [l for l in linhas if "ficou de fora do resumo" in l]


def test_reparo_na_costura_salva_a_rodada(tmp_path, capsys):
    """A costura é a última chamada: perder ela perderia o resumo inteiro."""
    pasta = _projeto(tmp_path, _muitos_takes())
    llm = _LLM(_mapa(), _mapa(), LIXO, _costura())

    _codigo, linhas, erro = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert saida["estado"] == "pronto"
    assert len(llm.chamadas) == 4
    assert erro.count(PEDI_DE_NOVO) == 1
    assert (pasta / "analise" / "resumo-evento.md").exists()


def test_reparo_que_tambem_falha_cai_no_comportamento_de_hoje(tmp_path, capsys):
    """Segunda chance é uma só: se ainda assim não vier legível, a rodada falha
    com recado leigo — sem jargão de parser e sem escrever nada."""
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM("nada")

    codigo, linhas, erro = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "falhou"
    assert "Traceback" not in saida["motivo"]
    assert "Expecting value" not in saida["motivo"]
    assert len(llm.chamadas) == 2, "uma tentativa + um reparo, e para por aí"
    assert erro.count(PEDI_DE_NOVO) == 1
    assert not (pasta / "analise" / "resumo-evento.md").exists()


def test_reparo_do_bloco_que_volta_sem_o_pedido_ainda_e_descartado(
        tmp_path, capsys):
    """Reparo que devolve JSON, mas não o JSON pedido, não conta como conserto:
    o trecho é descartado e contado como sempre foi."""
    pasta = _projeto(tmp_path, _muitos_takes())
    llm = _LLM(_mapa(), LIXO, _costura())     # o reparo volta com a costura

    _codigo, linhas, erro = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert saida["estado"] == "pronto"
    assert saida["blocos_descartados"] == 1
    assert erro.count(PEDI_DE_NOVO) == 1
    assert [l for l in linhas if "bloco 2 de 2" in l and "legível" in l]


def test_sem_chamada_sobrando_no_teto_ninguem_repara(tmp_path, capsys):
    """O teto duro é a promessa de «enxuga mais, nunca cobra mais»: material que
    já usa as 8 chamadas previstas não ganha reparo nenhum."""
    pasta = _projeto(tmp_path, _muitos_takes(420))
    llm = _LLM("nada")

    _codigo, linhas, erro = _rodar(
        pasta, ["--max-fichas", "420"], llm, capsys)

    saida = _resumo(linhas)
    assert saida["estado"] == "falhou"
    previstas = (CLI.MAX_CHAMADAS - 1)
    assert len(llm.chamadas) == previstas, "7 blocos, zero reparos"
    assert len(llm.chamadas) <= CLI.MAX_CHAMADAS
    assert PEDI_DE_NOVO not in erro


def test_caminho_feliz_nao_gasta_chamada_extra(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM(_costura())

    _codigo, linhas, erro = _rodar(pasta, [], llm, capsys)

    assert _resumo(linhas)["estado"] == "pronto"
    assert len(llm.chamadas) == 1
    assert PEDI_DE_NOVO not in erro


def test_gateway_configuravel_e_o_reparo_de_ponta_a_ponta(
        tmp_path, capsys, monkeypatch):
    """O caminho REAL do transporte, sem sair da máquina.

    `DECUPA_OPENROUTER_URL` aponta o CLI para um gateway próprio — aqui, o
    servidor de mentira do apoio, que responde torto na primeira e certo na
    segunda. É o mesmo roteiro do aceite vivo, e prova que o reparo funciona
    com o transporte de verdade (e não só com o dublê)."""
    pasta = _projeto(tmp_path, _dois_takes())
    servidor, url = openrouter_falso.subir(lixo_primeiro=True)
    monkeypatch.setenv(CLI.ENV_URL, url)
    monkeypatch.setenv("OPENROUTER_API_KEY", "chave-de-mentira")
    try:
        codigo, linhas, erro = _rodar(pasta, [], None, capsys)
    finally:
        servidor.shutdown()
        servidor.server_close()

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "pronto"
    assert saida["chamadas"] == 2
    pedidos = servidor.RequestHandlerClass.pedidos
    assert len(pedidos) == 2, "uma tentativa + um reparo"
    assert erro.count(PEDI_DE_NOVO) == 1
    segundo = json.loads(pedidos[1])["messages"][1]["content"]
    assert "Pedido original:" in segundo and "T1 | " in segundo
    assert (pasta / "analise" / "resumo-evento.md").exists()


# --------------------------------------------------- C2 pendências da fila

def _etapas(**kw):
    base = {"backup": False, "proxies": True, "movimento": True,
            "fala": False, "resumo": True, "ideia": True}
    base.update(kw)
    return base


def _falha_do_resumo():
    return {"ok": True, "xmls": [], "motivo": "",
            "resumo": {"estado": "falhou",
                       "motivo": "a IA devolveu uma resposta vazia ou fora do "
                                 "formato combinado"}}


def test_resumo_falhado_vira_pendencia_no_estado_e_no_relatorio(
        tmp_path, sem_ffmpeg, monkeypatch):
    """A fila termina, o material está pronto — mas o que falhou no fim não
    pode sumir atrás do verde."""
    caminho, projeto = _plano_fila(tmp_path, _etapas(ideia=False))
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_fila([], projeto, resumo_cli=_falha_do_resumo()))

    assert corrente.Corrente(caminho).executar() == 0

    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida", "a pendência não troca a fase"
    pendencias = p["estado"]["pendencias"]
    assert [x["elo"] for x in pendencias] == ["resumo"]
    assert "formato combinado" in pendencias[0]["motivo"]
    assert p["relatorio"]["pendencias"] == pendencias


def test_ideia_falhada_tambem_vira_pendencia(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila([], projeto, ideia_ok=False))

    assert corrente.Corrente(caminho).executar() == 0

    p = corrente.carregar_plano(caminho)
    assert [x["elo"] for x in p["estado"]["pendencias"]] == ["ideia"]
    assert p["estado"]["pendencias"][0]["motivo"]


def test_fila_inteira_ok_nao_inventa_pendencia(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas())
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila([], projeto))

    assert corrente.Corrente(caminho).executar() == 0

    p = corrente.carregar_plano(caminho)
    assert p["estado"]["pendencias"] == []
    assert p["relatorio"]["pendencias"] == []


# ------------------------------------------------- C3 «refazer etapa»

def _espiar_elos(monkeypatch):
    """Quem o laço da corrente visitou, na ordem."""
    visitados = []
    for nome in ("copiar", "manifesto", "proxies", "movimento", "fala",
                 "resumo", "ideia"):
        real = getattr(corrente.Corrente, "_etapa_" + nome)

        def espiao(self, _nome=nome, _real=real):
            visitados.append(_nome)
            return _real(self)

        monkeypatch.setattr(corrente.Corrente, "_etapa_" + nome, espiao)
    return visitados


def _fila_com_resumo_falhado(tmp_path, monkeypatch):
    """Rodada 1: tudo passa, menos o resumo."""
    caminho, projeto = _plano_fila(tmp_path, _etapas())
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_fila([], projeto, resumo_cli=_falha_do_resumo()))
    assert corrente.Corrente(caminho).executar() == 0
    p = corrente.carregar_plano(caminho)
    assert "erro" in p["saidas"]["resumo_evento"]
    return caminho, projeto, p


def test_refazer_resumo_roda_so_o_resumo(tmp_path, sem_ffmpeg, monkeypatch):
    """O botão «refazer resumo» não pode fazer o editor esperar backup, proxies
    e decupagem de novo — nem apagar a medição de quem já trabalhou."""
    caminho, projeto, p = _fila_com_resumo_falhado(tmp_path, monkeypatch)
    ideia_de_antes = dict(p["saidas"]["ideia"])
    p["tempos"]["ideia"] = {"inicio": "2026-08-26T09:00:00+00:00",
                            "fim": "2026-08-26T09:04:00+00:00"}
    p["tempos"]["movimento"] = {"inicio": "2026-08-26T08:20:00+00:00",
                                "fim": "2026-08-26T09:00:00+00:00"}
    p["tempos"]["resumo"] = {"inicio": "2020-01-01T00:00:00+00:00",
                             "fim": "2020-01-01T00:00:00+00:00"}
    p["retomada"] = {"elos": ["resumo"]}
    corrente.salvar_plano(caminho, p)

    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))
    visitados = _espiar_elos(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0

    assert visitados == ["resumo"], "só o elo pedido foi visitado"
    assert [rotulo for rotulo, _cmd in chamadas] == ["resumo"]
    # cache do CLI não pode devolver o resumo velho: o gesto pede um novo
    assert "--forcar" in dict(chamadas)["resumo"]

    p2 = corrente.carregar_plano(caminho)
    assert p2["estado"]["fase"] == "concluida"
    assert p2["saidas"]["resumo_evento"]["ok"] is True
    assert p2["estado"]["pendencias"] == [], "a pendência foi recalculada"
    assert p2["relatorio"]["pendencias"] == []
    # o que não rodou ficou intacto — saídas e medições
    assert p2["saidas"]["ideia"] == ideia_de_antes
    assert p2["saidas"]["resumo_movimento"] == p["saidas"]["resumo_movimento"]
    assert p2["tempos"]["ideia"]["inicio"] == "2026-08-26T09:00:00+00:00"
    assert p2["tempos"]["movimento"]["fim"] == "2026-08-26T09:00:00+00:00"
    assert p2["tempos"]["resumo"]["inicio"] != "2020-01-01T00:00:00+00:00", \
        "o elo que re-rodou de verdade é o único remedido"
    # o pedido vale por uma rodada só
    assert p2.get("retomada") is None


def test_refazer_resumo_que_falha_de_novo_mantem_a_pendencia(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto, p = _fila_com_resumo_falhado(tmp_path, monkeypatch)
    p["retomada"] = {"elos": ["resumo"]}
    corrente.salvar_plano(caminho, p)
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_fila([], projeto, resumo_cli=_falha_do_resumo()))

    assert corrente.Corrente(caminho).executar() == 0

    p2 = corrente.carregar_plano(caminho)
    assert p2["estado"]["fase"] == "concluida"
    assert [x["elo"] for x in p2["estado"]["pendencias"]] == ["resumo"]
    assert p2.get("retomada") is None


def test_nome_fora_do_conjunto_e_ignorado_e_a_retomada_e_a_completa(
        tmp_path, sem_ffmpeg, monkeypatch):
    """Refazer proxies não é «refazer etapa»: é retomar a fila. Nome que não
    seja resumo/ideia não vira filtro nenhum."""
    caminho, projeto, p = _fila_com_resumo_falhado(tmp_path, monkeypatch)
    p["retomada"] = {"elos": ["proxies", "backup"]}
    corrente.salvar_plano(caminho, p)

    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila([], projeto))
    visitados = _espiar_elos(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0

    assert visitados == ["copiar", "manifesto", "proxies", "movimento",
                         "fala", "resumo", "ideia"]
    p2 = corrente.carregar_plano(caminho)
    assert "--forcar" not in " ".join(
        [str(x) for x in (p2.get("resumo") or {}).values()])
    assert p2.get("retomada") is None


def test_plano_sem_retomada_nao_muda_de_comportamento(
        tmp_path, sem_ffmpeg, monkeypatch):
    """Retomada normal (a de sempre) continua visitando a corrente inteira."""
    caminho, projeto, _p = _fila_com_resumo_falhado(tmp_path, monkeypatch)
    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila(chamadas, projeto))
    visitados = _espiar_elos(monkeypatch)

    assert corrente.Corrente(caminho).executar() == 0

    assert visitados[0] == "copiar" and "resumo" in visitados
    assert "--forcar" not in dict(chamadas)["resumo"]
    assert os.path.basename(dict(chamadas)["resumo"][1]) == "resumo_evento_cli.py"
