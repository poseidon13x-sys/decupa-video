/* DECUPA.AI v4 — dev.js
   "Kitchen sink": uma tela que demonstra todos os componentes e ícones de uma vez,
   pra validação visual rápida. Acessível pelo link discreto no ⚙ ou por ?dev=1.
   Não faz parte do fluxo do usuário. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function render(container) {
    var ui = VIBE.ui, icons = VIBE.icons, h = ui.h;
    container.innerHTML = "";
    var wrap = h("div", "kitchen");

    function sec(t) { wrap.appendChild(h("h2", "k-h", t)); }
    function row() { var r = h("div", "k-row"); wrap.appendChild(r); return r; }

    wrap.appendChild(h("p", "k-lead",
      "Kitchen sink — todos os componentes e ícones do design system v4. " +
      "Ambiente: " + (VIBE.env.isCEP ? "Premiere (CEP)" : "Navegador (dev)") + "."));

    // ----- ícones -----
    sec("Ícones (" + icons.nomes().length + ")");
    var ig = h("div", "k-icons");
    icons.nomes().forEach(function (n) {
      var c = h("div", "k-ic");
      c.innerHTML = icons.svg(n, 22);
      c.appendChild(h("small", null, n));
      ig.appendChild(c);
    });
    wrap.appendChild(ig);

    // ----- glass cards por família -----
    sec("Glass cards — cor por família");
    [["lar", "burst", "Corte & montagem", "laranja = identidade"],
     ["vio", "montar", "Música & ritmo", "violeta"],
     ["blu", "audio", "Áudio", "azul"],
     ["gld", "titulo", "Texto", "dourado"],
     ["tea", "fala", "Fala / ok", "teal"],
     ["ia", "minidiretor", "IA generativa", "gradiente violeta→rosa"]
    ].forEach(function (g) { wrap.appendChild(ui.glassCard(g[0], g[1], g[2], g[3])); });

    // ----- tiles -----
    sec("Tiles (grade de ferramentas)");
    var tg = h("div", "tiles");
    VIBE.nav.FERRAMENTAS.slice(0, 6).forEach(function (f) {
      tg.appendChild(ui.tile({ id: f.id, icone: f.icone, nome: f.nome, familia: f.familia, fase: f.fase }));
    });
    wrap.appendChild(tg);

    // ----- chips -----
    sec("Chips (pool / filtros)");
    var cr = h("div", "chips");
    cr.appendChild(ui.chip("✦ Ouro", 43, true, { familia: "gld" }));
    cr.appendChild(ui.chip("◆ Variações", 81, false));
    cr.appendChild(ui.chip("? Dúvida", 29, false));
    cr.appendChild(ui.chip("✕ Descartados", 67, false));
    wrap.appendChild(cr);

    // ----- slider vivo -----
    sec("Slider com valor vivo");
    var s = ui.sliderVivo("Duração de cada corte", 1, 24, 4, function (v) { return v + " frames"; });
    wrap.appendChild(s.el);

    // ----- toggle -----
    sec("Toggle");
    wrap.appendChild(ui.toggle("Encaixar nos fills da música", true));

    // ----- stepper -----
    sec("Stepper (trilho de estações)");
    wrap.appendChild(ui.stepper(VIBE.nav.ESTACOES, "montar", { comecar: true, decupar: true }, function () {}));

    // ----- botões -----
    sec("Botões");
    var br = row();
    br.appendChild(ui.botao("CTA laranja", { familia: "lar", cta: true, icone: "burst" }));
    br.appendChild(ui.botao("CTA violeta", { familia: "vio", cta: true, icone: "montar" }));
    br.appendChild(ui.botao("CTA IA", { familia: "ia", cta: true, icone: "minidiretor" }));
    br.appendChild(ui.botao("Secundário", { classe: "sec" }));

    // ----- ajuda / tooltip -----
    sec("Micro-ajuda (?)");
    var ah = row();
    ah.appendChild(h("span", "k-mut", "passe o mouse é jargão, o clique abre:"));
    ah.appendChild(ui.ajudaBtn("Burst = rajada de cortes rápidos.\nO jargão técnico fica escondido aqui, só pra quem pedir."));

    // ----- toasts / modal -----
    sec("Toasts & modal");
    var mr = row();
    mr.appendChild(ui.botao("toast ok", { classe: "sec", onClick: function () { ui.toast("12 cortes na V5 · Ctrl+Z desfaz", "ok"); } }));
    mr.appendChild(ui.botao("toast erro", { classe: "sec", onClick: function () { ui.toast("selecione clipes na timeline", "erro"); } }));
    mr.appendChild(ui.botao("toast info", { classe: "sec", onClick: function () { ui.toast("pools nomeadas chegam na Fase E", "info"); } }));
    mr.appendChild(ui.botao("modal confirm", { classe: "sec", onClick: function () {
      ui.modal({
        titulo: "Confirmar", familia: "lar",
        corpoHtml: "Essa grade começa <b>antes</b> de uma que já existe. Adicionar assim mesmo?",
        ok: "adicionar assim", aoOk: function () { ui.toast("adicionado", "ok"); }
      });
    } }));

    // ----- balão de 1ª visita -----
    sec("Balão de 1ª visita");
    var bhost = h("div", "k-balao-host");
    var b = ui.balaoPrimeiraVisita("kitchen.demo", "Burst: rajada de cortes da pool no playhead", bhost);
    if (!b) { bhost.appendChild(h("small", "k-mut", '(já marcado como visto — limpe "v4.hint.kitchen.demo" no localStorage pra rever)')); }
    wrap.appendChild(bhost);

    // ----- em construção -----
    sec("Cartão 'em construção'");
    wrap.appendChild(ui.emConstrucao("tea", "takes", "Navegador de takes", "Fase D",
      "Padrão dos placeholders: usa os próprios componentes, diz o que é e em qual fase entra."));

    container.appendChild(wrap);
  }

  VIBE.dev = { render: render };
})();
