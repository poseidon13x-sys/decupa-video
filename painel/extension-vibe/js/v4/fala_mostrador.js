/* DECUPA.VIDEO v4 — lógica pura do mostrador de fala.
   Sem DOM: seleção word-level, contador do teto e projeção das janelas na onda. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var EPS = 1e-9;

  function copiarPalavra(palavra) {
    var copia = {};
    var chave;
    for (chave in palavra) {
      if (Object.prototype.hasOwnProperty.call(palavra, chave)) {
        copia[chave] = palavra[chave];
      }
    }
    return copia;
  }

  function textoDasPalavras(palavras) {
    return palavras.map(function (palavra) {
      return String(palavra.word || "").replace(/^\s+|\s+$/g, "");
    }).join(" ");
  }

  function falaSelecaoParaBloco(take, iPalavraIni, iPalavraFim) {
    var todas = (take && take.palavras) || [];
    var inicio = Number(iPalavraIni);
    var fim = Number(iPalavraFim);
    var palavras;
    if (inicio % 1 !== 0 || fim % 1 !== 0 || inicio < 0 || fim < inicio ||
        fim >= todas.length) {
      throw new Error("selecione palavras válidas para criar o bloco de fala");
    }
    palavras = todas.slice(inicio, fim + 1).map(copiarPalavra);
    return {
      src: take.src,
      in_s: palavras[0].start,
      out_s: palavras[palavras.length - 1].end,
      palavras: palavras,
      texto: textoDasPalavras(palavras),
      destino: null
    };
  }

  function falaContador(roteiro) {
    var blocos = (roteiro && roteiro.blocos) || [];
    var usado = 0;
    var teto = Number(roteiro && roteiro.teto_s);
    blocos.forEach(function (bloco) {
      usado += falaDuracaoBloco(bloco);
    });
    return { usado_s: usado, teto_s: teto, estouro: usado > teto + EPS };
  }

  function falaProjetarJanelas(roteiro, durS, larguraPx) {
    var blocos = (roteiro && roteiro.blocos) || [];
    var duracao = Number(durS);
    var largura = Number(larguraPx);
    var cursor = 0;
    var escala;
    if (!(duracao > 0) || !(largura >= 0)) { return []; }
    escala = largura / duracao;
    return blocos.map(function (bloco) {
      var durBloco = Number(bloco.out_s) - Number(bloco.in_s);
      var janela;
      if (bloco.destino !== null && bloco.destino !== undefined) {
        cursor = Number(bloco.destino);
      }
      janela = { x: cursor * escala, w: durBloco * escala,
                 texto: String(bloco.texto || "") };
      cursor += durBloco;
      return janela;
    });
  }

  function copiarBloco(bloco) {
    var copia = {};
    var chave;
    for (chave in bloco) {
      if (!Object.prototype.hasOwnProperty.call(bloco, chave)) { continue; }
      copia[chave] = chave === "palavras"
        ? (bloco.palavras || []).map(copiarPalavra) : bloco[chave];
    }
    return copia;
  }

  function copiarFavorito(favorito) {
    return {
      teto_s: Number(favorito && favorito.teto_s),
      blocos: ((favorito && favorito.blocos) || []).map(copiarBloco)
    };
  }

  function copiarEstadoFala(estado) {
    var fonte = estado || {};
    var copia = {};
    var chave;
    for (chave in fonte) {
      if (!Object.prototype.hasOwnProperty.call(fonte, chave) ||
          chave === "blocos" || chave === "favoritos") { continue; }
      copia[chave] = fonte[chave];
    }
    copia.blocos = (fonte.blocos || []).map(copiarBloco);
    copia.favoritos = (fonte.favoritos || []).map(copiarFavorito);
    return copia;
  }

  function falaNormalizarTeto(valor) {
    var teto = Number(valor);
    if (!(teto > 0) || teto === Infinity) {
      throw new Error("o teto da fala precisa ser maior que zero");
    }
    return teto;
  }

  function falaReordenarBlocos(blocos, de, para) {
    var lista = (blocos || []).map(copiarBloco);
    var origem = Number(de);
    var destino = Number(para);
    var movido;
    if (origem % 1 !== 0 || destino % 1 !== 0 || origem < 0 || destino < 0 ||
        origem >= lista.length || destino >= lista.length) {
      throw new Error("escolha uma posição válida para reordenar a fala");
    }
    movido = lista.splice(origem, 1)[0];
    lista.splice(destino, 0, movido);
    return lista;
  }

  function falaMontarRoteiro(blocos, tetoS, favoritos) {
    return {
      teto_s: falaNormalizarTeto(tetoS),
      blocos: (blocos || []).map(copiarBloco),
      favoritos: (favoritos || []).map(copiarFavorito)
    };
  }

  function falaDefinirModo(estado, modo) {
    var copia;
    if (modo !== "manual" && modo !== "automatico") {
      throw new Error("escolha o modo Manual ou Automático");
    }
    copia = copiarEstadoFala(estado);
    copia.modo = modo;
    return copia;
  }

  function falaAdotarRoteiro(estado, roteiro, modo) {
    var copia = falaDefinirModo(estado, modo);
    copia.teto_s = falaNormalizarTeto(roteiro && roteiro.teto_s);
    copia.blocos = ((roteiro && roteiro.blocos) || []).map(copiarBloco);
    return copia;
  }

  function falaFavoritarRoteiro(estado) {
    var copia = copiarEstadoFala(estado);
    copia.favoritos.push({
      teto_s: falaNormalizarTeto(copia.teto_s),
      blocos: copia.blocos.map(copiarBloco)
    });
    return copia;
  }

  function falaRecuperarFavorito(estado, indice) {
    var copia = copiarEstadoFala(estado);
    var posicao = Number(indice);
    var favorito;
    if (posicao % 1 !== 0 || posicao < 0 || posicao >= copia.favoritos.length) {
      throw new Error("escolha um favorito válido");
    }
    favorito = copia.favoritos[posicao];
    copia.teto_s = falaNormalizarTeto(favorito.teto_s);
    copia.blocos = favorito.blocos.map(copiarBloco);
    return copia;
  }

  // ---- riscar palavras (marcador `fora`) + derivação das mantidas ----------
  // Espelha brain/editar/roteiro_fala.py: MANTIDAS = palavras sem `fora`;
  // texto/in_s/out_s/duração derivam delas; runs = trechos contíguos mantidos.
  function palavraFora(palavra) { return !!(palavra && palavra.fora); }

  function falaPalavrasMantidas(bloco) {
    return ((bloco && bloco.palavras) || []).filter(function (p) {
      return !palavraFora(p);
    });
  }

  function falaRunsMantidos(bloco) {
    var palavras = (bloco && bloco.palavras) || [];
    var runs = [], atual = [], i, p;
    if (!palavras.length) {
      return [{ in_s: Number(bloco.in_s), out_s: Number(bloco.out_s),
        texto: String((bloco && bloco.texto) || ""), palavras: [] }];
    }
    for (i = 0; i < palavras.length; i++) {
      p = palavras[i];
      if (palavraFora(p)) {
        if (atual.length) { runs.push(atual); atual = []; }
      } else { atual.push(p); }
    }
    if (atual.length) { runs.push(atual); }
    return runs.map(function (run) {
      return { in_s: run[0].start, out_s: run[run.length - 1].end,
        texto: textoDasPalavras(run), palavras: run.map(copiarPalavra) };
    });
  }

  function falaDuracaoBloco(bloco) {
    var palavras = (bloco && bloco.palavras) || [];
    var temFora = palavras.some(function (p) { return palavraFora(p); });
    var total = 0;
    if (!palavras.length || !temFora) {
      return Number(bloco.out_s) - Number(bloco.in_s);
    }
    falaRunsMantidos(bloco).forEach(function (run) {
      total += Number(run.out_s) - Number(run.in_s);
    });
    return total;
  }

  function falaDerivarBloco(bloco) {
    var copia = copiarBloco(bloco);
    var mantidas = falaPalavrasMantidas(copia);
    copia.texto = textoDasPalavras(mantidas);
    if (mantidas.length) {
      copia.in_s = mantidas[0].start;
      copia.out_s = mantidas[mantidas.length - 1].end;
    }
    return copia;
  }

  function _marcarPalavra(bloco, i, fora) {
    var copia = copiarBloco(bloco);
    var idx = Number(i);
    if (idx % 1 !== 0 || idx < 0 || idx >= (copia.palavras || []).length) {
      throw new Error("escolha uma palavra válida para riscar");
    }
    if (fora) { copia.palavras[idx].fora = true; }
    else { delete copia.palavras[idx].fora; }
    return falaDerivarBloco(copia);
  }

  function falaAlternarPalavra(bloco, i) {
    var atual = (bloco && bloco.palavras && bloco.palavras[Number(i)]) || null;
    return _marcarPalavra(bloco, i, !palavraFora(atual));
  }

  function falaRiscarIntervalo(bloco, iIni, iFim) {
    var copia = copiarBloco(bloco);
    var ini = Number(iIni), fim = Number(iFim), k, tmp;
    var n = (copia.palavras || []).length;
    if (ini % 1 !== 0 || fim % 1 !== 0) {
      throw new Error("escolha um intervalo válido de palavras");
    }
    if (fim < ini) { tmp = ini; ini = fim; fim = tmp; }
    if (ini < 0 || fim >= n) {
      throw new Error("escolha um intervalo válido de palavras");
    }
    for (k = ini; k <= fim; k++) { copia.palavras[k].fora = true; }
    return falaDerivarBloco(copia);
  }

  // ---- rede de segurança: word-level aproximado quando falta o real --------
  // Manifestos antigos (gerados antes do conserto de 18/jul) não têm `palavras`.
  // Em vez de colapsar o trecho numa palavra gigante, divide o texto e interpola
  // o tempo proporcional em [in,out]; cada palavra é marcada `aprox:true`.
  function falaPalavrasAproximadas(texto, inS, outS) {
    var limpo = String(texto || "").replace(/^\s+|\s+$/g, "");
    var toks, ini, fim, span, n;
    if (!limpo) { return []; }
    toks = limpo.split(/\s+/);
    ini = Number(inS) || 0;
    fim = Number(outS);
    if (!(fim > ini)) { fim = ini; }
    span = fim - ini;
    n = toks.length;
    return toks.map(function (tok, k) {
      return { word: tok, start: ini + span * k / n,
        end: ini + span * (k + 1) / n, aprox: true };
    });
  }

  // ---- ímã na batida + aviso de pico (drop) + fixar/soltar -----------------
  function falaImaBatida(tempo, bpm, faseS, tolS) {
    var t = Number(tempo);
    var per = Number(bpm) > 0 ? 60.0 / Number(bpm) : 0;
    var fase, alvo, tol;
    if (!(per > 0)) { return t; }
    fase = Number(faseS) || 0;
    alvo = fase + Math.round((t - fase) / per) * per;
    tol = (tolS === undefined || tolS === null) ? per / 2 : Number(tolS);
    return Math.abs(alvo - t) <= tol + EPS ? alvo : t;
  }

  function falaAvisoPico(tempo, drops, bpm, faseS) {
    var t = Number(tempo);
    var lista = (drops || []).map(Number).filter(function (d) {
      return isFinite(d);
    });
    var per = Number(bpm) > 0 ? 60.0 / Number(bpm) : 0;
    var tol = per > 0 ? per / 2 : 0.25;
    var maisPerto = null, dist = Infinity, i, d, passo, antes, depois, sugestao;
    for (i = 0; i < lista.length; i++) {
      d = Math.abs(lista[i] - t);
      if (d < dist) { dist = d; maisPerto = lista[i]; }
    }
    if (maisPerto === null || dist > tol + EPS) {
      return { sobrePico: false, drop: null, sugestao: t };
    }
    passo = per > 0 ? per : tol * 2;
    antes = maisPerto - passo; depois = maisPerto + passo;
    sugestao = (Math.abs(antes - t) <= Math.abs(depois - t)) ? antes : depois;
    if (sugestao < 0) { sugestao = depois; }
    return { sobrePico: true, drop: maisPerto, sugestao: sugestao };
  }

  function falaFixar(bloco, tempo, bpm, faseS, tolS) {
    var copia = copiarBloco(bloco);
    copia.destino = falaImaBatida(tempo, bpm, faseS, tolS);
    return copia;
  }

  function falaSoltar(bloco) {
    var copia = copiarBloco(bloco);
    copia.destino = null;
    return copia;
  }

  function falaArgumentosMontagem(args, ligada, caminhoRoteiro) {
    var saida = (args || []).slice(0);
    if (ligada && caminhoRoteiro) {
      saida.push("--roteiro-fala", caminhoRoteiro);
    }
    return saida;
  }

  VIBE.falaSelecaoParaBloco = falaSelecaoParaBloco;
  VIBE.falaPalavrasMantidas = falaPalavrasMantidas;
  VIBE.falaRunsMantidos = falaRunsMantidos;
  VIBE.falaDuracaoBloco = falaDuracaoBloco;
  VIBE.falaDerivarBloco = falaDerivarBloco;
  VIBE.falaAlternarPalavra = falaAlternarPalavra;
  VIBE.falaRiscarIntervalo = falaRiscarIntervalo;
  VIBE.falaPalavrasAproximadas = falaPalavrasAproximadas;
  VIBE.falaImaBatida = falaImaBatida;
  VIBE.falaAvisoPico = falaAvisoPico;
  VIBE.falaFixar = falaFixar;
  VIBE.falaSoltar = falaSoltar;
  VIBE.falaContador = falaContador;
  VIBE.falaProjetarJanelas = falaProjetarJanelas;
  VIBE.falaNormalizarTeto = falaNormalizarTeto;
  VIBE.falaReordenarBlocos = falaReordenarBlocos;
  VIBE.falaMontarRoteiro = falaMontarRoteiro;
  VIBE.falaDefinirModo = falaDefinirModo;
  VIBE.falaAdotarRoteiro = falaAdotarRoteiro;
  VIBE.falaFavoritarRoteiro = falaFavoritarRoteiro;
  VIBE.falaRecuperarFavorito = falaRecuperarFavorito;
  VIBE.falaArgumentosMontagem = falaArgumentosMontagem;
})();
