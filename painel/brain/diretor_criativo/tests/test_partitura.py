# -*- coding: utf-8 -*-
"""Testes do gerador de partitura: REGRAS DURAS + variedade + reprodutibilidade.

Aceite F2 do PRD: 20 partituras da MESMA música são visivelmente diferentes E todas
obedecem às regras duras.
"""
from __future__ import annotations

from brain.diretor_criativo import esquema, partitura
from brain.diretor_criativo.gramatica import Take


def _durs_beats(plano, periodo):
    return [e["dur_timeline_s"] / periodo for e in plano["eventos"]]


def _sem_3_similares(durs, tol):
    for i in range(2, len(durs)):
        a, b, c = durs[i - 2], durs[i - 1], durs[i]
        ab = (a + b) / 2.0
        bc = (b + c) / 2.0
        sim_ab = ab > 0 and abs(a - b) / ab <= tol
        sim_bc = bc > 0 and abs(b - c) / bc <= tol
        if sim_ab and sim_bc:
            return False, i
    return True, -1


def test_regras_duras_valem_em_todas_as_20(receita, musica, takes_ricos):
    periodo = 60.0 / musica["bpm"]
    tol = esquema.ler(receita["repeticao"], "tolerancia_frac", 0.15)
    for seed in range(20):
        p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=seed, ousadia=0.6)
        ev = p["eventos"]
        assert len(ev) > 10, f"seed {seed} gerou poucos eventos"

        # regra 1: nunca 3 durações similares seguidas
        durs = [e["dur_timeline_s"] for e in ev]
        ok, idx = _sem_3_similares(durs, tol)
        assert ok, f"seed {seed}: 3 durações similares seguidas no evento {idx}"

        # regra 2: pós-burst -> respiro ou hero
        for i in range(1, len(ev)):
            if ev[i - 1]["movimento"] == "burst" and ev[i]["movimento"] != "burst":
                assert ev[i]["movimento"] in ("respiro", "hero"), \
                    f"seed {seed}: pós-burst virou {ev[i]['movimento']}"

        # timeline monotônica e in<out dentro da janela do take
        ts = [e["t_timeline_s"] for e in ev]
        assert all(b > a for a, b in zip(ts, ts[1:])), f"seed {seed}: t não crescente"
        for e in ev:
            assert e["in_s"] < e["out_s"], f"seed {seed}: fatia vazia"


def test_hero_no_drop_aparece(receita, musica, takes_ricos):
    achou = False
    for seed in range(20):
        p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=seed, ousadia=0.6)
        if any(e["secao"] == "drop" and e["movimento"] == "hero" for e in p["eventos"]):
            achou = True
            break
    assert achou, "nenhuma das 20 pôs hero no drop (receita pede)"


def test_sincope_presente(receita, musica, takes_ricos):
    """CONTRATO NOVO (regra declarada 09/jul): síncope não é mais offset sorteado numa
    banda — corte fora do grid SÓ existe cravado num onset real da música. O fixture
    `musica` traz onsets harmônicos densos, então a síncope tem que aparecer E vir
    marcada como ancoragem harmônica (campo `ancora`). Sem onsets, ver
    test_fail_closed_sem_onsets (tudo no beat)."""
    p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=3, ousadia=0.6)
    fora = [e for e in p["eventos"]
            if "ANTES da batida" in e["motivo_leigo"] or "DEPOIS da batida" in e["motivo_leigo"]]
    assert fora, "nenhum corte saiu do grid (síncope ausente)"
    assert all(e["ancora"] in ("harmonico", "rapido") for e in fora), \
        "corte fora do grid sem âncora musical (offset inventado — violaria a regra)"


def test_fail_closed_sem_onsets(receita, musica_sem_onsets, takes_ricos):
    """Regra dura 4 (fail-closed): sem onsets na análise da música, NENHUM corte sai
    do grid — nada de síncope inventada. Só sobram âncoras beat (e drop)."""
    for seed in (0, 3, 7):
        p = partitura.gerar_partitura(receita, musica_sem_onsets, takes_ricos,
                                      seed=seed, ousadia=0.6)
        for e in p["eventos"]:
            assert e["ancora"] in ("beat", "drop"), f"seed {seed}: ancora {e['ancora']}"
            assert "ANTES da batida" not in e["motivo_leigo"]
            assert "DEPOIS da batida" not in e["motivo_leigo"]


