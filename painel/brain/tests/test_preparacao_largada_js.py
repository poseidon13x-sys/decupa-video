# -*- coding: utf-8 -*-
"""Largada da Preparação automática: seleção, validação, plano e textos."""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "largada.js"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const L = VIBE.largada;

// ---- selecao de LISTA: o clique alterna o item e mantem o resto
let sel = L.alternar(null, 2, {});
assert.deepStrictEqual(L.indicesMarcados(sel), [2]);
sel = L.alternar(sel, 5, {shift: true});               // Shift marca o intervalo
assert.deepStrictEqual(L.indicesMarcados(sel), [2,3,4,5]);
assert.strictEqual(sel.ancora, 2);                     // ancora NAO se move no shift
sel = L.alternar(sel, 3, {});                          // clique alterna 1
assert.deepStrictEqual(L.indicesMarcados(sel), [2,4,5]);
sel = L.alternar(sel, 3, {});
assert.deepStrictEqual(L.indicesMarcados(sel), [2,3,4,5]);
// REGRESSAO: clicar num item NAO pode apagar o que ja estava marcado
sel = L.alternar(sel, 9, {});
assert.deepStrictEqual(L.indicesMarcados(sel), [2,3,4,5,9]);
// shift para TRAS tambem funciona
let s2 = L.alternar(null, 6, {});
s2 = L.alternar(s2, 3, {shift: true});
assert.deepStrictEqual(L.indicesMarcados(s2), [3,4,5,6]);
assert.deepStrictEqual(L.indicesMarcados(L.todos(3)), [0,1,2]);
assert.deepStrictEqual(L.indicesMarcados(L.nenhum()), []);

// ---- arquivos e bytes
const lista = [{nome:"A.MOV",bytes:100},{nome:"B.MOV",bytes:200},{nome:"C.MOV",bytes:300}];
const s3 = L.alternar(L.alternar(null,0,{}),2,{});
assert.deepStrictEqual(L.arquivosMarcados(lista,s3).map(x=>x.nome), ["A.MOV","C.MOV"]);
assert.strictEqual(L.bytesMarcados(lista,s3), 400);

// ---- somar sem duplicar: escolher de novo no Explorer nao repete o take
const A = {nome:"A.MOV", caminho:"E:\\CARTAO\\A.MOV", bytes:10};
const B = {nome:"B.MOV", caminho:"E:\\CARTAO\\B.MOV", bytes:20};
const C = {nome:"C.MOV", caminho:"E:\\CARTAO\\C.MOV", bytes:30};
let r = L.somar([A, C], [B]);
assert.deepStrictEqual(r.lista.map(x=>x.nome), ["A.MOV","B.MOV","C.MOV"]);
assert.strictEqual(r.novos, 1);
assert.strictEqual(r.jaTinha, 0);
r = L.somar(r.lista, [{nome:"b.mov", caminho:"E:/CARTAO/b.mov"}]);  // barra e caixa diferentes
assert.strictEqual(r.lista.length, 3);
assert.strictEqual(r.novos, 0);
assert.strictEqual(r.jaTinha, 1);
assert.deepStrictEqual(L.indicesDe(r.lista, ["E:/CARTAO/C.MOV"]), [2]);
// prefixo estendido do Windows aponta para o MESMO arquivo, não é outro take
r = L.somar(r.lista, [{nome:"B.MOV", caminho:"\\\\?\\E:\\CARTAO\\B.MOV"}]);
assert.strictEqual(r.lista.length, 3);
assert.strictEqual(r.jaTinha, 1);
// UNC estendido também precisa casar com o UNC comum
const unc = {nome:"U.MOV", caminho:"\\\\SERVIDOR\\MIDIA\\U.MOV", bytes:4};
r = L.somar(r.lista, [unc]);
r = L.somar(r.lista, [{nome:"U.MOV", caminho:"\\\\?\\UNC\\SERVIDOR\\MIDIA\\U.MOV"}]);
assert.strictEqual(r.jaTinha, 1);
// marcar SOMA, nunca desmarca o que ja estava
assert.deepStrictEqual(L.indicesMarcados(L.marcar(L.marcar(L.nenhum(), [0]), [2])), [0,2]);
// remarcar preserva as marcas quando a lista reordena
const antes = [B, C], selAntes = L.marcar(L.nenhum(), [1]);   // C.MOV marcado
const depois = L.somar(antes, [A]).lista;                     // A,B,C -> C virou 2
assert.deepStrictEqual(L.indicesMarcados(L.remarcar(antes, selAntes, depois)), [2]);
// homônimos em pastas diferentes continuam identidades distintas
const h1 = {nome:"P1.MOV", caminho:"E:/100/P1.MOV"};
const h2 = {nome:"P1.MOV", caminho:"E:/101/P1.MOV"};
const homonimos = L.somar([], [h1, h2]).lista;
assert.strictEqual(homonimos.length, 2);
assert.deepStrictEqual(L.indicesDe(homonimos, ["E:/101/P1.MOV"]), [1]);

