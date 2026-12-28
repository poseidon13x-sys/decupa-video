# -*- coding: utf-8 -*-
"""Motor de montagem do Diretor IA (DECUPA.VIDEO) — regras medidas em eventos reais.

Este módulo é o "braço" determinístico: sabe onde caem os cortes na grade em
BPM, quanto dura cada clipe por seção da música, como centralizar o take e como
escrever o XMEML da sequência-mãe. O `diretor.py` orquestra (carrega memória,
escolhe modo, chama o LLM planejador) e delega a execução na grade pra cá.

Nada aqui toca a timeline do usuário: só GERA XML de rascunho (RASCUNHO_*.xml).
Ticks/pproTicks seguem o mesmo padrão do brain/decupar_ouro.py (importado como
helper; nunca modificado).
"""
import math
import random
from urllib.parse import quote

# Helpers de ticks/rate iguais aos do decupar_ouro (fonte de verdade do XMEML).
# Importa se der; senão cai num equivalente idêntico (mesmo número de ticks/s).
try:  # pragma: no cover - caminho normal
    from brain import decupar_ouro as _D
    TICKS = _D.TICKS
    _rate = _D._rate
except Exception:  # pragma: no cover - ambiente sem numpy/of
    TICKS = 254016000000  # ticks por segundo no Premiere Pro

    def _rate(tb, ntsc):
        return (f"<rate><timebase>{tb}</timebase>"
                f"<ntsc>{'TRUE' if ntsc else 'FALSE'}</ntsc></rate>")


# ---------------------------------------------------------------------------
# Perfil (styleDNA) — durações em beats por seção, limiares, janelas.
# W0 entrega `brain/editar/styledna.py`; aqui importamos com try/except e, se
# ausente, usamos os defaults medidos (referência) que o plano aprovou.
# ---------------------------------------------------------------------------
PERFIL_PADRAO = {
    # faixa [min, max] de beats por clipe conforme a seção da música
    "beats_por_secao": {
        "pre_drop": [2.0, 4.0],   # antes do drop: calmo, take respira
        "drop": [0.5, 2.0],       # no drop: intenso, corte rápido
        "fade": [2.0, 4.0],       # saída: calmo de novo
    },
    "limiar_fill": 1.6,           # intensidade de fill que dispara rajada
    "burst_beats": 0.5,           # duração da rajada (meia batida)
    "burst_janela_beats": 1.5,    # janela (em beats) ao redor do fill que vira rajada
    "janela_antirep": 3,          # cabeça da fila onde o score desempata no drop
    "reuso": "nunca",             # "nunca" = consumo único (zero repetição); senão = legado
    "alongar_max": 1.6,           # esgotou o pool: estica o clipe anterior até Nx a duração base
    "gap_cena": 2,                # arquivos com nº a ≤ este salto + mesmo tema = mesma cena
    "dist_reuso_s": 20.0,         # (legado) mesma FONTE só volta depois desta distância (s)
    "respiro_beats": 4.0,         # fronteira entre camadas = 1 compasso de respiro
    # "inicio" (parte do in da decupagem; centra no pico se peak_frac existir),
    # "source_mid" (meio do take) ou "pico" (pico obrigatório)
    "corte": "inicio",
    "min_beats": 0.5,             # menor clipe possível (em beats)
    "min_corte_s": 0.74,          # piso ABSOLUTO de duração (s) — nada de corte de 5 frames
    "cortes_por_min": 41.0,       # alvo de ritmo (medido da referência); as seções escalam pra cá
    # multiplicador de duração por estilo (calmo alonga, intenso encurta)
    "estilo_mult": {"calmo": 1.4, "padrao": 1.0, "intenso": 0.7},
}


def carregar_perfil(vibe, modo="batida"):
    """Perfil efetivo do motor = styleDNA MEDIDO (W0) traduzido, ou defaults.

    Prioridade: `brain/editar/styledna.py` (perfil garimpado do editor de referência) via
    `perfil_efetivo(dna, modo, ajustes)`; se ausente/incompatível, usa os defaults
    do plano. Quando o styleDNA é usado, ele já embutiu os ajustes leigos da
    memória (intensidade/duração), então o motor NÃO reaplica intensidade — só o
    multiplicador de estilo da opção (calmo/padrão/intenso do batch)."""
    import copy
    perfil = copy.deepcopy(PERFIL_PADRAO)
    aj = (((vibe or {}).get("styleDNA") or {}).get("ajustes") or {})
    usou = False
    try:  # pragma: no cover - depende de W0
        from brain.editar import styledna as _s
        dna = None
        if callable(getattr(_s, "carregar_default", None)):
            dna = _s.carregar_default()
        dna_mem = ((vibe or {}).get("styleDNA") or {}).get("perfil")
        modo_s = "institucional" if modo == "institucional" else "pilula"
        pe = None
        if callable(getattr(_s, "perfil_efetivo", None)):
            pe = _s.perfil_efetivo(dna_mem or dna, modo_s, aj)
        if isinstance(pe, dict) and pe.get("cortes_beats"):
            perfil = _perfil_de_styledna(pe, perfil)
            usou = True
    except Exception:
        pass
    # se o styleDNA já baked a intensidade, não reaplica; senão usa a da memória
    perfil["_ajuste_intensidade"] = 0.0 if usou else float(aj.get("intensidade", 0) or 0)
    perfil["_fonte"] = "styledna" if usou else "defaults"
    return perfil


