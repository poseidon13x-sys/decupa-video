/* grading.js — o botao GRADING da aba Livre: o look do canal por cima de tudo.
 *
 * Aplica na faixa livre acima da timeline inteira. Bloom + look ficam na camada
 * principal; o Halation usa uma camada propria logo abaixo, como o preset do
 * editor. Cada item tem liga/desliga e valores digitaveis no lapis.
 *
 * Quem faz o que:
 *   grading.jsx        move a camada e escreve os efeitos
 *   grading_presets.py instala os .cube como presets do Lumetri (unica rota que
 *                      carrega um arquivo proprio; exige reiniciar o Premiere)
 *   assets/projeto/camada-de-ajuste.prproj  projeto-modelo importado quando o
 *                      projeto do editor ainda nao tem camada de ajuste
 *
 * ES5 puro, sem modulos: pendura VIBE.grading e VIBE.acoes.grading.
 */
(function () {
  "use strict";

  var VIBE = window.VIBE = window.VIBE || {};
  var cfg = VIBE.config || {};
  var env = VIBE.env || {};
  var ponte = VIBE.ponte;
  var ui = VIBE.ui;
  /* lido na hora de usar, nao na carga: o ambiente do painel pode ficar pronto
     depois deste arquivo (e os testes montam o env por fora) */
  function isCEP() { return !!(VIBE.env && VIBE.env.isCEP); }
  function isMac() { return !!(VIBE.env && VIBE.env.isMac); }
  function fsDo() { return (VIBE.env && VIBE.env.fs) || null; }

  var NOME_CAMADA = "GRADING (DECUPA.VIDEO)";
  var NOME_ITEM_CAMADA = "Camada de ajuste (DECUPA.VIDEO 5000x5000)";
  var PREFIXO_PRESET = "DECUPA.VIDEO - ";
  /* Instalacoes anteriores ao rebranding gravaram o mesmo preset com o nome
     antigo do produto — duas geracoes: "VIBE - " e "VIDEO - ". O .cube apontado
     e o mesmo: reconhecer os legados evita mandar o editor reinstalar (e
     reiniciar o Premiere) o que ele ja tem. */
  var PREFIXOS_LEGADOS = ["VIBE - ", "VIDEO - "];
  // Nenhum LUT vem junto: quem usa aponta a própria pasta de .cube.
  var LUT_PADRAO = "";

  /* O look comeca desligado porque depende de um .cube de quem usa; ligar e
     escolher o arquivo e um gesto so. O brilho entra como acabamento. */
  var PADRAO = {
    lutLigado: false,
    lut: LUT_PADRAO,
    lutIntensidade: 100,
    bloomLigado: true,
    bloomIntensidade: 42,
    bloomDestaques: 17.2,
    bloomTamanho: 127,
    bloomLargura: 139,
    bloomAltura: 146,
    bloomAngulo: 0,
    bloomVolumetrico: 0,
    bloomVibracao: 74,
    bloomColorir: 0,
    bloomQuantidadeAmbiente: 5,
    bloomRemoverSaturacao: 23,
    bloomAberracao: 29,
    bloomModoMesclagem: 0,
    bloomOpacidadeOrigem: 100,
    bloomCorR: 255, bloomCorG: 255, bloomCorB: 255,
    bloomAmbienteR: 0, bloomAmbienteG: 128, bloomAmbienteB: 255,
    bloomPresetVersao: 5,
    halationLigado: false,
    halationLimiar: 0.92,
    halationRaio: 12,
    halationIntensidade: 0.6,
    halationSaturacao: 1.6,
    halationVermelho: 255,
    halationVerde: 0,
    halationAzul: 0,
    halationPresetVersao: 4
  };

  /* FAIXA REAL de cada campo do lapis. Uma tabela so, ao lado do PADRAO.

     Como foram medidas (26/08/2026, Premiere 26.3.2, ao vivo): setValue(±1e9)
     em cada parametro do efeito e depois getValue() — o efeito TRAVA no teto e
     no piso e devolve o proprio limite; os valores originais foram devolvidos no
     fim. Duas nao vieram dai, e cada uma diz de onde veio.

     O Premiere nao expoe min/max por script (sondado no mesmo dia: um parametro
     de efeito so oferece displayName + get/setValue, e o QE so tem
     getParamList / getParamValue / getParamControlValue, que devolve "0"). Por
     isso a medicao por saturacao — e por isso nenhuma linha aqui pode ser
     palpite: o campo fonte e obrigatorio, e o teste reprova quem nao tiver. */
  var MEDIDO = "medido ao vivo em 26/08/2026 (Premiere 26.3.2): setValue(±1e9) trava no limite";
  var LIMITES = {
    // ---- Look (Lumetri). O molde de preset carrega a faixa de cada parametro;
    // a do look e 0..200 — o palpite obvio (0..100) estaria ERRADO.
    lutIntensidade: { min: 0, max: 200, step: 1,
      fonte: "brain/cor/molde_preset_lumetri.xml, parametro Intensidade (0..200)" },

    // ---- Bloom (Brilho magico / Film Impact Wonder Glow)
    bloomIntensidade: { min: 0, max: 100, step: 1, fonte: MEDIDO },
    bloomDestaques: { min: 0, max: 100, step: 1, fonte: MEDIDO },
    bloomTamanho: { min: 0, max: 400, step: 1, fonte: MEDIDO },
    bloomLargura: { min: 0, max: 400, step: 1, fonte: MEDIDO },
    bloomAltura: { min: 0, max: 400, step: 1, fonte: MEDIDO },
    bloomVibracao: { min: 0, max: 100, step: 1, fonte: MEDIDO },
    bloomQuantidadeAmbiente: { min: 0, max: 100, step: 1, fonte: MEDIDO },
    bloomRemoverSaturacao: { min: 0, max: 100, step: 1, fonte: MEDIDO },
    bloomAberracao: { min: 0, max: 100, step: 1, fonte: MEDIDO },
    bloomOpacidadeOrigem: { min: 0, max: 100, step: 1, fonte: MEDIDO },

    // ---- Halation (Brilho para VR)
    // limiar de luma; o proprio rotulo do painel ja dizia (0-1)
    halationLimiar: { min: 0, max: 1, step: 0.01,
      fonte: "rotulo do painel «A partir de (0-1)» — limiar de luma" },
    halationRaio: { min: 0, max: 400, step: 1, fonte: MEDIDO },
    halationIntensidade: { min: 0, max: 10, step: 0.1, fonte: MEDIDO },
    halationSaturacao: { min: 0, max: 10, step: 0.1, fonte: MEDIDO },
    // o jsx corta a cor em 0..255 antes de mandar pro efeito
    halationVermelho: { min: 0, max: 255, step: 1, fonte: "clamp de cor em jsx/grading.jsx" },
    halationVerde: { min: 0, max: 255, step: 1, fonte: "clamp de cor em jsx/grading.jsx" },
    halationAzul: { min: 0, max: 255, step: 1, fonte: "clamp de cor em jsx/grading.jsx" }
  };

  // ------------------------------------------------------------------ utilidades
  function h(tag, cls, html) {
    var el = document.createElement(tag);
    if (cls) { el.className = cls; }
    if (html != null) { el.innerHTML = html; }
    return el;
  }

  function num(v, padrao) {
    var n = Number(String(v).replace(",", "."));
    return isNaN(n) ? padrao : n;
  }

  function migrarBloomPadrao(aj) {
    aj = aj || {};
    if (num(aj.bloomPresetVersao, 0) < 5) {
      var chavesBloom = ["bloomIntensidade", "bloomDestaques", "bloomTamanho",
        "bloomLargura", "bloomAltura", "bloomAngulo", "bloomVolumetrico",
        "bloomVibracao", "bloomColorir", "bloomQuantidadeAmbiente",
        "bloomRemoverSaturacao", "bloomAberracao", "bloomModoMesclagem",
        "bloomOpacidadeOrigem", "bloomCorR", "bloomCorG", "bloomCorB",
        "bloomAmbienteR", "bloomAmbienteG", "bloomAmbienteB"];
      for (var bi = 0; bi < chavesBloom.length; bi++) {
        aj[chavesBloom[bi]] = PADRAO[chavesBloom[bi]];
      }
      aj.bloomPresetVersao = 5;
    }
    if (num(aj.halationPresetVersao, 0) < 4) {
      var halVazio = aj.halationLimiar == null && aj.halationRaio == null &&
        aj.halationIntensidade == null && aj.halationSaturacao == null;
      var halV1 = num(aj.halationLimiar, 0.85) === 0.85 &&
        num(aj.halationRaio, 200) === 200 && num(aj.halationIntensidade, 0.35) === 0.35 &&
        num(aj.halationSaturacao, 1.6) === 1.6;
      var halV3 = num(aj.halationLimiar, 0.9) === 0.9 &&
        num(aj.halationRaio, 10) === 10 && num(aj.halationIntensidade, 1.3) === 1.3 &&
        num(aj.halationSaturacao, 10) === 10;
      if (halVazio || halV1 || halV3) {
        aj.halationLimiar = PADRAO.halationLimiar;
        aj.halationRaio = PADRAO.halationRaio;
        aj.halationIntensidade = PADRAO.halationIntensidade;
        aj.halationSaturacao = PADRAO.halationSaturacao;
        aj.halationVermelho = PADRAO.halationVermelho;
        aj.halationVerde = PADRAO.halationVerde;
        aj.halationAzul = PADRAO.halationAzul;
      }
      aj.halationPresetVersao = 4;
    }
    return aj;
  }

  function norm(p) { return String(p || "").replace(/\\/g, "/"); }

  function raizExtensao() {
    var cep = VIBE.env && VIBE.env.cep, raw = "";
    try { raw = cep && cep.getSystemPath ? cep.getSystemPath("extension") : ""; } catch (e) {}
    try { raw = decodeURIComponent(String(raw || "")); } catch (e2) { raw = String(raw || ""); }
    return norm(raw).replace(/^file:\/+/i, "").replace(/\/+$/, "");
  }

  /* O painel pode apontar o brain para uma worktree isolada que ainda nao
     recebeu os assets do Grading. Prefere a worktree quando o arquivo existe,
     mas cai na copia autocontida da extensao em vez de gerar EvalScript error. */
  function arquivoRuntime(relativo, candidatoProjeto) {
    var fs = fsDo(), candidato = norm(candidatoProjeto || "");
    if (candidato && (!fs || !fs.existsSync || fs.existsSync(candidato))) { return candidato; }
    var ext = raizExtensao(), fallback = ext ? ext + "/" + String(relativo).replace(/^\/+/, "") : candidato;
    return fallback || candidato;
  }

  function jsxGrading() {
    return arquivoRuntime("jsx/grading.jsx", norm(cfg.JSX || "") + "/grading.jsx");
  }

  function assetGrading(relativo) {
    return arquivoRuntime(relativo, norm(cfg.PROJECT || "") + "/extension-vibe/" + relativo);
  }

  function pastaLutsPadrao() {
    return assetGrading("assets/luts");
  }

  function mem() {
    try {
      var m = ponte.lerMemoria();
      return (m && m.grading) ? m.grading : {};
    } catch (e) { return {}; }
  }

  function projetoAtualGrading() {
    try {
      var projeto = ponte.projetoAtual ? ponte.projetoAtual() : null;
      return projeto && projeto.id ? String(projeto.id) : "";
    } catch (e) { return ""; }
  }

  var _salvarPorProjeto = {};
  function salvarMem(patch, projetoDono) {  // debounce sem atravessar a troca A -> B
    var dono = arguments.length > 1 ? String(projetoDono || "") : projetoAtualGrading();
    var chave = dono || "__sem_projeto__";
    var pendente = _salvarPorProjeto[chave];
    if (!pendente) {
      pendente = _salvarPorProjeto[chave] = { dono: dono, patch: {}, timer: null };
    }
    for (var k in patch) { if (patch.hasOwnProperty(k)) { pendente.patch[k] = patch[k]; } }
    if (pendente.timer) { clearTimeout(pendente.timer); }
    pendente.timer = setTimeout(function () {
      var p = pendente.patch;
      delete _salvarPorProjeto[chave];
      if (pendente.dono && projetoAtualGrading() !== pendente.dono) { return; }
      try { ponte.salvarMemoria({ grading: p }); }
      catch (e) {
        if (ui && ui.toast) { ui.toast("Não consegui salvar a lista de looks; tente de novo.", "erro"); }
      }
    }, 350);
  }

  // ------------------------------------------------------------------ catalogo de looks
  /* Um look e um .cube em disco. Ele so pode ser aplicado depois de instalado
     como preset do Lumetri — por isso o catalogo carrega o estado "instalado". */
  function lerPasta(pasta) {
    var out = [];
    var fs = fsDo();
    if (!isCEP() || !fs || !pasta) { return out; }
    var nomes = [];
    try { nomes = fs.readdirSync(pasta); } catch (e) { return out; }
    for (var i = 0; i < nomes.length; i++) {
      if (!/\.cube$/i.test(nomes[i])) { continue; }
      var rotulo = nomes[i].replace(/\.cube$/i, "");
      out.push({ rotulo: rotulo, arquivo: norm(pasta) + "/" + nomes[i], preset: PREFIXO_PRESET + rotulo });
    }
    return out;
  }

  function catalogo(pastaEscolhida) {
    var m = mem();
    var itens = lerPasta(pastaLutsPadrao());
    var pastaExtra = pastaEscolhida || m.pastaLuts;
    var extra = pastaExtra ? lerPasta(pastaExtra) : [];
    var vistos = {}, todos = [];
    var junta = function (lista) {
      for (var i = 0; i < lista.length; i++) {
        if (vistos[lista[i].rotulo]) { continue; }
        vistos[lista[i].rotulo] = true;
        todos.push(lista[i]);
      }
    };
    junta(itens); junta(extra);
    var favs = m.favoritos || [], usos = m.usos || {}, recentes = m.recentes || [];
    for (var j = 0; j < todos.length; j++) {
      todos[j].favorito = favs.indexOf(todos[j].rotulo) >= 0;
      todos[j].usos = Number(usos[todos[j].rotulo]) || 0;
      todos[j].recente = recentes.indexOf(todos[j].rotulo);
    }
    todos.sort(function (a, b) {
      if (a.favorito !== b.favorito) { return a.favorito ? -1 : 1; }
      if (a.usos !== b.usos) { return b.usos - a.usos; }
      if (a.recente !== b.recente) {
        if (a.recente < 0) { return 1; }
        if (b.recente < 0) { return -1; }
        return a.recente - b.recente;
      }
      return a.rotulo.toLowerCase() < b.rotulo.toLowerCase() ? -1 : 1;
    });
    return todos;
  }

  function registrarUso(rotulo, projetoDono) {
    if (!rotulo) { return; }
    if (projetoDono && projetoAtualGrading() !== projetoDono) { return; }
    var m = mem(), usos = m.usos || {}, recentes = (m.recentes || []).slice();
    usos[rotulo] = (Number(usos[rotulo]) || 0) + 1;
    var i = recentes.indexOf(rotulo);
    if (i >= 0) { recentes.splice(i, 1); }
    recentes.unshift(rotulo);
    if (recentes.length > 12) { recentes.length = 12; }
    salvarMem({ usos: usos, recentes: recentes }, projetoDono);
  }

  /* Nomes de preset que o Premiere ja conhece. `null` = nao deu para perguntar:
     sem essa diferenca, "este Premiere nao tem look nenhum" e "nao consegui
     falar com o Premiere" viravam a mesma coisa e a ferramenta recusaria a toa. */
  var _localePremiere = "";

  function instalados() {
    if (!isCEP()) { return Promise.resolve([]); }
    return ponte.evalJsx("gradingLooks", [], cfg.JSX + "/grading.jsx", 20000)
      .then(function (resp) {
        var dados = ponte.jsonDe(resp);
        // o locale diz qual arquivo de fabrica o Premiere le; guardar aqui evita
        // o registrador ter que reescrever os dez presentes, 24 MB cada
        if (dados && dados.locale) { _localePremiere = String(dados.locale); }
        return (dados && dados.presets) ? dados.presets : null;
      })
      .catch(function () { return null; });
  }

  /* Nome do preset que o Premiere realmente tem para este look ("" se nenhum). */
  function presetInstalado(rotulo, nomes) {
    if (!nomes || !nomes.length) { return ""; }
    var candidatos = [PREFIXO_PRESET + rotulo], i, j;
    for (i = 0; i < PREFIXOS_LEGADOS.length; i++) {
      candidatos.push(PREFIXOS_LEGADOS[i] + rotulo);
    }
    for (i = 0; i < candidatos.length; i++) {
      for (j = 0; j < nomes.length; j++) {
        if (nomes[j] === candidatos[i]) { return candidatos[i]; }
      }
    }
    return "";
  }

  function alternarFavorito(rotulo, projetoDono) {
    if (projetoDono && projetoAtualGrading() !== projetoDono) { return false; }
    var m = mem();
    var favs = (m.favoritos || []).slice();
    var i = favs.indexOf(rotulo);
    if (i >= 0) { favs.splice(i, 1); } else { favs.push(rotulo); }
    salvarMem({ favoritos: favs }, projetoDono);
    return favs.indexOf(rotulo) >= 0;
  }

  // ------------------------------------------------------------------ previa do look
  /* Uma tira de cores passada pelo .cube, em canvas. E a lei da casa: nada que
     mexe em imagem entra sem o editor ver antes o que vai acontecer. */
  var _cacheCube = {};
  function lerCube(caminho) {
    if (_cacheCube[caminho] !== undefined) { return _cacheCube[caminho]; }
    var tab = null;
    var fs = fsDo();
    if (isCEP() && fs) {
      try {
        var txt = fs.readFileSync(caminho, "utf8");
        var linhas = txt.split(/\r?\n/);
        var lado = 0, dados = [];
        for (var i = 0; i < linhas.length; i++) {
          var ln = linhas[i].replace(/^\s+|\s+$/g, "");
          if (!ln || ln.charAt(0) === "#" || /^TITLE/i.test(ln)) { continue; }
          var mm = ln.match(/^LUT_3D_SIZE\s+(\d+)/i);
          if (mm) { lado = Number(mm[1]); continue; }
          if (/^(DOMAIN|LUT_1D)/i.test(ln)) { continue; }
          var p = ln.split(/\s+/);
          if (p.length >= 3) { dados.push([Number(p[0]), Number(p[1]), Number(p[2])]); }
        }
        if (lado > 1 && dados.length === lado * lado * lado) { tab = { lado: lado, dados: dados }; }
      } catch (e) { tab = null; }
    }
    _cacheCube[caminho] = tab;
    return tab;
  }

  function amostrar(tab, r, g, b) {          // vizinho mais proximo: e so uma previa
    var n = tab.lado - 1;
    var ir = Math.round(r * n), ig = Math.round(g * n), ib = Math.round(b * n);
    var v = tab.dados[ir + ig * tab.lado + ib * tab.lado * tab.lado];
    return v || [r, g, b];
  }

  function previa(caminho, largura, altura) {
    var cv = document.createElement("canvas");
    cv.width = largura; cv.height = altura;
    cv.className = "gd-previa";
    var ctx = cv.getContext("2d");
    var tab = lerCube(caminho);
    for (var x = 0; x < largura; x++) {
      var t = x / (largura - 1);
      for (var y = 0; y < altura; y++) {
        var s = y / (altura - 1);
        var r = t, g = t * (1 - s * 0.35) + s * 0.15, b = t * (1 - s * 0.7);
        if (tab) {
          var c = amostrar(tab, Math.min(1, r), Math.min(1, g), Math.min(1, b));
          r = c[0]; g = c[1]; b = c[2];
        }
        ctx.fillStyle = "rgb(" + Math.round(r * 255) + "," + Math.round(g * 255) + "," + Math.round(b * 255) + ")";
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return cv;
  }

  // ------------------------------------------------------------------ CSS proprio
  function css() {
    if (document.getElementById("gd-css")) { return; }
    var s = document.createElement("style");
    s.id = "gd-css";
    s.textContent = [
      ".gd-bloco{border:1px solid var(--linha,#2a2a32);border-radius:8px;padding:10px;margin-bottom:10px}",
      ".gd-cab{display:flex;align-items:center;gap:8px;margin-bottom:6px;",
      "cursor:pointer;user-select:none}",
      ".gd-cab b{flex:0 0 auto;font-size:12px}",
      ".gd-seta{flex:0 0 auto;opacity:.55;font-size:10px;width:10px}",
      ".gd-resumo{flex:1;min-width:0;font-size:11px;opacity:.7;text-align:right;",
      "overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".gd-cab.aberto .gd-seta{opacity:.9}",
      ".gd-cab.aberto .gd-resumo{opacity:0}",
      ".gd-corpo{margin-top:2px}",
      ".gd-acoes .b{flex:1;padding:9px 0;border-radius:6px;border:1px solid var(--linha,#2a2a32);background:transparent;",
      "color:var(--txt-tit,#fff);font:inherit;font-size:12px;font-weight:700;text-align:center;cursor:pointer}",
      ".gd-acoes .b:last-child{border-color:transparent;background:var(--c,var(--cor-lar));color:#1a1208}",
      ".gd-acoes .b:hover{filter:brightness(1.1)}",
      ".gd-chip{border:1px solid var(--linha,#2a2a32);background:transparent;color:inherit;",
      "border-radius:999px;padding:3px 10px;font-size:11px;cursor:pointer}",
      ".gd-chip.on{background:var(--acento,#6b7cff);border-color:transparent;color:#fff}",
      ".gd-campos{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
      ".gd-campo{display:flex;flex-direction:column;gap:3px;font-size:11px;opacity:.9}",
      ".gd-campo input{width:100%;box-sizing:border-box;background:var(--fundo2,#16161c);",
      "border:1px solid var(--linha,#2a2a32);color:inherit;border-radius:6px;padding:5px 7px;font-size:12px}",
      ".gd-lista{max-height:190px;overflow-y:auto;display:flex;flex-direction:column;gap:4px}",
      ".gd-item{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:6px;cursor:pointer;",
      "border:1px solid transparent;text-align:left;background:transparent;color:inherit;width:100%}",
      ".gd-item:hover{background:var(--fundo2,#16161c)}",
      ".gd-item.on{border-color:var(--acento,#6b7cff)}",
      ".gd-item .gd-nome{flex:1;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".gd-previa{border-radius:4px;flex:0 0 auto;image-rendering:pixelated}",
      ".gd-star{background:none;border:none;color:inherit;opacity:.45;cursor:pointer;font-size:13px;padding:0 2px}",
      ".gd-star.on{opacity:1;color:var(--ouro,#e8b84b)}",
      ".gd-falta{font-size:10px;opacity:.6;border:1px solid var(--linha,#2a2a32);border-radius:4px;padding:1px 5px}",
      ".gd-aviso{font-size:11px;opacity:.75;margin-top:6px;line-height:1.4}",
      ".gd-lut-acoes{display:flex;align-items:center;gap:8px;margin:7px 0}",
      ".gd-lut-acoes button{white-space:nowrap}",
      ".gd-pasta{font-size:10px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".gd-medida{display:flex;align-items:center;gap:7px}",
      ".gd-medida input[type=range]{flex:1 1 auto;min-width:0;width:auto;padding:0;",
      "background:transparent;border:none;accent-color:var(--acento,#6b7cff);cursor:pointer}",
      ".gd-medida .gd-numero{flex:0 0 58px;width:58px;text-align:right}",
      ".gd-numero.gd-fora{border-color:var(--ouro,#e8b84b)}",
      ".gd-acoes{display:flex;gap:8px;margin-top:10px}",
      ".gd-acoes button{flex:1}"
    ].join("");
    document.head.appendChild(s);
  }

  function dentroDaFaixa(v, lim) {
    return Math.max(lim.min, Math.min(lim.max, v));
  }

  /* Numero do jeito do editor: 0,6 e nao 0.6. */
  function comoTexto(v) {
    return String(v).replace(".", ",");
  }

  /* Um campo do lapis: slider + numero lado a lado, sincronizados nos DOIS
     sentidos. Tres leis:
     1) todo campo tem os dois — o valor esta sempre visivel e digitavel, nunca
        so na posicao do slider;
     2) a faixa vem da tabela LIMITES, que exige fonte: sem medicao, nao entra;
     3) valor fora da faixa e TRAVADO no limite. Isso nao e o painel cortando o
        editor: os limites sao os do proprio efeito (medidos por saturacao), e o
        Premiere trava no mesmo lugar de qualquer jeito — deixar 250 num campo
        0..200 seria a tela mentir sobre o que foi para a timeline. */
  function campoNumero(c, aj, aoMudar) {
    var lim = LIMITES[c.k] || null;
    var w = h("label", "gd-campo", "<span>" + c.label + "</span>");
    var linha = h("div", "gd-medida");
    var inp = h("input"), faixa = null;
    inp.type = "text";
    inp.className = "gd-numero";

    function aplicar(valor) {
      if (lim) { valor = dentroDaFaixa(valor, lim); }
      aj[c.k] = valor;
      inp.value = comoTexto(valor);
      if (faixa) { faixa.value = String(valor); }
      if (typeof aoMudar === "function") { aoMudar(); }
    }

    if (lim) {
      faixa = h("input");
      faixa.type = "range";
      faixa.className = "gd-faixa";
      faixa.min = String(lim.min);
      faixa.max = String(lim.max);
      faixa.step = String(lim.step);
      faixa.title = "de " + comoTexto(lim.min) + " a " + comoTexto(lim.max);
      faixa.addEventListener("input", function () {
        aplicar(num(faixa.value, PADRAO[c.k]));
      });
      linha.appendChild(faixa);
      inp.title = faixa.title;
    }
    inp.addEventListener("change", function () {
      aplicar(num(inp.value, PADRAO[c.k]));
    });
    aplicar(num(aj[c.k] == null ? PADRAO[c.k] : aj[c.k], PADRAO[c.k]));
    linha.appendChild(inp);
    w.appendChild(linha);
    return w;
  }

  // ------------------------------------------------------------------ painel do lapis
  function painel(host, api) {
    css();
    var projetoPainelId = projetoAtualGrading();
    var aj = migrarBloomPadrao(api.ajustes);
    var itens = catalogo();
    var jaInstalados = null;          // null = ainda nao perguntei ao Premiere

    /* Um bloco do lapis. Nasce MINIMIZADO toda vez que o popup abre — de
       proposito, sem lembrar o estado anterior: o editor abre o lapis para ver
       o que esta valendo, nao para rolar tres blocos abertos. O cabecalho
       fechado precisa entao dizer o essencial sozinho (o resumo), porque um
       bloco que so mostra o titulo esconde a informacao em vez de organizar. */
    var _resumos = [];
    function pintarResumos() {
      for (var i = 0; i < _resumos.length; i++) { _resumos[i](); }
    }

    function bloco(titulo, chaveLigado, campos, resumoDe) {
      var b = h("div", "gd-bloco");
      var cab = h("div", "gd-cab");
      var seta = h("span", "gd-seta", "&#9656;");   // ▸
      cab.appendChild(seta);
      cab.appendChild(h("b", null, titulo));
      var resumo = h("span", "gd-resumo");
      cab.appendChild(resumo);
      var chip = h("button", "gd-chip" + (aj[chaveLigado] ? " on" : ""),
        aj[chaveLigado] ? "ligado" : "desligado");
      chip.type = "button";
      chip.addEventListener("click", function (ev) {
        // ligar/desligar SEM abrir o bloco: o chip e um gesto proprio
        if (ev && ev.stopPropagation) { ev.stopPropagation(); }
        aj[chaveLigado] = !aj[chaveLigado];
        chip.className = "gd-chip" + (aj[chaveLigado] ? " on" : "");
        chip.textContent = aj[chaveLigado] ? "ligado" : "desligado";
        pintarResumos();
      });
      cab.appendChild(chip);
      b.appendChild(cab);

      var corpo = h("div", "gd-corpo");
      corpo.style.display = "none";
      if (campos && campos.length) {
        var grade = h("div", "gd-campos");
        campos.forEach(function (c) {
          grade.appendChild(campoNumero(c, aj, pintarResumos));
        });
        corpo.appendChild(grade);
      }
      b.appendChild(corpo);

      var aberto = false;
      function alternar() {
        aberto = !aberto;
        corpo.style.display = aberto ? "" : "none";
        seta.innerHTML = aberto ? "&#9662;" : "&#9656;";   // ▾ / ▸
        cab.className = "gd-cab" + (aberto ? " aberto" : "");
      }
      cab.addEventListener("click", alternar);

      function pintarResumo() {
        resumo.textContent = resumoDe ? resumoDe() : "";
      }
      _resumos.push(pintarResumo);
      pintarResumo();
      return { raiz: b, corpo: corpo, cabecalho: cab, alternar: alternar };
    }

    // ---- look
    // fechado, o cabecalho do Look ainda diz QUAL look e com que forca
    var lookBloco = bloco("Look (LUT)", "lutLigado", [
      { k: "lutIntensidade", label: "Intensidade (%)" }
    ], function () {
      return (aj.lut || LUT_PADRAO || "nenhum look escolhido") + " · " +
        comoTexto(num(aj.lutIntensidade, PADRAO.lutIntensidade)) + " %";
    });
    var bLook = lookBloco.raiz;
    var lutAcoes = h("div", "gd-lut-acoes");
    var escolherPasta = h("button", "b", "Escolher pasta de LUTs");
    escolherPasta.type = "button";
    /* O gesto que destrava o look, no lugar onde o editor cai vindo da recusa.
       Ele muda de nome com o estado: registrar é uma coisa, conferir depois de
       reabrir o Premiere é outra — e só o editor pode fazer a segunda. */
    var registrarLooks = h("button", "b", "Registrar os looks");
    registrarLooks.type = "button";
    var pastaAtual = h("span", "gd-pasta");
    pastaAtual.textContent = mem().pastaLuts || "nenhuma pasta escolhida";
    var entradaPasta = h("input");
    entradaPasta.type = "file";
    entradaPasta.multiple = true;
    entradaPasta.accept = ".cube";
    entradaPasta.style.display = "none";
    entradaPasta.setAttribute("webkitdirectory", "");
    entradaPasta.setAttribute("directory", "");
    escolherPasta.addEventListener("click", function () { entradaPasta.click(); });
    entradaPasta.addEventListener("change", function () {
      var arq = entradaPasta.files && entradaPasta.files.length ? entradaPasta.files[0] : null;
      var completo = arq && arq.path ? norm(arq.path) : "";
      var pasta = completo.replace(/\/[^\/]+$/, "");
      if (!pasta) {
        if (ui && ui.toast) { ui.toast("Não consegui abrir essa pasta de LUTs.", "erro"); }
        return;
      }
      if (projetoPainelId && projetoAtualGrading() !== projetoPainelId) {
        if (ui && ui.toast) { ui.toast("O projeto mudou. Abra os ajustes do Grading de novo.", "erro"); }
        return;
      }
      salvarMem({ pastaLuts: pasta }, projetoPainelId);
      pastaAtual.textContent = pasta;
      itens = catalogo(pasta);
      pintarLista();
      conferirComOPremiere();
    });
    lutAcoes.appendChild(escolherPasta);
    lutAcoes.appendChild(registrarLooks);
    lutAcoes.appendChild(pastaAtual);
    lutAcoes.appendChild(entradaPasta);
    lookBloco.corpo.appendChild(lutAcoes);
    var lista = h("div", "gd-lista");
    lookBloco.corpo.appendChild(lista);
    // O aviso fica FORA do corpo de proposito: e a linha que destrava o Grading
    // («Todos os looks estao prontos…» ou a recusa com o gesto). Escondida atras
    // do bloco fechado, o editor nao saberia por que o botao recusou.
    var aviso = h("div", "gd-aviso");
    bLook.appendChild(aviso);

    function pintarLista() {
      lista.innerHTML = "";
      if (!itens.length) {
        lista.appendChild(h("div", "gd-aviso",
          "Nenhum look ainda. Toque em «Escolher pasta de LUTs» e aponte a pasta com seus arquivos .cube."));
        return;
      }
      itens.forEach(function (it) {
        var linha = h("button", "gd-item" + (aj.lut === it.rotulo ? " on" : ""));
        linha.setAttribute("data-lut", it.rotulo);
        var star = h("button", "gd-star" + (it.favorito ? " on" : ""), it.favorito ? "★" : "☆");
        star.title = "favorito";
        star.addEventListener("click", function (ev) {
          ev.stopPropagation();
          it.favorito = alternarFavorito(it.rotulo, projetoPainelId);
          itens = catalogo();
          pintarLista();
        });
        linha.appendChild(star);
        try { linha.appendChild(previa(it.arquivo, 34, 18)); } catch (e) {}
        var nomeLut = h("span", "gd-nome");
        nomeLut.textContent = it.rotulo;
        linha.appendChild(nomeLut);
        if (jaInstalados && !presetInstalado(it.rotulo, jaInstalados)) {
          var cura = estadoDaCura(it.rotulo);
          var etiqueta = (cura && (cura.estado === "registrado" || cura.estado === "ainda-falta"))
            ? "registrado — falta reabrir" : "ainda não está no Premiere";
          linha.appendChild(h("span", "gd-falta", etiqueta));
        }
        linha.addEventListener("click", function () {
          aj.lut = it.rotulo;
          aj.lutLigado = true;
          pintarLista();
        });
        lista.appendChild(linha);
      });
    }
    pintarLista();

    function looksFaltando(nomes) {
      nomes = nomes || jaInstalados;
      var faltam = [];
      if (!nomes) { return faltam; }
      for (var i = 0; i < itens.length; i++) {
        if (!presetInstalado(itens[i].rotulo, nomes)) { faltam.push(itens[i].rotulo); }
      }
      return faltam;
    }

    /* Estado sempre visível, em três palavras do editor: pronto / registrado,
       falta reabrir / não registrado. É o mesmo estado que a recusa conta — a
       tela não pode dizer uma coisa e o botão outra. */
    function pintarEstado(nomes) {
      if (!nomes) {
        aviso.textContent = "Não consegui conferir os looks com o Premiere agora.";
        registrarLooks.textContent = "Registrar os looks";
        return;
      }
      var faltam = looksFaltando(nomes);
      if (!faltam.length) {
        aviso.textContent = itens.length ? "Todos os looks estão prontos neste Premiere." : "";
        registrarLooks.textContent = "Conferir os looks";
        return;
      }
      var registrados = 0, falhou = null, permissao = "", i, cura;
      for (i = 0; i < faltam.length; i++) {
        cura = estadoDaCura(faltam[i]);
        if (!cura) { continue; }
        if (cura.estado === "precisa-permissao" || cura.estado === "permissao-negada") {
          permissao = cura.estado;
        } else if (cura.estado === "falhou") { falhou = cura; }
        else if (cura.estado === "registrado" || cura.estado === "ainda-falta") { registrados++; }
      }
      if (permissao === "permissao-negada") {
        aviso.textContent = isMac()
          ? "A permissão do macOS não foi confirmada — toque em «Registrar os looks» para tentar de novo."
          : "Permissão negada — toque em «Registrar os looks» para tentar de novo.";
        registrarLooks.textContent = "Registrar os looks";
      } else if (permissao) {
        aviso.textContent = isMac()
          ? "Para registrar o look, o macOS vai pedir sua senha uma vez. Depois feche e reabra o Premiere."
          : "Preciso da sua permissão do Windows para registrar o look (uma vez). Depois feche e reabra o Premiere.";
        registrarLooks.textContent = "Registrar os looks";
      } else if (falhou) {
        aviso.textContent = "Não consegui registrar os looks aqui: " +
          (falhou.motivo || "não sei dizer o motivo") + ". Toque em «Registrar os looks».";
        registrarLooks.textContent = "Registrar os looks";
      } else if (registrados) {
        aviso.textContent = "Registrei o look aqui. Feche e reabra o Premiere uma vez " +
          "para ele aparecer.";
        registrarLooks.textContent = "Já reabri, conferir";
      } else {
        aviso.textContent = faltam.length + " look(s) ainda não estão neste Premiere. " +
          "Toque em «Registrar os looks»: eles aparecem prontos quando você abrir o " +
          "Premiere de novo.";
        registrarLooks.textContent = "Registrar os looks";
      }
    }

    function conferirComOPremiere() {
      return instalados().then(function (nomes) {
        jaInstalados = nomes;
        pintarEstado(nomes);
        pintarLista();
        return nomes;
      });
    }

    registrarLooks.addEventListener("click", function () {
      var faltam = looksFaltando();
      var jaRegistrei = faltam.length && estadoDaCura(faltam[0]) &&
        estadoDaCura(faltam[0]).estado === "registrado";
      if (!faltam.length || jaRegistrei) {   // «já reabri, conferir»
        aviso.textContent = "Conferindo com o Premiere...";
        conferirComOPremiere();
        return;
      }
      var cura0 = estadoDaCura(faltam[0]);
      aviso.textContent = (cura0 && (cura0.estado === "precisa-permissao" ||
        cura0.estado === "permissao-negada"))
        ? "Pedindo permissão..." : "Registrando os looks no Premiere...";
      // Uma chamada cobre a pasta inteira. No sucesso quem marca os looks é o
      // curarLook, pela lista que o registrador devolve; aqui só resta espalhar
      // a FALHA, que é da rodada toda e não do look tentado.
      curarLook(faltam[0], true).then(function (cura) {
        if (cura.estado !== "registrado") {
          marcarCura(faltam, cura.estado, cura.motivo);
        }
        pintarEstado(jaInstalados);
        pintarLista();
      });
    });

    conferirComOPremiere();

    host.appendChild(bLook);

    // ---- bloom e halation
    host.appendChild(bloco("Bloom", "bloomLigado", [
      { k: "bloomIntensidade", label: "Intensidade (%)" },
      { k: "bloomDestaques", label: "Apenas os destaques" },
      { k: "bloomTamanho", label: "Tamanho" },
      { k: "bloomLargura", label: "Largura" },
      { k: "bloomAltura", label: "Altura" },
      { k: "bloomVibracao", label: "Vibracao" },
      { k: "bloomQuantidadeAmbiente", label: "Quantidade ambiente (%)" },
      { k: "bloomRemoverSaturacao", label: "Remover saturacao" },
      { k: "bloomAberracao", label: "Aberracao cromatica" },
      { k: "bloomOpacidadeOrigem", label: "Opacidade de origem (%)" }
    ], function () {
      return comoTexto(num(aj.bloomIntensidade, PADRAO.bloomIntensidade)) + " %";
    }).raiz);
    host.appendChild(bloco("Halation", "halationLigado", [
      { k: "halationLimiar", label: "A partir de (0-1)" },
      { k: "halationRaio", label: "Raio" },
      { k: "halationIntensidade", label: "Intensidade" },
      { k: "halationSaturacao", label: "Saturação" },
      { k: "halationVermelho", label: "Vermelho (0-255)" },
      { k: "halationVerde", label: "Verde (0-255)" },
      { k: "halationAzul", label: "Azul (0-255)" }
    ], function () {
      return comoTexto(num(aj.halationIntensidade, PADRAO.halationIntensidade));
    }).raiz);

    var acoes = h("div", "gd-acoes");
    var salvar = h("button", "b", "Salvar");
    salvar.addEventListener("click", function () { api.salvar(aj); api.fechar(); });
    var rodar = h("button", "b", "Salvar e aplicar");
    rodar.addEventListener("click", function () { api.salvar(aj); api.rodar(aj); });
    acoes.appendChild(salvar);
    acoes.appendChild(rodar);
    host.appendChild(acoes);
  }

  // ------------------------------------------------------------------ execucao
  function jobDe(aj) {
    aj = migrarBloomPadrao(aj);
    var itens = catalogo();
    var escolhido = null;
    for (var i = 0; i < itens.length; i++) {
      if (itens[i].rotulo === (aj.lut || LUT_PADRAO)) { escolhido = itens[i]; }
    }
    return {
      nome: NOME_CAMADA,
      lut: {
        ligado: !!aj.lutLigado && !!(escolhido || aj.lut || LUT_PADRAO),
        rotulo: escolhido ? escolhido.rotulo : (aj.lut || LUT_PADRAO),
        preset: escolhido ? escolhido.preset : ((aj.lut || LUT_PADRAO) ? PREFIXO_PRESET + (aj.lut || LUT_PADRAO) : ""),
        intensidade: num(aj.lutIntensidade, 100)
      },
      bloom: {
        ligado: !!aj.bloomLigado,
        tipo: "brilho_maravilhoso",
        destaques: num(aj.bloomDestaques, PADRAO.bloomDestaques),
        tamanho: num(aj.bloomTamanho, PADRAO.bloomTamanho),
        largura: num(aj.bloomLargura, PADRAO.bloomLargura),
        altura: num(aj.bloomAltura, PADRAO.bloomAltura),
        angulo: num(aj.bloomAngulo, PADRAO.bloomAngulo),
        volumetrico: num(aj.bloomVolumetrico, PADRAO.bloomVolumetrico),
        vibracao: num(aj.bloomVibracao, PADRAO.bloomVibracao),
        colorir: num(aj.bloomColorir, PADRAO.bloomColorir),
        quantidadeAmbiente: num(aj.bloomQuantidadeAmbiente, PADRAO.bloomQuantidadeAmbiente),
        removerSaturacao: num(aj.bloomRemoverSaturacao, PADRAO.bloomRemoverSaturacao),
        aberracao: num(aj.bloomAberracao, PADRAO.bloomAberracao),
        modoMesclagem: num(aj.bloomModoMesclagem, PADRAO.bloomModoMesclagem),
        opacidadeOrigem: num(aj.bloomOpacidadeOrigem, PADRAO.bloomOpacidadeOrigem),
        cor: { r: num(aj.bloomCorR, 255), g: num(aj.bloomCorG, 255), b: num(aj.bloomCorB, 255) },
        corAmbiente: { r: num(aj.bloomAmbienteR, 0), g: num(aj.bloomAmbienteG, 128),
          b: num(aj.bloomAmbienteB, 255) },
        limiar: 0,
        raio: num(aj.bloomTamanho, PADRAO.bloomTamanho),
        intensidade: num(aj.bloomIntensidade, PADRAO.bloomIntensidade),
        saturacao: 1,
        tonalizar: false
      },
      halation: {
        ligado: !!aj.halationLigado,
        limiar: num(aj.halationLimiar, PADRAO.halationLimiar),
        raio: num(aj.halationRaio, PADRAO.halationRaio),
        intensidade: num(aj.halationIntensidade, PADRAO.halationIntensidade),
        saturacao: num(aj.halationSaturacao, PADRAO.halationSaturacao),
        tonalizar: true,
        vermelho: num(aj.halationVermelho, PADRAO.halationVermelho),
        verde: num(aj.halationVerde, PADRAO.halationVerde),
        azul: num(aj.halationAzul, PADRAO.halationAzul)
      }
    };
  }

  function textoDe(job, dados) {
    var partes = [];
    if (dados.aplicados && dados.aplicados.length) {
      var nomes = { look: "look", bloom: "bloom", halation: "halation" };
      var lidos = [];
      for (var i = 0; i < dados.aplicados.length; i++) {
        lidos.push(nomes[dados.aplicados[i]] || dados.aplicados[i]);
      }
      partes.push(lidos.join(" + "));
    }
    var locais = [];
    if (dados.faixa_principal) { locais.push("grading na V" + dados.faixa_principal); }
    if (dados.faixa_halation) { locais.push("halation na V" + dados.faixa_halation); }
    if (!locais.length && dados.faixa) { locais.push("grading na V" + dados.faixa); }
    var msg = (locais.join(" + ") || "grading") +
      " cobrindo a timeline · " + (partes.join("") || "nada");
    if (dados.recriado) { msg += " · substituiu a anterior"; }
    if (dados.avisos && dados.avisos.length) { msg += " · " + dados.avisos.join("; "); }
    return msg + " · Ctrl+Z desfaz";
  }

  /* Traz a camada 5000x5000 criada no proprio Premiere. Ela cobre timelines
     horizontais e verticais usuais; o JSX usa a mesma conta de preenchimento do
     Enquadrar para posiciona-la antes de aplicar qualquer efeito. */
  function criarCamada() {
    var modelo = assetGrading("assets/projeto/camada-de-ajuste.prproj");
    return ponte.evalJsx("gradingCriarCamada", [modelo, NOME_ITEM_CAMADA],
      jsxGrading(), 60000)
      .then(function (resp) {
        var dados = ponte.jsonDe(resp);
        if (!dados) { throw new Error(String(resp).replace(/^ERRO\s*/, "")); }
        return dados;
      });
  }

  function aplicarBase(job, jaTentou) {
    return ponte.evalJsx("gradingAplicar", [JSON.stringify(job)], jsxGrading(), 90000)
      .then(function (resp) {
        if (String(resp).indexOf("ERRO SEM_CAMADA") === 0) {
          if (jaTentou) {
            throw new Error("este projeto não tem camada de ajuste e não consegui " +
              "trazer uma. Crie uma em Arquivo > Novo > Camada de ajuste e clique de novo.");
          }
          return criarCamada().then(function () { return aplicarBase(job, true); });
        }
        var dados = ponte.jsonDe(resp);
        if (!dados) { throw new Error(String(resp)); }
        if (!dados.ajustar) { return dados; }
        // os valores do brilho so pegam numa segunda passada: o componente
        // recem-criado precisa que o Premiere reassuma o controle antes
        return ponte.evalJsx("gradingAjustar", [JSON.stringify(job)], jsxGrading(), 60000)
          .then(function (resp2) {
            var extra = ponte.jsonDe(resp2);
            if (!extra) { throw new Error(String(resp2).replace(/^ERRO\s*/, "")); }
            if (extra.ajustados && extra.ajustados.length) {
              dados.aplicados = dados.aplicados || [];
              for (var i = 0; i < extra.ajustados.length; i++) {
                if (dados.aplicados.indexOf(extra.ajustados[i]) < 0) {
                  dados.aplicados.push(extra.ajustados[i]);
                }
              }
            }
            if (extra && extra.avisos && extra.avisos.length) {
              dados.avisos = (dados.avisos || []).concat(extra.avisos);
            }
            return dados;
          });
      });
  }

  /* O look só entra por look registrado no Premiere. Quando ele falta, o editor
     não pode levar o nome do arquivo de preset na cara: recusa em português,
     dizendo o que fazer e que a timeline continua intacta. */
  function lookExisteNoPacote(rotulo) {
    var itens = catalogo();
    for (var i = 0; i < itens.length; i++) {
      if (itens[i].rotulo === rotulo) { return true; }
    }
    return false;
  }

  /* AUTO-CURA (26/08). Antes, o Premiere abrir sem o look só dava uma saída ao
     editor: «reinstale o plugin com o Premiere fechado». Era o bug que voltava
     toda vez que ele reinstalava ou testava uma versão nova. Agora o painel
     registra o look sozinho e só pede o gesto que ninguém pode fazer por ele:
     fechar e reabrir o Premiere (a lista de looks só é lida ao abrir).

     Uma vez por look, por sessão do painel: _cura guarda o que já aconteceu
     para o painel não ficar reescrevendo o arquivo do Premiere a cada clique.
     Insistir é gesto do editor, no botão do lápis (forcar). */
  var _cura = {};

  function motivoLeigo(erro) {
    var msg = String((erro && erro.message) || erro || "");
    msg = msg.replace(/^ERRO\s*/, "").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    if (msg.length > 160) { msg = msg.substring(0, 157) + "..."; }
    // quem chama emenda a própria pontuação: sem isto sai "..máquina.. Tente"
    return msg.replace(/[.;,\s]+$/, "");
  }

  function registrador() {
    return (ponte && typeof ponte.gradingRegistrarLooks === "function")
      ? ponte.gradingRegistrarLooks : null;
  }

  function estadoDaCura(rotulo) { return _cura[rotulo] || null; }

  /* O registrador escreve a PASTA inteira de uma vez: uma chamada deixa os três
     looks prontos, não só o que o editor pediu. Sem ler a lista de volta, o
     lápis mentia — dizia «registrado» no look tentado e «ainda não está no
     Premiere» nos outros dois, que já estavam escritos no arquivo. */
  function rotuloDePreset(nome) {
    var n = String(nome || ""), prefixos = [PREFIXO_PRESET].concat(PREFIXOS_LEGADOS), i;
    for (i = 0; i < prefixos.length; i++) {
      if (n.indexOf(prefixos[i]) === 0) { return n.substring(prefixos[i].length); }
    }
    return n;
  }

  function marcarCura(rotulos, estado, motivo) {
    for (var i = 0; i < rotulos.length; i++) {
      if (rotulos[i]) { _cura[rotulos[i]] = { estado: estado, motivo: motivo || "" }; }
    }
  }

  function escritosPeloRegistrador(dados, rotulo) {
    var lista = (dados && dados.escreveu) || [], escritos = [], i, r;
    for (i = 0; i < lista.length; i++) {
      r = rotuloDePreset(lista[i]);
      if (r && escritos.indexOf(r) < 0) { escritos.push(r); }
    }
    // registrador antigo (ou lista vazia): pelo menos o look que o editor pediu
    if (escritos.indexOf(rotulo) < 0) { escritos.push(rotulo); }
    return escritos;
  }

  function curarLook(rotulo, forcar) {
    if (!lookExisteNoPacote(rotulo)) {
      _cura[rotulo] = { estado: "sem-arquivo", motivo: "" };
      return Promise.resolve(_cura[rotulo]);
    }
    var registrar = registrador();
    if (!registrar) {                  // painel antigo: sem a ponte, sem auto-cura
      _cura[rotulo] = { estado: "sem-registrador", motivo: "" };
      return Promise.resolve(_cura[rotulo]);
    }
    var antes = _cura[rotulo];
    if (antes && !forcar) {
      // já registrei nesta sessão e o Premiere continua sem o look: o que falta
      // agora é o editor fechar o programa inteiro, não registrar de novo
      _cura[rotulo] = {
        estado: antes.estado === "registrado" ? "ainda-falta" : antes.estado,
        motivo: antes.motivo
      };
      return Promise.resolve(_cura[rotulo]);
    }
    var faltaPermissao = !!(antes && (antes.estado === "precisa-permissao" ||
      antes.estado === "permissao-negada"));
    return registrar(pastaLutsPadrao(),
      { locale: _localePremiere, elevar: !!forcar && faltaPermissao })
      .then(function (dados) {
        // uma chamada = uma RODADA: marca todos os looks que o registrador escreveu
        marcarCura(escritosPeloRegistrador(dados, rotulo), "registrado", "");
        return _cura[rotulo];
      }, function (erro) {
        // três desfechos diferentes, três frases diferentes: falta a permissão
        // do sistema, o editor negou a permissão, ou deu errado de verdade
        var estado = "falhou";
        if (erro && erro.permissaoNegada) { estado = "permissao-negada"; }
        else if (erro && erro.precisaElevacao) { estado = "precisa-permissao"; }
        _cura[rotulo] = { estado: estado, motivo: motivoLeigo(erro) };
        return _cura[rotulo];
      });
  }

  function recusaDoLook(rotulo, nomes, cura) {
    var estado = (cura && cura.estado) || "sem-registrador";
    var alvo = "«" + rotulo + "»";
    var frase;
    if (estado === "sem-arquivo") {
      frase = "Não encontrei o look " + alvo + " nesta instalação do DECUPA.VIDEO.";
    } else if (estado === "registrado") {
      frase = "Registrei o look " + alvo + " no Premiere. Feche e reabra o Premiere " +
        "uma vez para ele aparecer.";
    } else if (estado === "ainda-falta") {
      frase = "Registrei o look " + alvo + ", mas este Premiere ainda não o carregou. " +
        "Feche o Premiere inteiro e abra de novo.";
    } else if (estado === "precisa-permissao") {
      frase = isMac()
        ? "Para registrar o look " + alvo + ", o macOS vai pedir sua senha uma vez. " +
          "Abra o lápis do Grading e toque em «Registrar os looks»."
        : "Preciso da sua permissão do Windows para registrar o look " + alvo +
          " (uma vez). Abra o lápis do Grading e toque em «Registrar os looks».";
    } else if (estado === "permissao-negada") {
      frase = isMac()
        ? "Você não confirmou a permissão do macOS, então o look " + alvo +
          " não foi registrado. Abra o lápis do Grading e toque em «Registrar os looks»."
        : "Você não deu a permissão do Windows, então o look " + alvo +
          " não foi registrado. Abra o lápis do Grading e toque em «Registrar os looks».";
    } else if (estado === "falhou") {
      frase = "Não consegui registrar o look " + alvo + " no Premiere: " +
        (cura.motivo || "não sei dizer o motivo") +
        ". Tente registrar de novo no lápis do Grading.";
    } else {
      frase = "O look " + alvo + " ainda não está neste Premiere. Abra o lápis do " +
        "Grading e toque em «Registrar os looks».";
    }
    // nomes só traz os looks NOSSOS que o Premiere conhece (o motor filtra):
    // se tem algum, o editor pode seguir agora mesmo com outro.
    var pronto = (nomes && nomes.length)
      ? " Ou escolha, no lápis, um dos looks que já estão prontos." : "";
    return frase + pronto + " Nada mudou na sua timeline.";
  }

  var LOOK_FALTANDO = /n[ãa]o est[áa] instalado no Premiere/i;

  /* Pergunta ANTES da primeira mutação e já troca o nome do preset pelo que o
     Premiere de fato conhece (instalação nova ou a anterior ao rebranding).
     Quando o Premiere não conhece o look, tenta curar antes de recusar. */
  function conferirLook(job) {
    if (!job.lut.ligado) { return Promise.resolve(null); }
    return instalados().then(function (nomes) {
      if (!nomes) { return null; }            // sem lista: segue e deixa o motor tentar
      var achado = presetInstalado(job.lut.rotulo, nomes);
      if (achado) {
        job.lut.preset = achado;
        return nomes;
      }
      return curarLook(job.lut.rotulo, false).then(function (cura) {
        throw new Error(recusaDoLook(job.lut.rotulo, nomes, cura));
      });
    });
  }

  /* Rede de segurança: se o motor ainda assim disser que o look não está lá
     (lista indisponível, preset removido no meio do caminho), a frase que chega
     ao editor é a mesma recusa leiga — nunca a string técnica do host. */
  function traduzirErro(erro, job, nomes) {
    var msg = String((erro && erro.message) || erro || "");
    if (job.lut.ligado && LOOK_FALTANDO.test(msg)) {
      return new Error(recusaDoLook(job.lut.rotulo, nomes, estadoDaCura(job.lut.rotulo)));
    }
    return erro;
  }

  function reverter(job, erro) {
    return ponte.evalJsx("gradingReverter", [JSON.stringify(job)], jsxGrading(), 60000)
      .then(function () { throw erro; }, function () { throw erro; });
  }

  function aplicar(job) {
    return aplicarBase(job, false).then(function (dados) {
      return ponte.evalJsx("gradingPreencherFinal", [JSON.stringify(job)], jsxGrading(), 60000)
        .then(function (respFinal) {
          var final = ponte.jsonDe(respFinal);
          if (!final) { throw new Error(String(respFinal).replace(/^ERRO\s*/, "")); }
          dados.escalas = final.escalas || {};
          return ponte.evalJsx("gradingConfirmar", [JSON.stringify(job)], jsxGrading(), 60000)
            .then(function (respConfirmar) {
              var confirmado = ponte.jsonDe(respConfirmar);
              if (!confirmado) { throw new Error(String(respConfirmar).replace(/^ERRO\s*/, "")); }
              if (confirmado.avisos && confirmado.avisos.length) {
                dados.avisos = (dados.avisos || []).concat(confirmado.avisos);
              }
              return dados;
            });
        });
    }).then(null, function (erro) { return reverter(job, erro); });
  }

  /* Leitura do estado da cura, por look. Existe para a tela e para o vigia
     poderem conferir a MESMA verdade que a recusa conta. */
  function estadoDosLooks() {
    var fora = {}, k;
    for (k in _cura) {
      if (Object.prototype.hasOwnProperty.call(_cura, k)) { fora[k] = _cura[k].estado; }
    }
    return fora;
  }

  VIBE.grading = {
    PADRAO: PADRAO,
    estadoDosLooks: estadoDosLooks,
    LIMITES: LIMITES,
    NOME_CAMADA: NOME_CAMADA,
    NOME_ITEM_CAMADA: NOME_ITEM_CAMADA,
    painel: painel,
    catalogo: catalogo,
    jobDe: jobDe,
    textoDe: textoDe
  };

  VIBE.acoes = VIBE.acoes || {};
  VIBE.acoes.grading = {
    id: "grading",
    nome: "Grading",
    familia: "gld",
    icone: "grading",
    padrao: PADRAO,
    popup: function (host, api) { painel(host, api); },
    obs: "entra numa camada de ajuste acima de tudo · nada é sobrescrito",
    rodar: function (aj) {
      var projetoAcaoId = projetoAtualGrading();
      var job = jobDe(aj || PADRAO);
      if (!job.lut.ligado && !job.bloom.ligado && !job.halation.ligado) {
        return Promise.reject(new Error("ligue pelo menos um item no lápis do Grading"));
      }
      if (!isCEP()) {
        var ligados = [];
        if (job.lut.ligado) { ligados.push("look " + job.lut.preset); }
        if (job.bloom.ligado) { ligados.push("bloom"); }
        if (job.halation.ligado) { ligados.push("halation"); }
        return Promise.resolve("camada de grading com " + ligados.join(" + ") + " · simulado (dev)");
      }
      job.transacao = String(Date.now ? Date.now() : new Date().getTime());
      return conferirLook(job).then(function (nomes) {
        return aplicar(job).then(function (dados) {
          if (job.lut.ligado) { registrarUso(job.lut.rotulo, projetoAcaoId); }
          return textoDe(job, dados);
        }, function (erro) {
          throw traduzirErro(erro, job, nomes);
        });
      });
    }
  };
}());