// ---- validacao
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:3,
  etapas:{proxies:true}}), []);
let f = L.validar({modo:"cartao", origem:"E:/DCIM", nomeLote:"X", selecionados:3,
  etapas:{backup:true, proxies:true}});
assert.ok(f.some(m => m.includes("destino")));
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:0, etapas:{proxies:true}});
assert.ok(f.some(m => m.includes("ao menos um arquivo")));
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2, etapas:{}});
assert.ok(f.some(m => m.includes("ao menos uma etapa")));
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"DCIM", nomesEmUso:["dcim"],
  selecionados:2, etapas:{proxies:true}});
assert.ok(f.some(m => m.includes("Já existe um lote")));
// cartão nunca é processado direto: sem backup, a tela manda usar o modo pasta
f = L.validar({modo:"cartao", origem:"E:/DCIM", destino:"F:/EVENTO", nomeLote:"X",
  selecionados:2, etapas:{backup:false, proxies:true}});
assert.ok(f.some(m => m.includes("Backup")));
// movimento sem proxies (e sem proxies prontos) e barrado: gate anti-originais
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2, etapas:{movimento:true}});
assert.ok(f.some(m => m.includes("precisa de proxies")));
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2,
  etapas:{movimento:true}, temProxiesProntos:true}), []);
// fala por selecao exige marcados
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2, etapas:{fala:true},
  falaModo:"selecao", falaSelecionados:0});
assert.ok(f.some(m => m.includes("tem fala")));

// ---- plano
const plano = L.montarPlano({
  modo:"cartao", origem:"E:/DCIM/100", destino:"F:/EVENTO/BRUTOS", nomeBin:"BRUTOS",
  nomeLote:"CARTÃO A", idLote:"cartao-a",
  selecao:["E:/DCIM/100/P1.MOV"], etapas:{backup:true, proxies:true, movimento:true, fala:false},
  falaModo:"todos", escala:"quarto", presetNome:"H.264 MP4", criadoEm:"2026-07-26T04:00:00+00:00"});
assert.strictEqual(plano.versao, 1);
assert.strictEqual(plano.modo, "cartao");
assert.strictEqual(plano.destino, "F:/EVENTO/BRUTOS");
assert.strictEqual(plano.nomeLote, "CARTÃO A");
assert.strictEqual(plano.idLote, "cartao-a");
assert.strictEqual(plano.etapas.backup, true);
assert.strictEqual(plano.preset.escala, "quarto");
assert.strictEqual(plano.preset.codec, "prores");
assert.strictEqual(plano.etapas.fala, false);
assert.strictEqual(plano.estado.fase, "criado");
assert.strictEqual(plano.aterrissagem.estado, "pendente");
// modo pasta: destino = a propria origem (nada e copiado)
const p2 = L.montarPlano({modo:"pasta", origem:"F:/JA/COPIADO", selecao:["F:/JA/COPIADO/A.MOV"],
  nomeLote:"PASTA DRONE", idLote:"pasta-drone", etapas:{backup:false, proxies:true}, codec:"h264"});
assert.strictEqual(p2.destino, "F:/JA/COPIADO");
assert.strictEqual(p2.nomeLote, "PASTA DRONE");
assert.strictEqual(p2.etapas.backup, false);
assert.strictEqual(p2.preset.codec, "h264");
assert.ok(L.CODECS.some(c => c.id === "prores"));
assert.ok(L.ESCALAS.some(e => e.id === "adaptativa"));

// ---- textos
assert.strictEqual(L.fmtBytes(1073741824), "1.0 GB");
assert.ok(L.resumo({modo:"cartao", selecionados:132, bytes:92341796352,
  etapas:{backup:true, proxies:true, movimento:true, fala:true}, escala:"metade", falaModo:"todos"})
  .includes("copiar 132 arquivos"));

