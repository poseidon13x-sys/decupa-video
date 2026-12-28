# -*- coding: utf-8 -*-
"""Fio do modo em blocos no motor classico do Diretor."""
import hashlib
import json
import random

from brain.editar import diretor as D
from brain.editar import montador as M


def _take(evento, indice):
    return {
        "_evento": evento,
        "src": f"{evento}{indice}",
        "orig": f"F:/{evento}/{evento}{indice}.mov",
        "in": 0.0,
        "out": 3.0,
        "score": float(indice),
        "grupo": None,
        "tema": evento,
        "sujeito": str(indice),
        "tier": 0,
        "nome": f"{evento}{indice}",
    }


def _camada(identificador="c1", primeira_batida=0.0):
    return {
        "id": identificador, "bpm": 120.0, "passo": 1,
        "primeiraBatida": primeira_batida, "duracaoModo": "musica",
        "musica": {
            "bpm": 120.0, "fase_s": 0.0, "dur_s": 8.0,
            "drop_s": 4.0,
            "drops": [{"t": 4.0, "intensidade": 1.0}],
            "secoes": {"pre_drop": [0.0, 4.0], "drop": [4.0, 7.0],
                        "fade": [7.0, 8.0]},
            "fills": [],
        },
    }


def _perfil():
    return {
        "cortes_por_min": 60, "reuso": "nunca", "alongar_max": 1.6,
        "janela_antirep": 3, "corte": "inicio",
        "beats_por_secao": {"pre_drop": [1], "drop": [1], "fade": [1]},
    }


def test_regime_legado_continua_aceitando_os_dois_gates_de_repeticao():
    slots = [
        {"t": 0.0, "dur_s": 1.0, "secao": "drop"},
        {"t": 1.0, "dur_s": 1.0, "secao": "drop"},
    ]
    pool = [{**_take("A", 0), "out": 4.0}]

    for perfil in ({"reuso": "apos_esgotar"},
                   {"reuso": "nunca", "permitir_repeticao": True}):
        clips, fim = M.atribuir_takes(
            slots, pool, perfil, random.Random(1), 30.0,
        )
        assert len(clips) == 2
        assert fim == 60


