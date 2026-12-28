# -*- coding: utf-8 -*-
"""Etapa 6 «Fala» da aba «Produzir» — lado do PAINEL (fatia F4.6; spec
`docs/ux-produzir/SPEC-PRODUZIR.md` §2.6, §3.1, §7, §8 (ações 17–18), §9 e
R2/R3/R10/R13).

O comportamento mora no teste Node (`extension-vibe/tests/produzir-fala.test.js`).
Aqui ficam os gates que só o pytest segura: ES5 estrito, a cadeia de integração
do módulo (index4 · allowlist · mapa de estado), as ÂNCORAS no `fluxo.js` REAL
(a porta `aplicarFalaPapel` e a precedência com que o Diretor relê o papel) e —
o que o R10 exige — o rename do «Inserir no playhead» com TODOS os testes de
substring atualizados no mesmo commit, provado por um meta-gate que varre o
código e os testes vivos atrás do rótulo antigo.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
FALA = V4 / "produzir-fala.js"
FALA_UI = V4 / "fala-ui.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
DECUPAGEM = V4 / "produzir-decupagem.js"
FLUXO = V4 / "fluxo.js"
PROJECT_STORE = V4 / "project-store.js"
EDITAR = RAIZ / "jsx" / "editar.jsx"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"

# o rótulo que sai de cena nesta fatia (R10) e o que entra no lugar dele
ROTULO_ANTIGO = "Inserir no playhead"
ROTULO_NOVO = "inserir agora ⚠ abre espaço"

# onde o meta-gate procura: código e teste VIVOS. `docs/` fica de fora de
# propósito — lá o rótulo antigo é história (prompts de rodadas passadas, a
# própria spec que registra o rename) e apagá-lo seria reescrever o passado.
PASTAS_VIVAS = ("brain", "extension-vibe", "jsx", "release", "scripts", "helper-uxp/fonte",
                "helper-uxp", "uxp-cep-bridge", "installer", "calibra")
EXTENSOES_VIVAS = (".py", ".js", ".jsx", ".json", ".html", ".ts", ".tsx", ".ps1")
IGNORAR = ("node_modules", ".work", "__pycache__", "dist", "build")
# Os dois guardiões do rename precisam escrever o rótulo antigo para poder
# proibi-lo — se eles se proibissem, o gate se apagaria sozinho.
GUARDIOES = ("brain/tests/test_produzir_fala_js.py",
             "extension-vibe/tests/produzir-fala.test.js")


def _fonte():
    return FALA.read_text(encoding="utf-8")


def _arquivos_vivos():
    for pasta in PASTAS_VIVAS:
        base = RAIZ / pasta
        if not base.is_dir():
            continue
        for caminho in base.rglob("*"):
            if not caminho.is_file() or caminho.suffix not in EXTENSOES_VIVAS:
                continue
            if any(parte in IGNORAR for parte in caminho.parts):
                continue
            yield caminho


def test_modulo_novo_e_es5_estrito():
    src = _fonte()
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(FALA)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-fala.js" in html
    assert html.index("js/v4/produzir-estilo.js") < html.index("js/v4/produzir-fala.js"), \
        "a etapa 6 entra depois da 5, na ordem da linha"
    assert html.index("js/v4/produzir-fala.js") < html.index("js/v4/produzir-ui.js")
    for antes in ("js/v4/fluxo.js", "js/v4/fala-ui.js", "js/v4/project-store.js",
                  "js/v4/ponte.js"):
        assert html.index(antes) < html.index("js/v4/produzir-fala.js"), \
            "a etapa 6 consome %s — ele carrega antes" % antes




def test_a_porta_do_papel_da_fala_e_a_do_motor():
    """§2.6: porta única `aplicarFalaPapel` — ela traduz off/camada/espinha para
    `d.fala.ligado` + `d.modo`. ZERO mudança de motor: a etapa só chama."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    corpo = fluxo[fluxo.index("function aplicarFalaPapel(d, papel) {"):
                  fluxo.index("function normalizarCutOrigin(origem)")]
    for linha in (
        'd.falaPapel = (papel === "camada" || papel === "espinha") ? papel : "off";',
        "if (!d.fala) { d.fala = diretorFalaAtual(); }",
        'if (d.falaPapel === "off") { d.fala.ligado = false; d.modo = "batida"; }',
        'else if (d.falaPapel === "espinha") { d.fala.ligado = true; d.modo = "institucional"; }',
        'else { d.fala.ligado = true; d.modo = "batida"; }',
    ):
        assert linha in corpo, "a tradução do papel mudou de forma: %s" % linha
    assert "aplicarFalaPapel: aplicarFalaPapel," in fluxo, \
        "a porta que a etapa usa continua exportada no montagemUI"
    src = _fonte()
    assert "VIBE.montagemUI.aplicarFalaPapel" in src
    # e a etapa não reimplementa a tradução: quem sabe é o motor
    for proibido in ('d.modo = "institucional"', '"batida"'):
        assert proibido not in src, "tradução do papel copiada pro painel: %s" % proibido


