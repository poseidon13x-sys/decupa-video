# -*- coding: utf-8 -*-
"""M3 — Modo CRONOLÓGICO: ordena o vídeo pela linha do tempo do EVENTO.

Toggle estrutural INDEPENDENTE (default OFF, decisão do editor 09/jul): quando ligado,
o vídeo inteiro avança na ordem em que o evento aconteceu — abertura com o começo, fecho
com o final — e os drops são os pontos onde a regra pesa mais.

Duas responsabilidades PURAS (sem numpy, sem I/O), pra serem testáveis:

  1. `ordenar_por_gravacao(takes)` — ordena os takes pela HORA DE GRAVAÇÃO
     (`Take.timestamp_gravacao`). Sem timestamp confiável, DEGRADA por ordem de nome de
     arquivo (`src`), com aviso leigo no meta — NUNCA inventa ordem silenciosa (spec §5/§7).

  2. `alocar_drops_momentos(...)` — CASAMENTO GLOBAL drops×momentos (não guloso): olha
     todos os drops e todos os momentos-candidatos de uma vez e resolve o melhor
     pareamento QUE A CRONOLOGIA PERMITE (momento do drop 1 antes do drop 2 antes do 3…),
     colocando o drop mais forte no momento mais forte possível. Cede a cronologia SÓ com
     GAP GRITANTE de score (`limiar_gap` calibrável) e, quando cede, marca a quebra com
     motivo leigo (retorno com verdade).

RESSALVA DO EDITOR — ZONAS INTOCÁVEIS (declarado 10/jul, verbatim "encerramento do evento,
entrada, e lembra que ele precisa editar de varias formas"): a ENTRADA e o ENCERRAMENTO do
evento NUNCA são remontados fora de ordem — nem com gap gritante. Os momentos na zona de
entrada (início da linha do tempo) e de encerramento (fim) ficam FORA do pool de quebra/
realocação: a quebra jamais rouba um desses momentos pra um drop fora da posição natural
deles (a abertura abre com o começo, o fecho fecha com o final). Zonas por fração calibrável
da linha do tempo do evento (`estrutura.zona_entrada_frac` / `estrutura.zona_encerramento_frac`,
defaults conservadores 0.1); quando a regra segura uma quebra que teria acontecido, o motivo
leigo é registrado no resultado (`zona_segurou`/`motivo_zona`). Fonte carimbada em FONTE_ZONAS.

Tudo aqui é CALIBRÁVEL (limiar_gap, janela_lookahead_frac, zona_*_frac, default OFF) e
conservador. Multicam com relógios dessincronizados entre câmeras (offset por-câmera) é v2 —
fora deste escopo.
"""
from __future__ import annotations

from typing import Any

from .gramatica import Take

# Fonte da regra de zonas intocáveis (carimbo de procedência — nunca some do output).
FONTE_ZONAS = ("declarado pelo editor 10/jul (zonas de entrada/encerramento intocáveis); "
               "fração default da casa, calibrável")


# --------------------------- 1) ordenação por gravação ---------------------------
def ordenar_por_gravacao(takes: list[Take]) -> tuple[list[Take], dict[str, Any]]:
    """Ordena os takes pela linha do tempo do evento. Retorna (takes_ordenados, meta).

    Confiável só se TODOS os takes têm `timestamp_gravacao` — senão degrada por nome de
    arquivo (`src`, com o id como desempate estável) e AVISA no meta. `meta`:
      {ordenado_por: 'gravacao'|'nome_arquivo', confiavel: bool, degradado: bool,
       fonte_ts: {...contagem por origem...}, aviso: str|None}."""
    n = len(takes)
    com_ts = [t for t in takes if t.timestamp_gravacao is not None]
    fontes: dict[str, int] = {}
    for t in com_ts:
        fontes[t.ts_origem or "?"] = fontes.get(t.ts_origem or "?", 0) + 1

    if n > 0 and len(com_ts) == n:
        ordenados = sorted(takes, key=lambda t: (t.timestamp_gravacao, str(t.src or ""),
                                                 str(t.id)))
        meta = {"ordenado_por": "gravacao", "confiavel": True, "degradado": False,
                "n_com_timestamp": n, "fonte_ts": fontes, "aviso": None}
        return ordenados, meta

    # DEGRADAÇÃO honesta: sem timestamp confiável em todos, cai pra nome de arquivo.
    ordenados = sorted(takes, key=lambda t: (str(t.src or ""), str(t.id)))
    aviso = ("seu material não tem hora de gravação em todos os takes "
             f"({len(com_ts)}/{n}); ordenei pelo NOME do arquivo (ordem aproximada das "
             "câmeras) — não inventei ordem nenhuma.")
    meta = {"ordenado_por": "nome_arquivo", "confiavel": False, "degradado": True,
            "n_com_timestamp": len(com_ts), "fonte_ts": fontes, "aviso": aviso}
    return ordenados, meta


