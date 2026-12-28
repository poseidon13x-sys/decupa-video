# -*- coding: utf-8 -*-
"""styleDNA do editor — carrega o perfil MEDIDO e aplica 2 ajustes simples.

O QUE E (em lingua de gente)
----------------------------
O `styledna_default.json` guarda o "jeito de montar" do editor de referência, em numeros medidos dos videos dele (gabarito de eventos reais,
montador de referência, perfis do portfolio). Este modulo le esse perfil e deixa o
usuario mexer em DOIS botoes leigos, sem entender de beats:

  - intensidade  (-1 = mais calmo ... +1 = mais intenso)
  - duracao      (-1 = cortes mais curtos/picotado ... +1 = planos mais longos)

O resultado e um "perfil efetivo": os mesmos campos do default, ja com os
numeros deslocados pelos 2 botoes. O diretor.py le esse perfil efetivo pra
montar. Ninguem precisa editar JSON na mao.

SEPARACAO DOS 2 BOTOES (de proposito)
-------------------------------------
  * intensidade = ENERGIA e SINCRONIA. Mexe em: quanto o corte gruda na batida
    (pct_corte_no_beat), quando a rajada de 0.5b comeca (accel_05_bars), quantos
    beats o drop segura (cortes_beats.drop / drop_beats), o limiar de fill (mais
    intenso = fill dispara mais facil), quantos cortes por minuto, e — no modo
    pilula, so quando bem intenso — troca o corte do MEIO do take pro PICO da
    acao (como o editor faz nas festas).
  * duracao = COMPRIMENTO DO PLANO. Mexe em: tamanho dos cortes em beats por
    secao (pre_drop/drop/fade), o piso de duracao de corte (min_corte_s), o
    plano mediano, e a faixa de duracao de take preferida.

Assim um botao nao "desfaz" o outro: da pra querer intenso E com planos longos
(ex.: institucional confiante) ou calmo E picotado.

CAMPOS DO PERFIL (cada um com a FONTE no proprio JSON, bloco "fontes")
---------------------------------------------------------------------
  cortes_beats {pre_drop[], drop, fade}  duracao dos cortes em BEATS por secao
                                         da musica (pre_drop acelera; drop
                                         segura; fade respira).
  accel_05_bars                          a quantos compassos do drop comeca a
                                         rajada de cortes de 0.5 beat.
  energia_beats {alta, media, baixa}     fallback energy-wave: beats por corte
                                         conforme a energia do trecho.
  limiar_fill                            so dispara burst de 0.5b se o fill do
                                         compasso passar desse valor (1.6).
  posicao_corte / posicao_corte_frac     onde cai o corte dentro do take:
                                         "mid" (0.50, centro) ou "pico" (auge
                                         da acao).
  janela_anti_repeticao                  nao repete o mesmo arquivo dentro dos
                                         N ultimos cortes.
  cap_por_arquivo                        no maximo N takes do mesmo arquivo.
  pct_corte_no_beat                      fracao alvo de cortes que caem na batida.
  plano_mediano_s / min_corte_s          duracao tipica / piso de um corte (s).
  cortes_por_min                         cadencia media alvo.
  bpm_tipico                             so referencia (o BPM real e sempre
                                         travado pelo editor).
  compressao_alvo                        razao bruto:corte-final (2.7:1 medido no
                                         institucional; ~6:1 declarado na pilula).
  pref_dur_take_s {alvo[lo,hi],          faixa de duracao de take preferida na
                  penalizar_abaixo}      hora de USAR (o editor usa mais 4-10s).
  mediana_particao_s                     mediana da particao (informativo).

Uso:
  py -3.12 brain\\editar\\styledna.py --dump
  py -3.12 brain\\editar\\styledna.py --dump --modo institucional \\
      --intensidade 0.5 --duracao -0.3
  py -3.12 brain\\editar\\styledna.py --dump --vibe <vibe_projeto.json>

Como biblioteca:
  from brain.editar.styledna import carregar_default, perfil_efetivo
  dna  = carregar_default()
  perf = perfil_efetivo(dna, "pilula", {"intensidade": 0.5, "duracao": 0})
"""
import argparse
import copy
import json
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
CAMINHO_DEFAULT = os.path.join(AQUI, "styledna_default.json")

MODOS = ("pilula", "institucional")


def _clamp(x, lo, hi):
    return lo if x < lo else hi if x > hi else x


def _clamp_ajuste(v):
    """Ajuste do usuario e sempre um numero em [-1, 1]. Trata lixo/None como 0."""
    try:
        return _clamp(float(v), -1.0, 1.0)
    except (TypeError, ValueError):
        return 0.0


def carregar_default(caminho=None):
    """Le o styledna_default.json (perfil MEDIDO). Retorna dict."""
    caminho = caminho or CAMINHO_DEFAULT
    with open(caminho, encoding="utf-8") as f:
        return json.load(f)


def ajustes_da_memoria(vibe):
    """Extrai {intensidade, duracao} da memoria vibe_projeto.json (styleDNA.ajustes).

    Aceita o dict ja carregado OU um caminho de arquivo. Faltando, devolve zeros.
    """
    if isinstance(vibe, str):
        with open(vibe, encoding="utf-8") as f:
            vibe = json.load(f)
    aj = ((vibe or {}).get("styleDNA") or {}).get("ajustes") or {}
    return {"intensidade": _clamp_ajuste(aj.get("intensidade", 0)),
            "duracao": _clamp_ajuste(aj.get("duracao", 0))}


def _escala_beats(v, d):
    """Escala uma duracao-em-beats pelo botao 'duracao', arredondando a 0.5.

    d>0 -> planos mais longos; d<0 -> mais curtos. Minimo 0.5 beat.
    """
    eff = v * (1.0 + 0.5 * d)
    eff = round(eff * 2.0) / 2.0
    return max(0.5, eff)


