# -*- coding: utf-8 -*-
"""Etapa 7 «Resumo do evento» da aba «Produzir» — lado do PAINEL (fatia F4.7;
spec `docs/ux-produzir/SPEC-PRODUZIR.md` §2.7, §3.1, §3.4, §4.2 e §5 item 33;
`FEATURE-RESUMO-EVENTO.md` §9 EMENDADO e §7.5; DECISOES decisão 26.d e 27).

O comportamento mora nos testes Node (`extension-vibe/tests/produzir-resumo.test.js`
e `takes-resumo-estados.test.js`). Aqui ficam os gates que só o pytest segura:
ES5 estrito, a cadeia de integração (index4 · allowlist · mapa de estado), as
ÂNCORAS do desenho «plugue magro sobre o motor» — o CLI continua com UM call
site, dentro de `takes-resumo.js`; a etapa fala só pelas portas novas; a
identidade de take tem UM dono de cada lado — e as proibições que mantêm a
etapa magra (sem disco, sem memória nova, sem navegação além do ponteiro).
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MOD = V4 / "produzir-resumo.js"
TAKES_RESUMO = V4 / "takes-resumo.js"
CLI = RAIZ / "brain" / "resumo_evento_cli.py"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def _fonte():
    return MOD.read_text(encoding="utf-8")


def test_modulo_novo_e_es5_estrito():
    src = _fonte()
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-resumo.js" in html
    assert html.index("js/v4/takes-resumo.js") < html.index("js/v4/produzir-resumo.js"), \
        "a etapa 7 consome o motor do takes-resumo — ele carrega antes"
    assert html.index("js/v4/produzir-fala.js") < html.index("js/v4/produzir-resumo.js"), \
        "a etapa 7 entra depois da 6, na ordem da linha"
    assert html.index("js/v4/produzir-resumo.js") < html.index("js/v4/produzir-ui.js")




def test_o_motor_continua_no_takes_resumo_com_um_call_site():
    """A espinha da fatia: a etapa é um plugue MAGRO. O CLI é chamado de UM
    lugar (o motor de `takes-resumo.js`) — a etapa nunca abre um segundo
    caminho pro Python nem pro disco do resumo."""
    motor = TAKES_RESUMO.read_text(encoding="utf-8")
    assert motor.count("rodarPython(") == 1, \
        "o motor só é chamado de um lugar — o pin da sub-aba continua valendo"
    assert "resumo_evento_cli.py" in motor
    src = _fonte()
    assert "resumo_evento_cli" not in src, \
        "o literal do CLI mora SÓ no takes-resumo (é o motor, não a etapa)"
    for proibido in ("rodarPython", "readFileSync", "env.fs", "VIBE.env",
                     "salvarMemoria", "evalJsx", "existsSync"):
        assert proibido not in src, \
            "a etapa abriu um segundo caminho pro motor/disco: %s" % proibido


def test_as_portas_novas_do_motor_existem_e_a_etapa_usa_so_elas():
    motor = TAKES_RESUMO.read_text(encoding="utf-8")
    for porta in ("gerar: gerar,", "cancelar: cancelar,", "geracao: geracao,",
                  "assinarGeracao: assinarGeracao,", "takesNoDisco: takesNoDisco,",
                  "abrirNoResumo: abrirNoResumo"):
        assert porta in motor, "a porta da etapa sumiu do motor: %s" % porta
    src = _fonte()
    for uso in (".gerar(", ".cancelar(", ".geracao(", ".assinarGeracao(",
                ".takesNoDisco(", ".abrirNoResumo("):
        assert uso in src, "a etapa deixou de usar a porta %s" % uso
    assert "takesResumo" in src


def test_a_identidade_do_take_tem_um_dono_de_cada_lado():
    """`"%s@%.1f"` no CLI ≡ `toFixed(1)` no painel — e a etapa não abre uma
    terceira grafia: quem conta os novos é o takes-resumo."""
    cli = CLI.read_text(encoding="utf-8")
    assert '"%s@%.1f"' in cli
    motor = TAKES_RESUMO.read_text(encoding="utf-8")
    assert ".toFixed(1)" in motor
    src = _fonte()
    assert "toFixed" not in src, "a identidade do take tem UM dono no painel"
    assert "novosDesde" in src, "a conta de novos é do motor, não uma cópia local"


def test_a_etapa_nao_dispara_sozinha():
    """Decisão 26.d: geração só por clique. iniciar() lê e publica — nada de
    gerar por conta própria, nada de escutar evento de decupagem."""
    src = _fonte()
    assert "decupagemAtualizada" not in src
    bloco = src[src.index("function iniciar("):src.index("function parar(")]
    assert "gerar(" not in bloco, "iniciar() disparou geração sozinho (26.d)"


def test_a_unica_navegacao_e_o_ponteiro_pra_takes():
    """O resultado mora na aba Takes de verdade (§2.7): «ver na aba Takes» é a
    ÚNICA navegação — e cai na sub-aba certa via abrirNoResumo()."""
    src = _fonte()
    assert 'VIBE.nav.irAba("takes")' in src
    assert src.count("irAba(") == 1, "navegação além do ponteiro pra Takes"
    for proibido in ("irEstacao", "trocarModo", "montarAba", "VIBE.estado",
                     "VIBE.estacoes"):
        assert proibido not in src, "a etapa 7 não muda a tela do editor (%s)" % proibido
    # o atalho do estado vazio é movimento DENTRO da linha, não navegação
    assert 'VIBE.produzir.abrirEtapa("decup")' in src


def test_a_etapa_7_nao_edita_o_estado_das_vizinhas():
    src = _fonte()
    for proibido in ('marcarEtapa("brutos"', 'marcarEtapa("proxies"',
                     'marcarEtapa("decup"', 'marcarEtapa("musica"',
                     'marcarEtapa("estilo"', 'marcarEtapa("fala"',
                     'marcarEtapa("ideia"', "produzirBrutos.", "produzirProxies.",
                     "produzirDecupagem.", "produzirMusica.", "produzirEstilo.",
                     "produzirFala."):
        assert proibido not in src, "a etapa 7 mexeu na vizinha: %s" % proibido
    assert 'marcarEtapa("resumo"' in src


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = _fonte()
    assert "rascunho" not in src.lower(), "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video", "Editor"):
        assert termo not in src
    # A copy da tabela da §2.7, pinada (gramática da decisão 20).
    # Duas frases foram trocadas de propósito na rodada de 25-26/ago e o pino
    # acompanhou: «Gerar resumo do evento» -> «Gerar resumo deste acervo»
    # (o botão passou a dizer sobre O QUE ele resume) e «regerar» ->
    # «refazer resumo» (verbo leigo no lugar do técnico).
    for copy in ("Ainda não há takes decupados.",
                 "O resumo nasce da decupagem — quando ela rodar, ele aparece aqui.",
                 "ir para a Decupagem",
                 "Gerar resumo deste acervo",
                 "takes já decupados",
                 "leva ~1 min",
                 "custa menos de 5 centavos",
                 "cancelar",
                 "Resumo do evento pronto",
                 "pronto · o texto mora na aba Takes",
                 "ver na aba Takes",
                 "refazer resumo",
                 "ok assim",
                 "desde este resumo",
                 "desde o resumo",
                 "O resumo usa a mesma IA do Diretor e precisa da chave " +
                 "OPENROUTER_API_KEY.",
                 "abrir Ajustes",
                 "tentar de novo",
                 "O resumo anterior continua inteiro na aba Takes"):
        assert copy in src, "copy da §2.7 perdido: %s" % copy
