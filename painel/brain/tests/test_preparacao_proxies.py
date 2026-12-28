# -*- coding: utf-8 -*-
"""Preparação automática — motor de proxies (receita, conferência, geração)."""
import json
import os

import pytest

from brain.proxies import conferir, gerar, receita


def _probe(fps=29.97, dur=10.0, frames=300, audios=None, medio=None, tc="",
           w=0, h=0, field="progressive", sar="1:1", dar="16:9",
           rot=0, color_range="tv", color_space="bt709",
           color_transfer="bt709", color_primaries="bt709"):
    return {"fps": fps, "fps_medio": medio if medio is not None else fps,
            "duracao": dur, "frames": frames,
            "audios": audios if audios is not None else [{"canais": 2, "taxa": 48000}],
            "timecode": tc, "largura": w, "altura": h, "field_order": field,
            "sar": sar, "dar": dar, "rotacao": rot, "color_range": color_range,
            "color_space": color_space, "color_transfer": color_transfer,
            "color_primaries": color_primaries}


# ------------------------------------------------------------------ receita
def test_receita_escala_metade_com_dimensoes_pares():
    cmd = receita.montar_comando("in.mov", "out.part.mov", _probe(), "metade", "cpu")
    vf = cmd[cmd.index("-vf") + 1]
    assert "trunc(iw/2/2)*2" in vf and "trunc(ih/2/2)*2" in vf
    assert "-fps_mode" in cmd and cmd[cmd.index("-fps_mode") + 1] == "passthrough"
    assert "-f" in cmd and cmd[cmd.index("-f") + 1] == "mov"


def test_prores_proxy_e_intraframe_e_nao_herda_a_via_h264_da_placa():
    cmd = receita.montar_comando(
        "in.mov", "out.part.mov", _probe(w=3840, h=2160),
        "quarto", "cuda", codec="prores")
    texto = " ".join(cmd)
    assert "prores_ks" in cmd
    assert "-profile:v 0" in texto
    assert "yuv422p10le" in cmd
    assert "pcm_s16le" in cmd
    assert "h264_" not in texto and "libx264" not in texto
    assert "-hwaccel" not in cmd, "frame CUDA nao alimenta o encoder ProRes por software"


def test_escala_adaptativa_evitar_proxy_2k_sem_rebaixar_fonte_menor_demais():
    grande = receita.montar_comando(
        "in.mov", "out.mov", _probe(w=3840, h=2160),
        "adaptativa", "cpu", codec="prores")
    medio = receita.montar_comando(
        "in.mov", "out.mov", _probe(w=2944, h=1656),
        "adaptativa", "cpu", codec="prores")
    assert "trunc(iw/4/2)*2" in grande[grande.index("-vf") + 1]
    assert "trunc(iw/2/2)*2" in medio[medio.index("-vf") + 1]


def test_receita_original_nao_escala_e_nvenc_quando_pedido():
    cmd = receita.montar_comando("in.mov", "o.part.mov", _probe(), "original", "nvenc")
    assert "-vf" not in cmd
    assert "h264_nvenc" in cmd


def test_receita_preserva_timecode_e_nunca_forca_canais():
    cmd = receita.montar_comando("in.mov", "o.part.mov", _probe(tc="01:00:00:00"), "quarto", "cpu")
    assert "-timecode" in cmd and cmd[cmd.index("-timecode") + 1] == "01:00:00:00"
    assert "-ac" not in cmd and "-ar" not in cmd   # invariante de vínculo: preservar


def test_receita_nomes_antigos_de_encoder_continuam_valendo():
    """Planos gravados antes das vias guardam 'h264_nvenc'/'libx264' no preset."""
    assert receita.normalizar_via("h264_nvenc") == "nvenc"
    assert receita.normalizar_via("libx264") == "cpu"
    assert receita.normalizar_via("auto") == "cpu"
    cmd = receita.montar_comando("i.mov", "o.mov", _probe(), "metade", "libx264")
    assert ("h264_mf" if receita.sys.platform == "win32" else "libx264") in cmd


def test_fallback_cpu_windows_nao_depende_do_libx264_gpl(monkeypatch):
    monkeypatch.setattr(receita.sys, "platform", "win32")
    cmd = receita.montar_comando(
        "in.mov", "out.part.mov", _probe(w=1920, h=1080), "metade", "cpu"
    )
    assert "h264_mf" in cmd
    assert cmd[cmd.index("-hw_encoding") + 1] == "0"
    assert "libx264" not in cmd


