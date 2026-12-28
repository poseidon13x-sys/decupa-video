# -*- coding: utf-8 -*-
"""Etapa 5 «Estilo» da aba «Produzir» — lado do PAINEL (fatia F4.5; spec
`docs/ux-produzir/SPEC-PRODUZIR.md` §2.5, §3.1, §4.2, §9 e R2/R3/R13).

O comportamento mora no teste Node (`extension-vibe/tests/produzir-estilo.test.js`).
Aqui ficam os gates que só o pytest segura: ES5 estrito, a cadeia de integração
do módulo (index4 · allowlist · mapa de estado) e — o mais importante desta
fatia — as ÂNCORAS no `fluxo.js` REAL: os 4 cards têm que ser exatamente a
whitelist `cerebroReceitaValida`, os rótulos da ousadia têm que ser os do
`rotuloOusadia`, e a gravação tem que cair nas mesmas chaves que o Diretor lê.
Se qualquer uma dessas pontas mudar de nome, este arquivo cai antes de a etapa
passar a escrever num lugar que ninguém lê.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
ESTILO = V4 / "produzir-estilo.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
FLUXO = V4 / "fluxo.js"
PREVIA = V4 / "previa.js"
PROJECT_STORE = V4 / "project-store.js"
SNAPSHOT = V4 / "diretor-snapshot.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def _fonte():
    return ESTILO.read_text(encoding="utf-8")


def test_modulo_novo_e_es5_estrito():
    src = _fonte()
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(ESTILO)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-estilo.js" in html
    assert html.index("js/v4/produzir-musica.js") < html.index("js/v4/produzir-estilo.js"), \
        "a etapa 5 entra depois da 4, na ordem da linha"
    assert html.index("js/v4/produzir-estilo.js") < html.index("js/v4/produzir-ui.js")
    for antes in ("js/v4/fluxo.js", "js/v4/project-store.js", "js/v4/ponte.js"):
        assert html.index(antes) < html.index("js/v4/produzir-estilo.js"), \
            "a etapa 5 consome %s — ele carrega antes" % antes




def test_os_ids_dos_cards_sao_exatamente_a_whitelist_do_motor():
    """§2.5: os 4 cards são a whitelist `cerebroReceitaValida` — nem um a mais.
    O 5º id do `DIR_CRIATIVO_RECEITAS` («institucional») virou o papel Espinha
    da Fala e não pode voltar como card."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    achado = re.search(r'var validas = \[([^\]]+)\];', fluxo)
    assert achado, "a whitelist cerebroReceitaValida mudou de forma"
    whitelist = re.findall(r'"([a-z_]+)"', achado.group(1))
    assert whitelist == ["festa_eletronica", "formatura", "emocional", "nicho"]

    src = _fonte()
    bloco = src[src.index("var RECEITAS = ["):src.index("];", src.index("var RECEITAS = ["))]
    ids = re.findall(r'id: "([a-z_]+)"', bloco)
    assert ids == whitelist, "os cards da etapa 5 saíram da whitelist do motor"
    assert "institucional" not in src

    # e a defesa não é a lista escrita à mão: a etapa passa cada id pela porta
    # REAL antes de desenhar o card
    assert "VIBE.montagemUI.cerebroReceitaValida" in src
    assert "cerebroReceitaValida: cerebroReceitaValida," in fluxo, \
        "a porta que a etapa usa continua exportada"


