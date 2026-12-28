# -*- coding: utf-8 -*-
"""Conferência do proxy contra o original (spec §4).

O juiz que impede proxy fora de sincronia de chegar ao Premiere: duração
(±1 frame), fps exato, contagem de frames quando conhecida, e desenho de
áudio (nº de streams e canais por stream). Reprovou → refazer 1×; reprovou
de novo ou é formato que o ffmpeg não cobre → contingência (AME).

A régua tem DOIS baldes (medido em 78 pares original+proxy dos acervos reais
do editor, 08/08 — 30 reprovavam e 9 reprovavam SÓ por cor/proporção, ou seja
proxy que servia para editar sendo jogado no lixo):

  REPROVA (sincronia e estrutura — se divergir, o corte cai no lugar errado
  ou o vínculo do Premiere não fecha):
    fps, duração, contagem de frames, dimensões proporcionais, nº de trilhas
    de áudio, canais e taxa por trilha;
    field_order  campos trocados = meio frame de desvio na cadência (a receita
                 chega a abrir mão da placa só para preservar a dominância);
    rotação      proxy deitado (orientação efetiva diferente da do original):
                 o editor escolhe e enquadra sobre imagem girada. Rotação
                 EMBUTIDA no pixel (Premiere/AME/ffmpeg autorotate) é aceita:
                 a régua compara as dimensões de exibição, não as cruas;
    timecode     AMBÍGUO, e por isso continua apertado: é a âncora que o editor
                 lê na tela e que XMEML/EDL usam. Não dá para afirmar que é
                 inofensivo sem teste em vídeo real dentro do Premiere; na
                 medição, o único proxy com timecode divergente era um proxy
                 truncado (1 frame de 1560). Na dúvida, reprova.

  AVISA (cosmético — muda a aparência da prévia, nunca onde o corte cai; nada
  disso está nos invariantes do attachProxy documentados na receita.py):
    sar, dar (dar é derivado de sar × dimensões: quando ele divergiu de verdade
    na medição, "dimensões incompatíveis" já reprovava o mesmo arquivo),
    color_range, color_space, color_transfer, color_primaries.

Relaxar não é calar: cosmético sai de `motivos` e entra em `avisos`, que sobem
pelo gerar/corrente até o relatório da manhã. O editor fica sabendo que o proxy
tem metadado diferente sem ser obrigado a regerar o cartão.
"""
from __future__ import annotations

# cada item: (chave do probe, rótulo leigo)
COSMETICOS = (
    ("sar", "SAR"),
    ("dar", "DAR"),
    ("color_range", "faixa de cor"),
    ("color_space", "matriz de cor"),
    ("color_transfer", "transferência de cor"),
    ("color_primaries", "primárias de cor"),
)


def _campos(ordem) -> str:
    valor = str(ordem or "").lower()
    if valor in ("tt", "tb", "tff"):
        return "top"
    if valor in ("bb", "bt", "bff"):
        return "bottom"
    if valor in ("progressive", "prog"):
        return "progressive"
    return valor


def _efetivas(probe) -> tuple[int, int]:
    """Dimensões de EXIBIÇÃO (largura x altura após a rotação do displaymatrix).
    Premiere e ffmpeg aplicam a rotação: um original 3840x2160 com rotação 90 é
    retrato 2160x3840, e o proxy dele (rotação embutida no pixel) nasce
    540x960 sem metadado de rotação. Comparar as dimensões cruas reprovava todo
    proxy de material girado — inclusive o gerado pelo próprio ffmpeg (que
    autorotaciona) e o criado pelo Premiere/AME."""
    w = int((probe or {}).get("largura") or 0)
    h = int((probe or {}).get("altura") or 0)
    try:
        rot = int((probe or {}).get("rotacao") or 0) % 360
    except (TypeError, ValueError):
        rot = 0
    if rot in (90, 270):
        w, h = h, w
    return w, h


def _comparar_metadado(saida, original, proxy, chave, rotulo, normalizar=None,
                       verbo="divergente"):
    antes = original.get(chave)
    if antes in (None, ""):
        return
    depois = proxy.get(chave)
    a = normalizar(antes) if normalizar else str(antes).lower()
    b = normalizar(depois) if normalizar else str("" if depois is None else depois).lower()
    if a != b:
        exibido = "ausente" if depois in (None, "") else depois
        saida.append("{} {} ({} → {})".format(rotulo, verbo, antes, exibido))


