# -*- coding: utf-8 -*-
"""«Resumo do evento» — motor (§5.1 a §5.4 de docs/ux-produzir/FEATURE-RESUMO-EVENTO.md).

Coleta, fichas, ordem da linha do tempo e enxugue do dossiê.

NENHUM teste desta suíte fala com IA de verdade: ou roda `--seco` (que por
contrato não chama LLM nenhum) ou injeta um transporte falso.
"""
import json

import pytest

from brain import resumo_evento_cli as CLI


# ---------------------------------------------------------------- fixtures

@pytest.fixture(autouse=True)
def _sem_ledger(monkeypatch):
    """Nenhum teste encosta no custos.jsonl de verdade da raiz do repo."""
    registros = []
    monkeypatch.setattr(CLI.custos, "registrar",
                        lambda *a, **kw: registros.append((a, kw)) or True)
    return registros


@pytest.fixture(autouse=True)
def _sem_rede(monkeypatch):
    """Trava de segurança: nenhuma suíte pode abrir socket para a OpenRouter."""
    def _proibido(*a, **kw):
        raise AssertionError("teste tentou falar com a rede de verdade")
    monkeypatch.setattr(CLI.urllib.request, "urlopen", _proibido)


def _take(src="C001", entrada=0.0, **kw):
    """Take como o `decupar_pipeline` grava no manifest (campos de §3, F1..F5)."""
    take = {"fonteId": src, "src": src, "in": entrada, "out": entrada + 3.0,
            "score": 0.5, "pilha": "variacao", "grupo": None,
            "local": "salao", "sujeito": "convidados chegando",
            "cena": "chegada-convidados", "tema": "ambiente",
            "framing": "aberto", "balde": "cobertura", "gente": "grupo",
            "camera": "fixa", "subtipo": None, "peak_frac": 0.5,
            "cena_uid": "chegada-convidados@%s" % src}
    take.update(kw)
    return take


def _projeto(tmp_path, takes, fala=None, assuntos=None, acervo="Formatura Sab",
             acervo_nome=True):
    """Pasta de trabalho mínima: vibe_projeto.json + 1 manifest de movimento."""
    pasta = tmp_path / "proj"
    pasta.mkdir(exist_ok=True)
    manifesto = {"sequencia": {"fps": 30}, "originais": {}, "takes": takes}
    if acervo_nome:
        manifesto["acervo_nome"] = acervo
    if assuntos is not None:
        manifesto["anotacoes"] = {"schema": 1, "assuntos_nomeados": assuntos}
    (pasta / "ACERVO_formatura_manifest.json").write_text(
        json.dumps(manifesto, ensure_ascii=False), encoding="utf-8")
    (pasta / "vibe_projeto.json").write_text(json.dumps({
        "versao": 1, "acervos": {acervo: "ACERVO_formatura_manifest.json"},
        "decupagens": {"movimento": "ACERVO_formatura_manifest.json"},
    }, ensure_ascii=False), encoding="utf-8")
    if fala is not None:
        (pasta / "DECUPADO_FALA_manifest.json").write_text(
            json.dumps({"takes": fala}, ensure_ascii=False), encoding="utf-8")
    return pasta


def _rodar(args, capsys):
    codigo = CLI.main(args)
    linhas = [l for l in capsys.readouterr().out.splitlines() if l.strip()]
    return codigo, linhas


def _resumo(linhas):
    assert linhas, "o CLI não imprimiu nada"
    assert linhas[-1].startswith("RESUMO "), linhas[-1]
    return json.loads(linhas[-1][len("RESUMO "):])


def _linhas_de_ficha(dossie):
    return [l for l in dossie.splitlines() if l.startswith("T") and " | " in l]


def _arquivo_da_linha(linha):
    return linha.split(" | ")[2]


# ---------------------------------------------------------------- §5.1 coleta

