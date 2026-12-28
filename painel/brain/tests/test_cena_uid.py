"""Onda 2.2 — cena_uid deterministico: funde takes da MESMA cena entre arquivos
vizinhos (chave primaria = `cena` da visao v2; fallback = local+tema+sujeito)."""
from brain.visao.cena_uid import atribuir_cena_uid


def _t(src, tin=0.0, **tags):
    d = {"src": src, "in": tin}
    d.update(tags)
    return d


def test_mesma_cena_em_arquivos_vizinhos_funde():
    takes = [_t("P1053930", cena="painel-assinaturas"),
             _t("P1053931", cena="painel-assinaturas"),
             _t("P1053932", cena="painel-assinaturas")]
    atribuir_cena_uid(takes)
    uids = {t["cena_uid"] for t in takes}
    assert len(uids) == 1 and None not in uids


def test_cena_resolve_sujeito_ruidoso():
    # o caso que motivou a onda: "grupo brindando" vs "grupo bebendo" = grupos
    # DISTINTOS pelo Jaccard de sujeito, mas a MESMA cena da visao v2 funde.
    takes = [_t("P1053962", cena="bar-principal", sujeito="grupo brindando"),
             _t("P1053963", cena="bar-principal", sujeito="grupo bebendo")]
    atribuir_cena_uid(takes)
    assert takes[0]["cena_uid"] == takes[1]["cena_uid"]


def test_cena_igual_mas_arquivos_distantes_nao_funde():
    takes = [_t("P1053900", cena="bar-principal"),
             _t("P1053950", cena="bar-principal")]     # delta 50 >> janela
    atribuir_cena_uid(takes, janela=4)
    assert takes[0]["cena_uid"] != takes[1]["cena_uid"]


def test_cenas_diferentes_no_mesmo_arquivo_nao_funde():
    takes = [_t("P1053940", 0.0, cena="bar-principal"),
             _t("P1053940", 20.0, cena="mesa-doces")]
    atribuir_cena_uid(takes)
    assert takes[0]["cena_uid"] != takes[1]["cena_uid"]


def test_cadeia_transitiva_dentro_da_janela():
    # 1º e 3º estao a 6 de distancia (> janela 4), mas o do meio encadeia
    takes = [_t("P1053910", cena="palco-banda"),
             _t("P1053913", cena="palco-banda"),
             _t("P1053916", cena="palco-banda")]
    atribuir_cena_uid(takes, janela=4)
    assert len({t["cena_uid"] for t in takes}) == 1


def test_fallback_sem_cena_usa_local_tema_sujeito():
    # manifests antigos (sem visao v2): funde por local+tema+sujeito parecido
    takes = [_t("P1053920", local="estande", tema="comida_bebida",
                sujeito="barman servindo bebida"),
             _t("P1053921", local="estande", tema="comida_bebida",
                sujeito="barman apresentando bebida")]
    atribuir_cena_uid(takes)
    assert takes[0]["cena_uid"] == takes[1]["cena_uid"]


def test_fallback_local_diferente_nao_funde():
    takes = [_t("P1053920", local="estande", tema="comida_bebida", sujeito="barman servindo"),
             _t("P1053921", local="salao", tema="comida_bebida", sujeito="barman servindo")]
    atribuir_cena_uid(takes)
    assert takes[0]["cena_uid"] != takes[1]["cena_uid"]


def test_solitarios_ganham_uid_proprio():
    takes = [_t("P1053901"), _t("P1053999")]           # sem tag nenhuma
    atribuir_cena_uid(takes)
    assert takes[0]["cena_uid"] and takes[1]["cena_uid"]
    assert takes[0]["cena_uid"] != takes[1]["cena_uid"]


def test_deterministico_independente_da_ordem():
    a = [_t("P1053931", cena="painel"), _t("P1053930", cena="painel"),
         _t("P1053940", cena="bar")]
    b = list(reversed([dict(t) for t in a]))
    atribuir_cena_uid(a)
    atribuir_cena_uid(b)
    ua = {(t["src"], t["in"]): t["cena_uid"] for t in a}
    ub = {(t["src"], t["in"]): t["cena_uid"] for t in b}
    assert ua == ub
