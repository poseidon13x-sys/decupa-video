# -*- coding: utf-8 -*-
from __future__ import annotations

import json
import subprocess
import sys
import xml.etree.ElementTree as ET

import pytest

from brain.diretor_criativo import esquema
from brain.editar import diretor as D
from brain.editar import montador as M


def _receita():
    fonte = "sintetico de integracao"
    return {
        "tipo": "teste", "fonte": fonte,
        "duracoes": esquema.bloco(
            fonte, mediana_s=0.6, p10_s=0.2, p90_s=1.5,
            mediana_beats=1.0, p10_beats=0.5, p90_beats=2.0, cv=0.8),
        "repeticao": esquema.bloco(
            fonte, run_max=2, taxa_pares_similares=0.2, tolerancia_frac=0.15),
        "bursts": esquema.bloco(
            fonte, n=1, taxa_por_min=1, frac_em_fill=0.4, limiar_run=3),
        "heroes": esquema.bloco(
            fonte, n=1, taxa_por_min=1, frac_no_drop=0.3),
        "arco": esquema.bloco(
            fonte, densidade_por_terco_cpm=[30, 40, 30],
            densidade_por_secao_cpm={"pre_drop": 30, "drop": 40, "fade": 25}),
        "microtiming": esquema.bloco(
            fonte, frac_no_grid=1.0, frac_antecipado=0.0, frac_atrasado=0.0,
            offset_ms_p50=0, offset_ms_abs_p50=0, offset_ms_p10=0,
            offset_ms_p90=0, limiar_grid_ms=40),
        "respiros": esquema.bloco(
            fonte, n_pos_burst=1, frac_burst_seguido=0.5,
            dur_mediana_s=1.2, limiar_dur_rel=1.5),
        "slowmo": {"status": "nao_medido", "fonte": fonte},
    }


def _pool(n=12):
    return [{
        "src": f"P{i}", "orig": f"F:/P{i}.MOV", "in": 0.0, "out": 6.0,
        "score": float(i), "nome": f"P{i}", "tier": 0,
        "fps_origem": 60, "mag_media": 0.8, "peak_frac": 0.5,
        "direcao": "direita" if i % 3 else "esquerda",
        "movimento": "pan", "mov_intensidade": "media",
        "enq": "medio" if i % 2 else "aberto", "conteudo": f"tema-{i % 3}",
        "ocupacao": "media", "pos_sujeito": [0.25 + 0.04 * (i % 8), 0.5],
        "tema": f"tema-{i % 3}", "sujeito": f"pessoa {i}", "gente": True,
    } for i in range(n)]


def _cam(cid="c1", inicio=2.0, dur=6.0):
    return {
        "id": cid, "bpm": 120, "primeiraBatida": inicio,
        "duracaoModo": "musica", "fonteAudio": f"F:/{cid}.wav",
        "musica": {
            "dur_s": dur, "offset_timeline": inicio, "drop_s": 3.0,
            "secoes": {"pre_drop": [0, 3], "drop": [3, 5], "fade": [5, dur]},
            "fills": [],
        },
    }


def _ctx(tmp_path, *, motor=True, receita=True, camadas=None):
    pool = _pool()
    return {
        "modo": "batida", "camadas": camadas or [_cam()],
        "perfil": M.carregar_perfil({}),
        "seq": {"fps": 30.0, "w": 1920, "h": 1080},
        "pool": pool, "falapool": [], "vads_fala": {},
        "resolucoes": {t["orig"]: [3840, 2160] for t in pool},
        "pasta": str(tmp_path), "generativo": False,
        "efeitos_on": False, "efeitos_permitidos": [], "so_fills": False,
        "motor_criativo": motor,
        "receita_criativa": _receita() if receita else None,
        "receita_criativa_erro": None if receita else "receita ausente",
        "ousadia_criativa": 0.5, "ajustes_legado_ativos": False,
    }


def _cfg():
    return {"estilo": "padrao", "seed": 101, "narrativa": "arco",
            "estrategia": "arco", "rotulo": "teste"}


def test_curadoria_criativa_usa_subtakes_ouro_distintos_quando_receita_exige():
    pool = []
    for arquivo in range(4):
        for trecho in range(6):
            pool.append({
                "src": f"P{arquivo}",
                "orig": f"F:/P{arquivo}.MOV",
                "in": float(trecho * 2),
                "out": float(trecho * 2 + 1.5),
                "score": float(100 - trecho),
                "tier": 0,
                "cena_uid": f"cena-{arquivo}-{trecho}",
            })

    legado = D.montar_elenco(
        pool, 20.0, {"cortes_por_min": 41, "gap_cena": 2})
    criativo = D.montar_elenco(
        pool, 20.0, {"cortes_por_min": 41, "gap_cena": 2},
        alvo_cpm=120.0)

    assert len(legado) == 4
    assert len(criativo) == len(pool)
    assert len({(t["orig"], t["in"], t["out"]) for t in criativo}) == len(criativo)


