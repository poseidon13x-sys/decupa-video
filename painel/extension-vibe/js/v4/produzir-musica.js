/* DECUPA.VIDEO v4 — produzir-musica.js
   Etapa 4 «Música e batida» da aba «Produzir»: a grade da música (de onde ela
   vem, o que a análise achou, o escopo da montagem e a lista de músicas), a
   tela profunda «ajustar batida» — e, desde a F4.4b, a prova na régua, o
   seletor de onde os cortes caem e o drop.

   wp5h (26/08, print print_20260826_182633_490.png): o card virou o card
   «Música e cortes» — TRÊS linhas e nada mais, o mesmo render na dobra
   «música e batida» da Fila e no popup «Diretor IA» da Livre. Só o estado
   INICIAL muda: na Fila ele nasce como resumo de uma linha (o «ajustar» abre),
   na Livre já nasce aberto. Spec:
   docs/superpowers/specs/2026-08-26-wp5h-card-musica-cortes-design.md.
     Música  🎵 <nome> · <BPM> BPM · drop M:SS       trocar · drop no playhead
     Cortes  (🎼 na batida)(📍 nos meus markers · N)   ver as N guias na régua
     Trecho  a música toda · 0:00 → M:SS                            ajustar
   O que morreu por ser a mesma coisa dita duas/três vezes: a 💡 «Achei N
   markers seus…» (a decisão já é o seletor; a contagem virou rótulo do chip),
   o título «ver os cortes na régua», a frasePlantio, os subtítulos por chip e
   os três rótulos («▶ ouvir com a batida», «ajustar batida», «Reanalisar este
   trecho») pra MESMA tela profunda.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.4 INTEIRO, §3.1 (os estados),
   §3.4 (a música NÃO depende da decupagem), §4.2 (o que a etapa lê e escreve),
   §4.3 (o contrato invisível da região), §8 ações 11-14 (inclui a 19ª) e
   R2/R3/R4/R7/R13. Copy e interação vêm do protótipo ratificado pelo dono
   (GATE F2, docs/ux-produzir/prototipo/js/etapas.js bloco Música e
   profundas.js).

   FATIAS F4.4a (partes a/b/c/g/h/i) + F4.4b (partes d/e/f).

   Seis regras que este módulo carrega:
     - a grade REAL continua morando onde sempre morou (mem.camadas, escrita
       por grade.js::_paraCamada). Esta etapa NÃO guarda uma segunda cópia da
       grade: ela lê a de sempre e mostra. A ÚNICA coisa que ela escreve na
       grade é o drop (decisão 26.a), e pela porta canônica
       (VIBE.fluxoGrade.aplicarCamada), nunca em mem.camadas na mão;
     - o que está NA RÉGUA (markers do editor e sugestões nossas) é do estado
       da aba Som (som.js::dados). A etapa lê e assina; não mantém uma segunda
       lista de markers — duas verdades sobre a mesma régua seria pior que
       nenhuma;
     - R2: a etapa abre com UMA pergunta («Qual música comanda o vídeo?») e as
       três respostas caem na porta REAL de análise — o assistente da grade,
       que roda brain/editar/analisar_trilha.py. Zero motor de batida novo;
     - a batida difícil é o portão REAL (VIBE.portao.confiancaBatida) aplicado à
       leitura da trilha desta sequência — a mesma régua do assistente
       (grade.js:228) e da aba Som (som.js:67);
     - R7: o escopo escreve o MESMO mem.regiaoArmada do cartão «Montar por
       região» (som-ui.js:291-308) e ecoa na própria etapa. O que aquele cartão
       faz e aqui NÃO se faz é navegar pra outra aba (R13/decisão 27);
     - R13: a tela profunda é o assistente ATUAL hospedado DENTRO da etapa
       (VIBE.grade.abrir aceita host; VIBE.fluxoGrade.abrirAssistente também).
       Nenhum clique daqui troca de aba nem de modo.

   Portas reusadas (zero motor novo nesta fatia):
     VIBE.estacoes.montar          → o motor legado do Montar como SERVIÇO
                                     invisível, precedente som-ui.js:96-98. Sem
                                     ele vivo o assistente não tem onde aplicar
                                     a grade (fluxo.js::aplicarCamada usa o
                                     estado da estação).
     VIBE.som.abrirAnaliseAutomatica → grade NOVA (a mesma porta do
                                     «+ Nova grade (outra música)», som-ui.js:282)
     VIBE.grade.abrir(host, {camada}) → conferir/editar a grade clicada, no
                                     passo «Conferir» (grade.js::estadoDeCamada)
     VIBE.grade.remontar            → redesenha o assistente no mesmo host; é o
                                     que PARA a escuta ao sair da tela profunda
     VIBE.fluxoGrade.camadasDaSequencia / regiaoDaCamada
     VIBE.fluxoGrade.aplicarCamada  → a MESMA porta do «Atualizar a grade na
                                     sequência» do assistente (grade.js:1446):
                                     é por ela que o drop entra na camada
     VIBE.portao.confiancaBatida    → o portão único da batida
     VIBE.som.dados / assinar       → o que está na régua desta timeline
     VIBE.som.sugerirMais / adicionarSugestoes / limparSugestoes
     VIBE.som.lerMeusCortes / quantizar / desfazerQuantizacao / apagarTodosMarkers
     VIBE.som.promoverDrop          → a marca roxa (e o tempo cru do drop)
     VIBE.ponte.lerMemoria / salvarMemoria
   O que NÃO é escrito por não haver dado real: a etapa não afirma «confiança
   alta» sem o «sim» do motor, não afirma «grade plantada na régua» sem a
   realização confirmada, e não conta drops que a grade não tem. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PERGUNTA = "Qual música comanda o vídeo?";
  var ORIGENS = [
    { id: "projeto", icone: "🎵", titulo: "Uma que está no projeto",
      apoio: "uso a música que já está guardada aqui e leio a batida" },
    { id: "arquivo", icone: "📂", titulo: "Um arquivo do computador",
      apoio: "abro a janela pra você apontar o arquivo, e leio a batida" },
    { id: "timeline", icone: "⏱", titulo: "O clipe selecionado na timeline",
      apoio: "leio a batida do clipe que estiver selecionado" }
  ];

  var AVISO_DIFICIL = "⚠ Não achei a batida com confiança nessa faixa.";
  var SAIDAS_DIFICIL = [
    { id: "tap", rotulo: "👆 bater o TAP no ritmo" },
    { id: "bpm", rotulo: "digitar o BPM" },
    { id: "markers", rotulo: "usar meus markers como régua" }
  ];
  var NOTA_DIFICIL = "qualquer um dos três destrava o resto";
  // wp5h (26/08): os rótulos das TRÊS linhas do card. «O que vai virar
  // montagem?» e «Onde os cortes vão cair?» eram perguntas com subtítulo; agora
  // são o nome da linha, e a resposta mora nos próprios chips.
  var ROT_MUSICA = "Música";
  var ROT_CORTES = "Cortes";
  var ROT_TRECHO = "Trecho";
  var TITULO_LISTA = "músicas desta sequência:";
  var ROTULO_OUTRA = "＋ outra música";
  var ROTULO_TROCAR = "trocar";
  var ROTULO_AJUSTAR = "ajustar";
  var ROTULO_DROP = "drop no playhead";
  var ROTULO_EXTRAS = "Sugerir cortes extras";
  var TITULO_PROFUNDA = "Ajustar batida";
  var TITULO_PROFUNDA_NOVA = "Escolher a música e ler a batida";
  // a ÚNICA dica leiga do card quando não há nada pendente pra resolver
  var DICA_PADRAO = "«trocar» abre a tela onde a música toca com a luz piscando " +
    "na batida — é lá que dá pra reanalisar, mover a 1ª batida e dizer até onde a grade vai.";
  var DICA_TECLA_M = "Marque na RÉGUA DA SEQUÊNCIA (tecla M com a timeline ativa), " +
    "não nos clipes.";

  // ---------------------------------------------------------------- atalhos
  function ponte() { return VIBE.ponte || null; }
  function str(v) { return v == null ? "" : String(v); }
  function toast(mensagem, tipo) {
    try {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, tipo || "info"); }
    } catch (e) {}
  }
  function nomeDe(caminho) {
    var p = str(caminho).replace(/\\/g, "/").replace(/\/+$/, "");
    var ix = p.lastIndexOf("/");
    return ix >= 0 ? p.slice(ix + 1) : p;
  }
  function chaveDe(caminho) { return nomeDe(caminho).toLowerCase(); }
  // wp5h: o relógio MM:SS saiu — o card inteiro fala no mesmo M:SS do drop.
  // M:SS (sem zero à esquerda) — o relógio curto que o assistente da batida e
  // o Montar já usam pro drop (grade.js::_fmtT, fluxo.js::fmtT): «Drop em 1:12».
  function fmtMS(t) {
    var s = Math.max(0, Number(t) || 0);
    var m = Math.floor(s / 60), ss = Math.round(s % 60);
    if (ss === 60) { m++; ss = 0; }
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  function plural(n, um, muitos) { return Number(n) === 1 ? um : muitos; }

  // ---------------------------------------------------------------- estado
  // O estado DESTA etapa é curto de propósito: tudo que dá pra redescobrir
  // (a grade, a análise, a região armada) é lido das fontes de sempre a cada
  // pintura. Aqui só mora o que é escolha do editor e não vive em outro lugar.
  // As escolhas do editor são POR SEQUÊNCIA. A grade, a música e a batida são
  // de uma timeline só — e o chip do topo promete que trocar de sequência não
  // arrasta o que era da outra. Uma chave achatada aqui faria a timeline B
  // herdar o «já destravei» da A e calaria o aviso da batida difícil dela.
  function estadoInicial() {
    return {
      // sequenceId -> { origem, destrave, regua }
      porSequencia: {},
      profunda: "",        // "" | "batida" — a tela profunda hospedada na etapa
      profundaGradeId: "", // qual grade o assistente está ajustando ("" = nova)
      erro: ""
    };
  }
  var estado = estadoInicial();
  var _iniciado = false;
  var _pintando = false;
  var _largarContexto = null;
  var _largarSom = null;
  var _motor = null, _desmontarMotor = null;
  var _hostProfundo = null;
  // uma gravação de drop por vez (ver a guarda no marcarDrop). É de SESSÃO:
  // não vai pra memória nem pro dados() da etapa — é só o «estou no meio de
  // uma ida ao host» que o botão precisa saber.
  var _gravandoDrop = false;
  // Aceite S4 (26/08): confirmar a música cria/ativa a sequência de trabalho e
  // o painel remonta a aba no meio do passo — parar() zerava a tela profunda e
  // o assistente sumia da tela. O PEDIDO de tela profunda passa a viver fora
  // do estado que o parar() limpa: quem sai da aba e volta encontra o
  // assistente aberto onde estava. Fechar de propósito (voltar, guardar) apaga
  // o pedido, e a retomada acontece no máximo uma vez por pedido.
  var _profundaPendente = null;
  var _profundaRetomada = false;

  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function dados() { return copia(estado); }

  // Guarda de reentrância: montar a estação invisível acorda o
  // sequence-context, e o aviso dele volta por aqui. Publicar NO MEIO de uma
  // pintura faria a casca repintar por cima de si mesma — o corpo que está
  // sendo montado terminaria pendurado numa árvore já descartada.
  // leitura: nunca cria bucket (senão a pintura sujaria a memória com entradas
  // vazias de toda sequência que o editor apenas olhou)
  function marcaVazia() {
    return { origem: "", destrave: "", regua: "", cardAberto: "", ultimaConfirmacao: null };
  }
  function marcaDaSequencia() {
    var m = estado.porSequencia[str(seqId())];
    return (m && typeof m === "object") ? m : marcaVazia();
  }
  function gravarMarca(patch) {
    var k = str(seqId());
    var m = estado.porSequencia[k] || marcaVazia();
    if (patch.origem !== undefined) { m.origem = str(patch.origem); }
    if (patch.destrave !== undefined) { m.destrave = str(patch.destrave); }
    if (patch.regua !== undefined) { m.regua = str(patch.regua); }
    if (patch.cardAberto !== undefined) { m.cardAberto = str(patch.cardAberto); }
    if (patch.ultimaConfirmacao !== undefined) {
      m.ultimaConfirmacao = patch.ultimaConfirmacao ? copia(patch.ultimaConfirmacao) : null;
    }
    estado.porSequencia[k] = m;
  }

  function publicar() {
    if (_pintando) { return; }
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("musica",
          { estado: estadoDaEtapa(), resumo: resumoDaEtapa() });
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------- as fontes
  function memoria() {
    try {
      var p = ponte();
      return (p && p.lerMemoria ? p.lerMemoria() : null) || {};
    } catch (e) { return {}; }
  }
  function memProduzir() {
    var m = memoria().produzir;
    return m && typeof m === "object" ? m : {};
  }
  function projetoId() {
    try {
      var p = ponte();
      return str(p && p.projetoAtual && p.projetoAtual().id);
    } catch (e) { return ""; }
  }
  // a sequência é a que a própria linha já fotografou no chip do topo (§2.0)
  function seqId() {
    try {
      if (VIBE.produzir && VIBE.produzir.dados) {
        var ctx = VIBE.produzir.dados().contexto;
        if (ctx && str(ctx.sequenceID)) { return str(ctx.sequenceID); }
      }
    } catch (e) {}
    try {
      if (VIBE.sequenceContext && VIBE.sequenceContext.atual) {
        var c = VIBE.sequenceContext.atual();
        return str(c && c.sequenceID);
      }
    } catch (e2) {}
    return "";
  }

  // As grades desta timeline — mem.camadas, pela porta que já filtra pelo alvo.
  function grades() {
    try {
      if (VIBE.fluxoGrade && VIBE.fluxoGrade.camadasDaSequencia) {
        return VIBE.fluxoGrade.camadasDaSequencia() || [];
      }
    } catch (e) {}
    return [];
  }
  function gradePorId(id) {
    var lista = grades(), i, alvo = str(id);
    for (i = 0; i < lista.length; i++) {
      if (str(lista[i].id) === alvo) { return lista[i]; }
    }
    return null;
  }
  // a grade que a etapa anuncia: a primeira com BPM lido; sem nenhuma, a 1ª
  function ehGradeDeMarkers(cam) {
    return !!(cam && cam.tipoGrade === "markers" && Array.isArray(cam.cutTimes) &&
      cam.cutTimes.length >= 2);
  }
  // a grade DA MÚSICA manda no resumo; uma grade de markers (mesmo com bpm
  // herdado) nunca é «a música desta sequência»
  function gradePrincipal() {
    var lista = grades(), i;
    for (i = 0; i < lista.length; i++) {
      if (Number(lista[i].bpm) > 0 && !ehGradeDeMarkers(lista[i])) { return lista[i]; }
    }
    for (i = 0; i < lista.length; i++) {
      if (!ehGradeDeMarkers(lista[i])) { return lista[i]; }
    }
    return lista.length ? lista[0] : null;
  }

  // wp5e: a grade que dá pra COLOCAR na régua é a da MÚSICA com batida lida.
  // Grade de markers não tem guia de batida pra plantar, e grade sem BPM ainda
  // não foi analisada — nos dois casos «Automático, na batida» não planta nada,
  // avisa e oferece ler a batida.
  function gradeParaPlantar() {
    var lista = grades(), i;
    for (i = 0; i < lista.length; i++) {
      if (!ehGradeDeMarkers(lista[i]) && Number(lista[i].bpm) > 0) { return lista[i]; }
    }
    return null;
  }

  // wp5e: as guias na régua são de uma leitura ANTERIOR? Quem planta carimba a
  // assinatura da grade (realizacao.grid, fluxo.js). Se a grade guardada mudou
  // desde então (re-analisou, trocou o BPM, moveu a 1ª batida), a régua ficou
  // pra trás — e o conserto é o gesto explícito «recolocar as guias». Sem
  // carimbo (projeto antigo) não se inventa alarme.
  function guiasDesatualizadas(cam) {
    var carimbo = str(((cam || {}).realizacao || {}).grid);
    if (!carimbo) { return false; }
    var fg = VIBE.fluxoGrade;
    if (!fg || typeof fg.assinaturaGrade !== "function") { return false; }
    try { return str(fg.assinaturaGrade(cam)) !== carimbo; } catch (e) { return false; }
  }

  // A leitura da trilha desta sequência (som.js::salvarMapa → trilha_timeline.py).
  // É de lá que vêm confianca_batida / batida_confiavel — os campos que o
  // portão exige. Nada é lido do host aqui: é a última leitura já guardada.
  function musicasDaTrilha() {
    var mapa = memoria().trilhasPorSequencia || {};
    var entrada = mapa[seqId()] || null;
    var resumo = entrada && entrada.resumo ? entrada.resumo : null;
    var ms = resumo && resumo.musicas instanceof Array ? resumo.musicas : [];
    return ms;
  }
  function musicaDaTrilhaDe(cam) {
    var ms = musicasDaTrilha(), i, alvo = chaveDe(cam && cam.fonteAudio);
    if (!alvo) { return null; }
    for (i = 0; i < ms.length; i++) {
      if (chaveDe(ms[i].path) === alvo || chaveDe(ms[i].nome) === alvo) { return ms[i]; }
    }
    return null;
  }
  function portao() {
    return (VIBE.portao && VIBE.portao.confiancaBatida) ? VIBE.portao : null;
  }
  // O que a etapa pode AFIRMAR sobre a confiança desta grade, sem inventar:
  //  - a leitura da trilha desta sequência passou no portão → «confiança alta»;
  //  - o BPM veio do editor (TAP/digitado, grade.js::_aoEscolherBpm) → diz isso;
  //  - há análise guardada na camada → o portão já aprovou na hora da análise
  //    (grade.js:228-229 só deixa a grade nascer com o «sim» do motor);
  //  - nada disso → a etapa fica calada sobre confiança.
  function confiancaDaGrade(cam) {
    var pt = portao(), m = pt ? musicaDaTrilhaDe(cam) : null;
    if (pt && m) {
      var c = pt.confiancaBatida(m, false);
      if (c.ok) { return "confiança alta"; }
      return "";
    }
    var an = (cam && cam.musica) ? cam.musica.analise : null;
    if (an && str(an.origem) === "editor") { return "BPM que você definiu"; }
    if (an) { return "confiança alta"; }
    return "";
  }
  // wp5h: a «frasePlantio» (§4.4) saiu. Ela era a TERCEIRA maneira de dizer «a
  // batida está na régua», ao lado do eco «N guias…» e do título «ver os cortes
  // na régua» — a redundância que o dono apontou no print de 26/08. Quem
  // responde isso agora é o eco único da linha «Cortes» (o que está mesmo na
  // régua, lido de som.js) e, quando há o que consertar, a dica de uma linha.
  // O plantio das guias grid_<id> a partir da análise. Gravação de 25/08:
  // analisar plantava 40 markers sozinho. wp5e (26/08): quem chama isto é
  // «Automático, na batida» em «Onde os cortes vão cair?» (trocarRegua) — e o
  // «recolocar as guias», que é o mesmo gesto quando o editor apagou a régua.
  // O modal da grade NUNCA chama.
  function usarMarkersDaBatida(camId) {
    estado.erro = "";
    if (!VIBE.fluxoGrade || !VIBE.fluxoGrade.recolocarGrade) {
      estado.erro = "O motor da grade não carregou. Reabra o painel.";
      publicar();
      return Promise.resolve(dados());
    }
    montarMotorLegado();
    return Promise.resolve(VIBE.fluxoGrade.recolocarGrade(str(camId))).then(function () {
      return relerRegua();
    }, function (e) {
      estado.erro = String((e && e.message) || e || "não consegui colocar as guias na régua");
      publicar();
      return dados();
    });
  }
  function dropsDe(cam) {
    var d = ((cam || {}).musica || {}).drops;
    return d instanceof Array ? d : [];
  }

  // A batida difícil (§2.4-c): o portão REAL reprovou a faixa desta timeline e
  // ainda não existe grade com BPM. Qualquer uma das três saídas destrava.
  function batidaDificil() {
    if (marcaDaSequencia().destrave) { return null; }
    var pt = portao();
    if (!pt) { return null; }
    var principal = gradePrincipal();
    if (principal && Number(principal.bpm) > 0) { return null; }
    var ms = musicasDaTrilha(), i, c;
    for (i = 0; i < ms.length; i++) {
      c = pt.confiancaBatida(ms[i], false);
      if (!c.ok) { return { musica: ms[i], motivo: str(c.motivo) }; }
    }
    return null;
  }

  // O MESMO contexto que o abrirAssistenteGrade monta (fluxo.js:6553-6562). O
  // abrirAssistente público não aceita opções e fluxo.js não é desta fatia, então
  // a etapa junta os mesmos dados pelas APIs públicas do projectStore e do
  // briefing. Nada aqui decide nada: é só entrega de contexto pro assistente.
  function musicaDoProjeto() {
    var out = { musicaProjeto: null, musicaBinding: null, musicaBriefing: null };
    try {
      if (VIBE.briefing && VIBE.briefing.ler) { out.musicaBriefing = VIBE.briefing.ler("musica"); }
    } catch (e) {}
    try {
      var p = (VIBE.projectStore && VIBE.projectStore.lerProjeto)
        ? VIBE.projectStore.lerProjeto() : null;
      var ativo = p && p.soundtracks ? str(p.soundtracks.activeId) : "";
      if (ativo) {
        out.musicaProjeto = (p.soundtracks.byId || {})[ativo] || null;
        out.musicaBinding = (((p.hostBindings || {}).trackItems || {})[ativo]) || null;
      }
    } catch (e2) {}
    return out;
  }

  // ------------------------------------------------ a régua (PARTE B, §2.4-d/e)
  // O que está NA RÉGUA desta timeline é a aba Som quem sabe: som.js guarda a
  // última leitura (markers com nome/cor) e as sugestões esperando confirmação.
  // A etapa LÊ esse estado público — não mantém uma segunda lista de markers.
  // Só vale se a leitura for DESTA sequência: mostrar a leitura de outra
  // timeline como se fosse desta é mentira (o chip do topo promete o contrário).
  function somDados() {
    try {
      if (VIBE.som && VIBE.som.dados) { return VIBE.som.dados() || {}; }
    } catch (e) {}
    return {};
  }
  function somDaSequencia() {
    var st = somDados();
    var seq = seqId();
    var lida = str(st.contexto && st.contexto.sequenceID);
    if (!lida || (seq && lida !== seq)) { return {}; }
    return st;
  }
  function markersLidos() {
    var ms = somDaSequencia().markers;
    return ms instanceof Array ? ms : [];
  }
  // A fronteira «do plugin × do editor» mora em markers-proveniencia.js: guias
  // da batida (grid_*) e sugestões («trilha») são NOSSAS; o resto é dele. É o
  // que sustenta «N markers SEUS» e «os seus ficam» (gravação de 25/08: as 40
  // guias da batida eram contadas como «40 markers seus»).
  function proveniencia() { return VIBE.markersProveniencia || null; }
  function ehSugestaoNossa(m) { return str(m && m.nome) === "trilha"; }
  function ehDoPlugin(m) {
    var p = proveniencia();
    return p ? p.ehDoPlugin(m) : ehSugestaoNossa(m);
  }
  function markersDoEditor() {
    var ms = markersLidos(), out = [], i;
    for (i = 0; i < ms.length; i++) {
      if (!ehDoPlugin(ms[i])) { out.push(ms[i]); }
    }
    return out;
  }
  function guiasNaRegua() {
    var p = proveniencia(), ms = markersLidos(), n = 0, i;
    for (i = 0; i < ms.length; i++) { if (p ? p.ehGuia(ms[i]) : false) { n++; } }
    return n;
  }
  function sugestoesNaRegua() {
    var ms = markersLidos(), n = 0, i;
    for (i = 0; i < ms.length; i++) { if (ehSugestaoNossa(ms[i])) { n++; } }
    return n;
  }
  function sugestoesEsperando() {
    var s = somDaSequencia().sugestoes;
    return s instanceof Array ? s : [];
  }
  // o desfazer só existe enquanto há uma quantização DESTA timeline pra
  // devolver (memória de sessão da Som) — a mesma condição do som-ui.js:239-247
  function temQuantizacaoPraDesfazer() {
    var st = somDaSequencia(), uq = st.ultimaQuantizacao;
    return !!(uq && (uq.plano || []).length && st.contexto &&
      str(uq.sequenceID) === str(st.contexto.sequenceID));
  }
  // «🎼 Automático» é o padrão (decisão 19b). Quem já disse na batida difícil
  // que a régua ia ser a dos markers dele não precisa dizer de novo.
  // A verdade de «onde os cortes caem» é UMA para o card e para o Diretor:
  // mem.diretorCutOriginPorSequencia[seq], escrita por
  // projectStore.salvarOrigemCortes (também usada pela estação Montar). O
  // campo local «regua» só vale como intenção anterior à escrita única.
  function origemExplicitaDaSequencia() {
    try {
      if (VIBE.diretorSnapshot && VIBE.diretorSnapshot.resolver) {
        return str(VIBE.diretorSnapshot.resolver({ sequenceId: seqId(),
          mem: memoria() }).origem);
      }
    } catch (e) { return ""; }
    return "";
  }
  function reguaEscolhida() {
    var explicita = origemExplicitaDaSequencia();
    if (explicita) { return explicita === "markers" ? "markers" : "auto"; }
    var m = marcaDaSequencia();
    if (str(m.regua) === "markers" || str(m.regua) === "auto") { return str(m.regua); }
    return str(m.destrave) === "markers" ? "markers" : "auto";
  }
  function temCamadaDeMarkers() {
    try {
      var p = ponte();
      var mem = (p && p.lerMemoria ? p.lerMemoria() : null) || {};
      var cams = Array.isArray(mem.camadas) ? mem.camadas : [], i, cam, vinculo;
      for (i = 0; i < cams.length; i++) {
        cam = cams[i] || {};
        if (cam.tipoGrade !== "markers" || !Array.isArray(cam.cutTimes) ||
            cam.cutTimes.length < 2) { continue; }
        vinculo = str(cam.sequenceId || (cam.realizacao || {}).sequenceId);
        if (!vinculo || vinculo === str(seqId())) { return true; }
      }
    } catch (e) {}
    return false;
  }

  // ------------------------------------------------- o drop (PARTE B, §2.4-f)
  // A CONVERSÃO timeline→música, lida no código de quem escreve a camada:
  //   grade.js::_paraCamada grava offset_timeline = startSeq − sourceIn (:350)
  //   e primeiraBatida = offset_timeline + primeira (:358), onde «primeira» é
  //   tempo DENTRO do arquivo (sessao.posEscuta = audio.currentTime, :1558).
  // Logo timeline = musica + offset_timeline, e a volta é uma subtração só.
  // Somar sourceIn de novo contaria o recorte DUAS vezes — ele já está dentro
  // do offset. O host devolve tempo da TIMELINE (som.js::promoverDrop → r.t);
  // musica.drops guarda tempo DENTRO DA MÚSICA (grade.js::_aoMexerDrop só
  // aceita entre sourceIn e sourceOut). Sem esta conta o drop cai no lugar
  // errado sem ninguém perceber.
  function tempoNaMusica(cam, tTimeline) {
    var mus = (cam || {}).musica;
    if (!mus || typeof mus !== "object") { return { ok: false, motivo: "sem-musica" }; }
    var t = Number(tTimeline);
    if (!isFinite(t)) { return { ok: false, motivo: "sem-tempo" }; }
    var off = Number(mus.offset_timeline);
    if (!isFinite(off)) { off = 0; }
    var ini = Number(mus.sourceIn) || 0;
    var fim = Number(mus.sourceOut);
    if (!(fim > ini)) { fim = ini + (Number(mus.dur_s) || 0); }
    // Grade legada (gravada antes de o _paraCamada carimbar a janela) pode não
    // ter nem sourceOut nem dur_s. Sem teto, QUALQUER tempo caberia na música
    // — inclusive um playhead a onze dias do início. Aqui a resposta certa é
    // não saber, e dizer isso: escrever um drop chutado é pior que não marcar.
    if (!(fim > ini)) { return { ok: false, motivo: "sem-limite" }; }
    var m = t - off;
    if (m < ini - 0.001 || m > fim + 0.001) {
      return { ok: false, motivo: "fora", t: m };
    }
    return { ok: true, t: m };
  }
  // a grade dona daquele instante: a que TEM música e cujo recorte cobre o
  // ponto. Grade de markers (fluxo.js:5567) não tem música nenhuma — escrever
  // um drop nela seria inventar dado. Sem dona, devolve POR QUE não achou: o
  // recado pro editor é diferente em cada caso.
  function gradeDoTempo(tTimeline) {
    var lista = grades(), i, r, semLimite = false;
    for (i = 0; i < lista.length; i++) {
      r = tempoNaMusica(lista[i], tTimeline);
      if (r.ok) { return { cam: lista[i], t: r.t }; }
      if (r.motivo === "sem-limite") { semLimite = true; }
    }
    return { cam: null, semLimite: semLimite };
  }
  function gradesComMusica() {
    var lista = grades(), out = [], i;
    for (i = 0; i < lista.length; i++) {
      if (lista[i] && lista[i].musica && typeof lista[i].musica === "object") {
        out.push(lista[i]);
      }
    }
    return out;
  }
  // o drop que a etapa anuncia, no relógio da MÚSICA (o mesmo que o assistente
  // mostra) — nunca no da timeline, pra não haver dois números pro mesmo drop
  function dropNaMusica(cam) {
    var ds = dropsDe(cam);
    if (!ds.length) { return null; }
    var t = Number(ds[0] && typeof ds[0] === "object" ? ds[0].t : ds[0]);
    return isFinite(t) ? t : null;
  }
  // wp5h: o «drop no relógio da TIMELINE» saiu junto com a linha antiga do
  // drop. O card mostra UM número só, o da música — o mesmo que o assistente
  // mostra (aceite vivo 26/08: dois números pro mesmo drop faziam o editor
  // procurar o segundo na régua).

  function regiaoArmada() {
    var r = memoria().regiaoArmada;
    return r && str(r.camadaId) ? r : null;
  }
  function regiaoDaGrade(id) {
    try {
      if (VIBE.fluxoGrade && VIBE.fluxoGrade.regiaoDaCamada) {
        return VIBE.fluxoGrade.regiaoDaCamada(str(id));
      }
    } catch (e) {}
    return null;
  }

  // ------------------------------------------------------------- situação
  function estadoDaEtapa() {
    var principal = gradePrincipal();
    if (principal) { return "verde"; }
    if (batidaDificil()) { return "falhou"; }
    return "aberto";
  }
  function resumoDaEtapa() {
    var principal = gradePrincipal();
    if (!principal) { return ""; }
    var partes = [nomeDe(principal.fonteAudio) || "música desta sequência"];
    if (Number(principal.bpm) > 0) { partes.push(principal.bpm + " BPM"); }
    var nd = dropsDe(principal).length;
    if (nd) { partes.push(nd + " " + plural(nd, "drop", "drops")); }
    // R3: a linha fechada conta o que foi DECIDIDO. O automático é o padrão e
    // não precisa ser dito; escolher a régua dos markers é decisão do editor.
    if (reguaEscolhida() === "markers") { partes.push("cortes nos seus markers"); }
    var outras = grades().length - 1;
    if (outras > 0) { partes.push("+" + outras + " " + plural(outras, "música", "músicas")); }
    return partes.join(" · ");
  }

  // ------------------------------------------------------- memória (§4.2)
  // Contrato mem.produzir.musica: SÓ o que não dá pra redescobrir. A grade mora
  // em mem.camadas (fonte única) e a região em mem.regiaoArmada (§4.3) — nem
  // uma nem outra é copiada pra cá.
  function lembrar() {
    try {
      var p = ponte();
      if (!p || !p.salvarMemoria) { return; }
      // grava o mapa INTEIRO (não só a sequência da vez): assim a gravação
      // continua certa mesmo onde o merge da memória for raso
      p.salvarMemoria({ produzir: { musica: {
        porSequencia: copia(estado.porSequencia)
      } } });
    } catch (e) {}
  }
  function relembrar() {
    var meu = memProduzir().musica || {}, k;
    var mapa = meu.porSequencia;
    if (!mapa || typeof mapa !== "object") { return; }
    for (k in mapa) {
      if (!Object.prototype.hasOwnProperty.call(mapa, k)) { continue; }
      estado.porSequencia[k] = {
        origem: str((mapa[k] || {}).origem),
        destrave: str((mapa[k] || {}).destrave),
        regua: str((mapa[k] || {}).regua),
        cardAberto: str((mapa[k] || {}).cardAberto),
        ultimaConfirmacao: (mapa[k] || {}).ultimaConfirmacao
          ? copia((mapa[k] || {}).ultimaConfirmacao) : null
      };
    }
  }

  // -------------------------------------------- o motor legado como serviço
  // Precedente literal: som-ui.js:96-98. O assistente da grade aplica pela
  // estação Montar (fluxo.js::aplicarCamada), que só existe com a estação
  // montada. Aqui ela entra invisível, num host próprio, e não desenha nada
  // na etapa — e sair da aba a desmonta.
  function montarMotorLegado() {
    if (_motor || !VIBE.estacoes || !VIBE.estacoes.montar) { return; }
    if (!document || !document.body || !document.body.appendChild) { return; }
    _motor = el("div", "pzm-motor-legado");
    _motor.style.display = "none";
    document.body.appendChild(_motor);
    try { _desmontarMotor = VIBE.estacoes.montar(_motor); }
    catch (e) { _desmontarMotor = null; }
  }
  function desmontarMotorLegado() {
    if (typeof _desmontarMotor === "function") {
      try { _desmontarMotor(); } catch (e) {}
    }
    _desmontarMotor = null;
    if (_motor && _motor.parentNode) { _motor.parentNode.removeChild(_motor); }
    _motor = null;
  }

  // ------------------------------------------------------------- ações
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    relembrar();
    // a leitura da sequência (a da linha e a do motor legado) avisa por aqui:
    // quando ela chega, a lista de grades desta timeline muda de verdade
    try {
      if (VIBE.sequenceContext && VIBE.sequenceContext.assinar) {
        _largarContexto = VIBE.sequenceContext.assinar(function (evento) {
          if (!evento) { return; }
          if (evento.tipo === "contexto" || evento.tipo === "projeto-pronto") { publicar(); }
        });
      }
    } catch (e) { _largarContexto = null; }
    // e a régua muda por fora daqui: ler markers, quantizar, apagar e plantar
    // sugestões acontecem na Som (ou na aba Som aberta ao lado). Sem ouvir o
    // estado dela, a etapa mostraria uma régua velha.
    try {
      if (VIBE.som && VIBE.som.assinar) {
        _largarSom = VIBE.som.assinar(function () { publicar(); });
      }
    } catch (e2) { _largarSom = null; }
    retomarProfunda();
    publicar();
    return dados();
  }
  // Sair da aba solta TUDO o que a etapa pendurou fora dela: a assinatura do
  // contexto, a estação invisível e o host da tela profunda. E volta a permitir
  // iniciar() — sem isso, reabrir a aba deixaria a etapa muda (a assinatura
  // morreu no parar e não nasceria de novo).
  function parar() {
    // PRIMEIRO cala a escuta: trocar de aba com a tela profunda aberta e a
    // música tocando deixaria o som rolando sem tela nenhuma. Mesma API pública
    // do «‹ voltar» (render do assistente começa por pararAudio).
    try {
      if (VIBE.grade && VIBE.grade.ativa && VIBE.grade.ativa() && VIBE.grade.remontar) {
        VIBE.grade.remontar(hostProfundo());
      }
    } catch (e) {}
    if (typeof _largarContexto === "function") {
      try { _largarContexto(); } catch (e) {}
    }
    _largarContexto = null;
    if (typeof _largarSom === "function") {
      try { _largarSom(); } catch (eS) {}
    }
    _largarSom = null;
    desmontarMotorLegado();
    // o host NÃO morre aqui: ele é o único, e recriá-lo era o que fazia
    // nascer um segundo assistente no DOM (aceite S4, 3ª rodada)
    estado.profunda = "";
    estado.profundaGradeId = "";
    // o PEDIDO de tela profunda (_profundaPendente) NÃO morre aqui: é ele que
    // devolve o assistente quando a aba remonta. A guarda de retomada, sim —
    // cada ciclo de vida da aba tem direito a uma retomada.
    _profundaRetomada = false;
    // a ida ao host pode terminar depois da aba fechar; o soltarDrop dela já
    // não acha tela nenhuma, então a guarda é zerada aqui pra reabrir limpa
    _gravandoDrop = false;
    _iniciado = false;
  }

  // O aviso da casca quando esta etapa DEIXA de ser a aberta (abrir outra ou
  // colapsar a própria): fecha a tela profunda pendurada pela MESMA disciplina
  // do «‹ voltar» — o remontar redesenha o assistente e o render dele começa
  // parando a escuta (grade.js::render → pararAudio). Sem isto a música seguia
  // tocando com a etapa fechada e reabrir caía no assistente obsoleto em vez
  // do cartão (R3). Nada se publica: a casca já repinta a troca.
  function recolher() {
    if (marcaDaSequencia().ultimaConfirmacao) {
      gravarMarca({ ultimaConfirmacao: null });
      lembrar();
    }
    if (!estado.profunda) { return; }
    try {
      if (VIBE.grade && VIBE.grade.ativa && VIBE.grade.ativa() && VIBE.grade.remontar) {
        VIBE.grade.remontar(hostProfundo());
      }
    } catch (e) {}
    estado.profunda = "";
    estado.profundaGradeId = "";
  }

  function origemPorId(id) {
    for (var i = 0; i < ORIGENS.length; i++) {
      if (ORIGENS[i].id === str(id)) { return ORIGENS[i]; }
    }
    return null;
  }

  // B4 — a janela de arquivo no Mac. O assistente abre a dele com um
  // «<input type="file">» (grade.js::escolherArquivo), que é o mecanismo
  // comprovado no Windows e o que FALHA no Mac: o Finder não deixa escolher, ou
  // devolve o arquivo sem «path», e a escolha morre calada. Quando a porta
  // Mac-segura existe (VIBE.somArquivo, som-ui.js), a etapa escolhe o arquivo
  // AQUI — pela janela nativa do CEP — e entrega o caminho JÁ RESOLVIDO ao
  // assistente, que abre analisando sem perguntar de novo. Onde essa porta não
  // existe (Windows, testes), nada muda: segue o origemInicial de sempre.
  function portaDeArquivo() {
    try {
      if (!VIBE.env || !VIBE.env.isMac) { return null; }
      if (!window.cep || !window.cep.fs) { return null; }
      var p = VIBE.somArquivo;
      return (p && typeof p.escolherMusica === "function") ? p : null;
    } catch (e) { return null; }
  }

  function escolherOrigem(id) {
    var o = origemPorId(id);
    if (!o) { return dados(); }
    gravarMarca({ origem: o.id });
    estado.erro = "";
    lembrar();
    var porta = o.id === "arquivo" ? portaDeArquivo() : null;
    if (porta) {
      porta.escolherMusica(function (caminho) {
        abrirAjuste("", "arquivo", caminho);
      }, function (motivo) {
        // motivo "" = o editor cancelou a janela: nada aconteceu, nada a dizer
        if (!str(motivo)) { publicar(); return; }
        estado.erro = str(motivo);
        publicar();
        toast(str(motivo), "info");
      });
      return dados();
    }
    // a análise de verdade é a do assistente (analisar_trilha.py pela rota de
    // sempre): a pergunta abre a porta, não um segundo motor de batida. A
    // resposta VAI JUNTO (origemInicial), então ela não é pedida duas vezes.
    return abrirAjuste("", o.id);
  }

  // As três saídas da batida difícil. O TAP e o BPM digitado moram no passo 2
  // do assistente — a etapa leva pra lá em vez de reimplementá-los. «markers»
  // grava a escolha; o toggle da régua (PARTE B) já nasce nela por causa disso.
  function destravar(id) {
    var alvo = str(id);
    if (alvo !== "tap" && alvo !== "bpm" && alvo !== "markers") { return dados(); }
    gravarMarca({ destrave: alvo });
    estado.erro = "";
    lembrar();
    if (alvo === "markers") {
      publicar();
      toast("Anotado: a régua vai ser a dos seus markers.", "ok");
      return dados();
    }
    var principal = gradePrincipal();
    return abrirAjuste(principal ? principal.id : "");
  }

  // ----------------------------------------- ações da régua (§2.4-d/e, §8)
  // Todas caem em porta REAL da aba Som. A etapa não fala com o host: quem
  // planta, apaga, alinha e promove marker é o som.js, que já tem o modal
  // honesto do destrutivo, o laço dos lotes e a guarda de «a timeline mudou».
  function chamarSom(nome) {
    var fn = VIBE.som && VIBE.som[nome];
    if (typeof fn !== "function") {
      estado.erro = "A leitura da timeline não carregou. Reabra o painel.";
      publicar();
      return Promise.resolve(dados());
    }
    estado.erro = "";
    return Promise.resolve(fn()).then(function () {
      publicar();
      return dados();
    }, function () {
      // o erro leigo já foi dito por quem falhou (som.js avisa em toast);
      // repetir aqui seria falar duas vezes da mesma coisa
      publicar();
      return dados();
    });
  }
  // «Sugerir cortes pela música»: só CALCULA. Plantar marker sem o «sim» do
  // editor é escrita imediata — o fluxo real é sugerir → conferir → adicionar.
  function sugerirCortes() { return chamarSom("sugerirMais"); }
  function adicionarSugestoes() { return chamarSom("adicionarSugestoes"); }
  function limparSugestoes() { return chamarSom("limparSugestoes"); }
  function lerMeusMarkers() { return chamarSom("lerMeusCortes"); }
  function quantizarMarkers() { return chamarSom("quantizar"); }
  function desfazerQuantizacao() { return chamarSom("desfazerQuantizacao"); }
  function apagarMarkers() { return chamarSom("apagarMeusMarkers"); }
  function apagarGuias() { return chamarSom("apagarGuiasDoPlugin"); }
  // Aceite vivo 2 (26/08): todo gesto NOSSO que mexe na régua termina relendo a
  // régua de verdade antes de repintar — senão o eco do braço é o cache de
  // antes do gesto (a régua com 57 guias e o card dizendo «as guias não estão
  // na régua»). Leitor reusado (VIBE.som.relerRegua = o relerMarkersSemOuvir de
  // sempre); ao contrário do lerMeusCortes, ele NÃO cria camada de markers —
  // plantar guia da batida não pode inventar uma grade dos markers do editor.
  // Sem a porta (painel velho) o card só não atualiza: releitura é conforto,
  // nunca um erro na cara de quem clicou num toggle.
  function relerRegua() {
    var fn = VIBE.som && VIBE.som.relerRegua;
    if (typeof fn !== "function") { publicar(); return Promise.resolve(dados()); }
    function fim() { publicar(); return dados(); }
    try { return Promise.resolve(fn()).then(fim, fim); }
    catch (e) { return Promise.resolve(fim()); }
  }

  // A escolha vale pro Diretor de verdade (gravação de 25/08: o toggle gravava
  // um campo que ninguém lia). Aceite vivo 26/08 (defeito 1): o card escrevia
  // SÓ no projectStore, mas quem lê aqui (origemExplicitaDaSequencia) e no
  // Diretor lê mem.diretorCutOriginPorSequencia — duas gavetas, um leitor, e a
  // escolha parecia não pegar. Agora vai pela porta ÚNICA da estação Montar
  // (fluxoGrade.salvarOrigemCortes), que grava as duas; sem ela (painel velho),
  // o fallback grava as duas na mão — nunca só uma.
  function gravarOrigemDosCortes(origem) {
    montarMotorLegado();
    try {
      if (VIBE.diretorSnapshot && VIBE.diretorSnapshot.gravar) {
        VIBE.diretorSnapshot.gravar(seqId(), { origem: origem });
      }
    } catch (eSnapshot) {}
  }

  function trocarRegua(qual) {
    var alvo = str(qual) === "markers" ? "markers" : "auto";
    gravarMarca({ regua: alvo });
    estado.erro = "";
    lembrar();
    gravarOrigemDosCortes(alvo === "markers" ? "markers" : "musica");
    publicar();
    // wp5e (decisão do dono 26/08): ESTE é o único lugar onde guia da batida
    // nasce ou some. «Automático, na batida» planta; «Nos meus markers» retira
    // as guias do plugin (nunca um marker do editor). O modal só guarda.
    if (alvo === "auto") { return colocarGuiasDaBatida(); }
    // Aceite vivo 26/08 (defeito 2): decidir por guiasNaRegua() era decidir por
    // uma CONTAGEM EM CACHE (markersLidos, de antes do plantio) — a régua tinha
    // 57 guias, o cache dizia 0, e nada era retirado. A porta do Som só apaga
    // marker com a nossa proveniência (grid_*/trilha), então chamá-la sempre é
    // idempotente por construção: sem guia ela apaga zero e não encosta em
    // marker nenhum do editor. E ela relê a régua no fim, o que conserta o eco.
    return Promise.resolve(apagarGuias()).then(function () {
      return relerRegua();          // o eco tem que ser da régua PÓS-gesto
    }).then(function () {
      // «Nos meus markers» com markers na régua mas ainda sem a camada lida:
      // lê agora — sem a camada, o Diretor não tem os vãos para preencher.
      // (a contagem aqui já é da releitura, não do cache de antes)
      if (markersDoEditor().length >= 2 && !temCamadaDeMarkers()) {
        return lerMeusMarkers();
      }
      return dados();
    });
  }
  // «Automático, na batida»: planta as guias da grade guardada. Sem grade
  // analisada não planta nada — o card explica e oferece ler a batida.
  function colocarGuiasDaBatida() {
    var cam = gradeParaPlantar();
    if (!cam) { publicar(); return Promise.resolve(dados()); }
    return Promise.resolve(usarMarkersDaBatida(cam.id));
  }
  // wp5h: a 💡 «Achei N markers seus… quer que os cortes sigam eles?» morreu —
  // era a MESMA decisão do seletor «Cortes», perguntada uma segunda vez. A
  // contagem virou o rótulo do chip «nos meus markers · N», e com ela saiu o
  // «dispensar» (não havia mais o que dispensar).

  // wp5h: na Fila o card nasce como resumo de uma linha; «ajustar» abre as
  // três. Na Livre nunca é chamado — lá o card já nasce aberto.
  // Aceite S4 (26/08): escolher a música numa DECUPADO_* cria/ativa a
  // sequência de trabalho, e a re-render que vem junto fechava a dobra no meio
  // do passo. Por isso o fole é LEMBRADO (por sequência, como as outras
  // escolhas da etapa) em vez de morar na sessão — re-render, troca de aba e
  // reabrir o painel devolvem o card como ele estava.
  function cardAbertoNaFila() {
    return str(marcaDaSequencia().cardAberto) === "sim";
  }
  function abrirNaFila() {
    if (cardAbertoNaFila()) { return dados(); }
    gravarMarca({ cardAberto: "sim" });
    lembrar();
    publicar();
    return dados();
  }

  function guardarConfirmacaoDaGrade(bpm) {
    var totalGuias = guiasNaRegua();
    var final = reguaEscolhida() === "markers"
      ? "sem guias — nos seus markers" : totalGuias + " guias";
    gravarMarca({
      cardAberto: "sim",
      ultimaConfirmacao: {
        texto: "✓ grade guardada · " + Number(bpm || 0) + " BPM · " + final,
        quando: Date.now()
      }
    });
    lembrar();
    publicar();
  }

  // -------------------------------------- «Marcar drop no playhead» (26.a)
  // Duas coisas, nesta ordem: (a) a marca visual roxa, que continua sendo a de
  // sempre (som.js::promoverDrop → editarPromoverMarkerDrop); (b) o drop na
  // grade da música, que é o que o Diretor lê (musica.drops → fluxo.js::
  // dropsDaMusica → diretor.py::_drops_da_camada). Sem (b) o botão só pintava
  // o marker e a montagem nunca soube do drop.
  function marcarDrop() {
    // GUARDA IN-FLIGHT (mesmo padrão do som.js::ler, :232). Sem ela, dois
    // cliques próximos com o playhead em pontos diferentes leem os drops
    // atuais ANTES de qualquer escrita pousar — e o aplicarCamada mescla por
    // cima (cam[k] = extra[k], fluxo.js:6703). O último a resolver apagaria o
    // drop do outro, com os dois markers roxos na régua e os dois avisos
    // dizendo «pronto». Perder drop em silêncio é inaceitável aqui.
    if (_gravandoDrop) {
      toast("Ainda estou guardando o drop anterior — espere um segundinho.", "info");
      return Promise.reject(new Error("Ainda estou guardando o drop anterior."));
    }
    if (!gradesComMusica().length) {
      // beco honesto: sem grade não há onde guardar o drop, e pintar o marker
      // de roxo prometendo montagem seria mentira
      estado.erro = "Ainda não tenho a grade desta música — leia a batida " +
        "primeiro (é ela que guarda o drop pro Diretor).";
      publicar();
      return Promise.resolve(dados());
    }
    if (!VIBE.som || !VIBE.som.promoverDrop) {
      estado.erro = "A leitura da timeline não carregou. Reabra o painel.";
      publicar();
      return Promise.resolve(dados());
    }
    estado.erro = "";
    _gravandoDrop = true;
    publicar();                    // o botão desabilita enquanto isto rola
    return Promise.resolve(VIBE.som.promoverDrop()).then(function (st) {
      var ud = (st && st.ultimoDrop) || null;
      var t = ud ? Number(ud.t) : NaN;
      if (!isFinite(t)) {
        estado.erro = "Não consegui ler em que ponto o playhead está.";
        return dados();
      }
      // a marca roxa já é desta timeline (som.js confere antes de promover);
      // esta é a última trava contra escrever na grade de outra sequência
      if (ud.sequenceID && seqId() && str(ud.sequenceID) !== seqId()) {
        estado.erro = "Esse drop foi marcado em outra timeline — não mexi nesta grade.";
        return dados();
      }
      return escreverDrop(t);
    }, function () {
      // o erro leigo já saiu no toast de quem falhou (som.js)
      return dados();
    }).then(soltarDrop, soltarDrop);
  }
  // libera a guarda nos DOIS ramos: host que recusou o playhead, grade que não
  // aceitou a escrita ou sucesso — nenhum deles pode deixar o botão morto.
  function soltarDrop(r) {
    _gravandoDrop = false;
    publicar();
    return r === undefined ? dados() : r;
  }
  function escreverDrop(tTimeline) {
    var achado = gradeDoTempo(tTimeline);
    if (!achado.cam) {
      estado.erro = achado.semLimite
        ? "Marquei o marker de roxo, mas não sei o tamanho dessa música — abra " +
          "«" + ROTULO_AJUSTAR + "» e leia a faixa de novo pra eu guardar o drop " +
          "no lugar certo."
        : "Marquei o marker de roxo, mas ele está fora da música desta grade — " +
          "o drop não entra na montagem.";
      publicar();
      toast(estado.erro, "info");
      return dados();
    }
    var cam = achado.cam, novo = achado.t, i;
    var atuais = dropsDe(cam), brutos = [], t;
    for (i = 0; i < atuais.length; i++) {
      t = Number(atuais[i] && typeof atuais[i] === "object" ? atuais[i].t : atuais[i]);
      if (isFinite(t) && t >= 0) { brutos.push(t); }
    }
    // mesma tolerância do assistente (grade.js::marcarDropAgora): 50 ms
    for (i = 0; i < brutos.length; i++) {
      if (Math.abs(brutos[i] - novo) < 0.05) {
        toast("Esse drop já está marcado em " + fmtMS(brutos[i] +
          (Number(cam.musica.offset_timeline) || 0)) + ".", "info");
        publicar();
        return dados();
      }
    }
    brutos.push(novo);
    brutos.sort(function (a, b) { return a - b; });
    if (!VIBE.fluxoGrade || !VIBE.fluxoGrade.aplicarCamada) {
      estado.erro = "O motor da grade não carregou. Reabra o painel.";
      publicar();
      return dados();
    }
    // a MESMA porta do «Atualizar a grade na sequência» do assistente
    // (grade.js:1446 → fluxo.js::aplicarCamada): ela grava na memória, na
    // grade canônica do projeto e refaz os markers — nada é escrito por fora.
    var musicaNova = copia(cam.musica) || {};
    musicaNova.drops = brutos;
    musicaNova.drop_s = brutos.length ? brutos[0] : null;
    return Promise.resolve(
      VIBE.fluxoGrade.aplicarCamada({ musica: musicaNova }, str(cam.id), null, null,
        undefined, { modo: "manter", apenasEsta: true })
    ).then(function (r) {
      if (!r || !r.ok) {
        estado.erro = "Marquei o marker de roxo, mas não consegui guardar o " +
          "drop na grade — tente de novo.";
        publicar();
        return dados();
      }
      estado.erro = "";
      publicar();
      toast("Drop marcado no playhead: marker roxo na régua e drop na montagem.", "ok");
      return dados();
    }, function (e) {
      estado.erro = str((e && e.message) || e);
      publicar();
      return dados();
    });
  }

  // ------------------------------------------------- a tela profunda (§2.4-i)
  // Aceite S4 (26/08, 3ª rodada): o DOM tinha DOIS assistentes. parar()
  // zerava _hostProfundo, a retomada criava outro elemento, e o card antigo
  // ficava pendurado como fantasma: o editor clicava no fantasma e tudo o que
  // o assistente desenhava («analisando a batida…», o passo 2) ia pro host
  // novo, invisível. O host é UM só pela vida do módulo — appendChild o
  // re-pendura no card da vez, e o lugar de onde ele saiu fica vazio.
  function hostProfundo() {
    if (!_hostProfundo) { _hostProfundo = el("div", "pzm-profunda-host"); }
    return _hostProfundo;
  }
  // guarda: se algum host antigo tiver sobrado no documento, ele sai de cena
  function soltarHostsFantasmas() {
    var vivo = _hostProfundo, achados, i, no;
    if (!document || !document.querySelectorAll) { return; }
    try { achados = document.querySelectorAll(".pzm-profunda-host"); }
    catch (eQuery) { return; }
    for (i = 0; i < achados.length; i++) {
      no = achados[i];
      if (no !== vivo && no.parentNode) {
        try { no.parentNode.removeChild(no); } catch (eTira) {}
      }
    }
  }
  function aoFecharProfunda(resultado) {
    _profundaPendente = null;
    estado.profunda = "";
    estado.profundaGradeId = "";
    // Aceite vivo 26/08 (defeito 3): guardar a grade fecha o assistente e o
    // dono quer cair em «Onde os cortes vão cair?» — é o próximo gesto dele, e
    // num card longo o bloco fica fora da tela. A próxima pintura marca o
    // bloco e rola até ele.
    if (resultado && resultado.gradeGuardada) {
      gravarMarca({ cardAberto: "sim" });
      lembrar();
    }
    estado.focoRegua = true;
    publicar();                     // o card volta na hora, já apontando o alvo…
    // …e a releitura repinta logo em seguida: o alvo fica marcado ATÉ ela
    // pousar, senão o segundo desenho apagaria o destaque no mesmo gesto
    Promise.resolve(relerRegua()).then(function () {
      estado.focoRegua = false;
      if (resultado && resultado.gradeGuardada) {
        guardarConfirmacaoDaGrade(resultado.bpm);
      }
    }, function () { estado.focoRegua = false; });
  }
  // Entra no assistente ATUAL, hospedado no corpo da etapa. Com grade, ele
  // abre no passo «Conferir» daquela grade; sem grade, é grade NOVA — a mesma
  // porta do «+ Nova grade (outra música)».
  // «arquivoEscolhido» (opcional) é o caminho que a etapa já resolveu na janela
  // do sistema (ver portaDeArquivo/B4): com ele o assistente não abre janela
  // nenhuma — recebe a música pronta e vai direto ler a batida.
  function abrirAjuste(camadaId, origemInicial, arquivoEscolhido) {
    if (marcaDaSequencia().ultimaConfirmacao) {
      gravarMarca({ ultimaConfirmacao: null });
      lembrar();
    }
    montarMotorLegado();
    var cam = str(camadaId) ? gradePorId(camadaId) : null;
    var origem = str(origemInicial);
    var arquivo = str(arquivoEscolhido);
    var host = hostProfundo();
    host.innerHTML = "";
    _profundaPendente = { camadaId: str(camadaId), origem: origem, arquivo: arquivo };
    _profundaRetomada = false;
    estado.profunda = "batida";
    estado.profundaGradeId = cam ? str(cam.id) : "";
    estado.erro = "";
    publicar();                       // o host entra no corpo ANTES de desenhar
    try {
      if (cam) {
        if (!VIBE.grade || !VIBE.grade.abrir) {
          throw new Error("O assistente da música não carregou. Reabra o painel.");
        }
        // abrirAssistente (fluxo.js:5588) só abre grade NOVA (cam fixo em null);
        // pra conferir a grade clicada a porta pública é o VIBE.grade.abrir, com
        // o mesmo ctx que o abrirAssistenteGrade monta.
        VIBE.grade.abrir(host, {
          camada: cam, editandoGradeId: str(cam.id),
          sequenceId: seqId(), projectId: projetoId(),
          aoFechar: aoFecharProfunda
        });
      } else if (arquivo && VIBE.grade && VIBE.grade.abrir) {
        // o arquivo JÁ escolhido entra como a música desta sessão, e o
        // origemInicial "projeto" faz o assistente confirmá-la na hora — é a
        // MESMA porta do «Usar esta música e ler a batida» do passo 1
        // (grade.js::consumirOrigemInicial), sem reabrir janela nenhuma.
        VIBE.grade.abrir(host, {
          origemInicial: "projeto",
          musicaBriefing: { path: arquivo },
          sequenceId: seqId(), projectId: projetoId(),
          aoFechar: aoFecharProfunda
        });
      } else if (origem && VIBE.grade && VIBE.grade.abrir) {
        // com a origem já respondida no cartão, o assistente abre JÁ fazendo o
        // que foi pedido (grade.js::consumirOrigemInicial) — ninguém responde a
        // mesma pergunta duas vezes
        var m = musicaDoProjeto();
        VIBE.grade.abrir(host, {
          origemInicial: origem,
          musicaProjeto: m.musicaProjeto, musicaBinding: m.musicaBinding,
          musicaBriefing: m.musicaBriefing,
          sequenceId: seqId(), projectId: projetoId(),
          aoFechar: aoFecharProfunda
        });
      } else if (VIBE.som && VIBE.som.abrirAnaliseAutomatica) {
        VIBE.som.abrirAnaliseAutomatica(host, aoFecharProfunda);
      } else if (VIBE.fluxoGrade && VIBE.fluxoGrade.abrirAssistente) {
        VIBE.fluxoGrade.abrirAssistente(host, aoFecharProfunda);
      } else {
        throw new Error("O assistente da música não carregou. Reabra o painel.");
      }
    } catch (e) {
      _profundaPendente = null;
      estado.profunda = "";
      estado.profundaGradeId = "";
      estado.erro = str((e && e.message) || e);
      publicar();
    }
    return dados();
  }
  // a retomada depois de um parar()+iniciar() (remonte da aba, troca de
  // sequência): o MESMO abrirAjuste, uma vez só e nunca com o assistente vivo
  function retomarProfunda() {
    var p = _profundaPendente;
    if (!p || estado.profunda || _profundaRetomada) { return; }
    // Aceite S4 (26/08): REABRIR o assistente com uma sessão dele viva era
    // criar uma segunda — grade.js::abrir zera a sessão na primeira linha, e a
    // confirmação da música que estava no ar (criando a ST, inserindo o áudio)
    // terminava sobre uma sessão que não era mais a dela. Com sessão viva a
    // retomada é REMONTAR no host novo: nada nasce, nada se perde, e o
    // redesenho ainda conserta a frase «moram em «IDEIA X»» que ficou velha.
    estado.profunda = "batida";
    estado.profundaGradeId = str(p.camadaId);
    var viva = false;
    try { viva = !!(VIBE.grade && VIBE.grade.ativa && VIBE.grade.ativa() &&
      VIBE.grade.remontar && VIBE.grade.remontar(hostProfundo())); } catch (eRemontar) { viva = false; }
    if (viva) {
      _profundaRetomada = true;
      publicar();
      return;
    }
    estado.profunda = "";
    estado.profundaGradeId = "";
    abrirAjuste(p.camadaId, p.origem, p.arquivo);
    // DEPOIS do abrirAjuste, que zera a guarda por ser a porta de quem ABRE
    // de propósito — marcar antes deixaria a retomada se repetir sozinha
    _profundaRetomada = true;
  }
  function voltarDoAjuste() {
    // remontar redesenha o assistente no MESMO host, e o render dele começa
    // parando a escuta (grade.js::render → pararAudio). Sem isto a música
    // continuaria tocando com a tela profunda fora do ar.
    try {
      if (VIBE.grade && VIBE.grade.ativa && VIBE.grade.ativa() && VIBE.grade.remontar) {
        VIBE.grade.remontar(hostProfundo());
      }
    } catch (e) {}
    _profundaPendente = null;
    estado.profunda = "";
    estado.profundaGradeId = "";
    publicar();
    return dados();
  }
  function ouvirComBatida() {
    var principal = gradePrincipal();
    return abrirAjuste(principal ? principal.id : "");
  }
  function adicionarOutraMusica() { return abrirAjuste(""); }

  // ------------------------------------------------- escopo (§2.4-g / §4.3)
  function armarRegiao(camadaId) {
    var r = regiaoDaGrade(camadaId);
    var p = ponte();
    if (!r || !p || !p.salvarMemoria) {
      estado.erro = "Ainda não sei em que trecho a montagem cairia — a grade " +
        "desta música precisa estar na régua.";
      publicar();
      return dados();
    }
    try {
      p.salvarMemoria({ regiaoArmada: { camadaId: r.camadaId, inicio: r.inicio,
        fim: r.fim, nome: r.nome, armadoEm: Date.now() } });
    } catch (e) {
      estado.erro = str((e && e.message) || e);
      publicar();
      return dados();
    }
    estado.erro = "";
    publicar();
    toast("Região armada — o Diretor vai montar só " + r.nome + ".", "ok");
    return dados();
  }
  function desarmarRegiao() {
    var p = ponte();
    if (!p || !p.salvarMemoria) { return dados(); }
    try { p.salvarMemoria({ regiaoArmada: null }); }
    catch (e) {
      estado.erro = str((e && e.message) || e);
      publicar();
      return dados();
    }
    estado.erro = "";
    publicar();
    toast("Região desarmada. O Diretor voltou a montar a seleção completa.", "info");
    return dados();
  }
  function trocarEscopo(qual) {
    if (str(qual) === "parte") {
      var principal = gradePrincipal();
      return armarRegiao(principal ? principal.id : "");
    }
    return desarmarRegiao();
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
    if (!document.getElementById || document.getElementById("pzm-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzm-css";
    s.textContent = [
      ".pzm-pergunta{color:var(--txt-tit);font-size:12.5px;font-weight:750;margin:2px 0 8px;}",
      ".pzm-card{display:flex;align-items:center;gap:10px;width:100%;text-align:left;",
      "  cursor:pointer;padding:10px 11px;margin-bottom:7px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);color:var(--txt);font:inherit;}",
      ".pzm-card:hover{border-color:rgba(var(--rgb-lar),.6);}",
      ".pzm-card-ic{flex:none;font-size:17px;}",
      ".pzm-card-txt{flex:1;min-width:0;}",
      ".pzm-card-txt b{display:block;color:var(--txt-tit);font-size:11.5px;}",
      ".pzm-card-txt small{display:block;color:var(--mut);font-size:10.5px;line-height:1.4;}",
      ".pzm-anuncio{border:1px solid rgba(var(--rgb-tea),.35);background:rgba(var(--rgb-tea),.06);",
      "  border-radius:var(--raio-sm);padding:8px 9px;margin:2px 0 6px;}",
      ".pzm-anuncio-t{color:var(--txt-tit);font-size:11.5px;font-weight:750;line-height:1.45;}",
      ".pzm-anuncio-d{color:var(--mut2);font-size:10.5px;line-height:1.45;margin-top:2px;}",
      ".pzm-acoes{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 6px;}",
      ".pzm-mini{border:1px solid var(--linha2);background:var(--bg-card);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:3px 8px;font:inherit;font-size:10px;cursor:pointer;}",
      ".pzm-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzm-nota{color:var(--mut);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzm-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzm-beco{border:1px solid rgba(var(--rgb-lar),.55);background:rgba(var(--rgb-lar),.07);",
      "  border-radius:var(--raio-sm);padding:8px 9px;margin:5px 0;color:var(--txt);",
      "  font-size:11px;line-height:1.5;}",
      ".pzm-titulo{color:var(--mut2);font-size:10.5px;margin:8px 0 3px;}",
      // wp5h: as TRÊS linhas do card — rótulo curto à esquerda, o valor no
      // meio, as ações à direita. Nada de subtítulo por chip.
      ".pzm-linha{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:5px 0;}",
      ".pzm-rot{flex:none;width:48px;color:var(--mut2);font-size:10.5px;}",
      ".pzm-valor{flex:1;min-width:0;color:var(--txt-tit);font-size:11.5px;font-weight:750;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzm-eco-r{flex:none;color:var(--mut);font-size:10px;}",
      ".pzm-dica{display:flex;align-items:center;gap:6px;margin:6px 0 0;padding:5px 8px;",
      "  border:1px solid rgba(var(--rgb-gld),.35);background:rgba(var(--rgb-gld),.07);",
      "  border-radius:var(--raio-sm);color:var(--txt);font-size:10.5px;line-height:1.4;}",
      ".pzm-dica-t{flex:1;min-width:0;}",
      ".pzm-fechado{display:flex;align-items:center;gap:8px;}",
      ".pzm-fechado-t{flex:1;min-width:0;color:var(--txt-tit);font-size:11.5px;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzm-linha .pzm-seg{flex:none;margin-bottom:0;}",
      ".pzm-linha .pzm-seg button{flex:none;padding:4px 10px;}",
      ".pzm-ferramentas{margin-left:54px;}",
      ".pzm-seg{display:flex;gap:0;margin-bottom:4px;}",
      ".pzm-seg button{flex:1;border:1px solid var(--linha2);background:var(--bg2);",
      "  color:var(--mut2);font:inherit;font-size:10.5px;padding:5px 6px;cursor:pointer;}",
      ".pzm-seg button:first-child{border-radius:var(--raio-sm) 0 0 var(--raio-sm);}",
      ".pzm-seg button:last-child{border-radius:0 var(--raio-sm) var(--raio-sm) 0;}",
      ".pzm-seg button.on{border-color:rgba(var(--rgb-lar),.6);",
      "  background:rgba(var(--rgb-lar),.12);color:var(--txt-tit);font-weight:700;}",
      ".pzm-eco{display:flex;align-items:center;gap:6px;color:var(--txt);font-size:10.5px;",
      "  line-height:1.45;margin:3px 0;}",
      ".pzm-eco-t{flex:1;min-width:0;}",
      ".pzm-lista{border:1px solid var(--linha2);border-radius:var(--raio-sm);",
      "  background:var(--bg);margin-bottom:5px;}",
      ".pzm-item{display:flex;align-items:center;gap:7px;padding:3px 8px;font-size:10.5px;",
      "  border-bottom:1px solid var(--linha2);}",
      ".pzm-item:last-child{border-bottom:none;}",
      ".pzm-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzm-tag{flex:none;color:var(--mut);font-size:9.5px;}",
      ".pzm-sug{display:flex;align-items:center;flex-wrap:wrap;gap:6px;",
      "  border:1px solid rgba(var(--rgb-gld),.35);background:rgba(var(--rgb-gld),.07);",
      "  border-radius:var(--raio-sm);padding:6px 8px;margin:4px 0;color:var(--txt);",
      "  font-size:10.5px;line-height:1.45;}",
      ".pzm-sug-t{flex:1;min-width:0;}",
      ".pzm-aviso{color:var(--cor-lar2);font-weight:700;}",
      ".pzm-perigo{border-color:rgba(var(--rgb-vio),.5);}",
      ".pzm-perigo:hover{border-color:rgba(var(--rgb-vio),.9);}",
      ".pzm-foco-cab{display:flex;align-items:center;gap:7px;margin:0 0 6px;}",
      ".pzm-foco-t{flex:none;color:var(--txt-tit);font-size:11.5px;font-weight:750;}",
      ".pzm-foco-d{flex:1;min-width:0;color:var(--mut);font-size:10px;overflow:hidden;",
      "  text-overflow:ellipsis;white-space:nowrap;}",
      ".pzm-profunda-host{margin-top:2px;}",
      // volta da tela profunda: o bloco da régua pisca uma vez pra ele achar
      // onde caiu num card longo (aceite vivo 26/08, defeito 3)
      ".pzm-regua{scroll-margin:12px;border-radius:var(--raio-sm);}",
      ".pzm-regua[data-foco=regua]{animation:pzm-piscar 1.4s ease-out 1;}",
      "@keyframes pzm-piscar{from{box-shadow:0 0 0 2px rgba(var(--rgb-lar),.55);}",
      "  to{box-shadow:0 0 0 2px rgba(var(--rgb-lar),0);}}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  function cartao(origem) {
    var b = el("button", "pzm-card");
    b.type = "button";
    b.appendChild(el("span", "pzm-card-ic", origem.icone));
    var txt = el("span", "pzm-card-txt");
    txt.appendChild(el("b", null, origem.titulo));
    if (origem.apoio) { txt.appendChild(el("small", null, origem.apoio)); }
    b.appendChild(txt);
    b.addEventListener("click", protegido(function () { return escolherOrigem(origem.id); }));
    return b;
  }

  function pintarErro(raiz) {
    if (!estado.erro) { return; }
    raiz.appendChild(el("div", "pzm-erro", estado.erro));
  }

  // (a) a pergunta de origem
  function pintarPergunta(raiz) {
    raiz.appendChild(el("div", "pzm-pergunta", PERGUNTA));
    for (var i = 0; i < ORIGENS.length; i++) {
      raiz.appendChild(cartao(ORIGENS[i]));
    }
  }

  // (b) LINHA 1 — «Música». wp5h: o anúncio, a nota «ouvir/editar/reanalisar
  // abrem a mesma tela» e a linha do drop viraram UMA linha. Os três rótulos
  // pra mesma tela profunda («▶ ouvir com a batida», «ajustar batida»,
  // «Reanalisar este trecho») viraram um: «trocar».
  function textoDaMusica(cam) {
    if (ehGradeDeMarkers(cam)) {
      var n = cam.cutTimes.length;
      return "📍 seus markers · " + n + " " + plural(n, "marcador", "marcadores");
    }
    var partes = ["🎵 " + (nomeDe(cam.fonteAudio) || "música desta sequência")];
    partes.push(Number(cam.bpm) > 0 ? cam.bpm + " BPM" : "sem BPM");
    // «confiança alta» é o normal e não precisa ser dito; o que muda a leitura
    // dele é o BPM ter vindo da mão dele (TAP/digitado)
    var conf = confiancaDaGrade(cam);
    if (conf && conf !== "confiança alta") { partes.push(conf); }
    var d = dropNaMusica(cam);
    // o relógio é o da MÚSICA (o mesmo que o assistente mostra) — nunca dois
    // números pro mesmo drop
    partes.push(d == null ? "sem drop" : "drop " + fmtMS(d));
    return partes.join(" · ");
  }
  function pintarMusica(raiz, cam) {
    var linha = el("div", "pzm-linha");
    linha.appendChild(el("span", "pzm-rot", ROT_MUSICA));
    linha.appendChild(el("span", "pzm-valor", textoDaMusica(cam)));
    linha.appendChild(botao(ROTULO_TROCAR, "pzm-mini", function () {
      return abrirAjuste(cam.id);
    }));
    var acaoDrop = botao(ROTULO_DROP, "pzm-mini", function () {
      return marcarDrop();
    });
    // clicável-mas-inerte é pior que desabilitado (R6): enquanto a gravação do
    // drop anterior não termina, o botão diz que está ocupado
    acaoDrop.disabled = _gravandoDrop;
    linha.appendChild(acaoDrop);
    linha.appendChild(botao(ROTULO_OUTRA, "pzm-mini", function () {
      return adicionarOutraMusica();
    }));
    raiz.appendChild(linha);
  }

  // (c) batida difícil — estado-com-saídas
  function pintarDificil(raiz, dificil) {
    var beco = el("div", "pzm-beco");
    beco.appendChild(el("div", null, AVISO_DIFICIL));
    var nome = nomeDe((dificil.musica || {}).path) || str((dificil.musica || {}).nome);
    if (nome) { beco.appendChild(el("div", "pzm-nota", nome)); }
    if (dificil.motivo) { beco.appendChild(el("div", "pzm-nota", dificil.motivo)); }
    var acoes = el("div", "pzm-acoes");
    for (var i = 0; i < SAIDAS_DIFICIL.length; i++) {
      (function (saida) {
        acoes.appendChild(botao(saida.rotulo, "pzm-mini", function () {
          return destravar(saida.id);
        }));
      })(SAIDAS_DIFICIL[i]);
    }
    beco.appendChild(acoes);
    beco.appendChild(el("div", "pzm-nota", NOTA_DIFICIL));
    raiz.appendChild(beco);
  }

  // (c) LINHA 2 — «Cortes». UM seletor, dois lados; a contagem dos markers DELE
  // entra no rótulo do chip. wp5h: por isso a 💡 «Achei N markers seus…» sumiu —
  // era a mesma decisão perguntada uma segunda vez. E o eco do que está na régua
  // ficou num lugar só (o texto pequeno à direita), no lugar dos três de antes
  // («ver os cortes na régua», o botão de sugerir e o «N guias da batida»).
  function pintarCortes(raiz) {
    var qual = reguaEscolhida(), guias = guiasNaRegua();
    // bloco nomeado: é pra ele que se volta quando o assistente fecha
    var bloco = el("div", "pzm-regua");
    raiz.appendChild(bloco);
    var linha = el("div", "pzm-linha");
    linha.appendChild(el("span", "pzm-rot", ROT_CORTES));
    var n = markersDoEditor().length;
    var seg = el("div", "pzm-seg");
    seg.appendChild(botao("🎼 na batida", qual === "auto" ? "on" : "",
      function () { return trocarRegua("auto"); }));
    seg.appendChild(botao("📍 nos meus markers" + (n ? " · " + n : ""),
      qual === "markers" ? "on" : "", function () { return trocarRegua("markers"); }));
    linha.appendChild(seg);
    if (guias) {
      linha.appendChild(el("span", "pzm-eco-r", "ver as " + guias + " " +
        plural(guias, "guia da batida na régua", "guias da batida na régua")));
    } else if (qual === "markers") {
      linha.appendChild(el("span", "pzm-eco-r", "guias da batida retiradas"));
    }
    bloco.appendChild(linha);
    if (qual === "markers") { pintarFerramentasMarkers(bloco); }
    pintarSugestoes(bloco);
    if (estado.focoRegua) {
      bloco.setAttribute("data-foco", "regua");
      if (typeof bloco.scrollIntoView === "function") {
        try { bloco.scrollIntoView({ block: "center" }); } catch (eRolar) {}
      }
    }
  }
  // As ferramentas dos markers DELE só existem do lado «nos meus markers» — do
  // outro lado seriam variação da mesma coisa. As três irmãs (decisão 26.c)
  // continuam juntas e longe do «limpar só as sugestões».
  function pintarFerramentasMarkers(raiz) {
    var acoes = el("div", "pzm-acoes pzm-ferramentas");
    if (markersDoEditor().length) {
      acoes.appendChild(botao("Quantizar meus markers", "pzm-mini", function () {
        return quantizarMarkers();
      }));
      if (temQuantizacaoPraDesfazer()) {
        acoes.appendChild(botao("Desfazer quantização", "pzm-mini", function () {
          return desfazerQuantizacao();
        }));
      }
      // dois gestos, nunca «apagar tudo» (gravação de 25/08: «Apagar todos»
      // levou as guias da batida junto e a grade da música colapsou)
      acoes.appendChild(botao("Apagar meus markers", "pzm-mini pzm-perigo",
        function () { return apagarMarkers(); }));
    }
    if (guiasNaRegua()) {
      acoes.appendChild(botao("Apagar guias do DECUPA", "pzm-mini",
        function () { return apagarGuias(); }));
    }
    // wp5h: «Sugerir cortes pela música» NÃO é o que «na batida» faz. Ele chama
    // som.js::ler("sugestoes") — acentos e viradas da energia do áudio, cortes
    // EXTRAS opt-in (spec WP1/WP2). Só fazem sentido aqui, onde a régua é a
    // dele; ao lado da grade da batida eram a variação da mesma coisa.
    acoes.appendChild(botao(ROTULO_EXTRAS, "pzm-mini", function () {
      return sugerirCortes();
    }));
    raiz.appendChild(acoes);
  }
  // §2.4-d: sugerir CALCULA; plantar é outro clique, com o número na cara.
  // Aparece nos DOIS braços de propósito: sugestão já plantada tem que poder ser
  // limpa mesmo depois de o editor voltar pra «na batida».
  function pintarSugestoes(raiz) {
    var prontas = sugestoesEsperando().length, naRegua = sugestoesNaRegua();
    if (!prontas && !naRegua) { return; }
    var linha = el("div", "pzm-linha");
    linha.appendChild(el("span", "pzm-rot", ""));
    if (prontas) {
      linha.appendChild(el("span", "pzm-valor", prontas + " " +
        plural(prontas, "sugestão pronta", "sugestões prontas")));
      linha.appendChild(botao("Adicionar " + prontas + " " +
        plural(prontas, "sugestão", "sugestões"), "pzm-mini", function () {
          return adicionarSugestoes();
        }));
    } else {
      linha.appendChild(el("span", "pzm-valor", naRegua + " " +
        plural(naRegua, "sugestão na régua ✓", "sugestões na régua ✓")));
      linha.appendChild(botao("limpar só as sugestões", "pzm-mini", function () {
        return limparSugestoes();
      }));
    }
    raiz.appendChild(linha);
  }

  // (d) LINHA 3 — «Trecho». wp5h: o toggle «a música toda / só esta parte»
  // dizia QUE havia uma parte, nunca QUAL. Agora o intervalo real está no
  // rótulo. Com UMA grade não existe escolha — a região da camada É a música
  // toda (fluxo.js::regiaoDaCamada devolve a mesma faixa que o plantio usa),
  // então a linha vira uma frase honesta com o intervalo; com duas ou mais, um
  // chip por região, que substitui também os botões «montar só <nome>».
  function regioesDaLista(lista) {
    var out = [], i, r;
    for (i = 0; i < lista.length; i++) {
      r = regiaoDaGrade(lista[i].id);
      if (r) { out.push(r); }
    }
    return out;
  }
  function textoDoIntervalo(r) {
    return "só de " + fmtMS(r.inicio) + " a " + fmtMS(r.fim);
  }
  function pintarTrecho(raiz, lista, principal) {
    var armada = regiaoArmada(), regs = regioesDaLista(lista), i;
    var linha = el("div", "pzm-linha");
    linha.appendChild(el("span", "pzm-rot", ROT_TRECHO));
    if (regs.length > 1) {
      var seg = el("div", "pzm-seg");
      seg.appendChild(botao("a música toda", armada ? "" : "on", function () {
        return desarmarRegiao();
      }));
      for (i = 0; i < regs.length; i++) {
        (function (r) {
          seg.appendChild(botao(textoDoIntervalo(r),
            (armada && str(armada.camadaId) === str(r.camadaId)) ? "on" : "",
            function () { return armarRegiao(r.camadaId); }));
        })(regs[i]);
      }
      linha.appendChild(seg);
    } else if (armada) {
      // R7: a região é invisível e não se autolimpa — o eco e a saída são
      // obrigatórios mesmo quando não há escolha a fazer
      linha.appendChild(el("span", "pzm-valor", textoDoIntervalo(armada) +
        " · " + (str(armada.nome) || "região escolhida")));
      linha.appendChild(botao("✕ desarmar", "pzm-mini pzm-perigo", function () {
        return desarmarRegiao();
      }));
    } else {
      linha.appendChild(el("span", "pzm-valor", "a música toda" +
        (regs.length ? " · " + fmtMS(regs[0].inicio) + " → " + fmtMS(regs[0].fim) : "")));
    }
    linha.appendChild(botao(ROTULO_AJUSTAR, "pzm-mini", function () {
      return abrirAjuste(principal ? principal.id : "");
    }));
    raiz.appendChild(linha);
  }

  // (e) A DICA — no máximo UMA por card, sempre de uma linha. O que estiver
  // pendente de resolver ganha a vez; sem nada pendente, a explicação de onde
  // moram ouvir, reanalisar, a 1ª batida e o «até onde».
  function recolocar(camId) {
    return function () { return usarMarkersDaBatida(camId); };
  }
  function pintarDica(raiz) {
    var texto = DICA_PADRAO, rotulo = "", acao = null, cam;
    if (reguaEscolhida() === "markers") {
      if (!markersDoEditor().length) {
        texto = DICA_TECLA_M;
        rotulo = "Já marquei — ler meus markers";
        acao = lerMeusMarkers;
      }
    } else {
      cam = gradeParaPlantar();
      if (!cam) {
        texto = "Preciso ler a batida desta música antes de colocar as guias na régua.";
        rotulo = "ler a batida agora";
        acao = adicionarOutraMusica;
      } else if (!guiasNaRegua()) {
        texto = "As guias da batida não estão na régua desta timeline.";
        rotulo = "recolocar as guias";
        acao = recolocar(cam.id);
      } else if (guiasDesatualizadas(cam)) {
        texto = "A grade mudou — as guias na régua são da leitura anterior.";
        rotulo = "recolocar as guias";
        acao = recolocar(cam.id);
      }
    }
    var caixa = el("div", "pzm-dica");
    caixa.appendChild(el("span", "pzm-dica-t", "💡 " + texto));
    if (acao) { caixa.appendChild(botao(rotulo, "pzm-mini pzm-cta", acao)); }
    raiz.appendChild(caixa);
  }

  // (g) a lista de músicas — SÓ com duas ou mais. Com uma só ela era a linha
  // «Música» escrita de novo, logo abaixo dela mesma.
  function pintarLista(raiz, lista) {
    raiz.appendChild(el("div", "pzm-titulo", TITULO_LISTA));
    var caixa = el("div", "pzm-lista pzm-ferramentas");
    for (var i = 0; i < lista.length; i++) {
      (function (cam) {
        var linha = el("div", "pzm-item");
        if (ehGradeDeMarkers(cam)) {
          // a grade de markers é DO EDITOR, não uma «música sem arquivo»
          var nMk = cam.cutTimes.length;
          linha.appendChild(el("span", "pzm-nm", "seus markers"));
          linha.appendChild(el("span", "pzm-tag", nMk + " " +
            plural(nMk, "marcador", "marcadores")));
          caixa.appendChild(linha);
          return;
        }
        linha.appendChild(el("span", "pzm-nm",
          nomeDe(cam.fonteAudio) || "música desta sequência"));
        linha.appendChild(el("span", "pzm-tag", Number(cam.bpm) > 0
          ? cam.bpm + " BPM" : "sem BPM"));
        linha.appendChild(botao(ROTULO_AJUSTAR, "pzm-mini", function () {
          return abrirAjuste(cam.id);
        }));
        caixa.appendChild(linha);
      })(lista[i]);
    }
    raiz.appendChild(caixa);
  }

  // (h) o resumo de UMA linha — o estado em que o card nasce na Fila (wp5h).
  // Mesmo módulo, mesmo render: o que muda é só por onde a pintura entra.
  function resumoDeUmaLinha(cam) {
    var partes = [];
    if (ehGradeDeMarkers(cam)) {
      partes.push("📍 seus markers · " + cam.cutTimes.length + " " +
        plural(cam.cutTimes.length, "marcador", "marcadores"));
    } else {
      partes.push("🎵 " + (nomeDe(cam.fonteAudio) || "música desta sequência"));
      if (Number(cam.bpm) > 0) { partes.push(cam.bpm + " BPM"); }
    }
    partes.push(reguaEscolhida() === "markers" ? "nos meus markers" : "na batida");
    var armada = regiaoArmada();
    partes.push(armada ? textoDoIntervalo(armada) : "a música toda");
    return partes.join(" · ");
  }
  function pintarResumoFila(raiz, cam) {
    var linha = el("div", "pzm-fechado");
    linha.appendChild(el("span", "pzm-fechado-t", resumoDeUmaLinha(cam)));
    linha.appendChild(botao(ROTULO_AJUSTAR, "pzm-mini", function () {
      return abrirNaFila();
    }));
    raiz.appendChild(linha);
  }

  function pintarUltimaConfirmacao(raiz) {
    var confirmacao = marcaDaSequencia().ultimaConfirmacao;
    if (!confirmacao || !str(confirmacao.texto)) { return; }
    raiz.appendChild(el("div", "pzm-confirmacao", str(confirmacao.texto)));
  }

  // (i) a tela profunda, hospedada DENTRO da etapa (R13)
  function pintarProfunda(raiz) {
    var cam = estado.profundaGradeId ? gradePorId(estado.profundaGradeId) : null;
    var cab = el("div", "pzm-foco-cab");
    cab.appendChild(botao("‹ voltar", "pzm-mini", function () { return voltarDoAjuste(); }));
    cab.appendChild(el("b", "pzm-foco-t", cam ? TITULO_PROFUNDA : TITULO_PROFUNDA_NOVA));
    cab.appendChild(el("span", "pzm-foco-d", cam ? nomeDe(cam.fonteAudio) : ""));
    raiz.appendChild(cab);
    raiz.appendChild(hostProfundo());
    soltarHostsFantasmas();
  }

  // wp5h: o card é UM só e o render é UM só — o que muda entre a Fila (dobra
  // «música e batida», produzir-fila.js::pintarMiniConfig) e a Livre (popup
  // «Diretor IA», livre.js::pintarCardPopup) é só o estado INICIAL. O
  // discriminador é o que a Fila já mandava: opts.configOnly === true.
  function naFila(opts) {
    return !!(opts && opts.configOnly === true);
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js), que passa a
  // situação da linha e o estado dela — e, nos dois hosts, um terceiro
  // argumento com as opções do host.
  function corpo(sit, st, opts) {
    injetarCss();
    _pintando = true;
    try {
      montarMotorLegado();
      var raiz = el("div", "pzm");
      if (estado.profunda) { pintarProfunda(raiz); return raiz; }
      pintarErro(raiz);
      var lista = grades(), principal = gradePrincipal(), dificil = batidaDificil();
      if (!principal) {
        if (dificil) { pintarDificil(raiz, dificil); }
        else { pintarPergunta(raiz); }
        return raiz;
      }
      // sem grade guardada não existe resumo (não há o que resumir): o card
      // abre na pergunta de origem em qualquer host
      if (naFila(opts) && !cardAbertoNaFila()) {
        pintarResumoFila(raiz, principal);
        return raiz;
      }
      pintarUltimaConfirmacao(raiz);
      pintarMusica(raiz, principal);
      if (dificil) { pintarDificil(raiz, dificil); }
      pintarCortes(raiz);
      pintarTrecho(raiz, lista, principal);
      pintarDica(raiz);
      if (lista.length > 1) { pintarLista(raiz, lista); }
      return raiz;
    } finally { _pintando = false; }
  }

  // O plugue da casca (o mesmo que a F4.1 abriu). A casca hospeda por
  // etapa.id — "musica" (produzir.js:39), que é também o nome da etapa no
  // contrato da fatia: uma chave só, um objeto só. O recolher é o hook
  // opcional que a casca chama na etapa que deixou de ser a aberta.
  var plugue = { iniciar: iniciar, corpo: corpo, recolher: recolher, parar: parar };
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.musica = plugue;

  VIBE.produzirMusica = {
    usarMarkersDaBatida: usarMarkersDaBatida,
    PERGUNTA: PERGUNTA,
    ORIGENS: ORIGENS,
    SAIDAS_DIFICIL: SAIDAS_DIFICIL,
    dados: dados,
    iniciar: iniciar,
    recolher: recolher,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    grades: grades,
    gradePrincipal: gradePrincipal,
    batidaDificil: batidaDificil,
    escolherOrigem: escolherOrigem,
    destravar: destravar,
    // PARTE B — a régua, o braço dos markers e o drop (§2.4 d/e/f)
    sugerirCortes: sugerirCortes,
    adicionarSugestoes: adicionarSugestoes,
    limparSugestoes: limparSugestoes,
    trocarRegua: trocarRegua,
    regua: reguaEscolhida,
    // wp5h: o fole do card na Fila (na Livre ele já nasce aberto)
    abrirNaFila: abrirNaFila,
    cardAberto: cardAbertoNaFila,
    lerMeusMarkers: lerMeusMarkers,
    quantizarMarkers: quantizarMarkers,
    desfazerQuantizacao: desfazerQuantizacao,
    apagarMarkers: apagarMarkers,
    marcarDrop: marcarDrop,
    // seam de teste da conta que religa o drop (mesma família dos _internos do
    // grade.js): timeline→música, sem host e sem estado
    _tempoNaMusica: tempoNaMusica,
    abrirAjuste: abrirAjuste,
    voltarDoAjuste: voltarDoAjuste,
    ouvirComBatida: ouvirComBatida,
    adicionarOutraMusica: adicionarOutraMusica,
    armarRegiao: armarRegiao,
    desarmarRegiao: desarmarRegiao,
    trocarEscopo: trocarEscopo,
    corpo: corpo
  };
})();
