# -*- coding: utf-8 -*-
"""Fronteira de producao entre ``editar.diretor`` e o motor avancado.

O modulo nao altera nem importa ``diretor.py``. O chamador entrega o contexto ja
montado pelo pipeline atual e uma receita styledna valida. Se a adaptacao nao for
possivel, a rota configurada falha fechada; nunca troca o motor silenciosamente.
"""
from __future__ import annotations

import copy
import json
import math
import os
from typing import Any, Callable, Iterable

from brain.diretor_criativo import esquema, partitura
from brain.diretor_criativo.emenda import normalizar_pos_sujeito
from brain.diretor_criativo.gramatica import Take
from brain.editar import blocos_evento as BE
from brain.editar import montador as M
from brain.editar import fala_montagem as FM


SCHEMA_VERSION = 1


class AdaptacaoInviavel(RuntimeError):
    """Dados atuais insuficientes para executar o motor avancado com seguranca."""


def _numero(valor: Any) -> float | None:
    try:
        n = float(valor)
    except (TypeError, ValueError):
        return None
    return n if math.isfinite(n) else None


def _normalizar_scores(pool: list[dict[str, Any]]) -> list[float | None]:
    scores = [_numero(t.get("score")) for t in pool]
    validos = [x for x in scores if x is not None]
    if not validos:
        return scores
    lo, hi = min(validos), max(validos)
    if hi - lo <= 1e-9:
        return [0.5 if x is not None else None for x in scores]
    return [None if x is None else (x - lo) / (hi - lo) for x in scores]


def _chaves_resolucao(take: dict[str, Any]) -> set[str]:
    chaves: set[str] = set()
    for valor in (take.get("orig"), take.get("src")):
        if not valor:
            continue
        norm = str(valor).replace("\\", "/").lower()
        base = norm.rsplit("/", 1)[-1]
        stem = base.rsplit(".", 1)[0]
        chaves.update((norm, base, stem))
    return chaves


def _resolucao(take: dict[str, Any], resolucoes: dict[str, Any]
                ) -> tuple[float | None, float | None]:
    diretas = (
        _numero(take.get("src_w") or take.get("width")),
        _numero(take.get("src_h") or take.get("height")),
    )
    if diretas[0] and diretas[1]:
        return diretas
    alvos = _chaves_resolucao(take)
    for chave, valor in (resolucoes or {}).items():
        norm = str(chave).replace("\\", "/").lower()
        base = norm.rsplit("/", 1)[-1]
        stem = base.rsplit(".", 1)[0]
        if not alvos.intersection((norm, base, stem)):
            continue
        if isinstance(valor, dict):
            w = _numero(valor.get("w") or valor.get("width"))
            h = _numero(valor.get("h") or valor.get("height"))
        elif isinstance(valor, (list, tuple)) and len(valor) >= 2:
            w, h = _numero(valor[0]), _numero(valor[1])
        else:
            continue
        if w and h and w > 0 and h > 0:
            return w, h
    return None, None


def takes_do_pool_atual(
    pool: Iterable[dict[str, Any]],
    resolucoes: dict[str, Any] | None = None,
    *,
    fps_timeline: float | None = None,
) -> tuple[list[Take], dict[str, Any]]:
    """Converte o pool ja produzido pelo Diretor atual para ``gramatica.Take``."""
    brutos = [t for t in pool if isinstance(t, dict)]
    notas = _normalizar_scores(brutos)
    takes: list[Take] = []
    descartados: list[dict[str, Any]] = []
    ajustados_frame = 0
    fps_seguro = _numero(fps_timeline)
    for i, bruto in enumerate(brutos):
        ini, fim = _numero(bruto.get("in")), _numero(bruto.get("out"))
        if ini is None or fim is None or fim - ini <= 1e-3:
            descartados.append({"idx": i, "src": bruto.get("src"),
                                "motivo": "in/out invalido"})
            continue
        if fps_seguro and fps_seguro > 0:
            eps = 1e-7
            ini_f = int(math.ceil(ini * fps_seguro - eps))
            fim_f = int(math.floor(fim * fps_seguro + eps))
            if fim_f <= ini_f:
                descartados.append({"idx": i, "src": bruto.get("src"),
                                    "motivo": "janela menor que um frame"})
                continue
            ini_seguro, fim_seguro = ini_f / fps_seguro, fim_f / fps_seguro
            if abs(ini_seguro - ini) > eps or abs(fim_seguro - fim) > eps:
                ajustados_frame += 1
            ini, fim = ini_seguro, fim_seguro
        src_w, src_h = _resolucao(bruto, resolucoes or {})
        origem = bruto.get("orig") or bruto.get("src")
        take_id = str(bruto.get("id") or f"{bruto.get('src') or 'take'}#{i}")
        movimento = bruto.get("movimento") or bruto.get("mov") or bruto.get("camera")
        takes.append(Take(
            id=take_id,
            dur_s=fim - ini,
            fps_origem=_numero(bruto.get("fps_origem") or bruto.get("fps")),
            mag_media=_numero(bruto.get("mag_media")),
            peak_frac=_numero(bruto.get("peak_frac")),
            nota_juiz=notas[i],
            tema=bruto.get("tema") or bruto.get("local"),
            gente=(bool(bruto.get("gente"))
                   if isinstance(bruto.get("gente"), (bool, int)) else None),
            janela_in_s=ini,
            src=str(origem) if origem else None,
            timestamp_gravacao=_numero(bruto.get("timestamp_gravacao")),
            ts_origem=bruto.get("ts_origem"),
            src_w=src_w,
            src_h=src_h,
            direcao=bruto.get("direcao"),
            movimento=movimento,
            mov_intensidade=bruto.get("mov_intensidade") or bruto.get("movint"),
            enq=bruto.get("enq") or bruto.get("enquadramento") or bruto.get("framing"),
            conteudo=bruto.get("conteudo") or bruto.get("tema") or bruto.get("sujeito"),
            subtipo=bruto.get("subtipo"),
            ocupacao=bruto.get("ocupacao"),
            pos_sujeito=normalizar_pos_sujeito(bruto.get("pos_sujeito")),
            tier=int(_numero(bruto.get("tier")) or 0),
            cena_id=(str(bruto.get("cena_uid") or bruto.get("src") or "")
                     or None),
            extra={
                "src_legado": bruto.get("src"),
                "orig": origem,
                "grupo": bruto.get("grupo"),
                "sujeito": bruto.get("sujeito"),
                "pilha": bruto.get("pilha"),
                "subtipo": bruto.get("subtipo"),
                "evento": bruto.get("_evento") or bruto.get("evento"),
                "audio": "nenhum",
            },
        ))
    info = {
        "n_takes": len(takes),
        "n_descartados": len(descartados),
        "n_ajustados_frame": ajustados_frame,
        "descartados": descartados[:20],
        "n_com_emenda": sum(bool(t.direcao or (t.enq and t.conteudo)) for t in takes),
        "n_com_eye_trace": sum(t.pos_sujeito is not None for t in takes),
        "n_com_resolucao": sum(bool(t.src_w and t.src_h) for t in takes),
    }
    return takes, info


