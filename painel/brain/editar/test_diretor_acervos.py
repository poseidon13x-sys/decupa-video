# -*- coding: utf-8 -*-
"""Acervos nomeados no motor de montagem (diretor.py).

Roda com:  py -3.12 -m pytest brain/editar/test_diretor_acervos.py -q
"""
import json
import os

from brain.editar import diretor as D


def test_normalizar_ignora_valor_que_nao_e_texto():
    """Defesa em profundidade: campo estruturado em decupagens não pode virar caminho."""
    dec = {"movimento": "M_manifest.json", "algo_estruturado": {"a": 1}}

    D._normalizar_decupagens(dec, "C:/proj")

    assert dec["movimento"] == os.path.normpath("C:/proj/M_manifest.json")
    assert dec["algo_estruturado"] == {"a": 1}   # intacto, não virou string de caminho


def test_normalizar_resolve_relativo_e_preserva_absoluto():
    dec = {"movimento": "M_manifest.json", "fala": "D:/outro/F_manifest.json"}

    D._normalizar_decupagens(dec, "C:/proj")

    assert dec["movimento"] == os.path.normpath("C:/proj/M_manifest.json")
    # absoluto passa VERBATIM: o laço de sempre pula quem já é absoluto, e
    # normalizar aqui seria mudança de comportamento no caminho sem --acervo.
    assert dec["fala"] == "D:/outro/F_manifest.json"


def test_normalizar_e_tolerante_a_lixo():
    dec = {"movimento": None, "fala": "", "n": 7}
    D._normalizar_decupagens(dec, "C:/proj")   # não pode levantar
    assert dec["movimento"] is None and dec["n"] == 7


def _escrever_man(path, orig_dir, srcs, ext=".mov"):
    json.dump({
        "sequencia": {"fps": 30},
        "originais_dir": orig_dir,
        "originais": {s: orig_dir + "/" + s + ext for s in srcs},
        "resolucoes": {orig_dir + "/" + s + ext: [1920, 1080] for s in srcs},
        "takes": [{"src": s, "in": 0.0, "out": 2.0, "pilha": "ouro", "score": 1.0} for s in srcs],
        "lixo": [],
    }, open(path, "w", encoding="utf-8"))


def test_fundir_pools_concatena_e_mescla_resolucoes(tmp_path):
    a = tmp_path / "ACERVO_a_manifest.json"
    b = tmp_path / "ACERVO_b_manifest.json"
    _escrever_man(str(a), "F:/eventoA", ["P1054193"])
    _escrever_man(str(b), "G:/eventoB", ["P1054193"])   # MESMO nome, evento diferente

    pool, res, seqs = D._pool_de_acervos([str(a), str(b)])

    assert len(pool) == 2
    # identidade = orig RESOLVIDO: dois eventos com o mesmo src NÃO se fundem
    assert sorted(t["orig"] for t in pool) == [
        "F:/eventoA/P1054193.mov", "G:/eventoB/P1054193.mov",
    ]
    assert len(res) == 2
    assert len(seqs) == 1          # a sequência de destino é UMA só


def test_um_acervo_so_produz_o_mesmo_pool_de_hoje(tmp_path):
    a = tmp_path / "ACERVO_a_manifest.json"
    _escrever_man(str(a), "F:/eventoA", ["X", "Y"])

    pool, res, _ = D._pool_de_acervos([str(a)])
    man = json.load(open(a, encoding="utf-8"))
    esperado, esperado_res = D.pool_movimento(man, pilhas=("ouro", "variacao", "duvida"))

    assert pool == esperado
    assert res == esperado_res


def test_projeto_antigo_migra_e_continua_montando(tmp_path):
    from brain import acervos

    man = tmp_path / "DECUPADO_OURO_manifest.json"
    _escrever_man(str(man), "F:/eventoA", ["X"])
    vp = tmp_path / "vibe_projeto.json"
    json.dump({"versao": 1, "identidade": {"donoNome": "Formatura"},
               "decupagens": {"movimento": "DECUPADO_OURO_manifest.json"}},
              open(vp, "w", encoding="utf-8"))

    acervos.migrar(str(tmp_path), nome_projeto="Formatura")

    mem = json.load(open(vp, encoding="utf-8"))
    assert mem["acervos"] == {"Formatura": "DECUPADO_OURO_manifest.json"}
    assert mem["decupagens"]["movimento"] == "DECUPADO_OURO_manifest.json"
    # e montar sem escolher acervo continua caindo no ponteiro de sempre
    pool, _, _ = D._pool_de_acervos([str(man)])
    assert len(pool) == 1


