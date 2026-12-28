# -*- coding: utf-8 -*-
"""M3 — Gerador de PARTITURA de montagem.

Amostra a partitura da RECEITA (styledna medido ou nicho) música por música,
respeitando REGRAS DURAS de composição que o motor atual viola:

  1. nunca 3 durações "similares" (±tolerância) seguidas — dentro da RAJADA a regra
     vale trocando o nº de frames (2f/3f), nunca esticando o take além do teto;
  2. depois de uma rajada (burst) vem RESPIRO ou HERO — nunca outra rajada colada;
  3. HERO no drop quando a receita pede (heroes.frac_no_drop);
  4. ANCORAGEM MUSICAL (regra declarada 09/jul): corte fora do grid NUNCA é offset
     aleatório — crava num ONSET real de outra camada (acordes/leads/brass graves =
     `musica["onsets_harmonicos"]`). Camada rápida (hats/arps) só em janela curta
     antes de fim de compasso longo (`ancoragem.camada_rapida` da receita). Sem
     onsets na análise da música, TODO corte cai no beat (fail-closed: nada de
     síncope inventada);
  5. corte no PICO do take (peak_frac via gramatica.fatiar), não no meio;
  6. seed reprodutível (mesma seed -> mesma partitura; seeds diferentes -> variantes);
  7. DROP NO GRID (regra declarada 09/jul, verbatim: "o drop eu sempre corto no grid,
     o take do drop sempre é cortado na batida exata do drop, nunca em sincope, é um
     padrao meu"): o corte de ENTRADA do take que cai no drop crava EXATAMENTE em
     `drop_s` (offset zero, sem sorteio). O slot anterior é encurtado pra fronteira
     cair no drop. Regra DURA, inviolável (`drop_no_grid.ativo` na receita; default
     ativo);
  8. RAJADA = takes de no máximo `rajada_regra.max_frames` FRAMES (declarado 09/jul:
     3 frames), no fps da timeline (`musica["fps"]`, fallback 30 — propriedade do
     alvo de render, não número de estilo);
  9. ABERTURA (regra declarada 09/jul): o 1º take segue a ordem fachada/rua > drone >
     espaço vazio (bloco `abertura` da receita); sem candidato no pool, degrada com
     aviso leigo no motivo (nunca falha).

Saída: `plano_partitura.json` = {meta, eventos:[{t_timeline_s, movimento, take_id,
in_s, out_s, velocidade, motivo_leigo, secao, dur_timeline_s, ancora}]}. in_s/out_s em
tempo do ARQUIVO original (regra da casa). Nenhum número de ESTILO é hardcoded:
durações, densidade, mix de ancoragem e presença de movimentos SAEM da receita; os
limiares de gramática vêm do bloco calibrável (ver gramatica.limiares_padrao).
"""
from __future__ import annotations

import random
from typing import Any

from . import cronologico as _cronologico   # aliased: 'cronologico' é nome de parâmetro


def _meta_ordem_editor(n: int) -> dict[str, Any]:
    """WP5f — «A minha» ordem: a lista chega na ordem em que o editor deixou os
    clipes (timeline/seleção) e é servida assim, sem olhar hora de gravação.
    Mesmo shape de `cronologico.ordenar_por_gravacao` pra quem lê o meta."""
    return {"ordenado_por": "editor", "confiavel": True, "degradado": False,
            "n_com_timestamp": 0, "fonte_ts": {"editor": int(n)}, "aviso": None}
from . import emenda, esquema, gramatica
from .gramatica import Take

# tolerância de "durações similares" — vem da receita (repeticao.tolerancia_frac);
# este é só o fallback se a receita não trouxer.
_TOL_FALLBACK = 0.15
_MIN_SLOT_BEATS = 0.25          # piso físico de um plano (nunca menor que 1/16)


# --------------------------- amostragem de duração ---------------------------
def _amostrar_beats(rng: random.Random, p10: float, p50: float, p90: float) -> float:
    """Amostra uma duração (em beats) de uma distribuição ancorada nos quantis da
    receita. Inversa da CDF por interpolação linear em u, com caudas estendidas pra
    não colar nos quantis. Sempre >= piso físico."""
    p10 = max(_MIN_SLOT_BEATS, p10)
    p50 = max(p10, p50)
    p90 = max(p50, p90)
    # pontos de controle (u -> valor): caudas em 0.6*p10 e 1.35*p90
    us = [0.0, 0.10, 0.50, 0.90, 1.0]
    vs = [0.6 * p10, p10, p50, p90, 1.35 * p90]
    u = rng.random()
    for i in range(len(us) - 1):
        if us[i] <= u <= us[i + 1]:
            frac = (u - us[i]) / (us[i + 1] - us[i]) if us[i + 1] > us[i] else 0.0
            v = vs[i] + frac * (vs[i + 1] - vs[i])
            return max(_MIN_SLOT_BEATS, v)
    return max(_MIN_SLOT_BEATS, p50)


def _similar(a: float, b: float, tol: float) -> bool:
    m = (a + b) / 2.0
    return m > 0 and abs(a - b) / m <= tol


# --------------------------- seções e síncope ---------------------------
def _secao_de(t: float, secoes: dict[str, list]) -> str:
    for nome, faixa in secoes.items():
        a, b = float(faixa[0]), float(faixa[1])
        if a <= t < b:
            return nome
    return "fade"


def _perto_de_fill(t: float, fills: list, bar_s: float) -> bool:
    for f in fills:
        ft = f["t"] if isinstance(f, dict) else float(f)
        if abs(t - ft) <= 0.5 * bar_s:
            return True
    return False


def _onset_perto(g: float, onsets: list[float], janela_s: float,
                 min_off_s: float) -> float | None:
    """Onset mais próximo de `g` com min_off < |onset-g| <= janela (fora do grid mas
    dentro da banda). Lista pequena: busca linear serve."""
    melhor = None
    for o in onsets:
        d = abs(o - g)
        if min_off_s < d <= janela_s and (melhor is None or d < abs(melhor - g)):
            melhor = o
    return melhor


def _em_janela_rapida(g: float, fase: float, bar_s: float,
                      camada_rapida: dict[str, Any], periodo: float) -> bool:
    """A camada RÁPIDA só pode ancorar em janela curta ANTES do fim de um compasso
    longo (declarado 09/jul: 'só uso em momentos mt curtos, antes de fim de
    compassos longos'). Compasso longo = a cada `a_cada_compassos` compassos."""
    janela_s = float(camada_rapida.get("janela_max_beats", 1.0)) * periodo
    a_cada = max(1, int(camada_rapida.get("a_cada_compassos", 4)))
    bloco_s = a_cada * bar_s
    if bloco_s <= 0:
        return False
    resto = (g - fase) % bloco_s
    return (bloco_s - resto) <= janela_s


def _cria_3_similares(d_beats: float, ult_durs: list[float], tol: float) -> bool:
    """True se emendar `d_beats` depois de `ult_durs` criaria 3 durações similares
    seguidas (regra dura 1)."""
    return (len(ult_durs) >= 2 and _similar(ult_durs[-1], ult_durs[-2], tol)
            and _similar(d_beats, ult_durs[-1], tol))


def _dur_burst_frames(rng: random.Random, ult_durs: list[float], tol: float,
                      periodo: float, fps: float, max_frames: int) -> float:
    """RAJADA em frames (regra dura 8, declarada 09/jul): a duração de um slot de
    rajada é k FRAMES no fps da timeline, k <= max_frames (da receita). Dentro da
    rajada a regra 1 vale trocando o nº de frames (2f/3f), nunca esticando o take
    além do teto declarado. Retorna a duração em BEATS."""
    quadro = 1.0 / max(1.0, fps)
    ks = list(range(max(1, max_frames - 1), max_frames + 1))     # ex.: [2, 3]
    ok = [k for k in ks if not _cria_3_similares(k * quadro / periodo, ult_durs, tol)]
    k = rng.choice(ok or ks)
    return k * quadro / periodo


def _snap_pro_drop(g: float, d_s: float, drop_s: float, piso_s: float,
                   periodo: float, ult_durs: list[float],
                   tol: float) -> tuple[float, bool]:
    """DROP NO GRID (regra dura 7, declarada 09/jul): se o slot atual cruzaria o
    drop (ou terminaria raspando nele, a menos de um piso), a fronteira é movida
    pra cair EXATAMENTE em `drop_s` — o slot anterior encurta (ou estica até um
    piso) pra isso. O slot seguinte então COMEÇA no drop com offset zero.

    `drop_s` é ESCALAR (um drop por música). Suporte a múltiplos drops está em
    brainstorming com o editor — esta função já isola a lógica pra ser chamada
    por-drop quando o design fechar; NÃO implementar lista antes disso.

    Conflito regra 1 × regra 7: se a duração cravada criaria 3 similares seguidas,
    divide [g, drop] em 62%/38% — o slot atual fica com 62% e o SEGUINTE (38%,
    fora da tolerância por construção) crava no drop na próxima iteração.

    Retorna (d_s_ajustado, termina_no_drop)."""
    if g >= drop_s - 1e-9:
        return d_s, False
    if g + d_s < drop_s - piso_s:
        return d_s, False                     # slot ainda longe do drop
    d_snap = drop_s - g
    # divisão 62/38 só quando há conflito real e espaço físico (>= ~2 frames)
    if d_snap >= 0.06 and _cria_3_similares(d_snap / periodo, ult_durs, tol):
        return 0.62 * d_snap, False
    return d_snap, True