// R3: cada entrada preserva identidade e nome; nenhuma vira um balaio único.
const lotes = [
  L.montarPlano({modo:"cartao", origem:"E:/A", destino:"F:/EVENTO", nomeLote:"CARTÃO A",
    idLote:"a", selecao:["E:/A/A.MOV"], etapas:{backup:true}}),
  L.montarPlano({modo:"cartao", origem:"G:/B", destino:"F:/EVENTO", nomeLote:"CARTÃO B",
    idLote:"b", selecao:["G:/B/B.MOV"], etapas:{backup:true}}),
  L.montarPlano({modo:"pasta", origem:"F:/DRONE", nomeLote:"PASTA DRONE",
    idLote:"drone", selecao:["F:/DRONE/D.MOV"], etapas:{proxies:true}})
];
assert.deepStrictEqual(lotes.map(x=>x.nomeLote), ["CARTÃO A","CARTÃO B","PASTA DRONE"]);
assert.strictEqual(new Set(lotes.map(x=>x.idLote)).size, 3);
assert.deepStrictEqual(lotes.map(x=>x.selecao), [
  ["E:/A/A.MOV"], ["G:/B/B.MOV"], ["F:/DRONE/D.MOV"]]);

// ---- progresso
const pr = L.progressoDoPlano({estado:{fase:"proxies", progresso:{feitos:4, total:10, atual:"P1.MOV"}}});
assert.strictEqual(pr.feito, 4);
assert.ok(pr.rotulo.includes("Gerando proxies"));
assert.strictEqual(pr.terminou, false);
assert.strictEqual(L.progressoDoPlano({estado:{fase:"concluida"}}).terminou, true);
assert.strictEqual(L.progressoDoPlano({estado:{fase:"erro", erro:"ambiente"}}).erro, "ambiente");

// ---- relatorio honesto
const linhas = L.linhasRelatorio({
  modo:"cartao", selecao:["a","b"], etapas:{proxies:true, movimento:true, fala:true},
  saidas:{resumo_movimento:{}, resumo_fala:{indisponivel:"componente nao instalado"}},
  relatorio:{copiados:2, proxies:1, contingencia:["B.MOV"],
             avisos_proxy:{"E.MOV":"matriz de cor diferente (bt709 -> smpte170m)"},
             ilegiveis:[{nome:"C.MOV"}], falhas:{"D.MOV":"cabo ruim"}}});
const txt = linhas.map(l => l.texto).join(" | ");
assert.ok(txt.includes("Backup: 2 de 2"));
assert.ok(txt.includes("aguardando o Media Encoder"));
// cosmetico relaxado avisa em vez de calar: 1 proxy serve, com metadado diferente
assert.ok(txt.includes("metadado diferente"), txt);
assert.ok(txt.includes("servem para editar") || txt.includes("serve para editar"), txt);
assert.ok(txt.includes("componente nao instalado"));
assert.ok(txt.includes("C.MOV"));
assert.ok(txt.includes("cabo ruim"));
assert.ok(linhas.filter(l => l.tom === "aviso").length >= 4);
console.log("OK");
"""


def test_largada_logica_pura():
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout


# ---------------------------------------------------------------------------
# Material e fala sao DUAS funcoes. Este teste existe por um conflito real: o
# editor escolheu no Explorer o take que tinha fala e o sistema entendeu que a
# lista inteira era aquele arquivo — copiou e gerou proxy de UM take so, com o
# resto do cartao de fora. Se ele tivesse ido dormir, acordaria com o evento
# pela metade.
MOD_UI = RAIZ / "extension-vibe" / "js" / "v4" / "largada-ui.js"

HARNESS_TELA = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
// tocos: a tela so precisa deles pra CARREGAR; nada de DOM entra nas funcoes testadas
VIBE.ui = { h: function () { return { appendChild: function () {} }; },
            famClass: function () { return ""; },
            botao: function () { return {}; }, toast: function () {} };
VIBE.ponte = { corrente: {} };
globalThis.document = { getElementById: function () { return null; },
                        createElement: function () { return { style: {}, addEventListener: function () {} }; },
                        head: { appendChild: function () {} }, body: { appendChild: function () {} } };
vm.runInThisContext(fs.readFileSync(process.argv[2], "utf8"), {filename: process.argv[2]});
const L = VIBE.largada, UI = VIBE.largadaUI;

const f = { lista: [], sel: L.nenhum(), selFala: L.nenhum(), origem: "", erro: "" };

// material escolhido no Explorer entra na lista ja marcado
UI.adotarEscolha(f, ["E:\\CARTAO\\A.MOV", "E:\\CARTAO\\B.MOV", "E:\\CARTAO\\C.MOV"]);
assert.strictEqual(f.lista.length, 3);
assert.deepStrictEqual(L.indicesMarcados(f.sel), [0,1,2]);
assert.strictEqual(f.origem, "E:\\CARTAO");

// A DOR: marcar o take de fala nao pode reduzir o que vai ser copiado
UI.adotarFala(f, ["E:\\CARTAO\\B.MOV"]);
assert.strictEqual(f.lista.length, 3, "take ja estava na lista: soma, nao duplica");
assert.deepStrictEqual(L.indicesMarcados(f.sel), [0,1,2], "a copia continua com os 3");
assert.deepStrictEqual(L.indicesMarcados(f.selFala), [1]);

// take de fala que ainda nao estava no material: SOMA e tambem entra na copia
const r = UI.adotarFala(f, ["E:\\CARTAO\\D.MOV"]);
assert.strictEqual(r.novos, 1);
assert.strictEqual(f.lista.length, 4);
assert.deepStrictEqual(L.indicesMarcados(f.sel), [0,1,2,3]);
assert.deepStrictEqual(L.indicesMarcados(f.selFala), [1,3]);

// escolher material de novo SOMA e preserva as marcas de fala apos reordenar
const r2 = UI.adotarEscolha(f, ["E:\\CARTAO\\A.MOV", "E:\\CARTAO\\E.MOV"]);
assert.strictEqual(r2.jaTinha, 1);
assert.deepStrictEqual(f.lista.map(x => x.nome), ["A.MOV","B.MOV","C.MOV","D.MOV","E.MOV"]);
assert.deepStrictEqual(L.indicesMarcados(f.selFala), [1,3], "marcas de fala sobrevivem");
assert.deepStrictEqual(L.indicesMarcados(f.sel), [0,1,2,3,4]);
// o plano precisa guardar a identidade completa da fala; basename colide entre cartões
const srcUI = fs.readFileSync(process.argv[2], "utf8");
assert.ok(/falaArquivos:[\s\S]{0,160}a\.caminho/.test(srcUI),
  "falaArquivos ainda perde a pasta e confunde takes homônimos");
console.log("OK");
"""