def _perfil_de_styledna(pe, base):
    """Traduz a saída de styledna.perfil_efetivo() pro schema do motor.

    O motor entende, por seção: número = duração FIXA (hold), lista de 2 = faixa
    [min,max] sorteada, lista de 3+ = ACELERAÇÃO ao longo da seção (ex.: pre_drop
    [2,1,0.5] = 2 batidas longe do drop -> 0,5 colado nele)."""
    import copy
    p = copy.deepcopy(base)
    cb = pe.get("cortes_beats") or {}
    for sec in ("pre_drop", "drop", "fade"):
        if sec in cb:
            p["beats_por_secao"][sec] = cb[sec]
    if pe.get("limiar_fill") is not None:
        p["limiar_fill"] = float(pe["limiar_fill"])
    if pe.get("janela_anti_repeticao") is not None:
        p["janela_antirep"] = int(pe["janela_anti_repeticao"])
    pc = str(pe.get("posicao_corte", "") or "").lower()
    # "pico" do styleDNA vale; "mid" medido NÃO derruba o default "inicio" do
    # motor (decisão do usuário: a ação aparece desde o começo do take)
    if pc in ("pico", "peak", "pk"):
        p["corte"] = "pico"
    p["cap_por_arquivo"] = pe.get("cap_por_arquivo")
    if pe.get("min_corte_s") is not None:
        p["min_corte_s"] = float(pe["min_corte_s"])
    if pe.get("cortes_por_min") is not None:
        p["cortes_por_min"] = float(pe["cortes_por_min"])
    if pe.get("dist_reuso_s") is not None:
        p["dist_reuso_s"] = float(pe["dist_reuso_s"])
    if pe.get("reuso") is not None:
        p["reuso"] = str(pe["reuso"])
    if pe.get("alongar_max") is not None:
        p["alongar_max"] = float(pe["alongar_max"])
    if pe.get("gap_cena") is not None:
        p["gap_cena"] = int(pe["gap_cena"])
    return p


# ---------------------------------------------------------------------------
# Grade em BPM
# ---------------------------------------------------------------------------
def beat_dur(bpm):
    """Segundos por batida."""
    return 60.0 / float(bpm)


def secao_em(t, secoes):
    """Nome da seção da música no instante t (pre_drop/drop/fade).

    Fora de qualquer faixa nomeada, trata como 'drop' (corpo/energia média)."""
    if secoes:
        for nome in ("pre_drop", "drop", "fade"):
            faixa = secoes.get(nome)
            if faixa and len(faixa) == 2 and faixa[0] <= t < faixa[1]:
                return nome
    return "drop"


def fill_ativo(t, fills, bd, limiar, janela_beats=1.5):
    """True se há um fill forte (intensidade >= limiar) dentro da janela ao redor de t.

    A janela (em beats) precisa ser >= a duração típica do clipe na seção pra
    GARANTIR que a rajada dispare (senão o passo regular do drop pula o fill); ao
    ser mais larga, dispara em 2-3 slots seguidos = a rajada de 0,5b de verdade."""
    if not fills:
        return False
    tol = bd * float(janela_beats)
    for f in fills:
        try:
            inten = float(f.get("intensidade", 0))
            ft = float(f.get("t"))
        except (TypeError, ValueError):
            continue
        if inten >= limiar and abs(ft - t) <= tol:
            return True
    return False


def _mult_estilo(perfil, estilo):
    m = perfil.get("estilo_mult", {}).get(estilo, 1.0)
    # ajuste leigo da memória: +intensidade encurta os clipes (mais cortes)
    aj = perfil.get("_ajuste_intensidade", 0.0)
    m *= max(0.4, 1.0 - 0.12 * aj)
    return m


def _snap_meia_batida(beats, minimo):
    """Arredonda a duração pra múltiplo de meia batida (grade fina que usamos)."""
    b = round(beats * 2.0) / 2.0
    return max(minimo, b)


def _media_beats(spec):
    """Beats médios de uma spec de seção (número, [min,max], lista de aceleração)."""
    if isinstance(spec, (int, float)):
        return float(spec)
    if isinstance(spec, dict):
        return _media_beats(spec.get("v"))
    if isinstance(spec, (list, tuple)) and spec:
        return sum(float(x) for x in spec) / len(spec)
    return 1.0


def _fator_alvo_cpm(t0, t1, secoes, perfil, bd, piso_s):
    """Fator de escala das durações pra que o spec cru bata o alvo cortes_por_min.

    Estima quantos cortes o spec de seções produziria em [t0,t1] (média de beats
    por seção, com o piso) e devolve estimado/alvo — >1 alonga (menos cortes),
    <1 encurta. O multiplicador de estilo NÃO entra aqui: calmo/intenso variam
    EM VOLTA do alvo (padrão crava o alvo)."""
    alvo_cpm = float(perfil.get("cortes_por_min") or 0.0)
    if alvo_cpm <= 0 or t1 - t0 <= 1e-6:
        return 1.0
    marcos = {t0, t1}
    for nome in ("pre_drop", "drop", "fade"):
        faixa = (secoes or {}).get(nome)
        if faixa and len(faixa) == 2:
            marcos.add(min(t1, max(t0, float(faixa[0]))))
            marcos.add(min(t1, max(t0, float(faixa[1]))))
    marcos = sorted(marcos)
    est = 0.0
    for a, b in zip(marcos, marcos[1:]):
        if b - a <= 1e-9:
            continue
        sec = secao_em((a + b) / 2.0, secoes)
        spec = perfil["beats_por_secao"].get(sec, [1.0, 2.0])
        mlen = max(piso_s, _media_beats(spec) * bd)
        est += (b - a) / mlen
    alvo = alvo_cpm * (t1 - t0) / 60.0
    if alvo <= 0 or est <= 0:
        return 1.0
    return est / alvo


def _beats_secao(spec, sec, t, secoes, rng):
    """Batidas-base do clipe conforme a especificação da seção.

    número = FIXO (drop 'segurado'); [min,max] = faixa sorteada;
    [a,b,c,...] = ACELERAÇÃO: fatia a seção e escolhe pela posição de t (começo
    da lista longe do marco, fim colado nele)."""
    if isinstance(spec, (int, float)):
        return float(spec)
    if isinstance(spec, dict):  # forma explícita {tipo, v}
        v = spec.get("v")
        return _beats_secao(v, sec, t, secoes, rng)
    if isinstance(spec, (list, tuple)):
        if len(spec) == 2:
            return rng.uniform(float(spec[0]), float(spec[1]))
        if len(spec) > 2:
            faixa = (secoes or {}).get(sec)
            if faixa and len(faixa) == 2 and faixa[1] > faixa[0]:
                prog = (t - faixa[0]) / (faixa[1] - faixa[0])
            else:
                prog = 0.0
            prog = min(0.999, max(0.0, prog))
            return float(spec[min(len(spec) - 1, int(prog * len(spec)))])
        if spec:
            return float(spec[0])
    return 1.0


