# -*- coding: utf-8 -*-
"""Aplicador puro da camada de fala sobre montagens de qualquer receita."""
from __future__ import annotations

from brain.editar.audio_acabamento import (
    _cfg_ducking,
    gerar_keyframes,
    mesclar_blocos,
)
from brain.editar.fala_janelas import (
    _merge_intervalos,
    _tempo_coberto,
    janelas_fala,
    segmentar_fala,
)
from brain.editar.roteiro_fala import dentro_do_teto, runs_mantidos


def _frame(segundos, fps):
    return int(round(float(segundos) * fps))


def _segundos(frame, fps):
    return frame / fps


def _beat_em(t, janelas_grade, beat_padrao):
    """Beat da grade que cobre o instante t; sem janela cobrindo, o padrão."""
    for janela in janelas_grade or []:
        if (float(janela["inicio"]) - 1e-6 <= float(t) <=
                float(janela["fim"]) + 1e-6):
            return float(janela["beat"])
    return beat_padrao


def _track_dedicada(clips):
    """Reserva a primeira faixa após todas as faixas da montagem base.

    O índice é lógico e único na lista de clips: ``max(track) + 1``. Assim a
    fala não divide faixa com nenhum vídeo da receita; o adaptador transforma
    todo clip ``audio='fala'`` na trilha de áudio dedicada correspondente.
    """
    tracks = [int(clip.get("track", 0) or 0) for clip in clips]
    return max(tracks, default=-1) + 1


def _limites_musica(musica):
    musica = musica or {}
    inicio = musica.get("offset_timeline")
    if inicio is None:
        inicio = musica.get("start")

    fim = musica.get("fim_timeline")
    if fim is None:
        fim = musica.get("end")
    if fim is None and musica.get("dur_s") is not None:
        fim = float(inicio or 0.0) + float(musica["dur_s"])

    return (float(inicio) if inicio is not None else None,
            float(fim) if fim is not None else None)


def _config_ducking(perfil):
    perfil = perfil or {}
    ajustes = perfil.get("ducking") if isinstance(perfil, dict) else None
    if ajustes is None:
        ajustes = perfil
    return _cfg_ducking({"config": {"ducking": ajustes}})


def _clip_fala(bloco, segmento, start_f, track, fps, take_id):
    in_f = _frame(segmento["in"], fps)
    out_f = max(in_f + 1, _frame(segmento["out"], fps))
    dur_f = out_f - in_f
    src = bloco["src"]
    return {
        "orig": src,
        "in": _segundos(in_f, fps),
        "out": _segundos(out_f, fps),
        "start": _segundos(start_f, fps),
        "end": _segundos(start_f + dur_f, fps),
        "dur_timeline_s": _segundos(dur_f, fps),
        "_start_f": start_f,
        "_dur_f": dur_f,
        "track": track,
        "audio": "fala",
        "take_id": take_id,
        "movimento": "fala",
        "ritmo": None,
    }


def aplicar_fala(clips, roteiro, *, musica, fps, beat, ancora=0.0, perfil=None,
                 janelas_grade=None):
    """Sobrepõe a fala do ``roteiro`` a uma montagem de qualquer receita.

    A montagem recebida nunca é alterada. Cada bloco sem ``destino`` emenda no
    anterior; um ``destino`` explícito reancora o bloco em ``ancora + destino``.
    Todos os limites de mídia e timeline são quantizados uma única vez em
    frames, evitando deriva e microgaps.
    """
    fps = float(fps)
    if fps <= 0:
        raise ValueError("fps precisa ser maior que zero")

    base = list(clips)
    track = _track_dedicada(base)
    ancora_f = _frame(ancora, fps)
    cursor_f = ancora_f
    falas = []
    zonas_fala = []
    avisos = []

    if not dentro_do_teto(roteiro):
        avisos.append(
            "A fala ultrapassa o teto escolhido; foi aplicada inteira para "
            "não cortar conteúdo.")

    for bloco in roteiro["blocos"]:
        if bloco.get("destino") is not None:
            cursor_f = ancora_f + _frame(bloco["destino"], fps)
        # Resolve a grade quando a posição deste bloco na timeline já é conhecida.
        # A fala continua verbatim: o beat não altera a duração das palavras.
        beat_bloco = _beat_em(_segundos(cursor_f, fps), janelas_grade, beat)

        # Um segmento por RUN mantido: palavra riscada (``fora``) é tempo
        # EXCLUÍDO do áudio; os runs se encostam (o cursor só anda o que ficou).
        # Sem risco, ``runs_mantidos`` devolve um run só → saída idêntica a hoje.
        runs = runs_mantidos(bloco)
        base_id = f"fala:{bloco['src']}#{bloco['in_s']}"
        for idx_run, run in enumerate(runs):
            take = {
                "src": bloco["src"],
                "orig": bloco["src"],
                "in": float(run["in_s"]),
                "out": float(run["out_s"]),
            }
            take_id = base_id if len(runs) == 1 else f"{base_id}~{idx_run}"
            # O roteiro já traz o corte word-level. Sem VAD adicional, a API
            # nativa devolve o take intacto; manter esta passagem preserva o
            # mesmo caminho de segmentação usado pelo institucional.
            for segmento in segmentar_fala(take, None):
                clip = _clip_fala(bloco, segmento, cursor_f, track, fps, take_id)
                falas.append(clip)
                zonas_fala.append([clip["start"], clip["end"]])
                cursor_f += clip["_dur_f"]

    cfg = _config_ducking(perfil)
    platos = mesclar_blocos(zonas_fala, cfg["merge_gap"])
    musica_ini, musica_fim = _limites_musica(musica)
    ducking = gerar_keyframes(
        platos,
        cfg["reducao_db"],
        cfg["rampa_antes"],
        cfg["overshoot"],
        cfg["subida"],
        t_min=musica_ini,
        t_max=musica_fim,
    )

    # ``beat_bloco`` entra no contrato desde já para as próximas extensões
    # editoriais; hoje a fala não é retimada para preservar o verbatim.
    _ = beat_bloco if roteiro["blocos"] else beat
    return {
        "clips": base + falas,
        "ducking": ducking,
        "zonas_fala": zonas_fala,
        "avisos": avisos,
    }


