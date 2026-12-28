/* grading.jsx - o look do canal por cima de tudo, numa camada de ajuste.
 *
 * Entrada:
 *   gradingEstado()            -> diagnostico (tem camada no bin? faixa livre? ja aplicado?)
 *   gradingAplicar(jobJson)    -> monta a camada e aplica os efeitos ligados
 *   gradingRemover()           -> tira a camada do DECUPA.VIDEO da timeline
 *
 * Job:
 *   {
 *     nome: "GRADING (DECUPA.VIDEO)",
 *     lut:      {ligado:true, preset:"DECUPA.VIDEO - meu-look", intensidade:100},
 *     bloom:    {ligado:true, limiar:0.5, raio:80, intensidade:0.6, saturacao:1},
 *     halation: {ligado:false, limiar:0.75, raio:160, intensidade:0.35, saturacao:1.4}
 *   }
 *
 * Leis respeitadas: nada e sobrescrito (a camada entra em faixa VAZIA acima de
 * tudo, criada se faltar); gate completo ANTES da primeira mutacao; a camada do
 * DECUPA.VIDEO e reconhecida pelo nome e substituida, nunca duplicada.
 *
 * O LUT entra por PRESET de fabrica (app.project.applyLumetriPreset), unica rota
 * que carrega um .cube proprio - o dropdown Criativo ignora arquivo novo. O molde
 * do preset traz correcoes basicas junto, por isso elas sao zeradas depois.
 */

var GR_NOME_PADRAO = "GRADING (DECUPA.VIDEO)";
var GR_NOME_HALATION = "HALATION (DECUPA.VIDEO)";
/* indice do parametro no Lumetri -> valor neutro. Sem isso o look vem somado as
   correcoes do preset que serviu de molde. */
var GR_NEUTROS = [
  [14, 0], [15, 0], [16, 100], [19, 0], [20, 0],
  [21, 0], [22, 0], [23, 0], [24, 0]
];
var GR_IDX_INTENSIDADE = 38;
var GR_MOTION_NAMES = ["motion", "movimento"];
var GR_SCALE_NAMES = ["scale", "escala", "echelle", "skalierung", "escala uniforme"];

var GR_LUMETRI = {
  id: "Lumetri", matches: ["AE.ADBE Lumetri"],
  names: ["Cor de Lumetri", "Lumetri Color", "Color de Lumetri"]
};
var GR_BLOOM = {
  id: "WonderfulGlow", matches: ["AE.Impact_Wonder_Glow_FX"],
  names: ["Brilho mágico", "Brilho maravilhoso", "Wonder Glow"]  /* 26/08: o Film Impact renomeou a exibicao pt_BR; o matchName segue AE.Impact_Wonder_Glow_FX */
};
var GR_HALATION = {
  id: "VRGlow", matches: ["AE.Mettle SkyBox Glow"],
  names: ["Brilho para VR", "VR Glow"]
};
var GR_BLOOM_PARAMS = [
  { idx: 4, chave: "intensidade", names: ["Intensidade", "Intensity"] },
  { idx: 5, chave: "destaques", names: ["Apenas os destaques", "Highlights Only"] },
  { idx: 6, chave: "tamanho", names: ["Tamanho", "Size"] },
  { idx: 7, chave: "largura", names: ["Largura", "Width"] },
  { idx: 8, chave: "altura", names: ["Altura", "Height"] },
  { idx: 10, chave: "angulo", names: ["Angulo", "Angle"] },
  { idx: 11, chave: "volumetrico", names: ["Brilho volumetrico", "Volumetric Glow"] },
  { idx: 13, chave: "vibracao", names: ["Vibracao", "Vibrance"] },
  { idx: 15, chave: "colorir", names: ["Colorir", "Colorize"] },
  { idx: 17, chave: "quantidadeAmbiente", names: ["Quantidade ambiente", "Ambient Amount"] },
  { idx: 18, chave: "removerSaturacao", names: ["Remover saturacao", "Remove Saturation"] },
  { idx: 19, chave: "aberracao", names: ["Aberracao Cromatica", "Chromatic Aberration"] },
  { idx: 20, chave: "modoMesclagem", names: ["Modo de mesclagem", "Blend Mode"] },
  { idx: 21, chave: "opacidadeOrigem", names: ["Opacidade de origem", "Source Opacity"] }
];
/* Os 4 parametros do Brilho para VR. O indice manda (foi medido no host);
   o nome so entra se o indice sair do lugar num Premiere diferente.
   Acentos como \uXXXX: o ExtendScript nao le UTF-8 literal de forma confiavel. */
var GR_HALATION_PARAMS = [
  { idx: 4, chave: "limiar", names: ["Limite de Luma", "Luma Threshold"] },
  { idx: 5, chave: "raio", names: ["Raio do brilho", "Glow Radius"] },
  { idx: 6, chave: "intensidade", names: ["Intensidade do brilho", "Glow Brightness"] },
  { idx: 7, chave: "saturacao", names: ["Saturação do brilho", "Glow Saturation"] }
];

function _grParse(s) {
  try { return eval("(" + s + ")"); } catch (e) { return null; }
}

function _grNum(v, fallback) {
  var n = Number(v);
  return isNaN(n) ? fallback : n;
}

/* Array.indexOf nao existe no ExtendScript ES3. */
function _grTem(lista, valor) {
  for (var i = 0; lista && i < lista.length; i++) {
    if (lista[i] === valor) { return true; }
  }
  return false;
}

function _grEsc(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
    .replace(/\r/g, " ").replace(/\n/g, " ").replace(/\t/g, " ");
}

function _grJson(v) {
  if (v === null || v === undefined) { return "null"; }
  var t = typeof v;
  if (t === "number") { return isFinite(v) ? String(v) : "0"; }
  if (t === "boolean") { return v ? "true" : "false"; }
  if (t === "string") { return '"' + _grEsc(v) + '"'; }
  if (v instanceof Array) {
    var a = [];
    for (var i = 0; i < v.length; i++) { a.push(_grJson(v[i])); }
    return "[" + a.join(",") + "]";
  }
  var p = [];
  for (var k in v) {
    if (v.hasOwnProperty(k)) { p.push('"' + _grEsc(k) + '":' + _grJson(v[k])); }
  }
  return "{" + p.join(",") + "}";
}