def planejar_slots(t0, t1, camada, perfil, rng, estilo="padrao", so_fills=False,
                   ritmo=None):
    """Sequência de 'buracos' (slots) na grade cobrindo [t0, t1).

    Cada slot: {t: início_s, dur_s, beats, secao, burst}. Os cortes caem na
    grade de meia-batida ancorada em `primeiraBatida` (fase da camada), então o
    início de cada slot está sempre a um múltiplo de meia-batida da fase — ou
    seja, no beat (±1 frame ao rasterizar).

    `ritmo` (opcional, do plano generativo) = lista de multiplicadores por bloco;
    o intervalo é fatiado em len(ritmo) janelas e a duração dos clipes de cada
    janela é escalada (mantendo o múltiplo de meia-batida)."""
    bpm = float(camada.get("bpm") or 120)
    bd = beat_dur(bpm)
    musica = camada.get("musica") or {}
    secoes = musica.get("secoes") or {}
    fills = musica.get("fills") or []
    limiar = float(perfil.get("limiar_fill", 1.6))
    burst_b = float(perfil.get("burst_beats", 0.5))
    minb = float(perfil.get("min_beats", 0.5))
    mult = _mult_estilo(perfil, estilo)
    # piso ABSOLUTO de duração (rajada de fill é a única exceção — efeito intencional)
    piso_s = max(minb * bd, float(perfil.get("min_corte_s") or 0.0))
    fator0 = _fator_alvo_cpm(t0, t1, secoes, perfil, bd, piso_s)

    def _gerar(fator):
        slots = []
        t = t0
        guarda = 0
        while t < t1 - 1e-6 and guarda < 100000:
            guarda += 1
            sec = secao_em(t, secoes)
            burst = fill_ativo(t, fills, bd, limiar,
                               perfil.get("burst_janela_beats", 1.5))
            if so_fills and not burst:
                # modo "só nos fills": anda até o próximo fill sem gerar slot
                t = _prox_fill(t, fills, limiar) if fills else t1
                if t >= t1:
                    break
                continue
            if burst:
                beats = burst_b
            else:
                spec = perfil["beats_por_secao"].get(sec, [1.0, 2.0])
                beats = _beats_secao(spec, sec, t, secoes, rng) * fator * mult
                if ritmo and (t1 - t0) > 1e-6:
                    k = int((t - t0) / (t1 - t0) * len(ritmo))
                    k = max(0, min(len(ritmo) - 1, k))
                    beats *= float(ritmo[k])
                beats = _snap_meia_batida(beats, minb)
                if beats * bd < piso_s - 1e-9:  # piso: menor meia-batida que alcança
                    beats = math.ceil(piso_s / bd * 2.0 - 1e-9) / 2.0
            dur = beats * bd
            if t + dur > t1:
                dur = t1 - t
                if dur < piso_s - 1e-9:
                    # caco final menor que o piso: FUNDE no slot anterior (cobre até
                    # t1 sem criar corte de poucos frames)
                    if slots:
                        slots[-1]["dur_s"] += dur
                        slots[-1]["beats"] += dur / bd
                    break
                beats = dur / bd
            slots.append({"t": t, "dur_s": dur, "beats": beats, "secao": sec,
                          "burst": burst})
            t += dur
        return slots

    slots = _gerar(fator0)
    # Onda 3 — recalibração PÓS-quantização: o fator0 é estimado no spec CRU e
    # ignora o snap de meia-batida, o piso e as rajadas de fill — media ~+25% de
    # cortes (52,8 cpm real vs 41 de alvo). Mede o cpm EFETIVO e re-escala UMA
    # vez, ficando com o resultado mais perto do alvo. O alvo efetivo respeita o
    # ESTILO (calmo/intenso variam EM VOLTA do alvo por design: alvo/mult) e
    # janelas curtas (<15s, respiros do institucional) ficam de fora — lá o piso
    # domina e cpm não é uma medida de ritmo.
    alvo_cpm = float(perfil.get("cortes_por_min") or 0.0)
    if alvo_cpm > 0 and not so_fills and slots and (t1 - t0) >= 15.0:
        alvo_ef = alvo_cpm / max(mult, 1e-6)
        cpm1 = len(slots) / (t1 - t0) * 60.0
        if abs(cpm1 - alvo_ef) / alvo_ef > 0.05:
            slots2 = _gerar(fator0 * cpm1 / alvo_ef)
            if slots2:
                cpm2 = len(slots2) / (t1 - t0) * 60.0
                if abs(cpm2 - alvo_ef) < abs(cpm1 - alvo_ef):
                    slots = slots2
    return slots


# ---------------------------------------------------------------------------
# Grade de MARKERS (pedido do editor, 2026-08-01)
# ---------------------------------------------------------------------------
# O editor marcou na timeline do Premiere EXATAMENTE onde quer cada corte. Aqui
# não existe BPM, arco nem cpm: o ONDE cortar é dele, o QUE entra em cada vão
# continua 100% do Diretor.
MIN_VAO_S = 0.15   # abaixo disto não é corte, é piscada — funde com o vizinho


def cortes_da_camada(camada):
    """Tempos de corte LITERAIS da camada, em segundos de TIMELINE, ordenados e
    sem repetidos. Aceita `cut_times` e `cutTimes` — a camada chega crua do
    painel (JS) e o resto do brain fala snake_case."""
    brutos = (camada or {}).get("cut_times")
    if brutos is None:
        brutos = (camada or {}).get("cutTimes")
    if not isinstance(brutos, (list, tuple)):
        return []
    vals = []
    for v in brutos:
        try:
            t = float(v)
        except (TypeError, ValueError):
            continue
        if t >= 0:
            vals.append(t)
    vals.sort()
    out = []
    for t in vals:
        if out and t - out[-1] < 1e-9:
            continue
        out.append(t)
    return out