def test_projeto_sem_acervo_sai_com_sem_takes_e_codigo_zero(tmp_path, capsys):
    """Ausência de material NÃO é erro (§5.1) — sai 0 e o painel mostra o vazio."""
    pasta = tmp_path / "vazio"
    pasta.mkdir()
    (pasta / "vibe_projeto.json").write_text(json.dumps({"versao": 1}),
                                             encoding="utf-8")

    codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    assert codigo == 0
    assert _resumo(linhas)["estado"] == "sem-takes"
    assert not (pasta / "analise" / "resumo-evento.md").exists()


def test_acervo_com_zero_takes_tambem_e_sem_takes(tmp_path, capsys):
    pasta = _projeto(tmp_path, [])

    codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    assert codigo == 0
    assert _resumo(linhas)["estado"] == "sem-takes"


def test_manifest_sem_acervo_nome_cai_pro_nome_de_exibicao(tmp_path, capsys):
    """`acervo_nome` é carimbado condicionalmente (auditoria, item 1): sem ele o
    resumo usa o nome que o editor deu ao acervo, nunca 'None'."""
    pasta = _projeto(tmp_path, [_take()], acervo="Casamento Ana",
                     acervo_nome=False)

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    dossie = _resumo(linhas)["dossie"]
    assert "Casamento Ana" in dossie
    assert "None" not in dossie


# ---------------------------------------------------------------- §5.2 fichas

def test_ficha_carrega_a_fala_do_take_com_falante(tmp_path, capsys):
    pasta = _projeto(
        tmp_path, [_take(entrada=10.0)],
        fala=[{"src": "C001", "in": 10.5, "out": 12.0,
               "texto": "boa noite a todos", "falante": "Carlos"}])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    dossie = _resumo(linhas)["dossie"]
    assert "boa noite a todos" in dossie
    assert "Carlos" in dossie


def test_fala_fresca_explicita_entra_no_resumo_sem_clobber_do_projeto(tmp_path):
    pasta = _projeto(
        tmp_path, [_take(entrada=10.0)],
        fala=[{"src": "C001", "in": 10.5, "out": 12.0,
               "texto": "fala antiga", "falante": "Antigo"}])
    fresca = tmp_path / "lote" / "DECUPADO_FALA_manifest.json"
    fresca.parent.mkdir()
    fresca.write_text(json.dumps({"takes": [{
        "src": "C001", "in": 10.5, "out": 12.0,
        "texto": "fala fresca do lote", "falante": "Editor",
    }]}, ensure_ascii=False), encoding="utf-8")

    coleta = CLI.coletar(str(pasta), manifesto_fala=str(fresca))
    dossie = CLI.montar_dossie(*CLI.ordenar(CLI.fichas_de(coleta)),
                               CLI.falas_relevantes(coleta))

    assert "fala fresca do lote" in dossie
    assert "fala antiga" not in dossie
    salvo = json.loads((pasta / "DECUPADO_FALA_manifest.json").read_text(
        encoding="utf-8"))
    assert salvo["takes"][0]["texto"] == "fala antiga"


def test_fala_sem_take_de_movimento_fica_separada_e_nao_vira_cena_visual(tmp_path):
    pasta = _projeto(tmp_path, [_take("C001", entrada=10.0)])
    fala = {
        "takes": [
            {"src": "C001", "in": 10.5, "out": 12.0,
             "texto": "fala que casa com movimento", "falante": "Ana"},
            {"src": "C002", "in": 3.0, "out": 6.0,
             "texto": "fala sem take de movimento", "falante": "Beto",
             "pilha": "ouro", "grupo": "palco"},
        ]
    }

    fichas = CLI.fichas_de({
        "acervos": CLI.coletar(str(pasta))["acervos"], "fala": fala})

    assert len([f for f in fichas if f["src"] == "C001"]) == 1
    assert not [f for f in fichas if f["src"] == "C002"], \
        "transcrição sem análise visual não pode inventar uma cena"
    falas = CLI.falas_relevantes({"fala": fala})
    assert [f["texto"] for f in falas] == [
        "fala que casa com movimento", "fala sem take de movimento"]


