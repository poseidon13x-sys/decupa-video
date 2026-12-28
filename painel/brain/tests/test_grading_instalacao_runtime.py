import json
import re
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]

# Scripts do instalador (Lote F, dieta do instalador): o motor de retry de
# componentes remotos é persistido DENTRO do produto instalado em
# release-metadata/installer/ (installer/commercial.py::RETRY_ENGINE_FILES e
# RETRY_ENGINE_RELATIVE_DIR), porque o pacote original pode não existir mais
# no disco do cliente quando o retry é clicado. No REPO, porém, esses arquivos
# são rastreados em installer/ (não em brain/). O painel chama commercial.py
# via ponte.js::buscarComponentesRemotos; remote_download.py viaja junto porque
# commercial.py o importa de forma relativa (modo script solto do NSIS).
INSTALLER_SCRIPTS = {"commercial.py", "remote_download.py"}






# ---------------------------------------------------------------- G3
# O instalador PULAVA o registro quando o Premiere estava aberto (so dois avisos
# amarelos no meio da tela) e mesmo assim terminava "PRONTO!". Era a causa
# numero um do "reinstalei e perdi o look". Agora ele registra do mesmo jeito --
# a escrita e segura e idempotente, com backup ao lado -- e, se o Premiere
# estava aberto, a ULTIMA linha diz o que falta.










def test_funcoes_pos_aplicacao_existem_no_runtime_canonico():
    js = (RAIZ / "extension-vibe/js/v4/grading.js").read_text(encoding="utf-8")
    jsx = (RAIZ / "jsx/grading.jsx").read_text(encoding="utf-8")
    for funcao in ("gradingPreencherFinal", "gradingConfirmar", "gradingReverter"):
        assert f'evalJsx("{funcao}"' in js
        assert f"function {funcao}(" in jsx


def test_todas_as_chamadas_jsx_literais_tem_export_no_runtime_canonico():
    js = "\n".join(
        arquivo.read_text(encoding="utf-8-sig")
        for arquivo in (RAIZ / "extension-vibe/js/v4").glob("*.js")
    )
    jsx = "\n".join(
        arquivo.read_text(encoding="utf-8-sig")
        for arquivo in (RAIZ / "jsx").glob("*.jsx")
    )
    chamadas = set(
        re.findall(r'\bevalJsx\(\s*["\']([A-Za-z_$][\w$]*)["\']', js)
    )
    assert len(chamadas) >= 80, "a varredura deixou de enxergar as chamadas da ponte"

    ausentes = []
    for nome in sorted(chamadas):
        definicoes = (
            rf"\bfunction\s+{re.escape(nome)}\s*\(",
            rf"\$\.global\.{re.escape(nome)}\s*=\s*function\b",
            rf"\$\.global\[[\"']{re.escape(nome)}[\"']\]\s*=\s*function\b",
        )
        if not any(re.search(padrao, jsx) for padrao in definicoes):
            ausentes.append(nome)
    assert ausentes == []


def test_scripts_de_boot_do_index4_existem_no_painel():
    painel = RAIZ / "extension-vibe"
    html = (painel / "index4.html").read_text(encoding="utf-8-sig")
    scripts = re.findall(r'<script\s+src=["\']([^"\']+)["\']', html)
    assert len(scripts) >= 40, "a varredura deixou de enxergar o boot real do painel"
    assert [src for src in scripts if not (painel / src).is_file()] == []


def test_scripts_python_literais_chamados_pelo_painel_existem_no_brain():
    caminhos = set()
    for arquivo in (RAIZ / "extension-vibe/js/v4").glob("*.js"):
        js = arquivo.read_text(encoding="utf-8-sig")
        caminhos.update(
            caminho.lstrip("/")
            for caminho in re.findall(r'["\'](/?[A-Za-z0-9_.\-/]+\.py)["\']', js)
        )
    assert len(caminhos) >= 20, "a varredura deixou de enxergar os CLIs do painel"

    ausentes = []
    for caminho in sorted(caminhos):
        # Scripts do instalador resolvem contra installer/ do repo; qualquer
        # OUTRO literal .py continua sendo exigido em brain/ (varredura geral).
        diretorio = "installer" if caminho in INSTALLER_SCRIPTS else "brain"
        if not (RAIZ / diretorio / caminho).is_file():
            ausentes.append(caminho)
    assert ausentes == []




