# -*- coding: utf-8 -*-
"""Fases 2 e 3 + transversal do nome (spec 2026-07-20-eventos-na-aba-takes §6/§7/§9).

Painel e' ES5 estrito e roda dentro do CEP: aqui a gente trava a FIACAO por
contrato de fonte (grep na string do fluxo.js + node --check). A transversal do
nome (§9) e' travada por contrato FUNCIONAL, porque `seq_nome_de` e' Python puro.

Roda SO' este arquivo:
  PYTHONIOENCODING=utf-8 py -3.12 -m pytest brain/tests/test_eventos_montagem.py -q
"""
import os
import re
import subprocess

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V4 = os.path.join(RAIZ, "extension-vibe", "js", "v4")


def _ler(nome):
    return open(os.path.join(V4, nome), encoding="utf-8").read()


# ---- Fase 2 (§6): Diretor IA recebe um --acervo por evento marcado ----------
def _gerador():
    """diretor-args.js: o gerador ÚNICO de argv do Diretor (WP1)."""
    import pathlib
    return (pathlib.Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4"
            / "diretor-args.js").read_text(encoding="utf-8")


def test_fase2_helper_le_a_fonte_da_verdade_dos_marcados():
    src = _ler("fluxo.js")
    assert "function acervosDaMontagem" in src
    assert "ponte.eventosSelecionados(mem || {}, ponte.pastaTrabalho())" in src


def test_fase2_sem_marcados_ou_so_ativo_nao_passa_nada():
    """Contraprova: linha de comando byte-a-byte a de hoje quando nada (ou so' o
    acervo ATIVO) esta' marcado -> a prova de regressao do Diretor IA."""
    src = _ler("fluxo.js")
    assert "escolhidos.length === 1 && escolhidos[0].ativo" in src


def test_fase2_fia_um_acervo_por_evento_na_chamada_do_diretor():
    src = _ler("fluxo.js")
    # o painel constroi a lista a partir da memoria fresca da estacao de montagem
    assert "acervosDaMontagem(mont.mem" in src
    # e empurra um --acervo por nome nos args do diretor.py
    assert "pedido.acervos = acervosMont.slice();" in src
    assert 'args.push("--acervo", str(nome))' in _gerador()


def test_nome_multi_evento_e_rotulo_e_nunca_renomeia_a_edicao():
    """Reuniao de 21/jul (bug das "duas verdades"): a montagem NUNCA renomeia a
    sequencia — o alvo e sempre "VIBE > EDICAO A/B/C" (guarda ehNomeEdicaoVibe +
    todo Montar vira irma). O nome multi-evento sobrevive como ROTULO de
    exibicao no modal, nao como nome da timeline."""
    src = _ler("fluxo.js")
    assert "function rotuloMontagemEventos" in src
    assert "nomesDaMontagem" in src
    # a renomeacao morreu (era a raiz do abort "overwrite de B-roll recusado")
    assert "ponte.renomearSeq(alvoMont.id, rotuloMontagem)" not in src
    assert "function ehNomeEdicaoVibe" in src
    # o modal mostra a origem e a irmã REAIS; o evento continua como contexto
    assert '"Duplico a «" + htmlSeguroMontagem(alvo.nome) + "» numa <b>" +' in src
    assert 'htmlSeguroMontagem(nomeNovoMontagem) + "</b> e monto lá" +' in src
    assert '" (evento: " + htmlSeguroMontagem(rotuloMontagem) + ")"' in src


# ---- Fase 3 (§7): "montar na batida" une o OURO de todos os eventos ---------
def test_fase3_reune_ouro_de_varios_eventos_num_pool():
    src = _ler("fluxo.js")
    assert "function _ouroMultiEvento" in src
    # cada clipe leva o evento e o manifesto DELE pra resolver a midia certa
    assert "o.evento = descritor.ativo" in src
    assert "o.eventoId = descritor.id" in src
    assert "o.eventoManifesto = alvo" in src
    # original resolvido no manifesto do PROPRIO evento (src sozinho e' ambiguo)
    assert "o._orig = origs[tk.src] || tk.src" in src


def test_fase3_montar_assistindo_consome_o_pool_multi_evento():
    src = _ler("fluxo.js")
    # deixou de ler so' o ativo: agora consome o pool unido dos marcados
    assert "_ouroMultiEvento()" in src
    # a resolucao do original no laco passa a usar o _orig DO TAKE (nao um origs unico)
    assert "var orig = t._orig || t.src" in src