# --------------------------- 2) casamento global drops×momentos ---------------------------
def _config_estrutura(receita: dict[str, Any]) -> dict[str, Any]:
    """Lê o bloco `estrutura` do styledna (calibrável) com defaults. `limiar_gap` é a
    diferença de score (0..1) a partir da qual a cronologia CEDE (gap gritante)."""
    est = receita.get("estrutura") or {}
    return {
        "cronologico": bool(est.get("cronologico", False)),
        "limiar_gap": float(est.get("limiar_gap", 0.35)),
        "janela_lookahead_frac": float(est.get("janela_lookahead_frac", 0.15)),
        # RESSALVA 10/jul — zonas intocáveis (fração da linha do tempo do evento):
        "zona_entrada_frac": float(est.get("zona_entrada_frac", 0.1)),
        "zona_encerramento_frac": float(est.get("zona_encerramento_frac", 0.1)),
    }


def alocar_drops_momentos(drops: list[dict[str, Any]], momentos: list[dict[str, Any]],
                          *, limiar_gap: float = 0.35, n_total: int | None = None,
                          zona_entrada_frac: float = 0.0,
                          zona_encerramento_frac: float = 0.0) -> list[dict[str, Any]]:
    """CASAMENTO GLOBAL (não guloso) de D drops a M momentos-candidatos.

    - `drops`: lista JÁ em ordem de TEMPO na música (drop 0 = mais cedo). Cada um traz
      `intensidade` (0..1; None permitido). O mais INTENSO deve ficar com o momento mais
      FORTE possível — mesmo "segurando" um momento bom pro drop certo.
    - `momentos`: candidatos JÁ em ordem CRONOLÓGICA (por timestamp). Cada um traz
      `forca` (0..1, ex.: nota do juiz) e `rank_crono` (posição cronológica no ACERVO
      inteiro do evento, 0..n_total-1 — NÃO é o índice dentro de `momentos`).
    - Restrição de cronologia: momento(drop i) estritamente antes de momento(drop i+1)
      (índices crescentes). Resolve por DP maximizando Σ intensidade_i · forca(momento_i)
      — casa forte-com-forte sob a ordem. NÃO é guloso.
    - GAP GRITANTE — política POR-DECISÃO com UNICIDADE (correção da validação Fable):
      as quebras são decididas drop a drop, na ordem de INTENSIDADE decrescente, e cada
      decisão só enxerga os momentos AINDA LIVRES (não alocados pelo DP a outro drop nem
      por quebra anterior):
        (a) se o momento cronológico do drop (do DP) está livre: QUEBRA só se
            forca(melhor_livre) - forca(cronológico) > `limiar_gap` — senão fica no
            cronológico;
        (b) se o momento cronológico foi tomado por um drop mais intenso (quebra
            anterior): o drop é REALOCADO ao melhor momento livre, também marcado como
            quebra com motivo leigo próprio.
      O momento escolhido SAI do pool ⇒ nenhum momento é alocado a dois drops (invariante
      verificado no retorno). A quebra é exceção LOCAL avisada: os drops não-quebrados
      preservam entre si a ordem do casamento cronológico; re-otimizar a cadeia inteira
      após uma quebra = v2 (fora das ressalvas de 10/jul).
    - ZONAS INTOCÁVEIS (RESSALVA do editor 10/jul): momentos cujo `rank_crono` cai na zona
      de ENTRADA (`zona_entrada_frac` inicial da linha do tempo) ou de ENCERRAMENTO
      (`zona_encerramento_frac` final) ficam FORA do pool de quebra/realocação — a quebra
      NUNCA os rouba pra um drop fora da posição natural deles. O momento protegido só é
      usado se for a base cronológica (do DP) do próprio drop (posição natural). Quando a
      regra segura uma quebra que teria acontecido, marca `zona_segurou=True` + `motivo_zona`
      leigo. `n_total` = tamanho do acervo do evento (default = maior rank_crono + 1); as
      frações default 0.0 = proteção DESLIGADA (retrocompat com chamadas diretas).
    - D > M (menos momentos que drops): alinhamento parcial por DP (_alocar_insuficiente)
      — casa forte-com-forte sob a ordem, usa todos os momentos, e os drops excedentes
      degradam sem momento (avisado). Sem quebras nesse caso: não sobra momento livre.

    Retorna, por drop (na ordem de `drops`): {drop_idx, momento_idx|None, forca,
    quebra: bool, motivo: str|None, zona_segurou: bool, motivo_zona: str|None}. Sem
    momentos, devolve tudo None (o gerador degrada)."""
    D, M = len(drops), len(momentos)
    if D == 0:
        return []
    inten = [float(d.get("intensidade") or 0.0) for d in drops]
    if M == 0:
        return [{"drop_idx": i, "momento_idx": None, "forca": None, "quebra": False,
                 "motivo": "sem momento-candidato no material", "zona_segurou": False,
                 "motivo_zona": None} for i in range(D)]

    forcas = [float(m.get("forca") or 0.0) for m in momentos]

    if D > M:
        # menos momentos que drops: alinhamento parcial forte-com-forte sob cronologia
        return _alocar_insuficiente(drops, momentos, inten, forcas)

    # --- DP: melhor Σ inten[i]*forca[j] com j estritamente crescente em i ---
    NEG = float("-inf")
    # dp[i][j] = melhor valor cobrindo drops i..D-1 usando momento j pro drop i
    dp = [[NEG] * M for _ in range(D)]
    nxt = [[-1] * M for _ in range(D)]
    for j in range(M):
        dp[D - 1][j] = inten[D - 1] * forcas[j]
    for i in range(D - 2, -1, -1):
        melhor_suf = NEG           # melhor dp[i+1][k] pra k > j (varrendo j decrescente)
        arg_suf = -1
        for j in range(M - 1, -1, -1):
            # momento pro drop i seguinte tem que ser > j; melhor_suf já cobre k>j
            if melhor_suf == NEG:
                dp[i][j] = NEG
            else:
                dp[i][j] = inten[i] * forcas[j] + melhor_suf
                nxt[i][j] = arg_suf
            # agora inclui k=j como candidato de sufixo pro próximo (menor) j
            if dp[i + 1][j] > melhor_suf:
                melhor_suf = dp[i + 1][j]
                arg_suf = j

    # reconstrói a escolha cronológica ótima (primeiro drop varre todos os j)
    j0 = max(range(M), key=lambda j: dp[0][j])
    escolha: list[int] = []
    j = j0
    for i in range(D):
        escolha.append(j)
        j = nxt[i][j] if i < D - 1 else -1
        if j == -1 and i < D - 1:
            break

    # --- GAP GRITANTE: decisões POR-DROP com UNICIDADE (política do docstring) ---
    # Do drop mais INTENSO pro mais fraco; cada decisão só vê os momentos LIVRES.
    # ZONAS INTOCÁVEIS: os momentos de entrada/encerramento saem do pool de quebra.
    protegidos = _zonas_protegidas(momentos, n_total, zona_entrada_frac,
                                   zona_encerramento_frac)
    base_de: dict[int, int] = {i: escolha[i] for i in range(min(D, len(escolha)))}
    aloc: dict[int, int | None] = {}
    motivo_de: dict[int, str] = {}
    zona_de: dict[int, str] = {}
    quebrou: set[int] = set()
    segurou: set[int] = set()
    usados: set[int] = set()
    for i in sorted(range(D), key=lambda k: (-inten[k], k)):
        base = base_de.get(i)
        livres = [k for k in range(M) if k not in usados]
        if not livres:                                   # defensivo (D<=M: não ocorre)
            aloc[i] = None
            motivo_de[i] = "sem momento livre sobrando pra este drop"
            continue
        # o pool de QUEBRA/REALOCAÇÃO exclui as zonas intocáveis; `melhor_global` (com
        # zona) só serve pra DETECTAR que a regra segurou uma quebra que teria acontecido.
        livres_desp = [k for k in livres if k not in protegidos]
        melhor_global = max(livres, key=lambda k: forcas[k])
        melhor_desp = (max(livres_desp, key=lambda k: forcas[k])
                       if livres_desp else None)
        if base is not None and base not in usados:
            # (a) o cronológico está livre: quebra SÓ com gap gritante, e nunca pra zona
            if (melhor_desp is not None and melhor_desp != base
                    and forcas[melhor_desp] - forcas[base] > limiar_gap):
                aloc[i] = melhor_desp
                quebrou.add(i)
                motivo_de[i] = (
                    f"no drop {i + 1} usei um momento fora da ordem do evento porque o "
                    f"melhor candidato na ordem era muito mais fraco "
                    f"(força {forcas[base]:.2f} vs {forcas[melhor_desp]:.2f}).")
            else:
                aloc[i] = base
                # a regra de zona SEGUROU uma quebra que teria acontecido?
                if (melhor_global in protegidos and melhor_global != base
                        and forcas[melhor_global] - forcas[base] > limiar_gap):
                    segurou.add(i)
                    zona_de[i] = _motivo_zona(i, protegidos[melhor_global], forcas,
                                              base, melhor_global)
        elif melhor_desp is not None:
            # (b) o cronológico foi tomado por um drop mais intenso: REALOCA avisado,
            # mas NUNCA pra dentro das zonas intocáveis
            aloc[i] = melhor_desp
            quebrou.add(i)
            motivo_de[i] = (
                f"no drop {i + 1} o momento que a ordem do evento dava foi usado por um "
                f"drop mais forte; realoquei pro melhor momento que sobrou "
                f"(força {forcas[melhor_desp]:.2f}).")
            if melhor_global in protegidos and forcas[melhor_global] > forcas[melhor_desp]:
                segurou.add(i)
                zona_de[i] = _motivo_zona(i, protegidos[melhor_global], forcas,
                                          melhor_desp, melhor_global)
        else:
            # (b') só sobraram momentos nas zonas intocáveis: degrada honesto (sem roubo)
            aloc[i] = None
            motivo_de[i] = (
                f"no drop {i + 1} o momento da ordem foi usado por um drop mais forte e só "
                "sobraram momentos nas zonas de entrada/encerramento do evento "
                "(intocáveis) — este drop ficou sem momento dedicado.")
        if aloc[i] is not None:
            usados.add(aloc[i])

    saida: list[dict[str, Any]] = []
    for i in range(D):
        mom = aloc.get(i)
        saida.append({"drop_idx": i, "momento_idx": mom,
                      "forca": round(forcas[mom], 4) if mom is not None else None,
                      "quebra": i in quebrou, "motivo": motivo_de.get(i),
                      "zona_segurou": i in segurou, "motivo_zona": zona_de.get(i)})
    _verificar_unicidade(saida)
    return saida


