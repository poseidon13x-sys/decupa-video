import stat
from pathlib import Path

import pytest

from brain.editar import analisar_trilha
from brain.util import ffmpeg


def _nome_binario(nome: str) -> str:
    return nome + (".exe" if analisar_trilha.os.name == "nt" else "")


def _criar_executavel(caminho: Path) -> Path:
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_bytes(b"fake")
    caminho.chmod(caminho.stat().st_mode | stat.S_IXUSR)
    return caminho


def _criar_par_ffmpeg(pasta: Path) -> Path:
    ffmpeg_path = _criar_executavel(pasta / _nome_binario("ffmpeg"))
    _criar_executavel(pasta / _nome_binario("ffprobe"))
    return ffmpeg_path


def _preparar_pastas_analisar_trilha(monkeypatch, runtime: Path, legado: Path):
    for nome in ("DECUPA_FFMPEG", "DECUPA_FFMPEG_DIR", "VIBE_FFMPEG"):
        monkeypatch.delenv(nome, raising=False)
    monkeypatch.setattr(
        analisar_trilha, "pasta_ffmpeg_do_runtime", lambda: str(runtime),
    )
    monkeypatch.setattr(
        analisar_trilha, "pasta_ffmpeg_legado", lambda: str(legado),
    )


def test_windows_prioriza_ffmpeg_da_revisao_instalada_e_preserva_legado(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))

    candidates = [Path(path) for path in ffmpeg._candidatos("ffmpeg")]

    current = tmp_path / "DECUPA.VIDEO" / "current" / "runtime" / "ffmpeg" / "ffmpeg.exe"
    legacy = tmp_path / "DECUPA.VIDEO" / "ffmpeg" / "ffmpeg.exe"
    assert candidates.index(current) < candidates.index(legacy)


def test_ffprobe_fica_ao_lado_do_ffmpeg_privado_atual(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))

    candidates = [Path(path) for path in ffmpeg._candidatos("ffprobe")]

    assert (
        tmp_path / "DECUPA.VIDEO" / "current" / "runtime" / "ffmpeg" / "ffprobe.exe"
    ) in candidates