# ---------------------------------------------------------------------------
# Trilha VIRTUAL (leitura da timeline, 02/08/2026) — coords de TIMELINE
# ---------------------------------------------------------------------------
# O bloco `camada["trilha"]` vem do `trilha_timeline.py` e é SEMPRE em segundos
# de timeline. Fica separado de `camada["musica"]` (coords de ARQUIVO) de
# propósito: misturar os dois é a classe de bug que o CONTRATO chama de D2.
def energia_em(trilha, t0, t1):
    """Energia média da obra em [t0, t1), 0–1. `None` quando não há curva."""
    curva = (trilha or {}).get("energia") or {}
    v = curva.get("v") or []
    passo = float(curva.get("passo_s") or 0.0)
    if not v or passo <= 0:
        return None
    a = max(0, int(round(float(t0) / passo)))
    b = min(len(v), int(round(float(t1) / passo)))
    if b <= a:
        a = min(a, len(v) - 1)
        b = a + 1
    trecho = v[a:b]
    if not trecho:
        return None
    return float(sum(float(x) for x in trecho) / len(trecho))


def acento_em(trilha, t0, t1, limiar=1.6):
    """Tem um acento forte da música dentro deste vão?"""
    for f in ((trilha or {}).get("fills") or []):
        try:
            t = float(f.get("t"))
            inten = float(f.get("intensidade", 0))
        except (TypeError, ValueError):
            continue
        if inten >= limiar and t0 - 1e-6 <= t < t1:
            return True
    return False


def secoes_deslocadas(secoes, delta):
    """Move as faixas de seção em `delta` (de timeline pras coords do bloco)."""
    saida = {}
    for nome, faixa in (secoes or {}).items():
        if faixa and len(faixa) == 2:
            saida[nome] = [float(faixa[0]) - delta, float(faixa[1]) - delta]
    return saida


def energia_do_take(take):
    """Quanta energia o take TEM (0–1), pra casar com a da música no vão.

    Vem da decupagem de movimento: `mov.mag_media` quando existe (limiar de
    "intenso" no take_meta é 8.0), senão as `mov_tags`. Sem nenhum dos dois
    devolve None — e aí o casamento por energia fica desligado nesse take, em vez
    de inventar um número."""
    mov = take.get("mov") if isinstance(take.get("mov"), dict) else None
    if mov and mov.get("mag_media") is not None:
        try:
            return max(0.0, min(1.0, float(mov["mag_media"]) / 12.0))
        except (TypeError, ValueError):
            pass
    tags = take.get("mov_tags") or []
    for tag, valor in (("intenso", 0.85), ("orbita", 0.7),
                       ("suave", 0.35), ("estatico", 0.15)):
        if tag in tags:
            return valor
    return None


def planejar_slots_cortes(cortes, camada=None, t_ref=None):
    """Slots dos vãos LITERAIS entre cortes consecutivos (grade de markers).

    Mesmo shape de `planejar_slots` — {t, dur_s, beats, secao, burst} — para o
    resto do pipeline (atribuir_takes, XML) não saber a diferença. `t_ref` é a
    origem do bloco (default: o 1º corte); os slots saem em coords de BLOCO.

    Vão menor que MIN_VAO_S NÃO vira slot: ele é engolido pelo vão seguinte (ou,
    se for o último, somado no slot anterior) — a cobertura de [1º corte, último
    corte) continua exata. Retorna (slots, fundidos).

    TRILHA LIDA DA TIMELINE (02/08/2026): com `camada["trilha"]`, cada vão sabe em
    que SEÇÃO da música ele cai, quanta ENERGIA a música tem ali e se há um ACENTO
    dentro dele — é o que deixa o Diretor escolher take com a música, em vez de às
    cegas. As DURAÇÕES continuam literais: onde cortar é decisão do editor."""
    cortes = [float(c) for c in (cortes or [])]
    if len(cortes) < 2:
        return [], 0
    base = float(t_ref) if t_ref is not None else cortes[0]
    trilha = (camada or {}).get("trilha") or None
    secoes_tl = (trilha or {}).get("secoes") or {}
    secoes = ((camada or {}).get("musica") or {}).get("secoes") or {}

    def _slot(ini_abs, dur):
        """Um vão: `t` em coords de bloco, leitura da música em coords absolutas."""
        t = ini_abs - base
        slot = {"t": t, "dur_s": dur, "beats": 1.0,
                "secao": (secao_em(ini_abs, secoes_tl) if secoes_tl
                          else secao_em(t, secoes)),
                "burst": False}
        if trilha:
            energia = energia_em(trilha, ini_abs, ini_abs + dur)
            if energia is not None:
                slot["energia"] = round(energia, 4)
            slot["acento"] = acento_em(trilha, ini_abs, ini_abs + dur)
        return slot

    slots, fundidos, ini = [], 0, None
    for i in range(len(cortes) - 1):
        if ini is None:
            ini = cortes[i]
        dur = cortes[i + 1] - ini
        if dur < MIN_VAO_S:
            fundidos += 1     # `ini` fica onde está: o próximo corte fecha o vão
            continue
        slots.append(_slot(ini, dur))
        ini = None
    if ini is not None and cortes[-1] > ini:
        # sobrou um caco no fim (todos os vãos finais eram curtos): funde no
        # slot anterior; se não houver nenhum, o bloco inteiro é um slot só.
        resto = cortes[-1] - ini
        if slots:
            slots[-1]["dur_s"] += resto
        else:
            slots.append(_slot(ini, resto))
    return slots, fundidos


def _prox_fill(t, fills, limiar):
    fut = [float(f["t"]) for f in fills
           if float(f.get("intensidade", 0)) >= limiar and float(f["t"]) > t + 1e-6]
    return min(fut) if fut else float("inf")


