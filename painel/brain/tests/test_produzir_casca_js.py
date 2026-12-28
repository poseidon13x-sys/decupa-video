# -*- coding: utf-8 -*-
"""Casca da aba «Produzir» — lado do PAINEL (fatia F3 de
`plans/2026-08-18-plano-implementacao-aba-produzir.md`, spec
`docs/ux-produzir/SPEC-PRODUZIR.md` §1, §2.0, §3.1, §9).

O comportamento mora nos testes Node (`extension-vibe/tests/produzir-casca*.test.js`).
Aqui ficam os gates que só o pytest segura: ES5 estrito (não há linter no repo),
a ordem de carga no `index4.html`, o tamanho e a forma da costura no `nav.js`
(arquivo sensível: `test_casca_ui_js.py` trava os 4 módulos) e a língua do
produto.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PRODUZIR = V4 / "produzir.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
NAV = V4 / "nav.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def test_modulos_novos_sao_es5_estrito():
    for caminho in (PRODUZIR, PRODUZIR_UI):
        src = caminho.read_text(encoding="utf-8")
        for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
            assert proibido not in src, "ES5 estrito no painel: %s achou %r" % (caminho.name, proibido)
        out = subprocess.run(["node", "--check", str(caminho)],
                             capture_output=True, text=True, timeout=60)
        assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_par_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    for rel in ("js/v4/produzir.js", "js/v4/produzir-ui.js"):
        assert rel in html, "módulo novo fora do index4.html: %s" % rel
    # estado antes do render, previa.js antes de quem a hospeda, tudo antes do nav
    assert html.index("js/v4/produzir.js") < html.index("js/v4/produzir-ui.js")
    assert html.index("js/v4/previa.js") < html.index("js/v4/produzir-ui.js")
    assert html.index("js/v4/produzir-ui.js") < html.index("js/v4/nav.js")


def test_a_aba_so_existe_com_a_flag_de_dev_ligada():
    """Sem a flag não há entrada de navegação: a aba é AUSENTE, não desabilitada.

    No cutover F6 «Produzir» virou o PRIMEIRO módulo do registro — mas o
    interruptor de dev continua valendo: a barra é pintada a partir de
    `modulosVisiveis()`, que remove a aba quando a flag está desligada, e a
    rede de migração devolve «takes» em vez de uma rota morta.
    """
    src = PRODUZIR.read_text(encoding="utf-8")
    assert "devProduzir" in src
    assert "lerMemoria" in src, "a flag mora na memória do painel (vibe_projeto.json)"
    nav = NAV.read_text(encoding="utf-8")
    assert "VIBE.produzir" in nav and "ligado" in nav
    assert 'data-modulo", modulo.id' in nav
    filtro = nav[nav.index("function modulosVisiveis"):nav.index("function pintarModulos")]
    assert 'modulo.id === "produzir" && !ligada' in filtro, \
        "com a flag desligada a aba tem que sumir da barra"
    assert 'produzirLigado() ? "produzir" : "takes"' in nav, \
        "e a aba salva não pode virar rota morta"


def test_a_costura_no_nav_e_pequena_e_nao_mexe_no_que_ja_existia():
    nav = NAV.read_text(encoding="utf-8")
    # a barra final (test_casca_ui_js.py e nav-barra-final.test.js são os donos)
    for rotulo in ("Produzir", "Takes", "Livre"):
        assert 'nome: "%s"' % rotulo in nav
    # o reset forçado da categoria «Cortar» morreu junto com a estação legada
    # do Diretor IA, que era o único chamador (decisão 28)
    assert "escolherCategoriaLegada" not in nav
    # a rota nova delega no módulo novo, sem reimplementar tela nenhuma
    assert "VIBE.produzirUi.render" in nav


def test_o_topo_sai_na_ordem_da_decisao_18_e_reusa_as_portas_que_existem():
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    estado = PRODUZIR.read_text(encoding="utf-8")
    assert ui.index("pz-chip") < ui.index("pz-switch") < ui.index("pz-previa")
    # prévia viva: hospedada, nunca reimplementada
    assert "VIBE.previaDiretor" in ui and "montarSimulacao" in ui
    # chip da sequência: fotografia + vínculo salvo + hook da divergência
    assert "VIBE.sequenceContext" in estado
    assert "fotografar" in estado
    assert "alvoMontagemAtual" in estado
    assert "confirmarDivergencia" in estado, "a divergência é resolvida ANTES, sem modal-emboscada"
    assert "resolverAcao" in estado


def test_as_oito_etapas_e_os_seis_estados_estao_declarados():
    """A linha REAL de hoje, na ordem real (produzir.js::ETAPAS/ESTADOS).

    As etapas 1 e 2 foram renomeadas de propósito na rodada de 25-26/ago
    («Brutos» -> «IMPORTAR VÍDEOS», «Proxies» -> «PROXY») — os *ids* que a
    fiação lê (brutos/proxies) e a ordem/numeração não mudaram, e é isso que
    este vigia trava: id + número + nome visível, na sequência da tela.
    """
    src = PRODUZIR.read_text(encoding="utf-8")
    bloco = src.split("var ETAPAS = [")[1].split("\n  ];")[0]
    etapas = re.findall(r'\{ id: "([^"]+)", n: (\d+), nome: "([^"]+)"', bloco)
    assert etapas == [
        ("brutos", "1", "IMPORTAR VÍDEOS"),
        ("proxies", "2", "PROXY"),
        ("decup", "3", "Decupagem"),
        ("musica", "4", "Música e batida"),
        ("estilo", "5", "Estilo"),
        ("fala", "6", "Fala"),
        ("resumo", "7", "Resumo do evento"),
        ("ideia", "8", "Gerar ideia"),
    ], "a linha da §1.2 mudou de conteúdo, número ou ordem"

    estados = src.split("var ESTADOS = [")[1].split("]")[0]
    assert re.findall(r'"([^"]+)"', estados) == [
        "travado", "aberto", "rodando", "falhou", "verde", "verde-reaberto",
    ], "os 6 estados da §3.1 mudaram de conteúdo ou de ordem"


def test_o_modo_fila_e_honesto_e_nao_manda_ninguem_pro_manual():
    """R6 + R13: nada clicável-mas-inerte e nenhum copy empurrando o editor."""
    # F5a: quem desenha o modo FILA é o produzir-fila.js; a casca guarda o
    # FALLBACK honesto pro caso de o módulo não carregar (nada fingido).
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert "a FILA não abriu desta vez" in ui
    for empurrao in ("volte ao Manual", "vá para o Manual", "vá ao Manual", "ir ao Manual"):
        assert empurrao not in ui


def test_o_chip_da_sequencia_e_dinamico_e_o_botao_de_troca_morreu():
    """Decisões 29 + 31: o chip ACOMPANHA com os olhos; a caneta não anda só.

    «quero que o watcher de sequencia e projeto seja dinamico como o
    selecionado em verde, ele detecta automaticamente ao eu clicar, prefiro
    assim» (dono, 2026-08-20) — mas o bloco verde que ele nomeou como modelo
    também só OLHA: ele exibe, não regrava vínculo. O comportamento mora nos
    testes Node; aqui ficam os pins de copy e de forma que só o pytest segura.
    """
    estado = PRODUZIR.read_text(encoding="utf-8")
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    # o botão morreu no estado e o gesto dele morreu na tela
    for src, nome in ((estado, "produzir.js"), (ui, "produzir-ui.js")):
        assert "usar outra sequência" not in src, \
            "%s: o botão «usar outra sequência» morreu com a decisão 29" % nome
        assert "Abra a outra sequência no Premiere" not in src, \
            "%s: o toast do botão morto morre junto" % nome
    # a assinatura do MESMO barramento do bloco verde do topo (nada de polling),
    # única e de módulo — o molde de som.js:588 / gen.js:1823, com a mesma guarda
    assert "if (VIBE.sequenceContext && VIBE.sequenceContext.assinar) {" in estado
    assert estado.count("VIBE.sequenceContext.assinar(") == 1, \
        "uma assinatura só: duas viveriam para sempre e publicariam em dobro"
    for evento in ("contexto", "projeto-trocando", "projeto-pronto"):
        assert '"%s"' % evento in estado, "falta o evento %r do barramento" % evento
    assert "setInterval" not in estado, "decisão 29 é por evento — nenhum relógio novo"
    # DECISÃO 31, a linha que vale por tudo: nenhuma escrita de vínculo sai
    # deste módulo. Gravar editingTarget de dentro do evento «contexto» matava
    # a pergunta de divergência do PAINEL INTEIRO (fluxo.js::garantirEdicaoAtiva
    # e os 8 sítios de mutação do Montar, dock.js, portas.js, som.js) — o
    # resolverVinculo achava sempre que estava tudo igual.
    assert "salvarAlvoMontagem" not in estado, \
        "decisão 31: a caneta só se move pelo salvarEsta do sequence-context (gesto do editor)"
    assert '"auto"' not in estado, \
        "decisão 31: a proveniência «auto» morreu junto com a escrita automática"
    assert "alvoMontagemAtual" in estado, "o vínculo continua sendo LIDO pela porta de sempre"
    # a leitura que separa o caso 2 (a EDIÇÃO que o painel criou) usa o sinal
    # que JÁ existe — o binding realized do project-store, nunca um campo novo,
    # e só conta enquanto o binding está REALIZADO (plano sem cópia na tela não
    # explica a timeline que o editor está vendo)
    assert "hostBindings" in estado and "targetSequenceId" in estado
    assert '"realized"' in estado
    # o interruptor de emergência desliga TUDO: nem evento move estado (F3)
    assert "if (!ligadoNo(projeto)) { return; }" in estado, \
        "com devProduzir:false o módulo não pode reagir a evento nenhum"
    # UMA leitura de disco por aviso do barramento: o evento «contexto» sai a
    # cada fotografar() de QUALQUER aba, e a assinatura daqui é de módulo. Três
    # leituras + dois normalizar() por aviso era imposto cobrado das outras
    # abas — flag de dev, vínculo e bindings saem todos da MESMA leitura.
    handler = estado[estado.index("function noticiaDeSequencia("):]
    handler = handler[:handler.index("\n  }")]
    assert handler.count("projetoAgora()") == 1, \
        "o aviso do barramento lê o projeto UMA vez (e passa adiante o que leu)"
    assert "lerMemoria" not in handler and "alvoMontagemAtual" not in handler, \
        "nenhuma segunda porta de leitura dentro do handler"
    assert "fotoDaLinha(evento.contexto || null, projeto)" in handler, \
        "a leitura já feita desce pro patch em vez de reabrir o arquivo"
    # e evento de outro assunto sai ANTES de qualquer leitura
    assert handler.index('tipo !== "contexto" && tipo !== "projeto-trocando"') < \
        handler.index("projetoAgora()"), \
        "abrir disco pra descartar um aviso de outro assunto é imposto puro"
    # «em voo» é a definição da CASA — quem responde é o dono do modo FILA
    assert "trabalhoEmVoo" in estado, \
        "a casca não pode ter uma segunda definição de «em voo», mais estreita"
    assert "montando" in estado, "sem o módulo da fila, a montagem manual ainda congela"
    # copy do chip nos 4 casos (PT-BR leigo, sem jargão e sem alarme falso)
    assert 'mostro a sequência que você abrir no Premiere' in estado
    assert 'suas ideias nascem em ' in estado and 'cópias (\\"EDIÇÃO B\\", \\"C\\"…)' in estado
    assert "sua ideia nasceu aqui" in estado, "caso 2: o recado calmo da cópia"
    assert 'voltar para a \\"' in estado, \
        "caso 2 sem saída era BECO: a fila recusa disparar na cópia e o quadro " \
        "de cima não tinha o que resolver (a linha fica em leitura no modo FILA)"
    assert "passar a trabalhar na" in estado, "caso 3: UMA ação explícita"
    assert 'continuar na \\"' not in estado, \
        "o botão «continuar na X» fazia o OPOSTO do rótulo — morreu"
    # a consequência da troca vai na FRASE: o hook é pré-respondido, não existe
    # modal depois do clique pra avisar que a etapa 4 volta pro branco
    assert "«4 · Música e batida» começa do branco" in estado, \
        "trocar de sequência deixa a grade na outra — isso tem que estar dito ANTES"
    assert "a rodada em andamento continua na" in estado
    assert "quando terminar" not in estado, \
        "o painel não segue sozinho: prometer isso no chip é mentira por omissão"
    assert "⚠ Você está olhando a" not in estado, \
        "divergência não é alarme (decisão 31) — o laranja saiu do chip"
    # o gesto manual sobrevive só como fallback do estado vazio
    assert "Ler a sequência aberta" in estado


def test_o_texto_visivel_fala_a_lingua_do_produto():
    for caminho in (PRODUZIR, PRODUZIR_UI):
        src = caminho.read_text(encoding="utf-8")
        assert "rascunho" not in src.lower(), "%s: R1 — a palavra «rascunho» nunca aparece" % caminho.name
        for termo in ("VIDEO:", "video_via_", "extension-video"):
            assert termo not in src


