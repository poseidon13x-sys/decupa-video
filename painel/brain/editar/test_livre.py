# -*- coding: utf-8 -*-
"""Testes das ferramentas da aba LIVRE (DECUPA.AI v4 — Fase E).

Roda: py -3.12 -m pytest brain/editar/test_livre.py -q

Tudo com manifests/timelines SINTETICOS em memoria (sem arquivo, sem Premiere):
cobre a selecao anti-repeticao, o corte centrado, o casamento de duracao do
'trocar', o 'vao mais proximo' do tapa-buraco e a CLI (main) de ponta a ponta.
"""
import json
import random

from brain.editar import livre as L


# ------------------------------------------------------------------ fixtures
def _manifest():
    """4 fontes distintas, takes compridos (5s) + 1 curto, com pilhas variadas."""
    takes = []
    srcs = ["A100", "B200", "C300", "D400"]
    for i, s in enumerate(srcs):
        takes.append({"src": s, "in": 0.0, "out": 5.0, "score": 9.0 - i,
                      "pilha": "ouro", "grupo": i, "local": "salao",
                      "peak_frac": 0.5})
    takes.append({"src": "E500", "in": 0.0, "out": 0.3, "score": 6.0,
                  "pilha": "variacao", "grupo": 9, "local": "mesa"})
    return {
        "originais": {s: "F:/bruto/" + s + ".MOV" for s in srcs + ["E500"]},
        "resolucoes": {}, "proxies": {},
        "takes": takes,
        "lixo": [{"src": "L900", "in": 0.0, "out": 4.0, "motivo": "blur",
                  "pilha": "lixo", "score": 1.0}],
    }


def _pool(job_tipo="aleatorio", **extra):
    job = {"pool": dict({"tipo": job_tipo}, **extra)}
    return L.pool_de_job(job, _manifest())


# ------------------------------------------------------------------ pool
def test_pool_aleatorio_exclui_lixo():
    pool = _pool("aleatorio")
    srcs = {t["src"] for t in pool}
    assert "L900" not in srcs
    assert {"A100", "B200", "C300", "D400", "E500"} <= srcs


def test_pool_pilha_ouro_so_ouro():
    pool = L.pool_de_job({"pool": {"tipo": "pilha", "pilhas": ["ouro"]}}, _manifest())
    assert all(t["pilha"] == "ouro" for t in pool)
    assert "E500" not in {t["src"] for t in pool}


def test_pool_orig_e_sempre_o_original_nao_proxy():
    pool = _pool("aleatorio")
    assert all(t["orig"].endswith(".MOV") for t in pool)
    assert all("/bruto/" in t["orig"] for t in pool)


def test_pool_refs_filtra_por_src_in():
    pool = L.pool_de_job(
        {"pool": {"tipo": "refs", "takes": [{"src": "B200", "in": 0.0}]}},
        _manifest())
    assert [t["src"] for t in pool] == ["B200"]


def test_pool_selecao_usa_path_do_clipe():
    clips = [{"path": "G:/x/CAM01.MOV", "inPoint": 2.0, "start": 10.0, "end": 13.0}]
    pool = L.pool_de_job({"pool": {"tipo": "selecao", "clips": clips}}, None)
    assert pool[0]["orig"] == "G:/x/CAM01.MOV"
    assert pool[0]["in"] == 2.0 and pool[0]["out"] == 5.0


# ------------------------------------------------------------------ corte centrado
def test_corte_centrado_no_meio():
    tk = {"in": 0.0, "out": 4.0}
    in_s, out_s, in_f, out_f = L.corte_centrado(tk, 1.0, 30.0)
    # 1s no meio de [0,4] -> ~[1.5, 2.5]
    assert abs(in_s - 1.5) < 0.05 and abs(out_s - 2.5) < 0.05
    assert out_f - in_f == 30  # exatamente 1s em frames


def test_corte_centrado_nao_ultrapassa_o_take():
    tk = {"in": 1.0, "out": 1.4}   # so 0,4s disponivel
    in_s, out_s, _, _ = L.corte_centrado(tk, 2.0, 30.0)
    assert in_s >= 1.0 - 1e-6 and out_s <= 1.4 + 1e-6


