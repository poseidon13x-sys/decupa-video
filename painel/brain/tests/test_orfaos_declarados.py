"""Órfãos CARREGADOS do cutover F6 (B1/B2) — a lista que o dono tem de ver.

Regra da casa, escrita ANTES de qualquer apagão: **nada é deletado sem o dono
ver a lista**. Os três módulos declarados aqui continuam CARREGADOS pelo
`index4.html` e continuam com partes VIVAS; o que morreu neles foi a
SUPERFÍCIE — a tela que tinha host antes da barra plana «Produzir · Takes ·
Livre».

Este arquivo é a tranca dos DOIS lados:

* a lista **não cresce em silêncio** — superfície nova sem host nenhum, ou
  âncora escrita num arquivo fora do registro, cai aqui;
* a lista **não encolhe em silêncio** — um órfão declarado que reencontra
  host cai aqui também: religar uma tela morta é decisão do dono, nunca
  efeito colateral de outra fatia.

Quem passar por aqui pra mudar um número: o número não é a verdade, é o
retrato dela. Confira no código primeiro, e só então mexa no registro.
"""

from __future__ import annotations

import re
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
INDEX4 = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")

ANCORA = "ÓRFÃO CARREGADO desde o cutover F6"

# ---------------------------------------------------------------- o registro
# Um verbete por órfão. Os campos são o que o dono lê no roteiro de aceite:
#   morreu            → os símbolos que perderam host (a superfície morta)
#   hosts_restantes   → onde esses símbolos AINDA são citados na v4, e quantas
#                       vezes. Cada citação restante é, ela própria, código sem
#                       porta (o comentário diz de quem é a porta morta).
#   raiz_morta        → a estação legada que era o único caminho até ali
#   mortos_internos   → funções do próprio arquivo que ficaram inalcançáveis
#                       (contagem 1 = só a definição; 2 = alguém religou)
#   vivo              → o que do MESMO arquivo continua sendo chamado de fora
#   substituto        → onde o editor faz hoje o que essa tela fazia
ORFAOS = {
    "som-ui.js": {
        "morreu": ["VIBE.somUI.render"],
        "hosts_restantes": {},
        "raiz_morta": "",
        "mortos_internos": {},
        "vivo": [],
        "substituto": ["produzir-musica.js"],
    },
    "briefing-ui.js": {
        # `el()` é o ÚNICO jeito de criar o host do cartão; sem chamador, o
        # cartão/chip/resumo não têm onde nascer. `render()` sobrevive como
        # no-op (limpa um host que ninguém monta) — por isso ele NÃO entra
        # como símbolo morto: o que morreu foi a porta, não a função.
        "morreu": ["VIBE.briefingUI.el"],
        "hosts_restantes": {},
        "raiz_morta": "",
        "mortos_internos": {"montarCartao": 1, "montarChip": 1, "montarResumo": 1},
        "vivo": [
            "VIBE.briefingUI.perguntaMusica",
            "VIBE.briefingUI.perguntaFalas",
            "VIBE.briefingUI.projetoPronto",
        ],
        "substituto": ["produzir-resumo.js"],
    },
    "largada-ui.js": {
        # `render()` ainda é citado — mas só por `fluxo.js::renderPreparacao`,
        # que mora dentro de `VIBE.estacoes.comecar`, e o nav.js não hospeda
        # mais essa estação. Citação restante = código sem porta, não host.
        "morreu": ["VIBE.largadaUI.render"],
        "hosts_restantes": {"fluxo.js": 2},
        "raiz_morta": "comecar",
        "mortos_internos": {},
        "vivo": [
            "VIBE.largadaUI.nomeDaPasta",
            "VIBE.largadaUI.narrativaDisponivelAgora",
        ],
        "substituto": ["produzir-brutos.js", "produzir-proxies.js"],
    },
}

