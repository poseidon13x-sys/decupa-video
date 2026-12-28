# -*- coding: utf-8 -*-
"""C8 — o único furo declarado em aberto da rodada 9.

Um trabalho pesado pedido POR VOCÊ (ex.: transcrever fala) entra pausado
quando a fila já está ocupada. Ao clicar em "continuar", o painel respondia
"Não achei de onde este trabalho começou. Abra Produzir ▸ Brutos para continuar." —
e a fila continuava parada. A contradição era visível no mesmo objeto: o
painel oferecia CANCELAR aquele trabalho (logo, sabia de quem era) e ao
mesmo tempo jurava não saber de onde ele veio.

Estes testes rodam o fluxo.js de verdade, com a fila e a ponte de mentira."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
FILA_UI_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila-ui.js"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
function nada() {}
function elemento() {
  return { style:{}, children:[], listeners:{}, textContent:"", innerHTML:"", tagName:"DIV",
    setAttribute:nada, appendChild:function (c) { this.children.push(c); }, removeChild:nada,
    addEventListener:function (n, f) { this.listeners[n] = f; },
    querySelector:function () { return null; }, querySelectorAll:function () { return []; },
    classList:{ add:nada, remove:nada, toggle:nada, contains:function () { return false; } } };
}
const toasts = [], assinantes = [];
let despausou = 0, trabalhos = [], pipelineRodou = 0;
const filaStub = {
  listar:function () { return trabalhos.slice(); },
  registrar:function (d) {
    const t = { id:d.id, tipo:d.tipo, origem:d.origem, rotulo:d.rotulo, estado:"na_fila",
      progresso:d.progresso || { feito:0, total:0 } };
    trabalhos.push(t); return t;
  },
  assinar:function (fn) { assinantes.push(fn); },
  continuar:function () { despausou++; },
  pausada:function () { return true; },
  atualizar:nada, concluir:nada, falhar:nada, cancelar:nada, descartar:nada
};
const VIBE = {
  ui:{ h:function () { return elemento(); }, toast:function (m) { toasts.push(m); },
       botao:function () { return elemento(); }, statusBar:function () { return { el:elemento() }; },
       modal:nada, famClass:function () { return ""; } },
  icons:{ svg:function () { return ""; }, el:function () { return elemento(); } },
  estado:{ dados:function () { return {}; }, patch:nada, acao:nada, definirProjeto:nada },
  ponte:{ CANCELADO:{}, lerMemoria:function () { return {}; }, salvarMemoria:nada,
          disponivel:function () { return false; }, ocupado:function () { return false; },
          pastaTrabalho:function () { return "C:/tmp/_decupar"; },
          gravarTmp:function () { return "C:/tmp/manifest.json"; },
          BRAIN:"C:/brain",
          // devolve uma promessa que nunca resolve: o teste só precisa saber
          // que o trabalho COMEÇOU, não esperar o pipeline inteiro
          rodarPython:function () { pipelineRodou++; return new Promise(function () {}); } },
  fila:filaStub, proxyVigia:{}, briefing:{}, env:{ isCEP:false }
};
const ctx = { window:{ VIBE:VIBE },
  document:{ createElement:elemento, getElementById:function () { return null; },
             body:elemento(), addEventListener:nada },
  localStorage:{ getItem:function () { return null; }, setItem:nada },
  Promise, JSON, Array, Number, String, Math, Date, setTimeout, clearTimeout,
  isFinite, parseInt, parseFloat, console, RegExp, Object, Error,
  encodeURIComponent, decodeURIComponent };
ctx.window.window = ctx.window; ctx.window.document = ctx.document;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, { filename:"fluxo.js" });

const caso = process.argv[2];

function pedirTranscricaoManual() {
  VIBE.fluxoFala.transcreverCompleta({ clipes:[{ caminho:"F:/a.mp4" }, { caminho:"F:/b.mp4" }] })
    ["catch"](function () {});
  return trabalhos[trabalhos.length - 1];
}

if (caso === "manual-pausado-continua") {
  const trab = pedirTranscricaoManual();
  assert.strictEqual(trab.estado, "na_fila", "com a fila ocupada o trabalho entra esperando");
  assert.strictEqual(trab.origem, "voce", "foi VOCE que pediu");
  // o painel JA sabe de quem e o trabalho: ele oferece cancelar este mesmo id
  assert.strictEqual(VIBE.filaFluxos.cancelamento(trab).pode, true);
  // ...entao o continuar nao pode fingir que nao sabe de onde ele veio
  assert.strictEqual(VIBE.filaFluxos.continuar(trab), true,
    "continuar tem que reconhecer o trabalho manual que ele mesmo pos na fila");
  assert.strictEqual(despausou, 1, "e destravar a fila pra ele comecar");
  console.log("OK");
} else if (caso === "diretor-sem-ligacao-continua-recusando") {
  // regressao: montagem do Diretor cuja closure morreu no reload continua
  // sendo recusada — a mensagem dela e outra e tem que continuar aparecendo
  const orfao = { id:"fila-diretor-999", tipo:"diretor", origem:"voce",
    rotulo:"montando com o Diretor", estado:"na_fila" };
  assert.strictEqual(VIBE.filaFluxos.continuar(orfao), false);
  assert.strictEqual(despausou, 0, "recusar nao destrava a fila");
  console.log("OK");
} else if (caso === "trabalho-estranho-continua-recusando") {
  // honestidade ao contrario: um id que o painel nunca armou nao pode virar
  // um "ok" falso
  const estranho = { id:"fila-transcricao-desconhecida", tipo:"transcricao",
    origem:"voce", rotulo:"transcrevendo fala", estado:"na_fila" };
  assert.strictEqual(VIBE.filaFluxos.continuar(estranho), false);
  assert.strictEqual(despausou, 0);
  console.log("OK");
} else if (caso === "manual-pausado-comeca-quando-liberado") {
  const trab = pedirTranscricaoManual();
  assert.strictEqual(VIBE.filaFluxos.continuar(trab), true);
  // a fila destravou e promoveu o trabalho: os assinantes disparam o inicio
  assert.strictEqual(pipelineRodou, 0, "pausado, nada roda");
  trabalhos[0].estado = "rodando";
  assinantes.forEach(function (fn) { fn(trabalhos.slice(), false); });
  setTimeout(function () {
    assert.strictEqual(pipelineRodou, 1,
      "liberado, o trabalho COMECA — a origem sobreviveu a pausa");
    console.log("OK");
  }, 0);
}
"""


def _rodar(caso):
    out = subprocess.run(["node", "-e", HARNESS, "--", str(FLUXO_JS), caso],
                         cwd=RAIZ, capture_output=True, text=True, timeout=90)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_trabalho_manual_pausado_nao_perde_a_origem_no_continuar():
    _rodar("manual-pausado-continua")


def test_montagem_do_diretor_sem_ligacao_continua_sendo_recusada():
    _rodar("diretor-sem-ligacao-continua-recusando")


def test_id_que_o_painel_nunca_armou_nao_vira_ok_falso():
    _rodar("trabalho-estranho-continua-recusando")


def test_trabalho_liberado_comeca_e_segue_sendo_do_painel():
    _rodar("manual-pausado-comeca-quando-liberado")


def test_a_faixa_da_fila_so_diz_que_nao_sabe_quando_nao_sabe_mesmo():
    """A frase honesta continua existindo — ela agora só aparece nos casos em
    que o painel realmente perdeu a ligação (reload)."""
    src = FILA_UI_JS.read_text(encoding="utf-8")
    assert "Não achei de onde este trabalho começou" in src
    assert "VIBE.filaFluxos.continuar(m.atual)" in src
