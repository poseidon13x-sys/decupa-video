"""Testes do backend de metadados por take (VIBE v4): bloco mov, rotulos mov_tags,
heranca de motion_type do coalescer e motivo de descarte pra lixo."""
from brain import take_meta
from brain.take_meta import (MOV_CAMPOS, mov_de_serie, derivar_mov_tags,
                             motion_do_coalescer, motivo_lixo)

FPS = 10.0


def _serie(n=100, mag=1.0, h=1.0, v=0.0, div=0.0, blur=100.0, regvar=0.1, fps=FPS):
    return {"t": [i / fps for i in range(n)], "mag": [mag] * n, "h": [h] * n, "v": [v] * n,
            "div": [div] * n, "blur": [blur] * n, "regvar": [regvar] * n, "fps_amostra": fps}


# ---------------- bloco mov ----------------
def test_mov_campos_incluem_features_novas():
    # Onda 1.1: blur_p10 (pior trecho), mov_camera (drift) e mov_assunto (residuo)
    for k in ("blur_p10", "mov_camera", "mov_assunto"):
        assert k in MOV_CAMPOS


def test_mov_de_serie_tem_todos_os_campos():
    mov, feats = mov_de_serie(_serie(mag=3.0), 0.0, 3.0, dur_fonte=10.0)
    assert mov is not None and feats is not None
    assert set(mov.keys()) == set(MOV_CAMPOS)
    # arredondado: nada com mais de 4 casas
    for v in mov.values():
        assert isinstance(v, float)
        assert round(v, 4) == v
    assert mov["dur"] == 3.0
    assert mov["mag_media"] == 3.0


def test_mov_de_serie_sem_amostras():
    mov, feats = mov_de_serie(_serie(), 50.0, 60.0, dur_fonte=5.0)  # fora do range de t
    assert mov is None and feats is None


# ---------------- mov_tags ----------------
def test_tag_estatico():
    _, feats = mov_de_serie(_serie(mag=0.1), 0.0, 5.0, 10.0)   # abaixo do piso 0.35
    tags = derivar_mov_tags(feats)
    assert "estatico" in tags
    assert "suave" not in tags and "intenso" not in tags


def test_tag_suave():
    _, feats = mov_de_serie(_serie(mag=3.0, h=1.0, v=0.0), 0.0, 5.0, 10.0)
    tags = derivar_mov_tags(feats)
    assert tags == ["suave"]


def test_tag_intenso():
    _, feats = mov_de_serie(_serie(mag=10.0), 0.0, 5.0, 10.0)
    tags = derivar_mov_tags(feats)
    assert "intenso" in tags


def test_tag_orbita_por_motion_type():
    _, feats = mov_de_serie(_serie(mag=3.0), 0.0, 5.0, 10.0)
    assert "orbita" in derivar_mov_tags(feats, motion_type="orbital")
    assert "orbita" not in derivar_mov_tags(feats, motion_type="pan_left")


def test_tag_orbita_por_regvar_alto():
    _, feats = mov_de_serie(_serie(mag=3.0, regvar=0.9), 0.0, 5.0, 10.0)
    assert "orbita" in derivar_mov_tags(feats)


def test_derivar_sem_feats():
    assert derivar_mov_tags(None) == []


# ---------------- motion_do_coalescer ----------------
def test_motion_maior_sobreposicao_vence():
    cm = [{"in": 0.0, "out": 5.0, "motion_type": "pan_left", "confidence": 0.9},
          {"in": 5.0, "out": 10.0, "motion_type": "orbital", "confidence": 0.8}]
    assert motion_do_coalescer(cm, 6.0, 9.0) == ("orbital", 0.8)
    assert motion_do_coalescer(cm, 1.0, 4.0) == ("pan_left", 0.9)


def test_motion_sem_dados():
    assert motion_do_coalescer([], 1.0, 2.0) == (None, None)
    assert motion_do_coalescer(None, 1.0, 2.0) == (None, None)