def _zonas_protegidas(momentos: list[dict[str, Any]], n_total: int | None,
                      frac_ent: float, frac_enc: float) -> dict[int, str]:
    """Momentos INTOCÁVEIS por zona: mapeia índice-no-`momentos` -> 'entrada'|'encerramento'.
    Zona medida pelo `rank_crono` (posição no acervo do evento) contra `n_total` (tamanho do
    acervo; default = maior rank + 1). Frações 0.0 => proteção desligada (retrocompat)."""
    M = len(momentos)
    if M == 0 or (frac_ent <= 0.0 and frac_enc <= 0.0):
        return {}
    ranks = [float(m.get("rank_crono", j)) for j, m in enumerate(momentos)]
    if not n_total or n_total <= 0:
        n_total = int(max(ranks)) + 1 if ranks else M
    lim_ent = frac_ent * n_total
    lim_enc = (1.0 - frac_enc) * n_total
    zonas: dict[int, str] = {}
    for j, r in enumerate(ranks):
        if frac_ent > 0.0 and r < lim_ent:
            zonas[j] = "entrada"
        elif frac_enc > 0.0 and r >= lim_enc:
            zonas[j] = "encerramento"
    return zonas


_ZONA_TXT = {
    "entrada": ("na entrada", "a entrada do evento não é remontada"),
    "encerramento": ("no encerramento", "o encerramento do evento não é remontado"),
}


