/* DECUPA.VIDEO v4 — diretor-args.js
   UM gerador de argumentos para brain/editar/diretor.py.

   Antes (gravação de 25/08/2026) existiam dois: o Manual (fluxo.js::rodarDiretor)
   e a Fila (produzir-fila.js::argsDaIdeia), com valores fixos diferentes —
   a Fila mandava `--narrativa arco --cpm 0 --efeitos 0` sempre, nunca
   `--cronologico`, e filtrava fora toda camada de markers; o Manual travava a
   ousadia em 0.5 quando os cortes eram nos markers. O editor via UMA tela e o
   motor recebia DOIS pedidos.

   Regra: quem sabe o pedido monta um objeto `pedido` (abaixo) e chama
   montar(). Nenhum chamador escreve "--flag" na mão.

   pedido = {
     memoria, pasta,                      // caminhos (vibe_projeto.json, pasta de trabalho)
     modo: "batida"|"institucional", fonte: "memoria"|"selecao", fps,
     origem: "markers"|"musica",          // de onde vêm os cortes (markers do editor × batida)
     multi: "regiao"|"musica", camadaMusicaId, camadas: [ids],
     regiao: { camadaId, inicio, fim, excluirUsadosPath } | null,      // host
     estilo, narrativa, cpm, opcoes,
     criativo: { ligado, receitaCaminho, ousadia, cronologico },
     ordem: "ia"|"cronologica"|"minha",  // WP5f (F1): a ordem do material; ausente = migra
                                          // de criativo.cronologico (projeto antigo)
     pilhas: ["ouro", ...],               // WP5f (F3): só estas pilhas da decupagem
     refsPath,                            // WP5f (F3): a FOTO da pool (lista fechada) — host
     completarCom: ["duvida", ...],       // WP5f (F6): reserva por escolha do editor
     resumir, repetir,                    // WP5f (F5/F7): gestos consentidos do editor
     efeitos: { ligado, permitidos: [] },
     corte,                               // início/meio/fim (só no motor clássico)
     falaExistentePath, receitaTextoPath, timelinePath, ancoraPath,      // host
     acervos: [], blocos: [] | null                                       // host
   }
   Padrão da casa: sem módulos, sem build — IIFE em window.VIBE. ES5. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function str(v) { return v == null ? "" : String(v); }
  function lista(v) { return Array.isArray(v) ? v : []; }
  function normalizarOrigem(o) { return o === "markers" ? "markers" : "musica"; }
  // WP5f (F1/F8): três ordens, uma escolha. Projeto antigo só tinha o booleano
  // cronológico — ele migra aqui mesmo, sem o chamador saber.
  var ORDENS = ["ia", "cronologica", "minha"];
  function normalizarOrdem(p) {
    var v = str(p && p.ordem);
    if (ORDENS.indexOf(v) >= 0) { return v; }
    var criativo = (p && p.criativo) || {};
    return criativo.cronologico === true ? "cronologica" : "ia";
  }
  function pilhaCanonica(valor) {
    var id = str(valor).toLowerCase();
    if (id === "lixo") { return "descartado"; }
    return id;
  }
  function normalizarOusadia(v) {
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5;
  }

  // Flags que NÃO dependem do host (nenhum arquivo temporário da timeline):
  // é o que a Fila pode congelar num plano e a corrente executar depois.
  // "--roteiro-fala" entra pelo helper VIBE.falaArgumentosMontagem, não daqui.
  var FLAGS_HOST_FREE = ["--modo", "--fonte", "--fps-timeline", "--multibpm", "--camadas",
    "--opcoes", "--estilo", "--narrativa", "--cpm", "--generativo", "--motor-criativo",
    "--receita-criativa", "--ousadia-criativa", "--cronologico", "--efeitos",
    "--efeitos-permitidos", "--corte", "--roteiro-fala"];
  // Só o painel com o Premiere aberto consegue produzir estas (arquivos tmp da
  // timeline, região armada, acervos marcados): nunca entram num plano congelado.
  var FLAGS_HOST = ["--fala-existente", "--receita-texto", "--regiao", "--excluir-usados",
    "--timeline", "--acervo", "--blocos", "--ancora", "--refs"];
  // WP5f: escolhas do editor sem arquivo do host (ordem, pilhas, reserva, gestos).
  // Ficam fora de FLAGS_HOST_FREE de propósito: o argv congelado da Fila continua
  // byte a byte o de hoje quando a ordem é «a IA decide» e não há pool fechada.
  var FLAGS_LIVRE = ["--ordem", "--pilhas", "--completar-com", "--resumir", "--repetir"];

  function montar(p) {
    p = p || {};
    var criativo = p.criativo || {};
    var usarCriativo = criativo.ligado === true;
    var origem = normalizarOrigem(p.origem);
    var efeitos = p.efeitos || {};
    var args = [str(p.memoria), str(p.pasta),
      "--modo", str(p.modo) || "batida",
      "--fonte", str(p.fonte) || "memoria"];
    var fps = Number(p.fps);
    if (fps > 0) { args.push("--fps-timeline", String(fps)); }
    if (p.falaExistentePath) { args.push("--fala-existente", str(p.falaExistentePath)); }
    if (p.receitaTextoPath) { args.push("--receita-texto", str(p.receitaTextoPath)); }
    var regiao = p.regiao;
    if (regiao && regiao.camadaId) {
      args.push("--multibpm", "musica:" + str(regiao.camadaId));
      args.push("--regiao", str(regiao.inicio) + ":" + str(regiao.fim));
      if (regiao.excluirUsadosPath) {
        args.push("--excluir-usados", str(regiao.excluirUsadosPath));
      }
    } else if (origem === "markers" || p.multi === "regiao") {
      // markers do editor: o cérebro ladrilha as grades de markers desta
      // sequência (--camadas) e corta SÓ nos vãos delas
      args.push("--multibpm", "regiao");
    } else {
      args.push("--multibpm", "musica:" + str(p.camadaMusicaId));
    }
    // O cérebro corta SÓ nas grades desta sequência. Sem esta lista, o modo
    // "regiao" ladrilhava as grades de TODAS as sequências do projeto.
    args.push("--camadas", lista(p.camadas).map(str).join(","));
    var gen = !usarCriativo && str(p.narrativa) === "livre";
    args.push("--opcoes", str(p.opcoes) || "1",
      "--estilo", str(p.estilo) || "padrao",
      // A receita substitui narrativa/CPM/posição de corte do motor clássico.
      "--narrativa", usarCriativo ? "arco" : (str(p.narrativa) || "arco"),
      // markers: a quantidade de cortes é dos markers; criativo: a receita manda
      "--cpm", (usarCriativo || origem === "markers") ? "0" : (str(p.cpm) || "41"),
      "--generativo", gen ? "1" : "0",
      "--motor-criativo", usarCriativo ? "1" : "0",
      "--receita-criativa", usarCriativo ? str(criativo.receitaCaminho) : "",
      // a ousadia é a do editor em qualquer origem (antes travava em 0.5 nos markers)
      "--ousadia-criativa", String(normalizarOusadia(criativo.ousadia)));
    // WP5f (F1/F8): a ordem é UMA escolha com três valores; «a IA decide» é o
    // padrão e não escreve flag. --cronologico continua saindo junto de
    // «cronologica» no motor criativo (os planos congelados já o entendem).
    var ordem = normalizarOrdem(p);
    if (usarCriativo && ordem === "cronologica") { args.push("--cronologico"); }
    if (ordem !== "ia") { args.push("--ordem", ordem); }
    args.push("--efeitos", efeitos.ligado === true ? "1" : "0",
      "--efeitos-permitidos", lista(efeitos.permitidos).map(str).join(","));
    if (!usarCriativo && p.corte) { args.push("--corte", str(p.corte)); }   // início/meio/fim
    // WP5f (F3/F5/F6/F7): a pool como lista fechada e os gestos consentidos
    var pilhas = lista(p.pilhas).map(pilhaCanonica).filter(function (x) { return !!x; });
    if (pilhas.length) { args.push("--pilhas", pilhas.join(",")); }
    var completar = lista(p.completarCom).map(pilhaCanonica).filter(function (x) { return !!x; });
    if (completar.length) { args.push("--completar-com", completar.join(",")); }
    if (p.resumir === true) { args.push("--resumir", "1"); }
    if (p.repetir === true) { args.push("--repetir", "1"); }
    if (p.timelinePath) { args.push("--timeline", str(p.timelinePath)); }
    if (p.refsPath) { args.push("--refs", str(p.refsPath)); }
    lista(p.acervos).forEach(function (nome) {
      if (str(nome)) { args.push("--acervo", str(nome)); }
    });
    if (p.blocos) {
      args.push("--blocos", typeof p.blocos === "string" ? p.blocos : JSON.stringify(p.blocos));
    }
    if (p.ancoraPath) { args.push("--ancora", str(p.ancoraPath)); }
    return args;
  }

  // Só as flags host-free presentes num argv (conferência de planos congelados).
  function flagsDe(args) {
    var out = [], i;
    for (i = 0; i < lista(args).length; i++) {
      if (/^--[a-z-]+$/.test(str(args[i])) && out.indexOf(str(args[i])) < 0) { out.push(str(args[i])); }
    }
    return out;
  }

  VIBE.diretorArgs = {
    montar: montar,
    flagsDe: flagsDe,
    normalizarOrigem: normalizarOrigem,
    normalizarOusadia: normalizarOusadia,
    normalizarOrdem: normalizarOrdem,
    ORDENS: ORDENS.slice(),
    FLAGS_HOST_FREE: FLAGS_HOST_FREE.slice(),
    FLAGS_HOST: FLAGS_HOST.slice(),
    FLAGS_LIVRE: FLAGS_LIVRE.slice()
  };
})();
