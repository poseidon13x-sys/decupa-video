/* DECUPA.VIDEO v4 — falas-ia.js (Fala 2.0 · F2/F4 do painel)
   VIBE.falasIA: a IA da aba FALAS vista pelo painel.
     - catálogo de modelos e os recomendados (decisão do dono, 25/09);
     - preferência por papel (grosso · forte · juiz) e perfil de limpeza;
     - estimativa de custo ANTES de rodar (pura, em faixa de US$);
     - seletor de modelo (VIBE.ui.modal) e a seção «IA da fala» dos Ajustes;
     - rodarCli: o ÚNICO ponto dos módulos novos da FALAS que chama
       ponte.rodarPython (um processo por vez, recusa com mensagem leiga).

   De onde vem cada coisa (para no primeiro que existir):
     catálogo      PROJECT/ia/catalogo_modelos.json (vivo: brain/ia/catalogo_cli.py
                   atualizar --saida) › BRAIN/ia/catalogo_modelos.json (semente
                   curada) › EMBUTIDO (mínimo, abaixo).
     recomendados  os da semente do brain, sempre (igual ao motor em
                   brain/ia/catalogo.py::carregar) › os do catálogo › EMBUTIDO.
     preferência   mem.config.falasIA.modelos (este projeto) › falas/config.json
                   do motor › .env FALAS_MODELO_GROSSO|FORTE|JUIZ › recomendado.
     perfil        mem.config.falasIA.perfil › falas/config.json › tipo de
                   evento do briefing › «natural».

   Regras da casa: ES5 estrito; nada de markup montado em string (nome, nota e preço do
   catálogo podem ter vindo da API: entram por textContent); estimar e
   argsModelos são puros; o motor sai SEMPRE com código 0 e conta no RESUMO o
   que aconteceu, então rodarCli devolve SEMPRE um envelope
   {ok, estado, motivo, mensagem, saida, custo_usd, tokens, modelos_usados,
   avisos, resumo} — nunca rejeita. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PAPEIS = ["grosso", "forte", "juiz"];
  var PERFIS = ["limpo", "natural", "verbatim"];
  var ENV_MODELO = { grosso: "FALAS_MODELO_GROSSO", forte: "FALAS_MODELO_FORTE", juiz: "FALAS_MODELO_JUIZ" };
  var JUIZ_DESLIGADO = "off";
  var ORDEM_ESFORCOS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
  // dono, 25/09: institucional = limpo (tira toda muleta) · casamento = natural
  var PERFIL_POR_TIPO = { institucional: "limpo", casamento: "natural", formatura: "natural", festa: "natural" };
  var DIAS_EXPIRACAO = 30;         // igual a brain/ia/catalogo.py::DIAS_EXPIRACAO
  var REF_ENTRADA = 6000, REF_SAIDA = 800, REF_RACIOCINIO = 1500;   // catalogo.custo_referencia
  var MSG_OCUPADO = "Tem outro trabalho rodando agora. Quando ele terminar, tente de novo — " +
    "nada foi cancelado nem enfileirado.";
  var MSG_SEM_PONTE = "A IA da fala precisa do painel aberto no Premiere para rodar.";

  // Semente mínima embutida: os ids de brain/ia/catalogo_modelos.json que os
  // recomendados citam, copiados campo a campo. Pino em falas-ia.test.js: se a
  // semente do brain mudar, este bloco muda junto.
  var EMBUTIDO = {
    schema: 1, atualizadoEm: "2026-09-25",
    fonte: "embutido no painel (semente mínima de brain/ia/catalogo_modelos.json)",
    recomendados: {"grosso": "openai/gpt-6-luna", "forte": "anthropic/claude-opus-5.5", "juiz": "typesafe/jev-1.13", "forte_alternativa": "openai/gpt-6-sol", "juiz_reserva": "openai/gpt-6-luna"},
    modelos: [
      {"id": "openai/gpt-6-luna", "nome": "GPT-6 Luna", "papel": ["grosso", "juiz"], "preco_in": 0.1, "preco_out": 0.5, "contexto": 1050000, "estruturado": true, "saida": "texto", "aceita_temperatura": false, "aceita_seed": true, "cache_explicito": false, "raciocinio": {"obrigatorio": false, "esforcos": ["none", "minimal", "low", "medium", "high", "xhigh", "max"], "padrao_decupa": "xhigh"}, "raciocinio_obrigatorio": false, "esforco_padrao": "xhigh", "indice_inteligencia": 37.3, "fonte_indice": "AA v4.3.2 max (low=21)", "nota_pt": "sem benchmark pt do GPT-6; família forte em pt-BR; reasoning.effort xhigh na conversa da FALAS (pedido do dono, 25/09: «em extra alto fica bem bom»); low nos grupos de retake, none nos julgamentos em lote; NÃO aceita temperature; acima de 272k tokens o preço dobra", "atualizadoEm": "2026-09-25"},
      {"id": "anthropic/claude-opus-5.5", "nome": "Claude Opus 5.5", "papel": ["forte"], "preco_in": 4.0, "preco_out": 20.0, "contexto": 1000000, "estruturado": true, "saida": "texto", "aceita_temperatura": false, "aceita_seed": false, "cache_explicito": true, "raciocinio": {"obrigatorio": true, "esforcos": ["low", "medium", "high", "xhigh", "max"], "padrao_decupa": "medium"}, "raciocinio_obrigatorio": true, "esforco_padrao": "medium", "indice_inteligencia": 57.6, "fonte_indice": "AA v4.3.2 max (high=54)", "nota_pt": "topo em pt (família); raciocínio obrigatório (mín. low); cache_control explícito; sem seed", "atualizadoEm": "2026-09-25"},
      {"id": "openai/gpt-6-sol", "nome": "GPT-6 Sol", "papel": ["forte"], "preco_in": 2.0, "preco_out": 10.0, "contexto": 1050000, "estruturado": true, "saida": "texto", "aceita_temperatura": false, "aceita_seed": true, "cache_explicito": false, "raciocinio": {"obrigatorio": false, "esforcos": ["none", "minimal", "low", "medium", "high", "xhigh", "max"], "padrao_decupa": "medium"}, "raciocinio_obrigatorio": false, "esforco_padrao": "medium", "indice_inteligencia": 47.5, "fonte_indice": "AA v4.3.2 max", "nota_pt": "schema nativo; flex pela metade (:floor); alternativa ao Opus no forte", "atualizadoEm": "2026-09-25"},
      {"id": "typesafe/jev-1.13", "nome": "Jev 1.13 (TypeSafe)", "papel": ["juiz"], "preco_in": 0.042, "preco_out": 0, "contexto": 32000, "estruturado": true, "saida": "decisions", "aceita_temperatura": false, "aceita_seed": false, "cache_explicito": false, "raciocinio": {"obrigatorio": false, "esforcos": [], "padrao_decupa": null}, "raciocinio_obrigatorio": false, "esforco_padrao": null, "indice_inteligencia": null, "fonte_indice": "n/a (text->decisions)", "nota_pt": "pt não avaliado (espanhol −3 a −6 pp); instructions/criteria em INGLÊS; state só com o trecho/beat; POST /api/alpha/decisions; reserva = GPT-6 Luna sem raciocínio", "atualizadoEm": "2026-09-25"}
    ]
  };

  // ---------------------------------------------------------------- utilidades
  function ponte() { return VIBE.ponte || null; }
  function fsMod() { return (VIBE.env && VIBE.env.fs) || null; }
  function cfgPasta(chave) {
    var c = VIBE.config || {};
    if (chave === "BRAIN") {
      return String(c.BRAIN || (VIBE.ponte && VIBE.ponte.BRAIN) || (c.PROJECT ? c.PROJECT + "/brain" : ""));
    }
    return String(c.PROJECT || "");
  }
  function juntar() {
    var partes = [], i, s;
    for (i = 0; i < arguments.length; i++) {
      if (arguments[i] === null || arguments[i] === undefined || arguments[i] === "") { continue; }
      s = String(arguments[i]).replace(/\\/g, "/");
      partes.push(i === 0 ? s.replace(/\/+$/, "") : s.replace(/^\/+|\/+$/g, ""));
    }
    return partes.join("/");
  }
  function copiar(v) {
    if (v === undefined) { return undefined; }
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function num(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") { return null; }
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function tem(lista, valor) { return ehLista(lista) && lista.indexOf(valor) >= 0; }
  function terminaCom(texto, fim) {
    texto = String(texto); fim = String(fim);
    return texto.length >= fim.length && texto.slice(texto.length - fim.length) === fim;
  }
  function aparar(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }
  function dois(n) { return n < 10 ? "0" + n : String(n); }
  function hojeIso(hoje) {
    if (typeof hoje === "string" && /^\d{4}-\d{2}-\d{2}/.test(hoje)) { return hoje.slice(0, 10); }
    var d = hoje instanceof Date ? hoje : new Date();
    return d.getFullYear() + "-" + dois(d.getMonth() + 1) + "-" + dois(d.getDate());
  }
  function diaUtc(texto) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(texto || ""));
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  function toast(mensagem, tipo) {
    try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, tipo || "info"); } } catch (e) {}
  }

  function lerTexto(caminho) {
    var fs = fsMod();
    if (!fs || !caminho || !fs.readFileSync) { return null; }
    try {
      if (fs.existsSync && !fs.existsSync(caminho)) { return null; }
      var t = String(fs.readFileSync(caminho, "utf8"));
      return t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t;
    } catch (e) { return null; }
  }
  // null = não existe; {erro} = existe mas não é JSON; senão o objeto
  function lerJson(caminho) {
    var t = lerTexto(caminho);
    if (t === null) { return null; }
    try { return { dado: JSON.parse(t) }; } catch (e) { return { erro: "JSON ilegível" }; }
  }
  function mtime(caminho) {
    var fs = fsMod();
    if (!fs || !fs.statSync || !caminho) { return null; }
    try { return fs.statSync(caminho).mtimeMs; } catch (e) { return -1; }
  }

  // ---------------------------------------------------------------- catálogo
  // Item do catálogo saneado: números coeridos, raciocínio num formato só.
  function sanearModelo(m) {
    if (!m || typeof m !== "object" || !m.id) { return null; }
    var s = copiar(m);
    var rac = m.raciocinio && typeof m.raciocinio === "object" ? m.raciocinio : {};
    var esforcos = (ehLista(rac.esforcos) ? rac.esforcos : []).filter(function (e) {
      return ORDEM_ESFORCOS.indexOf(e) >= 0;
    });
    var obrig = rac.obrigatorio === true || m.raciocinio_obrigatorio === true;
    var padrao = rac.padrao_decupa !== undefined ? rac.padrao_decupa :
      (m.esforco_padrao !== undefined ? m.esforco_padrao : null);
    s.id = String(m.id);
    s.nome = m.nome ? String(m.nome) : s.id;
    s.papel = ehLista(m.papel) ? m.papel.slice() : [];
    s.preco_in = num(m.preco_in);
    s.preco_out = num(m.preco_out);
    s.contexto = num(m.contexto);
    s.estruturado = m.estruturado === true;
    s.saida = m.saida === "decisions" ? "decisions" : "texto";
    s.raciocinio = { obrigatorio: obrig, esforcos: esforcos,
      padrao_decupa: padrao === null || padrao === undefined ? null : String(padrao) };
    s.raciocinio_obrigatorio = obrig;
    s.esforco_padrao = s.raciocinio.padrao_decupa;
    s.indice_inteligencia = num(m.indice_inteligencia);
    s.nota_pt = m.nota_pt ? String(m.nota_pt) : "";
    return s;
  }
  function recomendadosDe(obj) {
    var r = {}, k;
    if (!obj || typeof obj !== "object") { return r; }
    for (k in obj) {
      if (obj.hasOwnProperty(k) && typeof obj[k] === "string" && aparar(obj[k])) { r[k] = aparar(obj[k]); }
    }
    return r;
  }

  // --- espelho de brain/ia/catalogo.py (descartar, de_openrouter, montar):
  // aceita o formato cru de GET /api/v1/models, caso alguém grave a resposta
  // da API direto no arquivo do projeto.
  function precoMilhao(valor) {
    var n = num(valor);
    if (n === null || n < 0) { return null; }
    return Math.round(n * 1e12) / 1e6;
  }
  function expiraLogo(item, hoje) {
    var quando = diaUtc(item.expiration_date), base = diaUtc(hojeIso(hoje));
    if (quando === null || base === null) { return false; }
    return quando <= base + DIAS_EXPIRACAO * 86400000;
  }
  function descartar(item, hoje) {
    var id = String((item && item.id) || ""), precos = (item && item.pricing) || {};
    if (!id || terminaCom(id, ":free") || terminaCom(id, ":batch") || id.indexOf("openrouter/") === 0) {
      return true;
    }
    if ((num(precos.prompt) !== null && num(precos.prompt) < 0) ||
        (num(precos.completion) !== null && num(precos.completion) < 0)) { return true; }
    return expiraLogo(item, hoje);
  }
  function deOpenRouter(item, curado, hoje) {
    curado = curado || {};
    var sp = ehLista(item.supported_parameters) ? item.supported_parameters : [];
    var precos = item.pricing || {}, arq = item.architecture || {}, rac = item.reasoning || {};
    var bench = (item.benchmarks || {}).artificial_analysis || {};
    var decisoes = tem(arq.output_modalities, "decisions");
    var racCurado = curado.raciocinio || {};
    var esforcos = (ehLista(rac.supported_efforts) ? rac.supported_efforts : []).filter(function (e) {
      return ORDEM_ESFORCOS.indexOf(e) >= 0;
    });
    if (!esforcos.length && tem(sp, "reasoning") && !decisoes) {
      esforcos = ehLista(racCurado.esforcos) ? racCurado.esforcos.slice() : [];
    }
    var obrigatorio = rac.mandatory === true;
    var padrao = racCurado.padrao_decupa === undefined ? null : racCurado.padrao_decupa;
    if (padrao === null && esforcos.length) {
      if (obrigatorio) {
        padrao = esforcos.slice().sort(function (a, b) {
          return ORDEM_ESFORCOS.indexOf(a) - ORDEM_ESFORCOS.indexOf(b);
        })[0];
      } else if (tem(esforcos, "none")) { padrao = "none"; }
      else { padrao = tem(esforcos, rac.default_effort) ? rac.default_effort : null; }
    }
    var indice = num(bench.intelligence_index), fonteIndice;
    if (indice === null) {
      indice = num(curado.indice_inteligencia);
      fonteIndice = curado.fonte_indice || (indice === null ? "n/a" : "semente");
    } else { fonteIndice = "openrouter benchmarks.artificial_analysis"; }
    var entrada = {
      id: String(item.id), nome: curado.nome || item.name || String(item.id),
      papel: ehLista(curado.papel) ? curado.papel.slice() : [],
      preco_in: precoMilhao(precos.prompt), preco_out: precoMilhao(precos.completion),
      contexto: item.context_length || (item.top_provider || {}).context_length || null,
      estruturado: decisoes || tem(sp, "structured_outputs"),
      saida: decisoes ? "decisions" : "texto",
      aceita_temperatura: tem(sp, "temperature"), aceita_seed: tem(sp, "seed"),
      cache_explicito: curado.cache_explicito === true || (num(precos.input_cache_write) || 0) > 0,
      raciocinio: { obrigatorio: obrigatorio, esforcos: esforcos, padrao_decupa: padrao },
      raciocinio_obrigatorio: obrigatorio, esforco_padrao: padrao,
      indice_inteligencia: indice, fonte_indice: fonteIndice,
      nota_pt: curado.nota_pt || "", atualizadoEm: hojeIso(hoje)
    };
    if (item.expiration_date) { entrada.expira_em = item.expiration_date; }
    return entrada;
  }
  function montarDeOpenRouter(itens, base, hoje) {
    base = base || EMBUTIDO;
    var curados = {}, ordemCurados = [], vistos = {}, modelos = [];
    (base.modelos || []).forEach(function (m) {
      if (m && m.id && !curados[m.id]) { curados[m.id] = m; ordemCurados.push(m.id); }
    });
    (itens || []).forEach(function (item) {
      if (!item || typeof item !== "object" || descartar(item, hoje)) { return; }
      var id = String(item.id);
      if (vistos[id]) { return; }
      vistos[id] = true;
      modelos.push(deOpenRouter(item, curados[id], hoje));
    });
    ordemCurados.forEach(function (id) {
      if (!vistos[id]) { var e = copiar(curados[id]); e.na_api = false; modelos.push(e); }
    });
    return { schema: base.schema || 1, atualizadoEm: hojeIso(hoje),
      fonte: "openrouter /api/v1/models (structured_outputs + decisions) + semente curada",
      recomendados: copiar(base.recomendados || {}), modelos: modelos };
  }

  // Objeto do catálogo ({modelos}), lista crua da API ({data} ou [..]) ou o
  // recorte de teste ({estruturados, decisoes}) → catálogo saneado, ou null.
  function normalizarCatalogo(obj, base, hoje) {
    var itensApi = null;
    if (ehLista(obj)) { itensApi = obj; }
    else if (obj && typeof obj === "object") {
      if (ehLista(obj.modelos)) {
        var modelos = [], vistos = {};
        obj.modelos.forEach(function (m) {
          var s = sanearModelo(m);
          if (s && !vistos[s.id]) { vistos[s.id] = true; modelos.push(s); }
        });
        if (!modelos.length) { return null; }
        return { schema: num(obj.schema) || 1, atualizadoEm: obj.atualizadoEm ? String(obj.atualizadoEm) : null,
          fonte: obj.fonte ? String(obj.fonte) : "", recomendados: recomendadosDe(obj.recomendados),
          modelos: modelos };
      }
      if (ehLista(obj.data)) { itensApi = obj.data; }
      else if (obj.estruturados || obj.decisoes) {
        itensApi = [].concat(ehLista((obj.estruturados || {}).data) ? obj.estruturados.data : [],
          ehLista((obj.decisoes || {}).data) ? obj.decisoes.data : []);
      }
    }
    if (!itensApi) { return null; }
    return normalizarCatalogo(montarDeOpenRouter(itensApi, base, hoje));
  }

  var _cat = { chave: null, valor: null };
  function caminhosCatalogo() {
    var proj = cfgPasta("PROJECT"), brain = cfgPasta("BRAIN");
    return { projeto: proj ? juntar(proj, "ia", "catalogo_modelos.json") : "",
      brain: brain ? juntar(brain, "ia", "catalogo_modelos.json") : "" };
  }
  // O catálogo em uso (cópia). opts: {forcar, hoje}. Nunca lança.
  function catalogo(opts) {
    opts = opts || {};
    var cam = caminhosCatalogo(), mp = mtime(cam.projeto), mb = mtime(cam.brain);
    var chave = cam.projeto + "@" + mp + "|" + cam.brain + "@" + mb;
    if (!opts.forcar && _cat.valor && _cat.chave === chave && mp !== null && mb !== null) {
      return copiar(_cat.valor);
    }
    var avisos = [], semente = null, escolhido = null, origem = "embutido", arquivo = "";
    var rSem = cam.brain ? lerJson(cam.brain) : null;
    if (rSem && rSem.dado) { semente = normalizarCatalogo(rSem.dado, EMBUTIDO, opts.hoje); }
    if (rSem && !semente) {
      avisos.push("a lista de modelos do motor (brain/ia/catalogo_modelos.json) está ilegível; usei a embutida");
    }
    var rProj = cam.projeto ? lerJson(cam.projeto) : null;
    if (rProj) {
      var vivo = rProj.dado ? normalizarCatalogo(rProj.dado, semente || EMBUTIDO, opts.hoje) : null;
      if (vivo) { escolhido = vivo; origem = "projeto"; arquivo = cam.projeto; }
      else { avisos.push("a lista de modelos atualizada (ia/catalogo_modelos.json) está ilegível; usei a do motor"); }
    }
    if (!escolhido && semente) { escolhido = semente; origem = "brain"; arquivo = cam.brain; }
    if (!escolhido) { escolhido = normalizarCatalogo(EMBUTIDO); origem = "embutido"; arquivo = ""; }
    // recomendados: a semente manda (decisão do dono), com o embutido tapando buraco
    var rec = copiar(EMBUTIDO.recomendados), fontes = [escolhido.recomendados, semente && semente.recomendados];
    fontes.forEach(function (f) {
      var k;
      for (k in (f || {})) { if (f.hasOwnProperty(k)) { rec[k] = f[k]; } }
    });
    escolhido.recomendados = rec;
    escolhido.origem = origem;
    escolhido.arquivo = arquivo;
    escolhido.avisos = avisos;
    _cat = { chave: chave, valor: escolhido };
    return copiar(escolhido);
  }
  function recomendados(cat) { return copiar((cat || catalogo()).recomendados || {}); }

  function achar(id, cat) {
    cat = cat || catalogo();
    var alvo = String(id || ""), base = alvo.indexOf(":") >= 0 ? alvo.split(":")[0] : alvo;
    var reserva = null, i, m, lista = cat.modelos || [];
    if (!alvo) { return null; }
    for (i = 0; i < lista.length; i++) {
      m = lista[i];
      if (!m) { continue; }
      if (m.id === alvo) { return m; }
      if (m.id === base && !reserva) { reserva = m; }
    }
    return reserva;
  }
  function obrigatorio(item) { return !!(item && item.raciocinio && item.raciocinio.obrigatorio); }
  function indiceDe(item) { var n = num(item && item.indice_inteligencia); return n === null ? -1 : n; }
  function custoReferencia(item) {
    var saida = REF_SAIDA + (obrigatorio(item) ? REF_RACIOCINIO : 0);
    var v = (REF_ENTRADA * (num(item.preco_in) || 0) + saida * (num(item.preco_out) || 0)) / 1e3;
    return Math.round(v * 1e4) / 1e4;
  }
  // Mesma regra de brain/ia/catalogo.py::serve_para (vale p/ modelo novo da API).
  function servePara(item, papel) {
    if (!item || typeof item !== "object") { return false; }
    var decisoes = item.saida === "decisions", curado = tem(item.papel, papel);
    var saida = num(item.preco_out);
    if (saida === null) { saida = 99; }
    if (papel === "juiz") {
      if (decisoes) { return true; }
      if (!item.estruturado) { return false; }
      return curado || (saida <= 1.5 && !obrigatorio(item));
    }
    if (decisoes || !item.estruturado) { return false; }
    if (papel === "grosso") { return saida <= 4.0; }
    if (papel === "forte") { return curado || indiceDe(item) >= 40; }
    return true;
  }
  function ordenarPorInteligencia(lista) {
    return lista.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) {
      var d = indiceDe(b.m) - indiceDe(a.m);
      if (d) { return d; }
      d = custoReferencia(a.m) - custoReferencia(b.m);
      return d || (a.i - b.i);
    }).map(function (x) { return x.m; });
  }
  // brain/ia/catalogo.py::filtrar(papel, ordem="inteligencia"), só estruturados
  function filtrar(cat, papel) {
    return ordenarPorInteligencia((cat.modelos || []).filter(function (m) {
      return m && m.id && m.estruturado && (!papel || servePara(m, papel));
    }));
  }
  // brain/ia/catalogo.py::recomendado — recomendado sumido vira o próximo por
  // inteligência, com aviso leigo.
  function recomendadoPara(papel, cat) {
    cat = cat || catalogo();
    var alvo = (cat.recomendados || {})[papel];
    if (alvo && achar(alvo, cat)) { return { id: alvo, aviso: null }; }
    var base = { forte_alternativa: "forte", juiz_reserva: "grosso" }[papel] || papel;
    var cand = filtrar(cat, PAPEIS.indexOf(base) >= 0 ? base : null);
    if (!cand.length) { return { id: alvo || null, aviso: null }; }
    return { id: cand[0].id, aviso: "o modelo recomendado (" + (alvo || "nenhum") +
      ") não está na lista de modelos; usei " + cand[0].id };
  }
  // O que o seletor oferece: texto estruturado p/ grosso e forte; decisões
  // (Jev) p/ o juiz — o motor manda o juiz para /api/alpha/decisions.
  function listaDoSeletor(papel, cat) {
    cat = cat || catalogo();
    return ordenarPorInteligencia((cat.modelos || []).filter(function (m) {
      if (!m || !m.id || m.estruturado !== true) { return false; }
      return papel === "juiz" ? m.saida === "decisions" : m.saida !== "decisions";
    }));
  }
  function nomeCurto(id, cat) {
    if (id === JUIZ_DESLIGADO) { return "sem juiz"; }
    var m = id ? achar(id, cat) : null, nome = m ? String(m.nome || m.id) : String(id || "").split("/").pop();
    nome = aparar(nome.replace(/\s*\([^)]*\)\s*/g, " "));
    nome = nome.replace(/^GPT-\d+(\.\d+)?\s+/i, "").replace(/^Claude\s+/i, "");
    if (/^Jev\b/i.test(nome)) { nome = "Jev"; }
    return nome || String(id || "");
  }

  // ---------------------------------------------------------------- preferência
  function memoria() {
    var p = ponte();
    try { return (p && p.lerMemoria ? p.lerMemoria() : null) || {}; } catch (e) { return {}; }
  }
  function memFalasIA() {
    var c = memoria().config;
    var f = c && typeof c === "object" ? c.falasIA : null;
    return f && typeof f === "object" ? f : {};
  }
  function pastaTrabalho() {
    var p = ponte();
    try { return p && p.pastaTrabalho ? String(p.pastaTrabalho() || "") : ""; } catch (e) { return ""; }
  }
  // falas/config.json do motor (brain/falas/config.py): só o que está gravado
  function configMotor() {
    var pasta = pastaTrabalho();
    var r = pasta ? lerJson(juntar(pasta, "falas", "config.json")) : null;
    return r && r.dado && typeof r.dado === "object" ? r.dado : {};
  }
  // .env do projeto (mesmo formato que ajustes.js grava: NOME=valor)
  function lerEnv() {
    var t = lerTexto(cfgPasta("PROJECT") ? juntar(cfgPasta("PROJECT"), ".env") : "");
    var out = {};
    if (t === null) {
      try { if (VIBE.ajustes && VIBE.ajustes.lerEnv) { return VIBE.ajustes.lerEnv() || {}; } } catch (e) {}
      return out;
    }
    t.split(/\r?\n/).forEach(function (l) {
      var i = l.indexOf("=");
      if (i > 0 && l.charAt(0) !== "#") { out[aparar(l.slice(0, i))] = aparar(l.slice(i + 1)); }
    });
    return out;
  }
  function idValido(papel, id, cat) {
    if (!id) { return false; }
    if (papel === "juiz" && id === JUIZ_DESLIGADO) { return true; }
    return !!achar(id, cat);
  }
  // {grosso, forte, juiz, origem:{papel: projeto|config|env|recomendado},
  //  avisos[]} — cada papel para no primeiro nível com id conhecido.
  function preferencia(opts) {
    opts = opts || {};
    var cat = opts.catalogo || catalogo();
    var mem = (memFalasIA().modelos || {}), motor = (configMotor().modelos || {}), env = lerEnv();
    var out = { origem: {}, avisos: [] };
    PAPEIS.forEach(function (papel) {
      var niveis = [["projeto", mem[papel]], ["config", motor[papel]], ["env", env[ENV_MODELO[papel]]]];
      var i, id;
      for (i = 0; i < niveis.length; i++) {
        id = typeof niveis[i][1] === "string" ? aparar(niveis[i][1]) : "";
        if (!id) { continue; }
        if (idValido(papel, id, cat)) { out[papel] = id; out.origem[papel] = niveis[i][0]; return; }
        out.avisos.push("o modelo " + id + " (" + papel + ") não está na lista de modelos; ignorei");
      }
      var rec = recomendadoPara(papel, cat);
      out[papel] = rec.id;
      out.origem[papel] = "recomendado";
      if (rec.aviso) { out.avisos.push(rec.aviso); }
    });
    return out;
  }

  var _assinantes = [];
  function assinar(fn) {
    if (typeof fn !== "function") { return function () {}; }
    _assinantes.push(fn);
    return function () {
      var i = _assinantes.indexOf(fn);
      if (i >= 0) { _assinantes.splice(i, 1); }
    };
  }
  function avisarMudanca(o) {
    _assinantes.slice().forEach(function (fn) { try { fn(o); } catch (e) {} });
  }
  function salvarFalasIA(patch) {
    var p = ponte();
    if (!p || !p.salvarMemoria) { return { ok: false, motivo: "a memória do projeto não está disponível agora" }; }
    try { p.salvarMemoria({ config: { falasIA: patch } }); }
    catch (e) { return { ok: false, motivo: String((e && e.message) || e) }; }
    return { ok: true };
  }
  // definir(papel, id) grava a escolha deste projeto (mem.config.falasIA);
  // id null/"" = volta a seguir o recomendado. definir("perfil", p) também vale.
  function definir(papel, id) {
    if (papel === "perfil") { return definirPerfil(id); }
    if (PAPEIS.indexOf(papel) < 0) { return { ok: false, motivo: "papel desconhecido: " + papel }; }
    var alvo = id === null || id === undefined ? "" : aparar(id);
    if (alvo && !idValido(papel, alvo, catalogo())) {
      return { ok: false, motivo: "esse modelo não está na lista de modelos" };
    }
    var modelos = {};
    modelos[papel] = alvo || null;
    var r = salvarFalasIA({ modelos: modelos });
    if (r.ok) { r.id = alvo || null; avisarMudanca({ papel: papel, id: r.id }); }
    return r;
  }

  // ---------------------------------------------------------------- perfil
  function tipoEvento() {
    try {
      if (VIBE.briefing && VIBE.briefing.ler) {
        var b = VIBE.briefing.ler() || {};
        if (b.tipoEvento) { return String(b.tipoEvento); }
      }
    } catch (e) {}
    var br = memoria().briefing;
    return br && br.tipoEvento ? String(br.tipoEvento) : "";
  }
  // {perfil, origem: projeto|config|briefing|padrao, tipoEvento}
  function perfilDetalhe() {
    var mem = memFalasIA().perfil, motor = configMotor().perfil, tipo = tipoEvento();
    if (PERFIS.indexOf(mem) >= 0) { return { perfil: mem, origem: "projeto", tipoEvento: tipo }; }
    if (PERFIS.indexOf(motor) >= 0) { return { perfil: motor, origem: "config", tipoEvento: tipo }; }
    if (PERFIL_POR_TIPO[tipo]) { return { perfil: PERFIL_POR_TIPO[tipo], origem: "briefing", tipoEvento: tipo }; }
    return { perfil: "natural", origem: "padrao", tipoEvento: tipo };
  }
  function perfil() { return perfilDetalhe().perfil; }
  function definirPerfil(valor) {
    var alvo = valor === null || valor === undefined ? "" : String(valor);
    if (alvo && PERFIS.indexOf(alvo) < 0) { return { ok: false, motivo: "perfil desconhecido: " + alvo }; }
    var r = salvarFalasIA({ perfil: alvo || null });
    if (r.ok) { r.perfil = perfil(); avisarMudanca({ papel: "perfil", id: r.perfil }); }
    return r;
  }

  // ---------------------------------------------------------------- estimativa
  // Régua da estimativa (pura, determinística). Espelha o motor onde ele já
  // tem número: raciocínio = brain/ia/openrouter.py::ORCAMENTO_RACIOCINIO
  // (mín. conta metade do orçamento, máx. conta ele inteiro, como
  // ranquear_falas_cli.estimar); 3,5 caracteres por token (jev.estimar_tokens).
  // O resto é orçamento do painel: instruções + saída esperada por etapa.
  var ORCAMENTO = {
    caracteres_por_token: 3.5,
    tokens_por_unidade: 36,        // linha do digesto «F12|4,2|P1|texto»
    tokens_por_trecho: 110,        // quando só se sabe o nº de trechos
    raciocinio: { none: 0, minimal: 1024, low: 2048, medium: 8192, high: 16384, xhigh: 32768, max: 32768 },
    folga_entrada_max: 1.25,       // o digesto real pode vir maior
    folga_saida_max: 1.5,
    fracao_contexto: 0.8,          // D2: entrada ≤ 80 % do contexto do modelo
    etapas: {
      analisar: { papel: "grosso", instrucoes: 1200, saida: 1500, chamadas: [1, 1] },
      perguntar: { papel: "grosso", instrucoes: 1500, saida: 700, chamadas: [1, 3] },
      montar: { papel: "forte", instrucoes: 2500, saida: 2500, chamadas: [1, 2] },
      juiz: { papel: "juiz", por_item: 370, saida_reserva: 60, blocos: 12 }
    }
  };
  function esforcoEfetivo(item, pedido) {
    if (!item) { return pedido || null; }
    var rac = item.raciocinio || {}, esforcos = ehLista(rac.esforcos) ? rac.esforcos : [];
    if (!esforcos.length) { return null; }
    var alvo = pedido !== undefined && pedido !== null ? pedido : rac.padrao_decupa;
    if (alvo === null || alvo === undefined) { return null; }
    if (tem(esforcos, alvo)) { return alvo; }
    if (ORDEM_ESFORCOS.indexOf(alvo) < 0) { return rac.padrao_decupa || esforcos[0]; }
    var pos = ORDEM_ESFORCOS.indexOf(alvo), melhor = null, dMelhor = 99;
    esforcos.forEach(function (e) {
      var d = Math.abs(ORDEM_ESFORCOS.indexOf(e) - pos);
      if (d < dMelhor || (d === dMelhor && ORDEM_ESFORCOS.indexOf(e) > ORDEM_ESFORCOS.indexOf(melhor))) {
        melhor = e; dMelhor = d;
      }
    });
    return melhor;
  }
  function excedeContexto(tokens, item, orc) {
    orc = orc || ORCAMENTO;
    var ctx = num(item && item.contexto);
    if (ctx === null || ctx <= 0) { return false; }
    return (num(tokens) || 0) > ctx * orc.fracao_contexto;
  }
  function usd(item, entrada, saida) {
    return ((entrada || 0) * (num(item.preco_in) || 0) + (saida || 0) * (num(item.preco_out) || 0)) / 1e6;
  }
  function arred(v) { return Math.round(v * 1e6) / 1e6; }
  function tokensDoMaterial(plano, orc) {
    var m = (plano && plano.material) || plano || {};
    var t = num(m.tokens_digesto);
    if (t !== null && t > 0) { return Math.ceil(t); }
    var car = num(m.caracteres);
    if (car !== null && car > 0) { return Math.ceil(car / orc.caracteres_por_token); }
    var u = num(m.unidades);
    if (u !== null && u > 0) { return Math.ceil(u * orc.tokens_por_unidade); }
    var tr = num(m.trechos);
    return tr !== null && tr > 0 ? Math.ceil(tr * orc.tokens_por_trecho) : 0;
  }
  // estimar(plano, catalogo[, orcamento]) — puro. plano: {modelos{grosso,
  // forte, juiz}, material|próprio plano: {tokens_digesto | caracteres |
  // unidades | trechos}, etapas?[analisar|perguntar|montar|juiz], versoes?,
  // blocos_estimados?}. Devolve a faixa em US$ por etapa e no total.
  function estimar(plano, cat, orc) {
    plano = plano || {};
    orc = orc || ORCAMENTO;
    cat = cat && cat.modelos ? cat : normalizarCatalogo(EMBUTIDO);
    var rec = cat.recomendados || EMBUTIDO.recomendados, modelos = plano.modelos || {};
    var digesto = tokensDoMaterial(plano, orc), versoes = Math.max(1, Math.floor(num(plano.versoes) || 1));
    var juizId = modelos.juiz || rec.juiz;
    var etapas = ehLista(plano.etapas) ? plano.etapas.slice() : ["analisar", "perguntar", "montar", "juiz"];
    if (juizId === JUIZ_DESLIGADO) { etapas = etapas.filter(function (e) { return e !== "juiz"; }); }
    var out = { ok: true, min_usd: 0, max_usd: 0, etapas: [], por_papel: {}, tokens_digesto: digesto,
      excedeContexto: false, completo: true, avisos: [] };
    etapas.forEach(function (nome) {
      var def = orc.etapas[nome];
      if (!def) { return; }
      var id = modelos[def.papel] || rec[def.papel], item = id ? achar(id, cat) : null;
      var linha = { etapa: nome, papel: def.papel, modelo: id || null, esforco: null, chamadas: null,
        tokens: null, min_usd: null, max_usd: null, contexto: item ? num(item.contexto) : null,
        excedeContexto: false, desconhecido: !item };
      if (!item) {
        out.completo = false;
        out.avisos.push("não sei o preço do modelo " + (id || "(nenhum)") + "; a estimativa ficou sem a etapa «" + nome + "»");
        out.etapas.push(linha);
        return;
      }
      var cMin, cMax, ent, sai, racMin, racMax, esforco;
      if (nome === "juiz") {
        var itens = Math.max(1, Math.floor(num(plano.blocos_estimados) || def.blocos));
        itens = (itens + Math.max(0, itens - 1)) * versoes;        // blocos + emendas
        var decisoes = item.saida === "decisions";
        esforco = decisoes ? null : esforcoEfetivo(item, "none");  // reserva: Luna sem raciocínio
        cMin = cMax = itens;
        ent = def.por_item;
        sai = decisoes ? 0 : def.saida_reserva;
        linha.excedeContexto = excedeContexto(ent, item, orc);
      } else {
        esforco = esforcoEfetivo(item, null);
        cMin = def.chamadas[0] * (nome === "montar" ? versoes : 1);
        cMax = def.chamadas[1] * (nome === "montar" ? versoes : 1);
        ent = digesto + def.instrucoes;
        sai = def.saida;
        linha.excedeContexto = excedeContexto(ent, item, orc);
      }
      var orcRac = esforco ? (orc.raciocinio[esforco] || 0) : 0;
      racMin = Math.floor(orcRac / 2);
      racMax = orcRac;
      linha.esforco = esforco;
      linha.chamadas = { min: cMin, max: cMax };
      linha.tokens = { entrada: ent, saida: sai, raciocinio_min: racMin, raciocinio_max: racMax };
      linha.min_usd = arred(cMin * usd(item, ent, sai + racMin));
      linha.max_usd = arred(cMax * usd(item, Math.ceil(ent * orc.folga_entrada_max),
        Math.ceil(sai * orc.folga_saida_max) + racMax));
      if (linha.excedeContexto) {
        out.excedeContexto = true;
        out.avisos.push("o material é grande demais para " + nomeCurto(id, cat) + " na etapa «" + nome + "»");
      }
      out.min_usd += linha.min_usd;
      out.max_usd += linha.max_usd;
      var pp = out.por_papel[def.papel] = out.por_papel[def.papel] || { modelo: id, min_usd: 0, max_usd: 0, pct: 0 };
      pp.min_usd = arred(pp.min_usd + linha.min_usd);
      pp.max_usd = arred(pp.max_usd + linha.max_usd);
      out.etapas.push(linha);
    });
    out.min_usd = arred(out.min_usd);
    out.max_usd = arred(out.max_usd);
    var k, total = out.min_usd + out.max_usd;
    for (k in out.por_papel) {
      if (out.por_papel.hasOwnProperty(k)) {
        out.por_papel[k].pct = total > 0 ? Math.round(100 * (out.por_papel[k].min_usd + out.por_papel[k].max_usd) / total) : 0;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- preço (pt-BR)
  function milhar(inteiro) { return String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  function decimalBr(v, casas) {
    var s = Number(v).toFixed(casas), partes = s.split(".");
    return milhar(partes[0]) + (partes.length > 1 ? "," + partes[1] : "");
  }
  // formatarPreco(0.031) → «US$ 0,03»; {aprox:true} → «~US$ 0,03»; menos de
  // meio centavo (e mais que zero) → «< US$ 0,01»; sem número → «—».
  function formatarPreco(v, opts) {
    opts = opts || {};
    var n = num(v);
    if (n === null) { return "—"; }
    var casas = typeof opts.casas === "number" ? opts.casas : 2;
    if (n > 0 && n < 0.5 * Math.pow(10, -casas)) { return "< US$ " + decimalBr(Math.pow(10, -casas), casas); }
    return (opts.aprox ? "~" : "") + "US$ " + decimalBr(n, casas);
  }
  // formatarFaixa(0.02, 0.04) → «~US$ 0,02–0,04» (ou um valor só, se iguais)
  function formatarFaixa(min, max) {
    var a = num(min), b = num(max);
    if (a === null && b === null) { return "—"; }
    if (a === null) { a = b; }
    if (b === null) { b = a; }
    if (b < 0.005) { return formatarPreco(b); }
    var ta = decimalBr(a < 0.005 ? 0.01 : a, 2), tb = decimalBr(b, 2);
    return "~US$ " + (ta === tb ? tb : ta + "–" + tb);
  }
  // preço de tabela por 1M tokens: «US$ 0,10 / 0,50 por 1M»
  function precoPorMilhao(item) {
    if (!item) { return "—"; }
    function um(v) {
      var n = num(v);
      if (n === null) { return "?"; }
      return n > 0 && n < 0.1 ? decimalBr(n, 3) : decimalBr(n, 2);
    }
    return "US$ " + um(item.preco_in) + " / " + um(item.preco_out) + " por 1M";
  }

  // ---------------------------------------------------------------- args p/ o motor
  // argsModelos(pref) → ["--modelo-grosso", g, "--modelo-forte", f, "--juiz", j]
  // (puro; papel sem id fica de fora e o motor usa o padrão dele).
  function argsModelos(pref, opts) {
    pref = pref || {};
    opts = opts || {};
    var args = [];
    if (pref.grosso) { args.push("--modelo-grosso", String(pref.grosso)); }
    if (pref.forte) { args.push("--modelo-forte", String(pref.forte)); }
    if (pref.juiz) { args.push("--juiz", String(pref.juiz)); }
    if (opts.perfil && PERFIS.indexOf(opts.perfil) >= 0) { args.push("--perfil", String(opts.perfil)); }
    return args;
  }
  // «Luna · Opus 5.5 · Jev» (o chip «modelos:» da conversa)
  function rotuloModelos(pref, cat) {
    cat = cat || catalogo();
    pref = pref || preferencia({ catalogo: cat });
    return PAPEIS.map(function (p) { return nomeCurto(pref[p], cat); }).join(" · ");
  }

  // ---------------------------------------------------------------- DOM (só textContent)
  var ROTULO_PAPEL = { grosso: "Rascunho", forte: "Montagem", juiz: "Juiz" };
  var AJUDA_PAPEL = {
    grosso: "lê todas as falas, agrupa por tema e faz as perguntas",
    forte: "escolhe e ordena as falas de cada proposta",
    juiz: "confere se cada fala se sustenta sozinha e se as emendas fazem sentido"
  };
  var ROTULO_PERFIL = { limpo: "Limpo", natural: "Natural", verbatim: "Como foi dito" };
  var AJUDA_PERFIL = {
    limpo: "tira toda muleta, repetição e gagueira (bom para institucional)",
    natural: "tira gagueira e repetição, mantém o jeito de falar",
    verbatim: "não tira nada: a fala fica como foi dita"
  };
  var ORIGEM_LEIGA = { projeto: "escolhido neste projeto", config: "escolhido nos ajustes da fala",
    env: "vem do .env", recomendado: "recomendado", briefing: "pelo tipo de evento", padrao: "padrão" };
  var TEXTO_PRIVACIDADE = "Privacidade: o texto dos candidatos vai para a OpenRouter com coleta de " +
    "dados recusada; nenhum áudio sai.";
  var CSS = [
    ".tkf2-ia-ajustes{display:grid;gap:6px;margin:6px 0 12px}",
    ".tkf2-ia-linha{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--linha2);border-radius:8px}",
    ".tkf2-ia-papel{min-width:72px;font-weight:700;color:var(--txt)}",
    ".tkf2-ia-nome{flex:1 1 auto;min-width:0;color:var(--txt)}",
    ".tkf2-ia-mut{font-size:10px;color:var(--mut)}",
    ".tkf2-ia-preco{font-family:var(--mono);font-size:10px;color:var(--mut);white-space:nowrap}",
    ".tkf2-ia-tag{display:inline-block;margin:0 0 0 4px;padding:0 6px;border:1px solid var(--linha2);border-radius:999px;font-size:9px;font-weight:500;line-height:1.5;color:var(--mut);white-space:nowrap}",
    ".tkf2-ia-tag-obrig{border-color:rgba(var(--rgb-tea),.5);color:var(--cor-tea2)}",
    ".tkf2-ia-perfis{display:inline-flex;gap:4px;flex-wrap:wrap}",
    ".tkf2-ia-perfis .btn[aria-pressed=true]{border-color:var(--cor-tea);color:var(--cor-tea2)}",
    /* seletor de modelo (25/09: «UI de selecionar modelo tá mt bugada» — o CSS nem era
       injetado ao abrir pela FALAS e o .btn genérico, inline-flex centrado com margem,
       espalhava nome/preço/nota em 3 colunas estreitas): lista compacta com rolagem, uma
       linha por modelo (nome + selos | preço por 1M) e uma sublinha (índice · custo neste
       material); a nota longa fica no title. Seletor .btn.tkf2-ia-opcao ganha do .btn. */
    ".tkf2-ia-seletor{display:grid;gap:6px;max-height:min(62vh,540px);overflow:auto;padding-right:2px}",
    ".tkf2-ia-seletor .tkf2-ia-mut{line-height:1.4}",
    ".btn.tkf2-ia-opcao{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:center;justify-content:stretch;justify-items:start;width:100%;min-height:0;margin:0;padding:7px 9px;border:1px solid var(--linha2);border-radius:8px;background:transparent;color:var(--txt);font-weight:500;font-size:11.5px;line-height:1.35;text-align:left;white-space:normal;cursor:pointer}",
    ".btn.tkf2-ia-opcao:hover{background:rgba(255,255,255,.05)}",
    ".btn.tkf2-ia-opcao[aria-pressed=true]{border-color:var(--cor-tea);background:rgba(var(--rgb-tea),.07)}",
    ".btn.tkf2-ia-opcao[aria-pressed=true] .tkf2-ia-opcao-nome{color:var(--cor-tea2)}",
    ".btn.tkf2-ia-opcao>:only-child{grid-column:1 / -1}",
    ".tkf2-ia-opcao-nome{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;font-weight:700;color:var(--txt-tit)}",
    ".tkf2-ia-opcao-nome .tkf2-ia-tag{margin:0}",
    ".tkf2-ia-opcao .tkf2-ia-preco{justify-self:end;text-align:right}",
    ".tkf2-ia-opcao-sub{grid-column:1 / -1;font-family:var(--mono);font-size:10px;color:var(--mut);white-space:normal}"
  ].join("\n");
  function no(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (texto !== undefined && texto !== null && texto !== "") { e.textContent = String(texto); }
    return e;
  }
  // fábrica local: todo botão nasce com o click ligado (feature-contract)
  function botao(rotulo, aoClicar, classe) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn " + (classe || "");
    if (rotulo) { b.textContent = String(rotulo); }
    b.addEventListener("click", function (ev) { if (!b.disabled && aoClicar) { aoClicar(ev); } });
    return b;
  }
  function injetarCss() {
    try {
      if (typeof document === "undefined" || !document.head) { return; }
      if (document.getElementById && document.getElementById("tkf2-ia-css")) { return; }
      var s = document.createElement("style");
      s.id = "tkf2-ia-css";
      s.textContent = CSS;
      document.head.appendChild(s);
    } catch (e) {}
  }
  function tag(texto, extra) { return no("span", "tkf2-ia-tag" + (extra ? " " + extra : ""), texto); }
  function nomeDe(id, cat) {
    if (id === JUIZ_DESLIGADO) { return "sem juiz"; }
    var m = id ? achar(id, cat) : null;
    return m ? String(m.nome || m.id) : String(id || "—");
  }
  /* sublinha da opção: «índice 47,5 · ~US$ 0,08–0,28 neste material» (o preço por
     1M vai na célula da direita, precoPorMilhao) */
  function linhaDetalhe(m, cat, plano, papel) {
    var partes = [];
    partes.push(num(m.indice_inteligencia) === null ? "índice —" :
      "índice " + decimalBr(m.indice_inteligencia, 1));
    if (plano) {
      var modelos = copiar(plano.modelos || {}) || {};
      modelos[papel] = m.id;
      var p2 = copiar(plano);
      p2.modelos = modelos;
      var est = estimar(p2, cat);
      var pp = est.por_papel[papel];
      if (pp) { partes.push(formatarFaixa(pp.min_usd, pp.max_usd) + " neste material"); }
    }
    return partes.join(" · ");
  }

  // ---------------------------------------------------------------- seletor
  // abrirSeletor(papel, aoEscolher[, {plano}]) — modal com os modelos
  // estruturados do papel, do mais inteligente para o menos. Escolher grava a
  // preferência (definir) e chama aoEscolher(id, item). Devolve o handle do
  // modal (ou null sem VIBE.ui.modal).
  function abrirSeletor(papel, aoEscolher, opts) {
    opts = opts || {};
    if (PAPEIS.indexOf(papel) < 0) { return null; }
    if (!VIBE.ui || !VIBE.ui.modal) { toast("A lista de modelos não abriu agora.", "erro"); return null; }
    injetarCss();   // aberto pela FALAS antes de qualquer Ajustes, o CSS ainda não existia
    var cat = catalogo(), pref = preferencia({ catalogo: cat }), atual = pref[papel];
    var rec = cat.recomendados || {}, lista = listaDoSeletor(papel, cat), handle = null;
    var corpo = no("div", "tkf2-ia-seletor");
    corpo.appendChild(no("div", "tkf2-ia-mut", ROTULO_PAPEL[papel] + ": " + AJUDA_PAPEL[papel] + "."));
    if (papel === "juiz" && rec.juiz_reserva) {
      corpo.appendChild(no("div", "tkf2-ia-mut tkf2-ia-reserva", "reserva: " + nomeDe(rec.juiz_reserva, cat) +
        " (sem raciocínio), se o juiz não responder"));
    }
    function escolher(id) {
      var r = definir(papel, id);
      if (!r.ok) { toast("Não consegui guardar a escolha: " + r.motivo, "erro"); return; }
      var feito = function () { if (aoEscolher) { aoEscolher(id, id === JUIZ_DESLIGADO ? null : achar(id, cat)); } };
      if (handle && handle.escolher) { handle.escolher(feito); } else { feito(); }
    }
    function opcao(m) {
      var b = botao("", function () { escolher(m.id); }, "tkf2-ia-opcao");
      b.setAttribute("aria-pressed", m.id === atual ? "true" : "false");
      b.setAttribute("data-modelo", m.id);
      var cab = no("span", "tkf2-ia-opcao-nome", String(m.nome || m.id));
      if (m.id === rec[papel]) { cab.appendChild(tag("recomendado")); }
      if (papel === "forte" && m.id === rec.forte_alternativa) { cab.appendChild(tag("alternativa")); }
      if (m.id === atual) { cab.appendChild(tag("em uso")); }
      if (obrigatorio(m)) { cab.appendChild(tag("raciocínio obrigatório", "tkf2-ia-tag-obrig")); }
      if (m.nota_pt) { b.title = String(m.nota_pt); }   // a nota longa só no tooltip
      b.appendChild(cab);
      b.appendChild(no("span", "tkf2-ia-preco", precoPorMilhao(m)));
      b.appendChild(no("span", "tkf2-ia-opcao-sub", linhaDetalhe(m, cat, opts.plano || null, papel)));
      return b;
    }
    lista.forEach(function (m) { corpo.appendChild(opcao(m)); });
    if (!lista.length) { corpo.appendChild(no("div", "tkf2-ia-mut", "Nenhum modelo disponível para este papel.")); }
    if (papel === "juiz") {
      var off = botao("sem juiz — mais barato, sem conferir as emendas", function () { escolher(JUIZ_DESLIGADO); },
        "tkf2-ia-opcao");
      off.setAttribute("aria-pressed", atual === JUIZ_DESLIGADO ? "true" : "false");
      off.setAttribute("data-modelo", JUIZ_DESLIGADO);
      corpo.appendChild(off);
    }
    handle = VIBE.ui.modal({ titulo: "Modelo da IA — " + ROTULO_PAPEL[papel], corpoEl: corpo, familia: "tea",
      ok: "fechar", cancelar: false, unico: "falasIA.seletor" });
    try {   // a caixa padrão tem 320 px; a lista de modelos precisa de mais
      var caixa = corpo.parentNode && corpo.parentNode.parentNode;
      if (caixa && caixa.style && (" " + caixa.className + " ").indexOf(" modal ") >= 0) { caixa.style.maxWidth = "460px"; }
    } catch (eCaixa) {}
    return handle || null;
  }

  // ---------------------------------------------------------------- Ajustes › IA da fala
  var _ajustesVivo = null;
  function renderAjustes(host) {
    if (!host || !host.appendChild) { return null; }
    injetarCss();
    if (_ajustesVivo && _ajustesVivo.desmontar) { _ajustesVivo.desmontar(); }
    var sec = no("div", "tkf2-ia-ajustes");
    var cab = no("div", "ajt-sec");
    cab.appendChild(no("span", null, "IA da fala"));
    cab.appendChild(no("span", "ajt-line"));
    sec.appendChild(cab);
    var corpo = no("div", "tkf2-ia-corpo");
    sec.appendChild(corpo);
    function linhaModelo(papel, pref, cat) {
      var id = pref[papel], m = id && id !== JUIZ_DESLIGADO ? achar(id, cat) : null;
      var linha = no("div", "tkf2-ia-linha");
      linha.setAttribute("data-papel", papel);
      linha.appendChild(no("span", "tkf2-ia-papel", ROTULO_PAPEL[papel]));
      var nome = no("span", "tkf2-ia-nome", nomeDe(id, cat));
      if (m && obrigatorio(m)) { nome.appendChild(tag("raciocínio obrigatório", "tkf2-ia-tag-obrig")); }
      nome.appendChild(tag(ORIGEM_LEIGA[pref.origem[papel]] || ""));
      linha.appendChild(nome);
      if (m) { linha.appendChild(no("span", "tkf2-ia-preco", precoPorMilhao(m))); }
      linha.appendChild(botao("trocar", function () { abrirSeletor(papel, function () { pintar(); }); }, "sec mini"));
      return linha;
    }
    function aoPerfil(p) {
      return function () {
        var r = definirPerfil(p);
        if (!r.ok) { toast("Não consegui guardar o perfil: " + r.motivo, "erro"); }
        pintar();
      };
    }
    function pintar() {
      var cat = catalogo(), pref = preferencia({ catalogo: cat }), pd = perfilDetalhe();
      corpo.textContent = "";
      PAPEIS.forEach(function (papel) { corpo.appendChild(linhaModelo(papel, pref, cat)); });
      var lp = no("div", "tkf2-ia-linha");
      lp.setAttribute("data-papel", "perfil");
      lp.appendChild(no("span", "tkf2-ia-papel", "Limpeza"));
      var grupo = no("span", "tkf2-ia-perfis");
      PERFIS.forEach(function (p) {
        var b = botao(ROTULO_PERFIL[p], aoPerfil(p), "sec mini");
        b.setAttribute("aria-pressed", pd.perfil === p ? "true" : "false");
        b.setAttribute("data-perfil", p);
        b.setAttribute("title", AJUDA_PERFIL[p]);
        grupo.appendChild(b);
      });
      lp.appendChild(grupo);
      lp.appendChild(no("span", "tkf2-ia-mut", AJUDA_PERFIL[pd.perfil] + " · " + (ORIGEM_LEIGA[pd.origem] || "")));
      corpo.appendChild(lp);
      corpo.appendChild(no("div", "ajt-help tkf2-ia-privacidade", TEXTO_PRIVACIDADE));
      var fonte = { projeto: "atualizada neste projeto", brain: "a do motor", embutido: "a embutida no painel" }[cat.origem] || "";
      corpo.appendChild(no("div", "ajt-help tkf2-ia-fonte", "Lista de modelos: " + fonte +
        (cat.atualizadoEm ? " (" + cat.atualizadoEm + ")" : "") + "."));
      (cat.avisos || []).concat(pref.avisos || []).forEach(function (a) {
        corpo.appendChild(no("div", "ajt-help tkf2-ia-aviso", a));
      });
    }
    host.appendChild(sec);
    pintar();
    var desassinar = assinar(function () {
      if (sec.isConnected === false) { desassinar(); return; }
      pintar();
    });
    _ajustesVivo = { el: sec, pintar: pintar, desmontar: desassinar };
    return _ajustesVivo;
  }

  // ---------------------------------------------------------------- rodarCli
  // O motor da fala sai SEMPRE com código 0 e conta no RESUMO o que houve.
  var MENSAGEM_ESTADO = {
    pronto: "",
    sem_chave: "Falta a chave da OpenRouter em Ajustes › Chaves de IA.",
    sem_trechos: "Não achei falas para trabalhar neste material.",
    modelo_indisponivel: "O modelo escolhido não está disponível agora. Troque em «modelos» e tente de novo.",
    contexto_excedido: "O material é grande demais para este modelo. Escolha um modelo com mais memória ou use menos falas.",
    sem_credito: "Acabou o crédito da OpenRouter. Recarregue a conta e tente de novo.",
    json_invalido: "A IA respondeu fora do formato combinado. Tente de novo ou troque o modelo.",
    cancelado: "Cancelado. Nada foi mudado.",
    falhou: "A IA não respondeu desta vez. Tente de novo em instantes."
  };
  var _rodando = false;
  function envelope(estado, motivo, extra) {
    var e = { ok: estado === "pronto", estado: estado, motivo: motivo || "",
      mensagem: MENSAGEM_ESTADO[estado] !== undefined ? MENSAGEM_ESTADO[estado] : (motivo || ""),
      saida: "", custo_usd: 0, tokens: { entrada: 0, saida: 0, raciocinio: 0 },
      modelos_usados: {}, avisos: [], resumo: null };
    var k;
    for (k in (extra || {})) { if (extra.hasOwnProperty(k)) { e[k] = extra[k]; } }
    if (estado === "falhou" && motivo && !e.mensagem) { e.mensagem = motivo; }
    return e;
  }
  function deResumo(resumo, avisosPonte) {
    var bruto = String(resumo.estado || (resumo.ok ? "pronto" : "falhou")).replace(/-/g, "_");
    var estado = MENSAGEM_ESTADO[bruto] !== undefined ? bruto : (resumo.ok ? "pronto" : "falhou");
    var tk = resumo.tokens || {};
    var e = envelope(estado, resumo.motivo ? String(resumo.motivo) : "", {
      saida: resumo.saida ? String(resumo.saida) : "",
      custo_usd: num(resumo.custo_usd) || 0,
      tokens: { entrada: num(tk.entrada) || 0, saida: num(tk.saida) || 0, raciocinio: num(tk.raciocinio) || 0 },
      modelos_usados: resumo.modelos_usados && typeof resumo.modelos_usados === "object" ? copiar(resumo.modelos_usados) : {},
      avisos: (ehLista(resumo.avisos) ? resumo.avisos.slice() : []).concat(avisosPonte || []),
      resumo: resumo
    });
    // Contrato do narrativa_cli: ok:true com estado ≠ «pronto» = o arquivo FOI
    // gravado, mas uma etapa da IA saiu pela reserva (estado/motivo dizem qual).
    // ok:false = nada gravado. Só os estados que o painel fabrica ficam ok:false.
    e.ok = resumo.ok === true || estado === "pronto";
    if (bruto !== estado) { e.estado_motor = bruto; }
    if (estado === "falhou" && e.motivo) { e.mensagem = MENSAGEM_ESTADO.falhou + " (" + e.motivo + ")"; }
    return e;
  }
  function caminhoScript(script) {
    var s = String(script || "").replace(/\\/g, "/");
    if (/^[A-Za-z]:\//.test(s) || s.charAt(0) === "/") { return s; }
    var brain = cfgPasta("BRAIN");
    return brain ? juntar(brain, s) : s;
  }
  // rodarCli(script, args, aoLinha, opts) → Promise<envelope>, nunca rejeita.
  //   script: caminho absoluto ou relativo ao BRAIN; o chamador escreve o
  //           literal do .py colado na palavra BRAIN (o inventário do runtime
  //           acha o entrypoint assim).
  //   aoLinha: fn(k, n, etapa) para o PROGRESS, ou {TAG: fn} para linhas
  //           «TAG {json}» (vai como opts.aoLinha da ponte).
  //   opts: {mock (modo dev da ponte), silencioso (sem toast de ocupado)}.
  // Um processo por vez: com a ponte ocupada, recusa com mensagem leiga
  // (estado «ocupado») e não enfileira nada.
  function rodarCli(script, args, aoLinha, opts) {
    opts = opts || {};
    var p = ponte();
    if (!p || typeof p.rodarPython !== "function") {
      return Promise.resolve(envelope("sem_ponte", MSG_SEM_PONTE, { mensagem: MSG_SEM_PONTE }));
    }
    var ocupado = _rodando;
    try { ocupado = ocupado || !!(p.ocupado && p.ocupado()); } catch (e) {}
    if (ocupado) {
      if (!opts.silencioso) { toast(MSG_OCUPADO, "info"); }
      return Promise.resolve(envelope("ocupado", MSG_OCUPADO, { mensagem: MSG_OCUPADO }));
    }
    var progresso = typeof aoLinha === "function" ? aoLinha : null;
    var tags = aoLinha && typeof aoLinha === "object" ? aoLinha : null;
    var lista = (ehLista(args) ? args : []).map(function (a) { return String(a); });
    var opP = {};
    if (opts.mock) { opP.mock = opts.mock; }
    if (tags) { opP.aoLinha = tags; }
    _rodando = true;
    var promessa;
    try {
      promessa = Promise.resolve(p.rodarPython(caminhoScript(script), lista, function (k, n, etapa) {
        if (progresso) { try { progresso(k, n, etapa || ""); } catch (e) {} }
      }, opP));
    } catch (eSync) { promessa = Promise.reject(eSync); }
    return promessa.then(function (ex) {
      _rodando = false;
      var resumo = ex && ex.resumo;
      if (!resumo || typeof resumo !== "object") {
        return envelope("falhou", "o motor terminou sem dizer o resultado", { avisos: (ex && ex.avisos) || [] });
      }
      return deResumo(resumo, (ex && ex.avisos) || []);
    }, function (erro) {
      _rodando = false;
      if (erro === p.CANCELADO || erro === "__vibe_cancelado__") { return envelope("cancelado", ""); }
      var msg = String((erro && erro.message) || erro || "");
      if (/processamento em andamento|cancelamento terminar|trabalho antigo terminou/i.test(msg)) {
        if (!opts.silencioso) { toast(MSG_OCUPADO, "info"); }
        return envelope("ocupado", msg, { mensagem: MSG_OCUPADO });
      }
      return envelope("falhou", msg || "erro desconhecido");
    });
  }
  function rodando() { return _rodando; }

  // ---------------------------------------------------------------- API
  VIBE.falasIA = {
    PAPEIS: PAPEIS.slice(), PERFIS: PERFIS.slice(), JUIZ_DESLIGADO: JUIZ_DESLIGADO,
    ORCAMENTO: ORCAMENTO, TEXTO_PRIVACIDADE: TEXTO_PRIVACIDADE,
    catalogo: catalogo, recomendados: recomendados, recomendadoPara: recomendadoPara,
    achar: function (id, cat) { return copiar(achar(id, cat)) || null; },
    listaDoSeletor: function (papel, cat) { return copiar(listaDoSeletor(papel, cat)); },
    filtrar: function (cat, papel) { return copiar(filtrar(cat || catalogo(), papel)); },
    servePara: servePara, nomeCurto: nomeCurto, rotuloModelos: rotuloModelos,
    preferencia: preferencia, definir: definir, assinar: assinar,
    perfil: perfil, perfilDetalhe: perfilDetalhe, definirPerfil: definirPerfil,
    estimar: estimar, excedeContexto: excedeContexto, esforcoEfetivo: esforcoEfetivo,
    formatarPreco: formatarPreco, formatarFaixa: formatarFaixa, precoPorMilhao: precoPorMilhao,
    argsModelos: argsModelos,
    abrirSeletor: abrirSeletor, renderAjustes: renderAjustes,
    rodarCli: rodarCli, rodando: rodando,
    embutido: function () { return copiar(EMBUTIDO); },
    _normalizarCatalogo: normalizarCatalogo, _montarDeOpenRouter: montarDeOpenRouter
  };
})();
