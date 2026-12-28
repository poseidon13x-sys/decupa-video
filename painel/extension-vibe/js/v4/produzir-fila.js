/* DECUPA.VIDEO v4 — produzir-fila.js
   Modo ⚡ FILA AUTOMATIZADA da aba «Produzir» (sub-fatias F5a + F5c): as 6
   caixas em CARD-ACORDEÃO (decisão 30: marcar expande a configuração daquele
   item DENTRO do próprio card; desmarcar recolhe), o disparo da corrente
   destacada, o acompanhamento com o painel fechado e a ATERRISSAGEM quando
   ele reabre.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §3.2 (as fases da fila), §3.3
   (herança nos dois sentidos), §3.4 (dependências); decisões 8 («nunca gerar
   às cegas»), 10 (herança de ESTADO, nunca de tela), 26.d (Resumo nasce
   marcado), 27 (cancelar PERMANECE na FILA; nenhum clique troca de modo;
   config INLINE), 30 (checkbox e configuração moram JUNTOS, no mesmo card —
   a mini-config antecipada deixou de ser um bloco separado lá embaixo);
   R6 (nada clicável-mas-inerte) e R13.

   O que este módulo carrega — e o que ele NUNCA faz:
     - o plano é o da porta única (VIBE.largada.montarPlano/validar/
       progressoDoPlano/linhasRelatorio) — os elos headless resumo/ideia
       da F5b leem exatamente estes campos; nada é montado à mão;
     - a corrente é falada SÓ pela ponte (VIBE.ponte.corrente.*): disparar,
       cancelar, ler, marcarAterrissagem, importarPasta/importarXmls. Nenhum
       processo criado aqui, nenhum acesso direto a disco, nenhum segundo motor;
     - os args congelados do elo Gerar ideia usam SOMENTE flags de
       largada.FLAGS_IDEIA (pinadas como subconjunto do disparo Manual do Diretor) — a
       armação e o elo headless nunca podem divergir. --fps-timeline sai da
       fotografia da sequência (decisão 9); --roteiro-fala só com a fala
       ligada e com roteiro pronto; SEM --efeitos-permitidos, SEM --regiao,
       --timeline só entra quando a origem do material é a seleção congelada;
       o --acervo é da corrente, nunca daqui;
     - herança da decisão 10 nos DOIS sentidos e SEM estado duplicado: as
       caixas derivam «herdou/pulará» de VIBE.produzir.situacao() na hora, e
       o plano disparado simplesmente NÃO liga a etapa verde (nada se refaz —
       e no modo cartão o próprio maestro pula por arquivo o que já existe);
     - o lote da fila é REGISTRADO no armário v4.correntes::<projeto> — o
       MESMO da Preparar e da etapa 1 (não existe uma quarta memória): é por
       ele que as etapas 1/2 herdam e que o boot reencontra a fila;
     - o job da fila global é o tipo "producao" (fila.js): sobrevive ao
       reload, e a reconciliação dele é DAQUI, pelo heartbeat do plano —
       heartbeat morto + fase não-terminal = falha honesta com saída
       (retomar), nunca um «rodando» fantasma;
     - a fotografia pro resto do painel é publicada em VIBE.produzir
       (marcarFila) — é ela que liga o filaTrava() do R6. As etapas 3/7/8
       derivam «rodando» daqui pelas portas planoDaFila()/etapaRodando()
       (anti-briga de fonte única: ninguém guarda cópia do plano);
     - F5c, a aterrissagem quando o painel abre: material pela meia-lua das
       portas da corrente (importarPasta → proxies → importarXmls → registrar
       decupagens → marcarAterrissagem, o espelho enxuto do prepAterrissar);
       a IDEIA só depois de conferir a grade REAL (lerGridReal, SPEC §4.4) —
       grade sumida é estado-com-saídas e NADA é plantado; o plantio é a
       porta única VIBE.montagemUI.aterrissarIdeia (o miolo do resultado
       pendente do fluxo), idempotente por plano.aterrissagem; o RITMO nunca
       entra escondido — o relatório oferece «aplicar o ritmo agora», que usa
       o aplicador REAL exportado (VIBE.diretorCriativoUI.aplicarRitmo);
     - decisão 27 até o fim: NENHUM caminho daqui troca de modo, navega de
       aba ou abre outra etapa; o card «Gerar ideia» HOSPEDA os corpos reais
       das etapas 4/5/6 (VIBE.produzirEtapas.*.corpo — host diferente, mesma
       função) dentro dele, inline — e fechar o card devolve a dobra ao dono
       (recolher). Os cards sem configuração (backup/proxies/movimento/
       resumo) expandem com o resumo HONESTO do que vão fazer (herança,
       destino, contagens — derivados das mesmas fontes; nada de card vazio);
       o card «Decupar fala» só ECOA a lista de takes da etapa 3 — a decisão
       de fala da montagem tem UM editor, a dobra do card da ideia (nunca um
       segundo editor do mesmo estado).

   Limites conhecidos, escritos pra ninguém se surpreender (roteiro F5):
     - o painel não participa da trava .lock do vibe_projeto.json — com o
       Premiere aberto durante a fila, um salvar do painel pode perder a
       escrita do acervo fresco (a corrente relata quando isso a afeta);
     - a ideia headless monta sem os gates assíncronos do host — timeline,
       trilha e ducking são conferidos só na aterrissagem/prévia. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // ------------------------------------------------------------------ copy
  var TITULO = "⚡ FILA AUTOMATIZADA";
  var MARQUE = "marque o que a fila faz. O que já está feito ela pula.";
  var HERDOU = "herdou: já feito ✓";
  var PULARA = "pulará — nada se refaz";
  var TOAST_AUTO_MOVIMENTO = "Marquei também «Decupar movimento» — a ideia depende dele.";
  var SUG_TITULO = "a ideia entra na fila — então adiante agora a parte humana, aqui mesmo:";
  var SUG_NOTA = "sem isso a fila nunca gera às cegas: ela para e espera você.";
  var CONFIG_NOTA = "o ajuste é um só — vale para a linha inteira";
  // decisão 30: os resumos honestos dos cards sem configuração
  var CARD_PULARA = "já feito ✓ — a fila pula esta etapa; nada se refaz.";
  var CARD_RESUMO_ONDE = "o texto pronto abre na aba Takes, em «Resumo do evento».";
  // sem lote, o card do backup NÃO reusa a falta do disparo (ela aponta a
  // etapa 1, que fica em leitura — beco): diz o caminho REAL. WP5a: com a fila
  // sendo o único caminho de Produzir, quem traz o material é ESTA caixa —
  // esta frase é o fallback honesto de quando a escolha não abre (R6).
  var CARD_SEM_LOTE = "ainda não há material neste projeto — quem traz o " +
    "material é esta caixa «IMPORTAR VÍDEOS» (cartão, pasta ou bin do " +
    "Premiere), e a escolha não abriu desta vez: feche e abra o painel.";
  var CONFIG_FECHAR = "fechar";
  var CONFIG_QUEBROU = "esta configuração não abriu desta vez; feche e abra o painel.";
  var CTA = "🚀 Disparar a fila";
  var NOTA_LEITURA_ARMADA = "as etapas abaixo ficam em leitura enquanto a fila está armada";
  var TOAST_DISPAROU = "Fila disparada. Pode fechar o painel e o Premiere — ela continua.";
  var CANCELAR = "✕ cancelar";
  var TOAST_CANCELANDO = "Pedi para a fila parar — a etapa atual encerra com segurança.";
  var NOTA_RODANDO = "fechou o painel ou o Premiere? a fila continua. " +
    "ao reabrir, o que ficou pronto entra no projeto sozinho.";
  // wp7b/B2: a sub-linha do DETALHE — o que a régua de cima descartava. O
  // «passe k/N» só existe no backup (copiar+verificar, depois conferir o
  // destino): sem ele a barra parecia voltar do zero no meio do caminho.
  var PASSE = "passe ";
  var TAXA = " MB/s";
  // wp7e/E1+E3 (pedido do dono, 26/08): a lista dos arquivos volta pra dentro
  // da barra de progresso, preenchendo; e o tempo de cada etapa ganha uma
  // moldura, ao lado da duração do material — é a comparação que faz o número
  // dizer «o plugin te adiantou o dia».
  var FAIXA_T = "⏱ Tempo por etapa";
  var LISTA_ROLA = 12;         // acima disso a caixa rola em vez de esticar
  var CANCELADA_T = "Fila cancelada — o que já saiu ficou salvo.";
  var CANCELADA_D = "backup feito é feito, proxy pronto é pronto — nada se refaz";
  var PAROU_EM = "parou em: ";
  var REARMAR = "rearmar a fila";
  var MORTA_T = "A fila parou antes de terminar";
  var MORTA_D = "o computador pode ter desligado ou o processo caiu — o que já saiu ficou salvo.";
  var RETOMAR = "retomar a fila";
  var FALHOU_T = "A fila foi interrompida";
  var CONCLUIDA_T = "✓ fila concluída";
  // wp7c/C4: a fila terminou de verdade, mas um elo pós-análise (resumo/ideia)
  // não entregou. Verde cheio seria mentira; vermelho de fila quebrada seria
  // exagero (o material está no disco) — é aviso, e tem botão.
  var CONCLUIDA_PENDENCIA_T = "✓ fila concluída — com pendência";
  var PEND_FALHOU = ": falhou";
  var REFAZER_RESUMO = "refazer resumo";
  var REFAZER_IDEIA = "refazer ideia";
  // os MESMOS nomes que o relatório do motor (largada.js) dá a estes elos: a
  // linha da pendência substitui a linha do relatório, então tem de falar igual.
  // Fora deste mapa não há pendência com gesto — backup, proxies e as decupagens
  // dependem do manifesto e não se refazem sozinhas por retomada filtrada.
  var ROTULO_PENDENCIA = { resumo: "Resumo do evento", ideia: "Ideia" };
  var REFAZER_PENDENCIA = { resumo: REFAZER_RESUMO, ideia: REFAZER_IDEIA };
  var ARMAR_OUTRA = "armar outra fila";
  var MAIS_NESTE = "fazer mais neste acervo";
  var NOVA_FILA = "nova fila com outro material";
  var ABRIR_PASTA = "📂 abrir a pasta do lote";
  var POUSANDO_T = "aterrissando no projeto…";
  var POUSANDO_D = "importando o material e a ideia — nada entra na sua sequência original.";
  var GRADE_SUMIU_T = "A grade não está mais na régua — a ideia espera; replante em Música e batida.";
  var GRADE_SUMIU_ACAO = "conferir a grade de novo";
  var POUSO_FALHOU_T = "Não consegui colocar o resultado no projeto.";
  var POUSO_FALHOU_ACAO = "Tentar importar novamente";
  var POUSO_PARADO_ACAO = "Importar resultado pronto";
  // A5: a fila parou no meio, mas o que ela já terminou está salvo — e só
  // entra no projeto quando alguém pousa. A descrição é POR RAMO: o mesmo
  // botão faz coisas bem diferentes conforme o quanto a fila chegou a fazer,
  // e prometer decupagem na aba Takes quando não saiu XML nenhum (ou omitir
  // que uma sequência nova vai nascer) seria mentira.
  var POUSO_PARADO_T = "O que a fila já terminou está pronto para entrar no projeto.";
  var POUSO_PARADO_MATERIAL = "os vídeos que já foram processados entram na pasta do " +
    "lote, dentro do projeto.";
  var POUSO_PARADO_TAKES = "a decupagem que saiu antes da parada fica no disco até você " +
    "importar — depois disso ela aparece na aba Takes.";
  var POUSO_PARADO_IDEIA = "a ideia que a fila chegou a montar entra numa CÓPIA nova da " +
    "sua sequência — a sua fica intacta, como sempre.";
  var RITMO_ACAO = "aplicar o ritmo agora";
  var RITMO_NOTA = "se a receita planejou rampas de velocidade, elas entram agora — " +
    "nada é acelerado escondido.";
  var FALHA_HONESTA_JOB = "A fila parou antes de terminar — o computador pode ter " +
    "desligado ou o processo caiu. Retome quando quiser: nada do que ficou pronto se perde.";
  // faltas leigas do gate de armação (molde largada.validar; decisão 8)
  var FALTA_LINHA_OCUPADA = "Uma etapa da linha já está rodando — espere ela " +
    "terminar antes de disparar a fila (nada roda por cima de nada).";
  var FALTA_LOTE = "A fila precisa de material: importe os vídeos em IMPORTAR VÍDEOS (cartão, pasta ou bin) primeiro.";
  // WP4b-2: fila SEM lote — resumo/ideia sobre um acervo existente ou sobre a
  // seleção da timeline não copiam, não geram proxy nem decupam
  var FALTA_FONTE_ACERVO = "Escolha qual acervo existente vai fornecer os vídeos — sem novo lote, é ele que a fila usa.";
  var FALTA_FONTE_SELECAO = "Capture a seleção da timeline antes de disparar a fila.";
  var FALTA_RESUMO_SEM_ACERVO = "O resumo precisa de um acervo: escolha «De um acervo existente» ou desmarque o Resumo do evento.";
  var TOAST_SEM_LOTE = "Sem material nesta fila, a decupagem de movimento sai da armação — resumo e ideia usam o acervo escolhido.";
  var FALTA_NADA = "Nada para fazer: tudo que você marcou já está pronto.";
  // wp9: ignorância não é «pronto» — sem leitura do disco a fila não parte
  var FALTA_CONFERIR_PROXIES = "Ainda não conferi os proxies deste material — abra PROXY para eu olhar o disco antes de decupar o movimento.";
  var SEM_PROXY_ROTULO = "Seguir sem proxy — mais lento e pode pesar";
  var SEM_PROXY_AVISO = "⚠ vai decupar o movimento sem proxy, por decisão sua — mais lento e pode pesar no computador";
  var SEM_PROXY_RODANDO = "decupando o movimento sem proxy, por decisão sua — mais lento";
  var SEM_PROXY_VOLTAR = "voltar a exigir proxy";
  var SEM_PROXY_TOAST = "Combinado: a decupagem de movimento vai rodar sem proxy — mais lento e pode pesar. O relatório vai avisar.";
  // decisão 31: o quadro de cima acompanha a timeline aberta, mas o projeto
  // continua montando na dele. Disparar assim geraria a ideia na timeline
  // errada, sem batida nem estilo — e calado. A falta NOMEIA o botão que está
  // no quadro de cima: mandar «resolva ali» sem dizer o quê era beco, porque
  // a linha fica em leitura neste modo e o editor não tem outro caminho.
  var FALTA_SEQ_OUTRA = "A sequência aberta no Premiere não é a que este projeto está montando.";
  var FALTA_SEQ_ACAO = " No quadro de cima, clique «";
  var FALTA_SEQ_FIM = "» — ou abra a sequência certa no Premiere.";
  // as faltas da ideia apontam as DOBRAS da mini-config logo acima — com a
  // ideia marcada elas estão sempre na tela (nunca «vá a outra tela»)
  // wp5g: quando o material da fila é a seleção da timeline, a fonte da ideia
  // é ela — o card só ECOA (a escolha mora em IMPORTAR VÍDEOS)
  var FONTE_DA_SELECAO = "o material desta fila é a sua seleção na timeline: ";
  var FALTA_GRADE = "Confirme a batida na dobra «música e batida» aqui em cima — é nela que a ideia corta.";
  var FALTA_ESTILO = "Escolha o estilo na dobra «estilo» aqui em cima — a receita do corte é dela.";
  var FALTA_FALA = "Decida a fala na dobra «fala on/off» aqui em cima — ligada ou desligada, a fila espera a resposta.";
  var FALTA_FALA_ADOTADA = "A fala adotada da timeline precisa do Premiere aberto — " +
    "use os trechos transcritos (dobra «fala on/off») ou desligue a fala.";
  var FALTA_FALA_ROTEIRO = "A fala está ligada, mas o roteiro está vazio — monte os trechos na dobra «fala on/off».";
  var FALTA_FALA_ESTOURO = "A fala passa do teto — remova ou encurte um trecho na dobra «fala on/off».";
  // M1: as etapas 7/8 do modo Manual escrevem os MESMOS arquivos que os elos
  // headless (os mesmos arquivos inertes na pasta de trabalho, e o mesmo
  // resumo-evento.json) — nada roda por cima de nada
  var FALTA_MONTANDO = "A montagem da ideia está rodando agora — espere ela terminar: " +
    "a fila escreveria por cima dos mesmos arquivos.";
  var FALTA_RESUMINDO = "O resumo do evento está sendo gerado agora — espere ele terminar: " +
    "a fila escreveria por cima.";
  var FALTA_CHAVE_RESUMO = "Preencha a OPENROUTER_API_KEY em Ajustes antes de " +
    "disparar o Resumo do evento.";
  // B4: o disparo NUNCA parte com uma armação diferente da validada
  var FALTA_CONGELAR = "Não consegui congelar a armação da ideia agora (o roteiro de fala " +
    "não gravou) — nada foi disparado; tente de novo.";
  // motivo de leitura (copy do protótipo; NUNCA manda trocar de tela nem de
  // modo — WP5a: modo é escolha que não existe mais, a fila é o único caminho)
  var LEITURA_RODANDO = "A fila está rodando — as etapas ficam em leitura até ela " +
    "terminar (ou você cancelar).";
  var LEITURA_TERMINOU = "A fila terminou — aqui as etapas ficam em leitura; " +
    "a fila é o único caminho de Produzir, e as ferramentas soltas moram na aba Livre.";
  var LEITURA_ARMANDO = "Aqui as etapas ficam em leitura: você mexe pelas caixas " +
    "de marcar da fila. As ferramentas soltas moram na aba Livre.";
  var BACKUP_PASTA_OFF = "Neste modo nada é copiado — o material já está no computador.";

  // wp5g — a DIREÇÃO da fila (G1/G4): o elenco é só ouro, e completar ou
  // repetir são gestos do editor, nunca da casa. A ORDEM não mora aqui: ela é
  // do snapshot único do Diretor (o card de estilo, dobra «estilo»).
  var DIR_TITULO = "Direção — de onde vêm os takes";
  var DIR_SO_OURO = "só os takes ✦ Ouro entram na montagem.";
  var DIR_COMPLETAR_T = "Se faltar take de ouro, completar com:";
  var DIR_COMPLETAR_NOTA = "nada entra por conta própria — só o que você marcar aqui.";
  var DIR_REPETIR = "pode repetir take quando faltar";
  var DIR_REPETIR_NOTA = "desmarcado, o vão fica vazio e a fila avisa — nada é inventado.";
  // wp5g/G2 — o balanço da ideia no cartão de fila concluída
  var BAL_VAZIO_1 = "faltou 1 vão";
  var BAL_VAZIO_N = "faltaram N vãos";
  var BAL_VAZIO_EXPLICA = " — o material escolhido não tinha take para eles; " +
    "a fila não pôs nada ali, nada foi inventado.";
  var BAL_SOBRA_1 = "sobrou 1 take fora dos cortes";
  var BAL_SOBRA_N = "sobraram N takes fora dos cortes";
  var BAL_COMPLETAR = "completar e refazer a ideia";
  var BAL_COMPLETAR_NOTA = "marque de onde podem vir os takes que faltaram — " +
    "só a ideia roda de novo.";
  var BAL_RESUMIR = "resumir para caber nos cortes";
  var BAL_RESUMIR_NOTA = "o Diretor escolhe quais dos seus takes entram, mantendo a sua ordem.";
  var BAL_ERRO = "não consegui refazer a ideia agora";

  // as 3 superfícies que a fila espelha do modo Manual (host diferente,
  // MESMA função de render — nunca uma segunda implementação)
  var DOBRAS = [
    { k: "musica", rot: "música e batida", titulo: "🎵 4 · Música e batida" },
    { k: "estilo", rot: "estilo", titulo: "🎨 5 · Estilo" },
    { k: "fala", rot: "fala on/off", titulo: "🎙 6 · Fala" }
  ];

  // fase do plano ↔ passo da fila (o denominador é CONGELADO no plano)
  // «retomando» abre a lista (wp7a/A8): quem retomou ainda não voltou a
  // nenhuma etapa — o cabeçalho diz «etapa 1 de N», nunca uma etapa adiantada.
  var ORDEM_FASES = ["retomando", "copiar", "manifesto", "proxies", "movimento",
    "fala", "resumo", "ideia"];
  var FASE_DO_PASSO = { backup: "copiar", proxies: "proxies", movimento: "movimento",
    fala: "fala", resumo: "resumo", ideia: "ideia" };

  // ---------------------------------------------------------------- atalhos
  function str(v) { return v == null ? "" : String(v); }
  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function agora() { return Date.now ? Date.now() : new Date().getTime(); }
  function toast(mensagem, tipo) {
    try {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(mensagem, tipo || "info"); }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- estado
  // Em RAM só a SESSÃO: as caixas marcadas, a dobra aberta e o andamento do
  // pouso. A verdade da fila é o plano em disco (corrente.json) + o armário.
  function estadoInicial() {
    return {
      marcadas: { backup: false, proxies: false, movimento: false, fala: false,
        resumo: false, ideia: false },
      config: "",          // dobra da mini-config aberta ("" | musica|estilo|fala)
      decupHost: "",       // movimento/fala compartilham UM corpo real da etapa 3
      movimentoAuto: false,  // wp5g: o movimento foi PUXADO pela ideia/resumo?
      fonteIdeia: { tipo: "fila_decupagem", acervo: "", timelinePath: "",
        timelineTotal: 0, sequenceId: "", sequenceName: "" },
      fonteCapturando: false,
      fonteErro: "",
      // wp5g: a Direção da fila — as reservas marcadas e o consentimento de
      // repetição. INTENÇÃO do editor (WP6), não um segundo Diretor.
      direcao: { completarCom: {}, repetir: false },
      // wp9: «Seguir sem proxy — avisado». Decisão EXPLÍCITA do editor
      // (só por clique, nunca padrão): libera o movimento sem PROXY, viaja no
      // plano (corrente.py analisa o bruto) e fica avisada aqui e no relatório.
      semProxyAvisado: false,
      disparando: false,
      cancelando: false,
      erro: "",
      lote: null,          // ref {destino, idLote, caminhoPlano, nomeLote}
      plano: null,         // fotografia do plano da FILA lido do disco
      pouso: "",           // F5c: "" | aterrissando | grade-sumiu | falhou
      pousoErro: ""
    };
  }
  var estado = estadoInicial();
  var _iniciado = false, _relogio = null, _pousando = false;
  var _graceAte = 0;             // tolerância pós-disparo até o 1º heartbeat
  var _jobFechado = "", _falhaAvisada = "";
  // F0 (25/09): a aba saiu com um lote RODANDO — o relógio segue em segundo
  // plano espelhando o corrente.json no cartão do rodapé (fila.concluir /
  // falhar), sem tela. _fundoProjeto é o armário do projeto de quando a aba
  // saiu: trocar de projeto encerra o acompanhamento.
  var _emFundo = false, _fundoProjeto = "";

  // ------------------------------------------------------------- as portas
  function ponte() { return VIBE.ponte || null; }
  function correnteDaPonte() {
    var p = ponte();
    return p && p.corrente ? p.corrente : null;
  }
  function motorL() { return VIBE.largada || null; }
  function linha() {
    try {
      if (VIBE.produzir && VIBE.produzir.dados) { return VIBE.produzir.dados() || {}; }
    } catch (e) {}
    return {};
  }
  function sit(id, st) {
    try {
      if (VIBE.produzir && VIBE.produzir.situacao) {
        return str(VIBE.produzir.situacao(id, st || linha()));
      }
    } catch (e) {}
    return "";
  }
  // R3: «verde-reaberto» é a etapa concluída com o objeto na mão — pra
  // herança da fila ela continua VERDE (nada se refaz)
  function estaVerde(id, st) {
    var s = sit(id, st);
    if (s !== "verde" && s !== "verde-reaberto") { return false; }
    // A linha guarda só uma fotografia visual. Proxies/Decupagem verdes só
    // pertencem à rodada atual quando o dono dos Brutos confirma a identidade;
    // trocar de cartão não transforma a cobertura de A em cobertura de B.
    if ((id === "proxies" || id === "decup") && materialAtualDosBrutos()) {
      return pertenceAoMaterialAtual(materialDaEtapa(id));
    }
    return true;
  }
  function memoria() {
    try {
      var p = ponte();
      return (p && p.lerMemoria ? p.lerMemoria() : null) || {};
    } catch (e) { return {}; }
  }
  // A escolha de qualidade mora no dono da etapa Proxies (estado vivo) e, sem
  // ele, na memória do projeto (mem.produzir.proxies), a mesma que a etapa
  // grava em lembrar(). Vazio = largada.montarPlano aplica o padrão.
  function qualidadeDosProxies() {
    var codec = "", escala = "";
    try {
      var d = VIBE.produzirProxies && VIBE.produzirProxies.dados ?
        (VIBE.produzirProxies.dados() || {}) : null;
      if (d) { codec = str(d.codec); escala = str(d.escala); }
    } catch (e) {}
    if (!codec || !escala) {
      var mp = ((memoria().produzir || {}).proxies) || {};
      codec = codec || str(mp.codec);
      escala = escala || str(mp.escala);
    }
    return { codec: codec, escala: escala };
  }
  function decupagemDados() {
    try {
      if (VIBE.produzirDecupagem && VIBE.produzirDecupagem.dados) {
        return VIBE.produzirDecupagem.dados() || null;
      }
    } catch (e) {}
    return null;
  }
  function fonteDaIdeia() {
    var f = estado.fonteIdeia || {}, tipo = str(f.tipo) || "fila_decupagem";
    // wp5g (decisão do dono 26/08): «Da seleção da timeline» saiu do card — a
    // seleção agora é uma ORIGEM do material (IMPORTAR VÍDEOS). Armação antiga
    // com essa escolha volta para a decupagem desta fila.
    if (tipo === "selecao_timeline") { tipo = "fila_decupagem"; }
    // A ORIGEM DO MATERIAL MANDA (aceite vivo S4, 26/08): se a etapa 1 é «Usar
    // seleção da timeline», o material desta fila SÃO os clipes selecionados e
    // o Diretor recebe a foto congelada (--fonte selecao --timeline) — mesmo que
    // uma escolha antiga «De um acervo existente» tenha ficado na memória.
    // É a foto que acende «A minha — a ordem da timeline» no card de estilo.
    var sel = selecaoDoMaterial();
    if (sel.ativa && sel.caminho && sel.total > 0) {
      return { tipo: "selecao_timeline", acervo: "", timelinePath: sel.caminho,
        timelineTotal: sel.total, sequenceId: sel.sequenceId,
        sequenceName: sel.sequenceName };
    }
    // WP4b-2: material vindo de um acervo já decupado e sem movimento novo —
    // a fonte editorial é esse acervo, sem o editor precisar dizer
    if (tipo === "fila_decupagem" && !estado.marcadas.movimento) {
      var ac = acervoDoMaterial();
      if (ac) {
        return { tipo: "acervo_existente", acervo: ac, timelinePath: "", timelineTotal: 0,
          sequenceId: "", sequenceName: "" };
      }
    }
    return { tipo: tipo, acervo: str(f.acervo),
      timelinePath: str(f.timelinePath), timelineTotal: Number(f.timelineTotal) || 0,
      sequenceId: str(f.sequenceId), sequenceName: str(f.sequenceName) };
  }
  // wp5g: a origem do material é a seleção da timeline? Quem sabe é a etapa 1
  // (produzir-brutos), dona do material — a fila só pergunta.
  function selecaoDoMaterial() {
    try {
      var b = donoDosBrutos();
      if (b && b.selecaoTimeline) { return b.selecaoTimeline(b.dados ? b.dados() : null) || {}; }
    } catch (e) {}
    return { ativa: false, total: 0, caminho: "", sequenceId: "", sequenceName: "" };
  }
  function acervoDoMaterial() {
    try {
      var b = donoDosBrutos(), a = b && b.acervoDoMaterial ? b.acervoDoMaterial() : null;
      return str(a && a.nome);
    } catch (e) { return ""; }
  }
  function acervosDisponiveis() {
    var mapa = memoria().acervos || {}, out = [], k;
    for (k in mapa) { if (own(mapa, k) && str(mapa[k])) { out.push(str(k)); } }
    out.sort();
    return out;
  }
  // a fonte é EDITORIAL (acervo existente / seleção da timeline)? então a
  // fila pode rodar sem lote: só os elos resumo/ideia, com o plano morando na
  // pasta do projeto (gravação de 25/08: «se eu selecionar faz… refazer
  // resumos de acervos existentes» — log 20:43)
  // «editorial» = a ideia/resumo NÃO precisam do material desta fila. Só o
  // acervo já decupado é assim. wp5g: a seleção da timeline deixou de entrar
  // aqui — ela virou o MATERIAL da fila, e o movimento roda sobre ela.
  // fonte editorial = a ideia/resumo já têm de onde vir sem lote: um acervo
  // existente OU a seleção congelada da timeline (origem «Usar seleção da
  // timeline»; aceite vivo S4 26/08 — sem isso a fila pedia «Selecione ao
  // menos um arquivo» com 5 takes selecionados)
  function fonteEditorial() {
    var f = fonteDaIdeia();
    if (f.tipo === "acervo_existente") { return true; }
    return f.tipo === "selecao_timeline" && !!(f.timelinePath && f.timelineTotal > 0);
  }
  // wp5g/G3: «A minha» é a ordem em que os clipes estão na timeline — só
  // existe quando o MATERIAL da fila é a seleção da timeline (a origem de
  // IMPORTAR VÍDEOS), porque só aí existe uma ordem do editor para respeitar.
  function fonteSelecaoDaIdeia() {
    return selecaoDoMaterial().ativa === true;
  }
  // A ordem é do SNAPSHOT único do Diretor (o card de estilo). Fora da seleção
  // o card mostra «A minha» apagada — então o argv também não pode dizer
  // «minha»: o pedido tem de ser o que a tela mostra.
  function ordemDaFila(estilo) {
    var ordem = str(estilo && estilo.ordem);
    if (ordem === "minha" && !fonteSelecaoDaIdeia()) { return "ia"; }
    return ordem;
  }
  // wp5g/G1/G4: as pilhas de reserva são as do motor (uma lista só) — o painel
  // não inventa nome de pilha nem tradução.
  function pilhasDeReserva() {
    var M = motorL();
    return (M && M.PILHAS_RESERVA) || [];
  }
  function pilhasParaCompletar() {
    var reservas = pilhasDeReserva(), out = [], i;
    for (i = 0; i < reservas.length; i++) {
      if (estado.direcao.completarCom[reservas[i].id] === true) { out.push(reservas[i].id); }
    }
    return out;
  }
  function marcarPilha(id) {
    var alvo = str(id);
    if (!alvo) { return dados(); }
    if (estado.direcao.completarCom[alvo] === true) { delete estado.direcao.completarCom[alvo]; }
    else { estado.direcao.completarCom[alvo] = true; }
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }
  function alternarRepetir() {
    estado.direcao.repetir = estado.direcao.repetir !== true;
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }
  function precisaDeLote() {
    var m = estado.marcadas;
    if (m.backup || m.proxies || m.movimento || m.fala) { return true; }
    return !fonteEditorial();
  }
  function projetoDir() {
    try {
      var p = ponte(), info = null;
      // projetoAtual() é a foto síncrona; projetoInfo() no host devolve Promise
      if (p && p.projetoAtual) { info = p.projetoAtual(); }
      if ((!info || !info.dir) && p && p.projetoInfo) {
        var i2 = p.projetoInfo();
        if (i2 && typeof i2.then !== "function") { info = i2; }
      }
      return str(info && info.dir);
    } catch (e) { return ""; }
  }
  // escolher uma fonte editorial solta o movimento que a marca de resumo/ideia
  // tinha PUXADO junto — senão a fila pede um lote que a fonte dispensa.
  // wp5g (aceite vivo 26/08): vale mesmo com lote herdado no projeto; o que
  // não se toca é o movimento que o EDITOR marcou (movimentoAuto === false).
  function soltarMovimentoSemLote() {
    if (!fonteEditorial() || !estado.marcadas.movimento ||
        estado.movimentoAuto !== true) { return; }
    estado.marcadas.movimento = false;
    estado.movimentoAuto = false;
    if (estado.decupHost === "movimento") { estado.decupHost = estado.marcadas.fala ? "fala" : ""; }
    toast(TOAST_SEM_LOTE, "aviso");
  }
  function escolherFonteIdeia(tipo, acervo) {
    var alvo = str(tipo);
    // wp5g: só duas fontes no card — a seleção da timeline é ORIGEM do
    // material agora (IMPORTAR VÍDEOS), não uma escolha daqui
    if (alvo !== "fila_decupagem" && alvo !== "acervo_existente") {
      return Promise.resolve(dados());
    }
    estado.fonteErro = "";
    estado.fonteCapturando = false;
    if (alvo === "fila_decupagem") {
      estado.fonteIdeia = { tipo: alvo, acervo: "", timelinePath: "",
        timelineTotal: 0, sequenceId: "", sequenceName: "" };
      lembrarArmacao();
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    if (alvo === "acervo_existente") {
      estado.fonteIdeia = { tipo: alvo, acervo: str(acervo), timelinePath: "",
        timelineTotal: 0, sequenceId: "", sequenceName: "" };
      soltarMovimentoSemLote();
      lembrarArmacao();
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    // wp5g: só «Da decupagem desta fila» chega aqui — a captura da seleção da
    // timeline mudou de dono (é a origem «Usar seleção da timeline» da etapa 1).
    estado.fonteIdeia = { tipo: alvo, acervo: "", timelinePath: "",
      timelineTotal: 0, sequenceId: "", sequenceName: "" };
    lembrarArmacao();
    publicarNaCasca();
    return Promise.resolve(dados());
  }
  // WP6 (gravação de 25/08, cenário F — «Ajustes → voltar»): a armação
  // (caixas marcadas, dobra aberta, fonte da ideia) é INTENÇÃO do editor e
  // mora na memória do projeto; a vista pode desmontar à vontade (nav.js
  // desmonta a aba e produzir-ui chama parar()) que ela volta idêntica.
  function lembrarArmacao() {
    try {
      var p = ponte();
      if (!p || !p.salvarMemoria) { return; }
      p.salvarMemoria({ produzir: { fila: { armacao: {
        marcadas: copia(estado.marcadas), config: str(estado.config),
        decupHost: str(estado.decupHost), fonteIdeia: copia(estado.fonteIdeia),
        movimentoAuto: estado.movimentoAuto === true,
        semProxyAvisado: estado.semProxyAvisado === true,
        direcao: copia(estado.direcao) } } } });
    } catch (e) {}
  }
  function restaurarArmacao() {
    var a = null, zero = estadoInicial(), k;
    try { a = ((memoria().produzir || {}).fila || {}).armacao || null; } catch (e) { a = null; }
    if (!a || typeof a !== "object") { return false; }
    if (a.marcadas && typeof a.marcadas === "object") {
      for (k in zero.marcadas) { if (own(zero.marcadas, k)) { estado.marcadas[k] = a.marcadas[k] === true; } }
    }
    estado.config = str(a.config);
    estado.decupHost = str(a.decupHost);
    estado.movimentoAuto = a.movimentoAuto === true;
    estado.semProxyAvisado = a.semProxyAvisado === true;
    if (a.fonteIdeia && typeof a.fonteIdeia === "object") {
      estado.fonteIdeia = { tipo: str(a.fonteIdeia.tipo) || "fila_decupagem", acervo: str(a.fonteIdeia.acervo),
        timelinePath: str(a.fonteIdeia.timelinePath), timelineTotal: Number(a.fonteIdeia.timelineTotal) || 0,
        sequenceId: str(a.fonteIdeia.sequenceId), sequenceName: str(a.fonteIdeia.sequenceName) };
    }
    // wp5g/G5: a Direção volta idêntica (Ajustes → voltar). Pilha desconhecida
    // não entra: a lista de reserva é a do motor, não a do disco.
    if (a.direcao && typeof a.direcao === "object") {
      var marcadas = a.direcao.completarCom || {}, reservas = pilhasDeReserva(), r;
      estado.direcao = { completarCom: {}, repetir: a.direcao.repetir === true };
      for (r = 0; r < reservas.length; r++) {
        if (marcadas[reservas[r].id] === true) { estado.direcao.completarCom[reservas[r].id] = true; }
      }
    }
    return true;
  }
  function donoDosBrutos() { return VIBE.produzirBrutos || null; }
  function materialAtualDosBrutos() {
    try {
      var b = donoDosBrutos();
      if (b && b.materialAtual) { return str(b.materialAtual(b.dados ? b.dados() : null)); }
    } catch (e) {}
    return "";
  }
  function pertenceAoMaterialAtual(caminho) {
    try {
      var b = donoDosBrutos();
      if (b && b.ehMaterialAtual) {
        return b.ehMaterialAtual(caminho, b.dados ? b.dados() : null) === true;
      }
    } catch (e) {}
    return false;
  }
  function materialDaEtapa(id) {
    var d = null;
    try {
      if (id === "proxies" && VIBE.produzirProxies && VIBE.produzirProxies.dados) {
        d = VIBE.produzirProxies.dados() || null;
      } else if (id === "decup") {
        d = decupagemDados();
      }
    } catch (e) { d = null; }
    if (!d) { return ""; }
    return str(d.material) || str((d.plano || {}).destino) || str((d.lote || {}).destino);
  }
  function escolhaDeEstilo() {
    try {
      if (VIBE.produzirEstilo && VIBE.produzirEstilo.escolhida) {
        return VIBE.produzirEstilo.escolhida() || null;
      }
    } catch (e) {}
    return null;
  }
  function nomeDaReceita(id) {
    try {
      var lista = (VIBE.produzirEstilo && VIBE.produzirEstilo.RECEITAS) || [];
      for (var i = 0; i < lista.length; i++) {
        if (str(lista[i].id) === str(id)) { return str(lista[i].nome); }
      }
    } catch (e) {}
    return str(id);
  }
  function draftAtivo() {
    try {
      var p = VIBE.projectStore && VIBE.projectStore.lerProjeto
        ? VIBE.projectStore.lerProjeto() : null;
      var drafts = p && p.directorDrafts;
      if (!drafts || !drafts.activeId || !drafts.byId) { return null; }
      return drafts.byId[drafts.activeId] || null;
    } catch (e) { return null; }
  }
  function entidadeFalaDoDraft() {
    try {
      var p = VIBE.projectStore.lerProjeto();
      var d = draftAtivo();
      if (!p || !d || !d.speechLayerId || !p.speechLayers || !p.speechLayers.byId) { return null; }
      return p.speechLayers.byId[d.speechLayerId] || null;
    } catch (e) { return null; }
  }
  function espelhoDiretorFala() {
    try {
      if (VIBE.estado && VIBE.estado.dados) {
        return (VIBE.estado.dados() || {}).diretorFala || null;
      }
    } catch (e) {}
    return null;
  }
  function narrativaDisponivelAgora() {
    try {
      if (VIBE.largadaUI && VIBE.largadaUI.narrativaDisponivelAgora) {
        return VIBE.largadaUI.narrativaDisponivelAgora();
      }
    } catch (e) {}
    return undefined;   // «não sei» nunca vira recusa (largada.validar)
  }

  // ------------------------------------------- o armário v4.correntes (§4.1)
  // O MESMO armário da Preparar e da etapa 1 (fluxo.js:prepDestinos /
  // produzir-brutos.js) — é dele que as etapas 1/2 herdam e que o boot
  // reencontra a fila. Nenhuma quarta memória.
  function chaveDosLotes() {
    var id = "";
    try {
      id = str(VIBE.estado && VIBE.estado.projetoAtual ? VIBE.estado.projetoAtual() : "");
    } catch (e) { id = ""; }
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
  function refDoPlano(plano) {
    return { destino: str(plano.destino), idLote: str(plano.idLote),
      caminhoPlano: str(plano.caminhoPlano || ""),
      nomeLote: str(plano.nomeLote || plano.nomeBin || "Lote") };
  }
  function registrarLote(plano) {
    try {
      var ref = refDoPlano(plano);
      var chave = refDe(ref);
      var lista = refsConhecidas().filter(function (d) { return refDe(d) !== chave; });
      lista.unshift(ref);
      localStorage.setItem(chaveDosLotes(), JSON.stringify(lista.slice(0, 10)));
    } catch (e) {}
  }
  // A rodada da FILA é reconhecível pela identidade que ela mesma grava:
  // filaId "producao-…" (o job da fila global) — e, na retomada pela ponte
  // (que recarimba o filaId), pelo idLote "-fila-" que nunca muda.
  function ehPlanoDaFila(p) {
    if (!p) { return false; }
    if (str(p.filaId).indexOf("producao-") === 0) { return true; }
    return str(p.idLote).indexOf("-fila-") >= 0;
  }
  // lote que os Brutos dispensaram nesta sessão («trocar» / «nova fila com
  // outro material»): continua no disco e no armário, mas não é «o material»
  function dispensadoPelosBrutos(p) {
    try {
      var b = donoDosBrutos();
      return !!(p && b && b.estaDispensado && b.estaDispensado(str(p.idLote)));
    } catch (e) { return false; }
  }
  function loteAtualDosBrutos() {
    var b = donoDosBrutos(), foto = null, form = null, M = motorL();
    if (!b || !materialAtualDosBrutos()) { return null; }
    try { foto = b.dados ? b.dados() : null; } catch (e0) { foto = null; }
    if (foto && foto.plano && pertenceAoMaterialAtual(foto.plano.destino)) {
      return foto.plano;
    }
    try { form = b.formDoPlano ? b.formDoPlano(foto) : null; } catch (e1) { form = null; }
    if (!form) { return null; }
    // A porta pura da Largada completa destino/id do modo pasta sem disparar
    // nada. É o mesmo plano que a etapa 1 montaria; a FILA só o lê como base.
    try { return M && M.montarPlano ? M.montarPlano(form) : form; }
    catch (e2) { return null; }
  }
  // WP6: «fazer mais neste acervo» era só RAM — ao remontar a vista (Ajustes →
  // voltar) o iniciar() reencontrava o plano concluído e a armação nova sumia.
  // O rearme fica na memória do projeto: a rodada rearmada vira histórico
  // (segue sendo material pelo loteBase), não «a fila da vez».
  function rearmadoLembrado() {
    try { return str(((memoria().produzir || {}).fila || {}).rearmadoDe); } catch (e) { return ""; }
  }
  // Aceite S4 (26/08, 2ª rodada): a música reaproveitou a ST e ATIVOU ela; a
  // troca de sequência remontou a vista, parar() fez estado = estadoInicial()
  // e o iniciar() seguinte readotou o plano CONCLUÍDO do disco — o formulário
  // armado sumiu e voltou o card «✓ fila concluída». rearmadoDe só protege
  // quando o plano tem idLote; a intenção de ARMAR precisa valer sempre e
  // sozinha. Ela é do editor: só um gesto dele (disparar, ou adotar uma fila
  // viva) a desfaz — trocar de sequência, nunca.
  function armandoLembrado() {
    try { return ((memoria().produzir || {}).fila || {}).armando === true; } catch (e) { return false; }
  }
  function lembrarArmando(ligado) {
    try {
      var p = ponte();
      if (p && p.salvarMemoria) { p.salvarMemoria({ produzir: { fila: { armando: ligado === true } } }); }
    } catch (e) {}
  }
  function faseTerminalDe(p) {
    var f = str(((p || {}).estado || {}).fase);
    return f === "concluida" || f === "cancelada" || f === "erro";
  }
  function ideiaFalhouNoPlano(p) {
    return str(((p || {}).ideia || {}).estado) === "falhou";
  }
  function lembrarRearme(idLote) {
    try {
      var p = ponte();
      if (p && p.salvarMemoria) { p.salvarMemoria({ produzir: { fila: { rearmadoDe: str(idLote) } } }); }
    } catch (e) {}
  }
  function acharPlanoDaFila() {
    var c = correnteDaPonte();
    if (!c || !c.ler) { return null; }
    var refs = refsConhecidas(), atual = materialAtualDosBrutos(), i, p, rearmado = rearmadoLembrado();
    for (i = 0; i < refs.length; i++) {
      p = null;
      try { p = c.ler(refs[i]); } catch (e) { p = null; }
      if (p && !p.dispensado && !dispensadoPelosBrutos(p) && ehPlanoDaFila(p) &&
          !(rearmado && str(p.idLote) === rearmado && str((p.estado || {}).fase) === "concluida") &&
          (!atual || pertenceAoMaterialAtual(p.destino))) {
        return { ref: refs[i], plano: p };
      }
    }
    return null;
  }
  // o lote-base do MATERIAL: o primeiro lote «de verdade» do armário; sem
  // ele, o lote da etapa 3; em último caso, a própria rodada anterior da fila
  function loteBase() {
    var atual = loteAtualDosBrutos();
    if (atual) { return atual; }
    var c = correnteDaPonte();
    var refs = refsConhecidas(), i, p, daFila = null;
    if (c && c.ler) {
      for (i = 0; i < refs.length; i++) {
        p = null;
        try { p = c.ler(refs[i]); } catch (e) { p = null; }
        if (!p || p.dispensado || dispensadoPelosBrutos(p)) { continue; }
        if (!ehPlanoDaFila(p)) { return p; }
        if (!daFila) { daFila = p; }
      }
    }
    var d3 = decupagemDados();
    if (d3 && d3.plano) { return d3.plano; }
    return daFila;
  }

  // ------------------------------------------------------------- fases
  function vivaAgora(p) {
    try {
      var c = correnteDaPonte();
      if (c && c.viva && c.viva(p)) { return true; }
    } catch (e) {}
    return _graceAte > agora();
  }
  function faseDaFila() {
    var p = estado.plano;
    if (!p) { return "armando"; }
    var fase = str((p.estado || {}).fase);
    // o POUSO é do PLANO, não da fase terminal: uma fila cancelada (ou que
    // caiu) no meio também deixou material no disco, e o pouso dela tem
    // exatamente a mesma tela (A5). Só se entra aqui por gesto do editor —
    // conferirEAterrissar sozinho continua exigindo «concluida».
    if (estado.pouso === "aterrissando") { return "aterrissando"; }
    if (estado.pouso === "grade-sumiu") { return "grade-sumiu"; }
    if (estado.pouso === "falhou") { return "pouso-falhou"; }
    if (fase === "concluida") { return "concluida"; }
    if (fase === "cancelada") { return "cancelada"; }
    if (fase === "erro") { return "falhou"; }
    return vivaAgora(p) ? "rodando" : "interrompida";
  }
  // a porta única dos hooks das etapas 3/7/8: qual etapa a fila está rodando
  // AGORA — "" quando a fila não está viva (anti-briga de fonte única)
  function etapaRodando() {
    if (faseDaFila() !== "rodando") { return ""; }
    var fase = str(((estado.plano || {}).estado || {}).fase);
    if (fase === "copiar") { return "backup"; }
    if (fase === "proxies" || fase === "movimento" || fase === "fala" ||
        fase === "resumo" || fase === "ideia") { return fase; }
    return "";
  }
  function planoDaFila() { return estado.plano ? copia(estado.plano) : null; }
  function motivoLeitura() {
    var fase = faseDaFila();
    if (fase === "rodando") { return LEITURA_RODANDO; }
    if (fase === "concluida" || fase === "aterrissando" ||
        fase === "grade-sumiu" || fase === "pouso-falhou") { return LEITURA_TERMINOU; }
    return LEITURA_ARMANDO;
  }
  // A dobra aberta só existe enquanto a ARMAÇÃO está na tela. Quando a fase
  // muda por baixo — disparo, retomada, pouso manual — a armação inteira sai
  // do DOM e leva o corpo espelhado junto: quem pendurou coisa (a faixa
  // tocando no ajuste da batida, a prévia da fala) precisa do MESMO aviso que
  // desmarcar a caixa já dava, senão o som segue sem tela pra parar. E deixar
  // estado.config sujo faria a linha em leitura anunciar um card que não está
  // mais lá. Um lugar só: publicarNaCasca é por onde TODA mudança passa.
  function soltarConfigForaDaArmacao() {
    if (!estado.config) { return; }
    var fase = faseDaFila();
    if (fase === "armando" || fase === "cancelada") { return; }
    recolherDona(estado.config);
    estado.config = "";
  }
  function publicarNaCasca() {
    soltarConfigForaDaArmacao();
    try {
      if (VIBE.produzir && VIBE.produzir.marcarFila) {
        var fase = faseDaFila();
        // B1: a janela do POUSO também trava a linha — do início da
        // aterrissagem até concluir/falhar (senão um «Gerar ideia» manual
        // disputaria a mesma letra de irmã com o pouso)
        VIBE.produzir.marcarFila({
          viva: fase === "rodando" || fase === "aterrissando",
          fase: fase, resumo: "" });
      }
    } catch (e) {}
  }
  function dados() {
    return copia({
      marcadas: estado.marcadas, config: estado.config, decupHost: estado.decupHost,
      fase: faseDaFila(),
      // wp5g: a Direção (reservas marcadas + consentimento de repetição) é
      // leitura pública como as caixas — quem confere o pedido vê o mesmo
      // estado que monta o argv.
      direcao: estado.direcao,
      semProxyAvisado: estado.semProxyAvisado === true,   // wp9: decisão explícita
      disparando: estado.disparando, erro: estado.erro,
      pouso: estado.pouso, lote: estado.lote
    });
  }

  // ------------------------------------------------------------- as 6 caixas
  // TUDO derivado na hora: a herança vem de VIBE.produzir.situacao() (o
  // retrato que cada etapa publicou — decisão 10), nunca de uma cópia.
  // A6: o «mat» é OPCIONAL e vem de fora quando a pintura já o calculou —
  // materiais() abre o corrente.json do lote, e uma leitura por card
  // multiplicava disco a cada clique de checkbox.
  function caixas(st, mat) {
    st = st || linha();
    var m = estado.marcadas;
    if (mat === undefined) { mat = materiais(st); }
    var verdeBrutos = estaVerde("brutos", st);
    var verdeProxies = estaVerde("proxies", st);
    var verdeDecup = estaVerde("decup", st);
    var d3 = decupagemDados();
    // A4: a lista de takes da etapa 3 só vale quando ela está em «apontar» —
    // a MESMA regra do corpo do card (:1445) e do formDaFila (falaModo).
    // produzir-decupagem::trocar() zera comoFala e NÃO zera arquivosFala: sem
    // esta guarda o cabeçalho prometia «herdou: 3 arquivos» enquanto o corpo
    // do mesmo card dizia «transcreve os 2 vídeos do lote».
    var nFala = d3 && str(d3.comoFala) === "apontar" &&
      d3.arquivosFala instanceof Array ? d3.arquivosFala.length : 0;
    sincronizarFalaHerdada(d3, nFala);
    var estilo = escolhaDeEstilo();
    var grade = gradeComBpm(st);
    var prontaIdeia = !!(estilo && estilo.ligado && estilo.receita && grade);
    return [
      { k: "backup", rot: "IMPORTAR VÍDEOS",
        sub: "Importa os vídeos que você irá usar com o plugin.",
        marcada: !!m.backup,
        heranca: verdeBrutos ? HERDOU : null,
        nota: verdeBrutos ? PULARA : null,
        desabilitada: !verdeBrutos && !!mat && mat.modo !== "cartao",
        motivo: BACKUP_PASTA_OFF },
      { k: "proxies", rot: "PROXY",
        sub: "Versões leves dos vídeos pra edição responder rápido.",
        marcada: !!m.proxies,
        heranca: verdeProxies ? HERDOU : null,
        nota: verdeProxies ? PULARA : null },
      { k: "movimento", rot: "Decupar movimento",
        sub: "B-roll: separa os melhores trechos em ouro / variações / dúvida",
        marcada: !!m.movimento,
        heranca: verdeDecup ? HERDOU : null,
        nota: verdeDecup ? PULARA : null },
      { k: "fala", rot: "Decupar fala",
        sub: "Transcrição completa por arquivo, busca, prévia e escolha manual",
        marcada: !!m.fala,
        heranca: nFala ? "herdou: " + nFala + " arquivos já marcados ✓" : null,
        nota: null },
      { k: "resumo", rot: "Resumo do evento",
        sub: "lê a análise visual do acervo e interpreta o que aconteceu",
        marcada: !!m.resumo,
        heranca: null,
        nota: "só será gerado se você marcar esta etapa" },
      { k: "ideia", rot: "Gerar ideia",
        sub: null,
        marcada: !!m.ideia,
        heranca: prontaIdeia ? "música e estilo já configurados ✓" : null,
        nota: prontaIdeia
          ? "herdou: " + grade.bpm + " BPM · " + nomeDaReceita(estilo.receita) : null }
    ];
  }
  // Movimento + fala é uma escolha única na Decupagem. Se a pessoa apontou
  // arquivos de fala, a Fila não pode exibir a herança e manter a etapa que
  // executa essa fala desligada: ambos precisam nascer da mesma verdade.
  function sincronizarFalaHerdada(d3, nFala) {
    if (d3 && str(d3.comoFala) === "apontar" && Number(nFala) > 0) {
      estado.marcadas.fala = true;
      if (!estado.decupHost) { estado.decupHost = "fala"; }
    }
  }
  function marcar(k) {
    var alvo = str(k);
    if (!own(estado.marcadas, alvo)) { return dados(); }
    var fase = faseDaFila();
    if (fase !== "armando" && fase !== "cancelada") { return dados(); }
    estado.marcadas[alvo] = !estado.marcadas[alvo];
    // wp9: marcar PROXY = vai gerar; a decisão «sem proxy» perde o sentido
    if (alvo === "proxies" && estado.marcadas.proxies) { estado.semProxyAvisado = false; }
    // §3.4: a ideia depende do movimento — marcar uma marca a outra, com
    // aviso; com a decupagem já verde a herança basta (nada se refaz)
    // o editor mexendo na caixa do movimento assume a marca: ela deixa de ser
    // «puxada» e nenhuma troca de fonte a solta depois (wp5g)
    if (alvo === "movimento") { estado.movimentoAuto = false; }
    // §3.4: a ideia depende do movimento SÓ quando o material desta fila é a
    // fonte. Com acervo existente ou seleção da timeline o movimento não entra
    // — e não entra também quando há lote herdado (aceite vivo 26/08).
    if ((alvo === "ideia" || alvo === "resumo") && estado.marcadas[alvo] &&
        !estado.marcadas.movimento &&
        !estaVerde("decup", linha()) &&
        !fonteEditorial()) {
      estado.marcadas.movimento = true;
      estado.movimentoAuto = true;
      estado.decupHost = "movimento";
      toast(alvo === "resumo"
        ? "Marquei também Decupar movimento — o resumo nasce da análise visual do acervo."
        : TOAST_AUTO_MOVIMENTO, "aviso");
    }
    // Movimento e fala são duas escolhas da fila, mas a configuração é uma
    // só (etapa Decupagem). O card marcado por último recebe o host; ao
    // desmarcá-lo, o outro card marcado assume, sem duplicar o DOM.
    if ((alvo === "movimento" || alvo === "fala") && estado.marcadas[alvo]) {
      estado.decupHost = alvo;
    } else if (alvo === estado.decupHost && !estado.marcadas[alvo]) {
      estado.decupHost = estado.marcadas.movimento ? "movimento" :
        (estado.marcadas.fala ? "fala" : "");
    }
    // decisão 30 + 27: desmarcar RECOLHE o card — a dobra aberta da ideia
    // volta pro dono espelhado (recolher), nada fica pendurado fora da tela
    if (alvo === "ideia" && !estado.marcadas.ideia && estado.config) {
      recolherDona(estado.config);
      estado.config = "";
    }
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }
  // abre/fecha uma dobra da mini-config DENTRO da fila (R13: nada de modo).
  // Fechar avisa o dono (recolher) — tela profunda/áudio soltam como na casca.
  // A7: porta PÚBLICA, então com a MESMA guarda de fase de marcar() — com a
  // fila rodando ninguém mexe na armação que já partiu.
  function abrirConfig(k) {
    var alvo = str(k);
    var fase = faseDaFila();
    if (fase !== "armando" && fase !== "cancelada") { return dados(); }
    var anterior = estado.config;
    estado.config = anterior === alvo ? "" : alvo;
    if (anterior && anterior !== estado.config) { recolherDona(anterior); }
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }
  function recolherDona(k) {
    var donos = VIBE.produzirEtapas || {};
    var dono = donos[str(k)];
    if (!dono || typeof dono.recolher !== "function") { return; }
    try { dono.recolher(); } catch (e) {}
  }
  // a porta de leitura da casca (a MESMA que o chip usa) — nunca um segundo
  // caminho até o host: quem fotografa continua sendo o sequence-context
  function relerSequencia() {
    try {
      if (VIBE.produzir && VIBE.produzir.lerSequencia) {
        var p = VIBE.produzir.lerSequencia("conferir a sequência aberta depois do pouso");
        return Promise.resolve(p).then(function (ctx) { return ctx || null; },
          function () { return null; });
      }
    } catch (e) {}
    return Promise.resolve(null);
  }

  // --------------------------------------------------- o material e a grade
  // O que a rodada da fila processa: o lote que o projeto já conhece. Com os
  // brutos já no computador (verde/concluído) a fila roda em modo «pasta»
  // sobre o DESTINO — nada é recopiado; um cartão ainda não copiado mantém o
  // modo «cartão», e o próprio maestro pula por arquivo o que já chegou.
  function materiais(st) {
    var base = loteBase();
    if (!base) { return null; }
    var copiado = str((base.estado || {}).fase) === "concluida" ||
      estaVerde("brutos", st);
    var comum = {
      nomeLote: str(base.nomeLote || base.nomeBin || "Lote"),
      nomeBin: str(base.nomeBin || base.nomeLote || "Lote"),
      bin: base.bin && str(base.bin.nodeId) ? { nodeId: str(base.bin.nodeId),
        nome: str(base.bin.nome), caminho: str(base.bin.caminho) } : null,   // WP4b
      acervo: base.acervo && str(base.acervo.nome) ? { nome: str(base.acervo.nome),
        manifesto: str(base.acervo.manifesto) } : null,                       // WP4b-2
      idLote: str(base.idLote || "lote")
    };
    if (str(base.modo) === "cartao" && !copiado) {
      comum.modo = "cartao";
      comum.origem = str(base.origem);
      comum.destino = str(base.destino);
      comum.selecao = (base.selecao || []).slice();
      return comum;
    }
    var selecao = [], mapa = base.mapa || {}, k;
    for (k in mapa) {
      if (own(mapa, k) && str(mapa[k])) { selecao.push(str(mapa[k])); }
    }
    if (!selecao.length) { selecao = (base.selecao || []).slice(); }
    comum.modo = "pasta";
    comum.origem = str(base.destino);
    comum.destino = str(base.destino);
    comum.selecao = selecao;
    return comum;
  }
  // ST corrente da sequência (a própria, se for ST; senão a mais recente da
  // origem) — porta única VIBE.sequenciaTrabalho.stCorrente; null sem ST
  function seqDeTrabalhoDe(seq) {
    var api = VIBE.sequenciaTrabalho;
    if (!seq || !seq.id || !api || !api.stCorrente) { return null; }
    try {
      var stc = api.stCorrente(seq.id);
      if (!stc || !stc.id) { return null; }
      return { id: str(stc.id), nome: str(stc.nome), origemId: str(stc.origemId || seq.id),
        origemNome: str(stc.origemNome || seq.nome) };
    } catch (e) { return null; }
  }
  function seqVinculada(st) {
    var ctx = (st || {}).contexto || {};
    return { id: str(ctx.sequenceID), nome: str(ctx.nome || ctx.sequenceName),
      w: Number(ctx.w || ctx.width) || 0,
      h: Number(ctx.h || ctx.height) || 0,
      fps: Number(ctx.fps) || 0 };
  }
  function chipDe(st) {
    try {
      if (VIBE.produzir && VIBE.produzir.chip) {
        return VIBE.produzir.chip((st || {}).contexto || null, (st || {}).alvo || null) || {};
      }
    } catch (e) {}
    return {};
  }
  function personalizado(st) {
    var nome = seqVinculada(st).nome;
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.ehNomeEdicaoVibe) {
        return !VIBE.montagemUI.ehNomeEdicaoVibe(nome);
      }
    } catch (e) {}
    return true;
  }
  // as grades de MARKERS da sequência vinculada (o editor decidiu onde cortar)
  function camadasDeMarkers(st) {
    var mem = memoria();
    var seqId = seqVinculada(st).id;
    var todas = [], out = [], i, deMarkers;
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.camadasDoAlvo) {
        todas = VIBE.montagemUI.camadasDoAlvo(mem.camadas || [], seqId, personalizado(st)) || [];
      }
    } catch (e) { todas = []; }
    for (i = 0; i < todas.length; i++) {
      deMarkers = false;
      try { deMarkers = VIBE.montagemUI.ehCamadaMarkers(todas[i]) === true; } catch (e2) {}
      if (deMarkers) { out.push(todas[i]); }
    }
    return out;
  }
  // De onde vêm os cortes desta sequência: a MESMA régua do Manual
  // (origemInicialDiretor), nunca uma segunda leitura. Sem a estação
  // carregada, batida.
  function origemDosCortes(st, draft) {
    try {
      if (VIBE.diretorSnapshot && VIBE.diretorSnapshot.resolver) {
        return VIBE.diretorSnapshot.resolver({ sequenceId: seqVinculada(st).id,
          mem: memoria(), personalizado: personalizado(st) }).origem;
      }
    } catch (e) {}
    return "musica";
  }
  // as grades de MÚSICA da sequência vinculada — o mesmo funil do motor
  // (camadasDoAlvo + ehCamadaMarkers exportados; nunca uma cópia da regra)
  function camadasDeMusica(st) {
    var mem = memoria();
    var seqId = seqVinculada(st).id;
    var todas = [];
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.camadasDoAlvo) {
        todas = VIBE.montagemUI.camadasDoAlvo(mem.camadas || [], seqId, personalizado(st)) || [];
      }
    } catch (e) { todas = []; }
    var out = [], i, deMarkers;
    for (i = 0; i < todas.length; i++) {
      deMarkers = false;
      try { deMarkers = VIBE.montagemUI.ehCamadaMarkers(todas[i]) === true; } catch (e2) {}
      if (!deMarkers) { out.push(todas[i]); }
    }
    return out;
  }
  function gradeComBpm(st) {
    var cams = camadasDeMusica(st), i;
    for (i = 0; i < cams.length; i++) {
      if (Number(cams[i].bpm) > 0) { return cams[i]; }
    }
    return null;
  }
  function leituraDaFala() {
    var papel = "";
    try {
      if (VIBE.produzirFala && VIBE.produzirFala.papel) {
        papel = str(VIBE.produzirFala.papel());
      }
    } catch (e) {}
    var ent = entidadeFalaDoDraft();
    var adotada = !!(ent && str(ent.mode) === "existingTimeline");
    var cfg = ent && ent.config ? ent.config : espelhoDiretorFala();
    var blocos = cfg && cfg.blocos instanceof Array ? cfg.blocos : [];
    return { papel: papel, ligada: papel === "camada" || papel === "espinha",
      adotada: adotada, blocos: blocos,
      teto: cfg ? cfg.teto_s : undefined, favoritos: cfg ? cfg.favoritos : undefined };
  }
  // Na FILA, o roteiro pode legitimamente ainda não existir: o elo "fala"
  // roda antes do elo "ideia". O plano congela essa dependência futura, não
  // um caminho temporário fictício no momento da configuração.
  function falaFuturaDaFila(fala) {
    fala = fala || leituraDaFala();
    return estado.marcadas.fala === true && fala.ligada === true &&
      fala.adotada !== true && !(fala.blocos || []).length;
  }
  function tetoDaFala(fala) {
    var teto = Number(fala && fala.teto);
    return teto > 0 && teto !== Infinity ? teto : 30;
  }
  // M1: a montagem manual viva (a MESMA flag síncrona que trava o duplo-clique
  // do motor) e a geração manual do resumo viva (o singleton do takes-resumo)
  function montagemManualViva() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.montando) {
        return VIBE.montagemUI.montando() === true;
      }
    } catch (e) {}
    return false;
  }
  function resumoManualVivo() {
    try {
      if (VIBE.takesResumo && VIBE.takesResumo.geracao) {
        var g = VIBE.takesResumo.geracao(pastaDoProjeto());
        return !!(g && g.rodando);
      }
    } catch (e) {}
    return false;
  }
  // A definição da CASA de «trabalho em voo», num lugar só: é a mesma régua do
  // gate do disparo (montagem manual viva OU resumo manual vivo), mais o plano
  // da fila vivo e a FRESTA do disparo — o instante entre o clique em
  // «Disparar» e o plano existir em disco, quando faseDaFila() ainda diz
  // «armando». A casca (produzir.js::emVoo) pergunta aqui em vez de manter uma
  // segunda definição, mais estreita, que já divergiu uma vez.
  function trabalhoEmVoo() {
    if (estado.disparando === true) { return true; }
    var fase = faseDaFila();
    if (fase === "rodando" || fase === "aterrissando") { return true; }
    return montagemManualViva() || resumoManualVivo();
  }
  function roteiroEstourou(fala) {
    try {
      if (VIBE.falaMontarRoteiro && VIBE.falaContador) {
        var roteiro = VIBE.falaMontarRoteiro(fala.blocos, fala.teto, fala.favoritos);
        return !!VIBE.falaContador(roteiro).estouro;
      }
    } catch (e) { return true; }   // sem conferir, o gate do motor recusaria igual
    return false;
  }

  // -------------------------------------------- os args congelados (F5b)
  // Subconjunto host-free do comando que o disparo Manual do Diretor monta — SOMENTE flags
  // de largada.FLAGS_IDEIA. congelar=false e a conferencia do gate (nao
  // grava nada); congelar=true e o disparo (o roteiro de fala vira arquivo).
  function argsDaIdeia(st, congelar) {
    var p = ponte();
    var mp = "", pastaT = "";
    try { mp = str(p && p.caminhoMemoria ? p.caminhoMemoria() : ""); } catch (e) {}
    try { pastaT = str(p && p.pastaTrabalho ? p.pastaTrabalho() : ""); } catch (e2) {}
    var seq = seqVinculada(st);
    var estilo = escolhaDeEstilo();
    if (!mp || !pastaT || !estilo || !estilo.ligado || !estilo.receita) { return null; }
    if (!VIBE.diretorSnapshot || !VIBE.diretorSnapshot.args) { return null; }
    var caminhoReceita = "", ousadia = 0.5;
    try {
      caminhoReceita = str(VIBE.diretorCriativoUI.caminhoReceita(estilo.receita));
      ousadia = VIBE.diretorCriativoUI.normalizarOusadia(estilo.ousadia);
    } catch (e3) { return null; }
    var draft = draftAtivo() || {};
    // Markers do editor -> as camadas de markers desta sequência; batida -> a
    // grade da música. Antes a Fila filtrava os markers fora por construção
    // (gravação de 25/08: 21 markers na régua, ideia cortada na batida).
    var snapshot = VIBE.diretorSnapshot.resolver({ sequenceId: seq.id,
      mem: memoria(), personalizado: personalizado(st) });
    var origem = snapshot.origem;
    var cams = origem === "markers" ? camadasDeMarkers(st) : camadasDeMusica(st), ids = [], i;
    for (i = 0; i < cams.length; i++) { ids.push(str(cams[i].id)); }
    var grade = origem === "markers" ? null : gradeComBpm(st);
    if (origem === "markers" ? !ids.length : !grade) { return null; }
    var fx = draft.effects || {};
    var fonte = fonteDaIdeia();
    var args = VIBE.diretorSnapshot.args(snapshot, {
      memoria: mp, pasta: pastaT,
      modo: str(draft.mode) || "batida",
      // host-free (F5b): o --timeline é da corrente, lido de ideia.fonte.timelinePath
      fonte: fonte.tipo === "selecao_timeline" ? "selecao" : "memoria",
      fps: seq.fps > 0 ? seq.fps : 0,
      origem: origem, camadaMusicaId: grade ? str(grade.id) : "", camadas: ids,
      opcoes: "1", estilo: str(draft.rhythm) || "padrao",
      narrativa: str(draft.narrative) || "arco", cpm: draft.cpm,
      criativo: { ligado: true, receitaCaminho: caminhoReceita, ousadia: ousadia,
        cronologico: estilo.cronologico === true },
      receitaCaminho: caminhoReceita,
      // wp5g/G1/G3/G4: elenco «só ouro», reserva por escolha múltipla e
      // repetição só com consentimento — as três coisas que a Livre já pedia.
      ordem: ordemDaFila(estilo),
      pilhas: ["ouro"],
      completarCom: pilhasParaCompletar(),
      repetir: estado.direcao.repetir === true,
      efeitos: { ligado: fx.enabled === true,
        permitidos: Array.isArray(fx.selected) ? fx.selected.slice() : [] },
      corte: str(draft.cutPosition) !== "automatico" ? str(draft.cutPosition) : ""
    });
    var fala = leituraDaFala();
    if (fala.ligada && !fala.adotada && fala.blocos.length) {
      if (!congelar) { return args; }   // o gate já sabe que dá; grava só no disparo
      var caminho = "";
      try {
        var roteiro = VIBE.falaMontarRoteiro(fala.blocos, fala.teto, fala.favoritos);
        caminho = str(p.gravarTmp("roteiro_fala_fila_" + agora() + ".json",
          JSON.stringify(roteiro)));
      } catch (e4) { return null; }
      args = VIBE.falaArgumentosMontagem(args, true, caminho);
    }
    return args;
  }

  // ------------------------------------------------------------- o gate (8)
  function passosPrevistos(st) {
    var m = estado.marcadas, mat = materiais(st) || {}, out = [];
    if (m.backup && mat.modo === "cartao" && !estaVerde("brutos", st)) { out.push("backup"); }
    if (m.proxies && !estaVerde("proxies", st)) { out.push("proxies"); }
    if (m.movimento && !estaVerde("decup", st)) { out.push("movimento"); }
    if (m.fala) { out.push("fala"); }
    if (m.resumo) { out.push("resumo"); }
    if (m.ideia) { out.push("ideia"); }
    return out;
  }
  // a camada que o pouso confere na régua (fluxoGrade.lerGridReal): a de
  // markers quando os cortes são do editor, senão a grade da música
  function camadaDaIdeia(st, grade) {
    if (origemDosCortes(st, draftAtivo()) === "markers") {
      var mk = camadasDeMarkers(st);
      if (mk.length) { return str(mk[0].id); }
    }
    return grade ? str(grade.id) : "";
  }
  function nomesDosAcervos() {
    var nomes = [], mem, acervos, k;
    try {
      mem = ponte().lerMemoria() || {};
      acervos = mem.acervos || {};
      for (k in acervos) {
        if (own(acervos, k)) { nomes.push(str(k)); }
      }
    } catch (e) {}
    return nomes;
  }
  function nomeDisponivelParaSelecao(nomeSequencia, nomesEmUso) {
    var base = str(nomeSequencia).replace(/^\s+|\s+$/g, "");
    base = base ? base + " · seleção" : "seleção da timeline";
    var usados = {}, i, candidato = base, n = 2;
    for (i = 0; i < nomesEmUso.length; i++) {
      usados[str(nomesEmUso[i]).replace(/^\s+|\s+$/g, "").toLowerCase()] = true;
    }
    while (usados[candidato.toLowerCase()]) {
      candidato = base + " " + n;
      n += 1;
    }
    return candidato;
  }
  function formDaFila(st, congelar) {
    var m = estado.marcadas;
    var matReal = materiais(st);                          // UMA leitura (A6)
    var fonteSL = fonteDaIdeia();
    var acervosEmUso = fonteSL.tipo === "selecao_timeline" ? nomesDosAcervos() : [];
    // WP4b-2 + wp5g (aceite vivo 26/08): a fila roda SEM LOTE quando nenhuma
    // etapa marcada precisa de material E a fonte da ideia/resumo é editorial.
    // Material com arquivos de verdade continua sendo o lote (o acervo e o
    // destino dele atravessam — pino do WP4b-2); o que não pode é um lote
    // HERDADO E VAZIO (0 arquivos, como o da fila anterior sobre um acervo)
    // virar «Selecione ao menos um arquivo» e transformar «fazer mais neste
    // acervo» num beco.
    var temArquivos = !!(matReal && (matReal.selecao || []).length);
    var semLote = !precisaDeLote() && !temArquivos;
    var mat = matReal || {};
    if (semLote) {
      mat = { modo: "pasta", origem: projetoDir(), destino: projetoDir(), idLote: "acervo",
        nomeLote: fonteSL.tipo === "acervo_existente" ? fonteSL.acervo :
          nomeDisponivelParaSelecao(fonteSL.sequenceName, acervosEmUso),
        selecao: [] };
      mat.nomeBin = mat.nomeLote;
    }
    var d3 = decupagemDados();
    var verdeProxies = estaVerde("proxies", st);
    var verdeDecup = estaVerde("decup", st);
    var seq = seqVinculada(st);
    var grade = gradeComBpm(st);
    var fonteMaterial = fonteSL;
    var totalSelecionado = fonteMaterial.tipo === "selecao_timeline" &&
      fonteMaterial.timelineTotal > 0 ? fonteMaterial.timelineTotal : (mat.selecao || []).length;
    var form = {
      modo: mat.modo, origem: mat.origem, destino: mat.destino,
      idLote: mat.idLote + "-fila-" + agora(),
      nomeLote: mat.nomeLote, nomeBin: mat.nomeBin,
      bin: mat.bin || null,        // WP4b: a bin do Premiere atravessa até o plano da fila
      acervo: mat.acervo || null,  // WP4b-2: material = acervo já decupado
      semLote: semLote,            // WP4b-2: só resumo/ideia, sem material próprio
      nomesEmUso: acervosEmUso,    // seleção nunca substitui outro acervo do projeto
      selecao: (mat.selecao || []).slice(),
      selecionados: totalSelecionado,
      fonte: fonteMaterial,
      timelinePath: str(fonteMaterial.timelinePath),
      bytes: 0,
      etapas: {
        backup: !!m.backup && mat.modo === "cartao" && !estaVerde("brutos", st),
        proxies: !!m.proxies && !verdeProxies,
        movimento: !!m.movimento && !verdeDecup,
        fala: !!m.fala,
        resumo: !!m.resumo,
        ideia: !!m.ideia
      },
      falaModo: d3 && d3.comoFala === "apontar" ? "selecao" : "todos",
      falaArquivos: d3 && d3.arquivosFala instanceof Array ? d3.arquivosFala.slice() : [],
      proxyPares: proxyParesDaSelecao(mat.selecao || []),
      temProxiesProntos: verdeProxies || estado.semProxyAvisado === true,
      semProxyAvisado: estado.semProxyAvisado === true,
      temMovimentoPronto: verdeDecup,
      narrativaDisponivel: narrativaDisponivelAgora(),
      sequencia: { w: seq.w, h: seq.h, fps: seq.fps },
      resumo: { pasta: pastaDoProjeto() },
      criadoEm: new Date().toISOString()
    };
    // Qualidade escolhida na etapa Proxies (Compacto/Fiel × 1/4, 1/2…).
    // Gravação de 25/08: sem estas linhas o plano nascia sempre em
    // adaptativa/prores e a escolha do editor era descartada em silêncio.
    var qual = qualidadeDosProxies();
    form.codec = qual.codec;
    form.escala = qual.escala;
    form.falaSelecionados = form.falaArquivos.length;
    if (m.ideia) {
      var fala = leituraDaFala();
      // ST (26/08): a sequência de trabalho nasce na CONFIGURAÇÃO (passo da
      // música/grade). Se a origem ativa já tem uma ST, é ela o alvo congelado
      // da aterrissagem — a origem fica só como referência (origemId/origemNome).
      var stDaFila = seqDeTrabalhoDe(seq);
      form.ideia = {
        args: argsDaIdeia(st, congelar === true) || [],
        sequenceId: stDaFila ? stDaFila.id : seq.id,
        sequenceName: stDaFila ? stDaFila.nome : seq.nome,
        origemId: stDaFila ? stDaFila.origemId : seq.id,
        origemNome: stDaFila ? stDaFila.origemNome : seq.nome,
        camadaId: camadaDaIdeia(st, grade),
        fonte: fonteDaIdeia(),
        falaDaFila: {
          usar: falaFuturaDaFila(fala),
          tetoS: tetoDaFala(fala),
          papel: str(fala.papel),
          seed: 0
        }
      };
    }
    return form;
  }
  function pastaDoProjeto() {
    try {
      var p = ponte();
      return str(p && p.pastaTrabalho ? p.pastaTrabalho() : "");
    } catch (e) { return ""; }
  }
  function temChaveDoResumo() {
    try {
      if (VIBE.ajustes && VIBE.ajustes.lerChave) {
        return !!str(VIBE.ajustes.lerChave("OPENROUTER_API_KEY"))
          .replace(/^\s+|\s+$/g, "");
      }
    } catch (e) { return false; }
    return true;  // caller antigo sem porta de Ajustes: não inventa bloqueio
  }
  function proxyParesDaSelecao(selecao) {
    try {
      if (VIBE.produzirProxies && VIBE.produzirProxies.paresPara) {
        return VIBE.produzirProxies.paresPara(selecao || []);
      }
    } catch (e) {}
    return [];
  }
  // A falta sai do PRÓPRIO chip: o rótulo vem da saída que ele está
  // oferecendo agora (voltar pra origem, no caso da cópia; passar a trabalhar
  // nesta, no caso do gesto). Assim ela nunca aponta um botão que não existe.
  function faltaDaSequencia(chip) {
    var saidas = (chip && chip.saidas) || [];
    var rotulo = saidas.length ? str(saidas[0].rotulo) : "";
    if (!rotulo) {
      return FALTA_SEQ_OUTRA + " Abra a sequência certa no Premiere antes de disparar.";
    }
    return FALTA_SEQ_OUTRA + FALTA_SEQ_ACAO + rotulo + FALTA_SEQ_FIM;
  }
  // «nunca gerar às cegas» (decisão 8): a lista de pendências em língua de
  // gente, no molde de largada.validar — o botão mostra a primeira.
  function faltasParaDisparar() {
    var st = linha();
    var faltas = [];
    var m = estado.marcadas;
    var mat = materiais(st);
    if (!mat && precisaDeLote()) {
      faltas.push(FALTA_LOTE);
      return faltas;
    }
    if (!mat) {
      // WP4b-2: fila sem lote — a fonte editorial precisa estar completa
      var fonteF = fonteDaIdeia();
      if (fonteF.tipo === "acervo_existente" && !fonteF.acervo) { faltas.push(FALTA_FONTE_ACERVO); }
      if (fonteF.tipo === "selecao_timeline" && !(fonteF.timelinePath && fonteF.timelineTotal > 0)) {
        faltas.push(FALTA_FONTE_SELECAO);
      }
      if (m.resumo && fonteF.tipo === "selecao_timeline") { faltas.push(FALTA_RESUMO_SEM_ACERVO); }
    }
    // anti-colisão no outro sentido: trabalho já rodando na linha (etapa 1/2/3
    // disparada no Manual) não ganha uma segunda corrente por cima
    if (sit("brutos", st) === "rodando" || sit("proxies", st) === "rodando" ||
        sit("decup", st) === "rodando") {
      faltas.push(FALTA_LINHA_OCUPADA);
      return faltas;
    }
    // M1: as etapas 7/8 também — a montagem manual e o resumo manual escrevem
    // os MESMOS arquivos da pasta de trabalho que os elos headless da fila
    if (montagemManualViva()) {
      faltas.push(FALTA_MONTANDO);
      return faltas;
    }
    if (resumoManualVivo()) {
      faltas.push(FALTA_RESUMINDO);
      return faltas;
    }
    if (!passosPrevistos(st).length) { faltas.push(FALTA_NADA); }
    if (m.resumo && !temChaveDoResumo()) { faltas.push(FALTA_CHAVE_RESUMO); }
    if (m.ideia) {
      var chip = chipDe(st);
      if (chip.estado !== "normal") {
        faltas.push(str(chip.titulo) || "Nenhuma sequência aberta no Premiere.");
      } else if (str(chip.divergencia)) {
        // decisão 31: o chip fala CALMO quando a sequência aberta diverge do
        // vínculo (o titulo dele é um recado, não um bloqueio — e a etapa 8
        // precisa dele assim). Mas a fila não parte no escuro: ela montaria na
        // aberta, e a batida/estilo que o editor ajustou moram na outra.
        faltas.push(faltaDaSequencia(chip));
      }
      if (!gradeComBpm(st)) { faltas.push(FALTA_GRADE); }
      var estilo = escolhaDeEstilo();
      if (!estilo || !estilo.ligado || !estilo.receita) { faltas.push(FALTA_ESTILO); }
      var fala = leituraDaFala();
      if (!fala.papel) { faltas.push(FALTA_FALA); }
      else if (fala.adotada) { faltas.push(FALTA_FALA_ADOTADA); }
      else if (fala.ligada && !fala.blocos.length && !falaFuturaDaFila(fala)) {
        faltas.push(FALTA_FALA_ROTEIRO);
      }
      else if (fala.ligada && roteiroEstourou(fala)) { faltas.push(FALTA_FALA_ESTOURO); }
    }
    // wp9: movimento sem PROXY marcada e sem LEITURA do disco — a fila não
    // parte por ignorância: acorda o card (idempotente) e pede pra conferir.
    // Com a leitura feita, vale a régua do motor (marque PROXY / decisão).
    if (m.movimento && !m.proxies && estado.semProxyAvisado !== true &&
        !estaVerde("proxies", st) && leituraDosProxies() === false) {
      pedirConferenciaDosProxies();
      faltas.push(FALTA_CONFERIR_PROXIES);
    }
    if (faltas.length) { return faltas; }
    var M = motorL();
    if (!M || !M.validar) { return ["O motor da fila não carregou. Reabra o painel."]; }
    return M.validar(formDaFila(st, false)) || [];
  }
  // null = não sei (dono da etapa 2 ausente); true/false = houve leitura?
  function leituraDosProxies() {
    var P = VIBE.produzirProxies || null;
    if (!P || typeof P.temLeitura !== "function") { return null; }
    try { return P.temLeitura() === true; } catch (e) { return null; }
  }
  function pedirConferenciaDosProxies() {
    var P = VIBE.produzirProxies || null;
    try { if (P && typeof P.garantirConferencia === "function") { P.garantirConferencia(); } } catch (e) {}
  }
  function gestoSemProxy() { return { tipo: "semproxy", rotulo: SEM_PROXY_ROTULO }; }
  function seguirSemProxy() {
    estado.semProxyAvisado = true;
    lembrarArmacao();
    toast(SEM_PROXY_TOAST, "aviso");
    publicarNaCasca();
    return dados();
  }
  function voltarAExigirProxy() {
    estado.semProxyAvisado = false;
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }

  // WP6 (gravação de 25/08, cenário G — «gates em série»): o preflight é
  // ÚNICO — todas as pendências de uma vez, cada uma com o gesto que a
  // resolve (abrir a caixa ou a dobra certa; ir aos Ajustes pela casca).
  // Nada de descobrir a próxima só depois de resolver a anterior.
  function gestoDaFalta(texto) {
    var t = str(texto);
    if (t === FALTA_LOTE) { return { tipo: "caixa", k: "backup", rotulo: "abrir IMPORTAR VÍDEOS" }; }
    if (/Já existe um acervo chamado/i.test(t)) {
      return { tipo: "caixa", k: "backup", rotulo: "abrir IMPORTAR VÍDEOS" };
    }
    if (t === FALTA_FONTE_ACERVO || t === FALTA_RESUMO_SEM_ACERVO || /qual acervo existente/i.test(t)) {
      return estado.marcadas.ideia ? { tipo: "ideia", rotulo: "escolher o acervo" } : { tipo: "nenhum" };
    }
    if (t === FALTA_FONTE_SELECAO || /Capture a seleção/i.test(t)) { return { tipo: "ideia", rotulo: "capturar a seleção" }; }
    if (t === FALTA_GRADE || /Configure a música/i.test(t)) { return { tipo: "config", k: "musica", rotulo: "abrir música e batida" }; }
    if (t === FALTA_ESTILO) { return { tipo: "config", k: "estilo", rotulo: "abrir estilo" }; }
    if (t === FALTA_FALA || t === FALTA_FALA_ROTEIRO || t === FALTA_FALA_ESTOURO || t === FALTA_FALA_ADOTADA) {
      return { tipo: "config", k: "fala", rotulo: "abrir fala on/off" };
    }
    if (t === FALTA_CONFERIR_PROXIES) {
      return { tipo: "caixa", k: "proxies", rotulo: "conferir os proxies", alternativa: gestoSemProxy() };
    }
    if (/marque PROXY/i.test(t)) {
      return { tipo: "caixa", k: "proxies", rotulo: "marcar PROXY", alternativa: gestoSemProxy() };
    }
    if (/marque Decupar movimento/i.test(t)) { return { tipo: "caixa", k: "movimento", rotulo: "marcar Decupar movimento" }; }
    if (/Decupar fala» não está marcada/i.test(t)) { return { tipo: "caixa", k: "fala", rotulo: "marcar Decupar fala" }; }
    if (/fala marcada para todos os arquivos/i.test(t)) { return { tipo: "config", k: "fala", rotulo: "escolher os arquivos de fala" }; }
    if (/Marque Backup/i.test(t)) { return { tipo: "caixa", k: "backup", rotulo: "marcar IMPORTAR VÍDEOS" }; }
    if (t.indexOf(FALTA_CHAVE_RESUMO.slice(0, 28)) === 0) { return { tipo: "aba", aba: "config", rotulo: "abrir Ajustes" }; }
    return { tipo: "nenhum" };
  }
  function pendencias() {
    var st = linha(), vistos = {}, out = [], i, t, extra = [];
    var base = faltasParaDisparar();
    var bloqueio = base.length && (base[0] === FALTA_LOTE || base[0] === FALTA_LINHA_OCUPADA ||
      base[0] === FALTA_MONTANDO || base[0] === FALTA_RESUMINDO);
    if (base.length && !bloqueio) {
      try {
        var M = motorL();
        extra = M && M.validar ? (M.validar(formDaFila(st, false)) || []) : [];
      } catch (e) { extra = []; }
    }
    var todas = base.concat(extra);
    // wp9: «ainda não conferi» e «marque PROXY» são a MESMA causa (proxy
    // sem leitura); com a primeira na lista, a régua do motor não repete
    var pedindoLeitura = base.indexOf(FALTA_CONFERIR_PROXIES) >= 0;
    for (i = 0; i < todas.length; i++) {
      t = str(todas[i]);
      if (!t || own(vistos, t)) { continue; }
      if (pedindoLeitura && /marque PROXY/i.test(t)) { continue; }
      vistos[t] = true;
      out.push({ texto: t, gesto: gestoDaFalta(t) });
    }
    return out;
  }
  function resolverPendencia(p) {
    var g = (p && p.gesto) || {};
    if (g.tipo === "semproxy") { return seguirSemProxy(); }
    if (g.tipo === "caixa") {
      if (!estado.marcadas[g.k]) { marcar(g.k); } else { publicarNaCasca(); }
      return dados();
    }
    if (g.tipo === "config") {
      if (!estado.marcadas.ideia) { marcar("ideia"); }
      if (estado.config !== g.k) { abrirConfig(g.k); }
      return dados();
    }
    if (g.tipo === "ideia") {
      if (!estado.marcadas.ideia) { marcar("ideia"); } else { publicarNaCasca(); }
      return dados();
    }
    if (g.tipo === "aba") {
      // R13: quem muda a tela é a casca (produzir-ui.js), nunca a fila
      try { if (VIBE.produzirUi && VIBE.produzirUi.navegar) { VIBE.produzirUi.navegar(g.aba); } } catch (e) {}
      return dados();
    }
    return dados();
  }

  // ------------------------------------------------------------- o disparo
  function disparar() {
    if (estado.disparando) { return Promise.resolve(dados()); }
    var fase = faseDaFila();
    if (fase !== "armando" && fase !== "cancelada") { return Promise.resolve(dados()); }
    var faltas = faltasParaDisparar();
    if (faltas.length) {
      toast(faltas[0], "aviso");
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    var st = linha();
    var M = motorL(), c = correnteDaPonte();
    if (!M || !M.montarPlano || !c || !c.disparar) {
      estado.erro = "O motor da fila não carregou. Reabra o painel.";
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    var form = formDaFila(st, true);
    // B4: o que dispara tem que ser O MESMO que o gate validou — se o
    // congelamento falhou agora (o roteiro de fala não gravou), aborta com
    // falta leiga em vez de partir com a armação vazia
    if (estado.marcadas.ideia && !((form.ideia || {}).args || []).length) {
      toast(FALTA_CONGELAR, "erro");
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    var faltasFinais = M.validar(form) || [];
    if (faltasFinais.length) {
      toast(faltasFinais[0], "aviso");
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    var plano = M.montarPlano(form);
    plano.filaId = "producao-" + plano.idLote;
    estado.disparando = true;
    estado.erro = "";
    publicarNaCasca();
    return Promise.resolve(c.disparar(plano)).then(function () {
      estado.disparando = false;
      // A2: a tela vira «rodando» AGORA e a armação sai do DOM com a dobra
      // junto — quem recolhe é o soltarConfigForaDaArmacao, no publicarNaCasca
      // do fim desta função (depois de estado.plano existir, que é quando a
      // fase muda de verdade). Um disparo que FALHA não recolhe nada: a
      // armação continua na tela, com o assistente onde estava.
      estado.pouso = "";
      estado.pousoErro = "";
      _graceAte = agora() + 90000;    // até o 1º heartbeat do maestro
      _jobFechado = "";
      _falhaAvisada = "";
      registrarLote(plano);
      estado.lote = refDoPlano(plano);
      estado.plano = plano;
      lembrarArmando(false);
      garantirJob(plano);
      acompanhar();
      toast(TOAST_DISPAROU, "ok");
      publicarNaCasca();
      return dados();
    }, function (e) {
      estado.disparando = false;
      estado.erro = str(e && e.message) || "não consegui disparar a fila";
      publicarNaCasca();
      return dados();
    });
  }
  function garantirJob(plano) {
    try {
      if (VIBE.fila && VIBE.fila.registrar && plano && plano.filaId) {
        VIBE.fila.registrar({ id: str(plano.filaId), tipo: "producao", origem: "voce",
          rotulo: "FILA — " + str(plano.nomeLote || plano.nomeBin || "Lote") });
      }
    } catch (e) {}
  }
  // ✕ cancelar: pede a parada cooperativa e PERMANECE na FILA (decisão 27) —
  // o maestro encerra a etapa atual e o plano vira «cancelada» no disco.
  function cancelar() {
    var c = correnteDaPonte();
    if (estado.cancelando || !estado.lote || !c || !c.cancelar) {
      return Promise.resolve(dados());
    }
    estado.cancelando = true;
    estado.erro = "";
    publicarNaCasca();
    return Promise.resolve(c.cancelar(estado.lote)).then(function () {
      toast(TOAST_CANCELANDO, "info");
      return sincronizar();
    }, function (e) {
      estado.cancelando = false;
      estado.erro = str(e && e.message) || "não consegui pedir o cancelamento";
      publicarNaCasca();
      return dados();
    });
  }
  // heartbeat morto: retomar é disparar o MESMO plano de novo — o maestro
  // pula por arquivo o que já está pronto (a porta retomar da ponte).
  function retomar(opcoes) {
    var c = correnteDaPonte();
    if (!estado.lote || !c || !c.retomar) { return Promise.resolve(dados()); }
    return Promise.resolve(c.retomar(estado.lote, opcoes)).then(function () {
      _graceAte = agora() + 90000;
      _jobFechado = "";
      _falhaAvisada = "";
      var novo = null;
      try { novo = c.ler(estado.lote); } catch (e) { novo = null; }
      if (novo) { estado.plano = novo; }
      garantirJob(estado.plano);
      acompanhar();
      publicarNaCasca();
      return dados();
    }, function (e) {
      estado.erro = str(e && e.message) || "não consegui retomar a fila";
      publicarNaCasca();
      return dados();
    });
  }
  // wp7c/C3: refazer UM elo é a mesma retomada, com filtro — o maestro pula
  // todos os outros e preserva as saídas deles (nada de backup e proxies de
  // novo por causa do resumo). Elo fora do contrato não vira retomada completa
  // por engano: é no-op, e a tela fica como está.
  function refazerElo(elo) {
    elo = str(elo);
    if (!ROTULO_PENDENCIA.hasOwnProperty(elo)) { return Promise.resolve(dados()); }
    return retomar({ elos: [elo] });
  }
  // wp5g/G2: «completar e refazer a ideia». O CONTEÚDO do plano (argv com a
  // reserva marcada + retomada filtrada só no elo da ideia) é do motor, como
  // montarPlano; disparar continua sendo a porta única da ponte — o maestro
  // pula tudo o que já está pronto e só a ideia roda de novo.
  function completarERefazer() {
    return refazerIdeiaCom({ completarCom: pilhasParaCompletar() });
  }
  // wp5g/G2 (decisão do dono): sobra com «a minha ordem» tem gesto próprio — o
  // Diretor re-escolhe DENTRO do mesmo elenco para caber nos cortes. Mesmo
  // mecanismo do completar: refaz só o elo da ideia.
  function resumirERefazer() {
    return refazerIdeiaCom({ resumir: true });
  }
  function refazerIdeiaCom(gesto) {
    var c = correnteDaPonte(), M = motorL();
    var pedido = { completarCom: (gesto && gesto.completarCom) || [],
      resumir: !!(gesto && gesto.resumir) };
    if ((!pedido.completarCom.length && !pedido.resumir) || !estado.lote ||
        !c || !c.ler || !c.disparar || !M || !M.planoRefazendoIdeia) {
      return Promise.resolve(dados());
    }
    var doDisco = null;
    try { doDisco = c.ler(estado.lote); } catch (eLer) { doDisco = null; }
    var novo = M.planoRefazendoIdeia(doDisco, pedido);
    if (!novo) {
      estado.erro = BAL_ERRO;
      publicarNaCasca();
      return Promise.resolve(dados());
    }
    estado.erro = "";
    return Promise.resolve(c.disparar(novo)).then(function () {
      _graceAte = agora() + 90000;
      _jobFechado = "";
      _falhaAvisada = "";
      estado.lote = refDoPlano(novo);
      estado.plano = novo;
      lembrarArmando(false);
      garantirJob(novo);
      acompanhar();
      publicarNaCasca();
      return dados();
    }, function (e) {
      estado.erro = str(e && e.message) || BAL_ERRO;
      publicarNaCasca();
      return dados();
    });
  }
  // volta às caixas NESTA sessão (o plano terminado continua no disco e no
  // relatório do lote; nada é apagado)
  function rearmar() {
    pararRelogio();
    estado.plano = null;
    estado.lote = null;
    estado.pouso = "";
    estado.pousoErro = "";
    estado.erro = "";
    publicarNaCasca();
    return dados();
  }
  // «fazer mais neste acervo»: o mesmo material, armação nova — as caixas
  // voltam em branco e o que já ficou pronto é herdado (nada se refaz)
  function maisNesteAcervo() {
    var zero = estadoInicial();
    if (estado.plano && str(estado.plano.idLote)) { lembrarRearme(estado.plano.idLote); }
    rearmar();
    estado.marcadas = zero.marcadas;
    estado.movimentoAuto = false;
    estado.config = "";
    lembrarArmando(true);
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }
  // «nova fila com outro material»: o lote desta rodada sai de «o material»
  // nos Brutos (a etapa 1 volta a aceitar cartão, pasta ou bin), a armação e a
  // fonte da ideia zeram. Gravação de 25/08: «rearmar» limpava as etapas e
  // IMPORTAR VÍDEOS continuava inativo, porque o lote anterior seguia sendo
  // «o material» e o modo ficava fossilizado em «pasta».
  function armarOutraFila() {
    var p = estado.plano || null, zero = estadoInicial();
    try {
      var b = donoDosBrutos();
      if (b && b.dispensarLote && p) { b.dispensarLote(str(p.idLote)); }
      if (b && b.trocarOrigem) { b.trocarOrigem(); }
    } catch (eBrutos) {}
    rearmar();
    estado.marcadas = zero.marcadas;
    estado.movimentoAuto = false;
    estado.fonteIdeia = zero.fonteIdeia;
    // outro material, outra direção: as reservas e o consentimento de
    // repetição eram da fila anterior (em «fazer mais neste acervo» ficam)
    estado.direcao = zero.direcao;
    estado.semProxyAvisado = false;
    estado.config = "";
    lembrarArmando(true);
    lembrarArmacao();
    publicarNaCasca();
    return dados();
  }

  // ----------------------------------------------------- acompanhar o plano
  function pararRelogio() {
    try {
      if (_relogio && typeof clearInterval === "function") { clearInterval(_relogio); }
    } catch (e) {}
    _relogio = null;
  }
  function acompanhar() {
    pararRelogio();
    if (typeof setInterval !== "function") { return; }
    _relogio = setInterval(sincronizar, 1500);
    try { if (_relogio && _relogio.unref) { _relogio.unref(); } } catch (e) {}
  }
  // (26/08, aceite vivo S4) o pouso é gravado no plano em disco por fora
  // (ponte → maestro) e o relógio relê o disco 1,5 s depois: se a escrita ainda
  // não pousou, o disco diz «pendente» e a ideia aterrissava DE NOVO — na
  // segunda ST vazia da família («Reels evento» recebeu a mesma ideia). Para o
  // MESMO lote, a memória do painel é a verdade mais adiantada.
  function fundirPouso(atual, novo) {
    var a = atual && atual.aterrissagem, n = (novo && novo.aterrissagem) || {};
    if (!a || !novo || str(atual.idLote) !== str(novo.idLote)) { return novo; }
    var fund = null;
    if (str(a.ideia) === "concluida" && str(n.ideia) !== "concluida") {
      fund = fund || copia(n); fund.ideia = "concluida";
      fund.ideiaSeq = a.ideiaSeq || n.ideiaSeq || null;
    }
    if (str(a.estado) === "concluida" && str(n.estado) === "pendente") {
      fund = fund || copia(n); fund.estado = "concluida";
      fund.em = a.em || n.em || ""; fund.resultado = a.resultado || n.resultado || null;
    }
    if (fund) { novo.aterrissagem = fund; }
    return novo;
  }
  // idempotência em RAM, por lote: o que já pousou nesta sessão não pousa de novo
  var _pousoFeito = {};
  function chaveDoPlano(plano) { return str(plano && (plano.idLote || plano.caminhoPlano)); }
  function lembrarPousoFeito(plano, parte) {
    var k = chaveDoPlano(plano);
    if (!k) { return; }
    _pousoFeito[k] = _pousoFeito[k] || {};
    _pousoFeito[k][parte] = true;
  }
  // relê o plano do disco, espelha no job da fila global e publica na casca.
  // É o MESMO relógio-padrão das etapas 1 e 3 (1,5 s; o progresso mora no
  // plano em disco porque o maestro roda destacado).
  function sincronizar() {
    // F0: em segundo plano, o projeto trocou — o lote era do outro projeto;
    // o acompanhamento acaba aqui (o mesmo desfecho do parar() antigo)
    if (_emFundo && chaveDosLotes() !== _fundoProjeto) {
      encerrarDeVez();
      return dados();
    }
    if (estado.lote) {
      var c = correnteDaPonte(), novo = null;
      if (c && c.ler) {
        try { novo = c.ler(estado.lote); } catch (e) { novo = null; }
      }
      if (novo) { estado.plano = fundirPouso(estado.plano, novo); }
    }
    espelharNoJob();
    var fase = faseDaFila();
    if (fase !== "rodando") { estado.cancelando = false; pararRelogio(); }
    // F0: a aterrissagem mexe no projeto do Premiere e tem estados que pedem o
    // gesto do editor (grade sumiu, pouso falhou) — sem a aba na tela ela
    // espera; o iniciar() da volta à aba sincroniza e pousa.
    if (!_emFundo && estado.plano &&
        str((estado.plano.estado || {}).fase) === "concluida") {
      var pouso = conferirEAterrissar(estado.plano);
      if (pouso && pouso["catch"]) { pouso["catch"](function () {}); }
    }
    publicarNaCasca();
    return dados();
  }
  function espelharNoJob() {
    var p = estado.plano;
    if (!p || !p.filaId || !VIBE.fila) { return; }
    var M = motorL(), pr = null;
    try { pr = M && M.progressoDoPlano ? M.progressoDoPlano(p) : null; } catch (e) { pr = null; }
    if (!pr) { return; }
    var fila = VIBE.fila, id = str(p.filaId);
    if (pr.terminou) {
      if (_jobFechado === id) { return; }
      _jobFechado = id;
      try { fila.atualizar(id, { feito: 0, total: 0, etapa: "", itens: [] }, pr.rotulo); } catch (e0) {}
      if (pr.fase === "concluida") { try { fila.concluir(id); } catch (e1) {} }
      else if (pr.fase === "cancelada") { try { fila.descartar(id); } catch (e2) {} }
      else { try { fila.falhar(id, pr.erro || pr.rotulo); } catch (e3) {} }
      return;
    }
    if (vivaAgora(p)) {
      // wp7b/B3+B4: o rodapé recebe a MESMA régua do cartão (as etapas ARMADAS
      // desta rodada, não o dicionário fixo de 6) e o relógio MEDIDO do brain.
      // etaSeg vai sempre, zero inclusive: sem zerar, a estimativa da cópia
      // ficaria pendurada no rodapé durante o movimento, que não tem ETA.
      var passos = passosDaVez(p);
      var novo = { feito: pr.feito, total: pr.total,
        etapa: pr.etapa, itens: pr.itens,
        etaSeg: pr.etaSeg > 0 ? pr.etaSeg : 0,
        decorridoSeg: pr.decorridoSeg || 0 };
      if (passos.length > 0) {
        novo.etapaIndice = passoAtual(p, passos);
        novo.etapaTotal = passos.length;
      }
      try { fila.atualizar(id, novo, pr.rotulo); } catch (e4) {}
      return;
    }
    // heartbeat morto + fase não-terminal: falha honesta, UMA vez
    if (_falhaAvisada === id) { return; }
    _falhaAvisada = id;
    try { fila.falhar(id, FALHA_HONESTA_JOB); } catch (e5) {}
  }

  // ------------------------------------------------- F5c · a aterrissagem
  // Idempotente por plano.aterrissagem: material só com estado "pendente";
  // ideia só com aterrissagem.ideia "pendente" (e a saída ok da corrente).
  function conferirEAterrissar(plano) {
    var a = plano.aterrissagem || {};
    var feito = _pousoFeito[chaveDoPlano(plano)] || {};
    var temMaterial = str(a.estado) === "pendente" && !feito.material;
    var temIdeia = str(a.ideia) === "pendente" && !feito.ideia &&
      ((plano.saidas || {}).ideia || {}).ok === true;
    if (!temMaterial && !temIdeia) {
      if (estado.pouso === "aterrissando") { estado.pouso = ""; }
      return null;
    }
    // grade-sumiu/falhou esperam o GESTO do editor (estado-com-saídas)
    if (_pousando || estado.pouso === "grade-sumiu" || estado.pouso === "falhou") { return null; }
    _pousando = true;
    estado.pouso = "aterrissando";
    publicarNaCasca();
    var aterr = {
      estado: str(a.estado) || "pendente",
      em: str(a.em || ""),
      resultado: a.resultado || null
    };
    if (a.ideia !== undefined) { aterr.ideia = a.ideia; }
    if (a.ideiaSeq) { aterr.ideiaSeq = a.ideiaSeq; }
    var passo = Promise.resolve(null);
    if (temMaterial) {
      passo = passo.then(function () {
        return aterrissarMaterial(plano);
      }).then(function (resultado) {
        aterr.estado = "concluida";
        aterr.em = new Date().toISOString();
        aterr.resultado = resultado;
        lembrarPousoFeito(plano, "material");
        return marcarPouso(plano, aterr);
      });
    }
    if (temIdeia) {
      passo = passo.then(function () {
        // SPEC §4.4: a grade REAL, conferida na régua, ANTES de plantar
        return VIBE.fluxoGrade.lerGridReal(str((plano.ideia || {}).camadaId),
          str((plano.ideia || {}).sequenceId));
      }).then(function (g) {
        if (!g || !(Number(g.n) > 0)) {
          estado.pouso = "grade-sumiu";     // estado-com-saídas; NADA plantado
          return null;
        }
        return aterrissarIdeia(plano, aterr);
      });
    }
    return passo.then(function () {
      _pousando = false;
      if (estado.pouso === "aterrissando") { estado.pouso = ""; }
      publicarNaCasca();
      return dados();
    }, function (e) {
      _pousando = false;
      estado.pouso = "falhou";
      estado.pousoErro = str(e && e.message) || "não consegui importar o resultado";
      // a cópia pode ter NASCIDO antes da falha (a duplicação é o primeiro
      // passo, e o corte vem depois): se ela ficou na frente no Premiere, o
      // quadro de cima estaria afirmando a sequência antiga
      relerSequencia();
      publicarNaCasca();
      return dados();
    });
  }
  // a IDEIA: a porta única do fluxo (o miolo do resultado pendente). O
  // nomeNovo nasce LÁ, na aterrissagem (a próxima letra livre) — nunca congelado.
  function aterrissarIdeia(plano, aterr) {
    var saida = (plano.saidas || {}).ideia || {};
    var ideia = plano.ideia || {};
    // duckingPath fica vazio DE PROPÓSITO: abaixar a música pede o nó do
    // clipe no host, que a corrente headless não conhece — a fila não abaixa
    // a música escondida (o roteiro F5 declara a saída manual, na aba Livre)
    return Promise.resolve(VIBE.montagemUI.aterrissarIdeia({
      sequenceId: str(ideia.sequenceId),
      sequenceName: str(ideia.sequenceName),
      clipsPath: str(saida.clipsPath),
      duckingPath: "",
      duckingAlvoNodeId: ""
    })).then(function (alvo) {
      aterr.ideia = "concluida";
      aterr.ideiaSeq = { id: str(alvo && alvo.id), nome: str(alvo && alvo.nome) };
      lembrarPousoFeito(plano, "ideia");
      if (aterr.estado === "pendente") { aterr.estado = "concluida"; }
      if (!aterr.em) { aterr.em = new Date().toISOString(); }
      return marcarPouso(plano, aterr).then(function () {
        // A promise da montagem só prova que a cópia recebeu os cortes. Quem
        // prova que ela ficou aberta é uma NOVA fotografia do Premiere, depois
        // do evalScript que chamou openSequence (o host pode atualizar no tick
        // seguinte). O sucesso depende da identidade, nunca apenas do nome.
        return relerSequencia().then(function (ctx) {
          var ativaId = str(ctx && (ctx.sequenceID || ctx.sequenceId || ctx.id));
          if (ativaId && ativaId === aterr.ideiaSeq.id) {
            toast("“" + aterr.ideiaSeq.nome + "” aberta agora — a ideia da fila " +
              "entrou numa cópia; a sua sequência ficou intacta.", "ok");
          } else {
            toast("“" + aterr.ideiaSeq.nome + "” foi montada, mas não ficou aberta " +
              "no Premiere. Abra essa sequência no painel Projeto.", "info");
          }
          return alvo;
        });
      });
    });
  }
  // o MATERIAL: a meia-lua do prepAterrissar, pelas MESMAS portas da ponte
  function aterrissarMaterial(plano) {
    var c = correnteDaPonte();
    if (!c || !c.importarPasta) {
      return Promise.reject(new Error("a ponte com o projeto não carregou"));
    }
    var arquivos = [], mapa = plano.mapa || {}, k;
    for (k in mapa) {
      if (own(mapa, k) && str(mapa[k])) { arquivos.push(str(mapa[k])); }
    }
    if (!arquivos.length) { arquivos = (plano.selecao || []).slice(); }
    var bin = str(plano.nomeBin || plano.nomeLote || "BRUTOS");
    // WP4b: material que já é uma bin do Premiere não se importa de novo — os
    // originais estão no projeto; só os proxies e as sequências pousam (numa
    // bin com o nome do acervo)
    // …e o mesmo vale para o material vindo de um acervo já decupado (WP4b-2):
    // os originais já estão no projeto — importar de novo só deixava uma bin
    // vazia com o nome do acervo (visto ao vivo)
    var jaNoProjeto = !!((plano.bin && str(plano.bin.nodeId)) || (plano.acervo && str(plano.acervo.nome)));
    var resultado = { importados: 0, jaEstavam: 0, anexados: 0, comProxy: 0,
      xmls: 0, nomesXml: [], bin: plano.bin && str(plano.bin.nodeId) ? str(plano.bin.nome || bin) : bin };
    var importar = (jaNoProjeto || !arquivos.length)   // sem lote: nada a importar
      ? Promise.resolve({ importados: 0, jaEstavam: arquivos.length })
      : Promise.resolve(c.importarPasta(arquivos, bin));
    return importar.then(function (r) {
      resultado.importados = (r && r.importados) || 0;
      resultado.jaEstavam = (r && r.jaEstavam) || 0;
      var p = ponte();
      if (!p || !p.proxies || !p.proxies.anexarExistentes) { return null; }
      return Promise.resolve(p.proxies.anexarExistentes("")).then(function (a) {
        resultado.anexados = (a && a.anexados) || 0;
        resultado.comProxy = resultado.anexados + ((a && a.jaTinha) || 0);
      }, function () {});
    }).then(function () {
      var xmls = (plano.saidas && plano.saidas.xmls) || [];
      if (!xmls.length || !c.importarXmls) { return null; }
      return Promise.resolve(c.importarXmls(xmls, bin)).then(function (x) {
        resultado.xmls = (x && x.importados) || 0;
        resultado.nomesXml = (x && x.nomes) || [];
      }, function () {});
    }).then(function () {
      registrarDecupagens(plano, resultado);
      return resultado;
    });
  }
  // o espelho enxuto do prepRegistrarDecupagens: sem este ponteiro a
  // decupagem existe no disco e a aba Takes não a enxerga (bug real de 28/jul)
  function registrarDecupagens(plano, resultado) {
    var xmls = (plano.saidas && plano.saidas.xmls) || [];
    var dec = {}, tem = false, i;
    for (i = 0; i < xmls.length; i++) {
      var man = str(xmls[i]).replace(/\\/g, "/").replace(/\.xml$/i, "_manifest.json");
      var base = man.split("/").pop();
      if (/^DECUPADO_FALA_manifest\.json$/i.test(base)) { dec.fala = man; }
      else if (/^MOVIMENTO_FALA_manifest\.json$/i.test(base)) { dec.movimento_fala = man; }
      else { dec.movimento = man; }
      tem = true;
    }
    if (!tem) { return; }
    try {
      var patch = { decupagens: dec };
      var nomeAcervoFresco = str((((plano.saidas || {}).acervo_fresco) || {}).nome);
      if (dec.movimento) {
        patch.acervos = {};
        patch.acervos[nomeAcervoFresco || str(plano.nomeLote || plano.nomeBin || "Lote")] =
          dec.movimento;
      } else if (dec.movimento_fala) {
        // B3: o mesmo ramo do prepRegistrarDecupagens original — sem ele o
        // espelho driftaria quando a fala-com-movimento entrar na fila
        patch.acervos = {};
        patch.acervos[str(plano.nomeLote || plano.nomeBin || "Fala com movimento")] =
          dec.movimento_fala;
      }
      ponte().salvarMemoria(patch);
      resultado.decupagens = tem ? "registrada no projeto" : "";
    } catch (e) {
      resultado.decupagens = "não registrada: confira se o projeto está salvo";
    }
  }
  function marcarPouso(plano, aterr) {
    var c = correnteDaPonte();
    if (!c || !c.marcarAterrissagem || !estado.lote) { return Promise.resolve(false); }
    return Promise.resolve(c.marcarAterrissagem(estado.lote, aterr)).then(function () {
      if (estado.plano) { estado.plano.aterrissagem = copia(aterr); }
      return true;
    });
  }
  // o gesto das saídas: tentar o pouso de novo (grade replantada / host de
  // volta). Duas partes, e as duas importam: sincronizar RELÊ o plano do disco
  // (é o que enxerga a grade replantada) e dispara o pouso quando a fila
  // concluiu; e o pouso forçado cobre a fila que parou no meio, que
  // sincronizar NUNCA aterrissa sozinha — sem ele o botão limpava o estado e
  // não importava nada, prometendo o que não fazia.
  function tentarPousoDeNovo() {
    estado.pouso = "";
    estado.pousoErro = "";
    sincronizar();
    if (!_pousando && estado.pouso === "") { return pousarAgora(); }
    return Promise.resolve(dados());
  }
  // A5: a fila que parou no meio (cancelada pelo editor, ou morta com o
  // computador) TAMBÉM deixou decupagem no disco — a corrente marca a
  // aterrissagem «pendente» logo no começo do executar(). Sozinho o pouso não
  // acontece (e não deve: quem mandou parar foi o editor), mas é o MESMO
  // pouso, pelas MESMAS portas, por um clique.
  function temMaterialPendente() {
    return str(((estado.plano || {}).aterrissagem || {}).estado) === "pendente";
  }
  function temIdeiaPendente() {
    var p = estado.plano || {};
    return str((p.aterrissagem || {}).ideia) === "pendente" &&
      ((p.saidas || {}).ideia || {}).ok === true;
  }
  function pousoPendente() {
    if (!estado.plano) { return false; }
    return temMaterialPendente() || temIdeiaPendente();
  }
  // o que ESTE clique vai fazer, derivado do plano — nunca uma promessa fixa
  function linhasDoPousoParado() {
    var out = [];
    if (temMaterialPendente()) {
      out.push(POUSO_PARADO_MATERIAL);
      // registrarDecupagens só escreve com XML na mão: sem isso a aba Takes
      // não recebe nada, e prometer que recebe seria mentira
      if ((((estado.plano || {}).saidas || {}).xmls || []).length) {
        out.push(POUSO_PARADO_TAKES);
      }
    }
    if (temIdeiaPendente()) { out.push(POUSO_PARADO_IDEIA); }
    return out;
  }
  function pousarAgora() {
    estado.pouso = "";
    estado.pousoErro = "";
    if (!estado.plano) { return Promise.resolve(dados()); }
    var passo = conferirEAterrissar(estado.plano);
    publicarNaCasca();
    return Promise.resolve(passo || dados());
  }
  // «aplicar o ritmo agora»: o aplicador REAL exportado pelo fluxo — a
  // partitura é a que o motor headless escreveu (RASCUNHO_A_ritmo.json)
  function aplicarRitmo() {
    var p = estado.plano || {};
    var saida = (p.saidas || {}).ideia || {};
    var alvo = (p.aterrissagem || {}).ideiaSeq || null;
    var pasta = str(saida.pasta);
    if (!pasta || !alvo || !alvo.id) {
      toast("Não achei a partitura de ritmo desta ideia.", "aviso");
      return Promise.resolve(dados());
    }
    var porta = VIBE.diretorCriativoUI;
    if (!porta || !porta.aplicarRitmo) {
      toast("O aplicador de ritmo não carregou. Reabra o painel.", "erro");
      return Promise.resolve(dados());
    }
    return Promise.resolve(porta.aplicarRitmo(pasta + "/RASCUNHO_A_ritmo.json", alvo))
      .then(function (r) {
        r = r || {};
        if (!r.existe || !(Number(r.planejados) > 0)) {
          toast("Esta receita não planejou rampas de velocidade — nada a aplicar.", "info");
        } else if (Number(r.falhas) > 0) {
          toast((Number(r.aplicados) || 0) + " ajuste(s) de ritmo aplicados · " +
            r.falhas + " falharam — revise os cortes indicados.", "aviso");
        } else {
          toast((Number(r.aplicados) || 0) + " ajuste(s) de ritmo aplicados na cópia.", "ok");
        }
        return dados();
      }, function (e) {
        toast("Não consegui aplicar o ritmo: " +
          (str(e && e.message) || "erro no host"), "erro");
        return dados();
      });
  }

  // ------------------------------------------------------------- passos
  // A lista é CONGELADA no plano (etapas): recalcular a cada tick mudaria o
  // denominador do «etapa k de N» conforme as etapas concluíssem.
  function passosDaVez(p) {
    p = p || estado.plano || {};
    var e = p.etapas || {}, out = [];
    if (p.modo === "cartao" && e.backup !== false) { out.push("backup"); }
    if (e.proxies) { out.push("proxies"); }
    if (e.movimento) { out.push("movimento"); }
    if (e.fala) { out.push("fala"); }
    if (e.resumo) { out.push("resumo"); }
    if (e.ideia) { out.push("ideia"); }
    return out;
  }
  function passoAtual(p, passos) {
    var fase = str(((p || {}).estado || {}).fase);
    var ix = ORDEM_FASES.indexOf(fase);
    if (ix < 0) { return 1; }
    var k = 0, i;
    for (i = 0; i < passos.length; i++) {
      if (ORDEM_FASES.indexOf(FASE_DO_PASSO[passos[i]]) <= ix) { k++; }
    }
    if (k < 1) { k = 1; }
    if (k > passos.length) { k = passos.length; }
    return k;
  }

  // ------------------------------------------------- tempos medidos (dono)
  // Sempre PASSADOS — os carimbos que a corrente deixa no plano em disco
  // (por isso sobrevivem a fechar/reabrir o painel); a soma e o formato leigo
  // são do motor (largada.temposDoPlano/fmtDuracao/horaLocal). Nunca vira
  // estimativa: a regra «SEM ETA» continua. Plano velho sem carimbos devolve
  // grupos vazios e a tela simplesmente OMITE — nada quebra, nada finge.
  function temposDo(p) {
    var M = motorL();
    if (!p || !M || !M.temposDoPlano || !M.fmtDuracao) { return null; }
    try { return M.temposDoPlano(p); } catch (e) { return null; }
  }
  function horaDe(iso) {
    var M = motorL();
    if (!iso || !M || !M.horaLocal) { return ""; }
    try { return M.horaLocal(iso); } catch (e) { return ""; }
  }
  // com a fila RODANDO: só as etapas que JÁ terminaram ganham «· levou N min»
  // — a etapa em curso não ganha número nenhum (medição, nunca previsão).
  // os grupos de tempo, na ordem: o rótulo que a tela usa, a chave do motor e
  // a fase a partir da qual o grupo já terminou (é ela que separa «medido» de
  // «ainda rodando» — e, numa retomada, o carimbo velho do que vai refazer).
  var GRUPOS_TEMPO = [
    { rot: "backup", chave: "backup", ate: "manifesto" },
    { rot: "proxies", chave: "proxies", ate: "proxies" },
    { rot: "decupagem", chave: "decupagem", ate: "fala" },
    { rot: "resumo", chave: "resumo", ate: "resumo" },
    { rot: "ideia", chave: "ideia", ate: "ideia" }
  ];
  function gruposFechados(p) {
    var t = temposDo(p), out = [], i, g;
    if (!t) { return out; }
    var ix = ORDEM_FASES.indexOf(str(((p || {}).estado || {}).fase));
    if (ix < 0) { return out; }
    for (i = 0; i < GRUPOS_TEMPO.length; i++) {
      g = GRUPOS_TEMPO[i];
      if (t[g.chave] === null || t[g.chave] === undefined) { continue; }
      if (ORDEM_FASES.indexOf(g.ate) >= ix) { continue; }   // ainda não terminou
      out.push(g);
    }
    return out;
  }
  function chavesFechadas(p) {
    var g = gruposFechados(p), out = [], i;
    for (i = 0; i < g.length; i++) { out.push(g[i].chave); }
    return out;
  }
  function linhasTempoRodando(p) {
    var M = motorL(), t = temposDo(p);
    if (!t || !M || !M.fmtDuracaoExata) { return []; }
    var g = gruposFechados(p), out = [], i;
    for (i = 0; i < g.length; i++) {
      out.push("✓ " + g[i].rot + " · levou " + M.fmtDuracaoExata(t[g[i].chave]));
    }
    return out;
  }
  // no cartão-relatório final: a linha compacta dos números + começou/terminou.
  // O backup aparece SEPARADO, no fim — NUNCA somado na decupagem. Nenhuma
  // comparação automática com «tempo humano»: o editor compara sozinho.
  function linhasTempoRelatorio(p) {
    var M = motorL(), t = temposDo(p);
    if (!t || !M || !M.fmtDuracaoExata) { return []; }
    var ordem = [
      ["decupagem", t.decupagem], ["proxies", t.proxies],
      ["resumo", t.resumo], ["ideia", t.ideia],
      ["backup", t.backup]
    ];
    var pedacos = [], linhas = [], i;
    for (i = 0; i < ordem.length; i++) {
      if (ordem[i][1] !== null && ordem[i][1] !== undefined) {
        pedacos.push(ordem[i][0] + " " + M.fmtDuracaoExata(ordem[i][1]));
      }
    }
    if (pedacos.length) { linhas.push("⏱ " + pedacos.join(" · ")); }
    var inicio = horaDe(t.iniciadoEm);
    if (inicio) {
      var fim = horaDe(t.terminouEm);
      linhas.push("começou às " + inicio + (fim ? ", terminou às " + fim : ""));
    }
    return linhas;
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
  function acoes(botoes) {
    var caixa = el("div", "pzf-acoes"), i;
    for (i = 0; i < botoes.length; i++) {
      if (botoes[i]) { caixa.appendChild(botoes[i]); }
    }
    return caixa;
  }
  function erroPousoParaEditor(mensagem) {
    var bruto = str(mensagem).trim();
    if (!/preflight da montagem falhou/i.test(bruto)) { return bruto; }
    var dados = null;
    try {
      var json = bruto.match(/\{[\s\S]*\}/);
      if (json) { dados = JSON.parse(json[0]); }
    } catch (e) { dados = null; }
    var falhas = Math.max(1, Number(dados && dados.falhas) || 1);
    var clipe = str(dados && dados.clipe);
    var motivo = str(dados && dados.motivo);
    if (/recorte invalido.*in\/out\/duracao/i.test(motivo)) {
      motivo = "o recorte ultrapassa a duração disponível";
    } else if (motivo) {
      motivo = "o recorte desse clipe não pôde ser validado";
    }
    return (falhas === 1 ? "1 clipe não pôde" : falhas + " clipes não puderam") +
      " entrar na cópia" + (clipe ? ": " + clipe : "") + ". " +
      "A timeline foi preservada." + (motivo ? " Motivo: " + motivo + "." : "");
  }
  function linhaDoRelatorio(l) {
    return el("div", "pzf-rel-l pzf-rel-" + str(l.tom || "ok"), str(l.texto));
  }
  // wp7c/C4: UM «falhou» por elo na tela. O relatório do motor já escreve
  // «Resumo do evento: falhou — …»; a linha da pendência diz o MESMO e leva o
  // botão — então a do relatório sai de cena em vez de virar eco vermelho.
  function pularLinhaDoRelatorio(linha, prefixos) {
    if (!prefixos || !prefixos.length) { return false; }
    var texto = str(linha && linha.texto), i;
    for (i = 0; i < prefixos.length; i++) {
      if (texto.indexOf(prefixos[i]) === 0) { return true; }
    }
    return false;
  }
  function pintarRelatorio(raiz, prefixosPulados) {
    var M = motorL(), linhas = [];
    try { linhas = M && M.linhasRelatorio ? M.linhasRelatorio(estado.plano) : []; }
    catch (e) { linhas = []; }
    var caixa = el("div", "pzf-rel"), i;
    for (i = 0; i < linhas.length; i++) {
      if (pularLinhaDoRelatorio(linhas[i], prefixosPulados)) { continue; }
      caixa.appendChild(linhaDoRelatorio(linhas[i]));
    }
    raiz.appendChild(caixa);
  }
  // wp7c/C2+C4: as pendências que o maestro carimba no plano quando um elo
  // armado terminou com erro sem derrubar a fila. Lista vazia, ausente ou de
  // plano antigo = nenhuma; elo desconhecido é ignorado (nunca um botão que
  // não sabe o que refaz).
  function pendenciasDoPlano(p) {
    var lista = ((p || {}).estado || {}).pendencias || [];
    var out = [], i, item, elo, temIdeia = false;
    for (i = 0; i < lista.length; i++) {
      item = lista[i] || {};
      elo = str(item.elo);
      if (ROTULO_PENDENCIA.hasOwnProperty(elo)) {
        if (elo === "ideia") { temIdeia = true; }
        // wp5g/G2: a pendência de VÃOS não é falha — a ideia saiu, com buracos
        // declarados. Tom e gesto são outros (completar, não «refazer»).
        out.push({ elo: elo, motivo: str(item.motivo),
          tipo: str(item.tipo) === "vaos" ? "vaos" : "erro",
          vaos: Number(item.vaos) || 0,
          indices: item.indices instanceof Array ? item.indices.slice() : [] });
      }
    }
    // D34: planos anteriores ao carimbo estado.pendencias já guardavam o
    // veredito no próprio elo. O fim global continua concluído, mas ideia
    // falhada nunca ganha verde nem perde a saída de refazer somente ela.
    if (!temIdeia && ideiaFalhouNoPlano(p)) {
      var ideia = (p || {}).ideia || {}, saida = ((p || {}).saidas || {}).ideia || {};
      out.push({ elo: "ideia", motivo: str(ideia.erro || saida.erro || ideia.motivo),
        tipo: "erro", vaos: 0, indices: [] });
    }
    return out;
  }
  function pendenciasDeErro(pend) {
    var out = [], i;
    for (i = 0; i < pend.length; i++) { if (pend[i].tipo !== "vaos") { out.push(pend[i]); } }
    return out;
  }
  function textoDaPendencia(item) {
    return ROTULO_PENDENCIA[item.elo] + PEND_FALHOU +
      (item.motivo ? " — " + item.motivo : "");
  }
  function prefixosDasPendencias(pend) {
    var out = [], i;
    for (i = 0; i < pend.length; i++) {
      out.push(ROTULO_PENDENCIA[pend[i].elo] + PEND_FALHOU);
    }
    return out;
  }
  function pintarPendencias(raiz, pend) {
    var i;
    for (i = 0; i < pend.length; i++) {
      (function (item) {
        var linha = el("div", "pzf-pend-elo");
        linha.appendChild(el("span", "pzf-rel-l pzf-rel-erro", textoDaPendencia(item)));
        linha.appendChild(botao(REFAZER_PENDENCIA[item.elo], "pzfila-mini",
          function () { return refazerElo(item.elo); }));
        raiz.appendChild(linha);
      })(pend[i]);
    }
  }
  // wp5g/G2: o balanço da ideia que a fila montou — o que faltou e o que
  // sobrou, com os números que o motor mediu (nunca uma contagem do painel).
  function ordemDoPlano(p) {
    try {
      var M = motorL();
      return M && M.ordemDoDiretor ? str(M.ordemDoDiretor(p)) : "ia";
    } catch (e) { return "ia"; }
  }
  function balancoDaIdeia(p) {
    var opcoes = ((((p || {}).saidas || {}).ideia || {}).resumo || {}).opcoes;
    if (!(opcoes instanceof Array)) { return null; }
    var i, bal;
    for (i = 0; i < opcoes.length; i++) {
      bal = (opcoes[i] || {}).balanco;
      if (bal && typeof bal === "object") { return bal; }
    }
    return null;
  }
  // muitos vãos viram uma faixa: «nº 1…69» diz o mesmo que 69 números e cabe
  function numerosDosVaos(lista) {
    if (!lista.length) { return ""; }
    if (lista.length > 6) { return " (nº " + lista[0] + "…" + lista[lista.length - 1] + ")"; }
    return " (nº " + lista.join(", ") + ")";
  }
  // wp5g/G2: quantos vãos ficaram vazios — do balanço quando a ideia SAIU com
  // buracos, da pendência quando ela nem chegou a sair (nenhum vão preenchido).
  function vaosVaziosDaFila(bal, pend) {
    if (bal && bal.vaos_vazios instanceof Array && bal.vaos_vazios.length) {
      return { n: bal.vaos_vazios.length, numeros: bal.vaos_vazios.slice() };
    }
    var i;
    for (i = 0; i < (pend || []).length; i++) {
      if (pend[i].tipo === "vaos" && pend[i].vaos > 0) {
        return { n: pend[i].vaos, numeros: pend[i].indices.slice() };
      }
    }
    return { n: 0, numeros: [] };
  }
  function pintarBalancoDaFila(raiz, p, pend) {
    var bal = balancoDaIdeia(p);
    var vaos = vaosVaziosDaFila(bal, pend);
    var vazios = vaos.numeros;
    var sobra = bal ? (Number(bal.sobra) || 0) : 0;
    if (!vaos.n && !sobra) { return; }
    var ordem = bal ? str(bal.ordem) : ordemDoPlano(p);
    var caixa = el("div", "pzf-bal"), i;
    if (vaos.n) {
      caixa.appendChild(el("div", "pzf-bal-t",
        (vaos.n === 1 ? BAL_VAZIO_1 : BAL_VAZIO_N.replace("N", String(vaos.n))) +
        numerosDosVaos(vazios) + BAL_VAZIO_EXPLICA));
      var linha = el("div", "pzf-acoes"), reservas = pilhasDeReserva();
      // pilha que JÁ é o elenco não vira botão de reserva (sem balanço, todas valem)
      var jaNoElenco = (bal && bal.fonte && bal.fonte.pilhas instanceof Array)
        ? bal.fonte.pilhas : [];
      for (i = 0; i < reservas.length; i++) {
        (function (pilha) {
          if (jaNoElenco.indexOf(pilha.id) >= 0) { return; }
          var on = estado.direcao.completarCom[pilha.id] === true;
          var b = botao(pilha.rot, "pzfila-mini pzf-pilha" + (on ? " pzf-on" : ""),
            function () { return marcarPilha(pilha.id); });
          b.setAttribute("aria-pressed", on ? "true" : "false");
          b.setAttribute("data-pilha", pilha.id);
          linha.appendChild(b);
        })(reservas[i]);
      }
      caixa.appendChild(linha);
      var completar = botao(BAL_COMPLETAR, "pzfila-mini pzf-completar", completarERefazer);
      if (!pilhasParaCompletar().length) {
        completar.disabled = true;
        completar.title = BAL_COMPLETAR_NOTA;
        try { completar.setAttribute("aria-disabled", "true"); } catch (eA) {}
      }
      caixa.appendChild(completar);
      caixa.appendChild(el("small", "pzf-nota", BAL_COMPLETAR_NOTA));
    }
    if (sobra > 0) {
      caixa.appendChild(el("div", "pzf-bal-t",
        sobra === 1 ? BAL_SOBRA_1 : BAL_SOBRA_N.replace("N", String(sobra))));
      // só faz diferença em «a minha ordem»: nas outras a curadoria já escolheu
      // quem entra, e «resumir» não teria o que reduzir
      if (ordem === "minha") {
        caixa.appendChild(botao(BAL_RESUMIR, "pzfila-mini pzf-resumir", resumirERefazer));
        caixa.appendChild(el("small", "pzf-nota", BAL_RESUMIR_NOTA));
      }
    }
    raiz.appendChild(caixa);
  }
  // B2: <detalhe> · <feito> de <total> <unidade> — o detalhe («copiando»,
  // «conferindo o backup», «analisando fontes») era descartado pelo cartão, e
  // com ele sumia a única pista do QUE o computador estava fazendo. Sem
  // detalhe não há sub-linha: número solto sem substantivo não informa nada.
  function linhaSubProgresso(pr) {
    var detalhe = str(pr && pr.etapa);
    if (!detalhe) { return ""; }
    var texto = "";
    if (pr.passos > 1 && pr.passo > 0) { texto += PASSE + pr.passo + "/" + pr.passos + " · "; }
    texto += detalhe;
    if (pr.total > 0) {
      texto += " · " + pr.feito + " de " + pr.total + (pr.unidade ? " " + pr.unidade : "");
    }
    return texto;
  }
  // B2: os bytes do ELO INTEIRO — a cópia já publicava e ninguém pintava. É a
  // régua que responde «falta muito?» num lote de 24 GB.
  function linhaBytesDoLote(pr) {
    var M = motorL();
    if (!pr || !M || !M.fmtBytes || !(pr.bytesTotalLote > 0)) { return ""; }
    return M.fmtBytes(pr.bytesFeitosLote) + " de " + M.fmtBytes(pr.bytesTotalLote) +
      (pr.mbps > 0 ? " · " + pr.mbps + TAXA : "");
  }
  // B1/B2 + wp7e/E2: «31 vídeos · 16 min 51 s de material · 24.0 GB» — o texto
  // é do motor (o mesmo que o relatório final usa); plano antigo, sem a seção
  // do material, omite.
  function linhaMaterialDo(p) {
    var M = motorL();
    if (!M || !M.linhaMaterial) { return ""; }
    try { return str(M.linhaMaterial(p)); } catch (e) { return ""; }
  }
  // wp7e/E1: a lista que o dono quer ver PREENCHENDO, dentro da própria área
  // de progresso — nunca atrás de um botão. Quem sabe o que aconteceu com
  // cada arquivo é o motor (que lê o corrente.json); aqui só se pinta.
  function listaDoPlano(p) {
    var M = motorL();
    if (!M || !M.listaPorArquivo) { return []; }
    try { return M.listaPorArquivo(p) || []; } catch (e) { return []; }
  }
  var TOM_DA_LINHA = {
    andando: " pzf-arq-vez", feito: " pzf-arq-ok",
    erro: " pzf-arq-erro", pulado: " pzf-arq-pulado"
  };
  function pintarListaArquivos(raiz, p) {
    var itens = listaDoPlano(p);
    if (!itens.length) { return; }
    var rola = itens.length > LISTA_ROLA;
    var caixa = el("div", "pzf-arqs" + (rola ? " pzf-arqs-rola" : ""));
    var vez = null, i, linha;
    for (i = 0; i < itens.length; i++) {
      linha = el("div", "pzf-arq" + (TOM_DA_LINHA[itens[i].estado] || ""),
        (itens[i].estado === "feito" ? "✓ " : "") + itens[i].nome +
        " · " + itens[i].texto);
      if (!vez && itens[i].estado === "andando") { vez = linha; }
      caixa.appendChild(linha);
    }
    raiz.appendChild(caixa);
    // com a caixa rolando, «preencher» só se vê se o arquivo da vez continuar
    // na janela: sem isso a lista some por baixo no arquivo 13
    if (rola && vez && vez.scrollIntoView) {
      try { vez.scrollIntoView({ block: "nearest" }); } catch (e) {}
    }
  }
  // wp7e/E3: as linhas de tempo deixam de flutuar soltas e ganham moldura —
  // é o «destaque» que o dono pediu. E, quando existem os DOIS números, a
  // comparação com a duração do material entra logo abaixo delas.
  function comparacoesDo(p, apenas) {
    var M = motorL();
    if (!M || !M.comparacoesComOMaterial) { return []; }
    try { return M.comparacoesComOMaterial(p, apenas) || []; } catch (e) { return []; }
  }
  function pintarFaixaTempos(raiz, p, linhas, apenas) {
    var comp = comparacoesDo(p, apenas), i;
    if (!linhas.length && !comp.length) { return; }
    var faixa = el("div", "pzf-faixa");
    faixa.appendChild(el("div", "pzf-faixa-t", FAIXA_T));
    for (i = 0; i < linhas.length; i++) {
      faixa.appendChild(el("small", "pzf-tempo", linhas[i]));
    }
    for (i = 0; i < comp.length; i++) {
      faixa.appendChild(el("div", "pzf-faixa-c", comp[i]));
    }
    raiz.appendChild(faixa);
  }
  function pintarRodando(raiz) {
    var p = estado.plano;
    var passos = passosDaVez(p);
    var k = passoAtual(p, passos);
    var cab = el("div", "pzf-cab");
    cab.appendChild(el("b", "pzf-t",
      TITULO + " · rodando · etapa " + k + " de " + Math.max(passos.length, 1)));
    raiz.appendChild(cab);
    // tempos medidos, discretos: quando começou + o que cada etapa JÁ levou
    var inicioFila = horaDe((temposDo(p) || {}).iniciadoEm);
    if (inicioFila) {
      raiz.appendChild(el("small", "pzf-tempo", "começou às " + inicioFila));
    }
    var material = linhaMaterialDo(p);
    if (material) { raiz.appendChild(el("small", "pzf-material", material)); }
    if (p && p.semProxyAvisado === true && (p.etapas || {}).movimento) {
      raiz.appendChild(el("small", "pzf-semproxy-t", SEM_PROXY_RODANDO));
    }
    var M = motorL(), pr = null;
    try { pr = M && M.progressoDoPlano ? M.progressoDoPlano(p) : null; } catch (e) { pr = null; }
    var progresso = el("div", "pzf-prog");
    // uma regua so: com a sub-linha na tela, o «(k/N)» da 1a linha era o MESMO
    // numero dito duas vezes («Decupando movimento (0/6)» + «analisando fontes
    // · 0 de 6 fontes»). O parentese fica so no caso legado, sem detalhe.
    var sub = pr ? linhaSubProgresso(pr) : "";
    if (pr) {
      progresso.appendChild(el("span", "pzf-prog-t",
        pr.rotulo + (!sub && pr.total ? " (" + pr.feito + "/" + pr.total + ")" : "")));
    }
    var cancelarBtn = botao(estado.cancelando ? "Cancelando…" : CANCELAR,
      "pzfila-mini pzf-perigo", cancelar);
    cancelarBtn.disabled = estado.cancelando;
    progresso.appendChild(cancelarBtn);
    raiz.appendChild(progresso);
    if (sub) { raiz.appendChild(el("div", "pzf-prog-sub", sub)); }
    if (pr) {
      var bytes = linhaBytesDoLote(pr);
      if (bytes) { raiz.appendChild(el("div", "pzf-prog-bytes", bytes)); }
    }
    pintarListaArquivos(raiz, p);
    pintarFaixaTempos(raiz, p, linhasTempoRodando(p), chavesFechadas(p));
    raiz.appendChild(el("small", "pzf-nota", NOTA_RODANDO));
  }
  // A5: o cartão de 1 clique do que JÁ saiu — o mesmo do pouso que falhou.
  // Sem ele, a decupagem fica no disco e a aba Takes não a enxerga (o
  // registrarDecupagens nunca é escrito). Só nasce quando há o que pousar.
  function pintarPousoPendente(raiz) {
    if (!pousoPendente()) { return; }
    var caixa = el("div", "pzfila-beco");
    caixa.appendChild(el("b", "pzf-t", POUSO_PARADO_T));
    var linhas = linhasDoPousoParado(), i;
    for (i = 0; i < linhas.length; i++) {
      caixa.appendChild(el("small", "pzf-nota", linhas[i]));
    }
    caixa.appendChild(acoes([botao(POUSO_PARADO_ACAO, "pzfila-cta", tentarPousoDeNovo)]));
    raiz.appendChild(caixa);
  }
  function pintarInterrompida(raiz, fase) {
    var caixa = el("div", "pzfila-beco");
    caixa.appendChild(el("b", "pzf-t", fase === "falhou" ? FALHOU_T : MORTA_T));
    var motivo = fase === "falhou"
      ? str(((estado.plano || {}).estado || {}).erro) || "a corrente parou com erro."
      : MORTA_D;
    motivo = erroPousoParaEditor(motivo);
    caixa.appendChild(el("small", "pzf-nota", motivo));
    caixa.appendChild(acoes([
      botao(RETOMAR, "pzfila-mini", retomar),
      botao(REARMAR, "pzfila-mini", rearmar)
    ]));
    raiz.appendChild(caixa);
    pintarPousoPendente(raiz);
    pintarRelatorio(raiz);
  }
  // wp7a/A6: o recibo de ONDE a fila parou — a foto do último progresso que a
  // corrente guarda em estado.paradaEm antes de fechar como «cancelada».
  // Sem arquivo em curso não nasce «· » solto; sem denominador não nasce
  // parêntese (nada de «(0 de 0)»). Plano velho, sem a foto, simplesmente
  // omite a linha — nada quebra, nada finge.
  function linhaParadaEm(p) {
    var parada = ((p || {}).estado || {}).paradaEm;
    if (!parada) { return ""; }
    var M = motorL(), rotulos = (M && M.ROTULO_FASE) || {};
    var elo = str(parada.elo);
    var rotulo = str(rotulos[elo] || elo);
    if (!rotulo) { return ""; }
    var atual = str(parada.atual);
    var total = Number(parada.total) || 0;
    var feitos = Number(parada.feitos) || 0;
    return PAROU_EM + rotulo + (atual ? " · " + atual : "") +
      (total ? " (" + feitos + " de " + total + ")" : "");
  }
  function pintarCancelada(raiz) {
    var caixa = el("div", "pzfila-beco");
    caixa.appendChild(el("b", "pzf-t", CANCELADA_T));
    caixa.appendChild(el("small", "pzf-nota", CANCELADA_D));
    var parada = linhaParadaEm(estado.plano);
    if (parada) { caixa.appendChild(el("small", "pzf-nota pzf-parada", parada)); }
    // wp7a/A7: cancelar não é um beco. Quem mandou parar tem as MESMAS saídas
    // da fila que morreu — continuar de onde parou (a retomada pula arquivo
    // por arquivo) ou refazer a armação —, mais o pouso do que já saiu.
    caixa.appendChild(acoes([
      botao(RETOMAR, "pzfila-mini", retomar),
      botao(REARMAR, "pzfila-mini", rearmar)
    ]));
    raiz.appendChild(caixa);
    pintarPousoPendente(raiz);
    pintarRelatorio(raiz);
  }
  function pintarAterrissando(raiz) {
    var caixa = el("div", "pzf-anda");
    caixa.appendChild(el("b", "pzf-t", POUSANDO_T));
    caixa.appendChild(el("small", "pzf-nota", POUSANDO_D));
    raiz.appendChild(caixa);
  }
  function pintarGradeSumiu(raiz) {
    var caixa = el("div", "pzfila-beco");
    caixa.appendChild(el("b", "pzf-t", GRADE_SUMIU_T));
    caixa.appendChild(el("small", "pzf-nota",
      "o material e o resumo já entraram; a ideia fica guardada, inerte, até a grade voltar."));
    caixa.appendChild(acoes([botao(GRADE_SUMIU_ACAO, "pzfila-mini", tentarPousoDeNovo)]));
    raiz.appendChild(caixa);
    pintarRelatorio(raiz);
  }
  function pintarPousoFalhou(raiz) {
    var caixa = el("div", "pzfila-beco");
    caixa.appendChild(el("b", "pzf-t", POUSO_FALHOU_T));
    if (estado.pousoErro) {
      caixa.appendChild(el("small", "pzfila-erro", erroPousoParaEditor(estado.pousoErro)));
    }
    caixa.appendChild(acoes([botao(POUSO_FALHOU_ACAO, "pzfila-cta", tentarPousoDeNovo)]));
    raiz.appendChild(caixa);
    pintarRelatorio(raiz);
  }
  function pintarConcluida(raiz) {
    var p = estado.plano || {};
    // wp7c/C4: a pendência é CAMADA por cima da fase (o maestro continua
    // carimbando «concluida»: o backup, os proxies e a decupagem saíram).
    var pend = pendenciasDoPlano(p);
    var caixa = el("div", pend.length ? "pzfila-beco" : "pzfila-ok-caixa");
    caixa.appendChild(el("b", pend.length ? "pzfila-ok pzf-t-aviso" : "pzfila-ok",
      pend.length ? CONCLUIDA_PENDENCIA_T : CONCLUIDA_T));
    raiz.appendChild(caixa);
    // o prefixo cobre as DUAS pendências: a de erro (que vira linha com botão) e
    // a de vãos vindo de uma ideia recusada — o texto cru dela é substituído
    // pelo bloco do balanço, que traz o número e o gesto.
    pintarRelatorio(raiz, prefixosDasPendencias(pend));
    pintarPendencias(raiz, pendenciasDeErro(pend));
    pintarBalancoDaFila(raiz, p, pend);
    // wp7e/E3: os tempos medidos, agora numa faixa com a comparação contra a
    // duração do material — a referência de «quanto o plugin ajuda»
    pintarFaixaTempos(raiz, p, linhasTempoRelatorio(p));
    var saidas = [botao(MAIS_NESTE, "pzfila-mini pzf-on", maisNesteAcervo),
      botao(NOVA_FILA, "pzfila-mini", armarOutraFila)];
    if (str(p.destino)) {
      saidas.push(botao(ABRIR_PASTA, "pzfila-mini", function () {
        var c = correnteDaPonte();
        return c && c.mostrarNaPasta ? c.mostrarNaPasta(str(p.destino)) : null;
      }));
    }
    raiz.appendChild(acoes(saidas));
    // ritmo honesto: NUNCA aplicado escondido — só por este gesto
    if (str((p.aterrissagem || {}).ideia) === "concluida" &&
        (p.aterrissagem || {}).ideiaSeq && str(((p.saidas || {}).ideia || {}).pasta)) {
      var ritmo = el("div", "pzf-ritmo");
      ritmo.appendChild(botao(RITMO_ACAO, "pzfila-mini", aplicarRitmo));
      ritmo.appendChild(el("small", "pzf-nota", RITMO_NOTA));
      raiz.appendChild(ritmo);
    }
  }
  // decisão 30: o corpo dos cards SEM configuração é o resumo HONESTO do que
  // a caixa marcada vai fazer — herança («já feito ✓ · pulará»), destino e
  // contagens derivados NA HORA das mesmas fontes das caixas (decisão 10:
  // nunca um segundo estado). O card «Decupar fala» só ECOA a lista da etapa
  // 3 — a decisão de fala da montagem tem UM editor, no card da ideia.
  // A6: o «mat» chega PRONTO de quem já o calculou nesta pintura (caixas()) —
  // reabrir o corrente.json por card multiplicava leitura de disco a cada
  // clique de checkbox.
  function resumoDoCard(k, st, mat) {
    if (mat === undefined) { mat = materiais(st); }
    var n = mat && mat.selecao ? mat.selecao.length : 0;
    var videos = n === 1 ? "1 vídeo" : n + " vídeos";
    var out = [];
    var sel = selecaoDoMaterial(), trechoSel = "", totalS = 0, iSel, minSel;
    if (sel.ativa && sel.total > 0) {
      for (iSel = 0; iSel < (sel.clipes || []).length; iSel++) {
        totalS += Math.max(0, Number((sel.clipes[iSel] || {}).dur) || 0);
      }
      minSel = Math.round((totalS / 60) * 10) / 10;
      trechoSel = "só os trechos selecionados (" + sel.total +
        (sel.total === 1 ? " clipe · " : " clipes · ") +
        String(minSel).replace(".", ",") + " min)";
    }
    if (k === "backup") {
      if (estaVerde("brutos", st)) { out.push(CARD_PULARA); }
      else if (mat) {
        out.push("copia " + videos + " do cartão pro computador antes de qualquer processamento.");
        out.push("de " + str(mat.origem) + " → " + str(mat.destino));
      } else { out.push(CARD_SEM_LOTE); }
    } else if (k === "proxies") {
      if (estaVerde("proxies", st)) { out.push(CARD_PULARA); }
      else {
        out.push("gera versões leves só do que falta — proxy pronto é pulado, arquivo por arquivo.");
        if (mat) { out.push("no lote: " + videos); }
      }
    } else if (k === "movimento") {
      if (estaVerde("decup", st)) { out.push(CARD_PULARA); }
      else {
        out.push((trechoSel ? trechoSel + " — " : "") + "separa os melhores trechos" +
          (!trechoSel && mat ? " dos " + videos + " do lote" : "") +
          " — o resultado entra no projeto sozinho (painel fechado? entra quando você reabrir).");
      }
    } else if (k === "fala") {
      var d3 = decupagemDados();
      var nF = d3 && d3.arquivosFala instanceof Array ? d3.arquivosFala.length : 0;
      if (trechoSel) {
        out.push(trechoSel + " — transcreve somente o que ficou dentro da seleção.");
      } else if (d3 && d3.comoFala === "apontar" && nF) {
        out.push("transcreve só os " + nF +
          " takes marcados ✓ — a lista é a mesma da etapa Decupagem.");
      } else {
        out.push("transcreve " + (mat ? "os " + videos + " do lote" : "todos os vídeos do lote") +
          " — busca, prévia e escolha dos trechos ficam prontas pra depois.");
      }
    } else if (k === "resumo") {
      out.push("lê os takes decupados e escreve o que aconteceu, em ordem, com citações.");
      out.push(CARD_RESUMO_ONDE);
    }
    return out;
  }
  // wp5g/G1/G4: a Direção da fila. Fica colada na fonte e nas dobras porque é
  // a mesma pergunta («de onde vêm os takes»), com a resposta em três níveis:
  // que material, que pilhas, e o que fazer quando o material acaba.
  function pintarDirecao(raiz) {
    var box = el("div", "pzf-dir");
    box.appendChild(el("b", null, DIR_TITULO));
    box.appendChild(el("small", "pzf-nota", DIR_SO_OURO));
    box.appendChild(el("div", "pzf-dir-t", DIR_COMPLETAR_T));
    var linha = el("div", "pzf-acoes"), reservas = pilhasDeReserva(), i;
    for (i = 0; i < reservas.length; i++) {
      (function (pilha) {
        var on = estado.direcao.completarCom[pilha.id] === true;
        var b = botao(pilha.rot, "pzfila-mini pzf-pilha" + (on ? " pzf-on" : ""),
          function () { return marcarPilha(pilha.id); });
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.setAttribute("data-pilha", pilha.id);
        linha.appendChild(b);
      })(reservas[i]);
    }
    box.appendChild(linha);
    box.appendChild(el("small", "pzf-nota", DIR_COMPLETAR_NOTA));
    var repOn = estado.direcao.repetir === true;
    var rep = botao(DIR_REPETIR, "pzfila-mini pzf-repetir" + (repOn ? " pzf-on" : ""),
      alternarRepetir);
    rep.setAttribute("aria-pressed", repOn ? "true" : "false");
    box.appendChild(rep);
    box.appendChild(el("small", "pzf-nota", DIR_REPETIR_NOTA));
    raiz.appendChild(box);
  }
  function pintarMiniConfig(raiz, st) {
    pintarFonteIdeia(raiz);
    pintarDirecao(raiz);
    var sug = el("div", "pzf-sug");
    sug.appendChild(el("div", "pzf-sug-t", SUG_TITULO));
    var linhaBtns = el("div", "pzf-acoes"), i;
    for (i = 0; i < DOBRAS.length; i++) {
      (function (dobra) {
        var aberta = estado.config === dobra.k;
        linhaBtns.appendChild(botao((aberta ? "▾ " : "▸ ") + dobra.rot,
          "pzfila-mini" + (aberta ? " pzf-on" : ""), function () { abrirConfig(dobra.k); }));
      })(DOBRAS[i]);
    }
    sug.appendChild(linhaBtns);
    sug.appendChild(el("small", "pzf-nota", SUG_NOTA));
    raiz.appendChild(sug);
    if (!estado.config) { return; }
    var qual = null;
    for (i = 0; i < DOBRAS.length; i++) {
      if (DOBRAS[i].k === estado.config) { qual = DOBRAS[i]; }
    }
    if (!qual) { return; }
    var caixa = el("div", "pzf-config");
    var cab = el("div", "pzf-config-cab");
    cab.appendChild(el("b", null, qual.titulo));
    cab.appendChild(botao(CONFIG_FECHAR, "pzfila-mini", function () { abrirConfig(qual.k); }));
    caixa.appendChild(cab);
    caixa.appendChild(el("small", "pzf-nota", CONFIG_NOTA));
    // host diferente, MESMA função de render: o corpo REAL da etapa 4/5/6
    var dono = (VIBE.produzirEtapas || {})[qual.k], real = null;
    if (dono && typeof dono.corpo === "function") {
      // wp5g/G3: quem sabe de onde vêm os vídeos é o HOST; o card de estilo só
      // precisa saber se «A minha» existe nesta fila para acender o botão.
      try {
        real = dono.corpo(sit(qual.k, st), st,
          { configOnly: true, fonteSelecao: fonteSelecaoDaIdeia() });
      } catch (eDono) { real = null; }
    }
    removerExecutores(real);
    caixa.appendChild(real || el("div", "pzf-nota", CONFIG_QUEBROU));
    raiz.appendChild(caixa);
  }
  function pintarFonteIdeia(raiz) {
    var box = el("div", "pzf-config");
    box.appendChild(el("b", null, "De onde vêm os vídeos da montagem?"));
    var f = fonteDaIdeia(), botoes = el("div", "pzf-acoes");
    var opcoes = [
      { tipo: "fila_decupagem", rot: "Da decupagem desta fila" },
      { tipo: "acervo_existente", rot: "De um acervo existente" }
    ];
    // origem «Usar seleção da timeline»: não há escolha a fazer aqui — os chips
    // sumiriam a verdade (a seleção manda); fica só a frase com a contagem
    if (f.tipo === "selecao_timeline") { opcoes = []; }
    for (var i = 0; i < opcoes.length; i++) {
      (function (o) {
        botoes.appendChild(botao(o.rot,
          "pzfila-mini" + (f.tipo === o.tipo ? " pzf-on" : ""), function () {
            return escolherFonteIdeia(o.tipo);
          }));
      })(opcoes[i]);
    }
    if (opcoes.length) { box.appendChild(botoes); }
    if (f.tipo === "acervo_existente") {
      var acervos = acervosDisponiveis();
      if (!acervos.length) {
        box.appendChild(el("small", "pzf-falta",
          "Nenhum acervo foi encontrado. Importe ou decupe um acervo primeiro."));
      }
      var lista = el("div", "pzf-acoes");
      for (var a = 0; a < acervos.length; a++) {
        (function (nome) {
          lista.appendChild(botao(nome,
            "pzfila-mini" + (f.acervo === nome ? " pzf-on" : ""), function () {
              return escolherFonteIdeia("acervo_existente", nome);
            }));
        })(acervos[a]);
      }
      box.appendChild(lista);
    } else if (f.tipo === "selecao_timeline") {
      // (26/08) havia dois ramos iguais e o segundo — o leigo, com o nome da
      // origem — nunca pintava; ficou um só
      box.appendChild(el("small", estado.fonteErro ? "pzf-falta" : "pzf-nota",
        estado.fonteCapturando ? "lendo e congelando a seleção atual…" :
        (estado.fonteErro || (FONTE_DA_SELECAO +
          f.timelineTotal + (f.timelineTotal === 1 ? " clipe" : " clipes") +
          (f.sequenceName ? " de «" + f.sequenceName + "»" : "") +
          " — é ela que a Fila usa quando chegar à montagem."))));
    } else {
      box.appendChild(el("small", "pzf-nota",
        "usa automaticamente o acervo produzido ou herdado por esta Fila."));
    }
    raiz.appendChild(box);
  }
  function idEtapaDoCard(k) {
    if (k === "backup") { return "brutos"; }
    if (k === "proxies") { return "proxies"; }
    if (k === "movimento" || k === "fala") { return "decup"; }
    if (k === "resumo") { return "resumo"; }
    return "";
  }
  function temClasse(no, classe) {
    return (" " + str(no && no.className).replace(/\s+/g, " ") + " ")
      .indexOf(" " + classe + " ") >= 0;
  }
  // A fila pode hospedar o editor REAL de cada etapa, mas nunca as portas de
  // execução do Manual. pz-executa é o contrato explícito; as classes de CTA
  // antigas ficam na lista por compatibilidade com módulos ainda não marcados.
  function removerExecutores(no) {
    if (!no || !no.children) { return no; }
    var filhos = [], i, f;
    for (i = 0; i < no.children.length; i++) { filhos.push(no.children[i]); }
    for (i = 0; i < filhos.length; i++) {
      f = filhos[i];
      // data-fila="mantem": ação leve que a Fila PRECISA (vincular pares
      // casados) — não é apagada (gravação de 25/08: o card virava beco)
      var mantem = false;
      try { mantem = !!(f.getAttribute && f.getAttribute("data-fila") === "mantem"); } catch (eAttr) {}
      if (!mantem && (temClasse(f, "pz-executa") || temClasse(f, "pzb-cta") ||
          temClasse(f, "pzp-cta") || temClasse(f, "pzd-cta") ||
          temClasse(f, "pzr-cta") || temClasse(f, "pzi-cta"))) {
        try { no.removeChild(f); } catch (eRemover) {}
      } else { removerExecutores(f); }
    }
    return no;
  }
  function pintarCorpoRealDoCard(raiz, k, st, mat) {
    if ((k === "movimento" || k === "fala") && estado.decupHost !== k) {
      var resumoInativo = resumoDoCard(k, st, mat);
      if (resumoInativo.length && resumoInativo[0].indexOf("só os trechos selecionados") === 0) {
        raiz.appendChild(el("small", "pzf-nota", resumoInativo[0]));
      }
      raiz.appendChild(el("small", "pzf-nota",
        "a configuração compartilhada da Decupagem está aberta no card «" +
        (estado.decupHost === "fala" ? "Decupar fala" : "Decupar movimento") + "»."));
      return;
    }
    // Resumo não tem configuração: o card explica o trabalho e espera o único
    // disparo final, sem hospedar o CTA manual "Gerar resumo".
    if (k === "resumo") {
      var resumoLinhas = resumoDoCard(k, st, mat), r;
      for (r = 0; r < resumoLinhas.length; r++) {
        raiz.appendChild(el("small", "pzf-nota", resumoLinhas[r]));
      }
      return;
    }
    var id = idEtapaDoCard(k), dono = (VIBE.produzirEtapas || {})[id], real = null;
    if (dono && typeof dono.corpo === "function") {
      try { real = dono.corpo(sit(id, st), st, { configOnly: true }); }
      catch (eDono) { real = null; }
    }
    if (real) {
      removerExecutores(real);
      raiz.appendChild(real);
      raiz.appendChild(el("small", "pzf-nota",
        "configuração guardada — a fila só executa no botão final."));
      return;
    }
    var linhas = resumoDoCard(k, st, mat), j;
    for (j = 0; j < linhas.length; j++) {
      raiz.appendChild(el("small", "pzf-nota", linhas[j]));
    }
    if (!linhas.length) { raiz.appendChild(el("small", "pzf-nota", CONFIG_QUEBROU)); }
  }
  // decisão 30: cada caixa é um CARD-ACORDEÃO — o checkbox e a configuração
  // moram juntos. Marcar expande o corpo DENTRO do próprio card (a ideia
  // ganha a mini-config; as demais, o resumo honesto); desmarcar recolhe.
  function pintarCaixa(c, st, mat) {
    var card = el("div", "pzf-cx" + (c.marcada ? " on" : ""));
    // ÂNCORA da caixa (WP5a): é por ela que um atalho vindo de fora rola a
    // tela até a caixa certa (nav.js::irProduzir). Aditiva de propósito —
    // nenhuma regra de CSS depende dela, e daqui não sai navegação nenhuma
    // (R13): quem rola é a casca, e MARCAR continua sendo gesto do editor.
    try { card.setAttribute("data-caixa", str(c.k)); } catch (eAncora) {}
    var b = el("button", "pzf-chk");
    // A8: uma caixa MARCADA e desabilitada ainda deve explicar por que a fila
    // vai ignorá-la — era a única marcada muda da tela (o motivo só existia no
    // title do hover, que ninguém acha).
    var abre = c.marcada;
    var idCorpo = "pzf-cx-" + str(c.k);
    b.type = "button";
    b.setAttribute("aria-pressed", c.marcada ? "true" : "false");
    b.setAttribute("aria-expanded", abre ? "true" : "false");
    // A7: aria-expanded sozinho não diz O QUE expandiu — o par é aria-controls
    b.setAttribute("aria-controls", idCorpo);
    if (c.desabilitada) {
      b.disabled = true;
      b.title = str(c.motivo || "");
      try { b.setAttribute("title", str(c.motivo || "")); } catch (e) {}
    }
    b.appendChild(el("span", "pzf-box", c.marcada ? "☑" : "☐"));
    var txt = el("span", "pzf-chk-txt");
    txt.appendChild(el("b", null, c.rot));
    if (c.heranca) { txt.appendChild(el("span", "pzfila-ok", " " + c.heranca)); }
    if (c.sub) { txt.appendChild(el("small", "pzf-sub", c.sub)); }
    if (c.nota) { txt.appendChild(el("small", "pzf-nota", c.nota)); }
    b.appendChild(txt);
    b.addEventListener("click", function () {
      if (b.disabled) { return; }   // desabilitado com o motivo no title (R6)
      marcar(c.k);
    });
    card.appendChild(b);
    // WP4b: com o material numa pasta ou bin a caixa do backup não é escolha
    // (nada é copiado), mas o MATERIAL continua visível e trocável aqui —
    // sem isto a lista, o nome do acervo e o «trocar» sumiam assim que a
    // pasta/bin era escolhida (a caixa desabilitada fechava o corpo).
    var materialSemCopia = !!(c.desabilitada && c.k === "backup" && mat);
    if (materialSemCopia) {
      var ver = el("button", "pzf-ver-material",
        c.marcada ? "fechar o material ▴" : "ver / trocar o material ▾");
      ver.type = "button";
      ver.addEventListener("click", function () { marcar(c.k); });
      card.appendChild(ver);
    }
    if (abre) {
      var corpoCard = el("div", "pzf-cx-corpo");
      corpoCard.id = idCorpo;
      try { corpoCard.setAttribute("id", idCorpo); } catch (eId) {}
      if (c.desabilitada) {
        corpoCard.appendChild(el("small", "pzf-nota", str(c.motivo || "")));
        if (materialSemCopia) { pintarCorpoRealDoCard(corpoCard, c.k, st, mat); }
      } else if (c.k === "ideia") { pintarMiniConfig(corpoCard, st); }
      else { pintarCorpoRealDoCard(corpoCard, c.k, st, mat); }
      card.appendChild(corpoCard);
    }
    return card;
  }
  function pintarArmacao(raiz, st) {
    raiz.appendChild(el("div", "pzf-t", TITULO));
    raiz.appendChild(el("div", "pzf-mut", MARQUE));
    // A6: UMA leitura do lote por pintura — ela desce pras caixas e pros
    // resumos dos cards em vez de cada um reabrir o corrente.json
    var mat = materiais(st);
    var lista = caixas(st, mat), i;
    for (i = 0; i < lista.length; i++) { raiz.appendChild(pintarCaixa(lista[i], st, mat)); }
    if (estado.semProxyAvisado === true && estado.marcadas.movimento) {
      var avisoSP = el("div", "pzf-semproxy");
      avisoSP.appendChild(el("span", "pzf-semproxy-t", SEM_PROXY_AVISO));
      avisoSP.appendChild(botao(SEM_PROXY_VOLTAR, "pzfila-mini", voltarAExigirProxy));
      raiz.appendChild(avisoSP);
    }
    // WP4b-2: sem material e só com o resumo marcado, a fonte (qual acervo)
    // escolhe-se aqui; com a ideia marcada ela mora na mini-config da ideia
    if (!mat && estado.marcadas.resumo && !estado.marcadas.ideia) { pintarFonteIdeia(raiz); }
    var pend = pendencias(), faltas = [], p;
    for (p = 0; p < pend.length; p++) { faltas.push(pend[p].texto); }
    var cta = botao(CTA, "pzfila-cta", disparar);
    if (faltas.length || estado.disparando) {
      cta.disabled = true;
      cta.title = estado.disparando ? "disparando…" : str(faltas[0]);
      try { cta.setAttribute("title", cta.title); } catch (e) {}
    }
    raiz.appendChild(cta);
    if (pend.length) { raiz.appendChild(pintarPreflight(pend)); }
    raiz.appendChild(el("small", "pzf-nota pzf-centro", NOTA_LEITURA_ARMADA));
  }
  // WP6: o preflight — a lista inteira, cada linha com o gesto que resolve
  function pintarPreflight(pend) {
    var caixa = el("div", "pzf-preflight"), i;
    caixa.appendChild(el("div", "pzf-preflight-t", pend.length === 1
      ? "Falta 1 coisa antes de disparar:" : "Faltam " + pend.length + " coisas antes de disparar:"));
    for (i = 0; i < pend.length; i++) {
      (function (p) {
        var linha = el("div", "pzf-falta pzf-pend");
        linha.appendChild(el("span", "pzf-pend-txt", p.texto));
        if (p.gesto && p.gesto.tipo !== "nenhum") {
          linha.appendChild(botao(p.gesto.rotulo + " ›", "pzfila-mini pzf-pend-btn",
            function () { return resolverPendencia(p); }));
        }
        // wp9: a 2ª saída (decisão explícita) fica ao lado — nunca é a padrão
        if (p.gesto && p.gesto.alternativa) {
          linha.appendChild(botao(p.gesto.alternativa.rotulo + " ›", "pzfila-mini pzf-pend-btn pzf-pend-alt",
            function () { return resolverPendencia({ texto: p.texto, gesto: p.gesto.alternativa }); }));
        }
        caixa.appendChild(linha);
      })(pend[i]);
    }
    return caixa;
  }
  // O corpo do modo FILA — quem chama é a casca (produzir-ui.js), que também
  // pinta a linha das etapas EM LEITURA logo abaixo (motivoLeitura).
  function corpo(st) {
    injetarCss();
    st = st || linha();
    var raiz = el("section", "pzfila pz-fila");
    if (estado.erro) { raiz.appendChild(el("div", "pzfila-erro", estado.erro)); }
    var fase = faseDaFila();
    if (fase === "rodando") { pintarRodando(raiz); return raiz; }
    if (fase === "aterrissando") { pintarAterrissando(raiz); return raiz; }
    if (fase === "grade-sumiu") { pintarGradeSumiu(raiz); return raiz; }
    if (fase === "pouso-falhou") { pintarPousoFalhou(raiz); return raiz; }
    if (fase === "concluida") { pintarConcluida(raiz); return raiz; }
    if (fase === "interrompida" || fase === "falhou") {
      pintarInterrompida(raiz, fase);
      return raiz;
    }
    if (fase === "cancelada") { pintarCancelada(raiz); }
    pintarArmacao(raiz, st);
    return raiz;
  }
  function injetarCss() {
    if (!document.getElementById || document.getElementById("pzfila-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzfila-css";
    s.textContent = [
      // A1: a raiz da fila NÃO pode repetir o nome de classe que a etapa 6
      // (produzir-fala.js) usa na raiz DELA — e o corpo dela é espelhado aqui
      // dentro. A folha da fila entra no <head> e nunca sai: um nome em comum
      // contamina a etapa 6 pelo resto da sessão, inclusive de volta no Manual.
      ".pzfila{display:flex;flex-direction:column;gap:7px;}",
      ".pzf-cab{display:flex;align-items:center;gap:7px;justify-content:space-between;}",
      ".pzf-t{color:var(--txt-tit);font-size:11.5px;font-weight:750;}",
      ".pzf-mut{color:var(--mut2);font-size:10.5px;line-height:1.5;}",
      ".pzf-prog{display:flex;align-items:center;justify-content:space-between;gap:8px;",
      "  color:var(--txt);font-size:10.5px;line-height:1.45;}",
      ".pzf-prog-t{flex:1;min-width:0;}",
      ".pzf-nota{display:block;color:var(--mut);font-size:10px;line-height:1.45;}",
      ".pzf-prog-sub{color:var(--txt);font-size:10.5px;line-height:1.45;}",
      ".pzf-prog-bytes{color:var(--mut);font-size:10px;line-height:1.45;}",
      // wp7e/E2: a duração do material sai do cinza-miúdo — é ela que dá
      // sentido a «levou 6 min», e o dono precisa vê-la sem procurar
      ".pzf-material{display:block;color:var(--txt-tit);font-size:11px;",
      "  font-weight:700;line-height:1.5;}",
      // wp7e/E1: a lista por arquivo, dentro da própria área de progresso
      ".pzf-arqs{display:flex;flex-direction:column;gap:1px;margin:3px 0 1px;}",
      ".pzf-arqs-rola{max-height:132px;overflow-y:auto;padding-right:4px;}",
      ".pzf-arq{color:var(--mut);font-size:10px;line-height:1.5;white-space:nowrap;",
      "  overflow:hidden;text-overflow:ellipsis;}",
      ".pzf-arq-ok{color:var(--txt);}",
      ".pzf-arq-vez{color:var(--txt-tit);font-weight:700;}",
      ".pzf-arq-erro{color:var(--cor-lar2);}",
      ".pzf-arq-pulado{color:var(--mut2);}",
      // wp7e/E3: a moldura dos tempos medidos + a comparação com o material
      ".pzf-faixa{display:flex;flex-direction:column;gap:2px;margin-top:5px;",
      "  padding:6px 8px;border:1px solid var(--linha2);background:var(--bg2);",
      "  border-radius:var(--raio-sm);}",
      ".pzf-faixa-t{color:var(--txt-tit);font-size:10.5px;font-weight:750;}",
      ".pzf-faixa-c{color:var(--txt);font-size:10.5px;line-height:1.5;}",
      ".pzf-ver-material{display:inline-block;margin:0 0 4px 30px;border:0;background:transparent;",
      "  color:var(--cor-lar2);font:inherit;font-size:10px;cursor:pointer;padding:0;}",
      ".pzf-ver-material:hover{text-decoration:underline;}",
      ".pzf-tempo{display:block;color:var(--mut);font-size:10px;line-height:1.45;}",
      ".pzf-centro{text-align:center;}",
      ".pzfila-erro{display:block;color:var(--cor-lar2);font-size:10.5px;line-height:1.45;",
      "  margin-top:5px;}",
      ".pzfila-ok{color:var(--cor-tea);font-size:10.5px;}",
      ".pzf-cx{border:1px solid var(--linha2);background:var(--bg-card);",
      "  border-radius:var(--raio-sm);}",
      ".pzf-cx:hover{border-color:var(--mut);}",
      ".pzf-cx.on{border-color:rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.08);}",
      ".pzf-cx-corpo{display:flex;flex-direction:column;gap:5px;margin:0 9px 7px;",
      "  padding-top:6px;border-top:1px dashed var(--linha2);}",
      ".pzf-chk{display:flex;gap:7px;align-items:flex-start;text-align:left;width:100%;",
      "  border:none;background:transparent;color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:6px 9px;font:inherit;cursor:pointer;}",
      ".pzf-chk[disabled]{opacity:.55;cursor:default;}",
      ".pzf-box{flex:none;font-size:12px;}",
      ".pzf-chk-txt{flex:1;min-width:0;font-size:10.5px;line-height:1.45;}",
      ".pzf-chk-txt b{color:var(--txt-tit);}",
      ".pzf-sub,.pzf-chk-txt small{display:block;color:var(--mut);font-size:10px;}",
      ".pzf-acoes{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:5px;}",
      ".pzfila-mini{flex:none;border:1px solid var(--linha2);background:var(--bg2);",
      "  color:var(--txt);border-radius:var(--raio-sm);padding:3px 8px;font:inherit;",
      "  font-size:10px;cursor:pointer;}",
      ".pzfila-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzfila-mini[disabled]{opacity:.55;cursor:default;}",
      ".pzf-on{border-color:rgba(var(--rgb-lar),.6);color:var(--txt-tit);}",
      ".pzf-preflight{margin-top:6px;}",
      ".pzf-pend-alt{opacity:.85;}",
      ".pzf-semproxy{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0;padding:6px 8px;border:1px solid rgba(255,170,60,.6);border-radius:6px;}",
      ".pzf-semproxy-t{font-size:10.5px;color:rgba(255,170,60,.95);}",
      ".pzf-preflight-t{font-size:10.5px;color:var(--txt-tit);margin-bottom:3px;}",
      ".pzf-pend{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}",
      ".pzf-pend-txt{flex:1;min-width:0;}",
      ".pzf-perigo{border-color:rgba(var(--rgb-lar),.55);color:var(--cor-lar2);}",
      ".pzfila-cta{display:block;width:100%;margin-top:5px;padding:7px 9px;font:inherit;",
      "  font-size:11px;cursor:pointer;border-radius:var(--raio-sm);text-align:center;",
      "  border:1px solid rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.12);",
      "  color:var(--txt-tit);}",
      ".pzfila-cta[disabled]{opacity:.55;cursor:default;}",
      ".pzf-falta{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;}",
      ".pzf-sug{border:1px solid rgba(var(--rgb-vio),.55);background:rgba(var(--rgb-vio),.08);",
      "  border-radius:8px;padding:7px 9px;color:var(--txt);font-size:10.5px;line-height:1.45;}",
      ".pzf-sug-t{display:block;color:var(--txt-tit);font-weight:750;margin-bottom:4px;}",
      ".pzf-config{border:1px solid var(--linha2);background:var(--bg-card);",
      "  border-radius:var(--raio-sm);padding:7px 9px;}",
      ".pzf-config-cab{display:flex;align-items:center;justify-content:space-between;gap:7px;}",
      ".pzfila-beco,.pzf-anda,.pzfila-ok-caixa{padding:8px 9px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);}",
      ".pzfila-ok-caixa{border-color:rgba(var(--rgb-tea),.35);}",
      ".pzf-rel{display:flex;flex-direction:column;gap:3px;}",
      ".pzf-rel-l{font-size:10.5px;line-height:1.45;color:var(--txt);}",
      ".pzf-rel-aviso{color:var(--cor-lar2);}",
      ".pzf-rel-erro{color:#ff9c8a;}",
      ".pzf-t-aviso{color:var(--cor-lar2);}",
      ".pzf-pend-elo{display:flex;align-items:center;gap:6px;flex-wrap:wrap;",
      "  margin-top:4px;}",
      ".pzf-ritmo{display:flex;gap:7px;align-items:center;}",
      // wp5g: a Direção (armação) e o balanço da ideia (cartão concluído)
      ".pzf-dir{border:1px solid var(--linha2);background:var(--bg-card);",
      "  border-radius:var(--raio-sm);padding:7px 9px;}",
      ".pzf-dir-t{color:var(--txt-tit);font-size:10.5px;font-weight:750;margin-top:5px;}",
      ".pzf-bal{margin-top:5px;padding:7px 9px;border-radius:var(--raio-sm);",
      "  border:1px solid rgba(var(--rgb-lar),.35);background:rgba(var(--rgb-lar),.08);}",
      ".pzf-bal-t{color:var(--txt);font-size:10.5px;line-height:1.45;margin-bottom:3px;}",
      ".pzf-completar[disabled]{opacity:.55;cursor:not-allowed;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // ------------------------------------------------------------- ações da casca
  // Boot/reidratação: o plano vivo do armário reata; heartbeat morto vira
  // falha honesta; concluído com aterrissagem pendente dispara o F5c.
  function iniciar() {
    if (_emFundo) {
      // F0: a aba volta com o lote acompanhado em segundo plano — reaproveita
      // o estado e o MESMO relógio (nunca um segundo). Projeto trocado nesse
      // meio-tempo: descarta e reencontra a fila do projeto atual.
      if (chaveDosLotes() !== _fundoProjeto) {
        encerrarDeVez();
      } else {
        _emFundo = false;
        _fundoProjeto = "";
        if (faseDaFila() === "rodando" && !_relogio) { acompanhar(); }
        sincronizar();
        return dados();
      }
    }
    if (_iniciado) { return dados(); }
    _iniciado = true;
    var achado = acharPlanoDaFila();
    // fila VIVA sempre reata (é trabalho real no ar). Plano em fase terminal
    // só volta se o editor não tiver mandado armar outra — senão remontar a
    // vista (trocar de sequência, ir e voltar) desfazia o gesto dele.
    if (achado && armandoLembrado() &&
        (faseTerminalDe(achado.plano) || ideiaFalhouNoPlano(achado.plano))) { achado = null; }
    if (achado) {
      estado.lote = achado.ref;
      estado.plano = achado.plano;
      if (faseDaFila() === "rodando") {
        garantirJob(estado.plano);
        acompanhar();
      }
      lembrarArmando(false);   // adotou uma fila: a armação nova acabou
    }
    // WP6: a armação volta da memória enquanto a fila ainda está por disparar
    if (faseDaFila() === "armando" || faseDaFila() === "cancelada") { restaurarArmacao(); }
    sincronizar();
    return dados();
  }
  // Sair da aba libera a tela. F0 (25/09, painel do dono): com um lote
  // RODANDO o relógio NÃO morre junto — ele é o único que espelha o
  // corrente.json no cartão «producao» do rodapé (fila.js não atualiza esse
  // tipo sozinho), e o cartão ficou 32 min congelado em «montando entrega»
  // com a corrente já terminada. O relógio segue em segundo plano até a fase
  // terminal (fila.concluir/falhar/descartar) e então para sozinho.
  function parar() {
    if (_relogio && faseDaFila() === "rodando") {
      _emFundo = true;
      _fundoProjeto = chaveDosLotes();
      return;
    }
    encerrarDeVez();
  }
  function encerrarDeVez() {
    pararRelogio();
    _emFundo = false;
    _fundoProjeto = "";
    _iniciado = false;
    _pousando = false;
    estado = estadoInicial();
  }

  VIBE.produzirFila = {
    dados: dados,
    iniciar: iniciar,
    parar: parar,
    caixas: caixas,
    formDaFila: formDaFila,
    fonteDaIdeia: fonteDaIdeia,
    pendencias: pendencias,
    resolverPendencia: resolverPendencia,
    escolherFonteIdeia: escolherFonteIdeia,
    marcar: marcar,
    abrirConfig: abrirConfig,
    faltasParaDisparar: faltasParaDisparar,
    seguirSemProxy: seguirSemProxy,          // wp9: decisão explícita (nunca padrão)
    voltarAExigirProxy: voltarAExigirProxy,
    precisaDeLote: precisaDeLote,      // leitura (testes/aceite): a fila precisa de lote?
    fonteEditorial: fonteEditorial,    // leitura: acervo existente ou seleção congelada
    passosDaVez: passosDaVez,
    disparar: disparar,
    cancelar: cancelar,
    retomar: retomar,
    refazerElo: refazerElo,
    marcarPilha: marcarPilha,
    alternarRepetir: alternarRepetir,
    completarERefazer: completarERefazer,
    resumirERefazer: resumirERefazer,
    rearmar: rearmar,
    maisNesteAcervo: maisNesteAcervo,
    armarOutraFila: armarOutraFila,
    sincronizar: sincronizar,
    planoDaFila: planoDaFila,
    etapaRodando: etapaRodando,
    trabalhoEmVoo: trabalhoEmVoo,
    motivoLeitura: motivoLeitura,
    aplicarRitmo: aplicarRitmo,
    corpo: corpo
  };
})();
