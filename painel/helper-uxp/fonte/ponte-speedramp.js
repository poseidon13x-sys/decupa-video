/* Ponte minima do Speed ramp entre o painel CEP e o Premiere UXP. */
(function () {
  "use strict";

  const MAX_LOG_LINES = 30;
  const linhasLog = [];
  const saida = document.getElementById("saida");
  const status = document.getElementById("status");
  const botaoVerificar = document.getElementById("btnVerificar");

  function podarLog() {
    if (linhasLog.length > MAX_LOG_LINES) {
      linhasLog.splice(0, linhasLog.length - MAX_LOG_LINES);
    }
  }

  function registrarLog(texto) {
    linhasLog.push(String(texto));
    podarLog();
    if (saida) saida.textContent = linhasLog.join("\n");
  }

  function definirStatus(texto) {
    if (status) status.textContent = String(texto);
  }

  function horaLocal() {
    return new Date().toLocaleTimeString().split(":").slice(0, 2).join(":");
  }

  function motivoCurto(texto) {
    const linhas = String(texto || "").split(/\r?\n/);
    const linhaErro = linhas.find((linha) => /^ERRO:\s*/.test(linha));
    const motivo = (linhaErro || "").replace(/^ERRO:\s*/, "").trim();
    return (motivo || "o painel não conseguiu aplicar a rampa").substring(0, 120);
  }

  function mostrarResultado(passou, texto, resultadoGravado) {
    const hora = horaLocal();
    if (passou && resultadoGravado) {
      definirStatus("última rampa: " + hora + " — deu certo");
      registrarLog("Rampa concluída com sucesso às " + hora + ".");
      return;
    }
    const motivo = resultadoGravado
      ? motivoCurto(texto)
      : "o resultado não pôde ser gravado";
    definirStatus("última rampa: " + hora + " — falhou: " + motivo);
    registrarLog("Rampa falhou às " + hora + ": " + motivo);
  }

  function cloneTempDir() {
    try {
      const proc = require("process");
      if (proc && proc.env && (proc.env.TEMP || proc.env.TMP)) {
        return String(proc.env.TEMP || proc.env.TMP).replace(/\\/g, "/") + "/decupa_video_bridge_v1";
      }
      // macOS: a variável é TMPDIR (com barra final). O painel CEP usa o
      // os.tmpdir() do Node = TMPDIR sem a barra; espelha pra cair na MESMA
      // pasta. "/var" é symlink de "/private/var" — usa o caminho real pra não
      // depender do UXP resolver symlink (pro CEP tanto faz, é o mesmo lugar).
      if (proc && proc.env && proc.env.TMPDIR) {
        let t = String(proc.env.TMPDIR).replace(/\/+$/, "");
        if (t.indexOf("/var/") === 0) { t = "/private" + t; }
        return t + "/decupa_video_bridge_v1";
      }
    } catch (e0) {}
    try {
      const os = require("os");
      if (os && typeof os.tmpdir === "function") {
        return String(os.tmpdir()).replace(/\\/g, "/") + "/decupa_video_bridge_v1";
      }
    } catch (e1) {}
    return "C:/Temp/decupa_video_bridge_v1";
  }

  let CLONE_DIR = cloneTempDir();
  let CLONE_TRIGGER = CLONE_DIR + "/speed_ramp_clone.trigger";
  const HELPER_HEARTBEAT = "speed_ramp_helper_heartbeat.json";
  const HELPER_PROBE = "speed_ramp_helper_probe.json";
  const HELPER_SCHEMA = 1;
  const HELPER_VERSION = "1.0.0";
  const HELPER_CAPABILITIES = ["speed_ramp_clone_v1", "transicao_commit_v1"];
  const CLONE_BIN = "DECUPA.VIDEO ▸ SPEED RAMP (auto)";
  let ponteAtiva = false;
  let ultimoErroPonte = "";
  const authNoncesAtivos = new Map();
  const authNoncesConsumidos = new Set();
  const authRequestIdsConsumidos = new Set();
  let mutacaoAutorizada = "";

  function authNonceValido(valor) {
    return /^[A-Za-z0-9_-]{8,128}$/.test(String(valor || ""));
  }

  function lembrarNonceConsumido(nonce) {
    authNoncesConsumidos.add(nonce);
    while (authNoncesConsumidos.size > 32) {
      authNoncesConsumidos.delete(authNoncesConsumidos.values().next().value);
    }
  }

  function lembrarRequestIdConsumido(requestId) {
    authRequestIdsConsumidos.add(requestId);
    while (authRequestIdsConsumidos.size > 64) {
      authRequestIdsConsumidos.delete(authRequestIdsConsumidos.values().next().value);
    }
  }

  function autorizarMutacao(despacho, job) {
    const requestId = cloneRequestId(despacho && despacho.requestId);
    const nonceTrigger = String(despacho && despacho.authNonce || "");
    const nonceJob = String(job && job.authNonce || "");
    if (String(job && job.requestId || "") !== requestId) {
      throw new Error("o job não corresponde ao requestId despachado");
    }
    if (!authNonceValido(nonceTrigger) || nonceTrigger !== nonceJob) {
      throw new Error("pedido local sem autenticação válida");
    }
    if (authRequestIdsConsumidos.has(requestId)) {
      throw new Error("requestId local já consumido");
    }
    if (!authNoncesAtivos.has(nonceTrigger) || authNoncesConsumidos.has(nonceTrigger) ||
        Date.now() > Number(authNoncesAtivos.get(nonceTrigger) || 0)) {
      throw new Error("autorização local ausente, expirada ou já consumida");
    }
    if (mutacaoAutorizada) throw new Error("outra alteração autenticada ainda está em andamento");
    authNoncesAtivos.delete(nonceTrigger);
    lembrarNonceConsumido(nonceTrigger);
    lembrarRequestIdConsumido(requestId);
    mutacaoAutorizada = requestId;
    return requestId;
  }

  function liberarMutacao(requestId) {
    if (mutacaoAutorizada === String(requestId || "")) mutacaoAutorizada = "";
  }

  /* Camada de I/O sobre a superfície UXP MEDIDA (docs/uxp S1/B47/B14):
     - fs: readFileSync/writeFileSync/readdirSync/lstatSync EXISTEM;
       existsSync/mkdirSync/statSync NÃO; unlinkSync existe mas não apaga.
     - process/os: require não estoura mas devolve 0 chaves — não confiar.
     - localFileSystem: getEntryWithUrl funciona com caminho absoluto que
       EXISTE; entrada ausente → "Could not find an entry"; criar pasta =
       ancestral existente + createFolder; getTemporaryFolder().nativePath
       mora DENTRO do temp do sistema. */
  function fsNativo() {
    try { return require("fs"); } catch (eFs) { return null; }
  }

  function lfsUxp() {
    try { return require("uxp").storage.localFileSystem; } catch (eLfs) { return null; }
  }

  function existeNoDisco(path) {
    const fs = fsNativo();
    if (!fs) return false;
    if (typeof fs.existsSync === "function") {
      try { return !!fs.existsSync(path); } catch (e) { return false; }
    }
    if (typeof fs.lstatSync === "function") {
      try { fs.lstatSync(path); return true; } catch (e) { return false; }
    }
    return false;
  }

  let pastaPonteResolvida = false;
  async function resolverPastaPonte() {
    // O UXP não tem os/process: deriva o temp do sistema do temp do próprio
    // plugin, que sempre mora dentro dele (<TEMP>/Adobe/UXP/PluginsStorage/…,
    // medido no Win 26.2 — B47). Tirando o sufixo, cai na mesma raiz que o CEP
    // usa via os.tmpdir(); no Mac, /var e /private/var são a mesma pasta.
    if (pastaPonteResolvida) return;
    pastaPonteResolvida = true;
    try {
      const lfs = lfsUxp();
      if (lfs && typeof lfs.getTemporaryFolder === "function") {
        const e = await lfs.getTemporaryFolder();
        const p = String(e && e.nativePath || "").replace(/\\/g, "/").replace(/\/+$/, "");
        const i = p.indexOf("/Adobe/UXP");
        if (i > 0) {
          CLONE_DIR = p.substring(0, i) + "/decupa_video_bridge_v1";
          CLONE_TRIGGER = CLONE_DIR + "/speed_ramp_clone.trigger";
          TRANSICAO_TRIGGER = CLONE_DIR + "/transicao_commit.trigger";
        }
      }
    } catch (e) {}
  }

  async function lerArquivo(path) {
    try {
      const entrada = await lfsUxp().getEntryWithUrl("file:/" + path);
      return await entrada.read();
    } catch (eLfs) {
      if (existeNoDisco(path)) return fsNativo().readFileSync(path, "utf8");
      throw eLfs;
    }
  }

  async function arquivoExiste(path) {
    try {
      await lfsUxp().getEntryWithUrl("file:/" + path);
      return true;
    } catch (eLfs) {
      return existeNoDisco(path);
    }
  }

  async function gravarArquivo(path, texto) {
    try {
      const corte = path.lastIndexOf("/");
      const pasta = await lfsUxp().getEntryWithUrl("file:/" + path.substring(0, corte));
      const arq = await pasta.createFile(path.substring(corte + 1), { overwrite: true });
      await arq.write(texto);
    } catch (eLfs) {
      const fs = fsNativo();
      if (fs && typeof fs.writeFileSync === "function") {
        fs.writeFileSync(path, texto, "utf8");
        return;
      }
      throw eLfs;
    }
  }

  async function gravarArquivoAtomico(path, texto) {
    const corte = path.lastIndexOf("/");
    if (corte <= 0) throw new Error("caminho de publicação inválido");
    const pastaPath = path.substring(0, corte);
    const nomeAlvo = path.substring(corte + 1);
    const temporario = path + ".tmp-" + Date.now().toString(36) + "-" +
      Math.random().toString(36).substring(2, 10);
    await gravarArquivo(temporario, texto);

    async function publicou() {
      try { return String(await lerArquivo(path)) === String(texto); }
      catch (e) { return false; }
    }
    async function concluirSePublicado() {
      if (!await publicou()) return false;
      try { await apagarArquivo(temporario); } catch (e) {}
      return true;
    }

    const lfs = lfsUxp();
    try {
      const pasta = await lfs.getEntryWithUrl("file:/" + pastaPath);
      const entrada = await lfs.getEntryWithUrl("file:/" + temporario);
      if (entrada && typeof entrada.moveTo === "function") {
        await entrada.moveTo(pasta, {overwrite:true, allowOverwrite:true, newName:nomeAlvo});
        if (await concluirSePublicado()) return;
      }
    } catch (eMoveTo) {
      if (await concluirSePublicado()) return;
    }

    const fs = fsNativo();
    if (fs && typeof fs.rename === "function") {
      try {
        await fs.rename(temporario, path);
        if (await concluirSePublicado()) return;
      } catch (eRename) {
        if (await concluirSePublicado()) return;
      }
    }

    try { await apagarArquivo(temporario); } catch (eLimpar) {}
    throw new Error("não consegui publicar o arquivo sem expor escrita parcial");
  }

  async function garantirPastaPonte() {
    await resolverPastaPonte();
    let causa = "";
    const lfs = lfsUxp();
    if (lfs) {
      try { await lfs.getEntryWithUrl("file:/" + CLONE_DIR); return; } catch (eAusente) {}
      try {
        const corte = CLONE_DIR.lastIndexOf("/");
        if (corte <= 0) throw new Error("caminho temporário inválido: " + CLONE_DIR);
        const pai = await lfs.getEntryWithUrl("file:/" + CLONE_DIR.substring(0, corte));
        await pai.createFolder(CLONE_DIR.substring(corte + 1));
        return;
      } catch (eCriar) {
        causa = String(eCriar);
        try { await lfs.getEntryWithUrl("file:/" + CLONE_DIR); return; } catch (eReabrir) {}
      }
    }
    const fs = fsNativo();
    if (fs && typeof fs.mkdirSync === "function") {
      try { fs.mkdirSync(CLONE_DIR, { recursive: true }); return; } catch (eMk) {}
    }
    // O CEP cria a pasta ANTES do handshake (livre.js); o tick de 700 ms retenta.
    if (await arquivoExiste(CLONE_DIR)) return;
    throw new Error("não consegui criar " + CLONE_DIR + (causa ? ": " + causa : ""));
  }

  async function nonceDaProva() {
    try {
      const prova = JSON.parse(await lerArquivo(CLONE_DIR + "/" + HELPER_PROBE));
      const nonce = String(prova && prova.nonce || "");
      const idade = Date.now() - Number(prova && prova.ts || 0);
      if (Number(prova && prova.schema) === HELPER_SCHEMA && authNonceValido(nonce) &&
          idade >= 0 && idade <= 5000 && !authNoncesConsumidos.has(nonce)) {
        await apagarArquivo(CLONE_DIR + "/" + HELPER_PROBE);
        return {nonce:nonce, capability:String(prova && prova.capability || "")};
      }
    } catch (e) {}
    return null;
  }

  async function gravarHeartbeatHelper() {
    try {
      await garantirPastaPonte();
      const prova = await nonceDaProva();
      const nonce = String(prova && prova.nonce || "");
      if (nonce) {
        authNoncesAtivos.set(nonce, Date.now() + 5000);
        for (const [capability, expiraEm] of authNoncesAtivos) {
          if (Date.now() > expiraEm) authNoncesAtivos.delete(capability);
        }
      }
      const heartbeat = {
        schema: HELPER_SCHEMA,
        helperVersion: HELPER_VERSION,
        capabilities: HELPER_CAPABILITIES.slice(),
        ts: Date.now(),
        pronto: true
      };
      if (nonce) {
        heartbeat.nonce = nonce;
        if (String(prova && prova.capability || "") === "transicao_commit_v1") {
          try {
            const ppro = require("premierepro");
            const projeto = await ppro.Project.getActiveProject();
            const ativa = projeto ? await projeto.getActiveSequence() : null;
            const activeSequenceGuid = ativa ? guidTexto(ativa) : "";
            if (activeSequenceGuid) {
              heartbeat.activeSequenceGuid = activeSequenceGuid;
              heartbeat.activeSequenceName = String(ativa && ativa.name || "");
            }
          } catch (eSequencia) {}
        }
      }
      await gravarArquivo(CLONE_DIR + "/" + HELPER_HEARTBEAT, JSON.stringify(heartbeat));
      if (!ponteAtiva) {
        definirStatus("ponte ativa — aguardando o painel DECUPA.VIDEO…");
        registrarLog("Ponte ativa. Aguardando o painel DECUPA.VIDEO…");
      }
      ponteAtiva = true;
      ultimoErroPonte = "";
      return true;
    } catch (e) {
      const detalhe = String(e && e.message ? e.message : e);
      definirStatus("ponte indisponível — não consegui preparar a pasta compartilhada");
      if (detalhe !== ultimoErroPonte) {
        registrarLog("Ponte indisponível em " + CLONE_DIR + ": " + detalhe);
        ultimoErroPonte = detalhe;
      }
      ponteAtiva = false;
      return false;
    }
  }

  function cloneRequestId(value) {
    const id = String(value || "");
    if (!/^[A-Za-z0-9_-]{8,96}$/.test(id)) throw new Error("requestId do clone inválido");
    return id;
  }

  function clonePaths(requestId) {
    const id = cloneRequestId(requestId);
    return {
      source: CLONE_DIR + "/speed_ramp_clone_source_" + id + ".xml",
      job: CLONE_DIR + "/speed_ramp_clone_job_" + id + ".json",
      result: "resultado_speed_ramp_clone_" + id + ".json"
    };
  }

  function guidTexto(seq) {
    try { return String(seq.guid); } catch (e) { return ""; }
  }

  function mesmoTempo(a, b) {
    if (!a || !b) return false;
    try { return String(a.ticks) === String(b.ticks); } catch (e) {}
    return Math.abs(Number(a.seconds) - Number(b.seconds)) < 0.000001;
  }

  async function itensVideo(seq, indice) {
    const faixa = await seq.getVideoTrack(indice);
    const itens = await faixa.getTrackItems(1, false);
    return Array.from(itens || []);
  }

  async function contarAudio(seq) {
    let total = 0;
    const n = await seq.getAudioTrackCount();
    for (let i = 0; i < n; i += 1) {
      const faixa = await seq.getAudioTrack(i);
      const itens = await faixa.getTrackItems(1, false);
      total += (itens && itens.length) || 0;
    }
    return total;
  }

  function comoPasta(ppro, item) {
    try {
      const pasta = ppro.FolderItem.cast(item);
      return pasta && typeof pasta.getItems === "function" ? pasta : null;
    } catch (e) { return null; }
  }

  async function acharPastaRamp(raiz, ppro) {
    const itens = await raiz.getItems();
    for (const item of Array.from(itens || [])) {
      if (String(item.name) !== CLONE_BIN && String(item.name).indexOf(CLONE_BIN + " ") !== 0) continue;
      const pasta = comoPasta(ppro, item);
      if (pasta) return pasta;
    }
    return null;
  }

  async function garantirPastaRamp(projeto, ppro) {
    let raiz = await projeto.getRootItem();
    let pasta = await acharPastaRamp(raiz, ppro);
    if (pasta) return pasta;
    let criou = false;
    projeto.lockedAccess(function () {
      criou = projeto.executeTransaction(function (tx) {
        tx.addAction(raiz.createBinAction(CLONE_BIN, true));
      }, "DECUPA.VIDEO: criar bin do speed ramp");
    });
    if (!criou) throw new Error("não consegui criar a bin técnica do Speed ramp");
    raiz = await projeto.getRootItem();
    pasta = await acharPastaRamp(raiz, ppro);
    if (!pasta) throw new Error("a bin técnica do Speed ramp não apareceu no projeto");
    return pasta;
  }

  async function idProjeto(item) {
    try {
      const valor = item.getId();
      return String(valor && typeof valor.then === "function" ? await valor : valor);
    } catch (e) { return ""; }
  }

  function normalizarCaminho(value) {
    return String(value || "").replace(/\\/g, "/").toLowerCase();
  }

  async function caminhoProjeto(item) {
    try {
      if (item && typeof item.getMediaFilePath === "function") {
        const value = item.getMediaFilePath();
        return normalizarCaminho(value && typeof value.then === "function" ? await value : value);
      }
    } catch (e) {}
    try {
      if (item && typeof item.getMediaPath === "function") {
        const value = item.getMediaPath();
        return normalizarCaminho(value && typeof value.then === "function" ? await value : value);
      }
    } catch (e) {}
    return "";
  }

  async function identidadeTrackItem(trackItem) {
    const projectItem = await trackItem.getProjectItem();
    return { id: await idProjeto(projectItem), path: await caminhoProjeto(projectItem) };
  }

  /* No Mac, as transições usam o mesmo helper vivo do Speed Ramp para que a
     clonagem entre sequências seja uma única transação do Premiere. */
  let TRANSICAO_TRIGGER = CLONE_DIR + "/transicao_commit.trigger";
  function transicaoPaths(requestId) {
    const id = cloneRequestId(requestId);
    return { job: CLONE_DIR + "/transicao_commit_job_" + id + ".json",
      result: "resultado_transicao_commit_" + id + ".json" };
  }
  async function faixaTransicao(seq, media, indice) {
    return media === "video" ? await seq.getVideoTrack(indice) : await seq.getAudioTrack(indice);
  }

  async function acharDoadorTransicao(seq, plano, ppro) {
    const faixa = await faixaTransicao(seq, plano.media, Number(plano.donorTrack));
    const itens = Array.from(await faixa.getTrackItems(ppro.Constants.TrackItemType.CLIP, false) || []);
    const exatos = [];
    for (const item of itens) {
      if (String((await item.getStartTime()).ticks) !== String(plano.donorStartTicks) ||
          Number(await item.getTrackIndex()) !== Number(plano.donorTrack)) continue;
      const identidade = await identidadeTrackItem(item);
      if (identidadeTransicaoExata({id:plano.donorProjectItemId, path:plano.donorPath}, identidade)) {
        exatos.push(item);
      }
    }
    if (exatos.length !== 1) {
      throw new Error("o doador da transição mudou ou ficou ambíguo; a timeline não foi alterada");
    }
    return exatos[0];
  }

  async function acharSequenciaDoadoraTransicao(sequencias, destino, job, ppro) {
    const candidatas = [];
    for (const seq of sequencias) {
      if (seq === destino || guidTexto(seq) === String(job.targetSequenceGuid)) continue;
      try {
        const fingerprintPorItem = new Map();
        for (const plano of job.clones) {
          const item = await acharDoadorTransicao(seq, plano, ppro);
          const fingerprint = [String(plano.media), String(plano.donorTrack),
            String(plano.donorStartTicks), String(plano.donorProjectItemId),
            normalizarCaminho(plano.donorPath)].join("\u001f");
          if (fingerprintPorItem.has(item) && fingerprintPorItem.get(item) !== fingerprint) {
            throw new Error("fingerprints diferentes apontaram para o mesmo doador");
          }
          fingerprintPorItem.set(item, fingerprint);
        }
        candidatas.push(seq);
      } catch (eCandidata) {}
    }
    if (candidatas.length !== 1) {
      throw new Error("não achei um único doador preparado; a timeline não foi alterada");
    }
    return candidatas[0];
  }

  function identidadeTransicaoExata(esperada, atual) {
    const id = String(esperada && esperada.id || "");
    const path = normalizarCaminho(esperada && esperada.path);
    if (!id && !path) return false;
    if (id && String(atual && atual.id || "") !== id) return false;
    if (path && normalizarCaminho(atual && atual.path) !== path) return false;
    return true;
  }

  function validarPlanoTransicao(plano) {
    if (!plano || (plano.media !== "video" && plano.media !== "audio") ||
        !/^(?:0|[1-9][0-9]*)$/.test(String(plano.donorTrack)) ||
        !/^(?:0|[1-9][0-9]*)$/.test(String(plano.targetTrack)) ||
        !/^(?:0|[1-9][0-9]*)$/.test(String(plano.donorStartTicks)) ||
        !/^(?:0|[1-9][0-9]*)$/.test(String(plano.targetStartTicks)) ||
        !String(plano.donorProjectItemId || "") || !normalizarCaminho(plano.donorPath)) {
      throw new Error("o plano da transição está incompleto; a timeline não foi alterada");
    }
  }

  async function executarCommitTransicao(job) {
    const ppro = require("premierepro"), projeto = await ppro.Project.getActiveProject();
    if (!projeto || !job || Number(job.schema) !== 1 || !Array.isArray(job.clones) ||
        !job.clones.length || !job.targetSequenceGuid || !job.donorSequenceGuid) {
      throw new Error("o pedido de transição está incompleto; a timeline não foi alterada");
    }
    for (const plano of job.clones) validarPlanoTransicao(plano);
    const ativa = await projeto.getActiveSequence();
    if (!ativa || guidTexto(ativa) !== String(job.targetSequenceGuid)) {
      throw new Error("a sequência ativa mudou; a timeline não foi alterada");
    }
    const sequencias = Array.from(await projeto.getSequences());
    const destino = sequencias.find((seq) => guidTexto(seq) === String(job.targetSequenceGuid));
    const doadora = destino ? await acharSequenciaDoadoraTransicao(sequencias, destino, job, ppro) : null;
    if (!destino || !doadora || destino === doadora) {
      throw new Error("não achei o preparo e a sequência certa; a timeline não foi alterada");
    }
    if (Number(await destino.getVideoTrackCount()) !== Number(job.expectedVideoTracks) ||
        Number(await destino.getAudioTrackCount()) !== Number(job.expectedAudioTracks)) {
      throw new Error("as faixas mudaram durante o preparo; a timeline não foi alterada");
    }

    const preparados = [];
    for (const plano of job.clones) {
      const item = await acharDoadorTransicao(doadora, plano, ppro);
      const identidade = await identidadeTrackItem(item);
      const inicio = await item.getStartTime();
      const track = Number(await item.getTrackIndex());
      if ((!identidade.id && !identidade.path) || track !== Number(plano.donorTrack) ||
          String(inicio.ticks) !== String(plano.donorStartTicks) ||
          !identidadeTransicaoExata({id:plano.donorProjectItemId, path:plano.donorPath}, identidade)) {
        throw new Error("o doador da transição mudou; a timeline não foi alterada");
      }
      preparados.push({plano:plano, item:item, identidade:identidade,
        inicio:inicio, track:track});
    }

    /* O recibo da transação só pode substituir a leitura pós-commit stale se o
       mesmo item ainda não existia no alvo. Esse baseline exato impede aceitar
       como novo um resíduo idêntico de uma execução anterior. */
    let equivalentesAntes = 0;
    const usadosAntes = new Set();
    for (const preparado of preparados) {
      const plano = preparado.plano;
      let faixaAntes;
      try { faixaAntes = await faixaTransicao(destino, plano.media, Number(plano.targetTrack)); }
      catch (eFaixaAntes) { continue; }
      const itensAntes = Array.from(await faixaAntes.getTrackItems(ppro.Constants.TrackItemType.CLIP, false) || []);
      for (const itemAntes of itensAntes) {
        if (usadosAntes.has(itemAntes) ||
            String((await itemAntes.getStartTime()).ticks) !== String(plano.targetStartTicks)) continue;
        const identidadeAntes = await identidadeTrackItem(itemAntes);
        if (identidadeTransicaoExata(preparado.identidade, identidadeAntes)) {
          usadosAntes.add(itemAntes); equivalentesAntes += 1; break;
        }
      }
    }
    if (equivalentesAntes) {
      throw new Error("a timeline já continha item equivalente no destino; a timeline não foi alterada");
    }
    let committed = false;
    try {
      projeto.lockedAccess(function () {
        const editor = ppro.SequenceEditor.getEditor(destino);
        committed = projeto.executeTransaction(function (tx) {
          for (let i = 0; i < preparados.length; i += 1) {
            const preparado = preparados[i], plano = preparado.plano;
            const delta = ppro.TickTime.createWithTicks(String(plano.targetStartTicks)).subtract(preparado.inicio);
            const videoDelta = plano.media === "video" ? Number(plano.targetTrack) - preparado.track : 0;
            const audioDelta = plano.media === "audio" ? Number(plano.targetTrack) - preparado.track : 0;
            const action = editor.createCloneTrackItemAction(preparado.item, delta,
              videoDelta, audioDelta, true, false);
            if (!action) throw new Error("não consegui preparar um item da transição");
            tx.addAction(action);
          }
        }, "DECUPA.VIDEO: aplicar transição");
      });
    } catch (e) {
      throw new Error("não consegui aplicar a transição; a timeline não foi alterada (" + String(e) + ")");
    }
    if (!committed) throw new Error("a transação da transição foi recusada; a timeline não foi alterada");

    const avisos = Array.isArray(job.avisos) ? job.avisos.slice() : [];
    avisos.push("O modelo da timeline sera conferido em um tick separado.");
    const planos = preparados.map(function (preparado) {
      return {media:preparado.plano.media, targetTrack:Number(preparado.plano.targetTrack),
        targetStartTicks:String(preparado.plano.targetStartTicks),
        donorTrack:Number(preparado.plano.donorTrack),
        donorStartTicks:String(preparado.plano.donorStartTicks),
        id:String(preparado.identidade.id || ""),
        path:normalizarCaminho(preparado.identidade.path)};
    });
    return {ok:true, pontos:Number(job.pontos) || 0, clones:preparados.length,
      validados:0, verificadosImediatos:0,
      equivalentesAntes:equivalentesAntes, acoesConfirmadas:preparados.length,
      transacaoConfirmada:true, timelineAlterada:true, verificacaoSeparada:false,
      undoUnico:true, avisos:avisos,
      confirmacao:{schema:1, requestId:String(job.requestId), authNonce:String(job.authNonce || ""),
        targetSequenceGuid:String(job.targetSequenceGuid), clones:preparados.length,
        pendingSince:Date.now(), expiresAt:Date.now() + 5000, planos:planos}};
  }

  async function confirmarCommitTransicao(resultado, job) {
    const ppro = require("premierepro");
    const confirmacao = resultado && resultado.confirmacao ? resultado.confirmacao : resultado;
    if (!confirmacao || Number(confirmacao.schema) !== 1 ||
        !confirmacao.targetSequenceGuid || !Array.isArray(confirmacao.planos) ||
        !confirmacao.planos.length) {
      throw new Error("não consegui conferir todos os itens da transição");
    }
    const requestId = String(job && job.requestId || "");
    const authNonce = String(job && job.authNonce || "");
    if (Number(job && job.schema) !== 1 || !requestId || !authNonceValido(authNonce) ||
        String(confirmacao.requestId || "") !== requestId ||
        String(confirmacao.authNonce || "") !== authNonce) {
      throw new Error("a confirmação não autentica o requestId e authNonce do job");
    }
    if (String(job.targetSequenceGuid || "") !== String(confirmacao.targetSequenceGuid) ||
        !Array.isArray(job.clones) || job.clones.length !== confirmacao.planos.length ||
        Number(confirmacao.clones) !== confirmacao.planos.length ||
        Number(resultado && resultado.clones) !== confirmacao.planos.length) {
      throw new Error("o contexto da confirmação não corresponde ao job da transição");
    }
    if (Number(confirmacao.expiresAt) && Date.now() > Number(confirmacao.expiresAt)) {
      const erroPrazo = new Error("o prazo para conferir a transição expirou");
      erroPrazo.confirmacaoPendente = true;
      throw erroPrazo;
    }
    const projeto = await ppro.Project.getActiveProject();
    if (!projeto) throw new Error("não encontrei o projeto para conferir a transição");
    const sequencias = Array.from(await projeto.getSequences());
    const destino = sequencias.find(function (seq) {
      return guidTexto(seq) === String(confirmacao.targetSequenceGuid);
    });
    if (!destino) throw new Error("não encontrei a sequência para conferir a transição");
    let validados = 0;
    const usados = new Set();
    for (let i = 0; i < confirmacao.planos.length; i += 1) {
      const plano = confirmacao.planos[i];
      const planoJob = job.clones[i];
      if ((plano.media !== "video" && plano.media !== "audio") ||
          !Number.isInteger(Number(plano.targetTrack)) || Number(plano.targetTrack) < 0 ||
          !Number.isInteger(Number(plano.donorTrack)) || Number(plano.donorTrack) < 0 ||
          !/^(?:0|[1-9][0-9]*)$/.test(String(plano.targetStartTicks)) ||
          !/^(?:0|[1-9][0-9]*)$/.test(String(plano.donorStartTicks)) ||
          (!plano.id && !plano.path)) {
        throw new Error("o plano autenticado da confirmação está incompleto");
      }
      if (!planoJob || plano.media !== planoJob.media ||
          Number(plano.targetTrack) !== Number(planoJob.targetTrack) ||
          String(plano.targetStartTicks) !== String(planoJob.targetStartTicks) ||
          Number(plano.donorTrack) !== Number(planoJob.donorTrack) ||
          String(plano.donorStartTicks) !== String(planoJob.donorStartTicks) ||
          String(plano.id || "") !== String(planoJob.donorProjectItemId || "") ||
          normalizarCaminho(plano.path) !== normalizarCaminho(planoJob.donorPath)) {
        throw new Error("o plano da confirmação não corresponde ao job autenticado");
      }
      let faixa;
      try { faixa = await faixaTransicao(destino, plano.media, Number(plano.targetTrack)); }
      catch (eFaixa) { throw new Error("não consegui conferir todos os itens da transição"); }
      const itens = Array.from(await faixa.getTrackItems(ppro.Constants.TrackItemType.CLIP, false) || []);
      const encontrados = [];
      for (const item of itens) {
        if (Number(await item.getTrackIndex()) !== Number(plano.targetTrack) ||
            String((await item.getStartTime()).ticks) !== String(plano.targetStartTicks)) continue;
        const identidade = await identidadeTrackItem(item);
        if (identidadeTransicaoExata(plano, identidade)) encontrados.push(item);
      }
      if (encontrados.length !== 1 || usados.has(encontrados[0])) {
        if (encontrados.length > 1 || usados.has(encontrados[0])) {
          throw new Error("multiplicidade inesperada na confirmação da transição");
        }
        const pendente = new Error("não consegui conferir todos os itens da transição");
        pendente.confirmacaoPendente = true;
        throw pendente;
      }
      usados.add(encontrados[0]);
      validados += 1;
    }
    if (validados !== Number(confirmacao.clones)) {
      throw new Error("não consegui conferir todos os itens da transição");
    }
    const avisos = Array.isArray(resultado && resultado.avisos) ? resultado.avisos.slice() : [];
    return {ok:true, pontos:Number(resultado && resultado.pontos) || 0,
      clones:confirmacao.planos.length, validados:validados,
      verificadosImediatos:Number(resultado && resultado.verificadosImediatos) || 0,
      equivalentesAntes:Number(resultado && resultado.equivalentesAntes) || 0,
      acoesConfirmadas:Number(resultado && resultado.acoesConfirmadas) || Number(confirmacao.planos.length),
      transacaoConfirmada:true, timelineAlterada:true, verificacaoSeparada:true,
      undoUnico:resultado && resultado.undoUnico === true, pending:false,
      avisos:avisos};
  }

  async function salvarResultadoTransicao(job, resultado, erro) {
    if (!job || !job.requestId) return false;
    try {
      await gravarArquivoAtomico(CLONE_DIR + "/" + transicaoPaths(job.requestId).result,
        JSON.stringify({schema:1, requestId:String(job.requestId), authNonce:String(job.authNonce || ""),
          ok:!erro && !!(resultado && resultado.ok) && resultado.pending !== true,
          pending:!!(resultado && resultado.pending === true),
          targetSequenceGuid:String((resultado && resultado.targetSequenceGuid) ||
            (resultado && resultado.confirmacao && resultado.confirmacao.targetSequenceGuid) ||
            job.targetSequenceGuid || ""),
          pendingSince:Number((resultado && resultado.pendingSince) ||
            (resultado && resultado.confirmacao && resultado.confirmacao.pendingSince)) || 0,
          expiresAt:Number((resultado && resultado.expiresAt) ||
            (resultado && resultado.confirmacao && resultado.confirmacao.expiresAt)) || 0,
          pontos:Number(resultado && resultado.pontos) || 0,
          clones:Number(resultado && resultado.clones) || 0,
          validados:Number(resultado && resultado.validados) || 0,
          verificadosImediatos:Number(resultado && resultado.verificadosImediatos) || 0,
          equivalentesAntes:Number(resultado && resultado.equivalentesAntes) || 0,
          acoesConfirmadas:Number(resultado && resultado.acoesConfirmadas) || 0,
          transacaoConfirmada:resultado && resultado.transacaoConfirmada === true,
          timelineAlterada:resultado && resultado.timelineAlterada === true || !!(erro && erro.timelineAlterada),
          verificacaoSeparada:!erro && resultado && resultado.verificacaoSeparada === true,
          undoUnico:resultado && resultado.undoUnico === true,
          avisos:resultado && Array.isArray(resultado.avisos) ? resultado.avisos : [],
          motivo:erro ? String(erro) : ""}));
      return true;
    } catch (e) { registrarLog("Não consegui devolver o resultado da transição ao painel DECUPA.VIDEO."); return false; }
  }

  function identidadeEsperadaConfere(actual, job) {
    const expectedId = String(job.nodeId || "");
    const expectedPath = normalizarCaminho(job.path);
    if (expectedPath && actual.path && expectedPath !== actual.path) return false;
    if (expectedId && actual.id && expectedId !== actual.id && !(expectedPath && actual.path === expectedPath)) {
      return false;
    }
    return true;
  }

  async function marcarReferenciasDaSequencia(seq, candidatos, usados) {
    const nVideo = await seq.getVideoTrackCount();
    for (let i = 0; i < nVideo; i += 1) {
      const itens = await itensVideo(seq, i);
      for (const trackItem of itens) {
        try {
          const id = await idProjeto(await trackItem.getProjectItem());
          if (candidatos.has(id)) usados.add(id);
        } catch (e) {}
      }
    }
    const nAudio = await seq.getAudioTrackCount();
    for (let i = 0; i < nAudio; i += 1) {
      const faixa = await seq.getAudioTrack(i);
      const itens = await faixa.getTrackItems(1, false);
      for (const trackItem of Array.from(itens || [])) {
        try {
          const id = await idProjeto(await trackItem.getProjectItem());
          if (candidatos.has(id)) usados.add(id);
        } catch (e) {}
      }
    }
  }

  async function limparMastersSemUso(projeto, ppro) {
    const raiz = await projeto.getRootItem();
    const pasta = await acharPastaRamp(raiz, ppro);
    if (!pasta) return 0;
    const itens = Array.from(await pasta.getItems() || []);
    const candidatos = new Map();
    for (const item of itens) {
      if (comoPasta(ppro, item)) continue;
      const id = await idProjeto(item);
      if (id) candidatos.set(id, item);
    }
    if (!candidatos.size) return 0;
    const usados = new Set();
    for (const seq of await projeto.getSequences()) {
      await marcarReferenciasDaSequencia(seq, new Set(candidatos.keys()), usados);
    }
    const remover = Array.from(candidatos.entries())
      .filter(([id]) => !usados.has(id))
      .map(([, item]) => item);
    if (!remover.length) return 0;
    let limpou = false;
    projeto.lockedAccess(function () {
      limpou = projeto.executeTransaction(function (tx) {
        for (const item of remover) tx.addAction(pasta.createRemoveItemAction(item));
      }, "DECUPA.VIDEO: limpar masters temporários do speed ramp");
    });
    return limpou ? remover.length : 0;
  }

  async function apagarArquivo(path) {
    try {
      const item = await lfsUxp().getEntryWithUrl("file:/" + path);
      if (item && typeof item.delete === "function") await item.delete();
    } catch (eLfs) {
      // B14: no UXP o unlinkSync existe mas não apaga; só ajuda fora do UXP.
      try {
        const fs = fsNativo();
        if (fs && typeof fs.unlinkSync === "function" && existeNoDisco(path)) fs.unlinkSync(path);
      } catch (eFs) {}
    }
  }

  let ultimoClone = { texto: "", gravado: true };

  async function salvarClone(job, linhas, passou) {
    const texto = linhas.join("\n");
    ultimoClone = { texto: texto, gravado: false };
    try {
      const paths = clonePaths(job.requestId);
      await gravarArquivo(CLONE_DIR + "/" + paths.result, JSON.stringify({
        requestId: String(job.requestId), authNonce: String(job.authNonce || ""),
        ok: !!passou, texto: texto
      }));
      ultimoClone.gravado = true;
      return true;
    } catch (e) {
      registrarLog("Não foi possível devolver o resultado ao painel DECUPA.VIDEO.");
      return false;
    }
  }

  async function clonarRampaUXP(job) {
    const linhas = [];
    const fala = (s) => linhas.push(String(s));
    let passou = false;
    let projeto = null;
    let destinoGuidStr = "";
    try {
      if (!job || !job.requestId) throw new Error("job de clone sem requestId");
      const paths = clonePaths(job.requestId);
      const ppro = require("premierepro");
      projeto = await ppro.Project.getActiveProject();
      if (!projeto) throw new Error("sem projeto aberto");
      if (!await arquivoExiste(paths.source)) {
        throw new Error("XML ausente ou sem acesso: " + paths.source);
      }

      let destino = null;
      if (job && job.sequenceID) {
        const sequencias = await projeto.getSequences();
        destino = sequencias.find((seq) => guidTexto(seq) === String(job.sequenceID));
      } else {
        destino = await projeto.getActiveSequence();
      }
      if (!destino) throw new Error("sem sequência ativa");
      if (/^VIBE_(RAMP_TMP|SPIKE_SPEED_RAMP|SPEED_RAMP_TMP)/i.test(destino.name)) {
        throw new Error("a sequência destino é temporária; job=" + (job ? "sim" : "não"));
      }

      let alvoInicial = null;
      if (job && Number.isFinite(Number(job.track))) {
        const candidatos = await itensVideo(destino, Number(job.track));
        const plantEnd = Number(job.plantEnd != null ? job.plantEnd : job.end);
        for (const item of candidatos) {
          const ini = await item.getStartTime();
          const fim = await item.getEndTime();
          if (Math.abs(ini.seconds - Number(job.start)) < 0.002 &&
              Math.abs(fim.seconds - plantEnd) < 0.002) {
            const identity = await identidadeTrackItem(item);
            if (identidadeEsperadaConfere(identity, job)) { alvoInicial = item; break; }
          }
        }
        if (!alvoInicial) throw new Error("não achei a mesma mídia do job no intervalo informado");
      } else {
        const selecao = await destino.getSelection();
        const selecionados = selecao ? await selecao.getTrackItems() : [];
        const videos = Array.from(selecionados || []).filter((item) =>
          item && typeof item.getSpeed === "function" && typeof item.getTrackIndex === "function"
        );
        if (videos.length !== 1) throw new Error("selecione exatamente 1 clipe de vídeo na sequência original");
        alvoInicial = videos[0];
      }
      destinoGuidStr = guidTexto(destino);
      const faixaDestino = await alvoInicial.getTrackIndex();
      const inicioDestino = await alvoInicial.getStartTime();
      const fimDestino = await alvoInicial.getEndTime();
      const identidadeInicial = await identidadeTrackItem(alvoInicial);
      const nomeAlvo = await alvoInicial.getName();
      const audioAntes = await contarAudio(destino);
      const sequenciasAntes = await projeto.getSequences();
      const guidsAntes = new Set(sequenciasAntes.map(guidTexto));

      fala("SPEED RAMP CLONE UXP - cross-sequence");
      fala("destino: " + destino.name + " guid=" + destinoGuidStr);
      fala("alvo: " + nomeAlvo + " V" + (faixaDestino + 1));
      fala("intervalo: " + inicioDestino.ticks + " .. " + fimDestino.ticks);
      fala("audio antes: " + audioAntes);
      fala("requestId: " + job.requestId);
      fala("XML: " + paths.source);

      const pastaRamp = await garantirPastaRamp(projeto, ppro);
      fala("bin de importação: " + pastaRamp.name);
      const importou = await projeto.importFiles([paths.source], true, pastaRamp, false);
      fala("importFiles: " + importou);
      if (!importou) throw new Error("Premiere recusou a importação do XML");

      let sequenciasDepois = await projeto.getSequences();
      const novas = sequenciasDepois.filter((seq) => !guidsAntes.has(guidTexto(seq)));
      fala("sequências novas: " + novas.length + " [" + novas.map((s) => s.name).join(", ") + "]");
      if (novas.length !== 1) throw new Error("esperava exatamente 1 sequência nova do XML");
      const origemGuidStr = guidTexto(novas[0]);

      await projeto.setActiveSequence(destino);
      await projeto.openSequence(destino);

      // Importar muda o estado do projeto. Resolva os objetos novamente antes da Action.
      sequenciasDepois = await projeto.getSequences();
      destino = sequenciasDepois.find((seq) => guidTexto(seq) === destinoGuidStr);
      const origem = sequenciasDepois.find((seq) => guidTexto(seq) === origemGuidStr);
      if (!destino || !origem) throw new Error("não reencontrou origem/destino depois da importação");

      const alvos = await itensVideo(destino, faixaDestino);
      let alvo = null;
      for (const item of alvos) {
        const ini = await item.getStartTime();
        const fim = await item.getEndTime();
        const nome = await item.getName();
        if (mesmoTempo(ini, inicioDestino) && mesmoTempo(fim, fimDestino) && nome === nomeAlvo) {
          const identity = await identidadeTrackItem(item);
          if (identity.id === identidadeInicial.id && identity.path === identidadeInicial.path &&
              identidadeEsperadaConfere(identity, job)) {
            alvo = item;
            break;
          }
        }
      }
      if (!alvo) throw new Error("o clipe selecionado mudou durante a importação");

      const totalFaixasVideo = await origem.getVideoTrackCount();
      if (totalFaixasVideo < 1) throw new Error("XML importado sem faixa de vídeo");
      const itensOrigem = [];
      for (let indiceFaixa = 0; indiceFaixa < totalFaixasVideo; indiceFaixa += 1) {
        const itensFaixa = await itensVideo(origem, indiceFaixa);
        itensOrigem.push(...itensFaixa);
      }
      if (itensOrigem.length !== 1) throw new Error("XML deve ter exatamente 1 TrackItem de vídeo");
      const fonte = itensOrigem[0];
      const faixaOrigem = await fonte.getTrackIndex();
      const inicioOrigem = await fonte.getStartTime();
      const fimOrigem = await fonte.getEndTime();
      const nomeFonte = await fonte.getName();
      const durFonte = fimOrigem.subtract(inicioOrigem);
      const expectedEnd = Number(job.expectedEnd != null ? job.expectedEnd : job.end);
      const expectedDuration = expectedEnd - inicioDestino.seconds;
      if (!(expectedDuration > 0) || Math.abs(durFonte.seconds - expectedDuration) > 0.002) {
        throw new Error("duração final do XML difere do slot editorial");
      }
      if ((await contarAudio(origem)) !== 0) throw new Error("XML temporário contém TrackItem de áudio");

      const deslocamentoTempo = inicioDestino.subtract(inicioOrigem);
      const deslocamentoVideo = faixaDestino - faixaOrigem;
      fala("origem: " + origem.name + " / " + nomeFonte);
      fala("offset tempo: " + deslocamentoTempo.ticks);
      fala("offset vídeo: " + deslocamentoVideo);

      let transacao = false;
      projeto.lockedAccess(function () {
        const editor = ppro.SequenceEditor.getEditor(destino);
        transacao = projeto.executeTransaction(function (tx) {
          tx.addAction(editor.createCloneTrackItemAction(
            fonte,
            deslocamentoTempo,
            deslocamentoVideo,
            0,
            true,
            false
          ));
      }, "DECUPA.VIDEO: clonar speed ramp XML");
      });
      fala("executeTransaction: " + transacao);
      if (!transacao) throw new Error("a transação UXP foi recusada");

      const destinoValidado = (await projeto.getSequences()).find((seq) => guidTexto(seq) === destinoGuidStr);
      const depoisNaFaixa = await itensVideo(destinoValidado, faixaDestino);
      let clone = null;
      for (const item of depoisNaFaixa) {
        const ini = await item.getStartTime();
        const fim = await item.getEndTime();
        const nome = await item.getName();
        if (mesmoTempo(ini, inicioDestino) && Math.abs(fim.seconds - expectedEnd) < 0.002 && nome === nomeFonte) {
          clone = item;
          break;
        }
      }
      const audioDepois = await contarAudio(destinoValidado);
      fala("clone no intervalo/faixa: " + (clone ? "SIM" : "NAO"));
      fala("áudio depois: " + audioDepois);
      if (!clone) throw new Error("transação respondeu, mas o TrackItem não apareceu no destino");
      if (audioDepois !== audioAntes) throw new Error("a quantidade de áudio mudou");

      const itemProjeto = await clone.getProjectItem();
      const aninhado = itemProjeto && typeof itemProjeto.isSequence === "function"
        ? await itemProjeto.isSequence()
        : false;
      fala("project item é sequência/nest: " + aninhado);
      if (aninhado) throw new Error("o resultado virou nest");

      passou = true;
      fala("VEREDITO: PASSOU - clone cross-sequence, video-only, mesma faixa/inicio/fim, sem nest.");
    } catch (e) {
      fala("ERRO: " + String(e));
      fala("VEREDITO: FALHOU - não considerar o clone pronto.");
    } finally {
      if (projeto) {
        try {
          const ppro = require("premierepro");
          const sequencias = await projeto.getSequences();
          for (const seq of sequencias) {
            if (guidTexto(seq) !== destinoGuidStr && /^VIBE_RAMP_TMP_/i.test(String(seq.name || ""))) {
              try { fala("limpeza da sequência temporária: " + await projeto.deleteSequence(seq)); } catch (e) {}
            }
          }
          fala("masters sem uso removidos: " + await limparMastersSemUso(projeto, ppro));
        } catch (e) {}
      }
      if (job && job.requestId) {
        try {
          const paths = clonePaths(job.requestId);
          await apagarArquivo(paths.source);
          await apagarArquivo(paths.job);
        } catch (ePaths) {}
      }
    }
    const resultadoGravado = await salvarClone(job, linhas, passou);
    return passou && resultadoGravado;
  }

  let cloneOcupado = false;

  async function obterGatilho() {
    // O `fs` hibrido do UXP pode responder false para um arquivo externo que o
    // localFileSystem enxerga normalmente; por outro lado, o localFileSystem
    // recusa caminho nativo arbitrario no UXP real. lerArquivo tenta os dois.
    try {
      return await lerArquivo(CLONE_TRIGGER);
    } catch (e) {
      return null;
    }
  }

  async function verificarTriggerClone() {
    if (cloneOcupado) return true;
    // Trava antes do primeiro await: timer, clique e segundo tick nao podem ler
    // o mesmo trigger em paralelo e duplicar o clone na timeline.
    cloneOcupado = true;
    let job = null;
    let autorizada = false;
    try {
      const gatilho = await obterGatilho();
      if (gatilho === null) return false;
      const despacho = JSON.parse(gatilho);
      await apagarArquivo(CLONE_TRIGGER);
      const requestId = cloneRequestId(despacho && despacho.requestId);
      // A partir daqui o CEP ja espera um resultado com este requestId. Guarde
      // um envelope minimo antes de abrir/parsear o job para que arquivo ausente,
      // JSON truncado ou requestId divergente respondam imediatamente, sem timeout.
      job = { requestId: requestId };
      job.authNonce = String(despacho && despacho.authNonce || "");
      definirStatus("aplicando a rampa…");
      registrarLog("Aplicando a rampa solicitada pelo painel DECUPA.VIDEO…");
      const paths = clonePaths(requestId);
      const jobLido = JSON.parse(await lerArquivo(paths.job));
      autorizarMutacao(despacho, jobLido);
      autorizada = true;
      job = jobLido;
      const passou = await clonarRampaUXP(job);
      mostrarResultado(passou, ultimoClone.texto, ultimoClone.gravado);
      return true;
    } catch (e) {
      const texto = "ERRO: " + String(e);
      const linhas = [texto, "VEREDITO: FALHOU - job não executado."];
      let resultadoGravado = true;
      if (job && job.requestId) resultadoGravado = await salvarClone(job, linhas, false);
      mostrarResultado(false, texto, resultadoGravado);
      return true;
    }
    finally {
      if (autorizada && job) liberarMutacao(job.requestId);
      cloneOcupado = false;
    }
  }

  let transicaoOcupada = false;
  let transicaoPendente = null;
  let confirmacaoTransicaoOcupada = false;
  let reconciliacaoTransicaoPronta = false;
  let reconciliacaoTransicaoOcupada = false;
  async function salvarPendenteTransicao(job, resultado) {
    const confirmacao = resultado && resultado.confirmacao;
    return salvarResultadoTransicao(job, {pending:true, ok:false,
      targetSequenceGuid:String(confirmacao && confirmacao.targetSequenceGuid || ""),
      pendingSince:Number(confirmacao && confirmacao.pendingSince) || Date.now(),
      expiresAt:Number(confirmacao && confirmacao.expiresAt) || Date.now() + 5000,
      pontos:Number(resultado && resultado.pontos) || 0,
      clones:Number(resultado && resultado.clones) || 0, validados:0,
      verificadosImediatos:Number(resultado && resultado.verificadosImediatos) || 0,
      equivalentesAntes:Number(resultado && resultado.equivalentesAntes) || 0,
      acoesConfirmadas:Number(resultado && resultado.acoesConfirmadas) || 0,
      transacaoConfirmada:resultado && resultado.transacaoConfirmada === true,
      timelineAlterada:true, verificacaoSeparada:false,
      undoUnico:resultado && resultado.undoUnico === true,
      avisos:resultado && Array.isArray(resultado.avisos) ? resultado.avisos : []}, null);
  }
  async function verificarTriggerTransicao() {
    if (!reconciliacaoTransicaoPronta || reconciliacaoTransicaoOcupada ||
        transicaoOcupada || transicaoPendente) return;
    let job = null, despachoTexto = null, autorizada = false, resultadoCommit = null;
    try { despachoTexto = await lerArquivo(TRANSICAO_TRIGGER); }
    catch (eAusente) { return; }
    transicaoOcupada = true;
    try {
      const despacho = JSON.parse(despachoTexto);
      await apagarArquivo(TRANSICAO_TRIGGER);
      const requestId = cloneRequestId(despacho && despacho.requestId);
      job = {requestId:requestId, authNonce:String(despacho && despacho.authNonce || "")};
      const jobLido = JSON.parse(await lerArquivo(transicaoPaths(requestId).job));
      if (Number(jobLido.schema) !== 1) throw new Error("o pedido de transição não corresponde ao gatilho");
      autorizarMutacao(despacho, jobLido); autorizada = true; job = jobLido;
      definirStatus("aplicando a transição…");
      resultadoCommit = await executarCommitTransicao(job);
      if (!await salvarPendenteTransicao(job, resultadoCommit)) {
        const erroRecibo = new Error("a transação terminou, mas não consegui preservar o recibo pendente");
        erroRecibo.timelineAlterada = true;
        throw erroRecibo;
      }
      transicaoPendente = {job:job, resultado:resultadoCommit};
      definirStatus("transição aplicada; conferindo em outro tick…");
    } catch (e) {
      if (job) await salvarResultadoTransicao(job, resultadoCommit, e);
      definirStatus(e && e.timelineAlterada === true ?
        "última transição: aplicada, mas não confirmada" : "última transição: timeline não alterada");
      registrarLog("Transição não aplicada: " + String(e));
    } finally {
      if (autorizada && job && (!transicaoPendente ||
          String(transicaoPendente.job && transicaoPendente.job.requestId || "") !== String(job.requestId))) {
        liberarMutacao(job.requestId);
      }
      transicaoOcupada = false;
    }
  }
  async function verificarConfirmacaoTransicao() {
    if (confirmacaoTransicaoOcupada || !transicaoPendente || transicaoOcupada) return;
    const pendente = transicaoPendente;
    confirmacaoTransicaoOcupada = true;
    try {
      const confirmado = await confirmarCommitTransicao(pendente.resultado, pendente.job);
      if (transicaoPendente !== pendente) return;
      if (!await salvarResultadoTransicao(pendente.job, confirmado, null)) {
        const erroSalvar = new Error("não consegui devolver a confirmação da transição ao painel");
        erroSalvar.timelineAlterada = true;
        throw erroSalvar;
      }
      transicaoPendente = null;
      liberarMutacao(pendente.job.requestId);
      definirStatus("última transição: concluída");
    } catch (e) {
      if (transicaoPendente !== pendente) return;
      if (e && e.confirmacaoPendente === true &&
          Date.now() <= Number(pendente.resultado.confirmacao && pendente.resultado.confirmacao.expiresAt || 0)) {
        definirStatus("transição aplicada; aguardando a timeline publicar os itens…");
        return;
      }
      if (e) e.timelineAlterada = true;
      await salvarResultadoTransicao(pendente.job, pendente.resultado, e);
      transicaoPendente = null;
      liberarMutacao(pendente.job.requestId);
      definirStatus("última transição: aplicada, mas não confirmada");
      registrarLog("Transição aplicada, porém não confirmada: " + String(e));
    } finally {
      confirmacaoTransicaoOcupada = false;
    }
  }
  async function reconciliarTransicaoPendente() {
    if (reconciliacaoTransicaoOcupada) return false;
    reconciliacaoTransicaoOcupada = true;
    reconciliacaoTransicaoPronta = false;
    try {
      await garantirPastaPonte();
      const fs = fsNativo();
      if (!fs || typeof fs.readdirSync !== "function") return false;
      let nomes = [];
      try { nomes = Array.from(fs.readdirSync(CLONE_DIR) || []); } catch (e) { return false; }
      let encontrouPending = false;
      for (const nome of nomes) {
        const match = /^resultado_transicao_commit_([A-Za-z0-9_-]+)\.json$/.exec(String(nome || ""));
        if (!match) continue;
        let recibo = null;
        try { recibo = JSON.parse(await lerArquivo(CLONE_DIR + "/" + nome)); } catch (eLer) { continue; }
        if (!recibo || recibo.pending !== true) continue;
        encontrouPending = true;
        try { await apagarArquivo(TRANSICAO_TRIGGER); } catch (eTrig) {}
        const salvo = await salvarResultadoTransicao({requestId:String(recibo.requestId || match[1]),
          authNonce:String(recibo.authNonce || "")}, {
          pending:false, ok:false, pontos:Number(recibo.pontos) || 0,
          clones:Number(recibo.clones) || 0, validados:0,
          verificadosImediatos:Number(recibo.verificadosImediatos) || 0,
          equivalentesAntes:Number(recibo.equivalentesAntes) || 0,
          acoesConfirmadas:Number(recibo.acoesConfirmadas) || 0,
          transacaoConfirmada:recibo.transacaoConfirmada === true,
          timelineAlterada:recibo.timelineAlterada === true,
          verificacaoSeparada:false, undoUnico:recibo.undoUnico === true,
          avisos:Array.isArray(recibo.avisos) ? recibo.avisos : []
        }, new Error("recibo pendente interrompido por restart; a transição não será repetida"));
        if (!salvo) return false;
      }
      if (!encontrouPending) {
        let despachoAntigo = null;
        try { despachoAntigo = JSON.parse(await lerArquivo(TRANSICAO_TRIGGER)); } catch (eAusente) {}
        if (despachoAntigo && despachoAntigo.requestId) {
          await apagarArquivo(TRANSICAO_TRIGGER);
          const salvo = await salvarResultadoTransicao({requestId:String(despachoAntigo.requestId),
            authNonce:String(despachoAntigo.authNonce || "")}, {
            pending:false, ok:false, pontos:0, clones:0, validados:0,
            verificadosImediatos:0, equivalentesAntes:0, acoesConfirmadas:0,
            transacaoConfirmada:false, timelineAlterada:false,
            verificacaoSeparada:false, undoUnico:false, avisos:[]
          }, new Error("gatilho interrompido por restart; a transição não será repetida"));
          if (!salvo) return false;
        }
      }
      reconciliacaoTransicaoPronta = true;
      return encontrouPending;
    } finally {
      reconciliacaoTransicaoOcupada = false;
    }
  }
  try {
    globalThis.VIBETransicaoTransaction = {executar:executarCommitTransicao,
      confirmar:confirmarCommitTransicao, paths:transicaoPaths,
      verificarTrigger:verificarTriggerTransicao,
      verificarConfirmacao:verificarConfirmacaoTransicao,
      reconciliar:reconciliarTransicaoPendente};
  } catch (e) {}

  definirStatus("preparando a ponte…");
  registrarLog("Preparando a ponte do Speed ramp…");
  async function verificarAgora() {
    definirStatus("verificando a ponte…");
    if (!await gravarHeartbeatHelper()) return;
    const haviaPedido = await verificarTriggerClone();
    if (!haviaPedido) {
      definirStatus("ponte ativa; nenhum pedido pendente");
      registrarLog("Ponte ativa; nenhum pedido pendente.");
    }
  }
  async function faxinaHelperAoIniciar() {
    if (cloneOcupado || await obterGatilho() !== null) return;
    try {
      const ppro = require("premierepro");
      const projeto = await ppro.Project.getActiveProject();
      if (!projeto) return;
      const ativa = await projeto.getActiveSequence();
      const ativaGuid = ativa ? guidTexto(ativa) : "";
      const sequencias = await projeto.getSequences();
      let removidas = 0;
      for (const seq of sequencias) {
        if (guidTexto(seq) === ativaGuid || !/^VIBE_RAMP_TMP_/i.test(String(seq.name || ""))) continue;
        try {
          if (await projeto.deleteSequence(seq)) removidas += 1;
        } catch (eSeq) {}
      }
      const mestres = await limparMastersSemUso(projeto, ppro);
      if (removidas || mestres) {
        registrarLog("Limpeza de abertura: removi " + removidas + " sequência(s) temporária(s) e " + mestres + " mídia(s) sem uso.");
      }
    } catch (e) {
      registrarLog("Limpeza de abertura do Speed ramp não pôde ser concluída.");
    }
  }
  if (botaoVerificar) botaoVerificar.addEventListener("click", verificarAgora);
  gravarHeartbeatHelper();
  setTimeout(faxinaHelperAoIniciar, 2200);
  setTimeout(verificarTriggerClone, 2200);
  setTimeout(async function () {
    await reconciliarTransicaoPendente();
    await verificarTriggerTransicao();
  }, 2200);
  setInterval(function () {
    gravarHeartbeatHelper(); verificarConfirmacaoTransicao(); verificarTriggerTransicao();
  }, 700);
  setInterval(verificarTriggerClone, 700);
})();