def test_a_gravacao_cai_nas_mesmas_chaves_que_o_diretor_le():
    """§4.2: a etapa escreve `d.criativo.receita` / `d.criativo.ousadia`. Não há
    porta exportada para isso (o `persistirCriativoDe` é interno do fluxo.js),
    então a etapa grava nos MESMOS dois lugares que ele grava — e em nenhum
    terceiro."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    # 1) o legado: mem.diretorCriativo, com este shape exato
    assert "ponte.salvarMemoria({ diretorCriativo: cfgCriativo })" in fluxo
    for campo in ("ligado: d.criativo.ligado === true,", "receita: d.criativo.receita,",
                  "ousadia: normalizarOusadia(d.criativo.ousadia),",
                  "cronologico: d.criativo.cronologico === true"):
        assert campo in fluxo, "o shape do diretorCriativo mudou: %s" % campo
    # 2) o projeto novo: a entidade `recipe` do rascunho do Diretor
    for campo in ("recipe: { recipeKey: d.criativo && d.criativo.ligado ?",
                  "creativeEnabled: !!(d.criativo && d.criativo.ligado),",
                  "boldness: normalizarOusadia(d.criativo && d.criativo.ousadia),",
                  "chronological: !!(d.criativo && d.criativo.cronologico) },"):
        assert campo in fluxo, "o shape da entidade recipe mudou: %s" % campo
    # 3) e é ela que o Diretor lê PRIMEIRO (o legado só entra sem ela)
    assert "salvoCriativo = recipeStored || mont.mem.diretorCriativo || {};" in fluxo
    assert "d.criativo = recipeStored ? {" in fluxo
    # 4) o que rodarDiretor manda pro motor sai desses dois campos
    assert 'receitaCaminho: usarCriativo ? caminhoReceitaCriativa(d.criativo.receita) : "",' in fluxo
    assert 'ousadia: normalizarOusadia(d.criativo && d.criativo.ousadia),' in fluxo
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert '"--receita-criativa", usarCriativo ? str(criativo.receitaCaminho) : "",' in gerador
    assert '"--ousadia-criativa", String(normalizarOusadia(criativo.ousadia)));' in gerador

    src = _fonte()
    assert "salvarMemoria({ diretorCriativo: cfg })" in src
    assert "salvarRascunhoDiretor({ recipe: {" in src
    assert "salvarRascunhoDiretor: salvarRascunhoDiretor," in PROJECT_STORE.read_text(encoding="utf-8")
    # A etapa tem UMA chave própria (`mem.produzir.estilo`) e ela guarda só o
    # GESTO de ter respondido pela régua. Valor de receita, de ousadia ou de
    # régua ali dentro seria a segunda verdade que este gate existe pra impedir.
    guardado = src[src.index("p.salvarMemoria({ produzir: { estilo: {"):]
    guardado = guardado[:guardado.index("} } });")]
    assert "regua:" in guardado
    for proibido in ("receita", "ousadia", "cpm", "narrative", "rhythm", "cutPosition"):
        assert proibido not in guardado, \
            "valor do motor copiado pra mem.produzir.estilo: %s" % proibido


def test_os_rotulos_da_ousadia_sao_os_do_motor():
    """Os três rótulos vêm de `rotuloOusadia` (fluxo.js) — a etapa delega, não
    reimplementa os limiares (0,25 / 0,7)."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    assert 'return v <= 0.25 ? "segura" : (v < 0.7 ? "equilibrada" : "mais ousada");' in fluxo
    assert "rotuloOusadia: rotuloOusadia," in fluxo
    assert "normalizarOusadia: normalizarOusadia," in fluxo
    src = _fonte()
    assert "VIBE.diretorCriativoUI.rotuloOusadia" in src
    assert "VIBE.diretorCriativoUI.normalizarOusadia" in src
    for proibido in ('"segura"', '"equilibrada"', '"mais ousada"', "0.25", "0.7"):
        assert proibido not in src, \
            "limiar/rótulo de ousadia copiado pro painel: %s" % proibido


