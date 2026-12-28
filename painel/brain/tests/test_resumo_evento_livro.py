# -*- coding: utf-8 -*-
"""«Resumo do evento» lendo o LIVRO de falas (`--fala-livro`, Fala 2.0 F7).

Material 100 % sintético: o manifesto de fala é a fixture
`fixtures/falas/manifesto_lote_v2.json`, publicado num livro dentro do
`tmp_path`; o movimento é um manifest mínimo montado aqui. NENHUM teste fala
com IA de verdade (transporte falso ou `--seco`) nem encosta no custos.jsonl.
"""
import json
import re
import shutil
from pathlib import Path

import pytest

from brain import resumo_evento_cli as CLI
from brain.falas import ids, livro

FIX = Path(__file__).parent / "fixtures" / "falas"
ACERVO = "Formatura Teste"
RE_LINHA_FALA = re.compile(
    r"^- «[^«»\n]+» \[[^\]\n]+ · \d+:\d\d\]\(fala:([0-9a-f]+\.[0-9a-f]+\.\d+)\)$")
RE_CIT_FALA = re.compile(r"\(fala:([^)\s]+)\)")


# ---------------------------------------------------------------- fixtures

@pytest.fixture(autouse=True)
def _sem_ledger(monkeypatch):
    registros = []
    monkeypatch.setattr(CLI.custos, "registrar",
                        lambda *a, **kw: registros.append((a, kw)) or True)
    return registros


@pytest.fixture(autouse=True)
def _sem_rede(monkeypatch):
    def _proibido(*a, **kw):
        raise AssertionError("teste tentou falar com a rede de verdade")
    monkeypatch.setattr(CLI.urllib.request, "urlopen", _proibido)


class _LLM(object):
    """Transporte falso: devolve as respostas na ordem e guarda o que recebeu."""

    def __init__(self, *respostas):
        self.respostas = list(respostas) or ["{}"]
        self.chamadas = []

    def __call__(self, **kw):
        self.chamadas.append(kw)
        i = min(len(self.chamadas) - 1, len(self.respostas) - 1)
        return {"texto": self.respostas[i], "custo": 0.001, "estimado": False}


def _costura(**kw):
    corpo = {
        "visao_geral": "Parece uma festa.\n\nO clima é leve.",
        "blocos": [{"titulo": "Depoimentos", "quando": "00:03",
                    "itens": [{"texto": "As pessoas falam do casal [F2]",
                               "refs": ["T1", "F1", "F77"]}]}],
        "momentos_fortes": [{"texto": "O agradecimento", "refs": ["T2", "F3"]}],
        "falas_temas": [
            {"tema": "Como se conheceram", "texto": "contam a história",
             "refs": ["F1", "F99"]},
            {"tema": "Só inventado", "texto": "nada", "refs": ["F500"]}],
    }
    corpo.update(kw)
    return json.dumps(corpo, ensure_ascii=False)


def _take(src, entrada, **kw):
    take = {"fonteId": src, "src": src, "in": entrada, "out": entrada + 4.0,
            "score": 0.5, "pilha": "variacao", "local": "salao",
            "sujeito": "gente", "cena": "cena", "tema": "ambiente",
            "framing": "medio", "balde": "cobertura", "gente": "grupo",
            "camera": "fixa", "cena_uid": "c@%s@%s" % (src, entrada),
            "timestamp_gravacao": 1755500000.0 + entrada}
    take.update(kw)
    return take


def _projeto(tmp_path, n_takes=2, com_livro=True, acervo_do_livro=ACERVO):
    """Projeto mínimo: movimento + fala bruta legada + livro publicado."""
    pasta = tmp_path / "proj"
    pasta.mkdir()
    takes = [_take("C0101", 3.0), _take("C0102", 11.0)]
    takes += [_take("C0101", 30.0 + 5 * i) for i in range(max(0, n_takes - 2))]
    (pasta / "ACERVO_manifest.json").write_text(json.dumps(
        {"acervo_nome": ACERVO, "takes": takes}, ensure_ascii=False),
        encoding="utf-8")
    (pasta / "vibe_projeto.json").write_text(json.dumps(
        {"versao": 1, "acervos": {ACERVO: "ACERVO_manifest.json"}},
        ensure_ascii=False), encoding="utf-8")
    # a fala BRUTA de sempre: é o que o legado lê (texto cru, falante cru)
    bruto = json.loads((FIX / "manifesto_lote_v2.json").read_text(encoding="utf-8"))
    bruto["acervo_nome"] = ACERVO
    (pasta / "DECUPADO_FALA_manifest.json").write_text(
        json.dumps(bruto, ensure_ascii=False), encoding="utf-8")
    if com_livro:
        lote = pasta / "lotes" / "L2"
        (lote / "analise_fala" / "transcripts").mkdir(parents=True)
        shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
        livro.publicar(pasta, "lote", str(lote / "DECUPADO_FALA_manifest.json"),
                       acervo=acervo_do_livro, lote="L2", rotulo="v2")
    return pasta