function _grNorm(s) {
  return String(s || "").toLowerCase()
    .replace(/[àáâãä]/g, "a")
    .replace(/[èéêë]/g, "e")
    .replace(/[ìíîï]/g, "i")
    .replace(/[òóôõö]/g, "o")
    .replace(/[ùúûü]/g, "u")
    .replace(/[ç]/g, "c")
    .replace(/\s+/g, " ");
}

function _grSeq() {
  var s = null;
  try { s = app.project.activeSequence; } catch (e) {}
  return s || null;
}

/* Item de camada de ajuste no bin. Procura pelo nome em qualquer profundidade;
   a confirmacao de verdade vem depois, com isAdjustmentLayer() no clipe. */
function _grItemCamada(bin, prof, nomeExato) {
  if (prof > 8) { return null; }
  var filhos = null;
  try { filhos = bin.children; } catch (e0) { return null; }
  if (!filhos) { return null; }
  for (var i = 0; i < filhos.numItems; i++) {
    var it = filhos[i];
    var nm = _grNorm(it.name);
    var ehAjuste = false;
    try { ehAjuste = it.isAdjustmentLayer && it.isAdjustmentLayer(); } catch (eA) {}
    if (nomeExato && nm === _grNorm(nomeExato)) { return it; }
    if (!nomeExato && (ehAjuste || nm.indexOf("camada de ajuste") >= 0 ||
        nm.indexOf("adjustment layer") >= 0)) {
      return it;
    }
  }
  for (var j = 0; j < filhos.numItems; j++) {
    var sub = filhos[j];
    var achado = null;
    try { if (sub.children && sub.children.numItems) { achado = _grItemCamada(sub, prof + 1, nomeExato); } } catch (e1) {}
    if (achado) { return achado; }
  }
  return null;
}

function _grColetarCamadas(bin, prof, out) {
  if (prof > 8) { return; }
  var filhos = null;
  try { filhos = bin.children; } catch (e0) { return; }
  if (!filhos) { return; }
  for (var i = 0; i < filhos.numItems; i++) {
    var it = filhos[i], nm = _grNorm(it.name);
    if (nm.indexOf("camada de ajuste") >= 0 || nm.indexOf("adjustment layer") >= 0) { out.push(it); }
    try { if (it.children && it.children.numItems) { _grColetarCamadas(it, prof + 1, out); } } catch (e1) {}
  }
}

function _grNomeItem() {
  return "Camada de ajuste (DECUPA.VIDEO 5000x5000)";
}

/* Fim da sequencia = maior fim entre todos os clipes de video e audio. */
function _grFimSeq(seq) {
  var fim = 0;
  var t, c, v;
  for (t = 0; t < seq.videoTracks.numTracks; t++) {
    var tv = seq.videoTracks[t];
    for (c = 0; c < tv.clips.numItems; c++) {
      v = _grNum(tv.clips[c].end.seconds, 0);
      if (v > fim) { fim = v; }
    }
  }
  for (t = 0; t < seq.audioTracks.numTracks; t++) {
    var ta = seq.audioTracks[t];
    for (c = 0; c < ta.clips.numItems; c++) {
      v = _grNum(ta.clips[c].end.seconds, 0);
      if (v > fim) { fim = v; }
    }
  }
  return fim;
}

/* Indice (0-based) da faixa de video mais alta COM clipe. -1 se a timeline esta vazia. */
function _grTopoOcupado(seq, ignorarNome) {
  var topo = -1;
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var tr = seq.videoTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      if (ignorarNome && _grNorm(tr.clips[c].name) === _grNorm(ignorarNome)) { continue; }
      topo = t;
      break;
    }
  }
  return topo;
}

function _grTrilhaVazia(seq, idx) {
  if (idx < 0 || idx >= seq.videoTracks.numTracks) { return false; }
  return seq.videoTracks[idx].clips.numItems === 0;
}

/* Faixa livre acima de tudo. Cria uma se nao houver. Devolve indice ou -1. */
function _grFaixaLivre(seq, estado) {
  var topo = _grTopoOcupado(seq, null);
  var alvo = topo + 1;
  if (_grTrilhaVazia(seq, alvo)) { return alvo; }
  if (alvo < seq.videoTracks.numTracks) {
    /* ha faixas acima, mas ocupadas: procura a proxima vazia */
    for (var t = alvo; t < seq.videoTracks.numTracks; t++) {
      if (_grTrilhaVazia(seq, t)) { return t; }
    }
  }
  var antes = seq.videoTracks.numTracks;
  try {
    app.enableQE();
    app.project.activeSequence = seq;
    qe.project.getActiveSequence().addTracks(1, antes, 0, 0);
    $.sleep(400);
  } catch (e) {
    estado.avisos.push("nao consegui criar faixa nova: " + (e.message || e));
    return -1;
  }
  if (seq.videoTracks.numTracks > antes && _grTrilhaVazia(seq, antes)) { return antes; }
  for (var k = antes; k < seq.videoTracks.numTracks; k++) {
    if (_grTrilhaVazia(seq, k)) { return k; }
  }
  return -1;
}

function _grEfeito(spec) {
  var i, fx = null;
  for (i = 0; i < spec.matches.length; i++) {
    try {
      fx = qe.project.getVideoEffectByName(spec.matches[i]);
      if (fx && fx.name) { return fx; }
    } catch (e0) {}
  }
  for (i = 0; i < spec.names.length; i++) {
    try {
      fx = qe.project.getVideoEffectByName(spec.names[i]);
      if (fx && fx.name) { return fx; }
    } catch (e1) {}
  }
  /* varredura por nome normalizado, para host em outro idioma */
  try {
    var raiz = qe.project.getVideoEffectList();
    if (raiz) {
      for (i = 0; i < raiz.length; i++) {
        var nn = _grNorm(raiz[i]);
        for (var j = 0; j < spec.names.length; j++) {
          if (nn === _grNorm(spec.names[j])) {
            fx = qe.project.getVideoEffectByName(raiz[i]);
            if (fx && fx.name) { return fx; }
          }
        }
      }
    }
  } catch (e2) {}
  return null;
}