# ------------------------------------------------- as estações sem porta hoje
# `nav.renderEstacaoLegada` é o ÚNICO lugar que monta `VIBE.estacoes[id]`, e ele
# é chamado com um id literal. Tudo que não estiver nesta lista é estação sem
# porta — e quem citar uma delas está citando código morto, não um host.
ESTACOES_COM_PORTA: set[str] = set()
# Citações que sobraram das estações sem porta. `montar` é o caso declarado do
# B2: ela roda como SERVIÇO INVISÍVEL (host `display:none`) porque a etapa 4
# depende de `fluxoGrade.aplicarCamada` — serviço não é superfície.
ESTACOES_SEM_PORTA_CITADAS = {
    "comecar": {"fluxo.js": 1},
    "decupar": {"fluxo.js": 2, "largada-ui.js": 1},
    "montar": {"fluxo.js": 2, "nav.js": 1, "produzir-musica.js": 3, "som-ui.js": 2},
    "refinar": {"fluxo.js": 1, "som-ui.js": 2},
    "finalizar": {"fluxo.js": 1},
}

# ------------------------------------------------------------- a varredura
# Superfície = um `render`/`el` exportado num objeto `VIBE.<ns> = { … }`.
# Registries de despacho dinâmico ficam de fora (o chamador é `VIBE.x[id]`, e
# a varredura textual não enxergaria o host) — eles têm teste próprio acima.
REGISTRIES_DINAMICOS = {"tools", "acoes", "views", "estacoes", "produzirEtapas"}
# Superfícies sem NENHUMA citação externa, com o motivo de cada uma. Lista que
# encolhe, nunca cresce sem alguém escrever o porquê.
SEM_CITACAO_EXTERNA_ACEITO = {
    ("briefing-ui.js", "VIBE.briefingUI.el"): "órfão declarado (cartão do briefing)",
    ("fila-ui.js", "VIBE.filaUI.render"): "repintura interna; o host da fila é VIBE.filaUI.el (nav.js)",
    ("som-ui.js", "VIBE.somUI.render"): "órfão declarado (tela do Som)",
    ("takes-resumo.js", "VIBE.takesResumo.render"): "repintura interna; a sub-aba entra por montarSubAba (takes.js)",
}


def _fonte(nome: str) -> str:
    return (V4 / nome).read_text(encoding="utf-8")


def _sem_ancora(fonte: str) -> str:
    """A âncora CITA os nomes que morreram — é o trabalho dela. Contar código
    dentro do próprio aviso viraria o aviso em falso host: fora ela antes de
    qualquer contagem."""
    linhas = fonte.splitlines()
    fica, dentro = [], False
    for linha in linhas:
        if ANCORA in linha:
            dentro = True
        elif dentro and not linha.strip().startswith("//"):
            dentro = False
        if not dentro:
            fica.append(linha)
    return "\n".join(fica)


def _codigo(nome: str) -> str:
    return _sem_ancora(_fonte(nome))


def _modulos_carregados() -> dict[str, str]:
    """Só o que o painel realmente carrega. `dev.js` (kitchen sink acessível
    por `?dev=1`) nunca entrou no `index4.html` — não é órfão do cutover."""
    nomes = set(re.findall(r'src="js/v4/([^"]+\.js)"', INDEX4))
    return {caminho.name: _sem_ancora(caminho.read_text(encoding="utf-8"))
            for caminho in sorted(V4.glob("*.js")) if caminho.name in nomes}


def _bloco_da_ancora(fonte: str) -> str:
    """A âncora é um bloco de linhas `//` seguidas, começando na que carrega o
    carimbo. Devolve o bloco inteiro numa linha só."""
    linhas = fonte.splitlines()
    for i, linha in enumerate(linhas):
        if ANCORA in linha:
            bloco = []
            for seguinte in linhas[i:]:
                if not seguinte.strip().startswith("//"):
                    break
                bloco.append(seguinte.strip().lstrip("/").strip())
            return " ".join(bloco)
    return ""


def _citacoes(simbolo: str, dono: str) -> dict[str, int]:
    achados = {}
    for caminho in sorted(V4.glob("*.js")):
        if caminho.name == dono:
            continue
        quantas = _sem_ancora(caminho.read_text(encoding="utf-8")).count(simbolo)
        if quantas:
            achados[caminho.name] = quantas
    return achados