def test_ancora_presente_e_valida(receita, musica, takes_ricos):
    """Todo evento carrega o campo `ancora` com valor do vocabulário fechado."""
    p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=5, ousadia=0.6)
    assert p["eventos"], "partitura vazia"
    for e in p["eventos"]:
        assert e.get("ancora") in ("beat", "harmonico", "rapido", "drop")


def test_ancora_do_editor_crava_take_no_drop_mesmo_sem_cronologico(
        receita, musica, takes_ricos):
    fixado = takes_ricos[-1]
    plano = partitura.gerar_partitura(
        receita, musica, takes_ricos, seed=4, cronologico=False,
        pins_editor={0: fixado},
    )

    no_drop = [e for e in plano["eventos"] if e["ancora"] == "drop"]
    assert len(no_drop) == 1
    assert no_drop[0]["take_id"] == fixado.id
    assert no_drop[0]["t_timeline_s"] == musica["drop_s"]


def test_ancora_no_drop_nao_repete_take_na_abertura_cronologica(
        receita, musica, takes_ricos):
    fixado = takes_ricos[0]

    plano = partitura.gerar_partitura(
        receita, musica, takes_ricos, seed=4, cronologico=True,
        pins_editor={0: fixado},
    )

    usos = [evento for evento in plano["eventos"]
            if evento["take_id"] == fixado.id]
    assert len(usos) == 1
    assert usos[0]["ancora"] == "drop"
    assert usos[0]["t_timeline_s"] == musica["drop_s"]


def test_ancora_criativa_escassa_reserva_take_ate_o_drop(receita, musica):
    musica_curta = dict(musica)
    musica_curta.update({"dur_s": 6.0, "drop_s": 2.0, "drops": [2.0]})
    fixado = Take(
        id="ONLY", dur_s=6.0, fps_origem=30.0, mag_media=0.5,
        peak_frac=0.5, nota_juiz=1.0, tema="unico", gente=False,
        janela_in_s=0.0,
    )

    for cronologico in (False, True):
        plano = partitura.gerar_partitura(
            receita, musica_curta, [fixado], seed=4,
            cronologico=cronologico, pins_editor={0: fixado},
        )

        usos = [evento for evento in plano["eventos"]
                if evento["take_id"] == fixado.id]
        assert len(usos) == 1, cronologico
        assert usos[0]["ancora"] == "drop", cronologico
        assert usos[0]["t_timeline_s"] == 2.0, cronologico


def test_take_ancorado_vence_movimento_incompativel(
        receita, musica, takes_ricos):
    fixado = takes_ricos[-1]
    fixado.fps_origem = 24.0
    fixado.mag_media = 0.0
    plano = partitura.gerar_partitura(
        receita, musica, takes_ricos, seed=4, cronologico=False,
        pins_editor={0: fixado},
    )

    no_drop = [e for e in plano["eventos"] if e["ancora"] == "drop"][0]
    assert no_drop["take_id"] == fixado.id
    assert no_drop["movimento"] in ("corte", "hero", "respiro")


def test_drop_cravado_exato(receita, musica, takes_ricos):
    """Regra dura 7 (declarada 09/jul): o corte de ENTRADA do take do drop crava
    EXATAMENTE em drop_s (offset zero, sem sorteio), em TODAS as seeds."""
    drop = musica["drop_s"]
    for seed in range(10):
        p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=seed,
                                      ousadia=0.6)
        no_drop = [e for e in p["eventos"] if e["ancora"] == "drop"]
        assert len(no_drop) == 1, f"seed {seed}: {len(no_drop)} eventos cravados no drop"
        assert no_drop[0]["t_timeline_s"] == round(drop, 3), \
            f"seed {seed}: entrada em {no_drop[0]['t_timeline_s']}, drop em {drop}"
        assert "drop" in no_drop[0]["motivo_leigo"].lower()


def test_burst_max_frames(receita, musica, takes_ricos):
    """Regra dura 8 (declarada 09/jul): slot de rajada tem no máximo
    rajada_regra.max_frames FRAMES no fps da timeline (fallback 30 — propriedade
    física do alvo, não estilo)."""
    fps = musica.get("fps", 30.0)
    max_frames = 3  # fixture não traz rajada_regra -> fallback = regra declarada
    teto_s = max_frames / fps + 1e-3
    achou_burst = False
    for seed in range(10):
        p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=seed,
                                      ousadia=0.6)
        for e in p["eventos"]:
            if e["movimento"] == "burst":
                achou_burst = True
                assert e["dur_timeline_s"] <= teto_s, \
                    f"seed {seed}: burst de {e['dur_timeline_s']}s (> {max_frames}f)"
    assert achou_burst, "nenhuma rajada em 10 seeds (fixture pede rajadas)"