# --------------------------- MULTI-DROP: leitura + tratamentos ---------------------------
def _ler_drops(musica: dict[str, Any]) -> list[dict[str, Any]]:
    """Normaliza a lista de drops (decisão travada 1). Cada drop vira
    {'t': seg, 'intensidade': float|None}, ORDENADO por tempo.

    RETROCOMPAT: sem `drops` mas com `drop_s` escalar -> lista de 1 (intensidade None).
    Aceita item número OU dict {'t':.., 'intensidade':..}. `drop_s` escalar convive com
    `drops` (drops vence). Fora da faixa (t<=0 ou t>=dur) é descartado silenciosamente só
    se claramente inválido."""
    brutos = musica.get("drops")
    if brutos is None:
        dv = musica.get("drop_s")
        if isinstance(dv, (int, float)):
            return [{"t": float(dv), "intensidade": None}]
        return []
    out: list[dict[str, Any]] = []
    for d in brutos:
        if isinstance(d, dict):
            if d.get("t") is None:
                continue
            out.append({"t": float(d["t"]),
                        "intensidade": (None if d.get("intensidade") is None
                                        else float(d["intensidade"]))})
        elif isinstance(d, (int, float)):
            out.append({"t": float(d), "intensidade": None})
    out.sort(key=lambda x: x["t"])
    return out


def _combo_suportado(combo: list[str], cap: dict[str, bool]) -> bool:
    """O movimento CRAVADO do combo (último) é honrável pelo pool? (leads default só
    usam burst, que sempre renderiza; slowmo/ramp dependem de `cap`)."""
    drop_mov = combo[-1] if combo else "hero"
    if drop_mov == "slowmo":
        return bool(cap.get("slowmo"))
    if drop_mov == "ramp":
        return bool(cap.get("ramp"))
    return True


def _ladder_tratamentos(cap: dict[str, bool], receita: dict[str, Any]) -> list[list[str]]:
    """Escada de TRATAMENTOS por drop (menor -> maior), calibrável no styledna
    (`drops_tratamento.escada`, com fonte). Cada combo = lista de movimentos; o ÚLTIMO é
    cravado NO drop (offset zero), os anteriores são a APROXIMAÇÃO (rajada de entrada).
    Filtrada pelo que o pool honra. Default (fonte = regra declarada 09/jul + calibrável):
    hero segurado < rajada+hero < câmera-lenta < rajada+câmera-lenta."""
    bloco = receita.get("drops_tratamento") or {}
    escada = esquema.ler(bloco, "escada", None)
    if escada:
        filtrada = [list(c) for c in escada if _combo_suportado(list(c), cap)]
        return filtrada or [["hero"]]
    base = [["hero"], ["burst", "hero"]]
    if cap.get("slowmo"):
        base += [["slowmo"], ["burst", "slowmo"]]
    return base


def _bump_distinto(rung: int, ladder: list[list[str]], evitar: list[str]) -> list[str]:
    """Retorna o combo distinto de `evitar` mais próximo de `rung` (contraste deliberado).
    Varre rung±1, rung±2… Se a escada só tem 1 combo, devolve ele mesmo (o avaliador
    depois anota a impossibilidade de contraste)."""
    R = len(ladder)
    for passo in range(1, R + 1):
        for cand_rung in (rung + passo, rung - passo):
            if 0 <= cand_rung < R and ladder[cand_rung] != evitar:
                return list(ladder[cand_rung])
    return list(ladder[rung])


def _atribuir_tratamentos(drops: list[dict[str, Any]], ladder: list[list[str]],
                          receita: dict[str, Any]) -> list[list[str]]:
    """Atribui um tratamento a CADA drop (composição 1+3+4 da spec):

      - HIERARQUIA (4): drop mais INTENSO -> rung maior (independe de ser 1º ou último).
      - CRESCER no empate (1): intensidades ~iguais (dentro de `banda_empate`) ou ausentes
        -> o tratamento cresce pro FINAL (calibrável `crescer`).
      - CONTRASTE deliberado (3): drops VIZINHOS no tempo nunca com o mesmo combo (bump).

    Puro e determinístico (não usa rng: hierarquia+crescer já ordenam sem sorteio)."""
    D, R = len(drops), len(ladder)
    if D == 0:
        return []
    bloco = receita.get("drops_tratamento") or {}
    banda = float(esquema.ler(bloco, "banda_empate", 0.08))
    crescer = bool(esquema.ler(bloco, "crescer", True))
    inten = [d.get("intensidade") for d in drops]
    tem_inten = all(x is not None for x in inten)

    idxs = list(range(D))
    if tem_inten:
        # agrupa por "nível" (intensidade arredondada à banda): dentro do nível, empate
        # desempata por tempo -> crescer pro final. Ordem asc = do mais fraco pro forte.
        def chave(i):
            nivel = round(inten[i] / banda) if banda > 0 else inten[i]
            return (nivel, i if crescer else -i)
        ordem = sorted(idxs, key=chave)
    else:
        ordem = idxs if crescer else list(reversed(idxs))   # crescer pro final

    rung_de: dict[int, int] = {}
    for rank, i in enumerate(ordem):
        rung_de[i] = round(rank / (D - 1) * (R - 1)) if D > 1 else R - 1
    combos = [list(ladder[rung_de[i]]) for i in range(D)]
    for i in range(1, D):                          # contraste entre vizinhos no tempo
        if combos[i] == combos[i - 1]:
            combos[i] = _bump_distinto(rung_de[i], ladder, combos[i - 1])
    return combos


def _ancorar_corte(rng: random.Random, g: float, receita: dict[str, Any],
                   mus: dict[str, Any]) -> tuple[float, str]:
    """ANCORAGEM do corte (regra declarada 09/jul): devolve (offset_s, ancora).
    ancora ∈ {beat, harmonico, rapido}. Corte fora do grid crava num ONSET REAL
    (nunca offset aleatório); sem onset disponível na janela, cai pro beat
    (fail-closed). O mix beat×harmônico×rápido vem da receita (`ancoragem` medida;
    fallback: microtiming.frac_no_grid)."""
    anc = receita.get("ancoragem") or {}
    mt = receita.get("microtiming") or {}
    onsets_h = mus.get("onsets_h") or []
    onsets_r = mus.get("onsets_r") or []
    periodo = mus["periodo"]

    frac_beat = esquema.ler(anc, "frac_beat", None)
    if frac_beat is None:
        frac_beat = esquema.ler(mt, "frac_no_grid", 0.3)
    frac_harm = esquema.ler(anc, "frac_harmonico", 1.0 - frac_beat)
    frac_rap = esquema.ler(anc, "frac_rapido", 0.0)

    # janela de busca de onset: banda de offset medida, com teto de meio período
    p10 = abs(esquema.ler(mt, "offset_ms_p10", -160.0)) / 1000.0
    p90 = abs(esquema.ler(mt, "offset_ms_p90", 160.0)) / 1000.0
    janela = min(0.45 * periodo, max(p10, p90, 0.06))
    min_off = float(esquema.ler(anc, "tolerancia_ms", 40.0)) / 1000.0

    pode_rapida = (bool(onsets_r)
                   and _em_janela_rapida(g, mus["fase"], mus["bar_s"],
                                         anc.get("camada_rapida") or {}, periodo))
    pesos = [("beat", max(0.0, frac_beat)), ("harmonico", max(0.0, frac_harm)),
             ("rapido", max(0.0, frac_rap) if pode_rapida else 0.0)]
    total = sum(p for _, p in pesos) or 1.0
    u = rng.random() * total
    escolha = "beat"
    for nome, p in pesos:
        if u < p:
            escolha = nome
            break
        u -= p

    if escolha == "harmonico":
        o = _onset_perto(g, onsets_h, janela, min_off)
        if o is not None:
            return o - g, "harmonico"
    elif escolha == "rapido":
        o = _onset_perto(g, onsets_r, janela, min_off)
        if o is not None:
            return o - g, "rapido"
    return 0.0, "beat"


