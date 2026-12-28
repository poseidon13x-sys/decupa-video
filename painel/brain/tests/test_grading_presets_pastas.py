"""Onde o Grading procura o `Lumetri Presets.prfpset` de cada Premiere.

No macOS os presets NAO ficam ao lado da pasta do Premiere: eles moram DENTRO
do bundle `.app`, em `Contents/Resources/LocalizedPresets/...` (medido num Mac
em 17/08/2026). Sem descer no bundle, `--instalar` responde "nenhuma instalacao
do Premiere encontrada" numa maquina que tem o Premiere instalado.

As duas raizes do modulo sao fixas (`C:/Program Files/Adobe` e `/Applications`);
o teste troca so elas por pastas de mentira, para nunca enxergar o Premiere real
da bancada.
"""
from pathlib import Path

from brain.cor import grading_presets

ARQUIVO = "Effect Presets/Lumetri Presets.prfpset"


def _prfpset(base: Path, relativo: str) -> Path:
    alvo = base / relativo
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text("<PremiereData></PremiereData>", encoding="utf-8")
    return alvo


def _raizes_de_mentira(monkeypatch, windows: Path, mac: Path) -> None:
    real = grading_presets.Path
    home = windows.parent / "UserHome"
    home.mkdir(exist_ok=True)
    mapa = {"~": home, "C:/Program Files/Adobe": windows, "/Applications": mac}
    monkeypatch.setattr(
        grading_presets, "Path", lambda alvo="": mapa.get(str(alvo)) or real(alvo)
    )


def test_mac_acha_os_presets_dentro_do_bundle_app(tmp_path, monkeypatch):
    windows = tmp_path / "Adobe"
    windows.mkdir()
    mac = tmp_path / "Applications"
    alvo = _prfpset(
        mac,
        "Adobe Premiere Pro 2026/Adobe Premiere Pro 2026.app/Contents/Resources"
        "/LocalizedPresets/pt_BR/" + ARQUIVO,
    )
    _raizes_de_mentira(monkeypatch, windows, mac)

    assert grading_presets._pastas_premiere() == [alvo]


def test_windows_continua_achando_o_arquivo_ao_lado_do_premiere(tmp_path, monkeypatch):
    windows = tmp_path / "Adobe"
    mac = tmp_path / "Applications"
    mac.mkdir()
    alvo = _prfpset(
        windows, "Adobe Premiere Pro 2026/LocalizedPresets/en_US/" + ARQUIVO
    )
    _raizes_de_mentira(monkeypatch, windows, mac)

    assert grading_presets._pastas_premiere() == [alvo]


# ---------------------------------------------------------------- G4' (26/08)
# Medido ao vivo: o `Effect Presets and Custom Items.prfpset` do USUARIO nao
# alimenta getAllLumetriPresetsList() -- os 3 presets ficaram la, o Premiere foi
# reaberto sem reescrever o arquivo, e a lista voltou com 325 nomes e 0 DECUPA.
# Escrever ali era dizer "registrado" sem estar na lista. O alvo agora e so o de
# FABRICA, por locale.
def test_o_arquivo_do_usuario_nao_e_mais_alvo(tmp_path, monkeypatch):
    windows = tmp_path / "Adobe"
    mac = tmp_path / "Applications"
    mac.mkdir()
    fabrica = _prfpset(
        windows, "Adobe Premiere Pro 2026/LocalizedPresets/pt_BR/" + ARQUIVO
    )
    _raizes_de_mentira(monkeypatch, windows, mac)
    usuario = (windows.parent / "UserHome" / "Documents/Adobe/Premiere Pro"
               / "26.0" / "Profile-teste" / "Effect Presets and Custom Items.prfpset")
    usuario.parent.mkdir(parents=True, exist_ok=True)
    usuario.write_text("<PremiereData></PremiereData>", encoding="utf-8")

    alvos = grading_presets._pastas_premiere()

    assert alvos == [fabrica]
    assert usuario not in alvos, "o arquivo do usuario nao entra na lista do Premiere"
    assert grading_presets._pasta_usuario_ignorada() == []