def test_a_gravacao_cai_nas_mesmas_chaves_que_o_diretor_le():
    """§4.2/§2.6: a etapa escreve a entidade `speechLayer` do projeto (com
    `enabled` + `role`) e o `mode` do pedido — os MESMOS campos que
    `fluxo.js::estadoDiretorDuravel` grava e que `diretorConfigAtual` relê."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    # 1) o shape que o fluxo grava
    assert 'speechDuravel.enabled = d.falaPapel === "espinha";' in fluxo
    assert 'speechDuravel.role = String(d.falaPapel || "off");' in fluxo
    assert 'speechDuravel = { enabled: !!(d.fala && d.fala.ligado),' in fluxo
    assert 'role: String(d.falaPapel || "off"), config: copiaDiretor(d.fala || {}) || {} };' in fluxo
    assert 'mode: String(d.modo || "batida"),' in fluxo
    # 2) a precedência de leitura do motor, verbatim (é a mesma da etapa)
    assert "d.fala = speechStored && speechStored.config ?" in fluxo
    assert 'if (!d.falaExistente && speechStored && speechStored.mode === "existingTimeline") {' in fluxo
    assert 'salvoPapel = d.falaExistente ? "espinha" :' in fluxo
    assert "(speechStored ? speechStored.role : est.dados().diretorFalaPapel);" in fluxo
    # 3) a porta do projeto continua existindo, com a seção `speech`
    store = PROJECT_STORE.read_text(encoding="utf-8")
    assert "salvarRascunhoDiretor: salvarRascunhoDiretor," in store
    assert 'if (tem(dados, "speech")) {' in store
    src = _fonte()
    assert "salvarRascunhoDiretor({" in src
    assert "speech:" in src
    assert "mode:" in src
    # e NENHUMA memória nova: nem chave própria em mem.produzir, nem writer no
    # espelho legado do painel (estado.js:78-80 fechou a fronteira)
    assert "salvarMemoria" not in src, \
        "o papel da fala mora onde o motor lê — mem.produzir não ganha cópia"
    assert ".patch(" not in src, "o espelho legado do painel não ganha writer novo"


def test_a_etapa_avisa_o_diretor_pra_esquecer_a_foto_velha():
    """Mesmo perigo que a F4.5 achou: a estação Montar fotografa `mont.diretor`
    UMA vez. Sem o aviso, a próxima gravação feita a partir dessa RAM desfaria a
    escolha desta etapa em silêncio."""
    fluxo = FLUXO.read_text(encoding="utf-8")
    assert "function esquecerConfigDiretor() { if (mont) { mont.diretor = null; } }" in fluxo
    assert "esquecerConfigDiretor: esquecerConfigDiretor," in fluxo
    src = _fonte()
    assert "VIBE.montagemUI.esquecerConfigDiretor()" in src
    bloco = src[src.index("function gravar("):]
    bloco = bloco[:bloco.index("publicar();")]
    assert "esquecerConfigDoDiretor();" in bloco, \
        "a etapa grava e não avisa o Diretor — o clobber volta"


def test_a_heranca_le_a_chave_que_a_etapa_3_grava():
    """R2: respondeu «não tem fala» na etapa 3 ⇒ esta nasce desligada. O shape é
    o que a F4.3 grava de verdade — `mem.produzir.decupagem.temFala`, tri-estado
    (`null` = ainda não perguntou)."""
    decup = DECUPAGEM.read_text(encoding="utf-8")
    assert "p.salvarMemoria({ produzir: { decupagem: {" in decup
    assert "temFala: estado.temFala," in decup
    assert "temFala: null,       // null (a pergunta) | true | false" in decup
    src = _fonte()
    assert "decupagem" in src and "temFala" in src
    assert "temFala === false" in src, \
        "só o «não» explícito herda: null (ninguém perguntou) não desliga nada"


def test_o_estado_vazio_leva_pra_lista_da_decupagem():
    """Ação 17 (§8): transcrever mais arquivos mora num lugar só. O atalho abre
    a etapa 3 da MESMA linha — não é trocar de aba nem de modo (R13)."""
    src = _fonte()
    assert "Nenhum trecho de fala transcrito ainda." in src
    assert 'VIBE.produzir.abrirEtapa("decup")' in src
    # o número de trechos vem da porta pública do manifesto de fala, a mesma
    # que o Diretor usa — a etapa não abre um segundo caminho pro disco
    assert "VIBE.fluxoFala.lerManifesto" in src
    fluxo = FLUXO.read_text(encoding="utf-8")
    assert "lerManifesto: _falaManifest" in fluxo
    for proibido in ("env.fs", "readFileSync", "pastaTrabalho", "rodarPython", "evalJsx"):
        assert proibido not in src, "segundo caminho pro manifesto de fala: %s" % proibido


def test_a_tela_profunda_e_a_aba_fala_hospedada():
    """§2.6 + R13: a tela de trechos é a aba Fala ATUAL reenquadrada, desenhada
    num host DENTRO da etapa. Sair dela cala o áudio pela porta pública."""
    ui = FALA_UI.read_text(encoding="utf-8")
    assert "VIBE.falaUI = { render: render, pararAudio: pararAudio," in ui, \
        "as duas portas que a etapa 6 usa continuam exportadas"
    src = _fonte()
    assert "VIBE.falaUI.render(" in src
    assert "VIBE.falaUI.pararAudio()" in src
    assert "‹ voltar" in src


def test_o_rotulo_antigo_nao_existe_mais_em_fala_ui():
    """R10: «Inserir no playhead» → «inserir agora ⚠ abre espaço». O aviso do
    ripple passa a morar no RÓTULO — a mecânica confere: `editarInserirFalas`
    usa `insertClip` com ripple."""
    ui = FALA_UI.read_text(encoding="utf-8")
    assert ROTULO_NOVO in ui
    assert ROTULO_ANTIGO not in ui
    jsx = EDITAR.read_text(encoding="utf-8")
    assert "function editarInserirFalas(" in jsx
    assert "insertClip" in jsx, "sumiu o insertClip — o aviso do rótulo perdeu a prova"
    assert 'evalJsx("editarInserirFalas"' in ui


def test_os_testes_de_substring_do_rename_foram_atualizados():
    """R10/§7: rótulo renomeado ⇒ testes que o pinam atualizados NO MESMO
    commit. A §7 lista `test_fala_fatia3.py` e o comentário-guia de
    `test_fala_audio_ui.py`; este meta-gate varre o repositório vivo inteiro
    para o caso de existir um terceiro que a lista não conhecia."""
    fatia3 = (RAIZ / "brain" / "tests" / "test_fala_fatia3.py").read_text(encoding="utf-8")
    assert ROTULO_NOVO in fatia3, "o teste que pina o rótulo não foi atualizado"
    sobreviventes = []
    for caminho in _arquivos_vivos():
        rel = str(caminho.relative_to(RAIZ)).replace("\\", "/")
        if rel in GUARDIOES:
            continue
        try:
            texto = caminho.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        if ROTULO_ANTIGO in texto:
            sobreviventes.append(rel)
    assert not sobreviventes, \
        "o rótulo antigo sobreviveu em código/teste vivo: %s" % sobreviventes


def test_a_etapa_entra_pelo_mesmo_plugue_das_fatias_anteriores():
    src = _fonte()
    assert "VIBE.produzirEtapas.fala" in src
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"


def test_a_etapa_nao_navega_nem_troca_de_modo():  # R13 / decisão 27
    src = _fonte()
    for proibido in ("trocarModo", "irAba", "irEstacao", "VIBE.nav", "VIBE.estacoes",
                     "montarAba"):
        assert proibido not in src, "R13: a etapa 6 não muda a tela do editor (%s)" % proibido


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = _fonte()
    # R1: a palavra «rascunho» nunca aparece na UI. A única ocorrência tolerada
    # é o NOME da porta do project-store (`salvarRascunhoDiretor`), que é código.
    assert "rascunho" not in src.replace("salvarRascunhoDiretor", "<porta>").lower(), \
        "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video", "Editor"):
        assert termo not in src
    # a pergunta única e as 3 respostas do protótipo ratificado (GATE F2)
    for copy in ("Como a fala entra no vídeo?",
                 "Não entra — só a música conduz",
                 "Por cima da música", "a música abaixa sozinha",
                 "Ela conduz o vídeo", "as imagens ilustram a fala da timeline",
                 "trechos prontos", "escolher trechos ›", "trocar",
                 "você respondeu em «Decupagem» que não tem gente falando",
                 "transcrever mais arquivos mora num lugar só",
                 "ir para a lista da Decupagem"):
        assert copy in src, "copy do protótipo perdido: %s" % copy
    # os dois toggles contraditórios de hoje NÃO se mudam pra cá
    for velho in ("Papel da fala", "Desligada", "Camada", "Espinha"):
        assert velho not in src, "o toggle antigo entrou na etapa nova: %s" % velho


def test_a_etapa_6_nao_edita_o_estado_das_vizinhas():
    src = _fonte()
    for proibido in ('marcarEtapa("brutos"', 'marcarEtapa("proxies"',
                     'marcarEtapa("decup"', 'marcarEtapa("musica"',
                     'marcarEtapa("estilo"', "produzirBrutos.", "produzirProxies.",
                     "produzirDecupagem.", "produzirMusica.", "produzirEstilo."):
        assert proibido not in src, "a etapa 6 mexeu na vizinha: %s" % proibido
    assert 'marcarEtapa("fala"' in src