def test_material_e_fala_sao_funcoes_separadas():
    out = subprocess.run(["node", "-e", HARNESS_TELA, "--", str(MOD), str(MOD_UI)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout


# ---------------------------------------------------------------------------
# F5b — FILA AUTOMATIZADA: o plano ganha os elos `resumo` e `ideia` (aditivo,
# zero rename), os gates «ideia ⇒ movimento» e «nunca gerar às cegas», rótulos
# de fase novos e duas linhas honestas no relatório.
HARNESS_FILA = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const L = VIBE.largada;

// ---- plano estendido: etapas novas nascem desligadas, blocos vazios
const base = {modo:"pasta", origem:"F:/EV", nomeLote:"CARTÃO A", idLote:"a",
  selecao:["F:/EV/P1.MOV"], etapas:{proxies:true, movimento:true}};
let plano = L.montarPlano(base);
assert.strictEqual(plano.etapas.resumo, false);
assert.strictEqual(plano.etapas.ideia, false);
assert.deepStrictEqual(plano.resumo, {pasta:""});
assert.deepStrictEqual(plano.ideia,
  {args:[], sequenceId:"", sequenceName:"", nomeNovo:"", camadaId:"",
   fonte:{tipo:"fila_decupagem", acervo:"", timelinePath:"", timelineTotal:0,
     sequenceId:"", sequenceName:""},
   falaDaFila:{usar:false, tetoS:30, papel:"", seed:0}});
// campos antigos intactos (aditivo)
assert.strictEqual(plano.estado.fase, "criado");
assert.strictEqual(plano.aterrissagem.estado, "pendente");
assert.strictEqual(plano.filaId, "preparacao-a");

// armada: os blocos entram congelados no plano
plano = L.montarPlano(Object.assign({}, base, {
  etapas:{proxies:true, movimento:true, resumo:true, ideia:true},
  resumo:{pasta:"F:/EV/_decupar/proj-1"},
  ideia:{args:["F:/EV/_decupar/proj-1/vibe_projeto.json",
    "F:/EV/_decupar/proj-1/diretor", "--modo", "batida", "--fonte", "memoria"],
    sequenceId:"42", sequenceName:"PÍLULA", camadaId:"7"}}));
assert.strictEqual(plano.etapas.resumo, true);
assert.strictEqual(plano.etapas.ideia, true);
assert.strictEqual(plano.resumo.pasta, "F:/EV/_decupar/proj-1");
assert.strictEqual(plano.ideia.args[0], "F:/EV/_decupar/proj-1/vibe_projeto.json");
assert.strictEqual(plano.ideia.sequenceId, "42");
assert.strictEqual(plano.ideia.sequenceName, "PÍLULA");
assert.strictEqual(plano.ideia.camadaId, "7");
assert.strictEqual(plano.ideia.nomeNovo, "", "o nome novo só nasce na aterrissagem");
assert.strictEqual(plano.ideia.fonte.tipo, "fila_decupagem");

// a origem editorial da montagem é resolvida antes do disparo
plano = L.montarPlano(Object.assign({}, base, {
  etapas:{ideia:true}, temMovimentoPronto:true,
  ideia:{args:["mem", "out"], fonte:{tipo:"acervo_existente", acervo:"Festa"}}}));
assert.strictEqual(plano.ideia.fonte.acervo, "Festa");
let fonteInvalida = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2,
  etapas:{ideia:true}, ideia:{args:["mem", "out"],
    fonte:{tipo:"selecao_timeline", timelinePath:"", timelineTotal:0}}});