def test_multiplos_acervos_exigem_escolha_e_nunca_viram_resumo_do_projeto(
        tmp_path, capsys):
    pasta = _projeto(tmp_path, [_take("C001")], acervo="Cerimônia")
    segundo = {"acervo_nome": "Festa", "takes": [_take("F001")]}
    (pasta / "ACERVO_festa_manifest.json").write_text(
        json.dumps(segundo, ensure_ascii=False), encoding="utf-8")
    mem = json.loads((pasta / "vibe_projeto.json").read_text(encoding="utf-8"))
    mem["acervos"]["Festa"] = "ACERVO_festa_manifest.json"
    (pasta / "vibe_projeto.json").write_text(
        json.dumps(mem, ensure_ascii=False), encoding="utf-8")

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)
    saida = _resumo(linhas)
    assert saida["estado"] == "escolha-acervo"
    assert saida["acervos"] == ["Cerimônia", "Festa"]
    assert not (pasta / "analise" / "resumo-evento.json").exists()


def test_coleta_e_saida_sao_isoladas_pelo_acervo_escolhido(tmp_path):
    pasta = _projeto(tmp_path, [_take("C001")], acervo="Cerimônia")
    segundo = {"acervo_nome": "Festa", "takes": [_take("F001")]}
    (pasta / "ACERVO_festa_manifest.json").write_text(
        json.dumps(segundo, ensure_ascii=False), encoding="utf-8")
    mem = json.loads((pasta / "vibe_projeto.json").read_text(encoding="utf-8"))
    mem["acervos"]["Festa"] = "ACERVO_festa_manifest.json"
    (pasta / "vibe_projeto.json").write_text(
        json.dumps(mem, ensure_ascii=False), encoding="utf-8")

    seco = CLI.executar(str(pasta), acervo="Festa", seco=True)
    assert seco["acervo"] == "Festa"
    assert "F001" in seco["dossie"] and "C001" not in seco["dossie"]
    assert seco["arquivo_resumo"].replace("\\", "/").endswith(
        "analise/acervos/ACERVO_festa_manifest/resumo-evento.json")


def test_falante_vazio_vira_voz_nao_identificada(tmp_path, capsys):
    """Sem diarização o campo `falante` vem "" (auditoria, item 9) — a fala não
    pode sumir por causa disso."""
    pasta = _projeto(
        tmp_path, [_take(entrada=10.0)],
        fala=[{"src": "C001", "in": 10.5, "out": 12.0,
               "texto": "obrigado por virem", "falante": ""}])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    dossie = _resumo(linhas)["dossie"]
    assert "obrigado por virem" in dossie
    assert "voz não identificada" in dossie


def test_fala_longa_fica_inteira_no_bloco_separado_de_falas(tmp_path, capsys):
    """A análise visual não é contaminada; a transcrição fica no bloco próprio."""
    texto = "palavra " * 60                      # ~480 chars
    pasta = _projeto(
        tmp_path, [_take(entrada=0.0)],
        fala=[{"src": "C001", "in": 0.5, "out": 2.0, "texto": texto.strip(),
               "falante": "Bia"}])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    dossie = _resumo(linhas)["dossie"]
    ficha = _linhas_de_ficha(dossie)[0]
    assert len(ficha) < len(texto)
    assert "FALAS RELEVANTES" in dossie
    assert "palavra" not in ficha
    assert dossie.count("palavra") == 60         # a fala inteira está só no bloco


# ---------------------------------------------------------------- §5.3 ordem

def test_ordena_pela_hora_de_gravacao_quando_todos_tem(tmp_path, capsys):
    base = 1755500000.0
    pasta = _projeto(tmp_path, [
        _take(src="C003", timestamp_gravacao=base + 300, cena_uid="c@3"),
        _take(src="C001", timestamp_gravacao=base + 100, cena_uid="c@1"),
        _take(src="C002", timestamp_gravacao=base + 200, cena_uid="c@2"),
    ])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    saida = _resumo(linhas)
    assert saida["ordenacao"]["regra"] == "gravacao"
    assert saida["ordenacao"]["aviso"] is None
    arquivos = [_arquivo_da_linha(l) for l in _linhas_de_ficha(saida["dossie"])]
    assert arquivos == ["C001", "C002", "C003"]
    assert not [l for l in linhas if l.startswith("AVISO")]


