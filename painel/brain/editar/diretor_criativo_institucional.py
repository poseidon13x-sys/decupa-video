# -*- coding: utf-8 -*-
"""Institucional no MOTOR CRIATIVO (Motor Unificado, fase 3, spec 2026-07-16).

Esqueleto do institucional clássico (falas V1 + janelas + respiros + fecho)
com o PREENCHIMENTO do Diretor Criativo. Ducking/acabamento de áudio ficam
fora do motor (decisão do editor, 16/jul)."""
from __future__ import annotations

import copy
import random
from typing import Any

from brain.diretor_criativo import gramatica, partitura
from brain.editar import diretor_criativo_adapter as DC
from brain.editar.fala_janelas import janelas_fala, segmentar_fala


def musica_recortada(musica: dict[str, Any], ini_s: float,
                     fim_s: float) -> dict[str, Any]:
    """Recorte [ini,fim) da música em coords de ARQUIVO preservando o grid:
    bpm igual, fase re-referenciada, drops/seções/fills/onsets deslocados e
    clampados (o que cai fora do recorte simplesmente sai)."""
    m = copy.deepcopy(musica)
    dur = max(0.0, float(fim_s) - float(ini_s))
    periodo = 60.0 / float(m["bpm"])
    fase = float(m.get("fase_s") or 0.0)
    m["fase_s"] = ((fase - float(ini_s)) % periodo + periodo) % periodo
    m["dur_s"] = dur

    def _d(t: float) -> float:
        return round(float(t) - float(ini_s), 6)

    def _t_de(item: Any) -> float:
        # o formato real usa NÚMEROS ([69.613]); o rico usa dicts {'t': ..}
        return float(item["t"]) if isinstance(item, dict) else float(item)

    def _desloca(item: Any) -> Any:
        return dict(item, t=_d(item["t"])) if isinstance(item, dict) else _d(item)

    m["drops"] = [_desloca(d) for d in (m.get("drops") or [])
                  if ini_s <= _t_de(d) < fim_s]
    if m.get("drop_s") is not None:
        ds = float(m["drop_s"])
        m["drop_s"] = _d(ds) if ini_s <= ds < fim_s else None
    secoes = {}
    for nome, faixa in (m.get("secoes") or {}).items():
        a2 = max(float(faixa[0]), float(ini_s))
        b2 = min(float(faixa[1]), float(fim_s))
        if b2 - a2 > 1e-6:
            secoes[nome] = [_d(a2), _d(b2)]
    m["secoes"] = secoes
    m["fills"] = [_desloca(f) for f in (m.get("fills") or [])
                  if ini_s <= _t_de(f) < fim_s]
    if m.get("onsets_harmonicos"):
        ons = []
        for o in m["onsets_harmonicos"]:
            t = float(o["t"]) if isinstance(o, dict) else float(o)
            if ini_s <= t < fim_s:
                ons.append(dict(o, t=_d(t)) if isinstance(o, dict) else _d(t))
        m["onsets_harmonicos"] = ons
    return m