def _trecho(pasta, pedaco):
    for t in livro.trechos(pasta):
        if pedaco in t["texto"]:
            return t
    raise AssertionError("trecho sintético não achado: " + pedaco)


def _rodar(pasta, args, chamar, capsys):
    codigo = CLI.main(["--pasta", str(pasta)] + list(args), chamar=chamar)
    linhas = [l for l in capsys.readouterr().out.splitlines() if l.strip()]
    assert codigo == 0
    assert linhas and linhas[-1].startswith("RESUMO "), linhas[-1:]
    return json.loads(linhas[-1][len("RESUMO "):])


def _ids_do_livro(pasta):
    return {t["id"] for t in livro.trechos(pasta)}


def _riscar_primeira(pasta, trecho):
    w = trecho["palavras"][0]
    livro.decidir(pasta, trecho["id"], {"palavrasFora": [
        {"i": 0, "word": w["word"], "start": w["start"]}]})


CHAVES_NOVAS = {"fala_fonte", "so_escolhidas", "fala_assinatura", "fala_escopo",
                "falas_por_pessoa", "falas_temas", "citacoes_fala_descartadas",
                "rotulos_fala"}


# ------------------------------------------------------- legado sem a flag

def test_sem_a_flag_e_o_legado_mesmo_com_livro_no_projeto(tmp_path, capsys):
    """Sem `--fala-livro` nada muda: o pedido é o de sempre (fala BRUTA do
    manifest do projeto), o JSON não ganha chave nova e o `.md` não ganha
    seção nem citação `fala:` — mesmo com um livro de falas na pasta."""
    pasta = _projeto(tmp_path)
    _riscar_primeira(pasta, _trecho(pasta, "Então hum"))
    llm = _LLM(_costura())

    saida = _rodar(pasta, [], llm, capsys)

    assert saida["estado"] == "pronto"
    assert not (CHAVES_NOVAS & set(saida))
    assert len(llm.chamadas) == 1
    chamada = llm.chamadas[0]
    assert chamada["sistema"] == CLI.SYS_RESUMO
    coleta = CLI.coletar(str(pasta))
    fichas, ordem = CLI.ordenar(CLI.fichas_de(coleta))
    fichas, _c = CLI.enxugar(fichas, CLI.MAX_FICHAS_PADRAO)
    CLI.rotular(fichas)
    esperado = CLI.INSTR_COSTURA + "\n\n" + CLI.montar_dossie(
        fichas, ordem, CLI.falas_relevantes(coleta))
    assert chamada["usuario"] == esperado
    assert "FALAS RELEVANTES" in chamada["usuario"]
    assert "Então hum a gente" in chamada["usuario"]      # texto BRUTO
    md = (pasta / "analise" / "resumo-evento.md").read_text(encoding="utf-8")
    assert "### Por pessoa" not in md and "fala:" not in md
    assert "- **SPEAKER_00** · " in md                   # falante cru, como sempre
    assert saida["falas_relevantes"] == CLI.falas_relevantes(coleta)


def test_executar_sem_fala_livro_e_igual_a_main_sem_a_flag(tmp_path, capsys):
    pasta = _projeto(tmp_path)
    via_main = _rodar(pasta, ["--seco"], None, capsys)
    via_funcao = CLI.executar(str(pasta), seco=True)
    via_none = CLI.executar(str(pasta), seco=True, fala_livro=None, livro=None)
    capsys.readouterr()
    assert via_main == via_funcao == via_none
    assert not (CHAVES_NOVAS & set(via_main))


# ------------------------------------------------------- fala lida do livro