def test_sem_hora_em_todos_degrada_pro_nome_do_arquivo_e_avisa(tmp_path, capsys):
    """Mesma regra de `cronologico.ordenar_por_gravacao` (§3.2): só confia na
    cronologia se TODOS têm hora."""
    base = 1755500000.0
    pasta = _projeto(tmp_path, [
        _take(src="C003", timestamp_gravacao=base + 100, cena_uid="c@3"),
        _take(src="C001", cena_uid="c@1"),
        _take(src="C002", timestamp_gravacao=base + 300, cena_uid="c@2"),
    ])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    saida = _resumo(linhas)
    assert saida["ordenacao"]["regra"] == "nome_arquivo"
    assert saida["ordenacao"]["aviso"]
    arquivos = [_arquivo_da_linha(l) for l in _linhas_de_ficha(saida["dossie"])]
    assert arquivos == ["C001", "C002", "C003"]
    avisos = [l for l in linhas if l.startswith("AVISO")]
    assert avisos, "a degradação de ordem tem que ser dita em voz alta"
    assert "hora de gravação" in avisos[0]


# ---------------------------------------------------------------- §5.4 enxugue

def test_takes_da_mesma_cena_viram_uma_linha_com_contagem(tmp_path, capsys):
    """§5.4: agrupa por `cena_uid`; representante = maior score; conta ×N."""
    pasta = _projeto(tmp_path, [
        _take(src="C001", score=0.2, cena_uid="danca@1"),
        _take(src="C002", score=0.9, cena_uid="danca@1"),
        _take(src="C003", score=0.5, cena_uid="danca@1"),
        _take(src="C009", score=0.4, cena_uid="bolo@9"),
    ])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    saida = _resumo(linhas)
    fichas = _linhas_de_ficha(saida["dossie"])
    assert len(fichas) == 2
    assert saida["takes_lidos"] == 4
    assert saida["fichas_enviadas"] == 2
    danca = [l for l in fichas if "×3" in l]
    assert len(danca) == 1
    assert _arquivo_da_linha(danca[0]) == "C002"


def test_ouro_ganha_do_score_na_escolha_do_representante(tmp_path, capsys):
    pasta = _projeto(tmp_path, [
        _take(src="C001", score=0.9, pilha="variacao", cena_uid="danca@1"),
        _take(src="C002", score=0.3, pilha="ouro", cena_uid="danca@1"),
    ])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    fichas = _linhas_de_ficha(_resumo(linhas)["dossie"])
    assert _arquivo_da_linha(fichas[0]) == "C002"


def test_cena_de_acervos_diferentes_e_resumida_isoladamente(tmp_path, capsys):
    """Acervos de eventos distintos nunca entram na mesma chamada."""
    pasta = _projeto(tmp_path, [_take(src="C001", cena_uid="danca@1")],
                     acervo="Formatura Sab")
    (pasta / "ACERVO_casamento_manifest.json").write_text(json.dumps({
        "acervo_nome": "Casamento Ana",
        "takes": [_take(src="C001", cena_uid="danca@1")]}), encoding="utf-8")
    (pasta / "vibe_projeto.json").write_text(json.dumps({
        "versao": 1,
        "acervos": {"Formatura Sab": "ACERVO_formatura_manifest.json",
                    "Casamento Ana": "ACERVO_casamento_manifest.json"},
    }, ensure_ascii=False), encoding="utf-8")

    _codigo, linhas = _rodar(
        ["--pasta", str(pasta), "--acervo", "Formatura Sab", "--seco"], capsys)
    formatura = _resumo(linhas)
    _codigo, linhas = _rodar(
        ["--pasta", str(pasta), "--acervo", "Casamento Ana", "--seco"], capsys)
    casamento = _resumo(linhas)
    assert formatura["takes_lidos"] == casamento["takes_lidos"] == 1
    assert "Formatura Sab" in formatura["dossie"]
    assert "Casamento Ana" not in formatura["dossie"]
    assert "Casamento Ana" in casamento["dossie"]
    assert "Formatura Sab" not in casamento["dossie"]