def executar_institucional(contexto, receita, *, seed=0, ousadia=0.5,
                           aceitar_optical_flow=False):
    """Institucional com fala âncora (esqueleto clássico) e B-roll criativo.

    Falas VERBATIM em track 0 (audio='fala'); micro-cobertura sobre fala =
    cortes de ~1 batida no _Estoque (calmos por construção; regra de
    convivência do spec §5); trechos longos sem fala (respiros de corpo +
    fecho) = partitura criativa sobre a música RECORTADA. Um consumo único
    atravessa tudo."""
    if not contexto.get("falapool"):
        raise DC.AdaptacaoInviavel("institucional sem fala ouro; use o legado")
    adaptado = DC.adaptar_contexto_atual(contexto, receita,
                                         permitir_institucional=True)
    seq = adaptado["seq"]
    fps = float(seq["fps"])
    cam = adaptado["camada"]
    musica = adaptado["musica"]
    beat = 60.0 / float(musica["bpm"])
    ancora = float((cam.get("musica") or {}).get("offset_timeline")
                   or cam.get("primeiraBatida") or 0.0)
    dur_musica = float(musica["dur_s"])
    perfil = contexto.get("perfil") or {}
    alvo_expor = float(perfil.get("alvo_expor_fala", 0.35))
    rng = random.Random(seed)
    limiares = gramatica.limiares_padrao()
    estoque = partitura._Estoque(adaptado["takes"], rng)
    vads = contexto.get("vads_fala") or {}

    clips, eventos_ritmo, partituras, zonas_fala = [], [], [], []
    t = 0.0                                   # cursor relativo à âncora
    corpo_s = 16.0 * beat

    def _clip_fala(take_dict, t0):
        dur = float(take_dict["out"]) - float(take_dict["in"])
        return {"orig": take_dict.get("orig") or take_dict["src"],
                "in": float(take_dict["in"]), "out": float(take_dict["out"]),
                "start": ancora + t0, "end": ancora + t0 + dur,
                "dur_timeline_s": dur, "track": 0, "audio": "fala",
                "take_id": f"fala:{take_dict['src']}#{take_dict['in']}",
                "movimento": "fala", "ritmo": None}

    def _poe_fala(take_dict, t0):
        """Fala segmentada (pausas cortadas) contígua a partir de t0.
        Retorna (t_fim, emendas)."""
        segs = segmentar_fala(take_dict, vads.get(take_dict.get("src")))
        emendas, cur = [], t0
        for k, s in enumerate(segs):
            c = _clip_fala(s, cur)
            clips.append(c)
            cur += c["dur_timeline_s"]
            if k < len(segs) - 1:
                emendas.append(cur)
        return cur, emendas

    def _micro_cobertura(a, b):
        """Cortes de ~1 batida sobre a fala (track 1), no estoque compartilhado.
        Só 'corte' — calmo por construção (regra de convivência do spec)."""
        cur = a
        while cur < b - 0.15:
            d = min(beat, b - cur)
            take = estoque.pegar("corte", limiares, aceitar_optical_flow,
                                 {"em_burst": False, "protegido": True,
                                  "hero": False, "drop": False},
                                 dur_timeline_s=d)
            if take is None:
                break
            mov = gramatica.instanciar("corte", limiares)
            in_s, out_s = gramatica.fatiar(take, d, mov, limiares)
            clips.append({"orig": take.src, "in": in_s, "out": out_s,
                          "start": ancora + cur, "end": ancora + cur + d,
                          "dur_timeline_s": d, "track": 1, "audio": "nenhum",
                          "take_id": take.id, "movimento": "corte",
                          "ritmo": None})
            cur += d

    def _corpo_criativo(a, b):
        """Trecho longo sem fala: partitura criativa sobre o recorte da música."""
        if b - a < 2.0 * beat:
            return
        livres = [tk for tk in adaptado["takes"] if tk.id not in estoque.usados]
        if not livres:
            return
        rec = musica_recortada(musica, a, b)
        plano = partitura.gerar_partitura(
            adaptado["receita"], rec, livres,
            seed=seed + int(a * 7) + 13, ousadia=ousadia,
            aceitar_optical_flow=aceitar_optical_flow)
        cam_rec = dict(cam, musica=dict(cam.get("musica") or {},
                                        offset_timeline=ancora + a))
        contrato = DC.partitura_para_contrato_atual(plano, livres, cam_rec,
                                                    track=0, fps=fps)
        for ev in plano.get("eventos") or []:
            estoque.usados.add(ev["take_id"])
        clips.extend(contrato["clips"])
        for ev in contrato["eventos_ritmo"]:
            eventos_ritmo.append(dict(ev, id=f"ritmo_{len(eventos_ritmo)}"))
        partituras.append(plano)

    falas = list(contexto["falapool"])
    for j, fala in enumerate(falas):
        if j > 0:
            fim_corpo = t + corpo_s
            _corpo_criativo(t, fim_corpo)
            t = fim_corpo
        f_ini = t
        t, emendas = _poe_fala(fala, t)
        zonas_fala.append([ancora + f_ini, ancora + t])
        cobrir = janelas_fala(f_ini, t, emendas, beat, alvo_expor=alvo_expor)
        for a, b in cobrir:
            _micro_cobertura(a, b)
    if t < dur_musica - 0.5:                  # fecho: batida pura até o fim
        _corpo_criativo(t, dur_musica)
        t = dur_musica

    if not clips:
        raise DC.AdaptacaoInviavel("institucional criativo nao produziu clipes")
    eventos_abs = []
    for p in partituras:
        eventos_abs.extend(p.get("eventos") or [])
    return {"schema_version": DC.SCHEMA_VERSION, "motor": "diretor_criativo",
            "fallback": False, "fps": seq["fps"], "clips": clips,
            "eventos_ritmo": eventos_ritmo,
            "partitura": {"eventos": eventos_abs,
                          "meta": {"institucional": True,
                                   "falas": len(falas),
                                   "blocos": [p.get("meta") for p in partituras]}},
            "meta": {"adaptacao": adaptado["info_adaptacao"],
                     "video_only": False, "audio": "fala",
                     "zonas_fala": zonas_fala, "sfx": False}}