def test_sem_flags_preserva_golden_do_commit_anterior_a_feature():
    """Golden capturado em ebe4878, antes de blocos/ancoras entrarem no motor."""
    pool = [{
        "src": f"T{i}", "orig": f"F:/T{i}.mov", "in": 0.0, "out": 3.0,
        "score": float(i), "grupo": None, "tema": "evento",
        "sujeito": str(i), "tier": 0, "nome": f"T{i}",
    } for i in range(12)]

    saida = D.montar_batida(
        [_camada()], pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
    )
    bruto = json.dumps(
        saida, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")

    assert hashlib.sha256(bruto).hexdigest() == (
        "a2f8cf12c56b64d165911f66b911f678407079ad5ff1a2df3b59952f1ee93845"
    )


def test_motor_classico_mantem_eventos_em_blocos_duros_na_ordem():
    pool = [_take(evento, i) for evento in ("A", "B") for i in range(10)]

    vtracks, _, meta = D.montar_batida(
        [_camada()], pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        blocos_evento=["B", "A"],
    )

    antes = [c for c in vtracks[0] if c["start_f"] < 120]
    depois = [c for c in vtracks[0] if c["start_f"] >= 120]
    assert antes and depois
    assert all("/B/" in c["orig"] for c in antes)
    assert all("/A/" in c["orig"] for c in depois)
    assert [b["evento"] for b in meta["blocos_evento"]] == ["B", "A"]
    assert meta["repetiu"] == 0


def test_motor_classico_propaga_aviso_quando_bloco_pobre_encolhe():
    pobre = {**_take("Pobre", 0), "out": 2.0}
    rico = {**_take("Rico", 0), "out": 6.0}

    _, _, meta = D.montar_batida(
        [_camada()], [pobre, rico], _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        blocos_evento=["Pobre", "Rico"],
    )

    assert any("Pobre" in aviso and "encolheu" in aviso
               for aviso in meta["avisos_blocos"])


def test_motor_classico_take_ancorado_entra_exato_no_drop():
    pool = [_take(evento, i) for evento in ("A", "B") for i in range(10)]
    fixado = next(t for t in pool if t["orig"].endswith("/A/A0.mov"))

    vtracks, _, _ = D.montar_batida(
        [_camada()], pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        blocos_evento=["B", "A"],
        ancoras_editor=[{
            "drop": 0, "acervo": "A", "orig": fixado["orig"], "in": 0.0,
        }],
    )

    no_drop = [c for c in vtracks[0] if c["start_f"] == 120]
    assert len(no_drop) == 1
    assert no_drop[0]["orig"] == fixado["orig"]


def test_motor_classico_misturado_honra_take_ancorado_no_drop():
    pool = [_take("A", i) for i in range(12)]
    fixado = pool[-1]

    vtracks, _, _ = D.montar_batida(
        [_camada()], pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        ancoras_editor=[{
            "drop": 0, "acervo": "A", "orig": fixado["orig"], "in": 0.0,
        }],
    )

    no_drop = [clip for clip in vtracks[0] if clip["start_f"] == 4 * 30]
    assert len(no_drop) == 1
    assert no_drop[0]["orig"] == fixado["orig"]


def test_motor_classico_misturado_honra_ancora_na_segunda_grade():
    pool = [_take("A", i) for i in range(30)]
    fixado = pool[-1]
    camadas = [_camada("c1", 10.0), _camada("c2", 30.0)]

    vtracks, _, meta = D.montar_batida(
        camadas, pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        ancoras_editor=[{
            "drop": 1, "acervo": "A", "orig": fixado["orig"], "in": 0.0,
        }],
    )
    timeline = D.clips_para_timeline(vtracks, camadas, meta, 30.0)

    usos = [clip for clip in timeline if clip["orig"] == fixado["orig"]]
    assert len(usos) == 1
    assert usos[0]["start"] == 34.0


def test_ancora_global_escassa_nao_e_gasta_na_primeira_grade_com_reuso():
    camadas = [_camada("c1", 10.0), _camada("c2", 30.0)]
    pool = [_take("A", 0), _take("A", 1)]
    fixado = pool[1]

    for perfil in (_perfil(),
                   {**_perfil(), "reuso": "apos_esgotar"},
                   {**_perfil(), "reuso": "nunca", "permitir_repeticao": True}):
        vtracks, _, meta = D.montar_batida(
            camadas, pool, perfil, "padrao", 7,
            {"fps": 30, "w": 1920, "h": 1080},
            ancoras_editor=[{
                "drop": 1, "acervo": "A", "orig": fixado["orig"], "in": 0.0,
            }],
        )
        timeline = D.clips_para_timeline(vtracks, camadas, meta, 30.0)
        usos = [clip for clip in timeline if clip["orig"] == fixado["orig"]]
        assert usos
        assert min(clip["start"] for clip in usos) == 34.0


def test_blocos_multi_grade_preservam_ancora_de_cada_camada_na_timeline():
    pool = [_take(evento, i) for evento in ("A", "B") for i in range(20)]
    camadas = [_camada("c1", 10.0), _camada("c2", 30.0)]

    vtracks, _, meta = D.montar_batida(
        camadas, pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        blocos_evento=["B", "A"],
    )
    segunda_grade = {
        clip["orig"] for clip in vtracks[0] if clip["start_f"] >= 8 * 30
    }

    timeline = D.clips_para_timeline(vtracks, camadas, meta, 30.0)

    assert [bloco["camada"] for bloco in meta["blocos"]] == ["c1", "c2"]
    assert segunda_grade
    assert min(
        clip["start"] for clip in timeline if clip["orig"] in segunda_grade
    ) >= 30.0


def test_clips_para_timeline_usa_inicio_visivel_da_musica_recortada():
    """O offset da musica converte relogio do ARQUIVO para timeline.

    Se o editor usa [66s, 92s] do arquivo e coloca esse recorte em 0s, o
    rascunho local 0..26s tambem precisa nascer em 0s. Somar apenas o offset
    (-66s) produzia todos os cortes negativos e o preflight recusava o lote.
    """
    camada = _camada("c1", 0.0)
    camada["clipeMusicaStartSeq"] = 0.0
    camada["musica"].update({
        "sourceIn": 66.43446341463415,
        "sourceOut": 92.28812195121951,
        "dur_s": 25.85365853658536,
        "offset_timeline": -66.43446341463415,
        "fim_timeline": 25.85365853658536,
    })
    vtracks = [[{
        "orig": "F:/evento/P1053836.MOV", "in_f": 100, "out_f": 102,
        "start_f": 0, "end_f": 2,
    }]]
    meta = {"blocos": [{"camada": "c1", "inicio_s": 0.0}]}

    timeline = D.clips_para_timeline(vtracks, [camada], meta, 24.0)

    assert timeline[0]["_start_f"] == 0
    assert timeline[0]["start"] == 0.0


def test_ancora_classica_escassa_reserva_take_ate_o_drop():
    camada = _camada()
    camada["musica"].update({
        "dur_s": 12.0,
        "drop_s": 8.0,
        "drops": [{"t": 8.0, "intensidade": 1.0}],
        "secoes": {"pre_drop": [0.0, 8.0], "drop": [8.0, 11.0],
                    "fade": [11.0, 12.0]},
    })
    pool = [{**_take("B", 0), "out": 6.0},
            {**_take("A", 0), "out": 6.0}]
    fixado = pool[1]

    vtracks, _, meta = D.montar_batida(
        [camada], pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        blocos_evento=["B", "A"],
        ancoras_editor=[{
            "drop": 0, "acervo": "A", "orig": fixado["orig"], "in": 0.0,
        }],
    )

    usos = [clip for clip in vtracks[0] if clip["orig"] == fixado["orig"]]
    assert len(usos) == 1
    assert usos[0]["start_f"] == 8 * 30
    assert not meta.get("avisos_ancoras")


def test_ancora_de_outro_acervo_no_bloco_do_drop_e_recusada_com_aviso():
    camada = _camada()
    camada["musica"].update({
        "drops": [{"t": 2.0}, {"t": 6.0}], "drop_s": 2.0,
    })
    pool = ([_take("B", i) for i in range(30)] +
            [_take("A", i) for i in range(10)])
    fixado = next(take for take in pool if take["orig"].endswith("/A/A0.mov"))

    vtracks, _, meta = D.montar_batida(
        [camada], pool, _perfil(), "padrao", 7,
        {"fps": 30, "w": 1920, "h": 1080},
        blocos_evento=["B", "A"],
        ancoras_editor=[{
            "drop": 0, "acervo": "A", "orig": fixado["orig"], "in": 0.0,
        }],
    )

    no_drop = [clip for clip in vtracks[0] if clip["start_f"] == 2 * 30]
    assert no_drop and all(clip["orig"] != fixado["orig"] for clip in no_drop)
    assert any("cai no bloco 'B'" in aviso
               for aviso in meta.get("avisos_ancoras") or [])


def test_pool_nomeado_carimba_evento_sem_alterar_caminho_legado(tmp_path):
    import json

    caminhos = []
    for nome in ("A", "B"):
        path = tmp_path / f"{nome}.json"
        json.dump({
            "sequencia": {"fps": 30},
            "originais": {nome: f"F:/{nome}/{nome}.mov"},
            "takes": [{"src": nome, "in": 0, "out": 2,
                       "pilha": "ouro", "score": 1}],
        }, path.open("w", encoding="utf-8"))
        caminhos.append(str(path))

    nomeado, _, _ = D._pool_de_acervos(caminhos, nomes=["A", "B"])
    legado, _, _ = D._pool_de_acervos([caminhos[0]])

    assert [t["_evento"] for t in nomeado] == ["A", "B"]
    assert "_evento" not in legado[0]


def test_cli_declara_flags_e_contexto_fia_motores():
    from pathlib import Path

    src = Path(D.__file__).read_text(encoding="utf-8")
    assert 'ap.add_argument("--blocos"' in src
    assert 'ap.add_argument("--ancora"' in src
    assert '"blocos_evento": ordem_blocos' in src
    assert '"ancoras_editor": ancoras_editor' in src
    assert 'blocos_evento=ctx.get("blocos_evento")' in src
    assert 'ancoras_editor=ctx.get("ancoras_editor")' in src


def test_carregar_ancoras_recusa_objeto_e_aceita_lista(tmp_path):
    import json
    import pytest

    valido = tmp_path / "ancoras.json"
    invalido = tmp_path / "objeto.json"
    json.dump([{"drop": 0, "orig": "F:/A.mov", "in": 1.0}],
              valido.open("w", encoding="utf-8"))
    json.dump({"drop": 0}, invalido.open("w", encoding="utf-8"))

    assert D._carregar_ancoras_editor(str(valido))[0]["drop"] == 0
    with pytest.raises(SystemExit, match="lista"):
        D._carregar_ancoras_editor(str(invalido))


def test_ordem_de_blocos_em_json_preserva_pipe_no_nome_do_acervo():
    assert D._carregar_ordem_blocos('["Cerimônia | Festa", "Recepção"]') == [
        "Cerimônia | Festa", "Recepção"]
    assert D._carregar_ordem_blocos("A|B") == ["A", "B"]


def test_resolver_acervos_preserva_nome_do_sobrevivente_quando_primeiro_sumiu(
        tmp_path):
    existente = tmp_path / "B.json"
    existente.write_text("{}", encoding="utf-8")
    caminhos, nomes = D._resolver_acervos_nomeados(
        ["A", "B"], {"A": "sumiu.json", "B": "B.json"}, str(tmp_path))

    assert caminhos == [str(existente)]
    assert nomes == ["B"]


def test_bloco_sem_take_aproveitavel_e_retirado_com_nome():
    ordem, ausentes = D._filtrar_blocos_com_material(
        ["A", "B"], [_take("B", 0)])
    assert ordem == ["B"]
    assert ausentes == ["A"]


def test_cobertura_de_lacuna_em_bloco_nunca_pega_take_de_outro_evento():
    clips = [
        {"orig": "F:/B/usado.mov", "in": 0.0, "out": 2.0,
         "start": 0.0, "end": 2.0, "dur_timeline_s": 2.0,
         "track": 0, "_evento": "B"},
        {"orig": "F:/A/usado.mov", "in": 0.0, "out": 4.0,
         "start": 4.0, "end": 8.0, "dur_timeline_s": 4.0,
         "track": 0, "_evento": "A"},
    ]
    pool = [
        {**_take("A", 9), "out": 2.0},
        {**_take("B", 9), "out": 2.0},
    ]
    blocos = [
        {"evento": "B", "inicio": 0.0, "fim": 4.0},
        {"evento": "A", "inicio": 4.0, "fim": 8.0},
    ]

    saida = D.completar_cobertura_segura(
        clips, [_camada()], pool, _perfil(), 30.0,
        blocos_evento=blocos,
    )

    no_buraco = [c for c in saida["clips"] if abs(c["start"] - 2.0) < 1e-6]
    assert len(no_buraco) == 1
    assert no_buraco[0]["_evento"] == "B"
    assert "/B/" in no_buraco[0]["orig"]


def test_curadoria_em_blocos_nao_elimina_evento_de_score_baixo():
    pool = []
    for indice in range(20):
        take = _take("A", indice)
        take["score"] = 100.0 - indice
        pool.append(take)
    for indice in range(2):
        take = _take("B", indice)
        take["score"] = -100.0
        pool.append(take)

    elenco = D.montar_elenco_blocos(
        pool, ["B", "A"], 8.0, _perfil(), alvo_cpm=60.0,
    )

    assert {take["_evento"] for take in elenco} == {"A", "B"}
    assert elenco[0]["_evento"] == "B"
