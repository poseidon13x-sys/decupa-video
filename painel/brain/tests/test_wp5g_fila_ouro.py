# -*- coding: utf-8 -*-
"""wp5g — a Fila manda «só ouro» e não esconde vão vazio atrás do verde.

O que estes testes seguram:
  * G2 (brain): uma ideia que SAIU com vãos vazios vira pendência no estado e
    no relatório — sem virar «erro», sem trocar a fase «concluída» (o mecanismo
    do wp7c/C4, com `tipo: "vaos"` pra tela saber que o gesto é «completar»);
  * G2: balanço que fecha todos os vãos não inventa pendência; sobra sozinha
    também não (nenhum vão ficou aberto);
  * G2: «completar e refazer a ideia» é a retomada filtrada do wp7c — só o elo
    `ideia` roda de novo, com o `--completar-com` que o editor marcou;
  * G1/G3/G4/G5 (painel): o guardião de fonte da Fila — bloco Direção, pool só
    ouro pelo gerador único, «A minha» só com a seleção, sem flag na mão e sem
    reimplementar o card de estilo.
"""
import json
import re
from pathlib import Path

from brain import corrente
from brain.tests.test_preparacao_corrente import (  # noqa: F401 (fixture)
    _pipeline_fila, _plano_fila, sem_ffmpeg)
from brain.tests.test_wp7c_resumo_pendencia import _espiar_elos, _etapas

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
FILA = V4 / "produzir-fila.js"
LARGADA = V4 / "largada.js"


def _balanco(vazios=(), sobra=0, elenco=18, usados=18):
    return {"fonte": {"tipo": "memoria", "pilhas": ["ouro"], "fechada": True},
            "ordem": "ia", "elenco": elenco, "usados": usados, "sobra": sobra,
            "vaos_total": 18, "vaos_vazios": list(vazios),
            "vaos_vazios_texto": "", "fora": [], "completar_com": [],
            "resumido": False, "repetir": False, "repetidos": 0,
            "pilhas_usadas": {"ouro": usados}}


def _pipeline_com_balanco(chamadas, projeto, balanco):
    """O mesmo fake da fila, com o RESUMO da ideia levando o balanço do wp5f."""
    base = _pipeline_fila(chamadas, projeto)

    def pipeline(self, rotulo, cmd, cwd):
        r = base(self, rotulo, cmd, cwd)
        if rotulo == "ideia" and r.get("ok"):
            r["resumo"] = {"modo": "batida",
                           "opcoes": [{"opcao": "A", "balanco": balanco}]}
        return r
    return pipeline


# ------------------------------------------------------------- G2 (brain)

def test_ideia_com_vaos_vazios_vira_pendencia_sem_virar_erro(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_com_balanco([], projeto, _balanco(vazios=[3, 4, 5], usados=15)))

    assert corrente.Corrente(caminho).executar() == 0

    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida", "a pendência é camada por cima da fase"
    assert p["saidas"]["ideia"]["ok"] is True, "a ideia SAIU — não é erro"
    assert "erro" not in p["saidas"]["ideia"]
    pend = p["estado"]["pendencias"]
    assert [x["elo"] for x in pend] == ["ideia"]
    assert pend[0]["tipo"] == "vaos", "a tela precisa saber que o gesto é «completar»"
    assert pend[0]["vaos"] == 3
    assert pend[0]["motivo"] == "ideia com 3 vãos vazios"
    assert p["relatorio"]["pendencias"] == pend


def test_um_vao_vazio_fala_no_singular(tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_com_balanco([], projeto, _balanco(vazios=[7], usados=17)))
    assert corrente.Corrente(caminho).executar() == 0
    pend = corrente.carregar_plano(caminho)["estado"]["pendencias"]
    assert pend[0]["motivo"] == "ideia com 1 vão vazio"


def test_balanco_que_fecha_os_vaos_nao_inventa_pendencia(
        tmp_path, sem_ffmpeg, monkeypatch):
    """Sobra não é buraco: os cortes estão todos cheios, a fila fica verde."""
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_com_balanco([], projeto, _balanco(sobra=28, elenco=46)))

    assert corrente.Corrente(caminho).executar() == 0

    p = corrente.carregar_plano(caminho)
    assert p["estado"]["pendencias"] == []
    assert p["relatorio"]["pendencias"] == []