assert.ok(fonteInvalida.some(m => m.includes("seleção da timeline")), JSON.stringify(fonteInvalida));

// ---- gates: ideia exige movimento (ou movimento verde herdado)
let f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2,
  etapas:{proxies:true, ideia:true},
  ideia:{args:["vibe", "pasta", "--modo", "batida"]}});
assert.ok(f.some(m => m.includes("movimento")), JSON.stringify(f));
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X",
  selecionados:2, etapas:{proxies:true, ideia:true}, temMovimentoPronto:true,
  ideia:{args:["vibe", "pasta", "--modo", "batida"]}}), []);
// nunca gerar às cegas: ideia sem armação é barrada com falta leiga
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2,
  etapas:{proxies:true, movimento:true, ideia:true}});
assert.ok(f.some(m => m.includes("às cegas")), JSON.stringify(f));

// ---- rótulos de fase novos
assert.ok(L.progressoDoPlano({estado:{fase:"resumo",
  progresso:{feitos:1,total:4}}}).rotulo.indexOf("Resumindo o evento") === 0);
assert.ok(L.progressoDoPlano({estado:{fase:"ideia",
  progresso:{feitos:0,total:1}}}).rotulo.indexOf("Gerando a ideia") === 0);

// ---- relatório honesto: pronto / falhou / pulado
function texto(p) { return L.linhasRelatorio(p).map(l => l.tom + ":" + l.texto).join(" | "); }
let t = texto({modo:"pasta", etapas:{resumo:true, ideia:true},
  estado:{fase:"concluida"},
  saidas:{resumo_evento:{ok:true}, ideia:{ok:true, xml:"F:/x/A.xml"}},
  aterrissagem:{estado:"pendente", ideia:"pendente"}});
assert.ok(t.includes("ok:Resumo do evento: pronto"), t);
assert.ok(t.includes("aviso:Ideia gerada — entrada no projeto pendente"), t);
assert.ok(!t.includes("Ideia: pronta"), t);
t = texto({modo:"pasta", etapas:{resumo:true, ideia:true}, estado:{fase:"concluida"},
  saidas:{resumo_evento:{pulado:"ainda não há takes decupados neste projeto"},
          ideia:{erro:"a grade da música não foi encontrada"}}});
assert.ok(t.includes("aviso:Resumo do evento: pulado — ainda não há takes"), t);
assert.ok(t.includes("erro:Ideia: falhou — a grade da música"), t);
// resumo que saiu sem as transcrições do lote avisa (decisão do item 3)
t = texto({modo:"pasta", etapas:{fala:true, resumo:true}, estado:{fase:"concluida"},
  saidas:{resumo_fala:{}, resumo_evento:{ok:true,
    sem_transcricoes:"o resumo saiu sem as transcrições deste lote — elas entram quando o painel abrir"}}});
assert.ok(t.includes("aviso:Resumo parcial — ficou sem as transcrições deste lote"), t);
assert.ok(!t.includes("Resumo do evento: pronto"), t);
// locks transitórios de proxy já estão resumidos na contingência: nunca despejar
// WinError/path por arquivo no cartão final.
t = texto({modo:"pasta", etapas:{proxies:true}, estado:{fase:"concluida"},
  relatorio:{proxies:41, contingencia:["P1.MOV","P2.MOV"], falhas:{
    "P1.MOV":"rename final falhou: [WinError 32] F:/evento/Proxies/P1_Proxy.part.mov",
    "P2.MOV":"rename final falhou: [WinError 32] F:/evento/Proxies/P2_Proxy.part.mov",
    "P3.MOV":"arquivo corrompido"}}});
assert.ok(t.includes("2 aguardando o Media Encoder liberar os arquivos"), t);
assert.ok(!t.includes("WinError 32"), t);
assert.ok(!t.includes("P1_Proxy.part.mov"), t);
assert.ok(t.includes("P3.MOV: arquivo corrompido"), t);
// terminou sem confirmar resultado nunca vira "pronto"
t = texto({modo:"pasta", etapas:{resumo:true, ideia:true},
  estado:{fase:"concluida"}, saidas:{}});