def _motivo_zona(i: int, zona: str, forcas: list[float], mantido: int,
                 protegido: int) -> str:
    """Motivo leigo de uma quebra SEGURADA pela regra de zonas intocáveis."""
    onde, frase = _ZONA_TXT[zona]
    return (
        f"no drop {i + 1} NÃO puxei o momento mais forte (força {forcas[protegido]:.2f}) "
        f"porque ele está {onde} do evento — {frase} fora de ordem "
        f"(a abertura abre com o começo, o fecho fecha com o final); mantive o momento que "
        f"a linha do tempo já dava (força {forcas[mantido]:.2f}).")


def _verificar_unicidade(saida: list[dict[str, Any]]) -> None:
    """Invariante: nenhum momento alocado a dois drops (correção da validação Fable)."""
    idxs = [s["momento_idx"] for s in saida if s["momento_idx"] is not None]
    assert len(idxs) == len(set(idxs)), f"momento duplicado na alocação: {saida}"


def _alocar_insuficiente(drops, momentos, inten, forcas) -> list[dict[str, Any]]:
    """Menos momentos que drops (D > M): CASAMENTO por DP de alinhamento (correção da
    validação Fable — a versão anterior pareava ordem×ordem sem olhar as forças).

    Escolhe QUAIS drops recebem momento e casa em ordem (índices de momento crescentes
    na ordem de TEMPO dos drops), maximizando Σ intensidade·força — o drop mais intenso
    leva o momento mais forte QUE A ORDEM PERMITE. Todos os M momentos são usados
    (cobertura máxima); os D-M drops excedentes degradam sem momento, com motivo leigo.
    Nenhuma quebra aqui: com escassez, não sobra momento livre pra ceder. Unicidade
    verificada no retorno."""
    D, M = len(drops), len(momentos)
    NEG = float("-inf")
    # f[i][j] = melhor valor casando momentos j.. com drops i.. (todos os momentos
    # restantes DEVEM ser casados: inviável se sobram mais momentos que drops).
    f = [[NEG] * (M + 1) for _ in range(D + 1)]
    casa = [[False] * (M + 1) for _ in range(D + 1)]
    f[D][M] = 0.0
    for i in range(D - 1, -1, -1):
        for j in range(M, -1, -1):
            if M - j > D - i:
                continue                       # inviável: mais momentos que drops
            if j == M:
                f[i][j] = 0.0                  # sem momento restante: drops ficam sem
                continue
            v_casa = (inten[i] * forcas[j] + f[i + 1][j + 1]
                      if f[i + 1][j + 1] > NEG else NEG)
            v_pula = f[i + 1][j] if (D - (i + 1)) >= (M - j) else NEG
            if v_casa >= v_pula:
                f[i][j] = v_casa
                casa[i][j] = True
            else:
                f[i][j] = v_pula
    # reconstrução do pareamento
    par: dict[int, int] = {}
    i = j = 0
    while i < D and j < M:
        if casa[i][j]:
            par[i] = j
            j += 1
        i += 1
    saida = []
    for i in range(D):
        j = par.get(i)
        saida.append({"drop_idx": i, "momento_idx": j,
                      "forca": round(forcas[j], 4) if j is not None else None,
                      "quebra": False,
                      "motivo": (None if j is not None else
                                 "menos momentos fortes que drops — este drop ficou sem "
                                 "momento dedicado (material curto)"),
                      "zona_segurou": False, "motivo_zona": None})
    _verificar_unicidade(saida)
    return saida
