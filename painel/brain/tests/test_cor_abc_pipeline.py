import numpy as np
import cv2
import json
import subprocess
import sys
from pathlib import Path

from brain.cor_abc.pipeline import (
    medir_frames, gerar_variantes, gerar_variantes_v2, gerar_resultado_livre,
    classificar_contexto_cor,
    pontos_do_corte, precisa_ampliar, chave_cache, amostrar_sprite,
)


def _pngs_em_memoria(*frames):
    partes = []
    for frame in frames:
        ok, png = cv2.imencode(".png", frame)
        assert ok
        partes.append(png.tobytes())
    return b"".join(partes)


def test_ffmpeg_reduz_original_para_960_em_memoria_sem_criar_proxy(monkeypatch):
    from brain.cor_abc import pipeline

    vistos = []
    monkeypatch.setattr(pipeline, "resolver_ffmpeg", lambda: "C:/DECUPA/ffmpeg.exe", raising=False)
    esperado = [np.full((36, 64, 3), i * 40, np.uint8) for i in (1, 2, 3)]

    def executar(cmd, **kwargs):
        vistos.append((cmd, kwargs))
        return subprocess.CompletedProcess(cmd, 0, stdout=_pngs_em_memoria(*esperado), stderr=b"")

    monkeypatch.setattr(pipeline.subprocess, "run", executar)
    frames = pipeline.amostrar_ffmpeg({
        "media": "original-4k.mp4", "inSeconds": 10, "outSeconds": 11,
    }, quantidade=3)

    assert len(frames) == 3
    assert all(f.shape == (36, 64, 3) for f in frames)
    cmd, kwargs = vistos[0]
    assert cmd[0] == "C:/DECUPA/ffmpeg.exe"
    assert "-hwaccel" in cmd and "auto" in cmd
    assert "scale=960:-2" in cmd[cmd.index("-vf") + 1]
    assert cmd[-2:] == ["pipe:1"] or cmd[-1] == "pipe:1"
    assert kwargs["capture_output"] is True


def test_ffmpeg_preserva_resolucao_nativa_quando_entrada_ja_e_proxy(monkeypatch):
    from brain.cor_abc import pipeline

    vistos = []
    frames_proxy = [np.full((540, 960, 3), 80, np.uint8) for _ in range(3)]

    def executar(cmd, **kwargs):
        vistos.append(cmd)
        return subprocess.CompletedProcess(cmd, 0,
            stdout=_pngs_em_memoria(*frames_proxy), stderr=b"")

    monkeypatch.setattr(pipeline.subprocess, "run", executar)
    frames = pipeline.amostrar_ffmpeg({
        "media": "original-4k.mp4", "analiseMedia": "proxy-960.mov",
        "inSeconds": 10, "outSeconds": 11,
    }, quantidade=3)

    assert frames[0].shape == (540, 960, 3)
    filtro = vistos[0][vistos[0].index("-vf") + 1]
    assert "scale=" not in filtro


def test_analise_cai_para_opencv_se_ffmpeg_nao_ler_o_trecho(monkeypatch):
    from brain.cor_abc import livre_cli

    frame = np.full((8, 8, 3), 100, np.uint8)
    monkeypatch.setattr(livre_cli, "amostrar_ffmpeg", lambda *a, **k: [])
    monkeypatch.setattr(livre_cli, "amostrar", lambda *a, **k: [frame] * 3)

    _, fonte = livre_cli._analisar_clip({"media": "A.MP4", "inSeconds": 1, "outSeconds": 2})

    assert "OpenCV" in fonte


def test_analise_cai_do_proxy_ilegivel_para_o_original(monkeypatch):
    from brain.cor_abc import livre_cli

    frame = np.full((8, 8, 3), 100, np.uint8)
    entradas = []

    def ffmpeg(clip, quantidade):
        entradas.append(clip.get("analiseMedia") or clip["media"])
        return [] if clip.get("analiseMedia") else [frame] * quantidade

    monkeypatch.setattr(livre_cli, "amostrar_ffmpeg", ffmpeg)
    _, fonte = livre_cli._analisar_clip({
        "media": "original.mov", "analiseMedia": "proxy.mov",
        "inSeconds": 1, "outSeconds": 2,
    })

    assert entradas == ["proxy.mov", "original.mov"]
    assert fonte.startswith("original")


