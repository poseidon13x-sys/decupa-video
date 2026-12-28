/* DECUPA.VIDEO — seção Sobre e privacidade do painel (Ajustes).
   Só leitura: diz o que é o projeto e o que sai deste computador. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function h(tag, classe, texto) {
    var el = document.createElement(tag);
    if (classe) { el.className = classe; }
    if (texto != null) { el.textContent = String(texto); }
    return el;
  }

  function injetarCss() {
    if (document.getElementById("decupa-legal-css")) { return; }
    var style = document.createElement("style");
    style.id = "decupa-legal-css";
    style.textContent =
      ".leg-box{margin:12px 0 16px;padding:12px;border:1px solid var(--linha2);border-radius:var(--raio);background:rgba(255,255,255,.025)}" +
      ".leg-head{display:flex;align-items:center;gap:8px;margin-bottom:9px}.leg-head b{font-size:13px}" +
      ".leg-linha{color:var(--texto2);font-size:11px;margin:0 0 8px;line-height:1.45}" +
      ".leg-topico{margin:10px 0 4px;color:var(--texto);font-size:11.5px;font-weight:600}" +
      ".leg-lista{margin:0 0 4px;padding-left:16px;color:var(--texto2);font-size:11px;line-height:1.55}";
    document.head.appendChild(style);
  }

  function lista(itens) {
    var ul = h("ul", "leg-lista");
    for (var i = 0; i < itens.length; i++) { ul.appendChild(h("li", "", itens[i])); }
    return ul;
  }

  function render(host) {
    injetarCss();
    var caixa = h("section", "leg-box");
    var cabeca = h("div", "leg-head");
    if (VIBE.icons && VIBE.icons.el) { cabeca.appendChild(VIBE.icons.el("ajuda", 17)); }
    cabeca.appendChild(h("b", "", "Sobre o DECUPA.VIDEO"));
    caixa.appendChild(cabeca);
    caixa.appendChild(h("p", "leg-linha",
      "Projeto gratuito e de código aberto. Não tem conta, ativação nem coleta de dados."));
    caixa.appendChild(h("div", "leg-topico", "O que sai deste computador"));
    caixa.appendChild(lista([
      "Nada, enquanto você usa só as ferramentas locais.",
      "Com uma chave de IA sua: os quadros, textos e pedidos do recurso que você acionar vão para o serviço dessa chave.",
      "Com a transcrição na nuvem ligada: o áudio das falas vai para a ElevenLabs."
    ]));
    caixa.appendChild(h("p", "leg-linha",
      "As chaves ficam no arquivo .env desta instalação. Não compartilhe esse arquivo."));
    host.appendChild(caixa);
    return caixa;
  }

  VIBE.legal = { render: render };
})();
