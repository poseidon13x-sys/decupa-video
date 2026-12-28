"""Metadados por take pro navegador de takes (UI DECUPA.VIDEO, aba TAKES).

ADITIVO: gera o bloco `mov` (features de `of/metricas_take.caracterizar_take`),
os rotulos `mov_tags`, o `motion_type`/`motion_conf` (herdado do coalescer por
sobreposicao) e o `motivo` de descarte pra lixo. Nenhum campo existente muda.

Compartilhado entre `decupar_pipeline.py` (producao) e `decupar_ouro.py` (CLI)
pra manter os DOIS manifests em sincronia (mesmo schema de saida).

Limiares dos rotulos `mov_tags` (ancorados na estatistica do gabarito
`calibra/e8_modelo.json` e no piso de movimento de `metricas_take`):
  estatico : fracao_estatica >= 0.50   -> metade+ das amostras abaixo do piso de
             movimento PISO_MAG (0.35 px/frame @480w). No gabarito de OURO a
             media de fracao_estatica e' ~0.01 (take bom quase nunca para) — logo
             o rotulo marca sobretudo lixo/vaos parados.
  suave    : suavidade_acel >= 0.30 (mu 0.157 + ~1.4 sd 0.105) E tremor_residual
             <= 0.35 (< mu 0.434) E nao-estatico -> curva de aceleracao macia e
             mao firme (gimbal/travelling controlado).
  intenso  : mag_media >= 8.0 (~mu 5.69 + 0.7 sd 3.36) -> energia de movimento
             bem acima da media do gabarito.
  orbita   : motion_type == "orbital" (rotulo do coalescer, parallax_lock 0.30)
             OU regvar_media >= 0.85 (~mu 0.528 + 1.6 sd 0.198) -> coeficiente de
             variacao alto das magnitudes regionais = parallax de profundidade.
"""
from brain.of.metricas_take import caracterizar_take, PISO_MAG  # noqa: F401 (PISO_MAG documentado)

# subconjunto persistido em `mov` = TODAS as features de caracterizar_take.
# Onda 1.1 (aditivo): blur_p10 (pior trecho de nitidez), mov_camera (drift =
# movimento da camera) e mov_assunto (residuo = coisas se mexendo em quadro).
MOV_CAMPOS = (
    "dur", "direcionalidade", "reversoes_ps", "tremor_residual", "suavidade_acel",
    "mag_media", "fracao_estatica", "div_media", "regvar_media", "blur_medio",
    "blur_p10", "mov_camera", "mov_assunto",
    "borda_ini", "borda_fim", "pos_centro",
)

# limiares dos rotulos (ver docstring pra a ancoragem)
LIM_ESTATICO_FRAC = 0.50
LIM_SUAVE_ACEL = 0.30
LIM_SUAVE_TREMOR = 0.35
LIM_INTENSO_MAG = 8.0
LIM_ORBITA_REGVAR = 0.85

# Regua de FOCO do rotulo — tem que ser a MESMA do veto eliminatorio
# (`decupar_ouro.BLUR_MIN_PADRAO`, usado por `_reprovado`). Nao da pra importar
# de la: `decupar_ouro` ja importa este modulo (ciclo). O casamento dos dois
# numeros e' guardado por `test_a_regua_do_rotulo_e_literalmente_a_do_veto`.
LIM_FOCO_P10 = 150.0


def _arredondar(feats):
    return {k: (round(v, 4) if isinstance(v, float) else v) for k, v in feats.items()}


def mov_de_serie(serie, t_in, t_out, dur_fonte):
    """serie = registro do cache flow_series. -> (mov: dict arredondado, feats: dict
    cru) ou (None, None) se o trecho nao tiver amostras."""
    feats = caracterizar_take(serie, t_in, t_out, dur_fonte)
    if feats is None:
        return None, None
    mov = _arredondar({k: feats[k] for k in MOV_CAMPOS})
    return mov, feats


def derivar_mov_tags(feats, motion_type=None):
    """Subconjunto de {estatico, suave, intenso, orbita} a partir das features do
    take (dict de caracterizar_take) + o motion_type do coalescer (opcional)."""
    if not feats:
        return []
    tags = []
    estatico = feats.get("fracao_estatica", 0.0) >= LIM_ESTATICO_FRAC
    if estatico:
        tags.append("estatico")
    if (not estatico and feats.get("suavidade_acel", 0.0) >= LIM_SUAVE_ACEL
            and feats.get("tremor_residual", 1e9) <= LIM_SUAVE_TREMOR):
        tags.append("suave")
    if feats.get("mag_media", 0.0) >= LIM_INTENSO_MAG:
        tags.append("intenso")
    if motion_type == "orbital" or feats.get("regvar_media", 0.0) >= LIM_ORBITA_REGVAR:
        tags.append("orbita")
    return tags


def motion_do_coalescer(coalescer_mov, t_in, t_out):
    """Herda motion_type/confidence do take do coalescer com MAIOR sobreposicao
    temporal a [t_in, t_out). -> (motion_type, motion_conf) ou (None, None).

    coalescer_mov = lista [{"in","out","motion_type","confidence"}] (novo campo
    aditivo do fronteiras.json; ausente em caches antigos -> (None, None))."""
    melhor, best_ov = None, 0.0
    for t in coalescer_mov or []:
        a, b = t.get("in"), t.get("out")
        if a is None or b is None:
            continue
        ov = max(0.0, min(t_out, b) - max(t_in, a))
        if ov > best_ov:
            best_ov, melhor = ov, t
    if melhor is not None and best_ov > 0:
        conf = melhor.get("confidence")
        return melhor.get("motion_type"), (round(conf, 4) if isinstance(conf, float) else conf)
    return None, None


def _fora_de_foco(feats, blur_threshold):
    """MESMA regua do veto eliminatorio de foco (`decupar_ouro._reprovado`):
    `blur_p10 < LIM_FOCO_P10`. Fallback pro criterio antigo (`blur_medio`) so
    quando o cache e' velho e nao tem `blur_p10` — permissivo igual ao veto, que
    tambem so veta quando o campo existe."""
    p10 = feats.get("blur_p10")
    if p10 is not None:
        return p10 < LIM_FOCO_P10
    return feats.get("blur_medio", 1e9) < blur_threshold


def motivo_lixo(feats, blur_threshold=50.0, min_take=1.5):
    """Motivo textual do descarte no contexto SELECAO-FIRST (lixo = trecho que
    sobrou fora da selecao). Reusa a logica/limiares de `of/verdict.py` adaptados:
      static     -> parado (fracao_estatica alta)
      blur       -> fora de foco (blur_p10 < 150, a regua do veto; sem esse campo
                    cai no criterio antigo blur_medio < blur_threshold)
      curto      -> mais curto que min_take
      orcamento  -> tecnicamente ok, mas nao coube no orcamento de ouro
    Ordem = prioridade do motivo reportado.

    Este rotulo so EXPLICA um take que ja foi classificado como lixo — os dois
    chamadores (`decupar_ouro`, `decupar_pipeline`) o aplicam iterando a lista
    `lixo` ja fechada. Mudar a regua daqui NAO muda quais takes entram na
    decupagem; antes ela divergia do veto e o take vetado por foco voltava
    rotulado "orcamento", sumindo sem explicacao coerente."""
    if not feats:
        return "sem-dados"
    if feats.get("fracao_estatica", 0.0) >= LIM_ESTATICO_FRAC:
        return "static"
    if _fora_de_foco(feats, blur_threshold):
        return "blur"
    if feats.get("dur", 0.0) < min_take:
        return "curto"
    return "orcamento"
