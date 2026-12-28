# -*- coding: utf-8 -*-
"""Sequência de trabalho (ST) — módulo `sequencia-trabalho.js` + costuras (26/08).
Spec: docs/superpowers/specs/2026-08-26-sequencia-de-trabalho-design.md.
Modelo: docs/superpowers/specs/2026-08-26-modelo-de-trabalho-consolidado.md.

O comportamento mora nos testes Node (`extension-vibe/tests/sequencia-trabalho*.test.js`).
Aqui ficam os gates que só o pytest segura:

- ES5 estrito e a cadeia de integração do módulo novo (index4 · allowlist ·
  mapa de estado);
- as costuras pinadas: o assistente de música passa pela guarda de ESCRITA
  (`edicaoPronta({escrever:true})`), o Diretor resolve origem × ST antes de
  duplicar (`alvoParaIdeia` antes de `ponte.duplicarSeq`), a fila aterrissa na
  mesma família, a ponte duplica SEM vídeo (`criarSequenciaDeTrabalho`) e os
  dois jsx recusam DECUPADO_* (`_edRecusaDecupagem` / `_csRecusaDecupagem`);
- língua leiga: o aviso do card diz o que fez («criei … a partir de … — a
  original fica intacta»);
- a regra do dono «DECUPADO_* é intocável» tem guarda nas 9 funções de escrita
  do editar.jsx e na aterrissagem do criar_sequencia.jsx.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MOD = V4 / "sequencia-trabalho.js"
FLUXO = V4 / "fluxo.js"
GRADE = V4 / "grade.js"
PONTE = V4 / "ponte.js"
SOM = V4 / "som.js"
SEQCTX = V4 / "sequence-context.js"
FILA = V4 / "produzir-fila.js"
JSX_CRIAR = RAIZ / "jsx" / "criar_sequencia.jsx"
JSX_EDITAR = RAIZ / "jsx" / "editar.jsx"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"
SPEC = RAIZ / "docs" / "superpowers" / "specs" / "2026-08-26-sequencia-de-trabalho-design.md"


def _ler(p):
    return p.read_text(encoding="utf-8")


def test_modulo_novo_e_es5_estrito():
    src = _ler(MOD)
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr




def test_o_assistente_de_musica_passa_pela_guarda_de_escrita_e_manda_o_id_da_st():
    src = _ler(GRADE)
    assert 'fg.edicaoPronta({ escrever: true, motivo: "musica" })' in src
    # o id da ST viaja como 5º argumento — a activeSequence pode atrasar um tick
    assert 'VIBE.env.atalhoDesfazer(), String((alvoST && alvoST.sequenceId) || "")' in src
    assert "sessao.ctx.sequenceId = alvoST.sequenceId;" in src
    # guarda do painel antes de chamar o host
    assert "é uma sequência de decupagem — a música só entra numa cópia de trabalho" in src
    # linha stateful do card
    assert "linhaSequenciaDeTrabalho" in src


def test_o_fluxo_garante_a_st_na_escrita_e_so_aponta_na_leitura():
    src = _ler(FLUXO)
    assert "async function alvoDeTrabalho(ed, opcoes)" in src
    assert "async function edicaoProntaPraGrade(opcoesST)" in src
    assert "var alvo = await alvoDeTrabalho(ed, opcoesST);" in src
    assert "ed = alvo;" in src
    # aceite S4 (26/08): a guarda NUNCA recusa em silêncio — era o único
    # `return false` mudo, e quem chama (grade.js::confirmarMusica) lia como
    # «parei» e congelava o passo 1 do assistente sem dizer nada
    assert "a sequência de trabalho não ficou pronta" in src
    # quem planta/replanta/guarda grade ESCREVE; ler trilha/markers/playhead não cria ST
    assert src.count("edicaoProntaPraGrade({ escrever: true })") >= 3
    assert 'edicaoProntaPraGrade({ escrever: true, criar: false })' in src  # limpar guias não cria ST
    bloco_ler = src[src.index("async function lerTrilhaDaTimeline"):src.index("async function lerTrilhaDaTimeline") + 400]
    assert "edicaoProntaPraGrade()" in bloco_ler
    # exporta alvoAtual (em qual sequência e de qual origem) pro card
    assert "alvoAtual: function () {" in src
    # o guardião «gesto mutador não cria/ativa/renomeia sozinho» continua valendo
    trecho = src[src.index("async function garantirEdicaoAtiva"):src.index("// barra do topo do Montar")]
    assert "sequenciaTrabalho" not in trecho


def test_o_diretor_resolve_origem_x_st_antes_de_duplicar_e_nunca_clona_com_video():
    src = _ler(FLUXO)
    rodar = src[src.index("async function rodarDiretor"):src.index("function renderRefinar")]
    assert "VIBE.sequenciaTrabalho.alvoParaIdeia({ id: alvo.id, nome: alvo.nome })" in rodar
    assert rodar.index("alvoParaIdeia(") < rodar.index("await ponte.duplicarSeq")
    # reutiliza a ST vazia da origem OU duplica do MODELO (nunca a ativa com vídeo)
    assert "if (irma && planoST && planoST.reutilizar) {" in rodar
    assert "var modeloDup = (planoST && planoST.modelo && planoST.modelo.id) || alvo.id;" in rodar
    assert "ponte.duplicarSeq(modeloDup, nomeL, escolhaST || null)" in rodar
    # a seleção (referência) é lida na ORIGEM, com a foto congelada como reserva
    assert '[String((origemST && origemST.id) || alvo.id || "")]' in rodar
    assert "refST.selecaoRef.caminho" in rodar
    # popup de formato no GESTO, só quando nasce ST nova; cancelar não monta
    assert "VIBE.sequenciaTrabalho.perguntarFormato(" in rodar
    assert "Nada foi montado — a sequência de trabalho não foi criada." in rodar
    assert rodar.index("perguntarFormato(") < rodar.index("persistirRascunhoDiretor(d, false)")
    # a ST recebe a marca da ideia depois do vínculo com o plano
    assert "VIBE.sequenciaTrabalho.marcarIdeia(alvoMont.id, contextoPlano.editPlanId)" in rodar
    # nome: base sem sufixo (nunca encadeia) e a primeira cópia é a A
    assert "nomeA = nomeBaseST(nomeA);" in src
    assert 'for (var i = ehNomeEdicaoVibe(String(nomeA || "")) ? 1 : 0; i < 702; i++) {' in src


def test_a_fila_aterrissa_na_mesma_familia_sem_perguntar():
    src = _ler(FLUXO)
    pos = src.index("VIBE.montagemUI.aterrissarIdeia = function (dados) {")
    bloco = src[pos:pos + 3600]
    assert "stApi.alvoParaIdeia({ id: seqId, nome: seqNome })" in bloco
    assert "planoST.reutilizar" in bloco
    assert "ponte.duplicarSeq(modeloId, nomeNovo)" in bloco
    assert "stApi.marcarIdeia(alvo.id, idPlano)" in bloco
    assert "perguntarFormato" not in bloco, "nunca pergunta na execução da fila"
    # o plano congela o alvo na ST quando ela já existe na configuração
    fila = _ler(FILA)
    assert "function seqDeTrabalhoDe(seq)" in fila
    assert "sequenceId: stDaFila ? stDaFila.id : seq.id," in fila
    assert "origemId: stDaFila ? stDaFila.origemId : seq.id," in fila


def test_a_ponte_duplica_sem_video_e_inspeciona():
    src = _ler(PONTE)
    assert 'evalJsx("criarSequenciaDeTrabalho", [String(seqId || ""), String(novoNome || ""), w, h, fps, String(fmt.rota || "")]' in src
    assert 'evalJsx("criarDuplicarSequencia"' not in src, "o Diretor não usa mais o clone inteiro"
    assert 'evalJsx("criarInspecionarSequencia"' in src
    assert "inspecionarSeq: inspecionarSeq" in src


def test_familia_origem_st_nas_leituras_por_sequencia():
    src = _ler(FLUXO)
    assert "function mesmaFamiliaST(a, b)" in src
    assert "(vinculo === alvo || mesmaFamiliaST(vinculo, alvo))" in src        # camadasDoAlvo
    assert "mesmaFamiliaST(dona, String(sequenceId))" in src                     # trilhaValeParaAlvo
    assert "mesmaFamiliaST(seqPlantio, seqReal)" in src                          # lerGridReal
    assert "VIBE.sequenciaTrabalho.familiaDe(sequenceId).ids" in src             # origemInicialDiretor
    ctx = _ler(SEQCTX)
    assert "mesmaFamiliaST(texto(salvo.sequenceId), ctx.sequenceID)" in ctx      # vínculo por família
    som = _ler(SOM)
    assert "function recusarDecupagem(ctx)" in som
    assert som.count("recusarDecupagem(agora)") >= 4


def test_os_jsx_recusam_decupagem_em_toda_escrita():
    ed = _ler(JSX_EDITAR)
    assert "function _edRecusaDecupagem(seq)" in ed
    guardadas = ("editarInserirMusica", "editarGerarGrid", "editarQuantizarMarkers", "editarApagarMarkersLote",
                 "editarApagarMarkersPorGuid", "editarPromoverMarkerDrop", "editarPlantarMarkers",
                 "editarLimparGrid", "editarLimparGridLote")
    for fn in guardadas:
        i = ed.index("function %s(" % fn)
        assert "_edRecusaDecupagem(seq)" in ed[i:i + 700], "%s escreve sem guarda" % fn
    assert "function editarInserirMusica(pathStr, startStr, substituirJson, atalhoDesfazerStr, sequenceId)" in ed
    cs = _ler(JSX_CRIAR)
    assert "function _csRecusaDecupagem(seq)" in cs
    i = cs.index("function criarAplicarClips(")
    assert "_csRecusaDecupagem(seq)" in cs[i:i + 900]
    assert "function criarSequenciaDeTrabalho(origemId, novoNome, wStr, hStr, fpsStr, rotaStr)" in cs
    assert "function criarInspecionarSequencia(seqId)" in cs
    # clone → esvazia vídeo → renomeia → formato → abre; cópia que não esvaziou é descartada
    j = cs.index("function criarSequenciaDeTrabalho(")
    corpo = cs[j:j + 4000]
    for peca in ("origem.clone()", "_csEsvaziarVideo(nova)", "removerSequenciaPorId(nid0)", "_csAjustarFormato(nova, wStr, hStr, fpsStr)", "_abrirNoTimeline(nova)"):
        assert peca in corpo, peca
    assert corpo.index("_csEsvaziarVideo(nova)") < corpo.index("_csAjustarFormato(") < corpo.index("_abrirNoTimeline(nova)")
    # ticks NTSC exatos (o host recusa 8475667200,08)
    assert "return 8475667200;" in cs and "return 10594584000;" in cs and "return 4237833600;" in cs




def test_popup_no_padrao_visual_do_grading():
    mod = _ler(MOD)
    for peca in ('e.id = "st-css";', ".st-chip.on{background:#2b4a7a;border-color:#7ab0ff;color:#fff}",
                 ".st-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}",
                 ".st-grid-fps{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}",
                 ".st-rotulo{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;",
                 "text-align:right;outline:none}",
                 'el("span", "st-ico", iconeOrientacao(w, h))',
                 '"nome da sequência de trabalho"',
                 "mostraErro: function () { return st.tocado || st.tentouCriar; }"):
        assert peca in mod, peca
    # nenhum input do sistema sem a classe escura
    assert 'el("input", "st-num")' in mod and 'el("input", "st-campo-input")' not in mod


def test_lingua_leiga_e_ui_stateful():
    src = _ler(MOD)
    assert '"Criei «" + texto(st.nome) + "» a partir de «" + texto(origem.nome) + "» — a original fica intacta."' in src
    assert "Trabalhando em «" in src
    assert '"Nova sequência de trabalho a partir de «"' in src
    assert '"Criar sequência"' in src
    for rotulo in ("Igual à original", "Horizontal 1920×1080", "Vertical 1080×1920 (Reels/TikTok)",
                   "Quadrado 1080×1080", "4K horizontal 3840×2160", "4K vertical 2160×3840"):
        assert rotulo in src, rotulo
    assert "[23.976, 24, 25, 29.97, 30, 50, 59.94, 60]" in src
    # nenhum texto cru de máquina no popup
    assert "undefined" not in re.sub(r"typeof [a-zA-Z.]+ === \"undefined\"", "", src)