def test_runtime_privado_vence_ffmpeg_global_no_path(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    private = (
        tmp_path / "DECUPA.VIDEO" / "current" / "runtime" / "ffmpeg" / "ffmpeg.exe"
    )
    private.parent.mkdir(parents=True)
    private.write_bytes(b"private")
    monkeypatch.setattr(ffmpeg.shutil, "which", lambda _name: "C:\\global\\ffmpeg.exe")
    ffmpeg._cache.clear()

    assert ffmpeg.resolver_ffmpeg() == str(private)


def test_analisar_trilha_tambem_prioriza_runtime_privado(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(analisar_trilha.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    private = (
        tmp_path / "DECUPA.VIDEO" / "current" / "runtime" / "ffmpeg" / "ffmpeg.exe"
    )
    private.parent.mkdir(parents=True)
    private.write_bytes(b"private")
    monkeypatch.setattr(
        analisar_trilha.shutil, "which", lambda _name: "C:\\global\\ffmpeg.exe",
    )

    assert analisar_trilha.resolver_ffmpeg() == str(private)


def test_modo_comercial_recusa_ffmpeg_global_sem_par_privado(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    monkeypatch.setattr(ffmpeg.shutil, "which", lambda _name: "C:\\global\\ffmpeg.exe")
    ffmpeg._cache.clear()

    with pytest.raises(FileNotFoundError, match="privado"):
        ffmpeg.resolver_ffmpeg()


def test_modo_comercial_exige_ffmpeg_e_ffprobe_pareados(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    private = (
        tmp_path / "DECUPA.VIDEO" / "current" / "runtime" / "ffmpeg" / "ffmpeg.exe"
    )
    private.parent.mkdir(parents=True)
    private.write_bytes(b"private")
    ffmpeg._cache.clear()

    with pytest.raises(FileNotFoundError, match="ffprobe"):
        ffmpeg.resolver_ffmpeg()


def test_modo_comercial_usa_par_privado_e_ignora_path_global(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    private_dir = tmp_path / "DECUPA.VIDEO" / "current" / "runtime" / "ffmpeg"
    private_dir.mkdir(parents=True)
    for name in ("ffmpeg.exe", "ffprobe.exe"):
        (private_dir / name).write_bytes(b"private")
    monkeypatch.setattr(ffmpeg.shutil, "which", lambda name: "C:\\global\\" + name)
    ffmpeg._cache.clear()

    assert ffmpeg.resolver_ffmpeg() == str(private_dir / "ffmpeg.exe")
    assert ffmpeg.resolver_ffprobe() == str(private_dir / "ffprobe.exe")


def test_modo_comercial_aceita_par_privado_explicito_separado_do_project_root(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "localappdata-vazio"))
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    private_dir = tmp_path / "runtime-separado" / "ffmpeg"
    private_dir.mkdir(parents=True)
    ffmpeg_path = private_dir / "ffmpeg.exe"
    ffprobe_path = private_dir / "ffprobe.exe"
    ffmpeg_path.write_bytes(b"private")
    ffprobe_path.write_bytes(b"private")
    monkeypatch.setenv("DECUPA_FFMPEG", str(ffmpeg_path))
    monkeypatch.setenv("DECUPA_FFPROBE", str(ffprobe_path))
    monkeypatch.setattr(ffmpeg.shutil, "which", lambda name: "C:\\global\\" + name)
    ffmpeg._cache.clear()

    assert ffmpeg.resolver_ffmpeg() == str(ffmpeg_path)
    assert ffmpeg.resolver_ffprobe() == str(ffprobe_path)


def test_modo_comercial_recusa_override_explicito_sem_par(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "localappdata-vazio"))
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    ffmpeg_path = tmp_path / "runtime-separado" / "ffmpeg" / "ffmpeg.exe"
    ffmpeg_path.parent.mkdir(parents=True)
    ffmpeg_path.write_bytes(b"private")
    monkeypatch.setenv("DECUPA_FFMPEG", str(ffmpeg_path))
    monkeypatch.delenv("DECUPA_FFPROBE", raising=False)
    ffmpeg._cache.clear()

    with pytest.raises(FileNotFoundError, match="ffprobe"):
        ffmpeg.resolver_ffmpeg()


def test_modo_comercial_recusa_par_explicito_em_diretorios_diferentes(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    ffmpeg_path = tmp_path / "runtime-a" / "ffmpeg.exe"
    ffprobe_path = tmp_path / "runtime-b" / "ffprobe.exe"
    ffmpeg_path.parent.mkdir(parents=True)
    ffprobe_path.parent.mkdir(parents=True)
    ffmpeg_path.write_bytes(b"private")
    ffprobe_path.write_bytes(b"private")
    monkeypatch.setenv("DECUPA_FFMPEG", str(ffmpeg_path))
    monkeypatch.setenv("DECUPA_FFPROBE", str(ffprobe_path))
    ffmpeg._cache.clear()

    with pytest.raises(FileNotFoundError, match="mesmo diretorio"):
        ffmpeg.resolver_ffmpeg()


def test_modo_comercial_recusa_par_explicito_com_nomes_nao_canonicos(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(ffmpeg.os, "name", "nt")
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    private_dir = tmp_path / "runtime-separado" / "ffmpeg"
    private_dir.mkdir(parents=True)
    ffmpeg_path = private_dir / "decoder.exe"
    ffprobe_path = private_dir / "probe-custom.exe"
    ffmpeg_path.write_bytes(b"private")
    ffprobe_path.write_bytes(b"private")
    monkeypatch.setenv("DECUPA_FFMPEG", str(ffmpeg_path))
    monkeypatch.setenv("DECUPA_FFPROBE", str(ffprobe_path))
    ffmpeg._cache.clear()

    with pytest.raises(FileNotFoundError, match="nomes canonicos"):
        ffmpeg.resolver_ffmpeg()


def test_analisar_trilha_recusa_global_no_modo_comercial(
    tmp_path: Path, monkeypatch,
):
    monkeypatch.setattr(analisar_trilha.os, "name", "nt")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    monkeypatch.setattr(
        analisar_trilha.shutil, "which", lambda _name: "C:\\global\\ffmpeg.exe",
    )

    with pytest.raises(FileNotFoundError, match="privado"):
        analisar_trilha.resolver_ffmpeg()


def test_analisar_trilha_strict_aceita_par_somente_no_legado(
    tmp_path: Path, monkeypatch,
):
    runtime = tmp_path / "runtime-vazio"
    legado = tmp_path / "legado"
    _preparar_pastas_analisar_trilha(monkeypatch, runtime, legado)
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    ffmpeg_path = _criar_par_ffmpeg(legado)

    assert analisar_trilha.resolver_ffmpeg() == str(ffmpeg_path)


def test_analisar_trilha_strict_preserva_par_somente_no_runtime(
    tmp_path: Path, monkeypatch,
):
    runtime = tmp_path / "runtime"
    legado = tmp_path / "legado-vazio"
    _preparar_pastas_analisar_trilha(monkeypatch, runtime, legado)
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    ffmpeg_path = _criar_par_ffmpeg(runtime)

    assert analisar_trilha.resolver_ffmpeg() == str(ffmpeg_path)


@pytest.mark.parametrize("variavel", ["DECUPA_FFMPEG", "DECUPA_FFMPEG_DIR"])
def test_analisar_trilha_strict_prioriza_par_privado_do_ambiente(
    variavel: str, tmp_path: Path, monkeypatch,
):
    runtime = tmp_path / "runtime"
    legado = tmp_path / "legado"
    ambiente = tmp_path / "ambiente"
    _preparar_pastas_analisar_trilha(monkeypatch, runtime, legado)
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    _criar_par_ffmpeg(runtime)
    ffmpeg_path = _criar_par_ffmpeg(ambiente)
    valor = ffmpeg_path if variavel == "DECUPA_FFMPEG" else ambiente
    monkeypatch.setenv(variavel, str(valor))

    assert analisar_trilha.resolver_ffmpeg() == str(ffmpeg_path)


def test_analisar_trilha_strict_nunca_usa_ffmpeg_do_sistema(
    tmp_path: Path, monkeypatch,
):
    runtime = tmp_path / "runtime-vazio"
    legado = tmp_path / "legado-vazio"
    sistema = _criar_executavel(tmp_path / "homebrew" / _nome_binario("ffmpeg"))
    _preparar_pastas_analisar_trilha(monkeypatch, runtime, legado)
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "1")
    chamadas_which = []

    def which(_nome):
        chamadas_which.append(_nome)
        return str(sistema)

    monkeypatch.setattr(analisar_trilha.shutil, "which", which)

    with pytest.raises(FileNotFoundError, match="privado") as erro:
        analisar_trilha.resolver_ffmpeg()
    assert chamadas_which == []
    assert str(runtime) in str(erro.value)
    assert str(legado) in str(erro.value)


def test_analisar_trilha_fora_do_strict_preserva_busca_no_legado(
    tmp_path: Path, monkeypatch,
):
    runtime = tmp_path / "runtime-vazio"
    legado = tmp_path / "legado"
    _preparar_pastas_analisar_trilha(monkeypatch, runtime, legado)
    monkeypatch.setenv("DECUPA_FFMPEG_STRICT", "0")
    ffmpeg_path = _criar_par_ffmpeg(legado)
    monkeypatch.setattr(
        analisar_trilha.shutil,
        "which",
        lambda _nome: pytest.fail("nao deveria chegar ao PATH"),
    )

    assert analisar_trilha.resolver_ffmpeg() == str(ffmpeg_path)
