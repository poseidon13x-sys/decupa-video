"""Achar ffmpeg/ffprobe sem depender do PATH do painel.

O painel injeta o ffmpeg no PATH (config.json -> extraPath/ffmpegDir), mas o
brain também roda FORA dele: pela venv da bancada, pelo doctor, pelos testes,
por CLIs chamadas na mão. No macOS o PATH de um app de GUI é o mínimo do
sistema (/usr/bin:/bin:/usr/sbin:/sbin) e `ffmpeg` some — medido na bancada
Mac: "FileNotFoundError: [Errno 2] No such file or directory: 'ffmpeg'".

No produto empacotado, o painel liga `DECUPA_FFMPEG_STRICT=1`: nesse modo só o
par ffmpeg/ffprobe PRIVADO da revisão instalada é aceito. Fora dele, para
desenvolvimento e instalações legadas, permanece a compatibilidade histórica:
override explícito, runtime atual, locais legados e por fim PATH global.

Import defensivo recomendado nos módulos que também rodam com brain/ como
raiz do sys.path (ex.: visao.sprite):

    try:
        from brain.util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
    except ImportError:
        try:
            from util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
        except ImportError:
            def resolver_ffmpeg():  return "ffmpeg"
            def resolver_ffprobe(): return "ffprobe"
"""
from __future__ import annotations

import os
import shutil

# uma resolução por processo e por binário: o resultado não muda no meio da
# execução, e quem roda lote (proxies, sprites) chama isto milhares de vezes
_cache: dict[str, str] = {}


def _modo_comercial_estrito() -> bool:
    return os.environ.get("DECUPA_FFMPEG_STRICT", "").strip().casefold() in {
        "1", "true", "yes", "on",
    }


def _resolver_par_privado(nome: str) -> str:
    """No produto comercial, aceita somente o par selado da revisão atual."""
    sufixo = ".exe" if os.name == "nt" else ""
    explicitos = {
        "ffmpeg": os.environ.get("DECUPA_FFMPEG"),
        "ffprobe": os.environ.get("DECUPA_FFPROBE"),
    }
    if any(explicitos.values()):
        caminhos = explicitos
    else:
        pasta = pasta_ffmpeg_do_runtime()
        caminhos = {
            binario: os.path.join(pasta, binario + sufixo)
            for binario in ("ffmpeg", "ffprobe")
        }
    ausentes = [
        binario for binario, caminho in caminhos.items()
        if not caminho or not (
            os.path.isfile(caminho) and os.access(caminho, os.X_OK)
        )
    ]
    if ausentes:
        raise FileNotFoundError(
            "runtime FFmpeg privado incompleto; ausente: %s" % ", ".join(ausentes)
        )
    if any(explicitos.values()):
        esperados = {
            "ffmpeg": "ffmpeg" + sufixo,
            "ffprobe": "ffprobe" + sufixo,
        }
        nomes_invalidos = [
            binario for binario, caminho in caminhos.items()
            if os.path.normcase(os.path.basename(os.path.normpath(caminho)))
            != os.path.normcase(esperados[binario])
        ]
        if nomes_invalidos:
            raise FileNotFoundError(
                "runtime FFmpeg privado invalido; nomes canonicos exigidos: %s"
                % ", ".join(esperados.values())
            )
        pastas = {
            os.path.normcase(os.path.realpath(os.path.dirname(caminho)))
            for caminho in caminhos.values()
        }
        if len(pastas) != 1:
            raise FileNotFoundError(
                "runtime FFmpeg privado invalido; par explicito deve usar o mesmo diretorio"
            )
    return caminhos[nome]


def pasta_ffmpeg_do_runtime() -> str:
    """Pasta onde o instalador do DECUPA.VIDEO deixa o ffmpeg PRIVADO."""
    home = os.path.expanduser("~")
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        return os.path.join(base, "DECUPA.VIDEO", "current", "runtime", "ffmpeg")
    return os.path.join(home, "Library", "Application Support",
                        "DECUPA.VIDEO", "current", "runtime", "ffmpeg")


def pasta_ffmpeg_legado() -> str:
    """Layout anterior, mantido somente para instalações já existentes."""
    home = os.path.expanduser("~")
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        return os.path.join(base, "DECUPA.VIDEO", "ffmpeg")
    return os.path.join(home, "Library", "Application Support", "DECUPA.VIDEO", "ffmpeg")


def _candidatos(nome: str) -> list[str]:
    exe = nome + (".exe" if os.name == "nt" else "")
    cands = []
    env = (os.environ.get("DECUPA_" + nome.upper())
           or os.environ.get("VIBE_" + nome.upper()))
    if env:
        cands.append(env)
    # ffprobe mora sempre ao lado do ffmpeg: se só o ffmpeg foi apontado por
    # env, o irmão vale como candidato
    if nome == "ffprobe":
        irmao = os.environ.get("DECUPA_FFMPEG") or os.environ.get("VIBE_FFMPEG")
        if irmao:
            cands.append(os.path.join(os.path.dirname(irmao), exe))
    cands.append(os.path.join(pasta_ffmpeg_do_runtime(), exe))
    cands.append(os.path.join(pasta_ffmpeg_legado(), exe))
    if os.name == "nt":
        home = os.path.expanduser("~")
        base = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        cands.append(os.path.join(base, "Programs", "DECUPA.VIDEO", "ffmpeg", exe))
    else:
        # rede de segurança do Mac: app de GUI não herda o PATH do terminal
        cands += ["/opt/homebrew/bin/" + exe, "/usr/local/bin/" + exe,
                  "/opt/local/bin/" + exe]
    return cands


def _resolver(nome: str) -> str:
    estrito = _modo_comercial_estrito()
    chave_cache = nome + (":strict" if estrito else ":compat")
    if chave_cache in _cache:
        return _cache[chave_cache]
    if estrito:
        achado = _resolver_par_privado(nome)
        _cache[chave_cache] = achado
        return achado
    achado = None
    for c in _candidatos(nome):
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            achado = c
            break
    if not achado:
        achado = shutil.which(nome)
    achado = achado or nome          # deixa o erro estourar com nome honesto
    _cache[chave_cache] = achado
    return achado


def resolver_ffmpeg() -> str:
    """Resolve o privado; fallback global só existe fora do modo comercial."""
    return _resolver("ffmpeg")


def resolver_ffprobe() -> str:
    """Resolve o par privado; fallback global só fora do modo comercial."""
    return _resolver("ffprobe")
