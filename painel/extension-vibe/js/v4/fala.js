/* DECUPA.VIDEO v4 — fala.js
   Núcleo puro da FALA (hoje a etapa 6 «Fala» da aba Produzir; antes do cutover
   F6 ela era a sub-aba Montar ▸ Fala). O manifesto continua sendo produzido pelo
   pipeline existente; esta camada só deixa de esconder as falas que a IA não
   colocou no ouro e organiza a escolha manual do editor. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function texto(v) { return String(v == null ? "" : v); }
  function caminho(v) { return texto(v).replace(/\\/g, "/"); }
  function basename(v) {
    var partes = caminho(v).split("/");
    return partes[partes.length - 1] || "arquivo sem nome";
  }
  function baseSemExt(v) { return basename(v).replace(/\.[^.]+$/, ""); }
  function normalizar(v) {
    var s = texto(v).toLowerCase();
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    return s;
  }
  function numero(v, padrao) {
    var n = Number(v);
    return isFinite(n) ? n : (padrao || 0);
  }
  function copiar(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  /* FNV-1a 32 bits sobre as unidades UTF-16 — espelhado em brain/falas/ids.py
     (paridade pinada por brain/tests/casos_id_trecho_fala.json). */
  function fnv1a32(v) {
    var s = texto(v), h = 2166136261, i;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    return (h >>> 0).toString(16);
  }
  function hash(v) { return fnv1a32(caminho(v).toLowerCase()); }

  /* Identidade estável do trecho (spec FALAS §4.2): conteúdo, não posição.
     normalizarTexto = minúsculas, sem acento (NFD), só [a-z0-9] e espaço simples;
     fonteId = fnv da fonte normalizada como acervo_selecao.normalizar_fonte. */
  function normalizarTexto(v) {
    var s = texto(v).toLowerCase();
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    return s.replace(/[^a-z0-9]+/g, " ").replace(/^\s+|\s+$/g, "");
  }
  function normalizarFonte(v) {
    var s = texto(v).replace(/^\s+|\s+$/g, "").replace(/\\/g, "/");
    while (s.indexOf("//") >= 0 && s.indexOf("//") !== 0) { s = s.replace(/\/\//g, "/"); }
    return s.toLowerCase();
  }
  function fonteId(original) { return fnv1a32(normalizarFonte(original)); }
  function hashTexto(v) { return fnv1a32(normalizarTexto(v)); }
  function idDoTrecho(fonte, t, ordinal) {
    return texto(fonte) + "." + hashTexto(t) + "." + (numero(ordinal, 0) | 0);
  }
  function fonteDoId(id) { return texto(id).split(".")[0]; }
  /* ids na ORDEM dos takes; mesmo texto na mesma fonte ganha .0/.1 pela ordem de in */
  function idsDosTakes(takes, fontePorSrc) {
    takes = takes || []; fontePorSrc = fontePorSrc || {};
    var ordem = [], i, vistos = {}, ids = [], t, base, n;
    for (i = 0; i < takes.length; i++) { ordem.push(i); ids.push(""); }
    ordem.sort(function (a, b) {
      var d = numero((takes[a] || {})["in"], 0) - numero((takes[b] || {})["in"], 0);
      return d || (a - b);
    });
    for (i = 0; i < ordem.length; i++) {
      t = takes[ordem[i]] || {};
      base = texto(fontePorSrc[texto(t.src)] || "") + "." + hashTexto(t.texto || "");
      n = vistos[base] || 0; vistos[base] = n + 1;
      ids[ordem[i]] = base + "." + n;
    }
    return ids;
  }

  function identidadesDeArquivos(arquivos) {
    var porBase = {}, out = {}, i, p, b, partes;
    for (i = 0; i < (arquivos || []).length; i++) {
      p = caminho(arquivos[i]); b = baseSemExt(p);
      if (!porBase[b]) { porBase[b] = []; }
      porBase[b].push(p);
    }
    for (b in porBase) {
      if (!porBase.hasOwnProperty(b)) { continue; }
      for (i = 0; i < porBase[b].length; i++) {
        p = porBase[b][i]; partes = p.split("/");
        out[p] = porBase[b].length === 1 ? b
          : (partes.length > 1 ? partes[partes.length - 2] + "/" : "") + basename(p);
      }
    }
    return out;
  }

  function mapaPessoas(takes) {
    var porSrc = {}, i, t, src, falante;
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {}; src = texto(t.src || "fonte");
      falante = texto(t.falante || "");
      if (!porSrc[src]) { porSrc[src] = []; }
      if (falante && porSrc[src].indexOf(falante) < 0) { porSrc[src].push(falante); }
    }
    return porSrc;
  }

  function criarEstado(manifesto) {
    /* O estado nunca compartilha objetos com o manifesto lido: editar a tela
       só vira verdade depois da persistência explícita. */
    manifesto = copiar(manifesto || {});
    var originais = manifesto.originais || {}, takes = manifesto.takes || [];
    var pessoas = mapaPessoas(takes), blocos = [], i, t, src, path, ini, fim;
    var falante, indicePessoa, pessoa, pessoaId;
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {}; src = texto(t.src || "fonte");
      path = caminho(t.source_path || originais[src] || src);
      ini = numero(t["in"], 0); fim = numero(t.out, ini);
      falante = texto(t.falante || "");
      indicePessoa = falante && pessoas[src] ? pessoas[src].indexOf(falante) : -1;
      pessoa = indicePessoa >= 0 ? "Pessoa " + (indicePessoa + 1) : "Pessoa não identificada";
      pessoaId = src + "::" + (falante || "nao-identificada");
      blocos.push({
        id: src + "::" + i + "::" + ini.toFixed(3) + "::" + fim.toFixed(3),
        /* Índice ORIGINAL do take; filtro e grupo não podem renumerá-lo. */
        iTake: i,
        src: src, path: path, arquivo: basename(path),
        "in": ini, out: fim, duracao: Math.max(0, fim - ini),
        texto: texto(t.texto || "").replace(/^\s+|\s+$/g, ""),
        palavras: copiar(t.palavras || []), pausas: copiar(t.pausas || []),
        midia: tipoDeMidia(path, manifesto.midias || {}, src),
        pilha: texto(t.pilha || "duvida"),
        sugestaoIA: t.pilha === "ouro", falante: falante,
        pessoa: pessoa, pessoaId: pessoaId,
        audioId: texto(t.audio_id || src),
        previewIn: numero(t.preview_in, ini), previewOut: numero(t.preview_out, fim)
      });
    }
    return {
      manifesto: manifesto, blocos: blocos, escolhidos: [], padraoIA: false,
      filtro: { busca: "", pessoa: "todas", duracao: "qualquer", ia: false }
    };
  }

  function bateDuracao(bloco, filtro) {
    var d = numero(bloco.duracao, 0);
    if (filtro === "curta") { return d <= 10; }
    if (filtro === "media") { return d > 10 && d <= 30; }
    if (filtro === "longa") { return d > 30; }
    return true;
  }

  function filtrar(estado) {
    estado = estado || criarEstado({});
    var f = estado.filtro || {}, busca = normalizar(f.busca), out = [], i, b, alvo;
    for (i = 0; i < estado.blocos.length; i++) {
      b = estado.blocos[i];
      if (f.ia === true && !b.sugestaoIA) { continue; }
      if (f.pessoa && f.pessoa !== "todas" && b.pessoaId !== f.pessoa) { continue; }
      if (!bateDuracao(b, f.duracao)) { continue; }
      alvo = normalizar(b.texto + " " + b.arquivo + " " + b.pessoa);
      if (busca && alvo.indexOf(busca) < 0) { continue; }
      out.push(b);
    }
    return out;
  }

  function agrupar(blocos) {
    var mapa = {}, out = [], i, b, chave, grupo;
    for (i = 0; i < (blocos || []).length; i++) {
      b = blocos[i]; chave = b.path || b.src;
      grupo = mapa[chave];
      if (!grupo) {
        grupo = { id: chave, arquivo: b.arquivo, path: b.path,
          midia: b.midia || "video", blocos: [] };
        mapa[chave] = grupo; out.push(grupo);
      }
      grupo.blocos.push(b);
    }
    return out;
  }

  function alternarEscolhido(estado, id) {
    var novo = copiar(estado), pos = novo.escolhidos.indexOf(id), i, bloco, take;
    if (pos >= 0) { novo.escolhidos.splice(pos, 1); }
    else {
      for (i = 0; i < (novo.blocos || []).length; i++) {
        if (novo.blocos[i].id === id) { bloco = novo.blocos[i]; break; }
      }
      take = bloco && (((novo.manifesto || {}).takes || [])[bloco.iTake]);
      if (take && runsDoBloco(take).length) { novo.escolhidos.push(id); }
    }
    return novo;
  }

  function reconciliarEstado(anterior, manifesto) {
    var novo = criarEstado(manifesto), existentes = {}, i, id, bloco, take;
    novo.filtro = copiar((anterior && anterior.filtro) || novo.filtro);
    for (i = 0; i < novo.blocos.length; i++) {
      bloco = novo.blocos[i]; take = (novo.manifesto.takes || [])[bloco.iTake];
      if (runsDoBloco(take).length) { existentes[bloco.id] = true; }
    }
    for (i = 0; i < ((anterior && anterior.escolhidos) || []).length; i++) {
      id = anterior.escolhidos[i];
      if (existentes[id]) { novo.escolhidos.push(id); }
    }
    return novo;
  }

  function _comTake(manifesto, iTake, muta) {
    var novo = copiar(manifesto || {}), t = (novo.takes || [])[iTake];
    if (t) { muta(t); }
    return novo;
  }

  /* ---------------- decisões (spec FALAS D4): a mutação NÃO toca o manifesto.
     Uma decisão é {palavrasFora:[{i,word,start}], pausasCortadas:[{start,end}],
     escolhido, favorito, ordem, folgaIn, folgaOut, nota}. aplicarDecisao projeta
     a decisão num take (cópia) — palavra vale por `i` se o `word` bate, senão
     pela palavra de mesmo texto com |Δstart| ≤ 0,3 s; pausa por start/end ±0,05. */
  var TOL_PALAVRA_S = 0.3, TOL_PAUSA_S = 0.05;
  function _limparPalavra(w) { return texto(w).replace(/^\s+|\s+$/g, ""); }
  /* realm-safe (o harness Node injeta o Array de fora): nada de instanceof aqui */
  function ehLista(v) { return Object.prototype.toString.call(v) === "[object Array]"; }
  function _decisaoLimpa(decisao) {
    decisao = decisao || {};
    return {
      palavrasFora: copiar(ehLista(decisao.palavrasFora) ? decisao.palavrasFora : []),
      pausasCortadas: copiar(ehLista(decisao.pausasCortadas) ? decisao.pausasCortadas : [])
    };
  }
  function _indicePalavraDaDecisao(palavras, marca) {
    var i = Number(marca && marca.i), w = _limparPalavra(marca && marca.word);
    var j, d, melhor = -1, melhorD = 1e9;
    if (isFinite(i) && palavras[i] && (!w || _limparPalavra(palavras[i].word) === w)) { return i; }
    if (!w) { return -1; }
    for (j = 0; j < palavras.length; j++) {
      if (_limparPalavra(palavras[j].word) !== w) { continue; }
      d = Math.abs(numero(palavras[j].start, 0) - numero(marca.start, 0));
      if (d <= TOL_PALAVRA_S + 1e-9 && d < melhorD) { melhorD = d; melhor = j; }
    }
    return melhor;
  }
  function _indicePausaDaDecisao(pausas, marca) {
    var j;
    for (j = 0; j < pausas.length; j++) {
      if (Math.abs(numero(pausas[j].start, 0) - numero(marca.start, 0)) <= TOL_PAUSA_S + 1e-9 &&
          Math.abs(numero(pausas[j].end, 0) - numero(marca.end, 0)) <= TOL_PAUSA_S + 1e-9) { return j; }
    }
    return -1;
  }
  function aplicarDecisao(take, decisao) {
    var novo = copiar(take || {}), d = _decisaoLimpa(decisao), i, k;
    var palavras = novo.palavras || [], pausas = novo.pausas || [];
    for (i = 0; i < palavras.length; i++) { if (palavras[i] && palavras[i].fora) { delete palavras[i].fora; } }
    for (i = 0; i < pausas.length; i++) { if (pausas[i]) { pausas[i].cortada = false; } }
    for (i = 0; i < d.palavrasFora.length; i++) {
      k = _indicePalavraDaDecisao(palavras, d.palavrasFora[i]);
      if (k >= 0) { palavras[k].fora = true; }
    }
    for (i = 0; i < d.pausasCortadas.length; i++) {
      k = _indicePausaDaDecisao(pausas, d.pausasCortadas[i]);
      if (k >= 0) { pausas[k].cortada = true; }
    }
    return novo;
  }
  /* a decisão que um take JÁ carrega em fora/cortada (migração única, F1) */
  function decisaoDoTake(take) {
    take = take || {};
    var out = { palavrasFora: [], pausasCortadas: [] }, i, w, p;
    for (i = 0; i < (take.palavras || []).length; i++) {
      w = take.palavras[i] || {};
      if (w.fora) { out.palavrasFora.push({ i: i, word: _limparPalavra(w.word), start: numero(w.start, 0) }); }
    }
    for (i = 0; i < (take.pausas || []).length; i++) {
      p = take.pausas[i] || {};
      if (p.cortada) { out.pausasCortadas.push({ start: numero(p.start, 0), end: numero(p.end, 0) }); }
    }
    return out;
  }
  function _ehManifesto(v) { return !!(v && ehLista(v.takes)); }
  function _marcaPalavra(i, palavra) {
    palavra = palavra || {};
    return { i: numero(i, 0) | 0, word: _limparPalavra(palavra.word), start: numero(palavra.start, 0) };
  }
  /* Forma nova: (decisao, i, palavra) -> patch {palavrasFora}.
     Forma antiga (manifesto, iTake, iPalavra) -> manifesto novo (wrapper de
     compatibilidade com fala-ui.js até a F2). */
  function alternarPalavraFora(a, b, c) {
    if (_ehManifesto(a)) {
      return _comTake(a, b, function (t) {
        var w = (t.palavras || [])[c];
        if (w) { if (w.fora) { delete w.fora; } else { w.fora = true; } }
      });
    }
    var d = _decisaoLimpa(a), marca = _marcaPalavra(b, c), lista = d.palavrasFora, j, achou = -1;
    for (j = 0; j < lista.length; j++) {
      if (Number(lista[j].i) === marca.i && _limparPalavra(lista[j].word) === marca.word) { achou = j; break; }
    }
    if (achou >= 0) { lista.splice(achou, 1); } else { lista.push(marca); }
    return { palavrasFora: lista };
  }
  /* (decisao, indices, palavras[, fora]) -> patch {palavrasFora}: risca (fora
     omitido/true) ou traz de volta (fora === false) VÁRIAS palavras de uma vez —
     a seleção por arrasto do editor (26/09). Uma decisão só, uma gravação só no
     livro; índice sem palavra é ignorado; nunca duplica uma marca já riscada. */
  function riscarPalavras(decisao, indices, palavras, fora) {
    var d = _decisaoLimpa(decisao), lista = d.palavrasFora, i, k, marca, j, achou;
    palavras = ehLista(palavras) ? palavras : [];
    indices = ehLista(indices) ? indices : [];
    for (i = 0; i < indices.length; i++) {
      k = numero(indices[i], -1) | 0;
      if (k < 0 || !palavras[k]) { continue; }
      marca = _marcaPalavra(k, palavras[k]);
      achou = -1;
      for (j = 0; j < lista.length; j++) {
        if (Number(lista[j].i) === marca.i && _limparPalavra(lista[j].word) === marca.word) { achou = j; break; }
      }
      if (fora !== false) { if (achou < 0) { lista.push(marca); } }
      else if (achou >= 0) { lista.splice(achou, 1); }
    }
    return { palavrasFora: lista };
  }
  function alternarPausaCortada(a, b, c) {
    if (_ehManifesto(a)) {
      return _comTake(a, b, function (t) {
        var p = (t.pausas || [])[c];
        if (p) { p.cortada = !p.cortada; }
      });
    }
    var d = _decisaoLimpa(a), pausa = b || {}, lista = d.pausasCortadas;
    var marca = { start: numero(pausa.start, 0), end: numero(pausa.end, 0) };
    var k = _indicePausaDaDecisao(lista, marca);
    if (k >= 0) { lista.splice(k, 1); } else { lista.push(marca); }
    return { pausasCortadas: lista };
  }
  /* ---------------- vícios por perfil (fala 2.0). O motor carimba cada palavra
     detectada com vicio_tipo/vicio_conf/vicio_regra e EXATAMENTE UM de
     vicio:true (o perfil dele corta) ou marcador:true (detectada, mas o perfil
     mantém: a FALAS só destaca) — brain/falas/limpeza.py::marcar_take.
     PERFIS_VICIO é o espelho de brain/falas/lexico_pt.json «perfis» (pino em
     extension-vibe/tests/fala-decisao.test.js); o limiar da voz de fora é o
     outra_voz_conf_min, o dos outros tipos é o conf_min (limpeza.py::_limiar). */
  var PERFIS_VICIO = {
    limpo: { cortar: ["hesitacao", "repeticao", "fragmento", "reinicio", "reparo", "pista", "marcador", "outra_voz"],
      conf_min: 0.70, outra_voz_conf_min: 0.90 },
    natural: { cortar: ["hesitacao", "repeticao", "fragmento", "reinicio", "reparo", "pista"], conf_min: 0.75 },
    verbatim: { cortar: [], conf_min: 1.01 }
  };
  var PERFIL_VICIO_PADRAO = "natural";
  /* nome leigo de cada tipo que o motor detecta (título do editor, chips da aba) */
  var ROTULOS_VICIO = { hesitacao: "hesitação", alongamento: "som alongado", repeticao: "repetição",
    fragmento: "palavra cortada", reinicio: "reinício", reparo: "correção", pista: "pedido para refazer",
    marcador: "marcador", regionalismo: "regionalismo", outra_voz: "voz de fora" };
  function rotuloVicio(tipo) {
    var t = texto(tipo).replace(/^\s+|\s+$/g, "").toLowerCase();
    return Object.prototype.hasOwnProperty.call(ROTULOS_VICIO, t) ? ROTULOS_VICIO[t] : "vício de fala";
  }
  /* número opcional: vazio/nulo fica no padrão (Number(null) seria 0 e cortaria tudo) */
  function _numOuPadrao(v, padrao) {
    if (v == null || v === "") { return padrao; }
    var n = Number(v);
    return isFinite(n) ? n : padrao;
  }
  /* nome («limpo|natural|verbatim») ou objeto {nome, cortar, conf_min,
     outra_voz_conf_min, cortar_regionalismos} → {nome, cortar[], conf_min,
     outra_voz_conf_min} (limpeza.py::perfil_de + a opção cortar_regionalismos,
     que só soma quando o perfil corta alguma coisa). Vazio ou nome desconhecido
     → null: vale só o vicio:true do motor. */
  function perfilVicio(perfil) {
    var base, nome, cortar, conf;
    if (!perfil) { return null; }
    if (typeof perfil === "string") {
      nome = perfil.replace(/^\s+|\s+$/g, "").toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(PERFIS_VICIO, nome)) { return null; }
      base = PERFIS_VICIO[nome];
    } else if (typeof perfil === "object" && !ehLista(perfil)) {
      base = perfil; nome = texto(perfil.nome || "custom");
    } else { return null; }
    cortar = ehLista(base.cortar) ? base.cortar.slice(0) : [];
    conf = _numOuPadrao(base.conf_min, 1.01);
    if (base.cortar_regionalismos && cortar.length && cortar.indexOf("regionalismo") < 0) { cortar.push("regionalismo"); }
    return { nome: nome, cortar: cortar, conf_min: conf, outra_voz_conf_min: _numOuPadrao(base.outra_voz_conf_min, conf) };
  }
  function _cortaNoPerfil(w, p) {
    var tipo = texto(w.vicio_tipo), conf;
    if (!p || !tipo || p.cortar.indexOf(tipo) < 0) { return false; }
    conf = _numOuPadrao(w.vicio_conf, NaN);
    if (!isFinite(conf)) { return false; }
    return conf >= (tipo === "outra_voz" ? p.outra_voz_conf_min : p.conf_min) - 1e-9;
  }
  /* A palavra sai no «tirar vícios» deste perfil? vicio:true sai sempre (o motor
     já decidiu, com o perfil dele e a trava dos 50 % por unidade); com perfil,
     sai também a detecção cujo tipo o perfil corta com confiança ≥ limiar.
     perfilDoMotor (trecho.perfilLimpeza da projeção) preserva a trava: detecção
     que o PRÓPRIO perfil do motor cortaria e mesmo assim ficou marcador foi
     segurada de propósito e não sai. Sem perfil = só o vicio:true (de sempre).
     A trava não é recalculada para outro perfil: a troca exata de perfil é o
     brain/falas/limpeza_cli.py (sem retranscrever). */
  function vicioNoPerfil(palavra, perfil, perfilDoMotor) {
    var w = palavra, p, m;
    if (!w || typeof w !== "object") { return false; }
    if (w.vicio) { return true; }
    p = perfilVicio(perfil);
    if (!p || !_cortaNoPerfil(w, p)) { return false; }
    m = perfilVicio(perfilDoMotor);
    return !(m && w.marcador && _cortaNoPerfil(w, m));
  }
  /* índices das palavras do take que o «tirar vícios» deste perfil riscaria */
  function viciosNoPerfil(take, perfil) {
    take = take || {};
    var palavras = take.palavras || [], out = [], i;
    for (i = 0; i < palavras.length; i++) {
      if (vicioNoPerfil(palavras[i], perfil, take.perfilLimpeza)) { out.push(i); }
    }
    return out;
  }
  /* texto efetivo (sem as palavras fora) e também sem os vícios do perfil — a
     mesma costura de livro-falas.js::textoEfetivo; sem perfil = sem vicio:true */
  function textoSemVicios(take, perfil) {
    take = take || {};
    var palavras = take.palavras || [], out = [], i, w;
    if (!palavras.length) { return texto(take.texto).replace(/^\s+|\s+$/g, ""); }
    for (i = 0; i < palavras.length; i++) {
      w = palavras[i] || {};
      if (w.fora || vicioNoPerfil(w, perfil, take.perfilLimpeza)) { continue; }
      out.push(_limparPalavra(w.word));
    }
    return out.join(" ").replace(/^\s+|\s+$/g, "");
  }
  /* (take, decisao, liga[, perfil]) -> patch; antiga (manifesto, iTake, liga[, perfil])
     -> manifesto. Sem perfil risca só o vicio:true do motor (como sempre); com
     perfil, também o que vicioNoPerfil diz que o perfil corta. Desligar tira só os
     vícios e mantém o que o editor riscou à mão. */
  function riscarVicios(a, b, c, perfil) {
    var motor = "";
    if (_ehManifesto(a)) {
      motor = (a.limpeza && typeof a.limpeza === "object") ? a.limpeza.perfil : "";
      return _comTake(a, b, function (t) {
        var palavras = t.palavras || [], i, w;
        for (i = 0; i < palavras.length; i++) {
          w = palavras[i];
          if (vicioNoPerfil(w, perfil, motor)) { if (c) { w.fora = true; } else { delete w.fora; } }
        }
      });
    }
    var take = a || {}, d = _decisaoLimpa(b), palavras = take.palavras || [], i, k, lista = [];
    motor = take.perfilLimpeza;
    for (i = 0; i < d.palavrasFora.length; i++) {
      k = _indicePalavraDaDecisao(palavras, d.palavrasFora[i]);
      if (k < 0 || !vicioNoPerfil(palavras[k], perfil, motor)) { lista.push(d.palavrasFora[i]); }
    }
    if (c) {
      for (i = 0; i < palavras.length; i++) {
        if (vicioNoPerfil(palavras[i], perfil, motor)) { lista.push(_marcaPalavra(i, palavras[i])); }
      }
    }
    return { palavrasFora: lista };
  }
  function cortarRespiros(a, b, c) {
    if (_ehManifesto(a)) {
      return _comTake(a, b, function (t) {
        var pausas = t.pausas || [], i;
        for (i = 0; i < pausas.length; i++) { pausas[i].cortada = !!c; }
      });
    }
    var take = a || {}, pausas = take.pausas || [], i, lista = [];
    if (c) {
      for (i = 0; i < pausas.length; i++) {
        lista.push({ start: numero(pausas[i].start, 0), end: numero(pausas[i].end, 0) });
      }
    }
    return { pausasCortadas: lista };
  }

  function eventosDoTake(take) {
    take = take || {};
    var palavras = take.palavras || [], pausas = take.pausas || [], out = [], i;
    for (i = 0; i < palavras.length; i++) {
      out.push({ t: numero(palavras[i].start, 0), tipo: "w", i: i });
    }
    for (i = 0; i < pausas.length; i++) {
      out.push({ t: numero(pausas[i].start, 0), tipo: "p", i: i });
    }
    out.sort(function (a, b) {
      var porTempo = a.t - b.t;
      if (porTempo) { return porTempo; }
      if (a.tipo !== b.tipo) { return a.tipo === "w" ? -1 : 1; }
      return a.i - b.i;
    });
    return out;
  }

  function arredondar3(v) { return Math.round((numero(v, 0) + 1e-12) * 1000) / 1000; }
  function enriquecerComVad(manifesto, lerVad) {
    var novo = copiar(manifesto || {}), takes = novo.takes || [], i, t;
    function vadValido(v) { return v && v.vaos instanceof Array; }
    function tentar(chave) {
      if (!chave || typeof lerVad !== "function") { return null; }
      try {
        var v = lerVad(chave);
        return vadValido(v) ? v : null;
      } catch (e) { return null; }
    }
    for (i = 0; i < takes.length; i++) {
      t = takes[i] || {};
      /* Ausente pede lazy VAD; pausas:[] é uma análise válida e intocável. */
      if (Object.prototype.hasOwnProperty.call(t, "pausas")) { continue; }
      var audioId = texto(t.audio_id || ""), src = texto(t.src || "");
      var vad = tentar(audioId || src);
      if (!vad && audioId && src && audioId !== src) { vad = tentar(src); }
      if (!vad) { continue; }
      var localIn = numero(t.preview_in, numero(t["in"], 0));
      var duracao = Math.max(0, numero(t.out, 0) - numero(t["in"], 0));
      var localOut = numero(t.preview_out, localIn + duracao);
      var deslocamento = numero(t["in"], 0) - localIn;
      var pausas = [], j, vao, ini, fim;
      for (j = 0; j < vad.vaos.length; j++) {
        vao = vad.vaos[j] || {};
        if (vao.classe === "micro") { continue; }
        ini = Number(vao.start); fim = Number(vao.end);
        if (!isFinite(ini) || !isFinite(fim) || fim < ini) { continue; }
        if (ini >= localIn - 0.001 && fim <= localOut + 0.001) {
          /* VAD fala coordenadas da prévia; o manifesto fala coordenadas da fonte. */
          pausas.push({ start: arredondar3(ini + deslocamento),
            end: arredondar3(fim + deslocamento), dur: arredondar3(fim - ini),
            classe: texto(vao.classe), cortada: false });
        }
      }
      t.pausas = pausas;
    }
    return novo;
  }

  function temCortes(take) {
    take = take || {};
    var palavras = take.palavras || [], pausas = take.pausas || [], i;
    for (i = 0; i < palavras.length; i++) { if (palavras[i].fora) { return true; } }
    for (i = 0; i < pausas.length; i++) { if (pausas[i].cortada) { return true; } }
    return false;
  }

  function planoInsercao(estado, playhead) {
    estado = estado || criarEstado({});
    var porId = {}, out = [], cursor = Math.max(0, numero(playhead, 0)), i, b;
    var manifesto = estado.manifesto || {}, takes = manifesto.takes || [];
    for (i = 0; i < estado.blocos.length; i++) { porId[estado.blocos[i].id] = estado.blocos[i]; }
    for (i = 0; i < estado.escolhidos.length; i++) {
      b = porId[estado.escolhidos[i]];
      if (!b || !b.path || !(b.out > b["in"])) { continue; }
      /* iTake aponta para o manifesto original; filtro/grupo não renumeram takes. */
      var take = takes[b.iTake] || { "in": b["in"], out: b.out,
        texto: b.texto, palavras: copiar(b.palavras || []), pausas: copiar(b.pausas || []) };
      /* Sem corte, preservar os handles e o texto do bloco é compatibilidade.
         Word bounds só passam a mandar quando o editor realmente riscou algo. */
      var runs = temCortes(take) ? runsDoBloco(take) : [{
        "in": b["in"], out: b.out, texto: b.texto
      }], k;
      for (k = 0; k < runs.length; k++) {
        if (!runs[k] || !(runs[k].out > runs[k]["in"])) { continue; }
        out.push({ id: b.id + "::run" + k, t: cursor, path: b.path,
          "in": runs[k]["in"], out: runs[k].out,
          midia: b.midia || tipoDeMidia(b.path, manifesto.midias || {}, b.src),
          texto: runs[k].texto, arquivo: b.arquivo });
        cursor += runs[k].out - runs[k]["in"];
      }
    }
    return out;
  }

  function manifestoDeArquivos(arquivos, seq) {
    var vistos = {}, limpos = [], i, p, fonteId, clipes = [];
    seq = seq || {};
    for (i = 0; i < (arquivos || []).length; i++) {
      p = caminho(arquivos[i]);
      if (!p || vistos[p.toLowerCase()]) { continue; }
      vistos[p.toLowerCase()] = true; limpos.push(p);
    }
    for (i = 0; i < limpos.length; i++) {
      p = limpos[i]; fonteId = "fala_" + hash(p);
      clipes.push({ id: i, fonteId: fonteId, nome: basename(p), original: p,
        proxy: "", janelas: [], in_origem: 0, out_origem: 0 });
    }
    return {
      schema: 2, projeto_sequence_id: texto(seq.sequenceID || ""),
      projeto_nome: texto(seq.nome || ""),
      sequencia: { fps: numero(seq.fps, 30), w: numero(seq.w, 1920), h: numero(seq.h, 1080) },
      clipes: clipes
    };
  }

  function fontesDoManifesto(manifesto) {
    var originais = (manifesto && manifesto.originais) || {}, out = [], vistos = {}, k, p;
    for (k in originais) {
      if (!originais.hasOwnProperty(k)) { continue; }
      p = caminho(originais[k]);
      if (p && !vistos[p.toLowerCase()]) { vistos[p.toLowerCase()] = true; out.push(p); }
    }
    return out;
  }

  function partesDestaque(frase, termo) {
    frase = texto(frase); termo = texto(termo).replace(/^\s+|\s+$/g, "");
    if (!termo) { return [{ texto: frase, destaque: false }]; }
    var seguro = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var re = new RegExp("(" + seguro + ")", "ig"), partes = frase.split(re), out = [], i;
    for (i = 0; i < partes.length; i++) {
      if (!partes[i]) { continue; }
      out.push({ texto: partes[i], destaque: normalizar(partes[i]) === normalizar(termo) });
    }
    return out.length ? out : [{ texto: frase, destaque: false }];
  }

  /* Narração e voz gravada entram como áudio puro. Quem já passou pelo pipeline
     tem a resposta no mapa `midias` do manifesto (verdade medida); quem acabou
     de ser escolhido só tem o nome, então a extensão decide. Sem extensão
     conhecida a aposta segura é vídeo — é o que o fluxo antigo sempre assumiu.
     Reconhece mais do que o seletor oferece: .wma não está no accept, mas chega
     pela rota da timeline. */
  var RE_AUDIO = /\.(mp3|wav|m4a|aac|flac|ogg|aif|aiff|wma)$/i;
  function tipoDeMidia(p, midias, src) {
    if (midias && src && midias[src]) {
      return midias[src] === "audio" ? "audio" : "video";
    }
    return RE_AUDIO.test(caminho(p)) ? "audio" : "video";
  }

  /* REGRA ÚNICA dos runs (paridade com roteiro_fala.runs_mantidos — os dois
     lados são conferidos contra brain/tests/casos_runs_fala.json):
     palavra `fora` quebra o run; pausa `cortada` entre a última palavra
     mantida do run e a próxima também quebra. Sem risco = 1 run = bloco,
     ou seja, quem nunca riscou nada monta exatamente como montava antes. */
  function runsDoBloco(take) {
    take = take || {};
    var palavras = take.palavras || [];
    /* Bloco sem word-level não tem onde riscar: vale inteiro, do in ao out. */
    if (!palavras.length) {
      return [{ "in": numero(take["in"], 0), out: numero(take.out, 0),
        texto: texto(take.texto || ""), palavras: [] }];
    }
    var cortes = [], i, p;
    for (i = 0; i < (take.pausas || []).length; i++) {
      p = take.pausas[i];
      if (p && p.cortada) {
        cortes.push({ start: numero(p.start, 0), end: numero(p.end, 0) });
      }
    }
    var toleranciaS = 0.001, epsilonNumerico = 1e-12;
    /* Só quebra a pausa CONTIDA no vão entre as duas palavras. A folga
       inclusiva é de 1ms; o epsilon compensa apenas a representação binária
       dos números no limite, sem ampliar a regra temporal. */
    function corta(a, b) {
      for (var j = 0; j < cortes.length; j++) {
        if (cortes[j].start + epsilonNumerico >= a - toleranciaS &&
            cortes[j].end <= b + toleranciaS + epsilonNumerico) { return true; }
      }
      return false;
    }
    var runs = [], atual = [];
    for (i = 0; i < palavras.length; i++) {
      p = palavras[i];
      if (p.fora) {
        if (atual.length) { runs.push(atual); atual = []; }
        continue;
      }
      /* `atual` vazio = a quebra já aconteceu (palavra riscada logo antes);
         não olhar pausa aqui é o que impede fora+pausa de quebrar duas vezes
         e deixar um run fantasma no meio. */
      if (atual.length &&
          corta(numero(atual[atual.length - 1].end, 0), numero(p.start, 0))) {
        runs.push(atual); atual = [];
      }
      atual.push(p);
    }
    if (atual.length) { runs.push(atual); }
    return runs.map(function (run) {
      var ws = [];
      for (var k = 0; k < run.length; k++) {
        ws.push(texto(run[k].word).replace(/^\s+|\s+$/g, ""));
      }
      return { "in": numero(run[0].start, 0),
        out: numero(run[run.length - 1].end, 0),
        texto: ws.join(" "), palavras: copiar(run) };
    });
  }

  /* Duração honesta do bloco: o que sobra depois dos riscos é a soma dos runs
     (o vão riscado some da timeline, não pode continuar contando). */
  function duracaoAposCortes(take) {
    take = take || {};
    if (!temCortes(take)) { return Math.max(0, numero(take.out, 0) - numero(take["in"], 0)); }
    var runs = runsDoBloco(take), d = 0, i;
    for (i = 0; i < runs.length; i++) { d += Math.max(0, runs[i].out - runs[i]["in"]); }
    return d;
  }

  VIBE.falaCompleta = {
    criarEstado: criarEstado, filtrar: filtrar, agrupar: agrupar,
    alternarEscolhido: alternarEscolhido, reconciliarEstado: reconciliarEstado,
    alternarPalavraFora: alternarPalavraFora, riscarPalavras: riscarPalavras,
    alternarPausaCortada: alternarPausaCortada,
    riscarVicios: riscarVicios, cortarRespiros: cortarRespiros,
    /* vícios por perfil (fala 2.0); PERFIS_VICIO/ROTULOS_VICIO saem como cópia */
    vicioNoPerfil: vicioNoPerfil, viciosNoPerfil: viciosNoPerfil, perfilVicio: perfilVicio,
    textoSemVicios: textoSemVicios, rotuloVicio: rotuloVicio,
    PERFIS_VICIO: copiar(PERFIS_VICIO), PERFIL_VICIO_PADRAO: PERFIL_VICIO_PADRAO,
    ROTULOS_VICIO: copiar(ROTULOS_VICIO),
    eventosDoTake: eventosDoTake, enriquecerComVad: enriquecerComVad,
    planoInsercao: planoInsercao,
    manifestoDeArquivos: manifestoDeArquivos, fontesDoManifesto: fontesDoManifesto,
    identidadesDeArquivos: identidadesDeArquivos, partesDestaque: partesDestaque,
    basename: basename, tipoDeMidia: tipoDeMidia,
    runsDoBloco: runsDoBloco, duracaoAposCortes: duracaoAposCortes,
    temCortes: temCortes,
    /* identidade estável (spec FALAS §4.2) + decisões (D4) */
    _hash: hash, _fnv1a32: fnv1a32, normalizarTexto: normalizarTexto,
    normalizarFonte: normalizarFonte, fonteId: fonteId, hashTexto: hashTexto,
    idDoTrecho: idDoTrecho, fonteDoId: fonteDoId, idsDosTakes: idsDosTakes,
    aplicarDecisao: aplicarDecisao, decisaoDoTake: decisaoDoTake, ehLista: ehLista
  };
})();