def _alvo_expor_fala(perfil):
    """Lê a exposição da receita sem transformar 30% em regra fixa."""
    perfil = perfil if isinstance(perfil, dict) else {}
    fontes = [perfil]
    for chave in ("perfil", "fala", "speech"):
        if isinstance(perfil.get(chave), dict):
            fontes.append(perfil[chave])
    valor = None
    for fonte in fontes:
        for chave in ("alvo_expor_fala", "alvo_expor", "exposicao"):
            if fonte.get(chave) is not None:
                valor = fonte[chave]
                break
        if valor is not None:
            break
    try:
        valor = float(valor if valor is not None else 0.35)
    except (TypeError, ValueError):
        valor = 0.35
    return min(0.85, max(0.10, valor))


def _subtrair_intervalos(base, remover):
    """Partes da fala que continuam visíveis depois da cobertura."""
    saida = []
    for inicio, fim in _merge_intervalos(base):
        cursor = inicio
        for ri, rf in _merge_intervalos(remover):
            if rf <= cursor or ri >= fim:
                continue
            if ri > cursor:
                saida.append([cursor, min(ri, fim)])
            cursor = max(cursor, rf)
            if cursor >= fim:
                break
        if cursor < fim:
            saida.append([cursor, fim])
    return _merge_intervalos(saida)


def _recortar_receita(clips, cobertura, track, fps):
    """Recorta a montagem da receita nas janelas, sem criar mídia nem áudio."""
    saida = []
    for janela_inicio, janela_fim in cobertura:
        for clip in clips or []:
            if not isinstance(clip, dict) or not clip.get("orig"):
                continue
            try:
                clip_inicio = float(clip["start"])
                clip_fim = float(clip["end"])
                fonte_in = float(clip["in"])
                fonte_out = float(clip["out"])
            except (KeyError, TypeError, ValueError):
                continue
            inicio = max(janela_inicio, clip_inicio)
            fim = min(janela_fim, clip_fim)
            if fim <= inicio or clip_fim <= clip_inicio or fonte_out <= fonte_in:
                continue
            taxa = (fonte_out - fonte_in) / (clip_fim - clip_inicio)
            novo = dict(clip)
            novo.update({
                "in": fonte_in + (inicio - clip_inicio) * taxa,
                "out": fonte_in + (fim - clip_inicio) * taxa,
                "start": inicio,
                "end": fim,
                "dur_timeline_s": fim - inicio,
                "_start_f": int(round(inicio * fps)),
                "_dur_f": max(1, int(round((fim - inicio) * fps))),
                "track": int(track),
                "audio": "nenhum",
            })
            saida.append(novo)
    saida.sort(key=lambda c: (float(c["start"]), str(c.get("orig") or "")))
    return saida