def test_medir_frames_resume_luma_croma_e_variacao():
    escuro = np.full((8, 8, 3), 32, dtype=np.uint8)
    claro = np.full((8, 8, 3), 160, dtype=np.uint8)
    m = medir_frames([escuro, claro])
    assert 0.2 < m["luma"] < 0.5
    assert m["croma"] == 0
    assert m["variacao"] > 0.2


def test_medir_frames_detecta_altas_luzes_em_regiao_de_pele():
    frame = np.full((80, 120, 3), (35, 35, 35), dtype=np.uint8)
    # BGR: pele quente preservada ao redor de uma area quase clipada.
    frame[20:65, 30:90] = (125, 175, 225)
    frame[30:55, 45:75] = (242, 248, 255)

    m = medir_frames([frame])

    assert m["p99"] > .95
    assert m["skin_p95"] > .9
    assert m["skin_clip_ratio"] > .01


def test_amostragem_fica_estritamente_dentro_do_in_out_do_corte():
    assert pontos_do_corte({"inSeconds": 10, "outSeconds": 20}, 3) == [11.2, 15.0, 18.8]
    assert all(10 < p < 20 for p in pontos_do_corte(
        {"inSeconds": 10, "outSeconds": 20}, 5))


def test_amostragem_adaptativa_so_amplia_cenas_instaveis_ou_no_limite():
    base = {"variacao": .02, "p05": .08, "p95": .82}
    assert precisa_ampliar(base) is False
    assert precisa_ampliar({**base, "variacao": .12}) is True
    assert precisa_ampliar({**base, "p95": .96}) is True
    assert precisa_ampliar({**base, "p05": .01}) is True
    assert precisa_ampliar({**base, "skin_p95": .95,
                            "skin_clip_ratio": .08}) is True


def test_cache_e_isolado_por_arquivo_e_pelo_in_out_do_corte(tmp_path):
    media = tmp_path / "A.mov"
    media.write_bytes(b"video")
    a = chave_cache({"media": str(media), "inSeconds": 1, "outSeconds": 2})
    b = chave_cache({"media": str(media), "inSeconds": 1, "outSeconds": 3})
    assert a != b
    assert a == chave_cache({"media": str(media), "inSeconds": 1, "outSeconds": 2})


def test_sprite_4x3_reaproveita_apenas_celulas_do_take(tmp_path):
    import cv2
    sprite = np.zeros((30, 40, 3), dtype=np.uint8)
    for i in range(12):
        row, col = divmod(i, 4)
        sprite[row*10:(row+1)*10, col*10:(col+1)*10] = i * 10
    caminho = tmp_path / "sprite.jpg"
    cv2.imwrite(str(caminho), sprite)
    frames = amostrar_sprite(str(caminho), 3)
    assert len(frames) == 3
    assert [round(float(f.mean()) / 10) for f in frames] == [1, 6, 10]


def test_gerar_variantes_limita_exposicao_e_diferencia_abc():
    manifest = {"clips": [{"id": "v0c0", "media": "x", "inSeconds": 0, "outSeconds": 1}]}
    medidas = {"v0c0": {"luma": 0.08, "p05": 0.01, "p95": 0.3, "croma": 0.05,
                         "rgb": [0.08, 0.07, 0.06], "variacao": 0.1}}
    prior = {"exposicao": 0.5, "contraste": 12, "saturacao": 108}
    out = gerar_variantes(manifest, medidas, prior)
    assert set(out) == {"A", "B", "C"}
    assert all(0 <= out[k]["clips"][0]["valores"]["exposicao"] <= 3 for k in out)
    assert len({out[k]["clips"][0]["valores"]["exposicao"] for k in out}) == 3


def test_baixa_confianca_reduz_forca_e_sinaliza():
    manifest = {"clips": [{"id": "v0c0", "media": "x", "inSeconds": 0, "outSeconds": 1}]}
    medidas = {"v0c0": {"luma": 0.4, "p05": 0.38, "p95": 0.42, "croma": 0.01,
                         "rgb": [0.4, 0.4, 0.4], "variacao": 0.5}}
    out = gerar_variantes(manifest, medidas, {})
    assert all(out[k]["clips"][0]["confianca"] < 0.6 for k in out)
    assert all(out[k]["clips"][0]["avisos"] for k in out)


