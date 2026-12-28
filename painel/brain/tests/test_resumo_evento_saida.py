# -*- coding: utf-8 -*-
"""«Resumo do evento» — saída (§5.5 a §5.9 e §6 de FEATURE-RESUMO-EVENTO.md).

Chamadas ao LLM, citações resolvidas, schema do `.md`, gravação atômica, custo,
assinatura de atualidade e os estados que o painel precisa ler.

NENHUM teste desta suíte fala com IA de verdade: todo transporte é falso.
"""
import json

import pytest

from brain import resumo_evento_cli as CLI
from brain.tests.test_resumo_evento_cli import _projeto, _resumo, _take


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


class _LLM(object):
    """Transporte falso: devolve as respostas na ordem e guarda o que recebeu."""

    def __init__(self, *respostas, **kw):
        self.respostas = list(respostas) or ["{}"]
        self.custo = kw.get("custo", 0.001)
        self.estimado = kw.get("estimado", False)
        self.chamadas = []

    def __call__(self, **kw):
        self.chamadas.append(kw)
        i = min(len(self.chamadas) - 1, len(self.respostas) - 1)
        return {"texto": self.respostas[i], "custo": self.custo,
                "estimado": self.estimado}


def _costura(**kw):
    corpo = {
        "visao_geral": "Parece uma formatura num salão de festas.\n\nO clima é de festa.",
        "blocos": [{"titulo": "Chegada e preparação", "quando": "18:40–19:15",
                    "itens": [{"texto": "Convidados chegando na entrada",
                               "refs": ["T1"]}]}],
        "momentos_fortes": [{"texto": "A dança da noiva com o pai",
                             "refs": ["T1"]}],
    }
    corpo.update(kw)
    return json.dumps(corpo, ensure_ascii=False)


def _mapa():
    return json.dumps({"acontecimentos": [
        {"quando": "18:40", "o_que": "convidados chegando", "refs": ["T1"]}]},
        ensure_ascii=False)


class _LLMMisto(object):
    """Custo informado nos blocos e AUSENTE na costura — o caso real em que o
    total do rodapé não pode se passar por número exato."""

    def __init__(self):
        self.chamadas = []

    def __call__(self, **kw):
        self.chamadas.append(kw)
        if len(self.chamadas) <= 2:
            return {"texto": _mapa(), "custo": 0.01, "estimado": False}
        return {"texto": _costura(), "custo": 0.0, "estimado": True}


def _rodar(pasta, args, chamar, capsys):
    codigo = CLI.main(["--pasta", str(pasta)] + list(args), chamar=chamar)
    linhas = [l for l in capsys.readouterr().out.splitlines() if l.strip()]
    return codigo, linhas


def _dois_takes():
    return [_take(src="C001", cena_uid="a@1", timestamp_gravacao=1755500000.0,
                  pilha="ouro", local="entrada do salao"),
            _take(src="C002", cena_uid="b@2", timestamp_gravacao=1755500600.0)]


# ---------------------------------------------------------------- §6 schema