def _pipeline_ideia_recusada(chamadas, projeto, vazios):
    """A ideia NÃO sai: nenhum vão pôde ser preenchido. O diretor manda a linha
    VAOS antes do ERRO — é dela que a fila tira o número (achado do aceite vivo
    de 26/08: o cartão mostrava o texto cru do motor, cortado no meio)."""
    base = _pipeline_fila(chamadas, projeto)

    def pipeline(self, rotulo, cmd, cwd):
        r = base(self, rotulo, cmd, cwd)
        if rotulo == "ideia":
            return {"ok": False, "xmls": [], "resumo": None,
                    "motivo": "terminou com código 1",
                    "vaos": {"vazios": list(vazios), "total": len(vazios)},
                    "erro": "faltou material para os %d vãos (nº %s) dos seus markers: "
                            "o material escolhido não tinha take para eles." % (
                                len(vazios), ", ".join(str(i) for i in vazios))}
        return r
    return pipeline


def test_ideia_recusada_por_falta_de_material_vira_pendencia_de_vaos(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_ideia_recusada([], projeto, [1, 2, 3, 4, 5]))

    assert corrente.Corrente(caminho).executar() == 0

    p = corrente.carregar_plano(caminho)
    assert p["estado"]["fase"] == "concluida"
    saida = p["saidas"]["ideia"]
    assert saida["vaosVazios"] == 5 and saida["vaosIndices"] == [1, 2, 3, 4, 5]
    assert saida["erro"], "o erro do motor continua registrado, inteiro"
    pend = p["estado"]["pendencias"]
    assert [x["elo"] for x in pend] == ["ideia"]
    assert pend[0]["tipo"] == "vaos", "o gesto é «completar», não «refazer»"
    assert pend[0]["vaos"] == 5
    assert pend[0]["indices"] == [1, 2, 3, 4, 5]
    assert pend[0]["motivo"] == "ideia com 5 vãos vazios"


def test_ideia_que_falhou_continua_pendencia_de_erro_e_nao_de_vaos(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila([], projeto, ideia_ok=False))
    assert corrente.Corrente(caminho).executar() == 0
    pend = corrente.carregar_plano(caminho)["estado"]["pendencias"]
    assert [x["elo"] for x in pend] == ["ideia"]
    assert "tipo" not in pend[0], "pendência por erro continua sendo {elo, motivo}"


def test_plano_antigo_sem_balanco_nao_ganha_pendencia(
        tmp_path, sem_ffmpeg, monkeypatch):
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_fila([], projeto))
    assert corrente.Corrente(caminho).executar() == 0
    assert corrente.carregar_plano(caminho)["estado"]["pendencias"] == []


def test_completar_e_refazer_roda_so_a_ideia_com_a_reserva_marcada(
        tmp_path, sem_ffmpeg, monkeypatch):
    """O gesto do cartão: retomada filtrada (wp7c/C3) + --completar-com."""
    caminho, projeto = _plano_fila(tmp_path, _etapas(resumo=False))
    monkeypatch.setattr(
        corrente.Corrente, "_rodar_pipeline",
        _pipeline_com_balanco([], projeto, _balanco(vazios=[16, 17, 18], usados=15)))
    assert corrente.Corrente(caminho).executar() == 0

    # é o que o painel grava (largada.planoRefazendoIdeia) antes de disparar
    p = corrente.carregar_plano(caminho)
    p["ideia"]["args"] = list(p["ideia"]["args"]) + ["--completar-com", "duvida"]
    p["retomada"] = {"elos": ["ideia"]}
    p["estado"]["fase"] = "retomando"
    corrente.salvar_plano(caminho, p)

    chamadas = []
    monkeypatch.setattr(corrente.Corrente, "_rodar_pipeline",
                        _pipeline_com_balanco(chamadas, projeto, _balanco()))
    visitados = _espiar_elos(monkeypatch)
    assert corrente.Corrente(caminho).executar() == 0

    assert [n for n, _ in chamadas] == ["ideia"], visitados
    argv = chamadas[0][1]
    assert "--completar-com" in argv and argv[argv.index("--completar-com") + 1] == "duvida"
    p2 = corrente.carregar_plano(caminho)
    assert p2["estado"]["fase"] == "concluida"
    assert p2["estado"]["pendencias"] == [], "os vãos fecharam — a pendência sai"
    assert p2["retomada"] is None, "o filtro é consumido (nunca sobra no disco)"