EXEMPLOS_EDITOR = {
    "pele_quente_ja_exposta": {
        "m": {"luma": .13918, "p05": .023545, "p95": .862201, "croma": .152513,
              "rgb": [.32664, .27539, .25984], "variacao": .01099},
        "esperado": {"exposicao": 0, "contraste": 4.4, "realces": -8.5,
                     "sombras": 20, "brancos": -28.9},
    },
    "sala_muito_escura": {
        "m": {"luma": .01822, "p05": .001117, "p95": .24414, "croma": .03875,
              "rgb": [.04267, .05406, .07175], "variacao": .00334},
        "esperado": {"exposicao": 3, "contraste": -44.4, "realces": 0,
                     "sombras": 0, "brancos": -55.6},
    },
    "palco_escuro_com_pele": {
        "m": {"luma": .03810, "p05": .003922, "p95": .56266, "croma": .03817,
              "rgb": [.17060, .16615, .14612], "variacao": .02521},
        "esperado": {"exposicao": 1.6, "contraste": -24.4, "realces": 0,
                     "sombras": 8.9, "brancos": -40},
    },
    "cozinha_clara": {
        "m": {"luma": .47534, "p05": .07256, "p95": .69634, "croma": .04172,
              "rgb": [.44634, .43043, .40998], "variacao": .05265},
        "esperado": {"exposicao": 1.6, "contraste": -33.3, "realces": 0,
                     "sombras": -13.3, "brancos": -20},
    },
}


def _v2(m, camera="panasonic"):
    manifest = {"clips": [{"id": "v0c0", "media": "P1050000.MOV", "camera": camera}]}
    return gerar_variantes_v2(manifest, {"v0c0": m})


def test_contexto_semantico_classifica_os_cenarios_sem_inventar_evidencia():
    casos = [
        ({"tema": "pessoas", "sujeito": "mulher sorrindo", "framing": "medio"}, "retrato"),
        ({"local": "palco", "sujeito": "cantora com microfone"}, "palco"),
        ({"tema": "gastronomia", "cena": "buffet e pratos"}, "gastronomia"),
        ({"local": "jardim externo", "framing": "aberto"}, "exterior"),
        ({"framing": "detalhe", "sujeito": "produto"}, "produto_detalhe"),
        ({"local": "salao", "cena": "ambiente vazio"}, "interior"),
        ({}, "generico"),
    ]
    for contexto, esperado in casos:
        perfil = classificar_contexto_cor(contexto)
        assert perfil["perfil"] == esperado
        assert 0 <= perfil["confianca"] <= 1
        assert isinstance(perfil["evidencias"], list)


def test_tags_sao_auditaveis_mas_pixels_continuam_protegendo_pele_estourada():
    m = {"luma": .31, "p05": .025, "p95": .72, "p99": .99,
         "clip_ratio": .018, "skin_p95": .985, "skin_clip_ratio": .11,
         "croma": .09, "rgb": [.40, .34, .30], "variacao": .02}
    manifest = {"clips": [{"id": "x", "media": "P1054799.MOV",
                            "contextoCor": {"tema": "pessoas", "sujeito": "cantora",
                                             "local": "palco", "fonte": "takes"}}]}
    out = gerar_variantes_v2(manifest, {"x": m})
    for variante in out.values():
        clip = variante["clips"][0]
        assert clip["perfilSemantico"] == "palco"
        assert clip["contextoCorUsado"]["fonte"] == "takes"
        assert clip["valores"]["exposicao"] == 0
        assert clip["valores"]["sombras"] <= 0
        assert clip["valores"]["realces"] <= -15
        assert clip["valores"]["brancos"] <= -35


def test_contexto_ausente_preserva_exatamente_o_resultado_visual():
    m = EXEMPLOS_EDITOR["cozinha_clara"]["m"]
    sem_contexto = _v2(m)["C"]["clips"][0]
    manifest = {"clips": [{"id": "x", "media": "P105.MOV", "contextoCor": {}}]}
    com_contexto_vazio = gerar_variantes_v2(manifest, {"x": m})["C"]["clips"][0]
    assert sem_contexto["valores"] == com_contexto_vazio["valores"]
    assert com_contexto_vazio["perfilSemantico"] == "generico"


def test_prior_de_palco_preserva_low_key_quando_pixels_confirmam_cena_escura():
    m = EXEMPLOS_EDITOR["palco_escuro_com_pele"]["m"]
    manifest = {"clips": [{"id": "x", "media": "SONY.MP4",
                            "contextoCor": {"local": "palco", "tema": "show"}}]}
    valores = gerar_variantes_v2(manifest, {"x": m})["B"]["clips"][0]["valores"]
    assert valores["exposicao"] <= 1.6
    assert valores["sombras"] <= 9


