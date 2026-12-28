"""Helpers de mídia do XMEML: duração REAL do master (não o maior out usado) e a
pathurl canônica que casa com o getMediaPath() do Premiere."""
import json
import os
from urllib.parse import unquote

from brain import gerar_xmeml, xml_media

_FX = os.path.join(os.path.dirname(__file__), "fixtures", "results_exemplo.json")


def _res():
    with open(_FX, encoding="utf-8") as f:
        return json.load(f)


# ---------------- dur_frames: converte pro fps da timeline ----------------
def test_dur_frames_converte_do_nativo_pro_timeline(monkeypatch):
    # arquivo de 300 frames @ 30fps nativo = 10s
    monkeypatch.setattr(xml_media, "_probe", lambda p: (300.0, 30.0))
    assert xml_media.dur_frames("x.mov", 30) == 300      # mesma taxa
    assert xml_media.dur_frames("x.mov", 24) == 240      # 10s @ 24fps
    assert xml_media.dur_frames("x.mov", 60) == 600      # 10s @ 60fps


def test_dur_frames_none_quando_nao_sonda(monkeypatch):
    monkeypatch.setattr(xml_media, "_probe", lambda p: (0.0, 0.0))
    assert xml_media.dur_frames("sumiu.mov", 30) is None


def test_probe_cacheia_por_arquivo(monkeypatch):
    # o mesmo arquivo aparece em N clipitems -> o vídeo abre UMA vez só
    chamadas = {"n": 0}

    class _Cap:
        def get(self, k):
            return 240.0 if k == 7 else 24.0   # 7 = FRAME_COUNT (valor qualquer)

        def release(self):
            pass

    class _cv2:
        CAP_PROP_FRAME_COUNT = 7
        CAP_PROP_FPS = 5

        @staticmethod
        def VideoCapture(_p):
            chamadas["n"] += 1
            return _Cap()

    monkeypatch.setattr(xml_media, "_PROBE", {})
    monkeypatch.setitem(__import__("sys").modules, "cv2", _cv2)
    xml_media._probe("mesmo.mov")
    xml_media._probe("mesmo.mov")
    xml_media._probe("mesmo.mov")
    assert chamadas["n"] == 1


# ---------------- integração: gerar() usa a duração real, não o max_out ----------------
def test_gerar_usa_duracao_real_no_file(monkeypatch):
    # o maior out da fixture é 3.0s @24fps = 72 frames; o arquivo "real" tem 240.
    monkeypatch.setattr(xml_media, "_probe", lambda p: (240.0, 24.0))
    xml = gerar_xmeml.gerar(_res(), fps=24, seq_nome="DECUPADO")
    assert "<duration>240</duration>" in xml     # duração real do arquivo
    assert "<duration>72</duration>" not in xml  # não trunca no último out


def test_gerar_fallback_max_out_quando_arquivo_some(monkeypatch):
    # arquivo não sonda -> mantém o comportamento antigo (maior out usado). A fixture
    # tem 2 segmentos do mesmo A.mov (out 3.0 e 6.0) -> maior out = 6.0s @24fps = 144.
    monkeypatch.setattr(xml_media, "_probe", lambda p: (0.0, 0.0))
    xml = gerar_xmeml.gerar(_res(), fps=24, seq_nome="DECUPADO")
    assert "<duration>144</duration>" in xml


# ---------------- pathurl: casa com o getMediaPath() do Premiere ----------------
def test_pathurl_formato_canonico():
    # confirmado via CDP (Premiere 2026, FEIRA/105_PANA): getMediaPath devolve
    # F:\ESPACO DE EVENTOS\...\P.MOV — caixa/drive maiúsculos, sem encoding.
    orig = r"F:\ESPACO DE EVENTOS\2026\FEIRA\105_PANA\P1054101.MOV"
    url = xml_media.pathurl(orig)
    assert url == ("file://localhost/F:/ESPACO%20DE%20EVENTOS/2026/"
                   "FEIRA/105_PANA/P1054101.MOV")


def test_pathurl_roundtrip_reconstrói_o_getmediapath():
    # o Premiere decodifica %20 -> espaço e / -> \ ao importar; o caminho reconstruído
    # tem que bater byte-a-byte com o getMediaPath() do master já existente, senão o
    # consolidateDuplicates não funde o re-importado.
    orig = r"F:\ESPACO DE EVENTOS\2026\FEIRA\105_PANA\P1054101.MOV"
    url = xml_media.pathurl(orig)
    reconstruido = unquote(url[len("file://localhost/"):]).replace("/", "\\")
    assert reconstruido == orig


def test_pathurl_preserva_caixa():
    # NÃO baixar a caixa (o Premiere preserva a real; baixar quebraria o casamento)
    url = xml_media.pathurl(r"F:\Pasta MAIUSCULA\Arquivo.MOV")
    assert "Pasta%20MAIUSCULA" in url and "Arquivo.MOV" in url
    assert "arquivo.mov" not in url
