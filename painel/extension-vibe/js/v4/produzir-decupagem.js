/* DECUPA.VIDEO v4 — produzir-decupagem.js
   Etapa 3 «Decupagem» da aba «Produzir»: a marcação dos takes (movimento × fala).

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.3 (a etapa inteira), §3.1 (os
   estados), §3.4 (a dependência dos proxies), §4.2 (o que a etapa lê e
   escreve), §8 (as 3 ações) e R2/R3/R12/R13. Copy e interação vêm do protótipo
   ratificado pelo dono (GATE F2, docs/ux-produzir/prototipo/js/etapas.js bloco
   Decupagem) — na produção o «Explorer» é a janela NATIVA de arquivos.

   FATIA F4.3. Este arquivo é o DONO da etapa 3 e entra pelo MESMO plugue que a
   F4.1 abriu. Ele CONSOME o lote da etapa 1 (VIBE.produzirBrutos.dados()) e a
   cobertura da etapa 2 (VIBE.produzirProxies.dados()) pelas portas públicas
   delas, e não mexe em nada lá.

   Cinco regras que este módulo carrega:
     - a escolha do conteúdo separa Fala de Movimento: só Movimento exige
       proxy; projetos antigos mantêm o significado anterior na memória;
     - a volta do Explorer só CONFIRMA (R3): a lista com «tirar» e «＋ marcar
       mais» é o objeto da etapa, e nada roda antes do CTA. Essa mesma lista é
       o que a etapa verde reabre;
     - nenhuma frase feia é inventada aqui: «precisa de proxies», «precisa do
       componente Narrativa», o motivo dos pulados e o rótulo da ação de
       consertar chegam prontos do motor (VIBE.largada.validar e
       VIBE.largada.estadoEtapa);
     - R12: mudar take de lado vale pra PRÓXIMA rodada — o rótulo diz isso e
       nada é refeito escondido;
     - nada nesta etapa troca de modo nem navega pra outra aba (R13/decisão 27);
       o P13 importa os decupados SEM ativar sequência nenhuma — abrir é um
       botão com nome, gesto do editor.

   Portas reusadas (zero motor novo nesta fatia):
     VIBE.largada.montarPlano / validar / progressoDoPlano / estadoEtapa /
       linhasRelatorio / arquivosMarcados
     VIBE.ponte.corrente.disparar   → brain/corrente.py (o MESMO disparo da
                                       Preparar e da F4.1)
     VIBE.ponte.corrente.retomar    → «tentar de novo»: o maestro reaproveita o
                                       que já ficou pronto (cache do pipeline)
     VIBE.ponte.corrente.movimentoNasFalas → largada.planoMovimentoNasFalas
     VIBE.ponte.corrente.ler / .mostrarNaPasta
     VIBE.ponte.corrente.importarXmls → importa com ativar=0 (não rouba o foco)
     VIBE.ponte.ativarSeq            → jsx/criar_sequencia.jsx:ativarSequencia
   O que NÃO é escrito por não haver dado real: «N takes · M ouro» POR ARQUIVO
   durante a análise (o motor reporta o estado da fonte, não quantos takes ela
   deu) e a contagem de trechos de fala arquivo a arquivo. Os números do fim
   são os do RESUMO real do pipeline (ouro/variações/dúvida). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PERGUNTA = "O que você quer decupar agora?";
  var RESPOSTAS = [
    { id: "fala", icone: "🎙", titulo: "Só fala",
      apoio: "transcreve o áudio · não precisa de proxy" },
    { id: "movimento", icone: "🎬", titulo: "Só movimento",
      apoio: "analisa a imagem · precisa de proxy" },
    { id: "ambos", icone: "🎙", titulo: "Movimento + fala",
      apoio: "faz os dois em sequência" }
  ];

  var PERGUNTA_QUAIS = "Quais takes têm fala?";
  var COMOS = [
    { id: "apontar", icone: "👉", titulo: "Eu aponto quais são", tag: "RECOMENDADO",
      apoio: "abro o Explorer na pasta dos brutos — as miniaturas do próprio " +
        "Windows/Mac mostram quem é fala. Selecione (Ctrl+clique) e confirme. " +
        "Os marcados vão pra transcrição; com Movimento ligado, saem dele." },
    { id: "auto", icone: "🤖", titulo: "Detectar em tudo (automático)", tag: "⚠ demora mais",
      apoio: "e pode incluir música ou ruído como se fosse fala." }
  ];

  var ROTULO_MARCAR_MAIS = "＋ marcar mais (abre o Explorer de novo)";
  var AVISO_LADO = "mudar take de lado vale pra próxima rodada — não refaz o que já foi decupado";
  var TITULO_LADO = "vale pra próxima rodada — não refaz o que já foi decupado";
  var QUANTOS_NA_LISTA = 8;

  // Os estados de item que o plano guarda (brain/corrente.py:_ESTADOS_ITEM),
  // ditos em português. Nada é inventado: quem não terminou não vira número.
  var ROTULO_ITEM = {
    aguardando: "na fila", movimento_ok: "movimento pronto", ritmo_ok: "pronto",
    cache: "já estava pronto", erro: "falhou"
  };

  // ---------------------------------------------------------------- atalhos
  function motor() { return VIBE.largada || null; }
  function ponte() { return VIBE.ponte || null; }
  function correnteDaPonte() {
    var p = ponte();
    return p && p.corrente ? p.corrente : null;
  }
  function str(v) { return v == null ? "" : String(v); }
  function toast(mensagem, tipo) {
    try {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, tipo || "info"); }
    } catch (e) {}
  }
  function nomeDaPasta(caminho) {
    if (VIBE.largadaUI && VIBE.largadaUI.nomeDaPasta) {
      return VIBE.largadaUI.nomeDaPasta(caminho);
    }
    var p = str(caminho).replace(/[\\/]+$/, "");
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix >= 0 ? p.slice(ix + 1) : p;
  }
  function nomeDe(caminho) { return nomeDaPasta(caminho); }
  // dedup pelo caminho, sem diferenciar maiúsculas — a mesma régua do
  // manifestoDeArquivos (fala.js:296), pra o mesmo take não entrar duas vezes
  function chaveDe(caminho) { return str(caminho).replace(/\\/g, "/").toLowerCase(); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------------------------------------------------------------- estado
  function estadoInicial() {
    return {
      conteudo: "",         // "fala" | "movimento" | "ambos"
      material: "",         // pasta dos brutos a que esta rodada pertence
      temFala: null,       // null (a pergunta) | true | false
      comoFala: "",        // "" | "apontar" | "auto"
      arquivosFala: [],    // os takes marcados como fala (caminhos completos)
      confirmado: false,   // o CTA já foi clicado nesta marcação
      plano: null,         // o plano da corrente DESTA etapa, lido do disco
      lote: null,          // {destino, idLote, caminhoPlano} — pra reencontrar
      sequencias: [],      // P13: os decupados que entraram no projeto
      sequenciaRefs: [],   // {nome,id}: identidade confirmada pelo Premiere
      disparando: false,
      cancelando: false,
      importando: false,
      erro: "",
      verTodos: false
    };
  }
  var estado = estadoInicial();
  var _iniciado = false;
  var _relogio = null;
  var _trava = "";       // o motivo que a LINHA já está mostrando (não repetir)
  var _geracaoImportacao = 0;
  var _donoImportando = null;

  function conteudoAtual(st) {
    st = st || estado;
    var c = str(st.conteudo);
    if (c === "fala" || c === "movimento" || c === "ambos") { return c; }
    // Compatibilidade com a memória anterior: true significava os dois elos;
    // false significava só movimento.
    if (st.temFala === true) { return "ambos"; }
    if (st.temFala === false) { return "movimento"; }
    return "";
  }
  function querFala(st) {
    var c = conteudoAtual(st);
    return c === "fala" || c === "ambos";
  }
  function querMovimento(st) {
    var c = conteudoAtual(st);
    return c === "movimento" || c === "ambos";
  }

  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function dados() { return copia(estado); }
  function saidasDoPlano(st) {
    return (((st || estado).plano || {}).saidas) || {};
  }
  function faseDoPlano(st) {
    return str(((((st || estado).plano) || {}).estado || {}).fase);
  }
  function terminal(st, tipo) {
    var M = motor();
    var plano = (st || estado).plano;
    if (!M || !M.estadoEtapa || !plano) { return null; }
    try { return M.estadoEtapa(plano, tipo); } catch (e) { return null; }
  }

  function publicar() {
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("decup",
          { estado: estadoDaEtapa(estado), resumo: resumoDaEtapa(estado) });
      }
    } catch (e) {}
  }
  // O andamento da FILA muda por fora desta etapa (o relógio do modo FILA
  // publica na casca): a cada publicação da linha, a etapa confere a própria
  // foto e só republica quando estado/resumo mudaram DE VERDADE — o mesmo
  // anti-laço do sincronizar das etapas 6/7/8. Assinatura de módulo, única
  // (precedente do assinarMotorUmaVez da etapa 8): o handler é barato e
  // no-op quando nada mudou.
  var _linhaAssinada = false, _sincronizandoComALinha = false;
  function sincronizarComALinha(stCasca) {
    if (_sincronizandoComALinha) { return; }
    var meu = ((stCasca || {}).etapas || {}).decup || {};
    if (str(meu.estado) === estadoDaEtapa(estado) &&
        str(meu.resumo) === resumoDaEtapa(estado)) { return; }
    _sincronizandoComALinha = true;
    try { publicar(); } finally { _sincronizandoComALinha = false; }
  }
  function assinarLinhaUmaVez() {
    if (_linhaAssinada) { return; }
    try {
      if (VIBE.produzir && VIBE.produzir.assinar) {
        VIBE.produzir.assinar(sincronizarComALinha);
        _linhaAssinada = true;
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------- situação
  // Hook da FILA (F5a, anti-briga de fonte única): quando a corrente da FILA
  // AUTOMATIZADA está decupando ESTE projeto (fase movimento/fala do plano
  // dela), a linha deriva «rodando» pela porta única do dono do modo FILA —
  // VIBE.produzirFila.etapaRodando(), que só responde com o plano VIVO
  // (fase não-terminal + heartbeat fresco). Nada aqui guarda uma segunda
  // cópia do plano; quem lê o disco é um módulo só.
  function decupandoNaFila() {
    try {
      if (VIBE.produzirFila && VIBE.produzirFila.etapaRodando) {
        var qual = str(VIBE.produzirFila.etapaRodando());
        return qual === "movimento" || qual === "fala";
      }
    } catch (e) {}
    return false;
  }
  // WP4b-2: material vindo de um acervo já decupado — a etapa 3 é HERDADA
  // (nada se refaz); o retrato vem dos Brutos, a mesma porta das outras etapas
  function acervoHerdado() {
    try {
      var b = VIBE.produzirBrutos;
      if (b && b.acervoDoMaterial) { return b.acervoDoMaterial() || null; }
    } catch (e) {}
    return null;
  }
  function estadoDaEtapa(st) {
    st = st || estado;
    if (st.disparando) { return "rodando"; }
    if (decupandoNaFila()) { return "rodando"; }
    if (!st.plano && acervoHerdado()) { return "verde"; }
    if (!st.plano) { return "aberto"; }
    var fase = faseDoPlano(st);
    if (fase === "erro" || fase === "cancelada") { return "falhou"; }
    if (fase !== "concluida") { return "rodando"; }
    // Concluir o plano não basta: os três terminais são da PRÓPRIA etapa
    // (largada.estadoEtapa). «pulado» não é falha — ele tem ação de saída.
    var mov = terminal(st, "movimento"), fal = terminal(st, "fala");
    var etapas = (st.plano || {}).etapas || {}, prontos = 0, falhas = 0;
    if (etapas.movimento) {
      if (mov && mov.estado === "concluído") { prontos++; }
      else if (mov && mov.estado === "falhou") { falhas++; }
    }
    if (etapas.fala) {
      if (fal && fal.estado === "concluído") { prontos++; }
      else if (fal && fal.estado === "falhou") { falhas++; }
    }
    // Um elo pronto nao fica refem do outro: seus XMLs podem aterrissar e o
    // elo falho permanece como pendencia visivel dentro da etapa.
    if (prontos) { return "verde"; }
    if (falhas) { return "falhou"; }
    return "verde";
  }
  function takesDe(resumo, faixa) {
    var r = (resumo || {})[faixa] || {};
    return Number(r.takes || 0);
  }
  function temResumo(resumo) {
    return !!(resumo && (resumo.ouro || resumo.variacao || resumo.duvida || resumo.lixo));
  }
  function totalDoResumo(resumo, campo) {
    var faixas = ["ouro", "variacao", "duvida", "lixo"], total = 0;
    for (var i = 0; i < faixas.length; i++) {
      total += Number(((resumo || {})[faixas[i]] || {})[campo] || 0);
    }
    return total;
  }
  function trechosDoResumo(resumo, fala) {
    var n = totalDoResumo(resumo, "takes");
    if (fala) { return n + (n === 1 ? " trecho de fala" : " trechos de fala"); }
    return n + (n === 1 ? " trecho de movimento" : " trechos de movimento");
  }
  function minutosDoResumo(resumo) {
    return totalDoResumo(resumo, "min").toFixed(1).replace(".", ",") + " min";
  }
  function categoriaDoResumo(resumo, chave, um, muitos) {
    var n = takesDe(resumo, chave);
    return n + " " + (n === 1 ? um : muitos);
  }
  function resumoCompleto(resumo, fala) {
    var total = totalDoResumo(resumo, "takes");
    var partes = [fala
      ? (total + (total === 1 ? " trecho de fala" : " trechos de fala"))
      : (total + (total === 1 ? " trecho" : " trechos"))];
    partes[0] += estado.sequencias.length ? " na sequência" : " preparados";
    partes.push(minutosDoResumo(resumo));
    partes.push(categoriaDoResumo(resumo, "ouro", "ouro", "ouro"));
    if (takesDe(resumo, "variacao")) {
      partes.push(categoriaDoResumo(resumo, "variacao", "variação", "variações"));
    }
    if (takesDe(resumo, "duvida")) {
      partes.push(categoriaDoResumo(resumo, "duvida", "dúvida", "dúvidas"));
    }
    if (takesDe(resumo, "lixo")) {
      partes.push(categoriaDoResumo(resumo, "lixo", "lixo", "lixo"));
    }
    return partes.join(" · ");
  }
  function resumoDaEtapa(st) {
    st = st || estado;
    if (estadoDaEtapa(st) !== "verde") { return ""; }
    var herdado = !st.plano ? acervoHerdado() : null;
    if (herdado) {
      return "herdada do acervo «" + str(herdado.nome) + "» · " + (Number(herdado.takes) || 0) + " takes";
    }
    var s = saidasDoPlano(st), partes = [];
    if (temResumo(s.resumo_movimento)) {
      partes.push(trechosDoResumo(s.resumo_movimento, false));
    }
    if (temResumo(s.resumo_fala)) {
      partes.push(trechosDoResumo(s.resumo_fala, true));
    }
    return partes.join(" · ");
  }

  // ------------------------------------------------------------- o lote e a cobertura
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
  function estadoDosBrutos() {
    try {
      if (VIBE.produzirBrutos && VIBE.produzirBrutos.dados) {
        return VIBE.produzirBrutos.dados() || null;
      }
    } catch (e) {}
    return null;
  }
  function estadoDosProxies() {
    try {
      if (VIBE.produzirProxies && VIBE.produzirProxies.dados) {
        return VIBE.produzirProxies.dados() || null;
      }
    } catch (e) {}
    return null;
  }

  function pastaAtualDosBrutos() {
    var b = estadoDosBrutos();
    try {
      if (VIBE.produzirBrutos && VIBE.produzirBrutos.materialAtual) {
        return str(VIBE.produzirBrutos.materialAtual(b));
      }
    } catch (e0) {}
    if (!b) { return ""; }
    if (b.plano && str(b.plano.destino)) { return str(b.plano.destino); }
    return str(b.pasta);
  }
  function pertenceAoMaterialAtual(caminho) {
    var atual = pastaAtualDosBrutos();
    if (!atual) { return true; }
    try {
      if (VIBE.produzirBrutos && VIBE.produzirBrutos.ehMaterialAtual) {
        return VIBE.produzirBrutos.ehMaterialAtual(caminho, estadoDosBrutos()) === true;
      }
    } catch (e) {}
    return chaveDe(atual) === chaveDe(caminho);
  }
  // O material fica no DESTINO do plano (no cartão os originais já foram
  // copiados pra lá; na pasta destino == origem — largada.js:198).
  function pastaDoMaterial() {
    var atual = pastaAtualDosBrutos();
    if (atual) { return atual; }
    if (estado.plano && str(estado.plano.destino)) { return str(estado.plano.destino); }
    return str((estado.lote || {}).destino) || str(estado.material);
  }
  // Quem vai ser analisado: o lote da etapa 1, já no lugar em que ele mora.
  function arquivosDoLote() {
    var b = estadoDosBrutos(), out = [], k, i;
    if (b && b.plano) {
      var mapa = b.plano.mapa || {};
      for (k in mapa) {
        if (own(mapa, k) && str(mapa[k])) { out.push(str(mapa[k])); }
      }
      if (out.length) { return out; }
      return (b.plano.selecao || []).slice();
    }
    var M = motor();
    if (b && b.lista && b.lista.length && M && M.arquivosMarcados) {
      var marcados = M.arquivosMarcados(b.lista, b.sel || { marcados: {}, ancora: -1 });
      for (i = 0; i < marcados.length; i++) { out.push(str(marcados[i].caminho)); }
      if (out.length) { return out; }
    }
    // reload sem a etapa 1 na tela: a cobertura da etapa 2 é a leitura REAL do
    // disco daquela pasta (o mesmo material, contado por quem já o varreu)
    var p = estadoDosProxies();
    if (p && p.scan && (p.scan.originais || []).length) {
      return (p.scan.originais || []).slice();
    }
    if (estado.plano) { return (estado.plano.selecao || []).slice(); }
    return [];
  }
  // §3.4: movimento sem proxy o motor recusa. wp9: quando a etapa 2 ainda
  // não varreu, ignorância NÃO é «pronto» — o dono da etapa 2 é acordado pra
  // olhar o disco e, até a leitura voltar, o movimento não é dado como
  // liberado (antes o lote disparava sem pergunta e voltava com menos takes).
  // O veredito é o do CARD (situacao === "verde"), que já desconta o take só
  // de fala; a conta crua fica só de reserva pra um dono sem essa porta.
  function temProxiesProntos() {
    var P = VIBE.produzirProxies || null;
    var p = estadoDosProxies();
    if (!P || !p) { return true; }
    if (!p.scan) {
      try { if (typeof P.garantirConferencia === "function") { P.garantirConferencia(); } } catch (e) {}
      return false;
    }
    if (typeof P.situacao === "function") { return P.situacao(p) === "verde"; }
    var pares = (p.scan.pares || []).length, sem = (p.scan.sem_par || []).length;
    if (!pares && !sem) { return false; }
    return sem === 0;
  }
  function proxyParesDoLote(arquivos) {
    try {
      if (VIBE.produzirProxies && VIBE.produzirProxies.paresPara) {
        return VIBE.produzirProxies.paresPara(arquivos || []);
      }
    } catch (e) {}
    return [];
  }
  function narrativaDisponivel() {
    try {
      if (VIBE.largadaUI && VIBE.largadaUI.narrativaDisponivelAgora) {
        return VIBE.largadaUI.narrativaDisponivelAgora();
      }
    } catch (e) {}
    return undefined;
  }
  function nomeDaBin() {
    var p = estado.plano;
    if (p && (p.nomeBin || p.nomeLote)) { return str(p.nomeBin || p.nomeLote); }
    var b = estadoDosBrutos();
    if (b && b.plano) { return str(b.plano.nomeBin || b.plano.nomeLote); }
    return nomeDaPasta(pastaDoMaterial()) || "BRUTOS";
  }

  // ------------------------------------------------------------- memória (§4.2)
  // Contrato mem.produzir = { brutos: {...}, proxies: {...}, decupagem: {...} }.
  // Esta etapa grava SÓ a chave dela, e só o que não dá pra redescobrir: a
  // resposta da pergunta (a etapa 6 herda), a marcação de fala, o lote desta
  // rodada e as sequências já importadas (importar de novo criaria duplicatas).
  // Progresso, takes e resumo NUNCA são gravados: eles são relidos do plano.
  function lembrar() {
    try {
      var p = ponte();
      if (!p || !p.salvarMemoria) { return; }
      p.salvarMemoria({ produzir: { decupagem: {
        conteudo: conteudoAtual(estado),
        material: str(estado.material || pastaDoMaterial()),
        temFala: estado.temFala,
        modoFala: estado.comoFala === "apontar" ? "selecao"
          : (estado.comoFala === "auto" ? "auto" : ""),
        arquivos: estado.arquivosFala.slice(),
        confirmado: !!estado.confirmado,
        lote: estado.lote ? {
          destino: str(estado.lote.destino),
          idLote: str(estado.lote.idLote),
          caminhoPlano: str(estado.lote.caminhoPlano)
        } : null,
        sequencias: estado.sequencias.slice(),
        referencias: estado.sequenciaRefs.slice()
      } } });
    } catch (e) {}
  }
  function relembrar() {
    var meu = memProduzir().decupagem || {};
    var antigo = str(meu.conteudo);
    if (str(meu.material)) { estado.material = str(meu.material); }
    if (antigo === "fala" || antigo === "movimento" || antigo === "ambos") {
      estado.conteudo = antigo;
      estado.temFala = antigo !== "movimento";
    } else if (meu.temFala === true || meu.temFala === false) {
      estado.temFala = meu.temFala;
      estado.conteudo = meu.temFala ? "ambos" : "movimento";
    }
    if (str(meu.modoFala) === "selecao") { estado.comoFala = "apontar"; }
    else if (str(meu.modoFala) === "auto") { estado.comoFala = "auto"; }
    if (meu.arquivos instanceof Array) { estado.arquivosFala = meu.arquivos.slice(); }
    estado.confirmado = !!meu.confirmado;
    if (meu.sequencias instanceof Array) { estado.sequencias = meu.sequencias.slice(); }
    if (meu.referencias instanceof Array) { estado.sequenciaRefs = meu.referencias.slice(); }
    if (meu.lote && str(meu.lote.destino)) {
      estado.lote = {
        destino: str(meu.lote.destino), idLote: str(meu.lote.idLote),
        caminhoPlano: str(meu.lote.caminhoPlano)
      };
      if (!estado.material) { estado.material = str(meu.lote.destino); }
    }
  }

  function adotarDecupagemConcluidaDoMaterial() {
    if (estado.lote || estado.plano || estado.confirmado || str(estado.conteudo) ||
        estado.sequencias.length) { return false; }
    var material = pastaDoMaterial(), c = correnteDaPonte(), plano = null;
    if (!material || !c || !c.encontrarDecupagem) { return false; }
    try { plano = c.encontrarDecupagem(material); } catch (e) { plano = null; }
    if (!plano) { return false; }
    var etapas = plano.etapas || {}, fala = plano.fala || {};
    estado.material = str(plano.destino || material);
    estado.plano = plano;
    estado.lote = { destino: str(plano.destino || material),
      idLote: str(plano.idLote), caminhoPlano: str(plano.caminhoPlano) };
    estado.conteudo = etapas.movimento && etapas.fala ? "ambos"
      : (etapas.fala ? "fala" : "movimento");
    estado.temFala = !!etapas.fala;
    estado.comoFala = etapas.fala
      ? (str(fala.modo) === "selecao" ? "apontar" : "auto") : "";
    estado.arquivosFala = fala.arquivos instanceof Array ? fala.arquivos.slice() : [];
    estado.confirmado = true;
    // IDs pertencem ao projeto anterior, mas os nomes da aterrissagem permitem
    // reconciliar primeiro: se O3 ja veio na copia, nao a duplica; se faltar,
    // o fluxo existente limpa os nomes stale e importa o XML uma unica vez.
    var nomesAnteriores = plano.aterrissagem && plano.aterrissagem.resultado &&
      plano.aterrissagem.resultado.nomesXml;
    estado.sequencias = nomesAnteriores instanceof Array ? nomesAnteriores.slice() : [];
    estado.sequenciaRefs = [];
    lembrar();
    return true;
  }

  function sincronizarMaterialAtual() {
    var atual = pastaAtualDosBrutos();
    if (!atual) { return false; }
    var vinculado = str(estado.material) ||
      str((estado.plano || {}).destino) || str((estado.lote || {}).destino);
    if (!vinculado) {
      estado.material = atual;
      lembrar();
      return false;
    }
    if (pertenceAoMaterialAtual(vinculado)) {
      estado.material = atual;
      return false;
    }

    pararRelogio();
    estado = estadoInicial();
    estado.material = atual;
    lembrar();
    return true;
  }

  function materialMudou(atual) {
    if (!_iniciado) { return dados(); }
    atual = str(atual);
    if (!atual) {
      if (!estado.material && !estado.plano && !estado.lote) { return dados(); }
      pararRelogio();
      estado = estadoInicial();
      lembrar();
      publicar();
      return dados();
    }
    if (sincronizarMaterialAtual()) { publicar(); }
    return dados();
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
  // O progresso mora no plano em disco: o maestro roda destacado, com o painel
  // fechado se for o caso. Aqui é só releitura.
  function atualizarDoDisco() {
    var c = correnteDaPonte();
    if (!c || !c.ler || !(estado.plano || estado.lote)) { return dados(); }
    var novo = null;
    try { novo = c.ler(estado.lote || estado.plano); } catch (e) { novo = null; }
    if (novo) { estado.plano = novo; }
    if (estadoDaEtapa(estado) !== "rodando") {
      estado.cancelando = false;
      pararRelogio();
    }
    publicar();
    if (estadoDaEtapa(estado) === "verde") { importarDecupados(); }
    return dados();
  }

  // ------------------------------------------------------------- o plano da etapa
  function arquivosFalaDoLote() {
    // o que foi marcado continua valendo mesmo que a lista do lote mude de
    // ordem; a interseção é por caminho, sem diferenciar maiúsculas
    var lote = {}, out = [], i, lista = arquivosDoLote();
    for (i = 0; i < lista.length; i++) { lote[chaveDe(lista[i])] = true; }
    for (i = 0; i < estado.arquivosFala.length; i++) {
      if (!lista.length || lote[chaveDe(estado.arquivosFala[i])]) {
        out.push(str(estado.arquivosFala[i]));
      }
    }
    return out;
  }
  // O que a etapa entrega pro motor: o MESMO formulário que a largada monta,
  // com as etapas das outras fases desligadas. A etapa 3 é dona da marcação e
  // de mais nada — não copia, não gera proxy.
  function formDoPlano() {
    var arquivos = arquivosDoLote();
    var fala = arquivosFalaDoLote();
    var comFala = querFala(estado);
    var comMovimento = querMovimento(estado);
    var pasta = pastaDoMaterial();
    var b = estadoDosBrutos() || {};
    var base = str((b.plano && (b.plano.nomeBin || b.plano.nomeLote)) || b.nomeLote) ||
      nomeDaPasta(pasta) || "Lote";
    return {
      modo: "pasta",
      origem: pasta,
      destino: pasta,
      idLote: "",
      nomeLote: base + " · decupagem",
      nomeBin: base,
      nomesEmUso: [],
      selecao: arquivos,
      selecionados: arquivos.length,
      bytes: 0,
      etapas: { backup: false, proxies: false, movimento: comMovimento, fala: comFala },
      falaModo: estado.comoFala === "apontar" ? "selecao" : "todos",
      falaArquivos: fala,
      falaSelecionados: fala.length,
      proxyPares: comMovimento ? proxyParesDoLote(arquivos) : [],
      temProxiesProntos: comMovimento ? temProxiesProntos() : true,
      narrativaDisponivel: comFala ? narrativaDisponivel() : undefined,
      criadoEm: new Date().toISOString()
    };
  }
  // A recusa é a MESMA do motor (largada.validar): a tela não inventa regra
  // nem repete frase — mostra a primeira pendência, como o botão da Preparar.
  function faltaParaDisparar() {
    var M = motor();
    if (!M || !M.validar) { return ""; }
    if (!arquivosDoLote().length) {
      return "Ainda não sei quais arquivos são deste lote.";
    }
    var faltas = [];
    try { faltas = M.validar(formDoPlano()) || []; } catch (e) { faltas = []; }
    return faltas.length ? faltas[0] : "";
  }

  function disparar() {
    var M = motor(), c = correnteDaPonte();
    // Um disparo por vez (o padrão da F4.1). Sem esta guarda, dois cliques na
    // mesma tick criam DOIS planos com idLote diferente sobre os mesmos
    // arquivos — e como o lote desta etapa não entra no armário v4.correntes
    // (de propósito), o primeiro deles vira um trabalho órfão que ninguém mais
    // vê nem cancela.
    if (estado.disparando) { return Promise.resolve(null); }
    if (faltaParaDisparar()) { publicar(); return Promise.resolve(null); }
    if (!c || !c.disparar || !M || !M.montarPlano) {
      estado.erro = "Não consegui falar com o motor da decupagem agora.";
      publicar();
      return Promise.resolve(null);
    }
    estado.disparando = true;
    estado.erro = "";
    estado.confirmado = true;
    var plano;
    try {
      plano = M.montarPlano(formDoPlano());
    } catch (eP) {
      estado.disparando = false;
      estado.confirmado = false;
      estado.erro = str((eP && eP.message) || eP);
      publicar();
      return Promise.resolve(null);
    }
    publicar();
    return Promise.resolve(c.disparar(plano)).then(function (caminho) {
      if (!plano.caminhoPlano) { plano.caminhoPlano = str(caminho); }
      estado.plano = plano;
      // Este lote é da ETAPA 3: ele NÃO entra no armário v4.correntes — lá
      // moram os lotes de material, que a etapa 1 adota e a Preparar antiga
      // aterrissa. Misturar os dois faria a etapa 1 exibir a decupagem como se
      // fosse o lote dela, e a Preparar importaria os XMLs duas vezes.
      estado.lote = { destino: str(plano.destino), idLote: str(plano.idLote),
        caminhoPlano: str(plano.caminhoPlano) };
      estado.sequencias = [];
      estado.sequenciaRefs = [];
      estado.disparando = false;
      publicar();
      lembrar();
      acompanhar();
      return plano;
    }, function (e) {
      estado.disparando = false;
      estado.confirmado = false;
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  // «tentar de novo» = retomar o MESMO plano (a mesma porta da F4.1). O
  // pipeline reaproveita o que já analisou (cache por fonte): o que ficou
  // pronto não é refeito, e o que faltou entra de novo.
  function tentarDeNovo() {
    var c = correnteDaPonte();
    if (!c || !c.retomar || !estado.plano) { return Promise.resolve(null); }
    estado.erro = "";
    publicar();
    return Promise.resolve(c.retomar(estado.lote || estado.plano)).then(function () {
      atualizarDoDisco();
      acompanhar();
      return dados();
    }, function (e) {
      estado.erro = str((e && e.message) || e);
      // A recusa tambem pode significar que outra tentativa ja atualizou o
      // lote. Releia antes de pintar a resposta para nao congelar a foto velha.
      atualizarDoDisco();
      acompanhar();
      return null;
    });
  }

  // A ação que o próprio motor sugere quando o movimento foi pulado por ser
  // fala (largada.estadoEtapa.acao). A porta já existe e monta o plano dela.
  function analisarNasFalas() {
    var c = correnteDaPonte();
    if (!c || !c.movimentoNasFalas || !estado.plano) { return Promise.resolve(null); }
    estado.erro = "";
    publicar();
    return Promise.resolve(c.movimentoNasFalas(estado.plano)).then(function (novo) {
      if (novo) {
        estado.plano = novo;
        estado.lote = { destino: str(novo.destino), idLote: str(novo.idLote),
          caminhoPlano: str(novo.caminhoPlano) };
        estado.sequencias = [];
        estado.sequenciaRefs = [];
        lembrar();
      }
      publicar();
      acompanhar();
      return dados();
    }, function (e) {
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  // ------------------------------------------------------------- P13
  function xmlsDoPlano(st) {
    var x = saidasDoPlano(st).xmls;
    return x instanceof Array ? x : [];
  }
  // Sem o nome que o host devolveu, o nome do arquivo é o melhor palpite
  // HONESTO — é o mesmo que o relatório da Preparar faz (largada.js:487).
  function nomesDosXmls(xmls) {
    var out = [], i;
    for (i = 0; i < xmls.length; i++) {
      out.push(str(xmls[i]).replace(/\\/g, "/").split("/").pop().replace(/\.xml$/i, ""));
    }
    return out;
  }
  // B12: a corrente isolada desta etapa deixa o manifesto na pasta do lote,
  // mas não o registra no projeto (sem Resumo/Ideia headless, essa é a tarefa
  // da aterrissagem). Importar só o XML fazia a linha dizer «6 takes ouro» e o
  // Resumo enxergar zero. Este é o mesmo registro enxuto da aterrissagem da FILA.
  function registrarDecupagens() {
    var plano = estado.plano || {}, xmls = ((plano.saidas || {}).xmls) || [];
    var dec = {}, tem = false, i, man, base, patch, nome, p;
    for (i = 0; i < xmls.length; i++) {
      man = str(xmls[i]).replace(/\\/g, "/").replace(/\.xml$/i, "_manifest.json");
      base = man.split("/").pop();
      if (/^DECUPADO_FALA_manifest\.json$/i.test(base)) { dec.fala = man; }
      else if (/^MOVIMENTO_FALA_manifest\.json$/i.test(base)) { dec.movimento_fala = man; }
      else { dec.movimento = man; }
      tem = true;
    }
    if (!tem) { return false; }
    patch = { decupagens: dec };
    nome = str(plano.nomeBin || plano.nomeLote || "Lote");
    if (dec.movimento) {
      patch.acervos = {};
      patch.acervos[nome] = dec.movimento;
    } else if (dec.movimento_fala) {
      patch.acervos = {};
      patch.acervos[nome] = dec.movimento_fala;
    }
    try {
      p = ponte();
      if (!p || !p.salvarMemoria) { return false; }
      p.salvarMemoria(patch);
      return true;
    } catch (e) {
      estado.erro = "Não consegui ligar estes takes ao Resumo. Salve o projeto e reabra esta etapa.";
      return false;
    }
  }

  function referenciaDaSequencia(nome) {
    nome = str(nome);
    for (var i = 0; i < estado.sequenciaRefs.length; i++) {
      var ref = estado.sequenciaRefs[i] || {};
      if (str(ref.nome) === nome && str(ref.id)) {
        return { nome: nome, id: str(ref.id) };
      }
    }
    return null;
  }

  function classificarAlvoNoProjeto(info, nome) {
    var seqs = info && info.seqs;
    if (!(seqs instanceof Array)) { return { estado: "inconclusivo" }; }
    var ref = null, ids = {}, i;
    for (i = 0; i < seqs.length; i++) {
      var seq = seqs[i] || {};
      var nomeSeq = str(seq.nome || seq.name);
      var id = str(seq.id || seq.sequenceId);
      if (!nomeSeq || !id || ids[id]) { return { estado: "inconclusivo" }; }
      ids[id] = true;
      if (nomeSeq !== str(nome)) { continue; }
      if (ref) { return { estado: "inconclusivo" }; }
      ref = { nome: str(nome), id: id };
    }
    return ref ? { estado: "presente", ref: ref } : { estado: "ausente" };
  }

  function referenciasNoProjeto(info, nomes) {
    var seqs = (info && info.seqs) || [], refs = [], usados = {}, ids = {}, i, j;
    for (i = 0; i < (nomes || []).length; i++) {
      var nome = str(nomes[i]), achou = null;
      for (j = 0; j < seqs.length; j++) {
        var seq = seqs[j] || {};
        if (str(seq.nome || seq.name) !== nome || usados[j]) { continue; }
        achou = { nome: nome, id: str(seq.id || seq.sequenceId) };
        usados[j] = true;
        break;
      }
      if (achou) {
        if (!achou.id || ids[achou.id]) { return null; }
        ids[achou.id] = true;
        refs.push(achou);
      }
    }
    return refs;
  }

  function projetoDaImportacao() {
    try {
      return str(VIBE.estado && VIBE.estado.projetoAtual && VIBE.estado.projetoAtual());
    } catch (e) { return ""; }
  }

  function chaveDosXmls(xmls) {
    var out = [], i;
    for (i = 0; i < (xmls || []).length; i++) { out.push(chaveDe(xmls[i])); }
    return out.join("\n");
  }

  function contextoDaImportacao(xmls) {
    var lote = estado.lote || null;
    var plano = estado.plano || null;
    return {
      geracao: ++_geracaoImportacao,
      estado: estado,
      projeto: projetoDaImportacao(),
      lote: lote,
      plano: plano,
      idLote: str((lote || {}).idLote || (plano || {}).idLote),
      destino: str((lote || {}).destino || (plano || {}).destino),
      caminhoPlano: str((lote || {}).caminhoPlano || (plano || {}).caminhoPlano),
      material: str(estado.material),
      xmls: chaveDosXmls(xmls)
    };
  }

  function contextoDaImportacaoAindaAtual(contexto) {
    if (!contexto || contexto.geracao !== _geracaoImportacao) { return false; }
    var lote = estado.lote || null;
    var plano = estado.plano || null;
    return contexto.estado === estado && contexto.projeto === projetoDaImportacao() &&
      contexto.lote === lote && contexto.plano === plano &&
      contexto.idLote === str((lote || {}).idLote || (plano || {}).idLote) &&
      contexto.destino === str((lote || {}).destino || (plano || {}).destino) &&
      contexto.caminhoPlano === str((lote || {}).caminhoPlano || (plano || {}).caminhoPlano) &&
      contexto.material === str(estado.material) &&
      contexto.xmls === chaveDosXmls(xmlsDoPlano(estado));
  }

  function iniciarFlagImportando(contexto) {
    contexto.estado.importando = true;
    _donoImportando = contexto;
  }

  function encerrarFlagImportando(contexto) {
    var donoAtual = _donoImportando;
    if (donoAtual === contexto) {
      contexto.estado.importando = false;
      _donoImportando = null;
      return;
    }
    if (!donoAtual || donoAtual.estado !== contexto.estado) {
      contexto.estado.importando = false;
    }
  }

  function concluirAterrissagem(refs, contexto) {
    var nomes = [], i;
    for (i = 0; i < refs.length; i++) { nomes.push(str(refs[i].nome)); }
    var aterrissagem = { estado: "concluida", resultado: {
      xmls: refs.length, nomesXml: nomes
    } };
    var jaConcluida = str(((estado.plano || {}).aterrissagem || {}).estado) === "concluida";
    var c = correnteDaPonte();
    function concluir() {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
      estado.sequenciaRefs = refs.slice();
      if (estado.plano) { estado.plano.aterrissagem = aterrissagem; }
      lembrar();
      publicar();
      return true;
    }
    if (jaConcluida || !c || !c.marcarAterrissagem) { return Promise.resolve(concluir()); }
    return Promise.resolve(c.marcarAterrissagem(estado.lote || estado.plano, aterrissagem))
      .then(concluir, concluir);
  }

  function reconciliarSequencias(contexto) {
    if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(null); }
    var nomes = estado.sequencias.slice();
    var p = ponte();
    if (!nomes.length || !p || !p.listarSeqs) { return Promise.resolve(null); }

    function conferir() {
      return Promise.resolve(p.listarSeqs()).then(function (info) {
        if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
        if (!info || !(info.seqs instanceof Array)) { return null; }
        var refs = referenciasNoProjeto(info, nomes);
        if (refs === null) { return null; }
        if (refs.length === nomes.length) { return { ok: true, refs: refs }; }
        return { ok: false, ausentes: refs.length === 0 };
      });
    }
    var porta = VIBE.portao && VIBE.portao.insistir;
    var tentativa = porta ? porta(function () {}, conferir, [150, 300, 500]) : conferir();
    return Promise.resolve(tentativa).then(function (r) {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
      if (!r) { return null; }
      if (!r.ok) { return r.ausentes ? false : null; }
      return concluirAterrissagem(r.refs, contexto);
    }, function () { return null; });
  }

  function reatarProxiesDepoisDaImportacao(contexto) {
    if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(null); }
    var p = VIBE.produzirProxies;
    var d = null;
    try { d = p && p.dados ? p.dados() : null; } catch (eDados) { d = null; }
    if (!p || !p.conferir || !d || !str(d.material)) { return Promise.resolve(null); }

    function falhou() {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
      toast("a sequência entrou, mas não consegui reconferir o vínculo de proxy. " +
        "Confira de novo na etapa Proxies.");
      return null;
    }
    try {
      return Promise.resolve(p.conferir()).then(function (r) {
        return contextoDaImportacaoAindaAtual(contexto) ? (r || null) : null;
      }, falhou);
    } catch (e) {
      return Promise.resolve(falhou());
    }
  }

  // Os decupados entram no projeto SEM ativar sequência nenhuma (importarXmls
  // usa ativar=0): quem está montando não é interrompido. Abrir é gesto do
  // editor, no botão com nome.
  function importarDecupados(contextoRecebido) {
    if (contextoRecebido && !contextoDaImportacaoAindaAtual(contextoRecebido)) {
      return Promise.resolve(dados());
    }
    // O registro também roda no reload, quando sequencias já impede uma nova
    // importação: assim a correção recupera projetos atingidos pelo B12.
    registrarDecupagens();
    if (estado.importando) { return Promise.resolve(dados()); }
    var xmls = xmlsDoPlano(estado);
    var contexto = contextoRecebido || contextoDaImportacao(xmls);
    if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(dados()); }
    function importarXmlsAusentes() {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(dados()); }
      if (!xmls.length) { return Promise.resolve(dados()); }
      var c = correnteDaPonte();
      if (!c || !c.importarXmls) { return Promise.resolve(dados()); }
      iniciarFlagImportando(contexto);
      publicar();
      return Promise.resolve(c.importarXmls(xmls, nomeDaBin())).then(function (r) {
        var atual = contextoDaImportacaoAindaAtual(contexto);
        encerrarFlagImportando(contexto);
        if (!atual) { return dados(); }
        var nomes = (r && r.nomes) || [];
        estado.sequencias = nomes.length ? nomes.slice() : nomesDosXmls(xmls);
        lembrar();
        return reconciliarSequencias(contexto).then(function (ok) {
          if (!contextoDaImportacaoAindaAtual(contexto) || !ok) { return null; }
          return reatarProxiesDepoisDaImportacao(contexto);
        }).then(function () {
          if (!contextoDaImportacaoAindaAtual(contexto)) { return dados(); }
          publicar();
          return dados();
        });
      }, function (e) {
        var atual = contextoDaImportacaoAindaAtual(contexto);
        encerrarFlagImportando(contexto);
        if (!atual) { return dados(); }
        estado.erro = str((e && e.message) || e);
        publicar();
        return dados();
      });
    }
    if (estado.sequencias.length) {
      return reconciliarSequencias(contexto).then(function (ok) {
        if (!contextoDaImportacaoAindaAtual(contexto)) { return dados(); }
        if (ok !== false) { return dados(); }
        estado.sequencias = [];
        estado.sequenciaRefs = [];
        lembrar();
        return importarXmlsAusentes();
      });
    }
    return importarXmlsAusentes();
  }
  function abrirSequencia(nome) {
    var p = ponte();
    if (!p || !p.ativarSeq || !p.listarSeqs || !str(nome)) { return Promise.resolve(null); }
    nome = str(nome);
    var contexto = contextoDaImportacao(xmlsDoPlano(estado));

    function falhar(e, mensagem) {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
      estado.erro = str(mensagem || (e && e.message) || e) || "não consegui abrir a sequência.";
      publicar();
      return null;
    }
    function listarAlvo() {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(null); }
      var consulta = null;
      try { consulta = p.listarSeqs(); }
      catch (eListar) { return Promise.resolve({ estado: "inconclusivo", erro: eListar }); }
      return Promise.resolve(consulta).then(function (info) {
        if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
        return classificarAlvoNoProjeto(info, nome);
      }, function (eListar) {
        return contextoDaImportacaoAindaAtual(contexto)
          ? { estado: "inconclusivo", erro: eListar } : null;
      });
    }
    function recuperar() {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(null); }
      var recuperacao = null;
      try { recuperacao = importarDecupados(contexto); }
      catch (eImportar) { return falhar(eImportar); }
      return Promise.resolve(recuperacao).then(function () {
        if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
        return listarAlvo().then(function (alvo) {
          if (!contextoDaImportacaoAindaAtual(contexto) || !alvo) { return null; }
          if (alvo.estado !== "presente") {
            return falhar(null, "A sequência não apareceu de forma única no projeto depois da importação.");
          }
          var ativacao = null;
          try { ativacao = p.ativarSeq(alvo.ref); }
          catch (eAtivar) { ativacao = Promise.reject(eAtivar); }
          return Promise.resolve(ativacao).then(function (r) {
            if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
            estado.erro = "";
            publicar();
            return r;
          }, function (eAbrir) {
            return contextoDaImportacaoAindaAtual(contexto) ? falhar(eAbrir) : null;
          });
        });
      }, function (eRecuperar) {
        return contextoDaImportacaoAindaAtual(contexto) ? falhar(eRecuperar) : null;
      });
    }
    function ativarPresente(ref) {
      if (!contextoDaImportacaoAindaAtual(contexto)) { return Promise.resolve(null); }
      var ativacao = null;
      try { ativacao = p.ativarSeq(ref); }
      catch (eAtivar) { ativacao = Promise.reject(eAtivar); }
      return Promise.resolve(ativacao).then(function (r) {
        if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
        return r;
      }, function (eAtivar) {
        if (!contextoDaImportacaoAindaAtual(contexto)) { return null; }
        return listarAlvo().then(function (corrida) {
          if (!contextoDaImportacaoAindaAtual(contexto) || !corrida) { return null; }
          if (corrida.estado === "ausente") { return recuperar(); }
          return falhar(eAtivar, corrida.mensagem);
        });
      });
    }
    return listarAlvo().then(function (alvo) {
      if (!contextoDaImportacaoAindaAtual(contexto) || !alvo) { return null; }
      if (alvo.estado === "presente") { return ativarPresente(alvo.ref); }
      if (alvo.estado === "ausente") { return recuperar(); }
      return falhar(alvo.erro, alvo.mensagem ||
        "Não consegui confirmar de forma segura se a sequência existe no projeto.");
    });
  }

  // ------------------------------------------------------------- janelas do sistema
  // O MESMO mecanismo do resto da casa (largada-ui.js:181, fala-ui.js:137): a
  // janela nativa abre em mosaico, com as miniaturas do próprio sistema, e faz
  // multisseleção. É onde se vê quem é fala.
  function escolherArquivosNativos(titulo, atual, aoEscolher, aoFalhar) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.multiple = true;
    inp.accept = "video/*,audio/*,.mov,.mp4,.m4v,.mts,.m2ts,.mxf,.avi,.mkv," +
      ".mp3,.wav,.m4a,.aac,.flac,.ogg,.MOV,.MP4,.MTS";
    inp.style.display = "none";
    try { if (atual) { inp.setAttribute("nwworkingdir", atual); } } catch (e) {}
    inp.addEventListener("change", function () {
      var arquivos = inp.files || [];
      if (!arquivos.length) { return aoFalhar("Nenhum arquivo foi selecionado."); }
      var caminhos = [], semCaminho = 0;
      for (var i = 0; i < arquivos.length; i++) {
        // sem o path o arquivo é inútil pra nós: não dá pra analisar
        if (!arquivos[i].path) { semCaminho++; continue; }
        caminhos.push(str(arquivos[i].path));
      }
      if (!caminhos.length) {
        return aoFalhar("Não consegui ler o caminho dos arquivos escolhidos (" +
          semCaminho + "). Aponte de novo pela pasta do material.");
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

  // ------------------------------------------------------------- ações
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    assinarLinhaUmaVez();
    relembrar();
    adotarDecupagemConcluidaDoMaterial();
    if (estado.lote) {
      var c = correnteDaPonte();
      if (c && c.ler) {
        // MESMA regra do atualizarDoDisco: leitura que falha PRESERVA o que se
        // sabia. Zerar aqui rebaixaria uma etapa verde a «pronto pra disparar»
        // só porque o plano ficou ilegível por um instante — e o próximo clique
        // abriria um segundo lote sobre o mesmo material.
        var lido = null;
        try { lido = c.ler(estado.lote); } catch (e) { lido = null; }
        if (lido) { estado.plano = lido; }
      }
    }
    sincronizarMaterialAtual();
    publicar();
    acompanhar();
    if (estadoDaEtapa(estado) === "verde") {
      var p = importarDecupados();
      if (p && p["catch"]) { p["catch"](function () {}); }
    }
    return dados();
  }
  function parar() { pararRelogio(); }

  function responder(id, configOnly) {
    var alvo = str(id);
    // Os dois ids antigos continuam aceitos para memórias/automação de versões
    // anteriores, mas a tela nova só oferece os três conteúdos explícitos.
    if (alvo === "sim") { alvo = "ambos"; }
    if (alvo === "nao") { alvo = "movimento"; }
    if (alvo !== "fala" && alvo !== "movimento" && alvo !== "ambos") {
      return Promise.resolve(dados());
    }
    estado.conteudo = alvo;
    estado.temFala = alvo !== "movimento";
    estado.erro = "";
    if (alvo === "movimento") {
      estado.comoFala = "";
      estado.arquivosFala = [];
      publicar();
      lembrar();
      // spec §2.6: a etapa 6 herda o «não» — ninguém responde duas vezes
      toast("A etapa 6 · Fala já nasce desligada — ninguém responde a mesma coisa duas vezes.",
        "ok");
      return configOnly === true ? Promise.resolve(dados()) : disparar();
    }
    publicar();
    lembrar();
    return Promise.resolve(dados());
  }

  function escolherComo(id, configOnly) {
    var alvo = str(id);
    if (alvo === "apontar") {
      estado.comoFala = "apontar";
      estado.erro = "";
      publicar();
      lembrar();
      apontarNoExplorer();
      return Promise.resolve(dados());
    }
    if (alvo === "auto") {
      estado.comoFala = "auto";
      estado.arquivosFala = [];
      estado.erro = "";
      publicar();
      lembrar();
      toast("Detecção automática ligada — demora mais e pode incluir música ou ruído.",
        "info");
      return configOnly === true ? Promise.resolve(dados()) : disparar();
    }
    return Promise.resolve(dados());
  }

  function apontarNoExplorer() {
    escolherArquivosNativos("Selecione os takes que têm fala", pastaDoMaterial(),
      function (caminhos) { marcarFalas(caminhos); },
      function (motivo) { estado.erro = motivo; publicar(); });
    return dados();
  }

  // A volta do Explorer NÃO dispara nada: ela só enche a lista de confirmação.
  function marcarFalas(caminhos) {
    var vistos = {}, i;
    for (i = 0; i < estado.arquivosFala.length; i++) {
      vistos[chaveDe(estado.arquivosFala[i])] = true;
    }
    for (i = 0; i < (caminhos || []).length; i++) {
      var k = chaveDe(caminhos[i]);
      if (!k || vistos[k]) { continue; }
      vistos[k] = true;
      estado.arquivosFala.push(str(caminhos[i]));
    }
    estado.comoFala = "apontar";
    estado.confirmado = false;
    estado.erro = "";
    publicar();
    lembrar();
    return dados();
  }

  function tirar(caminho) {
    var alvo = chaveDe(caminho), restantes = [], i;
    for (i = 0; i < estado.arquivosFala.length; i++) {
      if (chaveDe(estado.arquivosFala[i]) !== alvo) { restantes.push(estado.arquivosFala[i]); }
    }
    estado.arquivosFala = restantes;
    publicar();
    lembrar();
    return dados();
  }

  // R12: o take volta pro pool de movimento no CONTRATO do plano (fala.arquivos
  // é quem separa os dois lados) — mas só na próxima rodada. Nada do que já foi
  // decupado muda, e o rótulo diz isso.
  function mudarDeLado(caminho) {
    var nome = nomeDe(caminho);
    tirar(caminho);
    toast(nome + " volta pro movimento — vale pra próxima rodada, " +
      "o que já foi decupado não muda.", "info");
    return dados();
  }

  function confirmar() { return disparar(); }

  // O maestro desta etapa aceita cancelamento cooperativo pelo próprio plano.
  function cancelarDecupagem() {
    var c = correnteDaPonte();
    var ref = estado.lote || estado.plano;
    if (estado.cancelando || !ref || !c || !c.cancelar) {
      return Promise.resolve(dados());
    }
    estado.cancelando = true;
    estado.erro = "";
    publicar();
    return Promise.resolve(c.cancelar(ref)).then(function () {
      toast("Cancelamento pedido — os resultados já concluídos continuam salvos.", "info");
      return dados();
    }, function (e) {
      estado.cancelando = false;
      estado.erro = str((e && e.message) || e) || "Não consegui cancelar a decupagem.";
      publicar();
      return dados();
    });
  }

  function iniciarInstalacaoNarrativa() {
    try {
      if (VIBE.componentesRemotos && VIBE.componentesRemotos.buscar) {
        return VIBE.componentesRemotos.buscar("narrativa-runtime");
      }
    } catch (e) {}
    estado.erro = "Não consegui iniciar a instalação da Narrativa agora.";
    publicar();
    return false;
  }

  function trocar() {
    estado.conteudo = "";
    estado.temFala = null;
    estado.comoFala = "";
    estado.confirmado = false;
    estado.erro = "";
    publicar();
    lembrar();
    return dados();
  }

  // Solta o lote que a etapa acompanhava (o trabalho em disco continua onde
  // está — nada é apagado): é o gesto explícito que libera um disparo novo.
  function esquecerLote() {
    pararRelogio();
    estado.lote = null;
    estado.plano = null;
    estado.confirmado = false;
    estado.sequencias = [];
    estado.sequenciaRefs = [];
    estado.erro = "";
    publicar();
    lembrar();
    return dados();
  }

  function verTudo() {
    estado.verTodos = !estado.verTodos;
    publicar();
    return dados();
  }

  function abrirNoSistema(caminho) {
    var c = correnteDaPonte();
    if (!c || !c.mostrarNaPasta || !caminho) { return Promise.resolve(false); }
    return Promise.resolve(c.mostrarNaPasta(caminho))["catch"](function () { return false; });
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
    if (!document.getElementById || document.getElementById("pzd-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzd-css";
    s.textContent = [
      ".pzd-pergunta{color:var(--txt-tit);font-size:12.5px;font-weight:750;margin:2px 0 8px;}",
      ".pzd-card{display:flex;align-items:center;gap:10px;width:100%;text-align:left;",
      "  cursor:pointer;padding:10px 11px;margin-bottom:7px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);color:var(--txt);font:inherit;}",
      ".pzd-card:hover{border-color:rgba(var(--rgb-lar),.6);}",
      ".pzd-card-rec{border-color:rgba(var(--rgb-tea),.45);}",
      ".pzd-card-ic{flex:none;font-size:17px;}",
      ".pzd-card-txt{flex:1;min-width:0;}",
      ".pzd-card-txt b{display:block;color:var(--txt-tit);font-size:11.5px;}",
      ".pzd-card-txt small{display:block;color:var(--mut);font-size:10.5px;line-height:1.4;}",
      ".pzd-tag{display:inline-block;margin-left:5px;color:var(--cor-tea);font-size:9.5px;",
      "  font-weight:750;letter-spacing:.03em;}",
      ".pzd-tag-aviso{display:inline-block;margin-left:5px;color:var(--cor-lar2);font-size:9.5px;}",
      ".pzd-acoes{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 7px;}",
      ".pzd-mini{border:1px solid var(--linha2);background:var(--bg-card);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:3px 8px;font:inherit;font-size:10px;cursor:pointer;}",
      ".pzd-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzd-mini[disabled]{opacity:.5;cursor:default;}",
      ".pzd-progresso{display:flex;flex-direction:column;gap:4px;padding:7px 8px;",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);}",
      ".pzd-cancelar{align-self:flex-start;}",
      ".pzd-conta{color:var(--txt-tit);font-size:11.5px;font-weight:700;margin:3px 0 5px;}",
      ".pzd-lista{border:1px solid var(--linha2);border-radius:var(--raio-sm);",
      "  background:var(--bg);max-height:190px;overflow:auto;margin-bottom:5px;}",
      ".pzd-item{display:flex;align-items:center;gap:7px;padding:3px 8px;font-size:10.5px;",
      "  border-bottom:1px solid var(--linha2);}",
      ".pzd-item:last-child{border-bottom:none;}",
      ".pzd-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzd-tag-item{flex:none;color:var(--mut);font-size:9.5px;}",
      ".pzd-tag-err{flex:none;color:var(--cor-lar2);font-size:9.5px;}",
      ".pzd-nota{color:var(--mut);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzd-centro{text-align:center;}",
      ".pzd-beco{border:1px solid rgba(var(--rgb-lar),.55);background:rgba(var(--rgb-lar),.07);",
      "  border-radius:var(--raio-sm);padding:8px 9px;margin:5px 0;color:var(--txt);font-size:11px;",
      "  line-height:1.5;}",
      ".pzd-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzd-aviso{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0 5px;}",
      ".pzd-linha-ok{color:var(--txt);font-size:10.5px;line-height:1.5;}",
      ".pzd-linha-aviso{color:var(--cor-lar2);font-size:10.5px;line-height:1.5;}",
      ".pzd-cta{width:100%;margin-top:7px;padding:8px 10px;border-radius:var(--raio-sm);",
      "  border:1px solid rgba(var(--rgb-lar),.75);background:rgba(var(--rgb-lar),.16);",
      "  color:var(--txt-tit);font:inherit;font-size:11.5px;font-weight:750;cursor:pointer;}",
      ".pzd-cta:hover{background:rgba(var(--rgb-lar),.24);}",
      ".pzd-cta[disabled]{opacity:.5;cursor:default;}",
      ".pzd-rodando{color:var(--txt-tit);font-size:11.5px;font-weight:700;margin:3px 0;}",
      ".pzd-cab{display:flex;align-items:center;gap:8px;margin:0 0 7px;}",
      ".pzd-cab-t{flex:1;min-width:0;color:var(--txt-tit);font-size:11.5px;font-weight:700;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  function cartao(icone, titulo, apoio, tag, classeTag, aoClicar, recomendado) {
    var classe = recomendado ? "pzd-card pzd-card-rec" : "pzd-card";
    var b = el("button", classe);
    b.type = "button";
    b.appendChild(el("span", "pzd-card-ic", icone));
    var txt = el("span", "pzd-card-txt");
    var t = el("b", null, titulo);
    if (tag) { t.appendChild(el("span", classeTag || "pzd-tag", tag)); }
    txt.appendChild(t);
    if (apoio) { txt.appendChild(el("small", null, apoio)); }
    b.appendChild(txt);
    b.addEventListener("click", protegido(aoClicar));
    return b;
  }

  function pintarErro(raiz) {
    if (!estado.erro) { return; }
    raiz.appendChild(el("div", "pzd-erro", estado.erro));
  }
  // A recusa do motor aparece onde o CTA está, escrita — nunca um botão que
  // não faz nada e nunca uma frase inventada por esta tela. Quando a linha já
  // está mostrando a MESMA frase como trava da etapa (produzir.js:travaDe), ela
  // não é repetida: o editor leria duas vezes o mesmo motivo.
  function pintarBloqueio(raiz) {
    var falta = faltaParaDisparar();
    if (falta && falta !== _trava) { raiz.appendChild(el("div", "pzd-aviso", falta)); }
    return falta;
  }

  function pintarPergunta(raiz, configOnly) {
    raiz.appendChild(el("div", "pzd-pergunta", PERGUNTA));
    for (var i = 0; i < RESPOSTAS.length; i++) {
      (function (r) {
        raiz.appendChild(cartao(r.icone, r.titulo, r.apoio, "", "", function () {
          return responder(r.id, configOnly);
        }, false));
      })(RESPOSTAS[i]);
    }
  }

  function pintarQuais(raiz, configOnly) {
    raiz.appendChild(el("div", "pzd-pergunta", PERGUNTA_QUAIS));
    for (var i = 0; i < COMOS.length; i++) {
      (function (c) {
        raiz.appendChild(cartao(c.icone, c.titulo, c.apoio, c.tag,
          c.id === "apontar" ? "pzd-tag" : "pzd-tag-aviso", function () {
            return escolherComo(c.id, configOnly);
          }, c.id === "apontar"));
      })(COMOS[i]);
    }
    var acoes = el("div", "pzd-acoes");
    acoes.appendChild(botao("‹ voltar", "pzd-mini", function () { return trocar(); }));
    raiz.appendChild(acoes);
  }

  function linhaDeArquivo(caminho, rotulo, aoClicar, titulo) {
    var linha = el("div", "pzd-item");
    linha.appendChild(el("span", "pzd-nm", nomeDe(caminho)));
    if (rotulo) {
      var b = botao(rotulo, "pzd-mini", aoClicar);
      if (titulo) { b.title = titulo; }
      linha.appendChild(b);
    }
    return linha;
  }

  // A volta do Explorer só CONFIRMA (R3): é esta lista que a etapa verde reabre.
  function pintarConfirmacao(raiz, configOnly) {
    var n = estado.arquivosFala.length;
    var total = arquivosDoLote().length;
    if (!n) {
      raiz.appendChild(el("div", "pzd-nota",
        "Nada voltou do Explorer ainda — marque os takes que têm gente falando."));
      var vazio = el("div", "pzd-acoes");
      vazio.appendChild(botao(ROTULO_MARCAR_MAIS, "pzd-mini", function () {
        return apontarNoExplorer();
      }));
      vazio.appendChild(botao("‹ voltar", "pzd-mini", function () { return trocar(); }));
      raiz.appendChild(vazio);
      return;
    }
    raiz.appendChild(el("div", "pzd-nota",
      n + (n === 1 ? " voltou" : " voltaram") + " do Explorer — confere se é isso mesmo:"));
    var caixa = el("div", "pzd-lista");
    var quantos = estado.verTodos ? n : QUANTOS_NA_LISTA;
    for (var i = 0; i < n && i < quantos; i++) {
      (function (caminho) {
        caixa.appendChild(linhaDeArquivo(caminho, "tirar", function () {
          return tirar(caminho);
        }, ""));
      })(estado.arquivosFala[i]);
    }
    raiz.appendChild(caixa);
    var acoes = el("div", "pzd-acoes");
    acoes.appendChild(botao(ROTULO_MARCAR_MAIS, "pzd-mini", function () {
      return apontarNoExplorer();
    }));
    if (n > QUANTOS_NA_LISTA) {
      acoes.appendChild(botao(estado.verTodos ? "▴ mostrar menos" : ("▾ ver os " + n),
        "pzd-mini", function () { return verTudo(); }));
    }
    raiz.appendChild(acoes);
    if (querMovimento(estado)) {
      raiz.appendChild(el("div", "pzd-nota", "estes " + n +
        " saem do movimento e vão pra transcrição; os outros " +
        Math.max(0, total - n) + " seguem como movimento"));
    } else {
      raiz.appendChild(el("div", "pzd-nota", "estes " + n +
        " vão pra transcrição · o movimento fica desligado"));
    }
    if (configOnly === true) {
      raiz.appendChild(el("div", "pzd-nota",
        "seleção guardada — a fila executa tudo somente no botão final."));
    } else {
      var falta = pintarBloqueio(raiz);
      var cta = botao("Confirmar — " + n + " takes de fala ✓",
        "pzd-cta pz-executa", function () { return confirmar(); });
      if (falta || estado.disparando) { cta.disabled = true; }
      raiz.appendChild(cta);
    }
  }

  // O lote desta etapa existe na memória, mas o plano dele não pôde ser lido.
  // Não é «nada foi feito»: é «não sei dizer agora». Oferecer o CTA de novo
  // abriria um segundo lote sobre o mesmo material, então o que aparece aqui
  // são as duas saídas honestas — e trocar de lote é gesto explícito.
  function pintarSemLeitura(raiz) {
    raiz.appendChild(el("div", "pzd-beco",
      "Esta decupagem já foi disparada neste material, mas não consegui ler o " +
      "andamento dela agora."));
    var acoes = el("div", "pzd-acoes");
    acoes.appendChild(botao("conferir de novo", "pzd-mini", function () {
      return atualizarDoDisco();
    }));
    acoes.appendChild(botao("começar uma decupagem nova", "pzd-mini", function () {
      return esquecerLote();
    }));
    raiz.appendChild(acoes);
  }

  // Respondeu, mas o disparo não aconteceu (ou a etapa foi reaberta antes de
  // rodar): o CTA fica aqui, com o motivo escrito quando o motor recusa.
  function pintarPronto(raiz, configOnly) {
    var escolhido = conteudoAtual(estado);
    var cab = el("div", "pzd-cab");
    cab.appendChild(el("span", "pzd-cab-t",
      escolhido === "fala" ? "🎙 só fala" :
        (escolhido === "ambos" ? "🎙 movimento + fala" : "🎬 só movimento")));
    cab.appendChild(botao("trocar", "pzd-mini", function () { return trocar(); }));
    raiz.appendChild(cab);
    if (configOnly === true) {
      raiz.appendChild(el("div", "pzd-nota",
        "escolha guardada — a fila executa tudo somente no botão final."));
      return;
    }
    var falta = pintarBloqueio(raiz);
    // o rótulo diz o que VAI acontecer: com fala marcada a transcrição entra
    // junto, e prometer só o movimento seria mentira
    var rotulo = escolhido === "fala" ? "Decupar só a fala ›" :
      (escolhido === "ambos" ? "Decupar movimento e fala ›" : "Decupar o movimento ›");
    var cta = botao(rotulo, "pzd-cta pz-executa", function () { return disparar(); });
    if (falta || estado.disparando) { cta.disabled = true; }
    raiz.appendChild(cta);
  }

  function contarItens(st) {
    var itens = (((st || estado).plano || {}).estado || {}).itens || [];
    var conta = { prontos: 0, erro: 0, aguardando: 0, total: itens.length };
    for (var i = 0; i < itens.length; i++) {
      var e = str(itens[i].estado);
      if (e === "erro") { conta.erro++; }
      else if (e === "aguardando") { conta.aguardando++; }
      else { conta.prontos++; }
    }
    return conta;
  }

  function pintarRodando(raiz) {
    var M = motor();
    var pr = M && M.progressoDoPlano ? M.progressoDoPlano(estado.plano || {}) : null;
    var progresso = el("div", "pzd-progresso");
    if (!pr) {
      progresso.appendChild(el("div", "pzd-rodando", "⟳ decupando…"));
    } else {
      progresso.appendChild(el("div", "pzd-rodando", "⟳ " + pr.rotulo));
      if (pr.total) {
        progresso.appendChild(el("div", "pzd-nota", pr.feito + " de " + pr.total));
      }
    }
    var itens = pr && pr.itens ? pr.itens : [];
    if (itens.length) {
      var caixa = el("div", "pzd-lista");
      var quantos = estado.verTodos ? itens.length : QUANTOS_NA_LISTA;
      for (var i = 0; i < itens.length && i < quantos; i++) {
        var linha = el("div", "pzd-item");
        linha.appendChild(el("span", "pzd-nm", itens[i].nome));
        linha.appendChild(el("span",
          str(itens[i].estado) === "erro" ? "pzd-tag-err" : "pzd-tag-item",
          ROTULO_ITEM[str(itens[i].estado)] || str(itens[i].estado)));
        caixa.appendChild(linha);
      }
      progresso.appendChild(caixa);
      if (itens.length > QUANTOS_NA_LISTA) {
        var acoes = el("div", "pzd-acoes");
        acoes.appendChild(botao(estado.verTodos ? "▴ mostrar menos"
          : ("▾ ver os " + itens.length), "pzd-mini", function () { return verTudo(); }));
        progresso.appendChild(acoes);
      }
    }
    var fala = ((estado.plano || {}).fala || {}).arquivos || [];
    if (((estado.plano || {}).etapas || {}).fala) {
      progresso.appendChild(el("div", "pzd-nota", fala.length
        ? ("🎙 Fala · " + fala.length + " arquivos marcados")
        : "🎙 Fala · todos os arquivos"));
    }
    progresso.appendChild(el("div", "pzd-nota",
      "dá pra fechar o painel e o Premiere: o trabalho continua sozinho."));
    var cancelar = botao(estado.cancelando ? "Cancelando…" : "Cancelar decupagem",
      "pzd-mini pzd-cancelar", cancelarDecupagem);
    cancelar.disabled = estado.cancelando;
    progresso.appendChild(cancelar);
    raiz.appendChild(progresso);
  }

  function pintarFalha(raiz) {
    var c = contarItens(estado);
    var beco = el("div", "pzd-beco");
    if (c.erro) {
      beco.appendChild(el("div", null, "⚠ " + c.erro +
        (c.erro === 1 ? " arquivo falhou" : " arquivos falharam")));
      beco.appendChild(el("div", "pzd-nota", "os outros " + c.prontos +
        (c.prontos === 1 ? " seguiu" : " seguiram") +
        (c.aguardando ? (" · " + c.aguardando + " ficaram sem rodar") : " normalmente")));
    } else {
      var causa = str(((estado.plano || {}).estado || {}).erro);
      var mov = terminal(estado, "movimento");
      beco.appendChild(el("div", null, "⚠ A decupagem não terminou."));
      if (causa || (mov && mov.causa)) {
        beco.appendChild(el("div", "pzd-nota", causa || mov.causa));
      }
    }
    var quantos = c.erro + c.aguardando;
    beco.appendChild(el("div", "pzd-acoes")).appendChild(
      botao(quantos ? ("tentar de novo os " + quantos) : "tentar de novo",
        "pzd-mini pz-executa", function () { return tentarDeNovo(); }));
    beco.appendChild(el("div", "pzd-nota",
      "o que já ficou pronto não é refeito — ele volta do que já foi analisado."));
    raiz.appendChild(beco);
  }

  // P13 — a sequência de decupados acessível DENTRO da etapa. Uma abre direto;
  // várias viram lista, porque um botão só teria de adivinhar qual.
  function pintarSequencias(raiz) {
    if (estado.importando) {
      raiz.appendChild(el("div", "pzd-nota",
        "trazendo os decupados pro projeto (sem tirar você do que está fazendo)…"));
      return;
    }
    var n = estado.sequencias.length;
    if (!n) { return; }
    if (n === 1) {
      var acoes = el("div", "pzd-acoes");
      acoes.appendChild(botao("Abrir a sequência de decupados", "pzd-mini", function () {
        return abrirSequencia(estado.sequencias[0]);
      }));
      raiz.appendChild(acoes);
      raiz.appendChild(el("div", "pzd-nota", "«" + estado.sequencias[0] +
        "» já está no projeto — abrir é você que decide."));
      return;
    }
    raiz.appendChild(el("div", "pzd-nota",
      n + " sequências de decupados entraram no projeto:"));
    var caixa = el("div", "pzd-lista");
    for (var i = 0; i < n; i++) {
      (function (nome) {
        var linha = el("div", "pzd-item");
        linha.appendChild(el("span", "pzd-nm", nome));
        linha.appendChild(botao("abrir", "pzd-mini", function () {
          return abrirSequencia(nome);
        }));
        caixa.appendChild(linha);
      })(estado.sequencias[i]);
    }
    raiz.appendChild(caixa);
  }

  function pintarRelatorio(raiz) {
    var M = motor();
    if (!M || !M.linhasRelatorio || !estado.plano) { return; }
    var linhas = [];
    try { linhas = M.linhasRelatorio(estado.plano) || []; } catch (e) { linhas = []; }
    for (var i = 0; i < linhas.length; i++) {
      raiz.appendChild(el("div",
        linhas[i].tom === "ok" ? "pzd-linha-ok" : "pzd-linha-aviso", linhas[i].texto));
    }
  }

  function pintarPendenciaFala(raiz) {
    var fal = terminal(estado, "fala");
    if (!fal || fal.estado !== "falhou") { return; }
    var beco = el("div", "pzd-beco");
    beco.appendChild(el("div", null, "Fala pendente — o movimento já está pronto."));
    if (fal.causa) { beco.appendChild(el("div", "pzd-nota", fal.causa)); }
    beco.appendChild(el("div", "pzd-nota",
      "Instale a Narrativa e tente só a fala; o movimento não será refeito."));
    var acoes = el("div", "pzd-acoes");
    acoes.appendChild(botao("Instalar Narrativa", "pzd-mini", function () {
      return iniciarInstalacaoNarrativa();
    }));
    acoes.appendChild(botao("Tentar só a fala", "pzd-mini", function () {
      return tentarDeNovo();
    }));
    beco.appendChild(acoes);
    raiz.appendChild(beco);
  }

  // R3: a etapa verde reabre no OBJETO dela — a MARCAÇÃO dos takes.
  function pintarVerde(raiz) {
    var s = saidasDoPlano(estado);
    var mov = s.resumo_movimento || {}, fal = s.resumo_fala || {};
    if (temResumo(mov)) {
      raiz.appendChild(el("div", "pzd-conta", resumoCompleto(mov, false)));
    }
    if (temResumo(fal)) {
      raiz.appendChild(el("div", "pzd-conta", "🎙 " + resumoCompleto(fal, true)));
    }
    pintarSequencias(raiz);
    pintarPendenciaFala(raiz);

    if (!querFala(estado)) {
      raiz.appendChild(el("div", "pzd-nota",
        "você escolheu só movimento nesta rodada."));
      var acoes = el("div", "pzd-acoes");
      acoes.appendChild(botao("Rodar só a fala agora", "pzd-mini", function () {
        esquecerLote();
        return responder("fala");
      }));
      raiz.appendChild(acoes);
    } else {
      var lista = estado.arquivosFala;
      raiz.appendChild(el("div", "pzd-nota", lista.length
        ? (querMovimento(estado) ? "takes de fala (saíram do movimento):" : "takes marcados pra fala:")
        : "nenhum take está marcado como fala."));
      if (lista.length) {
        var caixa = el("div", "pzd-lista");
        var quantos = estado.verTodos ? lista.length : QUANTOS_NA_LISTA;
        for (var i = 0; i < lista.length && i < quantos; i++) {
          (function (caminho) {
            caixa.appendChild(linhaDeArquivo(caminho,
              querMovimento(estado) ? "mudar take de lado" : "tirar da fala",
              function () {
                return querMovimento(estado) ? mudarDeLado(caminho) : tirar(caminho);
              }, querMovimento(estado) ? TITULO_LADO : "vale pra próxima rodada"));
          })(lista[i]);
        }
        raiz.appendChild(caixa);
      }
      var acoes2 = el("div", "pzd-acoes");
      acoes2.appendChild(botao(ROTULO_MARCAR_MAIS, "pzd-mini", function () {
        return apontarNoExplorer();
      }));
      raiz.appendChild(acoes2);
      raiz.appendChild(el("div", "pzd-nota", querMovimento(estado) ? AVISO_LADO :
        "tirar da fala vale pra próxima rodada — não refaz o que já foi decupado"));
    }

    // Estado-com-saída: o motivo, o detalhe e o RÓTULO da ação são os do motor
    // (largada.estadoEtapa). Ela aparece nos dois casos em que o motor a
    // oferece: movimento pulado por inteiro E movimento concluído deixando os
    // takes de fala de fora — que é o caso normal do braço recomendado.
    var em = terminal(estado, "movimento");
    if (em && em.acao) {
      var pulados = (saidasDoPlano(estado).movimento_fala_pulados || []).length;
      var beco = el("div", "pzd-beco");
      if (em.causa) { beco.appendChild(el("div", null, em.causa)); }
      if (em.detalhe) { beco.appendChild(el("div", "pzd-nota", em.detalhe)); }
      // com arquivos de fala pulados a porta é a do plano deles; sem eles, o
      // que o motor oferece é rodar o movimento de novo neste mesmo lote
      beco.appendChild(el("div", "pzd-acoes")).appendChild(
        botao(em.acao, "pzd-mini", function () {
          return pulados ? analisarNasFalas() : tentarDeNovo();
        }));
      raiz.appendChild(beco);
    }
    var ef = terminal(estado, "fala");
    if (!((em && em.estado === "falhou") || (ef && ef.estado === "falhou"))) {
      pintarRelatorio(raiz);
    }
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js), que passa a
  // situação da linha e o estado dela.
  function corpo(sit, st, opcoes) {
    var configOnly = !!(opcoes && opcoes.configOnly === true);
    sincronizarMaterialAtual();
    injetarCss();
    _trava = "";
    if (str(sit) === "travado" && VIBE.produzir && VIBE.produzir.travaDe) {
      try { _trava = str(VIBE.produzir.travaDe("decup", st)); } catch (eT) { _trava = ""; }
    }
    var raiz = el("div", "pzd");
    if (!arquivosDoLote().length && !estado.plano) {
      raiz.appendChild(el("div", "pzd-nota",
        "Assim que os brutos entrarem, eu decupo este material aqui."));
      raiz.appendChild(el("div", "pzd-nota",
        "é o lote da etapa 1 que diz o que vai ser analisado."));
      return raiz;
    }
    pintarErro(raiz);
    var agora = estadoDaEtapa(estado);
    if (agora === "rodando") { pintarRodando(raiz); return raiz; }
    if (agora === "falhou") { pintarFalha(raiz); pintarRelatorio(raiz); return raiz; }
    if (agora === "verde") { pintarVerde(raiz); return raiz; }
    // lote lembrado + plano ilegível: o CTA não volta (viraria um 2º lote)
    if (!estado.plano && estado.lote && estado.confirmado) {
      pintarSemLeitura(raiz);
      return raiz;
    }
    if (!conteudoAtual(estado)) { pintarPergunta(raiz, configOnly); return raiz; }
    if (querFala(estado) && estado.comoFala === "apontar") {
      pintarConfirmacao(raiz, configOnly);
      return raiz;
    }
    if (querFala(estado) && estado.comoFala !== "auto") {
      pintarQuais(raiz, configOnly);
      return raiz;
    }
    pintarPronto(raiz, configOnly);
    return raiz;
  }

  // O plugue da casca (o mesmo que a F4.1 abriu). A casca hospeda por
  // etapa.id — "decup" (produzir.js:38); "decupagem" é o nome da etapa no
  // contrato da fatia. Os dois apontam pro MESMO objeto: nada duplica estado.
  var plugue = {
    iniciar: iniciar, corpo: corpo, parar: parar, materialMudou: materialMudou
  };
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.decup = plugue;
  VIBE.produzirEtapas.decupagem = plugue;

  VIBE.produzirDecupagem = {
    PERGUNTA: PERGUNTA,
    RESPOSTAS: RESPOSTAS,
    PERGUNTA_QUAIS: PERGUNTA_QUAIS,
    COMOS: COMOS,
    dados: dados,
    iniciar: iniciar,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    precisaDeProxies: function () { return querMovimento(estado); },
    temProxiesProntos: temProxiesProntos,
    responder: responder,
    escolherComo: escolherComo,
    apontarNoExplorer: apontarNoExplorer,
    marcarFalas: marcarFalas,
    tirar: tirar,
    mudarDeLado: mudarDeLado,
    confirmar: confirmar,
    cancelar: cancelarDecupagem,
    trocar: trocar,
    esquecerLote: esquecerLote,
    disparar: disparar,
    tentarDeNovo: tentarDeNovo,
    analisarNasFalas: analisarNasFalas,
    importarDecupados: importarDecupados,
    abrirSequencia: abrirSequencia,
    abrirNoSistema: abrirNoSistema,
    corpo: corpo
  };
})();