def test_motion_arredonda_confidence():
    cm = [{"in": 0.0, "out": 5.0, "motion_type": "dolly_in", "confidence": 0.833333}]
    assert motion_do_coalescer(cm, 1.0, 2.0) == ("dolly_in", 0.8333)


# ---------------- motivo_lixo ----------------
def test_motivo_static():
    assert motivo_lixo({"fracao_estatica": 0.6, "blur_medio": 500, "dur": 3.0}) == "static"


def test_motivo_blur():
    assert motivo_lixo({"fracao_estatica": 0.1, "blur_medio": 10.0, "dur": 3.0}) == "blur"


def test_motivo_curto():
    assert motivo_lixo({"fracao_estatica": 0.1, "blur_medio": 500, "dur": 1.0}) == "curto"


def test_motivo_orcamento():
    assert motivo_lixo({"fracao_estatica": 0.1, "blur_medio": 500, "dur": 3.0}) == "orcamento"


def test_motivo_sem_dados():
    assert motivo_lixo(None) == "sem-dados"


# ------- rótulo de foco na MESMA régua do veto (blur_p10 < 150) -------
# O veto de foco (`decupar_ouro._reprovado`) elimina por `blur_p10 < 150`; o
# rótulo explicava por `blur_medio < 50`. Como blur_p10 (percentil 10) é bem
# menor que blur_medio, um take vetado por foco quase nunca satisfazia
# `blur_medio < 50` e voltava rotulado "orcamento": o take sumia da entrega sem
# explicação coerente. Só o RÓTULO mudou — o veto está intocado, então QUAIS
# takes entram na decupagem continua idêntico.
def test_rotulo_de_foco_usa_a_regua_do_veto():
    """Vetado por foco (p10=100 < 150) mas blur_medio alto: hoje dizia
    'orcamento', agora diz 'blur'."""
    feats = {"fracao_estatica": 0.1, "blur_p10": 100.0, "blur_medio": 400.0, "dur": 3.0}
    assert motivo_lixo(feats) == "blur"


def test_take_nitido_nao_vira_blur_por_causa_da_regua_nova():
    """A régua nova não pode rotular de desfocado quem passa no veto."""
    feats = {"fracao_estatica": 0.1, "blur_p10": 300.0, "blur_medio": 400.0, "dur": 3.0}
    assert motivo_lixo(feats) == "orcamento"


def test_cache_antigo_sem_blur_p10_mantem_o_comportamento_de_hoje():
    """Permissivo como o veto é: sem o campo, cai na régua antiga (blur_medio)."""
    assert motivo_lixo({"fracao_estatica": 0.1, "blur_medio": 10.0, "dur": 3.0}) == "blur"
    assert motivo_lixo({"fracao_estatica": 0.1, "blur_medio": 500, "dur": 3.0}) == "orcamento"


def test_ordem_de_prioridade_dos_motivos_nao_mudou():
    """static ganha de blur mesmo com o p10 no chão; blur ganha de curto."""
    assert motivo_lixo({"fracao_estatica": 0.6, "blur_p10": 10.0, "dur": 0.5}) == "static"
    assert motivo_lixo({"fracao_estatica": 0.1, "blur_p10": 10.0, "dur": 0.5}) == "blur"


def test_a_regua_do_rotulo_e_literalmente_a_do_veto():
    """Guarda contra deriva: se alguém mexer no veto, este teste denuncia que o
    rótulo ficou para trás (é o bug que este fix consertou)."""
    from brain.decupar_ouro import BLUR_MIN_PADRAO
    import brain.take_meta as tm
    assert tm.LIM_FOCO_P10 == BLUR_MIN_PADRAO, (
        "o rótulo (%r) e o veto (%r) voltaram a divergir"
        % (tm.LIM_FOCO_P10, BLUR_MIN_PADRAO)
    )


def test_assinatura_publica_preservada():
    """Chamadores existentes passam (feats, blur_thr, min_take) posicional."""
    import inspect
    p = list(inspect.signature(motivo_lixo).parameters)
    assert p == ["feats", "blur_threshold", "min_take"], p