def test_pool_atual_preserva_sinais_para_o_adapter():
    man = {"originais_dir": "F:/", "resolucoes": {}, "takes": [{
        "src": "P1", "in": 0, "out": 2, "score": 1, "pilha": "ouro",
        "mov": {"mag_media": 3.2}, "motion_type": "pan", "direcao": "direita",
        "mov_intensidade": "alta", "framing": "medio", "tema": "pessoas",
        "ocupacao": "cheio", "pos_sujeito": [0.4, 0.5], "fps_origem": 60,
    }]}
    pool, _ = D.pool_movimento(man)
    assert pool[0]["mag_media"] == 3.2 and pool[0]["movimento"] == "pan"
    assert pool[0]["direcao"] == "direita" and pool[0]["enq"] == "medio"
    assert pool[0]["pos_sujeito"] == [0.4, 0.5]


def test_pool_e_adapter_preservam_fps_legado_e_gente_numerica():
    man = {"originais_dir": "F:/", "resolucoes": {}, "takes": [{
        "src": "P1", "in": 0, "out": 2, "score": 1, "pilha": "ouro",
        "fps": 59.94, "gente": 1,
    }]}
    pool, _ = D.pool_movimento(man)
    takes, _ = D.DC.takes_do_pool_atual(pool)
    assert pool[0]["fps_origem"] == 59.94
    assert takes[0].fps_origem == 59.94 and takes[0].gente is True


def test_cli_expoe_opt_in_sem_mudar_default():
    proc = subprocess.run(
        [sys.executable, D.__file__, "--help"], capture_output=True,
        text=True, encoding="utf-8", errors="replace", check=True)
    assert "--motor-criativo" in proc.stdout
    assert "--receita-criativa" in proc.stdout
    assert "default: 0/legado" in proc.stdout


def test_opt_in_avancado_gera_contrato_completo_video_only(tmp_path):
    resumo = D.rodar_opcao("A", _cfg(), _ctx(tmp_path))
    assert resumo["motor"] == "diretor_criativo" and resumo["fallback"] is False
    assert resumo["dur_s"] <= 6.0 + 1 / 30.0
    for sufixo in (".xml", "_clips.json", "_efeitos.json",
                   "_partitura.json", "_ritmo.json"):
        assert (tmp_path / f"RASCUNHO_A{sufixo}").exists()

    clips = json.load(open(tmp_path / "RASCUNHO_A_clips.json", encoding="utf-8"))
    assert clips["motor"] == "diretor_criativo" and clips["clips"]
    assert all(c["audio"] == "nenhum" for c in clips["clips"])
    assert all("ritmo" in c for c in clips["clips"])

    ritmo = json.load(open(tmp_path / "RASCUNHO_A_ritmo.json", encoding="utf-8"))
    assert ritmo["aplicado"] is False and ritmo["meta"]["video_only"] is True
    for evento in ritmo["eventos"]:
        assert evento["params"]["reverso"] is False
        assert evento["params"]["boomerang"] is False
        assert evento["tipo"] in ("slowmo_constante", "speed_ramp_linear")
        clip = next(c for c in clips["clips"]
                    if c["take_id"] == evento["alvo"]["take_id"]
                    and c["start"] == evento["alvo"]["start"])
        assert clip["ritmo"] == evento["params"]

    root = ET.parse(tmp_path / "RASCUNHO_A.xml").getroot()
    audios = root.findall(".//media/audio/track/clipitem")
    assert len(audios) == 1 and audios[0].findtext("name") == "c1.wav"


def test_opt_in_avancado_honra_roteiro_de_fala_configurado(tmp_path):
    ctx = _ctx(tmp_path)
    ctx["roteiro_fala"] = {
        "teto_s": 3.0,
        "blocos": [{
            "src": "F:/FALA.MOV", "in_s": 1.0, "out_s": 2.0,
            "texto": "fala teste", "palavras": [], "destino": 0.5,
        }],
        "favoritos": [],
    }

    resumo = D.rodar_opcao("A", _cfg(), ctx)
    dados = json.loads((tmp_path / "RASCUNHO_A_clips.json")
                       .read_text(encoding="utf-8"))
    falas = [clip for clip in dados["clips"] if clip["audio"] == "fala"]

    assert resumo["motor"] == "diretor_criativo" and resumo["fallback"] is False
    assert len(falas) == 1
    assert falas[0]["start"] == pytest.approx(2.5)
    assert dados["zonas_fala"] == [[2.5, 3.5]]
    assert dados["ducking"]


def test_default_continua_legado_mesmo_com_receita_disponivel(tmp_path, monkeypatch):
    ctx = _ctx(tmp_path, motor=False)
    monkeypatch.setattr(D, "_rodar_opcao_criativo",
                        lambda *_: (_ for _ in ()).throw(AssertionError("nao chamar")))
    resumo = D.rodar_opcao("A", _cfg(), ctx)
    assert "motor" not in resumo
    assert (tmp_path / "RASCUNHO_A.xml").exists()