def test_main_chama_a_migracao_antes_de_normalizar():
    """O teste acima prova que `migrar` FUNCIONA, mas ele chama a função direto —
    passaria mesmo com o diretor nunca a chamando. Esta guarda cobre a fiação: a
    migração roda no main(), e ANTES do _normalizar_decupagens (que transforma os
    relativos em absolutos; migrar depois gravaria caminho absoluto no mapa e a
    pasta auto-contida deixaria de sobreviver à cópia pra outra máquina)."""
    src = open(os.path.join(os.path.dirname(os.path.abspath(D.__file__)),
                            "diretor.py"), encoding="utf-8").read()
    corpo = src[src.index("\ndef main()"):]
    assert "ACV.migrar(" in corpo
    assert corpo.index("ACV.migrar(") < corpo.index("_normalizar_decupagens(")
    # relê o vibe: sem isso o main seguiria com o dict de antes da migração
    assert "vibe = carregar_vibe(args.vibe)" in corpo[corpo.index("ACV.migrar("):]


def test_acervo_com_arquivo_sumido_e_ignorado(tmp_path):
    a = tmp_path / "ACERVO_a_manifest.json"
    _escrever_man(str(a), "F:/eventoA", ["X"])

    pool, _, _ = D._pool_de_acervos([str(a), str(tmp_path / "nao_existe.json")])

    assert len(pool) == 1


# --------------------------------------------------------------------------
# 5b: identidade do take = `orig` resolvido (o `src` cru colide entre eventos)
# --------------------------------------------------------------------------

def _t(src, orig, score=1.0, tema=None, suj=None, ts=None, tier=0):
    return {"src": src, "orig": orig, "score": score, "tema": tema, "sujeito": suj,
            "timestamp_gravacao": ts, "tier": tier, "in": 0.0, "out": 2.0,
            "grupo": None}


def test_dois_acervos_com_mesmo_src_sobrevivem_ao_elenco():
    """Sony/Panasonic reiniciam o contador por cartao: P1054193 em dois eventos e
    o caso NORMAL. Deduplicar pelo `src` cru jogava fora o material do 2o acervo."""
    pool = [_t("P1054193", "F:/eventoA/P1054193.mov", 1.0, "pessoas", "noiva"),
            _t("P1054193", "G:/eventoB/P1054193.mov", 0.5, "pessoas", "noiva")]

    elenco = D.montar_elenco(pool, 60.0, {"cortes_por_min": 41})

    assert sorted(x["orig"] for x in elenco) == [
        "F:/eventoA/P1054193.mov", "G:/eventoB/P1054193.mov",
    ]


def test_numero_vizinho_de_eventos_diferentes_nao_vira_a_mesma_cena():
    """O numero do arquivo so significa 'vizinho no tempo' DENTRO do mesmo cartao."""
    pool = [_t("P1054190", "F:/eventoA/P1054190.mov", 0.9, "pessoas", "noiva"),
            _t("P1054191", "G:/eventoB/P1054191.mov", 0.8, "pessoas", "noiva")]

    cenas = D.agrupar_cenas(pool)

    assert len(cenas) == 2      # numeros colados, eventos diferentes -> 2 cenas


def test_cauda_nao_some_por_colisao_de_numero_entre_eventos():
    """A cauda (variacao/duvida) era vetada por `usados_num`, que colidia igual."""
    pool = [_t("P1054193", "F:/eventoA/P1054193.mov", 1.0, "pessoas", "noiva"),
            _t("P1054193", "G:/eventoB/P1054193.mov", 0.9, "comida_bebida", "bolo",
               tier=1)]

    elenco = D.montar_elenco(pool, 60.0, {"cortes_por_min": 41})

    assert len(elenco) == 2


def test_cronologia_usa_hora_de_gravacao_quando_todos_tem():
    """Com hora real, a ordem entre eventos e a hora — nao o numero do arquivo."""
    pool = [_t("P9999999", "G:/eventoB/P9999999.mov", 0.5, ts="2026-01-02T10:00:00"),
            _t("P0000001", "F:/eventoA/P0000001.mov", 0.5, ts="2026-03-05T18:00:00")]

    ordem = [x["orig"] for x in D._ordena_camada(pool, "cronologia")]

    # numero mandaria o P0000001 na frente; a HORA diz o contrario
    assert ordem == ["G:/eventoB/P9999999.mov", "F:/eventoA/P0000001.mov"]


