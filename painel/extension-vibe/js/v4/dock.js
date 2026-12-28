/* DECUPA.VIDEO v4 — dock.js (reforma LIVRE 2026-07-10, layout APROVADO)
   Framework da LIVRE reformada + dock ★ de favoritos global:

   - VIBE.acoes[id] = definição HEADLESS de cada ferramenta:
       { id, nome, familia, icone, padrao{}, campos[], subfx[], prevoo(host,aj),
         popup(host,api), rodar(aj,prog)->Promise<texto leigo> }
     livre.js e portas.js registram as suas; aqui mora só o runtime.
   - Clique (tile da LIVRE ou favorito do dock) = RODA AGORA com os últimos
     ajustes usados (salvos POR PROJETO na memória vibe_projeto, seção
     livre_ajustes; 1º uso = padrão de fábrica).
   - ✏ = pop-up de ajustes por cima do painel (véu escuro): sub-funções como
     botões 1-clique, ajustes digitáveis, "Salvar e rodar", nota leiga.
   - Retorno leigo: faixa verde no topo da view atual (some sozinha) + registro
     na LIVRE (última ação fica visível lá; persistida no estado central).
   - Favoritos: GLOBAIS (localStorage do plugin, chave v4.favoritos) — "as
     ferramentas que EU mais uso"; ordem = ordem de marcação.
   - Rodar do dock NUNCA troca a aba (spec B3).
   - Exceção explícita: def.popupDireto abre o popup no clique sem entrar no
     runner. Só vale quando não existe ação válida sem preencher o formulário
     (Narração precisa de texto; as ferramentas do estúdio da Livre abrem a
     janela com o card real dentro). semCabecalhoPopup/semRodapePopup deixam o
     popup custom cumprir integralmente o mockup aprovado, e def.aoFecharPopup
     avisa o dono do conteúdo ANTES de a janela sair da tela.

   Estilos próprios prefixados .dk- injetados 1x (v4.css não é tocado). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  VIBE.acoes = VIBE.acoes || {};

  var ui = VIBE.ui, est = VIBE.estado, icons = VIBE.icons;
  var h = ui.h;
  var FAV_KEY = "v4.favoritos";

  // ---------------------------------------------------------------- CSS .dk-
  function injetarCSS() {
    if (document.getElementById("dk-css")) { return; }
    var s = document.createElement("style"); s.id = "dk-css";
    s.textContent = [
      /* ---- dock fixo no rodapé (acima da statusbar) ---- */
      ".dk-dock{flex:none;border-top:1px solid var(--linha2);background:#191919;padding:7px 10px 6px;}",
      ".dk-tit{font-size:9px;letter-spacing:1px;color:var(--mut);text-transform:uppercase;margin-bottom:5px;}",
      ".dk-tit b{color:var(--cor-gld);}",
      /* mosaico empilhado (11/jul): TODOS os favoritos visíveis de uma vez,
         quebrando linha — nada de rolar pro lado. Passou de ~3 linhas, os
         chips compactam (classe .dk-compacta via ajustarDensidade); se nem
         compacto couber em ~5 linhas, rola por DENTRO (max-height) — o dock
         nunca come a tela (o corpo acima segue rolável). */
      ".dk-fila{display:flex;flex-wrap:wrap;gap:6px;padding-bottom:2px;}",
      ".dk-fila.dk-compacta{gap:4px;}",
      ".dk-fila.dk-compacta .dk-fav{padding:3px 7px;font-size:11px;gap:5px;}",
      ".dk-fila.dk-compacta .dk-fav .ic{display:none;}",
      ".dk-fila.dk-expandida{max-height:126px;overflow-y:auto;padding-right:3px;}",
      /* teto de 2 linhas visíveis (item 3): o resto some atrás do botão "mais N" */
      ".dk-mais{display:block;margin-top:6px;background:var(--bg-soft);border:1px solid var(--linha2);",
      "  border-radius:6px;padding:4px 10px;color:var(--mut2);font:inherit;font-size:10.5px;cursor:pointer;",
      "  -webkit-appearance:none;appearance:none;}",
      ".dk-mais:hover{color:var(--txt);border-color:var(--mut);}",
      /* chip herda a COR da ferramenta (fam-*) — a mesma do tile da LIVRE e do
         pop-up ✏, pra memorização (pedido 11/jul) */
      ".dk-fav{flex:0 0 auto;display:flex;align-items:center;gap:7px;",
      "  background:rgba(var(--c-rgb,255,122,60),.07);color:#eee;cursor:pointer;",
      "  border:1px solid rgba(var(--c-rgb,255,122,60),.4);border-radius:6px;padding:6px 9px;font:inherit;font-size:12px;}",
      ".dk-fav .ic{color:var(--c2,var(--cor-lar2));}",
      ".dk-fav:hover{border-color:var(--c,var(--cor-lar));box-shadow:0 0 10px rgba(var(--c-rgb,255,122,60),.25);}",
      ".dk-fav[disabled]{opacity:.55;pointer-events:none;}",
      ".dk-fav .dk-lapis{color:var(--mut2);font-size:11px;border:none;border-left:1px solid #444;",
      "  padding:0 0 0 7px;margin-left:1px;background:transparent;cursor:pointer;font-family:inherit;",
      "  -webkit-appearance:none;appearance:none;}",
      ".dk-fav .dk-lapis:hover{color:var(--c2,var(--cor-lar2));}",
      ".dk-fav.dk-fav-split{padding:0;gap:0;overflow:hidden;cursor:default;}",
      ".dk-fav-split .dk-fav-ident{display:flex;align-items:center;gap:6px;padding:6px 7px;}",
      ".dk-fav-split .dk-atalhos{display:grid;grid-template-columns:1fr 1fr;align-self:stretch;border-left:1px solid rgba(var(--c-rgb,255,122,60),.35);}",
      ".dk-fav-split .dk-atalho{min-width:34px;padding:0 7px;border:0;background:transparent;color:var(--c2,var(--cor-lar2));font:700 10px var(--mono);cursor:pointer;}",
      ".dk-fav-split .dk-atalho+.dk-atalho{border-left:1px solid rgba(var(--c-rgb,255,122,60),.35);}",
      ".dk-fav-split .dk-atalho:hover{background:rgba(var(--c-rgb,255,122,60),.16);}",
      ".dk-fav-split .dk-lapis{display:flex;align-items:center;align-self:stretch;padding:0 7px;margin:0;}",
      ".dk-vazio{font-size:10.5px;color:var(--mut2);padding:3px 2px;}",
      /* ---- faixa verde de retorno ---- */
      ".dk-flash{position:absolute;left:12px;right:12px;z-index:60;background:#14231a;border:1px solid #3f9e5f;",
      "  border-radius:6px;padding:7px 9px;font-size:11.5px;color:#bfe3cb;box-shadow:0 6px 18px rgba(0,0,0,.45);",
      "  opacity:0;transition:opacity .25s;}",
      ".dk-flash.on{opacity:1;}",
      ".dk-retorno{margin-top:10px;background:#14231a;border:1px solid #3f9e5f;border-radius:6px;",
      "  padding:7px 9px;font-size:11.5px;color:#bfe3cb;line-height:1.5;}",
      ".dk-flash.aviso,.dk-retorno.aviso{background:#2b2414;border-color:#b58a35;color:#f1d89d;}",
      ".dk-flash.erro,.dk-retorno.erro{background:#2b1717;border-color:#b95050;color:#f0b7b7;}",
      /* ---- pop-up de ajustes ---- */
      ".dk-veu{position:absolute;inset:0;background:rgba(0,0,0,.55);z-index:80;}",
      ".dk-pop{position:absolute;left:26px;right:26px;top:90px;z-index:81;background:#1f1f24;",
      "  border:1px solid var(--c,var(--cor-lar));border-radius:9px;padding:13px;box-shadow:0 12px 30px rgba(0,0,0,.6);",
      "  max-height:calc(100% - 140px);overflow-y:auto;}",
      ".dk-pop-cab{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;}",
      ".dk-pop-cab .t{font-size:13.5px;color:var(--c2,var(--cor-lar2));font-weight:600;}",
      /* fechar = botão de verdade (checklist item 15) */
      ".dk-pop-cab .x{color:var(--mut2);font-size:11px;cursor:pointer;background:var(--bg-soft);",
      "  border:1px solid var(--linha2);border-radius:6px;padding:3px 9px;font-family:inherit;}",
      ".dk-pop-cab .x:hover{color:var(--txt);border-color:var(--mut);}",
      ".dk-subfx{display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;}",
      ".dk-subfx .b{flex:1 1 30%;background:var(--c,var(--cor-lar));color:#1a1208;font-weight:600;font-size:12px;text-align:center;",
      "  padding:9px 4px;border-radius:6px;cursor:pointer;border:none;font-family:inherit;}",
      ".dk-subfx .b small{display:block;font-weight:400;font-size:9px;color:inherit;opacity:.72;}",
      ".fam-vio .dk-subfx .b,.fam-blu .dk-subfx .b,.fam-ia .dk-subfx .b{color:#fff;}",
      ".dk-subfx .b:hover{filter:brightness(1.1);}",
      ".dk-subfx .b[disabled]{opacity:.55;pointer-events:none;}",
      ".dk-aj{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--txt);",
      "  padding:7px 0;border-top:1px dashed #36343b;}",
      ".dk-aj input[type=number],.dk-aj input[type=text]{background:var(--bg2);border:1px solid var(--linha2);",
      "  border-radius:5px;padding:4px 9px;color:#fff;font:inherit;font-size:12px;outline:none;text-align:right;}",
      ".dk-aj input[type=number]{width:74px;font-family:var(--mono);}",
      ".dk-aj input[type=text]{flex:1;max-width:200px;text-align:left;}",
      ".dk-aj input:focus{border-color:var(--c,var(--cor-lar));}",
      ".dk-aj .dk-chips{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;}",
      ".dk-aj .dk-chip{font-size:11px;padding:3px 9px;border-radius:11px;border:1px solid var(--linha2);",
      "  color:var(--mut2);background:var(--bg2);cursor:pointer;font-family:inherit;}",
      ".dk-aj .dk-chip.on{border-color:var(--c,var(--cor-lar));color:var(--c2,var(--cor-lar2));background:rgba(var(--c-rgb,255,122,60),.12);}",
      ".dk-prevoo{margin:4px 0 8px;padding:8px 10px;border-radius:6px;background:rgba(0,0,0,.28);",
      "  border:1px dashed #36343b;font-size:11.5px;color:var(--mut2);line-height:1.55;}",
      ".dk-prevoo b{color:var(--txt-tit);} .dk-prevoo .num{color:var(--c2,var(--cor-lar2));}",
      ".dk-pe{display:flex;gap:8px;margin-top:11px;align-items:center;}",
      ".dk-pe .dk-salvar{flex:1;background:var(--c,var(--cor-lar));color:#1a1208;font-weight:700;text-align:center;",
      "  padding:9px 0;border-radius:6px;font-size:12.5px;cursor:pointer;border:none;font-family:inherit;}",
      ".dk-pe .dk-salvar:hover{filter:brightness(1.1);}",
      ".fam-vio .dk-salvar,.fam-blu .dk-salvar,.fam-ia .dk-salvar{color:#fff;}",
      ".dk-pe .dk-salvar[disabled]{opacity:.55;pointer-events:none;}",
      ".dk-pe .dk-obs{flex:1.4;font-size:10px;color:var(--mut2);line-height:1.4;}",
      ".dk-pe-duplo{flex-wrap:wrap;}",
      ".dk-pe-duplo .dk-salvar{flex:1 1 calc(50% - 4px);}",
      ".dk-pe-duplo .dk-obs{flex:1 1 100%;text-align:center;}",
      /* ---- badge ×N no botão (revisão 11/jul — quantidade do tapa-buraco) ---- */
      ".dk-badge{margin-left:6px;font-size:10px;padding:1px 6px;border-radius:9px;border:1px solid var(--c,var(--cor-lar));",
      "  color:var(--c2,var(--cor-lar2));background:rgba(var(--c-rgb,255,122,60),.12);cursor:pointer;font-family:var(--mono);display:inline-block;",
      "  -webkit-appearance:none;appearance:none;}",
      ".dk-badge:hover{filter:brightness(1.25);}"
    ].join("\n");
    document.head.appendChild(s);
  }

  // ---------------------------------------------------------------- favoritos (globais)
  function favoritos() {
    try {
      var raw = localStorage.getItem(FAV_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return (arr instanceof Array) ? arr : [];
    } catch (e) { return []; }
  }
  function ehFavorito(id) { return favoritos().indexOf(id) >= 0; }
  function toggleFavorito(id) {
    var f = favoritos(), i = f.indexOf(id);
    if (i >= 0) { f.splice(i, 1); } else { f.push(id); }   // ordem = ordem de marcação
    try { localStorage.setItem(FAV_KEY, JSON.stringify(f)); } catch (e) {}
    atualizarDock();
    return f.indexOf(id) >= 0;
  }

  // ---------------------------------------------------------------- ajustes (por projeto)
  function padraoDe(def) {
    var out = {};
    var p = (def && def.padrao) || {};
    for (var k in p) { if (p.hasOwnProperty(k)) { out[k] = p[k]; } }
    return out;
  }
  function ajustesDe(id) {
    var def = VIBE.acoes[id];
    var aj = padraoDe(def);
    try {
      var mem = VIBE.ponte.lerMemoria() || {};
      var salvos = (mem.livre_ajustes || {})[id] || {};
      for (var k in salvos) { if (salvos.hasOwnProperty(k)) { aj[k] = salvos[k]; } }
    } catch (e) {}
    return aj;
  }
  function salvarAjustes(id, aj) {
    try {
      var patch = { livre_ajustes: {} };
      patch.livre_ajustes[id] = aj;
      VIBE.ponte.salvarMemoria(patch);   // aditivo (mergeDeep na ponte)
    } catch (e) {
      // salvarMemoria agora lanca (ex.: projeto nao salvo) — sem aviso o ajuste
      // parecia salvo mas sumia na proxima abertura, sem nenhuma pista pro usuario
      ui.toast("não consegui salvar este ajuste — confira se o projeto está salvo.", "erro");
    }
  }

  // ---------------------------------------------------------------- retorno leigo
  var flashTimer = null;
  function registrarRetorno(id, resposta) {
    var def = VIBE.acoes[id] || {};
    var objeto = resposta && typeof resposta === "object";
    var texto = objeto ? resposta.texto : resposta;
    var tom = objeto && (resposta.tom === "aviso" || resposta.tom === "erro") ? resposta.tom : "ok";
    var quando = new Date();
    var hh = quando.getHours(), mm = quando.getMinutes();
    est.patch({ retorno: { id: id, nome: def.nome || id, texto: String(texto || "feito"), tom: tom,
      hora: hh + ":" + (mm < 10 ? "0" : "") + mm } });
    est.acao((def.nome || id) + (tom === "ok" ? " ✓" : " — confira"));
    if (tom === "ok" && est.sucessoFalha) { est.sucessoFalha("acao-" + id); }
    // inline na LIVRE (se a LIVRE estiver aberta, atualiza na hora)
    var inline = document.getElementById("lv-retorno-inline");
    if (inline) { inline.innerHTML = retornoHtml(); inline.className = retornoClasse(); inline.style.display = ""; }
    // faixa verde flutuante no topo da view atual (some sozinha)
    var root = document.getElementById("vibe-root");
    if (!root) { return; }
    var velho = root.querySelector(".dk-flash");
    if (velho && velho.parentNode) { velho.parentNode.removeChild(velho); }
    var head = root.querySelector(".vibe-head");
    var f = h("div", "dk-flash" + (tom === "ok" ? "" : " " + tom),
      (tom === "ok" ? "✓ " : tom === "erro" ? "✕ " : "! ") + retornoTexto());
    f.style.top = ((head ? head.offsetHeight : 60) + 6) + "px";
    root.appendChild(f);
    setTimeout(function () { f.classList.add("on"); }, 10);
    if (flashTimer) { clearTimeout(flashTimer); }
    flashTimer = setTimeout(function () {
      f.classList.remove("on");
      setTimeout(function () { if (f.parentNode) { f.parentNode.removeChild(f); } }, 300);
    }, 6500);
  }
  function retornoTexto() {
    var r = est.dados().retorno;
    return r ? (r.nome + ": " + r.texto) : "";
  }
  function retornoHtml() {
    var r = est.dados().retorno;
    if (!r) { return ""; }
    var sinal = r.tom === "erro" ? "✕" : r.tom === "aviso" ? "!" : "✓";
    return sinal + " <b>" + r.nome + "</b>: " + r.texto +
      ' <span style="color:var(--mut);font-size:10px">(' + r.hora + ")</span>";
  }
  function retornoClasse() {
    var r = est.dados().retorno || {};
    return "dk-retorno" + (r.tom === "aviso" || r.tom === "erro" ? " " + r.tom : "");
  }

  // ---------------------------------------------------------------- runner
  var rodando = {};   // id -> true (anti duplo-clique)
  var contextoSuspenso = false;
  function projetoAtualDock() {
    try {
      var p = VIBE.ponte && VIBE.ponte.projetoAtual ? VIBE.ponte.projetoAtual() : null;
      return String(p && p.id || "");
    } catch (e) { return ""; }
  }
  function projetoDaAcao(ctx, fallback) {
    return String(ctx && ctx.projectId || fallback || "");
  }
  function conferirProjetoDaAcao(projetoAcao) {
    var atual = projetoAtualDock();
    if (contextoSuspenso || (projetoAcao && atual && projetoAcao !== atual)) {
      throw new Error("O projeto mudou enquanto este trabalho rodava. O resultado antigo não foi aplicado aqui.");
    }
  }
  function rodar(id, ajOverride) {
    var def = VIBE.acoes[id];
    if (!def) { ui.toast("Essa ferramenta ainda não está ligada aqui.", "info"); return Promise.resolve(); }
    if (def.porta && VIBE.nav && VIBE.nav.abrirFerramenta) {
      VIBE.nav.abrirFerramenta(id);
      return Promise.resolve();
    }
    if (contextoSuspenso || (VIBE.sequenceContext && VIBE.sequenceContext.pronto &&
        !VIBE.sequenceContext.pronto())) {
      ui.toast("Estou carregando o projeto novo. Aguarde um instante.", "info");
      return Promise.resolve();
    }
    // exceção documentada no cabeçalho: o clique só ABRE o formulário; não
    // ocupa o tile, não resolve contexto e não inventa retorno de sucesso.
    if (def.popupDireto && def.popup) {
      abrirAjustes(id);
      return Promise.resolve();
    }
    if (rodando[id]) { return Promise.resolve(); }
    rodando[id] = true;
    marcarOcupado(id, true);
    var strip = def.cancelavel && !def.usaFila ? mostrarRodando(def) : null;
    var aj = ajOverride || ajustesDe(id);
    var contextoAcao = null;
    var projetoClique = projetoAtualDock();
    return Promise.resolve()
      .then(function () {
        if (!VIBE.sequenceContext || !VIBE.sequenceContext.resolverAcao) { return null; }
        return VIBE.sequenceContext.resolverAcao(def.nome);
      })
      .then(function (ctx) {
        contextoAcao = ctx;
        projetoClique = projetoDaAcao(ctx, projetoClique);
        conferirProjetoDaAcao(projetoClique);
        return def.rodar(aj, function () {}, ctx);
      })
      .then(function (texto) {
        conferirProjetoDaAcao(projetoClique);
        return texto;
      })
      .then(function (texto) {
        if (texto != null) { registrarRetorno(id, texto); }
      }, function (e) {
        var projetoAgora = projetoAtualDock();
        if (contextoSuspenso || (projetoClique && projetoAgora && projetoClique !== projetoAgora)) {
          // O erro pertence à ação de A. Toast de erro chamaria estado.falhar()
          // e deixaria uma falha persistente em B, embora B não tenha executado
          // nada. O relato parcial também pertence a A e não pode contaminar o
          // próximo cancelamento da mesma ferramenta em B.
          if (VIBE.ultimoCancelamento && VIBE.ultimoCancelamento.id === id) {
            VIBE.ultimoCancelamento = null;
          }
          ui.toast("O projeto mudou enquanto este trabalho rodava. O resultado anterior foi ignorado.", "info");
          return;
        }
        if (e === VIBE.ponte.CANCELADO) {
          // se a ferramenta relatou aplicação parcial antes de cancelar (ex.: Decupar
          // seleção aplica pedaços durante o streaming), o rodapé mostra a verdade
          var info = VIBE.ultimoCancelamento;
          VIBE.ultimoCancelamento = null;
          if (info && info.id === id && info.n > 0) {
            var detalhe = info.n === 1
              ? " take já tinha sido aplicado; Ctrl+Z desfaz"
              : " takes já tinham sido aplicados; Ctrl+Z desfaz";
            ui.toast("cancelado — " + info.n + detalhe, "info");
          } else {
            ui.toast("cancelado — nada foi aplicado", "info");
          }
          return;
        }
        var m = String((e && e.message) || e || "não deu — tente de novo");
        // Na Livre, a recusa mora no próprio tile e vem com o botão que destrava.
        // Fora dela (ou sem tile visível), preserva o toast de sempre.
        if (VIBE.livreFatia7 && VIBE.livreFatia7.mostrarRecusa &&
            VIBE.livreFatia7.mostrarRecusa(id, m)) { return; }
        ui.toast(m, "erro", { falha: { id: "acao-" + id, motivo: m } });
      })
      .then(function (valor) {
        try {
          if (VIBE.sequenceContext && VIBE.sequenceContext.encerrarAcao) {
            VIBE.sequenceContext.encerrarAcao(contextoAcao);
          }
        } catch (eContexto) {}
        rodando[id] = false;
        try { marcarOcupado(id, false); } catch (eOcupado) {}
        try {
          if (strip && strip.parentNode) { strip.parentNode.removeChild(strip); }
        } catch (eStrip) {}
        return valor;
      }, function (erroTerminal) {
        try {
          if (VIBE.sequenceContext && VIBE.sequenceContext.encerrarAcao) {
            VIBE.sequenceContext.encerrarAcao(contextoAcao);
          }
        } catch (eContexto) {}
        rodando[id] = false;
        try { marcarOcupado(id, false); } catch (eOcupado) {}
        try {
          if (strip && strip.parentNode) { strip.parentNode.removeChild(strip); }
        } catch (eStrip) {}
        throw erroTerminal;
      });
  }
  // faixa "rodando… cancelar" (ações longas: burst, decupar seleção etc.)
  function mostrarRodando(def) {
    injetarCSS();
    var root = document.getElementById("vibe-root");
    if (!root) { return null; }
    var head = root.querySelector(".vibe-head");
    var f = h("div", "dk-flash on");
    f.style.top = ((head ? head.offsetHeight : 60) + 6) + "px";
    f.innerHTML = "rodando <b>" + def.nome + "</b>… ";
    var b = h("button", null, "Cancelar processamento");
    b.style.cssText = "margin-left:8px;background:none;border:1px solid #3f9e5f;border-radius:5px;" +
      "color:#bfe3cb;font:inherit;font-size:10.5px;padding:2px 8px;cursor:pointer;";
    var cancelamentoPedido = false;
    b.addEventListener("click", function () {
      if (cancelamentoPedido) { return; }
      cancelamentoPedido = true;
      b.setAttribute("disabled", "1");
      b.textContent = "Parando…";
      var confirmacao;
      try { confirmacao = VIBE.ponte.cancelar(); }
      catch (e) { confirmacao = Promise.reject(e); }
      Promise.resolve(confirmacao).then(function (estadoCancelamento) {
        if (estadoCancelamento && estadoCancelamento.possivelmenteVivo) {
          ui.toast("O processo pode continuar vivo. Confira o Gerenciador de Tarefas antes de iniciar outro trabalho.", "info");
        }
      }, function (erro) {
        ui.toast("Não consegui confirmar a parada do processo: " +
          String((erro && erro.message) || erro || "erro desconhecido"), "erro");
      });
    });
    f.appendChild(b);
    root.appendChild(f);
    return f;
  }
  function marcarOcupado(id, on) {
    Array.prototype.forEach.call(
      document.querySelectorAll('[data-acao="' + id + '"]'),
      function (el) {
        if (on) { el.setAttribute("disabled", "1"); } else { el.removeAttribute("disabled"); }
      });
  }

  function ajustesParaAtalho(id, atalho) {
    var aj = ajustesDe(id), copia = {}, patch = (atalho && atalho.patch) || {};
    Object.keys(aj || {}).forEach(function (k) { copia[k] = aj[k]; });
    Object.keys(patch).forEach(function (k) { copia[k] = patch[k]; });
    return copia;
  }

  function rodarAtalho(id, atalho) {
    return rodar(id, ajustesParaAtalho(id, atalho));
  }

  // ---------------------------------------------------------------- pop-up ✏
  function abrirAjustes(id) {
    injetarCSS();
    var def = VIBE.acoes[id];
    if (!def) { ui.toast("Essa ferramenta ainda não está ligada aqui.", "info"); return; }
    var root = document.getElementById("vibe-root");
    if (!root) { return; }
    // 1 pop-up por vez
    var aberto = root.querySelector(".dk-veu");
    if (aberto && aberto.parentNode) { aberto.parentNode.removeChild(aberto); }
    var abertoP = root.querySelector(".dk-pop");
    if (abertoP && abertoP.parentNode) { abertoP.parentNode.removeChild(abertoP); }

    var veu = h("div", "dk-veu");
    // pop-up herda a COR da ferramenta (mesma do tile/chip — memorização 11/jul)
    var pop = h("div", "dk-pop " + ui.famClass(def.familia));
    var aj = ajustesDe(id);

    // WP5c: quem monta um pop-up COM VIDA DENTRO (o da Livre hospeda os cards
    // reais de fala/música/ideia/resumo, com relógio e áudio) precisa saber a
    // hora de soltar — senão fechar a janela deixaria tudo rodando atrás dela.
    // O hook é opcional e roda ANTES de a janela sair da tela, pra ele ainda
    // poder ler o que está lá dentro (e perguntar, quando for o caso).
    var fechado = false;
    function fechar() {
      if (fechado) { return; }
      fechado = true;
      if (typeof def.aoFecharPopup === "function") {
        try { def.aoFecharPopup(); } catch (eFechar) {}
      }
      if (veu.parentNode) { veu.parentNode.removeChild(veu); }
      if (pop.parentNode) { pop.parentNode.removeChild(pop); }
    }
    veu.addEventListener("click", fechar);

    if (!def.semCabecalhoPopup) {
      var cab = h("div", "dk-pop-cab");
      cab.appendChild(h("span", "t", "✏ " + def.nome + " — ajustes"));
      var x = h("button", "x", "✕ fechar");
      x.addEventListener("click", fechar);
      cab.appendChild(x);
      pop.appendChild(cab);
    }

    var api = {
      fechar: fechar,
      ajustes: aj,
      salvar: function (patch) {
        for (var k in patch) { if (patch.hasOwnProperty(k)) { aj[k] = patch[k]; } }
        salvarAjustes(id, aj);
      },
      rodar: function (ajFinal) { fechar(); return rodar(id, ajFinal || aj); }
    };

    // pop-up 100% custom (trocar/janela/transições — ferramentas de contexto)
    if (def.popup) {
      var host = h("div", null);
      pop.appendChild(host);
      if (!def.semRodapePopup) {
        pop.appendChild(h("div", "dk-pe",
          '<div class="dk-obs" style="flex:1">' + (def.obs ||
            "fica salvo por projeto — o próximo clique já roda assim") + "</div>"));
      }
      root.appendChild(veu); root.appendChild(pop);
      def.popup(host, api);
      return;
    }

    // sub-funções = botões 1-clique DENTRO do pop-up (Enquadrar → Altura/Mosaico/Inverter)
    var coletar = null;   // preenchido abaixo (campos)
    if (def.subfx && def.subfx.length) {
      var row = h("div", "dk-subfx");
      def.subfx.forEach(function (sub) {
        var b = h("button", "b", sub.nome + (sub.small ? "<small>" + sub.small + "</small>" : ""));
        b.setAttribute("data-acao", id);
        b.addEventListener("click", function () {
          var vals = coletar ? coletar() : {};
          vals.ultimaSub = sub.id;
          api.salvar(vals);
          fechar();
          rodar(id, aj);
        });
        row.appendChild(b);
      });
      pop.appendChild(row);
    }

    // pré-voo com números REAIS (o que o motor vai fazer AGORA)
    if (def.prevoo) {
      var pv = h("div", "dk-prevoo", "lendo a timeline…");
      pop.appendChild(pv);
      try { def.prevoo(pv, aj); } catch (e) { pv.textContent = "não consegui ler a timeline"; }
    }

    // campos declarativos (digitáveis — regra da casa)
    var leitores = [];
    (def.campos || []).forEach(function (c) {
      var linha = h("div", "dk-aj");
      linha.appendChild(h("span", null, c.label));
      if (c.tipo === "bool") {
        var chipsB = h("div", "dk-chips");
        var valB = !!aj[c.k];
        var bSim = h("button", "dk-chip" + (valB ? " on" : ""), c.rotuloOn || "sim");
        var bNao = h("button", "dk-chip" + (!valB ? " on" : ""), c.rotuloOff || "não");
        bSim.addEventListener("click", function () { valB = true; bSim.classList.add("on"); bNao.classList.remove("on"); });
        bNao.addEventListener("click", function () { valB = false; bNao.classList.add("on"); bSim.classList.remove("on"); });
        chipsB.appendChild(bSim); chipsB.appendChild(bNao);
        linha.appendChild(chipsB);
        leitores.push(function (out) { out[c.k] = valB; });
      } else if (c.tipo === "chips") {
        var chips = h("div", "dk-chips");
        var val = aj[c.k];
        c.opcoes.forEach(function (o) {
          var b = h("button", "dk-chip" + (String(val) === String(o.v) ? " on" : ""), o.t);
          b.addEventListener("click", function () {
            val = o.v;
            Array.prototype.forEach.call(chips.querySelectorAll(".dk-chip"), function (e2) { e2.classList.remove("on"); });
            b.classList.add("on");
          });
          chips.appendChild(b);
        });
        linha.appendChild(chips);
        leitores.push(function (out) { out[c.k] = val; });
      } else if (c.tipo === "num") {
        var inpN = document.createElement("input");
        inpN.type = "number";
        if (c.min != null) { inpN.min = c.min; }
        if (c.max != null) { inpN.max = c.max; }
        inpN.step = c.step || 1;
        inpN.value = aj[c.k] != null ? aj[c.k] : "";
        linha.appendChild(inpN);
        if (c.sufixo) { linha.appendChild(h("span", null, '<span style="color:var(--mut);font-size:11px">' + c.sufixo + "</span>")); }
        leitores.push(function (out) {
          var v = parseFloat(String(inpN.value).replace(",", "."));
          if (!isFinite(v)) { v = (def.padrao || {})[c.k]; }
          if (c.min != null && v < c.min) { v = c.min; }
          if (c.max != null && v > c.max) { v = c.max; }
          out[c.k] = v;
        });
      } else if (c.tipo === "numauto") {   // número digitável OU "auto"
        var inpA = document.createElement("input");
        inpA.type = "text";
        inpA.value = aj[c.k] != null ? aj[c.k] : "";
        if (c.placeholder) { inpA.placeholder = c.placeholder; }
        inpA.style.maxWidth = "90px";
        linha.appendChild(inpA);
        leitores.push(function (out) {
          var v = String(inpA.value || "").trim().toLowerCase();
          if (!v || v === "auto") { out[c.k] = "auto"; return; }
          var n = parseInt(v, 10);
          out[c.k] = (isFinite(n) && n >= 1) ? Math.min(12, n) : ((def.padrao || {})[c.k] || "auto");
        });
      } else {   // texto
        var inpT = document.createElement("input");
        inpT.type = "text";
        inpT.value = aj[c.k] != null ? aj[c.k] : "";
        if (c.placeholder) { inpT.placeholder = c.placeholder; }
        linha.appendChild(inpT);
        leitores.push(function (out) { out[c.k] = inpT.value; });
      }
      pop.appendChild(linha);
    });
    coletar = function () {
      var out = {};
      leitores.forEach(function (fn) { fn(out); });
      return out;
    };

    if (!(def.campos || []).length && !(def.subfx || []).length && !def.prevoo) {
      pop.appendChild(h("div", "dk-prevoo",
        "Esta ferramenta não tem ajuste pra guardar — o clique no botão já faz tudo."));
    }

    var pe = h("div", "dk-pe");
    var salvar = h("button", "dk-salvar", "Salvar e rodar");
    salvar.setAttribute("data-acao", id);
    salvar.addEventListener("click", function () {
      api.salvar(coletar());
      fechar();
      rodar(id, aj);
    });
    pe.appendChild(salvar);
    pe.appendChild(h("div", "dk-obs", def.obs ||
      "fica salvo por projeto — o próximo clique já roda assim"));
    pop.appendChild(pe);

    root.appendChild(veu);
    root.appendChild(pop);
  }

  // ---------------------------------------------------------------- dock (rodapé global)
  var dockEl = null;
  function elDock() {
    injetarCSS();
    if (dockEl) { return dockEl; }
    dockEl = h("div", "dk-dock");
    renderDock();
    return dockEl;
  }
  function renderDock() {
    if (!dockEl) { return; }
    dockEl.innerHTML = "";
    dockEl.appendChild(h("div", "dk-tit",
      "<b>Favoritos — atalhos rápidos, fora da sequência</b>"));
    var fila = h("div", "dk-fila");
    var favs = favoritos().filter(function (id) { return !!VIBE.acoes[id]; });
    if (!favs.length) {
      fila.appendChild(h("div", "dk-vazio",
        "sem favoritos — marque a ★ na aba Livre"));
    }
    favs.forEach(function (id) {
      var def = VIBE.acoes[id];
      // cor da ferramenta no chip (mesma do tile/pop-up — memorização 11/jul)
      var dividido = !!(def.atalhos && def.atalhos.length);
      var b = h(dividido ? "div" : "button", "dk-fav" + (dividido ? " dk-fav-split " : " ") + ui.famClass(def.familia));
      b.setAttribute("data-acao", id);
      var ident = dividido ? h("div", "dk-fav-ident") : b;
      ident.innerHTML = (icons && icons.svg && def.icone ? icons.svg(def.icone, 13) : "") +
        "<span>" + def.nome + "</span>";
      // badge ×N (revisão 11/jul): número no próprio favorito — clique alterna
      if (def.badge) { ident.appendChild(badgeEl(def)); }
      if (dividido) {
        b.appendChild(ident);
        var atalhos = h("div", "dk-atalhos");
        def.atalhos.forEach(function (atalho) {
          var at = h("button", "dk-atalho", atalho.rotulo);
          at.setAttribute("title", atalho.titulo || atalho.rotulo);
          at.addEventListener("click", function (ev) {
            ev.stopPropagation(); rodarAtalho(id, atalho);
          });
          atalhos.appendChild(at);
        });
        b.appendChild(atalhos);
      }
      var lp = h("button", "dk-lapis", "✏");
      lp.type = "button";
      lp.setAttribute("title", "ajustes de " + def.nome);
      lp.addEventListener("click", function (ev) { ev.stopPropagation(); abrirAjustes(id); });
      b.appendChild(lp);
      // clique = roda com os últimos ajustes; NUNCA troca a aba (spec B3)
      if (!dividido) { b.addEventListener("click", function () { rodar(id); }); }
      fila.appendChild(b);
    });
    dockEl.appendChild(fila);
    // mede DEPOIS de estar no DOM (no boot o dock ainda não foi pendurado)
    requestAnimationFrame(ajustarDensidade);
  }
  function atualizarDock() { renderDock(); }

  function suspender(on) {
    contextoSuspenso = on === true;
    if (dockEl) {
      dockEl.classList.toggle("dk-suspenso", contextoSuspenso);
      Array.prototype.forEach.call(dockEl.querySelectorAll("button"), function (b) {
        if (contextoSuspenso) {
          if (b.disabled) { b.setAttribute("data-dk-ja-desabilitado", "1"); }
          b.setAttribute("disabled", "1");
        } else {
          if (!b.hasAttribute("data-dk-ja-desabilitado")) { b.removeAttribute("disabled"); }
          b.removeAttribute("data-dk-ja-desabilitado");
        }
      });
    }
  }

  // teto de 2 linhas (item 3): até 2 linhas os chips ficam no tamanho cheio;
  // se sobrar mais que isso primeiro tenta compactar (fonte menor, sem ícone —
  // cabem mais chips por linha) e, se ainda assim passar de 2 linhas, esconde
  // o resto atrás de um botão "mais N" que expande/recolhe (estado só de sessão,
  // não precisa persistir). Conta linhas pela posição real dos chips (offsetTop),
  // mais preciso que dividir altura total. O listener de resize tem dono = a
  // janela do painel (vive a vida inteira dela — exceção declarada do checklist
  // item 14).
  var _dockExpandido = false;
  function contarLinhasEIndices(fila) {
    var chips = fila.querySelectorAll(".dk-fav");
    var tops = [], porLinha = [];
    for (var i = 0; i < chips.length; i++) {
      var top = chips[i].offsetTop;
      var ix = tops.indexOf(top);
      if (ix < 0) { ix = tops.length; tops.push(top); }
      porLinha.push(ix);
    }
    return { chips: chips, porLinha: porLinha, linhas: tops.length };
  }
  function ajustarDensidade() {
    if (!dockEl || !dockEl.isConnected) { return; }
    var fila = dockEl.querySelector(".dk-fila");
    if (!fila) { return; }
    var maisBtn = dockEl.querySelector(".dk-mais");
    if (maisBtn && maisBtn.parentNode) { maisBtn.parentNode.removeChild(maisBtn); }
    fila.classList.remove("dk-expandida");
    fila.classList.remove("dk-compacta");
    Array.prototype.forEach.call(fila.querySelectorAll(".dk-fav"), function (c) { c.style.display = ""; });
    if (!fila.querySelector(".dk-fav")) { return; }   // vazio: nada a limitar

    var info = contarLinhasEIndices(fila);
    if (info.linhas > 2) { fila.classList.add("dk-compacta"); info = contarLinhasEIndices(fila); }

    if (info.linhas > 2 && !_dockExpandido) {
      var ocultos = 0;
      for (var i = 0; i < info.chips.length; i++) {
        if (info.porLinha[i] >= 2) { info.chips[i].style.display = "none"; ocultos++; }
      }
      if (ocultos > 0) {
        var btn = h("button", "dk-mais", "mais " + ocultos);
        btn.type = "button";
        btn.addEventListener("click", function () { _dockExpandido = true; ajustarDensidade(); });
        dockEl.appendChild(btn);
      }
    } else if (_dockExpandido && info.linhas > 2) {
      fila.classList.add("dk-expandida");
      var btn2 = h("button", "dk-mais", "recolher");
      btn2.type = "button";
      btn2.addEventListener("click", function () { _dockExpandido = false; ajustarDensidade(); });
      dockEl.appendChild(btn2);
    }
  }
  try { window.addEventListener("resize", ajustarDensidade); } catch (e) {}
  function recolher() { _dockExpandido = false; ajustarDensidade(); }

  // ---------------------------------------------------------------- badge ×N
  // Genérico (revisão 11/jul): qualquer ação com def.badge = {k, ciclo, titulo}
  // ganha o numerozinho no botão (tile da LIVRE e favorito do dock). Clique no
  // número ALTERNA o ciclo sem abrir nada; o valor é o MESMO últimos-ajustes do
  // projeto que o clique no nome usa. Usam: tapa-buraco, burst, mini-diretor.
  function badgeTexto(b, valor) {
    var chave = String(valor);
    if (b.rotulos && b.rotulos[chave] != null) { return String(b.rotulos[chave]); }
    return "×" + valor;
  }

  function badgeEl(def) {
    injetarCSS();
    var b = def.badge;
    var s = h("button", "dk-badge");
    s.type = "button";
    s.setAttribute("data-badge", def.id);
    if (b.titulo) { s.setAttribute("title", b.titulo); }
    s.textContent = badgeTexto(b, ajustesDe(def.id)[b.k]);
    s.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var aj = ajustesDe(def.id);
      var ciclo = b.ciclo || [];
      if (!ciclo.length) { return; }
      var ix = -1;
      for (var i = 0; i < ciclo.length; i++) {
        if (String(ciclo[i]) === String(aj[b.k])) { ix = i; break; }
      }
      aj[b.k] = ciclo[(ix + 1) % ciclo.length];
      var patch = b.patches && b.patches[String(aj[b.k])];
      if (patch) {
        Object.keys(patch).forEach(function (k) { aj[k] = patch[k]; });
      }
      salvarAjustes(def.id, aj);
      Array.prototype.forEach.call(
        document.querySelectorAll('[data-badge="' + def.id + '"]'),
        function (el) { el.textContent = badgeTexto(b, aj[b.k]); });
    });
    return s;
  }

  VIBE.dock = {
    el: elDock,
    atualizar: atualizarDock, suspender: suspender,
    rodar: rodar,
    rodarAtalho: rodarAtalho,
    ajustesParaAtalho: ajustesParaAtalho,
    abrirAjustes: abrirAjustes,
    ajustesDe: ajustesDe,
    salvarAjustes: salvarAjustes,
    ehFavorito: ehFavorito,
    toggleFavorito: toggleFavorito,
    favoritos: favoritos,
    registrarRetorno: registrarRetorno,
    recolher: recolher,
    retornoHtml: retornoHtml,
    retornoClasse: retornoClasse,
    badgeEl: badgeEl
  };
})();
