# -*- coding: utf-8 -*-
"""Fase 4 (spec 2026-07-20-eventos-na-aba-takes) — Livre + "usar como pool" multi-evento.
Contrato de fonte (grep na string do .js) + portao ES5 (node --check, sem arrow).
Mesmo padrao de test_eventos_aba_takes.py / test_acervos_ui.py."""
import os
import re
import subprocess
import json

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V4 = os.path.join(RAIZ, "extension-vibe", "js", "v4")


def _ler(nome):
    return open(os.path.join(V4, nome), encoding="utf-8").read()


# ---- takes.js: usarComoPool grava identidade canonica v2 ------------------
def test_usar_como_pool_grava_ref_v2_por_original_e_frame():
    src = _ler("takes.js")
    assert "function refTakeV2" in src
    assert "eventoId" in src and "inFrame" in src and "orig" in src
    assert re.search(r'v:\s*2', src)


def test_usar_como_pool_ainda_persiste_pools_usuario():
    # ref antiga sem evento continua valida; a persistencia da pool segue igual
    src = _ler("takes.js")
    assert "pools_usuario" in src


# ---- livre.js: leitura de manifesto por evento (espelha takes.js) ---------
def test_livre_le_manifesto_por_evento_via_acervos():
    src = _ler("livre.js")
    assert "function carregarEvento" in src
    assert "VIBE.ponte.eventosSelecionados(mem, pasta)" in src
    assert "function resolverManifest" not in src


# ---- livre.js: expansao das refs cruzando eventos -------------------------
def test_livre_expande_refs_coletando_o_evento_de_cada_ref():
    src = _ler("livre.js")
    assert "function expandirRefsPorEvento" in src
    # (a) coleta o evento de cada ref; ausencia de evento = ativo
    assert "r.evento" in src
    # (c) resolve cada ref no manifesto do seu evento
    assert "function resolverRefNoManifesto" in src
    assert "r.eventoId" in src
    assert "r.inFrame" in src
    assert "refsMigradas" in src


def test_livre_avisa_acervo_que_sumiu_em_vez_de_silenciar():
    src = _ler("livre.js")
    # pool que referencia acervo fora de mem.acervos AVISA, nunca silencia
    assert "de um acervo que sumiu" in src
    assert "sumiram" in src


def test_pools_usuario_carregam_os_eventos_referenciados():
    src = _ler("livre.js")
    # cada pool do usuario expoe os eventos que referencia (alimenta o aviso)
    assert "eventosRef" in src


def test_poolspec_usuario_resolve_clips_multi_evento():
    src = _ler("livre.js")
    # o spec da pool do usuario resolve os clipes quando cruza eventos,
    # preservando o contrato antigo (tipo refs) pro caso mono-evento/ativo
    assert "expandirRefsPorEvento" in src
    assert re.search(r'tipo:\s*"refs"', src)


# ---- portao ES5 estrito ---------------------------------------------------
def test_livre_es5_estrito():
    caminho = os.path.join(V4, "livre.js")
    r = subprocess.run(["node", "--check", caminho], capture_output=True, text=True)
    assert r.returncode == 0, "livre.js: " + r.stderr
    assert not re.search(r"=>", _ler("livre.js")), "livre.js tem arrow function (ES5 quebra no CEP)"


def test_takes_es5_estrito():
    caminho = os.path.join(V4, "takes.js")
    r = subprocess.run(["node", "--check", caminho], capture_output=True, text=True)
    assert r.returncode == 0, "takes.js: " + r.stderr
    assert not re.search(r"=>", _ler("takes.js")), "takes.js tem arrow function (ES5 quebra no CEP)"


# ---- ponta Python: pool_de_job fecha a Fase 4 (o que o agente B escalou) ---
def test_pool_de_job_refs_multi_evento_usa_os_clips_do_painel():
    """Com spec.clips (o painel ja resolveu orig por evento), pool_de_job usa os
    clips e NAO depende do manifest ativo. Dois eventos com o MESMO src resolvem
    pra origs diferentes — nao se confundem."""
    from brain.editar import livre
    job = {"pool": {"tipo": "refs", "clips": [
        {"src": "C0001", "in": 1.0, "out": 3.0, "orig": "F:/ev1/C0001.MP4", "score": 8.0, "pilha": "ouro"},
        {"src": "C0001", "in": 5.0, "out": 7.0, "orig": "G:/ev2/C0001.MP4", "score": 7.0, "pilha": "ouro"},
    ]}}
    pool = livre.pool_de_job(job, manifest=None)   # sem manifest ativo: clips nao dependem dele
    assert len(pool) == 2
    assert sorted(p["orig"] for p in pool) == ["F:/ev1/C0001.MP4", "G:/ev2/C0001.MP4"]


def test_pool_de_job_refs_mono_evento_continua_pelo_manifest():
    """Retrocompat: refs SEM clips (pool antiga) seguem resolvendo contra o manifest ativo."""
    from brain.editar import livre
    manifest = {"takes": [
        {"src": "C0001", "in": 1.0, "out": 3.0, "pilha": "ouro", "score": 8.0},
        {"src": "C0002", "in": 2.0, "out": 4.0, "pilha": "ouro", "score": 6.0},
    ], "originais": {"C0001": "F:/a/C0001.MP4", "C0002": "F:/a/C0002.MP4"}}
    job = {"pool": {"tipo": "refs", "takes": [{"src": "C0001", "in": 1.0}]}}
    pool = livre.pool_de_job(job, manifest=manifest)
    assert len(pool) == 1 and pool[0]["src"] == "C0001"