def test_prior_exterior_so_protege_luzes_quando_pixels_sao_realmente_altos():
    base = {"luma": .42, "p05": .08, "p95": .94, "p99": .98,
            "clip_ratio": .01, "skin_p95": 0, "skin_clip_ratio": 0,
            "croma": .06, "rgb": [.43, .44, .45], "variacao": .02}
    manifest = {"clips": [{"id": "x", "media": "GOPRO.MP4",
                            "contextoCor": {"local": "jardim externo"}}]}
    valores = gerar_variantes_v2(manifest, {"x": base})["C"]["clips"][0]["valores"]
    assert valores["exposicao"] <= .5
    assert valores["realces"] <= -8
    assert valores["brancos"] <= -12

    escuro = dict(base, p95=.7)
    visual = _v2(escuro)["C"]["clips"][0]["valores"]
    semantico = gerar_variantes_v2(manifest, {"x": escuro})["C"]["clips"][0]["valores"]
    assert semantico == visual


def test_retrato_de_grupo_em_contraluz_abre_pessoas_sem_confundir_com_pele_estourada():
    # P1054788_grupo-de-mulheres-posa: telão clipado atrás de pessoas escuras.
    m = {"luma": .186434, "p05": .024914, "p95": 1.0, "p99": 1.0,
         "clip_ratio": .131701, "skin_p95": 1.0, "skin_clip_ratio": .066975,
         "croma": .15294, "rgb": [.40255, .26663, .25907], "variacao": .01885}
    contexto = {"local": "palco", "sujeito": "grupo de mulheres posando",
                "cena": "palco-foto-oficial", "tema": "pessoas", "gente": "grupo"}
    manifest = {"clips": [{"id": "x", "media": "P1054788.MOV",
                            "contextoCor": contexto}]}
    out = gerar_variantes_v2(manifest, {"x": m})
    adaptativo = out["C"]["clips"][0]

    assert adaptativo["perfilSemantico"] == "palco"
    assert adaptativo["perfilCor"] == "retrato_contraluz"
    assert 1.3 <= adaptativo["valores"]["exposicao"] <= 1.8
    assert -35 <= adaptativo["valores"]["contraste"] <= -25
    assert adaptativo["valores"]["realces"] <= -40
    assert 60 <= adaptativo["valores"]["sombras"] <= 80
    assert 5 <= adaptativo["valores"]["brancos"] <= 20
    assert adaptativo["valores"]["pretos"] == 0


def test_retrato_contraluz_nao_relaxa_protecao_de_pele_realmente_estourada():
    m = {"luma": .1806, "p05": .0777, "p95": .9767, "p99": 1.0,
         "clip_ratio": .06, "skin_p95": 1.0, "skin_clip_ratio": .2523,
         "croma": .1905, "rgb": [.30, .24, .22], "variacao": .02}
    manifest = {"clips": [{"id": "x", "media": "P1054801.MOV",
                            "contextoCor": {"local": "palco", "tema": "pessoas",
                                             "sujeito": "cantora com microfone"}}]}
    clip = gerar_variantes_v2(manifest, {"x": m})["C"]["clips"][0]
    assert clip["perfilCor"] != "retrato_contraluz"
    assert clip["valores"]["exposicao"] == 0
    assert clip["valores"]["sombras"] <= 0
    assert clip["valores"]["brancos"] <= -50


def test_v2_reproduz_a_logica_tonal_dos_quatro_ajustes_do_editor():
    tolerancias = {"exposicao": .35, "contraste": 9, "realces": 8.5,
                   "sombras": 9, "brancos": 10}
    for caso in EXEMPLOS_EDITOR.values():
        valores = _v2(caso["m"])["C"]["clips"][0]["valores"]
        for controle, esperado in caso["esperado"].items():
            assert abs(valores[controle] - esperado) <= tolerancias[controle], (
                controle, valores[controle], esperado)


def test_v2_limita_saturacao_por_camera_e_pretos_ao_estilo_do_editor():
    m = EXEMPLOS_EDITOR["sala_muito_escura"]["m"]
    limites = {"panasonic": 108, "gopro": 108, "sony": 125}
    for camera, limite in limites.items():
        out = _v2(m, camera)
        for variante in out.values():
            valores = variante["clips"][0]["valores"]
            assert 95 <= valores["saturacao"] <= limite
            assert -9 <= valores["pretos"] <= 0