def perfil_efetivo(dna, modo, ajustes=None):
    """Aplica os 2 botoes ao perfil do modo e devolve o perfil EFETIVO.

    dna     : dict do styledna_default.json (carregar_default()).
    modo    : "pilula" ou "institucional".
    ajustes : {"intensidade": -1..1, "duracao": -1..1}. Faltando = 0.

    Nao muda o default em memoria (trabalha numa copia). Mantem o bloco "fontes"
    intacto e anexa "ajustes_aplicados" pra rastreio.
    """
    if modo not in dna:
        raise KeyError(u"modo desconhecido: %r (use %s)" % (modo, " | ".join(MODOS)))
    ajustes = ajustes or {}
    i = _clamp_ajuste(ajustes.get("intensidade", 0))
    d = _clamp_ajuste(ajustes.get("duracao", 0))

    p = copy.deepcopy(dna[modo])

    # --- intensidade = energia / sincronia -------------------------------
    # mais intenso -> gruda mais na batida (ate ~clímax 90%); mais calmo -> solta.
    p["pct_corte_no_beat"] = round(_clamp(p["pct_corte_no_beat"] + 0.20 * i, 0.30, 0.95), 3)
    # mais intenso -> fill dispara mais facil (limiar menor).
    p["limiar_fill"] = round(_clamp(p["limiar_fill"] * (1.0 - 0.25 * i), 1.0, 2.2), 3)
    # rajada de 0.5b comeca mais cedo quando intenso (op2 build-agressivo em i=+1).
    p["accel_05_bars"] = int(_clamp(round(p["accel_05_bars"] + i), 0, 3))
    # drop segura menos beats quando intenso (op3 drop-1b em i=+1) -> mais movimento.
    drop_base = p["cortes_beats"]["drop"]
    drop_i = int(_clamp(round(drop_base - i), 1, 4))
    # mais cortes por minuto quando intenso.
    p["cortes_por_min"] = int(_clamp(round(p["cortes_por_min"] * (1.0 + 0.35 * i)), 15, 150))
    # no modo pilula bem intenso, corta no PICO (jeito das festas) em vez do meio.
    if modo == "pilula" and i >= 0.66:
        p["posicao_corte"] = "pico"
        p["posicao_corte_frac"] = None

    # --- duracao = comprimento do plano ----------------------------------
    p["min_corte_s"] = round(_clamp(p["min_corte_s"] * (1.0 + 0.4 * d), 0.4, 3.0), 3)
    # plano mediano: cresce com duracao, encolhe um pouco com intensidade.
    p["plano_mediano_s"] = round(
        _clamp(p["plano_mediano_s"] * (1.0 + 0.5 * d) * (1.0 - 0.25 * i), 0.5, 5.0), 3)
    # cortes em beats por secao: duracao estica/encolhe o comprimento do corte.
    cb = p["cortes_beats"]
    cb["pre_drop"] = [_escala_beats(x, d) for x in cb["pre_drop"]]
    cb["drop"] = _escala_beats(drop_i, d)   # ja passou pelo ajuste de intensidade
    cb["fade"] = _escala_beats(cb["fade"], d)
    p["energia_beats"] = {k: _escala_beats(v, d) for k, v in p["energia_beats"].items()}
    # faixa de duracao de take preferida desloca com duracao.
    alvo = p["pref_dur_take_s"]["alvo"]
    fator = 1.0 + 0.3 * d
    p["pref_dur_take_s"]["alvo"] = [round(alvo[0] * fator, 2), round(alvo[1] * fator, 2)]
    p["pref_dur_take_s"]["penalizar_abaixo"] = round(
        p["pref_dur_take_s"]["penalizar_abaixo"] * fator, 2)

    p["ajustes_aplicados"] = {"intensidade": i, "duracao": d}
    return p


def perfil_completo(dna=None, ajustes=None):
    """Perfil efetivo dos DOIS modos + metadados. Bom pra --dump/UI."""
    dna = dna or carregar_default()
    ajustes = ajustes or {}
    return {
        "versao": dna.get("versao"),
        "ajustes": {"intensidade": _clamp_ajuste(ajustes.get("intensidade", 0)),
                    "duracao": _clamp_ajuste(ajustes.get("duracao", 0))},
        "pilula": perfil_efetivo(dna, "pilula", ajustes),
        "institucional": perfil_efetivo(dna, "institucional", ajustes),
        "ducking_ref": dna.get("ducking_ref"),
    }


def main():
    ap = argparse.ArgumentParser(description=u"styleDNA do editor — perfil efetivo")
    ap.add_argument("--dump", action="store_true",
                    help=u"imprime o perfil efetivo em JSON na ultima linha")
    ap.add_argument("--modo", choices=MODOS, default=None,
                    help=u"so um modo (padrao: os dois)")
    ap.add_argument("--intensidade", type=float, default=0.0)
    ap.add_argument("--duracao", type=float, default=0.0)
    ap.add_argument("--vibe", default=None,
                    help=u"le styleDNA.ajustes de um vibe_projeto.json (tem prioridade)")
    ap.add_argument("--default", default=None, help=u"caminho alternativo do styledna_default.json")
    args = ap.parse_args()

    dna = carregar_default(args.default)

    if args.vibe:
        ajustes = ajustes_da_memoria(args.vibe)
    else:
        ajustes = {"intensidade": args.intensidade, "duracao": args.duracao}

    if args.modo:
        saida = perfil_efetivo(dna, args.modo, ajustes)
    else:
        saida = perfil_completo(dna, ajustes)

    # contrato do painel: ultima linha e um JSON
    print(json.dumps(saida, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