def test_pool_de_job_ref_v2_usa_original_e_frame_exatos():
    from brain.editar import livre
    manifest = {
        "sequencia": {"fps": 59.94},
        "takes": [
            {"src": "C0001", "in": 1.01, "out": 2.0, "pilha": "ouro"},
            {"src": "C0001", "in": 1.04, "out": 2.2, "pilha": "ouro"},
        ],
        "originais": {"C0001": "F:/a/C0001.MP4"},
    }
    job = {"pool": {"tipo": "refs", "takes": [{
        "v": 2, "eventoId": "evento-a", "orig": "F:/a/C0001.MP4",
        "inFrame": 62, "src": "C0001",
    }]}}
    pool = livre.pool_de_job(job, manifest=manifest)
    assert len(pool) == 1 and pool[0]["in"] == 1.04


def test_pool_de_job_clips_vazio_e_pool_resolvida_vazia_nao_cai_no_ativo():
    """Laudo SOL P1: clips presente porem VAZIO = pool resolvida vazia (todos os
    eventos sumiram / nada resolveu), nunca 'tenta o ativo'. Antes, spec.get('clips')
    caia no ramo mono-evento e ressuscitava o C0001 do ativo."""
    from brain.editar import livre
    manifest = {"takes": [{"src": "C0001", "in": 1.0, "out": 3.0, "pilha": "ouro", "score": 8.0}],
                "originais": {"C0001": "F:/a/C0001.MP4"}}
    job = {"pool": {"tipo": "refs", "clips": [], "takes": [{"src": "C0001", "in": 1.0}]}}
    pool = livre.pool_de_job(job, manifest=manifest)
    assert pool == []   # vazia continua vazia; NAO ressuscita o take do ativo


def test_manifesto_sintetico_da_pool_preserva_originais_de_dois_eventos():
    from brain.editar import livre
    pool = [
        {"src": "C0001", "in": 1.0, "out": 4.0, "orig": "F:/evento-a/C0001.MP4",
         "pilha": "ouro", "score": 8.0, "grupo": 1},
        {"src": "C0001", "in": 5.0, "out": 8.0, "orig": "G:/evento-b/C0001.MP4",
         "pilha": "ouro", "score": 7.0, "grupo": 2},
    ]
    man = livre.manifesto_sintetico_da_pool(pool, {"sequencia": {"fps": 59.94}})
    assert len(man["takes"]) == 2
    assert len({t["src"] for t in man["takes"]}) == 2
    assert sorted(man["originais"].values()) == [
        "F:/evento-a/C0001.MP4", "G:/evento-b/C0001.MP4"]
    assert man["sequencia"]["fps"] == 59.94


def test_tapaburaco_refs_multi_evento_usa_pool_sem_manifesto_ativo(
        tmp_path, monkeypatch, capsys):
    from brain.editar import livre
    vistos = {}

    def planejar(pool, sel, timeline, fps, camadas=None, n_takes=1):
        vistos["originais"] = sorted(t["orig"] for t in pool)
        return ([{"t": 1.0, "orig": vistos["originais"][0], "in": 1.0,
                  "out": 2.0, "nome": "C0001", "track": 0, "vao": 0}],
                [{"t0": 1.0, "t1": 3.0, "dur": 2.0, "track": 0,
                  "n": 1, "batida": None, "ocupados": 0}])

    monkeypatch.setattr(livre, "tapaburaco_selecao", planejar)
    job = {
        "pool": {"tipo": "refs", "clips": [
            {"src": "C0001", "in": 1, "out": 4, "orig": "F:/evento-a/C0001.MP4", "pilha": "ouro"},
            {"src": "C0001", "in": 5, "out": 8, "orig": "G:/evento-b/C0001.MP4", "pilha": "ouro"},
        ]},
        "timeline": {"video": [
            {"track": 0, "path": "F:/vizinho/A.MP4", "start": 0, "end": 1,
             "selecionado": True},
            {"track": 0, "path": "F:/vizinho/B.MP4", "start": 3, "end": 4,
             "selecionado": True},
        ]},
        "regiao": [0, 4],
    }
    job_path = tmp_path / "job.json"
    job_path.write_text(json.dumps(job), encoding="utf-8")
    assert livre.main(["--acao", "tapaburaco", "--job", str(job_path)]) == 0
    assert vistos["originais"] == ["F:/evento-a/C0001.MP4", "G:/evento-b/C0001.MP4"]
    assert '"n": 1' in capsys.readouterr().out


def test_tapaburaco_pool_resolvida_vazia_avisa_e_nao_usa_ativo(
        tmp_path, monkeypatch, capsys):
    from brain.editar import livre
    manifest = tmp_path / "ativo.json"
    manifest.write_text(json.dumps({"takes": [
        {"src": "ATIVO", "in": 0, "out": 5, "pilha": "ouro"}
    ], "originais": {"ATIVO": "F:/ativo.MP4"}}), encoding="utf-8")
    job = {"manifest": str(manifest), "pool": {"tipo": "refs", "clips": []},
           "timeline": {"video": [
               {"track": 0, "path": "A", "start": 0, "end": 1,
                "selecionado": True},
               {"track": 0, "path": "B", "start": 3, "end": 4,
                "selecionado": True}]}, "regiao": [0, 4]}
    job_path = tmp_path / "job-vazio.json"
    job_path.write_text(json.dumps(job), encoding="utf-8")
    monkeypatch.setattr(livre, "tapaburaco_selecao",
                        lambda *a, **k: (_ for _ in ()).throw(AssertionError("nao deve usar ativo")))
    assert livre.main(["--acao", "tapaburaco", "--job", str(job_path)]) == 0
    out = capsys.readouterr().out
    assert "AVISO pool vazia" in out and '"n": 0' in out
