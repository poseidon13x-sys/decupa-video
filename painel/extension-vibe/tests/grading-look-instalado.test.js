"use strict";
/* O Grading só entra por look registrado no Premiere. Quando ele não está lá, o
   editor levava a camada criada + um erro técnico cru ("ERRO [efeitos] ... o
   look 'DECUPA.VIDEO - look-exemplo-33' nao esta instalado no Premiere").
   Quatro leis aqui:

   1) pergunta ANTES de mexer na timeline e recusa em português de gente;
   2) instalação anterior ao rebranding (preset "VIBE - <look>") é o MESMO look
      — reconhecer o nome legado é o que faz a ferramenta voltar a funcionar sem
      reinstalar nada (o Premiere só releria a lista de looks se fosse reiniciado);
   3) AUTO-CURA (26/08): quando o arquivo do look existe mas o Premiere não o
      conhece, o painel REGISTRA sozinho e diz «feche e reabra o Premiere» — o
      editor nunca mais ouve «reinstale o plugin»;
   4) a auto-cura não se repete sozinha: uma vez por look, por sessão do painel.
      Insistir é gesto do editor, no botão do lápis. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

function elementoFake() {
  return {
    className: "", innerHTML: "", textContent: "", style: {}, type: "", value: "",
    files: [], children: [],
    appendChild: function (c) { this.children.push(c); return c; },
    addEventListener: function () {}, setAttribute: function () {},
    getContext: function () { return null; }, click: function () {},
    querySelector: function () { return null; }
  };
}

function documentoFake() {
  return {
    readyState: "complete", addEventListener: function () {},
    getElementById: function () { return null; },
    querySelector: function () { return null; },
    head: { appendChild: function () {} }, body: elementoFake(),
    createElement: function () { return elementoFake(); }
  };
}

/* painel com o Premiere de mentira: `respostas` é o que cada função JSX devolve.
   `opcoes.cubes`      — o que a pasta assets/luts tem em disco;
   `opcoes.registrar`  — o que o registrador de looks responde (ou "SEM PONTE"
                         para simular um painel antigo, sem a função na ponte). */
function montar(respostas, opcoes) {
  opcoes = opcoes || {};
  var chamadas = [];
  var registros = [];
  var cubes = opcoes.cubes || ["look-exemplo-33.cube"];
  var ponte = {
    lerMemoria: function () { return {}; },
    salvarMemoria: function () {},
    projetoAtual: function () { return { id: "projeto-a" }; },
    jsonDe: function (s) {
      try { return JSON.parse(String(s).replace(/^OK\s*/, "")); } catch (e) { return null; }
    },
    evalJsx: function (fn, args) {
      chamadas.push({ fn: fn, args: args });
      var r = Object.prototype.hasOwnProperty.call(respostas, fn) ? respostas[fn] : "OK {}";
      return typeof r === "string" && r.indexOf("REJEITA ") === 0
        ? Promise.reject(new Error(r.slice(8))) : Promise.resolve(r);
    }
  };
  if (opcoes.registrar !== "SEM PONTE") {
    ponte.gradingRegistrarLooks = function (pasta, escolhas) {
      registros.push({ pasta: String(pasta || ""), opcoes: escolhas || {} });
      var r = opcoes.registrar;
      if (typeof r === "string" && r.indexOf("REJEITA ") === 0) {
        return Promise.reject(new Error(r.slice(8)));
      }
      if (r && r.rejeita) {
        var erro = new Error(r.rejeita);
        erro.precisaElevacao = !!r.precisaElevacao;
        erro.permissaoNegada = !!r.permissaoNegada;
        return Promise.reject(erro);
      }
      return Promise.resolve(r || { ok: true, escreveu: [], alvos: [], erros: [] });
    };
  }
  var VIBE = {
    config: { PROJECT: "C:/repo", JSX: "C:/repo/jsx" },
    env: {
      isCEP: true,
      isMac: !!opcoes.isMac,
      fs: {
        readdirSync: function () { return cubes; },
        readFileSync: function () { return ""; },
        existsSync: function () { return true; }
      }
    },
    ui: { toast: function () {} },
    ponte: ponte
  };
  var s = H.carregarVibe(["recusa.js", "grading.js"],
    { VIBE: VIBE, document: documentoFake() });
  return { VIBE: s.VIBE, chamadas: chamadas, registros: registros,
    fez: function (fn) {
      for (var i = 0; i < chamadas.length; i++) { if (chamadas[i].fn === fn) { return chamadas[i]; } }
      return null;
    } };
}