def planejar_fala_existente(clips, camada, *, beat, perfil=None,
                            janelas_grade=None):
    """Transforma uma receita completa em B-roll sobre fala manual existente.

    A ``camada`` só serve de mapa: os TrackItems de fala não entram na saída.
    Assim o aplicador pode plantar exclusivamente vídeo na primeira faixa acima
    da pessoa, preservando os cortes e o áudio que o editor já deixou prontos.
    """
    if not isinstance(camada, dict) or camada.get("mode") != "existingTimeline":
        raise ValueError("a origem precisa ser a fala selecionada na timeline")
    if camada.get("status") != "ready" or not isinstance(camada.get("transcript"), dict):
        raise ValueError("a fala selecionada precisa estar transcrita e adotada")
    cortes = camada.get("cuts") or []
    if not cortes:
        raise ValueError("a fala selecionada não tem cortes")
    try:
        fps = float(camada.get("fps") or 0.0)
        zonas_fala = _merge_intervalos([
            [float(c["timelineStart"]), float(c["timelineEnd"])] for c in cortes
        ])
    except (KeyError, TypeError, ValueError):
        raise ValueError("os tempos da fala selecionada são inválidos")
    if fps <= 0 or not zonas_fala:
        raise ValueError("os tempos da fala selecionada são inválidos")

    alvo_expor = _alvo_expor_fala(perfil)
    emendas = [float(e["at"]) for e in (camada.get("seams") or [])
               if isinstance(e, dict) and e.get("required") is not False and
               e.get("at") is not None]
    cobertura = []
    for inicio, fim in zonas_fala:
        internas = [e for e in emendas if inicio < e < fim]
        # Se a zona cruza uma fronteira, a grade é escolhida pelo início da zona.
        beat_zona = _beat_em(inicio, janelas_grade, beat)
        cobertura.extend(janelas_fala(
            inicio, fim, internas, float(beat_zona), alvo_expor=alvo_expor,
            offset=0.0, meia=max(float(beat_zona) / 2.0, 1.0 / fps)))
    # Uma emenda na borda entre dois blocos separados também é obrigatória. A
    # cobertura fica limitada às zonas de fala para não tocar vídeo alheio.
    for emenda in emendas:
        for inicio, fim in zonas_fala:
            a, b = max(inicio, emenda - 0.5), min(fim, emenda + 1.0)
            if b > a:
                cobertura.append([a, b])
    cobertura = _merge_intervalos(cobertura)
    for emenda in emendas:
        if any(inicio <= emenda <= fim for inicio, fim in zonas_fala) and not any(
                inicio <= emenda <= fim for inicio, fim in cobertura):
            raise ValueError("uma emenda manual ficou sem cobertura obrigatória")

    track = max(int(c.get("videoTrack") or 0) for c in cortes) + 1
    broll = _recortar_receita(clips, cobertura, track, fps)
    tolerancia = 1.0 / fps
    for inicio, fim in cobertura:
        if _tempo_coberto([[c["start"], c["end"]] for c in broll], inicio, fim) < \
                (fim - inicio) - tolerancia:
            raise ValueError("a receita não cobre toda a fala selecionada")

    expostas = _subtrair_intervalos(zonas_fala, cobertura)
    dur_fala = sum(fim - inicio for inicio, fim in zonas_fala)
    dur_exposta = sum(fim - inicio for inicio, fim in expostas)
    return {
        "applicationMode": "speechOverlay",
        "sequenceId": str(camada.get("sequenceId") or ""),
        "targetVideoTrack": track,
        "clips": broll,
        "zonas_fala": zonas_fala,
        "zonas_cobertura": cobertura,
        "zonas_expostas": expostas,
        "emendas_obrigatorias": emendas,
        "alvo_expor_fala": alvo_expor,
        "exposicao_real": dur_exposta / dur_fala if dur_fala > 0 else 0.0,
    }


def cobertura_mista(clips, zonas_fala, *, beat, perfil=None,
                    janelas_grade=None):
    """Cobre uma fala já montada; o caminho de fala nova segue bloqueado."""
    if isinstance(zonas_fala, dict) and zonas_fala.get("mode") == "existingTimeline":
        return planejar_fala_existente(
            clips, zonas_fala, beat=beat, perfil=perfil,
            janelas_grade=janelas_grade)
    raise NotImplementedError("cobertura mista ainda não faz parte do núcleo seguro")


def desaceleracao(clips, zonas_fala, *, fps, beat, perfil=None):
    """Extensão futura: reduzir a densidade de cortes durante a fala."""
    raise NotImplementedError("desaceleração ainda não faz parte do núcleo seguro")


def anti_drop(roteiro, *, musica, fps, ancora=0.0, perfil=None):
    """Extensão futura: afastar destinos dos picos musicais com aviso explícito."""
    raise NotImplementedError("anti-drop ainda não faz parte do núcleo seguro")