assert.ok(t.includes("erro:Resumo do evento: falhou"), t);
assert.ok(t.includes("erro:Ideia: falhou"), t);
// jargão proibido nunca chega na tela
assert.ok(!/rascunho/i.test(t), t);

// ---- M2 (review): registro do lote novo falhou → nada de relatório contraditório
t = texto({modo:"pasta", etapas:{movimento:true, resumo:true, ideia:true},
  estado:{fase:"concluida"},
  saidas:{resumo_movimento:{escolhidos:1},
    acervo_fresco:{erro:"disco só-leitura"},
    resumo_evento:{ok:true},
    ideia:{pulado:"a decupagem de movimento deste lote não ficou pronta — a ideia depende dela"}}});
assert.ok(t.includes("erro:O registro do lote novo falhou: disco só-leitura"), t);
assert.ok(t.includes("a ideia esperou e o resumo saiu sem este lote"), t);
// o "pronto" do resumo ganha o sufixo honesto quando rodou sem o lote fresco
assert.ok(/Resumo do evento: pronto[^|]*sem o lote novo/.test(t), t);
// sem erro de registro, nenhuma das duas frases aparece
t = texto({modo:"pasta", etapas:{movimento:true, resumo:true},
  estado:{fase:"concluida"},
  saidas:{resumo_movimento:{escolhidos:1}, acervo_fresco:{ok:true},
          resumo_evento:{ok:true}}});
assert.ok(!t.includes("registro do lote novo"), t);
assert.ok(!t.includes("sem o lote novo"), t);

// ---- L3 (review): combinação fadada — fala pra todos come o movimento da ideia
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2,
  etapas:{proxies:true, movimento:true, fala:true, ideia:true}, falaModo:"todos",
  ideia:{fonte:{tipo:"fila_decupagem"}, args:["vibe", "pasta", "--modo", "batida"]}});
assert.ok(f.some(m => m.includes("não sobra material")), JSON.stringify(f));
// D27: na seleção da timeline, fala para todos não esvazia os candidatos do movimento
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X",
  selecionados:5, etapas:{proxies:true, movimento:true, fala:true, ideia:true},
  falaModo:"todos", ideia:{fonte:{tipo:"selecao_timeline", timelinePath:"F:/timeline.json",
  timelineTotal:5}, args:["vibe", "pasta", "--modo", "batida"]}}), []);
// fala por seleção: passa (o movimento tem candidato)
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X",
  selecionados:2, etapas:{proxies:true, movimento:true, fala:true, ideia:true},
  falaModo:"selecao", falaSelecionados:1,
  ideia:{args:["vibe", "pasta", "--modo", "batida"]}}), []);
// movimento já verde herdado: a ideia não depende do movimento deste disparo
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X",
  selecionados:2, etapas:{proxies:true, movimento:true, fala:true, ideia:true},
  falaModo:"todos", temMovimentoPronto:true,
  ideia:{args:["vibe", "pasta", "--modo", "batida"]}}), []);

// ---- L4 (review): resumo/ideia contam como etapa (só-resumo é disparo válido)
assert.deepStrictEqual(L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X",
  selecionados:2, etapas:{resumo:true}}), []);
f = L.validar({modo:"pasta", origem:"F:/x", nomeLote:"X", selecionados:2, etapas:{}});
assert.ok(f.some(m => m.includes("ao menos uma etapa")), JSON.stringify(f));

// ---- L5 (review): o pré-voo anuncia os elos novos
const rTexto = L.resumo({modo:"pasta", selecionados:3, bytes:1000,
  etapas:{proxies:true, movimento:true, resumo:true, ideia:true}, escala:"metade"});
assert.ok(rTexto.includes("resumir o evento"), rTexto);
assert.ok(rTexto.includes("gerar a ideia"), rTexto);
assert.ok(rTexto.indexOf("decupar movimento") < rTexto.indexOf("resumir o evento"), rTexto);
assert.ok(rTexto.indexOf("resumir o evento") < rTexto.indexOf("gerar a ideia"), rTexto);

// ---- L6 (review): nomeLote com espaços não diverge da chave do Python (.strip())
assert.strictEqual(L.montarPlano(Object.assign({}, base,
  {nomeLote: "  CARTÃO A  "})).nomeLote, "CARTÃO A");