# ------------------------------------------------- G1/G3/G4/G5 (painel)

def test_o_recado_dos_vaos_e_inteiro_e_nunca_corta_no_meio_da_palavra():
    """Achado do aceite vivo: `str(e)[:180]` cortava «vão 5 (0:09.00 → 0:1»."""
    from brain.editar import diretor as D
    texto = D._texto_vaos_todos([1, 2, 3, 4, 5], 5)
    assert texto.startswith("faltou material para os 5 vãos (nº 1, 2, 3, 4, 5)")
    assert texto.endswith("takes mais longos.")
    assert "…" not in texto and len(texto) < 320
    assert D._texto_vaos_todos([7], 18).startswith("faltou material para o vão nº 7 de 18")
    assert "nº 1…69" in D._texto_vaos_todos(list(range(1, 70)), 69)
    # o corte genérico continua existindo, mas em espaço — nunca no meio da palavra
    longo = "palavra " * 60
    curto = D._encurtar(longo, 180)
    assert curto.endswith("…") and " " == longo[len(curto) - 1]
    assert D._encurtar("curto", 180) == "curto"


def test_a_fila_pede_so_ouro_pelo_gerador_unico_e_sem_flag_na_mao():
    src = FILA.read_text(encoding="utf-8")
    assert 'pilhas: ["ouro"]' in src, "G1: a Fila manda só ouro"
    assert "completarCom:" in src and "repetir:" in src and "ordem:" in src
    # o contrato F5b continua: nenhuma flag escrita à mão neste módulo
    largada = LARGADA.read_text(encoding="utf-8")
    achado = re.search(r"FLAGS_IDEIA\s*=\s*\[(.*?)\]", largada, re.S)
    congeladas = set(re.findall(r'"(--[a-z-]+)"', achado.group(1)))
    assert not (set(re.findall(r'"(--[a-z-]+)"', src)) - congeladas)


def test_o_bloco_direcao_da_fila_nasce_todo_desligado_e_em_copy_leiga():
    src = FILA.read_text(encoding="utf-8")
    for copy in ("Direção — de onde vêm os takes",
                 "só os takes ✦ Ouro entram na montagem.",
                 "Se faltar take de ouro, completar com:",
                 "nada entra por conta própria — só o que você marcar aqui.",
                 "pode repetir take quando faltar",
                 "desmarcado, o vão fica vazio e a fila avisa — nada é inventado.",
                 "completar e refazer a ideia",
                 "resumir para caber nos cortes"):
        assert copy in src, copy
    assert "function pintarDirecao(" in src
    # a intenção do bloco mora na armação da fila (WP6), nunca num campo novo
    # do Diretor: o card de estilo continua sendo o dono da ordem
    assert "direcao: copia(estado.direcao)" in src
    assert "gravarCriativo" not in src


def test_a_minha_ordem_so_existe_quando_a_fonte_e_a_selecao():
    src = FILA.read_text(encoding="utf-8")
    assert "function ordemDaFila(" in src
    assert "fonteSelecao:" in src, "o card de estilo recebe a fonte do host (G3)"
    bloco = src[src.index("function ordemDaFila("):]
    bloco = bloco[:bloco.index("\n  }\n")]
    assert "selecao_timeline" in bloco or "fonteSelecaoDaIdeia" in bloco
    assert '"ia"' in bloco, "fora da seleção, «a minha» é rebaixada — o argv não mente"


def test_lote_herdado_e_vazio_nao_vira_cobranca_de_arquivo():
    """Aceite vivo 26/08: «fazer mais neste acervo» ficava em beco.

    O lote da fila anterior (0 arquivos, ideia sobre um acervo) continuava sendo
    «o material», então `semLote` era falso e `largada.validar` cobrava
    «Selecione ao menos um arquivo». Agora quem decide é a ARMAÇÃO — mas
    material COM arquivos continua sendo lote (pino do WP4b-2: o acervo e o
    destino dele atravessam)."""
    src = FILA.read_text(encoding="utf-8")
    bloco = src[src.index("var matReal = materiais(st);"):]
    bloco = bloco[:bloco.index("if (semLote) {")]
    assert "var semLote = !precisaDeLote() && !temArquivos;" in bloco, bloco[-400:]
    assert "(matReal.selecao || []).length" in bloco