def test_corte_centrado_no_pico():
    tk = {"in": 0.0, "out": 10.0, "peak_frac": 0.9}
    in_s, out_s, _, _ = L.corte_centrado(tk, 1.0, 30.0, usar_pico=True)
    centro = (in_s + out_s) / 2.0
    assert centro > 8.0   # colado no pico (0.9*10=9s), nao no meio (5s)


# ------------------------------------------------------------------ selecao anti-repeticao
def test_selecao_sem_fonte_consecutiva():
    pool = _pool("aleatorio")
    seq = L.selecionar_sequencia(pool, 20, random.Random(1))
    assert len(seq) == 20
    for a, b in zip(seq, seq[1:]):
        assert a["src"] != b["src"], "fonte repetida em cortes consecutivos"


def test_selecao_uma_fonte_so_repete_sem_alternativa():
    pool = [{"src": "SO", "in": 0.0, "out": 5.0, "score": 1.0, "orig": "x"}]
    seq = L.selecionar_sequencia(pool, 5, random.Random(0))
    assert len(seq) == 5 and all(t["src"] == "SO" for t in seq)


def test_selecao_prefere_takes_compridos():
    pool = _pool("aleatorio")
    # pede cortes de 2s -> o take curto E500 (0,3s) nao deve aparecer
    seq = L.selecionar_sequencia(pool, 8, random.Random(3), min_dur_s=2.0)
    assert "E500" not in {t["src"] for t in seq}


# ------------------------------------------------------------------ burst
def test_burst_cortes_uniformes_consecutivos():
    pool = _pool("aleatorio")
    ins = L.burst_plan(pool, 10.0, 30.0, 6, 5, random.Random(7))
    assert len(ins) == 5
    # cada corte de 6 frames = 0,2s, encostados um no outro a partir do playhead
    for it in ins:
        assert abs((it["out"] - it["in"]) - 0.2) < 1e-6
    for a, b in zip(ins, ins[1:]):
        fim_a = a["t"] + (a["out"] - a["in"])
        assert abs(b["t"] - fim_a) < 1e-6   # corte seguinte encosta no anterior


def test_burst_comeca_no_playhead():
    pool = _pool("aleatorio")
    ins = L.burst_plan(pool, 12.48, 30.0, 4, 3, random.Random(2))
    assert abs(ins[0]["t"] - round(round(12.48 * 30) / 30.0, 3)) < 1e-3


def test_burst_hits_explicitos_modo_fills():
    pool = _pool("aleatorio")
    hits = [20.0, 23.5, 21.7]   # fora de ordem de proposito
    ins = L.burst_plan(pool, 10.0, 30.0, 6, 99, random.Random(5), hits=hits)
    assert len(ins) == 3
    ts = [i["t"] for i in ins]
    assert ts == sorted(ts)                     # ordenado na timeline
    assert abs(ts[0] - 20.0) < 0.05 and abs(ts[1] - 21.7) < 0.05
    for it in ins:                              # duracao do slider mantida
        assert abs((it["out"] - it["in"]) - 0.2) < 1e-6
    for a, b in zip(ins, ins[1:]):              # anti-repeticao tambem nos fills
        assert a["src"] != b["src"]


def test_burst_pool_vazia():
    assert L.burst_plan([], 0.0, 30.0, 4, 5, random.Random(0)) == []


# ------------------------------------------------------------------ surpresa
def test_surpresa_respeita_usados():
    pool = _pool("aleatorio")
    usados = {"A100", "B200", "C300", "D400"}   # so sobra E500
    ins, tk = L.surpresa_pick(pool, random.Random(1), 0.2, 30.0, usados, 5.0)
    assert tk["src"] == "E500"
    assert ins["t"] == round(round(5.0 * 30) / 30.0, 3)


# ------------------------------------------------------------------ trocar
def _timeline():
    return {"seq": {"fps": 30.0, "playhead_s": 11.0},
            "video": [
                {"track": 0, "nodeId": "v1", "path": "F:/bruto/A100.MOV",
                 "start": 10.0, "end": 12.0, "inPoint": 1.0},
                {"track": 1, "nodeId": "v2", "path": "F:/bruto/B200.MOV",
                 "start": 10.5, "end": 11.5, "inPoint": 0.0}]}


def test_clipe_sob_playhead_pega_track_mais_alta():
    c = L.clipe_sob_playhead(_timeline(), 11.0)
    assert c["nodeId"] == "v2"   # track 1 ganha da track 0


