r"""Helpers de mídia compartilhados pelos geradores de XMEML (gerar_xmeml, decupar_ouro).

Dois problemas que estes helpers resolvem (bug do "projeto de mídia poluído", 2026-07-10):

1. `dur_frames(path, fps)` — a duração REAL do arquivo em frames da timeline. Os
   geradores antigos declaravam a `<duration>` do <file> (o MASTER que o Premiere cria
   na bin) como o MAIOR out-point usado na decupagem — o master aparecia TRUNCADO no
   último out, "sem a duração do take original". Aqui contamos os frames do arquivo via
   OpenCV e convertemos pro fps da timeline. Cache por caminho: o mesmo arquivo aparece
   em N clipitems, mas o vídeo é aberto UMA vez só.

2. `pathurl(orig)` — a `<pathurl>` canônica (`file://localhost/...`). Confirmado
   empiricamente (CDP no Premiere 2026, projeto real de evento, 2026-07-10) que o
   `getMediaPath()` dos masters devolve caminho Windows com barra-invertida, letra de
   drive MAIÚSCULA e caixa real preservada (ex.: `F:\EVENTO\...\P.MOV`).
   O Premiere reconstrói esse mesmo caminho a partir da pathurl (decodifica %20 -> espaço,
   / -> \). Manter a caixa/letra do `orig` intactas é o que faz o `consolidateDuplicates()`
   casar o master re-importado com o já existente. NÃO baixamos a caixa (o Premiere
   preserva a real): normalizar caixa aqui QUEBRARIA o casamento.
"""
from urllib.parse import quote

# cache de sondagem por caminho -> (n_frames, fps_nativo). Módulo roda 1x por processo.
_PROBE = {}


def _probe(path):
    """Abre o arquivo UMA vez e devolve (n_frames, fps_nativo). (0.0, 0.0) se falhar."""
    if path in _PROBE:
        return _PROBE[path]
    res = (0.0, 0.0)
    try:
        import cv2
        cap = cv2.VideoCapture(str(path))
        nf = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
        nfps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        cap.release()
        res = (nf, nfps)
    except Exception:
        res = (0.0, 0.0)
    _PROBE[path] = res
    return res


def dur_frames(path, fps):
    """Duração REAL do arquivo em frames da timeline (fps). None quando não dá pra sondar
    (arquivo ausente/ilegível) — aí o chamador cai no fallback (maior out usado)."""
    nf, nfps = _probe(path)
    if nf > 0 and nfps > 0 and fps and fps > 0:
        return int(round((nf / nfps) * float(fps)))
    return None


def pathurl(orig):
    """URL canônica `file://localhost/...` do arquivo ORIGINAL. Preserva caixa/letra do
    drive (o Premiere reconstrói exatamente este caminho -> consolidateDuplicates casa)."""
    return "file://localhost/" + quote(str(orig).replace("\\", "/"), safe="/:")