# ---------------------------------------------------------------------------
# Escolha de takes (anti-repetição + corte centrado + arco por seção)
# ---------------------------------------------------------------------------
def _corte_centrado(take, dur_s, perfil):
    """Recorta `dur_s` do take conforme perfil["corte"]:
      "inicio"     — parte do IN da decupagem (a ação aparece desde o começo);
                     se o take tem peak_frac, centra no pico.
      "pico"       — centra no pico (peak_frac) quando existir, senão no meio.
      "source_mid" — centra no meio do take (comportamento medido da referência).
      "fim"        — termina no OUT da decupagem (a ação fecha com o corte).

    Nunca ultrapassa [in,out] do take (que já está dentro do original)."""
    ti, to = float(take["in"]), float(take["out"])
    janelas = take.get("janelasVisiveis") or []
    if janelas:
        fps = float(take.get("fps_origem") or 0)
        validas = []
        if fps > 0:
            for janela in janelas:
                try:
                    ji = max(ti, float(janela["inFrame"]) / fps)
                    jo = min(to, float(janela["outFrame"]) / fps)
                except (KeyError, TypeError, ValueError):
                    continue
                if jo > ji:
                    validas.append((ji, jo))
        if validas:
            ti, to = max(validas, key=lambda intervalo: intervalo[1] - intervalo[0])
    avail = max(0.0, to - ti)
    d = min(dur_s, avail)
    if d <= 0:
        d = avail
    modo = perfil.get("corte") or "inicio"
    if modo == "fim":
        return to - d, to
    pf = take.get("peak_frac")
    if modo == "inicio" and pf is None:
        return ti, ti + d
    if pf is not None and modo in ("inicio", "pico"):
        centro = ti + float(pf) * avail
    else:
        centro = (ti + to) / 2.0
    cin = centro - d / 2.0
    cout = centro + d / 2.0
    if cin < ti:
        cin, cout = ti, ti + d
    if cout > to:
        cout, cin = to, to - d
    return cin, cout


def _corte_reuso(take, dur_s, perfil, nuso, rng):
    """Recorte do take: 1º uso centrado (source_mid/pico); REUSOS caminham pela
    fonte (janelas deslocadas + jitter do rng seedado) — nunca o mesmo subclipe."""
    if take.get("janelasVisiveis"):
        return _corte_centrado(take, dur_s, perfil)
    if nuso <= 0:
        return _corte_centrado(take, dur_s, perfil)
    ti, to = float(take["in"]), float(take["out"])
    avail = max(0.0, to - ti)
    d = min(dur_s, avail)
    if d <= 0:
        return _corte_centrado(take, dur_s, perfil)
    folga = avail - d
    if folga <= 1e-6:                      # take justo: não há pra onde deslocar
        return ti, ti + d
    ordem = (0.15, 0.85, 0.35, 0.65)       # varre o take: começo, fim, meios
    frac = ordem[nuso - 1] if nuso <= len(ordem) else rng.random()
    frac = min(1.0, max(0.0, frac + rng.uniform(-0.08, 0.08)))
    cin = ti + folga * frac
    return cin, cin + d


