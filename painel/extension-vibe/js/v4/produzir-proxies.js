/* DECUPA.VIDEO v4 — produzir-proxies.js
   Etapa 2 «Proxies» da aba «Produzir»: os pares original↔proxy.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.2 (a etapa inteira), §3.1 (os
   estados), §4.2 (o que a etapa lê e escreve), §8 (as 4 ações) e R2/R3/R12/R13.
   Copy e interação vêm do protótipo ratificado pelo dono (GATE F2,
   docs/ux-produzir/prototipo/js/etapas.js bloco Proxies + profundas.js
   telaPares).

   FATIA F4.2. Este arquivo é o DONO da etapa 2 e entra pelo MESMO plugue que a
   F4.1 abriu (VIBE.produzirEtapas["proxies"]). Ele CONSOME o lote da etapa 1
   pela porta pública dela (VIBE.produzirBrutos.dados()) e não mexe em nada lá.

   Quatro regras que este módulo carrega:
     - R2: quando o casamento por nome cobre tudo, não existe pergunta — vira
       Anúncio ✓ com «trocar». A pergunta só aparece quando há bifurcação real;
     - o fallback tem 3 degraus, nesta ordem: (1) nome automático, (2) pasta
       apontada COM conferência de pares — nada é vinculado antes do CTA —,
       (3) gerar só os que faltam. Nunca o lote inteiro por engano;
     - nenhuma frase feia é inventada nem copiada aqui: a linha da contingência
       e a do metadado cosmético chegam prontas de VIBE.largada.linhasRelatorio;
     - nada nesta etapa troca de modo nem navega pra outra aba (R13/decisão 27).

   Portas reusadas (o único motor novo desta fatia é a varredura de proxies da
   câmera, em brain/ingest/proxies_camera.py — evidência negativa §6.3):
     VIBE.ponte.corrente.proxiesCamera  → brain/corrente.py --proxies-camera
     VIBE.ponte.anexarProxiesDePares    → jsx/aplicar_proxy.jsx (o attach do host)
     VIBE.ponte.rodarPython(BRAIN + "/proxies/gerar.py", ["--lista", …])
       → a MESMA porta que o assistente de proxies usa hoje (fluxo.js:2262);
         é ela que sabe gerar para um SUBCONJUNTO de arquivos
     VIBE.ponte.corrente.presetsIngest / .gerarLista → contingência no Media
       Encoder (a mesma dupla de fluxo.js:prepContingencia)
     VIBE.ponte.corrente.mostrarNaPasta
     VIBE.largada.linhasRelatorio / CODECS / ESCALAS / fmtBytes
   O que NÃO é escrito por não haver dado real: nada de «placa de vídeo» por
   arquivo (a via só volta no RESUMO do lote) e nada de porcentagem por arquivo
   (o motor reporta arquivo a arquivo, não fração de arquivo). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var PERGUNTA = "De onde vêm os proxies?";

  // As 3 respostas do protótipo ratificado.
  var RESPOSTAS = [
    { id: "gerar", icone: "⚡", titulo: "Gerar pelo DECUPA",
      apoio: "faço as versões leves aqui mesmo" },
    { id: "camera", icone: "📷", titulo: "Da câmera",
      apoio: "caso pelo nome e vinculo nos originais" },
    { id: "pasta", icone: "📂", titulo: "Já tenho numa pasta",
      apoio: "aponto a pasta e confiro os pares antes de vincular" }
  ];

  var NOTA_PARES = "nada é vinculado sem você ver a lista de pares primeiro";
  var AVISO_QUALIDADE = "vale para os próximos — não regera os proxies já feitos";
  var ROTULO_AME = "Enviar pendentes ao Media Encoder";
  var QUANTOS_NA_LISTA = 8;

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
  function nomeDe(caminho) {
    var p = str(caminho).replace(/[\\/]+$/, "");
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix >= 0 ? p.slice(ix + 1) : p;
  }
  function pastaDe(caminho) {
    var p = str(caminho);
    var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return ix > 0 ? p.slice(0, ix) : p;
  }
  function chaveDe(caminho) { return str(caminho).replace(/\\/g, "/").toLowerCase(); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------------------------------------------------------------- estado
  function varreduraVazia() {
    // «ausentes» = originais que o disco não tem (fora do lugar); «invalidos»
    // = pares explícitos que o motor recusou (proxy maior que o original…)
    return { pares: [], sem_par: [], originais: [], proxies: [], camera: 0,
      ausentes: [], invalidos: [] };
  }
  function estadoInicial() {
    return {
      origem: "",          // "" | gerar | camera | pasta (a resposta da pergunta)
      perguntar: false,    // «trocar» força a pergunta mesmo com tudo casado
      pasta: "",           // a pasta de proxies apontada (degrau 2)
      material: "",        // a pasta do MATERIAL que a varredura leu (§4.2)
      scan: null,          // o que a varredura do disco devolveu
      lendo: false,
      erro: "",
      vinculo: null,       // resultado REAL do attach (anexarProxiesDePares)
      conferencia: null,   // {pasta, pares, semPar} — a tela do degrau 2
      gerando: false,
      cancelando: false,
      progresso: null,     // {k, n, nome}
      enviados: [],        // o que foi mandado pro motor na última rodada
      pendentes: [],       // o que o motor local não cobriu (vai pro AME)
      falhas: [],          // [{arquivo, motivos}] do RESUMO do gerar.py
      avisos: {},          // metadado cosmético: {arquivo: "…"}
      prontos: 0,
      enviandoAme: false,
      // Padrão honesto (gravação de 25/08): Compacto usa a placa de vídeo
      // quando ela existe; ProRes no Windows é só processador. 1/4 basta: a
      // análise de movimento roda a 480 px sobre o proxy.
      codec: "h264",
      escala: "quarto",
      verQualidade: false,
      verTodos: false,
      marcados: {}         // seleção da lista de cobertura
    };
  }
  var estado = estadoInicial();
  var _iniciado = false;
  // A pasta de material que a ÚLTIMA conferência tentou ler (deu certo ou não).
  // É o que impede tanto o «nunca mais tento» quanto o repique infinito quando
  // a leitura falha — ver garantirConferencia().
  var _conferidoEm = "";
  var _leituraId = 0;

  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function dados() { return copia(estado); }
  function scanDe(st) { return (st || estado).scan || varreduraVazia(); }
  function pares(st) { return scanDe(st).pares || []; }
  function semPar(st) { return scanDe(st).sem_par || []; }
  // O attach no Premiere não basta para o processo headless: ele também
  // precisa receber o caminho exato do proxy, inclusive quando mora fora da
  // pasta adjacente convencional. A varredura já conferiu estes pares; aqui
  // apenas os reduzimos à seleção corrente e recusamos ambiguidade.
  function paresPara(arquivos) {
    var selecao = {}, porOriginal = {}, donoDoProxy = {};
    var conflitoOriginal = {}, conflitoProxy = {}, lista = arquivos || [];
    var encontrados = pares(estado), out = [], i, original, proxy, ko, kp;
    for (i = 0; i < lista.length; i++) {
      if (str(lista[i])) { selecao[chaveDe(lista[i])] = str(lista[i]); }
    }
    for (i = 0; i < encontrados.length; i++) {
      original = str((encontrados[i] || {}).original);
      proxy = str((encontrados[i] || {}).proxy);
      ko = chaveDe(original); kp = chaveDe(proxy);
      if (!ko || !kp || !own(selecao, ko)) { continue; }
      if (own(porOriginal, ko) && chaveDe(porOriginal[ko]) !== kp) {
        conflitoOriginal[ko] = true;
      } else { porOriginal[ko] = proxy; }
      if (own(donoDoProxy, kp) && donoDoProxy[kp] !== ko) {
        conflitoProxy[kp] = true;
      } else { donoDoProxy[kp] = ko; }
    }
    for (i = 0; i < lista.length; i++) {
      original = str(lista[i]); ko = chaveDe(original);
      proxy = porOriginal[ko]; kp = chaveDe(proxy);
      if (!proxy || conflitoOriginal[ko] || conflitoProxy[kp]) { continue; }
      out.push({ original: original, proxy: proxy });
    }
    return out;
  }

  function publicar() {
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("proxies",
          { estado: estadoDaEtapa(estado), resumo: resumoDaEtapa(estado) });
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------- situação
  // wp9: «tudo» = houve leitura E ninguém que PRECISA de proxy ficou sem. O
  // take só de fala dispensa proxy (o motor o marca dispensado_fala) — antes
  // ele mantinha o card «aberto» pra sempre e a Fila repetia «marque PROXY»
  // depois de a etapa já ter rodado.
  function temTudo(st) {
    st = st || estado;
    if (!temLeitura(st)) { return false; }
    var g = grupos(st);
    return g.precisam.length === 0 && g.invalidos.length === 0;
  }
  // Houve uma leitura de disco que ACHOU material? Varredura sem par nenhum E
  // sem sobra nenhuma não é «cobertura completa»: é ignorância — a pasta não
  // foi lida ainda, não existe, ou não tem vídeo. Foi essa leitura que fazia a
  // etapa anunciar «todo o material já tem proxy» com zero proxy no disco
  // (B1, BUGS-MAC.md).
  function temLeitura(st) {
    st = st || estado;
    if (!st.scan) { return false; }
    return (pares(st).length + semPar(st).length) > 0;
  }
  function estadoDaEtapa(st) {
    st = st || estado;
    if (st.gerando) { return "rodando"; }
    if (temTudo(st)) { return "verde"; }
    return "aberto";
  }
  function daCamera(st) {
    return Number(scanDe(st).camera || 0);
  }
  function badgeDaCamera(st) {
    var n = daCamera(st || estado);
    if (!n) { return ""; }
    return "📷 " + n + (n === 1 ? " proxy da câmera detectado" : " proxies da câmera detectados");
  }
  function resumoDaEtapa(st) {
    st = st || estado;
    if (estadoDaEtapa(st) !== "verde") { return ""; }
    var n = pares(st).length, cam = daCamera(st), resto = n - cam;
    var fala = grupos(st).soFala.length;
    var sufixo = fala ? " · " + fala + " só de fala (sem proxy)" : "";
    if (cam && resto) { return cam + " da câmera + " + resto + " gerados" + sufixo; }
    if (cam) { return cam + (cam === 1 ? " proxy da câmera" : " proxies da câmera") + sufixo; }
    if (!n && fala) { return fala + (fala === 1 ? " só de fala — não usa proxy" : " só de fala — não usam proxy"); }
    return n + (n === 1 ? " proxy pronto" : " proxies prontos") + sufixo;
  }
  // A palavra «vinculados» só entra quando o Premiere confirmou o attach.
  function vinculados(st) {
    var v = (st || estado).vinculo;
    if (!v) { return 0; }
    return Number(v.anexados || 0) + Number(v.jaTinha || 0);
  }

  // ------------------------------------------------------------- o lote
  // A etapa 1 é dona do lote; aqui ele é só LIDO pela porta pública dela. Sem
  // ela na tela (reload), a pasta vem da memória do projeto (§4.2).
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
  // O material fica no DESTINO do plano (no cartão os originais já foram
  // copiados pra lá; na pasta destino == origem — largada.js:198).
  // Último degrau: a pasta que ESTA etapa já leu, gravada na memória do
  // projeto. Sem ele, reabrir o painel sem a etapa 1 na tela (ou usar «Pasta já
  // no computador» / «Já está importado no projeto», que não deixam plano no
  // armário) deixava a etapa sem material nenhum pra conferir — o molde é o
  // «lote.destino» que a etapa 3 já guarda (produzir-decupagem.js:267).
  // WP4b: quando o material é uma bin do Premiere, a pasta é a do projeto e a
  // lista de originais (com os proxies já anexados) vem dos Brutos — a
  // conferência recebe a lista em vez de varrer uma pasta que não tem vídeo.
  function listaDoMaterial() {
    try {
      if (VIBE.produzirBrutos && VIBE.produzirBrutos.itensDoMaterial) {
        return VIBE.produzirBrutos.itensDoMaterial() || null;
      }
    } catch (e) {}
    return null;
  }
  function chaveDaConferencia() {
    var lista = listaDoMaterial();
    return pastaDoMaterial() + (lista && lista.chave ? "::" + str(lista.chave) : "");
  }
  function pastaDoMaterial() {
    var b = estadoDosBrutos();
    if (b) {
      // wp9-C: quem sabe qual é «o material» é o dono dos Brutos (origem
      // «selecao» = pasta comum dos originais, não o destino de um lote velho)
      var atualDosBrutos = pastaAtualDosBrutos();
      if (atualDosBrutos) { return atualDosBrutos; }
      if (b.plano && str(b.plano.destino)) { return str(b.plano.destino); }
      if (str(b.pasta)) { return str(b.pasta); }
    }
    if (str(estado.material)) { return str(estado.material); }
    if (str((memProduzir().proxies || {}).material)) {
      return str(memProduzir().proxies.material);
    }
    return str((memProduzir().brutos || {}).pasta);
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

  // ------------------------------------------------------------- memória (§4.2)
  // Contrato mem.produzir = { brutos: {...}, proxies: {...} }. Esta etapa grava
  // SÓ a chave dela, e só o mínimo pra sobreviver ao reload: a resposta da
  // pergunta, a pasta apontada, a qualidade escolhida e ONDE mora o material
  // (só o caminho). A cobertura NUNCA é gravada — ela é relida do disco, senão
  // a tela passaria a mentir quando um proxy fosse apagado fora do painel.
  function lembrar() {
    try {
      var p = ponte();
      if (!p || !p.salvarMemoria) { return; }
      p.salvarMemoria({ produzir: { proxies: {
        origem: str(estado.origem),
        pasta: str(estado.pasta),
        material: str(estado.material),
        codec: str(estado.codec),
        escala: str(estado.escala)
      } } });
    } catch (e) {}
  }
  function relembrar() {
    var meu = memProduzir().proxies || {};
    if (str(meu.origem)) { estado.origem = str(meu.origem); }
    if (str(meu.pasta)) { estado.pasta = str(meu.pasta); }
    if (str(meu.material)) { estado.material = str(meu.material); }
    if (str(meu.codec)) { estado.codec = str(meu.codec); }
    if (str(meu.escala)) { estado.escala = str(meu.escala); }
  }

  function sincronizarMaterialAtual() {
    var atual = pastaAtualDosBrutos();
    if (!atual) { return false; }
    if (!estado.material) {
      estado.material = atual;
      lembrar();
      return false;
    }
    if (pertenceAoMaterialAtual(estado.material)) { return false; }

    var codec = estado.codec;
    var escala = estado.escala;
    _leituraId++;
    _conferidoEm = "";
    estado = estadoInicial();
    estado.codec = codec;
    estado.escala = escala;
    estado.material = atual;
    lembrar();
    return true;
  }

  function materialMudou(atual) {
    // Durante o acordar, Brutos publica antes de este dono relembrar a própria
    // memória. Não sobrescreva a memória persistida antes do iniciar(); ele já
    // sincroniza com o material corrente logo depois de relembrar.
    if (!_iniciado) { return dados(); }
    atual = str(atual);
    if (!atual) {
      if (!estado.material && !estado.scan && !estado.vinculo) { return dados(); }
      var codec = estado.codec;
      var escala = estado.escala;
      _leituraId++;
      _conferidoEm = "";
      estado = estadoInicial();
      estado.codec = codec;
      estado.escala = escala;
      lembrar();
      publicar();
      return dados();
    }
    var mudou = sincronizarMaterialAtual();
    if (mudou) { publicar(); }
    garantirConferencia();
    return dados();
  }

  // ------------------------------------------------------------- varredura
  function varrer(pastaProxies) {
    var c = correnteDaPonte();
    var pasta = pastaDoMaterial();
    if (!pasta) { return Promise.resolve(null); }
    if (!c || !c.proxiesCamera) {
      estado.erro = "Não consegui conferir os proxies agora.";
      publicar();
      return Promise.resolve(null);
    }
    var leitura = ++_leituraId;
    estado.lendo = true;
    estado.erro = "";
    publicar();
    // Regra do dono (26/08): 1) o que já está ANEXADO no Premiere → 2) a pasta
    // ao lado (o motor, pelo resolvedor) → 3) só então a pergunta.
    return comAnexadosNoPremiere(listaDoMaterial(), pasta).then(function (lista) {
      return Promise.resolve(c.proxiesCamera(pasta, pastaProxies || "", lista));
    }).then(function (r) {
      if (leitura !== _leituraId || !pertenceAoMaterialAtual(pasta)) {
        return null;
      }
      estado.lendo = false;
      return r || varreduraVazia();
    }, function (e) {
      if (leitura !== _leituraId) { return null; }
      estado.lendo = false;
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  // Passo 1 da regra do dono: pergunta ao Premiere quais destes originais já
  // têm proxy anexado (jsx/proxies.jsx::proxProxiesAnexados) e manda os pares
  // pro motor como explícitos — eles VENCEM o par da pasta. Fora do CEP, ou
  // sem originais na mão, a lista segue como veio (fail-soft).
  function caminhosDaPastaDosBrutos() {
    var b = estadoDosBrutos(), out = [], i;
    if (!b || str(b.origem) !== "pasta" || !(b.lista instanceof Array)) { return out; }
    for (i = 0; i < b.lista.length; i++) {
      if (str((b.lista[i] || {}).caminho)) { out.push(str(b.lista[i].caminho)); }
    }
    return out;
  }
  function comAnexadosNoPremiere(lista, pasta) {
    var p = ponte(), env = VIBE.env || {};
    var caminhos = lista && lista.originais instanceof Array ? lista.originais.slice() : caminhosDaPastaDosBrutos();
    if (!caminhos.length || !env.isCEP || !p || typeof p.evalJsx !== "function") {
      return Promise.resolve(lista);
    }
    var arquivo = str(p.JSX) ? str(p.JSX) + "/proxies.jsx" : undefined;
    return Promise.resolve(p.evalJsx("proxProxiesAnexados", [JSON.stringify(caminhos)], arquivo, 60000))
      .then(function (raw) {
        var texto = str(raw), achados = [], i, k;
        if (texto.indexOf("OK") !== 0) { return lista; }
        try { achados = JSON.parse(texto.replace(/^OK:?\s*/, "")) || []; } catch (e) { return lista; }
        if (!(achados instanceof Array) || !achados.length) { return lista; }
        var out = { chave: lista ? str(lista.chave) : "pasta:" + chaveDe(pasta),
          originais: lista ? lista.originais.slice() : caminhos, pares: [] };
        var vistos = {};
        for (i = 0; i < achados.length; i++) {
          k = chaveDe((achados[i] || {}).original);
          if (!k || !str(achados[i].proxy) || own(vistos, k)) { continue; }
          vistos[k] = true;
          out.pares.push({ original: str(achados[i].original), proxy: str(achados[i].proxy) });
        }
        var antigos = (lista && lista.pares) || [];
        for (i = 0; i < antigos.length; i++) {
          k = chaveDe((antigos[i] || {}).original);
          if (k && !own(vistos, k)) { vistos[k] = true; out.pares.push(antigos[i]); }
        }
        return out;
      }, function () { return lista; });
  }

  // Degrau 1: o casamento por nome, automático. Cobriu tudo ⇒ vincula e vira
  // Anúncio ✓ (é a única leitura em que «casados e vinculados» é verdade).
  function conferir() {
    var pasta = pastaDoMaterial();
    if (pasta) {
      _conferidoEm = chaveDaConferencia();
      if (str(estado.material) !== pasta) { estado.material = pasta; lembrar(); }
    }
    return varrer("").then(function (r) {
      if (!r) { return dados(); }
      estado.scan = r;
      publicar();
      if (temTudo(estado)) { return vincular(pares(estado)).then(function () { return dados(); }); }
      return dados();
    });
  }

  // A etapa 1 é acordada JUNTO com esta (produzir-ui.js:418), muito antes de o
  // editor escolher o material — e no modo «Pasta já no computador» ou «Já está
  // importado no projeto» não sobra plano no armário pra herdar. Resultado: a
  // etapa 2 acordava sem pasta, não varria nada, e o «_iniciado» queimado
  // impedia qualquer nova tentativa: a tela ficava presa numa varredura vazia
  // que ela lia como «tudo pronto» (B1). Daqui em diante toda repintura
  // reconfere quando — e só quando — a pasta do material muda.
  // A varredura publica (e portanto REPINTA) de forma síncrona; disparada de
  // dentro do corpo() isso reentraria na pintura que ainda está em pé. Marcamos
  // a pasta agora — é o que torna a chamada idempotente — e deixamos a leitura
  // pro próximo tique.
  function garantirConferencia() {
    if (estado.lendo || estado.gerando || estado.conferencia) { return; }
    var pasta = pastaDoMaterial(), chave = chaveDaConferencia();
    if (!pasta || _conferidoEm === chave) { return; }
    _conferidoEm = chave;
    Promise.resolve().then(function () {
      var p = conferir();
      if (p && p["catch"]) { p["catch"](function () {}); }
    });
  }

  // ------------------------------------------------------------- vínculo
  function vincular(lista) {
    var p = ponte();
    var limpos = [];
    for (var i = 0; i < (lista || []).length; i++) {
      var par = lista[i] || {};
      if (!par.original || !par.proxy) { continue; }
      limpos.push({ original: str(par.original), proxy: str(par.proxy) });
    }
    if (!limpos.length || !p || !p.anexarProxiesDePares) { return Promise.resolve(null); }
    return Promise.resolve(p.anexarProxiesDePares(limpos)).then(function (r) {
      estado.vinculo = r || null;
      if (r && r.erro) { estado.erro = str(r.erro); }
      publicar();
      return r;
    }, function (e) {
      estado.erro = str((e && e.message) || e);
      publicar();
      return null;
    });
  }

  // ------------------------------------------------------------- respostas (R2)
  function responder(id) {
    var alvo = str(id);
    if (alvo !== "gerar" && alvo !== "camera" && alvo !== "pasta") { return dados(); }
    estado.origem = alvo;
    estado.perguntar = false;
    estado.erro = "";
    publicar();
    lembrar();
    if (alvo === "camera") { return conferir(); }
    if (alvo === "pasta") { return apontarPasta(); }
    // «gerar» era a ÚNICA resposta que não olhava o disco: caía direto na tela
    // do braço com a contagem que estivesse na mão — zero, quando a varredura
    // nunca aconteceu. É daí que saía o «Gerar os 0 pelo DECUPA» (B1).
    if (!temLeitura(estado)) { return conferir(); }
    return Promise.resolve(dados());
  }

  // «trocar»: a pergunta volta inteira, sem desfazer nada do que já está no
  // disco nem no projeto (proxy vinculado continua vinculado).
  function trocar() {
    estado.perguntar = true;
    estado.origem = "";
    estado.conferencia = null;
    publicar();
    return dados();
  }

  // ------------------------------------------------------------- janelas do sistema
  // WP6 (RC14): a janela nativa rouba o foco do painel — pedir de volta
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
  function escolherArquivoNativo(titulo, atual) {
    try {
      if (window.cep && window.cep.fs && window.cep.fs.showOpenDialogEx) {
        var r = window.cep.fs.showOpenDialogEx(false, false, titulo, atual || "");
        refocar();
        if (r && r.data && r.data.length) { return str(r.data[0]); }
      }
    } catch (e) {}
    return "";
  }

  // ------------------------------------------- degrau 2: conferência de pares
  // A tela NOVA da §6.4: hoje o casamento vincula direto. Aqui o editor VÊ a
  // lista antes; o attach só acontece no CTA.
  function apontarPasta() {
    var escolhida = escolherPastaNativa("Selecione a pasta com os proxies", estado.pasta);
    if (!escolhida) { return Promise.resolve(dados()); }
    estado.pasta = escolhida;
    lembrar();
    return varrer(escolhida).then(function (r) {
      if (!r) { return dados(); }
      estado.conferencia = {
        pasta: escolhida,
        pares: (r.pares || []).slice(),
        semPar: (r.sem_par || []).slice()
      };
      publicar();
      return dados();
    });
  }

  function escolherProxyDe(original) {
    if (!estado.conferencia) { return dados(); }
    var alvo = escolherArquivoNativo("Escolha o proxy de " + nomeDe(original),
      estado.conferencia.pasta);
    if (!alvo) { return dados(); }
    // gravação de 25/08: P1053888.MOV ← P1053888.MOV foi aceito e vinculado
    if (chaveDe(alvo) === chaveDe(original)) {
      toast("Esse é o próprio original — o proxy é outro arquivo, menor (ex.: " +
        nomeDe(original).replace(/\.[^.]+$/, "") + "_Proxy.mov).", "erro");
      return dados();
    }
    // wp9/D7: o par escolhido passa pela régua do par válido do MOTOR
    // (resolução ≤ original, duração ±1 s — nunca um proxy maior). A mesma
    // porta da cobertura (--proxies-lista) devolve «invalidos» com o motivo.
    var c = correnteDaPonte();
    if (!c || !c.proxiesCamera) { return Promise.resolve(adotarEscolhido(original, alvo)); }
    var pedido = { chave: "validar", originais: [str(original)],
      pares: [{ original: str(original), proxy: str(alvo) }] };
    return Promise.resolve(c.proxiesCamera(pastaDe(original), "", pedido)).then(function (r) {
      var inv = (r && r.invalidos) || [], i;
      for (i = 0; i < inv.length; i++) {
        if (chaveDe(inv[i].proxy) === chaveDe(alvo)) {
          toast("Não vale como proxy de " + nomeDe(original) + ": " +
            (str(inv[i].motivo) || "o motor recusou esse arquivo") + ".", "erro");
          return dados();
        }
      }
      return adotarEscolhido(original, alvo);
    }, function () {
      // motor indisponível: vale o que o disco diz (o mesmo que antes)
      return adotarEscolhido(original, alvo);
    });
  }
  function adotarEscolhido(original, alvo) {
    if (!estado.conferencia) { return dados(); }
    var restantes = [];
    for (var i = 0; i < estado.conferencia.semPar.length; i++) {
      if (chaveDe(estado.conferencia.semPar[i]) !== chaveDe(original)) {
        restantes.push(estado.conferencia.semPar[i]);
      }
    }
    estado.conferencia.semPar = restantes;
    estado.conferencia.pares = estado.conferencia.pares.concat(
      [{ original: str(original), proxy: alvo, via: "escolhido" }]);
    publicar();
    return dados();
  }

  // O CTA é o ÚNICO ponto em que a conferência escreve no projeto. Depois dele
  // a tela relê o disco — mas sem anexar de novo o que acabou de ser anexado.
  function vincularConferencia() {
    if (!estado.conferencia) { return Promise.resolve(dados()); }
    var lista = estado.conferencia.pares.slice();
    var pastaConferida = str(estado.conferencia.pasta);
    return vincular(lista).then(function () {
      estado.conferencia = null;
      estado.perguntar = false;
      return varrer(pastaConferida).then(function (r) {
        if (r) { estado.scan = r; }
        publicar();
        return dados();
      });
    });
  }

  function voltarDaConferencia() {
    estado.conferencia = null;
    publicar();
    return dados();
  }

  // ------------------------------------------------- degrau 3: gerar o que falta
  function caminhosMarcados() {
    var fora = [], lista = pares(estado);
    for (var i = 0; i < lista.length; i++) {
      if (estado.marcados[chaveDe(lista[i].original)]) { fora.push(lista[i].original); }
    }
    return fora;
  }
  function marcarItem(original) {
    var k = chaveDe(original);
    if (estado.marcados[k]) { delete estado.marcados[k]; }
    else { estado.marcados[k] = true; }
    publicar();
    return dados();
  }

  // A porta REAL de gerar para um SUBCONJUNTO: brain/proxies/gerar.py --lista.
  // É a mesma que o assistente de proxies usa hoje (fluxo.js:2262) — ela nasceu
  // justamente para «uma lista de originais, sem exigir a corrente inteira».
  function gerar(caminhos) {
    var p = ponte();
    caminhos = caminhos || [];
    if (!caminhos.length) {
      toast("Não há arquivo nenhum esperando proxy.", "info");
      return Promise.resolve(dados());
    }
    if (!p || !p.rodarPython || !p.gravarTmp) {
      estado.erro = "Não consegui falar com o motor de proxies agora.";
      publicar();
      return Promise.resolve(dados());
    }
    var lista;
    try {
      lista = p.gravarTmp("produzir_proxies_" + Date.now() + ".txt", caminhos.join("\n"));
    } catch (eL) {
      estado.erro = str((eL && eL.message) || eL);
      publicar();
      return Promise.resolve(dados());
    }
    estado.gerando = true;
    estado.cancelando = false;
    estado.erro = "";
    estado.enviados = caminhos.slice();
    estado.falhas = [];
    estado.progresso = { k: 0, n: caminhos.length, nome: "" };
    publicar();
    return Promise.resolve(p.rodarPython(p.BRAIN + "/proxies/gerar.py",
      ["--lista", lista, "--escala", estado.escala, "--codec", estado.codec],
      function (k, n, txt) {
        estado.progresso = { k: Number(k || 0), n: Number(n || 0), nome: str(txt) };
        publicar();
      })).then(function (ex) {
        var res = (ex && ex.resumo) || {};
        estado.gerando = false;
        estado.cancelando = false;
        estado.progresso = null;
        if (res.erro) {
          estado.erro = str(res.erro);
          publicar();
          return dados();
        }
        estado.falhas = res.falhas instanceof Array ? res.falhas : [];
        estado.avisos = {};
        for (var i = 0; i < (res.avisos || []).length; i++) {
          var a = res.avisos[i] || {};
          estado.avisos[str(a.arquivo)] = (a.avisos || []).join("; ");
        }
        publicar();
        // A verdade do que ficou pronto está no DISCO, não no que o motor
        // acabou de dizer: revarremos e vinculamos o que nasceu.
        return depoisDeGerar();
      }, function (e) {
        estado.gerando = false;
        estado.cancelando = false;
        estado.progresso = null;
        estado.erro = (e === p.CANCELADO || (e && e.cancelado === true))
          ? "" : str((e && e.message) || e);
        publicar();
        return dados();
      });
  }

  // A ponte mantém exatamente um processo Python atual; cancelar() aponta só
  // para ele e confirma a saída. A rejeição CANCELADO acima não vira erro.
  function cancelarGeracao() {
    var p = ponte();
    if (estado.cancelando || !estado.gerando || !p || !p.cancelar) {
      return Promise.resolve(dados());
    }
    estado.cancelando = true;
    estado.erro = "";
    publicar();
    return Promise.resolve(p.cancelar()).then(function () {
      return dados();
    }, function (e) {
      estado.cancelando = false;
      estado.erro = str((e && e.message) || e) || "Não consegui cancelar os proxies.";
      publicar();
      return dados();
    });
  }

  function depoisDeGerar() {
    return varrer("").then(function (r) {
      if (!r) { return dados(); }
      estado.scan = r;
      estado.prontos = (r.pares || []).length;
      estado.pendentes = pendentesDepois(r);
      publicar();
      return vincular(pares(estado)).then(function () { return dados(); });
    });
  }

  // Pendente do Media Encoder = eu mandei, o motor local não entregou e não foi
  // falha declarada. Nada de acreditar num contador: é o disco que responde.
  function pendentesDepois(r) {
    var falhou = {}, i;
    for (i = 0; i < estado.falhas.length; i++) {
      falhou[chaveDe(nomeDe((estado.falhas[i] || {}).arquivo))] = true;
    }
    var faltando = {};
    for (i = 0; i < (r.sem_par || []).length; i++) { faltando[chaveDe(r.sem_par[i])] = true; }
    var out = [];
    for (i = 0; i < estado.enviados.length; i++) {
      var c = estado.enviados[i];
      if (!faltando[chaveDe(c)]) { continue; }
      if (falhou[chaveDe(nomeDe(c))]) { continue; }
      out.push(c);
    }
    return out;
  }

  // Takes marcados como FALA na etapa 3 (caminho completo; no modo cartão a
  // marca pode estar no caminho de origem — vale o nome também): fala
  // transcreve o áudio e o movimento pula esses arquivos, então eles não
  // precisam de proxy (gravação de 25/08: 3 takes de fala na conta de «4 sem par»).
  function chavesDeFala() {
    var out = {}, lista = [], i, c;
    try {
      var d = VIBE.produzirDecupagem && VIBE.produzirDecupagem.dados ?
        (VIBE.produzirDecupagem.dados() || {}) : {};
      if (d.comoFala === "apontar" && Array.isArray(d.arquivosFala)) { lista = d.arquivosFala; }
    } catch (e) { lista = []; }
    for (i = 0; i < lista.length; i++) {
      c = str(lista[i]);
      if (!c) { continue; }
      out[chaveDe(c)] = true;
      out["nome:" + nomeDe(c).toLowerCase()] = true;
    }
    return out;
  }
  function ehSoFala(caminho, chaves) {
    return !!(chaves[chaveDe(caminho)] || chaves["nome:" + nomeDe(caminho).toLowerCase()]);
  }
  // Os 4 grupos do card PROXY: casado · a gerar · só fala (dispensa) · inválido
  // (o proxy é o próprio original — nunca vale).
  function grupos(st) {
    var chaves = chavesDeFala(), faltam = semPar(st), precisam = [], soFala = [], i;
    for (i = 0; i < faltam.length; i++) {
      (ehSoFala(faltam[i], chaves) ? soFala : precisam).push(faltam[i]);
    }
    var invalidos = [], todos = pares(st);
    for (i = 0; i < todos.length; i++) {
      if (chaveDe(todos[i].proxy) === chaveDe(todos[i].original)) { invalidos.push(todos[i]); }
    }
    // wp9: os originais que o disco não tem (o Premiere pode estar offline
    // daquela mídia) e os pares que o motor recusou na régua do par válido
    var sc = scanDe(st);
    return { casados: todos.length - invalidos.length, precisam: precisam,
      soFala: soFala, invalidos: invalidos,
      ausentes: (sc.ausentes || []).slice(), invalidosDisco: (sc.invalidos || []).slice() };
  }
  function aGerar(st) {
    var g = grupos(st), out = g.precisam.slice(), i;
    for (i = 0; i < g.invalidos.length; i++) { out.push(g.invalidos[i].original); }
    return out;
  }
  function rotuloQualidade() {
    var esc = { quarto: "1/4", metade: "1/2", original: "original", adaptativa: "automática" };
    return (estado.codec === "h264" ? "Compacto" : "Edição fluida") + " · " +
      (esc[estado.escala] || estado.escala);
  }
  function gerarFaltantes() { return gerar(aGerar(estado)); }
  function gerarDosMarcados() {
    var alvos = caminhosMarcados();
    if (!alvos.length) {
      toast("Marque na lista os arquivos que devem ser refeitos.", "info");
      return Promise.resolve(dados());
    }
    estado.marcados = {};
    return gerar(alvos);
  }
  function tentarDeNovo() {
    var alvos = [], i;
    for (i = 0; i < estado.falhas.length; i++) {
      var nome = chaveDe(nomeDe((estado.falhas[i] || {}).arquivo));
      for (var j = 0; j < estado.enviados.length; j++) {
        if (chaveDe(nomeDe(estado.enviados[j])) === nome) { alvos.push(estado.enviados[j]); }
      }
    }
    return gerar(alvos);
  }

  // ------------------------------------------------------------- contingência
  // A mesma dupla presets → gerarLista de fluxo.js:prepContingencia: o que o
  // motor local não cobriu (RAW de cinema, codec que ele recusa) vai pro Media
  // Encoder, que sabe abrir o que o Premiere abre.
  function enviarAoMediaEncoder() {
    var c = correnteDaPonte();
    var caminhos = estado.pendentes.slice();
    if (!caminhos.length || !c || !c.presetsIngest || !c.gerarLista) {
      return Promise.resolve(dados());
    }
    estado.enviandoAme = true;
    estado.erro = "";
    publicar();
    // um .catch NO FIM cobre a cadeia inteira: a recusa do gerarLista (evalJsx
    // com teto de 120 s) também tem que devolver o botão, senão ele fica preso
    // em «enviando…» até o painel ser recarregado
    return Promise.resolve(c.presetsIngest()).then(function (r) {
      var presets = (r && r.presets) || [];
      if (!presets.length) {
        throw new Error("Não encontrei presets de proxy do Premiere.");
      }
      var escolhido = presets[0];
      for (var i = 0; i < presets.length; i++) {
        if (/MP4/i.test(presets[i].nome)) { escolhido = presets[i]; break; }
      }
      return c.gerarLista(caminhos, escolhido.path, "");
    }).then(function (g) {
      estado.enviandoAme = false;
      estado.pendentes = [];
      publicar();
      toast((g && g.enfileirados ? g.enfileirados : 0) +
        " arquivo(s) enviados ao Media Encoder.", "ok");
      return dados();
    })["catch"](function (e) {
      // os pendentes CONTINUAM pendentes: nada foi enfileirado
      estado.enviandoAme = false;
      estado.erro = str((e && e.message) || e) ||
        "não consegui falar com o Media Encoder agora.";
      publicar();
      return dados();
    });
  }

  // ------------------------------------------------------------- qualidade (R12)
  function trocarCodec(id) {
    estado.codec = str(id) === "h264" ? "h264" : "prores";
    publicar();
    lembrar();
    toast("Qualidade trocada — vale para os próximos; não regera os proxies já feitos.", "info");
    return dados();
  }
  function trocarEscala(id) {
    estado.escala = str(id) || "adaptativa";
    publicar();
    lembrar();
    return dados();
  }

  // ------------------------------------------------------------- relatório real
  // As linhas de contingência e de metadado cosmético são as do relatório REAL
  // (largada.js:linhasRelatorio). Passamos um plano reduzido — só a etapa dos
  // proxies ligada — pra vir daquele motor exatamente o pedaço desta etapa.
  function linhasDoRelatorio() {
    var M = motor();
    if (!M || !M.linhasRelatorio) { return []; }
    var temAlgo = estado.prontos || estado.pendentes.length;
    var quantosAvisos = 0, k;
    for (k in estado.avisos) {
      if (Object.prototype.hasOwnProperty.call(estado.avisos, k)) { quantosAvisos++; }
    }
    if (!temAlgo && !quantosAvisos) { return []; }
    try {
      return M.linhasRelatorio({
        modo: "pasta",
        etapas: { proxies: true },
        selecao: [],
        relatorio: {
          proxies: estado.prontos,
          contingencia: estado.pendentes.slice(),
          avisos_proxy: estado.avisos
        },
        saidas: {},
        aterrissagem: {}
      }) || [];
    } catch (e) { return []; }
  }

  // ------------------------------------------------------------- ações da casca
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    relembrar();
    publicar();
    sincronizarMaterialAtual();
    garantirConferencia();
    return dados();
  }
  // Não há relógio nesta etapa: o progresso chega pelo callback do processo.
  function parar() { return dados(); }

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
    if (!document.getElementById || document.getElementById("pzp-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzp-css";
    s.textContent = [
      ".pzp-pergunta{color:var(--txt-tit);font-size:12.5px;font-weight:750;margin:2px 0 8px;}",
      ".pzp-card{display:flex;align-items:center;gap:10px;width:100%;text-align:left;",
      "  cursor:pointer;padding:10px 11px;margin-bottom:7px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);color:var(--txt);font:inherit;}",
      ".pzp-card:hover{border-color:rgba(var(--rgb-lar),.6);}",
      ".pzp-card-ic{flex:none;font-size:17px;}",
      ".pzp-card-txt{flex:1;min-width:0;}",
      ".pzp-card-txt b{display:block;color:var(--txt-tit);font-size:11.5px;}",
      ".pzp-card-txt small{display:block;color:var(--mut);font-size:10.5px;line-height:1.4;}",
      ".pzp-anuncio{display:flex;align-items:flex-start;gap:8px;",
      "  border:1px solid rgba(var(--rgb-tea),.35);background:rgba(var(--rgb-tea),.07);",
      "  border-radius:var(--raio-sm);padding:8px 9px;margin:2px 0 7px;}",
      ".pzp-anuncio-t{flex:1;min-width:0;color:var(--txt-tit);font-size:11.5px;font-weight:700;}",
      ".pzp-anuncio-d{color:var(--mut2);font-size:10.5px;line-height:1.45;margin-top:2px;}",
      ".pzp-acoes{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 7px;}",
      ".pzp-mini{border:1px solid var(--linha2);background:var(--bg-card);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:3px 8px;font:inherit;font-size:10px;cursor:pointer;}",
      ".pzp-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzp-mini[disabled]{opacity:.5;cursor:default;}",
      ".pzp-progresso{display:flex;flex-direction:column;gap:4px;padding:7px 8px;",
      "  border:1px solid var(--linha2);border-radius:var(--raio-sm);}",
      ".pzp-cancelar{align-self:flex-start;}",
      ".pzp-conta{color:var(--txt);font-size:11px;margin:4px 0 5px;}",
      ".pzp-badge{color:var(--mut2);font-size:10.5px;margin:2px 0 5px;}",
      ".pzp-lista{border:1px solid var(--linha2);border-radius:var(--raio-sm);",
      "  background:var(--bg);max-height:190px;overflow:auto;margin-bottom:5px;}",
      ".pzp-item{display:flex;align-items:center;gap:7px;padding:3px 8px;font-size:10.5px;",
      "  border-bottom:1px solid var(--linha2);}",
      ".pzp-item:last-child{border-bottom:none;}",
      ".pzp-nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".pzp-tag{flex:none;color:var(--mut);font-size:9.5px;}",
      ".pzp-tag-err{flex:none;color:var(--cor-lar2);font-size:9.5px;}",
      ".pzp-marca,.pzp-ic{flex:none;border:0;background:transparent;color:var(--mut);",
      "  font:inherit;font-size:11px;cursor:pointer;padding:0 2px;}",
      ".pzp-marca:hover,.pzp-ic:hover{color:var(--txt-tit);}",
      ".pzp-conferido{font-size:10.5px;color:var(--txt-tit);margin:2px 0 6px;}",
      ".pzp-nota{color:var(--mut);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzp-centro{text-align:center;}",
      ".pzp-caminho{display:flex;align-items:center;gap:6px;margin:3px 0 5px;}",
      ".pzp-caminho-t{flex:1;min-width:0;color:var(--mut2);font-size:10px;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:left;}",
      ".pzp-beco{border:1px solid rgba(var(--rgb-lar),.55);background:rgba(var(--rgb-lar),.07);",
      "  border-radius:var(--raio-sm);padding:8px 9px;margin:5px 0;color:var(--txt);font-size:11px;",
      "  line-height:1.5;}",
      ".pzp-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pzp-linha-ok{color:var(--txt);font-size:10.5px;line-height:1.5;}",
      ".pzp-linha-aviso{color:var(--cor-lar2);font-size:10.5px;line-height:1.5;}",
      ".pzp-seg{display:flex;gap:4px;margin:5px 0 3px;}",
      ".pzp-seg button{flex:1;border:1px solid var(--linha2);background:var(--bg-card);",
      "  color:var(--mut2);border-radius:var(--raio-sm);padding:4px 6px;font:inherit;",
      "  font-size:10px;cursor:pointer;}",
      ".pzp-seg button.on{border-color:rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.1);",
      "  color:var(--txt-tit);}",
      ".pzp-aviso{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0 5px;}",
      ".pzp-cta{width:100%;margin-top:7px;padding:8px 10px;border-radius:var(--raio-sm);",
      "  border:1px solid rgba(var(--rgb-lar),.75);background:rgba(var(--rgb-lar),.16);",
      "  color:var(--txt-tit);font:inherit;font-size:11.5px;font-weight:750;cursor:pointer;}",
      ".pzp-cta:hover{background:rgba(var(--rgb-lar),.24);}",
      ".pzp-cta[disabled]{opacity:.5;cursor:default;}",
      ".pzp-rodando{color:var(--txt-tit);font-size:11.5px;font-weight:700;margin:3px 0;}",
      ".pzp-cab{display:flex;align-items:center;gap:8px;margin:0 0 7px;}",
      ".pzp-cab-t{flex:1;min-width:0;color:var(--txt-tit);font-size:11.5px;font-weight:700;",
      "  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // A linha leiga da conferência automática (regra do dono, 26/08): o que foi
  // olhado (Premiere → pasta ao lado) e a conta, antes de qualquer pergunta.
  function linhaDaConferencia() {
    var g = grupos(estado), prontos = g.casados, faltam = aGerar(estado).length;
    var t = "Conferi no Premiere e na pasta ao lado: " + prontos + (prontos === 1 ? " pronto" : " prontos") +
      " · " + (faltam ? "faltam " + faltam : "não falta nenhum");
    if (g.soFala.length) { t += " · " + g.soFala.length + " só de fala (não precisam)"; }
    if (g.ausentes.length) {
      t += " · " + g.ausentes.length + (g.ausentes.length === 1 ? " original fora do lugar" : " originais fora do lugar");
    }
    return t;
  }
  function pintarLinhaDaConferencia(raiz) {
    if (!temLeitura(estado)) { return; }
    raiz.appendChild(el("div", "pzp-conferido", linhaDaConferencia()));
  }
  function pintarDobraQualidade(raiz) {
    var dobra = el("div", "pzp-acoes");
    dobra.appendChild(botao(estado.verQualidade ? "▴ qualidade dos proxies"
      : "▾ qualidade dos proxies", "pzp-mini", function () {
      estado.verQualidade = !estado.verQualidade;
      publicar();
      return null;
    }));
    raiz.appendChild(dobra);
    if (estado.verQualidade) { pintarQualidade(raiz); }
  }

  function cartaoDeResposta(r) {
    var b = el("button", "pzp-card");
    b.type = "button";
    b.appendChild(el("span", "pzp-card-ic", r.icone));
    var txt = el("span", "pzp-card-txt");
    txt.appendChild(el("b", null, r.titulo));
    txt.appendChild(el("small", null, r.apoio));
    b.appendChild(txt);
    b.addEventListener("click", protegido(function () { return responder(r.id); }));
    return b;
  }

  function pintarErro(raiz) {
    if (!estado.erro) { return; }
    raiz.appendChild(el("div", "pzp-erro", estado.erro));
    var acoes = el("div", "pzp-acoes");
    acoes.appendChild(botao("conferir de novo", "pzp-mini", function () { return conferir(); }));
    raiz.appendChild(acoes);
  }

  function pintarPergunta(raiz) {
    raiz.appendChild(el("div", "pzp-pergunta", PERGUNTA));
    var badge = badgeDaCamera(estado);
    if (badge) { raiz.appendChild(el("div", "pzp-badge", badge)); }
    for (var i = 0; i < RESPOSTAS.length; i++) {
      raiz.appendChild(cartaoDeResposta(RESPOSTAS[i]));
    }
  }

  function pintarQualidade(raiz) {
    var M = motor();
    if (!M) { return; }
    var seg = el("div", "pzp-seg"), i;
    for (i = 0; i < M.CODECS.length; i++) {
      (function (c) {
        var b = botao(c.nome, estado.codec === c.id ? "on" : "", function () {
          return trocarCodec(c.id);
        });
        seg.appendChild(b);
      })(M.CODECS[i]);
    }
    raiz.appendChild(seg);
    raiz.appendChild(el("div", "pzp-nota", estado.codec === "h264"
      ? "Compacto (H.264): gera mais rápido, ocupa menos e usa a placa de vídeo quando ela existe; pode responder pior ao navegar pelos cortes."
      : "Edição fluida (ProRes): montagem mais fluida; no Windows é gerado só pelo processador (mais lento) e ocupa mais espaço."));
    var seg2 = el("div", "pzp-seg");
    for (i = 0; i < M.ESCALAS.length; i++) {
      (function (e) {
        seg2.appendChild(botao(e.nome, estado.escala === e.id ? "on" : "", function () {
          return trocarEscala(e.id);
        }));
      })(M.ESCALAS[i]);
    }
    raiz.appendChild(seg2);
    raiz.appendChild(el("div", "pzp-nota",
      "1/4 é o suficiente e o mais rápido: a análise de movimento roda a 480 px sobre o proxy — tamanho maior só custa mais tempo e disco."));
    raiz.appendChild(el("div", "pzp-aviso", AVISO_QUALIDADE));
  }

  function linhaDePar(par, comMarca) {
    var linha = el("div", "pzp-item");
    if (comMarca) {
      var marcado = !!estado.marcados[chaveDe(par.original)];
      var b = botao(marcado ? "☑" : "☐", "pzp-marca", function () {
        return marcarItem(par.original);
      });
      b.title = "marcar para gerar de novo";
      linha.appendChild(b);
    }
    linha.appendChild(el("span", "pzp-nm", nomeDe(par.original)));
    linha.appendChild(el("span", "pzp-tag", par.via === "decupa" ? "gerado pelo DECUPA"
      : par.via === "camera" ? "proxy da câmera"
      : par.via === "escolhido" ? "escolhido por você" : "da pasta que você apontou"));
    linha.appendChild(botao("📂", "pzp-ic pzp-pasta-btn", function () {
      return abrirNoSistema(par.proxy);
    }));
    return linha;
  }

  // R3: a etapa concluída reabre no OBJETO dela — os pares, com o estado de
  // cada arquivo e a seleção pra refazer só alguns.
  function pintarCobertura(raiz) {
    var lista = pares(estado);
    if (!lista.length) { return; }
    var pastaProxy = pastaDe(lista[0].proxy);
    if (pastaProxy) {
      raiz.appendChild(el("div", "pzp-nota", "os proxies moram em:"));
      var linha = el("div", "pzp-caminho");
      linha.appendChild(el("span", "pzp-caminho-t", pastaProxy));
      linha.appendChild(botao("📂", "pzp-mini pzp-pasta-btn", function () {
        return abrirNoSistema(lista[0].proxy);
      }));
      raiz.appendChild(linha);
    }
    raiz.appendChild(el("div", "pzp-nota", "cobertura — marque para refazer só alguns:"));
    var caixa = el("div", "pzp-lista");
    var quantos = estado.verTodos ? lista.length : QUANTOS_NA_LISTA;
    for (var i = 0; i < lista.length && i < quantos; i++) {
      caixa.appendChild(linhaDePar(lista[i], true));
    }
    raiz.appendChild(caixa);
    var acoes = el("div", "pzp-acoes");
    acoes.appendChild(botao("gerar destes", "pzp-mini pz-executa", function () {
      return gerarDosMarcados();
    }));
    // quem apaga um proxy fora do painel precisa de um jeito de dizer isso à
    // tela sem fechar o Premiere: a cobertura é sempre relida do disco
    acoes.appendChild(botao("conferir de novo", "pzp-mini", function () {
      return conferir();
    }));
    raiz.appendChild(acoes);
  }

  function pintarAnuncio(raiz) {
    var n = pares(estado).length;
    var caixa = el("div", "pzp-anuncio");
    var txt = el("div", "pzp-anuncio-t");
    txt.textContent = vinculados(estado)
      ? ("✓ 📷 " + n + " proxies casados e vinculados ✓")
      : ("✓ 📷 " + n + " proxies casados ✓");
    caixa.appendChild(txt);
    var lado = el("div", "pzp-acoes");
    lado.appendChild(botao("detalhes", "pzp-mini", function () {
      estado.verTodos = !estado.verTodos;
      publicar();
      return null;
    }));
    lado.appendChild(botao("trocar", "pzp-mini", function () { return trocar(); }));
    caixa.appendChild(lado);
    raiz.appendChild(caixa);
    pintarLinhaDaConferencia(raiz);
    raiz.appendChild(el("div", "pzp-anuncio-d",
      "edição roda nos originais · proxy só na reprodução"));
    var gA = grupos(estado);
    if (gA.soFala.length) {
      raiz.appendChild(el("div", "pzp-nota", "tudo que precisa de proxy já tem ✓ — " +
        (gA.soFala.length === 1 ? "1 só de fala não usa proxy" : "os " + gA.soFala.length + " só de fala não usam proxy")));
    }
    pintarAusentes(raiz, gA.ausentes);
    if (!vinculados(estado)) {
      raiz.appendChild(el("div", "pzp-nota",
        "ainda não achei este material dentro do projeto do Premiere — os pares " +
        "estão prontos e eu vinculo assim que ele entrar."));
    }
  }

  function pintarParcial(raiz, naFila) {
    var g = grupos(estado), faltam = semPar(estado), chaves = chavesDeFala();
    var gerar_ = aGerar(estado);
    pintarLinhaDaConferencia(raiz);
    var partes = [g.casados + (g.casados === 1 ? " casado ✓" : " casados ✓"),
      faltam.length + " sem par pelo nome"];
    if (g.soFala.length) { partes.push(g.soFala.length + " só fala (dispensa)"); }
    if (g.invalidos.length) {
      partes.push(g.invalidos.length + (g.invalidos.length === 1 ? " par inválido" : " pares inválidos"));
    }
    if (g.ausentes.length) {
      partes.push(g.ausentes.length + (g.ausentes.length === 1 ? " original fora do lugar" : " originais fora do lugar"));
    }
    raiz.appendChild(el("div", "pzp-conta", partes.join(" · ")));
    var badge = badgeDaCamera(estado);
    if (badge) { raiz.appendChild(el("div", "pzp-badge", badge)); }
    var caixa = el("div", "pzp-lista");
    var quantos = estado.verTodos ? faltam.length : QUANTOS_NA_LISTA;
    for (var i = 0; i < faltam.length && i < quantos; i++) {
      var linha = el("div", "pzp-item");
      linha.appendChild(el("span", "pzp-nm", nomeDe(faltam[i])));
      linha.appendChild(el("span", ehSoFala(faltam[i], chaves) ? "pzp-tag" : "pzp-tag-err",
        ehSoFala(faltam[i], chaves) ? "só fala — não precisa" : "nenhum candidato"));
      caixa.appendChild(linha);
    }
    for (var iv = 0; iv < g.invalidos.length; iv++) {
      var linhaInv = el("div", "pzp-item");
      linhaInv.appendChild(el("span", "pzp-nm", nomeDe(g.invalidos[iv].original)));
      linhaInv.appendChild(el("span", "pzp-tag-err", "o próprio original — não vale"));
      caixa.appendChild(linhaInv);
    }
    raiz.appendChild(caixa);
    pintarAusentes(raiz, g.ausentes);
    if (faltam.length > QUANTOS_NA_LISTA) {
      var mais = el("div", "pzp-acoes");
      mais.appendChild(botao(estado.verTodos ? "▴ mostrar menos" : ("▾ ver os " + faltam.length),
        "pzp-mini", function () {
          estado.verTodos = !estado.verTodos;
          publicar();
          return null;
        }));
      raiz.appendChild(mais);
    }
    // as duas saídas quando falta: «Sei onde estão» (pasta / escolher) e
    // «Gerar» — a pergunta antiga não aparece mais antes da conferência
    raiz.appendChild(cartaoDeAcao("📂", (gerar_.length ? "Sei onde estão · " : "") + "Apontar a pasta dos proxies",
      "eu caso pelo nome-base e mostro o resultado antes de vincular",
      function () { return apontarPasta(); }));
    if (!gerar_.length) {
      raiz.appendChild(el("div", "pzp-nota", "tudo que precisa de proxy já tem ✓" +
        (g.soFala.length ? " — os " + g.soFala.length + " só de fala não usam proxy" : "")));
    } else if (naFila) {
      // dentro da Fila a execução é da corrente: aqui fica a INTENÇÃO, visível
      // (gravação de 25/08: o botão era apagado e o card virava beco)
      // D37 (27/08): singular quando é um só — «o 1 … será gerado»
      raiz.appendChild(el("div", "pzp-nota pzp-intencao", "⚡ " + (gerar_.length === 1 ?
        "o 1 sem proxy será gerado" : "os " + gerar_.length + " sem proxy serão gerados") +
        " ao disparar a fila (" + rotuloQualidade() + ", placa de vídeo quando houver)"));
    } else {
      raiz.appendChild(cartaoDeAcao("⚡", (gerar_.length === 1 ? "Gerar só esse 1" : "Gerar só esses " + gerar_.length) + " pelo DECUPA",
        "os que faltam — o que já tem proxy não é refeito",
        function () { return gerarFaltantes(); }, true));
    }
    pintarDobraQualidade(raiz);
    raiz.appendChild(el("div", "pzp-nota pzp-centro", NOTA_PARES));
  }

  // wp9 (item 7): o original que o disco não tem. Não é «a gerar» (não dá
  // pra gerar proxy do que não existe) e não é «casado»: é «fora do lugar» —
  // o HD trocou de letra ou a pasta mudou. O gesto de religar já existe na
  // aba Takes (Localizar arquivo) e na bin do Premiere; esta etapa NÃO
  // navega (R13) — ela diz onde fica e relê o disco no «conferir de novo».
  function pintarAusentes(raiz, ausentes) {
    if (!ausentes || !ausentes.length) { return; }
    var n = ausentes.length;
    var caixa = el("div", "pzp-ausentes");
    caixa.appendChild(el("div", "pzp-tag-err", "⚠ " + n +
      (n === 1 ? " original fora do lugar" : " originais fora do lugar") +
      " — o projeto lembra de um caminho que não existe mais no disco"));
    var lista = el("div", "pzp-lista");
    for (var i = 0; i < n && i < QUANTOS_NA_LISTA; i++) {
      var linha = el("div", "pzp-item");
      linha.appendChild(el("span", "pzp-nm", nomeDe(ausentes[i])));
      linha.appendChild(el("span", "pzp-tag-err", "não achei no disco"));
      lista.appendChild(linha);
    }
    caixa.appendChild(lista);
    caixa.appendChild(el("div", "pzp-nota",
      "o HD pode ter trocado de letra ou a pasta mudou. Religue na aba Takes (botão «Localizar arquivo») " +
      "ou pela bin do Premiere e clique «conferir de novo» aqui."));
    caixa.appendChild(botao("conferir de novo", "pzp-mini", function () { return conferir(); }));
    raiz.appendChild(caixa);
  }

  function cartaoDeAcao(icone, titulo, apoio, aoClicar, executa) {
    var b = el("button", "pzp-card" + (executa ? " pz-executa" : ""));
    b.type = "button";
    b.appendChild(el("span", "pzp-card-ic", icone));
    var txt = el("span", "pzp-card-txt");
    txt.appendChild(el("b", null, titulo));
    if (apoio) { txt.appendChild(el("small", null, apoio)); }
    b.appendChild(txt);
    b.addEventListener("click", protegido(aoClicar));
    return b;
  }

  function pintarConferencia(raiz) {
    var c = estado.conferencia;
    var cab = el("div", "pzp-cab");
    cab.appendChild(botao("‹ voltar", "pzp-mini", function () { return voltarDaConferencia(); }));
    cab.appendChild(el("span", "pzp-cab-t", "Casar proxies"));
    raiz.appendChild(cab);
    var caminho = el("div", "pzp-caminho");
    caminho.appendChild(el("span", "pzp-caminho-t", c.pasta));
    caminho.appendChild(botao("📂", "pzp-mini pzp-pasta-btn", function () {
      return abrirNoSistema(c.pasta);
    }));
    raiz.appendChild(caminho);
    var caixa = el("div", "pzp-lista"), i;
    for (i = 0; i < c.pares.length; i++) {
      var linha = el("div", "pzp-item");
      linha.appendChild(el("span", "pzp-nm",
        nomeDe(c.pares[i].original) + " ← " + nomeDe(c.pares[i].proxy)));
      linha.appendChild(el("span", "pzp-tag", "✓"));
      caixa.appendChild(linha);
    }
    for (i = 0; i < c.semPar.length; i++) {
      (function (original) {
        var linha = el("div", "pzp-item");
        linha.appendChild(el("span", "pzp-nm", nomeDe(original)));
        linha.appendChild(el("span", "pzp-tag-err", "sem candidato"));
        linha.appendChild(botao("escolher…", "pzp-mini", function () {
          return escolherProxyDe(original);
        }));
        caixa.appendChild(linha);
      })(c.semPar[i]);
    }
    raiz.appendChild(caixa);
    raiz.appendChild(el("div", "pzp-nota pzp-centro", NOTA_PARES));
    var n = c.pares.length;
    var cta = botao(n === 1 ? "Vincular o 1 par ›" : ("Vincular os " + n + " pares ›"),
      "pzp-cta pz-executa", function () { return vincularConferencia(); });
    // vincular é leve (attach no Premiere) e a Fila precisa dele pra seguir:
    // não é apagado pelo removerExecutores da Fila
    cta.setAttribute("data-fila", "mantem");
    if (!n) { cta.disabled = true; }
    raiz.appendChild(cta);
  }

  function pintarGerando(raiz) {
    var pr = estado.progresso || { k: 0, n: 0, nome: "" };
    var caixa = el("div", "pzp-progresso");
    caixa.appendChild(el("div", "pzp-rodando", "⟳ " + pr.k + "/" + pr.n));
    if (pr.nome) { caixa.appendChild(el("div", "pzp-nota", pr.nome)); }
    caixa.appendChild(el("div", "pzp-nota",
      "quando estes proxies terminarem, a decupagem começa na etapa seguinte"));
    var cancelar = botao(estado.cancelando ? "Cancelando…" : "Cancelar proxies",
      "pzp-mini pzp-cancelar", cancelarGeracao);
    cancelar.disabled = estado.cancelando;
    caixa.appendChild(cancelar);
    raiz.appendChild(caixa);
  }

  function pintarRelatorio(raiz) {
    var linhas = linhasDoRelatorio();
    for (var i = 0; i < linhas.length; i++) {
      raiz.appendChild(el("div",
        linhas[i].tom === "ok" ? "pzp-linha-ok" : "pzp-linha-aviso", linhas[i].texto));
    }
    if (estado.pendentes.length) {
      var acoes = el("div", "pzp-acoes");
      var b = botao(estado.enviandoAme ? "enviando…" : ROTULO_AME,
        "pzp-mini pz-executa", function () {
        return enviarAoMediaEncoder();
      });
      if (estado.enviandoAme) { b.disabled = true; }
      acoes.appendChild(b);
      raiz.appendChild(acoes);
    }
    if (estado.falhas.length) {
      var caixa = el("div", "pzp-lista");
      for (var j = 0; j < estado.falhas.length && j < QUANTOS_NA_LISTA; j++) {
        var f = estado.falhas[j] || {};
        var linha = el("div", "pzp-item");
        linha.appendChild(el("span", "pzp-nm", str(f.arquivo)));
        linha.appendChild(el("span", "pzp-tag-err", (f.motivos || []).join("; ") || "falhou"));
        caixa.appendChild(linha);
      }
      raiz.appendChild(caixa);
      var acoes2 = el("div", "pzp-acoes");
      acoes2.appendChild(botao("tentar de novo", "pzp-mini pz-executa", function () {
        return tentarDeNovo();
      }));
      raiz.appendChild(acoes2);
    }
  }

  // Respondeu «da câmera» e não havia nenhum: beco com saída, nunca a pergunta
  // reaparecendo em silêncio como se o clique não tivesse acontecido.
  function pintarSemCamera(raiz) {
    var faltam = semPar(estado);
    var cab = el("div", "pzp-cab");
    cab.appendChild(el("span", "pzp-cab-t", "📷 Da câmera"));
    cab.appendChild(botao("trocar", "pzp-mini", function () { return trocar(); }));
    raiz.appendChild(cab);
    raiz.appendChild(el("div", "pzp-beco",
      "Não achei proxy de câmera neste material: nenhum arquivo com o nome do " +
      "original + _Proxy, e nenhuma pasta SUB do cartão."));
    raiz.appendChild(cartaoDeAcao("📂", "Apontar a pasta dos proxies",
      "eu caso pelo nome-base e mostro o resultado antes de vincular",
      function () { return apontarPasta(); }));
    // sem leitura do disco não existe número honesto pra oferecer aqui
    raiz.appendChild(cartaoDeAcao("⚡", temLeitura(estado)
      ? ("Gerar os " + faltam.length + " pelo DECUPA") : "Gerar pelo DECUPA",
      "faço as versões leves aqui mesmo",
      function () { return responder("gerar"); }));
  }

  function pintarBracoGerar(raiz, naFila) {
    var faltam = semPar(estado);
    var cab = el("div", "pzp-cab");
    cab.appendChild(el("span", "pzp-cab-t", "⚡ Gerar pelo DECUPA"));
    cab.appendChild(botao("trocar", "pzp-mini", function () { return trocar(); }));
    raiz.appendChild(cab);
    // Disco não lido não vira anúncio: 0 aqui é ignorância, não cobertura — e
    // sem uma saída o editor ficava sem NENHUM jeito de mandar regerar (B1).
    if (!temLeitura(estado)) {
      raiz.appendChild(el("div", "pzp-beco",
        "Ainda não consegui ler o material desta pasta — por isso não sei " +
        "quantos proxies faltam."));
      var onde = el("div", "pzp-caminho");
      onde.appendChild(el("span", "pzp-caminho-t", pastaDoMaterial()));
      raiz.appendChild(onde);
      var saida = el("div", "pzp-acoes");
      saida.appendChild(botao("conferir de novo", "pzp-mini", function () {
        return conferir();
      }));
      raiz.appendChild(saida);
      return;
    }
    pintarLinhaDaConferencia(raiz);
    pintarQualidade(raiz);
    if (naFila && faltam.length) {
      raiz.appendChild(el("div", "pzp-nota pzp-intencao", "⚡ os " + faltam.length +
        " serão gerados ao disparar a fila (" + rotuloQualidade() + ", placa de vídeo quando houver)"));
    }
    var cta = botao("Gerar os " + faltam.length + " pelo DECUPA ›",
      "pzp-cta pz-executa", function () {
      return gerarFaltantes();
    });
    if (!faltam.length) { cta.disabled = true; }
    raiz.appendChild(cta);
    if (!faltam.length) {
      raiz.appendChild(el("div", "pzp-nota", "todo o material já tem proxy."));
      // a cobertura é sempre relida do disco: quem apagou um proxy por fora
      // precisa de um jeito de dizer isso à tela sem fechar o Premiere
      var acoes = el("div", "pzp-acoes");
      acoes.appendChild(botao("conferir de novo", "pzp-mini", function () {
        return conferir();
      }));
      raiz.appendChild(acoes);
    }
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js).
  function corpo(sit, st, opts) {
    injetarCss();
    var naFila = !!(opts && opts.configOnly);
    var raiz = el("div", "pzp");

    // A etapa 1 pode ter descoberto a pasta do material DEPOIS do nosso
    // acordar — a repintura é o gancho que reata a conferência (B1).
    sincronizarMaterialAtual();
    garantirConferencia();

    if (estado.conferencia) {
      pintarConferencia(raiz);
      return raiz;
    }
    if (!pastaDoMaterial()) {
      raiz.appendChild(el("div", "pzp-nota",
        "Assim que os brutos entrarem, eu conto os proxies aqui."));
      raiz.appendChild(el("div", "pzp-nota",
        "é a pasta do material que diz quais originais já têm versão leve."));
      return raiz;
    }
    pintarErro(raiz);
    if (estado.gerando) {
      pintarGerando(raiz);
      pintarRelatorio(raiz);
      return raiz;
    }
    // Regra do dono (26/08): o card ABRE conferindo (1 Premiere → 2 pasta ao
    // lado), automático; sem leitura não há pergunta nem anúncio — só o
    // «conferindo…» e, se a leitura falhou, a saída «conferir de novo».
    if (!estado.scan) {
      if (estado.lendo) {
        raiz.appendChild(el("div", "pzp-nota", "conferindo os proxies no Premiere e na pasta ao lado…"));
        return raiz;
      }
      raiz.appendChild(el("div", "pzp-beco",
        "Ainda não consegui conferir os proxies deste material — por isso não sei quantos faltam."));
      var saidaLeitura = el("div", "pzp-acoes");
      saidaLeitura.appendChild(botao("conferir de novo", "pzp-mini", function () { return conferir(); }));
      raiz.appendChild(saidaLeitura);
      return raiz;
    }
    // a pergunta antiga («De onde vêm os proxies?») só volta pelo «trocar»
    if (estado.perguntar) {
      pintarPergunta(raiz);
      pintarRelatorio(raiz);
      return raiz;
    }
    if (estado.origem === "camera" && !pares(estado).length) {
      pintarSemCamera(raiz);
      pintarRelatorio(raiz);
      return raiz;
    }
    if (estado.origem === "gerar" && !temTudo(estado)) {
      pintarBracoGerar(raiz, naFila);
      pintarRelatorio(raiz);
      return raiz;
    }
    if (temTudo(estado)) {
      pintarAnuncio(raiz);
      pintarCobertura(raiz);
      pintarRelatorio(raiz);
      pintarDobraQualidade(raiz);
      return raiz;
    }
    pintarParcial(raiz, naFila);
    pintarRelatorio(raiz);
    return raiz;
  }

  // O plugue da casca (o mesmo que a F4.1 abriu).
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.proxies = {
    iniciar: iniciar, corpo: corpo, parar: parar, materialMudou: materialMudou
  };

  VIBE.produzirProxies = {
    PERGUNTA: PERGUNTA,
    RESPOSTAS: RESPOSTAS,
    dados: dados,
    iniciar: iniciar,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    badgeDaCamera: badgeDaCamera,
    conferir: conferir,
    responder: responder,
    trocar: trocar,
    apontarPasta: apontarPasta,
    escolherProxyDe: escolherProxyDe,
    vincularConferencia: vincularConferencia,
    voltarDaConferencia: voltarDaConferencia,
    marcarItem: marcarItem,
    gerarFaltantes: gerarFaltantes,
    cancelar: cancelarGeracao,
    gerarDosMarcados: gerarDosMarcados,
    tentarDeNovo: tentarDeNovo,
    enviarAoMediaEncoder: enviarAoMediaEncoder,
    paresPara: paresPara,
    trocarCodec: trocarCodec,
    trocarEscala: trocarEscala,
    // wp9: as portas que a Fila e a etapa 3 usam pra não confundir ignorância
    // com «pronto»: houve leitura? e «vá olhar o disco» (idempotente)
    temLeitura: function (st) { return temLeitura(st || estado); },
    garantirConferencia: garantirConferencia,
    grupos: function (st) { return copia(grupos(st || estado)); },
    corpo: corpo
  };
})();