def test_clipe_sob_playhead_none_fora():
    assert L.clipe_sob_playhead(_timeline(), 30.0) is None


def test_trocar_aceita_take_curto_e_exclui_a_propria_fonte():
    clip = {"start": 10.0, "end": 12.0, "path": "F:/bruto/A100.MOV"}  # 2s
    pool = _pool("aleatorio")
    cands = L.candidatos_troca(clip, pool)
    # A troca parcial preserva o rabo original; a unica trava e outra fonte.
    assert cands and any(L._dur(t) < 2.0 for t in cands)
    assert all(t["src"] != "A100" for t in cands)
    assert "E500" in {t["src"] for t in cands}


def test_trocar_ordena_por_nota():
    clip = {"start": 0.0, "end": 1.0, "path": "F:/bruto/Z.MOV"}
    pool = _pool("aleatorio")
    cands = L.candidatos_troca(clip, pool)
    notas = [t["score"] for t in cands]
    assert notas == sorted(notas, reverse=True)


# ------------------------------------------------------------------ vao (tapa-buraco)
def test_vao_proximo_acha_buraco_na_track_alta():
    tl = {"video": [
        {"track": 0, "start": 0.0, "end": 5.0},
        {"track": 0, "start": 8.0, "end": 12.0},   # buraco 5-8 (track 0)
        {"track": 1, "start": 0.0, "end": 2.0},
        {"track": 1, "start": 10.0, "end": 14.0}]}  # buraco 2-10 (track 1, a mais alta)
    vao = L.vao_proximo(tl, 6.0)
    assert vao == [2.0, 10.0]   # track mais alta manda


def test_vao_proximo_escolhe_o_mais_perto():
    tl = {"video": [
        {"track": 0, "start": 0.0, "end": 2.0},
        {"track": 0, "start": 3.0, "end": 5.0},     # buraco 2-3
        {"track": 0, "start": 20.0, "end": 22.0}]}   # buraco 5-20
    assert L.vao_proximo(tl, 2.4) == [2.0, 3.0]      # playhead dentro do 1o vao
    assert L.vao_proximo(tl, 18.0) == [5.0, 20.0]    # perto do 2o


def test_vao_proximo_sem_buraco():
    tl = {"video": [{"track": 0, "start": 0.0, "end": 5.0}]}
    assert L.vao_proximo(tl, 2.0) is None


def test_filtrar_manifest_pela_pool():
    man = _manifest()
    pool = L.pool_de_job({"pool": {"tipo": "pilha", "pilhas": ["ouro"]}}, man)
    m2 = L.filtrar_manifest_pela_pool(man, pool)
    assert {t["src"] for t in m2["takes"]} == {"A100", "B200", "C300", "D400"}
    assert man["takes"] is not m2["takes"]      # copia, nao mutacao
    assert len(man["takes"]) == 5               # original intacto
    # contrato multi-evento: pool vazia continua vazia; nunca ressuscita o ativo
    vazio = L.filtrar_manifest_pela_pool(man, [])
    assert vazio["takes"] == [] and vazio["originais"] == {}
    assert vazio is not man


# ------------------------------------------------------------------ CLI (main)
def _rodar_cli(tmp_path, capsys, acao, job):
    """roda o main() como a ponte roda (--acao --job) e devolve o RESUMO."""
    jp = tmp_path / ("job_" + acao + ".json")
    jp.write_text(json.dumps(job), encoding="utf-8")
    rc = L.main(["--acao", acao, "--job", str(jp)])
    assert rc == 0
    out = capsys.readouterr().out
    for ln in out.splitlines()[::-1]:
        if ln.startswith("RESUMO "):
            return json.loads(ln[7:])
    raise AssertionError("sem linha RESUMO no stdout")


def _tl_dois_clipes(seq=None):
    """timeline com 2 clipes na track 0 e um vao [12,14] entre eles."""
    return {"seq": seq or {"fps": 30.0, "playhead_s": 13.0, "in_s": 0, "out_s": 0},
            "video": [
                {"track": 0, "nodeId": "v1", "path": "F:/bruto/A100.MOV",
                 "start": 10.0, "end": 12.0, "inPoint": 1.0},
                {"track": 0, "nodeId": "v2", "path": "F:/bruto/B200.MOV",
                 "start": 14.0, "end": 16.0, "inPoint": 0.5}],
            "audio": []}