def test_movimento_puxado_pela_ideia_sai_quando_a_fonte_vira_editorial():
    """O toast já prometia («a decupagem de movimento sai da armação»), mas com
    lote herdado no projeto o movimento ficava marcado e a fila pedia proxies.
    Só o que o EDITOR marcou à mão é intocável (`movimentoAuto`)."""
    src = FILA.read_text(encoding="utf-8")
    assert "movimentoAuto" in src
    marcar = src[src.index("function marcar(k)"):]
    marcar = marcar[:marcar.index("\n  }\n")]
    assert 'if (alvo === "movimento") { estado.movimentoAuto = false; }' in marcar
    assert "!fonteEditorial()) {" in marcar
    assert "!(fonteEditorial() && !materiais(linha()))" not in marcar,         "a marca da ideia não olha mais se existe material: olha a FONTE"
    soltar = src[src.index("function soltarMovimentoSemLote()"):]
    soltar = soltar[:soltar.index("\n  }\n")]
    assert "materiais(linha())" not in soltar,         "soltar o movimento puxado não depende de haver material"
    assert 'estado.movimentoAuto !== true' in soltar


BRUTOS = V4 / "produzir-brutos.js"


def test_a_selecao_da_timeline_e_uma_origem_do_material_e_nao_uma_fonte_da_ideia():
    """Decisão do dono (26/08): «nem faz sentido deixar usar a decupagem da
    seleção na fila automatizada, porque não tem botão em IMPORTAR VÍDEOS».

    A seleção saiu do card da ideia e virou a 5ª origem do material — uma FOTO
    congelada (o mesmo timeline json do `--fonte selecao --timeline`), com os
    trechos de cada clipe. É ela que acende «A minha» (G3)."""
    brutos = BRUTOS.read_text(encoding="utf-8")
    assert '{ id: "selecao"' in brutos, "a 5ª origem sumiu de IMPORTAR VÍDEOS"
    for copy in ("Usar seleção da timeline",
                 "congelo os clipes selecionados na sequência aberta e uso esses trechos",
                 "Selecione ao menos um clipe de vídeo na timeline e clique «recapturar».",
                 "recapturar"):
        assert copy in brutos, copy
    assert "function capturarSelecao(" in brutos
    assert "function selecaoTimeline(" in brutos
    assert "editarDumpTimeline" in brutos, "a leitura é a MESMA do resto do painel"
    assert "VIBE.resolverAlvosTimeline" in brutos,         "quem está selecionado é a função pura da Livre — uma regra só"
    assert "gravarTmp" in brutos, "a seleção é congelada em disco, não é ponteiro vivo"

    src = FILA.read_text(encoding="utf-8")
    assert "function selecaoDoMaterial(" in src
    bloco = src[src.index("function fonteSelecaoDaIdeia("):]
    bloco = bloco[:bloco.index("\n  }\n")]
    assert "selecaoDoMaterial().ativa" in bloco,         "«A minha» acende pela ORIGEM DO MATERIAL, não pela fonte da ideia"
    # a fonte editorial (que dispensa o lote desta fila): acervo existente ou seleção congelada
    editorial = src[src.index("function fonteEditorial("):]
    editorial = editorial[:editorial.index("\n  }\n")]
    # (26/08, aceite vivo S4) a seleção CONGELADA do material também dispensa o lote —
    # nunca por escolha solta do card: só com a foto (timelinePath) da origem
    assert 'acervo_existente' in editorial
    assert 'selecao_timeline' in editorial and 'timelinePath' in editorial, \
        'a seleção só é fonte editorial pela foto congelada do material'


def test_o_relatorio_da_fila_diz_o_que_o_diretor_recebeu():
    largada = LARGADA.read_text(encoding="utf-8")
    assert "function linhaDoDiretor(" in largada
    for copy in ("só ouro", "sem completar", "a IA decide", "cronológica", "a minha"):
        assert copy in largada, copy
    assert "function planoRefazendoIdeia(" in largada
    assert '{ elos: ["ideia"] }' in largada, "a retomada filtrada é a do wp7c/C3"
    assert "resumido para caber nos cortes" in largada