/* Nenhum LUT vem com o projeto: estes testes simulam quem apontou o proprio .cube. */
function comLut(PADRAO) {
  return Object.assign({}, PADRAO, { lutLigado: true, lut: "look-exemplo-33" });
}

var APLICOU = {
  gradingAplicar: 'OK {"faixa":12,"faixa_principal":12,"aplicados":["look","bloom"],"ajustar":false}',
  gradingPreencherFinal: 'OK {"escalas":{}}',
  gradingConfirmar: 'OK {"confirmado":true}'
};

function comLooks(presets, extras) {
  var r = { gradingLooks: "OK " + JSON.stringify({ presets: presets, total: 328 }) };
  Object.keys(extras || APLICOU).forEach(function (k) { r[k] = (extras || APLICOU)[k]; });
  return r;
}

function recusar(amb) {
  return amb.VIBE.acoes.grading.rodar(comLut(amb.VIBE.grading.PADRAO)).then(function () {
    assert.fail("aplicou mesmo sem o look estar no Premiere");
  }, function (erro) { return erro; });
}

test("Grading sem o look no Premiere recusa ANTES de tocar na timeline", function () {
  var amb = montar(comLooks([]));
  return recusar(amb).then(function (erro) {
    assert.equal(amb.fez("gradingAplicar"), null, "nao pode criar camada nenhuma");
    assert.equal(amb.fez("gradingCriarCamada"), null);
    assert.match(erro.message, /registrei o look/i, "a auto-cura tem que ter acontecido");
    assert.match(erro.message, /feche e reabra o premiere/i);
    assert.match(erro.message, /nada mudou na sua timeline/i);
    assert.doesNotMatch(erro.message, /reinstale/i, "reinstalar o plugin nao e mais a saida");
  });
});

test("a recusa do look fala como gente: sem tag interna, sem nome de preset cru", function () {
  var amb = montar(comLooks([]));
  return recusar(amb).then(function (erro) {
    assert.doesNotMatch(erro.message, /\[efeitos\]/, "tag interna do motor vazando");
    assert.doesNotMatch(erro.message, /DECUPA\.VIDEO - |VIBE - /, "nome de preset cru vazando");
    assert.doesNotMatch(erro.message, /applyLumetriPreset|prfpset|\.cube|py -3\.12|brain\./i);
    assert.doesNotMatch(erro.message, /^ERRO/);
  });
});

test("com outros looks prontos, a recusa manda escolher um deles", function () {
  var amb = montar(comLooks(["DECUPA.VIDEO - outro-look"]));
  return recusar(amb).then(function (erro) {
    assert.equal(amb.fez("gradingAplicar"), null);
    assert.match(erro.message, /escolh/i, "tem que apontar o caminho: escolher um look pronto");
  });
});

test("preset instalado antes do rebranding ('VIBE - <look>') volta a valer", function () {
  var amb = montar(comLooks(["VIBE - look-exemplo-33"]));
  return amb.VIBE.acoes.grading.rodar(comLut(amb.VIBE.grading.PADRAO)).then(function (texto) {
    var chamada = amb.fez("gradingAplicar");
    assert.ok(chamada, "com o look legado instalado a ferramenta tem que aplicar");
    var job = JSON.parse(chamada.args[0]);
    assert.equal(job.lut.preset, "VIBE - look-exemplo-33",
      "tem que pedir ao Premiere o nome de preset que ele realmente conhece");
    assert.match(String(texto), /Ctrl\+Z desfaz/);
    assert.deepEqual(amb.registros, [], "look que ja esta la nao se registra de novo");
  });
});

test("preset da versão anterior ('VIDEO - <look>') também volta a valer", function () {
  var amb = montar(comLooks(["VIDEO - look-exemplo-33"]));
  return amb.VIBE.acoes.grading.rodar(comLut(amb.VIBE.grading.PADRAO)).then(function (texto) {
    var chamada = amb.fez("gradingAplicar");
    assert.ok(chamada, "com o look legado instalado a ferramenta tem que aplicar");
    var job = JSON.parse(chamada.args[0]);
    assert.equal(job.lut.preset, "VIDEO - look-exemplo-33",
      "tem que pedir ao Premiere o nome de preset que ele realmente conhece");
    assert.match(String(texto), /Ctrl\+Z desfaz/);
  });
});