def _duracao_camada(camada: dict[str, Any]) -> float:
    cortes = M.cortes_da_camada(camada)
    if len(cortes) >= 2:
        # Grade de MARKERS: do 1º ao último marker, sem olhar a música.
        return max(0.0, float(cortes[-1]) - _ancora_timeline(camada))
    musica = camada.get("musica") or {}
    digitada = _numero(camada.get("duracaoValor"))
    if camada.get("duracaoModo") == "digitada" and digitada and digitada > 0:
        dur = digitada
    else:
        dur = _numero(musica.get("dur_s")) or digitada
    if dur is None or dur <= 0:
        raise AdaptacaoInviavel("camada sem duracao musical valida")
    ancora = _ancora_timeline(camada)
    grade = camada.get("grade_efetiva") or {}
    for fim in (musica.get("fim_timeline"), grade.get("fim")):
        fim = _numero(fim)
        if fim is not None and fim - ancora > 0:
            dur = min(dur, fim - ancora)
    return dur


def _musica_para_janela_local(musica: dict[str, Any]) -> dict[str, Any]:
    """Converte eventos musicais do relógio do arquivo para o recorte visível.

    O contrato legado guarda ``sourceIn/sourceOut`` e eventos como drop, fase,
    seções e fills em segundos absolutos do arquivo. A partitura, por outro
    lado, trabalha de zero até ``dur_s`` dentro do trecho escolhido. Sem esta
    conversão, um recorte iniciado em 66 s entregava ``fase_s=66`` para uma
    partitura de 25 s e o gerador não executava nem a primeira iteração.

    O painel atual grava esses eventos no relógio do arquivo sempre que entrega
    o par ``sourceIn`` + ``offset_timeline``. Dados locais precisam declarar
    ``coords=local|janela|window``; o teste por duração fica só como
    compatibilidade com produtores antigos que não gravavam o offset.
    """
    out = copy.deepcopy(musica)
    source_in = _numero(out.get("sourceIn"))
    dur = _numero(out.get("dur_s"))
    coords = str(out.get("coords") or "").strip().lower()
    if source_in is None or abs(source_in) <= 1e-9 or dur is None or dur <= 0:
        return out
    if coords in ("local", "janela", "window"):
        return out

    tempos: list[float] = []
    for chave in ("fase_s", "drop_s"):
        valor = _numero(out.get(chave))
        if valor is not None:
            tempos.append(valor)
    for valor in out.get("drops") or []:
        tempo = _numero(valor.get("t") if isinstance(valor, dict) else valor)
        if tempo is not None:
            tempos.append(tempo)
    for faixa in (out.get("secoes") or {}).values():
        if isinstance(faixa, (list, tuple)):
            tempos.extend(t for t in (_numero(v) for v in faixa) if t is not None)
    for item in out.get("fills") or []:
        tempo = _numero(item.get("t") if isinstance(item, dict) else item)
        if tempo is not None:
            tempos.append(tempo)

    absoluto = coords in ("arquivo", "source", "file")
    absoluto = absoluto or out.get("offset_timeline") is not None
    absoluto = absoluto or any(t > dur + 1e-6 for t in tempos)
    if not absoluto:
        return out

    def local(valor: Any) -> Any:
        numero = _numero(valor)
        return valor if numero is None else numero - source_in

    for chave in ("fase_s", "drop_s"):
        if out.get(chave) is not None:
            out[chave] = local(out[chave])
    if isinstance(out.get("drops"), list):
        drops = []
        for item in out["drops"]:
            if isinstance(item, dict):
                novo = copy.deepcopy(item)
                if novo.get("t") is not None:
                    novo["t"] = local(novo["t"])
                drops.append(novo)
            else:
                drops.append(local(item))
        out["drops"] = drops
    if isinstance(out.get("secoes"), dict):
        out["secoes"] = {
            nome: ([local(v) for v in faixa]
                   if isinstance(faixa, (list, tuple)) else faixa)
            for nome, faixa in out["secoes"].items()
        }
    if isinstance(out.get("fills"), list):
        fills = []
        for item in out["fills"]:
            if isinstance(item, dict):
                novo = copy.deepcopy(item)
                if novo.get("t") is not None:
                    novo["t"] = local(novo["t"])
                fills.append(novo)
            else:
                fills.append(local(item))
        out["fills"] = fills
    out["coords"] = "janela"
    return out


def musica_da_camada(camada: dict[str, Any], seq: dict[str, Any]) -> dict[str, Any]:
    """Adapta uma camada BPM atual para o contrato musical da partitura."""
    musica = copy.deepcopy(camada.get("musica") or {})
    cortes = M.cortes_da_camada(camada)
    bpm = _numero(camada.get("bpm") or musica.get("bpm")
                  or (musica.get("analise") or {}).get("bpm"))
    if bpm is None or bpm <= 0:
        if len(cortes) >= 2:
            # Grade de MARKERS: o BPM só serve de compasso para seções/fills;
            # onde cortar é dos markers. Um valor nominal não inventa estilo.
            bpm = 120.0
            musica["bpm_nominal"] = True
        else:
            raise AdaptacaoInviavel("camada sem BPM valido; o adapter nao inventa estilo")
    musica["bpm"] = bpm
    musica["fase_s"] = _numero(musica.get("fase_s")) or 0.0
    musica["fps"] = _numero(seq.get("fps"))
    musica["seq_w"] = _numero(seq.get("w")) or 0.0
    musica["seq_h"] = _numero(seq.get("h")) or 0.0
    musica["dur_s"] = _duracao_camada(camada)
    local = _musica_para_janela_local(musica)
    if len(cortes) >= 2:
        local = _rebasear_no_primeiro_marker(local, cortes)
    return local