def test_v2_nunca_estoura_realces_ou_brancos_e_mantem_tres_opcoes_distintas():
    m = EXEMPLOS_EDITOR["pele_quente_ja_exposta"]["m"]
    out = _v2(m)
    tons = []
    for variante in out.values():
        valores = variante["clips"][0]["valores"]
        assert valores["realces"] <= 0
        assert valores["brancos"] <= 0
        tons.append((valores["exposicao"], valores["contraste"], valores["brancos"]))
    assert len(set(tons)) == 3


def test_v2_pele_estourada_veta_aumento_de_exposicao_e_recupera_brancos():
    # Regressao visual: P1054799_cantora-performando e
    # P1054801_cantora-com-microfone.
    m = {"luma": .31, "p05": .025, "p95": .72, "p99": .99,
         "clip_ratio": .018, "skin_p95": .985, "skin_clip_ratio": .11,
         "croma": .09, "rgb": [.40, .34, .30], "variacao": .02}

    out = _v2(m)

    for variante in out.values():
        valores = variante["clips"][0]["valores"]
        assert valores["exposicao"] == 0
        assert valores["realces"] <= -15
        assert valores["brancos"] <= -35


def test_v2_sombras_de_pele_estourada_descem_conforme_a_gravidade():
    casos = [
        # P1054799_cantora-performando: estouro localizado, sombra levemente abaixo.
        ({"luma": .0972, "p05": .045, "p95": .8552, "p99": .9876,
          "clip_ratio": .02, "skin_p95": .9545, "skin_clip_ratio": .078,
          "croma": .0962, "rgb": [.21, .17, .15], "variacao": .02}, -4.5),
        # P1054801_cantora-com-microfone: grande area de pele clipada.
        ({"luma": .1806, "p05": .0777, "p95": .9767, "p99": 1.0,
          "clip_ratio": .06, "skin_p95": 1.0, "skin_clip_ratio": .2523,
          "croma": .1905, "rgb": [.30, .24, .22], "variacao": .02}, -61.7),
    ]

    for medidas, esperado in casos:
        out = _v2(medidas)
        assert all(v["clips"][0]["valores"]["sombras"] <= 0 for v in out.values())
        adaptativo = out["C"]["clips"][0]["valores"]
        assert abs(adaptativo["sombras"] - esperado) <= 3
        assert adaptativo["exposicao"] == 0
        assert adaptativo["realces"] <= -40
        assert adaptativo["brancos"] <= -50


def test_v2_preserva_retrato_high_key_quando_a_pele_nao_esta_estourada():
    # P1054806_mulher-sorrindo: o clipping pertence ao fundo/letreiro branco;
    # a pele em p95=.88 ainda esta preservada e nao deve ser escurecida.
    m = {"luma": .66718, "p05": .10445, "p95": .85515, "p99": 1.0,
         "clip_ratio": .02542, "skin_p95": .87975, "skin_clip_ratio": .03778,
         "croma": .11955, "rgb": [.63208, .54929, .51952], "variacao": .02271}

    out = _v2(m)
    adaptativo = out["C"]["clips"][0]["valores"]

    assert adaptativo["exposicao"] == 0
    assert adaptativo["contraste"] == 0
    assert adaptativo["sombras"] == 0
    assert adaptativo["pretos"] == 0
    assert 10 <= adaptativo["realces"] <= 16
    assert 15 <= adaptativo["brancos"] <= 22
    assert len({(v["clips"][0]["valores"]["realces"],
                v["clips"][0]["valores"]["brancos"]) for v in out.values()}) == 3


def test_livre_escolhe_uma_das_tres_calibragens_e_aplica_intensidade():
    manifest = {"clips": [{"id": "v2c22", "media": "P1053855.MOV", "camera": "panasonic"}]}
    medidas = {"v2c22": EXEMPLOS_EDITOR["pele_quente_ja_exposta"]["m"]}
    resultados = []
    for calibragem in ("conservador", "tonal", "adaptativo"):
        r = gerar_resultado_livre(manifest, medidas, {
            "calibragem": calibragem, "intensidade": 100,
            "saturacao_pan_gopro": 108, "saturacao_sony": 125,
        })
        resultados.append(r["clips"][0]["valores"])
    assert len({(r["exposicao"], r["contraste"], r["brancos"]) for r in resultados}) == 3

    meio = gerar_resultado_livre(manifest, medidas, {
        "calibragem": "adaptativo", "intensidade": 50,
        "saturacao_pan_gopro": 108, "saturacao_sony": 125,
    })["clips"][0]["valores"]
    cheio = resultados[2]
    assert meio["exposicao"] == round(cheio["exposicao"] * .5, 3)
    assert meio["contraste"] == round(cheio["contraste"] * .5, 3)
    assert meio["saturacao"] == round(100 + (cheio["saturacao"] - 100) * .5, 3)


