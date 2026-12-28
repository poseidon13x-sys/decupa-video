# -*- coding: utf-8 -*-
"""Modo ⚡ FILA AUTOMATIZADA da aba «Produzir» — lado do PAINEL (sub-fatias
F5a + F5c; spec `docs/ux-produzir/SPEC-PRODUZIR.md` §3.2/§3.3/§3.4; decisões
8, 10, 26.d e 27; R6/R13; gramática da decisão 20).

O comportamento mora no teste Node (`extension-vibe/tests/produzir-fila.test.js`).
Aqui ficam os gates que só o pytest segura:

- ES5 estrito e a cadeia de integração (index4 · allowlist · mapa de estado);
- o contrato congelado dos args da ideia: TODA flag que o módulo escreve é
  subconjunto literal de `largada.FLAGS_IDEIA` (que por sua vez é pinada como
  subconjunto do `rodarDiretor` em test_preparacao_largada_js) — a armação do
  painel e o elo headless da corrente nunca podem divergir;
- F5c: a porta `VIBE.montagemUI.aterrissarIdeia` é um wrapper FINO sobre o
  miolo REAL de `aplicarResultadoPendente` ação "diretor" (duplicarSeq →
  binding realized → aplicarClipsResolvendoMidias → ducking →
  marcarFeito("montar")) — as linhas do miolo são pinadas verbatim, e o
  append no fim do fluxo.js não desloca linha nenhuma (forense intacto);
- R13/decisão 27: NENHUM caminho do módulo troca de modo ou navega;
- Q4: os 4 rótulos dos checkboxes são os MESMOS da largada-ui, verbatim;
- os hooks anti-briga das etapas 3/7/8 leem o plano da fila pela porta única
  (`VIBE.produzirFila.planoDaFila`/`etapaRodando`), nunca por uma cópia;
- «rascunho» nunca aparece; SEM ETA inventada.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MOD = V4 / "produzir-fila.js"
FLUXO = V4 / "fluxo.js"
LARGADA = V4 / "largada.js"
LARGADA_UI = V4 / "largada-ui.js"
PRODUZIR = V4 / "produzir.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
DECUP = V4 / "produzir-decupagem.js"
RESUMO = V4 / "produzir-resumo.js"
IDEIA = V4 / "produzir-ideia.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"
ROTEIRO = RAIZ / "docs" / "ux-produzir" / "ROTEIRO-ACEITE-PRODUZIR-F4.md"


def _fonte():
    return MOD.read_text(encoding="utf-8")


def _fluxo():
    return FLUXO.read_text(encoding="utf-8")


def test_modulo_novo_e_es5_estrito():
    src = _fonte()
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_a_casca_ganha_fila_no_molde_das_etapas():
    """produzir.js: campo `fila` + marcarFila (molde de marcarEtapa) +
    filaTrava() — o motivo leigo do R6, publicado pelo dono do modo FILA."""
    casca = PRODUZIR.read_text(encoding="utf-8")
    assert "marcarFila" in casca and "filaTrava" in casca
    assert "marcarFila: marcarFila" in casca and "filaTrava: filaTrava" in casca
    assert ("A fila está rodando — as etapas ficam em leitura até ela "
            "terminar (ou você cancelar).") in casca
    # B1: a janela do POUSO também trava, com motivo próprio
    assert ("A fila está aterrissando o resultado no projeto — as etapas "
            "ficam em leitura até o pouso terminar.") in casca


def test_index4_carrega_a_fila_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-fila.js" in html
    assert html.index("js/v4/produzir-ideia.js") < html.index("js/v4/produzir-fila.js"), \
        "a fila entra depois da etapa 8 (ela hospeda as portas das etapas)"
    assert html.index("js/v4/produzir-fila.js") < html.index("js/v4/produzir-ui.js"), \
        "e antes da casca que a hospeda"
    assert html.index("js/v4/largada.js") < html.index("js/v4/produzir-fila.js"), \
        "o motor do plano (largada.js) carrega antes"




# ------------------------------------------------------------------ Q4: rótulos
def test_os_4_rotulos_dos_checkboxes_sao_os_da_largada_verbatim():
    src = _fonte()
    ui = LARGADA_UI.read_text(encoding="utf-8")
    for rotulo, sub in (
        ("IMPORTAR VÍDEOS", "Importa os vídeos que você irá usar com o plugin."),
        ("PROXY", "Versões leves dos vídeos pra edição responder rápido."),
        ("Decupar movimento", "B-roll: separa os melhores trechos em ouro / variações / dúvida"),
        ("Decupar fala", "Transcrição completa por arquivo, busca, prévia e escolha manual"),
    ):
        assert 'titulo: "%s"' % rotulo in ui, "o rótulo pinado sumiu da largada: %s" % rotulo
        assert '"%s"' % rotulo in src, "a fila perdeu o rótulo verbatim: %s" % rotulo
        assert sub in src, "a fila perdeu o subtítulo verbatim de %s" % rotulo
    # as duas caixas novas do modo FILA (com o subtítulo leigo do resumo)
    assert '"Resumo do evento"' in src and '"Gerar ideia"' in src
    assert "lê a análise visual do acervo e interpreta o que aconteceu" in src
    assert "só será gerado se você marcar esta etapa" in src


def test_arquivos_de_fala_herdados_ligam_a_etapa_no_mesmo_estado():
    src = _fonte()
    assert "function sincronizarFalaHerdada(" in src
    assert "estado.marcadas.fala = true" in src
    assert "Movimento + fala" in src


def test_fonte_da_montagem_e_resolvida_antes_do_disparo():
    src = _fonte()
    for texto in ("De onde vêm os vídeos da montagem?", "Da decupagem desta fila",
                  "De um acervo existente"):
        assert texto in src
    # wp5g: «Da seleção da timeline» saiu do card (virou origem do material).
    # O nome só sobrevive em comentário — o que não pode voltar é o BOTÃO.
    assert not re.search(r'rot:\s*"Da seleção da timeline"', src)
    assert "function escolherFonteIdeia(" in src
    # wp5g: quem captura a seleção é a etapa 1 (a origem do material); a fila
    # só pergunta pela porta dela e repassa a foto ao Diretor
    assert "capturarSelecaoTimeline" not in src
    assert "function selecaoDoMaterial(" in src
    assert "selecaoTimeline" in src
    assert "fonte: fonteDaIdeia()" in src


# ------------------------------------------------------------------ contrato F5b
def test_toda_flag_escrita_pelo_modulo_e_subconjunto_de_flags_ideia():
    """«nunca gerar às cegas» com o contrato certo (WP1): a Fila NÃO escreve
    flag na mão — monta o pedido e chama o gerador único (diretor-args.js), o
    mesmo do Manual. As flags host-free que o gerador conhece são exatamente o
    contrato congelado FLAGS_IDEIA (largada.js) que a corrente executa depois."""
    largada = LARGADA.read_text(encoding="utf-8")
    achado = re.search(r"FLAGS_IDEIA\s*=\s*\[(.*?)\]", largada, re.S)
    assert achado, "o contrato congelado FLAGS_IDEIA sumiu de largada.js"
    congeladas = set(re.findall(r'"(--[a-z-]+)"', achado.group(1)))
    src = _fonte()
    assert "VIBE.diretorSnapshot.args(" in src, (
        "a Fila monta o argv pelo snapshot, que delega ao gerador único")
    usadas = set(re.findall(r'"(--[a-z-]+)"', src))
    fora = sorted(usadas - congeladas)
    assert not fora, "flags fora do contrato congelado da F5b: %s" % fora
    gerador = (LARGADA.parent / "diretor-args.js").read_text(encoding="utf-8")
    host_free = re.search(r"FLAGS_HOST_FREE\s*=\s*\[(.*?)\];", gerador, re.S)
    host = re.search(r"FLAGS_HOST\s*=\s*\[(.*?)\];", gerador, re.S)
    assert host_free and host
    assert set(re.findall(r'"(--[a-z-]+)"', host_free.group(1))) == congeladas
    assert not (set(re.findall(r'"(--[a-z-]+)"', host.group(1))) & congeladas)
    # o pedido da Fila é host-free: nunca produz região/timeline/acervos/âncoras
    ini = src.index("function argsDaIdeia(")
    bloco = src[ini:src.index("\n  }\n", ini)]
    for chave in ("regiao:", "timelinePath:", "acervos:", "ancoraPath:", "falaExistentePath:"):
        assert chave not in bloco, "entrada host-only vazou pra armação da Fila: %s" % chave


def test_o_disparo_e_pela_porta_unica_do_plano_e_da_corrente():
    src = _fonte()
    assert ".montarPlano(" in src, "o plano nasce do motor (largada.js), nunca à mão"
    assert ".validar(" in src, "os gates leigos da largada continuam sendo a régua"
    assert ".linhasRelatorio(" in src, "o relatório é o do motor"
    assert ".progressoDoPlano(" in src
    assert "function correnteDaPonte()" in src, "a corrente é falada SÓ pela ponte"
    assert ".disparar(" in src and ".cancelar(" in src
    assert ".retomar(" in src, "heartbeat morto tem saída de retomar"
    assert ".marcarAterrissagem(" in src, "o pouso é idempotente pelo próprio plano"
    assert '"producao-"' in src, "o job da fila global é o tipo producao"
    assert "v4.correntes" in src, "o armário é o MESMO da Preparar (nenhuma quarta memória)"
    # nada de segundo motor nem segundo caminho pro disco/host
    for proibido in ("rodarDiretor", "evalJsx", "readFileSync", "existsSync",
                     "spawn", "duplicarSeq", "criarEditPlan", "vincularEditPlanAoHost"):
        assert proibido not in src, "a fila abriu um segundo caminho: %s" % proibido


def test_r13_nenhum_caminho_do_modulo_troca_de_modo_ou_navega():
    src = _fonte()
    for proibido in ("trocarModo", "irAba", "irEstacao", "abrirEtapa(",
                     "irMontarFala", "VIBE.nav"):
        assert proibido not in src, \
            "decisão 27: nenhum clique da FILA muda a tela do editor (%s)" % proibido
    # e o copy nunca manda o editor «ir ao Manual»
    for frase in ("volte ao Manual", "vá para o Manual", "vá ao Manual"):
        assert frase not in src


def test_decisao_30_checkbox_e_config_moram_juntos_no_card():
    """Decisão 30 (dono, teste vivo): cada caixa da FILA é um card-acordeão —
    marcar EXPANDE a configuração daquele item DENTRO do próprio card; a
    mini-configuração antecipada deixou de ser um bloco separado lá embaixo."""
    src = _fonte()
    assert "pzf-cx" in src and "pzf-cx-corpo" in src
    # a armação não pinta mais a mini-config como bloco separado…
    armacao = src[src.index("function pintarArmacao"):src.index("function corpo(")]
    assert "pintarMiniConfig" not in armacao, \
        "a mini-config voltou a ser um bloco separado lá embaixo (decisão 30)"
    # …quem a pinta é o card da ideia (pintarMiniConfig definida ANTES, pra
    # este slice conter só a CHAMADA)
    caixa = src[src.index("function pintarCaixa"):src.index("function pintarArmacao")]
    assert "pintarMiniConfig(" in caixa, "o card «Gerar ideia» hospeda a mini-config"
    # caixas sem configuração expandem com o resumo honesto — nada de card vazio
    for copy in ("já feito ✓ — a fila pula esta etapa; nada se refaz.",
                 "aba Takes"):
        assert copy in src, "resumo honesto do card perdido: %s" % copy
    # decisão de fala com UM editor só: o card da fala ECOA a etapa 3
    assert "takes marcados ✓ — a lista é a mesma da etapa Decupagem" in src
    # copy verdadeira: o pouso é sozinho (reabrir é só o caso painel fechado);
    # e o card sem lote aponta o caminho REAL, nunca a etapa em leitura
    assert "entra no projeto sozinho (painel fechado? entra quando você reabrir)" in src
    assert "ainda não há material neste projeto" in src
    assert "quando o painel reabrir" not in src, \
        "com o painel aberto o pouso é na hora — condição falsa de volta"


def test_folha_de_estilo_da_fila_nao_colide_com_a_etapa_6():
    """A etapa 6 (produzir-fala.js) também abrevia «pzf» e o corpo dela é
    ESPELHADO dentro do card da ideia — as duas folhas coexistem no mesmo DOM,
    e a da fila, uma vez injetada, NUNCA sai. A fila tem <style> com id próprio
    e NENHUM nome de classe em comum com a folha da fala.

    O regex antigo exigia hífen (`pzf[a-z]*-...`) e por isso era CEGO pro `pzf`
    puro — a raiz da fila e a raiz da etapa 6 usavam o mesmo nome, e voltar pro
    Manual deixava o corpo da fala frouxo pelo resto da sessão. A prova de
    comportamento (classes efetivamente emitidas × regras efetivamente
    injetadas) mora no teste Node; aqui fica o gate de texto, agora com o
    token opcional-hífen."""
    src = _fonte()
    fala = (V4 / "produzir-fala.js").read_text(encoding="utf-8")
    assert '"pzfila-css"' in src, "a folha da fila tem id próprio"
    assert "pzf-css" not in src, "a fila voltou a disputar o <style> da etapa 6"
    token = r"\bpzf[a-z]*(?:-[a-z][a-z-]*)?\b"
    minhas = set(re.findall(token, src))
    dela = set(re.findall(token, fala))
    assert "pzf" in dela, "a raiz da etapa 6 continua sendo «pzf» — é dela o nome"
    comum = sorted(minhas & dela)
    assert not comum, "classes da fila colidindo com a folha da fala: %s" % comum


def test_mini_config_hospeda_os_corpos_reais_sem_segunda_implementacao():
    src = _fonte()
    assert "produzirEtapas" in src, "a mini-config hospeda pelos plugues das etapas"
    for k in ('"musica"', '"estilo"', '"fala"'):
        assert k in src
    assert "sem isso a fila nunca gera às cegas: ela para e espera você." in src
    # nunca uma segunda implementação das etapas 4/5/6 (ler RECEITAS pelo
    # export do produzirEstilo é porta; reimplementar a régua/gravação não é)
    for proibido in ("camadasDaSequencia", "confiancaBatida",
                     "salvarRascunhoDiretor", "aplicarFalaPapel", "gravarCriativo"):
        assert proibido not in src, \
            "a mini-config reimplementou uma etapa: %s" % proibido


def test_copy_leiga_sem_rascunho_e_sem_eta():
    src = _fonte()
    assert "rascunho" not in src.lower().replace("rascunho_a_ritmo", "<arquivo>"), \
        "R1: a palavra «rascunho» nunca aparece (só o NOME do arquivo do motor)"
    assert "· ~" not in src and "~ min" not in src and "min restantes" not in src, \
        "SEM ETA inventada — o roteiro declara"
    for copy in (
        "⚡ FILA AUTOMATIZADA",
        "🚀 Disparar a fila",
        "✕ cancelar",
        "herdou: já feito ✓",
        "pulará — nada se refaz",
        "Marquei também «Decupar movimento» — a ideia depende dele.",
        "marque o que a fila faz. O que já está feito ela pula.",
        "Fila cancelada — o que já saiu ficou salvo.",
        "backup feito é feito, proxy pronto é pronto — nada se refaz",
        # wp7a/A6: o recibo de ONDE parou (o rótulo do elo vem do motor)
        "parou em: ",
        "rearmar a fila",
        "armar outra fila",
        "📂 abrir a pasta do lote",
        "A fila parou antes de terminar",
        "retomar a fila",
        "aplicar o ritmo agora",
        "A grade não está mais na régua — a ideia espera; replante em Música e batida.",
        "conferir a grade de novo",
        "Importar resultado pronto",
        "Fila disparada. Pode fechar o painel e o Premiere — ela continua.",
        # M1: o gate inverso cobre as etapas 7/8 do Manual (mesmos arquivos)
        "a fila escreveria por cima dos mesmos arquivos.",
        "O resumo do evento está sendo gerado agora — espere ele terminar: ",
        # B4: congelamento que falha no disparo aborta, nunca diverge
        "Não consegui congelar a armação da ideia agora",
        # as faltas da ideia apontam as DOBRAS da mini-config (nunca outra tela)
        "Confirme a batida na dobra «música e batida» aqui em cima",
        "Escolha o estilo na dobra «estilo» aqui em cima",
        "Decida a fala na dobra «fala on/off» aqui em cima",
        # decisão 31: o chip fala calmo, mas a fila não parte na timeline errada
        # — e a falta NOMEIA o botão que está no quadro de cima (mandar
        # «resolva ali» sem dizer o quê era beco: a linha fica em leitura aqui)
        "A sequência aberta no Premiere não é a que este projeto está montando.",
        "No quadro de cima, clique «",
        "» — ou abra a sequência certa no Premiere.",
        # A5: fila parada no meio também tem o que pousar — 1 clique, mesma
        # porta. A descrição é POR RAMO: o mesmo botão faz coisas diferentes
        "O que a fila já terminou está pronto para entrar no projeto.",
        "os vídeos que já foram processados entram na pasta do ",
        "fica no disco até você ",
        "importar — depois disso ela aparece na aba Takes.",
        "a ideia que a fila chegou a montar entra numa CÓPIA nova da ",
        "sua sequência — a sua fica intacta, como sempre.",
        # tempos MEDIDOS (pedido do dono): passados, discretos — nunca ETA
        "começou às ",
        ", terminou às ",
        " · levou ",
        "⏱ ",
        # wp7c/C4: a fila terminou de verdade (backup, proxies e decupagem
        # saíram), mas um elo pós-análise não entregou — verde cheio ali seria
        # mentira. O aviso é honesto e traz o gesto que refaz SÓ aquele elo.
        "✓ fila concluída — com pendência",
        ": falhou",
        "Resumo do evento",
        "Ideia",
        "refazer resumo",
        "refazer a ideia",
        # wp7b/B2: a sub-linha do detalhe. O «passe k/N» só existe no backup
        # (copiar+verificar, depois conferir o destino); a taxa é medida, não
        # estimada — nenhuma delas é ETA, e o cartão continua sem previsão.
        "passe ",
        " MB/s",
        # wp7e/E3: a moldura dos tempos medidos. O título é a única copy NOVA
        # do cartão — as frases por arquivo («copiando…», «proxy pronto (já
        # existia)», «pulado: só fala») moram no motor, com o resto da leitura
        # do corrente.json, e são pinadas em largada-wp7e.test.js.
        "⏱ Tempo por etapa",
        # wp5g/G1+G4: a Direção da fila — «só ouro» é a casa, completar e
        # repetir são gestos do editor. Nenhum deles acontece sozinho.
        "Direção — de onde vêm os takes",
        "só os takes ✦ Ouro entram na montagem.",
        "Se faltar take de ouro, completar com:",
        "nada entra por conta própria — só o que você marcar aqui.",
        "pode repetir take quando faltar",
        "desmarcado, o vão fica vazio e a fila avisa — nada é inventado.",
        # wp5g/G2: vão vazio é dito, com o gesto que o resolve — e a fila não
        # fica verde escondendo corte que não existe
        "faltaram N vãos",
        "faltou 1 vão",
        " — o material escolhido não tinha take para eles; ",
        "a fila não pôs nada ali, nada foi inventado.",
        "sobraram N takes fora dos cortes",
        "sobrou 1 take fora dos cortes",
        "completar e refazer a ideia",
        "marque de onde podem vir os takes que faltaram — ",
        "só a ideia roda de novo.",
        "resumir para caber nos cortes",
        "o Diretor escolhe quais dos seus takes entram, mantendo a sua ordem.",
        # wp5g (decisão do dono 26/08): a seleção da timeline saiu do card e
        # virou ORIGEM do material — o card só ecoa o que a etapa 1 congelou
        "o material desta fila é a sua seleção na timeline: ",
    ):
        assert copy in src, "copy leiga do modo FILA perdida: %s" % copy


# ------------------------------------------------------------------ hooks 3/7/8
def test_hooks_das_etapas_leem_o_plano_da_fila_pela_porta_unica():
    for arquivo, nome in ((DECUP, "produzir-decupagem.js"),
                          (RESUMO, "produzir-resumo.js"),
                          (IDEIA, "produzir-ideia.js")):
        src = arquivo.read_text(encoding="utf-8")
        assert "produzirFila" in src, "%s perdeu o hook da fila" % nome
        assert ".etapaRodando" in src, \
            "%s deriva «rodando» pela porta única do plano da fila" % nome
        assert "planoDaFila" not in src or ".planoDaFila(" in src
    # o módulo da fila expõe as duas portas — e os hooks nunca guardam cópia
    src = _fonte()
    assert "planoDaFila: planoDaFila" in src
    assert "etapaRodando: etapaRodando" in src
    # F4: «trabalho em voo» tem UMA definição, e ela é daqui — a casca pergunta
    # em vez de manter uma segunda régua, mais estreita (que já divergiu)
    assert "trabalhoEmVoo: trabalhoEmVoo" in src
    corpo_voo = src[src.index("function trabalhoEmVoo()"):]
    corpo_voo = corpo_voo[:corpo_voo.index("\n  }")]
    for peca in ("estado.disparando", "montagemManualViva()", "resumoManualVivo()"):
        assert peca in corpo_voo, "a definição da casa perdeu %s" % peca


def test_a_dobra_aberta_nao_sobrevive_a_troca_de_fase():
    """A configuração espelhada (etapas 4/5/6) só existe enquanto a ARMAÇÃO
    está na tela. Quando a fase muda por baixo — disparo, retomada, pouso
    manual — a armação sai do DOM inteira e leva o corpo espelhado junto: sem
    o `recolher()` do dono, a música do ajuste da batida segue tocando sem
    player nenhum pra parar (e a prévia da fala, falando). Um lugar só: o
    choke point por onde TODA mudança de estado do módulo passa."""
    src = _fonte()
    assert "function soltarConfigForaDaArmacao()" in src
    corpo = src[src.index("function soltarConfigForaDaArmacao()"):]
    corpo = corpo[:corpo.index("\n  }")]
    assert "recolherDona(estado.config)" in corpo and 'estado.config = ""' in corpo
    assert 'fase === "armando" || fase === "cancelada"' in corpo, \
        "o card só existe nessas duas fases — nas outras a dobra tem que soltar"
    publicar = src[src.index("function publicarNaCasca()"):]
    publicar = publicar[:publicar.index("\n  }")]
    assert "soltarConfigForaDaArmacao();" in publicar, \
        "sem estar no choke point, cada caminho novo (retomar, pousar…) reabre o buraco"


def test_o_retry_do_pouso_pousa_mesmo_em_fila_que_parou_no_meio():
    """`sincronizar()` só aterrissa com o plano «concluida» — numa fila
    cancelada o botão «Importar resultado pronto» limpava o estado e não
    importava nada, prometendo o que não fazia."""
    src = _fonte()
    corpo = src[src.index("function tentarPousoDeNovo()"):]
    corpo = corpo[:corpo.index("\n  }")]
    assert "sincronizar()" in corpo, "relê o plano do disco (grade replantada, host de volta)"
    assert "pousarAgora()" in corpo, "e força o pouso da fila que parou no meio"
    # os três cartões com saída de pouso usam a MESMA porta
    for pintor in ("function pintarPousoPendente", "function pintarGradeSumiu",
                   "function pintarPousoFalhou"):
        bloco = src[src.index(pintor):]
        bloco = bloco[:bloco.index("\n  }")]
        assert "tentarPousoDeNovo" in bloco, "%s ficou com uma porta própria" % pintor


def test_a_casca_poe_a_linha_em_leitura_sem_botao_inerte():
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert "filaTrava" in ui, "a casca pergunta o motivo à fonte única"
    assert "produzirFila" in ui, "a casca hospeda o corpo da fila"
    assert "disabled" in ui and "title" in ui, \
        "R6: em leitura é disabled com motivo no title, nunca inerte-mudo"


# ------------------------------------------------------------------ F5c (fluxo.js)
def test_aterrissar_ideia_e_wrapper_fino_sobre_o_miolo_real():
    """A porta nova NÃO reimplementa a aterrissagem: ela chama as MESMAS
    closures do miolo de aplicarResultadoPendente ação "diretor" — pinadas
    verbatim aqui pra qualquer drift derrubar o guardião."""
    fluxo = _fluxo()
    # o miolo REAL continua byte a byte no lugar
    for linha in (
        'return ponte.duplicarSeq(d.seqId, d.nomeNovo).then(function (dup) {',
        'return aplicarClipsResolvendoMidias(alvo.id, alvo.nome, d.clipsPath).then(function () {',
        'return aplicarDuckingDoRascunho(d.duckingPath, d.duckingAlvoNodeId, alvo);',
        '}).then(function () { marcarFeito("montar", true); });',
    ):
        assert linha in fluxo, "o miolo da aterrissagem mudou de forma: %s" % linha
    # a porta nova é append e usa as mesmas peças
    pos = fluxo.index("VIBE.montagemUI.aterrissarIdeia = function (dados) {")
    bloco = fluxo[pos:pos + 3600]
    for peca in ("proximaIrmaLivre(", "nomeEdicaoIrma(", "ponte.duplicarSeq(",
                 "aplicarClipsResolvendoMidias(", "aplicarDuckingDoRascunho(",
                 'marcarFeito("montar", true)', '"realized"'):
        assert peca in bloco, "o wrapper deixou de usar a peça real: %s" % peca
    assert fluxo.count("VIBE.montagemUI.aterrissarIdeia = ") == 1
    # append DEPOIS de todos os appends F4.8/F4.8b — nenhuma linha do miolo anda
    assert pos > fluxo.index("VIBE.montagemUI.confirmarReceitaDoPedido = function (receita) {")
    assert pos > fluxo.index("VIBE.montagemUI.gerarIdeia = function (opts) {")
    # o binding realized é o que faz a etapa 8 derivar verde sozinha (F5c.5)
    assert "vincularEditPlanAoHost" in bloco
    # o módulo do painel usa a porta — nunca o miolo direto
    src = _fonte()
    assert ".aterrissarIdeia(" in src
    for proibido in ("aplicarClipsResolvendoMidias", "aplicarDuckingDoRascunho",
                     "proximaIrmaLivre", "marcarFeito"):
        assert proibido not in src, "o painel puxou o miolo pra fora do fluxo: %s" % proibido


def test_o_ritmo_reusa_o_aplicador_exportado_do_fluxo():
    """F5c.4: «aplicar o ritmo agora» chama VIBE.diretorCriativoUI.aplicarRitmo
    (o aplicarRitmoDiretor já exportado) — nenhuma porta nova, nenhuma cópia."""
    fluxo = _fluxo()
    assert "aplicarRitmo: aplicarRitmoDiretor," in fluxo
    src = _fonte()
    assert ".aplicarRitmo(" in src
    assert "RASCUNHO_A_ritmo.json" in src, "a partitura é a que o motor escreve"
    assert "aplicarRitmoDiretor" not in src, "o painel usa a porta, não a função interna"


def test_o_fluxo_continua_append_only_e_o_forense_intacto():
    fluxo = _fluxo()
    assert "VIBE.diretorForense.sessaoDiretor({ pasta: pasta, alvo: alvo, d: d," in fluxo, \
        "a linha pinada pelo test_diretor_forense_js continua no lugar"
    corpo = fluxo[fluxo.index("async function rodarDiretor(d, selCam, runner, prog, irma) {"):]
    assert "if (mont.montando) { return; }   " \
        "// trava SÍNCRONA: dois cliques no mesmo tick viram uma montagem" in corpo, \
        "rodarDiretor segue byte a byte como estava"
    # a grade conferida da F5c usa a MESMA porta append da F4.8a
    assert fluxo.count("VIBE.fluxoGrade.lerGridReal = ") == 1
    src = _fonte()
    assert ".lerGridReal(" in src, "a grade é conferida ANTES de aterrissar a ideia"