function _grQeClipe(idxTrilha, idxClipe) {
  try {
    return qe.project.getActiveSequence().getVideoTrackAt(idxTrilha).getItemAt(idxClipe);
  } catch (e) { return null; }
}

function _grComponentePorNome(clipe, spec) {
  for (var i = clipe.components.numItems - 1; i >= 0; i--) {
    var dn = "";
    try { dn = _grNorm(clipe.components[i].displayName); } catch (e0) { continue; }
    for (var j = 0; j < spec.names.length; j++) {
      if (dn === _grNorm(spec.names[j])) { return clipe.components[i]; }
    }
  }
  return null;
}

/* O INDICE vem primeiro de proposito. Os indices do Lumetri e do Brilho para VR
   foram medidos neste host; a busca por nome depende de acento, que o
   ExtendScript nao le de forma confiavel - ela fica so como rede de seguranca. */
function _grParam(comp, idx, names) {
  var props = null;
  try { props = comp.properties; } catch (e0) { return null; }
  if (!props) { return null; }
  try { if (idx >= 0 && idx < props.numItems) { return props[idx]; } } catch (e1) {}
  if (!names || !names.length) { return null; }
  for (var i = 0; i < props.numItems; i++) {
    var dn = "";
    try { dn = _grNorm(props[i].displayName || ""); } catch (e2) { continue; }
    for (var j = 0; j < names.length; j++) {
      if (dn === _grNorm(names[j])) { return props[i]; }
    }
  }
  return null;
}

function _grSet(param, valor) {
  if (!param) { return false; }
  try { param.setValue(valor, true); return true; } catch (e0) {}
  try { param.setValue(valor, 1); return true; } catch (e1) {}
  return false;
}

/* Cor de parametro. Medido ao vivo em 26/08/2026 numa sequencia temporaria:
   `setColorValue(255, r, g, b, 1)` devolve BOOLEAN true e a cor muda de verdade
   (255,255,223,179 -> 255,12,34,56 no "Cor" do Brilho magico).

   O codigo antigo exigia `=== 0` como sinal de sucesso. Como o retorno e `true`,
   `true !== 0` dava SEMPRE erro: o motor acusava "nao consegui ajustar cor do
   bloom / cor ambiente do bloom", marcava a aplicacao como incompleta e o painel
   desfazia a camada inteira — com as cores ja aplicadas corretamente.

   Agora so e falha o que REALMENTE falhou: excecao, metodo ausente, ou um
   retorno explicitamente negativo. `true`, `0` e `undefined` sao sucesso — as
   tres convencoes que essa API ja usou. */
function _grSetCor(param, r, g, b) {
  if (!param || !param.setColorValue) { return false; }
  var ret;
  try { ret = param.setColorValue(255, r, g, b, 1); }
  catch (e0) {
    try { ret = param.setColorValue(255, r, g, b, true); } catch (e1) { return false; }
  }
  if (ret === false) { return false; }
  if (typeof ret === "number" && ret !== 0) { return false; }
  return true;
}

/* Mesmo contrato do Enquadrar: localizar Motion por matchName/nome, recusar
   keyframes e aplicar max(seq/src)*100 com leitura de volta + rollback. */
function _grMotionProp(clipe, nomes) {
  var comps = clipe && clipe.components;
  if (!comps) { return null; }
  for (var i = 0; i < comps.numItems; i++) {
    var comp = comps[i], dn = "";
    try { dn = _grNorm(comp.displayName); } catch (e0) {}
    if (!comp || (comp.matchName !== "AE.ADBE Motion" &&
        dn !== GR_MOTION_NAMES[0] && dn !== GR_MOTION_NAMES[1])) { continue; }
    var props = comp.properties;
    for (var j = 0; props && j < props.numItems; j++) {
      var pn = "";
      try { pn = _grNorm(props[j].displayName); } catch (e1) {}
      for (var k = 0; k < nomes.length; k++) {
        if (pn === _grNorm(nomes[k])) { return props[j]; }
      }
    }
  }
  return null;
}

function _grMotionTemKeyframes(clipe) {
  var comps = clipe && clipe.components;
  if (!comps) { return false; }
  for (var i = 0; i < comps.numItems; i++) {
    var comp = comps[i], dn = "";
    try { dn = _grNorm(comp.displayName); } catch (e0) {}
    if (!comp || (comp.matchName !== "AE.ADBE Motion" &&
        dn !== GR_MOTION_NAMES[0] && dn !== GR_MOTION_NAMES[1])) { continue; }
    for (var j = 0; comp.properties && j < comp.properties.numItems; j++) {
      try {
        if (comp.properties[j].isTimeVarying && comp.properties[j].isTimeVarying()) { return true; }
      } catch (e1) { return true; }
    }
  }
  return false;
}

function _grDimDoNome(nome) {
  var m = String(nome || "").match(/DECUPA\.VIDEO\s+(\d+)x(\d+)/i);
  return m ? { largura: Number(m[1]), altura: Number(m[2]) } : null;
}

function _grPreencherQuadro(clipe, seqW, seqH, srcW, srcH) {
  seqW = Number(seqW); seqH = Number(seqH); srcW = Number(srcW); srcH = Number(srcH);
  if (!(seqW > 0 && seqH > 0 && srcW > 0 && srcH > 0)) {
    return { ok: false, motivo: "sem_dimensoes" };
  }
  if (_grMotionTemKeyframes(clipe)) { return { ok: false, motivo: "keyframes" }; }
  var escala = Math.max(seqW / srcW, seqH / srcH) * 100;
  var prop = _grMotionProp(clipe, GR_SCALE_NAMES);
  if (!prop || !prop.setValue) { return { ok: false, motivo: "sem_scale" }; }
  var antiga = null;
  try { antiga = Number(prop.getValue()); } catch (e0) {}
  try {
    prop.setValue(escala, true);
    if (prop.getValue && Math.abs(Number(prop.getValue()) - escala) >= 0.05) {
      throw new Error("escala recusada");
    }
    return { ok: true, escala: escala };
  } catch (e1) {
    try { if (antiga !== null) { prop.setValue(antiga, true); } } catch (e2) {}
    return { ok: false, motivo: "motion_recusou" };
  }
}