def test_grava_md_e_json_com_as_cinco_secoes_na_ordem(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM(_costura())

    codigo, linhas = _rodar(pasta, [], llm, capsys)

    assert codigo == 0
    saida = _resumo(linhas)
    assert saida["estado"] == "pronto"
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert md.startswith("# Resumo do evento\n")
    posicoes = [md.index(t) for t in ("## Visão geral",
                                      "## O que aconteceu, em ordem",
                                      "## Pessoas e assuntos",
                                      "## Momentos fortes",
                                      "## Citações")]
    assert posicoes == sorted(posicoes)
    assert "> Interpretação automática a partir de 2 takes decupados." in md
    assert "### Chegada e preparação · 18:40–19:15" in md
    assert json.loads((pasta / "analise" / "resumo-evento.json")
                      .read_text(encoding="utf-8"))["estado"] == "pronto"


def test_resumo_por_acervo_grava_em_pasta_propria_e_separa_falas(tmp_path):
    pasta = _projeto(tmp_path, _dois_takes(), fala=[{
        "src": "C001", "in": 0.0, "out": 2.0,
        "texto": "obrigado pela presença", "falante": "Mestre de cerimônias"}])
    llm = _LLM(_costura())

    saida = CLI.executar(str(pasta), acervo="Formatura Sab", chamar=llm,
                         manifesto_fala=str(pasta / "DECUPADO_FALA_manifest.json"))

    destino = pasta / "analise" / "acervos" / "ACERVO_formatura_manifest"
    assert saida["estado"] == "pronto" and saida["acervo"] == "Formatura Sab"
    assert (destino / "resumo-evento.json").exists()
    assert (destino / "resumo-evento.md").exists()
    assert not (pasta / "analise" / "resumo-evento.json").exists()
    md = (destino / "resumo-evento.md").read_text(encoding="utf-8")
    assert "## Falas relevantes" in md
    assert "Mestre de cerimônias" in md and "obrigado pela presença" in md
    prompt = llm.chamadas[0]["usuario"]
    assert "FALAS RELEVANTES" in prompt
    assert "contexto opcional" in prompt


def test_md_nao_tem_tabela_e_nao_passa_de_tres_sustenidos(tmp_path, capsys):
    """§6, regras 1 e 4 — o painel de 380px não mostra tabela e o LLM não pode
    inventar seção nova."""
    pasta = _projeto(tmp_path, _dois_takes())
    sujo = _costura(visao_geral="# manda embora\n\n| a | b |\n| - | - |\n\ntexto bom",
                    blocos=[{"titulo": "## invadindo", "quando": "18:40",
                             "itens": [{"texto": "- item", "refs": []}]}])

    _codigo, _linhas = _rodar(pasta, [], _LLM(sujo), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "|" not in md
    assert "####" not in md
    assert md.count("\n# ") == 0
    assert [l for l in md.splitlines() if l.startswith("## ")] == [
        "## Visão geral", "## O que aconteceu, em ordem",
        "## Falas relevantes", "## Pessoas e assuntos",
        "## Momentos fortes", "## Citações"]
    assert "texto bom" in md


def test_citacao_e_link_take_com_arquivo_e_hora(tmp_path, capsys):
    """§6, regras 2 e 3."""
    from datetime import datetime
    pasta = _projeto(tmp_path, _dois_takes())
    hora = datetime.fromtimestamp(1755500000.0).strftime("%H:%M")

    _codigo, _linhas = _rodar(pasta, [], _LLM(_costura()), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "[C001 · %s](take:C001)" % hora in md
    assert "- **[C001 · %s](take:C001)** — Formatura Sab" % hora in md


def test_sem_hora_de_gravacao_a_citacao_cai_pro_ponto_do_arquivo(tmp_path, capsys):
    pasta = _projeto(tmp_path, [_take(src="C001", entrada=83.0, cena_uid="a@1")])

    _codigo, _linhas = _rodar(pasta, [], _LLM(_costura()), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "[C001 · 01:23](take:C001)" in md


def test_rodape_de_proveniencia_e_escrito_pelo_python(tmp_path, capsys):
    """§6, regra 5: modelo, data, takes lidos/enviados, ordem, chamadas, custo."""
    pasta = _projeto(tmp_path, _dois_takes())

    _codigo, _linhas = _rodar(pasta, [], _LLM(_costura(), custo=0.0041), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    rodape = md.strip().splitlines()[-1]
    assert rodape.startswith("*") and rodape.endswith("*")
    assert CLI.MODELO_PADRAO in rodape
    assert "2 takes lidos (2 enviados)" in rodape
    assert "ordem pela hora de gravação" in rodape
    assert "1 chamada" in rodape
    assert "US$ 0,0041" in rodape
    assert "(estimado)" not in rodape        # custo veio inteiro do provedor


def test_rodape_declara_a_ordem_degradada(tmp_path, capsys):
    pasta = _projeto(tmp_path, [_take(src="C001", cena_uid="a@1"),
                                _take(src="C002", cena_uid="b@2",
                                      timestamp_gravacao=1755500000.0)])

    _codigo, _linhas = _rodar(pasta, [], _LLM(_costura()), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    rodape = md.strip().splitlines()[-1]
    assert "ordem pelo nome do arquivo" in rodape
    # §6, regra 3: sem hora de gravação a citação mostra o ponto dentro do
    # arquivo — e o rodapé tem que dizer isso, senão a hora mente.
    assert "ponto dentro do arquivo" in rodape


def test_pessoas_e_assuntos_vem_do_dicionario_de_assuntos(tmp_path, capsys):
    """§3.1: reusa `diretor_texto.dicionario_assuntos` — só assunto APROVADO."""
    assuntos = {
        "6a1f0b34-1c2d-4e5f-8a9b-0c1d2e3f4a5b": {
            "nome": "Carlos", "tipo": "pessoa",
            "ocorrencias": [{"decisao": "aprovado"}, {"decisao": "aprovado"},
                            {"decisao": "pendente"}]},
        "7b2e1c45-2d3e-4f60-9bac-1d2e3f4a5b6c": {
            "nome": "bolo", "tipo": "objeto",
            "ocorrencias": [{"decisao": "recusado"}]},
    }
    pasta = _projeto(tmp_path, _dois_takes(), assuntos=assuntos)

    _codigo, _linhas = _rodar(pasta, [], _LLM(_costura()), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "- **Carlos** — pessoa · aparece em 2 takes" in md
    assert "bolo" not in md


# ---------------------------------------------------------------- §5.6 citações

def test_ref_inventada_e_descartada_e_contada(tmp_path, capsys):
    """O LLM alucina referência: ela some do `.md` e vira número no rodapé."""
    pasta = _projeto(tmp_path, _dois_takes())
    resposta = _costura(blocos=[{
        "titulo": "Chegada", "quando": "18:40",
        "itens": [{"texto": "convidados chegando", "refs": ["T1", "T999"]}]}],
        momentos_fortes=[{"texto": "abraço", "refs": ["T404"]}])

    _codigo, linhas = _rodar(pasta, [], _LLM(resposta), capsys)

    saida = _resumo(linhas)
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert saida["citacoes_descartadas"] == 2
    assert "T999" not in md and "T404" not in md
    assert "take:C001" in md
    assert "2 citações descartadas" in md.strip().splitlines()[-1]


def test_ref_no_meio_do_texto_vira_citacao_de_verdade(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    resposta = _costura(blocos=[{
        "titulo": "Chegada", "quando": "18:40",
        "itens": [{"texto": "convidados chegando [T2]", "refs": []}]}])

    _codigo, _linhas = _rodar(pasta, [], _LLM(resposta), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "[T2]" not in md
    assert "take:C002" in md


def test_json_sujo_do_llm_ainda_e_aproveitado(tmp_path, capsys):
    """R8: resposta com cerca de markdown em volta do JSON."""
    pasta = _projeto(tmp_path, _dois_takes())
    sujo = "Claro! Aqui vai:\n```json\n" + _costura() + "\n```\n"

    codigo, linhas = _rodar(pasta, [], _LLM(sujo), capsys)

    assert codigo == 0
    assert _resumo(linhas)["estado"] == "pronto"
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "Parece uma formatura" in md


# ---------------------------------------------------------------- §5.5 chamadas

def test_dossie_que_cabe_num_bloco_gasta_uma_chamada_so(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM(_costura())

    _codigo, linhas = _rodar(pasta, [], llm, capsys)

    assert len(llm.chamadas) == 1
    assert _resumo(linhas)["chamadas"] == 1
    assert llm.chamadas[0]["max_tokens"] == CLI.MAX_TOKENS_COSTURA


def test_dossie_grande_vira_map_reduce(tmp_path, capsys):
    """§5.5: 1 chamada por bloco de ~60 fichas + 1 costura."""
    base = 1755500000.0
    takes = [_take(src="C%03d" % i, cena_uid="cena@%d" % i,
                   timestamp_gravacao=base + i * 30) for i in range(70)]
    pasta = _projeto(tmp_path, takes)
    llm = _LLM(_mapa(), _mapa(), _costura())

    _codigo, linhas = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert len(llm.chamadas) == 3
    assert saida["chamadas"] == 3
    assert saida["estado"] == "pronto"
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "3 chamadas" in md.strip().splitlines()[-1]


def _muitos_takes(n=70):
    base = 1755500000.0
    return [_take(src="C%03d" % i, cena_uid="cena@%d" % i,
                  timestamp_gravacao=base + i * 30) for i in range(n)]


def test_bloco_ilegivel_no_map_reduce_e_dito_e_contado(tmp_path, capsys):
    """Bloco que não veio legível não pode sumir calado: vira AVISO, número no
    `.json` e linha honesta no rodapé — mesmo espírito das citações descartadas."""
    pasta = _projeto(tmp_path, _muitos_takes())
    llm = _LLM(_mapa(), "desculpe, não consigo ajudar com isso", _costura())

    _codigo, linhas = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert saida["estado"] == "pronto"
    assert saida["blocos_descartados"] == 1
    avisos = [l for l in linhas if l.startswith("AVISO")]
    assert [a for a in avisos if "bloco 2 de 2" in a and "legível" in a], avisos
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "1 bloco do evento ficou de fora" in md.strip().splitlines()[-1]
    disco = json.loads((pasta / "analise" / "resumo-evento.json")
                       .read_text(encoding="utf-8"))
    assert disco["blocos_descartados"] == 1


def test_todos_os_blocos_ilegiveis_viram_falha_leiga(tmp_path, capsys):
    """Sem nenhum bloco legível não há o que costurar — e a costura não é
    cobrada do dono por nada."""
    pasta = _projeto(tmp_path, _muitos_takes())
    llm = _LLM("nada", "nada")

    codigo, linhas = _rodar(pasta, [], llm, capsys)

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "falhou"
    assert "legív" in saida["motivo"]
    # wp7c: antes de descartar, cada bloco ilegível ainda ganha UM pedido de
    # reparo (2 blocos × 2 chamadas). O que este teste segura não mudou: sem
    # nada legível, a costura não é chamada.
    assert len(llm.chamadas) == 4, "um reparo por bloco, e nada além disso"
    assert not [c for c in llm.chamadas if "ACONTECIMENTOS:" in c["usuario"]],         "a costura não pode ser chamada à toa"
    assert not (pasta / "analise" / "resumo-evento.md").exists()


def test_custo_parcialmente_estimado_e_marcado_no_rodape(tmp_path, capsys):
    """Uma chamada sem custo informado contamina o total: o rodapé mostra que o
    número é aproximado em vez de aparentar precisão."""
    pasta = _projeto(tmp_path, _muitos_takes())
    llm = _LLMMisto()

    _codigo, _linhas = _rodar(pasta, [], llm, capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    rodape = md.strip().splitlines()[-1]
    assert "~US$ 0,0200" in rodape
    assert "(estimado)" in rodape


def test_resposta_vazia_da_ia_vira_falha_sem_stacktrace(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    _rodar(pasta, [], _LLM(_costura()), capsys)
    antes = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")

    codigo, linhas = _rodar(pasta, ["--forcar"], _LLM(""), capsys)

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "falhou"
    assert saida["motivo"]
    assert "Traceback" not in saida["motivo"]
    assert "Expecting value" not in saida["motivo"], "jargão de parser não é PT-BR leigo"
    for linha in linhas:
        assert linha.startswith(("PROGRESS ", "AVISO ", "RESUMO ")), linha
    assert (pasta / "analise" / "resumo-evento.md").read_text(
        encoding="utf-8") == antes


def test_prompt_proibe_citar_nome_de_arquivo(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    llm = _LLM(_costura())

    _rodar(pasta, [], llm, capsys)

    pedido = llm.chamadas[0]["usuario"] + llm.chamadas[0]["sistema"]
    assert "T<n>" in pedido
    assert "nome de arquivo" in pedido


# ---------------------------------------------------------------- §5.8 custo

def test_custo_vai_pro_livro_razao_como_resumo_evento(tmp_path, capsys, _sem_ledger):
    pasta = _projeto(tmp_path, _dois_takes())

    _rodar(pasta, [], _LLM(_costura(), custo=0.0007), capsys)

    assert len(_sem_ledger) == 1
    args, kwargs = _sem_ledger[0]
    assert args[0] == "resumo_evento"
    assert args[1] == CLI.MODELO_PADRAO
    assert args[2] == "usd"
    assert args[3] == pytest.approx(0.0007)
    assert kwargs["estimado"] is False


def test_custo_nao_informado_pelo_provedor_e_dito_no_rodape(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())

    _rodar(pasta, [], _LLM(_costura(), custo=0.0, estimado=True), capsys)

    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "custo não informado" in md.strip().splitlines()[-1]


# ------------------------------------------------------- §5.7 gravação/estados

def test_gravacao_e_atomica_e_nao_deixa_sujeira(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())

    _rodar(pasta, [], _LLM(_costura()), capsys)

    sobras = [p.name for p in (pasta / "analise").iterdir()
              if p.name.endswith(".tmp")]
    assert sobras == []


def test_falha_do_llm_nao_apaga_o_resumo_que_ja_existia(tmp_path, capsys):
    """Estado 7 (§7.5): falha não apaga o que existe."""
    pasta = _projeto(tmp_path, _dois_takes())
    _rodar(pasta, [], _LLM(_costura()), capsys)
    antes = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")

    def _explode(**kw):
        raise RuntimeError("HTTP 503: upstream")

    codigo, linhas = _rodar(pasta, ["--forcar"], _explode, capsys)

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "falhou"
    assert saida["motivo"]
    assert (pasta / "analise" / "resumo-evento.md").read_text(
        encoding="utf-8") == antes


def test_sem_chave_reporta_estado_e_nao_grava_nada(tmp_path, capsys):
    """Estado 6 (§7.5): a chave é o único gate de IA — e nunca é stacktrace."""
    pasta = _projeto(tmp_path, _dois_takes())

    def _sem_chave():
        raise RuntimeError("OPENROUTER_API_KEY nao encontrada (.env)")

    CLI._chave_openrouter, original = _sem_chave, CLI._chave_openrouter
    try:
        codigo, linhas = _rodar(pasta, [], None, capsys)
    finally:
        CLI._chave_openrouter = original

    saida = _resumo(linhas)
    assert codigo == 0
    assert saida["estado"] == "sem-chave"
    assert not (pasta / "analise" / "resumo-evento.md").exists()


# ---------------------------------------------------- assinatura de atualidade

def test_assinatura_guarda_a_identidade_dos_takes(tmp_path, capsys):
    """§7.5: `<src>@<in com 1 decimal>` ordenada — a mesma identidade do motor."""
    pasta = _projeto(tmp_path, _dois_takes())

    _codigo, linhas = _rodar(pasta, [], _LLM(_costura()), capsys)

    assert _resumo(linhas)["assinatura"] == ["C001@0.0", "C002@0.0"]


def test_material_igual_reaproveita_e_nao_gasta_chamada(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    _rodar(pasta, [], _LLM(_costura()), capsys)
    segundo = _LLM(_costura())

    _codigo, linhas = _rodar(pasta, [], segundo, capsys)

    saida = _resumo(linhas)
    assert segundo.chamadas == []
    assert saida["estado"] == "pronto"
    assert saida["reaproveitado"] is True


def test_forcar_regera_mesmo_com_a_assinatura_batendo(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    _rodar(pasta, [], _LLM(_costura()), capsys)
    segundo = _LLM(_costura(visao_geral="Texto novo do regerar."))

    _codigo, linhas = _rodar(pasta, ["--forcar"], segundo, capsys)

    assert len(segundo.chamadas) == 1
    assert _resumo(linhas).get("reaproveitado") is not True
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "Texto novo do regerar." in md


def test_take_novo_muda_a_assinatura_e_regera(tmp_path, capsys):
    pasta = _projeto(tmp_path, _dois_takes())
    _rodar(pasta, [], _LLM(_costura()), capsys)
    novos = _dois_takes() + [_take(src="C003", cena_uid="c@3",
                                   timestamp_gravacao=1755501200.0)]
    _projeto(tmp_path, novos)
    segundo = _LLM(_costura())

    _codigo, linhas = _rodar(pasta, [], segundo, capsys)

    assert len(segundo.chamadas) == 1
    assert _resumo(linhas)["assinatura"] == ["C001@0.0", "C002@0.0", "C003@0.0"]