def test_resultado_livre_preserva_identidade_exata_do_corte_analisado():
    identidade = {
        "id": "v2c22", "media": "P1053855.MOV", "camera": "panasonic",
        "track": 2, "clipIndex": 22, "startTicks": "254016000000",
        "inTicks": "508032000000", "outTicks": "762048000000",
        "inSeconds": 2.0, "outSeconds": 3.0,
    }
    medidas = {"v2c22": EXEMPLOS_EDITOR["pele_quente_ja_exposta"]["m"]}
    item = gerar_resultado_livre({"clips": [identidade]}, medidas)["clips"][0]
    for campo in ("track", "clipIndex", "startTicks", "inTicks", "outTicks",
                  "inSeconds", "outSeconds"):
        assert item[campo] == identidade[campo]


def test_livre_respeita_tetos_editaveis_sem_romper_limites_seguros():
    manifest = {"clips": [
        {"id": "p", "media": "P105.MOV", "camera": "panasonic"},
        {"id": "s", "media": "C0056.MP4", "camera": "sony"},
    ]}
    m = EXEMPLOS_EDITOR["sala_muito_escura"]["m"]
    out = gerar_resultado_livre(manifest, {"p": m, "s": m}, {
        "calibragem": "adaptativo", "intensidade": 100,
        "saturacao_pan_gopro": 103, "saturacao_sony": 112,
    })
    vals = {c["id"]: c["valores"] for c in out["clips"]}
    assert vals["p"]["saturacao"] <= 103
    assert vals["s"]["saturacao"] <= 112
    assert all(-9 <= v["pretos"] <= 0 for v in vals.values())
    assert all(v["brancos"] <= 0 and v["realces"] <= 0 for v in vals.values())


CALIBRACAO_SONY_ESPERADA = {"contraste": 30.0, "pretos": -3.0,
                            "realces": -10.0, "saturacao": 15.0}

# Cena comum, longe de todos os limites: só a câmera muda entre os dois takes.
MEDIDAS_CENA_COMUM = {"luma": .30, "p05": .05, "p95": .60, "p99": .80,
                      "clip_ratio": 0.0, "skin_p95": .50, "skin_clip_ratio": 0.0,
                      "croma": .09, "rgb": [.35, .34, .33], "variacao": .01}


def test_livre_aplica_calibracao_sony_do_dono_apenas_nos_takes_sony():
    manifest = {"clips": [
        {"id": "p", "media": "P105.MOV", "camera": "panasonic"},
        {"id": "s", "media": "C0056.MP4", "camera": "sony"},
    ]}
    out = gerar_resultado_livre(manifest,
                                {"p": MEDIDAS_CENA_COMUM, "s": MEDIDAS_CENA_COMUM},
                                {"calibragem": "adaptativo", "intensidade": 100})
    vals = {c["id"]: c["valores"] for c in out["clips"]}

    for controle, delta in CALIBRACAO_SONY_ESPERADA.items():
        assert abs(vals["s"][controle] - (vals["p"][controle] + delta)) <= 1e-6, (
            controle, vals["s"][controle], vals["p"][controle])
    for controle in ("temperatura", "tonalidade", "exposicao", "sombras", "brancos"):
        assert vals["s"][controle] == vals["p"][controle], controle