def _takes_abertura(specs):
    """Pool mínimo pra teste de abertura: specs = [(id, tema, gente, nota), ...]."""
    from brain.diretor_criativo.gramatica import Take
    return [Take(id=i, dur_s=3.0, mag_media=0.5, peak_frac=0.5, nota_juiz=n,
                 tema=tm, gente=g, janela_in_s=0.0) for i, tm, g, n in specs]


def test_abertura_ordenada(receita, musica):
    """Regra dura 9 (declarada 09/jul): 1º take segue fachada_rua > drone >
    espaco_vazio; sem candidato, degrada com aviso leigo (nunca falha)."""
    base = [(f"X{i}", "palco", True, 0.9) for i in range(30)]

    # fachada presente -> abre com ela (mesmo com drone/vazio disponíveis)
    pool = _takes_abertura(base + [("FACH", "fachada da rua", False, 0.5),
                                   ("DRO", "drone", False, 0.9),
                                   ("VAZ", "salão vazio", False, 0.9)])
    p = partitura.gerar_partitura(receita, musica, pool, seed=1, ousadia=0.5)
    assert p["eventos"][0]["take_id"] == "FACH"
    assert "abertura" in p["eventos"][0]["motivo_leigo"]

    # sem fachada -> drone
    pool = _takes_abertura(base + [("DRO", "imagem aérea drone", False, 0.7),
                                   ("VAZ", "salão vazio", False, 0.9)])
    p = partitura.gerar_partitura(receita, musica, pool, seed=1, ousadia=0.5)
    assert p["eventos"][0]["take_id"] == "DRO"

    # sem fachada/drone -> espaço vazio
    pool = _takes_abertura(base + [("VAZ", "ambiente amplo vazio", False, 0.8)])
    p = partitura.gerar_partitura(receita, musica, pool, seed=1, ousadia=0.5)
    assert p["eventos"][0]["take_id"] == "VAZ"

    # nenhum candidato -> degrada com aviso leigo no motivo, sem falhar
    pool = _takes_abertura([(f"X{i}", "palco", True, 0.9) for i in range(30)])
    p = partitura.gerar_partitura(receita, musica, pool, seed=1, ousadia=0.5)
    assert p["eventos"], "degradação não pode zerar a partitura"
    assert "abri com o melhor take disponível" in p["eventos"][0]["motivo_leigo"]


def test_abertura_fixa_curta_degrada_e_encurta_sem_fabricar_fonte(
        receita, musica, monkeypatch):
    from brain.diretor_criativo.gramatica import Take

    curto = Take(id="FACH_CURTA", dur_s=0.8, mag_media=1.0, peak_frac=0.5,
                 nota_juiz=0.8, tema="fachada da rua", gente=False,
                 janela_in_s=0.0)
    longos = [Take(id=f"L{i}", dur_s=4.0, mag_media=0.5, peak_frac=0.5,
                   nota_juiz=0.5, tema="palco", gente=True, janela_in_s=0.0)
              for i in range(30)]
    monkeypatch.setattr(partitura, "_escolher_movimento",
                        lambda *args, **kwargs: "ramp")
    monkeypatch.setattr(partitura, "_amostrar_beats",
                        lambda *args, **kwargs: 2.0)

    plano = partitura.gerar_partitura(
        receita, musica, [curto] + longos, seed=1, ousadia=1.0)

    primeiro = plano["eventos"][0]
    assert primeiro["take_id"] == "FACH_CURTA"
    assert primeiro["movimento"] == "corte"
    assert "ritmo" not in primeiro
    assert primeiro["dur_timeline_s"] <= curto.dur_s
    assert primeiro["out_s"] - primeiro["in_s"] >= primeiro["dur_timeline_s"] - 1e-3
    ajuste = primeiro["ajuste_fonte"]
    assert ajuste["tipo"] == "slot_encurtado_para_fonte"
    assert ajuste["duracao_original_s"] > ajuste["duracao_final_s"]
    assert ajuste["duracao_final_s"] == curto.dur_s
    assert ajuste["take_fixo"] is True
    assert "sem inventar frames" in primeiro["motivo_leigo"]