test("quando não dá para perguntar ao Premiere, o Grading não bloqueia à toa", function () {
  var amb = montar({
    gradingLooks: "ERRO [presets] este Premiere nao expoe a lista de looks",
    gradingAplicar: APLICOU.gradingAplicar,
    gradingPreencherFinal: APLICOU.gradingPreencherFinal,
    gradingConfirmar: APLICOU.gradingConfirmar
  });
  return amb.VIBE.acoes.grading.rodar(comLut(amb.VIBE.grading.PADRAO)).then(function () {
    assert.ok(amb.fez("gradingAplicar"), "lista indisponivel nao pode virar recusa");
    assert.deepEqual(amb.registros, [], "sem lista nao da pra saber que falta algo");
  });
});

test("a recusa do look vira quadro com botão que abre o lápis do Grading", function () {
  var amb = montar(comLooks([]));
  return recusar(amb).then(function (erro) {
    var lido = amb.VIBE.recusa.resolver(erro.message);
    assert.equal(lido.destino, "ajustes-ferramenta");
    assert.equal(lido.texto, erro.message, "a recusa ja e leiga: nao pode ser trocada por outra");
    assert.ok(lido.rotulo, "quadro de recusa sem botao nao destrava nada");
  });
});

/* ---------------------------------------------------------------- auto-cura */

test("com o arquivo do look em disco, o painel registra sozinho — uma vez", function () {
  var amb = montar(comLooks([]));
  return recusar(amb).then(function () {
    assert.equal(amb.registros.length, 1, "tem que registrar exatamente uma vez");
    assert.match(amb.registros[0].pasta, /assets\/luts$/, "registra a pasta de looks do painel");
    return recusar(amb);
  }).then(function () {
    assert.equal(amb.registros.length, 1,
      "sem o editor pedir, o painel nao pode registrar duas vezes seguidas");
  });
});

test("na segunda tentativa a frase muda: já registrei, falta reabrir o Premiere", function () {
  var amb = montar(comLooks([]));
  return recusar(amb).then(function (primeira) {
    assert.match(primeira.message, /registrei o look/i);
    return recusar(amb);
  }).then(function (segunda) {
    assert.match(segunda.message, /ainda não o carregou/i);
    assert.match(segunda.message, /feche o premiere/i);
    assert.match(segunda.message, /nada mudou na sua timeline/i);
    assert.doesNotMatch(segunda.message, /reinstale/i);
  });
});

/* Aceite vivo de 26/08: um registro escreveu os TRÊS looks no arquivo do
   Premiere, mas o lápis só marcava «registrado — falta reabrir» no look que o
   editor tentou; os outros dois continuavam «ainda não está no Premiere», o que
   é mentira — eles já estavam escritos. Quem manda é a lista que o registrador
   devolve no --json, e a rodada vale para todos. */
var TRES_CUBES = ["look-exemplo.cube", "look-exemplo-33.cube",
  "look-exemplo-65.cube"];
var ESCREVEU_TRES = { ok: true, alvos: ["26.0"], erros: [], escreveu: [
  "DECUPA.VIDEO - look-exemplo",
  "DECUPA.VIDEO - look-exemplo-33",
  "DECUPA.VIDEO - look-exemplo-65"
] };

/* o objeto vem do sandbox do painel — outro Object.prototype, e o deepEqual
   estrito compara protótipo. Traz para o realm do teste. */
function comoObjeto(v) { return JSON.parse(JSON.stringify(v)); }

function comLook(amb, rotulo) {
  var padrao = comLut(amb.VIBE.grading.PADRAO), aj = {}, k;
  for (k in padrao) { if (padrao.hasOwnProperty(k)) { aj[k] = padrao[k]; } }
  aj.lut = rotulo;
  return amb.VIBE.acoes.grading.rodar(aj).then(function () {
    assert.fail("aplicou mesmo sem o look estar no Premiere");
  }, function (erro) { return erro; });
}