def _rebasear_no_primeiro_marker(musica: dict[str, Any],
                                 cortes: list[float]) -> dict[str, Any]:
    """Eventos musicais (drop, seções, fills) em segundos a partir do 1º marker.

    ``_musica_para_janela_local`` deixa tudo relativo ao início da MÚSICA na
    timeline (sourceIn + offset). Em cortes fixos a origem é o 1º marker."""
    musica = copy.deepcopy(musica)
    offset = _numero(musica.get("offset_timeline"))
    if offset is None:
        return musica
    inicio_musica_tl = offset + (_numero(musica.get("sourceIn")) or 0.0)
    delta = float(cortes[0]) - inicio_musica_tl
    if abs(delta) <= 1e-9:
        return musica

    def mover(valor: Any) -> Any:
        numero = _numero(valor)
        return valor if numero is None else numero - delta

    for chave in ("fase_s", "drop_s"):
        if musica.get(chave) is not None:
            musica[chave] = mover(musica[chave])
    if isinstance(musica.get("drops"), list):
        musica["drops"] = [dict(d, t=mover(d.get("t"))) if isinstance(d, dict) else mover(d)
                           for d in musica["drops"]]
    if isinstance(musica.get("secoes"), dict):
        musica["secoes"] = {nome: ([mover(x) for x in faixa]
                                   if isinstance(faixa, (list, tuple)) else faixa)
                            for nome, faixa in musica["secoes"].items()}
    if isinstance(musica.get("fills"), list):
        musica["fills"] = [dict(f, t=mover(f.get("t"))) if isinstance(f, dict) else mover(f)
                           for f in musica["fills"]]
    musica["fase_s"] = max(0.0, _numero(musica.get("fase_s")) or 0.0)
    return musica


