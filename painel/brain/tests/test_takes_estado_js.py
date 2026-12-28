# -*- coding: utf-8 -*-
"""Estado visual da aba Takes no modulo JS real (R12)."""
import os
import subprocess


RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TAKES_JS = os.path.join(RAIZ, "extension-vibe", "js", "v4", "takes.js")


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
const takesPath = process.argv[2];
const VIBE = {
  views: {}, ui: {}, icons: {}, config: {},
  env: {isCEP:false, fs:null},
  estado: {dados:function(){return {};}, patch:function(){}, acao:function(){}}
};
const window = {VIBE:VIBE};
window.window = window;
const contexto = {window:window, console:console, JSON:JSON, Array:Array, Number:Number,
  String:String, Math:Math, Date:Date, Promise:Promise, setTimeout:setTimeout,
  clearTimeout:clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(takesPath, "utf8"), contexto, {filename:takesPath});
const estado = VIBE.takesEstadoUI;
assert.ok(estado, "takes.js precisa expor o contrato unico do estado visual");

if (caso === "snapshot") {
  const ref = {v:2, eventoId:"evento-a", orig:"F:/MIDIA/A.MOV", inFrame:120, src:"A"};
  const gravado = estado.serializar({
    filtros:{tema:["comida_bebida"], local:["cozinha"]}, busca:"prato", ordem:"dur",
    scroll:486, maisAberto:true, zoom:260, selecionadosRefs:[ref],
    marcadosNomes:["Evento A", "Evento B"], eventosDefinidos:true,
    eventosConfirmados:true, usadosVisiveis:false
  });
  const reidratado = estado.normalizar(gravado);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(reidratado.filtros)), {
    tema:["comida_bebida"], local:["cozinha"]
  });
  assert.strictEqual(reidratado.busca, "prato");
  assert.strictEqual(reidratado.ordem, "dur");
  assert.strictEqual(reidratado.scroll, 486);
  assert.strictEqual(reidratado.maisAberto, true);
  assert.strictEqual(reidratado.zoom, 260);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(reidratado.selecionados)), [ref]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(reidratado.eventos)), ["Evento A", "Evento B"]);
  assert.strictEqual(reidratado.eventosDefinidos, true);
  assert.strictEqual(reidratado.eventosConfirmados, true);
  assert.strictEqual(reidratado.usadosVisiveis, false);
} else if (caso === "legado-vazio") {
  const reidratado = estado.normalizar({eventos:[]});
  assert.strictEqual(reidratado.eventosConfirmados, false,
    "[] legado não prova que o editor escolheu deixar todos os acervos vazios");
} else if (caso === "vazio-confirmado") {
  const reidratado = estado.normalizar({eventos:[], eventosConfirmados:true});
  assert.strictEqual(reidratado.eventosConfirmados, true);
} else if (caso === "sem-default") {
  const ativo = {id:"a", nome:"Cozinha e comida", ativo:true, marcado:true};
  const alvo = {todos:[ativo], selecionados:[ativo], ativo:ativo};
  assert.deepStrictEqual(JSON.parse(JSON.stringify(estado.eventosExplicitos(alvo, [], true))), []);
} else if (caso === "multi") {
  const a = {id:"a", nome:"Casamento"};
  const b = {id:"b", nome:"Formatura"};
  const c = {id:"c", nome:"Corporativo"};
  const escolhidos = estado.eventosExplicitos({todos:[a,b,c]}, ["Casamento", "Corporativo"], false);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(escolhidos)), [a,c]);
} else if (caso === "zoom-limites") {
  assert.strictEqual(estado.normalizar({zoom:20}).zoom, 120);
  assert.strictEqual(estado.normalizar({zoom:999}).zoom, 320);
  assert.strictEqual(estado.normalizar({}).zoom, 160);
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar(caso):
    return subprocess.run(
        ["node", "-e", HARNESS, caso, TAKES_JS],
        cwd=RAIZ, capture_output=True, text=True,
    )


def test_snapshot_reidrata_filtros_scroll_cards_e_multiplos_acervos():
    r = _rodar("snapshot")
    assert r.returncode == 0, r.stdout + r.stderr


def test_sem_escolha_explicita_nao_promove_o_acervo_ativo():
    r = _rodar("sem-default")
    assert r.returncode == 0, r.stdout + r.stderr


def test_escolha_multipla_carrega_somente_os_acervos_marcados():
    r = _rodar("multi")
    assert r.returncode == 0, r.stdout + r.stderr


def test_zoom_das_miniaturas_tem_default_e_limites_seguros():
    r = _rodar("zoom-limites")
    assert r.returncode == 0, r.stdout + r.stderr


def test_lista_vazia_legada_nao_bloqueia_fallback_do_evento_ativo():
    r = _rodar("legado-vazio")
    assert r.returncode == 0, r.stdout + r.stderr


def test_editor_pode_confirmar_lista_vazia_intencionalmente():
    r = _rodar("vazio-confirmado")
    assert r.returncode == 0, r.stdout + r.stderr