// ---- contrato congelado do elo ideia (o guardião pytest confere contra o painel)
["--modo", "--fonte", "--multibpm", "--camadas", "--opcoes", "--estilo",
 "--narrativa", "--cpm", "--motor-criativo", "--receita-criativa",
 "--ousadia-criativa", "--efeitos", "--fps-timeline", "--roteiro-fala"
].forEach(flag => assert.ok(L.FLAGS_IDEIA.indexOf(flag) >= 0, flag));
console.log("OK");
"""


def test_plano_da_fila_estende_resumo_e_ideia():
    out = subprocess.run(["node", "-e", HARNESS_FILA, "--", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout


# ---------------------------------------------------------------------------
# Tempos por etapa (pedido do dono, pós-F5): `temposDoPlano` agrupa os carimbos
# medidos pela corrente em segundos leigos — decupagem = movimento + fala (o
# backup NUNCA entra), backup/proxies/resumo/ideia separados — e `fmtDuracao`
# formata sem segundos exatos acima de 1 min (discrição > precisão). Plano
# velho SEM carimbos devolve tudo vazio: a UI simplesmente omite.
HARNESS_TEMPOS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const L = VIBE.largada;

// plano medido pela corrente: carimbos ISO por elo + iniciadoEm global
const plano = {
  iniciadoEm: "2026-08-19T09:00:00+00:00",
  etapas: {backup:true, proxies:true, movimento:true, fala:true, resumo:true, ideia:true},
  tempos: {
    copiar:    {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:10:00+00:00"},
    manifesto: {inicio:"2026-08-19T09:10:00+00:00", fim:"2026-08-19T09:12:00+00:00"},
    proxies:   {inicio:"2026-08-19T09:12:00+00:00", fim:"2026-08-19T09:30:00+00:00"},
    movimento: {inicio:"2026-08-19T09:30:00+00:00", fim:"2026-08-19T10:00:00+00:00"},
    fala:      {inicio:"2026-08-19T10:00:00+00:00", fim:"2026-08-19T10:12:00+00:00"},
    resumo:    {inicio:"2026-08-19T10:12:00+00:00", fim:"2026-08-19T10:14:00+00:00"},
    ideia:     {inicio:"2026-08-19T10:14:00+00:00", fim:"2026-08-19T10:18:00+00:00"}
  }
};
const t = L.temposDoPlano(plano);
assert.strictEqual(t.backup, 12*60);        // copiar + manifesto
assert.strictEqual(t.proxies, 18*60);
assert.strictEqual(t.decupagem, 42*60);     // movimento + fala — o backup NUNCA entra
assert.strictEqual(t.resumo, 2*60);
assert.strictEqual(t.ideia, 4*60);
assert.strictEqual(t.total, 78*60);
assert.strictEqual(t.iniciadoEm, "2026-08-19T09:00:00+00:00");
assert.strictEqual(t.terminouEm, "2026-08-19T10:18:00+00:00");

// etapa NÃO armada não finge tempo: o carimbo de duração zero fica fora do grupo
const soDecup = L.temposDoPlano({etapas:{movimento:true},
  tempos:{copiar:{inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:00:00+00:00"},
          movimento:{inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:05:00+00:00"}}});
assert.strictEqual(soDecup.backup, null);
assert.strictEqual(soDecup.proxies, null);
assert.strictEqual(soDecup.decupagem, 300);
assert.strictEqual(soDecup.total, 300);

// elo ARMADO mas PULADO (movimento sem proxy, resumo sem pasta, fala sem venv)
// não conta pro display: mostrar «levou menos de 1 min» seria número falso —
// o motivo do pulo já aparece na linha própria do relatório.
const soFala = L.temposDoPlano({
  etapas: {movimento:true, fala:true},
  saidas: {resumo_movimento: {pulado: "nenhum arquivo com proxy disponível"}},
  tempos: {
    movimento: {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:00:00+00:00"},
    fala:      {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:12:00+00:00"}
  }});
assert.strictEqual(soFala.decupagem, 12*60, "a decupagem soma só quem trabalhou");
const tudoPulado = L.temposDoPlano({
  etapas: {movimento:true, fala:true, resumo:true, ideia:true},
  saidas: {resumo_movimento: {pulado: "sem proxy"},
           resumo_fala: {indisponivel: "componente de fala não instalado"},
           resumo_evento: {pulado: "não achei a pasta de trabalho"},
           ideia: {pulado: "a fila nunca gera às cegas"}},
  tempos: {
    movimento: {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:00:00+00:00"},
    fala:      {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:00:00+00:00"},
    resumo:    {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:00:00+00:00"},
    ideia:     {inicio:"2026-08-19T09:00:00+00:00", fim:"2026-08-19T09:00:00+00:00"}
  }});
assert.strictEqual(tudoPulado.decupagem, null, "grupo todo pulado some da tela");
assert.strictEqual(tudoPulado.resumo, null);
assert.strictEqual(tudoPulado.ideia, null);

// compat: plano velho SEM carimbos (fila armada antes desta fatia) devolve vazio
const vazio = L.temposDoPlano({etapas:{proxies:true, movimento:true}});
assert.strictEqual(vazio.backup, null);
assert.strictEqual(vazio.proxies, null);
assert.strictEqual(vazio.decupagem, null);
assert.strictEqual(vazio.resumo, null);
assert.strictEqual(vazio.ideia, null);
assert.strictEqual(vazio.total, null);
assert.strictEqual(vazio.iniciadoEm, "");
assert.strictEqual(vazio.terminouEm, "");
// nem plano nenhum quebra
assert.strictEqual(L.temposDoPlano(null).total, null);
// carimbo torto (sem fim, ou ilegível) não conta — nunca um NaN na tela
assert.strictEqual(L.temposDoPlano({etapas:{proxies:true},
  tempos:{proxies:{inicio:"2026-08-19T09:00:00+00:00"}}}).proxies, null);
assert.strictEqual(L.temposDoPlano({etapas:{proxies:true},
  tempos:{proxies:{inicio:"nunca", fim:"jamais"}}}).proxies, null);

// formatador leigo: sem segundos exatos acima de 1 min (discrição > precisão)
assert.strictEqual(L.fmtDuracao(30), "menos de 1 min");
assert.strictEqual(L.fmtDuracao(59), "menos de 1 min");
assert.strictEqual(L.fmtDuracao(60), "1 min");
assert.strictEqual(L.fmtDuracao(47*60+12), "47 min");
assert.strictEqual(L.fmtDuracao(3600+12*60), "1h 12min");
assert.strictEqual(L.fmtDuracao(7200), "2h");
assert.strictEqual(L.fmtDuracao(0), "menos de 1 min");
assert.strictEqual(L.fmtDuracao(null), "");
assert.strictEqual(L.fmtDuracao(undefined), "");
assert.strictEqual(L.fmtDuracao(-5), "");

// hora local pro «começou às HH:MM» (a régua do relógio da máquina do editor)
const iso = new Date(2026, 0, 5, 9, 7, 0).toISOString();
assert.strictEqual(L.horaLocal(iso), "09:07");
assert.strictEqual(L.horaLocal(""), "");
assert.strictEqual(L.horaLocal("nunca"), "");
console.log("OK");
"""


