/* DECUPA.VIDEO v4 — componentes-remotos-estado.js
   Estado dos dois componentes remotos públicos (Narrativa e transições) no
   painel. São ZIPs públicos sem autenticação, obtidos/colocados pelo motor
   transacional (installer/commercial.py, Tarefas 9-15 do plano) FORA do
   payload local do instalador principal (dieta do instalador) -- o painel
   nunca baixa nada sozinho, só lê o estado que o motor já escreveu e, quando
   preciso, pede pra ele rodar de novo (ver ponte.js, buscarComponentesRemotos,
   Tarefa 18).

   Fonte de leitura: remote-assets-progress.json, um diretório IRMÃO de
   product_root/current (InstallLayout.remote_assets_progress_file em
   installer/commercial.py), atualizado a cada passo de
   _place_remote_assets/fetch_remote_assets -- esse arquivo foi desenhado
   desde a Tarefa 12 (decisão 1 do orquestrador) exatamente para o painel
   fazer poll. config.json (gravado por _stage(), lido por config.js como
   VIBE.config) só carrega projectRoot/pythonPath/version/extraPath/
   ffmpegDir -- nunca o bloco remote_assets -- por isso não serve de fonte
   aqui: usar outro arquivo seria inventar um contrato que a implementação
   real (Lotes C/D) não grava.

   Padrão da tela: mapa estado -> {tom,titulo,
   ajuda,cta} + pintar. Sem módulos, sem build, tudo pendurado em
   window.VIBE. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ui = VIBE.ui;

  // IDs exatamente como o manifesto do instalador principal declara em
  // remote_assets[].id (D2 do plano; _place_remote_assets/fetch_remote_assets
  // em installer/commercial.py usam os mesmos IDs como chave de estado).
  var ID_NARRATIVA = "narrativa-runtime";
  var ID_TRANSICOES = "proprietary-transitions";

  var ATIVOS = [
    { id: ID_NARRATIVA, classe: "comp-remotos-narrativa", rotulo: "Narrativa" },
    { id: ID_TRANSICOES, classe: "comp-remotos-transicoes", rotulo: "Transições" }
  ];

  function h(tag, classe, texto) {
    var el = document.createElement(tag);
    if (classe) { el.className = classe; }
    if (texto != null) { el.textContent = String(texto); }
    return el;
  }

  function injetarCss() {
    if (document.getElementById("decupa-componentes-remotos-css")) { return; }
    var style = document.createElement("style");
    style.id = "decupa-componentes-remotos-css";
    style.textContent =
      ".cr-box{margin:12px 0 16px;padding:12px;border:1px solid var(--linha2);border-radius:var(--raio);background:rgba(255,255,255,.025)}" +
      ".cr-head{margin-bottom:9px}.cr-head b{font-size:13px}" +
      ".cr-item{margin:0 0 10px;padding:9px 0;border-top:1px solid var(--linha2)}.cr-item:first-of-type{border-top:none;padding-top:0}" +
      ".cr-linha{display:flex;align-items:center;gap:8px;margin-bottom:3px}.cr-linha b{font-size:12.5px}" +
      ".cr-dot{width:8px;height:8px;border-radius:50%;background:#7c8493;box-shadow:0 0 0 3px rgba(124,132,147,.12);flex:none}" +
      ".cr-ok .cr-dot{background:#57d6ad;box-shadow:0 0 0 3px rgba(87,214,173,.14)}" +
      ".cr-warn .cr-dot{background:#f0b56b;box-shadow:0 0 0 3px rgba(240,181,107,.14)}" +
      ".cr-bad .cr-dot{background:#f07878;box-shadow:0 0 0 3px rgba(240,120,120,.14)}" +
      ".cr-ajuda{color:var(--texto2);font-size:11px;line-height:1.35;margin:0 0 7px}" +
      ".cr-caminho{color:var(--texto2);font-size:11px;line-height:1.35;margin:0 0 7px;word-break:break-all}" +
      ".cr-diag{font-size:11.5px;line-height:1.35;margin:7px 0 0}" +
      ".cr-diag-aviso{color:#f0b56b}" +
      ".cr-diag-em{color:var(--texto2);font-size:10.5px;margin:2px 0 0}";
    document.head.appendChild(style);
  }

  // ---------- leitura do progresso ----------
  function caminhoProgresso() {
    var env = VIBE.env, cfg = VIBE.config;
    if (!env || !cfg || !cfg.PROJECT || !env.dirname || !env.join) { return null; }
    return env.join(env.dirname(cfg.PROJECT), "remote-assets-progress.json");
  }

  function lerProgresso() {
    var env = VIBE.env;
    var caminho = caminhoProgresso();
    if (!env || !env.fs || !caminho) { return null; }
    try {
      if (!env.fs.existsSync(caminho)) { return null; }
      var txt = env.fs.readFileSync(caminho, "utf8");
      if (txt && txt.charCodeAt(0) === 0xFEFF) { txt = txt.slice(1); }
      var dado = JSON.parse(txt);
      if (!dado || typeof dado !== "object" || !dado.assets) { return null; }
      return dado;
    } catch (e) { return null; }
  }

  function statusBruto(id) {
    var env = VIBE.env;
    if (!env || !env.isCEP) { return null; }
    var progresso = lerProgresso();
    if (!progresso) { return null; }
    var item = progresso.assets[id];
    return item && typeof item === "object" ? item : null;
  }

  // Achado ao vivo (bateria R7, item R7-02): remote-assets-progress.json só
  // existe quando o motor TRANSACIONAL do instalador comercial rodou
  // (installer/commercial.py) — numa máquina onde cfg.PROJECT já É o
  // projectRoot (checkout de desenvolvimento, não um product_root/current
  // instalado), esse ledger nunca existe: a pasta IRMÃ de projectRoot onde
  // ele é procurado nem corresponde a nada nesse layout. Sem o ledger, o
  // status cai sempre em "ausente" — mesmo com transicoes/ completo e válido
  // no disco (catalogo_transicoes.json + lib/overlays reais). Fallback: se o
  // ledger não confirma, confere a biblioteca de verdade no disco com o
  // MESMO validador que jsx/../portas.js usa pra carregar o catálogo pra
  // aplicar (um contrato só do que é "válido", sem reinventar).
  // Correção Mac 2026-08-20 (B3): a Narrativa sofria do MESMO problema, e
  // pior -- ela nem tinha o fallback. Sem ledger (bancada, checkout de dev,
  // instalação por espelhamento) a fala ficava bloqueada para sempre com "A
  // Narrativa ainda não foi instalada", mesmo com o interpretador da narrativa
  // instalado e funcionando no disco. A verdade honesta aqui é a MESMA que o
  // painel usa na hora de rodar: config.js::VENV_PY, que já resolve os dois
  // layouts (narrativa_root/narrativa/bin/python3 do componente remoto e
  // PROJECT/.venv-narrativa do instalador leve). Se o interpretador existe, a
  // Narrativa roda -- e um gate que dissesse o contrário estaria mentindo.
  function narrativaInstaladaNoDisco() {
    try {
      var env = VIBE.env, cfg = VIBE.config;
      if (!env || !env.fs || !env.fs.existsSync || !cfg || !cfg.VENV_PY) { return false; }
      return !!env.fs.existsSync(cfg.VENV_PY);
    } catch (e) { return false; }
  }

  function instaladaLocalmenteSemLedger(id) {
    if (id === ID_NARRATIVA) { return narrativaInstaladaNoDisco(); }
    if (id !== ID_TRANSICOES) { return false; }
    try {
      return !!(VIBE.portas && VIBE.portas.catalogoTransicoesLocal &&
        VIBE.portas.catalogoTransicoesLocal().ok);
    } catch (e) { return false; }
  }

  // Tabela D4 do plano (estados do painel), com os nomes reais que
  // _write_remote_assets_progress grava (checking_offline/downloading/
  // verifying/placed/already_placed/unavailable) mais o caso de update D6.
  var MAPA = {
    ausente: { tom: "warn", titulo: "não instalada", ajuda: "Veja como instalar para liberar este recurso.", cta: "Como instalar" },
    checking_offline: { tom: "", titulo: "procurando localmente…", ajuda: "Conferindo se já existe uma cópia válida.", cta: null },
    downloading: { tom: "", titulo: "baixando…", ajuda: "Pode levar alguns minutos.", cta: null },
    verifying: { tom: "", titulo: "verificando integridade…", ajuda: "Conferindo o SHA-256 do arquivo obtido.", cta: null },
    placed: { tom: "ok", titulo: "instalada", ajuda: "Pronta para uso.", cta: null },
    already_placed: { tom: "ok", titulo: "instalada", ajuda: "Pronta para uso.", cta: null },
    unavailable: { tom: "bad", titulo: "não consegui baixar", ajuda: "Verifique sua conexão e tente de novo.", cta: "Tentar novamente" },
    update_available_use_fetch_remote_assets: { tom: "warn", titulo: "atualização disponível", ajuda: "Uma versão mais nova está disponível.", cta: "Buscar atualização" }
  };

  // Estados em que vale perguntar ao DISCO: o motor diz que o componente não
  // está lá ("ausente" = ledger nem existe; "unavailable" = a última tentativa
  // de obter falhou). Nos dois casos o disco pode desmentir — e desmentindo,
  // ele ganha: o que decide se a fala roda é o arquivo estar lá, não o
  // histórico do baixador. Fora dessa lista o ledger é a verdade mais fresca
  // (baixando/verificando em andamento, ou instalado com atualização pendente).
  var SEM_COMPONENTE = { ausente: 1, unavailable: 1 };

  function modelo(ativo) {
    var bruto = statusBruto(ativo.id);
    var status = (bruto && bruto.status) || "ausente";
    if (ativo.id === ID_NARRATIVA) {
      // O ledger registra a última colocação, não a existência atual. Para a
      // Narrativa, o interpretador no disco sempre vence: sem ele, "placed"
      // antigo não libera a fala nem pinta um sucesso falso. Estados de uma
      // operação em andamento continuam visíveis e não são reescritos.
      var existeNarrativa = narrativaInstaladaNoDisco();
      if (status === "placed" || status === "already_placed") {
        status = existeNarrativa ? "already_placed" : "ausente";
      } else if (SEM_COMPONENTE[status] === 1 && existeNarrativa) {
        status = "already_placed";
      }
    } else if (ativo.id === ID_TRANSICOES) {
      // O ledger também é só histórico para Transições: "placed" não prova
      // que MP4/thumb/WAV continuam no disco. Use o mesmo catálogo validado
      // que a ferramenta abre, tal como a Narrativa valida seu interpretador.
      if (status === "placed" || status === "already_placed") {
        status = instaladaLocalmenteSemLedger(ativo.id) ? "already_placed" : "ausente";
      } else if (SEM_COMPONENTE[status] === 1 && instaladaLocalmenteSemLedger(ativo.id)) {
        status = "already_placed";
      }
    } else if (SEM_COMPONENTE[status] === 1 && instaladaLocalmenteSemLedger(ativo.id)) {
      status = "already_placed";
    }
    var linha = MAPA[status] || MAPA.ausente;
    var extra = "";
    if (status === "downloading" && bruto && bruto.bytes_total) {
      var pct = Math.max(0, Math.min(100, Math.round((bruto.bytes_done || 0) / bruto.bytes_total * 100)));
      extra = " (" + pct + "%)";
    }
    var instalada = status === "placed" || status === "already_placed";
    var emAndamento = status === "downloading" || status === "checking_offline" || status === "verifying";
    return {
      tom: linha.tom, titulo: ativo.rotulo + " — " + linha.titulo + extra,
      ajuda: linha.ajuda, cta: linha.cta, status: status,
      instalada: instalada, emAndamento: emAndamento
    };
  }

  function instalado(id) {
    var env = VIBE.env;
    if (!env || !env.isCEP) { return true; } // dev/browser harness nunca bloqueia
    var ativo = ATIVOS.filter(function (a) { return a.id === id; })[0];
    if (!ativo) { return false; }
    return modelo(ativo).instalada;
  }

  function exigir(id, rotulo, classe) {
    if (instalado(id)) { return true; }
    if (VIBE.recusa && VIBE.recusa.avisar) {
      VIBE.recusa.avisar(rotulo + " ainda não foi instalada.", {
        tipo: "info", destino: "config", foco: "." + classe
      });
    } else if (ui && ui.toast) {
      ui.toast(rotulo + " ainda não foi instalada.", "info");
    }
    return false;
  }

  // ---------- diagnóstico honesto do motor da Narrativa (wp7d / D1) ----------
  // "Instalada" não responde as duas perguntas que o editor faz quando a fala
  // demora: QUAL dos layouts possíveis está valendo (componente remoto em
  // narrativa_root x venv instalada em %LOCALAPPDATA%) e se o torch usa a
  // placa de vídeo. O painel não tem como saber nenhuma das duas de fora: a
  // resposta mora dentro do interpretador que rodaria a transcrição. Por isso
  // o caminho resolvido é publicado direto (config.js já escolheu o candidato)
  // e o resto vem de brain/narrativa/diagnostico.py rodando DENTRO da venv da
  // Narrativa -- uma linha de JSON puro que ponte.js colhe em ultimaJson.
  // Este botão só relata: quem instala continua sendo o CTA "Baixar".
  var CHAVE_DIAG = "narrativaDiagnostico";
  var diagRodando = false;
  var diagMemoria = null;   // rede de segurança p/ harness sem VIBE.estado

  // Caminho + id do candidato que config.js elegeu. Sem VENV_PY_ID (config
  // antigo em cache) o id é reconciliado pela lista de candidatos -- nunca
  // inventado: um nome de layout errado é pior que nenhum.
  function candidatoDaNarrativa() {
    var cfg = VIBE.config || {};
    var caminho = String(cfg.VENV_PY || "");
    if (!caminho) { return null; }
    var id = String(cfg.VENV_PY_ID || "");
    if (!id) {
      var lista = cfg.NARRATIVA_PY_CANDIDATES;
      if (lista && lista.length) {
        for (var i = 0; i < lista.length; i++) {
          if (lista[i] && String(lista[i].caminho) === caminho) { id = String(lista[i].id || ""); break; }
        }
      }
    }
    return { caminho: caminho, id: id };
  }

  function agoraIso() {
    try { return new Date().toISOString(); } catch (e) { return ""; }
  }

  function horaCurta(iso) {
    try {
      var d = new Date(iso);
      var t = d.getTime();
      if (!t && t !== 0) { return ""; }
      if (isNaN(t)) { return ""; }
      var hh = String(d.getHours()), mm = String(d.getMinutes());
      if (hh.length < 2) { hh = "0" + hh; }
      if (mm.length < 2) { mm = "0" + mm; }
      return hh + ":" + mm;
    } catch (e) { return ""; }
  }

  function lerDiagnosticoGuardado() {
    try {
      var salvo = (VIBE.estado && VIBE.estado.get) ? VIBE.estado.get(CHAVE_DIAG) : null;
      if (salvo && typeof salvo === "object") { return salvo; }
    } catch (e) {}
    return diagMemoria;
  }

  // Guarda texto+tom+em SEMPRE juntos: estado.patch mescla em profundidade, e
  // um objeto parcial deixaria pedaço do diagnóstico anterior sobrevivendo
  // dentro do novo (device de uma máquina, torch de outra rodada).
  function guardarDiagnostico(texto, tom) {
    var diag = { texto: String(texto || ""), tom: String(tom || "ok"), em: agoraIso() };
    diagMemoria = diag;
    try {
      if (VIBE.estado && VIBE.estado.patch) {
        var pacote = {};
        pacote[CHAVE_DIAG] = diag;
        VIBE.estado.patch(pacote);
      }
    } catch (e) {}
    return diag;
  }

  var SEM_RESPOSTA = "não consegui conferir agora: o motor não respondeu.";

  function lerDiagnostico(json) {
    if (!json || typeof json !== "object") { return { texto: SEM_RESPOSTA, tom: "aviso" }; }
    if (!json.ok) {
      var motivo = String(json.motivo || "").trim();
      return { texto: motivo || SEM_RESPOSTA, tom: "aviso" };
    }
    var torch = String(json.torch || "").trim();
    var cabeca = "torch " + (torch || "instalado");
    var texto;
    if (json.cuda) {
      var device = String(json.device || "").trim();
      texto = cabeca + " · GPU: " + (device || "placa de vídeo");
    } else {
      // D4: no WP7 o produto DIZ a verdade sobre CPU/GPU, não promete CUDA.
      texto = cabeca + " · CPU — a build instalada não tem CUDA; a GPU entra na próxima etapa";
    }
    // O motor pode carregar e ainda faltar coisa (o ffmpeg, por exemplo:
    // diagnostico.py devolve ok=true com motivo preenchido). Engolir esse
    // recado deixaria o card verde numa máquina onde a fala vai falhar --
    // o oposto do "diagnóstico honesto" que este card existe pra ser.
    var motivo = String(json.motivo || "").trim();
    if (motivo) { return { texto: texto + " — " + motivo, tom: "aviso" }; }
    return { texto: texto, tom: "ok" };
  }

  // Língua leiga sempre (mesma lei de buscar()): stderr cru do Python é ruído
  // técnico. Uma mensagem que já nasceu leiga (ponte ocupada, por exemplo)
  // passa inteira; o resto vira uma frase honesta e o detalhe vai pro console.
  function erroLeigo(erro) {
    var txt = "";
    try { txt = String((erro && erro.message) || erro || ""); } catch (e) { txt = ""; }
    txt = txt.replace(/\s+/g, " ").replace(/^Error:\s*/, "").trim();
    if (!txt || txt.length > 160 || /[A-Za-z]:[\\\/]|Errno|Traceback|\.py\b/.test(txt)) {
      return "tente de novo em instantes.";
    }
    return txt;
  }

  function podeConferirMotor() {
    return !!(VIBE.ponte && typeof VIBE.ponte.rodarPython === "function");
  }

  function conferirMotor(aoMudar) {
    aoMudar = (typeof aoMudar === "function") ? aoMudar : function () {};
    if (diagRodando) { return Promise.resolve(null); }
    if (!podeConferirMotor()) {
      guardarDiagnostico("não consegui conferir agora: o painel não está conectado ao motor.", "aviso");
      aoMudar();
      return Promise.resolve(null);
    }
    var cfg = VIBE.config || {};
    var script = String(cfg.BRAIN || "") + "/narrativa/diagnostico.py";
    diagRodando = true;
    aoMudar();
    return VIBE.ponte.rodarPython(script, [], function () {}, { venv: true }).then(function (retorno) {
      diagRodando = false;
      var lido = lerDiagnostico(retorno && retorno.ultimaJson);
      guardarDiagnostico(lido.texto, lido.tom);
      aoMudar();
      return lido;
    }, function (erro) {
      diagRodando = false;
      try { console.error("[DECUPA.VIDEO] conferir o motor falhou:", erro); } catch (eLog) {}
      guardarDiagnostico("não consegui conferir agora: " + erroLeigo(erro), "aviso");
      aoMudar();
      return null;
    });
  }

  function pintarMotor(linha, repintar) {
    var cand = candidatoDaNarrativa();
    if (cand && cand.caminho) {
      linha.appendChild(h("p", "cr-caminho mono",
        "em " + cand.caminho + (cand.id ? " (" + cand.id + ")" : "")));
    }
    if (!podeConferirMotor() || !ui || !ui.botao) { return; }
    var botao = ui.botao("conferir o motor", {
      familia: "blu",
      onClick: function () {
        if (diagRodando) { return; }
        conferirMotor(repintar);
      }
    });
    if (diagRodando) { botao.disabled = true; }
    linha.appendChild(botao);
    if (diagRodando) {
      linha.appendChild(h("p", "cr-diag", "conferindo…"));
      return;
    }
    var salvo = lerDiagnosticoGuardado();
    if (!salvo || !salvo.texto) { return; }
    linha.appendChild(h("p", "cr-diag" + (salvo.tom === "aviso" ? " cr-diag-aviso" : ""), salvo.texto));
    var hora = horaCurta(salvo.em);
    if (hora) { linha.appendChild(h("p", "cr-diag-em", "conferido às " + hora)); }
  }

  // ---------- render ----------
  function render(host) {
    injetarCss();
    var caixa = h("section", "cr-box");
    var cabeca = h("div", "cr-head");
    cabeca.appendChild(h("b", "", "Componentes remotos"));
    caixa.appendChild(cabeca);
    var linhas = {};
    ATIVOS.forEach(function (ativo) {
      var linha = h("div", "cr-item " + ativo.classe);
      linhas[ativo.id] = linha;
      caixa.appendChild(linha);
    });
    host.appendChild(caixa);

    var pollTimer = null;

    function repintar() {
      var algumEmAndamento = false;
      ATIVOS.forEach(function (ativo) {
        var view = modelo(ativo);
        var linha = linhas[ativo.id];
        linha.innerHTML = "";
        linha.className = "cr-item " + ativo.classe + (view.tom ? " cr-" + view.tom : "");
        var cabecaLinha = h("div", "cr-linha");
        cabecaLinha.appendChild(h("span", "cr-dot"));
        cabecaLinha.appendChild(h("b", "", view.titulo));
        linha.appendChild(cabecaLinha);
        linha.appendChild(h("p", "cr-ajuda", view.ajuda));
        if (view.cta) {
          linha.appendChild(ui.botao(view.cta, {
            familia: "blu",
            onClick: function () { VIBE.componentesRemotos.buscar(ativo.id); }
          }));
        }
        // Só a Narrativa tem motor pra conferir, e só faz sentido perguntar
        // quando ela está de fato no disco (wp7d / D1).
        if (ativo.id === ID_NARRATIVA && view.instalada) { pintarMotor(linha, repintar); }
        if (view.emAndamento) { algumEmAndamento = true; }
      });
      if (algumEmAndamento && !pollTimer) {
        pollTimer = setInterval(repintar, 1500);
      } else if (!algumEmAndamento && pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    repintar();
    return caixa;
  }

  VIBE.componentesRemotos = {
    ID_NARRATIVA: ID_NARRATIVA,
    ID_TRANSICOES: ID_TRANSICOES,
    render: render,
    estado: function (id) {
      var ativo = ATIVOS.filter(function (a) { return a.id === id; })[0];
      return ativo ? modelo(ativo) : null;
    },
    instalado: instalado,
    narrativaDisponivel: function () { return instalado(ID_NARRATIVA); },
    transicoesDisponivel: function () { return instalado(ID_TRANSICOES); },
    exigirNarrativa: function () { return exigir(ID_NARRATIVA, "A Narrativa (transcrição de fala)", "comp-remotos-narrativa"); },
    // wp7d / D1: diagnóstico do motor da fala. Só lê e relata -- nunca baixa
    // nem instala (isso é do CTA "Baixar"/buscar()).
    conferirMotor: conferirMotor,
    diagnosticoNarrativa: lerDiagnosticoGuardado,
    caminhoNarrativa: candidatoDaNarrativa,
    exigirTransicoes: function () { return exigir(ID_TRANSICOES, "A biblioteca de transições", "comp-remotos-transicoes"); },
    // Tarefa 18: dispara a mesma ação fetch-remote-assets do motor
    // transacional (installer/commercial.py) via ponte.js -- nunca uma
    // lógica de download paralela do painel.
    buscar: function (id) {
      if (!VIBE.ponte || typeof VIBE.ponte.buscarComponentesRemotos !== "function") {
        if (ui && ui.toast) { ui.toast("Mecanismo de instalação indisponível.", "erro"); }
        return Promise.reject(new Error("mecanismo de instalação indisponível"));
      }
      return VIBE.ponte.buscarComponentesRemotos(id).then(function (resultado) {
        if (ui && ui.toast) { ui.toast("Busca dos componentes remotos iniciada.", "info"); }
        return resultado;
      }, function (erro) {
        // Língua leiga sempre (lei do produto): o erro pode vir do stderr cru
        // do processo Python (caminho de arquivo, "Errno 2" etc.) -- isso é
        // ruído técnico, nunca conteúdo pra colar na cara do usuário. O
        // detalhe completo vai só pro console, pra quem for investigar.
        try { console.error("[DECUPA.VIDEO] buscarComponentesRemotos falhou:", erro); } catch (eLog) {}
        if (ui && ui.toast) {
          ui.toast(erro && erro.orientacao ? erro.orientacao :
            "Não consegui verificar os componentes agora. Tente de novo em instantes.",
            erro && erro.orientacao ? "info" : "erro");
        }
        throw erro;
      });
    }
  };
})();
