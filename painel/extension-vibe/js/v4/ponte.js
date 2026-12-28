/* DECUPA.VIDEO v4 — ponte.js (Fase C — implementação real)
   Ponte com o Premiere (evalScript via __adobe_cep__) e com o brain/ (spawn de
   Python via cep_node/child_process), espelhando o plumbing do main.js v3:
     - PROGRESS k/n etapa · AVISO ... · XML <path> · RESUMO {json} · ESTIMATIVA {json}
     - cancelamento (taskkill /F /T) e coleta de stdout linha a linha.
   Em modo dev (sem CEP), TUDO resolve com mocks realistas (progresso simulado por
   setTimeout, resumos fake) pra a UI inteira ser navegável e demonstrável no navegador.

   API núcleo (contrato da Fase C):
     VIBE.ponte = { disponivel(), evalJsx(fn, args)->Promise<string>,
                    rodarPython(script, args, aoProgresso)->Promise<{resumo,xml,avisos}>,
                    cancelar() }
   + helpers de alto nível usados pelas estações (coletarManifest, scanMaterial,
     criarSequencia, dispararProxies, importarXml, anexarProxiesDaColeta, memória do projeto). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var env = VIBE.env, cfg = VIBE.config;
  var fs = env.fs, path = env.path;
  var isCEP = env.isCEP;
  var cep = env.cep;

  var CANCELADO = "__vibe_cancelado__";

  // child_process só existe no CEP
  var cp = null;
  if (isCEP) { try { cp = window.cep_node.require("child_process"); } catch (e) {} }

  function injetarParFFmpegPrivado(baseEnv) {
    if (!cfg.FFMPEG_STRICT || !cfg.FFMPEG_DIR) { return; }
    var pasta = String(cfg.FFMPEG_DIR).replace(/[\\\/]+$/, "");
    var sufixo = env.isMac ? "" : ".exe";
    baseEnv.DECUPA_FFMPEG = pasta + "/ffmpeg" + sufixo;
    baseEnv.DECUPA_FFPROBE = pasta + "/ffprobe" + sufixo;
  }

  // pasta temporária pros arquivos de troca (manifest/timeline/proxymap)
  var TMP = cfg.TMP;
  if (fs) { try { fs.mkdirSync(TMP, { recursive: true }); } catch (e) {} }

  // estado de execução (1 processo/simulação por vez, como no v3)
  var currentProc = null;
  var cancelRequested = false;
  var cancelPending = false;
  var cancelProc = null;
  var cancelPoll = null;
  var cancelIniciadoEm = 0;
  var cancelPromise = null;
  var cancelResolve = null;
  var CANCEL_TIMEOUT_MS = 10000; // teto de espera pela morte do processo cancelado
  var processoPossivelVivo = false;
  var devTimer = null;
  var devReject = null;
  var pythonPrincipalReal = null;
  var pythonPrincipalResolvido = false;
  var devSequencias = null;
  var devSequenciaAtiva = "DECUPA.VIDEO ▸ DECUPADO FALA_01";
  var devProximoSeqId = 6;
  var devGrades = {};
  var devTimeline = null;

  // caminho + IDENTIDADE do projeto (preenchido no boot via editarProjetoId e
  // reconciliado antes de ações pesadas / ao voltar o foco). id = documentID nativo
  // ou, se não houver, um GUID próprio (guardado por-caminho no estado do painel).
  var projeto = { path: "", dir: "", id: "", nome: "", documentID: "", fonte: "none" };
  var CHAVE_GUIDS = "v4.guids";
  var _guidsGlobais = null;
  // R3 (rodada B): janela de boot SEM identidade não pode ler nem escrever a
  // base flat compartilhada. Escritas esperam em fila; leituras são seguras.
  var _identidadeResolvida = false;     // o host já respondeu 1x nesta sessão?
  var _escritasPendentes = null;        // patches aguardando a identidade
  var _semeadaPorId = {};               // ids cuja semente do flat já foi conferida

  // GUID v4-ish (Math.random basta pra id local; só precisa ser único no painel)
  function novoGuid() {
    function h(n) { var s = ""; for (var i = 0; i < n; i++) { s += Math.floor(Math.random() * 16).toString(16); } return s; }
    return h(8) + "-" + h(4) + "-4" + h(3) + "-" + (8 + Math.floor(Math.random() * 4)).toString(16) + h(3) + "-" + h(12);
  }
  function baseNome(pp) {
    if (!pp) { return ""; }
    var b = String(pp).replace(/\\/g, "/").split("/").pop();
    return b.replace(/\.prproj$/i, "");
  }
  // resolve o id estável: um GUID explícito por caminho (inclusive fork de
  // Save As) tem prioridade; sem ele, usa o documentID nativo.
  function lerGuidsGlobais() {
    if (_guidsGlobais) { return _guidsGlobais; }
    var mapa = {}, bruto = null, migrou = false;
    try { bruto = localStorage.getItem(CHAVE_GUIDS); } catch (e) {}
    try {
      var salvo = bruto ? JSON.parse(bruto) : {};
      if (salvo && typeof salvo === "object") { mapa = salvo; }
    } catch (e2) { mapa = {}; }
    // Migra mapas antigos sem depender do estado do projeto atual.
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var chave = localStorage.key(i);
        if (chave !== "v4.estado" && chave.indexOf("v4.estado::") !== 0) { continue; }
        var texto = localStorage.getItem(chave), dado = null;
        try { dado = texto ? JSON.parse(texto) : null; } catch (e3) { dado = null; }
        var antigos = dado && dado.projeto && dado.projeto.guids;
        if (!antigos || typeof antigos !== "object") { continue; }
        for (var p in antigos) {
          if (antigos.hasOwnProperty(p) && !mapa[p] && antigos[p]) { mapa[p] = String(antigos[p]); migrou = true; }
        }
      }
    } catch (e4) {}
    _guidsGlobais = mapa;
    if (migrou || !bruto) {
      try { localStorage.setItem(CHAVE_GUIDS, JSON.stringify(mapa)); } catch (e5) {}
    }
    return mapa;
  }
  function salvarGuidsGlobais(mapa) {
    _guidsGlobais = mapa || {};
    try { localStorage.setItem(CHAVE_GUIDS, JSON.stringify(_guidsGlobais)); } catch (e) {}
  }
  function resolverId(pp, documentID) {
    if (!pp) { return { id: "", fonte: "none" }; }
    var mapa = lerGuidsGlobais(), g = mapa[pp] || "";
    // forkProjeto grava um GUID por caminho para separar um Save As cujo
    // documentID veio herdado do original. A releitura precisa honrar o fork.
    if (g) { return { id: g, fonte: "guid" }; }
    if (documentID) { return { id: documentID, fonte: "documentID" }; }
    if (!g) {
      g = novoGuid(); mapa[pp] = g; salvarGuidsGlobais(mapa);
    }
    return { id: g, fonte: "guid" };
  }

  // ---------------------------------------------------------------- utils
  function join() { return env.join.apply(null, arguments); }
  // tmp por-identidade: <TMP>/<projetoId>/nome — evita manifest/proxymap/timeline
  // de projetos diferentes colidirem no decupar_work global. Sem identidade
  // ainda, cai numa quarentena própria (nunca no raiz compartilhado — R3).
  function tmp(nome) {
    var sub = projeto.id ? join(TMP, projeto.id) : join(TMP, "_sem_projeto");
    try { if (fs) { fs.mkdirSync(sub, { recursive: true }); } } catch (e) {}
    return join(sub, nome);
  }

  // Builds anteriores chegaram a persistir apenas o PID e ofereciam "segundo
  // plano". Isso nao permite retomar os callbacks que aplicam o resultado no
  // Premiere e, pior, um PID pode ser reutilizado pelo sistema. O registro antigo
  // e deliberadamente descartado sem consultar nem encerrar o processo apontado.
  var LEGACY_RUN_STATE_PATH = join(TMP, "vibe_python_em_execucao.json");
  if (fs) {
    try {
      if (fs.existsSync(LEGACY_RUN_STATE_PATH)) { fs.unlinkSync(LEGACY_RUN_STATE_PATH); }
    } catch (eRunState) {}
  }

  function rabo(texto, limite) {
    texto = String(texto || "");
    return texto.length > limite ? texto.slice(texto.length - limite) : texto;
  }
  function espelharPainelLog(script, linha) {
    try {
      if (!fs) { return; }
      var pasta = pastaTrabalho();
      if (!pasta) { return; }
      var pastaAnalise = join(pasta, "analise");
      fs.mkdirSync(pastaAnalise, { recursive: true });
      var log = join(pastaAnalise, "painel.log");
      var anterior = join(pastaAnalise, "painel.log.1");
      if (fs.existsSync(log) && fs.statSync(log).size > 1024 * 1024) {
        if (fs.existsSync(anterior)) { fs.unlinkSync(anterior); }
        fs.renameSync(log, anterior);
      }
      var nomeScript = path && path.basename ? path.basename(String(script || "")) :
        String(script || "").replace(/\\/g, "/").split("/").pop();
      fs.appendFileSync(log, "[" + new Date().toISOString() + "] [" + nomeScript + "] " +
        String(linha || "") + "\n", "utf8");
    } catch (eLog) {}
  }
  function registroPath(pid) { return join(TMP, "vibe_processo_" + String(pid) + ".json"); }
  function escreverArquivoAtomico(p, conteudo) {
    var tmp = p + ".tmp", bak = p + ".bak";
    try {
      fs.writeFileSync(tmp, conteudo, "utf8");
      if (fs.existsSync(p)) { try { fs.copyFileSync(p, bak); } catch (eBak) {} }
      fs.renameSync(tmp, p);
      return true;
    } catch (e) {
      try { if (fs.existsSync(tmp)) { fs.unlinkSync(tmp); } } catch (eTmp) {}
      return false;
    }
  }
  function registrarProcesso(proc, script) {
    if (!fs || !proc || !proc.pid) { return null; }
    var p = registroPath(proc.pid), rec = { pid: Number(proc.pid), criadoEm: Date.now(),
      script: String(script || ""), projeto: projeto.path || projeto.id || "",
      projetoId: projeto.id || "" };   // carimbo de identidade (R3)
    if (!escreverArquivoAtomico(p, JSON.stringify(rec))) { return null; }
    proc.__vibeRegistro = p;
    return p;
  }
  function pidVivo(pid) {
    pid = Number(pid);
    if (!(pid > 0)) { return false; }
    try {
      // Mac: tasklist não existe — vai direto pro process.kill(pid, 0) abaixo.
      if (!env.isMac && cp && typeof cp.execFileSync === "function") {
        var out = String(cp.execFileSync("tasklist", ["/FI", "PID eq " + pid, "/FO", "CSV", "/NH"],
          { windowsHide: true, encoding: "utf8", timeout: 3000 }) || "");
        return new RegExp("\\\"" + pid + "\\\"").test(out) || new RegExp("\\b" + pid + "\\b").test(out);
      }
    } catch (e) {}
    try { if (typeof process !== "undefined" && process.kill) { process.kill(pid, 0); return true; } } catch (e2) {}
    return false;
  }
  function linhaComando(pid) {
    if (!cp || typeof cp.execFileSync !== "function") { return ""; }
    try {
      if (env.isMac) {
        // Mac: wmic não existe; ps devolve a linha de comando do PID.
        return String(cp.execFileSync("ps", ["-p", String(Number(pid)), "-o", "command="],
          { encoding: "utf8", timeout: 3000 }) || "");
      }
      return String(cp.execFileSync("wmic", ["process", "where", "(ProcessId=" + Number(pid) + ")",
        "get", "CommandLine", "/value"], { windowsHide: true, encoding: "utf8", timeout: 3000 }) || "");
    } catch (e) { return ""; }
  }
  function registroConfere(rec, comando) {
    var script = String(rec && rec.script || "").replace(/\\/g, "/").toLowerCase();
    var nome = script.split("/").pop();
    var linha = String(comando || "").replace(/\\/g, "/").toLowerCase();
    return !!(nome && linha.indexOf(nome) >= 0 && /python|py\.exe|\\bpy\\b/.test(linha));
  }
  function removerRegistro(pathRegistro) {
    try { if (fs && fs.existsSync(pathRegistro)) { fs.unlinkSync(pathRegistro); } } catch (e) {}
  }
  function varrerOrfaos(silencioso) {
    // O CEP nao expoe Job Object sem binario extra; o registro + WMIC/taskkill
    // verificado e a protecao possivel dentro do plugin atual.
    if (!fs || !cp) { return !processoPossivelVivo; }
    var limpos = 0, restantes = 0, arquivos = [];
    try { arquivos = fs.readdirSync(TMP).filter(function (n) { return /^vibe_processo_\d+\.json$/.test(n); }); } catch (e) { arquivos = []; }
    for (var i = 0; i < arquivos.length; i++) {
      var rp = join(TMP, arquivos[i]), rec = null;
      try { rec = JSON.parse(fs.readFileSync(rp, "utf8")); } catch (eLer) { removerRegistro(rp); continue; }
      if (!pidVivo(rec.pid)) { removerRegistro(rp); limpos++; continue; }
      var comando = linhaComando(rec.pid);
      // Sem linha de comando verificavel, o PID fica intocado: PID reciclado nunca
      // pode virar motivo para matar outro aplicativo.
      if (!registroConfere(rec, comando)) { restantes++; continue; }
      if (env.isMac) {
        // O spawn no Mac é detached (grupo próprio): mata a árvore pelo grupo,
        // com fallback no processo isolado — o mesmo gesto do cancelar().
        try {
          cp.execFileSync("/bin/sh", ["-c", "kill -9 -" + Number(rec.pid) +
            " 2>/dev/null || kill -9 " + Number(rec.pid)], { timeout: 5000 });
        } catch (eKillMac) {}
      } else {
        try { cp.execFileSync("taskkill", ["/F", "/T", "/PID", String(Number(rec.pid))], { windowsHide: true, timeout: 5000 }); } catch (eKill) {}
      }
      if (!pidVivo(rec.pid)) { removerRegistro(rp); limpos++; } else { restantes++; }
    }
    processoPossivelVivo = restantes > 0;
    if (limpos && !silencioso) {
      try { console.info("DECUPA.VIDEO: encerrei um trabalho antigo que ficou rodando."); } catch (eC) {}
      try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("Encerrei um trabalho antigo que ficou rodando.", "info"); } } catch (eT) {}
    }
    return restantes === 0;
  }

  // No Windows, `py` e apenas um launcher. Resolver uma vez o interpretador real
  // faz currentProc apontar para o python.exe que executa o brain; taskkill /T
  // entao encerra somente essa arvore (incluindo ffmpeg), sem varrer por nomes.
  function _resolverPythonPrincipal() {
    if (pythonPrincipalResolvido) { return pythonPrincipalReal; }
    pythonPrincipalResolvido = true;
    if (env.isMac || !cp || String(cfg.PY_MAIN || "").toLowerCase() !== "py" ||
        typeof cp.execFileSync !== "function") {
      return null;
    }
    try {
      var saida = cp.execFileSync(cfg.PY_MAIN,
        (cfg.PY_MAIN_ARGS || []).concat(["-c", "import sys; print(sys.executable)"]),
        { windowsHide: true, timeout: 5000, encoding: "utf8" });
      var candidato = String(saida || "").replace(/^\s+|\s+$/g, "");
      if (candidato && (!fs || !fs.existsSync || fs.existsSync(candidato))) {
        pythonPrincipalReal = candidato;
      }
    } catch (ePython) {}
    return pythonPrincipalReal;
  }

  function escArg(x) {
    return "'" + String(x).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  }
  function fileFor(fn) {
    var J = cfg.JSX;
    if (fn.indexOf("gen") === 0) { return J + "/gen.jsx"; }
    if (fn.indexOf("midia") === 0) { return J + "/midia.jsx"; }
    if (fn.indexOf("coletar") === 0) { return J + "/coletar.jsx"; }
    if (fn.indexOf("anexar") === 0) { return J + "/aplicar_proxy.jsx"; }
    if (fn.indexOf("prox") === 0) { return J + "/proxies.jsx"; }
    if (fn.indexOf("criar") === 0 || fn.indexOf("scan") === 0 ||
        fn.indexOf("disparar") === 0) { return J + "/criar_sequencia.jsx"; }
    if (fn.indexOf("takes") === 0) { return J + "/takes.jsx"; }
    if (fn.indexOf("livre") === 0) { return J + "/livre.jsx"; }
    // enq*/tr* (Enquadrar/Transições) chegam com file explícito de portas.js;
    // não roteamos por prefixo aqui pra não confundir com editar* — mas caímos
    // pro certo se alguém esquecer o file:
    if (fn.indexOf("enq") === 0) { return J + "/enquadrar.jsx"; }
    return J + "/editar.jsx";   // editar* e demais
  }

  function evalScript(s, timeoutMs) {
    return new Promise(function (res, rej) {
      if (!cep) { res(""); return; }
      var done = false;
      // watchdog: se o host do ExtendScript travar/soltar o callback, rejeita em vez
      // de congelar a UI pra sempre (o chamador cai no catch e se recupera).
      // timeoutMs custom pra operações legitimamente lentas (import de XML grande,
      // dump de brutos): 20s é o padrão anti-freeze, mas import pode passar disso.
      var to = setTimeout(function () {
        if (!done) { done = true; rej(new Error("O Premiere não respondeu (timeout).")); }
      }, timeoutMs || 20000);
      cep.evalScript(s, function (r) {
        if (done) { return; }
        done = true; clearTimeout(to); res(r);
      });
    });
  }

  // "OK ..." / "OK:..." -> payload; lança se vier "ERRO ..."
  function parseOk(r) {
    var s = (r == null) ? "" : String(r);
    if (s.indexOf("OK") !== 0) { throw new Error(s || "sem resposta do Premiere"); }
    return s.replace(/^OK:?\s?/, "");
  }
  function jsonDe(r) {
    var payload = parseOk(r).trim();
    if (payload.charAt(0) === "{" || payload.charAt(0) === "[") {
      return JSON.parse(payload);
    }
    // última linha JSON (contrato de alguns CLIs)
    var linhas = payload.split(/\r?\n/);
    for (var i = linhas.length - 1; i >= 0; i--) {
      var t = linhas[i].trim();
      if (t.charAt(0) === "{" || t.charAt(0) === "[") {
        try { return JSON.parse(t); } catch (e) {}
      }
    }
    throw new Error("resposta sem JSON: " + payload.slice(0, 80));
  }

  // ---------------------------------------------------------------- evalJsx
  // roda $.evalFile(<arquivo>); $.global.<fn>(<args...>) e devolve a string crua.
  // No dev, devolve um mock realista por nome de função.
  function evalJsx(fn, args, file, timeoutMs) {
    args = args || [];
    if (!isCEP) { return Promise.resolve(mockJsx(fn, args)); }
    var f = (file || fileFor(fn)).replace(/\\/g, "/");
    var a = args.map(escArg).join(",");
    var usaMidia = fn.indexOf("midia") === 0 || fn === "editarInserirMusica" ||
      fn === "editarInserirNarracao" || fn === "editarInserirFalas" ||
      fn.indexOf("editarInserirClipes") === 0 ||
      fn === "livreTrocarClipe" || fn === "takesAbrirNoSource" ||
      fn === "takesImportarEAbrirNoSource" ||
      // a rota nativa do decupado acha o master pelo mesmo resolvedor de mídia
      fn === "decupadoMontarNativo";
    var carregarMidia = usaMidia && fn.indexOf("midia") !== 0 ?
      "$.evalFile('" + (cfg.JSX + "/midia.jsx").replace(/\\/g, "/") + "'); " : "";
    return evalScript(carregarMidia + "$.evalFile('" + f + "'); $.global." + fn + "(" + a + ");", timeoutMs);
  }

  // ---------------------------------------------------------------- rodarPython
  // script = caminho .py; args = argv depois do script; aoProgresso(k,n,etapa).
  // opts.venv=true usa o python da .venv-narrativa; opts.mock configura o dev.
  // Resolve {resumo, xml, xmls, avisos, estimativa, planos}.
  // O runtime embutido do Windows usa python312._pth e ignora cwd/PYTHONPATH.
  // A raiz, o script e os argumentos continuam posicionais (nunca interpolados
  // no codigo -c); o bootstrap constante so ancora sys.path antes do run_path.
  function comandoPythonProjeto(script, args) {
    var bootstrapProjeto = "import runpy,sys; raiz=sys.argv.pop(1); script=sys.argv.pop(1); sys.path.insert(0,raiz); sys.argv[0]=script; runpy.run_path(script,run_name='__main__')";
    return ["-c", bootstrapProjeto, cfg.PROJECT, script].concat(args || []);
  }

  function rodarPython(script, args, aoProgresso, opts) {
    opts = opts || {};
    aoProgresso = aoProgresso || function () {};
    if (processoPossivelVivo && !varrerOrfaos(true)) {
      return Promise.reject(new Error("Ainda estou confirmando se um trabalho antigo terminou; tente de novo em alguns segundos."));
    }
    // anti-duplo-disparo: 1 processamento por vez (invariante do painel). Sem isto um
    // 2º spawn sobrescrevia currentProc e o 1º virava órfão NÃO-cancelável — a raiz do
    // "cancelei e rodei de novo → 2 pipelines". Casa com o lockfile PID do python.
    if (cancelPending) {
      return Promise.reject(new Error("aguarde o cancelamento terminar antes de iniciar outro trabalho."));
    }
    if (currentProc || devTimer || devReject) {
      return Promise.reject(new Error("Já existe um processamento em andamento — espere terminar ou cancele antes de rodar de novo."));
    }
    cancelRequested = false;
    var projetoExecucaoId = String(projeto.id || "");
    if (!isCEP) { return simular(opts.mock, aoProgresso, opts.aoLinha); }

    var exe, cmd;
    // Windows: exe="py", args=["-3.12",...] (idêntico ao que sempre foi).
    // Mac: cfg.PY_MAIN aponta pro python da venv (.venv/bin/python), sem prefixo.
    if (opts.venv) { exe = cfg.VENV_PY; cmd = comandoPythonProjeto(script, args); }
    else {
      exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
      cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat(comandoPythonProjeto(script, args));
    }

    // Opções do spawn. Windows: windowsHide (CREATE_NO_WINDOW) — sem isso cada
    // `py` ganhava um console/conhost.exe próprio (churn de processos a cada
    // rodada; stdout continua vindo pelos pipes normalmente, ambiente intocado).
    // Mac: injeta o ffmpeg do brew no PATH (GUI do macOS não herda o PATH do
    // terminal) e roda em grupo próprio (detached) pra dar pra matar a árvore
    // toda no cancelar sem tocar no Premiere.
    var baseEnv = {};
    try {
      if (typeof process !== "undefined" && process.env) {
        for (var k in process.env) { baseEnv[k] = process.env[k]; }
      }
    } catch (e0) {}
    baseEnv.PYTHONIOENCODING = "utf-8";
    baseEnv.PYTHONUTF8 = "1";
    baseEnv.PYTHONUNBUFFERED = "1";
    baseEnv.PYTHONDONTWRITEBYTECODE = "1";
    if (cfg.FFMPEG_STRICT) { baseEnv.DECUPA_FFMPEG_STRICT = "1"; }
    injetarParFFmpegPrivado(baseEnv);
    baseEnv.VIBE_PROJETO_NOME = String(projeto.nome || "?");
    // Scripts como brain/editar/audio_acabamento.py importam o pacote `brain`.
    // O CEP pode ter sido aberto por um atalho (cwd = System32 no Windows), entao
    // todo Python precisa nascer ancorado na raiz distribuida do DECUPA.VIDEO.
    var chavePythonPath = "PYTHONPATH";
    // POSIX diferencia maiusculas/minusculas: no Mac, Python so reconhece
    // PYTHONPATH com esta caixa exata. No Windows evitamos criar chave duplicada.
    if (!env.isMac) {
      for (var ppk in baseEnv) {
        if (ppk.toLowerCase() === "pythonpath") { chavePythonPath = ppk; break; }
      }
    }
    var separadorPythonPath = env.isMac ? ":" : ";";
    var pythonPathAtual = baseEnv[chavePythonPath] || "";
    if (pythonPathAtual !== cfg.PROJECT &&
        pythonPathAtual.indexOf(cfg.PROJECT + separadorPythonPath) !== 0) {
      baseEnv[chavePythonPath] = cfg.PROJECT +
        (pythonPathAtual ? separadorPythonPath + pythonPathAtual : "");
    }
    var spawnOpts = { windowsHide: true, env: baseEnv, cwd: cfg.PROJECT };
    if (env.isMac) {
      if (cfg.EXTRA_PATH) { baseEnv.PATH = cfg.EXTRA_PATH + ":" + (baseEnv.PATH || ""); }
      spawnOpts = { detached: true, env: baseEnv, cwd: cfg.PROJECT };
    } else if (cfg.EXTRA_PATH) {
      // Windows: ffmpeg PRIVADO entra na frente do PATH (sem depender de reboot).
      // Acha a chave real ("Path" no Windows) pra NAO criar Path+PATH duplicados,
      // que confundem o resolvedor do CreateProcess.
      var chavePath = "PATH";
      for (var pk in baseEnv) { if (pk.toLowerCase() === "path") { chavePath = pk; break; } }
      baseEnv[chavePath] = cfg.EXTRA_PATH + ";" + (baseEnv[chavePath] || "");
    }

    return new Promise(function (res, rej) {
      var p;
      try { p = cp.spawn(exe, cmd, spawnOpts); }
      catch (e) { rej(new Error("não consegui iniciar o Python: " + e)); return; }
      currentProc = p;
      p.__vibeCancelRequested = false;
      p.__vibeTerminado = false;
      p.__vibeReject = rej;
      var err = "", buf = "";
      var ex = { resumo: null, xml: null, xmls: [], avisos: [], estimativa: null, planos: [], ultimaJson: null };
      p.stdout.on("data", function (d) {
        if (p.__vibeCancelRequested ||
            (projetoExecucaoId && String(projeto.id || "") !== projetoExecucaoId)) { return; }
        buf += d.toString();
        var linhas = buf.split(/\r?\n/);
        buf = linhas.pop();
        linhas.forEach(function (line) { absorverLinha(line, ex, aoProgresso, opts.aoLinha, script); });
      });
      registrarProcesso(p, script);
      p.stderr.on("data", function (d) { err = rabo(err + d.toString(), 256 * 1024); });
      p.on("error", function (e) {
        if (p.__vibeTerminado) { _liberarProcesso(p); return; }
        var foiCancelado = !!p.__vibeCancelRequested;
        p.__vibeTerminado = true;
        _liberarProcesso(p);
        if (foiCancelado) { cancelRequested = false; rej(CANCELADO); }
        else { rej(new Error(String(e))); }
      });
      p.on("close", function (code) {
        if (p.__vibeTerminado) { _liberarProcesso(p); return; }
        var foiCancelado = !!p.__vibeCancelRequested;
        var projetoMudou = projetoExecucaoId && String(projeto.id || "") !== projetoExecucaoId;
        p.__vibeTerminado = true;
        _liberarProcesso(p);
        if (buf && !foiCancelado && !projetoMudou) {
          absorverLinha(buf, ex, aoProgresso, opts.aoLinha, script);
        }
        if (err.trim() && !projetoMudou) { espelharPainelLog(script, "STDERR " + err.trim()); }
        if (foiCancelado) { cancelRequested = false; rej(CANCELADO); return; }
        if (projetoMudou) {
          rej(new Error("O projeto mudou enquanto o trabalho rodava. O resultado antigo não foi aplicado no projeto novo."));
          return;
        }
        if (code === 0) { res(ex); }
        else { rej(new Error(err.trim() || ("terminou com código " + code))); }
      });
    });
  }

  function absorverLinha(line, ex, aoProgresso, aoLinha, script) {
    if (/^(PROGRESS|AVISO)\b/.test(line)) { espelharPainelLog(script, line); }
    // tags custom do chamador (ex.: {TAKE: fn, THUMB: fn}) têm prioridade:
    // linha "TAG {json}" → fn(objeto) (ou a string crua se o JSON falhar)
    if (aoLinha) {
      for (var tag in aoLinha) {
        if (aoLinha.hasOwnProperty(tag) && line.indexOf(tag + " ") === 0) {
          var corpo = line.slice(tag.length + 1);
          var obj = corpo;
          try { obj = JSON.parse(corpo); } catch (eL) {}
          try { aoLinha[tag](obj); } catch (eF) {}
          return;
        }
      }
    }
    var m = /^PROGRESS (\d+)\/(\d+)\s*(.*)/.exec(line);
    if (m) { aoProgresso(parseInt(m[1], 10), parseInt(m[2], 10), m[3] || ""); return; }
    var mx = /^XML (.+)$/.exec(line);
    if (mx) { ex.xml = mx[1]; ex.xmls.push(mx[1]); return; }
    var mr = /^RESUMO (.+)$/.exec(line);
    if (mr) { try { ex.resumo = JSON.parse(mr[1]); } catch (e) {} return; }
    var me = /^ESTIMATIVA (.+)$/.exec(line);
    if (me) { try { ex.estimativa = JSON.parse(me[1]); } catch (e) {} return; }
    var mp = /^PLANO (.+)$/.exec(line);
    if (mp) { ex.planos.push(mp[1]); return; }
    if (/^AVISO/.test(line)) { ex.avisos.push(line.replace(/^AVISO\s*/, "")); return; }
    // linha JSON "solta" (analisar_trilha / audio_acabamento imprimem o resultado assim)
    var t = String(line).trim();
    if (t.charAt(0) === "{" || t.charAt(0) === "[") {
      try { ex.ultimaJson = JSON.parse(t); } catch (e) {}
    }
  }

  // simulação dev de um pipeline: passos com progresso e resolução com resumo fake.
  // mock.linhas = [{tag:"TAKE", dado:{...}}, ...] alimenta aoLinha 1 por tick (dev
  // das ferramentas de streaming — pool de fala, decupar seleção).
  function simular(mock, aoProgresso, aoLinha) {
    mock = mock || {};
    var passos = mock.passos || ["Preparando…", "Analisando…", "Montando entrega…", "Pronto"];
    var msTotal = mock.msTotal || 2200;
    var passo = Math.max(160, Math.round(msTotal / passos.length));
    return new Promise(function (res, rej) {
      devReject = rej;
      var i = 0;
      (function tick() {
        if (cancelRequested) { devReject = null; rej(CANCELADO); return; }
        i++;
        aoProgresso(i, passos.length, passos[i - 1]);
        if (aoLinha && mock.linhas && mock.linhas[i - 1]) {
          var li = mock.linhas[i - 1];
          try { if (aoLinha[li.tag]) { aoLinha[li.tag](li.dado); } } catch (eL) {}
        }
        if (i >= passos.length) {
          devTimer = null; devReject = null;
          var xmls = mock.xmls || (mock.xml ? [mock.xml] : []);
          res({
            resumo: mock.resumo || null,
            xml: xmls.length ? xmls[xmls.length - 1] : null,
            xmls: xmls,
            avisos: mock.avisos || [],
            estimativa: mock.estimativa || null,
            planos: mock.planos || [],
            ultimaJson: mock.ultimaJson || null
          });
          return;
        }
        devTimer = setTimeout(tick, passo);
      })();
    });
  }

  // ---------------------------------------------------------------- cancelar
  // Recebe o ChildProcess que esta vivo nesta mesma instancia do painel. Nunca
  // aceita PID vindo de disco: PID isolado nao prova identidade e pode ter sido
  // reutilizado por outro programa.
  function _matarProcesso(proc, sincrono, aoTerminarComando) {
    var pid = proc && Number(proc.pid);
    if (!(pid > 0) || !cp) { return false; }
    function informar(ok) {
      if (aoTerminarComando) { try { aoTerminarComando(ok); } catch (e0) {} }
    }
    try {
      if (env.isMac) {
        var cmdMac = "kill -9 -" + pid + " 2>/dev/null || kill -9 " + pid + " 2>/dev/null";
        if (sincrono) { cp.execSync(cmdMac, { timeout: 3000 }); informar(true); }
        else { cp.exec(cmdMac, function (err) { informar(!err); }); }
      } else {
        var cmdWin = "taskkill /F /T /PID " + pid;
        if (sincrono) { cp.execSync(cmdWin, { windowsHide: true, timeout: 5000 }); informar(true); }
        else { cp.exec(cmdWin, { windowsHide: true }, function (err) { informar(!err); }); }
      }
      return true;
    } catch (e) {
      try { proc.kill("SIGKILL"); informar(true); return true; } catch (e2) {}
      informar(false);
      return false;
    }
  }

  function _processoMorto(proc) {
    if (!proc) { return true; }
    if (proc.exitCode !== null && proc.exitCode !== undefined) { return true; }
    if (proc.signalCode) { return true; }
    if (typeof process === "undefined" || typeof process.kill !== "function") { return false; }
    try { process.kill(Number(proc.pid), 0); return false; }
    catch (e) { return !(e && (e.code === "EPERM" || e.code === "EACCES")); }
  }

  function _liberarProcesso(proc) {
    if (proc && proc.__vibeRegistro) { removerRegistro(proc.__vibeRegistro); }
    if (currentProc === proc) { currentProc = null; }
    if (cancelProc === proc) {
      cancelProc = null;
      cancelPending = false;
      if (cancelPoll) { clearTimeout(cancelPoll); cancelPoll = null; }
      _resolverCancelamento({ confirmado: true, possivelmenteVivo: false });
    }
  }

  function _abrirCancelamento() {
    if (!cancelPromise) {
      cancelPromise = new Promise(function (resolver) { cancelResolve = resolver; });
    }
    return cancelPromise;
  }

  function _resolverCancelamento(estado) {
    var resolver = cancelResolve;
    cancelResolve = null; cancelPromise = null;
    if (resolver) { resolver(estado); }
  }

  function _terminarPromessaCancelada(proc) {
    if (!proc || proc.__vibeTerminado) { return; }
    proc.__vibeTerminado = true;
    var rejeitar = proc.__vibeReject;
    proc.__vibeReject = null;
    if (rejeitar) { rejeitar(CANCELADO); }
  }

  // avisa o usuario, do jeito leigo, que o painel foi destravado sem confirmar
  // a morte do processo — nao trava a UI esperando pra sempre um taskkill que
  // pode nunca responder (permissao negada, antivirus segurando o handle, etc.)
  function _avisarCancelamentoSemResposta() {
    try { console.warn("DECUPA.VIDEO: o processo cancelado nao confirmou a morte a tempo — painel liberado mesmo assim."); } catch (eW) {}
    try {
      if (VIBE.ui && typeof VIBE.ui.toast === "function") {
        VIBE.ui.toast("O processo não respondeu ao cancelamento — se o computador estiver lento, confira o Gerenciador de Tarefas.", "info");
      }
    } catch (eT) {}
  }

  function _aguardarMorte(proc, comandoConfirmado) {
    if (cancelProc !== proc) { return; }
    if (_processoMorto(proc)) {
      _liberarProcesso(proc);
      _terminarPromessaCancelada(proc);
      return;
    }
    if (comandoConfirmado && (typeof process === "undefined" || typeof process.kill !== "function")) {
      _liberarProcesso(proc);
      _terminarPromessaCancelada(proc);
      return;
    }
    if (typeof process === "undefined" || typeof process.kill !== "function" || cancelPoll) { return; }
    // teto de seguranca (~10s): preferimos destravar o painel a prender o usuario
    // pra sempre em "aguarde o cancelamento terminar" quando o taskkill nao mata
    // o processo (permissao/AV). O lockfile PID do python cobre o resto: uma
    // rodada nova nao vai colidir com o orfao porque ele grava o proprio PID.
    if (cancelIniciadoEm && (Date.now() - cancelIniciadoEm) > CANCEL_TIMEOUT_MS) {
      processoPossivelVivo = true;
      if (currentProc === proc) { currentProc = null; }
      cancelProc = null;
      cancelPending = false;
      if (cancelPoll) { clearTimeout(cancelPoll); cancelPoll = null; }
      _avisarCancelamentoSemResposta();
      _resolverCancelamento({ confirmado: false, possivelmenteVivo: true });
      _terminarPromessaCancelada(proc);
      if (varrerOrfaos(true)) { processoPossivelVivo = false; }
      return;
    }
    cancelPoll = setTimeout(function () {
      cancelPoll = null;
      _aguardarMorte(proc);
    }, 50);
  }

  function cancelar() {
    cancelRequested = true;
    if (devTimer) { clearTimeout(devTimer); devTimer = null; }
    if (devReject) {
      var r = devReject; devReject = null; r(CANCELADO); cancelRequested = false;
      return Promise.resolve({ confirmado: true, possivelmenteVivo: false });
    }
    if (cancelPending) { return _abrirCancelamento(); }
    if (currentProc && !cancelPending) {
      var proc = currentProc;
      var confirmacao = _abrirCancelamento();
      proc.__vibeCancelRequested = true;
      cancelProc = proc;
      cancelPending = true;
      cancelIniciadoEm = Date.now();
      _matarProcesso(proc, false, function (ok) { _aguardarMorte(proc, ok); });
      _aguardarMorte(proc);
      return confirmacao;
    }
    cancelRequested = false;
    return Promise.resolve({ confirmado: true, possivelmenteVivo: false, semProcesso: true });
  }

  function _cancelarNoFechamento() {
    var proc = currentProc;
    if (!proc) { return; }
    cancelRequested = true;
    proc.__vibeCancelRequested = true;
    cancelProc = proc;
    cancelPending = true;
    cancelIniciadoEm = Date.now();
    if (_matarProcesso(proc, true) && !pidVivo(proc.pid)) { _liberarProcesso(proc); processoPossivelVivo = false; }
    else { processoPossivelVivo = true; }
  }

  // O resultado do Python ainda precisa dos callbacks desta pagina para importar,
  // aplicar e limpar no Premiere. Enquanto cada fluxo nao tiver uma continuacao
  // persistivel, fechar nao pode oferecer um "segundo plano" que termina pela metade.
  // OK fecha e cancela; Cancelar tenta manter o painel aberto. Se o host fechar
  // mesmo assim, `unload` encerra sincronamente a arvore antes de sair.
  if (isCEP && cp) {
    try {
      window.addEventListener("beforeunload", function (ev) {
        if (!currentProc || !currentProc.pid) { return; }
        var fechar = true;
        try {
          fechar = window.confirm(
            "Há um trabalho em andamento.\n\n" +
            "Ele ainda precisa deste painel para aplicar o resultado no Premiere.\n\n" +
            "OK: cancelar o trabalho e fechar.\n" +
            "Cancelar: manter o painel aberto."
          );
        } catch (e0) { fechar = true; }
        if (fechar) {
          _cancelarNoFechamento();
          return;
        }
        try { if (ev && ev.preventDefault) { ev.preventDefault(); } } catch (e1) {}
        try { if (ev) { ev.returnValue = "Trabalho em andamento"; } } catch (e2) {}
        return false;
      });
      window.addEventListener("unload", function () {
        if (currentProc && currentProc.pid) { _cancelarNoFechamento(); }
      });
    } catch (e) {}
  }

  // ==================================================================
  //  HELPERS DE ALTO NÍVEL (usados pelas estações)
  // ==================================================================

  // ----- caminho do projeto / pasta de trabalho / memória -----
  function projetoInfo() {
    return evalJsx("editarProjetoId", []).then(function (r) {
      var o = null; try { o = jsonDe(r); } catch (e) { o = null; }
      if (!o) {
        // R1 (mapa 2026-07-17 §3.13): resposta ilegível = ERRO do host, não
        // "projeto sem caminho" — não suja a identidade em RAM nem vira
        // carimbo "nao-salvo" num projeto salvo.
        return { path: "", dir: "", id: "", nome: "", fonte: "erro", erro: true };
      }
      var pp = (o && o.path) ? String(o.path).trim() : "";
      var docId = (o && o.documentID) ? String(o.documentID).trim() : "";
      var projetoIdAnterior = String(projeto.id || "");
      _identidadeResolvida = true;   // o host respondeu de verdade (mesmo não-salvo)
      projeto.path = pp;
      projeto.dir = pp ? env.dirname(pp) : "";
      projeto.nome = baseNome(pp);
      projeto.documentID = docId;
      var res = resolverId(pp, docId);
      projeto.id = res.id; projeto.fonte = res.fonte;
      // C9/F9A: assim que o host revela OUTRO projeto, a tela antiga deixa de
      // aceitar cliques. O nav só libera depois de carregar a memória nova.
      // No harness existe um único projeto estático e não há memória nova para
      // carregar. Suspender ali deixaria todas as ferramentas bloqueadas para
      // sempre; a trava de troca continua exclusiva do host real.
      if (isCEP && projetoIdAnterior !== String(projeto.id || "")) {
        try {
          if (VIBE.sequenceContext && VIBE.sequenceContext.suspenderProjeto) {
            VIBE.sequenceContext.suspenderProjeto(projeto.id);
          }
        } catch (eContexto) {}
      }
      try { if (VIBE.estado && VIBE.estado.definirProjeto) { VIBE.estado.definirProjeto(projeto.id); } } catch (eEstado) {}
      if (projeto.id) { semearDecuparPorProjeto(); }
      _despacharEscritasPendentes();
      return { path: projeto.path, dir: projeto.dir, id: projeto.id, nome: projeto.nome, fonte: projeto.fonte };
    }, function () { return { path: "", dir: "", id: "", nome: "", fonte: "erro", erro: true }; });
  }
  // classifica o que mudou entre a âncora (estado.projeto) e o projeto ativo agora.
  // PURO (exportado pra teste como _classificarProjeto): info = projetoInfo()
  // ({erro:true} quando o host engasgou); antes = âncora {ultimoId, ultimoPath,
  // ultimoDir}. -> 'igual'|'save-as'|'rename'|'outro-projeto'|'nao-salvo'|'sem-host'
  function classificarProjeto(info, antes) {
    info = info || { erro: true };
    antes = antes || {};
    if (info.erro) { return "sem-host"; }            // engasgo NUNCA vira "nao-salvo"
    if (!info.path) { return "nao-salvo"; }
    if (!antes.ultimoId && !antes.ultimoPath) { return "igual"; }   // 1ª vez nesta sessão
    if (info.id && antes.ultimoId && info.id === antes.ultimoId) {
      if (info.path !== antes.ultimoPath) {
        return (info.dir === antes.ultimoDir) ? "rename" : "save-as";
      }
      return "igual";
    }
    if (info.path !== antes.ultimoPath) { return "outro-projeto"; }
    return "igual";
  }
  // -> { evento, path, dir, id, nome, antes:{...} }. Host engasgado re-tenta
  // UMA vez (~400ms) antes de admitir "sem-host" (nunca "nao-salvo" — R1).
  function reconciliarProjeto() {
    if (!isCEP) { return Promise.resolve({ evento: "igual", id: projeto.id, path: projeto.path }); }
    var antes = {};
    try { antes = (VIBE.estado.dados().projeto) || {}; } catch (e) {}
    function fecharRec(info) {
      var ev = classificarProjeto(info, antes);
      if (ev === "sem-host") { return { evento: "sem-host", id: projeto.id, path: projeto.path }; }
      return { evento: ev, path: info.path, dir: info.dir, id: info.id, nome: info.nome, fonte: info.fonte, antes: antes };
    }
    return projetoInfo().then(function (info) {
      if (!info || !info.erro) { return fecharRec(info); }
      return new Promise(function (res) { setTimeout(res, 400); }).then(function () {
        return projetoInfo();
      }).then(fecharRec);
    }, function () { return { evento: "sem-host", id: projeto.id, path: projeto.path }; });
  }
  // "é um projeto novo": gera um id fresco pro caminho atual (mesmo com documentID),
  // desvinculando da memória do original. Persiste no mapa de guids do painel.
  function forkProjeto() {
    projeto.id = novoGuid();
    projeto.fonte = "guid-fork";
    try {
      var mapa = lerGuidsGlobais(); mapa[projeto.path] = projeto.id; salvarGuidsGlobais(mapa);
    } catch (e) {}
    try { if (VIBE.estado && VIBE.estado.definirProjeto) { VIBE.estado.definirProjeto(projeto.id); } } catch (e2) {}
    _despacharEscritasPendentes();
    return projeto.id;
  }
  // grava a âncora atual no estado do painel (único store que sobrevive à troca de pasta)
  function ancorarProjeto() {
    try {
      VIBE.estado.patch({ projeto: {
        ultimoPath: projeto.path, ultimoId: projeto.id,
        ultimoDir: projeto.dir, ultimoNome: projeto.nome
      } });
    } catch (e) {}
  }
  // configuração da pasta de trabalho: POR PROJETO (estado v4.estado::<id>,
  // seção decupar), semeada UMA vez do global legado decupar.usaCustom/
  // pastaCustom (B2/R3 — o global não muda mais todos os projetos de uma vez;
  // ele fica congelado como semente pra projetos que ainda não têm a sua).
  function decuparConfig() {
    var d = null;
    try { d = VIBE.estado && VIBE.estado.dados ? (VIBE.estado.dados().decupar || null) : null; } catch (e) { d = null; }
    if (d && d.semeadoDoGlobal) { return d; }
    var usa = false, pasta = "";
    try {
      usa = localStorage.getItem("decupar.usaCustom") === "1";
      pasta = localStorage.getItem("decupar.pastaCustom") || "";
    } catch (e2) {}
    return { usaCustom: usa, pastaCustom: pasta, semeadoDoGlobal: false };
  }
  // planta a semente do global no estado DO PROJETO (roda quando a identidade
  // resolve; depois disso o projeto manda e o global é ignorado)
  function semearDecuparPorProjeto() {
    try {
      var d = VIBE.estado.dados().decupar;
      if (d && d.semeadoDoGlobal) { return; }
      var atual = decuparConfig();
      VIBE.estado.patch({ decupar: {
        usaCustom: !!atual.usaCustom, pastaCustom: String(atual.pastaCustom || ""),
        semeadoDoGlobal: true
      } });
    } catch (e) {}
  }
  // base da pasta de trabalho (SEM o id ainda): custom do ⚙ tem prioridade,
  // senão <dir do projeto>/_decupar; em dev, TMP.
  function baseTrabalho() {
    var dec = decuparConfig();
    if (dec.usaCustom) {
      var pastaC = String(dec.pastaCustom || "").replace(/^\s+|\s+$/g, "");
      if (pastaC) { return pastaC; }                // custom: a própria pasta é a base
    }
    if (projeto.dir) { return join(projeto.dir, "_decupar"); }
    if (!isCEP) { return join(TMP, "_decupar_dev"); }
    return null;
  }
  // ISOLAMENTO POR IDENTIDADE: <base>/<projetoId>. Sem id (janela de boot ou
  // projeto não salvo) NÃO existe pasta de trabalho no CEP — a base flat é
  // compartilhada entre projetos e ninguém pode ler/escrever nela (R3,
  // mapa §5.10); a isolação entra assim que projetoInfo resolve o id.
  function pastaTrabalho() {
    if (isCEP && !projeto.id) { return null; }
    var base = baseTrabalho();
    if (!base) { return null; }
    var id = projeto.id || "";
    return id ? join(base, id) : base;
  }
  function caminhoMemoria() {
    var p = pastaTrabalho();
    return p ? join(p, "vibe_projeto.json") : null;
  }

  function mergeDeep(base, novo) {
    if (!novo || typeof novo !== "object") { return base; }
    for (var k in novo) {
      if (!novo.hasOwnProperty(k)) { continue; }
      var v = novo[k];
      if (v && typeof v === "object" && !(v instanceof Array) &&
          base[k] && typeof base[k] === "object" && !(base[k] instanceof Array)) {
        mergeDeep(base[k], v);
      } else { base[k] = v; }
    }
    return base;
  }

  // 1º open deste projeto SEM arquivo próprio: se o flat legado da base existe
  // e não pertence a OUTRO projeto, entra como SEMENTE — por CÓPIA, somente-
  // leitura (o flat nunca é apagado nem reescrito; outro projeto da MESMA
  // pasta pode semear do mesmo flat depois — R3, mapa §5.10).
  function garantirMemoriaSemeada(mp) {
    if (!fs || !projeto.id || _semeadaPorId[projeto.id]) { return; }
    _semeadaPorId[projeto.id] = true;
    try {
      if (fs.existsSync(mp)) { return; }
      var base = baseTrabalho();
      if (!base) { return; }
      var flat = join(base, "vibe_projeto.json");
      if (!fs.existsSync(flat)) { return; }
      var semente = null;
      try { semente = JSON.parse(fs.readFileSync(flat, "utf8")); } catch (eLer) { semente = null; }
      if (!semente) { return; }                                   // flat ilegível: não propaga lixo
      var dono = semente.identidade && semente.identidade.id;
      if (dono && dono !== projeto.id) { return; }                // flat de OUTRO projeto: não rouba
      try { fs.mkdirSync(env.dirname(mp), { recursive: true }); } catch (eDir) {}
      try { fs.copyFileSync(flat, mp); } catch (eCopia) {}
    } catch (e) {}
  }
  // grava (assim que a identidade chegar) o que ficou esperando na fila
  function _despacharEscritasPendentes() {
    if (!_escritasPendentes || !projeto.id) { return; }
    try { salvarMemoria({}); } catch (e) {}   // as pendências pegam carona
  }

  function lerMemoria() {
    if (isCEP && fs) {
      var mp = caminhoMemoria();
      if (!mp) {
        // Sem identidade (boot/não salvo): leitura SEGURA — nunca o flat
        // compartilhado; enxerga o que já foi pedido pra gravar nesta sessão.
        if (_escritasPendentes) {
          try { return JSON.parse(JSON.stringify(_escritasPendentes)); } catch (ePend) {}
        }
        return {};
      }
      garantirMemoriaSemeada(mp);
      if (mp) {
        try { if (fs.existsSync(mp)) { return JSON.parse(fs.readFileSync(mp, "utf8")); } }
        catch (e) {
          var bak = mp + ".bak";
          try {
            if (fs.existsSync(bak)) {
              var recuperada = JSON.parse(fs.readFileSync(bak, "utf8"));
              try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("A memória do projeto estava incompleta; recuperei a última versão boa.", "info"); } } catch (eAviso) {}
              return recuperada;
            }
          } catch (eBak) {}
          try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("Não consegui recuperar a memória deste projeto; confira os arquivos .bak.", "erro"); } } catch (eAviso2) {}
        }
      }
      return {};
    }
    try { var raw = localStorage.getItem("v4.memoria.projeto"); return raw ? JSON.parse(raw) : {}; }
    catch (e) { return {}; }
  }
  // grava de forma ADITIVA: relê o que está em disco e mescla o patch por cima
  // (nunca clobbera decupagens/camadas escritas pelos pipelines).
  // Uma identidade de caminho so para comparacao. O caminho real nunca e
  // reescrito: ele continua com a caixa original para abrir o arquivo no disco.
  function canonManifesto(pasta, p) {
    if (!p) { return ""; }
    var s = String(p).replace(/\\/g, "/").replace(/^\s+|\s+$/g, "");
    var unc = s.indexOf("//") === 0;
    s = s.replace(/\/+$/g, "");
    if (!/^[a-zA-Z]:\//.test(s) && s.charAt(0) !== "/") {
      s = join(pasta || "", s).replace(/\\/g, "/");
    }
    if (unc && s.indexOf("//") !== 0) { s = "/" + s; }
    if (s.indexOf("//") === 0) {
      s = "//" + s.slice(2).replace(/\/+/g, "/");
    } else {
      s = s.replace(/\/+/g, "/");
    }
    s = s.replace(/\/+$/g, "");
    return env.isMac ? s : s.toLowerCase();
  }

  function caminhoManifestoReal(pasta, p, nomeEsperado) {
    if (!p) { return { id: "", caminho: null }; }
    var bruto = String(p).replace(/^\s+|\s+$/g, "").replace(/\\/g, "/").replace(/\/+$/g, "");
    var absoluto = /^[a-zA-Z]:\//.test(bruto) || bruto.indexOf("//") === 0 || bruto.charAt(0) === "/";
    var exato = absoluto ? bruto : join(pasta || "", bruto);
    var idExato = canonManifesto(pasta, exato);
    try {
      if (fs && fs.existsSync(exato)) { return { id: idExato, caminho: exato }; }
    } catch (eExato) {}

    // Compatibilidade com copias co-localizadas: so aceita o basename se o
    // proprio manifesto confirma o nome do acervo. Basename igual, sozinho,
    // nunca e identidade suficiente.
    var base = bruto.split("/").pop();
    var local = base ? join(pasta || "", base) : null;
    if (local && nomeEsperado) {
      try {
        if (fs && fs.existsSync(local)) {
          var dado = JSON.parse(fs.readFileSync(local, "utf8"));
          var nomeLocal = dado && dado.acervo_nome ? String(dado.acervo_nome).replace(/^\s+|\s+$/g, "") : "";
          if (nomeLocal === String(nomeEsperado)) {
            return { id: canonManifesto(pasta, local), caminho: local };
          }
        }
      } catch (eLocal) {}
    }
    return { id: idExato, caminho: exato };
  }

  // O acervo de assunto persiste somente referências. Na leitura criamos uma
  // visão em memória; o arquivo derivado nunca recebe cópias dos takes.
  function materializarAssuntoDerivado(man, caminhoDerivado) {
    if (!man || man.derivado_assunto !== true || !(man.referencias instanceof Array)) { return man; }
    var takes = [], lixo = [], originais = {}, proxies = {}, assuntos = {}, uid = String(man.assunto_uuid || "");
    var dirDerivado = String(caminhoDerivado || "").replace(/\\/g, "/").replace(/\/[^\/]+$/, "");
    function canon(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }
    man.referencias.forEach(function (ref, indice) {
      if (!ref || !ref.manifestoOrigem) { return; }
      var caminho = String(ref.manifestoOrigem);
      if (!/^(?:[a-zA-Z]:[\\\/]|\/\/|\\\\|\/)/.test(caminho)) { caminho = join(dirDerivado, caminho); }
      var fonte;
      try { fonte = JSON.parse(fs.readFileSync(caminho, "utf8")); } catch (eFonte) { return; }
      if (!fonte || typeof fonte !== "object") { return; }
      var fps = Number((fonte.sequencia || {}).fps || fonte.fps || 30) || 30;
      var mapasOrig = fonte.originais || {}, mapasProxy = fonte.proxies || {};
      var achado = null, descartado = false;
      function procurar(lista, ehLixo) {
        for (var i = 0; !achado && i < (lista || []).length; i++) {
          var item = lista[i] || {}, original = item.orig || mapasOrig[item.src] || item.src;
          if (canon(original) === canon(ref.orig) && Math.round(Number(item["in"] || 0) * fps) === Number(ref.inFrame)) {
            achado = item; descartado = ehLixo;
          }
        }
      }
      procurar(fonte.takes, false); procurar(fonte.lixo, true);
      if (!achado) { return; }
      var copia = {}, k, chave = "ASSUNTO_REF_" + indice;
      for (k in achado) { if (achado.hasOwnProperty(k)) { copia[k] = achado[k]; } }
      copia.src = chave;
      copia._eventoIdOrigem = String(ref.eventoIdOrigem || "");
      copia._manifestoOrigem = caminho;
      copia._vibeDirOrigem = String(caminho).replace(/\\/g, "/").replace(/\/[^\/]+$/, "");
      copia._fpsOrigem = fps;   // o manifesto derivado não tem sequencia.fps
      originais[chave] = ref.orig;
      if (achado.proxy || mapasProxy[achado.src]) { copia.proxy = achado.proxy || mapasProxy[achado.src]; }
      (descartado ? lixo : takes).push(copia);
      var daFonte = (((fonte.anotacoes || {}).assuntos_nomeados || {})[uid]);
      if (uid && daFonte) {
        if (!assuntos[uid]) {
          assuntos[uid] = {};
          for (k in daFonte) { if (daFonte.hasOwnProperty(k) && k !== "ocorrencias") { assuntos[uid][k] = daFonte[k]; } }
          assuntos[uid].ocorrencias = [];
        }
        (daFonte.ocorrencias || []).forEach(function (o) {
          if (o && canon(o.orig) === canon(ref.orig) && Number(o.inFrame) === Number(ref.inFrame)) {
            assuntos[uid].ocorrencias.push(o);
          }
        });
      }
    });
    man.takes = takes; man.lixo = lixo; man.originais = originais; man.proxies = proxies;
    man.anotacoes = man.anotacoes || {}; man.anotacoes.assuntos_nomeados = assuntos;
    return man;
  }

  function lerDescritorEvento(pasta, nome, caminho, marcado, ativo) {
    var resolvido = caminhoManifestoReal(pasta, caminho, nome), man = null;
    var status = "ausente", contagem = 0, seqNome = "";
    try {
      if (fs && resolvido.caminho && fs.existsSync(resolvido.caminho)) {
        man = JSON.parse(fs.readFileSync(resolvido.caminho, "utf8"));
        man = materializarAssuntoDerivado(man, resolvido.caminho);
        if (!man || typeof man !== "object" || man instanceof Array ||
            (!(man.takes instanceof Array) && !(man.lixo instanceof Array))) {
          man = null; status = "ilegivel";
        } else {
          contagem = (man.takes instanceof Array ? man.takes.length : 0) +
            (man.lixo instanceof Array ? man.lixo.length : 0);
          status = contagem ? "ok" : "vazio";
          seqNome = man.seq_nome ? String(man.seq_nome) : "";
        }
      }
    } catch (e) { man = null; status = "ilegivel"; }
    if (!seqNome && resolvido.caminho) {
      seqNome = String(resolvido.caminho).replace(/\\/g, "/").split("/").pop()
        .replace(/_manifest\.json$/i, "");
    }
    return { id: resolvido.id, nome: nome, manifesto: resolvido.caminho,
      ativo: !!ativo, marcado: !!marcado, status: status, contagem: contagem,
      seqNome: seqNome, man: man };
  }

  // Fonte unica para Takes, Livre e as duas montagens. Converte nomes legados em
  // descritores, deduplica aliases pelo manifesto canonico e nunca grava memoria.
  function eventosSelecionados(mem, pasta) {
    mem = mem && typeof mem === "object" ? mem : {};
    var dec = mem.decupagens || {};
    var acervos = mem.acervos && typeof mem.acervos === "object" ? mem.acervos : {};
    var marcados = mem.eventos_marcados instanceof Array ? mem.eventos_marcados : [];
    var ativoResolvido = caminhoManifestoReal(pasta, dec.movimento, null);
    var ativoId = ativoResolvido.id, todos = [], porId = {}, i, nome;

    function adicionar(n, caminho, estaMarcado) {
      var resolvido = caminhoManifestoReal(pasta, caminho, n);
      var id = resolvido.id || ("nome:" + String(n).toLowerCase());
      var ehAtivo = !!(ativoId && (id === ativoId || canonManifesto(pasta, caminho) === ativoId));
      if (porId.hasOwnProperty(id)) {
        if (estaMarcado) { porId[id].marcado = true; }
        if (ehAtivo) { porId[id].ativo = true; }
        return porId[id];
      }
      var d = lerDescritorEvento(pasta, n, caminho, estaMarcado, ehAtivo);
      porId[id] = d; todos.push(d); return d;
    }

    for (nome in acervos) {
      if (acervos.hasOwnProperty(nome) && acervos[nome]) {
        adicionar(nome, acervos[nome], marcados.indexOf(nome) >= 0);
      }
    }
    var ativo = ativoId && porId.hasOwnProperty(ativoId) ? porId[ativoId] : null;
    for (i = 0; !ativo && i < todos.length; i++) {
      if (todos[i].ativo) { ativo = todos[i]; }
    }
    if (dec.movimento && !ativo) {
      var nomeAtivo = "ativo";
      try {
        if (fs && ativoResolvido.caminho && fs.existsSync(ativoResolvido.caminho)) {
          var manAtivo = JSON.parse(fs.readFileSync(ativoResolvido.caminho, "utf8"));
          if (manAtivo && manAtivo.acervo_nome) { nomeAtivo = String(manAtivo.acervo_nome); }
        }
      } catch (eNomeAtivo) {}
      ativo = adicionar(nomeAtivo, dec.movimento, false);
      ativo.ativo = true;
    }

    var selecionados = [];
    for (i = 0; i < todos.length; i++) {
      if (todos[i].marcado) { selecionados.push(todos[i]); }
    }
    if (!selecionados.length && ativo) {
      ativo.marcado = true;
      selecionados = [ativo];
    }
    return { todos: todos, selecionados: selecionados, ativo: ativo };
  }

  function salvarMemoria(patch) {
    if (isCEP && !projeto.id && !_identidadeResolvida) {
      // Janela de boot: NUNCA escreve no flat compartilhado — o patch espera
      // em fila e é gravado no arquivo do id assim que projetoInfo resolver.
      _escritasPendentes = mergeDeep(_escritasPendentes || {}, patch || {});
      try { return JSON.parse(JSON.stringify(_escritasPendentes)); } catch (eFila) { return _escritasPendentes; }
    }
    var pendentes = null;
    if (isCEP && _escritasPendentes && projeto.id) {
      pendentes = _escritasPendentes; _escritasPendentes = null;
      patch = mergeDeep(pendentes, patch || {});    // a fila pega carona na gravação
    }
    var atual = lerMemoria();
    var novo = mergeDeep(atual, patch || {});
    // carimba a identidade do DONO em toda gravação — base da detecção de
    // save-as/rename/colisão e de "de quem é este _decupar".
    if (projeto.id || projeto.path) {
      novo.identidade = mergeDeep(novo.identidade || {}, {
        id: projeto.id, fonte: projeto.fonte,
        donoPath: projeto.path, donoNome: projeto.nome
      });
    }
    if (isCEP && fs) {
      var mp = caminhoMemoria();
      if (!mp) {
        if (pendentes) { _escritasPendentes = pendentes; }   // a fila não se perde
        throw new Error("não consegui salvar a memória do projeto — confira espaço em disco");
      }
      try { fs.mkdirSync(env.dirname(mp), { recursive: true }); } catch (e) {}
      try { if (!escreverArquivoAtomico(mp, JSON.stringify(novo, null, 1))) { throw new Error("falha"); } }
      catch (e2) {
        if (pendentes) { _escritasPendentes = pendentes; }
        throw new Error("não consegui salvar a memória do projeto — confira espaço em disco");
      }
    } else {
      try { localStorage.setItem("v4.memoria.projeto", JSON.stringify(novo)); }
      catch (e3) { throw new Error("não consegui salvar a memória do projeto — confira espaço em disco"); }
    }
    return novo;
  }

  // Read-modify-write mínimo para adaptadores de domínio. O mutador recebe uma
  // foto fresca e devolve SOMENTE o patch aditivo. salvarMemoria relê de novo
  // antes da escrita atômica; assim uma atualização do Python que entrou entre
  // as duas leituras não é substituída por uma foto velha do painel. O lock e o
  // .bak dos writers Python continuam intocados.
  function transacionarMemoria(mutador) {
    if (typeof mutador !== "function") {
      throw new Error("informe a alteração da memória do projeto");
    }
    var atual = lerMemoria(), foto = atual, patch;
    try { foto = JSON.parse(JSON.stringify(atual || {})); } catch (e) { foto = atual || {}; }
    patch = mutador(foto);
    if (!patch || typeof patch !== "object" || patch instanceof Array) {
      throw new Error("a alteração da memória precisa ser um patch aditivo");
    }
    return salvarMemoria(patch);
  }

  // ----- coletar a seleção -> manifest (objeto já lido) -----
  function coletarManifest() {
    if (!isCEP) { return Promise.resolve(mockManifest()); }
    var mp = tmp("manifest.json");
    return evalJsx("coletarParaManifest", [mp.replace(/\\/g, "/"), "bruto", "", "0"])
      .then(function (r) {
        if (!r || String(r).indexOf("OK") !== 0) {
          throw new Error(erroLeigoColeta(String(r)));
        }
        var man = JSON.parse(fs.readFileSync(mp, "utf8"));
        if (man.projeto_dir) { projeto.dir = man.projeto_dir; }
        man.projeto_id = projeto.id || "";       // identidade resolvida -> viaja pro brain
        man.projeto_nome = projeto.nome || "";
        return man;
      });
  }
  function erroLeigoColeta(r) {
    if (/nenhum clipe/.test(r)) { return "Selecione os clipes de vídeo na timeline primeiro."; }
    if (/sem sequ/.test(r)) { return "Abra uma sequência com os clipes selecionados."; }
    return "Não consegui ler a seleção. Selecione os clipes e tente de novo.";
  }

  // ----- coletar uma BIN -> manifest (a origem oficial da decupagem) -----
  // Sem seleção, sem timeline: os itens de vídeo da bin gravada no setup.
  // Se não há sequência ativa, injeta w/h/fps do setup na "sequencia".
  function coletarManifestBin(binNodeId, setupFmt, opts) {
    if (!isCEP) { return Promise.resolve(mockManifest()); }
    var mp = tmp("manifest.json");
    return evalJsx("coletarManifestDaBin",
      [String(binNodeId || ""), mp.replace(/\\/g, "/"), "bruto", "", "0",
       opts && opts.incluirAudio ? "1" : "0"],
      cfg.JSX + "/coletar.jsx", 120000)
      .then(function (r) {
        if (!r || String(r).indexOf("OK") !== 0) {
          var s = String(r || "");
          if (/bin não encontrada|bin nao encontrada/.test(s)) { throw new Error("BIN_SUMIU"); }
          if (/não tem vídeos|nao tem videos/.test(s)) { throw new Error("A bin escolhida não tem vídeos — escolha outra em Produzir ▸ Brutos."); }
          throw new Error("Não consegui ler a bin dos brutos.");
        }
        var man = JSON.parse(fs.readFileSync(mp, "utf8"));
        if (man.projeto_dir) { projeto.dir = man.projeto_dir; }
        man.projeto_id = projeto.id || "";
        man.projeto_nome = projeto.nome || "";
        if (!man.sequencia && setupFmt && setupFmt.w) {
          man.sequencia = { w: setupFmt.w, h: setupFmt.h, par: 1, fps: setupFmt.fps || 0, fields: 0 };
          try { escreverArquivoAtomico(mp, JSON.stringify(man)); } catch (eW) {}
        }
        return man;
      });
  }

  // ----- bins do painel Projeto (origem dos brutos) -----
  function listarBins() {
    if (!isCEP) {
      return Promise.resolve({ bins: [
        { nodeId: "b1", nome: "BRUTOS", caminho: "BRUTOS", nivel: 0, nVideos: 68, durS: 1414 },
        { nodeId: "b2", nome: "CAM A", caminho: "BRUTOS / CAM A", nivel: 1, nVideos: 34, durS: 720 },
        { nodeId: "b3", nome: "musicas", caminho: "musicas", nivel: 0, nVideos: 0, durS: 0 }
      ] });
    }
    return evalJsx("listarBins", [], cfg.JSX + "/criar_sequencia.jsx", 60000)
      .then(function (r) { return jsonDe(r); });
  }
  function importarPastaBin(pastaPath, nomeBin) {
    if (!isCEP) { return Promise.resolve({ nodeId: "b9", nome: nomeBin || "DECUPA.VIDEO ▸ BRUTOS (bin)", n: 12 }); }
    return evalJsx("importarPastaParaBin", [String(pastaPath || ""), String(nomeBin || "")],
      cfg.JSX + "/criar_sequencia.jsx", 300000)
      .then(function (r) { return jsonDe(r); });
  }

  // ----- scan de material pro wizard (Passo 1) -----
  // modo "bin": terceiroArg = binNodeId; "pasta": pastaPath (leitura leve).
  function scanMaterial(modo, pastaPath, binNodeId) {
    if (!isCEP) { return Promise.resolve(mockScan(modo)); }
    if (modo === "bin") {
      return evalJsx("scanMaterialBin", [String(binNodeId || "")],
        cfg.JSX + "/criar_sequencia.jsx", 120000)
        .then(function (r) { return jsonDe(r); });
    }
    if (modo === "pasta") { return scanPasta(pastaPath); }
    return evalJsx("scanMaterialSelecao", []).then(function (r) { return jsonDe(r); });
  }
  function scanPasta(pastaPath) {
    return correnteListarOrigem(pastaPath).then(function (arquivos) {
      var out = { modo: "pasta", n: 0, bytes: 0, dur_s: null, resolucoes: [],
        fps: [], cameras: [], fps_dominante: null, misto: false,
        nota: "leitura leve da pasta (contagem e tamanho)" };
      arquivos = arquivos || [];
      out.n = arquivos.length;
      for (var i = 0; i < arquivos.length; i++) {
        out.bytes += Number(arquivos[i].bytes) || 0;
      }
      return out;
    });
  }

  // ----- criar uma sequência vazia no formato pedido -----
  function criarSequencia(nome, w, h, fps) {
    if (!isCEP) {
      var seqsDev = sequenciasDev(), seqDev = null;
      for (var i = 0; i < seqsDev.length; i++) {
        if (seqsDev[i].nome === nome) { seqDev = seqsDev[i]; break; }
      }
      if (!seqDev) {
        seqDev = { nome: nome, id: "s" + devProximoSeqId++ };
        seqsDev.push(seqDev);
      }
      return Promise.resolve({ ok: true, nome: nome, id: seqDev.id, w: w, h: h, fps: fps });
    }
    return evalJsx("criarSequencia", [nome, String(w), String(h), String(fps)])
      .then(function (r) { return jsonDe(r); });
  }

  // ----- compatibilidade legada: preencher uma sequência com material -----
  // O Preparar atual não chama este caminho: a origem da decupagem é a bin.
  // Mantido para consumidores antigos; muitos clipes justificam o timeout longo.
  function preencherBrutos(seqNome, fonte, pastaPath, binNodeId) {
    if (!isCEP) { return Promise.resolve({ ok: true, inseridos: 0, seq: seqNome }); }
    return evalJsx("preencherBrutosNaMae",
      [seqNome || "DECUPA_VIDEO_MASTER", fonte || "selecao", pastaPath || "", String(binNodeId || "")],
      cfg.JSX + "/criar_sequencia.jsx", 300000)
      .then(function (r) { return jsonDe(r); });
  }

  // ----- nome da sequência ativa (pra guarda de entrada da decupagem) -----
  function seqAtiva() {
    if (!isCEP) { return Promise.resolve(""); }
    return evalJsx("seqAtivaNome", [], cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) {
        var s = (r == null) ? "" : String(r);
        if (s.indexOf("OK") !== 0) { return ""; }
        return s.replace(/^OK:?\s?/, "").trim();
      });
  }

  // ----- lista/ativa sequências (cartão-mapa das timelines) -----
  function sequenciasDev() {
    if (!devSequencias) {
      devSequencias = [
        { nome: "DECUPA.VIDEO ▸ BRUTOS (não edite aqui)", id: "s1" },
        { nome: "DECUPA.VIDEO ▸ DECUPADO OURO_01", id: "s2" },
        { nome: "DECUPA.VIDEO ▸ DECUPADO OURO_02", id: "s3" },
        { nome: "DECUPA.VIDEO ▸ DECUPADO FALA_01", id: "s4" },
        { nome: "DECUPA.VIDEO ▸ EDIÇÃO", id: "s5" }
      ];
    }
    return devSequencias;
  }
  function listarSeqs() {
    if (!isCEP) {
      var seqsDev = sequenciasDev(), copia = [];
      for (var i = 0; i < seqsDev.length; i++) {
        copia.push({ nome: seqsDev[i].nome, id: seqsDev[i].id });
      }
      return Promise.resolve({ ativa: devSequenciaAtiva, seqs: copia });
    }
    return evalJsx("listarSequenciasVibe", [], cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) { return jsonDe(r); });
  }
  // alvo = string (nome, legado) OU objeto {id, nome}. Prefere ATIVAR POR ID
  // (imune ao encoding do ▸); cai no nome só quando não há id.
  function ativarSeq(alvo) {
    var id = "", nome = "";
    if (alvo && typeof alvo === "object") { id = String(alvo.id || ""); nome = String(alvo.nome || ""); }
    else { nome = String(alvo || ""); }
    if (!isCEP) {
      var seqsDev = sequenciasDev(), seqDev = null;
      for (var i = 0; i < seqsDev.length; i++) {
        if ((id && seqsDev[i].id === id) || (!id && seqsDev[i].nome === nome)) {
          seqDev = seqsDev[i]; break;
        }
      }
      if (seqDev) { devSequenciaAtiva = seqDev.nome; }
      return Promise.resolve(seqDev ? seqDev.nome : (nome || id));
    }
    var fn = id ? "ativarSequenciaPorId" : "ativarSequencia";
    return evalJsx(fn, [id || nome], cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) {
        var s = String(r || "");
        if (s.indexOf("OK") !== 0) { throw new Error(s.replace(/^ERRO:?\s?/, "") || "não consegui abrir"); }
        return s.replace(/^OK:?\s?/, "").trim();
      });
  }
  function removerSeq(id) {
    if (!isCEP) { return Promise.resolve(String(id || "")); }
    return evalJsx("removerSequenciaPorId", [String(id || "")], cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) {
        var s = String(r || "");
        if (s.indexOf("OK") !== 0) { throw new Error(s.replace(/^ERRO:?\s?/, "") || "não consegui remover"); }
        return s.replace(/^OK:?\s?/, "").trim();
      });
  }
  // coloca 1 take na timeline de edição (montagem visível — 1 chamada por take).
  // endereça a seq por ID (imune ao ▸); nome e activeSequence são fallback no jsx.
  function colocarTake(seqNome, seqId, orig, inS, outS, trackIdx, posS) {
    if (!isCEP) { return Promise.resolve({ ok: true }); }
    return evalJsx("colocarTakeNaEdicao",
      [String(seqNome || ""), String(seqId || ""), String(orig || ""), String(inS), String(outS),
       String(trackIdx || 0), String(posS)], cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) {
        var s = String(r || "");
        if (s.indexOf("OK") !== 0) { throw new Error(s.replace(/^ERRO:?\s?/, "") || "não consegui colocar o take"); }
        return true;
      });
  }

  // ----- Diretor direto na edição: duplicar/renomear/aplicar clips -----
  function _okJson(r, erroPadrao) {
    var s = String(r || "");
    if (s.indexOf("OK") !== 0) { throw new Error(s.replace(/^ERRO:?\s?/, "") || erroPadrao); }
    try { return JSON.parse(s.replace(/^OK:?\s?/, "")); } catch (e) { return {}; }
  }
  // ST (26/08): a cópia que o Diretor/música usam nasce SEM vídeo — clone da
  // origem (configs, áudio/música, markers), esvaziado de vídeo, com formato
  // opcional {w,h,fps}. A ideia nunca herda take nenhum (regra do dono).
  // Devolve o recibo do host: {id, nome, origemId, origemNome, videoRemovidos,
  // formato:{antes,depois,mudou,aviso}, aberta, ativaId, ativaNome}.
  var devSeqClips = {};
  function duplicarSeq(seqId, novoNome, formato) {
    var fmt = formato || {};
    var w = String(Number(fmt.w) > 0 ? Number(fmt.w) : ""), h = String(Number(fmt.h) > 0 ? Number(fmt.h) : "");
    var fps = String(Number(fmt.fps) > 0 ? Number(fmt.fps) : "");
    if (!isCEP) {
      var seqsDev = sequenciasDev(), origemDev = null, i;
      for (i = 0; i < seqsDev.length; i++) { if (seqsDev[i].id === String(seqId || "")) { origemDev = seqsDev[i]; break; } }
      var novaDev = { nome: novoNome, id: "s" + devProximoSeqId++ };
      seqsDev.push(novaDev);
      devSeqClips[novaDev.id] = 0;
      devSequenciaAtiva = novaDev.nome;
      return Promise.resolve({ id: novaDev.id, nome: novoNome, origemId: String(seqId || ""),
        origemNome: origemDev ? origemDev.nome : "", videoRemovidos: origemDev ? (devSeqClips[origemDev.id] || 0) : 0,
        formato: { antes: { w: 1920, h: 1080, fps: 29.97 },
          depois: { w: Number(fmt.w) || 1920, h: Number(fmt.h) || 1080, fps: Number(fmt.fps) || 29.97 },
          mudou: !!(w || h || fps), aviso: "" },
        aberta: true, ativaId: novaDev.id, ativaNome: novoNome });
    }
    // rota (26/08): "" = clone; "vazia" = sequência nova com formato + música/markers copiados;
    // "auto" = clone e, se o fps não pegar, vazia. Quem decide é sequencia-trabalho.js (probe do fps).
    return evalJsx("criarSequenciaDeTrabalho", [String(seqId || ""), String(novoNome || ""), w, h, fps, String(fmt.rota || "")],
      cfg.JSX + "/criar_sequencia.jsx", 180000)
      .then(function (r) { return _okJson(r, "não consegui criar a sequência de trabalho"); });
  }
  // foto leve de UMA sequência (identidade, formato, contagens) — é como o
  // painel sabe se uma ST ainda está vazia de vídeo antes de reutilizá-la
  function inspecionarSeq(seqId) {
    if (!isCEP) {
      var seqsDev2 = sequenciasDev(), achou = null, j;
      for (j = 0; j < seqsDev2.length; j++) { if (seqsDev2[j].id === String(seqId || "")) { achou = seqsDev2[j]; break; } }
      if (!achou) { return Promise.reject(new Error("não achei a sequência id " + String(seqId || ""))); }
      var nV = devSeqClips.hasOwnProperty(achou.id) ? devSeqClips[achou.id] :
        (/DECUPADO|BRUTOS/i.test(achou.nome) ? 19 : 0);
      return Promise.resolve({ id: achou.id, nome: achou.nome, w: 1920, h: 1080, fps: 29.97,
        clipsVideo: nV, clipsAudio: nV ? nV + 1 : 0, markers: 0, trilhasVideo: 3, trilhasAudio: 4,
        decupagem: /DECUPADO/i.test(achou.nome) && !/\[IDEIA/i.test(achou.nome) });
    }
    return evalJsx("criarInspecionarSequencia", [String(seqId || "")], cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) { return _okJson(r, "não consegui ler a sequência"); });
  }
  function renomearSeq(seqId, novoNome) {
    if (!isCEP) { return Promise.resolve({ id: String(seqId || ""), nome: novoNome }); }
    return evalJsx("criarRenomearSequencia", [String(seqId || ""), String(novoNome || "")],
      cfg.JSX + "/criar_sequencia.jsx")
      .then(function (r) { return _okJson(r, "não consegui renomear"); });
  }
  // aplica um RASCUNHO_x_clips.json na sequência (overwrite em lote, só vídeo)
  // O host recusa em bloco quando faltam mídias no projeto e manda o DETALHE
  // (quais, quantas) junto — o painel usa isso pra oferecer a importação em vez
  // de só reclamar. Guardamos o detalhe no erro; a mensagem continua a mesma.
  function aplicarClips(seqId, seqNome, clipsPath) {
    if (!isCEP) {
      devSeqClips[String(seqId || "")] = (devSeqClips[String(seqId || "")] || 0) + 12;   // a ideia entrou (dublê)
      return Promise.resolve({ ok: 12, falhas: 0, total: 12, dev: true });
    }
    return evalJsx("criarAplicarClips",
      [String(seqId || ""), String(seqNome || ""), String(clipsPath || "").replace(/\\/g, "/")],
      cfg.JSX + "/criar_sequencia.jsx", 300000)
      .then(function (r) {
        var s = String(r || "");
        if (s.indexOf("OK") === 0) { return _okJson(r, "não consegui montar na sequência"); }
        var erro = new Error(s.replace(/^ERRO:?\s?/, "") || "não consegui montar na sequência");
        var chave = s.indexOf("{");
        if (chave >= 0) {
          try { erro.detalhe = JSON.parse(s.slice(chave)); } catch (eD) {}
        }
        throw erro;
      });
  }
  // importa pro projeto as mídias que o plano precisa e o projeto não tem
  function importarMidiasDoPlano(clipsPath) {
    if (!isCEP) { return Promise.resolve({ importados: 0, restam: 0, offline: [], dev: true }); }
    var dados = null;
    try { dados = JSON.parse(fs.readFileSync(String(clipsPath || ""), "utf8")); }
    catch (e) { return Promise.reject(new Error("não consegui ler as mídias do plano")); }
    return prepararMidias((dados && dados.clips) || []);
  }

  // Entrada unica para qualquer ferramenta que leva takes ao Premiere.
  // Primeiro garante os originais no Projeto; depois cria o vinculo nativo
  // original<->proxy. A timeline so deve ser alterada depois desta promessa.
  function prepararMidias(itens) {
    itens = itens instanceof Array ? itens : [];
    var clips = [], vistos = {};
    for (var i = 0; i < itens.length; i++) {
      var item = itens[i] || {};
      var orig = String(item.original || item.orig || item.path || "").replace(/\\/g, "/");
      if (!orig) { continue; }
      var chave = env.isMac ? orig : orig.toLowerCase();
      if (vistos[chave]) { continue; }
      vistos[chave] = true;
      clips.push({ orig: orig, proxy: item.proxy || item._proxy || null });
    }
    if (!clips.length) {
      return Promise.resolve({ importados: 0, restam: 0, offline: [],
        proxies: { anexados: 0, jaTinha: 0, tentativas: 0, faltando: [], erro: "" } });
    }
    if (!isCEP) {
      return Promise.resolve({ importados: clips.length, restam: 0, offline: [], dev: true,
        proxies: { anexados: clips.length, jaTinha: 0, tentativas: clips.length,
          faltando: [], erro: "" } });
    }
    var clipsPath = gravarTmp("midias_preparar.json", JSON.stringify({ clips: clips }));
    var originais = clips.map(function (clip) { return clip.orig; });
    return evalJsx("midiaPrepararCaminhos", [JSON.stringify(originais)],
      cfg.JSX + "/midia.jsx", 300000).then(function (raw) {
        var info = _okJson(raw, "não consegui conferir as mídias que faltam");
        return anexarProxiesDoPlano(clipsPath).then(function (px) {
          info.proxies = px;
          return info;
        });
      });
  }

  // ----- ponte de eventos do host: CSXSEvent "com.vibe.proxy" -----
  // os callbacks do AME rodam no engine JSX (não no painel); o jsx empurra um
  // CSXSEvent que o __adobe_cep__ entrega aqui. Registramos o listener UMA vez e
  // fazemos fan-out pros interessados (spike, motor de proxies). Formato do data:
  // "kind|jobID|extra".
  var _proxOuvintes = [];
  var _proxRegistrado = false;
  function _registrarProxEvento() {
    if (_proxRegistrado || !cep || !cep.addEventListener) { return; }
    _proxRegistrado = true;
    try {
      cep.addEventListener("com.vibe.proxy", function (ev) {
        var raw = (ev && ev.data != null) ? String(ev.data) : "";
        var partes = raw.split("|");
        var msg = { kind: partes[0] || "", jobID: partes[1] || "", extra: partes.slice(2).join("|") };
        for (var i = 0; i < _proxOuvintes.length; i++) { try { _proxOuvintes[i](msg); } catch (e) {} }
      });
    } catch (e) { _proxRegistrado = false; }
  }
  // registra um ouvinte de eventos de proxy; devolve função de cancelamento.
  function proxAoEvento(fn) {
    if (typeof fn !== "function") { return function () {}; }
    _registrarProxEvento();
    _proxOuvintes.push(fn);
    return function () { var ix = _proxOuvintes.indexOf(fn); if (ix >= 0) { _proxOuvintes.splice(ix, 1); } };
  }

  // ----- motor de proxies (AME nativo): varrer / gerar / estado -----
  // proxies.jsx enfileira jobs no Media Encoder e anexa cada proxy no complete.
  // A conclusão chega por eventos (proxAoEvento); proxEstado é a rede de polling.
  // No dev (sem Premiere), um simulador de fila dispara os eventos por timer.
  var _mockProx = { pendentes: 0, prontos: 0, erros: [], enfileirados: 0 };
  function _dispatchProxDev(msg) { for (var i = 0; i < _proxOuvintes.length; i++) { try { _proxOuvintes[i](msg); } catch (e) {} } }

  function proxVarrer(binNodeId, forcar) {
    if (!isCEP) {
      return Promise.resolve({ total: 7, semProxy: 5, comProxy: 1, naoPode: 1,
        itens: [{ nome: "C1.MP4", mediaPath: "F:/b/C1.MP4" }, { nome: "C2.MP4", mediaPath: "F:/b/C2.MP4" },
          { nome: "C3.MP4", mediaPath: "F:/b/C3.MP4" }, { nome: "C4.MP4", mediaPath: "F:/b/C4.MP4" },
          { nome: "C5.MP4", mediaPath: "F:/b/C5.MP4" }] });
    }
    // Bins grandes passam facilmente do watchdog geral de 20 s: cada item consulta
    // as APIs de mídia e proxy do host. Continua sendo só leitura, com o mesmo teto
    // já usado pelas outras rotas de inspeção/anexação de proxies.
    return evalJsx("proxVarrerBin", [String(binNodeId || ""), forcar ? "1" : "0"],
      cfg.JSX + "/proxies.jsx", 120000).then(jsonDe);
  }
  function proxGerar(binNodeId, presetPath, destino) {
    if (!isCEP) {
      if (!presetPath) { return Promise.resolve({ enfileirados: 0, pulados: 0, jaTem: 0, semPreset: true }); }
      var n = 5;
      _mockProx = { pendentes: n, prontos: 0, erros: [], enfileirados: n };
      for (var i = 0; i < n; i++) {
        (function (k) {
          setTimeout(function () {
            if (_mockProx.pendentes > 0) { _mockProx.pendentes--; }
            _mockProx.prontos++;
            _dispatchProxDev({ kind: "complete", jobID: "mock" + k, extra: "nome=C" + (k + 1) + ".MP4 attach=1 hasProxy=1" });
          }, 200 * (k + 1));
        })(i);
      }
      return Promise.resolve({ enfileirados: n, pulados: 0, jaTem: 2 });
    }
    // timeout longo: o launchEncoder() com AME frio pode passar fácil de 30s —
    // não é hang, é o AME subindo; com 30s o watchdog acusava falha com o lote
    // já enfileirado (o usuário via erro e os proxies chegavam mesmo assim).
    return evalJsx("proxGerar", [String(binNodeId || ""), String(presetPath || ""), String(destino || "")], null, 120000).then(jsonDe);
  }
  function proxEstado() {
    if (!isCEP) { return Promise.resolve(_mockProx); }
    return evalJsx("proxEstado", []).then(jsonDe);
  }
  function proxPresets() {
    if (!isCEP) {
      return Promise.resolve({ total: 12, dirs: ["C:/Program Files/Adobe/.../systempresets"],
        candidatos: [{ nome: "QuickTime ProRes Proxy.epr", path: "C:/preset/QuickTime ProRes Proxy.epr", proxyish: true },
          { nome: "H.264 Low Resolution Proxy.epr", path: "C:/preset/H264 Low Proxy.epr", proxyish: true }] });
    }
    return evalJsx("proxPresetsSugeridos", []).then(jsonDe);
  }
  // anexa proxies que JÁ existem no disco (<dir>/Proxies/<base>_Proxy.*).
  // Proxy é vínculo por projeto: em projeto novo, os arquivos na pasta não
  // contam até o attach — isso faz o attach em lote, sem Media Encoder.
  function proxAnexar(binNodeId) {
    if (!isCEP) {
      return Promise.resolve({ anexados: 3, jaTinha: 1, semArquivo: 1, falhou: 0,
        exemplos: ["C1.MP4 -> F:/b/Proxies/C1_Proxy.mov"] });
    }
    return evalJsx("proxAnexarExistentes", [String(binNodeId || "")], cfg.JSX + "/proxies.jsx", 120000).then(jsonDe);
  }
  // diagnóstico: estado CRU das APIs de proxy por item da bin — pra quando o
  // painel diz "sem proxy" mas o usuário jura que anexou (ver jsx/_debug_proxy.jsx).
  // Proxy no Premiere é POR ITEM do painel Projeto, não por arquivo: cópia do
  // mesmo clipe em outra bin NÃO herda o proxy anexado na original.
  function proxDiagnostico(binNodeId) {
    if (!isCEP) {
      return Promise.resolve({ bin: "MOCK", videos: 3, semProxy: 1, itens: [
        { nome: "C1.MP4", tipo: "1", filtro: "video", media: "F:/b/C1.MP4", hasProxy: "false", proxyPath_tipo: "number", proxyPath: "0", ppEqMedia: false, canProxy: "true", coletor: "(sem proxy)" },
        { nome: "C2.MP4", tipo: "1", filtro: "video", media: "F:/b/C2.MP4", hasProxy: "true", proxyPath_tipo: "string", proxyPath: "F:/b/Proxies/C2_Proxy.mp4", ppEqMedia: false, canProxy: "true", coletor: "F:/b/Proxies/C2_Proxy.mp4" },
        // caso H1: toggle de proxies fez getMediaPath() devolver o próprio proxy
        { nome: "C3.MP4", tipo: "1", filtro: "video", media: "F:/b/Proxies/C3_Proxy.mp4", hasProxy: "true", proxyPath_tipo: "string", proxyPath: "F:/b/Proxies/C3_Proxy.mp4", ppEqMedia: true, canProxy: "true", coletor: "F:/b/Proxies/C3_Proxy.mp4" },
        // caso H3: arquivo de proxy importado na bin — o coletor agora ignora
        { nome: "C2_Proxy.mp4", tipo: "1", filtro: "arquivo-de-proxy", media: "F:/b/Proxies/C2_Proxy.mp4", hasProxy: "false", proxyPath_tipo: "number", proxyPath: "0", ppEqMedia: false, canProxy: "true", coletor: "(sem proxy)" }] });
    }
    var dp = tmp("debug_proxy.json");
    return evalJsx("debugProxiesDaBin", [String(binNodeId || ""), dp.replace(/\\/g, "/")],
      cfg.JSX + "/_debug_proxy.jsx", 120000)
      .then(function (r) {
        if (!r || String(r).indexOf("OK") !== 0) { throw new Error(String(r || "diagnóstico falhou")); }
        return JSON.parse(fs.readFileSync(dp, "utf8"));
      });
  }
  var proxies = { varrer: proxVarrer, gerar: proxGerar, estado: proxEstado, presets: proxPresets, aoEvento: proxAoEvento, diagnostico: proxDiagnostico, anexarExistentes: proxAnexar };

  // ----- proxies: fluxo nativo LEGADO (só instrução; substituído pelo motor acima) -----
  function dispararProxies() {
    if (!isCEP) {
      return Promise.resolve({ via: "instrucao", n: 55,
        msg: "No Premiere: selecione os clipes no painel Projeto e use Arquivo > Criar Proxies." });
    }
    return evalJsx("dispararProxiesNativos", []).then(function (r) {
      try { return jsonDe(r); } catch (e) {
        return { via: "instrucao", n: 0,
          msg: "Selecione os clipes no painel Projeto e use Arquivo > Criar Proxies." };
      }
    });
  }

  // todos os manifestos de MOVIMENTO numa pasta: o legado DECUPADO_OURO e os
  // acervos nomeados. Ordem estável (legado primeiro) pra adoção ser determinística.
  // Sem isto, procurar só o nome fixo faria a adoção/cópia de um projeto com três
  // acervos achar UM só — os outros dois ficariam pra trás (perda de trabalho).
  function manifestosDeMovimento(dir) {
    var out = [];
    try {
      if (fs.existsSync(join(dir, "DECUPADO_OURO_manifest.json"))) {
        out.push("DECUPADO_OURO_manifest.json");
      }
      var todos = fs.readdirSync(dir);
      todos.sort();
      for (var i = 0; i < todos.length; i++) {
        if (/^ACERVO_.+_manifest\.json$/i.test(todos[i])) { out.push(todos[i]); }
      }
    } catch (e) {}
    return out;
  }

  // "ACERVO_formatura-exemplo_manifest.json" -> "formatura-exemplo"
  // (o nome de exibição vive no vibe_projeto.json; na adoção o slug é o que temos)
  function nomeDeArquivoAcervo(arq) {
    return String(arq).replace(/^ACERVO_/i, "").replace(/_manifest\.json$/i, "");
  }

  // nome de EXIBIÇÃO do acervo, lido de dentro do próprio manifesto (o
  // decupar_pipeline grava `acervo_nome` lá). O mapa mem.acervos é
  // {nome de exibição: arquivo} — ver brain/acervos.py.
  // Chavear pelo slug racharia o acervo: numa decupagem seguinte em "Formatura
  // Exemplo" o pipeline não acharia a chave "formatura-exemplo", veria o
  // arquivo já ocupado e abriria um ACERVO_..._02 paralelo — takes do MESMO
  // evento em dois acervos. O slug só entra pra manifesto legado, sem o campo.
  function nomeDeExibicaoAcervo(dir, arq) {
    try {
      var dado = JSON.parse(fs.readFileSync(join(dir, arq), "utf8"));
      if (dado && dado.acervo_nome && String(dado.acervo_nome).trim()) {
        return String(dado.acervo_nome).trim();
      }
    } catch (e) {}
    return nomeDeArquivoAcervo(arq);
  }

  // Compara CONTEÚDO, não decoração — mesmo espírito de _norm_caminho()
  // (brain/acervos.py:273): barra/caixa não distinguem arquivo, e NFC vs NFD
  // (macOS cola NFD) não pode fazer o mesmo manifesto parecer dois.
  function _normCaminhoComparacao(p) {
    return _norm(p).normalize("NFC").toLowerCase();
  }
  // registra no mapa da RAIZ (mem.acervos, FORA de decupagens — que é normalizado
  // em laço com str(v) por dois consumidores e destruiria um dict) os acervos
  // nomeados que vieram junto. Nunca sobrescreve um nome de exibição já gravado.
  function registrarAcervosAdotados(mem, dir, lista) {
    for (var i = 0; i < lista.length; i++) {
      if (!/^ACERVO_/i.test(lista[i])) { continue; }
      if (!mem.acervos || typeof mem.acervos !== "object") { mem.acervos = {}; }
      var jaTem = false, chaveNova = _normCaminhoComparacao(lista[i]);
      for (var k in mem.acervos) {
        if (_normCaminhoComparacao(mem.acervos[k]) === chaveNova) { jaTem = true; break; }
      }
      if (!jaTem) { mem.acervos[nomeDeExibicaoAcervo(dir, lista[i])] = lista[i]; }
    }
    return mem;
  }

  // ================= BIBLIOTECA DE ACERVOS =================
  // Decupagem pronta guardada FORA do projeto, pra ser referenciada por qualquer
  // projeto futuro sem redecupar. O projeto guarda o caminho absoluto do
  // manifesto em mem.acervos; a mídia bruta NUNCA entra aqui.
  //
  // Por que Documentos e não a pasta da extensão (o pedido literal foi "na pasta
  // do plugin"): %APPDATA%\Adobe\CEP\extensions\ID CEP legado é DESCARTÁVEL por
  // construção — é o alvo da sincronização e some numa reinstalação. Guardar a
  // biblioteca lá perderia exatamente o que a feature existe pra preservar.
  // A raiz é GLOBAL, não por projeto — pedido explícito do editor (20/jul):
  // "a lista de decupagens não é global? quero que ele sempre leia da pasta padrão".
  // Guardar no vibe_projeto.json (que é POR PROJETO) faria cada projeto ter a sua
  // biblioteca: você aponta o HD externo num projeto e o próximo volta pro padrão
  // sem avisar, com a lista aparecendo vazia. A biblioteca é uma só por máquina.
  var BIB_RAIZ_CHAVE = "vibe.biblioteca.raiz";

  function bibliotecaRaizPadrao() {
    var home = "";
    try { if (env.os && env.os.homedir) { home = env.os.homedir(); } } catch (e) {}
    return home ? join(home, "Documents", "DECUPA.VIDEO Acervos") : join(TMP, "DECUPA.VIDEO Acervos");
  }

  // rebranding VIBE -> DECUPA.VIDEO (08/2026): quem instalou antes do
  // rebranding tem a biblioteca de verdade em "Documents/VIBE Acervos" — o
  // nome novo (acima) nunca existiu na máquina dele. Achado ao vivo (bateria
  // R6-02): "Trazer acervo…" dava "não consegui abrir a sua biblioteca" numa
  // pasta que nunca existiu, enquanto a pasta antiga (com acervos de
  // verdade dentro) ficava ignorada. Nome antigo só entra como FALLBACK de
  // leitura — nunca escrita nova, e sem mover/renomear nada no disco (fix é
  // compatibilidade, não migração física de arquivo do usuário).
  function bibliotecaRaizLegada() {
    var home = "";
    try { if (env.os && env.os.homedir) { home = env.os.homedir(); } } catch (e) {}
    return home ? join(home, "Documents", "VIBE Acervos") : join(TMP, "VIBE Acervos");
  }

  function _pastaAcessivel(caminho) {
    try { return !!(fs && caminho && fs.existsSync(caminho) && fs.statSync(caminho).isDirectory()); }
    catch (e) { return false; }
  }

  function bibliotecaRaiz() {
    var custom = "";
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem) {
        custom = String(localStorage.getItem(BIB_RAIZ_CHAVE) || "");
      }
    } catch (e) {}
    custom = custom.replace(/^\s+|\s+$/g, "");
    if (custom) {
      var n = _norm(custom);
      // 'E:\\' normaliza pra 'E:' (o _norm apara TODA barra final), mas no Windows
      // 'E:' NÃO é a raiz da unidade — é o diretório ATUAL do processo naquele
      // drive, e guardarNaBiblioteca copiaria o acervo pro cwd do E:. Devolve a
      // barra da unidade de volta.
      if (/^[A-Za-z]:$/.test(n)) { n += "/"; }
      return n;
    }
    var padrao = bibliotecaRaizPadrao();
    if (!_pastaAcessivel(padrao)) {
      var legada = bibliotecaRaizLegada();
      if (_pastaAcessivel(legada)) { return legada; }
    }
    return padrao;
  }
  // pra UI mostrar um aviso leigo (não-erro) quando está lendo do nome antigo.
  function bibliotecaEhLegada() {
    return _pastaAcessivel(bibliotecaRaizLegada()) && !_pastaAcessivel(bibliotecaRaizPadrao());
  }

  // troca a pasta da biblioteca pra TODOS os projetos. Vazio volta pro padrão.
  function definirBibliotecaRaiz(caminho) {
    var p = String(caminho || "").replace(/^\s+|\s+$/g, "");
    try {
      if (typeof localStorage !== "undefined" && localStorage.setItem) {
        if (p) { localStorage.setItem(BIB_RAIZ_CHAVE, p); }
        else { localStorage.removeItem(BIB_RAIZ_CHAVE); }
      }
    } catch (e) {}
    return bibliotecaRaiz();
  }

  // Duas pastas da biblioteca contam como o MESMO acervo: nome de exibição
  // igual (comparando por CONTEÚDO — NFC + casefold, não pelos bytes) OU
  // assinatura de conteúdo igual. Correção A do bug de takes duplicados no
  // acervo: versões pré-26c2cf0 criavam uma pasta NFC e outra NFD pro mesmo
  // evento (brain/biblioteca.py:pasta_segura normaliza a ESCRITA desde então,
  // mas o par duplicado que já está no disco continua lá).
  function _chaveNomeBiblioteca(nome) {
    return String(nome || "").normalize("NFC").toLowerCase();
  }
  // A assinatura NÃO pode usar o `src` cru: é um código CURTO por cartão
  // ("P1", "C0001") que se REPETE entre eventos genuinamente diferentes
  // (câmeras diferentes, cartão formatado de novo — e a fixture real de
  // teste com 200 acervos usa o mesmo "a" em todos). Só o CAMINHO ORIGINAL
  // resolvido via `originais` identifica o arquivo de verdade; sem pelo menos
  // um `src` resolvível, a assinatura é `null` — sinal fraco demais pra
  // fundir sozinho, e o nome de exibição continua decidindo.
  function _assinaturaConteudoBiblioteca(m) {
    if (!m || typeof m !== "object") { return null; }
    var origMap = m.originais || {}, caminhos = [];
    (m.takes || []).concat(m.lixo || []).forEach(function (t) {
      var p = t && origMap[t.src];
      if (p) { caminhos.push(String(p).replace(/\\/g, "/").toLowerCase()); }
    });
    if (!caminhos.length) { return null; }
    caminhos.sort();
    return (m.takes || []).length + "|" + (m.lixo || []).length + "|" + caminhos.join(",");
  }
  // Union-find simples: agrupa pelos DOIS critérios (nome OU assinatura), a
  // canônica de cada grupo é a mais recente (`atualizado`), e as demais somem
  // da lista com aviso no log — nunca em silêncio.
  function _agruparDuplicatasBiblioteca(brutos) {
    var n = brutos.length, pai = [], i, k;
    for (i = 0; i < n; i++) { pai[i] = i; }
    function achar(x) { while (pai[x] !== x) { x = pai[x] = pai[pai[x]]; } return x; }
    function unir(a, b) { a = achar(a); b = achar(b); if (a !== b) { pai[b] = a; } }
    for (i = 0; i < n; i++) {
      for (k = i + 1; k < n; k++) {
        if (brutos[i]._chaveNome && brutos[i]._chaveNome === brutos[k]._chaveNome) { unir(i, k); continue; }
        if (brutos[i]._assinatura && brutos[i]._assinatura === brutos[k]._assinatura) { unir(i, k); }
      }
    }
    var grupos = {};
    for (i = 0; i < n; i++) {
      var r = achar(i);
      if (!grupos[r]) { grupos[r] = []; }
      grupos[r].push(brutos[i]);
    }
    var out = [];
    Object.keys(grupos).forEach(function (chaveGrupo) {
      var itens = grupos[chaveGrupo];
      if (itens.length === 1) { out.push(itens[0]); return; }
      itens.sort(function (a, b) { return b.atualizado - a.atualizado; });   // mais recente primeiro
      out.push(itens[0]);
      for (var idx = 1; idx < itens.length; idx++) {
        try {
          console.warn("DECUPA.VIDEO: acervo duplicado na biblioteca — \"" + itens[0].nome +
            "\" tem mais de uma pasta (" + itens[idx].pasta + "); mantive a mais recente (" +
            itens[0].pasta + ").");
        } catch (eW) {}
      }
    });
    return out.map(function (info) {
      return { nome: info.nome, manifesto: info.manifesto, pasta: info.pasta,
        takes: info.takes, lixo: info.lixo, atualizado: info.atualizado, ilegivel: info.ilegivel };
    });
  }

  // uma pasta por acervo, com um ACERVO_*_manifest.json dentro. Reusa o varredor
  // e o leitor de nome de exibição: a regra do que é um acervo válido mora num
  // lugar só. Manifesto ilegível entra na lista com contagem zero — sumir da
  // lista em silêncio seria pior que aparecer com aviso.
  function listarBiblioteca() {
    var raiz = bibliotecaRaiz(), brutos = [], subs = [];
    if (!fs) { return brutos; }
    try { subs = fs.readdirSync(raiz); } catch (e) { return brutos; }
    subs.sort();
    for (var i = 0; i < subs.length; i++) {
      var dir = join(raiz, subs[i]), ehDir = false;
      try { ehDir = fs.statSync(dir).isDirectory(); } catch (eSt) { continue; }
      if (!ehDir) { continue; }
      var mans = manifestosDeMovimento(dir);
      for (var j = 0; j < mans.length; j++) {
        if (!/^ACERVO_/i.test(mans[j])) { continue; }   // legado solto não é acervo de biblioteca
        var caminho = join(dir, mans[j]);
        // UMA leitura por acervo: o nome de exibição, os takes e o lixo saem do
        // MESMO parse. Antes, nomeDeExibicaoAcervo abria e parseava o arquivo só
        // pro `acervo_nome`, e o laço abria de novo pro resto — 2 leituras por
        // acervo, ~100 MB e 100 JSON.parse a cada render da aba Takes com 50
        // acervos de 1 MB. (nomeDeExibicaoAcervo segue pra registrarAcervosAdotados.)
        var info = { nome: nomeDeArquivoAcervo(mans[j]), manifesto: caminho,
          pasta: dir, takes: 0, lixo: 0, atualizado: 0, ilegivel: false };
        try {
          var m = JSON.parse(fs.readFileSync(caminho, "utf8"));
          if (m && m.acervo_nome && String(m.acervo_nome).trim()) {
            info.nome = String(m.acervo_nome).trim();
          }
          info.takes = (m.takes || []).length;
          info.lixo = (m.lixo || []).length;
          info._assinatura = _assinaturaConteudoBiblioteca(m);
        } catch (eM) { info.ilegivel = true; }   // JSON quebrado != acervo com 0 takes
        try { info.atualizado = fs.statSync(caminho).mtime.getTime(); } catch (eS) {}
        info._chaveNome = _chaveNomeBiblioteca(info.nome);
        brutos.push(info);
      }
    }
    return _agruparDuplicatasBiblioteca(brutos);
  }

  // "vazia" e "disco desconectado" são coisas DIFERENTES pro editor: a primeira
  // pede que ele guarde um acervo, a segunda que ele ligue o HD.
  function bibliotecaEstado() {
    if (!isCEP) {
      return { raiz: "C:/DECUPA-DEMO/DECUPA.VIDEO Acervos", acessivel: true, acervos: [
        { nome: "EVENTO DEMO", manifesto: "C:/DECUPA-DEMO/DECUPA.VIDEO Acervos/EVENTO DEMO/ACERVO_evento-demo_manifest.json",
          pasta: "C:/DECUPA-DEMO/DECUPA.VIDEO Acervos/EVENTO DEMO", takes: 567, lixo: 313, atualizado: 0 }] };
    }
    var raiz = bibliotecaRaiz(), acessivel = false;
    // isDirectory, não só existsSync: apontar a raiz pra um ARQUIVO (o seletor de
    // pasta do CEP devolve arquivo em vários casos) dava acessivel=true + lista
    // vazia, e a UI traduzia isso como "biblioteca vazia, use Guardar". Um
    // arquivo NUNCA é biblioteca acessível.
    try { acessivel = !!(fs && fs.existsSync(raiz) && fs.statSync(raiz).isDirectory()); } catch (e) {}
    return { raiz: raiz, acessivel: acessivel, legado: acessivel && bibliotecaEhLegada(),
      acervos: acessivel ? listarBiblioteca() : [] };
  }

  // importa um acervo da biblioteca para o projeto atual.
  // REFERÊNCIA, não cópia: o projeto guarda o caminho absoluto do manifesto
  // (acervos._valor_caminho mantém o caminho inteiro quando ele mora fora da
  // pasta de trabalho, e acervos.resolver aceita absoluto). Reclassificar depois
  // melhora o acervo pra TODOS os vídeos futuros — é a consequência desejada.
  //
  // As chamadas passam por VIBE.ponte de propósito: são os pontos que o teste
  // substitui (importar XML e gravar memória mexem no Premiere e no disco).
  function importarAcervo(manifestoAbs, opts) {
    opts = opts || {};
    manifestoAbs = _norm(manifestoAbs);
    var man = null;
    try { man = JSON.parse(fs.readFileSync(manifestoAbs, "utf8")); }
    catch (e) {
      // "não abri a pasta" (HD desligado) e "abri e o JSON quebrou" são coisas
      // diferentes: culpar o HD por um arquivo que o painel acabou de listar
      // manda o editor conferir o cabo errado.
      var existe = false;
      try { existe = fs.existsSync(manifestoAbs); } catch (eEx) {}
      return Promise.reject(new Error(existe
        ? "Esse acervo está corrompido — o arquivo dele não é um manifesto válido. Refaça o acervo."
        : "Não consegui ler esse acervo — confira se o HD da biblioteca está ligado."));
    }
    var dir = env.dirname(manifestoAbs), arq = manifestoAbs.split("/").pop();
    var nome = (man.acervo_nome && String(man.acervo_nome).trim()) || nomeDeArquivoAcervo(arq);
    // colisão de nome de EXIBIÇÃO: o mapa é {nome: caminho}, então duas pastas
    // DIFERENTES da biblioteca com o mesmo acervo_nome (guardar "EVENTO DEMO" 2x em
    // HDs diferentes, ou juntar duas bibliotecas) se sobrescreviam — o primeiro
    // sumia do mapa sem aviso e o painel dizia "trouxe 2". Desambigua a chave
    // quando o nome já aponta pra OUTRO arquivo; reimportar o MESMO (mesmo
    // caminho) não desambigua, continua idempotente.
    var mapaAtual = {};
    try { mapaAtual = (VIBE.ponte.lerMemoria() || {}).acervos || {}; } catch (eMap) {}
    var k = 2;
    while (mapaAtual[nome] && _norm(mapaAtual[nome]) !== manifestoAbs) {
      nome = ((man.acervo_nome && String(man.acervo_nome).trim()) || nomeDeArquivoAcervo(arq)) + " (" + k + ")";
      k++;
    }
    // capturado AGORA, antes de salvarMemoria registrar este acervo: senão o
    // próprio registro faria toda importação parecer repetida (no teste,
    // lerMemoria devolve a referência viva do mapa; em produção é um snapshot).
    var jaNesteProjeto = mapaAtual[nome] && _norm(mapaAtual[nome]) === manifestoAbs;
    // rótulo da BIN no Premiere: / \ : (que o editor consegue digitar no campo do
    // acervo) fariam uma bin torta que não casa com a pasta. O NOME de exibição
    // continua cru (é dado, e a UI escapa) — só o rótulo da bin é saneado.
    var nomeBin = String(nome).replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "") || "acervo";

    // 1) registra a referência: entra no mapa E vira o acervo ativo (mesma dupla
    // que o decupar_pipeline grava — todo código que lê decupagens.movimento
    // segue funcionando sem saber que a biblioteca existe).
    var patch = { acervos: {}, decupagens: { movimento: manifestoAbs } };
    patch.acervos[nome] = manifestoAbs;
    try { VIBE.ponte.salvarMemoria(patch); }
    catch (eMem) {
      return Promise.reject(new Error("Salve o projeto primeiro — o plugin ancora tudo no projeto salvo."));
    }
    // FALAS (26/08): acervo trazido com fala embutida entra no livro de falas
    // do projeto — uma chamada, guardada: falha aqui nunca derruba a adoção.
    try {
      if (man.anotacoes && man.anotacoes.fala && typeof man.anotacoes.fala === "object" &&
          VIBE.livroFalas && VIBE.livroFalas.publicar) {
        VIBE.livroFalas.publicar({ tipo: "acervo", manifesto: manifestoAbs, acervo: nome, rotulo: nome });
      }
    } catch (eLivro) {}

    // 2) importa o XML: o XMEML carrega <pathurl> absoluto por arquivo, então a
    // mídia entra JÁ LINKADA ao original, sem relink. A bin leva o nome do acervo.
    var xmlPath = manifestoAbs.replace(/_manifest\.json$/i, ".xml");
    var temXml = false;
    try { temXml = fs.existsSync(xmlPath); } catch (eX) {}
    // `jaNesteProjeto` (capturado lá em cima) segura a SEGUNDA importação: o
    // mesmo acervo apontando pro mesmo arquivo já está no projeto, e reimportar
    // empilharia uma sequência na sub-bin do acervo a cada clique (o jsx
    // desambigua com sufixo). A referência já está no mapa; não reimporta.
    // A falha do Premiere aqui NÃO pode virar `null` calado: sem marcador ela
    // fica idêntica a um import bem-sucedido e a UI dispara toast de sucesso com
    // o Premiere vazio — o pior tipo de mentira pro editor. `falhaXml` carrega o
    // motivo em português; vazio quando deu certo (ou quando nem havia .xml).
    // Lazy (spec 24/jul tarde §F1): "Trazer acervo…" NAO materializa nada no
    // Premiere. O XMEML inteiro (importão de N takes) só entra quando o chamador
    // pede explicitamente `opts.materializar` — hoje ninguém pede (o import
    // por-take migrou pro duplo-clique, takes.jsx:takesImportarEAbrirNoSource).
    // O caminho antigo continua aqui, intacto, atrás do flag.
    var pImport = (opts.materializar === true && temXml && !jaNesteProjeto)
      ? VIBE.ponte.importarXml(xmlPath, false, nomeBin).then(
          function (s) { return { seq: s, falhaXml: "" }; },
          function (e) {
            return { seq: null,
              falhaXml: (e && e.message) ? String(e.message) : "o Premiere recusou a sequência" };
          })
      : Promise.resolve({ seq: null, falhaXml: "" });

    return pImport.then(function (imp) {
      // 3) proxy é vínculo POR PROJETO: arquivo no disco não conta até o attach.
      return anexarProxiesDoManifesto(manifestoAbs).then(function (px) {
        return { nome: nome, manifesto: manifestoAbs, pasta: dir, seq: imp.seq,
          takes: (man.takes || []).length, lixo: (man.lixo || []).length,
          semXml: !temXml, falhaXml: imp.falhaXml, xmlPath: temXml ? xmlPath : "",
          proxies: px };
      });
    });
  }

  // "esse nome já está ocupado na biblioteca?" — a pergunta que tem que vir
  // ANTES de guardar. Sem ela, digitar um nome que já existe substituía o acervo
  // inteiro sem avisar (item 1.1 do QA de 20/jul).
  //
  // Quem responde é o brain, pelo mesmo motivo do guardarNaBiblioteca: o alvo
  // depende de slug e de nome de pasta, e o painel NUNCA calcula slug. Uma
  // segunda cópia dessa regra aqui poderia divergir — e divergir significa não
  // perguntar exatamente na hora em que ia substituir.
  //
  // Falha NÃO pode virar "livre": devolver existe=false com o Python quebrado
  // mandaria o painel direto pro refazer, que é o defeito de volta com outra
  // causa. Quem não sabe devolve `incerto` e quem chama pergunta assim mesmo.
  function conferirNaBiblioteca(nome) {
    var args = ["--conferir", "--nome", String(nome), "--raiz", bibliotecaRaiz()];
    // via VIBE.ponte de propósito: é o ponto que o teste substitui (mesma razão
    // do importarAcervo — aqui roda um processo de verdade).
    return VIBE.ponte.rodarPython(cfg.BRAIN + "/biblioteca.py", args, null, {
      mock: { passos: [], resumo: { existe: false, nome: String(nome), takes: 0,
        lixo: 0, ilegivel: false } }
    }).then(function (r) {
      if (!r || !r.resumo) {
        return { existe: null, incerto: true, erro: "a conferência terminou sem resposta" };
      }
      return r.resumo;
    }, function (e) {
      return { existe: null, incerto: true,
        erro: (e && e.message) ? String(e.message) : "não consegui conferir a biblioteca" };
    });
  }

  // guarda um acervo na biblioteca. Roda em Python porque só o brain/acervos.py
  // sabe virar nome de exibição em nome de arquivo (o painel NUNCA calcula slug).
  function guardarNaBiblioteca(pastaOrigem, manifesto, nome, modo, aoProgresso) {
    var args = ["--pasta", String(pastaOrigem), "--manifesto", String(manifesto),
      "--nome", String(nome), "--raiz", bibliotecaRaiz(),
      "--modo", (modo === "somar" ? "somar" : "refazer")];
    return rodarPython(cfg.BRAIN + "/biblioteca.py", args, aoProgresso, {
      mock: { passos: ["Lendo a decupagem…", "Copiando as miniaturas…", "Pronto"],
        resumo: { nome: nome, destino: "C:/DECUPA-DEMO/DECUPA.VIDEO Acervos/" + nome,
          manifesto: "C:/DECUPA-DEMO/DECUPA.VIDEO Acervos/" + nome + "/ACERVO_x_manifest.json",
          takes: 567, lixo: 313, sprites: 880, sprites_faltando: [], pulados: [], substituiu: false } }
    }).then(function (r) {
      if (!r || !r.resumo) {
        throw new Error("A cópia terminou sem resumo — confira o espaço em disco.");
      }
      return r.resumo;
    });
  }

  // Um caminho mora dentro de uma raiz? Comparação canônica (barra normal +
  // minúsculo — o NTFS não liga pra caixa, o painel não pode ligar também).
  // Auto-contida de propósito: o teste extrai e executa só ela.
  function caminhoDentroDe(caminho, raiz) {
    var c = String(caminho || "").replace(/\\/g, "/").toLowerCase();
    var r = String(raiz || "").replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
    if (!c || !r) { return false; }
    return c === r || c.indexOf(r + "/") === 0;
  }

  // "Esse acervo já está guardado?" tem UMA resposta observável: a referência
  // aponta pra dentro da biblioteca. (Decisão do editor 31/jul — fim das duas
  // verdades: guardar REAPONTA o projeto pra cópia da biblioteca.)
  function acervoNaBiblioteca(manifestoAbs) {
    return caminhoDentroDe(manifestoAbs, bibliotecaRaiz());
  }

  // Guarda um acervo que o projeto já referencia (nasceu na pasta de trabalho)
  // e REAPONTA a referência pra cópia guardada — a partir daqui a biblioteca é
  // a única verdade. opts: { modo, ehAtivo (reaponta decupagens.movimento),
  // nomeOriginal (escolheu "outro nome": o alias antigo reaponta junto, senão
  // vira uma linha órfã pro caminho velho), aoProgresso }.
  function guardarAcervoDoProjeto(manifestoAbs, nome, opts) {
    opts = opts || {};
    manifestoAbs = _norm(manifestoAbs);
    var dir = env.dirname(manifestoAbs);
    var arq = manifestoAbs.split("/").pop();
    // via VIBE.ponte de propósito: são os pontos que o teste substitui
    return VIBE.ponte.guardarNaBiblioteca(dir, arq, nome, opts.modo || "refazer",
      opts.aoProgresso).then(function (r) {
        var patch = { acervos: {} };
        patch.acervos[String(nome)] = r.manifesto;
        if (opts.nomeOriginal && String(opts.nomeOriginal) !== String(nome)) {
          patch.acervos[String(opts.nomeOriginal)] = r.manifesto;
        }
        if (opts.ehAtivo) { patch.decupagens = { movimento: r.manifesto }; }
        VIBE.ponte.salvarMemoria(patch);
        return r;
      });
  }

  // ----- migração de _decupar LEGADO (flat, sem subpasta por id) -----
  // Ao abrir um projeto cuja base tem uma decupagem "solta" (vibe_projeto.json +
  // DECUPADO_* direto em _decupar), adota os arquivos POR CÓPIA em <base>/<id>,
  // carimba identidade e importa a sequência — uma vez só (marcador
  // migracoes.flatLegado na memória do id). O flat é SEMENTE somente-leitura:
  // nunca é movido nem apagado — outro projeto da MESMA pasta pode adotar a
  // mesma semente depois (R3, mapa §5.10). Auto só quando NÃO-AMBÍGUO
  // (memória flat sem dono ou com o MESMO id).
  function migrarLegado() {
    if (!isCEP || !fs) { return Promise.resolve(false); }
    var base = baseTrabalho(), id = projeto.id;
    if (!base || !id) { return Promise.resolve(false); }
    var idDir = join(base, id);
    var flatMem = join(base, "vibe_projeto.json");
    var temFlat = false, mp = join(idDir, "vibe_projeto.json");
    // varre TODOS os manifestos de movimento do flat (legado + acervos nomeados)
    var movsFlat = manifestosDeMovimento(base);
    try { temFlat = movsFlat.length > 0 || fs.existsSync(join(base, "DECUPADO_FALA_manifest.json")) || fs.existsSync(flatMem); } catch (e) {}
    if (!temFlat) { return Promise.resolve(false); }
    // já adotado? o marcador na memória do id segura a repetição (o flat fica)
    try {
      if (fs.existsSync(mp)) {
        var memJa = JSON.parse(fs.readFileSync(mp, "utf8"));
        if (memJa && memJa.migracoes && memJa.migracoes.flatLegado) { return Promise.resolve(false); }
      }
    } catch (eJa) {}
    // ambíguo? memória flat com dono DIFERENTE -> não auto-migra (evita roubar de outro projeto)
    try {
      if (fs.existsSync(flatMem)) {
        var mf = JSON.parse(fs.readFileSync(flatMem, "utf8"));
        if (mf.identidade && mf.identidade.id && mf.identidade.id !== id) { return Promise.resolve("ambiguo"); }
      }
    } catch (e) {}
    try { fs.mkdirSync(idDir, { recursive: true }); } catch (e) {}
    // cada manifesto de movimento encontrado entra na lista junto com o .xml dele
    var aCopiar = ["vibe_projeto.json", "DECUPADO_FALA.xml", "DECUPADO_FALA_manifest.json",
      "sprites", "analise"];
    for (var iMov = 0; iMov < movsFlat.length; iMov++) {
      aCopiar.push(movsFlat[iMov]);
      aCopiar.push(String(movsFlat[iMov]).replace(/_manifest\.json$/i, ".xml"));
    }
    aCopiar.forEach(function (nm) {
      var src = join(base, nm), dst = join(idDir, nm);
      // POR CÓPIA: o flat nunca é movido nem apagado (dados do usuário são sagrados)
      try { if (fs.existsSync(src) && !fs.existsSync(dst)) { copiarArvore(src, dst); } } catch (e) {}
    });
    // carimba identidade + marcador da adoção + NORMALIZA os ponteiros de
    // decupagens pra cópia local (a subpasta é auto-contida; um absoluto
    // herdado deixaria a pasta dependente do lugar antigo)
    var mem = {};
    try { if (fs.existsSync(mp)) { mem = JSON.parse(fs.readFileSync(mp, "utf8")); } } catch (e) { mem = {}; }
    mem.decupagens = mem.decupagens || {};
    // o ponteiro do ATIVO é o ÚLTIMO da lista (legado primeiro, acervos em ordem);
    // os nomeados ficam registrados no mapa da raiz pra não sumirem da UI
    var movsDest = manifestosDeMovimento(idDir);
    if (movsDest.length) { mem.decupagens.movimento = movsDest[movsDest.length - 1]; }
    mem = registrarAcervosAdotados(mem, idDir, movsDest);
    try { if (fs.existsSync(join(idDir, "DECUPADO_FALA_manifest.json"))) { mem.decupagens.fala = "DECUPADO_FALA_manifest.json"; } } catch (e) {}
    mem.identidade = mergeDeep(mem.identidade || {}, { id: projeto.id, fonte: projeto.fonte, donoPath: projeto.path, donoNome: projeto.nome });
    mem.migracoes = mergeDeep(mem.migracoes || {}, { flatLegado: { adotadoEm: Date.now() } });
    try { escreverArquivoAtomico(mp, JSON.stringify(mem, null, 1)); } catch (e) {}
    // importa a(s) sequência(s) uma vez
    var imports = [];
    // uma sequência por acervo (senão só o primeiro apareceria no Premiere)
    for (var iImp = 0; iImp < movsDest.length; iImp++) {
      var xmlMov = join(idDir, String(movsDest[iImp]).replace(/_manifest\.json$/i, ".xml"));
      try { if (fs.existsSync(xmlMov)) { imports.push(importarXml(xmlMov)); } } catch (e) {}
    }
    try { if (fs.existsSync(join(idDir, "DECUPADO_FALA.xml"))) { imports.push(importarXml(join(idDir, "DECUPADO_FALA.xml"))); } } catch (e) {}
    return Promise.all(imports.map(function (p) { return p.then(function (n) { return n; }, function () { return null; }); }))
      .then(function () { return "migrado"; });
  }

  // ----- importar XML da decupagem numa bin dedicada + nome único -----
  // resolve com o NOME FINAL da sequência (ex.: "DECUPADO_OURO_02"). Timeout longo:
  // importar um FCP-XML de projeto grande passa fácil de 20s (não é hang, é lento).
  // ativar=true abre a sequência importada (decupagem interativa); default false
  // (migração/adoção no boot não roubam o foco do usuário).
  // nomeBin: rótulo da sub-bin dentro da DECUPAGEM. Vazio (o caso da decupagem
  // normal) cai no dia de hoje, como sempre foi; a importação de acervo manda o
  // nome do acervo pra não empilhar tudo na pasta do dia.
  // O plano nativo mora ao lado do XML, com o mesmo prefixo: DECUPADO_OURO.xml ->
  // DECUPADO_OURO_plano.json. Quem grava é brain/decupar_pipeline._gravar_entrega,
  // da MESMA projeção que gera o XMEML. Entrega antiga (ou XML regerado por outro
  // caminho) não tem plano — e aí a rota XMEML continua valendo.
  function planoDoXml(xml) {
    if (!fs) { return ""; }
    var alvo = String(xml || "").replace(/\\/g, "/").replace(/\.xml$/i, "") + "_plano.json";
    try { return fs.existsSync(alvo) ? alvo : ""; } catch (e) { return ""; }
  }

  function importarXml(xml, ativar, nomeBin) {
    if (!isCEP) { return Promise.resolve("DECUPADO_OURO_01"); }
    var ativarStr = ativar ? "1" : "0", rotulo = String(nomeBin || "");
    var alvoXml = String(xml).replace(/\\/g, "/");
    function nomeDe(r, oQue) {
      var s = (r == null) ? "" : String(r);
      if (s.indexOf("OK") !== 0) { throw new Error(s || oQue); }
      return s.replace(/^OK:?\s?/, "").trim();
    }
    function rotaXmeml() {
      return evalJsx("importarDecupado", [alvoXml, ativarStr, rotulo],
        cfg.JSX + "/coletar.jsx", 300000)
        .then(function (r) { return nomeDe(r, "falha ao importar a decupagem"); });
    }
    // ROTA NATIVA primeiro: monta o decupado reaproveitando os masters que o
    // projeto do editor já tem (subclipe em cima deles), em vez de re-importar o
    // XMEML e mandar o Premiere consolidar duplicatas depois — o import sempre
    // recria a mídia do XML (medido ao vivo 327 -> 302 itens).
    // Qualquer falha dela CAI na rota XMEML: o editor nunca fica sem decupado por
    // causa de um plano ausente, velho ou de um host que recuse createSubClip.
    var plano = planoDoXml(alvoXml);
    if (!plano) { return rotaXmeml(); }
    return evalJsx("decupadoMontarNativo", [plano, ativarStr, rotulo],
      cfg.JSX + "/coletar.jsx", 300000)
      .then(function (r) { return nomeDe(r, "falha ao montar o decupado nativo"); })
      ["catch"](function (eNativo) {
        try {
          console.warn("[DECUPA.VIDEO] decupado nativo falhou (" +
            (eNativo && eNativo.message ? eNativo.message : eNativo) +
            "); caindo na importação do XMEML");
        } catch (eLog) {}
        return rotaXmeml();
      });
  }

  // ----- anexar proxies já existentes (link original<->proxy do próprio Premiere) -----
  // DOIS formatos de manifesto convivem no painel e NÃO são intercambiáveis:
  //   coleta    -> {clipes:[{original, proxy}]}        (coletar.jsx)
  //   decupagem -> {originais:{src:path}, proxies:{}}  (decupar_pipeline)
  // A função antiga aceitava só o primeiro e devolvia vazio EM SILÊNCIO com o
  // segundo — 91 proxies parados no disco sem aviso. Agora cada uma diz no nome
  // o que come.
  function anexarProxiesDaColeta(manifest) {
    if (!isCEP || !manifest || !manifest.clipes) { return Promise.resolve(); }
    try {
      var pares = manifest.clipes.filter(function (c) { return c.proxy; })
        .map(function (c) { return { original: c.original, proxy: c.proxy }; });
      if (!pares.length) { return Promise.resolve(); }
      var mapPath = tmp("proxymap_coleta.json");
      fs.writeFileSync(mapPath, JSON.stringify(pares), "utf8");
      return evalJsx("anexarProxies", [mapPath.replace(/\\/g, "/")],
        cfg.JSX + "/aplicar_proxy.jsx", 300000);
    } catch (e) { return Promise.resolve(); }
  }

  function anexarProxiesDePares(itens) {
    var vazio = { anexados: 0, jaTinha: 0, tentativas: 0, falharam: 0,
      faltando: [], erro: "" };
    itens = itens instanceof Array ? itens : [];
    if (!isCEP) { return Promise.resolve(vazio); }
    if (!fs) { return Promise.resolve(vazio); }
    var candidatos = [], faltando = [], originais = {}, usosProxy = {}, i;
    for (i = 0; i < itens.length; i++) {
      var item = itens[i] || {};
      var original = String(item.original || item.orig || item.path || "").replace(/\\/g, "/");
      var proxy = String(item.proxy || item._proxy || "").replace(/\\/g, "/");
      if (!original || !proxy) { continue; }
      var idOriginal = env.isMac ? original : original.toLowerCase();
      if (originais[idOriginal]) { continue; }
      originais[idOriginal] = true;
      var idProxy = env.isMac ? proxy : proxy.toLowerCase();
      usosProxy[idProxy] = (usosProxy[idProxy] || 0) + 1;
      candidatos.push({ original: original, proxy: proxy, idProxy: idProxy });
    }
    var pares = [];
    for (i = 0; i < candidatos.length; i++) {
      var par = candidatos[i];
      var existe = true;
      try { existe = !!fs.existsSync(par.proxy); } catch (eExiste) { existe = false; }
      if (!existe || usosProxy[par.idProxy] > 1) {
        faltando.push(par.original);
        continue;
      }
      pares.push({ original: par.original, proxy: par.proxy });
    }
    if (!pares.length) {
      vazio.faltando = faltando;
      return Promise.resolve(vazio);
    }
    var mapPath = tmp("proxymap_plano.json");
    try { fs.writeFileSync(mapPath, JSON.stringify(pares), "utf8"); }
    catch (eW) {
      return Promise.resolve({ anexados: 0, jaTinha: 0, tentativas: pares.length,
        falharam: pares.length, faltando: faltando,
        erro: "não consegui preparar o vínculo dos proxies" });
    }
    return evalJsx("anexarProxies", [mapPath.replace(/\\/g, "/")],
      cfg.JSX + "/aplicar_proxy.jsx", 300000).then(function (resp) {
        var texto = String(resp || "");
        var m = /anexados=(\d+)\s+de\s+(\d+)/.exec(texto);
        if (!m) {
          return { anexados: 0, jaTinha: 0, tentativas: pares.length,
            falharam: pares.length, faltando: faltando,
            erro: "o Premiere respondeu de um jeito que não entendi ao anexar os proxies" };
        }
        var ja = /ja_tinha=(\d+)/.exec(texto);
        var falhas = /falharam=(\d+)/.exec(texto);
        return { anexados: Number(m[1]), jaTinha: ja ? Number(ja[1]) : 0,
          tentativas: Number(m[2]), falharam: falhas ? Number(falhas[1]) : 0,
          faltando: faltando, erro: "" };
      }, function (eJsx) {
        return { anexados: 0, jaTinha: 0, tentativas: pares.length,
          falharam: pares.length, faltando: faltando,
          erro: (eJsx && eJsx.message) ? String(eJsx.message)
            : "o Premiere não conseguiu anexar os proxies" };
      });
  }

  function anexarProxiesDoPlano(clipsPath) {
    if (!isCEP) {
      return Promise.resolve({ anexados: 0, jaTinha: 0, tentativas: 0,
        falharam: 0, faltando: [], erro: "", dev: true });
    }
    var plano = null;
    try { plano = JSON.parse(fs.readFileSync(clipsPath, "utf8")); }
    catch (e) {
      return Promise.resolve({ anexados: 0, jaTinha: 0, tentativas: 0,
        falharam: 0, faltando: [], erro: "não consegui ler a lista de mídias" });
    }
    return anexarProxiesDePares((plano && plano.clips) || []);
  }

  // manifesto de DECUPAGEM -> pares original/proxy que existem de verdade no disco.
  // `faltando` são os src cujo proxy está no manifesto mas sumiu do disco: viram
  // aviso com lista pro editor relinkar pela bin (pedido explícito dele).
  function paresDeProxy(man) {
    // `typeof === object`, não só truthy: `proxies` que veio como STRING
    // (manifesto de outra versão, editado à mão, meio-gravado) faria o for-in
    // iterar os ÍNDICES da string ("0","1","2") e a UI inventaria "3 proxies não
    // anexados" — nomes que não existem, mandando o editor caçar fantasma.
    var orig = (man && typeof man.originais === "object" && man.originais) || {};
    var prox = (man && typeof man.proxies === "object" && man.proxies) || {};
    var pares = [], faltando = [], src;
    // conta quantos `src` apontam pro MESMO arquivo de proxy: proxy repetido
    // (transcode que colidiu de nome — dois C0001.MOV de câmeras diferentes viram
    // um C0001_Proxy.mov) seria anexado a dois originais, e o editor veria a
    // imagem ERRADA num deles. Repetido não anexa — vira aviso.
    var usos = {};
    for (src in prox) {
      if (!prox.hasOwnProperty(src)) { continue; }
      var pp = prox[src];
      if (pp) { usos[pp] = (usos[pp] || 0) + 1; }
    }
    for (src in prox) {
      if (!prox.hasOwnProperty(src)) { continue; }
      var o = orig[src], p = prox[src];
      if (!o || !p) { faltando.push(src); continue; }
      if (usos[p] > 1) { faltando.push(src); continue; }   // proxy ambíguo -> aviso
      var existe = true;
      try { if (fs && fs.existsSync) { existe = !!fs.existsSync(p); } } catch (e) { existe = true; }
      if (!existe) { faltando.push(src); continue; }
      pares.push({ original: o, proxy: p });
    }
    faltando.sort();
    return { pares: pares, faltando: faltando };
  }

  // anexa em lote os proxies de um manifesto de decupagem (o caso da biblioteca:
  // o acervo veio de outro projeto e nenhum vínculo existe ainda — proxy no
  // Premiere é vínculo POR PROJETO, arquivo no disco não conta até o attach).
  function anexarProxiesDoManifesto(manifestPath) {
    // `erro` separa "esse acervo não tinha proxy nenhum" (erro vazio) de "não
    // consegui nem ler o manifesto" (erro com motivo). Sem ele as duas respostas
    // são a MESMA e a UI não mostra nada — 91 proxies parados no disco de novo,
    // que é justamente o bug que o fab6dec tentou matar.
    var vazio = { anexados: 0, tentativas: 0, faltando: [], erro: "" };
    if (!isCEP) { return Promise.resolve({ anexados: 91, tentativas: 91, faltando: [], erro: "" }); }
    if (!fs) { return Promise.resolve(vazio); }
    var man = null;
    try { man = JSON.parse(fs.readFileSync(manifestPath, "utf8")); }
    catch (e) {
      return Promise.resolve({ anexados: 0, tentativas: 0, faltando: [],
        erro: "não consegui ler a lista de proxies deste acervo" });
    }
    var r = paresDeProxy(man);
    if (!r.pares.length) {
      return Promise.resolve({ anexados: 0, tentativas: 0, faltando: r.faltando, erro: "" });
    }
    // JSON, não "original<TAB>proxy" por linha: um caminho com TAB (legal no
    // NTFS) quebrava a linha em três campos e o jsx anexava o proxy errado, sem
    // erro. JSON já é o formato de todo o resto do painel — o separador não
    // depende mais de o dado não conter TAB.
    var mapPath = tmp("proxymap_acervo.json");
    try { fs.writeFileSync(mapPath, JSON.stringify(r.pares), "utf8"); }
    catch (eW) {
      return Promise.resolve({ anexados: 0, tentativas: r.pares.length, faltando: r.faltando,
        erro: "não consegui preparar o vínculo dos proxies — confira o espaço em disco" });
    }
    return evalJsx("anexarProxies", [mapPath.replace(/\\/g, "/")],
      cfg.JSX + "/aplicar_proxy.jsx", 300000)
      .then(function (resp) {
        // "OK: proxies anexados=49 de 55 tentativas"
        var m = /anexados=(\d+)\s+de\s+(\d+)/.exec(String(resp || ""));
        if (!m) {
          return { anexados: 0, tentativas: r.pares.length, faltando: r.faltando,
            erro: "o Premiere respondeu de um jeito que não entendi ao anexar os proxies" };
        }
        return { anexados: Number(m[1]), tentativas: Number(m[2]),
          faltando: r.faltando, erro: "" };
      }, function (eJsx) {
        return { anexados: 0, tentativas: r.pares.length, faltando: r.faltando,
          erro: (eJsx && eJsx.message) ? String(eJsx.message)
            : "o Premiere não conseguiu anexar os proxies" };
      });
  }

  // grava um arquivo temporário (timeline.json etc.); no dev só devolve o caminho
  // virtual (os pipelines são mockados e não leem o arquivo).
  function gravarTmp(nome, conteudo) {
    var p = tmp(nome);
    if (isCEP) {
      if (!fs) { throw new Error("não consegui preparar o trabalho — confira espaço em disco"); }
      try { if (!escreverArquivoAtomico(p, conteudo)) { throw new Error("falha"); } }
      catch (e) { throw new Error("não consegui preparar o trabalho — confira espaço em disco"); }
    }
    return p;
  }
  // A Fila precisa congelar a seleção editorial no gesto de configuração:
  // quando o elo Diretor rodar (talvez sem Premiere aberto), ele lê este dump
  // e nunca pergunta novamente quais clipes a pessoa queria usar.
  function capturarSelecaoTimeline(sequenceId) {
    return evalJsx("editarDumpTimeline", [String(sequenceId || "")])
      .then(function (resposta) {
        var texto = parseOk(resposta);
        var dump = JSON.parse(texto || "{}");
        var videos = dump.video instanceof Array ? dump.video : [];
        var total = 0;
        for (var i = 0; i < videos.length; i++) {
          if (videos[i] && videos[i].selecionado === true && String(videos[i].path || "")) {
            total++;
          }
        }
        if (!total) { throw new Error("Selecione ao menos um clipe de vídeo na timeline."); }
        var seq = dump.seq || {};
        var caminho = gravarTmp("timeline_fila_" + new Date().getTime() + ".json",
          JSON.stringify(dump));
        return { caminho: caminho, total: total,
          sequenceId: String(seq.sequenceID || sequenceId || ""),
          sequenceName: String(seq.nome || seq.name || "") };
      });
  }
  function removerTmp(caminho) {
    caminho = String(caminho || "");
    if (!caminho || !fs || !caminhoDentroDe(caminho, TMP)) { return false; }
    try { if (fs.existsSync(caminho)) { fs.unlinkSync(caminho); return true; } } catch (e) {}
    return false;
  }

  // ---- cópia recursiva (sem depender de fs.cpSync) ----
  // `evitar` é um mapa {caminho de destino normalizado: true} que a cópia NÃO
  // pode tocar. Existe porque copyFileSync sobrescreve calado, e na adoção o
  // destino de um arquivo pode ser curadoria do editor (item 1.6): dois
  // projetos diferentes geram o mesmo ACERVO_<slug>_manifest.json com
  // facilidade. Sem o mapa, o chamador não tem como proteger arquivo nenhum.
  function copiarArvore(src, dst, evitar) {
    if (!fs) { return 0; }
    var st = null; try { st = fs.statSync(src); } catch (e) { return 0; }
    var n = 0;
    if (st.isDirectory()) {
      try { fs.mkdirSync(dst, { recursive: true }); } catch (e) {}
      var itens = []; try { itens = fs.readdirSync(src); } catch (e) { itens = []; }
      for (var i = 0; i < itens.length; i++) { n += copiarArvore(join(src, itens[i]), join(dst, itens[i]), evitar); }
    } else {
      if (evitar && evitar[_norm(dst)]) { return 0; }
      try { fs.mkdirSync(env.dirname(dst), { recursive: true }); } catch (e) {}
      try { fs.copyFileSync(src, dst); n++; } catch (e) {}
    }
    return n;
  }
  function _norm(p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, ""); }

  function faxinaAbertura() {
    if (!fs || !isCEP) { return 0; }
    var corte = Date.now() - 48 * 60 * 60 * 1000, limpos = 0, raizTemp = "";
    try { raizTemp = (process.env.TEMP || process.env.TMP || "").replace(/\\/g, "/"); } catch (e) {}
    var raizes = [];
    if (raizTemp) {
      raizes.push(join(raizTemp, "decupar_work"));
      raizes.push(join(raizTemp, "vibe_s1"));
      raizes.push(join(raizTemp, "decupa_video_bridge_v1"));
    }
    if (TMP && raizes.indexOf(TMP) < 0) { raizes.push(TMP); }
    if (projeto.dir) { raizes.push(join(projeto.dir, "_audio_acabamento")); }
    function varrer(raiz) {
      var raizNome = String(raiz).replace(/\\/g, "/").split("/").pop().toLowerCase(), raizSt = null;
      try { raizSt = fs.statSync(raiz); } catch (eRaiz) { return; }
      if ((raizNome === "decupar_work" || raizNome === "vibe_s1" || raizNome === "decupa_video_bridge_v1" || raizNome === "_audio_acabamento") &&
          raizSt.mtime && raizSt.mtime.getTime() < corte) {
        try { fs.rmSync(raiz, { recursive: true, force: true }); limpos++; } catch (eRmRaiz) {}
        return;
      }
      var itens = [];
      try { itens = fs.readdirSync(raiz); } catch (eLer) { return; }
      for (var i = 0; i < itens.length; i++) {
        var p = join(raiz, itens[i]), st = null;
        try { st = fs.statSync(p); } catch (eStat) { continue; }
        var nome = String(itens[i]).toLowerCase();
        var conhecido = nome === "decupar_work" || nome === "vibe_s1" || nome === "decupa_video_bridge_v1" || nome === "_audio_acabamento" ||
          (!st.isDirectory() && /\.part$/i.test(nome));
        if (conhecido && st.mtime && st.mtime.getTime() < corte) {
          try { fs.rmSync(p, { recursive: true, force: true }); limpos++; } catch (eRm) {}
          continue;
        }
        // Nunca entra em sprites, cache de visao ou WAVs de fala.
        if (st.isDirectory() && nome !== "sprites" && nome !== ".visao_cache") { varrer(p); }
      }
    }
    for (var r = 0; r < raizes.length; r++) { varrer(raizes[r]); }
    if (limpos) {
      try { console.info("DECUPA.VIDEO: limpeza de abertura removeu " + limpos + " artefato(s) tecnico(s) antigo(s)."); } catch (eC) {}
      try { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast("Limpeza de abertura: removi " + limpos + " arquivo(s) técnico(s) antigo(s).", "info"); } } catch (eT) {}
    }
    return limpos;
  }

  // adotar uma decupagem já feita: copia pastaOrigem -> pastaTrabalho() atual
  // (isolada por id), carimba identidade e (opcional) importa o(s) XML.
  // Serve tanto pra Config "recuperar decupagem" (importar=true) quanto pro
  // Save-As "copiar a decupagem pra cá" (importar=false).
  function adotarDecupagem(pastaOrigem, opts) {
    opts = opts || {};
    var importar = opts.importar !== false;
    if (!isCEP || !fs) { return Promise.resolve({ dev: true }); }
    pastaOrigem = _norm(pastaOrigem);
    var destino = pastaTrabalho();
    if (!destino) { return Promise.reject(new Error("Salve o projeto primeiro — o plugin ancora tudo no projeto salvo.")); }
    // varre os manifestos de movimento (legado + acervos nomeados): a pasta pode
    // ter vários acervos e procurar só o nome fixo deixaria os outros pra trás
    var movsOrigem = manifestosDeMovimento(pastaOrigem);
    var temMov = movsOrigem.length > 0, temFala = false;
    try { temFala = fs.existsSync(join(pastaOrigem, "DECUPADO_FALA_manifest.json")); } catch (e) {}
    if (!temMov && !temFala) { return Promise.reject(new Error("Essa pasta não tem uma decupagem (DECUPADO_*_manifest.json).")); }

    // A FOTO DO DESTINO ANTES DE QUALQUER CÓPIA. Sem ela, a varredura de depois
    // mistura o que chegou com o que já era do projeto — e era daí que saíam os
    // TRÊS defeitos do item 1.6: o ativo virava um acervo que já estava lá (a
    // lista é alfabética e o código pegava o último), o resumo somava takes que
    // ele não adotou, e a colisão de nome passava batida.
    var movsAntes = manifestosDeMovimento(destino), jaTinha = {};
    for (var iJ = 0; iJ < movsAntes.length; iJ++) { jaTinha[movsAntes[iJ]] = true; }

    // manifesto que chega com o nome de arquivo JÁ OCUPADO não é copiado. Dois
    // projetos diferentes produzem o mesmo ACERVO_<slug>_manifest.json sem
    // esforço, e sobrescrever aqui apaga meses de curadoria sem deixar rastro —
    // o mapa continuaria apontando pro mesmo arquivo, agora com conteúdo alheio.
    // O .xml irmão fica de fora junto: separar os dois deixaria timeline nova
    // com manifesto velho, a mesma dessincronização que a regeração matou.
    var colidiram = [], evitar = {};
    for (var iC = 0; iC < movsOrigem.length; iC++) {
      if (!jaTinha[movsOrigem[iC]]) { continue; }
      colidiram.push(movsOrigem[iC]);
      evitar[_norm(join(destino, movsOrigem[iC]))] = true;
      evitar[_norm(join(destino, String(movsOrigem[iC]).replace(/_manifest\.json$/i, ".xml")))] = true;
    }

    var copiados = 0;
    if (_norm(pastaOrigem) !== _norm(destino)) {
      try { fs.mkdirSync(destino, { recursive: true }); } catch (e) {}
      copiados = copiarArvore(pastaOrigem, destino, evitar);
    }

    // aponta a memória pros manifests LOCAIS (não herda absolutos da origem)
    // + carimba identidade do dono — destino auto-contido
    var mem = {}, mp = join(destino, "vibe_projeto.json");
    try { if (fs.existsSync(mp)) { mem = JSON.parse(fs.readFileSync(mp, "utf8")); } } catch (e) { mem = {}; }
    mem.decupagens = mem.decupagens || {};
    // ponteiro do ATIVO = último manifesto que CHEGOU AGORA (a diferença contra
    // a foto de antes); os nomeados vão pro mapa da raiz
    var movsDestino = manifestosDeMovimento(destino), movsNovos = [];
    for (var iN = 0; iN < movsDestino.length; iN++) {
      if (!jaTinha[movsDestino[iN]]) { movsNovos.push(movsDestino[iN]); }
    }
    if (movsNovos.length) {
      mem.decupagens.movimento = movsNovos[movsNovos.length - 1];
    } else if (movsDestino.length && !mem.decupagens.movimento) {
      // nada novo chegou (re-adotar a própria pasta, ou tudo colidiu) e o
      // projeto ainda não tinha ativo: aponta pra algo em vez de deixar sem.
      // Se já tinha, o ativo dele NÃO é trocado por um efeito colateral.
      mem.decupagens.movimento = movsDestino[movsDestino.length - 1];
    }
    mem = registrarAcervosAdotados(mem, destino, movsNovos);
    if (temFala) { mem.decupagens.fala = "DECUPADO_FALA_manifest.json"; }
    mem.identidade = mergeDeep(mem.identidade || {}, { id: projeto.id, fonte: projeto.fonte, donoPath: projeto.path, donoNome: projeto.nome });
    try { fs.mkdirSync(destino, { recursive: true }); } catch (e) {}
    try { escreverArquivoAtomico(mp, JSON.stringify(mem, null, 1)); } catch (e) {}

    function conta(nome) {
      var r = { ouro: 0, variacao: 0, duvida: 0, lixo: 0 };
      try {
        var m = JSON.parse(fs.readFileSync(join(destino, nome), "utf8"));
        (m.takes || []).forEach(function (t) { var p = t.pilha || "duvida"; if (r[p] != null) { r[p]++; } });
        r.lixo += (m.lixo || []).length;
      } catch (e) {}
      return r;
    }
    var resumo = { ouro: 0, variacao: 0, duvida: 0, lixo: 0 };
    // soma os acervos que ACABARAM DE CHEGAR (não a pasta inteira): "recuperei
    // 7 ouro" quando vieram 2 e 5 já eram dele apagava justamente a informação
    // que ele foi buscar, e o número crescia a cada adoção
    movsNovos.concat(temFala ? ["DECUPADO_FALA_manifest.json"] : [])
      .forEach(function (nm) { if (nm) { var a = conta(nm); for (var k in a) { resumo[k] += a[k]; } } });

    if (!importar) { return Promise.resolve({ seqs: [], resumo: resumo, destino: destino, copiados: copiados, colidiram: colidiram }); }
    var imports = [];
    // uma sequência por acervo adotado — reimportar os que já estavam no projeto
    // encheria o Premiere de sequências duplicadas a cada adoção
    for (var iA = 0; iA < movsNovos.length; iA++) {
      var xmlA = join(destino, String(movsNovos[iA]).replace(/_manifest\.json$/i, ".xml"));
      try { if (fs.existsSync(xmlA)) { imports.push(importarXml(xmlA)); } } catch (e) {}
    }
    if (temFala) { try { if (fs.existsSync(join(destino, "DECUPADO_FALA.xml"))) { imports.push(importarXml(join(destino, "DECUPADO_FALA.xml"))); } } catch (e) {} }
    return Promise.all(imports.map(function (p) { return p.then(function (n) { return n; }, function () { return null; }); }))
      .then(function (seqs) { return { seqs: seqs.filter(Boolean), resumo: resumo, destino: destino, copiados: copiados, colidiram: colidiram }; });
  }

  // ==================================================================
  //  MOCKS de dev (para toda a UI ser navegável no navegador)
  // ==================================================================
  function devGradeKey(nome, sequenceId) {
    return String(sequenceId || "seq-dev-1") + "::" + String(nome || "");
  }
  function mockJsx(fn, args) {
    switch (fn) {
      case "editarProjetoPath":
        return "OK C:/DECUPA-DEMO/casamento/casamento.prproj";
      case "editarProjetoId":
        return "OK " + JSON.stringify({ path: "C:/DECUPA-DEMO/casamento/casamento.prproj", documentID: "dev-doc-id-0001" });
      case "editarPlayhead": return "OK 12.480";
      case "editarTrilhaSelecionada":
        return "OK " + JSON.stringify({ path: "F:/musicas/trilha.wav",
          sequenceId: "seq-dev-1", trackItemId: "clip-audio-dev-1", mediaNodeId: "n123",
          startSeq: 0, endSeq: 214.9, sourceIn: 0, sourceOut: 214.9,
          inPoint: 0, dur: 214.9, nodeId: "n123", track: 0 });
      case "editarInserirMusica":
        return "OK " + JSON.stringify({ path: String(args[0] || "").replace(/\\/g, "/"),
          sequenceId: "seq-dev-1", trackItemId: "clip-audio-dev-1", mediaNodeId: "n123",
          startSeq: Number(args[1]) || 0, endSeq: (Number(args[1]) || 0) + 214.9,
          sourceIn: 0, sourceOut: 214.9, inPoint: 0, dur: 214.9, nodeId: "n123", track: 0 });
      case "editarInserirNarracao":
        return "OK " + JSON.stringify({
          track: 1,
          inicio: 12.48,
          caminho: String(args[0] || "").replace(/\\/g, "/"),
          simulado: true
        });
      case "editarAplicarJanelaTrilha":
        var recIn = Number(args[6]) || 0, recOut = Number(args[7]) || 0;
        var recStart = Number(args[5]) || 0;
        return "OK " + JSON.stringify({ path: String(args[3] || "").replace(/\\/g, "/"),
          sequenceId: args[0] || "seq-dev-1", trackItemId: args[1] || "clip-audio-dev-1",
          mediaNodeId: args[2] || "n123", nodeId: args[2] || "n123",
          track: Number(args[4]) || 0, startSeq: recStart,
          endSeq: recStart + Math.max(0, recOut - recIn), sourceIn: recIn,
          sourceOut: recOut, inPoint: recIn, dur: Math.max(0, recOut - recIn) });
      case "editarDumpTimeline":
        return "OK " + JSON.stringify(mockTimeline());
      case "editarDumpProjeto":
        var _mt = mockTimeline();
        return "OK " + JSON.stringify({ ativaId: String((_mt.seq && _mt.seq.sequenceID) || ""),
          seqs: [{ seq: _mt.seq, video: _mt.video, audio: _mt.audio }] });
      case "editarLimparGridLote":
        var chaveLimpa = devGradeKey(args[0], args[2]);
        var gradeLimpa = devGrades[chaveLimpa] || null;
        var limiteLimpa = Math.max(1, Number(args[1]) || 400);
        var apagadosLimpa = gradeLimpa ? Math.min(gradeLimpa.n, limiteLimpa) : 0;
        if (gradeLimpa) {
          gradeLimpa.n -= apagadosLimpa;
          gradeLimpa.inicio += apagadosLimpa * gradeLimpa.passo_s;
          if (gradeLimpa.n <= 0) { delete devGrades[chaveLimpa]; }
        }
        return "OK " + JSON.stringify({ apagados: apagadosLimpa,
          restam: gradeLimpa && gradeLimpa.n > 0 ? gradeLimpa.n : 0 });
      case "editarGerarGrid":
        var bpmGrade = Number(args[0]) || 120;
        var inicioGrade = Number(args[1]) || 0;
        var fimGrade = Number(args[2]) || 0;
        var passoGrade = (60 / bpmGrade) * (Number(args[3]) || 1);
        var tetoGrade = Math.max(0, Number(args[6]) || 4000);
        var nGrade = fimGrade > inicioGrade && passoGrade > 0
          ? Math.min(tetoGrade, Math.ceil((fimGrade - inicioGrade) / passoGrade)) : 0;
        devGrades[devGradeKey(args[4], args[7])] = {
          n: nGrade,
          inicio: inicioGrade,
          fim: nGrade ? inicioGrade + (nGrade - 1) * passoGrade : 0,
          passo_s: passoGrade
        };
        return "OK " + nGrade + " markers · passo " + passoGrade.toFixed(3) + "s";
      case "editarLerGrid":
        var gradeLida = devGrades[devGradeKey(args[0], args[1])];
        return "OK " + JSON.stringify(gradeLida ? {
          n: gradeLida.n, inicio: gradeLida.inicio, fim: gradeLida.fim
        } : { n: 0, inicio: 0, fim: 0 });
      // markers que o editor marcou na mão (grade de procedência "markers")
      case "editarLerMarkers": return "OK 6|0.500,2.100,3.800,5.400,7.000,9.250";
      case "editarLerMarkersDetalhados":
        return "OK " + JSON.stringify({ sequenceId: args[0] || "seq-dev", markers: [
          { guid: "dev-m1", t: 0.5, fim: 0.54, nome: "", cor: 0, ordem: 0 },
          { guid: "dev-m2", t: 2.1, fim: 2.14, nome: "", cor: 2, ordem: 1 },
          { guid: "dev-m3", t: 3.8, fim: 3.84, nome: "", cor: 0, ordem: 2 },
          { guid: "dev-m4", t: 5.4, fim: 5.44, nome: "", cor: 0, ordem: 3 },
          { guid: "dev-m5", t: 7.0, fim: 7.04, nome: "", cor: 0, ordem: 4 },
          { guid: "dev-m6", t: 9.25, fim: 9.29, nome: "", cor: 0, ordem: 5 }] });
      // trilha da timeline: duas músicas cortadas na mão (o caso real do editor)
      case "editarLerTrilhaTimeline":
        return "OK " + JSON.stringify({ sequenceId: "seq-dev",
          sequenceName: "DECUPA.VIDEO ▸ EDIÇÃO A", fps: 29.97, fim_s: 74.0, clipes: [
            { track: 0, path: "F:/MIDIA/drop.mp3", nome: "drop.mp3", startSeq: 0,
              endSeq: 32.4, sourceIn: 10, sourceOut: 42.4, desabilitado: false,
              trilhaMuda: false, nodeId: "m1", trackItemId: "t1" },
            { track: 0, path: "F:/MIDIA/hino.wav", nome: "hino.wav", startSeq: 32.4,
              endSeq: 74.0, sourceIn: 0, sourceOut: 41.6, desabilitado: false,
              trilhaMuda: false, nodeId: "m2", trackItemId: "t2" }],
          markers: [
            { guid: "dev-m1", t: 0.5, fim: 0.54, nome: "", cor: 0, ordem: 0 },
            { guid: "dev-m2", t: 2.1, fim: 2.14, nome: "", cor: 2, ordem: 1 },
            { guid: "dev-m3", t: 3.8, fim: 3.84, nome: "", cor: 0, ordem: 2 },
            { guid: "dev-m4", t: 5.4, fim: 5.44, nome: "", cor: 0, ordem: 3 },
            { guid: "dev-m5", t: 7.0, fim: 7.04, nome: "", cor: 0, ordem: 4 },
            { guid: "dev-m6", t: 9.25, fim: 9.29, nome: "", cor: 0, ordem: 5 }] });
      case "editarPlantarMarkers": return "OK 6";
      case "editarQuantizarMarkers":
        var qDev = []; try { qDev = JSON.parse(args[0] || "[]"); } catch (eQDev) {}
        return "OK " + JSON.stringify({ antes: qDev.length, depois: qDev.length,
          ordemAntes: qDev.map(function (q) { return q.guid; }),
          ordemDepois: qDev.map(function (q) { return q.guid; }),
          temposDepois: qDev.map(function (q) { return q.para; }) });
      case "editarPromoverMarkerDrop":
        return "OK " + JSON.stringify({ guid: "dev-m2", t: 2.1, cor: 2, totalDrops: 1 });
      case "editarSnap": return "OK 6 movidos";
      case "editarMoverAudioSelecionado": return "OK 1 movidos";
      case "editarVigiaCamadas": return "OK []";
      case "editarInserirClipes": return "OK 12 inseridos · track V3";
      case "editarInserirFalas":
        var falasDev = []; try { falasDev = JSON.parse(args[0] || "[]"); } catch (eFalasDev) {}
        return "OK " + JSON.stringify({ schema: 1, total: falasDev.length,
          inseridos: falasDev.length, jaInseridos: 0, falharam: 0, falhas: [] });
      case "editarLimparGrid": return "OK 128 markers removidos";
      case "editarAplicarKeyframesVolume": return "OK 7 keyframes de volume na música";
      case "editarAplicarGanho": return "OK 4 clipes nivelados";
      case "editarDesabilitarTrechos": return "OK 3 trechos aparados (desabilitados)";
      case "editarAplicarEQ": return "OK EQ aplicado em 4 clipe(s)";
      case "editarMarcadores": return "OK 5 marcadores de texto";
      case "livreTrocarClipe":
        return "OK " + JSON.stringify({
          source_in: Number(args[3]) || 0,
          source_out: Number(args[4]) || 0,
          video_only: true,
          tratamento_reaplicado: false,
          efeitos_reaplicados: 0
        });
      case "livreCortarClipesBatida":
        var planoCortes = [];
        try { planoCortes = JSON.parse(args[0] || "[]"); } catch (ePlanoCortes) {}
        var timelineCortes = timelineDev(), resultadosCortes = [];
        for (var iCorte = 0; iCorte < planoCortes.length; iCorte++) {
          var pCorte = planoCortes[iCorte], tCorte = Number(pCorte.t);
          var clipCorte = null;
          for (var jCorte = 0; jCorte < timelineCortes.video.length; jCorte++) {
            var candidatoCorte = timelineCortes.video[jCorte];
            if (Number(candidatoCorte.track) === Number(pCorte.track) &&
                Number(candidatoCorte.start) < tCorte && tCorte < Number(candidatoCorte.end)) {
              clipCorte = candidatoCorte; break;
            }
          }
          if (!clipCorte) {
            resultadosCortes.push({ ok: false, motivo: "não achei clipe nessa batida" });
            continue;
          }
          var inicioOriginal = Number(clipCorte.start);
          var direitaCorte = JSON.parse(JSON.stringify(clipCorte));
          clipCorte.end = tCorte;
          direitaCorte.start = tCorte;
          direitaCorte.inPoint = Number(direitaCorte.inPoint || 0) + (tCorte - inicioOriginal);
          direitaCorte.nodeId = String(direitaCorte.nodeId || "clip") + "-corte-" + iCorte;
          direitaCorte.selecionado = false;
          timelineCortes.video.push(direitaCorte);
          resultadosCortes.push({ ok: true, t: tCorte, track: Number(pCorte.track) || 0 });
        }
        timelineCortes.video.sort(function (aCorte, bCorte) {
          return Number(aCorte.track) - Number(bCorte.track) ||
            Number(aCorte.start) - Number(bCorte.start);
        });
        return "OK " + JSON.stringify(resultadosCortes);
      case "criarSequencia":
        return "OK " + JSON.stringify({ ok: true, nome: args[0] || "DECUPA_VIDEO_MASTER",
          w: Number(args[1]) || 1920, h: Number(args[2]) || 1080, fps: Number(args[3]) || 29.97 });
      case "scanMaterialSelecao": return "OK " + JSON.stringify(mockScan("selecao"));
      case "preencherBrutosNaMae":
        return "OK " + JSON.stringify({ ok: true, inseridos: 55, seq: args[0] || "DECUPA_VIDEO_MASTER" });
      case "seqAtivaNome": return "OK DECUPA_VIDEO_MASTER";
      case "importarDecupado": return "OK:DECUPADO_OURO_01";
      case "decupadoMontarNativo": return "OK:DECUPADO_OURO_01";
      case "dispararProxiesNativos":
        return "OK " + JSON.stringify({ via: "instrucao", n: 55,
          msg: "Selecione os clipes no painel Projeto e use Arquivo > Criar Proxies." });
      case "anexarProxies": return "OK: proxies anexados=49 de 55 tentativas";
      case "genInfo":
        var seqGenDev = timelineDev().seq;
        return "OK " + JSON.stringify({ projeto: "Casamento demo.prproj", sequencia: seqGenDev.nome,
          sequenceID: seqGenDev.sequenceID, fps: seqGenDev.fps, largura: seqGenDev.w, altura: seqGenDev.h,
          timebase: "8475667200" });
      case "genPegarCorte":
        return "OK " + JSON.stringify({ clipA: { nome: "Entrada", ticks: "2500000000000",
          amostras: ["2490000000000", "2495000000000", "2500000000000"] },
          clipB: { nome: "Festa", ticks: "2501000000000",
          amostras: ["2501000000000", "2506000000000", "2512000000000"] },
          corteTicks: "2500500000000", trackTopo: 1 });
      case "genPegarUm":
        return "OK " + JSON.stringify({ nome: args[0] === "out" ? "Festa" : "Entrada",
          ticks: args[0] === "out" ? "2501000000000" : "2500000000000",
          amostras: ["2500000000000"], track: 1 });
      case "genCapturar":
        return "OK " + JSON.stringify({ arquivo: String(args[1] || "C:/tmp/gen/frame.png") });
      case "genInserir":
        return "OK " + JSON.stringify({ track: 2, inicioSeg: 8.5, simulado: true });
      default: return "OK";
    }
  }
  function timelineDev() {
    if (!devTimeline) {
      devTimeline = { seq: { sequenceID: "seq-dev-1", nome: "DECUPA.VIDEO ▸ EDIÇÃO A",
        fps: 29.97, w: 1920, h: 1080,
        in_s: 8.0, out_s: 20.0, playhead_s: 12.48 },
      video: [
        { track: 0, nodeId: "v1", nome: "GX010042.MP4", path: "F:/bruto/GX010042.MP4",
          start: 6.0, end: 10.0, inPoint: 3.2, selecionado: true, desabilitado: false },
        { track: 0, nodeId: "v2", nome: "A7401234.MP4", path: "F:/bruto/A7401234.MP4",
          start: 10.0, end: 14.5, inPoint: 1.0, selecionado: true, desabilitado: false }
      ],
      audio: [
        { track: 0, nodeId: "n123", nome: "trilha.wav", path: "F:/musicas/trilha.wav",
          start: 0, end: 214.9, inPoint: 0, selecionado: false, desabilitado: false }
      ] };
    }
    return devTimeline;
  }
  function mockTimeline() {
    return JSON.parse(JSON.stringify(timelineDev()));
  }
  function mockScan(modo) {
    return {
      modo: modo || "selecao",
      n: 55, dur_s: 16560, // 4h36
      resolucoes: [{ label: "3840×2160", n: 49 }, { label: "1920×1080", n: 6 }],
      fps: [{ fps: 29.97, n: 51 }, { fps: 59.94, n: 4 }],
      cameras: ["Sony A7IV", "GoPro"],
      fps_dominante: 29.97,
      misto: true
    };
  }
  function mockManifest() {
    var clipes = [];
    for (var i = 0; i < 55; i++) {
      clipes.push({ id: i, nome: "C" + i, original: "F:/bruto/C" + i + ".MP4",
        proxy: (i % 4 ? "F:/proxy/C" + i + ".mp4" : null),
        bytes: 900 * 1024 * 1024, fps: 0, in_origem: 0, out_origem: 300 });
    }
    return { versao: 2, preset: "bruto", projeto_dir: "C:/DECUPA-DEMO/casamento",
      sequencia: { w: 1920, h: 1080, par: 1, fps: 29.97, fields: 0 }, clipes: clipes };
  }

  // ==================================================================
  // ============================ Preparação automática ============================
  // A corrente roda DESTACADA (sobrevive ao fechamento do painel e do Premiere).
  // Por isso NÃO entra em registrarProcesso(): aquele registro é lista de abate
  // na abertura. A identidade dela é o par PID + heartbeat dentro do plano.
  function correnteCaminhoPlano(destino, idLote) {
    var ref = destino && typeof destino === "object" ? destino : null;
    if (ref && ref.caminhoPlano) { return String(ref.caminhoPlano); }
    var base = String((ref && ref.destino) || destino || "");
    var ident = String(idLote || (ref && ref.idLote) || "").replace(/[^a-zA-Z0-9_.-]/g, "-");
    if (ident) {
      return join(join(join(join(base, "_decupar"), "lotes"), ident), "corrente.json");
    }
    return join(join(base, "_decupar"), "corrente.json");
  }

  function correnteLer(destino) {
    try {
      var p = correnteCaminhoPlano(destino);
      if (!fs || !fs.existsSync(p)) { return null; }
      var txt = fs.readFileSync(p, "utf8");
      // BOM: qualquer editor do Windows (e o PowerShell) grava o plano com ele,
      // e JSON.parse recusa — o painel achava que a preparação nem existia.
      if (txt.charCodeAt(0) === 0xFEFF) { txt = txt.slice(1); }
      return JSON.parse(txt);
    } catch (e) { return null; }
  }

  /* Uma copia nova do .prproj ganha outra memoria de projeto, mas os artefatos
     continuam no material. Reencontrar aqui apenas um plano terminal de
     Decupagem, com XML ainda existente, evita criar outro lote sobre a mesma
     analise. Planos de Brutos/Proxy e registros sem saida real ficam de fora. */
  function correnteEncontrarDecupagem(destino) {
    if (!fs || !fs.readdirSync || !fs.existsSync || !destino) { return null; }
    var pastaLotes = join(join(String(destino), "_decupar"), "lotes");
    var nomes = [];
    try {
      if (!fs.existsSync(pastaLotes)) { return null; }
      nomes = fs.readdirSync(pastaLotes) || [];
    } catch (eLista) { return null; }
    var melhor = null, melhorMtime = -1, melhorCaminho = "";
    for (var i = 0; i < nomes.length; i++) {
      var caminho = join(join(pastaLotes, String(nomes[i])), "corrente.json");
      if (!fs.existsSync(caminho)) { continue; }
      var plano = correnteLer({ caminhoPlano: caminho });
      var etapas = (plano && plano.etapas) || {};
      var fase = String((plano && plano.estado && plano.estado.fase) || "").toLowerCase();
      var xmls = plano && plano.saidas && plano.saidas.xmls;
      if (!plano || fase !== "concluida" || (!etapas.movimento && !etapas.fala) ||
          etapas.backup || etapas.proxies || !(xmls instanceof Array) || !xmls.length ||
          _normCaminhoComparacao(plano.destino) !== _normCaminhoComparacao(destino)) {
        continue;
      }
      var xmlsReais = true;
      for (var x = 0; x < xmls.length; x++) {
        if (!xmls[x] || !fs.existsSync(String(xmls[x]))) { xmlsReais = false; break; }
      }
      if (!xmlsReais) { continue; }
      var mtime = Date.parse(plano.criadoEm || "") || 0;
      try {
        var stat = fs.statSync(caminho);
        if (stat && isFinite(Number(stat.mtimeMs))) { mtime = Number(stat.mtimeMs); }
        else if (stat && stat.mtime) { mtime = Number(new Date(stat.mtime).getTime()) || mtime; }
      } catch (eStat) {}
      if (mtime > melhorMtime || (mtime === melhorMtime && caminho > melhorCaminho)) {
        plano.caminhoPlano = caminho;
        melhor = plano; melhorMtime = mtime; melhorCaminho = caminho;
      }
    }
    return melhor;
  }

  // heartbeat fresco = a mesma régua de brain/corrente.py (90 s)
  function correntePidVivo(pid) {
    var numero = Number(pid || 0);
    if (!(numero > 0)) { return false; }
    try {
      if (typeof process === "undefined" || !process.kill) { return false; }
      process.kill(numero, 0);
      return true;
    } catch (e) {
      // EPERM confirma que o processo existe, embora esta conta nao possa
      // sinaliza-lo. ESRCH e os demais erros nao autorizam dizer "rodando".
      return !!(e && e.code === "EPERM");
    }
  }

  // Vida = fase ativa + heartbeat fresco + o PID correspondente ainda vivo.
  // O heartbeat terminal fica no JSON por ate 90 s e nunca pode bloquear a
  // retomada de um trabalho que acabou agora.
  function correnteViva(plano) {
    if (!plano || !plano.heartbeat) { return false; }
    var fase = String(((plano.estado || {}).fase) || plano.fase || "").toLowerCase();
    if (fase === "concluida" || fase === "erro" || fase === "cancelada") {
      return false;
    }
    var t = Date.parse(plano.heartbeat);
    if (!t) { return false; }
    if ((Date.now() - t) >= 90000) { return false; }
    return correntePidVivo(plano.pid);
  }

  // Estes spawns nao passam por rodarPython: dois sao leituras curtas e o
  // maestro precisa sobreviver ao fechamento do painel. Ainda assim, executam
  // o pacote `brain` e nao podem herdar um cwd arbitrario (ex.: System32).
  function correnteOpcoesPython(segundoPlano) {
    var baseEnv = {};
    try {
      if (typeof process !== "undefined" && process.env) {
        for (var k in process.env) { baseEnv[k] = process.env[k]; }
      }
    } catch (e0) {}
    baseEnv.PYTHONIOENCODING = "utf-8";
    baseEnv.PYTHONUTF8 = "1";
    baseEnv.PYTHONUNBUFFERED = "1";
    baseEnv.PYTHONDONTWRITEBYTECODE = "1";
    if (cfg.FFMPEG_STRICT) { baseEnv.DECUPA_FFMPEG_STRICT = "1"; }
    injetarParFFmpegPrivado(baseEnv);

    var chavePythonPath = "PYTHONPATH";
    if (!env.isMac) {
      for (var ppk in baseEnv) {
        if (ppk.toLowerCase() === "pythonpath") { chavePythonPath = ppk; break; }
      }
    }
    var separador = env.isMac ? ":" : ";";
    var pythonPathAtual = baseEnv[chavePythonPath] || "";
    if (pythonPathAtual !== cfg.PROJECT &&
        pythonPathAtual.indexOf(cfg.PROJECT + separador) !== 0) {
      baseEnv[chavePythonPath] = cfg.PROJECT +
        (pythonPathAtual ? separador + pythonPathAtual : "");
    }

    if (cfg.EXTRA_PATH) {
      var chavePath = "PATH";
      if (!env.isMac) {
        for (var pk in baseEnv) {
          if (pk.toLowerCase() === "path") { chavePath = pk; break; }
        }
      }
      baseEnv[chavePath] = cfg.EXTRA_PATH + separador + (baseEnv[chavePath] || "");
    }

    var opts = { windowsHide: true, env: baseEnv, cwd: cfg.PROJECT };
    if (segundoPlano) {
      opts.detached = true;
      opts.stdio = "ignore";
    }
    return opts;
  }

  // Narrativa e transições entram à parte, seguindo o INSTALAR.md. O painel não baixa
  // nada: só explica onde está o passo a passo.
  function buscarComponentesRemotos(id) {
    if (!isCEP) { return Promise.resolve({ ok: true, dev: true }); }
    var erro = new Error("instalação manual");
    erro.orientacao = "Siga «" + (id === "proprietary-transitions" ? "Biblioteca de transições" : "Transcrição de fala") + "» no INSTALAR.md do DECUPA.VIDEO " +
      "(ou peça ao seu agente de IA). A pasta em uso é: " + cfg.PROJECT;
    return Promise.reject(erro);
  }

  function correnteListarOrigem(pasta) {
    if (!isCEP) {
      return Promise.resolve([
        { nome: "P1054501.MOV", caminho: String(pasta || "E:/DCIM") + "/P1054501.MOV", bytes: 4294967296, mtime: "2026-07-26T01:14:00+00:00" },
        { nome: "P1054502.MOV", caminho: String(pasta || "E:/DCIM") + "/P1054502.MOV", bytes: 3221225472, mtime: "2026-07-26T01:22:00+00:00" },
        { nome: "P1054503.MOV", caminho: String(pasta || "E:/DCIM") + "/P1054503.MOV", bytes: 5368709120, mtime: "2026-07-26T01:35:00+00:00" }
      ]);
    }
    return new Promise(function (res, rej) {
      var exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat([join(cfg.BRAIN, "corrente.py"), "--listar", String(pasta || "")]);
      var p, saida = "", erro = "";
      try { p = cp.spawn(exe, cmd, correnteOpcoesPython(false)); }
      catch (e) { rej(new Error("não consegui ler a pasta: " + e)); return; }
      p.stdout.on("data", function (d) { saida += d.toString(); });
      p.stderr.on("data", function (d) { erro = rabo(erro + d.toString(), 8192); });
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function (code) {
        if (code !== 0) { rej(new Error(erro.trim() || "não consegui ler a pasta")); return; }
        try { res(JSON.parse(saida.trim() || "[]")); }
        catch (e2) { rej(new Error("resposta inesperada ao ler a pasta")); }
      });
    });
  }

  // Mede o formato dominante da pasta (ffprobe numa amostra). Usado quando o
  // plano é antigo e o host não sabe a resolução da bin.
  function correnteFormato(pasta) {
    if (!isCEP) { return Promise.resolve({ w: 1920, h: 1080, fps: 29.97 }); }
    return new Promise(function (res, rej) {
      var exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat([join(cfg.BRAIN, "corrente.py"), "--formato", String(pasta || "")]);
      var p, saida = "", erro = "";
      try { p = cp.spawn(exe, cmd, correnteOpcoesPython(false)); }
      catch (e) { rej(new Error(String(e))); return; }
      p.stdout.on("data", function (d) { saida += d.toString(); });
      p.stderr.on("data", function (d) { erro = rabo(erro + d.toString(), 4096); });
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function (code) {
        if (code !== 0) { rej(new Error(erro.trim() || "não consegui medir o formato")); return; }
        try { res(JSON.parse(saida.trim() || "{}")); }
        catch (e2) { rej(new Error("resposta inesperada ao medir o formato")); }
      });
    });
  }

  // «Conferir o backup de novo» (decisão 26.b): audita o material contra o
  // backup_manifest.json que a cópia gravou, sem precisar do cartão. O manifesto
  // mora na MESMA pasta do plano do lote (o _workdir do corrente.py), por isso a
  // conta do caminho fica aqui — quem chama passa o plano/ref, nunca um caminho
  // montado à mão. Leitura pura: nada é copiado, movido nem apagado.
  function correnteReconferir(destino) {
    if (!isCEP) {
      return Promise.resolve({ total: 0, conferidos: 0, divergentes: [], faltando: [],
        veredito: "ok", em: "" });
    }
    var pasta = env.dirname(correnteCaminhoPlano(destino));
    return new Promise(function (res, rej) {
      var exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat([join(cfg.BRAIN, "corrente.py"), "--reconferir", String(pasta || "")]);
      var p, saida = "", erro = "";
      try { p = cp.spawn(exe, cmd, correnteOpcoesPython(false)); }
      catch (e) { rej(new Error("não consegui conferir o backup: " + e)); return; }
      p.stdout.on("data", function (d) { saida += d.toString(); });
      p.stderr.on("data", function (d) { erro = rabo(erro + d.toString(), 8192); });
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function (code) {
        if (code !== 0) { rej(new Error(erro.trim() || "não consegui conferir o backup")); return; }
        try { res(JSON.parse(saida.trim() || "{}")); }
        catch (e2) { rej(new Error("resposta inesperada ao conferir o backup")); }
      });
    });
  }

  // Cobertura de proxies de uma pasta: quais originais já têm proxy (da câmera
  // ou gerado por nós) e quais não têm. Só leitura de disco — nada é gerado nem
  // anexado aqui; quem vincula é o painel, com o editor vendo a lista.
  // `pastaProxies` é o degrau «apontei outra pasta» (opcional).
  function correnteProxiesCamera(pasta, pastaProxies, lista) {
    if (!isCEP) {
      return Promise.resolve({ pares: [], sem_par: [], originais: [], proxies: [], camera: 0 });
    }
    return new Promise(function (res, rej) {
      var exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat([join(cfg.BRAIN, "corrente.py"), "--proxies-camera", String(pasta || "")]);
      if (pastaProxies) { cmd = cmd.concat(["--proxies-em", String(pastaProxies)]); }
      // WP4b: material que não mora numa pasta (bin do Premiere) — a lista de
      // originais e os proxies anexados vão num JSON temporário
      if (lista && lista.originais && lista.originais.length) {
        var arqLista = gravarTmp("proxies_lista_" + Date.now() + ".json", JSON.stringify(lista));
        cmd = cmd.concat(["--proxies-lista", String(arqLista)]);
      }
      var p, saida = "", erro = "";
      try { p = cp.spawn(exe, cmd, correnteOpcoesPython(false)); }
      catch (e) { rej(new Error("não consegui conferir os proxies: " + e)); return; }
      p.stdout.on("data", function (d) { saida += d.toString(); });
      p.stderr.on("data", function (d) { erro = rabo(erro + d.toString(), 8192); });
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function (code) {
        if (code !== 0) { rej(new Error(erro.trim() || "não consegui conferir os proxies")); return; }
        try { res(JSON.parse(saida.trim() || "{}")); }
        catch (e2) { rej(new Error("resposta inesperada ao conferir os proxies")); }
      });
    });
  }

  // grava o plano e dispara o maestro destacado; resolve com o caminho do plano
  function correnteDisparar(plano) {
    var destino = String((plano && plano.destino) || "");
    if (!destino) { return Promise.reject(new Error("plano sem pasta de destino")); }
    var caminho = correnteCaminhoPlano(plano);
    plano.caminhoPlano = caminho;
    if (!isCEP) { return Promise.resolve(caminho); }
    try {
      fs.mkdirSync(env.dirname(caminho), { recursive: true });
      var jaTem = correnteLer(plano);
      if (correnteViva(jaTem)) {
        return Promise.reject(new Error("Já existe uma preparação em andamento nesta pasta."));
      }
      if (!escreverArquivoAtomico(caminho, JSON.stringify(plano, null, 1))) {
        return Promise.reject(new Error("não consegui gravar o plano em " + caminho));
      }
      try { if (fs.existsSync(caminho + ".cancelar")) { fs.unlinkSync(caminho + ".cancelar"); } } catch (eC) {}
    } catch (e) { return Promise.reject(new Error("não consegui preparar a pasta de trabalho: " + e)); }

    var exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
    var cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
      .concat([join(cfg.BRAIN, "corrente.py"), "--plano", caminho]);
    try {
      // detached + stdio ignore + unref: o processo continua depois que o painel
      // (e o Premiere) fecham. O progresso é lido do plano em disco, não de pipe.
      // correnteOpcoesPython(true) preserva: detached: true, stdio: "ignore".
      var proc = cp.spawn(exe, cmd, correnteOpcoesPython(true));
      if (proc && proc.unref) { proc.unref(); }
    } catch (eS) {
      return Promise.reject(new Error("não consegui iniciar a preparação: " + eS));
    }
    return Promise.resolve(caminho);
  }

  function correnteCancelar(destino) {
    if (!isCEP) { return Promise.resolve(true); }
    try {
      var caminho = correnteCaminhoPlano(destino);
      if (!fs.existsSync(caminho)) { return Promise.resolve(false); }
      fs.writeFileSync(caminho + ".cancelar", "1", "utf8");
      return Promise.resolve(true);
    } catch (e) { return Promise.reject(new Error("não consegui pedir o cancelamento: " + e)); }
  }

  // wp7c/C3: os únicos elos que uma retomada FILTRADA pode rodar sozinha. São
  // os pós-análise: não dependem do manifesto nem dos probes que a fila só tem
  // com os itens em mãos. Pedir «proxies» aqui daria uma retomada torta (o
  // maestro pularia tudo o que a etapa precisa) — por isso o filtro é uma
  // allowlist, e um pedido só com elos de fora vira retomada COMPLETA.
  var ELOS_REFAZIVEIS = ["resumo", "ideia"];
  function correnteFiltroDeElos(opcoes) {
    var pedidos = opcoes && opcoes.elos;
    if (!Array.isArray(pedidos) || !pedidos.length) { return null; }
    var elos = [], i, elo;
    for (i = 0; i < pedidos.length; i++) {
      elo = String(pedidos[i] || "");
      if (ELOS_REFAZIVEIS.indexOf(elo) >= 0 && elos.indexOf(elo) < 0) { elos.push(elo); }
    }
    return elos.length ? { elos: elos } : null;
  }

  // retomar = disparar de novo o MESMO plano: o maestro pula o que já está pronto
  function correnteRetomar(destino, opcoes) {
    var plano = correnteLer(destino);
    if (!plano) { return Promise.reject(new Error("não achei a preparação nesta pasta.")); }
    if (correnteViva(plano)) { return Promise.reject(new Error("A preparação já está em andamento.")); }
    // A tentativa anterior continua no histórico da fila. A retomada ganha uma
    // linha nova, mas conserva o mesmo lote e a mesma pasta de recuperação.
    plano.filaId = "preparacao-" + String(plano.idLote || "legado") + "-retomada-" + Date.now();
    if (destino && typeof destino === "object") { destino.filaId = plano.filaId; }
    // Grave a partida antes do spawn: sem isto, a primeira releitura ainda
    // enxerga o terminal antigo e desliga o acompanhamento cedo demais.
    plano.estado = plano.estado || {};
    plano.estado.fase = "retomando";
    plano.estado.erro = null;
    // wp7c/C3: o filtro de «refazer etapa» vai no plano, gravado ANTES do
    // respawn — é dali que executar() decide quais elos rodam. Sem filtro ele
    // é apagado: um resto de retomada velha parado no disco faria a rodada
    // nova pular tudo menos um elo, sem ninguém ter pedido.
    plano.retomada = correnteFiltroDeElos(opcoes);
    plano.pid = 0;
    plano.heartbeat = "";
    return correnteDisparar(plano);
  }

  function correnteMovimentoNasFalas(plano) {
    var novo = VIBE.largada && VIBE.largada.planoMovimentoNasFalas
      ? VIBE.largada.planoMovimentoNasFalas(plano) : null;
    if (!novo) {
      return Promise.reject(new Error("não achei os arquivos de Fala que foram pulados."));
    }
    return correnteDisparar(novo).then(function () { return novo; });
  }

  // marca no plano que a aterrissagem terminou (idempotência entre aberturas)
  function correnteMarcarAterrissagem(destino, dados) {
    if (!isCEP) { return Promise.resolve(true); }
    try {
      var caminho = correnteCaminhoPlano(destino);
      var plano = correnteLer(destino);
      if (!plano) { return Promise.resolve(false); }
      plano.aterrissagem = dados || { estado: "concluida" };
      return Promise.resolve(escreverArquivoAtomico(caminho, JSON.stringify(plano, null, 1)));
    } catch (e) { return Promise.resolve(false); }
  }

  // Abre o arquivo no player padrão do Windows/macOS (preview sem custo nenhum).
  function abrirArquivo(caminho) {
    if (!isCEP) { return Promise.resolve(false); }
    try {
      if (env.isMac) { cp.spawn("open", [String(caminho)], { detached: true }).unref(); }
      else { cp.spawn("cmd", ["/c", "start", "", String(caminho)], { windowsHide: true, detached: true }).unref(); }
      return Promise.resolve(true);
    } catch (e) { return Promise.reject(new Error("não consegui abrir o arquivo: " + e)); }
  }

  // Abre a pasta com o arquivo já selecionado (o mosaico do proprio sistema).
  function mostrarNaPasta(caminho) {
    if (!isCEP) { return Promise.resolve(false); }
    try {
      if (env.isMac) { cp.spawn("open", ["-R", String(caminho)], { detached: true }).unref(); }
      else {
        cp.spawn("explorer", ["/select,", String(caminho).replace(/\//g, "\\")],
          { windowsHide: true, detached: true }).unref();
      }
      return Promise.resolve(true);
    } catch (e) { return Promise.reject(new Error("não consegui abrir a pasta: " + e)); }
  }

  // presets de proxy NATIVOS (os mesmos do menu Proxy > Criar proxies)
  function proxPresetsIngest() {
    if (!isCEP) {
      return Promise.resolve({ total: 3, presets: [
        { nome: "Apple ProRes 422 Proxy", path: "C:/.../IngestPresets/Proxy/00_Apple ProRes 422 Proxy.epr" },
        { nome: "H.264 MOV", path: "C:/.../IngestPresets/Proxy/01_H.264 MOV.epr" },
        { nome: "H.264 MP4", path: "C:/.../IngestPresets/Proxy/02_H.264 MP4.epr" }] });
    }
    return evalJsx("proxPresetsIngest", [], cfg.JSX + "/proxies.jsx").then(jsonDe);
  }

  // contingência: manda pro AME só a lista que o motor local não cobriu
  function proxGerarLista(paths, presetPath, destino) {
    if (!isCEP) { return Promise.resolve({ enfileirados: (paths || []).length, pulados: 0, jaTem: 0 }); }
    return evalJsx("proxGerarLista",
      [(paths || []).join("|"), String(presetPath || ""), String(destino || "")],
      cfg.JSX + "/proxies.jsx", 120000).then(jsonDe);
  }

  // aterrissagem: importar os arquivos preparados numa bin + trazer os XMLs
  function prepImportarPasta(arquivos, nomeBin) {
    if (!isCEP) {
      return Promise.resolve({ importados: (arquivos || []).length, jaEstavam: 0, falharam: 0, bin: nomeBin || "BRUTOS" });
    }
    return evalJsx("prepImportarPasta", [(arquivos || []).join("|"), String(nomeBin || "BRUTOS")],
      cfg.JSX + "/preparar.jsx", 300000).then(jsonDe);
  }

  function prepImportarXmls(xmls, nomeBin) {
    xmls = xmls || [];
    if (!isCEP) { return Promise.resolve({ importados: xmls.length, falharam: 0, nomes: [] }); }
    var out = { importados: 0, falharam: 0, nomes: [] }, indice = 0;
    function proximo() {
      if (indice >= xmls.length) { return Promise.resolve(out); }
      var xml = xmls[indice++];
      return importarXml(xml, false, nomeBin).then(function (nome) {
        out.importados++;
        if (nome) { out.nomes.push(String(nome)); }
      }, function () {
        out.falharam++;
      }).then(proximo);
    }
    return proximo();
  }

  // ---------------------------------------------------------------- Grading
  // Registra os looks (.cube) do Grading dentro do Premiere. O painel chama
  // isto SOZINHO quando descobre que o Premiere abriu sem o look — é a rede
  // que faz o look sobreviver a reinstalar o plugin e a testar versão nova.
  //
  // Não passa por rodarPython de propósito: rodarPython tem o guarda «1
  // processamento por vez» (a invariante anti-duplo-disparo do painel), e o
  // registro precisa poder acontecer no meio de qualquer outro trabalho. É uma
  // escrita curta num XML, com backup ao lado, e é idempotente.
  function _gradingArgs(pasta, opcoes, resposta) {
    var cmd = [join(cfg.BRAIN, "cor/grading_presets.py"), "--instalar", "--json"];
    if (pasta) { cmd = cmd.concat(["--pasta", String(pasta)]); }
    if (opcoes && opcoes.locale) { cmd = cmd.concat(["--locale", String(opcoes.locale)]); }
    if (resposta) { cmd = cmd.concat(["--saida", resposta]); }
    return cmd;
  }

  function _gradingLerResposta(arquivo) {
    try { return JSON.parse(fs.readFileSync(arquivo, "utf8")); }
    catch (e) { return null; }
  }

  function _gradingFim(res, rej, dados, erroTexto) {
    if (dados && dados.ok) { res(dados); return; }
    var motivo = (dados && dados.erros && dados.erros.length)
      ? String(dados.erros[0]) : (String(erroTexto || "").replace(/^\s+|\s+$/g, "") ||
        "o registrador não respondeu");
    var erro = new Error(motivo);
    // o painel precisa separar "deu erro" de "falta a permissão do sistema":
    // são duas frases diferentes e dois gestos diferentes na tela
    erro.precisaElevacao = !!(dados && dados.precisaElevacao);
    rej(erro);
  }

  // Registro ELEVADO: em C:\Program Files a ACL da Usuários:(RX) — só
  // Administradores escrevem (medido em 26/08). Start-Process -Verb RunAs abre o
  // pedido de permissão do Windows uma vez; o processo elevado nasce noutro
  // console, então a resposta não volta pelo stdout — vem pelo --saida.
  function _gradingRegistrarElevadoWindows(pasta, opcoes) {
    return new Promise(function (res, rej) {
      var resposta = join(TMP, "grading-registro-" + Date.now() + ".json");
      var alvo = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var lista = (alvo === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat(_gradingArgs(pasta, opcoes, resposta));
      var aspas = [];
      for (var i = 0; i < lista.length; i++) {
        aspas.push("'" + String(lista[i]).replace(/'/g, "''") + "'");
      }
      var script = "$ErrorActionPreference='Stop'; try { $p = Start-Process -FilePath '" +
        String(alvo).replace(/'/g, "''") + "' -ArgumentList @(" + aspas.join(",") +
        ") -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode } " +
        "catch { exit 1223 }";   // 1223 = ERROR_CANCELLED, o usuário disse não
      var p;
      try {
        p = cp.spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass",
          "-NonInteractive", "-Command", script], correnteOpcoesPython(false));
      } catch (e) { rej(new Error("não consegui pedir a permissão do Windows")); return; }
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function (codigo) {
        var dados = _gradingLerResposta(resposta);
        try { fs.unlinkSync(resposta); } catch (eLimpar) {}
        if (Number(codigo) === 1223 && !dados) {
          var negado = new Error("você não deu a permissão do Windows");
          negado.permissaoNegada = true;
          rej(negado);
          return;
        }
        _gradingFim(res, rej, dados, "não consegui registrar com permissão de administrador");
      });
    });
  }

  function _gradingAspasShell(valor) {
    return "'" + String(valor).replace(/'/g, "'\"'\"'") + "'";
  }

  function _gradingAspasAppleScript(valor) {
    return "\"" + String(valor).replace(/\\/g, "\\\\").replace(/\"/g, "\\\"") + "\"";
  }

  // No Mac o arquivo fica protegido dentro do bundle .app. `osascript` abre o
  // diálogo nativo do macOS; a senha é digitada ali e nunca passa pelo painel.
  function _gradingRegistrarElevadoMac(pasta, opcoes) {
    return new Promise(function (res, rej) {
      var resposta = join(TMP, "grading-registro-" + Date.now() + ".json");
      var alvo = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var lista = (alvo === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat(_gradingArgs(pasta, opcoes, resposta));
      var comando = _gradingAspasShell(alvo);
      for (var i = 0; i < lista.length; i++) {
        comando += " " + _gradingAspasShell(lista[i]);
      }
      var script = "do shell script " + _gradingAspasAppleScript(comando) +
        " with administrator privileges";
      var p, erro = "";
      try { p = cp.spawn("osascript", ["-e", script], correnteOpcoesPython(false)); }
      catch (e) { rej(new Error("não consegui pedir a permissão do macOS")); return; }
      if (p.stderr) {
        p.stderr.on("data", function (d) { erro = rabo(erro + d.toString(), 4096); });
      }
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function () {
        var dados = _gradingLerResposta(resposta);
        try { fs.unlinkSync(resposta); } catch (eLimpar) {}
        if (!dados && /\(-128\)|User canceled/i.test(erro)) {
          var negado = new Error("você não confirmou a permissão do macOS");
          negado.permissaoNegada = true;
          rej(negado);
          return;
        }
        _gradingFim(res, rej, dados,
          erro || "não consegui registrar com permissão de administrador");
      });
    });
  }

  // Registra os looks (.cube) do Grading dentro do Premiere. O painel chama
  // isto SOZINHO quando descobre que o Premiere abriu sem o look — é a rede
  // que faz o look sobreviver a reinstalar o plugin, a testar versão nova e
  // (a causa real, medida em 26/08) a uma ATUALIZAÇÃO do Premiere, que troca o
  // arquivo de fábrica e leva os looks junto.
  //
  // Não passa por rodarPython de propósito: rodarPython tem o guarda «1
  // processamento por vez» (a invariante anti-duplo-disparo do painel), e o
  // registro precisa poder acontecer no meio de qualquer outro trabalho.
  function gradingRegistrarLooks(pasta, opcoes) {
    opcoes = opcoes || {};
    if (!isCEP || !cp || typeof cp.spawn !== "function") {
      return Promise.resolve({ ok: true, escreveu: [], alvos: [], erros: [],
        precisaElevacao: false });
    }
    if (opcoes.elevar) {
      return env.isMac ? _gradingRegistrarElevadoMac(pasta, opcoes) :
        _gradingRegistrarElevadoWindows(pasta, opcoes);
    }
    return new Promise(function (res, rej) {
      var exe = _resolverPythonPrincipal() || cfg.PY_MAIN;
      var cmd = (exe === cfg.PY_MAIN ? (cfg.PY_MAIN_ARGS || []) : [])
        .concat(_gradingArgs(pasta, opcoes, ""));
      var p, saida = "", erro = "";
      try { p = cp.spawn(exe, cmd, correnteOpcoesPython(false)); }
      catch (e) { rej(new Error("não consegui falar com o registrador de looks")); return; }
      p.stdout.on("data", function (d) { saida += d.toString(); });
      p.stderr.on("data", function (d) { erro = rabo(erro + d.toString(), 4096); });
      p.on("error", function (e) { rej(new Error(String(e))); });
      p.on("close", function () {
        var dados = null;
        try { dados = JSON.parse(saida.trim() || "null"); } catch (e2) { dados = null; }
        _gradingFim(res, rej, dados, erro);
      });
    });
  }

  var corrente = {
    caminhoPlano: correnteCaminhoPlano, ler: correnteLer,
    encontrarDecupagem: correnteEncontrarDecupagem, viva: correnteViva,
    listarOrigem: correnteListarOrigem, disparar: correnteDisparar,
    formato: correnteFormato, reconferir: correnteReconferir,
    proxiesCamera: correnteProxiesCamera,
    cancelar: correnteCancelar, retomar: correnteRetomar,
    movimentoNasFalas: correnteMovimentoNasFalas,
    marcarAterrissagem: correnteMarcarAterrissagem,
    presetsIngest: proxPresetsIngest, gerarLista: proxGerarLista,
    importarPasta: prepImportarPasta, importarXmls: prepImportarXmls,
    abrirArquivo: abrirArquivo, mostrarNaPasta: mostrarNaPasta
  };

  VIBE.ponte = {
    CANCELADO: CANCELADO,
    corrente: corrente,
    disponivel: function () { return isCEP; },
    ocupado: function () { return !!(currentProc || cancelPending || devTimer || devReject); },
    evalJsx: evalJsx,
    rodarPython: rodarPython,
    gradingRegistrarLooks: gradingRegistrarLooks,
    buscarComponentesRemotos: buscarComponentesRemotos,
    cancelar: cancelar,
    // helpers
    parseOk: parseOk, jsonDe: jsonDe,
    projetoInfo: projetoInfo, pastaTrabalho: pastaTrabalho, caminhoMemoria: caminhoMemoria,
    decuparConfig: decuparConfig,
    reconciliarProjeto: reconciliarProjeto, ancorarProjeto: ancorarProjeto,
    _classificarProjeto: classificarProjeto,
    _registrarAcervosAdotados: registrarAcervosAdotados,
    forkProjeto: forkProjeto, adotarDecupagem: adotarDecupagem, migrarLegado: migrarLegado,
    faxinaAbertura: faxinaAbertura,
    bibliotecaRaiz: bibliotecaRaiz, bibliotecaRaizPadrao: bibliotecaRaizPadrao,
    bibliotecaRaizLegada: bibliotecaRaizLegada, bibliotecaEhLegada: bibliotecaEhLegada,
    definirBibliotecaRaiz: definirBibliotecaRaiz, listarBiblioteca: listarBiblioteca,
    bibliotecaEstado: bibliotecaEstado, guardarNaBiblioteca: guardarNaBiblioteca,
conferirNaBiblioteca: conferirNaBiblioteca,
    caminhoDentroDe: caminhoDentroDe, acervoNaBiblioteca: acervoNaBiblioteca,
    guardarAcervoDoProjeto: guardarAcervoDoProjeto,
    importarAcervo: importarAcervo,
    manifestosDeMovimento: manifestosDeMovimento,
    projetoAtual: function () { return { path: projeto.path, dir: projeto.dir, id: projeto.id, nome: projeto.nome, fonte: projeto.fonte }; },
    lerMemoria: lerMemoria, salvarMemoria: salvarMemoria,
    transacionarMemoria: transacionarMemoria,
    eventosSelecionados: eventosSelecionados,
    coletarManifest: coletarManifest, coletarManifestBin: coletarManifestBin,
    listarBins: listarBins, importarPastaBin: importarPastaBin,
    scanMaterial: scanMaterial,
    criarSequencia: criarSequencia, preencherBrutos: preencherBrutos,
    seqAtiva: seqAtiva, dispararProxies: dispararProxies,
    listarSeqs: listarSeqs, ativarSeq: ativarSeq, removerSeq: removerSeq, colocarTake: colocarTake,
    duplicarSeq: duplicarSeq, inspecionarSeq: inspecionarSeq, renomearSeq: renomearSeq, aplicarClips: aplicarClips,
    importarMidiasDoPlano: importarMidiasDoPlano,
    prepararMidias: prepararMidias,
    proxAoEvento: proxAoEvento, proxies: proxies,
    importarXml: importarXml, gravarTmp: gravarTmp, removerTmp: removerTmp,
    capturarSelecaoTimeline: capturarSelecaoTimeline,
    anexarProxiesDaColeta: anexarProxiesDaColeta,
    anexarProxiesDoManifesto: anexarProxiesDoManifesto,
    anexarProxiesDoPlano: anexarProxiesDoPlano,
    // pares avulsos (a tela de conferência da etapa 2 monta a lista na mão):
    // o motor já existia, mas só era alcançável por manifesto ou plano
    anexarProxiesDePares: anexarProxiesDePares,
    _paresDeProxy: paresDeProxy,
    // atalhos de config
    BRAIN: cfg.BRAIN, JSX: cfg.JSX, VENV_PY: cfg.VENV_PY, TMP: TMP
  };

  // Identidade, faxina e migração só rodam depois do botão explícito da
  // navegação. Aqui permanece apenas a varredura global, segura e best-effort.
  try { varrerOrfaos(false); } catch (eOrfaos) {}
})();
