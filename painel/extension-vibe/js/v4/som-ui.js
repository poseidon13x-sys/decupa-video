/* DECUPA.VIDEO v4 — tela Montar ▸ Som. Dois modos explícitos (spec 2026-08-06):
   «Meus markers» (você corta, o painel arruma) e «Grades da música» (o painel
   lê a batida e monta a régua). O motor legado segue vivo como serviço. */
// ÓRFÃO CARREGADO desde o cutover F6 (B1/B2): morreu a superfície inteira —
// VIBE.somUI.render tinha um host só, a sub-aba «Som» que o nav.js desenhava
// dentro do Montar, e a barra plana «Produzir · Takes · Livre» não tem mais
// essa porta; some junto o acordeão «Acabamento: volume e ducking da montagem»,
// que era o único lugar de superfície a abrir VIBE.estacoes.refinar · substituto
// vivo: a etapa 4 «Música e batida» (produzir-musica.js, que reusa as MESMAS
// portas VIBE.som.* e monta o mesmo motor legado invisível) e o tile «Tratar
// fala + música» da aba Livre · continua vivo no arquivo: resumoComDono (função
// pura, exportada e travada por teste). Nada aqui é apagado sem o dono ver a
// lista: ela mora em brain/tests/test_orfaos_declarados.py e no roteiro
// docs/ux-produzir/ROTEIRO-ACEITE-CUTOVER-F6.md.
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  function h(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (txt != null) { e.textContent = txt; }
    return e;
  }
  function botao(txt, classe, fn) {
    var b = h("button", classe || "som-btn", txt); b.type = "button";
    b.addEventListener("click", function () {
      try {
        var p = fn();
        if (p && p.catch) { p.catch(function () {}); }
      } catch (e) {}
    });
    return b;
  }
  function fmt(t) {
    var s = Math.max(0, Math.round(Number(t) || 0));
    return (Math.floor(s / 60) < 10 ? "0" : "") + Math.floor(s / 60) + ":" +
      (s % 60 < 10 ? "0" : "") + (s % 60);
  }
  function plural(n, um, muitos) { return Number(n) === 1 ? um : muitos; }
  function classeCor(i) { return " som-cor-" + (Math.max(0, Number(i) || 0) % 8); }

  // ==================================================================== B4
  // ESCOLHER A MÚSICA DO DISCO — a janela de arquivo do painel, Mac inclusive.
  //
  // No Windows o «<input type="file">» do CEF abre o Explorer e devolve
  // «File.path» com o caminho absoluto: é o mecanismo comprovado desta base
  // (largada-ui.js:185-190) e nada muda lá. No Mac ele é justamente a porta que
  // falha — a janela do Finder abre e não deixa escolher nada, ou o «change»
  // volta sem «path». Quem caía no «f.name» ficava com o NOME do arquivo no
  // lugar do caminho, que não serve nem pra desenhar a onda nem pra analisar a
  // batida: a escolha morria calada (B4).
  //
  // A porta oficial do CEP pro Finder é «cep.fs.showOpenDialog(Ex)»: SÍNCRONA
  // (roda dentro do próprio clique, sem depender de gesto pendente), devolve
  // caminho absoluto e não passa por «File.path». Três detalhes que o Mac exige
  // e que são a causa raiz do sintoma:
  //   1. o filtro de extensões do CEP vai SEM PONTO (["wav","mp3"]). Com ponto,
  //      com "*.wav" ou com MIME o NSOpenPanel do Mac desabilita TODO arquivo —
  //      a janela abre e não deixa selecionar nada, que é o relato literal.
  //      Por isso aqui o filtro nasce VAZIO e a conferência da extensão é
  //      NOSSA, depois da escolha: nenhum arquivo cinza, nenhuma surpresa;
  //   2. o caminho pode voltar como URL «file://» percent-encoded (espaço vira
  //      %20) — sem decodificar, esse caminho não existe pra ninguém;
  //   3. nada de silêncio: sem caminho legível o chamador recebe o MOTIVO.
  //
  // Contrato: escolherMusica(aoEscolher, aoFalhar)
  //   aoEscolher(caminho) — caminho absoluto, barras normalizadas
  //   aoFalhar(motivo)    — motivo "" quer dizer «o editor cancelou» (nada a
  //                         dizer); qualquer outro texto é recado pro editor.
  var EXT_MUSICA = ["wav", "mp3", "aif", "aiff", "m4a", "aac", "flac", "ogg",
                    "opus", "wma", "mp4", "mov"];
  var ACEITA_INPUT = "audio/*,.wav,.mp3,.aif,.aiff,.m4a,.aac,.flac,.ogg,.wma";
  var TITULO_JANELA = "Escolha a música";

  // "file:///Users/eu/Minha%20Trilha.wav" -> "/Users/eu/Minha Trilha.wav"
  // "file:///C:/Musicas/x.wav"            -> "C:/Musicas/x.wav"
  function caminhoDeDialogo(bruto) {
    var p = String(bruto == null ? "" : bruto);
    if (!p) { return ""; }
    if (/^file:\/\//i.test(p)) {
      p = p.replace(/^file:\/\/(localhost)?/i, "");
      try { p = decodeURIComponent(p); } catch (e) {}
      if (/^\/[A-Za-z]:/.test(p)) { p = p.slice(1); }
    }
    return p.replace(/\\/g, "/");
  }
  function nomeDoCaminho(caminho) {
    var p = caminhoDeDialogo(caminho).replace(/\/+$/, "");
    var ix = p.lastIndexOf("/");
    return ix >= 0 ? p.slice(ix + 1) : p;
  }
  function pareceMusica(caminho) {
    var nome = nomeDoCaminho(caminho), pt = nome.lastIndexOf(".");
    if (pt <= 0) { return false; }
    var ext = nome.slice(pt + 1).toLowerCase();
    for (var i = 0; i < EXT_MUSICA.length; i++) {
      if (EXT_MUSICA[i] === ext) { return true; }
    }
    return false;
  }

  function fsDoCep() {
    try {
      var f = window.cep && window.cep.fs;
      if (!f) { return null; }
      return (f.showOpenDialogEx || f.showOpenDialog) ? f : null;
    } catch (e) { return null; }
  }
  function ehMac() {
    try { return !!(VIBE.env && VIBE.env.isMac); } catch (e) { return false; }
  }
  // null  = esta porta não existe/não respondeu aqui (o chamador tenta a outra)
  // ""    = a janela abriu e o editor cancelou
  // texto = o caminho escolhido
  function pelaJanelaDoCep(titulo) {
    var f = fsDoCep();
    if (!f) { return null; }
    var r = null;
    try {
      r = f.showOpenDialogEx
        ? f.showOpenDialogEx(false, false, titulo, "", [])
        : f.showOpenDialog(false, false, titulo, "", []);
    } catch (e) { return null; }
    if (!r) { return null; }
    if (r.err != null && Number(r.err) !== 0) { return null; }
    var lista = r.data || [];
    if (!lista.length) { return ""; }
    return caminhoDeDialogo(lista[0]);
  }

  function pelaEntradaDeArquivo(aoEscolher, aoFalhar) {
    var inp = null;
    try { inp = document.createElement("input"); } catch (eNovo) { inp = null; }
    if (!inp) { aoFalhar("Não consegui abrir a janela de arquivos."); return; }
    inp.type = "file";
    inp.accept = ACEITA_INPUT;
    inp.style.display = "none";
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      // SEM «f.path» o arquivo é inútil pra nós: não dá pra ler a onda nem
      // rodar o analisar_trilha. Cair no «f.name» (só o nome) era o que fazia a
      // escolha morrer calada — aqui a falha tem nome e saída.
      var caminho = (f && f.path) ? caminhoDeDialogo(f.path) : "";
      if (inp.parentNode) { inp.parentNode.removeChild(inp); }
      if (!f) { aoFalhar(""); return; }
      if (!caminho) {
        aoFalhar("Não consegui ler o caminho de «" + String(f.name || "") +
          "». Traga a música para o projeto e use «Uma que está no projeto», " +
          "ou ponha o clipe na timeline e use «O clipe selecionado na timeline».");
        return;
      }
      aoEscolher(caminho);
    });
    try {
      if (document.body && document.body.appendChild) { document.body.appendChild(inp); }
      inp.click();
    } catch (eClique) {
      if (inp.parentNode) { inp.parentNode.removeChild(inp); }
      aoFalhar("Não consegui abrir a janela de arquivos.");
    }
  }

  function escolherMusica(aoEscolher, aoFalhar) {
    var pego = typeof aoEscolher === "function" ? aoEscolher : function () {};
    var falhou = typeof aoFalhar === "function" ? aoFalhar : function () {};
    function entregar(caminho) {
      if (!pareceMusica(caminho)) {
        falhou("«" + nomeDoCaminho(caminho) + "» não parece um arquivo de " +
          "música. Escolha um .wav, .mp3, .aif, .m4a, .flac ou .aac.");
        return;
      }
      pego(caminhoDeDialogo(caminho));
    }
    // Mac primeiro pela janela do CEP; onde ela não existe (ou não respondeu),
    // o mecanismo de sempre continua valendo — inclusive no Windows inteiro.
    if (ehMac()) {
      var r = pelaJanelaDoCep(TITULO_JANELA);
      if (r === "") { falhou(""); return; }
      if (r) { entregar(r); return; }
    }
    pelaEntradaDeArquivo(entregar, falhou);
  }

  VIBE.somArquivo = {
    escolherMusica: escolherMusica,
    // núcleo puro (testável no Node, sem CEP e sem DOM)
    _caminhoDeDialogo: caminhoDeDialogo,
    _pareceMusica: pareceMusica,
    _EXT_MUSICA: EXT_MUSICA
  };

  // ------------------------------------------------ linguagem visual da casa
  // Padronização 17/ago/2026 (ordem do dono): a tela do Som passa a falar a
  // MESMA língua dos cards-checkbox .fx-chk da Preparar — tile de ícone,
  // título forte, descrição leiga — e os botões declaram o nível na família
  // (primário / secundário / terciário) em vez de cada um inventar a própria
  // pele. Nada de comportamento muda: mesmos elementos, mesmas ações.
  function tile(nome, classe, tamanho) {
    var t = h("span", classe);
    try {
      if (VIBE.icons && VIBE.icons.svg) { t.innerHTML = VIBE.icons.svg(nome, tamanho || 15); }
    } catch (e) {}
    t.setAttribute("aria-hidden", "true");
    return t;
  }

  // cabeçalho padrão de cartão: tile + título + apoio (o apoio some quando não
  // faz sentido, mas o esqueleto é sempre o mesmo).
  function cabecalho(cartao, icone, titulo, apoio) {
    var cab = h("div", "som-cartao-cab");
    cab.appendChild(tile(icone, "som-cartao-ic", 15));
    var txt = h("div", "som-cartao-tit");
    txt.appendChild(h("h3", null, titulo));
    if (apoio) { txt.appendChild(h("div", "som-apoio", apoio)); }
    cab.appendChild(txt);
    cartao.appendChild(cab);
    return cab;
  }

  function resumoComDono(mapa) {
    var ms = (mapa && mapa.musicas) || [], out = [];
    for (var i = 0; i < ms.length; i++) {
      var js = (ms[i].janelas || ms[i].trechos || []);
      if (!(Number(ms[i].bpm_sugerido) > 0) || !js.length) { continue; }
      out.push({ nome: String(ms[i].nome || ""), bpm: ms[i].bpm_sugerido,
        confiavel: ms[i].batida_confiavel === true,
        // base = onde cai a 1ª batida DESTA música na timeline (mesma conta do
        // motor em som.js::contextoDaBatida) — a régua da onda nasce daqui
        base: Number(js[0].inicio) + (Number(ms[i].fase_s) || 0) -
          (Number(js[0].fonte_in) || 0),
        inicio: Number(js[0].inicio), fim: Number(js[js.length - 1].fim), corIdx: i });
    }
    return out;
  }

  function modoSalvo() {
    try { return (VIBE.ponte.lerMemoria() || {}).somModo || "markers"; }
    catch (e) { return "markers"; }
  }

  function indiceDaMusica(mapa, musica) {
    var ms = (mapa && mapa.musicas) || [], i;
    for (i = 0; i < ms.length; i++) {
      if (ms[i] === musica) { return i; }
    }
    for (i = 0; i < ms.length; i++) {
      if (String(ms[i].nome || "") === String(musica && musica.nome || "")) { return i; }
    }
    return 0;
  }

  function render(area) {
    area.innerHTML = "";
    // Serviço invisível: conserva o assistente e a camada canônica sem servir
    // de fonte para nenhum elemento da superfície nova.
    var motor = h("div", "som-motor-legado"), desmontarMotor = null; motor.style.display = "none";
    area.appendChild(motor);
    if (VIBE.estacoes && VIBE.estacoes.montar) { desmontarMotor = VIBE.estacoes.montar(motor); }

    var vista = h("div", "som-vista"), onda = null, cancelar = null, encerrada = false;
    var acabamentoAberto = false;
    // A aba ativa é estado LOCAL desta sessão de render: a memória do projeto
    // só dá o valor inicial (e guarda a preferência pro próximo open). Toda
    // ação repinta — rederivar a aba do disco a cada pintura puxava o editor
    // pra "Grades da música" no meio do trabalho quando a gravação da troca
    // ainda estava em trânsito (bug achado ao vivo pelo dono, 18/08).
    var modoAtivo = modoSalvo() === "grades" ? "grades" : "markers";
    area.appendChild(vista);

    function pintar(st) {
      if (encerrada) { return; }
      if (!vista.parentNode) { if (cancelar) { cancelar(); } return; }
      if (onda && onda.destruir) {
        try { onda.destruir(); } catch (eD) {}
        onda = null;
      }
      vista.innerHTML = "";
      var mapa = st.mapa || {}, musicas = mapa.musicas || [];
      var markers = st.markers || [], drops = [], i;
      for (i = 0; i < markers.length; i++) {
        if (Number(markers[i].cor) === 2) { drops.push(Number(markers[i].t)); }
      }

      var resumo = h("section", "som-resumo");
      resumo.appendChild(h("div", "som-resumo-conta",
        musicas.length + " " + plural(musicas.length, "música", "músicas") + " · " +
        markers.length + " " + plural(markers.length, "marker", "markers")));
      var donos = resumoComDono(mapa), chips = h("div", "som-bpm-chips");
      for (i = 0; i < donos.length; i++) {
        var chip = h("div", "som-bpm-chip" + classeCor(donos[i].corIdx));
        chip.appendChild(h("span", "som-bola"));
        if (donos[i].nome) { chip.appendChild(h("span", "som-bpm-nome", donos[i].nome)); }
        chip.appendChild(h("span", "som-bpm-regiao",
          String(donos[i].bpm).replace(".", ",") + " BPM · " +
          fmt(donos[i].inicio) + "→" + fmt(donos[i].fim)));
        chips.appendChild(chip);
      }
      if (donos.length) {
        resumo.appendChild(chips);
      } else if (!musicas.length) {
        resumo.appendChild(h("div", "som-resumo-vazio",
          "Marque a música na timeline e leia de novo."));
      } else {
        resumo.appendChild(h("div", "som-resumo-vazio", "Batida ainda não confirmada."));
      }
      vista.appendChild(resumo);

      (st.avisos || []).forEach(function (aviso) {
        vista.appendChild(h("div", "som-aviso", aviso));
      });

      var durS = Number(mapa.dur_s) || 0;
      if (musicas.length && durS > 0) {
        var waveHost = h("div", "gd-wv-host som-wave"); vista.appendChild(waveHost);
        if (VIBE.waveform && VIBE.waveform.criar) {
          onda = VIBE.waveform.criar(waveHost, { durS: durS,
            altura: 72, somenteLeitura: true });
          if (mapa.energia && mapa.energia.v && mapa.energia.v.length) {
            onda.setEnvelopeTimeline(mapa.energia, durS);
          }
          onda.setCortes(markers.map(function (m) {
            var t = Number(m.t);
            return { t: t, tipo: "corte",
              foraDeBatida: !(VIBE.som.temBatidaEm && VIBE.som.temBatidaEm(t)) };
          }));
          onda.setDrops(drops);
          onda.setSugestoes(st.sugestoes || []);
          // uma faixa por música (cor do chip) e a régua da batida por região
          var regioes = [], grades = [], iR;
          for (iR = 0; iR < donos.length; iR++) {
            regioes.push({ inicio: donos[iR].inicio, fim: donos[iR].fim,
              corIdx: donos[iR].corIdx, nome: donos[iR].nome });
            if (donos[iR].confiavel) {
              grades.push({ bpm: donos[iR].bpm, fase: donos[iR].base,
                inicio: donos[iR].inicio, fim: donos[iR].fim,
                corIdx: donos[iR].corIdx });
            }
          }
          onda.setRegioes(regioes); onda.setGrades(grades);
        }
        var regua = h("div", "som-tempos");
        regua.appendChild(h("span", null, "00:00"));
        regua.appendChild(h("span", null, fmt(durS / 2)));
        regua.appendChild(h("span", null, fmt(durS)));
        vista.appendChild(regua);
      }

      var modo = modoAtivo;
      var modos = h("div", "som-modos");
      modos.setAttribute("role", "tablist");
      modos.setAttribute("aria-label", "Modo da aba Som");
      function abaModo(id, rotulo) {
        var aba = botao(rotulo, "som-modo" + (modo === id ? " on" : ""), function () {
          modoAtivo = id;
          VIBE.ponte.salvarMemoria({ somModo: id });
          pintar(VIBE.som.dados());
        });
        aba.setAttribute("role", "tab");
        aba.setAttribute("aria-selected", modo === id ? "true" : "false");
        aba.setAttribute("aria-controls", "som-painel-" + id);
        return aba;
      }
      modos.appendChild(abaModo("markers", "Meus markers"));
      modos.appendChild(abaModo("grades", "Grades da música"));
      vista.appendChild(modos);

      var painel = h("div", "som-cartoes");
      painel.id = "som-painel-" + modo;
      painel.setAttribute("role", "tabpanel");
      vista.appendChild(painel);

      if (modo === "markers") {
        var cartaoLer = h("section", "som-cartao");
        cabecalho(cartaoLer, "cortebatida", "Ler e sugerir",
          "Leia o que já marcou ou peça novas sugestões da música.");
        var acoesLer = h("div", "som-acoes");
        var ler = botao("Ler markers da timeline", "som-btn som-btn-pri", VIBE.som.lerMeusCortes);
        var sugerir = botao("Sugerir cortes pela música", "som-btn som-btn-sec", VIBE.som.sugerirMais);
        // dois gestos, nunca «apagar tudo»: os markers do editor e as guias do
        // DECUPA são coisas diferentes (gravação de 25/08)
        var apagarMeus = botao("Apagar meus markers", "som-btn som-btn-ter", VIBE.som.apagarMeusMarkers);
        var apagarGuias = botao("Apagar guias do DECUPA", "som-btn som-btn-ter", VIBE.som.apagarGuiasDoPlugin);
        ler.disabled = sugerir.disabled = apagarMeus.disabled = apagarGuias.disabled = !!st.ocupado;
        acoesLer.appendChild(ler); acoesLer.appendChild(sugerir);
        acoesLer.appendChild(apagarMeus); acoesLer.appendChild(apagarGuias);
        cartaoLer.appendChild(acoesLer);
        if ((st.sugestoes || []).length) {
          var linhaSug = h("div", "som-sugestoes-linha");
          linhaSug.appendChild(h("span", null, st.sugestoes.length + " " +
            plural(st.sugestoes.length, "sugestão pronta", "sugestões prontas")));
          var confirmar = botao("Adicionar " + st.sugestoes.length + " sugestões",
            "som-btn som-btn-sec som-sugestoes", VIBE.som.adicionarSugestoes);
          confirmar.disabled = !!st.ocupado;
          linhaSug.appendChild(confirmar); cartaoLer.appendChild(linhaSug);
        }
        painel.appendChild(cartaoLer);

        var cartaoQuant = h("section", "som-cartao");
        cabecalho(cartaoQuant, "colabatida", "Quantizar",
          "Régua fixa 1/16 · move os markers, não os cortes");
        var quant = botao("Quantizar meus markers", "som-btn som-btn-ter", VIBE.som.quantizar);
        quant.disabled = !!st.ocupado || !st.mapa || !markers.length;
        cartaoQuant.appendChild(quant);
        // o desfazer só existe enquanto há uma quantização DESTA timeline pra
        // devolver — senão o botão seria uma promessa vazia
        var uq = st.ultimaQuantizacao;
        if (uq && (uq.plano || []).length && st.contexto &&
            String(uq.sequenceID) === String(st.contexto.sequenceID)) {
          var desfazer = botao("Desfazer quantização", "som-btn som-btn-sec",
            VIBE.som.desfazerQuantizacao);
          desfazer.disabled = !!st.ocupado;
          cartaoQuant.appendChild(desfazer);
        }
        painel.appendChild(cartaoQuant);

        var cartaoDrops = h("section", "som-cartao");
        cabecalho(cartaoDrops, "burst", "Drops",
          "Playhead sobre o marker; ele vira roxo e continua sendo o mesmo marker.");
        var listaDrops = h("div", "som-drop-lista");
        if (drops.length) {
          for (i = 0; i < drops.length; i++) {
            var dona = VIBE.som._musicaSob(drops[i], mapa);
            var nomeDona = String(dona && dona.nome || "");
            listaDrops.appendChild(h("div",
              "som-drop" + classeCor(indiceDaMusica(mapa, dona)),
              "◆ " + fmt(drops[i]) + (nomeDona ? " (" + nomeDona + ")" : "")));
          }
        } else {
          listaDrops.appendChild(h("div", "som-drop-vazio", "Nenhum drop marcado."));
        }
        cartaoDrops.appendChild(listaDrops);
        var drop = botao("Marcar drop no playhead", "som-btn som-btn-ter", VIBE.som.promoverDrop);
        drop.disabled = !!st.ocupado || !st.contexto || !markers.length;
        cartaoDrops.appendChild(drop); painel.appendChild(cartaoDrops);
      } else {
        var cartaoGrades = h("section", "som-cartao som-cartao-grades");
        cabecalho(cartaoGrades, "montar", "Grades desta timeline",
          "Uma grade por música — é ela que manda no ritmo da montagem.");
        // A lista é a MESMA do fluxo legado (fluxo.js::renderCamadas), agora
        // desenhada aqui em vez de ficar escondida no motor.
        var lista = h("div", "som-grades-lista");
        cartaoGrades.appendChild(lista);
        if (VIBE.fluxoGrade && VIBE.fluxoGrade.renderListaGrades) {
          VIBE.fluxoGrade.renderListaGrades(lista, { aoMudar: function () { render(area); } });
        }
        var nova = botao("+ Nova grade (outra música)", "som-btn som-btn-pri", function () {
          VIBE.som.abrirAnaliseAutomatica(lista, function () { render(area); });
        });
        cartaoGrades.appendChild(nova);
        cartaoGrades.appendChild(h("div", "som-grades-nota",
          "Outra música = outra grade. Cada grade manda da sua 1ª batida até a próxima."));
        painel.appendChild(cartaoGrades);

        var cartaoRegiao = h("section", "som-cartao som-cartao-regiao");
        cabecalho(cartaoRegiao, "janela", "Montar por região",
          "Quer rodar o Diretor IA só num pedaço? Arme uma região; o Diretor monta só ali e não toca no resto.");
        var camadas = VIBE.fluxoGrade && VIBE.fluxoGrade.camadasDaSequencia
          ? VIBE.fluxoGrade.camadasDaSequencia() : [];
        (camadas || []).forEach(function (cam) {
          var r = VIBE.fluxoGrade.regiaoDaCamada(cam.id);
          if (!r) { return; }
          cartaoRegiao.appendChild(botao("▸ Diretor só em " + r.nome +
            " (" + fmt(r.inicio) + " → " + fmt(r.fim) + ")", "som-btn som-btn-ter", function () {
              VIBE.ponte.salvarMemoria({ regiaoArmada: { camadaId: r.camadaId,
                inicio: r.inicio, fim: r.fim, nome: r.nome, armadoEm: Date.now() } });
              if (VIBE.ui && VIBE.ui.toast) {
                VIBE.ui.toast("Região armada — o Diretor vai montar só " + r.nome + ".", "ok");
              }
              if (VIBE.estado && VIBE.estado.patch) {
                VIBE.estado.patch({ nav: { aba: "montar", montarAba: "diretor" } });
              }
              if (VIBE.nav && VIBE.nav.irAba) { VIBE.nav.irAba("montar", true); }
            }));
        });
        painel.appendChild(cartaoRegiao);
      }

      // barra de status: ícone + texto em elementos próprios (era uma frase
      // crua num retângulo). A MENSAGEM é a mesma — só ganhou hierarquia.
      var status = h("div", "som-status" + (st.erro ? " erro" : ""));
      status.setAttribute("role", "status");
      status.appendChild(tile(st.erro ? "aviso" : (st.ocupado ? "sino" : "check"),
        "som-status-ic", 13));
      status.appendChild(h("span", "som-status-txt",
        st.ocupado ? "Aguarde · " + st.mensagem : st.mensagem));
      vista.appendChild(status);

      var acabamentoBtn = botao("", "som-btn som-btn-ter som-acabamento-btn", function () {
        acabamentoAberto = !acabamentoAberto;
        pintar(VIBE.som.dados());
      });
      acabamentoBtn.appendChild(tile("refinar", "som-acabamento-ic", 14));
      acabamentoBtn.appendChild(h("span", "som-acabamento-lbl",
        "Acabamento: volume e ducking da montagem"));
      acabamentoBtn.setAttribute("aria-expanded", acabamentoAberto ? "true" : "false");
      vista.appendChild(acabamentoBtn);
      if (acabamentoAberto && VIBE.estacoes && VIBE.estacoes.refinar) {
        var acabamento = h("section", "som-acabamento");
        vista.appendChild(acabamento);
        VIBE.estacoes.refinar(acabamento,
          { id: "refinar", nome: "Refinar", familia: "lar" });
      }
    }
    cancelar = VIBE.som.assinar(pintar);
    return function () {
      if (encerrada) { return; }
      encerrada = true;
      if (cancelar) { cancelar(); cancelar = null; }
      if (typeof desmontarMotor === "function") { desmontarMotor(); desmontarMotor = null; }
      if (onda && onda.destruir) {
        try { onda.destruir(); } catch (eD) {}
        onda = null;
      }
    };
  }

  VIBE.somUI = { render: render, resumoComDono: resumoComDono };
})();