def test_cli_tapaburaco_sem_selecao_nao_cai_na_sequencia_toda(tmp_path, capsys):
    """R10 revoga a busca ampla: sem dois selecionados, nada e planejado."""
    mp = tmp_path / "man.json"
    mp.write_text(json.dumps(_manifest()), encoding="utf-8")
    r = _rodar_cli(tmp_path, capsys, "tapaburaco", {
        "fps": 30.0, "playhead": 13.0, "manifest": str(mp), "seed": 1,
        "pool": {"tipo": "pilha", "pilhas": ["ouro"]},
        "timeline": _tl_dois_clipes(),
        "camadas": [{"bpm": 120, "primeiraBatida": 0.0, "passo": 1}]})
    assert r["n"] == 0
    assert r["insercoes"] == []
    assert "exatamente dois vídeos" in r["erro"]


def test_cli_tapaburaco_ignora_regiao_e_usa_so_a_selecao(tmp_path, capsys):
    """Nem uma regiao marcada muda o alvo definido pelos dois selecionados."""
    mp = tmp_path / "man.json"
    mp.write_text(json.dumps(_manifest()), encoding="utf-8")
    tl = _tl_dois_clipes({"fps": 30.0, "playhead_s": 13.0,
                          "in_s": -400000, "out_s": 15.5})
    for clip in tl["video"]:
        clip["selecionado"] = True
    r = _rodar_cli(tmp_path, capsys, "tapaburaco", {
        "fps": 30.0, "playhead": 13.0, "manifest": str(mp), "seed": 1,
        "pool": {"tipo": "pilha", "pilhas": ["ouro"]},
        "regiao": [-400000, 15.5],                          # veneno vindo do painel
        "timeline": tl,
        "camadas": [{"bpm": 120, "primeiraBatida": 0.0, "passo": 1}]})
    assert r["modo"] == "selecao"
    assert r["vaos"][0]["t0"] == 12.0
    assert r["vaos"][0]["t1"] == 14.0
    assert r["n"] == 1


def test_cli_burst_no_playhead(tmp_path, capsys):
    mp = tmp_path / "man.json"
    mp.write_text(json.dumps(_manifest()), encoding="utf-8")
    r = _rodar_cli(tmp_path, capsys, "burst", {
        "fps": 30.0, "playhead": 5.0, "manifest": str(mp), "seed": 3,
        "pool": {"tipo": "aleatorio"}, "dur_frames": 6, "n_takes": 4})
    assert r["n"] == 4
    assert abs(r["insercoes"][0]["t"] - 5.0) < 0.05
    assert abs(r["dur_total_s"] - 4 * 6 / 30.0) < 1e-6


# ------------------------------------------------------------------ mini-diretor
def test_minidiretor_monta_a_partir_do_playhead():
    pool = _pool("aleatorio")
    camada = {"bpm": 120.0, "primeiraBatida": 0.0, "passo": 1}
    ins = L.minidiretor_plan(pool, camada, 10.0, 30.0, 2, "padrao", random.Random(4))
    assert ins, "deveria montar pelo menos 1 clipe"
    assert all(i["t"] >= 10.0 - 1e-6 for i in ins)   # nunca antes do playhead
    for a, b in zip(ins, ins[1:]):                    # sem sobreposicao
        assert b["t"] >= a["t"] - 1e-6


def test_minidiretor_sem_grade_vazio():
    assert L.minidiretor_plan(_pool(), {"bpm": 0}, 0.0, 30.0, 4, "padrao",
                              random.Random(0)) == []


# ---------------------------------------------- tapa-buraco: modo SELECAO (A2)
def _pool_a2():
    """Pool ja no formato de pool_de_job: 3 fontes, ouro > variacao."""
    return [
        {"src": "A100", "in": 0.0, "out": 5.0, "orig": "F:/bruto/A100.MOV",
         "score": 9.0, "pilha": "ouro", "nome": "A100", "peak_frac": None},
        {"src": "B200", "in": 0.0, "out": 5.0, "orig": "F:/bruto/B200.MOV",
         "score": 8.0, "pilha": "ouro", "nome": "B200", "peak_frac": None},
        {"src": "C300", "in": 0.0, "out": 0.4, "orig": "F:/bruto/C300.MOV",
         "score": 7.0, "pilha": "variacao", "nome": "C300", "peak_frac": None},
    ]