def conferir(probe_original: dict | None, probe_proxy: dict | None) -> dict:
    """{"veredito": "ok"|"divergente", "motivos": [str], "avisos": [str]}

    `motivos` reprova (sincronia/estrutura). `avisos` não reprova: é o metadado
    cosmético diferente, que o editor precisa saber sem precisar regerar.
    """
    motivos: list[str] = []
    avisos: list[str] = []
    if not probe_original or not probe_proxy:
        return {"veredito": "divergente",
                "motivos": ["sonda indisponível ({})".format(
                    "original" if not probe_original else "proxy")],
                "avisos": []}

    fps_o = float(probe_original.get("fps") or 0)
    fps_p = float(probe_proxy.get("fps") or 0)
    if fps_o and abs(fps_o - fps_p) > 0.001:
        motivos.append("fps divergente ({:.3f} → {:.3f})".format(fps_o, fps_p))

    dur_o = float(probe_original.get("duracao") or 0)
    dur_p = float(probe_proxy.get("duracao") or 0)
    tol = (1.5 / fps_o) if fps_o else 0.05
    if abs(dur_o - dur_p) > tol:
        motivos.append("duração divergente ({:.3f}s → {:.3f}s)".format(dur_o, dur_p))

    fr_o = int(probe_original.get("frames") or 0)
    fr_p = int(probe_proxy.get("frames") or 0)
    if fr_o and fr_p and abs(fr_o - fr_p) > 1:
        motivos.append("contagem de frames divergente ({} → {})".format(fr_o, fr_p))

    w_o, h_o = _efetivas(probe_original)
    w_p, h_p = _efetivas(probe_proxy)
    rot_o = int(probe_original.get("rotacao") or 0) % 360
    rot_p = int(probe_proxy.get("rotacao") or 0) % 360
    if w_o and h_o and w_p and h_p and w_o != h_o and w_p != h_p:
        # orientação efetiva (após rotação) é o que o Premiere exibe: proxy
        # deitado continua reprovado, proxy em pé com rotação embutida passa
        if (h_o > w_o) != (h_p > w_p):
            motivos.append("rotação divergente ({} → {})".format(rot_o, rot_p))
    elif (rot_o in (90, 270)) != (rot_p in (90, 270)):
        motivos.append("rotação divergente ({} → {})".format(rot_o, rot_p))
    if w_o and h_o:
        if not w_p or not h_p or w_o % w_p or h_o % h_p or w_o // w_p != h_o // h_p:
            motivos.append("dimensões incompatíveis ({}x{} → {}x{})".format(
                w_o, h_o, w_p or "?", h_p or "?"))

    au_o = probe_original.get("audios") or []
    au_p = probe_proxy.get("audios") or []
    if len(au_o) != len(au_p):
        motivos.append("nº de trilhas de áudio divergente ({} → {})".format(len(au_o), len(au_p)))
    else:
        for i, (a, b) in enumerate(zip(au_o, au_p)):
            if int(a.get("canais") or 0) != int(b.get("canais") or 0):
                motivos.append("canais de áudio divergentes na trilha {} ({} → {})".format(
                    i + 1, a.get("canais"), b.get("canais")))
            if int(a.get("taxa") or 0) and int(a.get("taxa") or 0) != int(b.get("taxa") or 0):
                motivos.append("taxa de áudio divergente na trilha {} ({} → {})".format(
                    i + 1, a.get("taxa"), b.get("taxa")))

    _comparar_metadado(motivos, probe_original, probe_proxy,
                       "field_order", "ordem de campos", _campos)
    _comparar_metadado(motivos, probe_original, probe_proxy, "timecode", "timecode")
    for chave, rotulo in COSMETICOS:
        _comparar_metadado(avisos, probe_original, probe_proxy, chave, rotulo,
                           verbo="diferente")

    return {"veredito": "ok" if not motivos else "divergente",
            "motivos": motivos, "avisos": avisos}


def eh_vfr(probe: dict | None) -> bool:
    """Fonte de taxa variável (celular): r_frame_rate ≠ avg com folga → o
    passthrough não garante contagem — vai direto pra contingência."""
    if not probe:
        return False
    fps = float(probe.get("fps") or 0)
    medio = float(probe.get("fps_medio") or 0)
    if not fps or not medio:
        return False
    return abs(fps - medio) / fps > 0.02