def test_o_modo_regua_escreve_nos_campos_reais_do_rascunho():
    """PRD §5: «Eu ajusto tudo» é o modo régua atual completo (narrativa,
    cortes/min, onde cortar, ritmo). Não há porta que hospede aquela superfície
    (ela mora num closure de `renderDiretor`), então a etapa reusa os CAMPOS
    reais do rascunho — os mesmos que `diretorConfigAtual` lê de volta."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    for leitura in ('narrativa: String(draft && draft.narrative || "arco"),',
                    'estilo: String(draft && draft.rhythm || "padrao"),',
                    'cpm: draft && draft.cpm != null ? String(draft.cpm) : "41",'):
        assert leitura in fluxo, "o Diretor deixou de ler o campo: %s" % leitura
    assert 'corte: draft && draft.cutPosition && draft.cutPosition !== "automatico" ?' in fluxo
    # a receita SUBSTITUI a régua no motor — é isso que a dobra conta ao editor
    assert 'opcoes: "1", estilo: d.estilo, narrativa: d.narrativa, cpm: d.cpm,' in fluxo
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert '"--narrativa", usarCriativo ? "arco" : (str(p.narrativa) || "arco"),' in gerador
    assert '"--cpm", (usarCriativo || origem === "markers") ? "0" : (str(p.cpm) || "41"),' in gerador
    src = _fonte()
    for campo in ("narrative:", "cpm:", "cutPosition:", "rhythm:"):
        assert campo in src, "a régua da etapa não escreve %s" % campo
    # e as opções mostradas são as REAIS do Diretor de hoje
    for rotulo in ("Arco — abre no lugar, sobe pro clímax, fecha calmo",
                   "Capítulos — blocos por assunto (tour do evento)",
                   "Cronologia — ordem em que foi gravado",
                   "41 · padrão (medido do editor)",
                   "Automático — pico do movimento quando der (padrão)",
                   "Meio — centrado no take"):
        assert rotulo in src, "copy inventado no modo régua: %s" % rotulo
        assert rotulo in fluxo, "o copy real do Diretor mudou: %s" % rotulo


def test_a_prova_e_a_musica_do_editor_e_vem_da_etapa_4():
    """A batida medida tem UM dono no painel: a grade da etapa 4. A etapa 5 lê
    dela — não abre um segundo caminho pra descobrir BPM."""
    src = _fonte()
    assert "VIBE.produzirMusica.gradePrincipal" in src
    assert "gradePrincipal: gradePrincipal," in (V4 / "produzir-musica.js").read_text(encoding="utf-8")
    assert "60 / n" in src, "a duração do pulso é a batida: 60/bpm segundos"
    for proibido in ("rodarPython", "evalJsx", "analisar_trilha", "_tapPush(",
                     "confiancaBatida", "camadasDaSequencia"):
        assert proibido not in src, "segundo caminho pra batida no painel: %s" % proibido


def test_a_previa_do_topo_nao_e_vendida_como_viva():
    """Honestidade da fatia: a sticky do topo é montada com dados fixos por
    `produzir-ui.js::dadosDaPrevia` e ninguém chama `previa.atualizar` ainda; e
    a simulação nem lê ousadia. Enquanto for assim, a etapa escreve isso na
    tela em vez de fingir feedback vivo."""
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert 'recipeKey: "regras"' in ui, \
        "a sticky passou a receber a receita — reveja a nota honesta da etapa 5"
    # o `previa.atualizar` da casca hoje só existe como PROMESSA num comentário;
    # o dia em que virar código é o dia de conectar a etapa 5 e tirar a nota
    codigo = "\n".join([linha for linha in ui.split("\n")
                        if not linha.lstrip().startswith("//")])
    assert "previa.atualizar" not in codigo, \
        "apareceu porta pra alimentar a sticky — conecte a etapa 5 e tire a nota"
    previa = PREVIA.read_text(encoding="utf-8")
    assert "boldness" not in previa, \
        "a simulação passou a ler ousadia — a nota honesta da etapa 5 ficou velha"
    src = _fonte()
    assert "A prévia aqui de cima ainda não reage ao estilo nem à ousadia" in src




def test_a_regua_ajustada_tambem_fecha_a_etapa():
    """Decisão 21: «Eu ajusto tudo» é o manual desta etapa, não um beco — quem
    responde pela régua concluiu a etapa igual a quem escolheu um card. O que
    se guarda é o GESTO; os valores continuam morando no pedido do Diretor."""
    src = _fonte()
    assert 'return (selecionada() || estado.reguaAjustada) ? "verde" : "aberto";' in src
    assert '"ajuste na mão · "' in src
    # e o resumo não promete cortes por minuto quando o motor ignora o cpm
    assert '"cortes nos seus markers"' in src
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert '"--cpm", (usarCriativo || origem === "markers") ? "0" : (str(p.cpm) || "41"),' in gerador, \
        "mudou quem ignora o cpm — o resumo honesto da etapa 5 precisa ser revisto"


def test_a_origem_do_corte_segue_a_precedencia_do_motor():
    """Achado do review: `guardarOrigemDiretor` SEMPRE grava
    `mem.diretorCutOriginPorSequencia`, mas só regrava o pedido do Diretor
    quando a estação tem a config viva (`if (mont.diretor)`) — e a etapa 5
    acabou de mandar esquecê-la. Logo o `cutOrigin` do pedido fica obsoleto e
    ler o campo cru faria o resumo prometer «cortes nos seus markers» com o
    motor cortando pela música. A etapa delega em `origemInicialDiretor`, a
    MESMA função que hidrata `d.cutOrigin` — precedência idêntica, de graça."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    guardar = fluxo[fluxo.index("function guardarOrigemDiretor(origem, opcoes)"):
                    fluxo.index("async function aplicarCamada(")]
    assert "VIBE.diretorSnapshot.gravar(seqIdOrigem, { origem: origem });" in guardar, \
        "a origem precisa passar pela porta única que mantém os espelhos"
    assert "mont.mem = carregarMem();" in guardar, \
        "a foto local precisa reler o resultado persistido pela porta única"
    # a precedência real, verbatim
    origem = fluxo[fluxo.index("function origemInicialDiretor(draft, mem, sequenceId, personalizado)"):
                   fluxo.index("function persistirFalaPapel(d)")]
    assert "var porSequencia = mem.diretorCutOriginPorSequencia || {};" in origem
    assert 'var salva = sequenceId ? porSequencia[sequenceId] : "";' in origem
    assert "if (existe(salva)) { return salva; }" in origem
    assert "salva = draft && draft.cutOrigin;" in origem, \
        "o pedido é RESERVA na precedência do motor — não a fonte"
    assert "origemInicialDiretor: origemInicialDiretor" in fluxo
    assert "ehNomeEdicaoVibe: ehNomeEdicaoVibe," in fluxo
    assert "personalizado: !ehNomeEdicaoVibe(ctx.nome) };" in fluxo, \
        "mudou como o alvo vira «personalizado» — a etapa 5 calcula igual"

    src = _fonte()
    assert "VIBE.diretorSnapshot.resolver({ sequenceId:" in src
    assert "VIBE.montagemUI.ehNomeEdicaoVibe" in src
    assert "markers: origemDoCorte() === \"markers\"" in src
    assert "draft.cutOrigin" not in src, \
        "a etapa voltou a ler o campo obsoleto do pedido"
    # R3: verde reaberto pela régua mostra a dobra ABERTA
    assert "function reguaVisivel()" in src
    assert "return estado.reguaAjustada === true && !selecionada();" in src