# ------------------------------------------------------------------- a âncora
def test_cada_orfao_carregado_escreve_a_ancora_antes_do_proprio_codigo() -> None:
    """A âncora vem ANTES da IIFE: quem abrir o arquivo lê primeiro que ele
    está morto de superfície, e só depois o código."""
    for nome in sorted(ORFAOS):
        fonte = _fonte(nome)
        assert ANCORA in fonte, f"{nome}: falta a âncora «{ANCORA}»"
        assert fonte.index(ANCORA) < fonte.index("(function ()"), (
            f"{nome}: a âncora tem de vir antes da IIFE, não enterrada no meio"
        )


def test_a_ancora_diz_o_que_morreu_o_substituto_e_o_que_sobrou_vivo() -> None:
    """Âncora que não nomeia as três coisas é bilhete, não decisão."""
    for nome, verbete in sorted(ORFAOS.items()):
        bloco = _bloco_da_ancora(_fonte(nome))
        assert bloco.count("·") >= 2, (
            f"{nome}: a âncora precisa das três partes separadas por «·» "
            "(o que morreu · substituto vivo · o que continua vivo)"
        )
        for simbolo in verbete["morreu"]:
            curto = simbolo.split(".")[-1]
            assert curto in bloco, f"{nome}: a âncora não nomeia {simbolo}"
        for substituto in verbete["substituto"]:
            assert substituto in bloco, (
                f"{nome}: a âncora não nomeia o substituto vivo {substituto}"
            )
        for vivo in verbete["vivo"]:
            curto = vivo.split(".")[-1]
            assert curto in bloco, (
                f"{nome}: a âncora não diz que {curto} continua vivo — quem "
                "apagar o arquivo levaria junto código chamado"
            )
        assert "test_orfaos_declarados.py" in bloco, (
            f"{nome}: a âncora tem de apontar pra lista que trava tudo isto"
        )


def test_a_ancora_so_existe_onde_a_lista_declara() -> None:
    """Âncora escrita num arquivo novo sem entrar no registro é lista crescendo
    em silêncio — exatamente o que o dono mandou não acontecer."""
    com_ancora = {
        caminho.name for caminho in sorted(V4.glob("*.js"))
        if ANCORA in caminho.read_text(encoding="utf-8")
    }
    assert com_ancora == set(ORFAOS), (
        "arquivo com âncora fora do registro (ou registro sem âncora): "
        f"declarados={sorted(ORFAOS)}; achados={sorted(com_ancora)}"
    )


# --------------------------------------------------------- o órfão continua só
def test_a_superficie_declarada_continua_sem_host() -> None:
    """Se um símbolo declarado morto ganhar citação nova — ou perder as que
    sobraram —, alguém religou (ou apagou) uma tela sem decisão escrita."""
    for nome, verbete in sorted(ORFAOS.items()):
        achados: dict[str, int] = {}
        for simbolo in verbete["morreu"]:
            for arquivo, quantas in _citacoes(simbolo, nome).items():
                achados[arquivo] = achados.get(arquivo, 0) + quantas
        assert achados == verbete["hosts_restantes"], (
            f"{nome}: as citações de {verbete['morreu']} mudaram. "
            f"Declarado: {verbete['hosts_restantes']}; achado: {achados}. "
            "Religar uma tela morta é decisão do dono — atualize a lista E o "
            "roteiro de aceite antes de mexer no número."
        )


def test_as_funcoes_inalcancaveis_do_orfao_continuam_inalcancaveis() -> None:
    """Contagem 1 = só a definição. Virou 2, alguém voltou a chamar."""
    for nome, verbete in sorted(ORFAOS.items()):
        fonte = _codigo(nome)
        for funcao, esperado in sorted(verbete["mortos_internos"].items()):
            assert fonte.count(funcao) == esperado, (
                f"{nome}: «{funcao}» aparece {fonte.count(funcao)}× "
                f"(declarado {esperado}). 1 = só a definição, sem chamador."
            )