def test_fallback_cpu_macos_preserva_libx264(monkeypatch):
    monkeypatch.setattr(receita.sys, "platform", "darwin")
    cmd = receita.montar_comando(
        "in.mov", "out.part.mov", _probe(w=1920, h=1080), "metade", "cpu"
    )
    assert "libx264" in cmd
    assert "h264_mf" not in cmd


def test_receita_cadeia_na_gpu_decodifica_redimensiona_e_codifica_na_placa():
    """O quadro não sai da VRAM: hwaccel na entrada, scale_cuda no meio, NVENC
    na saída. `format=nv12` é obrigatório — o material é 10 bits e o H.264 da
    NVENC é 8 bits."""
    cmd = receita.montar_comando("in.mov", "o.part.mov",
                                 _probe(w=5888, h=3312), "quarto", "cuda")
    assert cmd[cmd.index("-hwaccel") + 1] == "cuda"
    assert cmd[cmd.index("-hwaccel_output_format") + 1] == "cuda"
    assert cmd[cmd.index("-vf") + 1] == "scale_cuda=1472:828:format=nv12"
    assert "h264_nvenc" in cmd
    # -pix_fmt forçaria o quadro a descer pra memória do sistema
    assert "-pix_fmt" not in cmd
    assert cmd[cmd.index("-fps_mode") + 1] == "passthrough"


def test_receita_intel_fecha_a_cadeia_e_amd_escala_na_cpu():
    qsv = receita.montar_comando("in.mov", "o.mov", _probe(w=3840, h=2160), "quarto", "qsv")
    assert qsv[qsv.index("-vf") + 1] == "scale_qsv=960:540:format=nv12"
    assert "h264_qsv" in qsv
    # AMD: decodifica em hardware, mas o ffmpeg no Windows não tem escalador AMD
    amf = receita.montar_comando("in.mov", "o.mov", _probe(w=3840, h=2160), "quarto", "amf")
    assert amf[amf.index("-hwaccel") + 1] == "d3d11va"
    assert "-hwaccel_output_format" not in amf
    assert "trunc(iw/4/2)*2" in amf[amf.index("-vf") + 1]
    assert "h264_amf" in amf


def test_receita_sem_dimensoes_nao_monta_filtro_de_hardware():
    """Os filtros de hardware exigem número, não expressão. Sem probe, cair pra
    um caminho que funciona é melhor que montar um comando que vai falhar."""
    cmd = receita.montar_comando("in.mov", "o.mov", _probe(), "quarto", "cuda")
    assert "scale_cuda" not in " ".join(cmd)
    assert "-hwaccel" not in cmd
    assert "h264_nvenc" in cmd                      # caiu pra 'nvenc'


def test_receita_interlacada_prioriza_vinculo_e_preserva_dominancia():
    cmd = receita.montar_comando(
        "in.mov", "o.mov", _probe(w=1920, h=1080, field="tb"),
        "metade", "cuda")
    texto = " ".join(cmd)
    assert "-hwaccel" not in cmd, "cadeia CUDA progressiva não preserva campos"
    assert ("h264_mf" if receita.sys.platform == "win32" else "libx264") in cmd
    assert "interl=1" in texto
    assert "-flags +ilme+ildct" in texto
    assert "-top 1" in texto