def test_fase3_resolve_manifesto_do_evento_colocalizado_ou_gravado():
    src = _ler("fluxo.js")
    assert "ponte.eventosSelecionados(mem, pasta)" in src


# ---- Transversal (§9): nome do bin/sequencia referencia o EVENTO ------------
def test_transversal_nome_da_sequencia_deriva_do_evento_no_python():
    """`seq_nome_de` e' o mecanismo 'seq_nome' fechado no QA de 15/jul: o nome da
    timeline sai do MANIFESTO do acervo, NUNCA de uma constante generica."""
    from brain import xml_acervo as XA
    assert XA.seq_nome_de("C:/p/ACERVO_feira_manifest.json") == "ACERVO_feira"
    assert (XA.seq_nome_de("C:/p/ACERVO_pre-internato_movimento_manifest.json")
            == "ACERVO_pre-internato_movimento")
    # projeto antigo, sem acervo nomeado -> nome legado (INVARIANTE preservado)
    assert XA.seq_nome_de(None) == "DECUPADO_OURO"


def test_transversal_painel_deriva_o_nome_e_nao_crava_generico():
    src = _ler("fluxo.js")
    # o nome da timeline no painel sai de dec.movimento (o evento ativo), com o
    # nome REAL do Premiere ganhando; nunca um literal generico cravado.
    assert "function baseDecupagem" in src
    assert "seqNomeReal || baseDecupagem(tipo)" in src


# ---- Portao ES5 (o painel roda no CEP, sem arrow/const/let/template) --------
def test_painel_continua_es5_estrito_fluxo():
    caminho = os.path.join(V4, "fluxo.js")
    r = subprocess.run(["node", "--check", caminho], capture_output=True, text=True)
    assert r.returncode == 0, "fluxo.js: " + r.stderr
    assert not re.search(r"=>", _ler("fluxo.js")), \
        "fluxo.js tem arrow function (ES5 quebra no CEP)"


# ---- Spec irmã: blocos por evento + âncoras contextuais -------------------
def test_blocos_persistem_ordem_e_so_entao_passam_flag_cli():
    src = _ler("fluxo.js")
    assert "function normalizarDiretorFontes" in src
    assert "diretorFontes" in src
    assert "pedido.blocos = acervosMont;" in src
    assert 'args.push("--blocos", typeof p.blocos === "string" ? p.blocos : JSON.stringify(p.blocos));' in _gerador()
    assert 'modo === "blocos"' in src


def test_nome_de_acervo_na_ordem_vai_como_texto_literal():
    src = _ler("fluxo.js")
    assert "rotuloFonte.textContent = (indice + 1) + \". \" + nome" in src
    assert 'h("span", null, (indice + 1) + ". " + nome)' not in src


def test_blocos_e_ancoras_normalizam_e_so_persistem_ao_concluir():
    caminho = os.path.join(V4, "fluxo.js")
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let salvos = [], abas = [], projeto = "projeto-A", trocasProjeto = [];
const VIBE = {
  estacoes:{}, views:{}, config:{PROJECT:"C:/vibe"}, ui:{}, icons:{},
  estado:{projetoAtual:function(){return projeto;},
    assinarProjeto:function(fn){trocasProjeto.push(fn);}},
  fila:{}, proxyVigia:{}, briefing:{}, env:{},
  ponte:{CANCELADO:{}, salvarMemoria:function(p){salvos.push(p);}},
  nav:{irAba:function(a){abas.push(a);}}
};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,
 String,Boolean,Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,
 setTimeout:function(){return 0;},clearTimeout:function(){},
 setInterval:function(){return 0;},clearInterval:function(){}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context,{filename:"fluxo.js"});
const F=VIBE.diretorFontesUI, A=VIBE.diretorAncorasUI;
assert.strictEqual(JSON.stringify(A.dropsDaMusica(
  {fase_s:1,dur_s:8,drops:[6,0,2,6]},true)),JSON.stringify([2,6]));
assert.strictEqual(JSON.stringify(A.dropsDaMusica(
  {fase_s:1,dur_s:8,drops:[6,0,2,6]},false)),JSON.stringify([0,2,6]));