def test_fala_livro_usa_texto_efetivo_e_pessoa_com_nome(tmp_path, capsys):
    pasta = _projeto(tmp_path)
    alvo = _trecho(pasta, "Então hum")
    _riscar_primeira(pasta, alvo)
    livro.renomear_pessoa(pasta, alvo["pessoaId"], "Madrinha Teste")

    saida = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO,
                           "--seco"], None, capsys)

    assert saida["estado"] == "seco"
    dossie = saida["dossie"]
    assert dossie.startswith(CLI.CAB_FALAS_LIVRO)          # transcrição primeiro
    assert dossie.index("FALAS —") < dossie.index("EVENTO —")
    assert "FALAS RELEVANTES" not in dossie
    linha = [l for l in dossie.splitlines() if "agradecer a todos" in l][0]
    assert re.match(r"^F\d+ \| Madrinha Teste \| LAPELA \| ", linha)
    assert "hum a gente quer agradecer a todos." in linha
    assert "Então" not in linha                              # palavra riscada
    # o LLM nunca vê trechoId nem id de pessoa
    for tid in _ids_do_livro(pasta):
        assert tid not in dossie
    assert "::" not in dossie
    assert saida["fala_fonte"] == "acervo"
    assert saida["so_escolhidas"] is False
    assert saida["fala_escopo"]["acervo"] == ACERVO
    assert {r["trechoId"] for r in saida["rotulos_fala"]} <= _ids_do_livro(pasta)
    efetivo = livro.trecho(pasta, alvo["id"])["textoEfetivo"]
    assert "%s@%s" % (alvo["id"], ids.hash_texto(efetivo)) in saida["fala_assinatura"]
    assert saida["fala_assinatura"] == sorted(saida["fala_assinatura"])


def test_so_cita_ids_que_existem_e_conta_os_inventados(tmp_path, capsys):
    """F<n> inexistente (F77, F99, F500) é descartado e contado; toda citação
    `fala:` do `.md` e do `.json` é um trechoId real do livro."""
    pasta = _projeto(tmp_path)
    llm = _LLM(_costura())

    saida = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO],
                   llm, capsys)

    assert saida["estado"] == "pronto"
    chamada = llm.chamadas[0]
    assert chamada["sistema"] == CLI.SYS_RESUMO_LIVRO
    assert chamada["usuario"].startswith(CLI.CAB_FALAS_LIVRO)
    assert "falas_temas" in chamada["usuario"]
    existentes = _ids_do_livro(pasta)
    md = (pasta / "analise" / "acervos" / "ACERVO_manifest" /
          "resumo-evento.md").read_text(encoding="utf-8")
    citados = RE_CIT_FALA.findall(md)
    assert citados and set(citados) <= existentes
    assert saida["citacoes_fala_descartadas"] == 3          # F77, F99, F500
    assert "3 citações de fala descartadas" in saida["rodape"]
    assert saida["citacoes_descartadas"] == 0                # T<n> todos válidos
    # tema só com fala inventada some; o outro fica com a fala real
    assert [t["tema"] for t in saida["falas_temas"]] == ["Como se conheceram"]
    assert len(saida["falas_temas"][0]["falas"]) == 1
    refs_item = saida["acontecimentos"][0]["itens"][0]
    assert [f["trechoId"] for f in refs_item["falas"]] and \
        {f["trechoId"] for f in refs_item["falas"]} <= existentes
    assert "[F" not in md and "[F" not in refs_item["texto"]
    assert refs_item["refs"][0]["ref"] == "T1"
    assert saida["momentos_fortes"][0]["falas"][0]["trechoId"] in existentes
    # o mesmo contrato visual de sempre: 6 seções ##, sem tabela, sem ####
    assert [l for l in md.splitlines() if l.startswith("## ")] == [
        "## Visão geral", "## O que aconteceu, em ordem",
        "## Falas relevantes", "## Pessoas e assuntos",
        "## Momentos fortes", "## Citações"]
    assert "|" not in md and "####" not in md
    secao = md.split("## Falas relevantes", 1)[1].split("## Pessoas e assuntos")[0]
    assert "### Por pessoa" in secao and "### Por tema" in secao
    linhas_fala = [l for l in secao.splitlines() if l.startswith("- «")]
    assert linhas_fala and all(RE_LINHA_FALA.match(l) for l in linhas_fala)
    for pessoa in saida["falas_por_pessoa"]:
        assert set(pessoa) >= {"pessoa", "pessoaId", "sprite", "util_s", "falas"}
        assert 1 <= len(pessoa["falas"]) <= CLI.POR_PESSOA_MAX
        for fala in pessoa["falas"]:
            assert set(fala) >= {"trechoId", "texto", "in", "out"}
            assert fala["trechoId"] in existentes
    # a variação (retake perdedor) fica fora; o ouro entra
    textos = [f["texto"] for f in saida["falas_relevantes"]]
    assert not any("paci- a paciência" in t for t in textos)
    assert any(t.startswith("E o que eu mais admiro") for t in textos)
    # miniatura do take: o sprite vem absoluto da projeção do livro
    com_sprite = [p for p in saida["falas_por_pessoa"] if p["sprite"]]
    assert com_sprite and all(Path(p["sprite"]).is_absolute() for p in com_sprite)


