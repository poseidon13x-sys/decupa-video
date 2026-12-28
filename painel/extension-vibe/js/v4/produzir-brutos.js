/* DECUPA.VIDEO v4 — produzir-brutos.js
   Etapa 1 «Brutos» da aba «Produzir»: o lote de arquivos e o backup.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.1 (a etapa inteira), §3.1 (os
   estados), §4.2 (o que a etapa lê e escreve), §8 (as 3 ações), R2/R3/R13.
   Copy e interação vêm do protótipo ratificado pelo dono (GATE F2,
   docs/ux-produzir/prototipo/js/etapas.js, bloco Brutos).

   FATIA F4.1. Este arquivo é o DONO da etapa 1: estado + corpo. A casca
   (produzir-ui.js) só hospeda — ela pergunta a VIBE.produzirEtapas["brutos"] e
   pendura o que voltar. Cada fatia F4.x seguinte entra pelo mesmo plugue, sem
   reescrever a casca.

   Três regras que este módulo carrega:
     - no cartão o backup NÃO é escolha (decisão 11): a trava é do MOTOR
       (largada.js:172-174 e brain/corrente.py:246-253) e o plano nasce com ela;
     - nenhuma frase feia é inventada aqui: «espaço insuficiente», «backup
       divergente» e «pode esvaziar o cartão» chegam prontas do motor
       (plano.estado.erro e VIBE.largada.linhasRelatorio);
     - nada nesta etapa troca de modo nem navega pra outra aba (R13/decisão 27);
       o único lugar que muda de tela é a janela do sistema (Explorer/Finder).

   Portas reusadas (zero motor novo neste arquivo):
     VIBE.ponte.corrente.listarOrigem  → brain/ingest/listar.py:listar_origem
     VIBE.ponte.corrente.disparar      → brain/corrente.py (o MESMO disparo que
                                          a Preparar usa hoje, largada-ui.js:497)
     VIBE.ponte.corrente.ler / .retomar / .mostrarNaPasta
     VIBE.ponte.corrente.reconferir    → brain/ingest/conferir_backup.py:
                                          reconferir_do_manifesto (decisão 26.b)
     VIBE.largada.montarPlano / validar / progressoDoPlano / linhasRelatorio /
       somar / indicesDe / marcar / remarcar / alternar / todos / nenhum /
       indicesMarcados / arquivosMarcados / bytesMarcados / fmtBytes
     VIBE.largadaUI.nomeDaPasta
   O que NÃO existe de dado real e por isso NÃO é escrito: câmera/formato
   dominante e o badge «+ proxy» (listar_origem só devolve nome, caminho,
   bytes e data — proxy da câmera é a F4.2), e o «espaço livre no destino» (a
   medida vive no motor, na hora da cópia: conferir_backup.cabe). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var TITULO = "IMPORTAR VÍDEOS";
  var SUBTITULO = "Importa os vídeos que você irá usar com o plugin.";
  var PERGUNTA = "O que você deseja fazer?";

  // Os 3 cards do protótipo. O modo e o campo que o plano da corrente já
  // entende (largada.js:207 e largada-ui.js:354).
  var ORIGENS = [
    { id: "cartao", icone: "📇", titulo: "Copiar de cartão ou pasta",
      apoio: "faço backup no computador, confiro a cópia e importo" },
    { id: "pasta", icone: "💻", titulo: "Pasta já no computador",
      apoio: "uso os arquivos onde estão e importo no projeto" },
    { id: "projeto", icone: "🎬", titulo: "Bin já no Premiere",
      apoio: "escolho uma bin real que já contém os vídeos" },
    // WP4b-2: a 4ª origem — um acervo que já foi decupado (deste projeto ou
    // trazido da biblioteca): nada se importa nem se decupa de novo
    { id: "acervo", icone: "🗂", titulo: "Acervo já decupado",
      apoio: "uso um acervo deste projeto — decupagem herdada, sem importar de novo" },
    // wp5g (decisão do dono 26/08): a 5ª origem — os clipes que o editor
    // SELECIONOU na sequência aberta. A seleção é congelada aqui (uma foto,
    // não um ponteiro vivo) e é ela o material da fila.
    { id: "selecao", icone: "⏱", titulo: "Usar seleção da timeline",
      apoio: "congelo os clipes selecionados na sequência aberta e uso esses trechos" }
  ];
  var SEL_VAZIA = "Selecione ao menos um clipe de vídeo na timeline e clique «recapturar».";
  var SEL_RECAPTURAR = "recapturar";
  var SEL_LENDO = "lendo e congelando a seleção atual…";

  // wp7e/E5 (D10): a pergunta que sempre volta na origem «Bin do Premiere» —
  // «meus vídeos ESTÃO no projeto, por que o plugin não acha?». Porque ele lê
  // BIN: o que está solto na raiz do projeto não é lote de nada. Dizer isso na
  // hora de escolher custa uma linha e economiza a dúvida inteira.
  var BIN_SO_LE_BIN = "Vídeos soltos na raiz do projeto não entram — " +
    "coloque-os numa bin para o plugin ler.";

  var QUANTOS_NA_LISTA = 8;      // o resto abre no «▾ ver os N»

  // ---------------------------------------------------------------- atalhos
  function motor() { return VIBE.largada || null; }
  function ponte() { return VIBE.ponte || null; }
  function correnteDaPonte() {
    var p = ponte();
    return p && p.corrente ? p.corrente : null;
  }
  function str(v) { return v == null ? "" : String(v); }
  function projetoAtual() {
    try {
      return str(VIBE.estado && VIBE.estado.projetoAtual
        ? VIBE.estado.projetoAtual() : "");
    } catch (e) { return ""; }
  }
  function toast(mensagem, tipo) {
    try {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, tipo || "info"); }
    } catch (e) {}
  }
  function nomeDaPasta(caminho) {
    // a mesma conta que a Preparar já faz; local só pra este arquivo continuar
    // testável sozinho, sem a tela antiga carregada
    if (VIBE.largadaUI && VIBE.largadaUI.nomeDaPasta) {
      return VIBE.largadaUI.nomeDaPasta(caminho);
    }
    var p = str(caminho).replace(/[\\/]+$/, "");
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix >= 0 ? p.slice(ix + 1) : p;
  }
  function pastaDe(caminho) {
    var p = str(caminho);
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix > 0 ? p.slice(0, ix) : p;
  }
  function itensDe(caminhos) {
    var out = [];
    for (var i = 0; i < (caminhos || []).length; i++) {
      out.push({ nome: nomeDaPasta(caminhos[i]), caminho: caminhos[i], bytes: 0, mtime: "" });
    }
    return out;
  }

  // ---------------------------------------------------------------- estado
  function estadoInicial() {
    return {
      origem: "",          // "" (pergunta) | cartao | pasta | projeto
      pasta: "",           // onde está o material (cartão ou pasta)
      destino: "",         // só cartão: para onde os originais vão
      nomeLote: "",
      binNodeId: "",
      binNome: "",
      binCaminho: "",
      bins: [],
      lendoBins: false,
      binSelecionadaNoProjeto: "",   // nodeId da bin marcada no painel Projeto (WP4b)
      lendoBin: false,     // lendo os vídeos da bin escolhida (WP4b)
      acervoNome: "",      // WP4b-2: acervo já decupado como material
      acervoManifesto: "",
      acervoTakes: 0,
      acervos: [],         // a lista oferecida pelo card «Acervo já decupado»
      lendoAcervos: false,
      // wp5g: a foto da seleção da timeline (a 5ª origem)
      selecaoCaminho: "",   // o timeline json congelado (o mesmo do --timeline)
      selecaoTotal: 0,      // quantos clipes de vídeo entraram
      selecaoSeqId: "",
      selecaoSeqNome: "",
      nomeSugestaoSelecao: "",
      selecaoClipes: [],    // {caminho, inPoint, dur} — os TRECHOS selecionados
      capturandoSelecao: false,
      lista: [],           // {nome, caminho, bytes, mtime} — o que listar_origem devolveu
      sel: null,           // seleção do largada.js (quem entra no lote)
      lendo: false,
      erro: "",
      verde: false,        // pasta/bin confirmados: lote definido sem motor nenhum
      plano: null,         // o plano da corrente em disco (cartão)
      disparando: false,
      cancelando: false,
      reconferindo: false,
      reconferido: null,
      verTodos: false,
      dispensados: {}      // lotes dispensados (RAM; a memória do projeto guarda também)
    };
  }
  var estado = estadoInicial();
  var _iniciado = false;
  var _relogio = null;
  var _materialNotificado = "";

  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function dados() { return copia(estado); }
  // Identidade canônica do material escolhido AGORA. No cartão já copiado, os
  // brutos moram no destino do plano; antes da cópia (e na pasta), a identidade
  // é o caminho que o editor apontou. Proxies, Decupagem e FILA perguntam aqui:
  // nenhuma delas mantém uma segunda regra de qual lote está na tela.
  function materialAtual(st) {
    st = st || estado;
    // wp9-C: a seleção da timeline é material próprio (a pasta comum dos
    // originais) — um plano de lote antigo ainda na mão não é o material dela
    if (str(st.origem) === "selecao" && str(st.pasta)) { return str(st.pasta); }
    if (st.plano && str(st.plano.destino)) { return str(st.plano.destino); }
    return str(st.pasta);
  }
  function ehMaterialAtual(caminho, st) {
    var atual = materialAtual(st);
    if (!atual || !str(caminho)) { return false; }
    var M = motor();
    if (M && M.normalizarCaminho) {
      return M.normalizarCaminho(atual) === M.normalizarCaminho(caminho);
    }
    return atual.replace(/\\/g, "/").toLowerCase() ===
      str(caminho).replace(/\\/g, "/").toLowerCase();
  }
  function mesmoMaterial(a, b) {
    if (!str(a) || !str(b)) { return false; }
    var M = motor();
    if (M && M.normalizarCaminho) {
      return M.normalizarCaminho(a) === M.normalizarCaminho(b);
    }
    return str(a).replace(/\\/g, "/").toLowerCase() ===
      str(b).replace(/\\/g, "/").toLowerCase();
  }
  function selDe(st) { return (st && st.sel) || { marcados: {}, ancora: -1 }; }
  function contarMarcados(st) {
    var M = motor();
    if (!M) { return 0; }
    return M.indicesMarcados(selDe(st || estado)).length;
  }

  // A etapa publica o PRÓPRIO estado na linha (produzir.js:marcarEtapa). É a
  // fonte única: a casca não deduz nada, e a repintura da tela sai daqui.
  function notificarMaterialMudou() {
    var atual = materialAtual(estado);
    if (atual === _materialNotificado || mesmoMaterial(atual, _materialNotificado)) { return; }
    _materialNotificado = atual;
    var donos = VIBE.produzirEtapas || {}, ids = ["proxies", "decup"], vistos = [], i;
    for (i = 0; i < ids.length; i++) {
      var dono = donos[ids[i]];
      if (!dono || typeof dono.materialMudou !== "function" || vistos.indexOf(dono) >= 0) {
        continue;
      }
      vistos.push(dono);
      try { dono.materialMudou(atual); } catch (eMaterial) {}
    }
  }

  function publicar() {
    // Proxies/Decupagem podem estar recolhidos. A troca do lote precisa chegar
    // aos donos antes da próxima pintura; depender de abrir o corpo deixava a
    // fotografia verde do lote anterior visível e herdável pela Fila.
    notificarMaterialMudou();
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("brutos",
          { estado: estadoDaEtapa(estado), resumo: resumoDaEtapa(estado) });
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------- situação
  function faseDoPlano(st) {
    return str((((st || {}).plano || {}).estado || {}).fase);
  }
  function estadoDaEtapa(st) {
    st = st || estado;
    var fase = faseDoPlano(st);
    if (fase === "erro" || fase === "cancelada") { return "falhou"; }
    if (st.plano) { return fase === "concluida" ? "verde" : "rodando"; }
    if (st.verde) { return "verde"; }
    return "aberto";
  }
  // No cartão o backup é lei (decisão 11). Na pasta e na bin não há cópia, e
  // sem cópia não existe backup pra prometer.
  function temBackup(st) {
    st = st || estado;
    if (st.plano) { return str(st.plano.modo) === "cartao"; }
    return st.origem === "cartao";
  }
  // Só há o que reconferir quando o backup JÁ FOI FEITO. O manifesto nasce no
  // fim da conferência do lote (corrente.py:_conferir_backup_do_lote →
  // gravar_manifesto), que é também quando saidas.backup aparece no plano —
  // logo, esta é a mesma verdade, lida de um lugar só. Enquanto a cópia roda
  // (fases criado/copiar/...) o botão não existe: clicar ali só saberia falhar
  // com «Não achei o registro do backup».
  function podeReconferir(st) {
    st = st || estado;
    var plano = st.plano;
    if (!plano || str(plano.modo) !== "cartao") { return false; }
    return !!(plano.saidas && plano.saidas.backup);
  }
  function resumoDaEtapa(st) {
    st = st || estado;
    if (estadoDaEtapa(st) !== "verde") { return ""; }
    if (st.origem === "acervo") {
      var na = contarMarcados(st);
      return na + (na === 1 ? " vídeo do acervo «" : " vídeos do acervo «") + str(st.acervoNome) + "» · " +
        (Number(st.acervoTakes) || 0) + " takes decupados";
    }
    if (st.origem === "projeto") {
      var nb = contarMarcados(st), comProxy = paresDaBin(st).length;
      if (!nb) { return "o material que já está no projeto"; }
      return nb + (nb === 1 ? " vídeo da bin «" : " vídeos da bin «") + nomeDaBin() + "»" +
        (comProxy ? " · " + comProxy + " com proxy" : "");
    }
    var n = st.plano ? (st.plano.selecao || []).length : contarMarcados(st);
    var onde = st.origem === "pasta" ? "da pasta" : "do cartão";
    return n + (n === 1 ? " vídeo " : " vídeos ") + onde + (temBackup(st) ? " · backup ✓" : "");
  }

  // As linhas do backup são as do relatório REAL (largada.js:linhasRelatorio).
  // Passamos um plano reduzido — só a etapa do backup ligada — pra vir daquele
  // motor exatamente o pedaço que é desta etapa, sem copiar frase nenhuma.
  function linhasDoBackup(backup, plano) {
    var M = motor();
    if (!M || !M.linhasRelatorio || !backup) { return []; }
    try {
      return M.linhasRelatorio({
        modo: "cartao",
        etapas: { backup: true },
        selecao: (plano && plano.selecao) || [],
        relatorio: {},
        saidas: { backup: backup },
        aterrissagem: {}
      }) || [];
    } catch (e) { return []; }
  }

  // ------------------------------------------------------------- lotes conhecidos
  // O MESMO armário que a Preparar mantém (fluxo.js: prepDestinos /
  // prepRegistrarDestino, chave "v4.correntes::<projeto>"). Ler e escrever aqui
  // é o que faz o trabalho já feito aparecer verde na linha — e o que impede
  // dois estados pro mesmo lote (§4.1: não existe uma quarta memória).
  function chaveDosLotes() {
    var id = projetoAtual();
    return "v4.correntes" + (id ? ("::" + id) : "");
  }
  function refsConhecidas() {
    try {
      var lista = JSON.parse(localStorage.getItem(chaveDosLotes()) || "[]");
      return lista instanceof Array ? lista : [];
    } catch (e) { return []; }
  }
  function refDe(ref) {
    if (typeof ref === "string") { return ref; }
    return str(ref && (ref.caminhoPlano || (ref.destino + "::" + ref.idLote)));
  }
  function registrarLote(plano) {
    try {
      var ref = { destino: plano.destino, idLote: plano.idLote,
        caminhoPlano: plano.caminhoPlano || "",
        nomeLote: plano.nomeLote || plano.nomeBin || "Lote" };
      var chave = refDe(ref);
      var lista = refsConhecidas().filter(function (d) { return refDe(d) !== chave; });
      lista.unshift(ref);
      localStorage.setItem(chaveDosLotes(), JSON.stringify(lista.slice(0, 10)));
    } catch (e) {}
  }
  function planosConhecidos() {
    var c = correnteDaPonte(), refs = refsConhecidas(), out = [];
    if (!c || !c.ler) { return out; }
    for (var i = 0; i < refs.length; i++) {
      var p = null;
      try { p = c.ler(refs[i]); } catch (e) { p = null; }
      if (p && !p.dispensado) { out.push(p); }
    }
    return out;
  }
  function nomesEmUso() {
    var planos = planosConhecidos(), nomes = [];
    for (var i = 0; i < planos.length; i++) {
      if (estado.plano && planos[i].idLote === estado.plano.idLote) { continue; }
      nomes.push(str(planos[i].nomeLote || planos[i].nomeBin));
    }
    return nomes;
  }

  // ------------------------------------------------------------- memória (§4.2)
  // O armário v4.correntes continua sendo a verdade do cartão. Pasta e bin não
  // criam plano, então a confirmação Manual mora no vibe_projeto.json — já
  // isolado por projeto pela ponte. A identidade salva é a MESMA porta pública
  // usada por Proxies/Decupagem/Fila: destino do plano, ou a pasta apontada.
  function memoria() {
    try {
      var p = ponte();
      return (p && p.lerMemoria ? p.lerMemoria() : null) || {};
    } catch (e) { return {}; }
  }
  // A dispensa de um lote é do PROJETO, não da sessão do painel. Gravação de
  // 25/08 (cenário P): «nova fila com outro material» tirava o lote de «o
  // material» só em RAM — o painel reaberto readotava o mesmo lote e a etapa 1
  // voltava a nascer «pasta». A memória do projeto (vibe_projeto.json) guarda
  // os ids dispensados; nada é apagado do disco.
  function dispensadosLembrados() {
    try {
      var d = (((memoria().produzir || {}).brutos) || {}).dispensados;
      return d && typeof d === "object" ? d : {};
    } catch (e) { return {}; }
  }
  function estaDispensado(idLote) {
    var id = str(idLote);
    if (!id) { return false; }
    return !!(estado.dispensados[id] || dispensadosLembrados()[id]);
  }
  // RAM ∪ memória do projeto — o mapa completo dos lotes dispensados
  function dispensadosTodos() {
    var todos = dispensadosLembrados(), patch = {}, k;
    for (k in todos) {
      if (Object.prototype.hasOwnProperty.call(todos, k) && todos[k]) { patch[k] = true; }
    }
    for (k in estado.dispensados) {
      if (Object.prototype.hasOwnProperty.call(estado.dispensados, k) && estado.dispensados[k]) { patch[k] = true; }
    }
    return patch;
  }
  function dispensar(idLote) {
    var id = str(idLote);
    if (!id) { return; }
    estado.dispensados[id] = true;
    try {
      var p = ponte();
      if (p && p.salvarMemoria) { p.salvarMemoria({ produzir: { brutos: { dispensados: dispensadosTodos() } } }); }
    } catch (e) {}
  }
  function selecaoAtual(st) {
    st = st || estado;
    // wp9-C: com a origem «selecao» os originais são os da captura, nunca a
    // seleção de um plano de lote antigo (aceite vivo 26/08: o card PROXY
    // varria o lote velho e dizia «sem proxy» para a seleção)
    if (str(st.origem) !== "selecao" && st.plano && st.plano.selecao instanceof Array) {
      return st.plano.selecao.slice();
    }
    var M = motor(), marcados = M && M.arquivosMarcados
      ? M.arquivosMarcados(st.lista || [], selDe(st)) : [], out = [];
    for (var i = 0; i < marcados.length; i++) {
      if (str(marcados[i].caminho)) { out.push(str(marcados[i].caminho)); }
    }
    return out;
  }
  function lembrar() {
    try {
      var p = ponte();
      if (!p || !p.salvarMemoria) { return; }
      p.salvarMemoria({ produzir: { brutos: {
        projetoId: projetoAtual(),
        origem: str(estado.origem),
        pasta: str(estado.pasta),
        destino: str(estado.destino),
        material: materialAtual(estado),
        nomeLote: nomeEfetivo(estado),
        binNodeId: str(estado.binNodeId),
        binNome: str(estado.binNome),
        binCaminho: str(estado.binCaminho),
        acervoNome: str(estado.acervoNome),
        acervoManifesto: str(estado.acervoManifesto),
        acervoTakes: Number(estado.acervoTakes) || 0,
        selecao: selecaoAtual(estado),
        proxyPares: paresDaBin(estado),
        dispensados: dispensadosTodos(),   // WP6: quem grava a etapa inteira não pode apagar a dispensa
        verde: estadoDaEtapa(estado) === "verde"
      } }, setup: estado.origem === "projeto" ? { origem: {
        tipo: "bin", binNodeId: str(estado.binNodeId), binNome: str(estado.binNome),
        binCaminho: str(estado.binCaminho)
      } } : undefined });
    } catch (e) {}
  }
  function relembrar() {
    var mem = memoria();
    var meu = ((mem.produzir || {}).brutos) || {};
    var atual = projetoAtual();
    var dono = str(meu.projetoId) || str((mem.identidade || {}).id);
    var origem = str(meu.origem);
    var material = str(meu.material);
    var M = motor();

    if (dono && atual && dono !== atual) { return false; }
    // WP6: a ESCOLHA (pasta/bin/acervo) também é intenção — volta mesmo sem
    // o «Usar…» confirmado; o que muda é só o verde
    var confirmado = meu.verde === true;
    if (!confirmado && !(str(meu.pasta) || str(meu.binNodeId) || str(meu.acervoNome))) { return false; }
    // Cartão sempre reabre pelo plano vivo do armário — nunca por uma fotografia.
    if (origem !== "pasta" && origem !== "projeto" && origem !== "acervo") { return false; }
    if (origem === "pasta") {
      if (!str(meu.pasta)) { return false; }
      if (material && !mesmoMaterial(material, meu.pasta)) { return false; }
    } else if (origem === "projeto") {
      var bin = ((mem.setup || {}).origem) || {};
      if (!str(bin.binNodeId) && !binConfigurada()) { return false; }
    } else if (!str(meu.acervoNome)) { return false; }

    estado.origem = origem;
    estado.pasta = str(meu.pasta);
    estado.destino = str(meu.destino);
    estado.binNodeId = str(meu.binNodeId || (((mem.setup || {}).origem || {}).binNodeId));
    estado.binNome = str(meu.binNome || (((mem.setup || {}).origem || {}).binNome));
    estado.binCaminho = str(meu.binCaminho || (((mem.setup || {}).origem || {}).binCaminho));
    estado.nomeLote = str(meu.nomeLote);
    estado.acervoNome = str(meu.acervoNome);
    estado.acervoManifesto = str(meu.acervoManifesto);
    estado.acervoTakes = Number(meu.acervoTakes) || 0;
    estado.lista = itensDe(Array.isArray(meu.selecao) ? meu.selecao : []);
    aplicarParesLembrados(estado.lista, meu.proxyPares);
    estado.sel = M ? M.todos(estado.lista.length) : null;
    estado.verde = confirmado;
    estado.plano = null;
    estado.erro = "";
    return true;
  }
  function aplicarParesLembrados(lista, pares) {
    var mapa = {}, i, p;
    for (i = 0; i < (pares || []).length; i++) {
      if (pares[i] && str(pares[i].original)) {
        mapa[str(pares[i].original).toLowerCase()] = str(pares[i].proxy);
      }
    }
    for (i = 0; i < lista.length; i++) {
      p = mapa[str(lista[i].caminho).toLowerCase()];
      if (p) { lista[i].proxy = p; }
    }
  }

  // ------------------------------------------------------------- janelas do sistema
  // Mesmo mecanismo do resto da casa (largada-ui.js:159 e :181, fala-ui.js:137):
  // a janela nativa é onde o material se vê, com as miniaturas do próprio
  // sistema. Aqui é chamada, não reimplementada — a lógica de lote é do motor.
  // WP6 (RC14, gravação de 25/08): depois de uma janela nativa o painel
  // perde o foco do sistema e o primeiro clique só o devolve — pedir o foco
  // de volta na hora em que a janela fecha
  function refocar() {
    try { window.focus(); } catch (e) {}
    try { if (document.body && document.body.focus) { document.body.focus(); } } catch (e2) {}
  }
  function escolherPastaNativa(titulo, atual) {
    try {
      if (window.cep && window.cep.fs && window.cep.fs.showOpenDialogEx) {
        var r = window.cep.fs.showOpenDialogEx(false, true, titulo, atual || "");
        refocar();
        if (r && r.data && r.data.length) { return str(r.data[0]); }
        return "";
      }
    } catch (e) {}
    try {
      var digitado = window.prompt ? window.prompt(titulo, atual || "") : "";
      return digitado ? str(digitado) : "";
    } catch (e2) { return ""; }
  }

  function escolherArquivosNativos(titulo, atual, aoEscolher, aoFalhar) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.multiple = true;
    inp.accept = "video/*,.mov,.mp4,.m4v,.mts,.m2ts,.mxf,.avi,.mkv,.MOV,.MP4,.MTS";
    inp.style.display = "none";
    try { if (atual) { inp.setAttribute("nwworkingdir", atual); } } catch (e) {}
    inp.addEventListener("change", function () {
      var arquivos = inp.files || [];
      if (!arquivos.length) { return aoFalhar("Nenhum arquivo foi selecionado."); }
      var caminhos = [], semCaminho = 0;
      for (var i = 0; i < arquivos.length; i++) {
        // sem o path o arquivo é inútil pra nós: não dá pra copiar nem analisar
        if (!arquivos[i].path) { semCaminho++; continue; }
        caminhos.push(str(arquivos[i].path));
      }
      if (!caminhos.length) {
        return aoFalhar("Não consegui ler o caminho dos arquivos escolhidos (" +
          semCaminho + "). Aponte a pasta inteira e tire da lista o que não quiser.");
      }
      aoEscolher(caminhos, semCaminho);
    });
    if (document.body && document.body.appendChild) { document.body.appendChild(inp); }
    inp.click();
    var limpar = setTimeout(function () {
      if (inp.parentNode) { inp.parentNode.removeChild(inp); }
    }, 60000);
    // fora do navegador (harness de teste) um relógio de 60s seguraria o
    // processo de pé sem motivo nenhum
    try { if (limpar && limpar.unref) { limpar.unref(); } } catch (eU) {}
  }

  // ------------------------------------------------------------- acompanhar o plano
  function pararRelogio() {
    try {
      if (_relogio && typeof clearInterval === "function") { clearInterval(_relogio); }
    } catch (e) {}
    _relogio = null;
  }
  function acompanhar() {
    pararRelogio();
    if (estadoDaEtapa(estado) !== "rodando") { return; }
    if (typeof setInterval !== "function") { return; }
    _relogio = setInterval(atualizarDoDisco, 1500);
    try { if (_relogio && _relogio.unref) { _relogio.unref(); } } catch (e) {}
  }
  // O progresso mora no plano em disco (o maestro roda destacado, com o painel
  // fechado se for o caso). Aqui é só releitura.
  function atualizarDoDisco() {
    var c = correnteDaPonte();
    if (!c || !c.ler || !estado.plano) { return dados(); }
    var novo = null;
    try { novo = c.ler(estado.plano); } catch (e) { novo = null; }
    if (novo) { estado.plano = novo; }
    if (estadoDaEtapa(estado) !== "rodando") {
      estado.cancelando = false;
      pararRelogio(); lembrar();
    }
    publicar();
    return dados();
  }

  // ------------------------------------------------------------- ações
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    if (!relembrar()) { adotarLoteConhecido(); }
    publicar();
    acompanhar();
    return dados();
  }
  function parar() { pararRelogio(); }

  // Herança (decisão 10 / §4.2): o lote que a Preparar antiga já preparou neste
  // projeto chega aqui pronto — verde, rodando ou com o erro na cara.
  function adotarLoteConhecido() {
    if (estado.origem || estado.plano) { return; }
    var planos = planosConhecidos();
    for (var i = 0; i < planos.length; i++) {
      if (estaDispensado(planos[i].idLote)) { continue; }
      adotarPlano(planos[i]);
      return;
    }
  }
  function adotarPlano(plano) {
    var M = motor();
    estado.plano = plano;
    estado.origem = str(plano.modo) === "cartao" ? "cartao" : "pasta";
    estado.pasta = str(plano.origem);
    estado.destino = str(plano.destino);
    estado.nomeLote = str(plano.nomeLote || plano.nomeBin);
    estado.lista = itensDe(plano.selecao || []);
    estado.sel = M ? M.todos(estado.lista.length) : null;
    estado.verde = false;
    estado.erro = "";
  }

  function escolherOrigem(id) {
    var alvo = str(id);
    if (alvo !== "cartao" && alvo !== "pasta" && alvo !== "projeto" &&
        alvo !== "acervo" && alvo !== "selecao") { return dados(); }
    estado.origem = alvo;
    if (alvo === "projeto") { adotarBinSalva(); }
    // wp9-C: «Usar seleção da timeline» é OUTRO material — o plano do lote
    // anterior (herdado por «fazer mais neste acervo») solta a mão aqui,
    // senão a seleção, o destino e o card PROXY continuam lendo o lote velho.
    // O lote continua no armário (nada é dispensado); só deixa de ser «o material».
    if (alvo === "selecao" && estado.plano) { pararRelogio(); estado.plano = null; }
    estado.erro = "";
    estado.verde = false;
    publicar();
    if (alvo === "projeto") {
      // sem nodeId não há como ler a bin (setup legado): a escolha volta
      if (!binConfigurada() || !str(estado.binNodeId)) { carregarBins(); }
      else if (!estado.lista.length) { lerBin(); }
    }
    if (alvo === "acervo" && !str(estado.acervoNome)) { listarAcervos(); }
    if (alvo === "selecao" && !estado.selecaoTotal) { capturarSelecao(); }
    return dados();
  }

  // wp5g — a 5a origem, ponta a ponta.
  // Uma leitura so do host (o MESMO editarDumpTimeline que a Livre usa) da as
  // duas coisas que a fila precisa: os clipes selecionados (com o trecho de
  // cada um) e o JSON inteiro para congelar em tmp — e esse arquivo que vira
  // a flag --timeline do Diretor. Quem esta selecionado e a funcao pura da Livre
  // (VIBE.resolverAlvosTimeline): uma regra so para o produto inteiro.
  function pastaComum(caminhos) {
    var partes = null, i, j, atual;
    for (i = 0; i < caminhos.length; i++) {
      atual = str(caminhos[i]).replace(/\\/g, "/").split("/");
      atual.pop();
      if (partes === null) { partes = atual; continue; }
      for (j = 0; j < partes.length; j++) {
        if (String(partes[j]).toLowerCase() !== String(atual[j] || "").toLowerCase()) { break; }
      }
      partes = partes.slice(0, j);
    }
    return (partes || []).join("/");
  }
  function nomeDisponivelParaSelecao(nomeSequencia) {
    var base = str(nomeSequencia).replace(/^\s+|\s+$/g, "");
    base = base ? base + " · seleção" : "seleção da timeline";
    var acervos = memoria().acervos || {}, usados = {}, k, candidato = base, n = 2;
    for (k in acervos) {
      if (Object.prototype.hasOwnProperty.call(acervos, k)) {
        usados[str(k).replace(/^\s+|\s+$/g, "").toLowerCase()] = true;
      }
    }
    while (usados[candidato.toLowerCase()]) {
      candidato = base + " " + n;
      n += 1;
    }
    return candidato;
  }
  function capturarSelecao() {
    var p = ponte(), M = motor();
    if (!p || !p.evalJsx) {
      estado.erro = "Não consegui ler a timeline agora.";
      publicar();
      return Promise.resolve(dados());
    }
    estado.capturandoSelecao = true;
    estado.erro = "";
    publicar();
    return Promise.resolve(p.evalJsx("editarDumpTimeline", [""])).then(function (resposta) {
      var dump = p.jsonDe ? p.jsonDe(resposta) : null;
      if (!dump || !(dump.video instanceof Array)) { throw new Error(SEL_VAZIA); }
      var alvos = (VIBE.resolverAlvosTimeline
        ? (VIBE.resolverAlvosTimeline(dump) || {}).alvos : null) || [];
      var selecionados = [], k;
      for (k = 0; k < alvos.length; k++) {
        if (alvos[k] && alvos[k].selecionado && str(alvos[k].path)) { selecionados.push(alvos[k]); }
      }
      if (!selecionados.length) { throw new Error(SEL_VAZIA); }
      var vistos = {}, lista = [], clipes = [], caminhos = [], i, c, chave, entrada, duracao;
      for (i = 0; i < selecionados.length; i++) {
        c = selecionados[i];
        entrada = Number(c.inPoint) || 0;
        duracao = Math.max(0, (Number(c.end) || 0) - (Number(c.start) || 0));
        clipes.push({ caminho: str(c.path), inPoint: entrada,
          dur: duracao, out: entrada + duracao,
          nodeId: str(c.nodeId), proxy: str(c.proxy) });
        caminhos.push(str(c.path));
        chave = str(c.path).toLowerCase();
        if (Object.prototype.hasOwnProperty.call(vistos, chave)) { continue; }
        vistos[chave] = true;
        // wp9: o proxy anexado no Premiere viaja com o original (editar.jsx
        // devolve «proxy» quando o item tem hasProxy) — é o par explícito que
        // o card PROXY confere; sem ele, o card varre o disco pelo resolvedor.
        lista.push({ nome: str(c.path).replace(/\\/g, "/").split("/").pop(),
          caminho: str(c.path), bytes: 0, mtime: "", proxy: str(c.proxy) });
      }
      // D27: o mesmo arquivo pode aparecer várias vezes, com trechos diferentes.
      // O dump cru continua intacto e ganha o manifesto que Movimento e Fala já
      // entendem: uma fonte por caminho, com todas as janelas na mídia.
      var porCaminho = {}, clipesManifesto = [], g, clip;
      for (i = 0; i < clipes.length; i++) {
        clip = clipes[i]; chave = str(clip.caminho).toLowerCase();
        g = porCaminho[chave];
        if (!g) {
          g = { original: str(clip.caminho), proxy: str(clip.proxy),
            fonteId: str(clip.nodeId), janelas: [] };
          porCaminho[chave] = g; clipesManifesto.push(g);
        }
        if (!g.proxy && clip.proxy) { g.proxy = str(clip.proxy); }
        if (!g.fonteId && clip.nodeId) { g.fonteId = str(clip.nodeId); }
        g.janelas.push({ "in": Number(clip.inPoint) || 0, out: Number(clip.out) || 0 });
      }
      dump.clipes = clipesManifesto;
      var seq = dump.seq || {}, caminho = "";
      try {
        caminho = str(p.gravarTmp("timeline_fila_" + new Date().getTime() + ".json", JSON.stringify(dump)));
      } catch (eTmp) { caminho = ""; }
      estado.selecaoCaminho = caminho;
      estado.selecaoTotal = clipes.length;
      var nomeAtual = str(estado.nomeLote).replace(/^\s+|\s+$/g, "");
      var sugestaoAnterior = str(estado.nomeSugestaoSelecao);
      estado.selecaoSeqId = str(seq.sequenceID || seq.id);
      estado.selecaoSeqNome = str(seq.nome || seq.name);
      estado.nomeSugestaoSelecao = nomeDisponivelParaSelecao(estado.selecaoSeqNome);
      estado.selecaoClipes = clipes;
      estado.lista = lista;
      estado.sel = M ? M.todos(lista.length) : null;
      estado.pasta = pastaComum(caminhos) || estado.pasta;
      if (!nomeAtual || nomeAtual === sugestaoAnterior) {
        estado.nomeLote = estado.nomeSugestaoSelecao;
      }
      estado.capturandoSelecao = false;
      estado.erro = caminho ? "" : "Não consegui congelar a seleção em disco.";
      lembrar();
      publicar();
      return dados();
    }).then(null, function (e) {
      // o throw do caminho feliz (seleção vazia) tem de cair AQUI: o segundo
      // argumento do mesmo .then não pega o que o primeiro lançou
      estado.capturandoSelecao = false;
      estado.selecaoTotal = 0;
      estado.selecaoClipes = [];
      estado.lista = [];
      estado.erro = str((e && e.message) || e) || SEL_VAZIA;
      publicar();
      return dados();
    });
  }
  // a porta que a Fila pergunta: «o material desta fila e a selecao?». E por
  // ela que «A minha — a ordem da timeline» acende (wp5g/G3).
  function selecaoTimeline(st) {
    st = st || estado;
    return { ativa: str(st.origem) === "selecao" && Number(st.selecaoTotal) > 0,
      total: Number(st.selecaoTotal) || 0, caminho: str(st.selecaoCaminho),
      sequenceId: str(st.selecaoSeqId), sequenceName: str(st.selecaoSeqNome),
      clipes: (st.selecaoClipes || []).slice() };
  }

  function adotarBinSalva() {
    var origem = ((memoria().setup || {}).origem) || {};
    if (str(origem.tipo) !== "bin" || !str(origem.binNodeId) || !str(origem.binNome)) {
      return false;
    }
    estado.binNodeId = str(origem.binNodeId);
    estado.binNome = str(origem.binNome);
    estado.binCaminho = str(origem.binCaminho || origem.binNome);
    estado.nomeLote = estado.binNome;
    return true;
  }

  function carregarBins() {
    var p = ponte();
    estado.lendoBins = true;
    estado.erro = "";
    publicar();
    if (!p || !p.listarBins) {
      estado.lendoBins = false;
      estado.erro = "Não consegui listar as bins do Premiere agora.";
      publicar();
      return Promise.resolve(dados());
    }
    return Promise.resolve(p.listarBins()).then(function (info) {
      estado.bins = (info && info.bins) instanceof Array ? info.bins : [];
      estado.binSelecionadaNoProjeto = str(info && info.selecionada);
      estado.lendoBins = false;
      publicar();
      return dados();
    }, function () {
      estado.bins = [];
      estado.lendoBins = false;
      estado.erro = "Não consegui listar as bins. Confirme que há um projeto aberto no Premiere.";
      publicar();
      return dados();
    });
  }

  function escolherBin(bin) {
    if (!bin || !str(bin.nodeId) || !(Number(bin.nVideos) > 0)) { return dados(); }
    estado.binNodeId = str(bin.nodeId);
    estado.binNome = str(bin.nome);
    estado.binCaminho = str(bin.caminho || bin.nome);
    estado.nomeLote = estado.binNome;
    estado.verde = false;
    estado.erro = "";
    estado.lista = []; estado.sel = null; estado.pasta = "";
    publicar();
    return lerBin();
  }
  // WP4b: a bin é material de verdade — os ProjectItems viram a lista do lote
  // (original, tamanho, proxy anexado) pela MESMA leitura que a decupagem
  // legada usa (coletar.jsx::coletarManifestDaBin). A pasta do projeto é a
  // casa do lote (o «_decupar» nasce ali); nada é copiado. Subclipes do mesmo
  // arquivo contam uma vez; áudio solto não é material de decupagem.
  function lerBin() {
    var p = ponte(), M = motor(), nodeId = str(estado.binNodeId);
    if (!nodeId) { return Promise.resolve(dados()); }
    if (!p || !p.coletarManifestBin) {
      estado.erro = "Não consegui ler os vídeos da bin agora.";
      publicar();
      return Promise.resolve(dados());
    }
    estado.lendoBin = true;
    publicar();
    return Promise.resolve(p.coletarManifestBin(nodeId, null, {})).then(function (man) {
      if (str(estado.binNodeId) !== nodeId) { return dados(); }
      var clipes = (man && man.clipes) || [], vistos = {}, lista = [], i, c, cam, chave;
      for (i = 0; i < clipes.length; i++) {
        c = clipes[i] || {};
        cam = str(c.original);
        if (!cam || str(c.midia) === "audio") { continue; }
        chave = cam.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(vistos, chave)) { continue; }
        vistos[chave] = true;
        lista.push({ nome: cam.replace(/\\/g, "/").split("/").pop(), caminho: cam,
          bytes: Number(c.bytes) || 0, mtime: "", proxy: str(c.proxy) });
      }
      estado.lista = lista;
      estado.sel = M ? M.todos(lista.length) : null;
      estado.pasta = str(man && man.projeto_dir) || estado.pasta;
      estado.lendoBin = false;
      estado.erro = lista.length ? "" : "A bin escolhida não tem vídeo que eu consiga usar.";
      lembrar();                       // WP6: a escolha é intenção — sobrevive à vista
      publicar();
      return dados();
    }, function (e) {
      if (str(estado.binNodeId) !== nodeId) { return dados(); }
      estado.lendoBin = false;
      estado.erro = str((e && e.message) || e) || "Não consegui ler os vídeos da bin.";
      publicar();
      return dados();
    });
  }
  // os pares (original → proxy anexado no Premiere) dos vídeos marcados da bin
  function paresDaBin(st) {
    st = st || estado;
    if (st.origem !== "projeto" && st.origem !== "acervo" && st.origem !== "selecao") { return []; }
    var M = motor(), out = [], i;
    var marcados = M && M.arquivosMarcados ? M.arquivosMarcados(st.lista || [], selDe(st)) : [];
    for (i = 0; i < marcados.length; i++) {
      if (str(marcados[i].proxy) && str(marcados[i].caminho)) {
        out.push({ original: str(marcados[i].caminho), proxy: str(marcados[i].proxy) });
      }
    }
    return out;
  }
  // o material como LISTA (bin): quem confere proxies pergunta aqui em vez de
  // varrer a pasta do projeto, que não tem vídeo nenhum
  function itensDoMaterial() {
    var o = estado.origem;
    if ((o !== "projeto" && o !== "acervo" && o !== "selecao") || !estado.lista.length) { return null; }
    // wp9: a seleção da timeline também é material-lista (os originais não
    // moram numa pasta só) — a chave muda com a sequência congelada
    var chave = o === "projeto" ? "bin:" + str(estado.binNodeId)
      : (o === "selecao" ? "selecao:" + str(estado.selecaoSeqId) : "acervo:" + str(estado.acervoNome));
    return { chave: chave, originais: selecaoAtual(estado), pares: paresDaBin(estado) };
  }
  // WP4b-2: «Acervo já decupado» — o material é o do manifesto do acervo
  // (originais + proxies conhecidos); a decupagem já existe e a etapa 3 a
  // herda (produzir-decupagem.js::acervoHerdado). A casa do lote é a pasta
  // dos originais do acervo. Acervo sem os caminhos dos originais (manifesto
  // antigo) não serve de material — a falta diz isso.
  function infoAcervos() {
    var p = ponte();
    if (!p || !p.eventosSelecionados) { return { todos: [] }; }
    return p.eventosSelecionados(memoria(), p.pastaTrabalho ? p.pastaTrabalho() : "") || { todos: [] };
  }
  function listarAcervos() {
    var lista = [], i, d, man;
    estado.lendoAcervos = true; estado.erro = "";
    try {
      var todos = infoAcervos().todos || [];
      for (i = 0; i < todos.length; i++) {
        d = todos[i] || {}; man = d.man || {};
        lista.push({ nome: str(d.nome), manifesto: str(d.manifesto),
          takes: Array.isArray(man.takes) ? man.takes.length : (Number(d.contagem) || 0),
          originais: man.originais && typeof man.originais === "object" ? Object.keys(man.originais).length : 0,
          status: str(d.status) });
      }
    } catch (e) { estado.erro = "Não consegui ler os acervos deste projeto."; }
    lista.sort(function (a, b) { return a.nome < b.nome ? -1 : (a.nome > b.nome ? 1 : 0); });
    estado.acervos = lista;
    estado.lendoAcervos = false;
    publicar();
    return dados();
  }
  function descritorDoAcervo(nome) {
    try {
      var todos = infoAcervos().todos || [], i;
      for (i = 0; i < todos.length; i++) {
        if (str(todos[i] && todos[i].nome) === str(nome)) { return todos[i]; }
      }
    } catch (e) {}
    return null;
  }
  function escolherAcervo(nome) {
    var d = descritorDoAcervo(nome), M = motor();
    if (!d || !d.man) {
      estado.erro = "Não consegui ler o manifesto desse acervo.";
      publicar();
      return dados();
    }
    var man = d.man;
    var originais = man.originais && typeof man.originais === "object" ? man.originais : {};
    var proxies = man.proxies && typeof man.proxies === "object" ? man.proxies : {};
    var lista = [], vistos = {}, k, cam, chave;
    for (k in originais) {
      if (!Object.prototype.hasOwnProperty.call(originais, k)) { continue; }
      cam = str(originais[k]);
      if (!cam) { continue; }
      chave = cam.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(vistos, chave)) { continue; }
      vistos[chave] = true;
      lista.push({ nome: cam.replace(/\\/g, "/").split("/").pop(), caminho: cam,
        bytes: 0, mtime: "", proxy: str(proxies[k]) });
    }
    estado.acervoNome = str(nome);
    estado.acervoManifesto = str(d.manifesto);
    estado.acervoTakes = Array.isArray(man.takes) ? man.takes.length : (Number(d.contagem) || 0);
    estado.nomeLote = str(nome);
    estado.lista = lista;
    estado.sel = M ? M.todos(lista.length) : null;
    estado.pasta = str(man.originais_dir) ||
      (lista.length ? lista[0].caminho.replace(/\\/g, "/").split("/").slice(0, -1).join("/") : "");
    estado.verde = false;
    estado.erro = lista.length ? "" :
      "Este acervo não guarda os caminhos dos originais — decupe o material de novo por pasta ou bin.";
    lembrar();                         // WP6: a escolha é intenção — sobrevive à vista
    publicar();
    return dados();
  }
  function acervoDoMaterial(st) {
    st = st || estado;
    if (st.origem !== "acervo" || !str(st.acervoNome)) { return null; }
    return { nome: str(st.acervoNome), manifesto: str(st.acervoManifesto),
      takes: Number(st.acervoTakes) || 0 };
  }

  // «trocar»: a pergunta volta inteira. O lote que estava na tela é dispensado
  // nesta sessão — o plano em disco continua lá, intacto.
  function trocarOrigem() {
    var M = motor();
    if (estado.plano) { dispensar(estado.plano.idLote); }
    pararRelogio();
    estado.origem = ""; estado.pasta = ""; estado.destino = ""; estado.nomeLote = "";
    estado.binNodeId = ""; estado.binNome = ""; estado.binCaminho = "";
    estado.bins = []; estado.lendoBins = false;
    estado.lista = []; estado.sel = M ? M.nenhum() : null;
    estado.plano = null; estado.verde = false; estado.erro = "";
    estado.reconferido = null; estado.verTodos = false;
    estado.acervoNome = ""; estado.acervoManifesto = ""; estado.acervoTakes = 0;
    estado.nomeSugestaoSelecao = "";
    lembrar();                         // WP6: «trocar» também é intenção
    publicar();
    return dados();
  }

  function apontarOrigem() {
    var M = motor();
    var titulo = estado.origem === "cartao"
      ? "Selecione a pasta do cartão" : "Selecione a pasta com o material";
    var escolhida = escolherPastaNativa(titulo, estado.pasta);
    if (!escolhida) { return Promise.resolve(dados()); }
    estado.pasta = escolhida;
    estado.lista = []; estado.sel = M ? M.nenhum() : null;
    estado.erro = ""; estado.lendo = true;
    if (!estado.nomeLote) { estado.nomeLote = nomeDaPasta(escolhida); }
    publicar();
    var c = correnteDaPonte();
    if (!c || !c.listarOrigem) {
      estado.lendo = false;
      estado.erro = "Não consegui ler a pasta agora. Tente de novo.";
      publicar();
      return Promise.resolve(dados());
    }
    return Promise.resolve(c.listarOrigem(escolhida)).then(function (itens) {
      estado.lista = itens || [];
      estado.sel = M ? M.todos(estado.lista.length) : null;
      estado.lendo = false;
      lembrar();                       // WP6: a escolha é intenção — sobrevive à vista
      publicar();
      return dados();
    }, function (e) {
      estado.lendo = false;
      estado.erro = str((e && e.message) || e);
      publicar();
      return dados();
    });
  }

  // «＋ escolher no Explorer»: SOMA à lista (o mesmo take escolhido de novo não
  // duplica — largada.js:somar reconhece pelo caminho).
  function somarArquivos() {
    var M = motor();
    escolherArquivosNativos("Selecione os arquivos do evento",
      estado.pasta || pastaDe((estado.lista[0] || {}).caminho),
      function (caminhos, ignorados) {
        var r = M.somar(estado.lista, itensDe(caminhos));
        estado.sel = M.remarcar(estado.lista, selDe(estado), r.lista);
        estado.sel = M.marcar(estado.sel, M.indicesDe(r.lista, caminhos));
        estado.lista = r.lista;
        if (!estado.pasta) { estado.pasta = pastaDe(caminhos[0]); }
        if (!estado.nomeLote) { estado.nomeLote = nomeDaPasta(estado.pasta); }
        estado.erro = "";
        publicar();
        toast(r.novos + " arquivo(s) somados à lista" +
          (r.jaTinha ? " · " + r.jaTinha + " já estavam" : "") +
          (ignorados ? " · " + ignorados + " sem caminho legível" : "") + ".", "ok");
      },
      function (motivo) {
        estado.erro = motivo;
        publicar();
      });
    return dados();
  }

  // ✕ / «devolver»: o arquivo sai (ou volta) do lote sem sumir da lista — dá
  // pra desfazer com um clique, e nada é apagado do disco nunca.
  function alternarItem(indice) {
    var M = motor();
    if (!M) { return dados(); }
    estado.sel = M.alternar(selDe(estado), Number(indice), {});
    publicar();
    return dados();
  }

  function escolherDestino() {
    var p = escolherPastaNativa("Selecione a pasta de destino", estado.destino);
    if (!p) { return dados(); }
    // trocar o destino depois de uma falha começa um lote novo: o plano velho
    // fica no disco, no lugar velho, intocado
    if (estado.plano && estadoDaEtapa(estado) === "falhou") {
      dispensar(estado.plano.idLote);
      estado.plano = null;
    }
    estado.destino = p;
    estado.erro = "";
    publicar();
    return dados();
  }

  // Sinal cooperativo só para o corrente.json desta cópia.
  function cancelarCopia() {
    var c = correnteDaPonte();
    if (estado.cancelando || !estado.plano || !c || !c.cancelar) {
      return Promise.resolve(dados());
    }
    estado.cancelando = true;
    estado.erro = "";
    publicar();
    return Promise.resolve(c.cancelar(estado.plano)).then(function () {
      toast("Cancelamento pedido — o que já foi copiado continua salvo.", "info");
      return dados();
    }, function (e) {
      estado.cancelando = false;
      estado.erro = str((e && e.message) || e) || "Não consegui cancelar a cópia.";
      publicar();
      return dados();
    });
  }

  function verTudo() {
    estado.verTodos = !estado.verTodos;
    publicar();
    return dados();
  }

  // o caminho REAL entregue pela cópia (o mapa origem→destino do plano); o
  // nome pode ter mudado no destino quando houve colisão de nome no cartão
  function primeiroEntregue(plano) {
    var mapa = (plano || {}).mapa || {}, k;
    for (k in mapa) {
      if (Object.prototype.hasOwnProperty.call(mapa, k)) { return str(mapa[k]); }
    }
    return str((plano || {}).destino);
  }

  function abrirNoSistema(caminho) {
    var c = correnteDaPonte();
    if (!c || !c.mostrarNaPasta || !caminho) { return Promise.resolve(false); }
    return Promise.resolve(c.mostrarNaPasta(caminho))["catch"](function () { return false; });
  }

  // O que a etapa entrega pro motor. É o MESMO formulário que a largada monta
  // — só que com as etapas das outras fases desligadas: a etapa 1 é dona do
  // lote e do backup, e de mais nada.
  function formDoPlano(st) {
    st = st || estado;
    var M = motor();
    var sel = selDe(st);
    var marcados = M ? M.arquivosMarcados(st.lista, sel) : [];
    var nome = nomeEfetivo(st);
    var caminhos = [];
    for (var i = 0; i < marcados.length; i++) { caminhos.push(marcados[i].caminho); }
    return {
      modo: st.origem === "cartao" ? "cartao" : "pasta",
      origem: str(st.pasta),
      destino: str(st.destino),
      idLote: "",
      nomeLote: nome,
      nomeBin: nome,
      nomesEmUso: nomesEmUso(),
      selecao: caminhos,
      proxyPares: paresDaBin(st),
      bin: st.origem === "projeto" ? { nodeId: str(st.binNodeId), nome: str(st.binNome),
        caminho: str(st.binCaminho) } : null,
      acervo: st.origem === "acervo" && str(st.acervoNome)
        ? { nome: str(st.acervoNome), manifesto: str(st.acervoManifesto) } : null,
      selecionados: caminhos.length,
      bytes: M ? M.bytesMarcados(st.lista, sel) : 0,
      etapas: { backup: st.origem === "cartao", proxies: false, movimento: false, fala: false },
      falaModo: "todos",
      falaArquivos: [],
      criadoEm: new Date().toISOString()
    };
  }

  function faltaParaDisparar() {
    var M = motor();
    if (estado.origem === "acervo") {
      if (!str(estado.acervoNome)) { return "Escolha qual acervo deste projeto é o material."; }
      if (!contarMarcados(estado)) {
        return "Este acervo não guarda os caminhos dos originais — decupe o material de novo por pasta ou bin.";
      }
      return "";
    }
    if (estado.origem === "projeto") {
      if (!binConfigurada()) { return "Ainda não sei qual bin tem os brutos deste projeto."; }
      if (!str(estado.binNodeId)) { return "Escolha a bin de novo — preciso ler os vídeos dela."; }
      if (estado.lendoBin) { return "Ainda estou lendo os vídeos da bin."; }
      if (!contarMarcados(estado)) { return "A bin escolhida não tem vídeo que eu consiga usar."; }
      return faltaDoNome();
    }
    if (!contarMarcados(estado)) { return "Escolha ao menos um vídeo para este lote."; }
    if (estado.origem !== "cartao") { return faltaDoNome(); }
    var faltas = M ? M.validar(formDoPlano(estado)) : [];
    return faltas.length ? faltas[0] : "";
  }

  // CTA. No cartão isso monta o plano REAL e dispara a corrente (o mesmo
  // caminho da Preparar). Na pasta e na bin não há o que o motor faça — nada é
  // copiado —, então o lote fica definido e a etapa fecha, sem teatro.
  function confirmar() {
    var M = motor();
    if (faltaParaDisparar()) {
      estado.erro = faltaParaDisparar();
      publicar();
      return Promise.resolve(null);
    }
    if (estado.origem === "projeto") {
      estado.verde = true; estado.erro = "";
      lembrar();
      publicar();
      toast("Beleza — o material já está no projeto; nada foi copiado.", "ok");
      return Promise.resolve(null);
    }
    if (estado.origem === "pasta") {
      estado.verde = true; estado.erro = "";
      lembrar();
      publicar();
      toast("Lote pronto — nada foi copiado, o material já estava no computador.", "ok");
      return Promise.resolve(null);
    }
    if (estado.origem === "acervo") {
      estado.verde = true; estado.erro = "";
      lembrar();
      publicar();
      toast("O acervo «" + str(estado.acervoNome) + "» é o material — decupagem herdada, nada copiado.", "ok");
      return Promise.resolve(null);
    }
    var c = correnteDaPonte();
    if (!c || !c.disparar) {
      estado.erro = "Não consegui falar com o motor de preparação agora.";
      publicar();
      return Promise.resolve(null);
    }
    var plano = M.montarPlano(formDoPlano(estado));
    estado.disparando = true; estado.erro = "";
    publicar();
    return Promise.resolve(c.disparar(plano)).then(function (caminho) {
      if (!plano.caminhoPlano) { plano.caminhoPlano = str(caminho); }
      registrarLote(plano);
      estado.plano = plano;
      estado.disparando = false;
      lembrar();
      publicar();
      acompanhar();
      return plano;
    }, function (e) {
      estado.disparando = false;
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  // «tentar de novo» = retomar o MESMO plano: o maestro pula o que já ficou
  // pronto (ponte.js:correnteRetomar).
  function tentarDeNovo() {
    var c = correnteDaPonte();
    if (!c || !c.retomar || !estado.plano) { return Promise.resolve(null); }
    estado.erro = "";
    publicar();
    return Promise.resolve(c.retomar(estado.plano)).then(function () {
      atualizarDoDisco();
      acompanhar();
      return dados();
    }, function (e) {
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  // «Conferir o backup de novo» (decisão 26.b): audita o material contra o
  // manifesto gravado no disco. Não precisa do cartão, não copia nada.
  function reconferir() {
    var c = correnteDaPonte();
    if (!c || !c.reconferir || !estado.plano) { return Promise.resolve(null); }
    estado.reconferindo = true; estado.erro = "";
    publicar();
    return Promise.resolve(c.reconferir(estado.plano)).then(function (r) {
      estado.reconferindo = false;
      estado.reconferido = r || null;
      publicar();
      return r;
    }, function (e) {
      estado.reconferindo = false;
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  function binConfigurada() {
    if (str(estado.binNodeId) && str(estado.binNome)) { return true; }
    try {
      return !!(VIBE.fluxoDecupagem && VIBE.fluxoDecupagem.temOrigemBin &&
        VIBE.fluxoDecupagem.temOrigemBin());
    } catch (e) { return false; }
  }
  function nomeDaBin() {
    if (str(estado.binNome)) { return str(estado.binNome); }
    try {
      var p = ponte();
      var mem = p && p.lerMemoria ? (p.lerMemoria() || {}) : {};
      var origem = (mem.setup || {}).origem || {};
      return str(origem.binNome);
    } catch (e) { return ""; }
  }

  // ---------------------------------------------------------------- tela
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = String(conteudo); }
    return e;
  }
  function protegido(fn) {
    return function () {
      try {
        var p = fn();
        if (p && p["catch"]) { p["catch"](function () {}); }
      } catch (e) {}
    };
  }
  function botao(rotulo, classe, aoClicar) {
    var b = el("button", classe, rotulo);
    b.type = "button";
    b.addEventListener("click", protegido(aoClicar));
    return b;
  }

  function injetarCss() {
    if (!document.getElementById || document.getElementById("pzb-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzb-css";
    s.textContent = [
      ".pzb-pergunta{color:var(--txt-tit);font-size:12.5px;font-weight:750;margin:2px 0 8px;}",
      ".pzb-card{display:flex;align-items:center;gap:10px;width:100%;text-align:left;",
      "  cursor:pointer;padding:10px 11px;margin-bottom:7px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);color:var(--txt);font:inherit;}",
      ".pzb-card:hover{border-color:rgba(var(--rgb-lar),.6);}",
      ".pzb-card-ic{flex:none;font-size:17px;}",
      ".pzb-card-txt{flex:1;min-width:0;}",
      ".pzb-card-txt b{display:block;color:var(--txt-tit);font-size:11.5px;}",
      ".pzb-card-txt small{display:block;color:var(--mut);font-size:10.5px;line-height:1.4;}",
      ".pzb-escolhido{display:flex;align-items:center;gap:8px;margin:0 0 8px;}",
      ".pzb-escolhido-t{flex:1;min-width:0;color:var(--txt-tit);font-size:11.5px;font-weight:700;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzb-mini{border:1px solid var(--linha2);background:var(--bg-card);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:3px 8px;font:inherit;font-size:10px;cursor:pointer;}",
      ".pzb-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzb-mini[disabled]{opacity:.5;cursor:default;}",
      ".pzb-progresso{display:flex;flex-direction:column;gap:4px;padding:7px 8px;",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);}",
      ".pzb-barra{height:6px;overflow:hidden;border-radius:999px;background:var(--linha2);}",
      ".pzb-barra-fill{height:100%;border-radius:inherit;background:var(--cor-lar2);",
      "  transition:width .2s linear;}",
      ".pzb-cancelar{align-self:flex-start;}",
      ".pzb-conta{color:var(--txt);font-size:11px;margin:4px 0 5px;}",
      ".pzb-nome{display:flex;align-items:center;gap:6px;margin:4px 0 6px;}",
      ".pzb-nome-lbl{color:var(--mut);font-size:10.5px;flex:none;}",
      ".pzb-nome-in{flex:1;min-width:0;background:var(--bg);color:var(--txt);border:1px solid var(--linha2);",
      "  border-radius:var(--raio-sm);padding:3px 6px;font:inherit;font-size:11px;}",
      ".pzb-nome-in[disabled]{opacity:.6;}",
      ".pzb-lista{border:1px solid var(--linha2);border-radius:var(--raio-sm);",
      "  background:var(--bg);max-height:190px;overflow:auto;margin-bottom:5px;}",
      ".pzb-item{display:flex;align-items:center;gap:7px;padding:3px 8px;font-size:10.5px;",
      "  border-bottom:1px solid var(--linha2);}",
      ".pzb-item:last-child{border-bottom:none;}",
      ".pzb-item-fora{opacity:.45;}",
      ".pzb-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzb-tam{flex:none;color:var(--mut);font-size:9.5px;}",
      ".pzb-x,.pzb-ic{flex:none;border:0;background:transparent;color:var(--mut);font:inherit;",
      "  font-size:11px;cursor:pointer;padding:0 2px;}",
      ".pzb-x:hover{color:var(--cor-lar2);}",
      ".pzb-ic:hover{color:var(--txt-tit);}",
      ".pzb-acoes{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 7px;}",
      ".pzb-nota{color:var(--mut);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzb-caminho{display:flex;align-items:center;gap:6px;margin:3px 0 5px;}",
      ".pzb-caminho-t{flex:1;min-width:0;color:var(--mut2);font-size:10px;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:left;}",
      ".pzb-fix{border:1px solid rgba(var(--rgb-tea),.35);background:rgba(var(--rgb-tea),.07);",
      "  border-radius:var(--raio-sm);padding:7px 9px;margin:5px 0;}",
      ".pzb-fix-t{color:var(--txt-tit);font-size:11px;font-weight:700;}",
      ".pzb-beco{border:1px solid rgba(var(--rgb-lar),.55);background:rgba(var(--rgb-lar),.07);",
      "  border-radius:var(--raio-sm);padding:8px 9px;margin:5px 0;color:var(--txt);font-size:11px;",
      "  line-height:1.5;}",
      ".pzb-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzb-linha-ok{color:var(--txt);font-size:10.5px;line-height:1.5;}",
      ".pzb-linha-aviso{color:var(--cor-lar2);font-size:10.5px;line-height:1.5;}",
      ".pzb-cta{width:100%;margin-top:7px;padding:8px 10px;border-radius:var(--raio-sm);",
      "  border:1px solid rgba(var(--rgb-lar),.75);background:rgba(var(--rgb-lar),.16);",
      "  color:var(--txt-tit);font:inherit;font-size:11.5px;font-weight:750;cursor:pointer;}",
      ".pzb-cta:hover{background:rgba(var(--rgb-lar),.24);}",
      ".pzb-cta[disabled]{opacity:.5;cursor:default;}",
      ".pzb-rodape{margin-top:9px;padding-top:7px;border-top:1px solid var(--linha2);}",
      ".pzb-rodando{color:var(--txt-tit);font-size:11.5px;font-weight:700;margin:3px 0;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  function cartaoDeOrigem(o) {
    var b = el("button", "pzb-card");
    b.type = "button";
    b.appendChild(el("span", "pzb-card-ic", o.icone));
    var txt = el("span", "pzb-card-txt");
    txt.appendChild(el("b", null, o.titulo));
    txt.appendChild(el("small", null, o.apoio));
    b.appendChild(txt);
    b.addEventListener("click", protegido(function () { return escolherOrigem(o.id); }));
    return b;
  }

  function cabecalho() {
    var linha = el("div", "pzb-escolhido");
    var rot = estado.origem === "cartao"
      ? ("📇 Do cartão" + (estado.pasta ? " " + estado.pasta : ""))
      : estado.origem === "pasta" ? "💻 Pasta no computador"
      : estado.origem === "acervo" ? "🗂 Acervo já decupado" : "🎬 Bin do Premiere";
    linha.appendChild(el("span", "pzb-escolhido-t", rot));
    linha.appendChild(botao("trocar", "pzb-mini", function () { return trocarOrigem(); }));
    return linha;
  }

  function linhaDeCaminho(caminho, rotuloDoBotao, aoTrocar) {
    var linha = el("div", "pzb-caminho");
    linha.appendChild(el("span", "pzb-caminho-t", caminho));
    linha.appendChild(botao("📂", "pzb-mini pzb-pasta-btn", function () {
      return abrirNoSistema(caminho);
    }));
    if (rotuloDoBotao) { linha.appendChild(botao(rotuloDoBotao, "pzb-mini", aoTrocar)); }
    return linha;
  }

  function listaViva(editavel) {
    var M = motor();
    var caixa = el("div", "pzb-lista");
    var quantos = estado.verTodos ? estado.lista.length : QUANTOS_NA_LISTA;
    var sel = selDe(estado);
    for (var i = 0; i < estado.lista.length && i < quantos; i++) {
      caixa.appendChild(linhaDeArquivo(estado.lista[i], i, !!sel.marcados[i], M, editavel));
    }
    return caixa;
  }
  function linhaDeArquivo(item, indice, dentro, M, editavel) {
    var linha = el("div", "pzb-item" + (dentro ? "" : " pzb-item-fora"));
    linha.appendChild(el("span", "pzb-nm", item.nome));
    if (item.bytes && M) { linha.appendChild(el("span", "pzb-tam", M.fmtBytes(item.bytes))); }
    linha.appendChild(botao("📂", "pzb-ic pzb-pasta-btn", function () {
      return abrirNoSistema(item.caminho);
    }));
    if (editavel) {
      var b = botao(dentro ? "✕" : "devolver", "pzb-x", function () {
        return alternarItem(indice);
      });
      b.title = dentro ? "tirar do lote" : "devolver ao lote";
      linha.appendChild(b);
    }
    return linha;
  }

  // Enquanto o lote é só uma escolha, a lista é VIVA (✕ e ＋). Depois que o
  // material foi copiado e conferido, ela vira lista de CONFERÊNCIA: mexer nela
  // não desfaz cópia nenhuma, e um botão que não cumpre é pior que nenhum.
  // Trocar de material continua a um clique, no «trocar» do cabeçalho.
  function pintarConferencia(raiz) {
    var M = motor();
    var editavel = !estado.plano;
    var n = contarMarcados(estado);
    var bytes = M ? M.bytesMarcados(estado.lista, selDe(estado)) : 0;
    raiz.appendChild(el("div", "pzb-conta",
      n + (n === 1 ? " vídeo conferido" : " vídeos conferidos") +
      (bytes ? " · " + M.fmtBytes(bytes) : "")));
    raiz.appendChild(listaViva(editavel));
    // o nome fecha junto com o lote: verde, o acervo já tem identidade —
    // e um acervo já decupado chega com o nome dele
    if (estado.origem !== "acervo") { pintarNome(raiz, editavel && estadoDaEtapa(estado) !== "verde"); }
    var acoes = el("div", "pzb-acoes");
    if (editavel && estado.origem !== "projeto" && estado.origem !== "acervo") {
      acoes.appendChild(botao("＋ escolher no Explorer", "pzb-mini", function () {
        return somarArquivos();
      }));
    }
    if (estado.lista.length > QUANTOS_NA_LISTA) {
      acoes.appendChild(botao(estado.verTodos ? "▴ mostrar menos"
        : ("▾ ver os " + estado.lista.length), "pzb-mini", function () { return verTudo(); }));
    }
    raiz.appendChild(acoes);
    if (!editavel) {
      raiz.appendChild(el("div", "pzb-nota",
        "este lote já foi copiado e conferido — somar ou tirar arquivo aqui seria outro lote."));
    }
  }

  function pintarBackup(raiz, backup, plano, titulo) {
    var linhas = linhasDoBackup(backup, plano);
    if (!linhas.length) { return; }
    if (titulo) { raiz.appendChild(el("div", "pzb-nota", titulo)); }
    for (var i = 0; i < linhas.length; i++) {
      raiz.appendChild(el("div",
        linhas[i].tom === "ok" ? "pzb-linha-ok" : "pzb-linha-aviso", linhas[i].texto));
    }
  }

  function pintarDestinoDoCartao(raiz) {
    var M = motor();
    raiz.appendChild(el("div", "pzb-nota",
      "os originais vão para (cópia verificada byte a byte):"));
    if (estado.destino) {
      raiz.appendChild(linhaDeCaminho(estado.destino, "trocar…", function () {
        return escolherDestino();
      }));
    } else {
      var acoes = el("div", "pzb-acoes");
      acoes.appendChild(botao("Escolher a pasta de destino…", "pzb-mini", function () {
        return escolherDestino();
      }));
      raiz.appendChild(acoes);
    }
    var fix = el("div", "pzb-fix");
    fix.appendChild(el("div", "pzb-fix-t", "🛡 Backup verificado — sempre incluso no cartão"));
    var bytes = M ? M.bytesMarcados(estado.lista, selDe(estado)) : 0;
    fix.appendChild(el("div", "pzb-nota",
      "os originais são conferidos byte a byte antes de qualquer processamento" +
      (bytes ? " · este lote pesa " + M.fmtBytes(bytes) : "")));
    raiz.appendChild(fix);
  }

  function pintarCta(raiz) {
    var falta = faltaParaDisparar();
    var rot = estado.origem === "cartao"
      ? ("Importar os " + contarMarcados(estado) + " ›")
      : estado.origem === "pasta" ? "Usar esta pasta ›"
      : estado.origem === "acervo" ? "Usar este acervo ›" : "Usar esta bin ›";
    var b = botao(estado.disparando ? "Começando…" : rot,
      "pzb-cta pz-executa", function () {
      return confirmar();
    });
    if (falta || estado.disparando) { b.disabled = true; }
    raiz.appendChild(b);
    if (falta) { raiz.appendChild(el("div", "pzb-nota", falta)); }
  }

  function pintarRodando(raiz) {
    var M = motor();
    var pr = M ? M.progressoDoPlano(estado.plano) : null;
    var caixa = el("div", "pzb-progresso");
    caixa.appendChild(el("div", "pzb-rodando", "⟳ " + (pr ? pr.rotulo : "copiando…")));
    if (pr && pr.total) {
      caixa.appendChild(el("div", "pzb-nota",
        pr.feito + " de " + pr.total + " arquivos"));
    }
    if (pr && pr.etapa) { caixa.appendChild(el("div", "pzb-nota", pr.etapa)); }
    if (pr && pr.bytesTotal > 0) {
      var percentual = pr.percentual == null ?
        Math.round(100 * pr.bytesFeitos / pr.bytesTotal) : Math.round(pr.percentual);
      percentual = Math.max(0, Math.min(100, percentual));
      var fmtBase = M && M.fmtBytes ? M.fmtBytes : function (n) {
        return Math.round(Number(n || 0) / 1048576) + " MB";
      };
      var fmt = function (n) { return Number(n || 0) > 0 ? fmtBase(n) : "0 B"; };
      caixa.appendChild(el("div", "pzb-nota pzb-bytes",
        fmt(pr.bytesFeitos) + " de " + fmt(pr.bytesTotal) + " · " +
        Number(pr.mbps || 0).toFixed(1).replace(".", ",") + " MB/s · " +
        percentual + "%"));
      var barra = el("div", "pzb-barra");
      var preenchida = el("div", "pzb-barra-fill");
      preenchida.style.width = percentual + "%";
      barra.appendChild(preenchida);
      caixa.appendChild(barra);
    }
    var itens = pr && pr.itens ? pr.itens : [];
    for (var i = 0; i < itens.length && i < QUANTOS_NA_LISTA; i++) {
      caixa.appendChild(el("div", "pzb-nota", itens[i].nome + " — " + itens[i].estado));
    }
    caixa.appendChild(el("div", "pzb-nota",
      "pode fechar o painel e até o Premiere: a preparação segue sozinha."));
    var cancelar = botao(estado.cancelando ? "Cancelando…" : "Cancelar cópia",
      "pzb-mini pzb-cancelar", cancelarCopia);
    cancelar.disabled = estado.cancelando;
    caixa.appendChild(cancelar);
    raiz.appendChild(caixa);
  }

  function pintarFalhou(raiz) {
    var plano = estado.plano || {};
    var causa = str((plano.estado || {}).erro) || "a preparação parou antes de terminar.";
    raiz.appendChild(el("div", "pzb-beco", causa));
    pintarBackup(raiz, (plano.saidas || {}).backup, plano);
    var acoes = el("div", "pzb-acoes");
    acoes.appendChild(botao("escolher outro destino…", "pzb-mini", function () {
      return escolherDestino();
    }));
    acoes.appendChild(botao("tentar de novo", "pzb-mini pz-executa", function () {
      return tentarDeNovo();
    }));
    raiz.appendChild(acoes);
  }

  function pintarBin(raiz) {
    if (!binConfigurada()) {
      raiz.appendChild(el("div", "pzb-pergunta", "Escolha uma bin com vídeos:"));
      raiz.appendChild(el("div", "pzb-nota", BIN_SO_LE_BIN));
      if (estado.lendoBins) {
        raiz.appendChild(el("div", "pzb-nota", "lendo as bins do Premiere…"));
        return;
      }
      if (!estado.bins.length) {
        raiz.appendChild(el("div", "pzb-beco",
          "Não encontrei uma bin com vídeos neste projeto."));
        raiz.appendChild(botao("Tentar listar de novo", "pzb-mini", carregarBins));
        return;
      }
      var marcada = str(estado.binSelecionadaNoProjeto);
      var ordenadas = estado.bins.slice().sort(function (a, b) {
        return (str(b.nodeId) === marcada ? 1 : 0) - (str(a.nodeId) === marcada ? 1 : 0);
      });
      for (var i = 0; i < ordenadas.length; i++) {
        (function (bin) {
          if (!(Number(bin.nVideos) > 0)) { return; }
          raiz.appendChild(botao(str(bin.caminho || bin.nome) + " · " +
            Number(bin.nVideos) + " vídeos" +
            (marcada && str(bin.nodeId) === marcada ? " · selecionada no Projeto" : ""),
            "pzb-card", function () {
            return escolherBin(bin);
          }));
        })(ordenadas[i]);
      }
      return;
    }
    var nome = nomeDaBin(), verde = estadoDaEtapa(estado) === "verde";
    raiz.appendChild(el("div", "pzb-conta", "▸ " + (nome || "a bin dos brutos deste projeto")));
    if (estado.lendoBin) {
      raiz.appendChild(el("div", "pzb-nota", "lendo os vídeos da bin…"));
      return;
    }
    if (estado.lista.length) { pintarConferencia(raiz); }
    else { pintarNome(raiz, !verde); }
    raiz.appendChild(el("div", "pzb-nota",
      "sem cópia nem backup — o material já está no lugar"));
    if (verde) { return; }
    pintarCta(raiz);
  }
  // Nome do acervo (decisão 5 do WP4): sugerido pela pasta/bin, editável
  // enquanto o lote é só uma escolha, único entre os lotes conhecidos.
  function pintarNome(raiz, editavel) {
    var caixa = el("div", "pzb-nome");
    caixa.appendChild(el("label", "pzb-nome-lbl", "Nome do acervo"));
    var input = document.createElement("input");
    input.type = "text";
    input.className = "pzb-nome-in";
    input.placeholder = "Ex.: CARTÃO A ou DRONE";
    input.value = nomeEfetivo(estado);
    input.disabled = !editavel;
    input.addEventListener("input", function () { estado.nomeLote = str(input.value); });
    input.addEventListener("change", function () { renomear(input.value); });
    caixa.appendChild(input);
    raiz.appendChild(caixa);
  }
  function nomeSugerido(st) {
    st = st || estado;
    if (st.origem === "selecao") {
      return str(st.nomeSugestaoSelecao) || nomeDisponivelParaSelecao(st.selecaoSeqNome);
    }
    if (st.origem === "projeto") { return nomeDaBin(); }
    return nomeDaPasta(st.pasta) || nomeDaPasta(st.destino) || "";
  }
  // campo vazio volta à sugestão — o mesmo nome que o plano vai levar
  function nomeEfetivo(st) {
    st = st || estado;
    return str(st.nomeLote) || nomeSugerido(st) || "Lote";
  }
  function renomear(valor) {
    estado.nomeLote = str(valor).replace(/^\s+|\s+$/g, "");
    estado.erro = "";
    publicar();
    return dados();
  }
  // a régua do nome é a do motor (largada.validar): vazio ou repetido entre os
  // lotes conhecidos — só as faltas que falam do nome interessam aqui
  function faltaDoNome() {
    var M = motor();
    if (!M || !M.validar) { return ""; }
    var faltas = M.validar(formDoPlano(estado)), i;
    for (i = 0; i < faltas.length; i++) {
      if (/nome/i.test(faltas[i])) { return faltas[i]; }
    }
    return "";
  }

  function pintarAcervo(raiz) {
    var verde = estadoDaEtapa(estado) === "verde", i;
    if (!str(estado.acervoNome)) {
      raiz.appendChild(el("div", "pzb-pergunta", "Qual acervo deste projeto é o material?"));
      if (estado.lendoAcervos) {
        raiz.appendChild(el("div", "pzb-nota", "lendo os acervos…"));
        return;
      }
      if (!estado.acervos.length) {
        raiz.appendChild(el("div", "pzb-beco", "Ainda não há acervo decupado neste projeto."));
      }
      for (i = 0; i < estado.acervos.length; i++) {
        (function (a) {
          raiz.appendChild(botao(a.nome + " · " + a.takes + (a.takes === 1 ? " take" : " takes") +
            (a.originais ? " · " + a.originais + " vídeos" : ""), "pzb-card", function () {
            return escolherAcervo(a.nome);
          }));
        })(estado.acervos[i]);
      }
      // R13: a etapa não muda a tela do editor — só diz onde a biblioteca mora
      raiz.appendChild(el("div", "pzb-nota",
        "Quer um acervo que ainda não está neste projeto? Traga-o pela aba Takes ▸ «Trazer acervo» — ele aparece aqui em seguida."));
      return;
    }
    raiz.appendChild(el("div", "pzb-conta", "▸ acervo «" + str(estado.acervoNome) + "» · " +
      (Number(estado.acervoTakes) || 0) + " takes decupados"));
    if (estado.lista.length) { pintarConferencia(raiz); }
    raiz.appendChild(el("div", "pzb-nota",
      "sem cópia nem backup — a decupagem deste acervo já está feita; proxies que faltarem são conferidos na etapa 2"));
    if (verde) { return; }
    pintarCta(raiz);
  }

  function pintarLote(raiz) {
    var verde = estadoDaEtapa(estado) === "verde";
    if (estado.lendo) {
      raiz.appendChild(el("div", "pzb-nota", "lendo a pasta…"));
    }
    if (!estado.lista.length && !estado.lendo) {
      raiz.appendChild(el("div", "pzb-nota", estado.origem === "cartao"
        ? "Aponte o cartão: a unidade dele (E:\\) ou a pasta em que ele está."
        : "Aponte a pasta com o material deste evento."));
      var acoes = el("div", "pzb-acoes");
      acoes.appendChild(botao(estado.origem === "cartao"
        ? "Escolher a pasta do cartão…" : "Escolher a pasta…", "pzb-mini", function () {
        return apontarOrigem();
      }));
      acoes.appendChild(botao("＋ escolher no Explorer", "pzb-mini", function () {
        return somarArquivos();
      }));
      raiz.appendChild(acoes);
      return;
    }
    if (estado.lista.length) { pintarConferencia(raiz); }
    if (estado.pasta && estado.origem !== "cartao") {
      raiz.appendChild(linhaDeCaminho(estado.pasta, "escolher outra…", function () {
        return apontarOrigem();
      }));
    }
    if (estado.origem === "cartao") { pintarDestinoDoCartao(raiz); }
    if (verde) {
      var plano = estado.plano;
      if (plano) {
        pintarBackup(raiz, (plano.saidas || {}).backup, plano);
        var linha = el("div", "pzb-acoes");
        linha.appendChild(botao("📂 abrir a pasta", "pzb-mini", function () {
          return abrirNoSistema(primeiroEntregue(plano));
        }));
        raiz.appendChild(linha);
      }
      return;
    }
    pintarCta(raiz);
  }

  function pintarRodape(raiz) {
    if (!podeReconferir(estado)) { return; }
    var box = el("div", "pzb-rodape");
    var b = botao(estado.reconferindo ? "conferindo…" : "Conferir o backup de novo",
      "pzb-mini pz-executa", function () { return reconferir(); });
    if (estado.reconferindo) { b.disabled = true; }
    box.appendChild(b);
    if (estado.reconferido) {
      pintarBackup(box, estado.reconferido, estado.plano,
        "conferido agora, pelo registro gravado junto com a cópia:");
    }
    raiz.appendChild(box);
  }

  // wp5g: o card da 5a origem — o que foi congelado, de qual sequencia, e o
  // gesto de refazer a foto. A lista dos arquivos e a mesma das outras origens.
  function pintarSelecao(raiz) {
    var box = el("div", "pzb-escolhido");
    var sel = selecaoTimeline(estado);
    if (estado.capturandoSelecao) {
      box.appendChild(el("div", "pzb-nota", SEL_LENDO));
    } else if (sel.total) {
      box.appendChild(el("div", "pzb-escolhido-t",
        sel.total + (sel.total === 1 ? " clipe selecionado" : " clipes selecionados") +
        (sel.sequenceName ? " em «" + sel.sequenceName + "»" : "")));
      box.appendChild(el("div", "pzb-nota",
        estado.lista.length + (estado.lista.length === 1 ? " vídeo" : " vídeos") +
        " de origem — a fila trabalha nos trechos selecionados."));
    } else {
      box.appendChild(el("div", "pzb-nota", SEL_VAZIA));
    }
    var b = botao(SEL_RECAPTURAR, "pzb-mini", function () { return capturarSelecao(); });
    if (estado.capturandoSelecao) { b.disabled = true; }
    box.appendChild(b);
    raiz.appendChild(box);
    if (sel.total) { pintarLote(raiz); }
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js) — este módulo não
  // conhece a linha, o topo nem as outras etapas.
  function corpo() {
    injetarCss();
    var raiz = el("div", "pzb");
    if (!estado.origem) {
      raiz.appendChild(el("div", "pzb-pergunta", TITULO));
      raiz.appendChild(el("div", "pzb-nota", SUBTITULO));
      raiz.appendChild(el("div", "pzb-pergunta", PERGUNTA));
      for (var i = 0; i < ORIGENS.length; i++) {
        raiz.appendChild(cartaoDeOrigem(ORIGENS[i]));
      }
      return raiz;
    }
    raiz.appendChild(cabecalho());
    if (estado.erro) { raiz.appendChild(el("div", "pzb-erro", estado.erro)); }
    if (estado.origem === "projeto") {
      pintarBin(raiz);
      return raiz;
    }
    if (estado.origem === "acervo") {
      pintarAcervo(raiz);
      return raiz;
    }
    if (estado.origem === "selecao") {
      pintarSelecao(raiz);
      return raiz;
    }
    var fase = estadoDaEtapa(estado);
    if (fase === "rodando") { pintarRodando(raiz); }
    else if (fase === "falhou") { pintarFalhou(raiz); }
    else { pintarLote(raiz); }
    pintarRodape(raiz);
    return raiz;
  }

  // O plugue da casca: a etapa se apresenta e a linha hospeda (F4.x seguintes
  // entram do mesmo jeito).
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.brutos = { iniciar: iniciar, corpo: corpo, parar: parar };

  VIBE.produzirBrutos = {
    TITULO: TITULO,
    SUBTITULO: SUBTITULO,
    PERGUNTA: PERGUNTA,
    ORIGENS: ORIGENS,
    dados: dados,
    materialAtual: materialAtual,
    ehMaterialAtual: ehMaterialAtual,
    selecaoTimeline: selecaoTimeline,
    capturarSelecao: capturarSelecao,
    iniciar: iniciar,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    temBackup: temBackup,
    podeReconferir: podeReconferir,
    formDoPlano: formDoPlano,
    escolherOrigem: escolherOrigem,
    carregarBins: carregarBins,
    escolherBin: escolherBin,
    lerBin: lerBin,
    itensDoMaterial: itensDoMaterial,
    listarAcervos: listarAcervos,
    escolherAcervo: escolherAcervo,
    acervoDoMaterial: acervoDoMaterial,
    renomear: renomear,
    trocarOrigem: trocarOrigem,
    // «nova fila com outro material» (produzir-fila.js): o lote da rodada
    // anterior sai de «o material» sem apagar nada do disco
    dispensarLote: function (idLote) { dispensar(idLote); return dados(); },
    estaDispensado: estaDispensado,
    apontarOrigem: apontarOrigem,
    somarArquivos: somarArquivos,
    alternarItem: alternarItem,
    escolherDestino: escolherDestino,
    cancelar: cancelarCopia,
    confirmar: confirmar,
    reconferir: reconferir,
    tentarDeNovo: tentarDeNovo,
    atualizarDoDisco: atualizarDoDisco,
    corpo: corpo
  };
})();
