/* DECUPA.VIDEO v4 — markers-proveniencia.js
   A ÚNICA regra de «este marker é do plugin ou do editor».

   Gravação de 25/08/2026: a régua misturava guias da batida (grid_<camada>),
   sugestões de corte (trilha) e os markers do próprio editor, e cada tela
   decidia de um jeito — o card Música chamava as 40 guias de «40 markers
   seus», «Apagar todos» levava as guias junto, e cada leitura do Som engolia
   as guias na lista de cortes do editor (19 → 21).

   Nomes que o plugin escreve na régua (jsx/editar.jsx):
     grid_<idCamada>  — guias da batida (editarGerarGrid)
     trilha           — sugestões de corte pela música (editarPlantarMarkers)
   Todo o resto é do editor. Quem precisar de outra classe passa por aqui.
   Padrão da casa: IIFE em window.VIBE, ES5. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PREFIXO_GRADE = "grid";
  var NOME_SUGESTAO = "trilha";

  function nomeDe(m) {
    if (m == null) { return ""; }
    if (typeof m === "object") { return String(m.nome == null ? (m.name == null ? "" : m.name) : m.nome); }
    return String(m);
  }
  function lista(v) { return Array.isArray(v) ? v : []; }

  function ehGuia(m) { return nomeDe(m).indexOf(PREFIXO_GRADE) === 0; }
  function ehSugestao(m) { return nomeDe(m) === NOME_SUGESTAO; }
  function ehDoPlugin(m) { return ehGuia(m) || ehSugestao(m); }

  function filtrar(v, teste) {
    var out = [], i, l = lista(v);
    for (i = 0; i < l.length; i++) { if (teste(l[i])) { out.push(l[i]); } }
    return out;
  }
  // markers do editor: nem guia, nem sugestão
  function doEditor(v) { return filtrar(v, function (m) { return !ehDoPlugin(m); }); }
  // o que conta como CORTE decidido pelo editor: os dele + as sugestões que ele
  // aceitou (viraram marker); só as guias da batida ficam de fora
  function semGuias(v) { return filtrar(v, function (m) { return !ehGuia(m); }); }
  function guias(v) { return filtrar(v, ehGuia); }
  function sugestoes(v) { return filtrar(v, ehSugestao); }
  function doPlugin(v) { return filtrar(v, ehDoPlugin); }
  function guids(v) {
    var out = [], i, l = lista(v), g;
    for (i = 0; i < l.length; i++) {
      g = l[i] && l[i].guid != null ? String(l[i].guid) : "";
      if (g) { out.push(g); }
    }
    return out;
  }

  VIBE.markersProveniencia = {
    PREFIXO_GRADE: PREFIXO_GRADE,
    NOME_SUGESTAO: NOME_SUGESTAO,
    ehGuia: ehGuia,
    ehSugestao: ehSugestao,
    ehDoPlugin: ehDoPlugin,
    doEditor: doEditor,
    semGuias: semGuias,
    guias: guias,
    sugestoes: sugestoes,
    doPlugin: doPlugin,
    guids: guids
  };
})();