def test_a_etapa_entra_pelo_mesmo_plugue_das_fatias_anteriores():
    src = _fonte()
    assert "VIBE.produzirEtapas.estilo" in src
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"


def test_a_etapa_nao_navega_nem_troca_de_modo():  # R13 / decisão 27
    src = _fonte()
    for proibido in ("trocarModo", "irAba", "irEstacao", "VIBE.nav",
                     "VIBE.estado.patch", "VIBE.estacoes"):
        assert proibido not in src, "R13: a etapa 5 não muda a tela do editor (%s)" % proibido


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = _fonte()
    # R1: a palavra «rascunho» nunca aparece na UI. A única ocorrência tolerada
    # é o NOME da porta do project-store (`salvarRascunhoDiretor`), que é código.
    assert "rascunho" not in src.replace("salvarRascunhoDiretor", "<porta>").lower(), \
        "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video"):
        assert termo not in src
    # os 4 cards e os apoios do protótipo ratificado (GATE F2)
    for card in ("Festa eletrônica", "frenético · rajadas no fill",
                 "Formatura", "solene · deixa durar",
                 "Emocional", "respira entre momentos",
                 "Padrão do mercado", "afters e festas · genérico"):
        assert card in src, "copy do protótipo perdido: %s" % card
    assert "⚙ Eu ajusto tudo (modo régua)" in src
    assert "narrativa · cortes por minuto · onde cortar no take · ritmo" in src
    assert "Ousadia — segura fica na grade; ousada arrisca síncope e câmera lenta" in src
    assert "a prova pulsa quando a música tiver batida lida" in src


def test_a_etapa_5_nao_edita_o_estado_das_vizinhas():
    src = _fonte()
    for proibido in ('marcarEtapa("brutos"', 'marcarEtapa("proxies"',
                     'marcarEtapa("decup"', 'marcarEtapa("musica"',
                     "produzirBrutos.", "produzirProxies.", "produzirDecupagem."):
        assert proibido not in src, "a etapa 5 mexeu na vizinha: %s" % proibido
    assert 'marcarEtapa("estilo"' in src