test("um registro marca TODOS os looks que o registrador escreveu", function () {
  var amb = montar(comLooks([]), { cubes: TRES_CUBES, registrar: ESCREVEU_TRES });
  return comLook(amb, "look-exemplo-33").then(function (primeira) {
    assert.match(primeira.message, /registrei o look «look-exemplo-33»/i);
    // outro look da MESMA pasta: já foi escrito na rodada, não se registra de novo
    return comLook(amb, "look-exemplo");
  }).then(function (outro) {
    assert.equal(amb.registros.length, 1,
      "uma chamada cobre a pasta inteira: nao pode registrar de novo por look");
    assert.match(outro.message, /registrei o look «look-exemplo»/i);
    assert.match(outro.message, /ainda não o carregou/i,
      "o look ja estava escrito: o que falta e reabrir o Premiere, nao registrar");
  });
});

test("o estado de cada look sai da lista do registrador, não do look tentado", function () {
  var amb = montar(comLooks([]), { cubes: TRES_CUBES, registrar: ESCREVEU_TRES });
  return comLook(amb, "look-exemplo-33").then(function () {
    var estados = comoObjeto(amb.VIBE.grading.estadoDosLooks());
    assert.deepEqual(estados, {
      "look-exemplo": "registrado",
      "look-exemplo-33": "registrado",
      "look-exemplo-65": "registrado"
    }, "os tres foram escritos: os tres ficam «registrado — falta reabrir»");
  });
});

test("registrador que não conta o que escreveu marca ao menos o look pedido", function () {
  var amb = montar(comLooks([]), { cubes: TRES_CUBES,
    registrar: { ok: true, escreveu: [], alvos: [], erros: [] } });
  return comLook(amb, "look-exemplo-65").then(function (erro) {
    assert.match(erro.message, /registrei o look «look-exemplo-65»/i);
    assert.deepEqual(comoObjeto(amb.VIBE.grading.estadoDosLooks()),
      { "look-exemplo-65": "registrado" });
  });
});

test("nome de preset legado na lista do registrador vira o rótulo do look", function () {
  var amb = montar(comLooks([]), { cubes: TRES_CUBES,
    registrar: { ok: true, alvos: [], erros: [],
      escreveu: ["VIBE - look-exemplo", "VIDEO - look-exemplo-65"] } });
  return comLook(amb, "look-exemplo-33").then(function () {
    assert.deepEqual(comoObjeto(amb.VIBE.grading.estadoDosLooks()), {
      "look-exemplo": "registrado",
      "look-exemplo-33": "registrado",
      "look-exemplo-65": "registrado"
    });
  });
});

test("sem o arquivo do look em disco, o registrador NÃO é chamado", function () {
  var amb = montar(comLooks([]), { cubes: [] });
  return recusar(amb).then(function (erro) {
    assert.deepEqual(amb.registros, [], "nao adianta registrar o que nao veio no pacote");
    assert.match(erro.message, /não encontrei o look/i);
    assert.match(erro.message, /nada mudou na sua timeline/i);
    assert.doesNotMatch(erro.message, /\.cube/i, "nome de arquivo interno nao vai pra tela");
  });
});

test("registrador que falha vira uma frase com o motivo e a saída no lápis", function () {
  var amb = montar(comLooks([]),
    { registrar: "REJEITA não achei nenhuma instalação do Premiere nesta máquina" });
  return recusar(amb).then(function (erro) {
    assert.equal(amb.registros.length, 1);
    assert.match(erro.message, /não consegui registrar o look/i);
    assert.match(erro.message, /nenhuma instalação do premiere/i);
    assert.match(erro.message, /lápis do grading/i, "tem que dizer onde tentar de novo");
    assert.doesNotMatch(erro.message, /reinstale/i);
    var lido = amb.VIBE.recusa.resolver(erro.message);
    assert.equal(lido.destino, "ajustes-ferramenta");
  });
});

test("painel antigo, sem o registrador na ponte, recusa sem quebrar", function () {
  var amb = montar(comLooks([]), { registrar: "SEM PONTE" });
  return recusar(amb).then(function (erro) {
    assert.equal(amb.fez("gradingAplicar"), null);
    assert.match(erro.message, /ainda não está neste Premiere/i);
    assert.match(erro.message, /nada mudou na sua timeline/i);
    var lido = amb.VIBE.recusa.resolver(erro.message);
    assert.equal(lido.destino, "ajustes-ferramenta");
  });
});

/* O lápis é onde a recusa aterrissa (destino "ajustes-ferramenta"). Ele tem que
   dizer em que pé o look está e oferecer o gesto que destrava — senão o editor
   chega lá e só vê a mesma lista de sempre. */