def test_drop_cronologico_fixo_curto_encurta_slot_sem_deixar_intervalo(
        receita, monkeypatch):
    from brain.diretor_criativo.gramatica import Take

    musica = {
        "bpm": 120, "fase_s": 0.0, "dur_s": 10.0,
        "drops": [{"t": 5.0, "intensidade": 1.0}],
        "secoes": {"pre_drop": [0.0, 5.0], "drop": [5.0, 9.0],
                    "fade": [9.0, 10.0]},
        "fills": [],
    }
    takes = [
        Take(id=f"C{i}", dur_s=0.4 if i == 12 else 3.0,
             fps_origem=60, mag_media=0.8, peak_frac=0.5,
             nota_juiz=1.0 if i == 12 else 0.2,
             tema="palco", gente=True,
             timestamp_gravacao=float(i * 10), ts_origem="rtc")
        for i in range(24)
    ]
    monkeypatch.setattr(partitura, "_escolher_movimento",
                        lambda *args, **kwargs: "corte")
    monkeypatch.setattr(partitura, "_amostrar_beats",
                        lambda *args, **kwargs: 2.0)

    eventos = partitura.gerar_partitura(
        receita, musica, takes, seed=1, cronologico=True)["eventos"]
    idx, drop = next((i, e) for i, e in enumerate(eventos)
                     if e["ancora"] == "drop")

    assert drop["take_id"] == "C12"
    assert drop["dur_timeline_s"] == 0.4
    assert drop["out_s"] - drop["in_s"] == 0.4
    assert drop["ajuste_fonte"]["duracao_original_s"] == 1.0
    assert eventos[idx + 1]["t_timeline_s"] == 5.4


def test_ancoragem_camada_rapida(receita, musica, takes_ricos):
    """A camada RÁPIDA só ancora em janela curta antes de fim de compasso longo; com
    receita 100% rápida, aparecem âncoras 'rapido' (na janela) e o resto cai no beat
    (fail-closed — nunca offset inventado)."""
    r = dict(receita)
    r["ancoragem"] = esquema.bloco(
        "sintético de teste", frac_beat=0.0, frac_harmonico=0.0, frac_rapido=1.0,
        tolerancia_ms=40.0,
        camada_rapida={"janela_max_beats": 1.0, "a_cada_compassos": 4})
    ancoras = set()
    for seed in range(5):
        p = partitura.gerar_partitura(r, musica, takes_ricos, seed=seed, ousadia=0.6)
        ancoras |= {e["ancora"] for e in p["eventos"]}
    assert "rapido" in ancoras, "camada rápida nunca ancorou (janela quebrada?)"
    assert "harmonico" not in ancoras  # receita não pediu harmônico
    assert ancoras <= {"beat", "rapido", "drop"}


def test_20_partituras_diferentes(receita, musica, takes_ricos):
    assinaturas = set()
    for seed in range(20):
        p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=seed, ousadia=0.6)
        sig = tuple((round(e["t_timeline_s"], 2), e["movimento"], e["take_id"])
                    for e in p["eventos"])
        assinaturas.add(sig)
    assert len(assinaturas) == 20, f"partituras repetidas: {len(assinaturas)}/20"


def test_seed_reprodutivel(receita, musica, takes_ricos):
    a = partitura.gerar_partitura(receita, musica, takes_ricos, seed=9, ousadia=0.6)
    b = partitura.gerar_partitura(receita, musica, takes_ricos, seed=9, ousadia=0.6)
    assert a == b


def test_partitura_consume_cada_take_uma_vez(receita, musica, takes_ricos):
    """O painel promete uma montagem sem repetir take na mesma edicao."""
    for seed in range(5):
        plano = partitura.gerar_partitura(
            receita, musica, takes_ricos, seed=seed, ousadia=0.6)
        ids = [evento["take_id"] for evento in plano["eventos"]]
        assert len(ids) == len(set(ids)), f"seed {seed} repetiu take"