def _sel_a2():
    """3 clipes SELECIONADOS na V2 com vaos 4->6 e 9->10 entre eles."""
    return [
        {"track": 1, "path": "F:/x/S1.MP4", "start": 0.0, "end": 4.0,
         "inPoint": 0.0, "selecionado": True},
        {"track": 1, "path": "F:/x/S2.MP4", "start": 6.0, "end": 9.0,
         "inPoint": 0.0, "selecionado": True},
        {"track": 1, "path": "F:/x/S3.MP4", "start": 10.0, "end": 12.0,
         "inPoint": 0.0, "selecionado": True},
    ]


def test_vaos_da_selecao_par_a_par():
    # revisao 11/jul: o vao carrega a TRACK do vizinho esquerdo
    vaos = L.vaos_da_selecao(_sel_a2())
    assert vaos == [[4.0, 6.0, 1], [9.0, 10.0, 1]]


def test_vaos_da_selecao_sobreposicao_nao_gera_vao():
    sel = [{"start": 0.0, "end": 5.0}, {"start": 3.0, "end": 8.0},
           {"start": 8.5, "end": 9.0}]
    assert L.vaos_da_selecao(sel) == [[8.0, 8.5, 0]]


def test_tapaburaco_selecao_no_proprio_buraco_e_na_batida():
    """Revisao 11/jul: vao vazio entra NA MESMA TRACK do vao; com grade e
    n_takes=2, o corte interno cai na batida; bordas fixas."""
    sel = _sel_a2()[:2]                       # 1 vao: 4.0 -> 6.0 na track 1
    cam = [{"bpm": 120, "primeiraBatida": 0.0, "passo": 1}]   # batida a cada 0,5s
    ins, vinfo = L.tapaburaco_selecao(_pool_a2(), sel, {"video": sel}, 30.0,
                                      cam, 2)
    assert len(ins) == 2
    assert ins[0]["t"] == 4.0 and ins[1]["t"] == 5.0          # interno NA batida
    assert ins[0]["track"] == 1 and ins[1]["track"] == 1      # o proprio buraco
    assert ins[0]["vao"] == 0 and ins[1]["vao"] == 0
    assert ins[0]["nome"] != ins[1]["nome"]
    assert vinfo[0]["n"] == 2 and vinfo[0]["batida"] == 120
    assert vinfo[0]["track"] == 1


def test_tapaburaco_selecao_exato_ocupantes_e_anti_repeticao():
    sel = _sel_a2()
    # 1 clipe NAO-selecionado ocupando o primeiro vao (noutra track, embaixo)
    tl = {"video": sel + [{"track": 0, "path": "F:/x/OCUP.MP4",
                           "start": 4.5, "end": 5.5, "selecionado": False}]}
    ins, vinfo = L.tapaburaco_selecao(_pool_a2(), sel, tl, 30.0)
    assert len(ins) == 2
    # respeita EXATAMENTE o espaco: t = inicio do vao, dur = dur do vao
    assert ins[0]["t"] == 4.0 and abs((ins[0]["out"] - ins[0]["in"]) - 2.0) < 0.04
    assert ins[1]["t"] == 9.0 and abs((ins[1]["out"] - ins[1]["in"]) - 1.0) < 0.04
    # nao repete a fonte entre os vaos (A100 no 1o, B200 no 2o)
    assert ins[0]["nome"] != ins[1]["nome"]
    # cobertura total: nenhum parcial (takes de 5s >= vaos de 2s/1s)
    assert ins[0]["parcial"] is None and ins[1]["parcial"] is None
    # ocupacao contada com verdade: 1 clipe no vao 1, 0 no vao 2
    assert vinfo[0]["ocupados"] == 1 and vinfo[1]["ocupados"] == 0


def test_tapaburaco_selecao_take_curto_vira_parcial():
    pool = [{"src": "C300", "in": 0.0, "out": 0.4, "orig": "F:/bruto/C300.MOV",
             "score": 7.0, "pilha": "variacao", "nome": "C300", "peak_frac": None}]
    sel = _sel_a2()[:2]                       # 1 vao de 2s; take de 0,4s
    ins, _ = L.tapaburaco_selecao(pool, sel, {"video": sel}, 30.0)
    assert len(ins) == 1
    assert ins[0]["parcial"] is not None      # preenche o que da e AVISA
    assert (ins[0]["out"] - ins[0]["in"]) <= 0.44