assert.strictEqual(JSON.stringify(F.normalizar(null,["A","B"])),
  JSON.stringify({modo:"misturado",ordem:["A","B"]}));
assert.strictEqual(JSON.stringify(F.normalizar({modo:"blocos",ordem:["constructor","__proto__","toString"]},
  ["constructor","__proto__","toString"])),
  JSON.stringify({modo:"blocos",ordem:["constructor","__proto__","toString"]}));
const cfg=F.normalizar({modo:"blocos",ordem:["B","SUMIU","A"]},["A","B","C"]);
assert.strictEqual(JSON.stringify(cfg),JSON.stringify({modo:"blocos",ordem:["B","A","C"],ausentes:["SUMIU"]}));
assert.strictEqual(JSON.stringify(F.mover(cfg,"B",1).ordem),JSON.stringify(["A","B","C"]));
assert.strictEqual(A.iniciar([{indice:0,tempo:4,rotulo:"Drop 1"},{indice:2,tempo:9,rotulo:"Drop 3"}],[]),true);
assert.strictEqual(abas.pop(),"takes");
assert.strictEqual(A.escolher({acervo:"A",orig:"F:/A.mov",in:1.25}),true);
A.cancelar();
assert.strictEqual(salvos.length,0);
assert.strictEqual(abas.pop(),"montar");
A.iniciar([{indice:0,tempo:4,rotulo:"Drop 1"}],[]);
A.escolher({acervo:"A",orig:"F:/A.mov",in:1.25});
projeto = "projeto-B";
trocasProjeto.forEach(function(fn){fn();});
assert.strictEqual(A.ativo(),false);
assert.strictEqual(salvos.length,0);
projeto = "projeto-A";
A.iniciar([{indice:0,tempo:4,rotulo:"Drop 1"}],[]);
A.escolher({acervo:"A",orig:"F:/A.mov",in:1.25});
A.concluir();
assert.strictEqual(salvos.length,1);
assert.strictEqual(JSON.stringify(salvos[0].diretorAncoras),
  JSON.stringify([{drop:0,acervo:"A",orig:"F:/A.mov",in:1.25}]));
'''
    r = subprocess.run(["node", "-e", harness, caminho], capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    assert r.returncode == 0, r.stdout + r.stderr


def test_ancoras_gravam_tmp_e_passam_flag_cli():
    src = _ler("fluxo.js")
    assert "VIBE.diretorAncorasUI" in src
    assert "diretorAncoras" in src
    assert "pedido.ancoraPath = caminhoAncorasDiretor;" in src
    assert 'args.push("--ancora", str(p.ancoraPath))' in _gerador()
    assert 'ponte.gravarTmp("diretor_ancoras_"' in src
    assert "opcaoAvisosDiretor.avisos_ancoras" in src
    assert "opcaoAvisosDiretor.avisos_blocos" in src
    assert "O Diretor continuou com estes avisos" in src


def test_diretor_revalida_cancelamento_entre_etapas_do_host():
    src = _ler("fluxo.js")
    assert "function cancelarSePedido(idFila)" in src
    assert src.count("cancelarSePedido(idFilaDiretor)") >= 12
    aplicar = src.index("await aplicarClipsResolvendoMidias(alvoMont.id")
    revalidar = src.index("cancelarSePedido(idFilaDiretor)", aplicar)
    concluir = src.index('marcarFeito("montar", true)', revalidar)
    assert aplicar < revalidar < concluir
    foco_final = src.rindex("await ponte.ativarSeq(alvoMont)", revalidar, concluir)
    sem_cancelar = src.rindex("VIBE.filaAcoes = null", revalidar, foco_final)
    sucesso = src.index('ui.toast("Montei « "', foco_final)
    assert sem_cancelar < foco_final < sucesso < concluir


def test_fluxo_de_ancora_nasce_no_diretor_e_e_contextual_nos_takes():
    fluxo = _ler("fluxo.js")
    takes = _ler("takes.js")
    assert "Escolher takes dos drops" in fluxo
    assert "iniciarFluxoAncorasDiretor" in fluxo
    assert "VIBE.diretorAncorasUI.ativo()" in takes
    assert 'h("button", "tk-ancora"' in takes
    # O botão do card só pode nascer dentro do gate contextual.
    gate = takes.index("VIBE.diretorAncorasUI.ativo()")
    botao = takes.index('h("button", "tk-ancora"')
    assert gate < botao