/* Adjustment layers importadas de outro .prproj mentem sobre a geometria no
   DOM: Motion mostra 100%, mas o Premiere as rasteriza como um quadrado do
   tamanho do menor lado da sequencia. Compensamos o quadrado VISUAL, nao os
   5000x5000 declarados no item do projeto. */
function _grEscalaAdjustmentLayerPremiere(seqW, seqH) {
  seqW = Number(seqW); seqH = Number(seqH);
  if (!(seqW > 0 && seqH > 0)) { return 0; }
  return Math.max(seqW, seqH) / Math.min(seqW, seqH) * 100 * 1.02;
}

function _grPreencherAdjustmentLayer(clipe, seqW, seqH) {
  if (_grMotionTemKeyframes(clipe)) { return { ok: false, motivo: "keyframes" }; }
  var escala = _grEscalaAdjustmentLayerPremiere(seqW, seqH);
  var prop = _grMotionProp(clipe, GR_SCALE_NAMES);
  if (!(escala > 0) || !prop || !prop.setValue) {
    return { ok: false, motivo: !(escala > 0) ? "sem_dimensoes" : "sem_scale" };
  }
  try {
    prop.setValue(escala, true);
    if (prop.getValue && Math.abs(Number(prop.getValue()) - escala) >= 0.05) {
      throw new Error("escala recusada");
    }
    return { ok: true, escala: escala };
  } catch (e0) { return { ok: false, motivo: "motion_recusou" }; }
}

function _grTempo(seg) {
  var t = new Time();
  t.seconds = seg;
  return t;
}

/* Deixa SO este clipe selecionado - applyLumetriPreset age sobre a selecao. */
function _grSelecionarSo(seq, clipe) {
  var t, c;
  for (t = 0; t < seq.videoTracks.numTracks; t++) {
    var tv = seq.videoTracks[t];
    for (c = 0; c < tv.clips.numItems; c++) {
      try { tv.clips[c].setSelected(false, true); } catch (e0) {}
    }
  }
  for (t = 0; t < seq.audioTracks.numTracks; t++) {
    var ta = seq.audioTracks[t];
    for (c = 0; c < ta.clips.numItems; c++) {
      try { ta.clips[c].setSelected(false, true); } catch (e1) {}
    }
  }
  try { clipe.setSelected(true, true); return true; } catch (e2) { return false; }
}

/* Acha a camada do DECUPA.VIDEO ja aplicada. Devolve {trilha, clipe} ou null. */
function _grCamadaExistente(seq, nome) {
  var alvo = _grNorm(nome);
  for (var t = seq.videoTracks.numTracks - 1; t >= 0; t--) {
    var tr = seq.videoTracks[t];
    for (var c = 0; c < tr.clips.numItems; c++) {
      if (_grNorm(tr.clips[c].name) === alvo) {
        return { trilha: t, clipe: c, item: tr.clips[c] };
      }
    }
  }
  return null;
}

function _grToken(job) {
  return String((job && job.transacao) || "sem-transacao").replace(/[^0-9A-Za-z_-]/g, "_");
}

function _grNomeNovo(job, nome) {
  return String(nome) + " [NOVO " + _grToken(job) + "]";
}

function _grNomeAnterior(job, nome) {
  return String(nome) + " [ANTERIOR " + _grToken(job) + "]";
}

function gradingEstado() {
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var largura = 0, altura = 0;
  try {
    var settings = seq.getSettings();
    largura = _grNum(settings.videoFrameWidth, 0);
    altura = _grNum(settings.videoFrameHeight, 0);
  } catch (e0) {}
  var nomeItem = _grNomeItem();
  var item = _grItemCamada(app.project.rootItem, 0, nomeItem) ||
    _grItemCamada(app.project.rootItem, 0, null);
  var jaTem = _grCamadaExistente(seq, GR_NOME_PADRAO);
  var jaTemHalation = _grCamadaExistente(seq, GR_NOME_HALATION) ||
    _grCamadaExistente(seq, "hallation") || _grCamadaExistente(seq, "halation");
  var out = {
    sequencia: seq.name,
    largura: largura,
    altura: altura,
    fim: _grFimSeq(seq),
    trilhas: seq.videoTracks.numTracks,
    topo_ocupado: _grTopoOcupado(seq, null),
    tem_item_no_bin: item ? true : false,
    item_no_bin: item ? item.name : "",
    item_necessario: nomeItem,
    ja_aplicado: jaTem ? true : false,
    faixa_aplicada: jaTem ? (jaTem.trilha + 1) : 0,
    halation_aplicado: jaTemHalation ? true : false,
    faixa_halation: jaTemHalation ? (jaTemHalation.trilha + 1) : 0
  };
  return "OK " + _grJson(out);
}

/* Traz para o bin a camada 5000x5000 criada no Premiere e distribuida com a
   extensao. O quadrado cobre tanto sequencias horizontais quanto verticais. */