def test_escolhidos_primeiro_depois_favoritos(tmp_path, capsys):
    pasta = _projeto(tmp_path)
    escolhido = _trecho(pasta, "Sabe, eu nunca")
    favorito = _trecho(pasta, "Então hum")
    livro.decidir(pasta, escolhido["id"], {"escolhido": True, "ordem": 0})
    livro.decidir(pasta, favorito["id"], {"favorito": True})

    saida = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO,
                           "--seco"], None, capsys)

    refs = saida["rotulos_fala"]
    assert refs[0] == {"ref": "F1", "trechoId": escolhido["id"]}
    assert refs[1] == {"ref": "F2", "trechoId": favorito["id"]}
    primeira = saida["falas_por_pessoa"][0]
    assert primeira["falas"][0]["trechoId"] == escolhido["id"]


def test_so_as_escolhidas_na_ordem_do_editor(tmp_path, capsys):
    pasta = _projeto(tmp_path)
    a = _trecho(pasta, "Então hum")
    b = _trecho(pasta, "se conheceu na faculdade")
    livro.reordenar(pasta, [a["id"], b["id"]])

    saida = _rodar(pasta, ["--fala-livro", "escolhidos", "--seco"], None, capsys)

    assert saida["fala_fonte"] == "escolhidos" and saida["so_escolhidas"] is True
    assert [r["trechoId"] for r in saida["rotulos_fala"]] == [a["id"], b["id"]]
    assert CLI.CAB_FALAS_ESCOLHIDAS in saida["dossie"].split("\n", 1)[0]
    assert [m.split("@")[0] for m in saida["fala_assinatura"]] == [a["id"], b["id"]]
    assert saida["fala_escopo"]["n_falas"] == 2

    livro.reordenar(pasta, [b["id"], a["id"]])
    de_novo = _rodar(pasta, ["--fala-livro", "escolhidos", "--seco"], None, capsys)
    assert de_novo["fala_assinatura"] != saida["fala_assinatura"]


def test_assinatura_muda_quando_um_risco_muda_e_so_entao_regera(tmp_path, capsys):
    pasta = _projeto(tmp_path)
    args = ["--fala-livro", "acervo", "--acervo", ACERVO]
    primeira = _rodar(pasta, args, _LLM(_costura()), capsys)
    assert primeira["estado"] == "pronto"

    llm = _LLM(_costura())
    igual = _rodar(pasta, args, llm, capsys)
    assert igual.get("reaproveitado") is True and not llm.chamadas

    alvo = _trecho(pasta, "Então hum")
    _riscar_primeira(pasta, alvo)
    llm = _LLM(_costura())
    nova = _rodar(pasta, args, llm, capsys)
    assert not nova.get("reaproveitado") and len(llm.chamadas) == 1
    assert nova["assinatura"] == primeira["assinatura"]      # fichas iguais
    mudou = set(nova["fala_assinatura"]) ^ set(primeira["fala_assinatura"])
    assert {m.split("@")[0] for m in mudou} == {alvo["id"]}

    # outra fonte de fala (ou o legado) nunca reaproveita o resumo do livro
    llm = _LLM(_costura())
    assert not _rodar(pasta, ["--fala-livro", "nenhuma", "--acervo", ACERVO],
                      llm, capsys).get("reaproveitado")
    llm = _LLM(_costura())
    legado = _rodar(pasta, ["--acervo", ACERVO], llm, capsys)
    assert not legado.get("reaproveitado") and len(llm.chamadas) == 1