# --------------------------- escolha de take ---------------------------
class _Estoque:
    """Serve cada take elegivel uma vez, com preferencia por movimento.

    A montagem inteira compartilha este estoque: trocar de movimento nao libera
    novamente um take ja usado. A seed continua decidindo apenas entre os ainda
    disponiveis.
    """

    def __init__(self, takes: list[Take], rng: random.Random, evitar_ultimos: int = 4,
                 *, config_emenda: dict[str, Any] | None = None,
                 seq_w: float | None = None, seq_h: float | None = None):
        self.takes = list(takes)
        self.rng = rng
        self.evitar = evitar_ultimos
        self.recentes: list[str] = []
        self.recentes_cena: list[str] = []
        self.evitar_cena = 6        # janela de espaçamento de cena (calibrável)
        self.usados: set[str] = set()
        self.reserva_fechamento: str | None = None
        self.estado_emenda = emenda.EstadoEmenda(
            config=config_emenda or emenda.configuracao_padrao(),
            seq_w=seq_w, seq_h=seq_h)
        self.ultima_decisao: dict[str, Any] | None = None

    def _pref_key(self, mov: str):
        if mov == "hero":
            return lambda t: (t.nota_juiz if t.nota_juiz is not None else 0.0)
        if mov in ("burst", "slowmo", "ramp"):
            return lambda t: (t.mag_media if t.mag_media is not None else 0.0)
        return None

    @staticmethod
    def _score_base(take: Take, key: Any) -> float:
        valor = key(take) if key is not None else take.nota_juiz
        try:
            return float(valor) * 100.0
        except (TypeError, ValueError):
            return 0.0

    def _marcar_cena(self, take: Take) -> None:
        cid = getattr(take, "cena_id", None)
        if cid:
            self.recentes_cena.append(cid)
            if len(self.recentes_cena) > self.evitar_cena:
                self.recentes_cena.pop(0)

    def registrar(self, take: Take, contexto: dict[str, Any] | None = None,
                  decisao: dict[str, Any] | None = None) -> None:
        if decisao is None:
            decisao = self.estado_emenda.pontuar(take, contexto)
        self.estado_emenda.registrar(take, decisao)
        self.ultima_decisao = decisao
        self.usados.add(take.id)
        self._marcar_cena(take)
        self.recentes.append(take.id)
        if len(self.recentes) > self.evitar:
            self.recentes.pop(0)

    def fixar(self, take: Take):
        """Reserva uma escolha explicita para ela nao ser gasta antes do drop."""
        if take is not None:
            self.usados.add(take.id)

    def tem_candidato(self, mov: str, limiares: dict[str, Any],
                      aceitar_optical_flow: bool) -> bool:
        """Consulta SEM consumir: ainda existe take disponivel pra este movimento?"""
        return any(t.id not in self.usados
                   and gramatica.elegivel(mov, t, limiares,
                                          aceitar_optical_flow=aceitar_optical_flow)[0]
                   for t in self.takes)

    def reservar_fechamento(self, limiares: dict[str, Any],
                            aceitar_optical_flow: bool) -> bool:
        """Segura um take capaz de FECHAR uma rajada (respiro OU hero) antes de
        ela comecar — os bursts nao podem consumi-lo. Retorna se conseguiu."""
        if (self.reserva_fechamento is not None
                and self.reserva_fechamento not in self.usados):
            return True
        for t in self.takes:
            if t.id in self.usados:
                continue
            if (gramatica.elegivel("respiro", t, limiares,
                                   aceitar_optical_flow=aceitar_optical_flow)[0]
                    or gramatica.elegivel("hero", t, limiares,
                                          aceitar_optical_flow=aceitar_optical_flow)[0]):
                self.reserva_fechamento = t.id
                return True
        self.reserva_fechamento = None
        return False

    def pegar(self, mov: str, limiares: dict[str, Any],
              aceitar_optical_flow: bool,
              contexto_emenda: dict[str, Any] | None = None, *,
              dur_timeline_s: float | None = None) -> Take | None:
        movimento = gramatica.instanciar(mov, limiares)
        fecha_rajada = mov in ("respiro", "hero")
        cand = [t for t in self.takes
                if t.id not in self.usados
                and (fecha_rajada or t.id != self.reserva_fechamento)
                and gramatica.elegivel(mov, t, limiares,
                                      aceitar_optical_flow=aceitar_optical_flow)[0]
                and (dur_timeline_s is None or
                     gramatica.cobre_slot(t, dur_timeline_s, movimento, limiares))]
        if not cand:
            return None
        preferidos = [t for t in cand if getattr(t, "tier", 0) == 0]
        if preferidos:
            cand = preferidos   # a cauda (tier>0) é reserva: só na escassez
        if fecha_rajada:
            # servir respiro/hero fecha a rajada pendente: a reserva libera,
            # independente de qual take foi o escolhido.
            self.reserva_fechamento = None
        frescos = [t for t in cand if t.id not in self.recentes] or cand
        outra_cena = [t for t in frescos
                      if not getattr(t, "cena_id", None)
                      or t.cena_id not in self.recentes_cena]
        if not outra_cena and self.recentes_cena:
            # janela cheia (poucas cenas no acervo): degrada mas NUNCA cola na
            # última cena servida — só repete colado quando restou UMA cena.
            ultima_cena = self.recentes_cena[-1]
            outra_cena = [t for t in frescos
                          if not getattr(t, "cena_id", None)
                          or t.cena_id != ultima_cena]
        frescos = outra_cena or frescos
        key = self._pref_key(mov)
        if key is not None:
            # top-terço por preferência, sorteio dentro (variedade + qualidade)
            frescos = sorted(frescos, key=key, reverse=True)
            corte = max(1, len(frescos) // 3)
            frescos = frescos[:corte]
        if self.estado_emenda.ultimo is None:
            escolha = self.rng.choice(frescos)
            self.registrar(escolha, contexto_emenda)
        else:
            escolha, decisao = emenda.escolher_candidato(
                frescos,
                lambda t: self._score_base(t, key),
                self.estado_emenda,
                contexto=contexto_emenda,
                desempates=[self.rng.random() for _ in frescos],
            )
            self.ultima_decisao = decisao
            self.usados.add(escolha.id)
            self._marcar_cena(escolha)
            self.recentes.append(escolha.id)
            if len(self.recentes) > self.evitar:
                self.recentes.pop(0)
        return escolha


class _EstoqueCronologico:
    """Seletor do MODO CRONOLÓGICO: serve takes por um CURSOR que avança pela ordem do
    evento — o "e assim por diante" do editor. Dentro da JANELA corrente (lookahead), escolhe
    por score/movimento; o cursor só sobe conforme os takes mais CEDO são consumidos, então o
    acervo inteiro é reusado do começo pro fim (não desperdiça material) e a ordem sobe em
    TENDÊNCIA não-decrescente, com folga local limitada pela janela (o editor PROGRIDE no
    evento, não corta por milissegundo). Takes fixados (momentos dos drops, via `fixar`) são
    pulados. Determinístico (sem sorteio)."""

    def __init__(self, ordenados: list[Take], lookahead_frac: float, *,
                 config_emenda: dict[str, Any] | None = None,
                 seq_w: float | None = None, seq_h: float | None = None):
        self.ordenados = ordenados
        self.usados: set[str] = set()
        self.cursor = 0
        self.lookahead = max(1, int(round(lookahead_frac * len(ordenados))) or 1)
        self.estado_emenda = emenda.EstadoEmenda(
            config=config_emenda or emenda.configuracao_padrao(),
            seq_w=seq_w, seq_h=seq_h)
        self.ultima_decisao: dict[str, Any] | None = None

    def _avancar(self):
        while self.cursor < len(self.ordenados) and \
                self.ordenados[self.cursor].id in self.usados:
            self.cursor += 1

    @staticmethod
    def _pref_key(mov: str):
        if mov == "hero":
            return lambda t: (t.nota_juiz if t.nota_juiz is not None else 0.0)
        if mov in ("burst", "slowmo", "ramp"):
            return lambda t: (t.mag_media if t.mag_media is not None else 0.0)
        return None

    def tem_candidato(self, mov: str, limiares: dict[str, Any],
                      aceitar_optical_flow: bool) -> bool:
        """Consulta SEM consumir: existe take elegivel DENTRO da janela corrente?"""
        self._avancar()
        fim = min(len(self.ordenados), self.cursor + self.lookahead)
        return any(self.ordenados[i].id not in self.usados
                   and gramatica.elegivel(mov, self.ordenados[i], limiares,
                                          aceitar_optical_flow=aceitar_optical_flow)[0]
                   for i in range(self.cursor, fim))

    def reservar_fechamento(self, limiares: dict[str, Any],
                            aceitar_optical_flow: bool) -> bool:
        """No modo cronologico a janela avanca com o evento — reservar um take
        travaria a cronologia. Aqui a guarda e so consulta: a rajada comeca se
        a janela corrente ainda tem um fechamento possivel."""
        return (self.tem_candidato("respiro", limiares, aceitar_optical_flow)
                or self.tem_candidato("hero", limiares, aceitar_optical_flow))

    def pegar(self, mov: str, limiares: dict[str, Any],
              aceitar_optical_flow: bool,
              contexto_emenda: dict[str, Any] | None = None, *,
              dur_timeline_s: float | None = None) -> Take | None:
        self._avancar()
        if self.cursor >= len(self.ordenados):
            return None
        fim = min(len(self.ordenados), self.cursor + self.lookahead)
        movimento = gramatica.instanciar(mov, limiares)
        cand = [(i, self.ordenados[i]) for i in range(self.cursor, fim)
                if self.ordenados[i].id not in self.usados and
                gramatica.elegivel(mov, self.ordenados[i], limiares,
                                   aceitar_optical_flow=aceitar_optical_flow)[0] and
                (dur_timeline_s is None or gramatica.cobre_slot(
                    self.ordenados[i], dur_timeline_s, movimento, limiares))]
        # sem take elegível pro movimento DENTRO da janela: NÃO salta pra longe (furaria a
        # cronologia) — devolve None. O chamador degrada o movimento pra corte e a seleção
        # fica na janela (mergulho local limitado). Se nem um corte cobre a duração do slot,
        # o chamador encerra a partitura em vez de planejar um buraco.
        if not cand:
            return None
        key = self._pref_key(mov)
        if self.estado_emenda.ultimo is None:
            if key is not None:                        # por score/movimento DENTRO da janela
                _, escolha = max(cand, key=lambda it: key(it[1]))
            else:
                _, escolha = cand[0]                    # senão, o mais CEDO elegível
            self.estado_emenda.registrar(escolha,
                                          self.estado_emenda.pontuar(escolha, contexto_emenda))
            self.ultima_decisao = {"gate": "sem_anterior", "delta": 0.0, "regras": {}}
        else:
            lista = [t for _, t in cand]
            if key is not None:
                score = lambda t: _Estoque._score_base(t, key)
            else:
                score = lambda t: 0.0
            escolha, decisao = emenda.escolher_candidato(
                lista, score, self.estado_emenda, contexto=contexto_emenda,
                desempates=[float(fim - i) for i, _ in cand])
            self.ultima_decisao = decisao
        self.usados.add(escolha.id)
        # o CURSOR NÃO pula pro escolhido: ele só avança (via _avancar) conforme os takes
        # MAIS CEDO são consumidos. Assim o acervo inteiro é reusado do começo pro fim (não
        # desperdiça material) e a ordem do evento sobe em TENDÊNCIA — com folga local
        # limitada pela janela (o editor não corta por milissegundo; ele PROGRIDE no evento).
        return escolha

    def fixar(self, take: Take):
        if take is not None:
            self.usados.add(take.id)

    def registrar(self, take: Take, contexto: dict[str, Any] | None = None) -> None:
        if take is None:
            return
        decisao = self.estado_emenda.pontuar(take, contexto)
        self.estado_emenda.registrar(take, decisao)
        self.ultima_decisao = decisao
        self.usados.add(take.id)


# --------------------------- decisão de movimento ---------------------------
def _prob(x: float) -> float:
    return min(1.0, max(0.0, x))


def _escolher_movimento(rng: random.Random, secao: str, em_fill: bool,
                        ctx: dict[str, Any], receita: dict[str, Any],
                        ousadia: float, cap: dict[str, bool]) -> str:
    """Escolhe o movimento do próximo slot a partir da receita + contexto + ousadia.
    Só propõe movimentos que o POOL consegue honrar (`cap`) — não adianta pedir slow-mo
    se nenhum take tem fps/opt-in. REGRA DURA: pós-burst nunca vira burst (respiro/hero)."""
    pos_burst = ctx.get("pos_burst", False)
    if pos_burst:
        # regra dura 2: respiro OU hero depois de rajada
        frac_resp = esquema.ler(receita.get("respiros", {}), "frac_burst_seguido", 0.4)
        return "respiro" if rng.random() < max(0.35, frac_resp) else "hero"

    heroes = receita.get("heroes", {})
    bursts = receita.get("bursts", {})
    frac_drop = esquema.ler(heroes, "frac_no_drop", 0.3)

    # HERO no drop (regra dura 3): probabilidade puxada pela receita.
    if secao == "drop" and rng.random() < _prob(frac_drop):
        return "hero"

    # BURST em cima de fill (a maioria das rajadas casa virada — §D) ou por taxa.
    frac_fill = esquema.ler(bursts, "frac_em_fill", 0.5)
    if em_fill and rng.random() < _prob(0.4 + 0.5 * frac_fill):
        return "burst"

    # movimentos "ousados" escalados pelo dial — zerados se o pool não os suporta.
    p_slow = 0.06 * (0.4 + ousadia) if cap.get("slowmo") else 0.0
    p_ramp = 0.05 * (0.4 + ousadia) if cap.get("ramp") else 0.0
    p_burst = 0.05 * (0.4 + ousadia)
    p_hero = 0.10 * (0.6 + 0.4 * ousadia)
    r = rng.random()
    if r < p_slow:
        return "slowmo"
    if r < p_slow + p_ramp:
        return "ramp"
    if r < p_slow + p_ramp + p_burst:
        return "burst"
    if r < p_slow + p_ramp + p_burst + p_hero:
        return "hero"
    return "corte"


def _motivo(mov: str, secao: str, off_s: float, em_fill: bool,
            take: Take, degradou: bool, ancora: str = "beat") -> str:
    base = gramatica.ROTULO_LEIGO.get(mov, mov)
    partes = [base]
    if mov == "burst" and em_fill:
        partes[0] = "rajada de cortes rápidos na virada da música"
    if mov == "hero" and secao == "drop":
        nota = f" (nota alta {take.nota_juiz:.2f})" if take.nota_juiz is not None else ""
        partes[0] = f"plano-herói segurado no auge/drop{nota}"
    if mov == "slowmo":
        partes[0] = "câmera lenta no pico de ação"
    if mov == "respiro":
        partes[0] = "plano longo pra respirar depois da intensidade"
    if ancora == "drop":
        partes.append("entrada cravada EXATAMENTE no drop (regra: drop no grid, "
                      "nunca em síncope)")
    elif abs(off_s) >= 0.02:
        ms = int(round(abs(off_s) * 1000))
        dir_txt = (f"{ms}ms ANTES da batida (cria tensão)" if off_s < 0
                   else f"{ms}ms DEPOIS da batida (cria peso)")
        if ancora == "harmonico":
            partes.append(f"cravado num elemento melódico (acorde/lead/brass) {dir_txt}")
        elif ancora == "rapido":
            partes.append(f"cravado na camada rápida antes do fim do compasso, {dir_txt}")
        else:
            partes.append(f"cortado {dir_txt}")
    if degradou:
        partes.append("(movimento adaptado para corte seco sem repetir material)")
    return "; ".join(partes)


# --------------------------- gerador principal ---------------------------
def gerar_partitura(receita: dict[str, Any], musica: dict[str, Any],
                    takes: list[Take], *, seed: int = 0,
                    limiares: dict[str, Any] | None = None,
                    ousadia: float = 0.5,
                    aceitar_optical_flow: bool = False,
                    cronologico: bool | None = None,
                    pins_editor: dict[int, Take] | None = None,
                    take_inicial_editor: Take | None = None,
                    ordem_fixa: bool = False) -> dict[str, Any]:
    """Gera UMA partitura. `musica` = {bpm, fase_s, dur_s, drops|drop_s, secoes, fills}.
    `receita` = styledna (assinatura/nicho). Mesma seed -> mesma saída.

    MULTI-DROP (spec 09/jul): `musica["drops"]` = lista de segundos (ou dicts com
    intensidade). Retrocompat: `drop_s` escalar vira lista de 1. Snap no grid vale pra
    TODO drop; com 2+ drops, cada um recebe um TRATAMENTO (combinação de movimentos)
    com hierarquia pela intensidade, contraste entre vizinhos e crescer-no-empate.

    `cronologico` (default None -> lê `receita['estrutura']['cronologico']`, senão OFF):
    toggle estrutural que ordena o vídeo INTEIRO pela linha do tempo do evento e casa
    drops×momentos globalmente (ver cronologico.py). O param VENCE a receita."""
    if limiares is None:
        limiares = gramatica.limiares_padrao()
    rng = random.Random(seed)

    bpm = max(1, int(musica.get("bpm", 120)))
    periodo = 60.0 / bpm
    bar_s = 4.0 * periodo
    fase = float(musica.get("fase_s", 0.0))
    dur = float(musica.get("dur_s", 0.0))
    secoes = musica.get("secoes") or {"pre_drop": [0.0, dur], "drop": [dur, dur],
                                       "fade": [dur, dur]}
    fills = musica.get("fills") or []

    d = receita.get("duracoes", {})
    p10 = esquema.ler(d, "p10_beats", 0.5)
    p50 = esquema.ler(d, "mediana_beats", 1.0)
    p90 = esquema.ler(d, "p90_beats", 2.5)
    tol = esquema.ler(receita.get("repeticao", {}), "tolerancia_frac", _TOL_FALLBACK)

    # dict de música pro _ancorar_corte (contrato do docstring do módulo): onsets por
    # camada vêm da ANÁLISE da música (onsets_musicais na produção). Sem onsets, a
    # ancoragem é fail-closed: TODO corte cai no beat (regra dura 4).
    mus = {
        "onsets_h": [float(x) for x in (musica.get("onsets_harmonicos") or [])],
        "onsets_r": [float(x) for x in (musica.get("onsets_rapidos") or [])],
        "periodo": periodo, "fase": fase, "bar_s": bar_s,
    }

    # regra dura 7 (DROP NO GRID) vale pra TODO drop (multi-drop, spec 09/jul):
    # _snap_pro_drop é chamada POR-DROP. Retrocompat: drop_s escalar vira lista de 1.
    drop_ativo = bool(esquema.ler(receita.get("drop_no_grid") or {}, "ativo", True))
    drops_t = [d for d in _ler_drops(musica) if fase < d["t"] < dur] if drop_ativo else []
    n_drops = len(drops_t)
    ids_pool = {take.id for take in takes}
    pins_editor = {int(indice): take for indice, take in (pins_editor or {}).items()
                   if 0 <= int(indice) < n_drops and take is not None
                   and take.id in ids_pool}

    # regra dura 8 (RAJADA em frames): fps da timeline é propriedade FÍSICA do alvo
    # de render (não número de estilo); fallback 30. max_frames vem da receita
    # (rajada_regra, regra declarada 09/jul — fallback = a própria regra declarada).
    fps_tl = max(1.0, float(musica.get("fps", 30.0)))
    seq_w = float(musica.get("seq_w") or musica.get("w") or 0.0) or None
    seq_h = float(musica.get("seq_h") or musica.get("h") or 0.0) or None
    config_emenda = emenda.resolver_config(receita)
    raj_max_frames = max(1, int(esquema.ler(receita.get("rajada_regra") or {},
                                            "max_frames", 3)))

    # regra dura 9 (ABERTURA): ordem vem da receita (bloco 'abertura'); sem candidato
    # no pool, degrada com aviso leigo (nunca falha).
    ordem_ab = (receita.get("abertura") or {}).get("ordem") or None
    ids_fixados = {take.id for take in pins_editor.values()}
    if take_inicial_editor is not None and take_inicial_editor.id in ids_pool:
        ids_fixados.add(take_inicial_editor.id)
    else:
        take_inicial_editor = None
    takes_abertura = [take for take in takes if take.id not in ids_fixados]
    if take_inicial_editor is not None:
        take_abre, cat_abre = take_inicial_editor, "ancora_editor"
    else:
        take_abre, cat_abre = gramatica.escolher_take_abertura(
            takes_abertura, limiares, ordem_ab)

    # capacidades do POOL: só propor movimentos que ALGUM take honra (fail-closed limpo)
    cap = {
        "slowmo": any(gramatica.elegivel("slowmo", t, limiares,
                                         aceitar_optical_flow=aceitar_optical_flow)[0]
                      for t in takes),
        "ramp": any(gramatica.elegivel("ramp", t, limiares,
                                       aceitar_optical_flow=aceitar_optical_flow)[0]
                    for t in takes),
    }

    # --- TRATAMENTOS por drop (composição 1+3+4): só com 2+ drops. Single-drop e o
    # caso sem drop ficam IDÊNTICOS ao motor de hoje (tratamentos=None) — protege o baseline.
    ladder = _ladder_tratamentos(cap, receita)
    tratamentos = _atribuir_tratamentos(drops_t, ladder, receita) if n_drops >= 2 else None
    bloco_trat = receita.get("drops_tratamento") or {}
    lead_janela_s = float(esquema.ler(bloco_trat, "lead_janela_beats", 2.0)) * periodo

    # --- MODO CRONOLÓGICO (toggle estrutural; param vence a receita; default OFF) ---
    cro_receita = bool((receita.get("estrutura") or {}).get("cronologico", False))
    cro_ativo = cronologico if cronologico is not None else cro_receita
    # WP5f: «A minha» ordem usa o MESMO estoque de cursor do cronológico, só que a
    # lista já vem na ordem do editor — nada de reordenar por hora.
    if ordem_fixa:
        cro_ativo = True
    meta_cro: dict[str, Any] | None = None
    pin_take: dict[int, Take] = dict(pins_editor)
    alloc: list[dict[str, Any]] = []
    quebras_cro: list[str] = []
    zonas_seguras: list[str] = []
    est_cfg: dict[str, Any] = {}
    if cro_ativo:
        if ordem_fixa:
            ordenados, meta_cro = list(takes), _meta_ordem_editor(len(takes))
        else:
            ordenados, meta_cro = _cronologico.ordenar_por_gravacao(takes)
        est_cfg = _cronologico._config_estrutura(receita)
        estoque: Any = _EstoqueCronologico(
            ordenados, est_cfg["janela_lookahead_frac"],
            config_emenda=config_emenda, seq_w=seq_w, seq_h=seq_h)
        for take_editor in pins_editor.values():
            estoque.fixar(take_editor)
        estoque.fixar(take_inicial_editor)
        rank = {t.id: i for i, t in enumerate(ordenados)}
        com_nota = [t for t in ordenados if t.nota_juiz is not None]
        top = sorted(com_nota, key=lambda t: t.nota_juiz, reverse=True)[:max(3 * n_drops, 12)]
        top.sort(key=lambda t: rank[t.id])             # candidatos em ordem CRONOLÓGICA
        momentos = [{"forca": t.nota_juiz, "rank_crono": rank[t.id], "take": t} for t in top]
        # RESSALVA 10/jul: entrada/encerramento do evento fora do pool de quebra.
        alloc = _cronologico.alocar_drops_momentos(
            drops_t, momentos, limiar_gap=est_cfg["limiar_gap"], n_total=len(ordenados),
            zona_entrada_frac=est_cfg["zona_entrada_frac"],
            zona_encerramento_frac=est_cfg["zona_encerramento_frac"])
        for a in alloc:
            mi = a["momento_idx"]
            if mi is not None and a["drop_idx"] not in pin_take:
                pin_take[a["drop_idx"]] = momentos[mi]["take"]
                estoque.fixar(momentos[mi]["take"])
            if a["quebra"]:
                quebras_cro.append(a["motivo"])
            if a.get("zona_segurou"):
                zonas_seguras.append(a["motivo_zona"])
        if take_inicial_editor is not None:
            take_abre = take_inicial_editor
            cat_abre = "ancora_editor"
        else:
            ids_reservados = {take.id for take in pin_take.values()}
            livres_na_abertura = [take for take in ordenados
                                  if take.id not in ids_reservados]
            take_abre = livres_na_abertura[0] if livres_na_abertura else None
            cat_abre = "_cronologico_inicio"
    else:
        estoque = _Estoque(takes, rng, config_emenda=config_emenda,
                           seq_w=seq_w, seq_h=seq_h)
        for take_editor in pins_editor.values():
            estoque.fixar(take_editor)
        estoque.fixar(take_inicial_editor)

    eventos: list[dict[str, Any]] = []
    ult_durs: list[float] = []           # p/ regra anti-3-similares
    g = fase                              # cursor no GRID (segundos)
    t_ant = -1.0
    ctx: dict[str, Any] = {"pos_burst": False}
    burst_restantes = 0
    limiar_run = int(esquema.ler(receita.get("bursts", {}), "limiar_run", 3))

    piso_s = _MIN_SLOT_BEATS * periodo
    comeca_no_drop = False               # o PRÓXIMO slot começa exatamente no drop
    idx_drop = 0                         # próximo drop a mirar (ponteiro na lista)
    idx_cravado_pend = -1                # drop que o PRÓXIMO slot vai cravar
    lead_disparado: set[int] = set()     # rajada de aproximação já disparada por drop
    ramp_idx = 0
    while g < dur - piso_s:
        primeiro = not eventos
        slot_no_drop = comeca_no_drop    # ESTE slot começa no drop (regra dura 7)
        idx_cravado = idx_cravado_pend if slot_no_drop else -1
        comeca_no_drop = False
        # ponteiro do próximo drop a mirar: pula os que já passamos (defensivo p/ float)
        while idx_drop < n_drops and drops_t[idx_drop]["t"] <= g + 1e-9:
            idx_drop += 1
        proximo_drop = drops_t[idx_drop]["t"] if idx_drop < n_drops else None
        secao = _secao_de(g, secoes)
        em_fill = _perto_de_fill(g, fills, bar_s)

        # APROXIMAÇÃO do drop: tratamento com rajada de entrada dispara UMA rajada curta
        # na janela antes do drop (só multi-drop). Rajada + snap aterrissam no drop.
        if (tratamentos is not None and proximo_drop is not None and not slot_no_drop
                and burst_restantes == 0 and idx_drop < n_drops
                and "burst" in tratamentos[idx_drop][:-1]
                and idx_drop not in lead_disparado):
            dist = proximo_drop - g
            if 2.0 / fps_tl < dist <= lead_janela_s:
                burst_restantes = rng.randint(limiar_run, limiar_run + 2) - 1
                lead_disparado.add(idx_drop)

        # movimento CRAVADO forçado pelo TRATAMENTO do drop (só multi-drop; single-drop
        # e sem-drop mantêm a escolha normal — comportamento idêntico ao de hoje).
        mov_forcado = (tratamentos[idx_cravado][-1]
                       if (slot_no_drop and tratamentos is not None) else None)

        # ---- movimento ----
        if mov_forcado is not None:
            mov_nome = mov_forcado
            burst_restantes = 0
            ctx["pos_burst"] = False
        elif burst_restantes > 0:
            mov_nome = "burst"
            burst_restantes -= 1
            if burst_restantes == 0:
                ctx["pos_burst"] = True
        else:
            mov_nome = _escolher_movimento(rng, secao, em_fill, ctx, receita, ousadia, cap)
            ctx["pos_burst"] = False
            if mov_nome == "burst":
                # Regra dura 2 olhando pra frente: rajada que nao tem respiro
                # nem hero disponivel pra fechar NAO comeca (o estoque nao
                # repete take — abrir a rajada agora obrigaria a mentir depois).
                # A reserva impede os proprios bursts de comerem o fechamento.
                if estoque.reservar_fechamento(limiares, aceitar_optical_flow):
                    burst_restantes = rng.randint(limiar_run, limiar_run + 2) - 1
                else:
                    mov_nome = "corte"

        # regra dura 9 (ABERTURA): o 1º take segue a ordem declarada da receita.
        # Rajada não abre vídeo (abertura = plano aberto); movimento que o take de
        # abertura não honra degrada pra corte seco (a regra do TAKE vence).
        if primeiro and take_abre is not None:
            if mov_nome == "burst" or not gramatica.elegivel(
                    mov_nome, take_abre, limiares,
                    aceitar_optical_flow=aceitar_optical_flow)[0]:
                mov_nome = "corte"
                burst_restantes = 0

        # ---- duração do slot ----
        if mov_nome == "burst":
            # regra dura 8: rajada em FRAMES (nunca esticar além do teto declarado)
            d_beats = _dur_burst_frames(rng, ult_durs, tol, periodo, fps_tl,
                                        raj_max_frames)
        elif mov_nome in ("hero", "respiro"):
            d_beats = _amostrar_beats(rng, p50, p90, max(p90, p90 * 1.4))
        else:
            d_beats = _amostrar_beats(rng, p10, p50, p90)

        # regra dura 1: nunca 3 durações similares seguidas. Se os DOIS últimos já são
        # similares e o novo também seria, empurra o novo pra FORA da tolerância de forma
        # GARANTIDA (determinística por seed): sobe se couber sob o teto, senão desce.
        # (burst não passa aqui: a variação dele é em frames, dentro de _dur_burst_frames)
        if mov_nome != "burst" and _cria_3_similares(d_beats, ult_durs, tol):
            passo = tol + 0.15
            teto = max(p90, p50) * 1.5
            alvo_cima = ult_durs[-1] * (1.0 + passo)
            if alvo_cima <= teto:
                d_beats = alvo_cima
            else:
                d_beats = max(_MIN_SLOT_BEATS, ult_durs[-1] * (1.0 - passo))
        d_s = d_beats * periodo

        # ---- regra dura 7 (DROP NO GRID): fronteira cravada exatamente no PRÓXIMO drop ----
        termina_no_drop = False
        snap_ok = proximo_drop is not None
        if snap_ok and mov_nome == "burst" and g + d_s < proximo_drop:
            # Regra dura 8: rajada em frames — o snap só estica o burst até o
            # drop se o estique respeita o teto de frames OU se o resíduo que
            # sobraria é farelo (< 0.02s), pequeno demais pra virar um slot
            # real: deixá-lo mataria a montagem a milímetros do drop.
            residuo = proximo_drop - (g + d_s)
            estique_max = max(0.0, raj_max_frames / fps_tl - d_s)
            snap_ok = residuo <= max(estique_max, 0.02)
        if snap_ok:
            d_s, termina_no_drop = _snap_pro_drop(g, d_s, proximo_drop, piso_s, periodo,
                                                  ult_durs, tol)
            d_beats = d_s / periodo
            if termina_no_drop:
                comeca_no_drop = True
                idx_cravado_pend = idx_drop     # o próximo slot crava ESTE drop

        # Clamp final do bloco: a amostragem pode escolher um slot maior que o
        # resto da musica. O contrato do Diretor nunca ultrapassa o fim real.
        d_s = min(d_s, max(0.0, dur - g))
        if d_s < 0.02:
            break
        d_beats = d_s / periodo
        if _cria_3_similares(d_beats, ult_durs, tol):
            # O clamp pode recolocar o ultimo slot dentro da banda dos dois
            # anteriores. Como nao podemos crescer alem do fim, encurta-o.
            alvo = ult_durs[-1] * max(0.05, 1.0 - (tol + 0.15))
            if alvo < d_beats and alvo * periodo >= 0.02:
                d_beats = alvo
                d_s = d_beats * periodo
            else:
                break

        # ---- take + fatia ----
        degradou = False
        take_fixo = False
        ajuste_fonte: dict[str, Any] | None = None
        decisao_emenda: dict[str, Any] | None = None
        contexto_emenda = {
            "em_burst": mov_nome == "burst",
            "protegido": mov_nome == "hero" or slot_no_drop,
            "hero": mov_nome == "hero",
            "drop": slot_no_drop,
        }
        if primeiro and take_abre is not None:
            take_fixo = True
            take = take_abre
            estoque.registrar(take, contexto_emenda)
            decisao_emenda = estoque.ultima_decisao
        elif slot_no_drop and pin_take.get(idx_cravado) is not None:
            take_fixo = True
            take = pin_take[idx_cravado]           # momento fixado pelo casamento global
            estoque.registrar(take, contexto_emenda)
            decisao_emenda = estoque.ultima_decisao
        else:
            take = estoque.pegar(mov_nome, limiares, aceitar_optical_flow,
                                 contexto_emenda, dur_timeline_s=d_s)
            pos_rajada = bool(eventos) and eventos[-1]["movimento"] == "burst"
            if (take is None and pos_rajada and mov_forcado is None
                    and mov_nome == "burst"):
                # Rajada sem take agitado pra CONTINUAR fecha aqui mesmo:
                # devolve o slot ao loop pra escolher o fechamento
                # (respiro/hero, com duracao propria) — nunca um corte seco
                # no meio da rajada. Nenhum evento foi emitido; o estado do
                # drop pendente e restaurado intacto.
                burst_restantes = 0
                ctx["pos_burst"] = True
                if slot_no_drop:
                    comeca_no_drop = True
                    idx_cravado_pend = idx_cravado
                continue
            if (take is None and pos_rajada and mov_forcado is None
                    and mov_nome in ("respiro", "hero")):
                # Depois de uma rajada a regra pede respiro OU hero. Antes de
                # qualquer concessao, o outro lado da MESMA regra vale tanto
                # quanto o sorteado — e nenhum take ja consumido volta.
                irmao = "hero" if mov_nome == "respiro" else "respiro"
                ctx_irmao = dict(contexto_emenda, em_burst=False,
                                 protegido=(irmao == "hero") or slot_no_drop,
                                 hero=(irmao == "hero"))
                take = estoque.pegar(irmao, limiares, aceitar_optical_flow,
                                     ctx_irmao, dur_timeline_s=d_s)
                if take is not None:
                    mov_nome = irmao
                    contexto_emenda = ctx_irmao
                else:
                    # Nenhum candidato cobre o slot inteiro: aceita um take
                    # unico real e encurta o slot pra fonte disponivel.
                    for mov_cand, ctx_cand in ((mov_nome, contexto_emenda),
                                               (irmao, ctx_irmao)):
                        take = estoque.pegar(mov_cand, limiares,
                                             aceitar_optical_flow, ctx_cand,
                                             dur_timeline_s=None)
                        if take is not None:
                            mov_nome = mov_cand
                            contexto_emenda = ctx_cand
                            break
                    if take is not None:
                        dur_original = d_s
                        mov_curto = gramatica.instanciar(mov_nome, limiares)
                        fonte_por_s = gramatica.duracao_fonte_necessaria(
                            1.0, mov_curto, limiares)
                        d_s = min(d_s, take.dur_s / fonte_por_s)
                        if d_s < 0.02:
                            break
                        d_beats = d_s / periodo
                        ajuste_fonte = {
                            "tipo": "slot_encurtado_para_fonte_unica",
                            "duracao_original_s": round(dur_original, 3),
                            "duracao_final_s": round(d_s, 3),
                            "take_fixo": False,
                        }
                        if termina_no_drop and d_s < dur_original - 1e-9:
                            comeca_no_drop = False
                            idx_cravado_pend = -1
            if take is None:
                if mov_nome != "corte":
                    degradou = True
                    mov_nome = "corte"
                    contexto_emenda = dict(contexto_emenda, em_burst=False,
                                           protegido=slot_no_drop, hero=False)
                take = estoque.pegar("corte", limiares, aceitar_optical_flow,
                                     contexto_emenda, dur_timeline_s=d_s)
                if take is None:
                    # Ultimo recurso antes de encerrar: um corte com o slot
                    # encurtado pra fonte real que ainda existe — terminar a
                    # edicao no meio da musica com material sobrando e pior
                    # que um slot mais curto.
                    take = estoque.pegar("corte", limiares,
                                         aceitar_optical_flow, contexto_emenda,
                                         dur_timeline_s=None)
                    if take is not None:
                        dur_original = d_s
                        mov_corte = gramatica.instanciar("corte", limiares)
                        fonte_por_s = gramatica.duracao_fonte_necessaria(
                            1.0, mov_corte, limiares)
                        d_s = min(d_s, take.dur_s / fonte_por_s)
                        if d_s < 0.02:
                            break
                        d_beats = d_s / periodo
                        ajuste_fonte = {
                            "tipo": "slot_encurtado_para_fonte_unica",
                            "duracao_original_s": round(dur_original, 3),
                            "duracao_final_s": round(d_s, 3),
                            "take_fixo": False,
                        }
                        if termina_no_drop and d_s < dur_original - 1e-9:
                            comeca_no_drop = False
                            idx_cravado_pend = -1
            if take is None:
                if (proximo_drop is not None and idx_drop < n_drops
                        and pin_take.get(idx_drop) is not None):
                    # Todo o material livre acabou, mas existe um take que o
                    # editor reservou adiante. Preserva a lacuna em vez de
                    # consumir a ancora antes da hora ou encerrar a partitura.
                    g = proximo_drop
                    comeca_no_drop = True
                    idx_cravado_pend = idx_drop
                    burst_restantes = 0
                    ctx["pos_burst"] = False
                    continue
                break  # acervo realmente esgotado
            decisao_emenda = estoque.ultima_decisao
        mov = gramatica.instanciar(mov_nome, limiares)
        # Abertura preferida e take cravado no drop nao passam por `pegar`: a
        # regra do TAKE continua vencendo, mas nunca fabricamos fonte para ela.
        # Movimento inelegivel (ou ramp sem reserva integral) degrada para corte
        # e o corte e REVALIDADO. Se ainda nao couber, preserva o take fixo e
        # encurta explicitamente o slot ao maximo que a janela consegue cobrir.
        if take_fixo:
            elegivel_fixo = gramatica.elegivel(
                mov_nome, take, limiares,
                aceitar_optical_flow=aceitar_optical_flow)[0]
            ramp_sem_fonte = mov_nome == "ramp" and not gramatica.cobre_slot(
                take, d_s, mov, limiares)
            if not elegivel_fixo or ramp_sem_fonte:
                degradou = True
                mov_nome = "corte"
                mov = gramatica.instanciar("corte", limiares)
                contexto_emenda = dict(contexto_emenda, em_burst=False,
                                       protegido=slot_no_drop, hero=False)
            if not gramatica.cobre_slot(take, d_s, mov, limiares):
                dur_original = d_s
                fonte_por_s = gramatica.duracao_fonte_necessaria(
                    1.0, mov, limiares)
                d_s = min(d_s, take.dur_s / fonte_por_s)
                if d_s < 0.02 or not gramatica.cobre_slot(
                        take, d_s, mov, limiares):
                    break
                d_beats = d_s / periodo
                ajuste_fonte = {
                    "tipo": "slot_encurtado_para_fonte",
                    "duracao_original_s": round(dur_original, 3),
                    "duracao_final_s": round(d_s, 3),
                    "take_fixo": True,
                }
                # Se este slot havia sido alongado para terminar no proximo
                # drop, o encurtamento invalida esse snap. Libera o ponteiro
                # para que os proximos slots preencham o intervalo normalmente.
                if termina_no_drop and d_s < dur_original - 1e-9:
                    comeca_no_drop = False
                    idx_cravado_pend = -1
        in_s, out_s = gramatica.fatiar(take, d_s, mov, limiares)

        # ---- ancoragem do corte de entrada (regras duras 4 e 7) ----
        if slot_no_drop:
            off_s, ancora = 0.0, "drop"        # regra 7: offset zero, sem sorteio
        elif primeiro:
            off_s, ancora = 0.0, "beat"
        elif mov_nome == "burst" and eventos[-1]["movimento"] == "burst":
            off_s, ancora = 0.0, "beat"        # membro de rajada: frame-locked
        else:
            off_s, ancora = _ancorar_corte(rng, g, receita, mus)
        # arredonda ANTES de comparar (o evento guarda o arredondado) pra garantir que a
        # timeline seja estritamente crescente também nos valores exibidos.
        t = round(g + off_s, 3)
        if slot_no_drop:
            t = round(drops_t[idx_cravado]["t"], 3)   # cravado EXATO (imune a drift float)
        elif comeca_no_drop and proximo_drop is not None:
            # este slot TERMINA no drop: o offset de entrada não pode invadir o drop
            t = min(t, round(proximo_drop - 0.02, 3))
        if t <= t_ant:
            t = round(t_ant + 0.02, 3)
        t_ant = t

        motivo = _motivo(mov_nome, secao, off_s, em_fill, take, degradou, ancora)
        if ajuste_fonte is not None:
            motivo += ("; encurtei o slot para caber na janela real do take fixo "
                       "(sem inventar frames)")
        if primeiro and not slot_no_drop:
            if cro_ativo:
                motivo = "abertura pelo começo do evento (modo cronológico): " + motivo
            elif take_abre is not None:
                rot_ab = {"fachada_rua": "fachada/rua", "drone": "drone (aéreo)",
                          "espaco_vazio": "espaço vazio"}.get(cat_abre, cat_abre)
                motivo = f"abertura pela sua regra ({rot_ab}): " + motivo
            else:
                motivo += ("; sem take de fachada/drone/espaço vazio no material — "
                           "abri com o melhor take disponível")

        ev: dict[str, Any] = {
            "t_timeline_s": t,
            "movimento": mov_nome,
            "take_id": take.id,
            "in_s": in_s,
            "out_s": out_s,
            "velocidade": round(mov.velocidade, 3) if mov.vel_fim is None
                          else [round(mov.velocidade, 3), round(mov.vel_fim, 3)],
            "motivo_leigo": motivo,
            "secao": secao,
            "dur_timeline_s": round(d_s, 3),
            "ancora": ancora,
        }
        if ajuste_fonte is not None:
            ev["ajuste_fonte"] = ajuste_fonte
        ritmo_ev = gramatica.evento_ritmo(mov, limiares, ramp_idx)
        if ritmo_ev is not None:
            ev["ritmo"] = ritmo_ev
            if mov_nome == "ramp":
                ramp_idx += 1
        if decisao_emenda is not None:
            ev["emenda"] = decisao_emenda
        if slot_no_drop:
            ev["drop_idx"] = idx_cravado
            ev["intensidade_drop"] = drops_t[idx_cravado].get("intensidade")
            if tratamentos is not None:
                trat = "+".join(tratamentos[idx_cravado])
                ev["tratamento"] = trat
                ev["motivo_leigo"] += f"; tratamento do drop {idx_cravado + 1}: {trat}"
            a = alloc[idx_cravado] if idx_cravado < len(alloc) else None
            if a and a.get("quebra"):
                ev["quebra_cronologia"] = True
                ev["motivo_leigo"] += "; " + (a.get("motivo") or
                                              "cronologia cedida (gap gritante)")
            if a and a.get("zona_segurou"):
                ev["zona_segurou"] = True
                ev["motivo_leigo"] += "; " + (a.get("motivo_zona") or
                    "zona de entrada/encerramento preservada (não remontei fora de ordem)")
        eventos.append(ev)
        ult_durs.append(d_beats)
        g += d_s

    meta_normalizacao = None
    if seq_w is not None and seq_h is not None:
        eventos, meta_normalizacao = emenda.normalizar_eventos(
            eventos, takes, seq_w=seq_w, seq_h=seq_h, config=config_emenda)

    return {
        "meta": {
            "seed": seed,
            "receita_tipo": receita.get("tipo", "?"),
            "receita_fonte": receita.get("fonte", "?"),
            "bpm": bpm,
            "dur_musica_s": round(dur, 3),
            "ousadia": ousadia,
            "aceitar_optical_flow": aceitar_optical_flow,
            "n_eventos": len(eventos),
            "n_takes_disponiveis": len(takes),
            "emenda": {
                "ativo": config_emenda["ativo"],
                "fonte": config_emenda["fonte"],
                "calibravel": config_emenda["calibravel"],
                "normalizacao": meta_normalizacao,
            },
            # MULTI-DROP (formato novo): lista de drops com intensidade e tratamento aplicado
            "n_drops": n_drops,
            "drops": [{"t": round(d["t"], 3), "intensidade": d.get("intensidade"),
                       "tratamento": ("+".join(tratamentos[i]) if tratamentos is not None
                                      else None)}
                      for i, d in enumerate(drops_t)],
            # MODO CRONOLÓGICO
            "cronologico": cro_ativo,
            "cronologico_ordem": meta_cro,          # None quando OFF; degradação avisada
            "cronologico_quebras": quebras_cro,     # cronologia cedida (gap gritante)
            # RESSALVA 10/jul — zonas intocáveis (entrada/encerramento fora da quebra)
            "cronologico_zonas": ({
                "entrada_frac": est_cfg.get("zona_entrada_frac"),
                "encerramento_frac": est_cfg.get("zona_encerramento_frac"),
                "fonte": _cronologico.FONTE_ZONAS,
                "seguras": zonas_seguras,
            } if cro_ativo else None),
            "regras_duras": [
                "nunca 3 durações similares seguidas",
                "pós-burst -> respiro ou hero",
                "hero no drop conforme receita",
                "ancoragem musical: fora do grid só cravado em onset real "
                "(fail-closed: sem onsets na análise, tudo no beat)",
                "corte no pico do take",
                "drop no grid: entrada do take de TODO drop exatamente em drop_s "
                "(offset zero, sem sorteio) — vale pra cada drop da lista",
                "rajada em frames: slot de rajada <= rajada_regra.max_frames "
                "frames no fps da timeline",
                "abertura: fachada_rua > drone > espaco_vazio (degrada com "
                "aviso leigo, nunca falha)",
                "multi-drop: drops vizinhos NUNCA com o mesmo tratamento (contraste "
                "deliberado); drop mais intenso recebe o tratamento maior; empate "
                "cresce pro final",
            ],
        },
        "eventos": eventos,
    }


# ---------------------------------------------------------------------------
# CORTES FIXOS (markers do editor) — WP1, 25/08/2026
# ---------------------------------------------------------------------------
def gerar_partitura_cortes_fixos(receita: dict[str, Any], musica: dict[str, Any],
                                 takes: list[Take], cortes: list[float], *,
                                 seed: int = 0,
                                 limiares: dict[str, Any] | None = None,
                                 ousadia: float = 0.5,
                                 aceitar_optical_flow: bool = False,
                                 cronologico: bool | None = None,
                                 permitir_repeticao: bool = True,
                                 ordem_fixa: bool = False) -> dict[str, Any]:
    """Partitura sobre CORTES FIXOS: os markers do editor decidem ONDE cortar.

    `cortes` = tempos crescentes (segundos locais da janela, 2+). Viram N-1
    vãos literais — posição e quantidade intocáveis. A receita só escolhe O QUE
    entra em cada vão: take, movimento (corte/hero/respiro/slow-mo/ramp; rajada
    só quando o próprio vão já é curto como uma rajada) e a ordem cronológica
    quando pedida. Este gerador nunca cria, move nem funde corte.

    Vão sem take inédito que o cubra: repete take (avisado em meta e no evento)
    quando `permitir_repeticao`. Vão que NENHUM take cobre entra em
    meta["vaos_vazios"] e não gera evento — o chamador decide como avisar.
    Mesma seed -> mesma saída; a geometria nunca depende da seed."""
    if limiares is None:
        limiares = gramatica.limiares_padrao()
    rng = random.Random(seed)
    cortes = sorted({round(float(c), 6) for c in (cortes or []) if float(c) >= 0.0})
    if len(cortes) < 2:
        raise ValueError("cortes fixos precisam de 2+ tempos")

    bpm = max(1, int(musica.get("bpm") or 120))
    periodo = 60.0 / bpm
    bar_s = 4.0 * periodo
    dur = float(musica.get("dur_s") or cortes[-1])
    secoes = musica.get("secoes") or {"pre_drop": [0.0, dur], "drop": [dur, dur],
                                       "fade": [dur, dur]}
    fills = musica.get("fills") or []
    fps_tl = max(1.0, float(musica.get("fps", 30.0)))
    seq_w = float(musica.get("seq_w") or musica.get("w") or 0.0) or None
    seq_h = float(musica.get("seq_h") or musica.get("h") or 0.0) or None
    config_emenda = emenda.resolver_config(receita)
    raj_max_frames = max(1, int(esquema.ler(receita.get("rajada_regra") or {},
                                            "max_frames", 3)))
    p50 = esquema.ler(receita.get("duracoes", {}), "mediana_beats", 1.0)
    drops_t = _ler_drops(musica)
    cap = {
        "slowmo": any(gramatica.elegivel("slowmo", t, limiares,
                                         aceitar_optical_flow=aceitar_optical_flow)[0]
                      for t in takes),
        "ramp": any(gramatica.elegivel("ramp", t, limiares,
                                       aceitar_optical_flow=aceitar_optical_flow)[0]
                    for t in takes),
    }

    cro_receita = bool((receita.get("estrutura") or {}).get("cronologico", False))
    cro_ativo = cronologico if cronologico is not None else cro_receita
    if ordem_fixa:                      # WP5f — «A minha» ordem (ver gerar_partitura)
        cro_ativo = True
    meta_cro: dict[str, Any] | None = None
    if cro_ativo:
        if ordem_fixa:
            ordenados, meta_cro = list(takes), _meta_ordem_editor(len(takes))
        else:
            ordenados, meta_cro = _cronologico.ordenar_por_gravacao(takes)
        est_cfg = _cronologico._config_estrutura(receita)
        estoque: Any = _EstoqueCronologico(
            ordenados, est_cfg["janela_lookahead_frac"],
            config_emenda=config_emenda, seq_w=seq_w, seq_h=seq_h)
    else:
        estoque = _Estoque(takes, rng, config_emenda=config_emenda,
                           seq_w=seq_w, seq_h=seq_h)

    eventos: list[dict[str, Any]] = []
    vazios: list[int] = []
    repetidos: list[int] = []
    servidos: list[str] = []            # ordem em que os takes foram servidos
    ctx: dict[str, Any] = {"pos_burst": False}
    ramp_idx = 0
    tol_drop = 1.0 / fps_tl + 1e-6
    mov_corte = gramatica.instanciar("corte", limiares)

    for i in range(len(cortes) - 1):
        g = cortes[i]
        d_s = cortes[i + 1] - g
        if d_s < 0.02:
            vazios.append(i)
            continue
        secao = _secao_de(g, secoes)
        em_fill = _perto_de_fill(g, fills, bar_s)
        drop_idx = next((k for k, d in enumerate(drops_t)
                         if abs(float(d["t"]) - g) <= tol_drop), None)
        cabe_rajada = d_s <= raj_max_frames / fps_tl + 1e-9
        if cabe_rajada:
            mov_nome = "burst"
        elif drop_idx is not None and d_s >= p50 * periodo:
            mov_nome = "hero"               # receita: herói no drop
        else:
            mov_nome = _escolher_movimento(rng, secao, em_fill, ctx, receita, ousadia, cap)
            if mov_nome == "burst":
                mov_nome = "corte"          # rajada só quando o vão já é uma rajada
        ctx["pos_burst"] = mov_nome == "burst"
        contexto_emenda = {
            "em_burst": mov_nome == "burst",
            "protegido": mov_nome == "hero" or drop_idx is not None,
            "hero": mov_nome == "hero",
            "drop": drop_idx is not None,
        }
        degradou = False
        take = estoque.pegar(mov_nome, limiares, aceitar_optical_flow,
                             contexto_emenda, dur_timeline_s=d_s)
        if take is None and mov_nome != "corte":
            degradou = True
            mov_nome = "corte"
            contexto_emenda = dict(contexto_emenda, em_burst=False, hero=False)
            take = estoque.pegar("corte", limiares, aceitar_optical_flow,
                                 contexto_emenda, dur_timeline_s=d_s)
        repetido = False
        if take is None and permitir_repeticao:
            cands = [t for t in takes if gramatica.cobre_slot(t, d_s, mov_corte, limiares)]
            if cands:
                pos = {tid: k for k, tid in enumerate(servidos)}
                # o menos recente primeiro; nota do juiz desempata
                cands.sort(key=lambda t: (pos.get(t.id, -1),
                                          -(t.nota_juiz if t.nota_juiz is not None else 0.0)))
                take = cands[0]
                repetido = True
                mov_nome = "corte"
                estoque.registrar(take, contexto_emenda)
        if take is None:
            vazios.append(i)
            ctx["pos_burst"] = False
            continue
        mov = gramatica.instanciar(mov_nome, limiares)
        if (not gramatica.elegivel(mov_nome, take, limiares,
                                   aceitar_optical_flow=aceitar_optical_flow)[0]
                or not gramatica.cobre_slot(take, d_s, mov, limiares)):
            degradou = degradou or mov_nome != "corte"
            mov_nome = "corte"
            mov = mov_corte
        in_s, out_s = gramatica.fatiar(take, d_s, mov, limiares)
        servidos.append(take.id)
        ancora = "drop" if drop_idx is not None else "marker"
        motivo = (f"vão {i + 1} dos seus markers ({d_s:.2f}s): "
                  + _motivo(mov_nome, secao, 0.0, em_fill, take, degradou,
                            "drop" if drop_idx is not None else "beat"))
        if repetido:
            repetidos.append(i)
            motivo += "; repeti este take por falta de material inédito que cobrisse o vão"
        ev: dict[str, Any] = {
            "t_timeline_s": round(g, 3),
            "movimento": mov_nome,
            "take_id": take.id,
            "in_s": in_s,
            "out_s": out_s,
            "velocidade": round(mov.velocidade, 3) if mov.vel_fim is None
                          else [round(mov.velocidade, 3), round(mov.vel_fim, 3)],
            "motivo_leigo": motivo,
            "secao": secao,
            "dur_timeline_s": round(d_s, 3),
            "ancora": ancora,
            "vao": i,
        }
        if drop_idx is not None:
            ev["drop_idx"] = drop_idx
            ev["intensidade_drop"] = drops_t[drop_idx].get("intensidade")
        if repetido:
            ev["repetido"] = True
        ritmo_ev = gramatica.evento_ritmo(mov, limiares, ramp_idx)
        if ritmo_ev is not None:
            ev["ritmo"] = ritmo_ev
            if mov_nome == "ramp":
                ramp_idx += 1
        decisao = getattr(estoque, "ultima_decisao", None)
        if decisao is not None:
            ev["emenda"] = decisao
        eventos.append(ev)

    meta_normalizacao = None
    if seq_w is not None and seq_h is not None:
        eventos, meta_normalizacao = emenda.normalizar_eventos(
            eventos, takes, seq_w=seq_w, seq_h=seq_h, config=config_emenda)

    return {
        "meta": {
            "seed": seed,
            "receita_tipo": receita.get("tipo", "?"),
            "receita_fonte": receita.get("fonte", "?"),
            "bpm": bpm,
            "dur_musica_s": round(dur, 3),
            "ousadia": ousadia,
            "aceitar_optical_flow": aceitar_optical_flow,
            "n_eventos": len(eventos),
            "n_takes_disponiveis": len(takes),
            "emenda": {
                "ativo": config_emenda["ativo"],
                "fonte": config_emenda["fonte"],
                "calibravel": config_emenda["calibravel"],
                "normalizacao": meta_normalizacao,
            },
            "n_drops": len(drops_t),
            "drops": [{"t": round(float(d["t"]), 3), "intensidade": d.get("intensidade"),
                       "tratamento": None} for d in drops_t],
            "cortes_fixos": True,
            "n_vaos": len(cortes) - 1,
            "vaos_vazios": vazios,
            "vaos_repetidos": repetidos,
            "cronologico": cro_ativo,
            "cronologico_ordem": meta_cro,
            "cronologico_quebras": [],
            "cronologico_zonas": None,
            "regras_duras": [
                "cortes EXATAMENTE nos markers do editor: quantidade e posição intocáveis",
                "a receita só escolhe o conteúdo de cada vão (take, movimento, ordem)",
                "rajada só quando o próprio vão já é curto como uma rajada",
                "take repetido só por falta de material inédito, e sempre avisado",
            ],
        },
        "eventos": eventos,
    }