function gradingCriarCamada(caminhoModelo, nomeDestino) {
  var modelo = String(caminhoModelo || "");
  if (!modelo) { return "ERRO [modelo] sem caminho do projeto-modelo"; }
  var destino = String(nomeDestino || "");
  if (!destino) { return "ERRO [modelo] sem nome da camada de ajuste"; }
  var existente = _grItemCamada(app.project.rootItem, 0, destino);
  if (existente) {
    return "OK " + _grJson({ importou: false, reutilizou: true, nome: existente.name });
  }
  var f = new File(modelo);
  if (!f.exists) { return "ERRO [modelo] nao achei o arquivo " + modelo; }
  var camadasAntes = [], idsAntes = {};
  _grColetarCamadas(app.project.rootItem, 0, camadasAntes);
  for (var a = 0; a < camadasAntes.length; a++) {
    try { idsAntes[String(camadasAntes[a].nodeId)] = true; } catch (e0) {}
  }
  var antes = app.project.rootItem.children.numItems;
  var ok = false;
  /* import-na-raiz-ok: nao e midia do cliente — e o .prproj MODELO da camada de
     ajuste, que viaja dentro da extensao. A deteccao abaixo compara com o
     snapshot varrido da raiz; mudar o destino pede aceite vivo no Premiere. */
  try { ok = app.project.importFiles([modelo], true, app.project.rootItem, false); }
  catch (e) { return "ERRO [importar] " + (e.message || e); }
  var item = _grItemCamada(app.project.rootItem, 0, destino);
  var itemNovo = false;
  if (!item) {
    var camadasDepois = [];
    _grColetarCamadas(app.project.rootItem, 0, camadasDepois);
    for (var d = 0; d < camadasDepois.length; d++) {
      var id = "";
      try { id = String(camadasDepois[d].nodeId); } catch (e1) {}
      if (!idsAntes[id]) { item = camadasDepois[d]; itemNovo = true; break; }
    }
  }
  /* O Premiere pode aceitar o .prproj e deduplicar a midia sintetica. Nesse
     caso nenhum nodeId novo aparece: reutilizamos a adjustment layer valida que
     ele manteve no projeto e seguimos para insercao + efeitos. */
  if (!item) { item = _grItemCamada(app.project.rootItem, 0, null); }
  if (!item) {
    return "ERRO [importar] o Premiere aceitou o modelo mas nenhuma camada apareceu";
  }
  if (itemNovo) {
    try { item.name = destino; } catch (e2) {
      return "ERRO [importar] a camada entrou mas nao consegui identificar o tamanho dela";
    }
  }
  return "OK " + _grJson({
    importou: ok,
    reutilizou: !itemNovo,
    nome: item.name,
    itens_antes: antes,
    itens_depois: app.project.rootItem.children.numItems
  });
}

/* Lista os presets do Lumetri que o DECUPA.VIDEO instalou. E assim que a UI sabe
   quais .cube ja estao disponiveis de verdade. Os prefixos "VIBE - " e "VIDEO - "
   continuam valendo: sao as mesmas instalacoes, feitas antes do produto trocar de
   nome, e o Premiere so releria a lista de looks se fosse reiniciado. */
var GR_PREFIXOS_PRESET = ["DECUPA.VIDEO - ", "VIBE - ", "VIDEO - "];

function gradingLooks() {
  var lista = [];
  try { lista = app.project.getAllLumetriPresetsList() || []; } catch (e) {
    return "ERRO [presets] este Premiere nao expoe a lista de looks";
  }
  var nossos = [];
  for (var i = 0; i < lista.length; i++) {
    for (var p = 0; p < GR_PREFIXOS_PRESET.length; p++) {
      if (String(lista[i]).indexOf(GR_PREFIXOS_PRESET[p]) === 0) {
        nossos.push(lista[i]);
        break;
      }
    }
  }
  // o locale diz QUAL arquivo de fabrica o Premiere le (LocalizedPresets/<locale>);
  // sem ele o registrador teria que reescrever os dez presentes, 24 MB cada
  var loc = "";
  try { loc = String($.locale || ""); } catch (eLoc) { loc = ""; }
  return "OK " + _grJson({ presets: nossos, total: lista.length, locale: loc });
}

function gradingRemover() {
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var nomes = [GR_NOME_PADRAO, GR_NOME_HALATION, "hallation", "halation"];
  var n = 0;
  for (var i = 0; i < nomes.length; i++) {
    var achado = _grCamadaExistente(seq, nomes[i]);
    while (achado) {
      try { achado.item.remove(false, false); n++; } catch (e) { break; }
      achado = _grCamadaExistente(seq, nomes[i]);
      if (n > 20) { break; }
    }
  }
  return "OK " + _grJson({ removidos: n });
}

function _grInserirCamada(seq, item, nome, fim, dims, estado) {
  var idxTrilha = _grFaixaLivre(seq, estado);
  if (idxTrilha < 0) { return { erro: "ERRO SEM_TRACK sem faixa livre acima e nao consegui criar uma" }; }
  app.project.activeSequence = seq;
  var trilha = seq.videoTracks[idxTrilha];
  try { trilha.overwriteClip(item, _grTempo(0)); }
  catch (e0) { return { erro: "ERRO [inserir] nao consegui pousar a camada na faixa V" + (idxTrilha + 1) }; }
  if (trilha.clips.numItems === 0) { return { erro: "ERRO [inserir] a camada nao entrou na faixa" }; }
  var clipe = trilha.clips[0];
  try { clipe.end = _grTempo(fim); } catch (e1) {
    estado.avisos.push("a camada '" + nome + "' entrou mas nao estiquei ate o fim");
  }
  try { clipe.name = nome; } catch (e2) {}
  var ehAjuste = false;
  try { ehAjuste = clipe.isAdjustmentLayer(); } catch (e3) {}
  if (!ehAjuste) {
    try { clipe.remove(false, false); } catch (e4) {}
    return { erro: "ERRO SEM_CAMADA o item '" + item.name + "' nao e uma camada de ajuste" };
  }
  var srcDims = _grDimDoNome(item.name) || dims;
  var quadro = _grPreencherQuadro(clipe, dims.largura, dims.altura,
    srcDims.largura, srcDims.altura);
  if (!quadro.ok) {
    try { clipe.remove(false, false); } catch (e5) {}
    return { erro: "ERRO [quadro] nao consegui preencher a camada na tela inteira" };
  }
  return { clipe: clipe, trilha: idxTrilha, faixa: idxTrilha + 1, escala: quadro.escala };
}