def test_o_que_sobrou_vivo_no_orfao_continua_sendo_chamado_de_fora() -> None:
    """O outro lado da tranca: o arquivo NÃO pode ser apagado enquanto estes
    pedaços tiverem chamador. Se um deles ficar sem chamador, a perda mudou de
    tamanho e o dono precisa ser avisado de novo."""
    for nome, verbete in sorted(ORFAOS.items()):
        for simbolo in verbete["vivo"]:
            achados = _citacoes(simbolo, nome)
            assert achados, (
                f"{nome}: {simbolo} era a parte VIVA do arquivo e ficou sem "
                "chamador — o órfão cresceu; reescreva a âncora e avise o dono"
            )


def test_o_substituto_vivo_de_cada_orfao_existe_e_e_carregado() -> None:
    carregados = _modulos_carregados()
    for nome, verbete in sorted(ORFAOS.items()):
        assert nome in carregados, (
            f"{nome}: órfão CARREGADO que o index4.html deixou de carregar — "
            "isso não é declarar, é apagar pela porta dos fundos"
        )
        for substituto in verbete["substituto"]:
            assert substituto in carregados, (
                f"{nome}: o substituto vivo {substituto} não é carregado pelo "
                "painel — a perda deixaria de ter para onde apontar"
            )


# --------------------------------------------------- as estações que sumiram
def test_o_nav_so_hospeda_a_estacao_que_ainda_tem_porta() -> None:
    """`renderEstacaoLegada` é a única boca de `VIBE.estacoes[id]` na casca."""
    nav = _codigo("nav.js")
    literais = set(re.findall(r'renderEstacaoLegada\("([a-z]+)"', nav))
    assert literais == ESTACOES_COM_PORTA, (
        "a casca plana passou a hospedar outra estação legada (ou parou de "
        f"hospedar): esperado {sorted(ESTACOES_COM_PORTA)}; achado {sorted(literais)}"
    )


def test_as_estacoes_sem_porta_continuam_apenas_citadas() -> None:
    """As citações restantes das estações mortas são o mapa da B3. Mudou o
    mapa, mudou a superfície — e isso precisa de decisão, não de commit."""
    for estacao, esperado in sorted(ESTACOES_SEM_PORTA_CITADAS.items()):
        assert estacao not in ESTACOES_COM_PORTA
        achados = _citacoes("VIBE.estacoes." + estacao, dono="")
        assert achados == esperado, (
            f"VIBE.estacoes.{estacao}: declarado {esperado}; achado {achados}"
        )


# --------------------------------------------------------------- a varredura
def test_nenhuma_superficie_nova_fica_sem_citacao_externa_sem_declaracao() -> None:
    """Rede embaixo do registro escrito à mão: um `render`/`el` exportado que
    ninguém mais cita é candidato a órfão, e cada um precisa de um motivo por
    escrito — seja «é órfão declarado», seja «é repintura interna»."""
    carregados = _modulos_carregados()
    achados: dict[tuple[str, str], str] = {}
    for nome, fonte in carregados.items():
        namespaces = set(re.findall(r"VIBE\.([A-Za-z0-9_]+)\s*=\s*\{", fonte))
        for namespace in sorted(namespaces - REGISTRIES_DINAMICOS):
            bloco = re.search(
                r"VIBE\.%s\s*=\s*\{(.*?)\};" % re.escape(namespace), fonte, re.S
            )
            if not bloco:
                continue
            for membro in ("render", "el"):
                if not re.search(r"\b%s\s*:" % membro, bloco.group(1)):
                    continue
                simbolo = "VIBE.%s.%s" % (namespace, membro)
                externos = [
                    outro for outro, texto in carregados.items()
                    if outro != nome and simbolo in texto
                ]
                if not externos:
                    achados[(nome, simbolo)] = "sem citação externa"
    assert set(achados) == set(SEM_CITACAO_EXTERNA_ACEITO), (
        "superfície sem citação externa fora da lista (ou lista com item que "
        f"reencontrou citação): declarado {sorted(SEM_CITACAO_EXTERNA_ACEITO)}; "
        f"achado {sorted(achados)}"
    )
