# -*- coding: utf-8 -*-
"""M3 — Gramática de movimentos de montagem.

Vocabulário FINITO de gestos que o Diretor sabe fazer (o motor atual só conhece
UM: "corta na batida"). Cada movimento tem PRÉ-CONDIÇÕES sobre o take — sinais que o
pipeline JÁ produz (dur, fps de origem, magnitude de OF, pico do gesto, nota do juiz,
tema, gente). Slow-mo tem GATE FÍSICO: só material captado a >=50 fps, salvo opt-in
explícito de Optical Flow do Premiere (decisão do PRD).

Regra da casa: nenhum número de ESTILO fica hardcoded. Os limiares de decisão vivem
em um bloco `limiares` (dict) com `fonte` e `calibravel` — ver `limiares_padrao()`.
São defaults CALIBRÁVEIS (não medidos), separados dos números MEDIDOS do styledna.

Convenção: coordenadas de take (janela_in_s/janela_out_s, in_s/out_s) SEMPRE em tempo
do ARQUIVO original.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

# Vocabulário fechado (o painel só oferece estes; trocar movimento = escolher outro daqui).
MOVIMENTOS = ("respiro", "corte", "burst", "hero", "ramp", "slowmo")

# Frase leiga curta por movimento (o "motivo" que aparece na partitura visível).
ROTULO_LEIGO = {
    "corte": "corte seco na batida",
    "burst": "rajada de cortes rápidos",
    "hero": "plano-herói segurado",
    "slowmo": "câmera lenta no pico",
    "ramp": "aceleração dentro do plano",
    "respiro": "plano longo pra respirar",
}


def limiares_padrao() -> dict[str, Any]:
    """Bloco de limiares de DECISÃO da gramática (não são números medidos do estilo;
    são regras de elegibilidade calibráveis). Carimbado com fonte/calibravel como todo
    número que não é hardcode. O painel pode ajustar sem tocar no código."""
    return {
        "fonte": "default calibrável (não medido) — regras de elegibilidade da gramática; "
                 "ajustável no painel. Base: conhecimento-destilado.md §D (gatilhos).",
        "calibravel": True,
        # slow-mo: gate físico do gênero (captação 60fps+ ideal; 50 aceitável) — §D físico.
        "slowmo_fps_min": 50.0,
        "slowmo_velocidade": 0.5,       # 2x mais lento (0.5 do tempo real)
        "slowmo_mag_min": 0.35,         # precisa de AÇÃO/movimento pra slow-mo valer a pena
        "slowmo_dur_min_s": 0.6,        # take curto demais não sustenta câmera lenta
        # hero: take BOM (nota alta) e com fôlego pra segurar.
        "hero_nota_min": 0.6,           # nota_juiz normalizada 0..1
        "hero_dur_min_s": 1.2,
        # burst (slot elegível): trecho curto disponível + ação.
        "burst_dur_max_s": 0.6,
        "burst_mag_min": 0.25,
        # ramp: precisa de uma CURVA (posição de pico) pra ter pra onde acelerar.
        "ramp_vel_ini": 0.65,
        "ramp_vel_fim": 1.15,
        "ramp_dur_min_s": 0.7,
        # Contrato de escrita da rampa. So ha IN/OUT linear; reverso e boomerang
        # nao fazem parte do vocabulario aprovado.
        "ramp_pontas": ["in", "out"],
        "ramp_velocidade_base": 1.0,
        "ramp_velocidade_extremo": 1.15,
        "ramp_transicao_frac": 0.25,
        # respiro: plano longo, calmo, pós-rajada/pós-drop.
        "respiro_dur_min_s": 1.3,
        "respiro_mag_max": 0.6,         # respiro não é ação frenética
        # posição do PICO dentro da fatia servida (corte no pico, não no meio):
        # 1.0 = corta exatamente no pico; 0.5 = pico no meio (o "quadrado" antigo).
        "pico_no_corte_frac": 0.85,
        # abertura (regra declarada 09/jul): keywords que identificam as categorias
        # preferidas no texto livre do take (tema/sujeito/grupo). A ORDEM de
        # preferência mora no styledna (bloco 'abertura'); aqui só o matching.
        "abertura_kw_fachada": ["fachada", "rua", "exterior", "entrada", "frente",
                                "letreiro"],
        "abertura_kw_drone": ["drone", "aereo", "aéreo", "aerea", "aérea"],
        "abertura_kw_vazio": ["vazio", "vazia", "amplo", "ampla", "geral", "wide",
                              "aberto", "aberta", "ambiente", "salao", "salão",
                              "espaco", "espaço", "decoracao", "decoração"],
    }


# Ordem padrão da abertura quando a receita não traz o bloco (mesma regra declarada).
ABERTURA_ORDEM_PADRAO = ["fachada_rua", "drone", "espaco_vazio"]


def _texto_do_take(take: "Take") -> str:
    partes = [take.tema or "", take.subtipo or ""]
    for k in ("sujeito", "grupo", "pilha", "tags", "subtipo"):
        v = take.extra.get(k)
        if isinstance(v, (list, tuple)):
            partes += [str(x) for x in v]
        elif v:
            partes.append(str(v))
    return " ".join(partes).lower()


def categorias_abertura(take: "Take", limiares: dict[str, Any]) -> set[str]:
    """Em quais categorias de ABERTURA (regra declarada 09/jul) este take se encaixa.
    'fachada_rua'/'drone' = keyword no texto livre (tema/sujeito/grupo/pilha/tags);
    'espaco_vazio' = sem gente detectada (gente is not True) E take com fôlego OU
    keyword de plano aberto. Sem metadado nenhum -> conjunto vazio (degrada, não
    inventa)."""
    txt = _texto_do_take(take)
    cats: set[str] = set()
    if txt:
        if any(k in txt for k in limiares.get("abertura_kw_fachada", [])):
            cats.add("fachada_rua")
        if any(k in txt for k in limiares.get("abertura_kw_drone", [])):
            cats.add("drone")
    if take.gente is not True:
        kw_vazio = any(k in txt for k in limiares.get("abertura_kw_vazio", []))
        if kw_vazio or (take.gente is False and take.dur_s >= 1.0):
            cats.add("espaco_vazio")
    return cats


def escolher_take_abertura(takes: list["Take"], limiares: dict[str, Any],
                           ordem: list[str] | None = None
                           ) -> tuple["Take | None", str | None]:
    """Escolhe o take de ABERTURA pela ordem declarada (fachada_rua > drone >
    espaco_vazio por padrão). Desempate por nota_juiz. Retorna (take, categoria);
    (None, None) se o pool não tem candidato — quem chama degrada com aviso leigo."""
    ordem = ordem or ABERTURA_ORDEM_PADRAO
    for cat in ordem:
        cand = [t for t in takes if cat in categorias_abertura(t, limiares)]
        if cand:
            melhor = max(cand, key=lambda t: (t.nota_juiz if t.nota_juiz is not None
                                              else 0.0))
            return melhor, cat
    return None, None


@dataclass
class Take:
    """Um bruto decupado disponível. `dur_s` é a JANELA disponível (out-in do manifest);
    a partitura serve uma FATIA <= dur_s dessa janela. Campos opcionais podem faltar
    (manifest tolerante) — a gramática degrada com segurança (fail-closed no slow-mo)."""
    id: str
    dur_s: float
    fps_origem: float | None = None
    mag_media: float | None = None      # magnitude média do optical flow (ação) 0..~
    peak_frac: float | None = None      # posição do pico do gesto na janela (0..1)
    nota_juiz: float | None = None      # nota do juiz normalizada (0..1)
    tema: str | None = None
    gente: bool | None = None
    janela_in_s: float = 0.0            # início da janela em tempo de ARQUIVO
    src: str | None = None             # nome do arquivo original (p/ o XML depois)
    # timestamp de GRAVAÇÃO do bruto (época/epoch em s ou relógio relativo) — usado só
    # pelo MODO CRONOLÓGICO (ordenar o vídeo pela linha do tempo do evento). Opcional:
    # sem ele o modo cronológico degrada por nome de arquivo (nunca inventa ordem).
    timestamp_gravacao: float | None = None
    ts_origem: str | None = None       # de onde veio: rtc / media_created / nome / None
    # Sinais globais de emenda. Todos opcionais para manter manifests antigos validos.
    src_w: float | None = None
    src_h: float | None = None
    direcao: str | None = None
    movimento: str | None = None
    mov_intensidade: str | None = None
    enq: str | None = None
    conteudo: str | None = None
    subtipo: str | None = None
    ocupacao: str | None = None
    pos_sujeito: tuple[float, float] | None = None
    # camada de qualidade herdada do elenco do clássico: 0 = ouro; >0 = cauda
    # (variação/dúvida) — reserva que o estoque só consome na escassez.
    tier: int = 0
    # identidade de CENA (cena_uid da visão v2; fallback = arquivo). O estoque
    # espaça takes da mesma cena — protege fonte=selecao e a cauda do elenco.
    cena_id: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def janela_out_s(self) -> float:
        return self.janela_in_s + self.dur_s

    def pico_s(self) -> float:
        """Tempo (arquivo) do pico do gesto. Sem peak_frac medido -> meio da janela."""
        pf = self.peak_frac if self.peak_frac is not None else 0.5
        pf = min(1.0, max(0.0, pf))
        return self.janela_in_s + pf * self.dur_s


@dataclass(frozen=True)
class Movimento:
    """Um gesto instanciado. `velocidade`<1 = câmera lenta; para `ramp`, vai de
    `velocidade` a `vel_fim`. `velocidade_efetiva` atende movimentos constantes
    e o gesto legado; a fatia de `ramp` usa o perfil explícito do writer XML."""
    nome: str
    velocidade: float = 1.0
    vel_fim: float | None = None

    @property
    def eh_lento(self) -> bool:
        return self.velocidade < 1.0 or (self.vel_fim is not None and self.vel_fim < 1.0)

    @property
    def velocidade_efetiva(self) -> float:
        if self.vel_fim is None:
            return self.velocidade
        return (self.velocidade + self.vel_fim) / 2.0


# ----------------------------- pré-condições -----------------------------
def _num(x: Any, default: float) -> float:
    return float(x) if isinstance(x, (int, float)) else default


def elegivel(mov_nome: str, take: Take, limiares: dict[str, Any],
             *, aceitar_optical_flow: bool = False) -> tuple[bool, str]:
    """Este take pode receber este movimento? Retorna (ok, motivo). O motivo explica a
    REPROVAÇÃO em linguagem leiga (o avaliador/loop usam pra crítica)."""
    L = limiares
    if mov_nome == "corte":
        return True, "corte serve em qualquer take"

    if mov_nome == "respiro":
        if take.dur_s < L["respiro_dur_min_s"]:
            return False, f"take curto demais pra respiro ({take.dur_s:.2f}s)"
        mag = _num(take.mag_media, 0.0)
        if take.mag_media is not None and mag > L["respiro_mag_max"]:
            return False, "take agitado demais pra ser respiro"
        return True, "plano com fôlego pra respirar"

    if mov_nome == "hero":
        if take.dur_s < L["hero_dur_min_s"]:
            return False, f"take curto demais pra segurar um hero ({take.dur_s:.2f}s)"
        if take.nota_juiz is not None and take.nota_juiz < L["hero_nota_min"]:
            return False, f"nota do take baixa pra hero ({take.nota_juiz:.2f})"
        return True, "take forte e longo o bastante pra segurar"

    if mov_nome == "burst":
        # slot de rajada: precisa de trecho curto disponível; ação ajuda mas não trava.
        if take.mag_media is not None and _num(take.mag_media, 0.0) < L["burst_mag_min"]:
            return False, "take parado demais pra entrar numa rajada"
        return True, "trecho bom pra corte rápido de rajada"

    if mov_nome == "ramp":
        if take.dur_s < L["ramp_dur_min_s"]:
            return False, f"take curto demais pra rampa ({take.dur_s:.2f}s)"
        if take.peak_frac is None:
            return False, "sem curva de pico medida pra saber pra onde acelerar"
        return True, "tem pico pra rampa casar a aceleração"

    if mov_nome == "slowmo":
        fps = take.fps_origem
        if fps is None:
            if not aceitar_optical_flow:
                return False, ("fps de origem desconhecido — slow-mo bloqueado "
                               "(ligue Optical Flow do Premiere pra forçar)")
        elif fps < L["slowmo_fps_min"] and not aceitar_optical_flow:
            return False, (f"captado a {fps:.0f}fps (< {L['slowmo_fps_min']:.0f}) — "
                           "slow-mo limpo exige 50fps+ ou Optical Flow (opt-in)")
        if take.dur_s < L["slowmo_dur_min_s"]:
            return False, f"take curto demais pra câmera lenta ({take.dur_s:.2f}s)"
        if take.mag_media is not None and _num(take.mag_media, 1.0) < L["slowmo_mag_min"]:
            return False, "take sem ação suficiente pra a câmera lenta valer a pena"
        return True, "material aceita câmera lenta no pico"

    return False, f"movimento desconhecido: {mov_nome}"


def instanciar(mov_nome: str, limiares: dict[str, Any]) -> Movimento:
    """Cria o Movimento com a velocidade apropriada (lida do bloco de limiares)."""
    L = limiares
    if mov_nome == "slowmo":
        return Movimento("slowmo", velocidade=float(L["slowmo_velocidade"]))
    if mov_nome == "ramp":
        return Movimento("ramp", velocidade=float(L["ramp_vel_ini"]),
                         vel_fim=float(L["ramp_vel_fim"]))
    return Movimento(mov_nome, velocidade=1.0)


def evento_ritmo(mov: Movimento, limiares: dict[str, Any], indice: int = 0
                  ) -> dict[str, Any] | None:
    """Contrato explicito dos movimentos que alteram tempo no Premiere.

    Slow-mo e constante. Speed ramp e sempre linear e ocupa uma unica ponta do
    clipe (IN ou OUT). Velocidades sao estritamente positivas: reverso e
    boomerang nao podem ser representados por este contrato.
    """
    if mov.nome == "slowmo":
        return {
            "tipo": "slowmo_constante",
            "velocidade": max(0.05, float(mov.velocidade)),
            "interpolacao": "constante",
            "reverso": False,
            "boomerang": False,
        }
    if mov.nome != "ramp":
        return None
    brutas = limiares.get("ramp_pontas") or ["in", "out"]
    pontas = [str(p).strip().lower() for p in brutas if str(p).strip().lower() in ("in", "out")]
    if not pontas:
        pontas = ["in", "out"]
    ponta = pontas[int(indice) % len(pontas)]
    base = max(0.05, float(limiares.get("ramp_velocidade_base", 1.0)))
    extremo = max(0.05, float(limiares.get(
        "ramp_velocidade_extremo",
        max(mov.velocidade, mov.vel_fim if mov.vel_fim is not None else mov.velocidade),
    )))
    transicao = min(1.0, max(0.01, float(limiares.get("ramp_transicao_frac", 0.25))))
    return {
        "tipo": "speed_ramp_linear",
        "ponta": ponta,
        "velocidade_base": base,
        "velocidade_extremo": extremo,
        "transicao_frac": transicao,
        "interpolacao": "linear",
        "reverso": False,
        "boomerang": False,
    }


def duracao_fonte_necessaria(dur_timeline_s: float, mov: Movimento,
                             limiares: dict[str, Any]) -> float:
    """Reserva de fonte que garante o movimento sem depender de cap/fallback."""
    if mov.nome == "ramp":
        base = max(0.05, float(limiares.get("ramp_velocidade_base", 1.0)))
        extremo = max(0.05, float(limiares.get(
            "ramp_velocidade_extremo",
            max(mov.velocidade,
                mov.vel_fim if mov.vel_fim is not None else mov.velocidade),
        )))
        # O writer automático atualmente exige base=1.0. Manter 1.0 no piso
        # também evita voltar a servir uma janela menor que o próprio slot.
        vel = max(1.0, base, extremo)
    else:
        vel = max(0.05, mov.velocidade_efetiva)
    return max(0.02, float(dur_timeline_s) * vel)


def cobre_slot(take: Take, dur_timeline_s: float, mov: Movimento,
               limiares: dict[str, Any]) -> bool:
    """Gate de seleção: não planeja um movimento que a janela não consegue encher."""
    return take.dur_s + 1e-6 >= duracao_fonte_necessaria(
        dur_timeline_s, mov, limiares)


def fatiar(take: Take, dur_timeline_s: float, mov: Movimento,
           limiares: dict[str, Any]) -> tuple[float, float]:
    """Escolhe a FATIA (in_s, out_s em tempo de ARQUIVO) da janela do take pra encher um
    slot de `dur_timeline_s` na timeline. Slow-mo consome menos fonte. Para ramp,
    reserva-se pelo maior valor do perfil que o escritor XML realmente aplica
    (base/extremo), e não pela média do gesto legado: a integral de qualquer perfil
    entre esses limites nunca ultrapassa essa reserva. Posiciona a fatia pra o PICO
    cair perto do CORTE (pico_no_corte_frac), não no meio — regra 'corte no pico'
    do gabarito J."""
    L_fonte = min(take.dur_s, duracao_fonte_necessaria(
        dur_timeline_s, mov, limiares))
    L_fonte = max(0.02, L_fonte)
    pico = take.pico_s()
    frac = min(1.0, max(0.0, float(limiares["pico_no_corte_frac"])))
    # a fatia termina `(1-frac)` depois do pico -> corta logo após o pico bater.
    out_s = pico + (1.0 - frac) * L_fonte
    in_s = out_s - L_fonte
    # clamp na janela disponível preservando o comprimento.
    if in_s < take.janela_in_s:
        in_s = take.janela_in_s
        out_s = in_s + L_fonte
    if out_s > take.janela_out_s:
        out_s = take.janela_out_s
        in_s = out_s - L_fonte
    in_s = max(take.janela_in_s, in_s)
    out_s = min(take.janela_out_s, out_s)
    return round(in_s, 4), round(out_s, 4)