def test_teto_de_fichas_amostra_preservando_as_janelas_do_evento(tmp_path, capsys):
    """Cortar pela ponta arrancaria o fim do evento (o clímax): a amostragem
    fatia a linha do tempo e tira as melhores de cada janela (§5.4)."""
    base = 1755500000.0
    takes = [_take(src="C%03d" % i, timestamp_gravacao=base + i * 60,
                   cena_uid="cena@%d" % i, score=0.5)
             for i in range(120)]
    takes[5]["pilha"] = "ouro"                   # ouro fraco na 1ª janela
    takes[5]["score"] = 0.1
    pasta = _projeto(tmp_path, takes)

    _codigo, linhas = _rodar(
        ["--pasta", str(pasta), "--seco", "--max-fichas", "12"], capsys)

    saida = _resumo(linhas)
    assert saida["takes_lidos"] == 120
    assert saida["fichas_enviadas"] == 12
    escolhidos = [int(_arquivo_da_linha(l)[1:])
                  for l in _linhas_de_ficha(saida["dossie"])]
    assert sorted(set(i // 10 for i in escolhidos)) == list(range(12))
    assert 5 in escolhidos, "o ouro tem prioridade dentro da janela"
    assert escolhidos[-1] >= 110, "o fim do evento não pode ser cortado"


def test_teto_duro_de_chamadas_enxuga_mais_nunca_cobra_mais(tmp_path, capsys):
    """MAX_CHAMADAS = 8 é duro (§5.5): pedir 500 fichas enxuga o dossiê, não
    multiplica a conta do dono."""
    base = 1755500000.0
    takes = [_take(src="C%04d" % i, timestamp_gravacao=base + i * 10,
                   cena_uid="cena@%d" % i) for i in range(600)]
    pasta = _projeto(tmp_path, takes)

    _codigo, linhas = _rodar(
        ["--pasta", str(pasta), "--seco", "--max-fichas", "500"], capsys)

    saida = _resumo(linhas)
    assert saida["fichas_enviadas"] <= (CLI.MAX_CHAMADAS - 1) * CLI.FICHAS_POR_BLOCO
    assert saida["chamadas_previstas"] <= CLI.MAX_CHAMADAS


# ---------------------------------------------------------------- §5.9 stdout

def test_seco_monta_o_dossie_e_nao_grava_nem_chama_ninguem(tmp_path, capsys):
    pasta = _projeto(tmp_path, [_take()])
    explodir = lambda **kw: pytest.fail("--seco não pode chamar LLM")

    codigo = CLI.main(["--pasta", str(pasta), "--seco"], chamar=explodir)
    linhas = [l for l in capsys.readouterr().out.splitlines() if l.strip()]

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "seco"
    assert "T1 | " in saida["dossie"]
    assert not (pasta / "analise" / "resumo-evento.md").exists()
    assert not (pasta / "analise" / "resumo-evento.json").exists()


def test_stdout_so_tem_o_protocolo_da_ponte(tmp_path, capsys):
    """§5.9: a ponte só sabe ler PROGRESS / AVISO / RESUMO."""
    pasta = _projeto(tmp_path, [_take(src="C001", cena_uid="a@1"),
                                _take(src="C002", cena_uid="b@2")])

    _codigo, linhas = _rodar(["--pasta", str(pasta), "--seco"], capsys)

    for linha in linhas:
        assert linha.startswith(("PROGRESS ", "AVISO ", "RESUMO ")), linha
    assert [l for l in linhas if l.startswith("PROGRESS ")]
    assert sum(1 for l in linhas if l.startswith("RESUMO ")) == 1