function gradingAplicar(jobJson) {
  var job = _grParse(jobJson) || {};
  var nome = job.nome || GR_NOME_PADRAO;
  var cfgLut = job.lut || {};
  var cfgBloom = job.bloom || {};
  var cfgHal = job.halation || {};
  var estado = { avisos: [], aplicados: [] };

  /* --- GATE: tudo conferido antes da primeira mutacao --- */
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var fim = _grFimSeq(seq);
  if (fim <= 0) { return "ERRO [contexto] a sequencia esta vazia"; }
  var dims = { largura: 0, altura: 0 };
  try {
    var settings = seq.getSettings();
    dims.largura = _grNum(settings.videoFrameWidth, 0);
    dims.altura = _grNum(settings.videoFrameHeight, 0);
  } catch (ed) {}
  var item = _grItemCamada(app.project.rootItem, 0, _grNomeItem()) ||
    _grItemCamada(app.project.rootItem, 0, null);
  if (!item) { return "ERRO SEM_CAMADA nenhuma camada de ajuste no projeto"; }
  var ligados = 0;
  if (cfgLut.ligado) { ligados++; }
  if (cfgBloom.ligado) { ligados++; }
  if (cfgHal.ligado) { ligados++; }
  if (!ligados) { return "ERRO [config] nada ligado nas configuracoes do grading"; }
  try { app.enableQE(); } catch (eq) { return "ERRO [qe] o Premiere nao liberou o motor de efeitos"; }

  /* --- transacao: o acabamento anterior fica intacto ate o novo passar --- */
  var anterior = _grCamadaExistente(seq, nome);
  var anteriorHal = _grCamadaExistente(seq, GR_NOME_HALATION) ||
    _grCamadaExistente(seq, "hallation") || _grCamadaExistente(seq, "halation");
  var recriado = (anterior || anteriorHal) ? true : false;
  var nomeNovo = _grNomeNovo(job, nome);
  var nomeHalNovo = _grNomeNovo(job, GR_NOME_HALATION);

  var principal = null, halation = null;
  var precisaPrincipal = cfgBloom.ligado || cfgLut.ligado;
  var aplicadosAntesPrincipal = estado.aplicados.length;

  /* Reserva primeiro a camada propria do Halation. Ela fica na faixa de baixo,
     exatamente como o preset de referencia montado pelo editor. O efeito so e
     adicionado depois de Bloom + Lumetri para manter a ordem de execucao. */
  if (cfgHal.ligado) {
    halation = _grInserirCamada(seq, item, nomeHalNovo, fim, dims, estado);
    if (halation.erro) { estado.avisos.push(halation.erro.replace(/^ERRO\s*/, "")); halation = null; }
  }

  if (precisaPrincipal) {
    principal = _grInserirCamada(seq, item, nomeNovo, fim, dims, estado);
    if (principal.erro) {
      if (halation) { try { halation.clipe.remove(false, false); } catch (ePH) {} }
      return principal.erro;
    }
  }

  /* 1) Bloom entra primeiro na camada principal. */
  if (principal && cfgBloom.ligado) {
    var qePrincipal = _grQeClipe(principal.trilha, 0);
    if (qePrincipal && _grAplicarGlow(principal.clipe, qePrincipal, GR_BLOOM, estado)) {
      estado.aplicados.push("bloom");
    } else if (!qePrincipal) { estado.avisos.push("o motor de efeitos nao achou a camada do bloom"); }
  }

  /* 2) Lumetri entra depois do Bloom, na mesma camada principal. */
  if (principal && cfgLut.ligado) {
    var nomePreset = String(cfgLut.preset || "");
    if (!nomePreset) {
      estado.avisos.push("nenhum look escolhido");
    } else if (!_grSelecionarSo(seq, principal.clipe)) {
      estado.avisos.push("nao consegui selecionar a camada para o look");
    } else {
      var okPreset = false;
      try { okPreset = app.project.applyLumetriPreset(nomePreset); } catch (e7) { okPreset = false; }
      if (!okPreset) {
        estado.avisos.push("o look '" + nomePreset + "' nao esta instalado no Premiere");
      } else {
        var lum = _grComponentePorNome(principal.clipe, GR_LUMETRI);
        if (!lum) {
          estado.avisos.push("o look entrou mas nao consegui ajusta-lo");
        } else {
          /* o molde do preset traz correcoes basicas: zeradas, sobra so o look */
          var lookConfigurado = true;
          for (var n = 0; n < GR_NEUTROS.length; n++) {
            if (!_grSet(_grParam(lum, GR_NEUTROS[n][0], []), GR_NEUTROS[n][1])) {
              lookConfigurado = false;
              estado.avisos.push("nao consegui neutralizar o parametro " +
                GR_NEUTROS[n][0] + " do look");
            }
          }
          var forca = _grNum(cfgLut.intensidade, 100);
          if (forca < 0) { forca = 0; }
          if (forca > 100) { forca = 100; }
          if (!_grSet(_grParam(lum, GR_IDX_INTENSIDADE, []), forca)) {
            lookConfigurado = false;
            estado.avisos.push("nao consegui ajustar a intensidade do look");
          }
          if (lookConfigurado) { estado.aplicados.push("look"); }
        }
      }
    }
  }

  if (principal && estado.aplicados.length === aplicadosAntesPrincipal) {
    try { principal.clipe.remove(false, false); } catch (eVazia) {}
    principal = null;
  }

  /* 3) Por ultimo entra o efeito do Halation, na camada propria de baixo. */
  if (halation) {
    var qeHal = _grQeClipe(halation.trilha, 0);
    if (qeHal && _grAplicarGlow(halation.clipe, qeHal, GR_HALATION, estado)) {
      estado.aplicados.push("halation");
    } else {
      estado.avisos.push("nao consegui colocar o brilho vermelho do halation");
      try { halation.clipe.remove(false, false); } catch (eHal) {}
      halation = null;
    }
  }

  var precisaAjuste = false;
  for (var a = 0; a < estado.aplicados.length; a++) {
    if (estado.aplicados[a] === "bloom" || estado.aplicados[a] === "halation") {
      precisaAjuste = true;
    }
  }

  var faltantes = [];
  if (cfgLut.ligado && !_grTem(estado.aplicados, "look")) { faltantes.push("look"); }
  if (cfgBloom.ligado && !_grTem(estado.aplicados, "bloom")) { faltantes.push("bloom"); }
  if (cfgHal.ligado && !_grTem(estado.aplicados, "halation")) { faltantes.push("halation"); }
  if (faltantes.length) {
    return "ERRO [efeitos] o novo grading ficou incompleto (" + faltantes.join(", ") +
      "); mantive o anterior: " + estado.avisos.join("; ");
  }
  return "OK " + _grJson({
    faixa: principal ? principal.faixa : (halation ? halation.faixa : 0),
    faixa_principal: principal ? principal.faixa : 0,
    faixa_halation: halation ? halation.faixa : 0,
    inicio: 0,
    fim: fim,
    recriado: recriado,
    aplicados: estado.aplicados,
    ajustar: precisaAjuste,
    escala: principal ? principal.escala : (halation ? halation.escala : 100),
    avisos: estado.avisos
  });
}