def test_cronologia_sem_hora_agrupa_por_evento_em_vez_de_intercalar():
    """Sem hora nao ha sinal entre eventos: bloco por evento (ordem em que o
    editor pediu os acervos), numero so DENTRO do bloco."""
    pool = [_t("P1054190", "F:/eventoA/P1054190.mov", 0.5),
            _t("P1054180", "G:/eventoB/P1054180.mov", 0.5),
            _t("P1054195", "F:/eventoA/P1054195.mov", 0.5)]

    ordem = [x["orig"] for x in D._ordena_camada(pool, "cronologia")]

    assert ordem == ["F:/eventoA/P1054190.mov", "F:/eventoA/P1054195.mov",
                     "G:/eventoB/P1054180.mov"]


# --- nao-regressao: UM acervo numa pasta so = comportamento de hoje, verbatim ---

def _pool_um_acervo():
    return [_t("P1054190", "F:/A/P1054190.mov", 0.9, "pessoas", "noiva"),
            _t("P1054191", "F:/A/P1054191.mov", 0.7, "pessoas", "noiva"),
            _t("P1054195", "F:/A/P1054195.mov", 0.8, "comida_bebida", "bolo"),
            _t("P1054199", "F:/A/P1054199.mov", 0.6, "pessoas", "convidados", tier=1)]


def test_um_acervo_elenco_identico_ao_de_hoje():
    """Golden capturado do codigo ANTES da mudanca de identidade."""
    el = D.montar_elenco(_pool_um_acervo(), 60.0, {"cortes_por_min": 41})
    assert [x["orig"] for x in el] == [
        "F:/A/P1054190.mov", "F:/A/P1054195.mov", "F:/A/P1054199.mov"]


def test_um_acervo_cronologia_identica_a_de_hoje():
    ordem = D._ordena_camada(_pool_um_acervo(), "cronologia")
    assert [x["orig"] for x in ordem] == [
        "F:/A/P1054190.mov", "F:/A/P1054191.mov",
        "F:/A/P1054195.mov", "F:/A/P1054199.mov"]


def test_um_acervo_cenas_identicas_as_de_hoje():
    cenas = D.agrupar_cenas(_pool_um_acervo())
    assert [[x["orig"] for x in c] for c in cenas] == [
        ["F:/A/P1054190.mov", "F:/A/P1054191.mov"],
        ["F:/A/P1054195.mov"], ["F:/A/P1054199.mov"]]


def _man_fps(path, orig_dir, fps):
    json.dump({
        "sequencia": {"fps": fps, "w": 1920, "h": 1080},
        "originais_dir": orig_dir,
        "originais": {"X": orig_dir + "/X.mov"},
        "resolucoes": {orig_dir + "/X.mov": [1920, 1080]},
        "takes": [{"src": "X", "in": 0.0, "out": 2.0, "pilha": "ouro", "score": 1.0}],
        "lixo": [],
    }, open(path, "w", encoding="utf-8"))


def test_avisa_quando_os_acervos_tem_fps_diferente(tmp_path, capsys):
    a = tmp_path / "ACERVO_a_manifest.json"
    b = tmp_path / "ACERVO_b_manifest.json"
    _man_fps(str(a), "F:/feira", 23.976023976024)
    _man_fps(str(b), "G:/fort", 59.94)

    D._pool_de_acervos([str(a), str(b)])

    saida = capsys.readouterr().out
    assert "AVISO" in saida
    assert "23,976" in saida or "23.976" in saida
    assert "59,94" in saida or "59.94" in saida


def test_mesmo_fps_nao_gera_aviso(tmp_path, capsys):
    a = tmp_path / "ACERVO_a_manifest.json"
    b = tmp_path / "ACERVO_b_manifest.json"
    _man_fps(str(a), "F:/um", 29.97)
    _man_fps(str(b), "G:/dois", 29.97002997003)   # a mesma taxa, escrita com mais casas

    D._pool_de_acervos([str(a), str(b)])

    assert "AVISO" not in capsys.readouterr().out


def test_um_acervo_so_nunca_avisa(tmp_path, capsys):
    a = tmp_path / "ACERVO_a_manifest.json"
    _man_fps(str(a), "F:/um", 23.976023976024)
    D._pool_de_acervos([str(a)])
    assert "AVISO" not in capsys.readouterr().out