def _norm_txt(s):
    """minúsculas sem acento, pra comparar `sujeito` (texto livre ruidoso)."""
    import unicodedata
    s = unicodedata.normalize("NFKD", str(s or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.lower().strip()


def _ts_key(take):
    """(tema, sujeito_norm) — chave de "mesma cena" pra NÃO-ADJACÊNCIA. Só vale
    quando `tema` é informativo (tags de visão presentes); sem tema devolve None
    e a não-adjacência fica DESLIGADA nesse take (não dá pra distinguir cena)."""
    tema = take.get("tema")
    if not tema:
        return None
    return (str(tema), _norm_txt(take.get("sujeito")))


def atribuir_takes(slots, pool, perfil, rng, fps, t_ref=0.0, cursor_frame=0,
                   estado=None, fixos=None):
    """Preenche os slots com takes do pool.

    `pool`: lista de takes já na ORDEM de preferência (narrativa/plano do LLM = o
    EIXO da montagem). `estado`: dict COMPARTILHADO entre chamadas (essencial pro
    institucional, que chama isto por janela de fala) — carrega o conjunto de
    índices já GASTOS e o último (tema,sujeito) emitido.

    Dois regimes, conforme `perfil["reuso"]`:
      • "nunca" (default, decisão do usuário): CONSUMO ÚNICO — cada take entra no
        máx. 1× no vídeo inteiro; 2 cortes seguidos nunca com mesmo tema+sujeito;
        esgotou o pool → ALONGA o clipe anterior; repete só em último caso (aviso).
      • "após_esgotar"/legado: rodízio + `dist_reuso_s` + `cap_por_arquivo`
        (retrocompat / seleção manual sem tags).

    GRADE TRAVADA EM FRAMES: a duração vem das bordas do slot na grade (base
    absoluta em `t_ref`), sem erro acumulado. Retorna (clips, cursor_frame_final)."""
    if not pool:
        return [], cursor_frame
    reuso = str(perfil.get("reuso", "nunca")).lower()
    if reuso == "nunca" and not perfil.get("permitir_repeticao"):
        return _atribuir_unico(slots, pool, perfil, rng, fps, t_ref,
                               cursor_frame, estado, fixos=fixos)
    return _atribuir_legado(slots, pool, perfil, rng, fps, t_ref, cursor_frame,
                            estado=estado, fixos=fixos)


def _atribuir_legado(slots, pool, perfil, rng, fps, t_ref=0.0, cursor_frame=0,
                     estado=None, fixos=None):
    """Regime antigo: rodízio + anti-repetição por TEMPO (`dist_reuso_s`) +
    `cap_por_arquivo`; reuso desloca o recorte. Mantido pra seleção manual e
    `permitir_repeticao=True`."""
    if not pool:
        return [], cursor_frame
    janela_cfg = int(perfil.get("janela_antirep", 3))
    dist_min = float(perfil.get("dist_reuso_s") or 0.0)
    cap = int(perfil.get("cap_por_arquivo") or 0)   # 0 = sem cap
    fila = list(range(len(pool)))  # índices em ordem de preferência (rodízio)
    ultimo_uso = {}                # src -> tempo (s) do último uso na timeline
    usos_src = {}
    usos_take = {}
    clips = []
    cf = cursor_frame
    estado = estado if estado is not None else {}
    fixos = dict(fixos or {})
    reservados_estado = estado.setdefault("reservados", set())
    reservados = set(reservados_estado) | {
        int(indice) for indice in fixos.values()
        if 0 <= int(indice) < len(pool)
    }
    for pos_slot, slot in enumerate(slots):
        # borda da timeline TRAVADA na grade (base absoluta = t_ref)
        ini_f = cf
        d_grade = (int(round((slot["t"] + slot["dur_s"] - t_ref) * fps))
                   - int(round((slot["t"] - t_ref) * fps)))
        d_grade = max(1, d_grade)
        dur_s = d_grade / fps
        agora_s = ini_f / fps

        def _cand(rel_len=False, rel_cap=False, rel_rec=False):
            out = []
            for i in fila:
                if i in reservados:
                    continue
                t = pool[i]
                if not rel_rec:
                    u = ultimo_uso.get(t["src"])
                    if u is not None and agora_s - u < dist_min:
                        continue
                if cap and not rel_cap and usos_src.get(t["src"], 0) >= cap:
                    continue
                if (not rel_len and int(round((float(t["out"]) - float(t["in"]))
                                              * fps)) < d_grade):
                    continue
                out.append(i)
            return out

        # relaxa na ordem: comprimento -> cap por arquivo -> anti-repetição
        fixo = fixos.get(pos_slot)
        if fixo is not None and 0 <= int(fixo) < len(pool):
            escolha = int(fixo)
            reservados.discard(escolha)
            reservados_estado.discard(escolha)
            take = pool[escolha]
            nuso = usos_take.get(escolha, 0)
            cin, cout = _corte_reuso(take, dur_s, perfil, nuso, rng)
            ti_f = int(round(float(take["in"]) * fps))
            to_f = int(round(float(take["out"]) * fps))
            d_f = min(d_grade, max(1, to_f - ti_f))
            centro_f = int(round((cin + cout) / 2.0 * fps))
            in_f = min(max(ti_f, centro_f - d_f // 2), to_f - d_f)
            out_f = in_f + d_f
            clips.append({
                "orig": take["orig"], "in_f": in_f, "out_f": out_f,
                "start_f": ini_f, "end_f": ini_f + d_f,
                "nome": take.get("nome") or take["src"], "src": take["src"],
            })
            # Footage curto não desloca o próximo marker/slot da grade.
            # A lacuna explícita será fechada pela escada de cobertura.
            cf = ini_f + d_grade
            ultimo_uso[take["src"]] = agora_s
            usos_take[escolha] = nuso + 1
            usos_src[take["src"]] = usos_src.get(take["src"], 0) + 1
            fila.remove(escolha)
            fila.append(escolha)
            continue

        idx_ok = (_cand() or _cand(rel_len=True)
                  or _cand(rel_len=True, rel_cap=True))
        forcou_reuso = not idx_ok
        if forcou_reuso:
            # todas as fontes "quentes" (material escasso): pega a mais FRIA
            # (uso mais antigo) — nunca a que acabou de aparecer
            idx_ok = _cand(rel_len=True, rel_cap=True, rel_rec=True)
            if not idx_ok and reservados:
                # O unico material restante esta guardado para uma ancora
                # posterior. Mantem a lacuna e nao gasta o take antes do drop.
                cf = ini_f + d_grade
                continue
            idx_ok = idx_ok or list(fila)
            idx_ok = sorted(idx_ok,
                            key=lambda i: ultimo_uso.get(pool[i]["src"], -1e18))
        if slot.get("secao") == "drop" and not forcou_reuso:
            # clímax: melhor score SÓ entre os primeiros da fila — a ordem da
            # estratégia/plano continua mandando (score é desempate local)
            cab = idx_ok[:janela_cfg + 3]
            escolha = max(cab, key=lambda i: float(pool[i].get("score", 0.0)))
        else:
            escolha = idx_ok[0]
        take = pool[escolha]
        nuso = usos_take.get(escolha, 0)
        cin, cout = _corte_reuso(take, dur_s, perfil, nuso, rng)
        ti_f = int(round(float(take["in"]) * fps))
        to_f = int(round(float(take["out"]) * fps))
        avail_f = max(1, to_f - ti_f)
        d_f = min(d_grade, avail_f)              # só encolhe se o take for curto (raro)
        centro_f = int(round((cin + cout) / 2.0 * fps))
        in_f = centro_f - d_f // 2
        if in_f < ti_f:
            in_f = ti_f
        if in_f + d_f > to_f:
            in_f = to_f - d_f
        out_f = in_f + d_f
        clips.append({
            "orig": take["orig"], "in_f": in_f, "out_f": out_f,
            "start_f": ini_f, "end_f": ini_f + d_f,
            "nome": take.get("nome") or take["src"], "src": take["src"],
        })
        # Preserva a próxima fronteira medida mesmo se este take for curto.
        cf = ini_f + d_grade
        ultimo_uso[take["src"]] = agora_s
        usos_take[escolha] = nuso + 1
        usos_src[take["src"]] = usos_src.get(take["src"], 0) + 1
        # rodízio: manda o usado pro fim da fila de preferência
        fila.remove(escolha)
        fila.append(escolha)
    return clips, cf


def _pode_alongar(prev, d_grade, alongar_max, fps):
    """Dá pra esticar o clipe anterior por mais `d_grade` frames? Precisa de
    footage na fonte E ficar dentro de `alongar_max`× a duração base planejada."""
    if prev is None:
        return False
    if prev.get("_take_out_f") is None or prev.get("_dur_base_f") is None:
        return False
    if prev["out_f"] + d_grade > prev["_take_out_f"]:      # sem footage na fonte
        return False
    novo = (prev["end_f"] - prev["start_f"]) + d_grade
    return novo <= alongar_max * prev["_dur_base_f"] + 1e-6


def _estender(prev, d_grade):
    """Estica o clipe anterior pra engolir o slot atual (sem novo corte)."""
    prev["out_f"] += d_grade
    prev["end_f"] += d_grade


def _casar_energia(pool, idx, energia_slot, janela_cfg):
    """Dentro da CABEÇA da fila, o take cuja energia mais se parece com a da
    música naquele vão. A ordem-eixo (narrativa/plano do LLM) continua mandando:
    isto só desempata os primeiros — nunca reordena a estratégia inteira.
    Devolve None quando nenhum take da cabeça sabe dizer sua energia."""
    if energia_slot is None:
        return None
    cabeca = idx[:janela_cfg + 3]
    medidos = [(i, energia_do_take(pool[i])) for i in cabeca]
    medidos = [(i, e) for i, e in medidos if e is not None]
    if not medidos:
        return None
    return min(medidos, key=lambda par: (abs(par[1] - energia_slot),
                                         cabeca.index(par[0])))[0]


def _escolher_unico(pool, usados, prev_ts, d_grade, fps, secao, janela_cfg,
                    energia_slot=None, reservados=None):
    """Índice do próximo take INÉDITO respeitando não-adjacência e comprimento.
    Relaxa nessa ordem: comprimento -> não-adjacência. Devolve None se acabou.

    Com a trilha lida (energia do vão conhecida), a escolha casa a energia da
    música com a do take; sem ela, vale a regra de sempre (no clímax, o melhor
    score da cabeça da fila)."""
    def cands(rel_len, rel_adj):
        out = []
        for i in range(len(pool)):
            if i in usados or i in (reservados or set()):
                continue
            t = pool[i]
            if not rel_adj and prev_ts is not None:
                k = _ts_key(t)
                if k is not None and k == prev_ts:
                    continue
            if (not rel_len and int(round((float(t["out"]) - float(t["in"]))
                                          * fps)) < d_grade):
                continue
            out.append(i)
        return out
    idx = (cands(False, False) or cands(True, False)
           or cands(False, True) or cands(True, True))
    if not idx:
        return None
    casado = _casar_energia(pool, idx, energia_slot, janela_cfg)
    if casado is not None:
        return casado
    if secao == "drop":
        # clímax: melhor score entre a cabeça da fila (a ordem-eixo continua mandando)
        cab = idx[:janela_cfg + 3]
        return max(cab, key=lambda i: float(pool[i].get("score", 0.0)))
    return idx[0]


def _escolher_repeticao(pool, prev_ts, d_grade, fps, excluidos=None):
    """Último recurso (pool ESGOTADO e não deu pra alongar): repete o take mais
    LONGO, evitando o mesmo tema+sujeito do anterior quando possível."""
    ordem = sorted((i for i in range(len(pool)) if i not in (excluidos or set())),
                   key=lambda i: -(float(pool[i]["out"]) - float(pool[i]["in"])))
    if not ordem:
        return None
    for i in ordem:
        if prev_ts is None or _ts_key(pool[i]) != prev_ts:
            return i
    return ordem[0]


def _atribuir_unico(slots, pool, perfil, rng, fps, t_ref, cursor_frame, estado,
                    fixos=None):
    """CONSUMO ÚNICO: cada take no máx. 1× no vídeo, sem 2 cenas iguais seguidas;
    esgotou -> alonga o anterior; repete só em último caso (conta em estado)."""
    estado = estado if estado is not None else {}
    usados = estado.setdefault("usados", set())        # índices do POOL já gastos
    alongar_max = float(perfil.get("alongar_max") or 1.6)
    janela_cfg = int(perfil.get("janela_antirep", 3))
    prev_ts = estado.get("ultimo_ts")
    clips = []
    cf = cursor_frame
    fixos = dict(fixos or {})
    reservados_estado = estado.setdefault("reservados", set())
    reservados = set(reservados_estado) | {
        int(indice) for indice in fixos.values()
        if 0 <= int(indice) < len(pool)
    }
    for pos_slot, slot in enumerate(slots):
        ini_f = cf
        d_grade = (int(round((slot["t"] + slot["dur_s"] - t_ref) * fps))
                   - int(round((slot["t"] - t_ref) * fps)))
        d_grade = max(1, d_grade)
        prev = clips[-1] if clips else None
        fixo = fixos.get(pos_slot)
        if fixo is not None and 0 <= int(fixo) < len(pool):
            escolha = int(fixo)
            reservados.discard(escolha)
            reservados_estado.discard(escolha)
            if escolha in usados:
                estado["repetiu"] = estado.get("repetiu", 0) + 1
        else:
            escolha = _escolher_unico(pool, usados, prev_ts, d_grade, fps,
                                      slot.get("secao"), janela_cfg,
                                      energia_slot=slot.get("energia"),
                                      reservados=reservados)
        if escolha is None:
            # pool esgotado: ALONGA o anterior (sem novo corte) se der; senão repete
            if _pode_alongar(prev, d_grade, alongar_max, fps):
                _estender(prev, d_grade)
                cf = prev["end_f"]
                continue
            if perfil.get("_sem_repeticao_absoluta"):
                tem_fixo_adiante = any(
                    pos_fixo > pos_slot
                    and 0 <= int(indice_fixo) < len(pool)
                    for pos_fixo, indice_fixo in fixos.items()
                )
                if tem_fixo_adiante:
                    # Material escasso: deixa o vão vazio, mas não perde um take
                    # que o editor reservou para um drop posterior.
                    cf = ini_f + d_grade
                    continue
                break
            escolha = _escolher_repeticao(
                pool, prev_ts, d_grade, fps, excluidos=reservados)
            if escolha is None:
                cf = ini_f + d_grade
                continue
            estado["repetiu"] = estado.get("repetiu", 0) + 1
        take = pool[escolha]
        dur_s = d_grade / fps
        cin, cout = _corte_centrado(take, dur_s, perfil)
        ti_f = int(round(float(take["in"]) * fps))
        to_f = int(round(float(take["out"]) * fps))
        avail_f = max(1, to_f - ti_f)
        d_f = min(d_grade, avail_f)
        centro_f = int(round((cin + cout) / 2.0 * fps))
        in_f = centro_f - d_f // 2
        if in_f < ti_f:
            in_f = ti_f
        if in_f + d_f > to_f:
            in_f = to_f - d_f
        out_f = in_f + d_f
        clips.append({
            "orig": take["orig"], "in_f": in_f, "out_f": out_f,
            "start_f": ini_f, "end_f": ini_f + d_f,
            "nome": take.get("nome") or take["src"], "src": take["src"],
            "_take_out_f": to_f, "_dur_base_f": d_grade,
        })
        # Preserva CPM/markers: o cursor segue a grade, não o take encurtado.
        cf = ini_f + d_grade
        usados.add(escolha)
        prev_ts = _ts_key(take) if _ts_key(take) is not None else prev_ts
    estado["ultimo_ts"] = prev_ts
    return clips, cf


# ---------------------------------------------------------------------------
# XMEML da montagem — formato da sequência-mãe, originais linkados
# ---------------------------------------------------------------------------
def _xml_escape(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def _norm(p):
    return str(p).replace("\\", "/")


class _Arquivos:
    """Gera <file> uma vez por original e referencia por id depois (igual decupar_ouro)."""

    def __init__(self, resolucoes, tb, ntsc):
        self.files = {}
        self.emit = set()
        self.res = {_norm(k): v for k, v in (resolucoes or {}).items()}
        self.tb, self.ntsc = tb, ntsc

    def el(self, orig, out_f, tipo="video"):
        key = _norm(orig)
        if key not in self.files:
            base = key.rsplit("/", 1)[-1]
            self.files[key] = {"id": f"file-{len(self.files) + 1}", "name": base, "max": out_f}
        self.files[key]["max"] = max(self.files[key]["max"], out_f)
        f = self.files[key]
        if f["id"] in self.emit:
            return f'<file id="{f["id"]}"/>'
        self.emit.add(f["id"])
        url = "file://localhost/" + quote(key, safe="/:")
        rate = _rate(self.tb, self.ntsc)
        if tipo == "audio":
            media = (f"<media><audio><samplecharacteristics>"
                     f"<depth>16</depth><samplerate>48000</samplerate>"
                     f"</samplecharacteristics><channelcount>2</channelcount></audio></media>")
        else:
            w, h = self.res.get(key, [1920, 1080])
            # declara TAMBEM <audio>: arquivos de camera tem trilha e, sem isso, um
            # clipitem de audio do MESMO arquivo (a FALA do institucional) nao linka
            # o som -> o depoimento entra MUDO. Inocuo pro B-roll (audio so' entra na
            # timeline se houver clipitem de audio referenciando o file).
            media = (f"<media><video><samplecharacteristics>{rate}"
                     f"<width>{w}</width><height>{h}</height>"
                     f"</samplecharacteristics></video>"
                     f"<audio><samplecharacteristics><depth>16</depth>"
                     f"<samplerate>48000</samplerate></samplecharacteristics>"
                     f"<channelcount>2</channelcount></audio></media>")
        return (f'<file id="{f["id"]}"><name>{_xml_escape(f["name"])}</name>'
                f'<pathurl>{url}</pathurl>{rate}<duration>{f["max"]}</duration>{media}</file>')


def _clipitem(cid, clip, arqs, tb, ntsc, fps_float, tipo="video"):
    in_f, out_f = clip["in_f"], clip["out_f"]
    start_f, end_f = clip["start_f"], clip["end_f"]
    d = max(1, end_f - start_f)
    nome = _xml_escape(clip.get("nome") or "clip")
    # pproTicks IGUAL ao decupar_ouro: round(frame / fps * TICKS)
    tin = round(in_f / fps_float * TICKS)
    tout = round(out_f / fps_float * TICKS)
    st = ("<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>"
          if tipo == "audio" else "")
    return (f'<clipitem id="{cid}"><name>{nome}</name><enabled>TRUE</enabled>'
            f'<duration>{d}</duration>{_rate(tb, ntsc)}'
            f'<start>{start_f}</start><end>{end_f}</end>'
            f'<in>{in_f}</in><out>{out_f}</out>'
            f'<pproTicksIn>{tin}</pproTicksIn><pproTicksOut>{tout}</pproTicksOut>'
            f'{arqs.el(clip["orig"], out_f, tipo)}{st}</clipitem>')


def montar_xmeml(seq, vtracks, atracks, resolucoes, seq_nome="RASCUNHO"):
    """Escreve o XMEML da montagem.

    seq: {fps,w,h}. vtracks: lista de tracks de vídeo (cada uma = lista de clips,
    de baixo pra cima: V1 primeiro). atracks: idem pra áudio (a música é 1 clipe
    SEM efeitos). resolucoes: {caminho_original: [w,h]}."""
    fps = float(seq.get("fps") or 29.97)
    ntsc = abs(fps - round(fps)) > 1e-3
    tb = int(round(fps))
    w = int(seq.get("w") or 1920)
    h = int(seq.get("h") or 1080)
    arqs = _Arquivos(resolucoes, tb, ntsc)
    counter = [0]

    def render_track(clips, tipo):
        out = []
        for c in clips:
            counter[0] += 1
            out.append(_clipitem(f"clipitem-{counter[0]}", c, arqs, tb, ntsc, fps, tipo))
        return "".join(out)

    fim = 1
    vxml = []
    for clips in vtracks:
        if clips:
            fim = max(fim, max(c["end_f"] for c in clips))
        vxml.append(f"<track>{render_track(clips, 'video')}</track>")
    axml = []
    for clips in (atracks or []):
        if clips:
            fim = max(fim, max(c["end_f"] for c in clips))
        axml.append(f'<track>{render_track(clips, "audio")}</track>')

    par = "<pixelaspectratio>square</pixelaspectratio>"
    fmt = (f"<format><samplecharacteristics>{_rate(tb, ntsc)}"
           f"<width>{w}</width><height>{h}</height>{par}"
           f"<fielddominance>none</fielddominance></samplecharacteristics></format>")
    audio_media = ""
    if axml:
        # trilha de música: SEM <filter> (sem efeitos), por contrato
        audio_media = f"<audio>{''.join(axml)}</audio>"
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4">'
            f'<sequence id="sequence-1"><name>{_xml_escape(seq_nome)}</name>'
            f'<duration>{fim}</duration>{_rate(tb, ntsc)}'
            f'<media><video>{fmt}{"".join(vxml)}</video>{audio_media}</media>'
            '</sequence></xmeml>')


def clipe_musica(fonte_audio, dur_s, fps, ate_s=None, start_f=0):
    """Clipe de áudio da música (SEM efeitos), do começo do arquivo (in 0).

    `start_f` = frame de início na timeline do rascunho (>0 quando é a música de um
    bloco depois do 1º, na concatenação multi-BPM região). `ate_s` capa a música no
    tamanho REAL usado (avanço de vídeo do bloco)."""
    if not fonte_audio:
        return None
    fim_s = dur_s if ate_s is None else min(dur_s, ate_s)
    out_f = max(1, int(round(fim_s * fps)))
    nome = _norm(fonte_audio).rsplit("/", 1)[-1]
    return {"orig": fonte_audio, "in_f": 0, "out_f": out_f,
            "start_f": start_f, "end_f": start_f + out_f, "nome": nome, "src": nome}
