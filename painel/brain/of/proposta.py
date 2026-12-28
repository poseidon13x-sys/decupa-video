"""Proposta de regiao por JANELAS DESLIZANTES.

Achado da Etapa A (medido contra o gabarito 105_PANA.xml): o OF, sozinho, so cobre
~50% dos takes hero do usuario porque propoe janelas na granularidade errada (na
maioria CONTEM o hero mas e longa demais -> 'over-merge'). Subdividindo os candidatos
grossos do OF em janelas sobrepostas, o teto de recall sobe de 50,7% -> ~89% (@ IoU
0.40), com ~12 janelas por hero. O seletor de visao escolhe a melhor janela; a
geometria so PROPOE (nunca seleciona).

Config default (do sweep custo x recall): durs (3,4,6), stride 1.5 -> 89% recall com
~1900 janelas nas 83 fontes.
"""


def janelas_deslizantes(regioes, durs=(3, 4, 6), stride=1.5, keep_short=True, dur_min=1.2):
    """regioes = [(in_s, out_s), ...] (candidatos grossos do OF numa fonte) ->
    lista ordenada e deduplicada de janelas (in_s, out_s) sobrepostas.
    - Para cada candidato, emite janelas de cada duracao em `durs` que cabem, deslizando
      de `stride` em `stride`.
    - Candidato mais curto que todas as duracoes: mantido inteiro (se >= dur_min).
    """
    out = []
    for (a, b) in regioes:
        L = b - a
        emitted = False
        for d in durs:
            if d <= L + 0.01:
                t = a
                while t + d <= b + 1e-6:
                    out.append((round(t, 3), round(t + d, 3)))
                    t += stride
                emitted = True
        if not emitted and keep_short and L >= dur_min:
            out.append((round(a, 3), round(b, 3)))
    return sorted(set(out))


def nms(janelas_scored, iou_max=0.5):
    """Non-max suppression: janelas_scored = [(in, out, score), ...]. Mantem as de maior
    score, descartando as que sobrepoem (IoU > iou_max) uma ja mantida. Retorna mantidas
    ordenadas por tempo. Usado pra colapsar as ~12 janelas/hero na melhor de cada regiao."""
    def _iou(a, c):
        ov = max(0.0, min(a[1], c[1]) - max(a[0], c[0]))
        return ov / ((a[1] - a[0]) + (c[1] - c[0]) - ov + 1e-9)

    keep = []
    for w in sorted(janelas_scored, key=lambda x: -x[2]):
        if all(_iou(w, k) <= iou_max for k in keep):
            keep.append(w)
    return sorted(keep, key=lambda x: x[0])
