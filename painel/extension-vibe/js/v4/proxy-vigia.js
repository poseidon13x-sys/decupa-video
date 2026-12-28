/* DECUPA.VIDEO v4 - proxy-vigia.js
   Logica pura do modo vigia. A bin do Premiere e a fonte da verdade; memoria
   guarda so a intencao da corrente, nunca a contagem de proxies. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function numero(v) {
    var n = Number(v);
    return isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }

  function decidir(retorno, anterior, analisados, ocupado, agora, ultimaMudanca, esperaMs) {
    retorno = retorno || {};
    anterior = anterior || null;
    var total = numero(retorno.total);
    var comProxy = Math.min(total, numero(retorno.comProxy));
    var naoPode = Math.min(total, numero(retorno.naoPode));
    var semProxy = Math.min(total, numero(retorno.semProxy));
    var antes = anterior ? numero(anterior.comProxy) : 0;
    var novos = Math.max(0, comProxy - antes);
    var feitos = Math.min(comProxy, numero(analisados));
    var terminou = total > 0 && semProxy === 0;
    var podeAnalisar = comProxy > feitos && !ocupado;
    var t = numero(agora);
    var ultima = numero(ultimaMudanca) || t;
    var parado = !terminou && comProxy > 0 && t - ultima >= numero(esperaMs || 60000);
    return {
      total: total,
      comProxy: comProxy,
      semProxy: semProxy,
      naoPode: naoPode,
      novos: novos,
      mudou: !anterior || comProxy !== antes,
      analisados: feitos,
      podeAnalisar: podeAnalisar,
      terminou: terminou,
      podeContinuar: parado,
      acao: terminou && !ocupado && feitos >= comProxy ? "finalizar" :
        (podeAnalisar ? "analisar" : "esperar")
    };
  }

  VIBE.proxyVigia = { decidir: decidir };
})();
