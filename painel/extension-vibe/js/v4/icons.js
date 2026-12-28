/* DECUPA.VIDEO v4 — icons.js
   Biblioteca de ícones SVG inline (mapa nome → conteúdo interno).
   Regra: viewBox 24, fill none, stroke currentColor, stroke-width 1.7, estilo feather
   (o mesmo traço fino do Premiere). Cor herda do card via currentColor.
   Base desenhada nos mockups aprovados (estilo-visual.html, ferramentas-livres.html,
   suite-completa.html); o restante do set foi completado no mesmo estilo.
   Zero emoji na UI — tudo aqui. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // conteúdo INTERNO de cada <svg> (sem o wrapper — svg() monta o wrapper)
  var P = {
    // ----- estações do fluxo -----
    comecar: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22V15"/>',
    decupar: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 20M8.1 15.9 20 4"/>',
    fala: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4"/>',
    montar: '<path d="M8.5 3h7l3 18H5.5z"/><path d="M12 21 16 7"/><path d="M4 21h16"/>',
    refinar: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    finalizar: '<path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/>',
    audio: '<path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/>',

    // ----- ferramentas da aba Livre -----
    burst: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/>',
    surpresa: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/>',
    trocar: '<path d="M17 2 21 6l-4 4M3 6h18M7 22l-4-4 4-4M21 18H3"/>',
    tapaburaco: '<path d="M4 7h7v10H4zM15 7h5M15 12h5M15 17h5"/><path d="M11 12h4" stroke-dasharray="2 2"/>',
    janela: '<path d="M3 8h18v8H3z"/><path d="M8 8v8M14 8v8"/><path d="M9.5 12h3"/>',
    colabatida: '<path d="M6 3v8a6 6 0 0 0 12 0V3"/><path d="M6 3v4M18 3v4" stroke-width="3"/>',
    cortebatida: '<path d="M12 3v18" stroke-dasharray="3 3"/><path d="M5 8l4 4-4 4M19 8l-4 4 4 4"/>',
    cobrir: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 9h20M6 5v4M12 5v4M18 5v4"/>',
    correcao: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/><path d="M7 7c3 2 7 2 10 0M7 17c3-2 7-2 10 0"/>',
    titulo: '<path d="M5 5h14M12 5v14M8 19h8"/>',
    minidiretor: '<rect x="5" y="8" width="14" height="11" rx="3"/><circle cx="9.5" cy="13" r="1.3" fill="currentColor" stroke="none"/><circle cx="14.5" cy="13" r="1.3" fill="currentColor" stroke="none"/><path d="M12 8V4M12 4h.01M9 19v2M15 19v2"/>',
    enquadrar: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 12h18" stroke-dasharray="2 2"/>',
    mosaico: '<rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/>',
    inverter: '<path d="M8 7h9M17 7l-3-3M17 7l-3 3M16 17H7M7 17l3-3M7 17l3 3"/>',
    transicoes: '<rect x="3" y="4" width="13" height="13" rx="2"/><rect x="8" y="7" width="13" height="13" rx="2"/>',
    gen: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m9 9 6 3-6 3z"/><path d="m18 2-.7 2.1L15 5l2.3.9L18 8l.7-2.1L21 5l-2.3-.9L18 2z"/>',
    speedramp: '<path d="M3 18h4c2.2 0 2.8-12 6-12h8"/><path d="M17 3l4 3-4 3"/><path d="M3 21h18"/>',
    flash: '<path d="M13 2 4.5 13h6L9 22l8.5-11h-6L13 2z"/>',
    glow: '<path d="m12 3-1.2 3.3L7.5 7.5l3.3 1.2L12 12l1.2-3.3 3.3-1.2-3.3-1.2L12 3z"/><path d="m18 13-.8 2.2L15 16l2.2.8L18 19l.8-2.2L21 16l-2.2-.8L18 13zM5 3v4M3 5h4"/>',
    exposicao: '<rect x="3" y="3" width="13" height="13" rx="2"/><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M8 16h8V8"/>',
    bounce: '<path d="M3 16c2.2 0 2.8-8 5-8s2.8 8 5 8 2.8-5 5-5 2 3 3 3"/><path d="M3 21h18"/>',
    glitch: '<path d="M4 5h7v5H4zM14 5h6M15 10h5M4 14h4M4 19h6M11 14h9v5h-9z"/>',
    flicker: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><path d="M9 9.5 15 12l-6 2.5z"/>',
    grading: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none"/>',
    narracao: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>',

    // ----- abas mestres / navegação -----
    takes: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    pool: '<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5"/>',
    config: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    voltar: '<path d="M15 18l-6-6 6-6"/>',
    sino: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    ajuda: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    aviso: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    fechar: '<path d="M18 6 6 18M6 6l12 12"/>',

    // ----- utilitários -----
    backup: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m8.8 11.8 2.2 2.2 4.4-4.8"/>',
    proxy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    buscar: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    mais: '<path d="M12 5v14M5 12h14"/>',
    pasta: '<path d="M4 20h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-7l-2-3H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1z"/>',
    acervos: '<rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>',
    play: '<path d="M6 4l14 8-14 8z"/>',
    dado: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
  };

  // string do <svg> completo, herdando cor via currentColor
  function svg(name, size) {
    var inner = P[name] || P.aviso;
    var s = size || 20;
    return '<svg class="ic ic-' + name + '" width="' + s + '" height="' + s +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  }
  // elemento <svg> pronto pra appendChild
  function el(name, size) {
    var d = document.createElement("span");
    d.innerHTML = svg(name, size);
    return d.firstChild;
  }

  VIBE.icons = {
    raw: P,
    svg: svg,
    el: el,
    tem: function (name) { return !!P[name]; },
    nomes: function () { return Object.keys(P); }
  };
})();