def test_transcodificar_relata_cpu_quando_interlacado_forca_cpu(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    r = gerar._transcodificar(
        str(orig), _probe(w=1920, h=1080, field="tt"),
        "metade", "cuda", _fake_run_ok(),
        lambda _: _probe(w=960, h=540, field="tt"))
    assert r["status"] == "ok"
    assert r["via"] == "cpu"


# ------------------------------------------------------- detecção de hardware
def _ffmpeg_de_mentira(vias_que_funcionam):
    """ffmpeg falso: só deixa passar as vias declaradas."""
    class _R:
        def __init__(self, rc):
            self.returncode, self.stdout, self.stderr = rc, "", ""

    def run(cmd, timeout=None):
        if "lavfi" in cmd:                          # amostra usa o fallback CPU do SO
            with open(cmd[-1], "wb") as f:
                f.write(b"amostra")
            return _R(0)
        if "-hwaccel" in cmd:
            via = {"cuda": "cuda", "qsv": "qsv", "d3d11va": "amf",
                   "videotoolbox": "videotoolbox"}[cmd[cmd.index("-hwaccel") + 1]]
        elif "h264_nvenc" in cmd:
            via = "nvenc"
        elif "h264_videotoolbox" in cmd:
            via = "vtenc"
        else:
            via = "cpu"
        if via not in vias_que_funcionam:
            return _R(1)
        with open(cmd[-1], "wb") as f:
            f.write(b"prova")
        return _R(0)
    return run


def test_deteccao_prova_de_verdade_em_vez_de_ler_a_lista_compilada():
    """`ffmpeg -encoders` lista o que foi COMPILADO: numa máquina com NVIDIA ele
    lista h264_amf e h264_qsv também. A escolha antiga acreditava nessa lista,
    então num PC sem NVIDIA elegia h264_nvenc, tudo falhava e o lote inteiro ia
    pra contingência — zero proxies. Agora cada candidato é transcodificado."""
    receita._cache_via.clear()
    assert receita.detectar_via(executar=_ffmpeg_de_mentira({"cuda", "nvenc", "cpu"})) == "cuda"
    receita._cache_via.clear()
    # máquina AMD: nvenc está na lista do ffmpeg, mas não existe placa NVIDIA
    assert receita.detectar_via(executar=_ffmpeg_de_mentira({"amf", "cpu"})) == "amf"
    receita._cache_via.clear()
    assert receita.detectar_via(executar=_ffmpeg_de_mentira({"cpu"})) == "cpu"
    receita._cache_via.clear()


def test_deteccao_e_uma_so_por_execucao():
    receita._cache_via.clear()
    chamadas = []
    real = _ffmpeg_de_mentira({"cpu"})

    def contando(cmd, timeout=None):
        chamadas.append(cmd)
        return real(cmd, timeout)

    receita.detectar_via(executar=contando)
    n = len(chamadas)
    receita.detectar_via(executar=contando)
    assert len(chamadas) == n                       # a segunda vem do cache
    receita._cache_via.clear()


def test_deteccao_prova_o_codec_resolucao_e_bit_depth_reais_do_lote(tmp_path):
    """A amostra H.264 8-bit 640x360 dava falso positivo para um cartão HEVC
    10-bit 5888x3312. Com material real disponível, a prova deve ler somente
    0,4 s desse arquivo e usar o probe dele na receita de produção."""
    origem = tmp_path / "P1054602.MOV"
    origem.write_bytes(b"hevc-10-bit-sintetico")
    chamadas = []
    real = _ffmpeg_de_mentira({"cuda", "cpu"})

    def contando(cmd, timeout=None):
        chamadas.append(cmd)
        return real(cmd, timeout)

    receita._cache_via.clear()
    via = receita.detectar_via(
        origem=str(origem),
        probe={"largura": 5888, "altura": 3312, "codec": "hevc",
               "pixel_format": "yuv420p10le", "profile": "Main 10"},
        executar=contando,
    )

    assert via == "cuda"
    assert not any("lavfi" in cmd for cmd in chamadas)
    prova = next(cmd for cmd in chamadas if "-hwaccel" in cmd)
    assert prova[prova.index("-i") + 1] == str(origem)
    assert "scale_cuda=2944:1656:format=nv12" in prova
    assert prova[prova.index("-t") + 1] == "0.4"
    receita._cache_via.clear()


def test_receita_vtenc_codifica_no_video_toolbox_sem_forcar_decode():
    cmd = receita.montar_comando(
        "in.mov", "o.part.mov", _probe(w=3840, h=2160), "quarto", "vtenc")
    assert "h264_videotoolbox" in cmd and "-q:v" in cmd
    assert "-hwaccel" not in cmd, "vtenc é híbrido: decode no processador"
    assert "trunc(iw/4/2)*2" in cmd[cmd.index("-vf") + 1]


def test_deteccao_no_mac_sem_decode_de_hardware_adota_o_vtenc():
    """M1 Pro (17/08): -hwaccel videotoolbox recusa H.264 4K girado, mas o
    encoder VideoToolbox funciona — a prova adota o híbrido, não o cpu."""
    receita._cache_via.clear()
    assert receita.detectar_via(
        executar=_ffmpeg_de_mentira({"vtenc", "cpu"})) == "vtenc"
    receita._cache_via.clear()


def test_via_do_comando_distingue_as_cadeias_apple():
    vt = receita.montar_comando("i.mov", "o.mov", _probe(w=1920, h=1080),
                                "metade", "videotoolbox")
    assert gerar._via_do_comando(vt) == "videotoolbox"
    assert gerar._via_do_comando(receita.montar_comando(
        "i.mov", "o.mov", _probe(w=1920, h=1080), "metade", "vtenc")) == "vtenc"


def test_cache_da_via_nao_mistura_formatos_de_material(tmp_path):
    """Passar numa fonte H.264 não pode envenenar a corrente HEVC seguinte."""
    h264 = tmp_path / "a.mp4"
    hevc = tmp_path / "b.mov"
    h264.write_bytes(b"h264")
    hevc.write_bytes(b"hevc")
    chamadas = []

    class _R:
        def __init__(self, rc):
            self.returncode, self.stdout, self.stderr = rc, "", ""

    def executar(cmd, timeout=None):
        chamadas.append(cmd)
        entrada = cmd[cmd.index("-i") + 1]
        # PC com NVIDIA: não existe encoder VideoToolbox (isso é só Mac)
        hardware = ("-hwaccel" in cmd or "h264_nvenc" in cmd
                    or "h264_videotoolbox" in cmd)
        rc = 1 if entrada == str(hevc) and hardware else 0
        if rc == 0:
            with open(cmd[-1], "wb") as f:
                f.write(b"ok")
        return _R(rc)

    receita._cache_via.clear()
    assert receita.detectar_via(
        str(h264), {"largura": 1920, "altura": 1080, "codec": "h264",
                    "pixel_format": "yuv420p"}, executar) == "cuda"
    assert receita.detectar_via(
        str(hevc), {"largura": 5888, "altura": 3312, "codec": "hevc",
                    "pixel_format": "yuv420p10le"}, executar) == "cpu"
    assert any(str(hevc) in cmd for cmd in chamadas)
    receita._cache_via.clear()


# ------------------------------------------------------------------ conferir
def test_conferir_aprova_proxy_fiel():
    r = conferir.conferir(_probe(), _probe(frames=301))   # ±1 frame tolerado
    assert r["veredito"] == "ok"


def test_conferir_reprova_fps_duracao_audio():
    assert conferir.conferir(_probe(fps=29.97), _probe(fps=30.0))["veredito"] == "divergente"
    assert conferir.conferir(_probe(dur=10.0), _probe(dur=11.0))["veredito"] == "divergente"
    r = conferir.conferir(_probe(audios=[{"canais": 2, "taxa": 48000}]),
                          _probe(audios=[{"canais": 1, "taxa": 48000}]))
    assert r["veredito"] == "divergente"
    assert any("canais" in m for m in r["motivos"])


@pytest.mark.parametrize(
    ("mudanca", "valor"),
    [
        ("field_order", "bb"),
        ("rotacao", 90),
    ],
)
def test_conferir_reprova_metadado_visual_que_premiere_usa(mudanca, valor):
    original = _probe()
    proxy = _probe()
    proxy[mudanca] = valor
    r = conferir.conferir(original, proxy)
    assert r["veredito"] == "divergente", (mudanca, r)


# ---------------------------------------- régua de proxy: os dois baldes
# Medido em 78 pares original+proxy REAIS dos acervos do editor (08/08):
# 30 pares reprovavam; 9 deles reprovavam SÓ por metadado de cor ou de
# proporção — proxy que servia para editar, jogado no lixo. Ver a tabela de
# classificação na conferir.py: cosmético avisa, sincronia continua reprovando.
COSMETICOS = [
    ("sar", "4:3", "SAR"),
    ("dar", "256:135", "DAR"),
    ("color_range", "pc", "faixa de cor"),
    ("color_space", "smpte170m", "matriz de cor"),
    ("color_transfer", "smpte170m", "transferência de cor"),
    ("color_primaries", "smpte170m", "primárias de cor"),
]


@pytest.mark.parametrize(("campo", "valor", "rotulo"), COSMETICOS)
def test_conferir_metadado_cosmetico_avisa_em_vez_de_reprovar(campo, valor, rotulo):
    proxy = _probe()
    proxy[campo] = valor
    r = conferir.conferir(_probe(), proxy)
    assert r["veredito"] == "ok", (campo, r)
    assert r["motivos"] == []
    assert any(rotulo in aviso for aviso in r["avisos"]), (campo, r)
    assert any(valor in aviso for aviso in r["avisos"]), "o aviso diz o que mudou"


@pytest.mark.parametrize(
    ("campo", "valor"),
    [
        ("field_order", "bb"),      # campos trocados = meio frame de desvio
        ("rotacao", 90),            # proxy deitado: o editor enquadra errado
        ("timecode", ""),           # ambíguo sem teste no Premiere: fica apertado
    ],
)
def test_conferir_metadado_de_sincronia_continua_reprovando(campo, valor):
    original = _probe(tc="01:00:00:00")
    proxy = _probe(tc="01:00:00:00")
    proxy[campo] = valor
    r = conferir.conferir(original, proxy)
    assert r["veredito"] == "divergente", (campo, r)
    assert r["motivos"], (campo, r)


def test_conferir_aviso_cosmetico_nao_apaga_reprovacao_de_sincronia():
    r = conferir.conferir(_probe(fps=29.97),
                          _probe(fps=30.0, color_primaries="smpte170m"))
    assert r["veredito"] == "divergente"
    assert any("fps" in m for m in r["motivos"])
    assert any("primárias de cor" in a for a in r["avisos"]), \
        "relaxar não é calar: o editor continua sabendo do metadado diferente"


def test_conferir_proxy_fiel_nao_inventa_aviso():
    assert conferir.conferir(_probe(), _probe(frames=301))["avisos"] == []


def test_conferir_aceita_mesma_dominancia_com_codificacao_ffprobe_diferente():
    assert conferir.conferir(
        _probe(field="tb"), _probe(field="tt"))["veredito"] == "ok"


def test_conferir_reprova_taxa_de_audio_e_timecode_perdidos():
    original = _probe(tc="01:00:00:00")
    proxy = _probe(tc="", audios=[{"canais": 2, "taxa": 44100}])
    r = conferir.conferir(original, proxy)
    assert r["veredito"] == "divergente"
    assert any("taxa" in m for m in r["motivos"])
    assert any("timecode" in m for m in r["motivos"])


def test_conferir_aceita_proxy_com_rotacao_embutida_do_material_girado():
    """Caso do Mac (17/08): original 3840x2160 rot 90; o proxy (Premiere/AME ou
    o próprio ffmpeg, que autorotaciona) nasce 540x960 sem metadado de rotação.
    A régua antiga reprovava tudo; a nova compara as dimensões de exibição."""
    original = _probe(w=3840, h=2160, rot=90)
    proxy = _probe(w=540, h=960, rot=0)
    r = conferir.conferir(original, proxy)
    assert r["veredito"] == "ok", r
    assert r["motivos"] == []


def test_conferir_aceita_proxy_que_mantem_o_metadado_de_rotacao():
    original = _probe(w=3840, h=2160, rot=90)
    proxy = _probe(w=960, h=540, rot=90)
    assert conferir.conferir(original, proxy)["veredito"] == "ok"


def test_conferir_reprova_proxy_deitado_mesmo_com_escala_proporcional():
    original = _probe(w=3840, h=2160, rot=90)   # exibição retrato
    proxy = _probe(w=960, h=540, rot=0)         # deitado: exibição paisagem
    r = conferir.conferir(original, proxy)
    assert r["veredito"] == "divergente"
    assert any("rotação" in m for m in r["motivos"])


def test_conferir_reprova_dimensoes_que_nao_sao_divisor_inteiro_do_original():
    original = _probe(w=1920, h=1080)
    proxy = _probe(w=1280, h=720)
    r = conferir.conferir(original, proxy)
    assert r["veredito"] == "divergente"
    assert any("dimens" in m for m in r["motivos"])


def test_vfr_detectado_pelo_desvio_entre_taxas():
    assert conferir.eh_vfr(_probe(fps=30.0, medio=27.5)) is True
    assert conferir.eh_vfr(_probe(fps=29.97, medio=29.97)) is False


# ------------------------------------------------------------------ gerar
def _fake_run_ok(destino_bytes=b"proxy"):
    class _R:
        returncode = 0
        stderr = ""
    def run(cmd, timeout=None):
        # ffmpeg fake: escreve a "saída" (último arg da linha de comando)
        with open(cmd[-1], "wb") as f:
            f.write(destino_bytes)
        return _R()
    return run


def test_gerar_um_gera_confere_e_promove(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    p = _probe()
    r = gerar.gerar_um(str(orig), p, "metade", "libx264",
                       executar=_fake_run_ok(), sondar=lambda c: _probe())
    assert r["status"] == "ok"
    assert os.path.exists(r["proxy"])
    assert r["proxy"].endswith("_Proxy.mov")
    assert not os.path.exists(os.path.splitext(r["proxy"])[0] + ".part.mov")


def test_gerar_um_adota_proxy_legado_com_sufixo(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    (tmp_path / "Proxies").mkdir()
    legado = tmp_path / "Proxies" / "P1_Proxy_1.mov"
    legado.write_bytes(b"proxy valido")
    def nunca_roda(cmd, timeout=None):
        raise AssertionError("não deveria re-gerar: o legado confere")
    r = gerar.gerar_um(str(orig), _probe(), "metade", "libx264",
                       executar=nunca_roda, sondar=lambda c: _probe())
    assert r["status"] == "ja_existia"
    assert r["proxy"] == str(legado)


def test_gerar_um_adota_proxy_com_cor_diferente_em_vez_de_regerar(tmp_path):
    """C9: proxy antigo utilizável era reprovado por primárias de cor e o editor
    pagava a regeração do cartão inteiro. Agora ele é adotado com aviso."""
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    (tmp_path / "Proxies").mkdir()
    existente = tmp_path / "Proxies" / "P1_Proxy.mov"
    existente.write_bytes(b"proxy antigo que serve")

    def nunca_roda(cmd, timeout=None):
        raise AssertionError("cor diferente não justifica regerar o proxy")

    r = gerar.gerar_um(str(orig), _probe(), "metade", "libx264",
                       executar=nunca_roda,
                       sondar=lambda c: _probe(color_primaries="smpte170m"))
    assert r["status"] == "ja_existia"
    assert r["proxy"] == str(existente)
    assert any("primárias de cor" in a for a in r.get("avisos") or [])


def test_gerar_um_recem_gerado_carrega_o_aviso_de_metadado(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    r = gerar.gerar_um(str(orig), _probe(), "metade", "libx264",
                       executar=_fake_run_ok(),
                       sondar=lambda c: _probe(color_space="smpte170m"))
    assert r["status"] == "ok"
    assert any("matriz de cor" in a for a in r.get("avisos") or [])


def test_resumo_do_painel_lista_os_proxies_com_metadado_diferente(
        tmp_path, monkeypatch, capsys):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    lista = tmp_path / "lista.txt"
    lista.write_text(str(orig) + "\n", encoding="utf-8")
    # B10 trocou a costura do main(): a leitura agora decide por classificar()
    # (que pode dizer "ilegivel") em vez de sondar() direto. O mock acompanha.
    monkeypatch.setattr(gerar.manifesto, "classificar", lambda c: ("ok", _probe()))
    monkeypatch.setattr(gerar.receita, "detectar_via", lambda *a, **k: "cpu")
    monkeypatch.setattr(gerar, "gerar_um", lambda *a, **k: {
        "status": "ja_existia", "proxy": "P1_Proxy.mov", "via": "cpu",
        "motivos": [], "avisos": ["primárias de cor diferente (bt709 → smpte170m)"]})

    gerar.main(["--lista", str(lista)])

    resumo = json.loads(capsys.readouterr().out.split("RESUMO ", 1)[1])
    assert resumo["ja_existia"] == 1
    assert resumo["avisos"] == [
        {"arquivo": "P1.MOV",
         "avisos": ["primárias de cor diferente (bt709 → smpte170m)"]}]


def test_gerar_um_limpa_candidato_zero_byte_e_regenera(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    (tmp_path / "Proxies").mkdir()
    lixo = tmp_path / "Proxies" / "P1_Proxy.mov"
    lixo.write_bytes(b"")
    r = gerar.gerar_um(str(orig), _probe(), "metade", "libx264",
                       executar=_fake_run_ok(), sondar=lambda c: _probe())
    assert r["status"] == "ok"
    assert os.path.getsize(r["proxy"]) > 0


def test_gerar_um_divergente_nao_promove(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    r = gerar.gerar_um(str(orig), _probe(fps=29.97), "metade", "libx264",
                       executar=_fake_run_ok(),
                       sondar=lambda c: _probe(fps=30.0))
    assert r["status"] == "divergente"
    assert not os.path.exists(gerar.caminho_proxy(str(orig)))


def test_gerar_um_cai_pro_processador_quando_a_placa_recusa_o_arquivo(tmp_path):
    """A NVDEC não decodifica tudo — H.264 4:2:2, ProRes e DNxHD ficam de fora.
    Um clipe fora do padrão no meio do cartão cai pro processador sozinho, em
    vez de derrubar o lote."""
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    tentativas = []

    class _R:
        def __init__(self, rc):
            self.returncode = rc
            self.stderr = "nenhum decodificador de hardware para o formato"

    def run(cmd, timeout=None):
        na_placa = "-hwaccel" in cmd
        tentativas.append("placa" if na_placa else "cpu")
        if na_placa:
            return _R(1)
        with open(cmd[-1], "wb") as f:
            f.write(b"proxy")
        return _R(0)

    r = gerar.gerar_um(str(orig), _probe(w=1920, h=1080), "metade", "cuda",
                       executar=run, sondar=lambda c: _probe(w=960, h=540))
    assert tentativas == ["placa", "cpu"]
    assert r["status"] == "ok"
    assert r["via"] == "cpu"
    assert r["caiu_para_cpu"]                       # o relatório conta o porquê
    assert os.path.exists(r["proxy"])


def test_gerar_um_falhando_nos_dois_diz_o_que_a_placa_respondeu(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")

    class _R:
        returncode = 1
        stderr = "formato nao suportado"

    r = gerar.gerar_um(str(orig), _probe(w=1920, h=1080), "metade", "cuda",
                       executar=lambda cmd, timeout=None: _R(),
                       sondar=lambda c: _probe())
    assert r["status"] == "falha"
    assert any("na placa:" in m for m in r["motivos"])


@pytest.mark.parametrize("falha", ["execucao", "promocao"])
def test_transcodificar_limpa_part_em_toda_excecao(tmp_path, monkeypatch, falha):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    part = tmp_path / "Proxies" / "P1_Proxy.part.mov"

    if falha == "execucao":
        def executar(cmd, timeout=None):
            part.parent.mkdir(exist_ok=True)
            part.write_bytes(b"incompleto")
            raise OSError("ffmpeg sumiu")
    else:
        executar = _fake_run_ok()
        monkeypatch.setattr(gerar.os, "replace",
                            lambda *_: (_ for _ in ()).throw(OSError("travado")))

    r = gerar._transcodificar(
        str(orig), _probe(), "metade", "cpu", executar, lambda _: _probe())
    assert r["status"] == "falha"
    assert not part.exists()


def test_transcodificar_repete_promocao_quando_windows_prende_rename(tmp_path, monkeypatch):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    real_replace = gerar.os.replace
    tentativas = []
    esperas = []

    def replace_transitorio(origem, destino):
        tentativas.append((origem, destino))
        if len(tentativas) < 3:
            erro = OSError("arquivo em uso")
            erro.winerror = 32
            raise erro
        return real_replace(origem, destino)

    class _Relogio:
        @staticmethod
        def sleep(segundos):
            esperas.append(segundos)

    monkeypatch.setattr(gerar.os, "replace", replace_transitorio)
    monkeypatch.setattr(gerar, "time", _Relogio(), raising=False)

    r = gerar._transcodificar(
        str(orig), _probe(), "metade", "cpu", _fake_run_ok(), lambda _: _probe())

    assert r["status"] == "ok"
    assert len(tentativas) == 3
    assert esperas and all(0 < s <= 1 for s in esperas)


def test_gerar_um_raw_e_vfr_vao_pra_contingencia(tmp_path):
    braw = tmp_path / "A001.braw"
    braw.write_bytes(b"raw")
    assert gerar.gerar_um(str(braw), _probe())["status"] == "contingencia"
    vfr = tmp_path / "celular.mp4"
    vfr.write_bytes(b"v")
    assert gerar.gerar_um(str(vfr), _probe(fps=30.0, medio=25.0))["status"] == "contingencia"


def test_candidatos_ordenados_do_mais_recente(tmp_path):
    orig = tmp_path / "P1.MOV"
    orig.write_bytes(b"take")
    (tmp_path / "Proxies").mkdir()
    velho = tmp_path / "Proxies" / "P1_Proxy.mov"
    velho.write_bytes(b"velho")
    novo = tmp_path / "Proxies" / "P1_Proxy_2.mov"
    novo.write_bytes(b"novo")
    os.utime(velho, (1000000, 1000000))
    cands = gerar.candidatos_existentes(str(orig))
    assert [os.path.basename(c) for c in cands] == ["P1_Proxy_2.mov", "P1_Proxy.mov"]
