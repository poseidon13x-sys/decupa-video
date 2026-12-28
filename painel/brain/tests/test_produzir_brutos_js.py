# -*- coding: utf-8 -*-
"""Etapa 1 «Brutos» da aba «Produzir» — lado do PAINEL (fatia F4.1;
spec `docs/ux-produzir/SPEC-PRODUZIR.md` §2.1, §3.1, §4.2, §8 e §9).

O comportamento mora nos testes Node (`extension-vibe/tests/produzir-brutos.test.js`).
Aqui ficam os gates que só o pytest segura: ES5 estrito (não há linter no repo),
a cadeia de integração do módulo novo (index4 · allowlist · mapa de estado), o
tamanho da costura na casca da F3 e — o mais importante — a prova de que o copy
dos estados feios continua vindo do MOTOR, não de uma frase nova copiada pro
painel.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
BRUTOS = V4 / "produzir-brutos.js"
PRODUZIR = V4 / "produzir.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
LARGADA = V4 / "largada.js"
PONTE = V4 / "ponte.js"
CORRENTE = RAIZ / "brain" / "corrente.py"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def test_modulo_novo_e_es5_estrito():
    src = BRUTOS.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(BRUTOS)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_depois_do_estado_e_antes_da_tela():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-brutos.js" in html
    assert html.index("js/v4/produzir.js") < html.index("js/v4/produzir-brutos.js")
    assert html.index("js/v4/produzir-brutos.js") < html.index("js/v4/produzir-ui.js")
    # a etapa REUSA os motores que já existem: eles carregam antes
    assert html.index("js/v4/largada.js") < html.index("js/v4/produzir-brutos.js")
    assert html.index("js/v4/ponte.js") < html.index("js/v4/produzir-brutos.js")




def test_a_costura_na_casca_da_F3_e_um_plugue_pequeno():
    """A F3 não tinha mecanismo de plug: ele nasce aqui, minúsculo, e serve
    para as fatias F4.2–F4.8 sem que cada uma reescreva a casca."""
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert "VIBE.produzirEtapas" in ui, "a casca delega o corpo da etapa ao módulo dono"
    assert "esta parte ainda está em construção" in ui, \
        "as etapas sem módulo continuam com o placeholder honesto da F3"
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"
    estado = PRODUZIR.read_text(encoding="utf-8")
    assert "marcarEtapa" in estado, "a etapa publica o próprio estado na linha (fonte única)"


def test_o_copy_dos_estados_feios_continua_vindo_do_motor():
    """Nenhuma dessas frases pode ser copiada pro painel: elas nascem no motor
    e chegam prontas (plano.estado.erro / largada.linhasRelatorio)."""
    src = BRUTOS.read_text(encoding="utf-8")
    do_motor = (
        "Espaço insuficiente no destino",
        "MANTENHA o cartão até resolver",
        "o cartão pode ser esvaziado com segurança",
        "Divergente: ",
        "Marque Backup antes de processar um cartão",
    )
    for frase in do_motor:
        assert frase not in src, "frase do motor duplicada no painel: %r" % frase
    # e as fontes reais seguem vivas, com o texto que a etapa mostra
    corrente = CORRENTE.read_text(encoding="utf-8")
    assert "Espaço insuficiente no destino" in corrente
    largada = LARGADA.read_text(encoding="utf-8")
    for frase in ("MANTENHA o cartão até resolver", "o cartão pode ser esvaziado com segurança",
                  "Divergente: ", "Não chegou ao destino: ", "Nome já ocupado: "):
        assert frase in largada, "o relatório do backup mudou de texto: %r" % frase
    # a etapa consome o relatório em vez de reescrevê-lo
    assert "linhasRelatorio" in src


def test_a_etapa_reusa_as_portas_que_ja_existem():
    src = BRUTOS.read_text(encoding="utf-8")
    for porta in ("montarPlano", "validar", "progressoDoPlano", "indicesMarcados",
                  "corrente.disparar", "corrente.listarOrigem", "mostrarNaPasta"):
        assert porta in src, "porta real não usada: %s" % porta
    # nada de segunda implementação de cópia/conferência dentro do painel
    for proibido in ("copiar_verificado", "sha256", "hash_arquivo"):
        assert proibido not in src


def test_reconferir_do_manifesto_deixa_de_ser_orfa():
    """Decisão 26.b: o motor existia e nenhuma UI o disparava (§6.1 da spec)."""
    corrente = CORRENTE.read_text(encoding="utf-8")
    assert "--reconferir" in corrente
    assert "reconferir_do_manifesto" in corrente
    ponte = PONTE.read_text(encoding="utf-8")
    assert "--reconferir" in ponte, "a ponte é quem chama o brain"
    assert "reconferir:" in ponte, "a porta entra no objeto corrente da ponte"
    src = BRUTOS.read_text(encoding="utf-8")
    assert "Conferir o backup de novo" in src
    assert "corrente.reconferir" in src


def test_a_etapa_nao_navega_nem_troca_de_modo(  # R13 / decisão 27
):
    src = BRUTOS.read_text(encoding="utf-8")
    for proibido in ("trocarModo", "irAba", "irEstacao", "dispararOrigemProjeto"):
        assert proibido not in src, "R13: a etapa 1 não muda a tela do editor (%s)" % proibido


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = BRUTOS.read_text(encoding="utf-8")
    assert "rascunho" not in src.lower(), "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video"):
        assert termo not in src
    # A embalagem fala da ação real; backup é somente uma opção da importação.
    assert "IMPORTAR VÍDEOS" in src
    assert "Importa os vídeos que você irá usar com o plugin." in src
    assert "O que você deseja fazer?" in src
    for card in ("Copiar de cartão ou pasta", "Pasta já no computador",
                 "Bin já no Premiere"):
        assert card in src
    assert re.search(r"sem cópia nem backup — o material já está no lugar", src)


def test_bin_do_premiere_e_escolhida_explicitamente_nesta_etapa():
    src = BRUTOS.read_text(encoding="utf-8")
    assert ".listarBins(" in src, "a própria etapa precisa listar bins reais"
    assert "function escolherBin(" in src
    assert "binNodeId" in src and "binNome" in src and "binCaminho" in src
    assert "Escolha uma bin com vídeos" in src