def test_sem_receita_recusa_sem_criar_alternativa_legada(tmp_path):
    with pytest.raises(SystemExit, match="Não usei outro motor"):
        D.rodar_opcao("A", _cfg(), _ctx(tmp_path, receita=False))
    assert not list(tmp_path.glob("RASCUNHO_A*"))


def test_multibpm_sai_pelo_criativo_com_blocos_e_consumo_unico(tmp_path):
    """Motor Unificado F2 (spec 2026-07-16): multi-BPM deixou de cair no legado —
    cada regiao vira um bloco do Criativo e o consumo de takes atravessa tudo."""
    # Esta prova isola o encadeamento multi-BPM; escassez sem consentimento é
    # recusada por contrato e fica coberta na suíte de footage do R2-08.
    ctx = _ctx(tmp_path, camadas=[_cam("c1", 1.0, 5.0), _cam("c2", 20.0, 1.0)])
    resumo = D.rodar_opcao("A", _cfg(), ctx)
    assert resumo["motor"] == "diretor_criativo" and resumo["fallback"] is False
    dados = json.loads((tmp_path / "RASCUNHO_A_clips.json")
                       .read_text(encoding="utf-8"))
    clips = dados["clips"]
    ids = [c["take_id"] for c in clips]
    assert len(ids) == len(set(ids)), "take repetiu entre regioes"
    assert [c for c in clips if c["start"] >= 19.5], "regiao 2 sem clipes"
    partitura = json.loads((tmp_path / "RASCUNHO_A_partitura.json")
                           .read_text(encoding="utf-8"))
    assert partitura["meta"].get("multibpm") is True
    assert len(partitura["meta"]["blocos"]) == 2


def test_excecao_do_motor_novo_recusa_sem_criar_alternativa_legada(
        tmp_path, monkeypatch):
    ctx = _ctx(tmp_path)
    monkeypatch.setattr(D.DC, "executar", lambda *_args, **_kwargs:
                        (_ for _ in ()).throw(RuntimeError("falha simulada")))
    with pytest.raises(SystemExit, match="Não usei outro motor") as exc:
        D.rodar_opcao("A", _cfg(), ctx)
    assert "falha simulada" in str(exc.value)
    assert not list(tmp_path.glob("RASCUNHO_A*"))


def test_generativo_sem_servico_recusa_em_vez_de_seguir_deterministico(monkeypatch):
    monkeypatch.setattr(
        D, "_key", lambda: (_ for _ in ()).throw(RuntimeError("sem chave")))

    with pytest.raises(SystemExit, match="Não gerei outra ideia"):
        D._planos_generativos({}, ["A"], "batida")


def test_generativo_com_falha_recusa_em_vez_de_usar_plano_vazio(monkeypatch):
    monkeypatch.setattr(D, "_key", lambda: "ok")
    monkeypatch.setattr(
        D, "plano_generativo",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(RuntimeError("IA fora")))

    with pytest.raises(SystemExit, match="Não gerei outra ideia") as exc:
        D._planos_generativos({"pool": [], "camadas": []}, ["A"], "batida")
    assert "IA fora" in str(exc.value)


def test_sidecar_de_ritmo_explicita_pendencia_sem_sfx(tmp_path, monkeypatch):
    ctx = _ctx(tmp_path)
    fake = {
        "clips": [{
            "orig": "F:/P0.MOV", "in": 1.0, "out": 2.0,
            "start": 2.0, "end": 3.0, "dur_timeline_s": 1.0,
            "track": 0, "audio": "nenhum", "take_id": "P0#0",
            "movimento": "ramp",
        }],
        "eventos_ritmo": [{
            "id": "ritmo_0", "tipo": "speed_ramp_linear",
            "alvo": {"track": 0, "start": 2.0, "end": 3.0,
                     "orig": "F:/P0.MOV", "take_id": "P0#0"},
            "params": {"tipo": "speed_ramp_linear", "ponta": "out",
                       "interpolacao": "linear", "reverso": False,
                       "boomerang": False},
        }],
        "partitura": {"meta": {"dur_musica_s": 1.0}, "eventos": []},
    }
    monkeypatch.setattr(D.DC, "executar", lambda *_args, **_kwargs: fake)
    resumo = D.rodar_opcao("A", _cfg(), ctx)
    ritmo = json.load(open(tmp_path / "RASCUNHO_A_ritmo.json", encoding="utf-8"))
    assert resumo["ritmo_planejado"] == 1 and resumo["ritmo_aplicado"] == 0
    assert ritmo["eventos"][0]["params"]["ponta"] == "out"
    assert ritmo["meta"]["pendencia"]
    assert not any("sfx" in str(x).lower() for x in ritmo["eventos"])