def test_locale_escolhe_qual_arquivo_de_fabrica_recebe(tmp_path, monkeypatch):
    windows = tmp_path / "Adobe"
    mac = tmp_path / "Applications"
    mac.mkdir()
    pt = _prfpset(windows, "Adobe Premiere Pro 2026/LocalizedPresets/pt_BR/" + ARQUIVO)
    en = _prfpset(windows, "Adobe Premiere Pro 2026/LocalizedPresets/en_US/" + ARQUIVO)
    _prfpset(windows, "Adobe Premiere Pro 2026/LocalizedPresets/ja_JP/" + ARQUIVO)
    _raizes_de_mentira(monkeypatch, windows, mac)

    # o painel sabe o locale do Premiere ($.locale) e manda: 24 MB por arquivo,
    # reescrever os dez presentes seria caro a toa
    assert grading_presets._pastas_premiere(["pt_BR"]) == [pt]
    assert sorted(grading_presets._pastas_premiere()) == sorted([en, pt]), "padrao = pt_BR + en_US"
    assert grading_presets._locale_do_caminho(pt) == "pt_BR"


def test_locale_inexistente_nao_deixa_a_maquina_sem_look(tmp_path, monkeypatch):
    windows = tmp_path / "Adobe"
    mac = tmp_path / "Applications"
    mac.mkdir()
    so_espanhol = _prfpset(
        windows, "Adobe Premiere Pro 2026/LocalizedPresets/es_ES/" + ARQUIVO
    )
    _raizes_de_mentira(monkeypatch, windows, mac)

    assert grading_presets._pastas_premiere(["pt_BR"]) == [so_espanhol]


def test_precisa_elevacao_nao_escreve_um_byte(tmp_path):
    alvo = tmp_path / "Lumetri Presets.prfpset"
    alvo.write_text("<PremiereData></PremiereData>", encoding="utf-8")
    antes = alvo.read_bytes()

    assert grading_presets.precisa_elevacao(alvo) is False
    assert alvo.read_bytes() == antes, "a sonda de permissao nao pode tocar no arquivo"


def test_primeira_escrita_guarda_backup_ao_lado_e_nao_o_sobrescreve(tmp_path):
    alvo = tmp_path / "Lumetri Presets.prfpset"
    alvo.write_text("fabrica", encoding="utf-8")

    grading_presets._escrever(alvo, "primeira instalacao")
    grading_presets._escrever(alvo, "segundo reparo")

    backup = alvo.with_suffix(alvo.suffix + ".vibe-backup")
    assert backup.read_text(encoding="utf-8") == "fabrica"
    assert alvo.read_text(encoding="utf-8") == "segundo reparo"


def test_sem_permissao_o_registrador_avisa_em_vez_de_mentir(tmp_path, monkeypatch, capsys):
    import json as _json

    alvo = tmp_path / "Lumetri Presets.prfpset"
    alvo.write_text("<PremiereData></PremiereData>", encoding="utf-8")
    pasta = tmp_path / "luts"
    pasta.mkdir()
    (pasta / "meu-look.cube").write_bytes(b"LUT_3D_SIZE 2\r\n")
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [alvo])
    monkeypatch.setattr(grading_presets, "precisa_elevacao", lambda _alvo: True)
    saida_json = tmp_path / "resposta.json"

    codigo = grading_presets.main(
        ["--instalar", "--pasta", str(pasta), "--json", "--saida", str(saida_json)]
    )
    dados = _json.loads(capsys.readouterr().out)

    assert codigo == grading_presets.ELEVACAO
    assert dados["ok"] is False
    assert dados["precisaElevacao"] is True
    assert dados["escreveu"] == []
    # --saida existe porque a rodada elevada nasce noutro console e o stdout dela
    # nao volta para quem chamou
    assert _json.loads(saida_json.read_text(encoding="utf-8")) == dados