def test_tapaburaco_selecao_via_cli_devolve_modo_e_ocupados(tmp_path):
    """main() com exatamente 2 selecionados devolve o unico vao e ocupacao."""
    man = _manifest()
    sel = _sel_a2()[:2]
    tl = {"seq": {"fps": 30.0, "playhead_s": 5.0},
          "video": sel + [{"track": 0, "path": "F:/x/OCUP.MP4",
                           "start": 4.5, "end": 5.5, "selecionado": False}]}
    job = {"fps": 30.0, "playhead": 5.0, "pool": {"tipo": "aleatorio"},
           "timeline": tl, "seed": 7}
    mp = tmp_path / "man.json"
    mp.write_text(json.dumps(man), encoding="utf-8")
    job["manifest"] = str(mp)
    jp = tmp_path / "job.json"
    jp.write_text(json.dumps(job), encoding="utf-8")
    import subprocess, sys
    r = subprocess.run([sys.executable, "-m", "brain.editar.livre",
                        "--acao", "tapaburaco", "--job", str(jp)],
                       capture_output=True, text=True)
    linhas = [l for l in r.stdout.splitlines() if l.startswith("RESUMO ")]
    assert linhas, r.stdout + r.stderr
    resumo = json.loads(linhas[-1][7:])
    assert resumo["modo"] == "selecao"
    assert resumo["n"] == 1
    assert resumo["ocupados"] == 1
    assert len(resumo["vaos"]) == 1


def test_cli_tapaburaco_recusa_selecao_invalida_sem_planejar_insercao(tmp_path, capsys):
    """R10: a ferramenta nao adivinha outro vao quando o gesto esta invalido."""
    base = [
        {"track": 1, "path": "F:/x/A.MP4", "start": 0.0, "end": 2.0,
         "selecionado": True},
        {"track": 1, "path": "F:/x/B.MP4", "start": 4.0, "end": 6.0,
         "selecionado": True},
        {"track": 1, "path": "F:/x/C.MP4", "start": 8.0, "end": 10.0,
         "selecionado": True},
    ]
    casos = {
        "um": base[:1],
        "tres": base,
        "tracks_diferentes": [base[0], dict(base[1], track=2)],
        "sem_buraco": [base[0], dict(base[1], start=2.0)],
    }
    for nome, videos in casos.items():
        resumo = _rodar_cli(tmp_path, capsys, "tapaburaco", {
            "fps": 30.0, "playhead": 20.0, "timeline": {"video": videos},
            "pool": {"tipo": "aleatorio"},
        })
        assert resumo["n"] == 0, nome
        assert resumo["insercoes"] == [], nome
        assert resumo["erro"] == (
            "Selecione exatamente dois vídeos na mesma faixa de vídeo, "
            "com um buraco entre eles."
        ), nome


def test_cli_tapaburaco_mira_so_os_dois_videos_selecionados_na_mesma_track(
        tmp_path, capsys):
    mp = tmp_path / "man-r10.json"
    mp.write_text(json.dumps(_manifest()), encoding="utf-8")
    selecionados = [
        {"track": 1, "path": "F:/x/A.MP4", "start": 10.0, "end": 12.0,
         "selecionado": True},
        {"track": 1, "path": "F:/x/B.MP4", "start": 14.0, "end": 16.0,
         "selecionado": True},
    ]
    outros = [
        {"track": 5, "path": "F:/x/X.MP4", "start": 0.0, "end": 1.0},
        {"track": 5, "path": "F:/x/Y.MP4", "start": 30.0, "end": 31.0},
    ]
    resumo = _rodar_cli(tmp_path, capsys, "tapaburaco", {
        "fps": 30.0, "playhead": 25.0, "manifest": str(mp), "seed": 1,
        "pool": {"tipo": "aleatorio"},
        "timeline": {"video": outros + selecionados},
    })
    assert resumo["modo"] == "selecao"
    assert resumo["vaos"][0]["t0"] == 12.0
    assert resumo["vaos"][0]["t1"] == 14.0
    assert resumo["vaos"][0]["track"] == 1
    assert all(12.0 <= item["t"] < 14.0 and item["track"] == 1
               for item in resumo["insercoes"])
