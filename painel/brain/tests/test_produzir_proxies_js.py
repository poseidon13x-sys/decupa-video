# -*- coding: utf-8 -*-
"""Etapa 2 «Proxies» da aba «Produzir» — lado do PAINEL (fatia F4.2;
spec `docs/ux-produzir/SPEC-PRODUZIR.md` §2.2, §3.1, §4.2, §8 e §9).

O comportamento mora nos testes Node
(`extension-vibe/tests/produzir-proxies.test.js`). Aqui ficam os gates que só o
pytest segura: ES5 estrito, a cadeia de integração do módulo novo
(index4 · allowlist · mapa de estado), a prova de que o copy dos estados feios
continua vindo do MOTOR e a de que a etapa reusa as portas que já existem em vez
de abrir uma segunda implementação de proxy.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PROXIES = V4 / "produzir-proxies.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
LARGADA = V4 / "largada.js"
LARGADA_UI = V4 / "largada-ui.js"
PONTE = V4 / "ponte.js"
FLUXO = V4 / "fluxo.js"
CORRENTE = RAIZ / "brain" / "corrente.py"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def test_modulo_novo_e_es5_estrito():
    src = PROXIES.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(PROXIES)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-proxies.js" in html
    assert html.index("js/v4/produzir-brutos.js") < html.index("js/v4/produzir-proxies.js"), \
        "a etapa 2 consome o lote que a etapa 1 registra"
    assert html.index("js/v4/produzir-proxies.js") < html.index("js/v4/produzir-ui.js")
    assert html.index("js/v4/largada.js") < html.index("js/v4/produzir-proxies.js")
    assert html.index("js/v4/ponte.js") < html.index("js/v4/produzir-proxies.js")




def test_a_etapa_entra_pelo_mesmo_plugue_da_F4_1():
    src = PROXIES.read_text(encoding="utf-8")
    assert "VIBE.produzirEtapas.proxies" in src
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"


def test_o_copy_dos_estados_feios_continua_vindo_do_motor():
    """Estas frases nascem no motor e chegam prontas (largada.linhasRelatorio).
    Copiá-las pro painel é como elas passam a divergir em silêncio."""
    src = PROXIES.read_text(encoding="utf-8")
    for frase in ("aguardando o Media Encoder",
                  "metadado diferente do original",
                  "a cor da prévia pode variar um pouco"):
        assert frase not in src, "frase do motor duplicada no painel: %r" % frase
    largada = LARGADA.read_text(encoding="utf-8")
    for frase in ("aguardando o Media Encoder",
                  "servem para editar assim mesmo; a cor da prévia pode variar um pouco."):
        assert frase in largada, "o relatório dos proxies mudou de texto: %r" % frase
    assert "linhasRelatorio" in src, "a etapa consome o relatório em vez de reescrevê-lo"


def test_a_etapa_reusa_as_portas_que_ja_existem():
    src = PROXIES.read_text(encoding="utf-8")
    for porta in ("anexarProxiesDePares", "proxies/gerar.py", "presetsIngest",
                  "gerarLista", "mostrarNaPasta", "proxiesCamera"):
        assert porta in src, "porta real não usada: %s" % porta
    # nada de segunda implementação de transcodificação/casamento dentro do painel
    for proibido in ("ffmpeg", "attachProxy", "scale=", "-vf "):
        assert proibido not in src, "motor reimplementado no painel: %s" % proibido
    # e o rótulo do AME é o MESMO botão que já existe na Preparar
    fluxo = FLUXO.read_text(encoding="utf-8")
    assert "Enviar pendentes ao Media Encoder" in fluxo
    assert "Enviar pendentes ao Media Encoder" in src


def test_a_ponte_abriu_as_duas_portas_que_faltavam():
    """§6.3/§6.4: o vínculo por pares existia mas não era público, e a detecção
    de proxy de câmera não existia em lugar nenhum."""
    ponte = PONTE.read_text(encoding="utf-8")
    assert "anexarProxiesDePares: anexarProxiesDePares" in ponte, \
        "a tela de conferência precisa vincular pares avulsos"
    assert "proxiesCamera:" in ponte, "a porta da varredura entra no objeto corrente"
    assert "--proxies-camera" in ponte
    corrente = CORRENTE.read_text(encoding="utf-8")
    assert "--proxies-camera" in corrente, "quem chama o brain é a ponte"
    assert "proxies_camera" in corrente


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = PROXIES.read_text(encoding="utf-8")
    assert "rascunho" not in src.lower(), "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video"):
        assert termo not in src
    # pergunta e cards são os do protótipo ratificado (GATE F2)
    assert "De onde vêm os proxies?" in src
    for card in ("Gerar pelo DECUPA", "Da câmera", "Já tenho numa pasta"):
        assert card in src
    # R12 (o rótulo que mentiria)
    assert "vale para os próximos — não regera os proxies já feitos" in src
    # a promessa da conferência de pares
    assert "nada é vinculado sem você ver a lista de pares primeiro" in src


def test_os_textos_de_qualidade_sao_os_que_o_editor_ja_le_hoje():
    src = PROXIES.read_text(encoding="utf-8")
    ui = LARGADA_UI.read_text(encoding="utf-8")
    for frase in ("Compacto (H.264): gera mais rápido, ocupa menos e usa a placa de vídeo quando ela existe; pode responder pior ao navegar pelos cortes.",
                  "Edição fluida (ProRes): montagem mais fluida; no Windows é gerado só pelo processador (mais lento) e ocupa mais espaço."):
        assert frase in ui, "o texto de qualidade mudou na Preparar: %r" % frase
        assert frase in src, "a etapa 2 mostra o MESMO texto: %r" % frase


def test_a_etapa_nao_navega_nem_troca_de_modo():  # R13 / decisão 27
    src = PROXIES.read_text(encoding="utf-8")
    for proibido in ("trocarModo", "irAba", "irEstacao", "VIBE.nav"):
        assert proibido not in src, "R13: a etapa 2 não muda a tela do editor (%s)" % proibido


def test_a_etapa_2_nao_edita_o_estado_da_etapa_1():
    """Posse de arquivo: a F4.2 CONSOME o lote da F4.1 pela porta pública dela."""
    src = PROXIES.read_text(encoding="utf-8")
    assert "VIBE.produzirBrutos.dados" in src
    for proibido in ("produzirBrutos.escolherOrigem", "produzirBrutos.confirmar",
                     "produzirBrutos.trocarOrigem", "marcarEtapa(\"brutos\""):
        assert proibido not in src, "a etapa 2 mexeu na etapa 1: %s" % proibido
