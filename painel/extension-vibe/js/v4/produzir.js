/* DECUPA.VIDEO v4 — produzir.js
   Estado e orquestração da aba «Produzir»: a linha única (Preparar + Montar num
   caminho só) com 8 etapas, o topo fixo da decisão 18 e UM modo só
   (⚡ FILA AUTOMATIZADA — o ✍ Manual saiu no WP5a; as ferramentas dele viraram
   cards hospedados nos grupos da aba Livre).

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §1 (a linha), §2.0 (chip da
   sequência), §3.1 (os 6 estados de uma etapa), §3.4 (dependências) e R13.
   Par estado/render no molde de som.js + som-ui.js: aqui não há DOM nenhum.

   FATIA F3 — FUNDAÇÃO. Só a casca: as etapas existem com nome, número e
   estado, mas o conteúdo real de cada uma chega nas fatias seguintes. Enquanto
   isso a aba inteira vive atrás de uma flag de dev na memória do painel
   (vibe_projeto.json): sem ela a aba é AUSENTE — nenhuma entrada de navegação,
   nenhuma superfície. Não é aba desabilitada; é aba que não existe.

   Quatro regras que este módulo carrega:
     - trocar de modo é gesto explícito no interruptor e mais nada (R13 /
       decisão 27): nenhuma outra função daqui mexe em modo. Com um modo só,
       o interruptor nem nasce e trocarModo vira normalizador;
     - o chip SEGUE COM OS OLHOS (decisões 29 + 31): a linha escuta o mesmo
       sequence-context que o bloco verde do topo do painel e mostra sozinha a
       timeline que o editor abre no Premiere — por evento, nunca por relógio.
       Mas a CANETA (o vínculo salvo em hostBindings.editingTarget) só se move
       por intenção inequívoca: NENHUMA escrita sai de dentro de um evento do
       barramento. Mover a caneta junto com o olho matava a pergunta de
       divergência do painel inteiro e fazia a etapa 4 perder o verde sozinha;
     - a divergência de sequência é resolvida ANTES da ação, pelo hook
       opts.confirmarDivergencia que o sequence-context.js já aceita — o
       modal-emboscada nunca pula no meio do trabalho;
     - a casca não trava etapa por suposição: sem saber o estado real da
       dependência, a etapa segue aberta. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // A aba Produzir nasce LIGADA (ordem do dono, 20/08/2026 — fim da era da
  // chavinha por projeto). O que sobrou é um interruptor de emergência na
  // memória do painel: VIBE.ponte.salvarMemoria({ devProduzir: false })
  // esconde a aba de novo; qualquer outro valor (ou memória vazia) = ligada.
  var CHAVE_FLAG = "devProduzir";

  // As 8 etapas da §1.2 (7 do PRD + Resumo do evento, decisão 26.d).
  // O campo resumo é o objeto de que a etapa é dona — vira a linha-resumo real
  // quando cada fatia F4.x trouxer os números reais.
  var ETAPAS = [
    { id: "brutos", n: 1, nome: "IMPORTAR VÍDEOS",
      resumo: "importa os vídeos que você irá usar com o plugin" },
    { id: "proxies", n: 2, nome: "PROXY", resumo: "os pares original e proxy" },
    { id: "decup", n: 3, nome: "Decupagem", resumo: "a marcação dos takes (movimento × fala)" },
    { id: "musica", n: 4, nome: "Música e batida", resumo: "a grade da música (BPM, drops, régua, escopo)" },
    { id: "estilo", n: 5, nome: "Estilo", resumo: "a receita do corte" },
    { id: "fala", n: 6, nome: "Fala", resumo: "os trechos de fala escolhidos" },
    { id: "resumo", n: 7, nome: "Resumo do evento", resumo: "a interpretação escrita do que aconteceu" },
    { id: "ideia", n: 8, nome: "Gerar ideia", resumo: "a montagem" }
  ];

  // Os 6 estados de uma etapa (§3.1). «verde-reaberto» não é a etapa em branco
  // de novo: é o objeto editável dela (R3).
  var ESTADOS = ["travado", "aberto", "rodando", "falhou", "verde", "verde-reaberto"];

  // WP5a (decisão do dono, 25/08): Produzir é SÓ a Fila. O «✍ Manual» saiu
  // daqui — as ferramentas que moravam nas etapas 4/5/6/7/8 passaram a ser
  // cards hospedados nos grupos da aba Livre, sobre a pool do topo. ETAPAS e
  // ESTADOS continuam sendo o registro da linha (a Fila lê situacao/travaDe
  // por etapa, e a âncora [data-etapa] continua sendo o alvo dos atalhos).
  // Um modo só = nenhum interruptor: produzir-ui.js não pinta o switch com
  // MODOS.length < 2, e trocarModo normaliza qualquer outro valor para «fila».
  var MODOS = [
    { id: "fila", rotulo: "⚡ FILA AUTOMATIZADA", apoio: "em obra" }
  ];

  // §3.4. O motivo é o copy REAL onde ele já existe no motor.
  // Gravação de 25/08: o acervo trazido em Takes deixava 7 e 8 trancadas
  // «esperando a decupagem» — o gate olhava o caminho percorrido, não o que
  // existia. A CAPACIDADE do material (takes decupados? material?) libera
  // antes deste grafo; o grafo só fala quando de fato não há nada.
  var DEPENDENCIAS = {
    proxies: { etapa: "brutos",
      motivo: "ainda não há material neste projeto — importe vídeos (cartão, pasta ou bin) ou traga um acervo na aba Takes" },
    decup: { etapa: "proxies",
      motivo: "A decupagem de movimento precisa de proxies: marque PROXY." },
    resumo: { etapa: "decup",
      motivo: "ainda não há takes decupados neste projeto — decupe o movimento ou traga um acervo pronto (Takes)" },
    ideia: { etapa: "decup",
      motivo: "ainda não há takes decupados neste projeto — decupe o movimento ou traga um acervo pronto (Takes)" }
  };
  // o gesto que resolve cada trava, pintado ao lado da frase pela casca
  var ACOES_TRAVA = {
    proxies: { rotulo: "Importar vídeos", etapa: "brutos" },
    decup: { rotulo: "Abrir PROXY", etapa: "proxies" },
    resumo: { rotulo: "Decupar movimento", etapa: "decup" },
    ideia: { rotulo: "Decupar movimento", etapa: "decup" }
  };

  // ---------------------------------------------------------------- estado
  function estadoInicial() {
    return {
      modo: "fila",          // WP5a: o único modo que existe (R13)
      aberta: "brutos",      // a etapa da vez: a primeira não concluída
      etapas: {},            // id -> { estado: <um dos 6>, resumo: "" } (F4.x preenche)
      fila: {},              // fotografia do modo FILA (F5a): { viva, fase, resumo }
      contexto: null,        // fotografia da sequência ativa (sequence-context.js)
      alvo: null,            // vínculo salvo (project-store.js)
      nossa: false,          // a aberta é uma EDIÇÃO que ESTE painel criou?
      lendo: false,
      erro: ""
    };
  }
  var estado = estadoInicial();
  var ouvintes = [];

  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function str(v) { return v == null ? "" : String(v); }
  function dados() { return copia(estado); }
  function publicar() {
    var foto = dados();
    for (var i = 0; i < ouvintes.length; i++) {
      try { ouvintes[i](foto); } catch (e) {}
    }
  }
  function atualizar(patch) {
    for (var k in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, k)) { estado[k] = patch[k]; }
    }
    publicar();
  }
  function assinar(fn) {
    if (typeof fn === "function") { ouvintes.push(fn); }
    return function () {
      var i = ouvintes.indexOf(fn);
      if (i >= 0) { ouvintes.splice(i, 1); }
    };
  }

  // ---------------------------------------------------------------- flag de dev
  function ligado() {
    var mem = null;
    try {
      mem = (VIBE.ponte && VIBE.ponte.lerMemoria) ? VIBE.ponte.lerMemoria() : null;
    } catch (e) { mem = null; }            // memória ilegível segue o padrão: ligada
    return !mem || mem[CHAVE_FLAG] !== false;
  }

  // ---------------------------------------------------------------- etapas
  function etapaPorId(id) {
    for (var i = 0; i < ETAPAS.length; i++) {
      if (ETAPAS[i].id === id) { return ETAPAS[i]; }
    }
    return null;
  }

  // ---------------------------------------------------------------- capacidade
  function memoriaDoProjeto() {
    try {
      return (VIBE.ponte && VIBE.ponte.lerMemoria ? VIBE.ponte.lerMemoria() : null) || {};
    } catch (e) { return {}; }
  }
  function pastaDoProjeto() {
    try {
      return str(VIBE.ponte && VIBE.ponte.pastaTrabalho ? VIBE.ponte.pastaTrabalho() : "");
    } catch (e) { return ""; }
  }
  // há takes decupados neste projeto? (acervo importado, lote de fila,
  // decupagem manual) — a MESMA fonte que a etapa 8 e a Livre já leem
  function temAcervoDecupado() {
    var mem = memoriaDoProjeto();
    try {
      if (VIBE.ponte && VIBE.ponte.eventosSelecionados) {
        var info = VIBE.ponte.eventosSelecionados(mem, pastaDoProjeto()) || {};
        var lista = (info.todos || []).concat(info.selecionados || []);
        for (var i = 0; i < lista.length; i++) {
          var man = lista[i] && lista[i].man;
          if (man && Array.isArray(man.takes) && man.takes.length) { return true; }
          if (Number(lista[i] && lista[i].takes) > 0) { return true; }
        }
      }
    } catch (e) {}
    return false;
  }
  // há material neste projeto? (brutos confirmados, pasta/bin apontada, acervo
  // registrado ou decupagem ativa)
  function temMaterial(st) {
    var etapas = (st || {}).etapas || {};
    if (str((etapas.brutos || {}).estado) === "verde") { return true; }
    try {
      if (VIBE.produzirBrutos && VIBE.produzirBrutos.materialAtual &&
          str(VIBE.produzirBrutos.materialAtual())) { return true; }
    } catch (e) {}
    var mem = memoriaDoProjeto();
    if (mem.acervos && typeof mem.acervos === "object") {
      for (var k in mem.acervos) {
        if (Object.prototype.hasOwnProperty.call(mem.acervos, k) && mem.acervos[k]) { return true; }
      }
    }
    if (mem.decupagens && str(mem.decupagens.movimento)) { return true; }
    return false;
  }

  // Trava só quando SABEMOS que a dependência não está pronta. Sem registro
  // nenhum da etapa anterior (a casca ainda não leu o projeto), travar seria
  // chute — e chute vira botão cinza sem motivo honesto. E a CAPACIDADE vem
  // antes do caminho: o que já existe no projeto libera a etapa.
  function travaDe(id, st) {
    var dep = DEPENDENCIAS[id];
    if (!dep) { return ""; }
    if (id === "decup" && VIBE.produzirDecupagem &&
        VIBE.produzirDecupagem.precisaDeProxies &&
        !VIBE.produzirDecupagem.precisaDeProxies()) { return ""; }
    if ((id === "resumo" || id === "ideia") && temAcervoDecupado()) { return ""; }
    if (id === "proxies" && temMaterial(st)) { return ""; }
    var etapas = (st || {}).etapas || {};
    var anterior = etapas[dep.etapa];
    if (!anterior || !str(anterior.estado)) { return ""; }
    if (str(anterior.estado) === "verde") { return ""; }
    return dep.motivo;
  }

  // o gesto que resolve a trava (rótulo + etapa a abrir, ou aba a visitar)
  function acaoDaTrava(id, st) {
    if (!travaDe(id, st)) { return null; }
    var a = ACOES_TRAVA[id];
    if (!a) { return null; }
    if ((id === "resumo" || id === "ideia") && !temMaterial(st)) {
      return { rotulo: "Trazer acervo (Takes)", aba: "takes" };
    }
    return { rotulo: a.rotulo, etapa: a.etapa };
  }

  function situacao(id, st) {
    st = st || {};
    if (travaDe(id, st)) { return "travado"; }
    var atual = str(((st.etapas || {})[id] || {}).estado);
    if (atual === "rodando" || atual === "falhou") { return atual; }
    if (atual === "verde") { return str(st.aberta) === id ? "verde-reaberto" : "verde"; }
    return "aberto";
  }

  // A etapa é dona do próprio estado; a linha só hospeda. Cada fatia F4.x chama
  // isto quando o estado REAL da sua etapa muda — é o campo etapas, que
  // nasceu vazio na F3, sendo preenchido por quem sabe a verdade. Fonte única:
  // ninguém guarda um segundo estado da etapa em lugar nenhum.
  // «verde-reaberto» NÃO se grava: ele é derivado por situacao() a partir de
  // «verde» + a etapa estar aberta (R3).
  function marcarEtapa(id, dados) {
    var alvo = str(id);
    if (!etapaPorId(alvo)) { return null; }
    dados = dados || {};
    var etapas = {}, k;
    for (k in estado.etapas) {
      if (Object.prototype.hasOwnProperty.call(estado.etapas, k)) { etapas[k] = estado.etapas[k]; }
    }
    var atual = etapas[alvo] || {};
    var novo = dados.estado === undefined ? str(atual.estado) : str(dados.estado);
    if (novo && ESTADOS.indexOf(novo) < 0) { novo = ""; }
    if (novo === "verde-reaberto") { novo = "verde"; }
    etapas[alvo] = {
      estado: novo,
      resumo: dados.resumo === undefined ? str(atual.resumo) : str(dados.resumo)
    };
    atualizar({ etapas: etapas });
    return etapas[alvo];
  }

  // O plugue de etapa (VIBE.produzirEtapas) tem um hook OPCIONAL: recolher().
  // A casca avisa o dono da etapa que DEIXOU de ser a aberta — tanto ao abrir
  // outra quanto ao colapsar a própria — pra ele soltar o que pendurou (tela
  // profunda aberta, áudio tocando). Sem este aviso, o parar() só chega no
  // desmonte da aba inteira: a tela profunda ficava presa entre as trocas e o
  // som só calava por acidente do DOM. Etapa sem o hook é no-op, e um hook
  // quebrado não pode travar a troca.
  function recolherDona(id) {
    var donos = VIBE.produzirEtapas || {};
    var dono = donos[str(id)];
    if (!dono || typeof dono.recolher !== "function") { return; }
    try { dono.recolher(); } catch (e) {}
  }

  function abrirEtapa(id) {
    var alvo = str(id);
    if (!etapaPorId(alvo)) { return estado.aberta; }
    var anterior = estado.aberta;
    var nova = anterior === alvo ? "" : alvo;
    // o aviso sai ANTES da repintura: assim a única pintura que o assinante vê
    // já é a do estado recolhido, sem um quadro intermediário com a tela
    // profunda da etapa que acabou de sair
    if (anterior && anterior !== nova) { recolherDona(anterior); }
    atualizar({ aberta: nova });
    return estado.aberta;
  }

  // ------------------------------------------------------------- fila (F5a)
  // No molde de marcarEtapa: o DONO do modo FILA (produzir-fila.js) publica
  // aqui a fotografia que a casca precisa — viva (o plano da corrente está
  // vivo: fase não-terminal + heartbeat fresco), fase e resumo. A fonte única
  // continua sendo o plano em disco; isto é só o retrato publicado por quem
  // o lê, exatamente como etapas[id] é o retrato publicado por cada etapa.
  function marcarFila(dados) {
    dados = dados || {};
    var atual = estado.fila || {};
    var novo = {
      viva: dados.viva === undefined ? atual.viva === true : dados.viva === true,
      fase: dados.fase === undefined ? str(atual.fase) : str(dados.fase),
      resumo: dados.resumo === undefined ? str(atual.resumo) : str(dados.resumo)
    };
    atualizar({ fila: novo });
    return novo;
  }

  // R6 (anti-colisão): com a fila VIVA, a linha fica em leitura nos DOIS
  // modos. Devolve o motivo leigo — "" quando nada trava. A copy é a do
  // protótipo (motivoLeitura), e ela NUNCA manda o editor trocar de modo.
  // B1: «viva» inclui a JANELA DO POUSO (a aterrissagem em curso) — sem isso
  // um «Gerar ideia» manual concorreria com o pouso pela mesma letra de irmã.
  function filaTrava() {
    if (!estado.fila || estado.fila.viva !== true) { return ""; }
    if (str(estado.fila.fase) === "aterrissando") {
      return "A fila está aterrissando o resultado no projeto — as etapas ficam em leitura até o pouso terminar.";
    }
    return "A fila está rodando — as etapas ficam em leitura até ela terminar (ou você cancelar).";
  }

  // ---------------------------------------------------------------- modos (R13)
  // O ÚNICO ponto do produto que troca de modo. Nenhum clique dentro de um modo
  // chega aqui: a herança entre Manual e FILA é de ESTADO, nunca de tela.
  // A etapa aberta NÃO atravessa a troca (decisão 30): no modo FILA o corpo
  // real das etapas 4/5/6 é hospedado DENTRO do card da ideia, e os donos
  // reusam um host persistente — deixar a mesma etapa aberta na linha em
  // leitura fazia o nó migrar pra cópia de baixo, desabilitada, exatamente o
  // «ter que scrollar pra configurar» que a decisão 30 existe pra matar.
  // O modo pedido só vale se ele EXISTE em MODOS. Com o Manual fora (WP5a),
  // qualquer valor — "manual", lixo de disco, vazio — vira o primeiro modo
  // declarado, e a linha nunca fica apontando pra um modo sem tela.
  function modoValido(id) {
    var alvo = str(id), i;
    for (i = 0; i < MODOS.length; i++) {
      if (MODOS[i].id === alvo) { return alvo; }
    }
    return MODOS.length ? MODOS[0].id : "fila";
  }
  // Normalização na LEITURA: projetos de antes do WP5a podem trazer
  // «produzir.modo: "manual"» na memória do painel. Sem chave salva, o modo
  // da sessão fica como está — isto normaliza, não zera.
  function modoNaMemoria(projeto) {
    var salvo = "";
    if (projeto && projeto.produzir) { salvo = str(projeto.produzir.modo); }
    return modoValido(salvo || estado.modo);
  }
  function trocarModo(id) {
    var novo = modoValido(id);
    if (novo === estado.modo) { return estado.modo; }
    var saindo = estado.aberta;
    if (saindo) { recolherDona(saindo); }
    atualizar({ modo: novo, aberta: "" });
    return estado.modo;
  }

  // ---------------------------------------------------------------- chip (§2.0)
  function alvoSalvo() {
    try {
      if (VIBE.projectStore && VIBE.projectStore.alvoMontagemAtual) {
        return VIBE.projectStore.alvoMontagemAtual();
      }
    } catch (e) {}
    return null;
  }

  // UMA leitura de disco por aviso do barramento. O evento «contexto» sai a
  // cada fotografar() de QUALQUER aba do painel, e a assinatura daqui é de
  // MÓDULO (nasce no boot e nunca desassina) — cada leitura é síncrona
  // (existsSync + readFileSync + JSON.parse) e o project-store ainda normaliza
  // por cima (deep-merge + migrações + congelamento). Ler três vezes por aviso
  // seria imposto de tela cobrado das outras abas. Então: uma leitura, e dela
  // saem a flag de dev, o vínculo salvo e «esta aberta nasceu aqui?».
  // (Com a aba desligada o custo é o MESMO de antes — ligado() já lia a
  // memória a cada evento; o que mudou foi o caminho ligado, de três pra uma.)
  function projetoAgora() {
    try {
      if (VIBE.projectStore && VIBE.projectStore.lerProjeto) {
        return VIBE.projectStore.lerProjeto() || null;
      }
    } catch (e) {}
    return null;
  }
  // A memória normalizada carrega a memória crua inteira (mesclar copia toda
  // chave), então a flag de dev sai da mesma leitura. Sem project-store,
  // a porta de sempre.
  function ligadoNo(projeto) {
    return projeto ? projeto[CHAVE_FLAG] !== false : ligado();
  }
  function alvoNo(projeto) {
    if (!projeto) { return alvoSalvo(); }
    var alvo = projeto.hostBindings && projeto.hostBindings.editingTarget;
    return alvo && str(alvo.sequenceId) ? copia(alvo) : null;
  }
  // A sequência aberta é uma EDIÇÃO que ESTE painel criou? O sinal já existe e
  // é de OUTRO dono: toda cópia nasce com um binding «realized» no
  // project-store (vincularEditPlanAoHost — o fim de rodarDiretor e a
  // aterrissagem da FILA gravam o mesmo). Nada de campo novo, e nada de
  // adivinhar por nome: o editor pode renomear a cópia quando quiser.
  // O estado importa: um plano sem cópia realizada não pôs sequência nenhuma
  // na tela, então ele não explica a timeline que o editor está vendo.
  function nascidaNo(projeto, id) {
    var alvo = str(id), k;
    var seqs = (projeto && projeto.hostBindings) ? projeto.hostBindings.sequences : null;
    if (!alvo || !seqs) { return false; }
    for (k in seqs) {
      if (!Object.prototype.hasOwnProperty.call(seqs, k)) { continue; }
      if (seqs[k] && str(seqs[k].targetSequenceId) === alvo &&
          str(seqs[k].state) === "realized") { return true; }
    }
    return false;
  }

  // Quase puro: fotografia da sequência + vínculo salvo -> o que o cabeçalho
  // diz. Os argumentos 3 e 4 são as duas leituras que separam os 4 casos da
  // decisão 31 — trabalho em voo e «a aberta nasceu aqui» — e são OPCIONAIS:
  // omitidos, saem do estado da linha, então quem já chamava com dois
  // argumentos (produzir-ui.js, produzir-fila.js, produzir-ideia.js) continua
  // recebendo a verdade sem saber que eles existem.
  //
  // REGRA DURA: só o estado «vazio» sai de "normal". Os três casos de
  // divergência são recados CALMOS, e quem os separa é o campo «divergencia»
  // ("copia" | "gesto" | "voo"). Motivo: a etapa 8 trata qualquer chip com
  // estado != "normal" como pendência VERMELHA com conserto de 1 clique — uma
  // frase de recado viraria bloqueio. O pré-voo dela lê o «divergencia» e
  // mostra esses casos como AVISO, com o apoio junto (itensPreVoo): não trava
  // nada, e também não finge um ✓ verde com o nome da outra timeline.
  function chip(ctx, alvo, voando, nossa) {
    var emVooAgora = voando === undefined ? emVoo() : voando === true;
    if (!ctx || !str(ctx.sequenceID)) {
      return {
        estado: "vazio",
        divergencia: "",
        titulo: "Nenhuma sequência aberta no Premiere.",
        apoio: "abra a timeline que tem seu material e clique aqui",
        saidas: [{ rotulo: "Ler a sequência aberta", acao: "ler" }]
      };
    }
    var ativa = str(ctx.nome || ctx.sequenceName) || "a sequência aberta";
    var idSalvo = alvo ? str(alvo.sequenceId) : "";
    var nomeSalvo = (alvo ? str(alvo.sequenceName) : "") || "a sequência deste projeto";
    var abertaAgora = "🎬 \"" + ativa + "\" · aberta agora";
    if (idSalvo && idSalvo !== str(ctx.sequenceID)) {
      // caso 4 — trabalho em voo. O alvo daquela rodada está congelado desde o
      // disparo: o chip ecoa a timeline aberta e não oferece troca nenhuma.
      // A frase promete SÓ o que o código cumpre: nenhuma promessa de seguir a
      // sequência aberta depois, porque o painel não segue sozinho.
      if (emVooAgora) {
        return {
          estado: "normal",
          divergencia: "voo",
          titulo: abertaAgora,
          apoio: "a rodada em andamento continua na \"" + nomeSalvo +
            "\" — ela não muda de lugar no meio do caminho",
          saidas: []
        };
      }
      // caso 2 — a aberta é a EDIÇÃO que a geração acabou de criar. Não é
      // problema nenhum: é o resultado. Tom calmo, sem ⚠ — e UMA saída, que é
      // a VOLTA: o painel já sabe abrir uma sequência no Premiere
      // (ponte.ativarSeq, o miolo de sequence-context::voltarParaAquela), e
      // voltar não move a caneta, só o olho. Sem esta saída o fluxo mais comum
      // depois de uma rodada virava beco: a fila recusa disparar na cópia e o
      // quadro de cima não tinha nada pra resolver.
      if (nossa === undefined ? estado.nossa === true : nossa === true) {
        return {
          estado: "normal",
          divergencia: "copia",
          titulo: abertaAgora,
          apoio: "sua ideia nasceu aqui · seu projeto continua trabalhando na \"" +
            nomeSalvo + "\", onde moram a batida e as músicas",
          saidas: [
            { rotulo: "voltar para a \"" + nomeSalvo + "\"", acao: "escolher", escolha: "aquela" }
          ]
        };
      }
      // caso 3 — o editor abriu outra timeline na mão. Tom calmo também, com
      // UMA ação explícita: passar a trabalhar nesta (o único gesto que move a
      // caneta, pelo caminho de sempre — salvarEsta, provenance "user").
      // A CONSEQUÊNCIA vai na frase, não num modal depois: o hook é
      // pré-respondido, então não existe segunda chance de avisar. A grade
      // mora na sequência de origem, e a etapa 4 volta pro branco aqui.
      return {
        estado: "normal",
        divergencia: "gesto",
        titulo: abertaAgora,
        apoio: "seu projeto continua trabalhando na \"" + nomeSalvo +
          "\" — passar a trabalhar nesta deixa a batida e as músicas lá, e a etapa " +
          "«4 · Música e batida» começa do branco nesta timeline",
        saidas: [
          { rotulo: "passar a trabalhar na \"" + ativa + "\"", acao: "escolher", escolha: "esta" }
        ]
      };
    }
    // caso 1 — tudo no lugar. Sem vínculo salvo a palavra «vinculada» seria
    // mentira: o vínculo nasce na primeira ação de verdade, não na leitura da
    // tela. E não há saída nenhuma: abrir a outra timeline É o gesto.
    return {
      estado: "normal",
      divergencia: "",
      titulo: abertaAgora + (idSalvo ? ", vinculada" : ""),
      apoio: "mostro a sequência que você abrir no Premiere · suas ideias nascem em " +
        "cópias (\"EDIÇÃO B\", \"C\"…)",
      saidas: []
    };
  }

  // ---------------------------------------------------------------- portas
  // Toda ida ao host tem geração própria. O fotografar do sequence-context tem
  // contador global e REJEITA a leitura superada («A leitura da sequência ficou
  // desatualizada»); essa rejeição chega DEPOIS da leitura boa. Sem este token,
  // a resposta atrasada apagaria um contexto válido e o chip passaria a mentir
  // «Nenhuma sequência aberta no Premiere.» com a timeline aberta na tela.
  var _geracaoSeq = 0;
  function novaGeracaoSeq() { _geracaoSeq++; return _geracaoSeq; }
  function geracaoAtual(g) { return g === _geracaoSeq; }

  // Leitura da sequência ativa: a MESMA fotografia que o resto do painel usa.
  function lerSequencia(acao) {
    var qual = str(acao) || "ler a sequência aberta";
    var geracao = novaGeracaoSeq();
    if (!VIBE.sequenceContext || !VIBE.sequenceContext.fotografar) {
      atualizar({ contexto: null, alvo: alvoSalvo(), lendo: false,
        erro: "Não consegui consultar a sequência ativa." });
      return Promise.resolve(null);
    }
    atualizar({ lendo: true });
    return Promise.resolve(VIBE.sequenceContext.fotografar(qual)).then(function (ctx) {
      if (!geracaoAtual(geracao)) { return ctx || null; }   // resposta superada: cala
      atualizar(fotoDaLinha(ctx));
      return ctx || null;
    }, function (e) {
      if (!geracaoAtual(geracao)) { return null; }
      atualizar({ contexto: null, alvo: alvoSalvo(), nossa: false, lendo: false,
        erro: str(e && e.message) });
      return null;
    });
  }
  // O patch que TODA entrada de contexto aplica — uma fotografia só, com as
  // duas leituras derivadas dela (o vínculo salvo e «esta aberta nasceu
  // aqui?»). Derivar aqui, e não no chip, mantém a leitura de disco por
  // EVENTO em vez de por pintura; e o projeto já lido é reaproveitado, pra
  // não abrir o mesmo arquivo duas vezes no mesmo aviso.
  function fotoDaLinha(ctx, projeto) {
    if (projeto === undefined) { projeto = projetoAgora(); }
    return {
      modo: modoNaMemoria(projeto),
      contexto: ctx || null,
      alvo: alvoNo(projeto),
      nossa: nascidaNo(projeto, ctx && ctx.sequenceID),
      lendo: false,
      erro: ""
    };
  }

  // O Premiere recusa em dois idiomas: o jsx devolve «ERRO não achei a
  // sequência id X» (origem apagada, id órfão) e o barramento lança «O Premiere
  // não abriu a sequência anterior» (host aceitou e não trocou). O primeiro é
  // recado de máquina; na tela ele vira português de gente.
  function recadoDeFalha(e) {
    var cru = str(e && e.message);
    if (!cru || cru.indexOf("ERRO") === 0) {
      return "não consegui abrir essa sequência no Premiere — ela pode ter " +
        "sido apagada ou renomeada. Abra a que você quer usar e eu sigo ela.";
    }
    return cru;
  }

  // Divergência resolvida ANTES: o editor já escolheu no chip, então o hook
  // devolve a escolha pronta e o resolverVinculo não abre modal nenhum
  // (sequence-context.js:293-295 — nenhuma linha dele muda).
  function escolherSequencia(escolha, acao) {
    var decisao = str(escolha) === "esta" ? "esta" : "aquela";
    var qual = str(acao) || "escolher a sequência da montagem";
    // a escolha explícita do editor entra na MESMA fila de gerações: leitura
    // velha que chegar depois dela não sobrescreve o que ele acabou de decidir
    var geracao = novaGeracaoSeq();
    if (!VIBE.sequenceContext || !VIBE.sequenceContext.resolverAcao) {
      return Promise.resolve(null);
    }
    return Promise.resolve(VIBE.sequenceContext.resolverAcao(qual, {
      confirmarDivergencia: function () { return decisao; }
    })).then(function (ctx) {
      // O token protege a FOTOGRAFIA (uma leitura mais nova não pode voltar
      // atrás). O VÍNCULO, não: quem acabou de gravá-lo foi esta ação — e o
      // caminho passa pelo barramento, que bumpa a geração no meio do
      // caminho. Sem esta linha, o chip ficaria mostrando a divergência que o
      // editor acabou de resolver até o próximo foco.
      var projeto = projetoAgora();        // uma leitura só, como no evento
      var patch = { alvo: alvoNo(projeto), lendo: false, erro: "" };
      if (geracaoAtual(geracao)) {
        patch.contexto = ctx || null;
        patch.nossa = nascidaNo(projeto, ctx && ctx.sequenceID);
      }
      atualizar(patch);
      return ctx || null;
    }, function (e) {
      // SEM geracaoAtual aqui, de propósito. O token protege a FOTOGRAFIA, não
      // o recado de erro — e este caminho SEMPRE bumpa a geração antes de a
      // falha chegar (resolverAcao → fotografar → publicar → emitir →
      // noticiaDeSequencia → novaGeracaoSeq). Com o token, toda recusa do
      // Premiere («não achei a sequência», «não abriu a sequência anterior»)
      // era engolida: o editor clicava, nada acontecia, nenhuma mensagem, e o
      // chip seguia na divergência com a fila travada apontando aquele botão.
      atualizar({ erro: recadoDeFalha(e), lendo: false });
      return null;
    });
  }

  // -------------------------------------- o olho que acompanha (decisões 29+31)
  // «quero que o watcher de sequencia e projeto seja dinamico como o
  // selecionado em verde, ele detecta automaticamente ao eu clicar, prefiro
  // assim» (dono, 2026-08-20). O bloco verde do topo do painel não faz polling:
  // ele escuta o sequence-context (nav.js:821-843). A linha escuta o MESMO
  // barramento — nenhum relógio novo entra aqui. E, como o bloco verde, ele só
  // OLHA: exibir não é regravar vínculo (decisão 31).

  // «Em voo» = alguém já está trabalhando numa sequência ESCOLHIDA. A
  // definição da casa é a do gate do disparo (produzir-fila.js: montagem
  // manual viva OU resumo manual vivo OU plano vivo OU a fresta entre o
  // clique em «Disparar» e o plano existir em disco) — perguntar ao dono do
  // modo FILA evita ter aqui uma segunda definição, mais estreita. Sem o
  // módulo carregado, a linha ainda enxerga a montagem manual sozinha.
  function emVoo() {
    if (estado.fila && estado.fila.viva === true) { return true; }
    try {
      if (VIBE.produzirFila && typeof VIBE.produzirFila.trabalhoEmVoo === "function" &&
          VIBE.produzirFila.trabalhoEmVoo() === true) { return true; }
    } catch (e) {}
    try {
      if (VIBE.montagemUI && typeof VIBE.montagemUI.montando === "function") {
        return VIBE.montagemUI.montando() === true;
      }
    } catch (e2) {}
    return false;
  }

  // A porta por onde a notícia da sequência entra na linha. Ela roda com ou sem
  // a aba montada (a assinatura é de MÓDULO, como em som.js:588 e gen.js:1823):
  // tudo o que ela toca é o estado desta linha, e toda ponta de fora passa por
  // guarda. É pública pelo mesmo motivo de marcarEtapa/marcarFila — quem sabe a
  // verdade publica aqui; a casca só hospeda.
  // Decisão 31: daqui NÃO sai escrita nenhuma de vínculo. Nunca.
  function noticiaDeSequencia(evento) {
    if (!evento) { return; }
    var tipo = str(evento.tipo);
    // evento de outro assunto sai ANTES de qualquer leitura: o barramento é
    // compartilhado, e abrir disco pra descartar o aviso é imposto puro
    if (tipo !== "contexto" && tipo !== "projeto-trocando" && tipo !== "projeto-pronto") {
      return;
    }
    var projeto = projetoAgora();          // a ÚNICA leitura deste aviso
    // interruptor de emergência: com a aba AUSENTE o módulo não reage a nada
    // — nada de estado, nada de escrita (não existe aba pra isso alimentar)
    if (!ligadoNo(projeto)) { return; }
    if (tipo !== "contexto") {
      // o projeto novo publica a sequência dele no próximo aviso «contexto»;
      // até lá o chip volta ao neutro em vez de mentir a timeline do anterior
      novaGeracaoSeq();
      atualizar({ contexto: null, alvo: null, nossa: false, lendo: false, erro: "" });
      return;
    }
    // a fotografia publicada é MAIS nova que qualquer leitura nossa em voo:
    // sem este token, a resposta atrasada voltaria atrás no que o editor abriu
    novaGeracaoSeq();
    atualizar(fotoDaLinha(evento.contexto || null, projeto));
  }

  VIBE.produzir = {
    CHAVE_FLAG: CHAVE_FLAG,
    ETAPAS: ETAPAS,
    ESTADOS: ESTADOS,
    MODOS: MODOS,
    ligado: ligado,
    dados: dados,
    assinar: assinar,
    etapaPorId: etapaPorId,
    situacao: situacao,
    travaDe: travaDe,
    acaoDaTrava: acaoDaTrava,
    temAcervoDecupado: temAcervoDecupado,
    temMaterial: temMaterial,
    marcarEtapa: marcarEtapa,
    marcarFila: marcarFila,
    filaTrava: filaTrava,
    abrirEtapa: abrirEtapa,
    trocarModo: trocarModo,
    chip: chip,
    lerSequencia: lerSequencia,
    escolherSequencia: escolherSequencia,
    noticiaDeSequencia: noticiaDeSequencia
  };

  // A assinatura do barramento é ÚNICA e de módulo — o molde de som.js:588 e
  // gen.js:1823, com a mesma guarda. O index4.html carrega o sequence-context.js
  // (linha 36) muito antes desta casca (linha 95), então ela nasce aqui e vive
  // enquanto o painel viver: não há des-assinar, porque não há relógio nem DOM
  // pendurado nela — só o estado desta linha.
  if (VIBE.sequenceContext && VIBE.sequenceContext.assinar) {
    VIBE.sequenceContext.assinar(noticiaDeSequencia);
  }
})();
