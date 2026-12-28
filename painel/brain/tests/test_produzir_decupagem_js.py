# -*- coding: utf-8 -*-
"""Etapa 3 «Decupagem» da aba «Produzir» — lado do PAINEL (fatia F4.3;
spec `docs/ux-produzir/SPEC-PRODUZIR.md` §2.3, §3.1, §3.4, §4.2, §8 e §9).

O comportamento mora nos testes Node
(`extension-vibe/tests/produzir-decupagem.test.js`). Aqui ficam os gates que só
o pytest segura: ES5 estrito, a cadeia de integração do módulo novo
(index4 · allowlist · mapa de estado), a prova de que o copy dos estados feios
continua vindo do MOTOR e a de que a etapa reusa as portas que já existem em vez
de abrir uma segunda implementação de decupagem.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
DECUP = V4 / "produzir-decupagem.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
LARGADA = V4 / "largada.js"
PONTE = V4 / "ponte.js"
CORRENTE = RAIZ / "brain" / "corrente.py"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def test_modulo_novo_e_es5_estrito():
    src = DECUP.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(DECUP)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-decupagem.js" in html
    assert html.index("js/v4/produzir-brutos.js") < html.index("js/v4/produzir-decupagem.js"), \
        "a etapa 3 consome o lote que a etapa 1 registra"
    assert html.index("js/v4/produzir-proxies.js") < html.index("js/v4/produzir-decupagem.js"), \
        "a etapa 3 consome a cobertura de proxies da etapa 2 (§3.4)"
    assert html.index("js/v4/produzir-decupagem.js") < html.index("js/v4/produzir-ui.js")
    assert html.index("js/v4/largada.js") < html.index("js/v4/produzir-decupagem.js")
    assert html.index("js/v4/ponte.js") < html.index("js/v4/produzir-decupagem.js")




def test_a_etapa_entra_pelo_mesmo_plugue_das_fatias_anteriores():
    src = DECUP.read_text(encoding="utf-8")
    assert "VIBE.produzirEtapas.decupagem" in src
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"


def test_o_copy_dos_estados_feios_continua_vindo_do_motor():
    """Estas frases nascem no motor (largada.validar / largada.estadoEtapa /
    corrente.py) e chegam prontas. Copiá-las pro painel é como elas passam a
    divergir em silêncio."""
    src = DECUP.read_text(encoding="utf-8")
    for frase in ("precisa de proxies: marque Gerar proxies",
                  "precisa do componente Narrativa",
                  "encheria o acervo de takes de gente falando",
                  "Analisar movimento neles também"):
        assert frase not in src, "frase do motor duplicada no painel: %r" % frase
    largada = LARGADA.read_text(encoding="utf-8")
    for frase in ("A decupagem de movimento precisa de proxies: marque PROXY.",
                  "A decupagem de fala precisa do componente Narrativa: "
                  "baixe em Ajustes ▸ Componentes remotos.",
                  "Analisar movimento neles também"):
        assert frase in largada, "o copy real do motor mudou: %r" % frase
    assert "validar" in src, "a recusa é a MESMA do motor, não uma segunda regra"
    assert "estadoEtapa" in src, "os três terminais da etapa vêm do largada.estadoEtapa"
    corrente = CORRENTE.read_text(encoding="utf-8")
    assert "encheria o acervo de takes de gente falando" in corrente


def test_a_etapa_reusa_as_portas_que_ja_existem():
    src = DECUP.read_text(encoding="utf-8")
    for porta in ("montarPlano", "corrente.disparar", "retomar",
                  "movimentoNasFalas", "importarXmls", "ativarSeq",
                  "progressoDoPlano"):
        assert porta in src, "porta real não usada: %s" % porta
    # nada de segunda implementação de decupagem/transcrição dentro do painel
    for proibido in ("decupar_pipeline", "pipeline_narrativa", "whisper", "ffmpeg"):
        assert proibido not in src, "motor reimplementado no painel: %s" % proibido
    ponte = PONTE.read_text(encoding="utf-8")
    assert "importarXmls: prepImportarXmls" in ponte
    assert "ativarSeq: ativarSeq" in ponte
    assert "movimentoNasFalas: correnteMovimentoNasFalas" in ponte


def test_o_plano_da_corrente_e_o_contrato_da_fala_por_lista():
    """§2.3: fala por lista de arquivos é `fala.modo="selecao"` +
    `fala.arquivos` — o ramo que o motor já entende (corrente.py:_itens_fala)."""
    src = DECUP.read_text(encoding="utf-8")
    assert "falaModo" in src and "selecao" in src
    assert "falaArquivos" in src
    corrente = CORRENTE.read_text(encoding="utf-8")
    assert "_itens_fala" in corrente
    assert 'fala.get("modo") != "selecao"' in corrente


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = DECUP.read_text(encoding="utf-8")
    assert "rascunho" not in src.lower(), "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video"):
        assert termo not in src
    # correção 21/ago: o Manual separa os dois elos sem acoplar Fala a proxy
    assert "O que você quer decupar agora?" in src
    assert "Quais takes têm fala?" in src
    for card in ("Só fala", "Só movimento", "Movimento + fala",
                 "Eu aponto quais são", "Detectar em tudo (automático)"):
        assert card in src
    assert "não precisa de proxy" in src
    assert "RECOMENDADO" in src
    # R12 (o rótulo que mentiria)
    assert "vale pra próxima rodada" in src


def test_a_etapa_nao_navega_nem_troca_de_modo():  # R13 / decisão 27
    src = DECUP.read_text(encoding="utf-8")
    for proibido in ("trocarModo", "irAba", "irEstacao", "VIBE.nav"):
        assert proibido not in src, "R13: a etapa 3 não muda a tela do editor (%s)" % proibido


def test_a_etapa_3_nao_edita_o_estado_das_etapas_1_e_2():
    """Posse de arquivo: a F4.3 CONSOME o lote da F4.1 e a cobertura da F4.2
    pelas portas públicas delas."""
    src = DECUP.read_text(encoding="utf-8")
    assert "VIBE.produzirBrutos.dados" in src
    assert "VIBE.produzirProxies.dados" in src
    for proibido in ("produzirBrutos.confirmar", "produzirBrutos.trocarOrigem",
                     "produzirProxies.responder", "produzirProxies.gerar",
                     'marcarEtapa("brutos"', 'marcarEtapa("proxies"'):
        assert proibido not in src, "a etapa 3 mexeu na vizinha: %s" % proibido


def test_p13_importa_sem_roubar_o_foco():
    """O XML entra pela porta que NÃO ativa a sequência; abrir é gesto do
    editor, num botão com nome."""
    src = DECUP.read_text(encoding="utf-8")
    assert "importarXmls" in src
    assert "importarXml(" not in src, "importarXml(xml, true) roubaria o foco do editor"
    assert "Abrir a sequência de decupados" in src