test("o lápis mostra os três estados do look e o botão que destrava", function () {
  var js = fs.readFileSync(path.join(H.V4, "grading.js"), "utf8");
  assert.match(js, /Todos os looks estão prontos neste Premiere\./,
    "estado: look pronto");
  assert.match(js, /Registrei o look aqui\. Feche e reabra o Premiere uma vez/,
    "estado: registrado, falta reabrir");
  assert.match(js, /look\(s\) ainda não estão neste Premiere/, "estado: não registrado");
  assert.match(js, /"Registrar os looks"/, "o gesto que registra");
  assert.match(js, /"Já reabri, conferir"/, "o gesto de depois de reabrir");
  assert.match(js, /"registrado — falta reabrir"/, "etiqueta por look na lista");
  assert.doesNotMatch(js, /Reinstale com o Premiere fechado|Reinstale o DECUPA\.VIDEO/,
    "reinstalar o plugin deixou de ser a saída do Grading");
});

/* ---------------------------------------------------------- G4' (26/08)
   Aceite vivo do passo 5: depois de fechar e reabrir, gradingLooks() devolveu
   325 presets e ZERO do DECUPA, com o arquivo do USUÁRIO intacto e com os 3
   presets dentro. O arquivo do usuário não alimenta a lista — quem alimenta é o
   de FÁBRICA (LocalizedPresets/<locale>), que fica em C:\Program Files e exige
   permissão de administrador (ACL medida: Usuários:(RX)). E foi uma ATUALIZAÇÃO
   do Premiere, em 20/08, que trocou esse arquivo e levou os looks junto: é o
   «erro que sempre volta» do dono. */

var PEDE_PERMISSAO = { rejeita: "preciso de permissão de administrador",
  precisaElevacao: true };

test("sem permissão do Windows, o painel PEDE em vez de dizer que registrou", function () {
  var amb = montar(comLooks([]), { registrar: PEDE_PERMISSAO });
  return recusar(amb).then(function (erro) {
    assert.equal(amb.fez("gradingAplicar"), null, "recusa continua antes da timeline");
    assert.match(erro.message, /preciso da sua permissão do windows/i);
    assert.match(erro.message, /uma vez/i);
    assert.match(erro.message, /lápis do grading/i);
    assert.match(erro.message, /nada mudou na sua timeline/i);
    assert.doesNotMatch(erro.message, /registrei o look/i, "não pode dizer que registrou");
    assert.doesNotMatch(erro.message, /reinstale/i);
    assert.equal(amb.VIBE.recusa.resolver(erro.message).destino, "ajustes-ferramenta");
  });
});

test("no Mac, a recusa explica o diálogo nativo sem falar em Windows", function () {
  var amb = montar(comLooks([]), { registrar: PEDE_PERMISSAO, isMac: true });
  return recusar(amb).then(function (erro) {
    assert.match(erro.message, /o macOS vai pedir sua senha uma vez/i);
    assert.match(erro.message, /«Registrar os looks»/);
    assert.doesNotMatch(erro.message, /Windows/i);
    assert.match(erro.message, /nada mudou na sua timeline/i);
  });
});

test("a primeira tentativa NUNCA abre o pedido de permissão sozinha", function () {
  var amb = montar(comLooks([]), { registrar: PEDE_PERMISSAO });
  return recusar(amb).then(function () {
    assert.equal(amb.registros.length, 1);
    assert.equal(amb.registros[0].opcoes.elevar, false,
      "o UAC só pode aparecer depois do editor ler a frase e pedir");
  });
});

test("permissão negada vira frase própria, com o gesto de tentar de novo", function () {
  var amb = montar(comLooks([]),
    { registrar: { rejeita: "você não deu a permissão do Windows", permissaoNegada: true } });
  return recusar(amb).then(function (erro) {
    assert.match(erro.message, /não deu a permissão do windows/i);
    assert.match(erro.message, /«Registrar os looks»/);
    assert.doesNotMatch(erro.message, /reinstale/i);
  });
});

test("o locale que o Premiere informou vai junto no registro", function () {
  var respostas = comLooks([]);
  respostas.gradingLooks = "OK " + JSON.stringify(
    { presets: [], total: 325, locale: "pt_BR" });
  var amb = montar(respostas);
  return recusar(amb).then(function () {
    assert.equal(amb.registros[0].opcoes.locale, "pt_BR",
      "sem o locale o registrador reescreveria os dez arquivos de 24 MB");
  });
});