def test_acervo_sem_calmo_nem_hero_nao_encerra_cedo(receita, musica):
    """Pós-rajada a regra pede respiro OU hero; quando esse TIPO de take acabou,
    o motor adapta (irmão da regra, slot encurtado ou corte honesto) — NUNCA
    encerra a edição no meio da música com material sobrando."""
    takes = [Take(id=f"C{i}", dur_s=1.0, fps_origem=30,
                  mag_media=0.8, peak_frac=0.5, nota_juiz=0.3,
                  tema="palco", gente=True, janela_in_s=0.0)
             for i in range(400)]
    m = dict(musica)
    m["drops"] = [{"t": 30.0, "intensidade": 1.0}, {"t": 66.0, "intensidade": 0.55}]
    m["secoes"] = {"pre_drop": [0.0, 30.0], "drop": [30.0, m["dur_s"] - 10],
                   "fade": [m["dur_s"] - 10, m["dur_s"]]}
    for seed in range(6):
        p = partitura.gerar_partitura(receita, m, takes, seed=seed, ousadia=0.6)
        evs = p["eventos"]
        ids = [e["take_id"] for e in evs]
        assert len(ids) == len(set(ids)), f"seed {seed} repetiu take"
        no_drop = [e for e in evs if e["ancora"] == "drop"]
        assert len(no_drop) == 2, f"seed {seed}: {len(no_drop)} drops (esperado 2)"
        fim = evs[-1]["t_timeline_s"] + evs[-1]["dur_timeline_s"]
        assert fim >= m["dur_s"] - 5.0, f"seed {seed}: edição morreu em {fim:.1f}s"


def test_estoque_prefere_ouro_e_so_desce_pra_cauda_na_escassez():
    """Tier 0 (ouro) vence enquanto houver candidato elegível; a cauda (tier>0)
    entra só na escassez — peso, não filtro."""
    import random
    from brain.diretor_criativo import gramatica
    ouro = [Take(id=f"O{i}", dur_s=2.0, mag_media=0.9, nota_juiz=0.8,
                 janela_in_s=0.0, tier=0) for i in range(3)]
    cauda = [Take(id=f"C{i}", dur_s=2.0, mag_media=0.99, nota_juiz=0.9,
                  janela_in_s=0.0, tier=1) for i in range(3)]
    est = partitura._Estoque(ouro + cauda, random.Random(1))
    lim = gramatica.limiares_padrao()
    servidos = [est.pegar("corte", lim, False, None, dur_timeline_s=1.0).id
                for _ in range(6)]
    assert all(s.startswith("O") for s in servidos[:3]), \
        f"cauda entrou antes do ouro esgotar: {servidos}"
    assert all(s.startswith("C") for s in servidos[3:]), \
        f"escassez não desceu pra cauda: {servidos}"


def test_estoque_espaca_takes_da_mesma_cena():
    """Takes da MESMA cena não caem perto (janela de espaçamento); com uma cena
    só, a regra cede (peso, não filtro)."""
    import random
    from brain.diretor_criativo import gramatica
    takes = []
    for c in range(3):                      # 3 cenas × 4 takes
        for i in range(4):
            takes.append(Take(id=f"c{c}t{i}", dur_s=2.0, mag_media=0.5,
                              nota_juiz=0.5, janela_in_s=0.0,
                              cena_id=f"cena{c}"))
    est = partitura._Estoque(takes, random.Random(2))
    lim = gramatica.limiares_padrao()
    ordem = [est.pegar("corte", lim, False, None, dur_timeline_s=1.0).cena_id
             for _ in range(9)]
    for i in range(1, len(ordem)):
        assert ordem[i] != ordem[i - 1], f"cena colada na posição {i}: {ordem}"
    # uma cena só: cede sem travar
    so_uma = [Take(id=f"u{i}", dur_s=2.0, nota_juiz=0.5, janela_in_s=0.0,
                   cena_id="unica") for i in range(3)]
    est2 = partitura._Estoque(so_uma, random.Random(2))
    assert est2.pegar("corte", lim, False, None, dur_timeline_s=1.0) is not None
    assert est2.pegar("corte", lim, False, None, dur_timeline_s=1.0) is not None


def test_pool_pobre_bloqueia_slowmo_e_ramp(receita, musica, takes_pobres):
    """Sem fps/peak nos takes, o gerador NÃO propõe slow-mo/ramp (fail-closed limpo),
    mas ainda produz uma partitura válida com corte/burst/hero/respiro."""
    p = partitura.gerar_partitura(receita, musica, takes_pobres, seed=1, ousadia=0.8)
    movs = {e["movimento"] for e in p["eventos"]}
    assert "slowmo" not in movs and "ramp" not in movs
    assert movs & {"corte", "burst", "hero", "respiro"}
    # nada de "(sem take ideal)" — o gerador só pede o que o pool honra
    assert not any("sem take ideal" in e["motivo_leigo"] for e in p["eventos"])