def test_tempos_do_plano_medidos_e_leigos():
    out = subprocess.run(["node", "-e", HARNESS_TEMPOS, "--", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout


FLUXO = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
FALA_MOSTRADOR = RAIZ / "extension-vibe" / "js" / "v4" / "fala_mostrador.js"


def test_flags_congeladas_da_ideia_sao_subconjunto_do_rodar_diretor():
    """Guardião (F5b item 4, WP1): cada flag congelada do contrato `ideia.args`
    é emitida literalmente pelo gerador ÚNICO (diretor-args.js), que o
    rodarDiretor do painel e a Fila chamam — renomear lá acusa aqui."""
    src = MOD.read_text(encoding="utf-8")
    achado = re.search(r"FLAGS_IDEIA\s*=\s*\[(.*?)\]", src, re.S)
    assert achado, "o contrato congelado FLAGS_IDEIA sumiu de largada.js"
    flags = re.findall(r'"(--[a-z-]+)"', achado.group(1))
    assert len(flags) >= 12, flags

    gerador = (MOD.parent / "diretor-args.js").read_text(encoding="utf-8")
    fluxo = FLUXO.read_text(encoding="utf-8")
    fala = FALA_MOSTRADOR.read_text(encoding="utf-8")
    for flag in flags:
        if flag == "--roteiro-fala":
            # o painel acrescenta esta flag pelo helper compartilhado
            assert '"--roteiro-fala"' in fala
        else:
            assert '"%s"' % flag in gerador, flag
    # o Manual monta o pedido e chama o mesmo gerador (nenhum "--flag" na mão)
    ini = fluxo.index("async function rodarDiretor")
    fim = fluxo.index("var execDiretor = await ponte.rodarPython", ini)
    bloco = fluxo[ini:fim]
    # D3 (27/08): o Manual monta o argv pelo snapshot, que delega ao MESMO gerador
    assert "VIBE.diretorSnapshot.args(snapshotDiretor, pedido)" in bloco, (
        "rodarDiretor deixou de montar o argv pelo snapshot do Diretor")
    import pathlib
    snapshot_js = (pathlib.Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4"
                   / "diretor-snapshot.js").read_text(encoding="utf-8")
    assert "VIBE.diretorArgs.montar(pedido)" in snapshot_js, (
        "o snapshot precisa delegar ao gerador único diretorArgs.montar")
    assert not re.search(r'args\.push\("--', bloco), "rodarDiretor voltou a escrever flag na mão"
    # o --acervo do runtime é o mesmo do gerador
    assert 'args.push("--acervo"' in gerador