/* Adiciona uma instancia do Brilho para VR. So adiciona: quem configura e o
   _grAjustarGlow, numa passada seguinte - o DOM do componente recem-criado so
   aceita setValue depois que o Premiere recupera o proprio clipe. */
function _grAplicarGlow(clipe, qeClipe, efeito, estado) {
  var antes = clipe.components.numItems;
  var fx = _grEfeito(efeito);
  if (!fx) { estado.avisos.push("o efeito de brilho nao existe neste Premiere"); return false; }
  try { qeClipe.addVideoEffect(fx); } catch (e0) {
    estado.avisos.push("falha ao adicionar o brilho: " + (e0.message || e0));
    return false;
  }
  try { $.sleep(60); } catch (e1) {}
  if (clipe.components.numItems <= antes) {
    estado.avisos.push("o brilho nao entrou na camada");
    return false;
  }
  return true;
}

function _grComponentesGlow(clipe, efeito) {
  var achados = [];
  for (var i = 0; i < clipe.components.numItems; i++) {
    var dn = "";
    try { dn = _grNorm(clipe.components[i].displayName); } catch (e0) { continue; }
    for (var j = 0; j < efeito.names.length; j++) {
      if (dn === _grNorm(efeito.names[j])) { achados.push(clipe.components[i]); break; }
    }
  }
  return achados;
}

/* Configura a N-esima instancia do Brilho para VR (0 = a de baixo/bloom). */
function _grAjustarGlow(clipe, ordem, cfg, estado, rotulo, efeito, parametros) {
  var achados = _grComponentesGlow(clipe, efeito);
  if (ordem >= achados.length) {
    estado.avisos.push("nao achei o brilho do " + rotulo + " para ajustar");
    return false;
  }
  var comp = achados[ordem];
  var completo = true;
  for (var k = 0; k < parametros.length; k++) {
    var p = parametros[k];
    if (cfg[p.chave] === undefined || cfg[p.chave] === null) { continue; }
    if (!_grSet(_grParam(comp, p.idx, p.names), _grNum(cfg[p.chave], 0))) {
      estado.avisos.push("nao consegui ajustar " + p.chave + " do " + rotulo);
      completo = false;
    }
  }
  if (efeito === GR_BLOOM) {
    if (!_grSet(_grParam(comp, 9, ["Tamanho uniforme", "Uniform Size"]), false)) {
      estado.avisos.push("nao consegui liberar largura e altura separadas do bloom");
      completo = false;
    }
    /* Indices medidos ao vivo em 26/08/2026 (Brilho magico, 32 params):
       14 = "Cor", 16 = "Cor ambiente". Os nomes entram como rede: se um dia o
       indice sair do lugar, _grParam acha pelo displayName. */
    var cores = [
      [14, cfg.cor, "cor", ["Cor", "Color"]],
      [16, cfg.corAmbiente, "cor ambiente", ["Cor ambiente", "Ambient Color"]]
    ];
    for (var ci = 0; ci < cores.length; ci++) {
      var rgb = cores[ci][1] || {};
      var cp = _grParam(comp, cores[ci][0], cores[ci][3]);
      if (!_grSetCor(cp, _grNum(rgb.r, 255), _grNum(rgb.g, 255), _grNum(rgb.b, 255))) {
        estado.avisos.push("nao consegui ajustar " + cores[ci][2] + " do bloom");
        completo = false;
      }
    }
  }
  if (efeito === GR_HALATION && cfg.tonalizar !== undefined && cfg.tonalizar !== null) {
    var usarTom = cfg.tonalizar ? true : false;
    var ligaTom = _grParam(comp, 8, []);
    if (!_grSet(ligaTom, usarTom)) {
      estado.avisos.push("nao consegui ajustar a tonalidade do " + rotulo);
      completo = false;
    }
    if (usarTom) {
      /* Indice 9 = "Cor da tonalidade" (medido em 26/08/2026, Brilho para VR,
         10 params). Mesmo conserto do bloom: setColorValue devolve true, e o
         codigo antigo exigia 0 — a cor entrava e o motor dizia que falhou. */
      var cor = _grParam(comp, 9, ["Cor da tonalidade", "Tint Color"]);
      var r = Math.max(0, Math.min(255, Math.round(_grNum(cfg.vermelho, 255))));
      var g = Math.max(0, Math.min(255, Math.round(_grNum(cfg.verde, 0))));
      var b = Math.max(0, Math.min(255, Math.round(_grNum(cfg.azul, 0))));
      if (!_grSetCor(cor, r, g, b)) {
        estado.avisos.push("nao consegui definir a cor quente do " + rotulo);
        completo = false;
      }
    }
  }
  return completo;
}

/* Configura cada brilho em sua camada: Bloom na principal e Halation na camada
   propria de baixo. Chamada separada porque os setValue precisam de outra volta. */