# ---------------------------------------------------------------- G4: --json
# O painel precisa saber SE deu certo para escolher a frase que o editor le.
# A saida humana de hoje ("3 looks instalados em 26.0") nao serve: o `.ps1`
# depende dela, e o painel precisa de algo que ele consiga ler sem adivinhar.
def _prfpset_de_mentira(tmp_path):
    alvo = tmp_path / "Profile-teste" / "Effect Presets and Custom Items.prfpset"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text(
        '<?xml version="1.0"?>\n<PremiereData Version="3">\n'
        '<BinTreeItem ObjectID="10" ClassID="a">\n'
        "<HandlerEffects.EffectItemTree.PresetsBin>1"
        "</HandlerEffects.EffectItemTree.PresetsBin>\n"
        "\t<Items>\n"
        '\t\t<Item Index="0" ObjectRef="20"/>\n'
        "\t</Items>\n"
        "</BinTreeItem>\n"
        "</PremiereData>\n",
        encoding="utf-8",
    )
    return alvo


def _cube(pasta, nome):
    pasta.mkdir(parents=True, exist_ok=True)
    arquivo = pasta / (nome + ".cube")
    arquivo.write_bytes(b"LUT_3D_SIZE 2\r\n" + b"0 0 0\r\n" * 8)
    return arquivo


def test_registrador_responde_em_json_quando_o_painel_pergunta(tmp_path, monkeypatch, capsys):
    from brain.cor import grading_presets

    alvo = _prfpset_de_mentira(tmp_path)
    pasta = tmp_path / "luts"
    _cube(pasta, "meu-look")
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [alvo])

    codigo = grading_presets.main(["--instalar", "--pasta", str(pasta), "--json"])
    saida = json.loads(capsys.readouterr().out)

    assert codigo == 0
    assert saida["ok"] is True
    assert saida["escreveu"] == ["DECUPA.VIDEO - meu-look"]
    assert saida["precisaElevacao"] is False
    assert saida["alvo"].endswith(".prfpset")
    assert saida["erros"] == []
    assert len(saida["alvos"]) == 1


def test_registrador_em_json_conta_a_falha_sem_travar_o_painel(tmp_path, monkeypatch, capsys):
    from brain.cor import grading_presets

    pasta = tmp_path / "luts"
    _cube(pasta, "meu-look")
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [])

    codigo = grading_presets.main(["--instalar", "--pasta", str(pasta), "--json"])
    saida = json.loads(capsys.readouterr().out)

    assert codigo != 0
    assert saida["ok"] is False
    assert saida["erros"], "falha sem motivo nao vira frase leiga no painel"
    assert saida["escreveu"] == []


def test_registrador_sem_json_mantem_a_saida_humana_do_instalador(tmp_path, monkeypatch, capsys):
    from brain.cor import grading_presets

    alvo = _prfpset_de_mentira(tmp_path)
    pasta = tmp_path / "luts"
    _cube(pasta, "meu-look")
    monkeypatch.setattr(grading_presets, "_pastas_premiere", lambda locales=None: [alvo])

    assert grading_presets.main(["--instalar", "--pasta", str(pasta)]) == 0
    texto = capsys.readouterr().out
    assert "reinicie o Premiere" in texto
    assert not texto.lstrip().startswith("{"), "o `.ps1` le a saida humana de hoje"


# ---------------------------------------------------------------- G4' (26/08)


def test_registrador_escreve_no_arquivo_de_fabrica_e_nao_no_do_usuario():
    fonte = (RAIZ / "brain/cor/grading_presets.py").read_text(encoding="utf-8")
    assert "LocalizedPresets/*/Effect Presets/Lumetri Presets.prfpset" in fonte
    assert "_pasta_usuario_ignorada" in fonte, "o no-op explicado tem que continuar lá"
    # a docstring mentia: dizia preferir o arquivo do usuário
    assert "Preferimos o arquivo de presets DO USUARIO" not in fonte
    assert "NAO alimenta" in fonte and "getAllLumetriPresetsList" in fonte
    assert "26/08/2026" in fonte, "a evidência ao vivo fica junto da decisão"