def test_calibracao_sony_nao_rompe_teto_de_saturacao_nem_piso_dos_pretos():
    # Cena lavada e com sombras no chão: já pede saturação alta e pretos negativos.
    m = dict(MEDIDAS_CENA_COMUM, croma=.01, p05=0.0)
    manifest = {"clips": [{"id": "s", "media": "C0056.MP4", "camera": "sony"}]}

    apertado = gerar_resultado_livre(manifest, {"s": m}, {
        "calibragem": "adaptativo", "intensidade": 100,
        "saturacao_pan_gopro": 108, "saturacao_sony": 112})["clips"][0]["valores"]
    padrao = gerar_resultado_livre(manifest, {"s": m}, {
        "calibragem": "adaptativo", "intensidade": 100,
        "saturacao_pan_gopro": 108, "saturacao_sony": 125})["clips"][0]["valores"]

    assert apertado["saturacao"] == 112
    assert padrao["saturacao"] <= 125
    for valores in (apertado, padrao):
        assert -9 <= valores["pretos"] <= 0
        assert valores["exposicao"] <= 3
        assert all(-100 <= v <= 100 for k, v in valores.items() if k != "saturacao")


def test_intensidade_zero_apaga_tambem_a_calibracao_sony():
    manifest = {"clips": [{"id": "s", "media": "C0056.MP4", "camera": "sony"}]}
    valores = gerar_resultado_livre(manifest, {"s": MEDIDAS_CENA_COMUM}, {
        "calibragem": "adaptativo", "intensidade": 0})["clips"][0]["valores"]

    assert valores["saturacao"] == 100
    assert all(v == 0 for k, v in valores.items() if k != "saturacao")


def test_cli_da_livre_funciona_por_caminho_absoluto_fora_do_repositorio(tmp_path):
    cli = Path(__file__).resolve().parents[1] / "cor_abc" / "livre_cli.py"
    proc = subprocess.run([sys.executable, str(cli), "--help"], cwd=tmp_path,
                          capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    assert "manifest" in proc.stdout and "resultado" in proc.stdout


def test_cli_emite_progresso_inicial_e_final_em_todos_os_takes(tmp_path, monkeypatch, capsys):
    from brain.cor_abc import livre_cli

    manifest = {"sequenciaID": "seq", "clips": [
        {"id": "a", "media": "A.MP4"}, {"id": "b", "media": "B.MP4"}
    ]}
    mf, cfg, out = tmp_path / "m.json", tmp_path / "c.json", tmp_path / "r.json"
    mf.write_text(json.dumps(manifest), encoding="utf-8")
    cfg.write_text(json.dumps({"calibragem": "adaptativo"}), encoding="utf-8")
    monkeypatch.setattr(livre_cli, "amostrar", lambda clip, *args, **kwargs: [clip["id"]])
    monkeypatch.setattr(livre_cli, "medir_frames", lambda frames: {"luma": 1})
    monkeypatch.setattr(livre_cli, "gerar_resultado_livre", lambda *args: {
        "calibragem": "adaptativo", "clips": []
    })

    livre_cli.executar(mf, out, cfg)
    linhas = capsys.readouterr().out.splitlines()
    assert linhas[0].startswith("PROGRESS 0/2 preparando")
    assert any(l.startswith("PROGRESS 1/2") and "A.MP4" in l for l in linhas)
    assert any(l.startswith("PROGRESS 2/2") and "B.MP4" in l for l in linhas)


def test_segunda_execucao_reutiliza_medicoes_sem_decodificar_video(tmp_path, monkeypatch):
    from brain.cor_abc import livre_cli

    media = tmp_path / "A.MP4"
    media.write_bytes(b"video")
    manifest = {"sequenciaID": "seq", "clips": [
        {"id": "a", "media": str(media), "inSeconds": 10, "outSeconds": 12}
    ]}
    mf, cfg, out = tmp_path / "m.json", tmp_path / "c.json", tmp_path / "r.json"
    mf.write_text(json.dumps(manifest), encoding="utf-8")
    cfg.write_text(json.dumps({"calibragem": "adaptativo"}), encoding="utf-8")
    chamadas = []
    medidas = {"luma": .4, "p05": .08, "p95": .8, "croma": .1,
               "rgb": [.4, .4, .4], "variacao": .01}
    monkeypatch.setattr(livre_cli, "amostrar", lambda *a, **k: chamadas.append(1) or ["f"])
    monkeypatch.setattr(livre_cli, "medir_frames", lambda frames: medidas)
    monkeypatch.setattr(livre_cli, "gerar_resultado_livre", lambda *args: {
        "calibragem": "adaptativo", "clips": []
    })

    livre_cli.executar(mf, out, cfg)
    livre_cli.executar(mf, out, cfg)
    assert len(chamadas) == 1
    assert len(list((tmp_path / "cache_cor_abc").glob("*.json"))) == 1