def _fmt_min_seg(t: float) -> str:
    minutos = int(t // 60)
    return f"{minutos}:{t - minutos * 60:05.2f}"


def _erro_vaos_vazios(cortes: list[float], vazios: list[int]) -> str:
    partes = []
    for i in vazios:
        ini, fim = float(cortes[i]), float(cortes[i + 1])
        partes.append(f"vão {i + 1} ({_fmt_min_seg(ini)} → {_fmt_min_seg(fim)}, "
                      f"{fim - ini:.1f} s)")
    rotulo = "o " if len(partes) == 1 else "os "
    return ("faltou material para " + rotulo + ", ".join(partes) +
            " dos seus markers: o Diretor não pôs nada ali, nada foi inventado. "
            "Complete com outra pilha, aproxime os markers ali ou traga takes mais longos.")


def adaptar_contexto_atual(
    contexto: dict[str, Any],
    receita: dict[str, Any],
    *,
    camada_idx: int = 0,
    permitir_institucional: bool = False,
) -> dict[str, Any]:
    """Valida e converte o contexto atual sem fabricar numeros de estilo."""
    if contexto.get("modo") == "institucional" and not permitir_institucional:
        raise AdaptacaoInviavel(
            "motor avancado ainda nao modela fala/ducking; use o legado institucional"
        )
    if contexto.get("generativo"):
        raise AdaptacaoInviavel(
            "--generativo pertence ao planejador legado e nao pode ser ignorado"
        )
    if contexto.get("ajustes_legado_ativos"):
        raise AdaptacaoInviavel(
            "cpm/corte/narrativa legados nao sao equivalentes a uma receita criativa"
        )
    problemas = esquema.validar_styledna(receita)
    if problemas:
        raise AdaptacaoInviavel("styledna invalido: " + "; ".join(problemas[:4]))
    camadas = contexto.get("camadas") or []
    if not camadas:
        raise AdaptacaoInviavel("nenhuma camada musical")
    if not (0 <= camada_idx < len(camadas)):
        raise AdaptacaoInviavel("camada musical inexistente")
    seq = contexto.get("seq") or {}
    if not (_numero(seq.get("fps")) and _numero(seq.get("w")) and _numero(seq.get("h"))):
        raise AdaptacaoInviavel("formato da sequencia incompleto")
    takes, info = takes_do_pool_atual(
        contexto.get("pool") or [], contexto.get("resolucoes") or {},
        fps_timeline=float(seq["fps"]))
    if not takes:
        raise AdaptacaoInviavel("pool atual sem take de video valido")
    # multi-BPM: cada camada vira um BLOCO na ordem da timeline; um estoque só
    # atravessa os blocos (o vídeo é um só), então a validação de sobreposição
    # acontece aqui, antes de qualquer partitura.
    camadas_ord = sorted(camadas, key=_ancora_timeline)
    blocos = []
    for cam in camadas_ord:
        blocos.append({"musica": musica_da_camada(cam, seq),
                       "camada": cam,
                       "ancora": _ancora_timeline(cam)})
    for a, b in zip(blocos, blocos[1:]):
        fim_a = a["ancora"] + float(a["musica"]["dur_s"])
        if fim_a > b["ancora"] + 1e-6:
            raise AdaptacaoInviavel(
                "grades sobrepostas na timeline; ajuste as regiões antes de montar")
    return {
        "receita": copy.deepcopy(receita),
        "musica": blocos[0]["musica"],
        "takes": takes,
        "info_adaptacao": info,
        "camada": blocos[0]["camada"],
        "blocos": blocos,
        "seq": copy.deepcopy(seq),
    }


def _ancora_timeline(camada: dict[str, Any]) -> float:
    cortes = M.cortes_da_camada(camada)
    if len(cortes) >= 2:
        # Grade de MARKERS (WP1, 25/08): o bloco começa no 1º marker do editor;
        # a partitura de cortes fixos trabalha em segundos a partir dele.
        return float(cortes[0])
    musica = camada.get("musica") or {}
    # ``offset_timeline`` converte o relógio absoluto do ARQUIVO de música
    # para a timeline. A partitura avançada, porém, começa em zero dentro do
    # recorte escolhido pelo editor; sua âncora real é o início VISÍVEL desse
    # recorte (sourceIn + offset), igual ao motor clássico.
    if (musica.get("offset_timeline") is not None and
            musica.get("sourceIn") is not None):
        valor = (float(musica["offset_timeline"]) +
                 float(musica["sourceIn"]))
    elif camada.get("clipeMusicaStartSeq") is not None:
        valor = camada.get("clipeMusicaStartSeq")
    else:
        valor = musica.get("offset_timeline")
        if valor is None:
            valor = camada.get("primeiraBatida")
    return _numero(valor) or 0.0


def _quantizar_intervalo_fonte(
    take: Take,
    source_in: float,
    source_out: float,
    dur_timeline_f: int,
    ritmo: dict[str, Any] | None,
    fps: float,
) -> tuple[int, int]:
    """Quantiza a fatia como intervalo, sem perder frames nem sair do take.

    Arredondar as duas bordas isoladamente pode encolher uma janela slow em um
    frame. Aqui preservamos o comprimento editorial e, para slow constante, o
    consumo exato que o writer XML vai pedir depois da quantizacao da timeline.
    """
    eps = 1e-7
    fisico_in_f = int(math.ceil(take.janela_in_s * fps - eps))
    fisico_out_f = int(math.floor(take.janela_out_s * fps + eps))
    disponiveis = fisico_out_f - fisico_in_f
    # A partitura serializa in/out com 4 casas. Um intervalo de exatamente N
    # frames pode voltar como N+um residuo decimal; ``ceil`` transformava esse
    # ruido em um frame inexistente e derrubava toda a montagem para o legado.
    selecionados = max(1, int(round((source_out - source_in) * fps)))
    exigidos = selecionados
    tipo = str((ritmo or {}).get("tipo") or "")
    if tipo == "slowmo_constante":
        velocidade = float((ritmo or {}).get("velocidade", 0.5))
        exigidos = max(exigidos, int(round(dur_timeline_f * velocidade)))
    elif not tipo:
        exigidos = max(exigidos, int(dur_timeline_f))
    if disponiveis < exigidos:
        raise AdaptacaoInviavel(
            f"take {take.id} nao tem {exigidos} frames de fonte dentro da janela fisica")

    desejado_in_f = int(round(source_in * fps))
    source_in_f = min(max(desejado_in_f, fisico_in_f), fisico_out_f - exigidos)
    source_out_f = source_in_f + exigidos
    return source_in_f, source_out_f


def partitura_para_contrato_atual(
    plano: dict[str, Any],
    takes: Iterable[Take],
    camada: dict[str, Any],
    *,
    track: int = 0,
    fps: float | None = None,
) -> dict[str, Any]:
    """Emite clipes video-only e jobs de ritmo sem alterar o contrato legado."""
    por_id = {t.id: t for t in takes}
    ancora = _ancora_timeline(camada)
    clips: list[dict[str, Any]] = []
    eventos_ritmo: list[dict[str, Any]] = []
    eventos_validos = []
    for i, evento in enumerate(plano.get("eventos") or []):
        take = por_id.get(evento.get("take_id"))
        if take is None or not take.src:
            continue
        eventos_validos.append((i, evento, take))
    eventos_validos.sort(key=lambda item: (
        float(item[1].get("t_timeline_s") or 0.0), item[0]))

    boundaries_f: list[int] = []
    if fps and fps > 0 and eventos_validos:
        boundaries_f = [
            int(round((ancora + float(evento.get("t_timeline_s") or 0.0)) * fps))
            for _, evento, _ in eventos_validos
        ]
        ultimo = eventos_validos[-1][1]
        fim_ultimo = (ancora + float(ultimo.get("t_timeline_s") or 0.0) +
                      max(0.0, float(ultimo.get("dur_timeline_s") or 0.0)))
        boundaries_f.append(int(round(fim_ultimo * fps)))
        if any(b <= a for a, b in zip(boundaries_f, boundaries_f[1:])):
            raise AdaptacaoInviavel("partitura gera clipe sem duracao apos quantizar frames")
        # WP5f (F4): com vão VAZIO declarado entre dois eventos, o clipe anterior
        # termina no próprio fim (não vira esticada por cima do buraco). A
        # fronteira compartilhada continua valendo entre vizinhos (<= 1 frame).
        for ordem_ev, (_, evento, _) in enumerate(eventos_validos[:-1]):
            fim_proprio = int(round((ancora + float(evento.get("t_timeline_s") or 0.0) +
                                     max(0.0, float(evento.get("dur_timeline_s") or 0.0)))
                                    * fps))
            if boundaries_f[ordem_ev + 1] - fim_proprio > 1 and fim_proprio > boundaries_f[ordem_ev]:
                eventos_validos[ordem_ev][1]["_fim_proprio_f"] = fim_proprio

    for ordem, (i, evento, take) in enumerate(eventos_validos):
        start = ancora + float(evento.get("t_timeline_s") or 0.0)
        dur = max(0.0, float(evento.get("dur_timeline_s") or 0.0))
        source_in = float(evento["in_s"])
        source_out = float(evento["out_s"])
        ritmo = evento.get("ritmo")
        ritmo_clip = copy.deepcopy(ritmo) if isinstance(ritmo, dict) else None
        frame_fields: dict[str, int] = {}
        if fps and fps > 0:
            # Boundaries compartilhados: o fim deste clipe É o início do próximo.
            # O host usa `_start_f` em ticks e não quantiza estes segundos.
            def frame_exato(frame: int) -> float:
                return frame / fps

            start_f = boundaries_f[ordem]
            dur_f = boundaries_f[ordem + 1] - start_f
            if evento.get("_fim_proprio_f") is not None:
                dur_f = int(evento["_fim_proprio_f"]) - start_f
            start = frame_exato(start_f)
            end = frame_exato(start_f + dur_f)
            dur = dur_f / fps
            source_in_f, source_out_f = _quantizar_intervalo_fonte(
                take, source_in, source_out, dur_f, ritmo_clip, fps)
            source_in = frame_exato(source_in_f)
            source_out = frame_exato(source_out_f)
            frame_fields = {"_start_f": start_f, "_dur_f": dur_f}
        else:
            end = start + dur
        clip = {
            "orig": take.src,
            "in": source_in,
            "out": source_out,
            "start": start,
            "end": end,
            "dur_timeline_s": dur,
            "track": int(track),
            "audio": "nenhum",
            "take_id": take.id,
            "movimento": evento.get("movimento"),
            # O CEP usa esta copia para plantar a janela de fonte correta antes
            # do pos-aplicador temporal. None mantem os cortes comuns explicitos.
            "ritmo": ritmo_clip,
        }
        clip.update(frame_fields)
        # A razão da escolha (frase leiga que a partitura já escreve) viaja com o
        # clipe pro RASCUNHO_*_clips.json — é o único arquivo que o painel lê, e
        # sem isto a prévia mostrava o take sem dizer por que ele foi escolhido.
        # Campo DESCRITIVO: nada no XML nem no plantio olha para ele.
        motivo = evento.get("motivo_leigo")
        if isinstance(motivo, str) and motivo.strip():
            clip["motivo_leigo"] = motivo
        if evento.get("normalizacao") is not None:
            clip["normalizacao"] = copy.deepcopy(evento["normalizacao"])
        clips.append(clip)
        if ritmo_clip is not None:
            eventos_ritmo.append({
                "id": f"ritmo_{i}",
                "tipo": ritmo_clip.get("tipo"),
                "alvo": {
                    "track": int(track),
                    "start": start,
                    "end": end,
                    "orig": take.src,
                    "take_id": take.id,
                    "in": source_in,
                    "out": source_out,
                },
                "params": copy.deepcopy(ritmo_clip),
            })
    return {
        "schema_version": SCHEMA_VERSION,
        "clips": clips,
        "eventos_ritmo": eventos_ritmo,
    }


def validar_eventos_ritmo(eventos: Iterable[dict[str, Any]]) -> None:
    """Trava o vocabulário temporal aprovado na fronteira de produção."""
    for evento in eventos:
        params = evento.get("params") or {}
        tipo = evento.get("tipo") or params.get("tipo")
        if tipo not in ("slowmo_constante", "speed_ramp_linear"):
            raise AdaptacaoInviavel(f"evento de ritmo nao suportado: {tipo}")
        if params.get("reverso") or params.get("boomerang"):
            raise AdaptacaoInviavel("reverso/boomerang nao sao permitidos")
        if tipo == "speed_ramp_linear":
            if params.get("interpolacao") != "linear" or params.get("ponta") not in ("in", "out"):
                raise AdaptacaoInviavel("speed ramp deve ser linear e IN ou OUT")


def _xmeml_da_saida(resultado: dict[str, Any], contexto: dict[str, Any], letra: str
                     ) -> tuple[str, list[dict[str, Any]], bool]:
    seq = contexto["seq"]
    fps = float(seq["fps"])
    camadas_ord = sorted(contexto["camadas"], key=_ancora_timeline)
    ancora = _ancora_timeline(camadas_ord[0])
    # clips agrupados por track (institucional: V1 = fala/corpo, V2 = micro-
    # cobertura); a FALA tem que TOCAR (mesmo padrao do classico), entao os
    # clips audio == "fala" geram TAMBEM uma track de audio.
    por_track: dict[int, list] = {}
    fala_aud: list = []
    for clip in resultado["clips"]:
        start_f = max(0, int(round((float(clip["start"]) - ancora) * fps)))
        dur_f = max(1, int(round(float(clip.get("dur_timeline_s") or 0.0) * fps)))
        in_f = int(round(float(clip["in"]) * fps))
        out_f = max(in_f + 1, int(round(float(clip["out"]) * fps)))
        base = str(clip["orig"]).replace("\\", "/").rsplit("/", 1)[-1]
        item = {"orig": clip["orig"], "in_f": in_f, "out_f": out_f,
                "start_f": start_f, "end_f": start_f + dur_f,
                "nome": base, "src": clip.get("take_id") or base,
                "audio": clip.get("audio") or "nenhum"}
        if item["audio"] == "fala":
            fala_aud.append(dict(item))
        por_track.setdefault(int(clip.get("track", 0)), []).append(item)
    clips_xml = [c for track in sorted(por_track) for c in por_track[track]]
    vtracks = [por_track.get(i, []) for i in range(max(por_track) + 1)]
    atracks_clips = []
    for cam in camadas_ord:
        fonte_audio = cam.get("fonteAudio")
        if not fonte_audio:
            continue
        dur_cam = _duracao_camada(cam)
        start_f = max(0, int(round((_ancora_timeline(cam) - ancora) * fps)))
        mus = M.clipe_musica(fonte_audio, dur_cam, fps, ate_s=dur_cam,
                             start_f=start_f)
        if mus:
            atracks_clips.append(mus)
    atracks = [atracks_clips] if atracks_clips else []
    if fala_aud:
        atracks.append(fala_aud)
    xml = M.montar_xmeml(seq, vtracks, atracks, contexto["resolucoes"],
                         seq_nome=f"RASCUNHO_{letra}")
    return xml, clips_xml, bool(atracks)


def gravar_saida_atual(
    resultado: dict[str, Any],
    contexto: dict[str, Any],
    letra: str,
    cfg_opcao: dict[str, Any],
    *,
    planejar_efeitos: Callable[..., dict[str, Any]],
) -> dict[str, Any]:
    """Grava os artefatos atuais e os sidecars aditivos de partitura/ritmo."""
    validar_eventos_ritmo(resultado.get("eventos_ritmo") or [])
    seq = contexto["seq"]
    xml, clips_xml, tem_musica = _xmeml_da_saida(resultado, contexto, letra)
    pasta = contexto["pasta"]

    path = os.path.join(pasta, f"RASCUNHO_{letra}.xml")
    with open(path, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"XML {path}", flush=True)

    pclips = os.path.join(pasta, f"RASCUNHO_{letra}_clips.json")
    dados_clips = {
        "fps": seq["fps"], "clips": resultado["clips"],
        "motor": "diretor_criativo", "ritmo": f"RASCUNHO_{letra}_ritmo.json",
    }
    for chave in ("ducking", "zonas_fala", "avisos", "applicationMode",
                  "sequenceId", "targetVideoTrack", "zonas_cobertura",
                  "zonas_expostas", "emendas_obrigatorias",
                  "alvo_expor_fala", "exposicao_real", "balanco"):
        if chave in resultado:
            dados_clips[chave] = resultado[chave]
    with open(pclips, "w", encoding="utf-8") as f:
        json.dump(dados_clips, f, ensure_ascii=False)
    print(f"CLIPS {pclips}", flush=True)

    # regra de convivencia (spec 2026-07-16 §5): efeitos so FORA das zonas de
    # fala — a whitelist nem chega a ver clips que tocam uma fala.
    zonas = (resultado.get("zonas_fala") or
             (resultado.get("meta") or {}).get("zonas_fala") or [])
    clips_fx = resultado["clips"]
    if zonas:
        def _fora_de_fala(c):
            return not any(a - 1e-6 <= float(c["start"]) < b
                           or a < float(c["end"]) <= b + 1e-6
                           for a, b in zonas)
        clips_fx = [c for c in clips_fx if _fora_de_fala(c)]
    efeitos = planejar_efeitos(
        clips_fx, contexto["camadas"], float(seq["fps"]), letra,
        cfg_opcao["seed"], cfg_opcao["estilo"],
        efeitos_on=contexto.get("efeitos_on", False),
        permitidos=contexto.get("efeitos_permitidos") or [])
    pefeitos = os.path.join(pasta, f"RASCUNHO_{letra}_efeitos.json")
    with open(pefeitos, "w", encoding="utf-8") as f:
        json.dump(efeitos, f, ensure_ascii=False, indent=1)
    print(f"EFEITOS {pefeitos}", flush=True)

    ppartitura = os.path.join(pasta, f"RASCUNHO_{letra}_partitura.json")
    with open(ppartitura, "w", encoding="utf-8") as f:
        json.dump(resultado["partitura"], f, ensure_ascii=False, indent=1)
    print(f"PARTITURA {ppartitura}", flush=True)

    pritmo = os.path.join(pasta, f"RASCUNHO_{letra}_ritmo.json")
    with open(pritmo, "w", encoding="utf-8") as f:
        json.dump({
            "schema_version": SCHEMA_VERSION, "fps": seq["fps"], "aplicado": False,
            "eventos": resultado["eventos_ritmo"],
            "meta": {
                "video_only": True, "audio": "nenhum",
                "optical_flow_default": False,
                "pendencia": "aguardando o pos-aplicador de ritmo depois de criarAplicarClips",
            },
        }, f, ensure_ascii=False, indent=1)
    print(f"RITMO {pritmo}", flush=True)

    eventos = resultado["partitura"].get("eventos") or []
    normalizacoes = sum(bool((e.get("normalizacao") or {}).get("correcao_eye"))
                         for e in eventos)
    dur_s = max((c["end_f"] for c in clips_xml), default=0) / float(seq["fps"])
    narrativa = cfg_opcao.get("narrativa") or cfg_opcao.get("estrategia") or "receita"
    resumo = {
        "opcao": letra, "rotulo": cfg_opcao["rotulo"],
        "estilo": cfg_opcao["estilo"], "estrategia": narrativa,
        "seed": cfg_opcao["seed"], "modo": contexto["modo"],
        "motor": "diretor_criativo", "fallback": False,
        "clips": len(resultado["clips"]), "dur_s": round(dur_s, 2),
        "musica": tem_musica,
        "ritmo_planejado": len(resultado["eventos_ritmo"]), "ritmo_aplicado": 0,
        "normalizacoes_planejadas": normalizacoes, "normalizacoes_aplicadas": 0,
        "partitura_json": os.path.basename(ppartitura),
        "ritmo_json": os.path.basename(pritmo),
    }
    # aviso de degradação do cronológico chega ao painel via RESUMO; só surfacea
    # quando ligado (degradado ou não) -> resumo idêntico ao de hoje quando OFF.
    cro = (resultado.get("meta") or {}).get("cronologico")
    if cro:
        resumo["cronologico"] = cro
    if isinstance(resultado.get("balanco"), dict):
        resumo["balanco"] = resultado["balanco"]      # WP5f (F7)
    return resumo


def executar(
    contexto: dict[str, Any],
    receita: dict[str, Any],
    *,
    seed: int = 0,
    ousadia: float = 0.5,
    aceitar_optical_flow: bool = False,
    camada_idx: int = 0,
    track: int = 0,
    cronologico: bool | None = None,
    ordem_fixa: bool = False,
    permitir_repeticao: bool = False,
) -> dict[str, Any]:
    """Executa o motor avancado e devolve uma entrega consumivel pelo CEP atual.

    WP5f: `ordem_fixa` = «a minha ordem» (a lista de takes é servida na ordem em
    que chegou); `permitir_repeticao` = consentimento do editor para repetir take
    nos vãos dos markers (sem ele, o vão fica VAZIO e declarado no meta — nunca
    recusa, nunca inventa).

    Multi-BPM: uma partitura por BLOCO (regiao da timeline), com um consumo
    unico de takes atravessando os blocos — o video e um so."""
    adaptado = adaptar_contexto_atual(contexto, receita, camada_idx=camada_idx)
    fps = float(adaptado["seq"]["fps"])
    blocos = adaptado.get("blocos") or [{"musica": adaptado["musica"],
                                         "camada": adaptado["camada"],
                                         "ancora": _ancora_timeline(adaptado["camada"])}]
    ordem_eventos = list(contexto.get("blocos_evento") or [])
    grupos_evento = BE.agrupar_pool(adaptado["takes"], ordem_eventos)
    if ordem_eventos and len(grupos_evento) < 2:
        ordem_eventos = []
    if ordem_eventos and len(blocos) != 1:
        raise AdaptacaoInviavel(
            "blocos por evento ainda exigem uma grade de musica por vez")
    if ordem_eventos and len(M.cortes_da_camada(blocos[0]["camada"])) >= 2:
        raise AdaptacaoInviavel(
            "blocos por evento ainda nao se aplicam a cortes nos seus markers; "
            "desligue a ordem por evento ou volte para a batida")
    usados: set[str] = set()
    clips: list[dict[str, Any]] = []
    eventos_ritmo: list[dict[str, Any]] = []
    partituras: list[dict[str, Any]] = []
    planos_evento: list[dict[str, Any]] = []
    avisos_ancoras: list[str] = []
    avisos_blocos: list[str] = []
    if ordem_eventos:
        bloco_musical = blocos[0]
        musica_global = bloco_musical["musica"]
        momentos = []
        for drop in partitura._ler_drops(musica_global):
            momentos.append({"t": drop["t"], "tipo": "drop"})
        for fill in musica_global.get("fills") or []:
            try:
                tempo_fill = float(fill.get("t") if isinstance(fill, dict) else fill)
            except (TypeError, ValueError):
                continue
            momentos.append({"t": tempo_fill, "tipo": "virada"})
        planos_evento = BE.planejar_blocos(
            float(musica_global["dur_s"]), grupos_evento,
            bpm=float(musica_global["bpm"]),
            fase_s=float(musica_global.get("fase_s") or 0.0),
            momentos_musicais=momentos,
        )
        avisos_blocos = [plano["aviso"] for plano in planos_evento
                         if plano.get("aviso")]
        drops_globais = partitura._ler_drops(musica_global)
        pins_globais, avisos_ancoras = BE.resolver_ancoras(
            contexto.get("ancoras_editor") or [], adaptado["takes"],
            n_drops=len(drops_globais))
        pins_globais, avisos_blocos_ancora = BE.filtrar_ancoras_por_bloco(
            pins_globais, drops_globais, planos_evento)
        avisos_ancoras += avisos_blocos_ancora
        grupos_por_nome = dict(grupos_evento)
        for i, plano_evento in enumerate(planos_evento):
            takes_livres = grupos_por_nome[plano_evento["evento"]]
            musica_fatia, indices_drop = BE.fatiar_musica(
                musica_global, plano_evento["inicio"], plano_evento["fim"])
            pins_locais = {local: pins_globais[global_idx]
                           for global_idx, local in indices_drop.items()
                           if global_idx in pins_globais
                           and BE.evento_do_take(pins_globais[global_idx]) ==
                           plano_evento["evento"]}
            pin_inicio = None
            pin_inicio_global = None
            for global_idx, take_pin in pins_globais.items():
                if (global_idx < len(drops_globais)
                        and abs(float(drops_globais[global_idx]["t"]) -
                                float(plano_evento["inicio"])) <= 1e-6
                        and BE.evento_do_take(take_pin) == plano_evento["evento"]):
                    pin_inicio = take_pin
                    pin_inicio_global = global_idx
            plano = partitura.gerar_partitura(
                adaptado["receita"], musica_fatia, takes_livres,
                seed=seed + i * 101, ousadia=ousadia,
                aceitar_optical_flow=aceitar_optical_flow,
                cronologico=cronologico, pins_editor=pins_locais,
                take_inicial_editor=pin_inicio, ordem_fixa=ordem_fixa)
            if pin_inicio is not None and plano.get("eventos"):
                primeiro = plano["eventos"][0]
                primeiro["ancora"] = "drop"
                primeiro["drop_idx"] = pin_inicio_global
                primeiro["t_timeline_s"] = 0.0
                primeiro["motivo_leigo"] = (
                    "take escolhido pelo editor, cravado exatamente no drop; " +
                    str(primeiro.get("motivo_leigo") or ""))
            for evento in plano.get("eventos") or []:
                evento["t_timeline_s"] = round(
                    float(evento["t_timeline_s"]) + plano_evento["inicio"], 6)
                evento["bloco_evento"] = plano_evento["evento"]
            contrato = partitura_para_contrato_atual(
                plano, takes_livres, bloco_musical["camada"], track=track, fps=fps)
            for clip in contrato["clips"]:
                clip["_evento"] = plano_evento["evento"]
            clips += contrato["clips"]
            for evento in contrato["eventos_ritmo"]:
                eventos_ritmo.append(dict(
                    evento, id=f"ritmo_{len(eventos_ritmo)}"))
            partituras.append(plano)
    else:
        drops_por_bloco = [partitura._ler_drops(bloco["musica"])
                            for bloco in blocos]
        total_drops = sum(len(itens) for itens in drops_por_bloco)
        pins_globais, avisos = BE.resolver_ancoras(
            contexto.get("ancoras_editor") or [], adaptado["takes"],
            n_drops=total_drops)
        avisos_ancoras += avisos
        ids_pins = {take.id for take in pins_globais.values()}
        indice_drop_global = 0
        vaos_declarados = []          # WP5f — F4, por bloco
        offset_vaos = 0
        for i, bloco in enumerate(blocos):
            drops_locais = drops_por_bloco[i]
            pins_editor = {
                indice_local: pins_globais[indice_drop_global + indice_local]
                for indice_local in range(len(drops_locais))
                if indice_drop_global + indice_local in pins_globais
            }
            ids_pins_atuais = {take.id for take in pins_editor.values()}
            takes_livres = [
                take for take in adaptado["takes"]
                if take.id not in usados
                and (take.id not in ids_pins or take.id in ids_pins_atuais)
            ]
            if not takes_livres:
                indice_drop_global += len(drops_locais)
                continue
            cortes_fixos = M.cortes_da_camada(bloco["camada"])
            if len(cortes_fixos) >= 2:
                # WP1 (25/08): grade de MARKERS — onde cortar é do editor; a
                # receita só escolhe o conteúdo de cada vão. Antes, o adapter
                # andava pela batida e devolvia 48 cortes para 21 markers.
                base = float(bloco["ancora"])
                plano = partitura.gerar_partitura_cortes_fixos(
                    adaptado["receita"], bloco["musica"], takes_livres,
                    [c - base for c in cortes_fixos if c - base >= -1e-6],
                    seed=seed + i * 101, ousadia=ousadia,
                    aceitar_optical_flow=aceitar_optical_flow,
                    cronologico=cronologico,
                    permitir_repeticao=bool(permitir_repeticao),
                    ordem_fixa=ordem_fixa)
                vazios = list(plano["meta"].get("vaos_vazios") or [])
                n_vaos_bloco = max(0, len(cortes_fixos) - 1)
                if vazios:
                    # WP5f (F4): o vão sem take é ENTREGUE vazio e declarado —
                    # o painel lista e oferece completar; nada de recusa.
                    vaos_declarados.append({
                        "bloco": i,
                        "indices": [offset_vaos + v + 1 for v in vazios],
                        "n_vaos": n_vaos_bloco,
                        "texto": _erro_vaos_vazios(cortes_fixos, vazios),
                    })
                offset_vaos += n_vaos_bloco
            else:
                plano = partitura.gerar_partitura(
                    adaptado["receita"], bloco["musica"], takes_livres,
                    seed=seed + i * 101, ousadia=ousadia,
                    aceitar_optical_flow=aceitar_optical_flow,
                    cronologico=cronologico, pins_editor=pins_editor,
                    ordem_fixa=ordem_fixa)
            contrato = partitura_para_contrato_atual(
                plano, takes_livres, bloco["camada"], track=track, fps=fps)
            for ev in plano.get("eventos") or []:
                usados.add(ev["take_id"])
            clips += contrato["clips"]
            for ev in contrato["eventos_ritmo"]:
                eventos_ritmo.append(dict(ev, id=f"ritmo_{len(eventos_ritmo)}"))
            partituras.append(plano)
            indice_drop_global += len(drops_locais)
    if ordem_eventos:
        eventos_abs = [evento for plano in partituras
                       for evento in (plano.get("eventos") or [])]
        eventos_abs.sort(key=lambda evento: float(evento.get("t_timeline_s") or 0.0))
        plano_final = {"eventos": eventos_abs,
                       "meta": {"blocos_evento": copy.deepcopy(planos_evento)}}
    elif len(partituras) == 1:
        plano_final = partituras[0]
    else:
        base = blocos[0]["ancora"]
        eventos_abs = []
        for bloco, plano in zip(blocos, partituras):
            off = bloco["ancora"] - base
            for ev in plano.get("eventos") or []:
                e2 = dict(ev)
                e2["t_timeline_s"] = round(float(ev["t_timeline_s"]) + off, 6)
                e2["bloco"] = bloco["camada"].get("id")
                eventos_abs.append(e2)
        plano_final = {"eventos": eventos_abs,
                       "meta": {"multibpm": True,
                                "blocos": [p.get("meta") for p in partituras]}}
    # MODO CRONOLÓGICO: consolida o aviso de degradação (atravessando os blocos) num
    # lugar leigo pro painel ler; None quando OFF (default) -> saída idêntica à de hoje.
    metas_blocos = [(p.get("meta") or {}) for p in partituras]
    meta_cronologico: dict[str, Any] | None = None
    if any(mb.get("cronologico") for mb in metas_blocos):
        ordens = [mb.get("cronologico_ordem") for mb in metas_blocos
                  if isinstance(mb.get("cronologico_ordem"), dict)]
        meta_cronologico = {
            "ativo": True,
            "degradado": any(o.get("degradado") for o in ordens),
            "ordenado_por": (ordens[0].get("ordenado_por") if ordens else None),
            "aviso": next((o.get("aviso") for o in ordens if o.get("aviso")), None),
        }
    validar_eventos_ritmo(eventos_ritmo)
    if not clips:
        motivo = "" if ordem_eventos else " ".join(
            v["texto"] for v in vaos_declarados if v.get("texto"))
        erro = AdaptacaoInviavel(
            motivo or "partitura avancada nao produziu clipes aplicaveis")
        # wp5g (G2): quando TODOS os vãos ficaram vazios não há plano para
        # entregar — mas o painel precisa do NÚMERO, não da prosa, para poder
        # oferecer «completar com…». Os dados viajam no próprio erro; sem vãos
        # declarados (outra causa qualquer) os campos ficam vazios e o
        # comportamento é o de sempre.
        erro.vaos_vazios = sorted({int(i) for v in vaos_declarados
                                   for i in (v.get("indices") or [])})
        erro.vaos_total = sum(int(v.get("n_vaos") or 0) for v in vaos_declarados)
        raise erro
    entrega = {
        "schema_version": SCHEMA_VERSION,
        "motor": "diretor_criativo",
        "fallback": False,
        "fps": adaptado["seq"]["fps"],
        "clips": clips,
        "eventos_ritmo": eventos_ritmo,
        "partitura": plano_final,
        "meta": {
            "adaptacao": adaptado["info_adaptacao"],
            "video_only": True,
            "audio": "nenhum",
            "sfx": False,
            "cronologico": meta_cronologico,
        },
    }
    # WP5f (F4/F7): o balanço dos vãos atravessa até o diretor.py (e daí ao
    # painel): total de vãos, os vazios (1-based, contando os blocos) e o texto.
    if not ordem_eventos:
        total_vaos = sum(
            max(0, len(M.cortes_da_camada(b["camada"])) - 1)
            for b in blocos if len(M.cortes_da_camada(b["camada"])) >= 2)
        if total_vaos:
            entrega["meta"]["vaos_total"] = total_vaos
        if vaos_declarados:
            entrega["meta"]["vaos_vazios"] = {
                "indices": [i for v in vaos_declarados for i in v["indices"]],
                "n_vaos": total_vaos,
                "texto": " ".join(v["texto"] for v in vaos_declarados),
            }
    repetidos = sum(len((p.get("meta") or {}).get("vaos_repetidos") or [])
                    for p in partituras)
    if repetidos:
        entrega["meta"]["vaos_repetidos"] = repetidos
    if ordem_eventos:
        entrega["meta"]["blocos_evento"] = copy.deepcopy(planos_evento)
    if avisos_ancoras:
        entrega["meta"]["avisos_ancoras"] = list(dict.fromkeys(avisos_ancoras))
    if avisos_blocos:
        entrega["meta"]["avisos_blocos"] = list(dict.fromkeys(avisos_blocos))
    if contexto.get("roteiro_fala"):
        bloco_fala = blocos[0]
        janelas_grade = []
        for i, bloco in enumerate(blocos):
            inicio = float(bloco["ancora"])
            fim = (float(blocos[i + 1]["ancora"])
                   if i + 1 < len(blocos)
                   else inicio + float(bloco["musica"]["dur_s"]))
            bpm = float(bloco["musica"].get("bpm") or 0.0)
            if bpm > 0:
                janelas_grade.append(
                    {"inicio": inicio, "fim": fim, "beat": 60.0 / bpm})
        entrega = FM.aplicar_roteiro_fala(
            entrega, contexto["roteiro_fala"],
            musica=bloco_fala["musica"], fps=fps,
            beat=M.beat_dur(bloco_fala["musica"]["bpm"]),
            ancora=bloco_fala["ancora"], perfil=contexto.get("perfil"),
            janelas_grade=janelas_grade,
        )
    return entrega


def executar_com_fallback(
    contexto: dict[str, Any],
    receita: dict[str, Any],
    motor_legado: Callable[[], Any],
    **kwargs: Any,
) -> dict[str, Any]:
    """Compat de API: a rota configurada é fail-closed e nunca chama legado."""
    del motor_legado
    return executar(contexto, receita, **kwargs)