def test_nenhuma_deixa_a_fala_de_fora(tmp_path, capsys):
    pasta = _projeto(tmp_path)
    llm = _LLM(_costura())

    saida = _rodar(pasta, ["--fala-livro", "nenhuma", "--acervo", ACERVO],
                   llm, capsys)

    assert saida["fala_fonte"] == "nenhuma" and saida["fala_assinatura"] == []
    assert llm.chamadas[0]["sistema"] == CLI.SYS_RESUMO
    assert "FALAS" not in llm.chamadas[0]["usuario"]
    assert saida["falas_relevantes"] == [] and saida["falas_por_pessoa"] == []
    assert "A fala ficou de fora deste resumo" in saida["md"]
    # sem bloco FALAS todo F<n> é inventado: F1, F77, [F2], F3, F1, F99, F500
    assert saida["citacoes_fala_descartadas"] == 7


def test_livro_ilegivel_nao_derruba_o_resumo(tmp_path, capsys, monkeypatch):
    pasta = _projeto(tmp_path)

    def _quebra(*a, **kw):
        raise ValueError("livro torto")
    monkeypatch.setattr(livro, "manifesto_efetivo", _quebra)

    saida = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO],
                   _LLM(_costura()), capsys)

    assert saida["estado"] == "pronto"
    assert saida["fala_escopo"]["erro"] == "livro torto"
    assert saida["falas_por_pessoa"] == []
    assert "Não deu para ler o livro de falas" in saida["md"]


def test_livro_em_outra_pasta(tmp_path, capsys):
    """`--livro P`: o livro pode morar fora da pasta de trabalho."""
    pasta = _projeto(tmp_path, com_livro=False)
    outra = tmp_path / "outro"
    lote = outra / "lotes" / "L2"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(outra, "lote", str(lote / "DECUPADO_FALA_manifest.json"),
                   acervo=ACERVO, lote="L2")

    sem = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO, "--seco"],
                 None, capsys)
    com = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO,
                         "--livro", str(outra), "--seco"], None, capsys)

    assert sem["fala_escopo"]["n_falas"] == 0 and sem["rotulos_fala"] == []
    assert com["fala_escopo"]["n_falas"] > 0
    assert {r["trechoId"] for r in com["rotulos_fala"]} <= _ids_do_livro(outra)


def test_evento_grande_a_costura_leva_as_falas_e_os_blocos_nao(tmp_path, capsys):
    pasta = _projeto(tmp_path, n_takes=CLI.FICHAS_POR_BLOCO + 5)
    mapa = json.dumps({"acontecimentos": [{"quando": "1", "o_que": "x",
                                           "refs": ["T1"]}]})
    llm = _LLM(mapa, mapa, _costura())

    saida = _rodar(pasta, ["--fala-livro", "acervo", "--acervo", ACERVO],
                   llm, capsys)

    assert saida["estado"] == "pronto" and len(llm.chamadas) == 3
    for chamada in llm.chamadas[:2]:
        assert chamada["sistema"] == CLI.SYS_RESUMO
        assert "FALAS —" not in chamada["usuario"]
    costura = llm.chamadas[2]
    assert costura["sistema"] == CLI.SYS_RESUMO_LIVRO
    assert costura["usuario"].startswith(CLI.CAB_FALAS_LIVRO)
    assert saida["falas_temas"]


def test_por_pessoa_no_maximo_cinco_e_conta_todas():
    falas = [{"trechoId": "a.%d.0" % i, "texto": "fala %d" % i, "in": float(i),
              "out": i + 2.0, "src": "C1", "pessoa": "Pessoa 1",
              "pessoaId": "f::S0", "sprite": "", "dur_s": 2.0} for i in range(7)]
    falas.append(dict(falas[0], trechoId="b.1.0", pessoa="Pessoa 2",
                      pessoaId="f::S1", sprite="C:/s.jpg"))

    grupos = CLI.falas_por_pessoa(falas)

    assert [g["pessoa"] for g in grupos] == ["Pessoa 1", "Pessoa 2"]
    assert len(grupos[0]["falas"]) == 5 and grupos[0]["n_falas"] == 7
    assert grupos[0]["util_s"] == 14.0
    assert grupos[1]["sprite"] == "C:/s.jpg"


def test_hash_da_assinatura_e_o_hash_texto_de_fala_js():
    """`fala_assinatura` usa `ids.hash_texto` — o espelho de `fala.js::hashTexto`
    (conferido contra casos_id_trecho_fala.json em test_falas_ids)."""
    fala = {"trechoId": "x.y.0", "texto": "Olá, mundo!"}
    marca = CLI.assinatura_fala([fala], "escolhidos")[0]
    assert marca == "x.y.0@" + ids.fnv1a32(ids.normalizar_texto("Olá, mundo!"))
    assert marca == "x.y.0@" + ids.hash_texto("ola mundo")