test("Premiere que ATUALIZOU e perdeu o look é curado como qualquer outro caso", function () {
  // 20/08: a atualização trocou o arquivo de fábrica; a lista volta com os
  // presets de fábrica e sem os nossos, e o .cube continua no disco.
  var amb = montar(comLooks([]), { cubes: TRES_CUBES, registrar: ESCREVEU_TRES });
  return recusar(amb).then(function (erro) {
    assert.equal(amb.registros.length, 1, "lista sem o look + .cube no disco = registrar");
    assert.match(erro.message, /registrei o look/i);
  });
});

test("a ponte pede a permissão do Windows sem inventar rota própria", function () {
  var ponte = fs.readFileSync(path.join(H.V4, "ponte.js"), "utf8");
  assert.match(ponte, /-Verb RunAs/, "é assim que o Windows abre o pedido de permissão");
  assert.match(ponte, /--saida/, "a rodada elevada só responde por arquivo");
  assert.match(ponte, /1223/, "ERROR_CANCELLED: o editor disse não");
  assert.match(ponte, /--locale/);
});

test("a ponte pede a permissão do Mac pelo diálogo nativo sem receber senha", function () {
  var ponte = fs.readFileSync(path.join(H.V4, "ponte.js"), "utf8");
  assert.match(ponte, /cp\.spawn\("osascript"/);
  assert.match(ponte, /do shell script/);
  assert.match(ponte, /with administrator privileges/);
  assert.match(ponte, /-128/, "-128 é o cancelamento do diálogo do macOS");
  assert.match(ponte, /env\.isMac \? _gradingRegistrarElevadoMac/);
  assert.doesNotMatch(ponte, /MAC_PW|sudo\s+-S/,
    "a senha fica somente no diálogo do macOS");
});

test("o painel não manda mais o editor rodar comando de desenvolvedor", function () {
  var js = fs.readFileSync(path.join(H.V4, "grading.js"), "utf8");
  assert.doesNotMatch(js, /py -3\.12 -m brain\.cor\.grading_presets/,
    "instrucao de dev no aviso do lapis: o cliente nao tem repo nem Python");
});

test("o motor enxerga o preset legado quando lista os looks instalados", function () {
  var jsx = fs.readFileSync(path.join(H.RAIZ, "jsx", "grading.jsx"), "utf8");
  assert.match(jsx, /"VIBE - "/, "gradingLooks precisa reconhecer a instalacao antiga");
  assert.match(jsx, /"DECUPA\.VIDEO - "/);
});

/* Duas gerações antigas instalaram o MESMO look com outro nome de preset: uma
   com "VIBE - " e outra com "VIDEO - ". Quem já tem qualquer uma delas não pode
   ser mandado reinstalar (e reiniciar o Premiere) por causa do nome. */
test("os dois nomes antigos de preset continuam valendo nos dois lados", function () {
  var jsx = fs.readFileSync(path.join(H.RAIZ, "jsx", "grading.jsx"), "utf8");
  var js = fs.readFileSync(path.join(H.V4, "grading.js"), "utf8");
  var noMotor = jsx.match(/GR_PREFIXOS_PRESET\s*=\s*(\[[^\]]*\])/);
  var noPainel = js.match(/PREFIXOS_LEGADOS\s*=\s*(\[[^\]]*\])/);
  assert.ok(noMotor && noPainel, "sumiu a lista de prefixos de preset");
  assert.deepEqual(JSON.parse(noMotor[1]), ["DECUPA.VIDEO - ", "VIBE - ", "VIDEO - "]);
  assert.deepEqual(JSON.parse(noPainel[1]), ["VIBE - ", "VIDEO - "]);
});

/* O caminho do registrador é o mesmo literal que o inventário do runtime varre
   no JS do painel (scripts/python_runtime_inventory.py). Se ele sumir daqui, o
   registrador para de viajar no pacote comercial e o bug volta inteiro. */
test("a ponte chama o registrador pelo caminho que entra no pacote", function () {
  var ponte = fs.readFileSync(path.join(H.V4, "ponte.js"), "utf8");
  assert.match(ponte, /join\(cfg\.BRAIN, "cor\/grading_presets\.py"\)/);
  assert.match(ponte, /gradingRegistrarLooks: gradingRegistrarLooks/);
  assert.doesNotMatch(ponte, /rodarPython\([^)]*grading_presets/,
    "registro nao pode cair no guarda de 1-processamento-por-vez");
});