function gradingAjustar(jobJson) {
  var job = _grParse(jobJson) || {};
  var nome = job.nome || GR_NOME_PADRAO;
  var estado = { avisos: [], aplicados: [] };
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var principal = _grCamadaExistente(seq, _grNomeNovo(job, nome));
  var camadaHal = _grCamadaExistente(seq, _grNomeNovo(job, GR_NOME_HALATION));
  var desejados = 0;
  if (job.bloom && job.bloom.ligado) { desejados++; }
  if (job.halation && job.halation.ligado) { desejados++; }
  if (job.bloom && job.bloom.ligado) {
    if (!principal) { estado.avisos.push("nao achei a camada principal para ajustar o bloom"); }
    else if (_grAjustarGlow(principal.item, 0, job.bloom, estado, "bloom",
        GR_BLOOM, GR_BLOOM_PARAMS)) {
      estado.aplicados.push("bloom");
    }
  }
  if (job.halation && job.halation.ligado) {
    if (!camadaHal) { estado.avisos.push("nao achei a camada propria do halation"); }
    else if (_grAjustarGlow(camadaHal.item, 0, job.halation, estado, "halation",
        GR_HALATION, GR_HALATION_PARAMS)) {
      estado.aplicados.push("halation");
    }
  }
  if (estado.aplicados.length !== desejados) {
    return "ERRO [efeitos] nao consegui configurar por completo Bloom e Halation nas camadas certas: " +
      estado.avisos.join("; ");
  }
  return "OK " + _grJson({ ajustados: estado.aplicados, avisos: estado.avisos });
}

/* Ultimo comando do fluxo. Presets e efeitos podem fazer o Premiere reconstruir
   Motion; por isso a escala definitiva acontece depois de TODO o grading. */
function gradingPreencherFinal(jobJson) {
  var job = _grParse(jobJson) || {};
  var nome = job.nome || GR_NOME_PADRAO;
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var dims = { largura: 0, altura: 0 };
  try {
    var settings = seq.getSettings();
    dims.largura = _grNum(settings.videoFrameWidth, 0);
    dims.altura = _grNum(settings.videoFrameHeight, 0);
  } catch (e0) {}
  var principal = _grCamadaExistente(seq, _grNomeNovo(job, nome));
  var camadaHal = _grCamadaExistente(seq, _grNomeNovo(job, GR_NOME_HALATION));
  var escalas = {}, erros = [];
  if (principal) {
    var qp = _grPreencherAdjustmentLayer(principal.item, dims.largura, dims.altura);
    if (qp.ok) { escalas.principal = qp.escala; }
    else { erros.push("principal: " + qp.motivo); }
  }
  if (camadaHal) {
    var qh = _grPreencherAdjustmentLayer(camadaHal.item, dims.largura, dims.altura);
    if (qh.ok) { escalas.halation = qh.escala; }
    else { erros.push("halation: " + qh.motivo); }
  }
  if ((!principal && !camadaHal) || erros.length) {
    return "ERRO [quadro final] " + (!principal && !camadaHal ?
      "nao achei as camadas do grading" : erros.join("; "));
  }
  return "OK " + _grJson({ escalas: escalas, largura: dims.largura, altura: dims.altura });
}

function gradingReverter(jobJson) {
  var job = _grParse(jobJson) || {};
  var nome = job.nome || GR_NOME_PADRAO;
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var nomes = [_grNomeNovo(job, nome), _grNomeNovo(job, GR_NOME_HALATION)];
  var removidos = 0;
  for (var i = 0; i < nomes.length; i++) {
    var achado = _grCamadaExistente(seq, nomes[i]);
    while (achado) {
      try { achado.item.remove(false, false); removidos++; } catch (e0) { break; }
      achado = _grCamadaExistente(seq, nomes[i]);
      if (removidos > 4) { break; }
    }
  }
  return "OK " + _grJson({ revertido: true, removidos: removidos });
}

function gradingConfirmar(jobJson) {
  var job = _grParse(jobJson) || {};
  var nome = job.nome || GR_NOME_PADRAO;
  var seq = _grSeq();
  if (!seq) { return "ERRO [contexto] nenhuma sequencia aberta"; }
  var precisaPrincipal = !!((job.lut && job.lut.ligado) || (job.bloom && job.bloom.ligado));
  var precisaHal = !!(job.halation && job.halation.ligado);
  var novo = _grCamadaExistente(seq, _grNomeNovo(job, nome));
  var novoHal = _grCamadaExistente(seq, _grNomeNovo(job, GR_NOME_HALATION));
  if ((precisaPrincipal && !novo) || (precisaHal && !novoHal)) {
    return "ERRO [confirmar] o novo acabamento nao esta completo; mantive o anterior";
  }
  var anterior = _grCamadaExistente(seq, nome);
  var anteriorHal = _grCamadaExistente(seq, GR_NOME_HALATION) ||
    _grCamadaExistente(seq, "hallation") || _grCamadaExistente(seq, "halation");
  var backupNome = _grNomeAnterior(job, nome);
  var backupHalNome = _grNomeAnterior(job, GR_NOME_HALATION);
  try {
    if (anterior) { anterior.item.name = backupNome; }
    if (anteriorHal) { anteriorHal.item.name = backupHalNome; }
    if (novo) { novo.item.name = nome; }
    if (novoHal) { novoHal.item.name = GR_NOME_HALATION; }
  } catch (eNome) {
    try { if (novo) { novo.item.name = _grNomeNovo(job, nome); } } catch (eN0) {}
    try { if (novoHal) { novoHal.item.name = _grNomeNovo(job, GR_NOME_HALATION); } } catch (eN1) {}
    try { if (anterior) { anterior.item.name = nome; } } catch (eA0) {}
    try { if (anteriorHal) { anteriorHal.item.name = GR_NOME_HALATION; } } catch (eA1) {}
    return "ERRO [confirmar] nao consegui concluir a troca; mantive o acabamento anterior";
  }
  var avisos = [];
  if (anterior) {
    try { anterior.item.remove(false, false); }
    catch (eR0) { avisos.push("a camada anterior ficou guardada como '" + backupNome + "'"); }
  }
  if (anteriorHal) {
    try { anteriorHal.item.remove(false, false); }
    catch (eR1) { avisos.push("o halation anterior ficou guardado como '" + backupHalNome + "'"); }
  }
  return "OK " + _grJson({ confirmado: true, avisos: avisos });
}

"grading.jsx carregado";
