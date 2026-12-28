/**********************************************************************
 * transicoes.jsx  (DECUPA.VIDEO v4 — Fase F)
 * --------------------------------------------------------------------
 * Porte adaptado de AplicarTransicao.jsx do painel original. Mesma mecânica:
 *   - pontos de corte da SELEÇÃO (camadas = início do clipe da faixa mais
 *     alta; mesma faixa = divisa entre consecutivos);
 *   - overlay aparado do MEIO, centrado no corte, em track de vídeo livre
 *     ACIMA (cria via QE se precisar) — nada é sobrescrito;
 *   - cover-scale, blend por enum (Screen=22, alfabético em inglês);
 *   - SFX com o PICO (attack) alinhado no corte, em track de áudio livre.
 *
 * Diferenças do porte:
 *   1) Pontos de entrada  $.global.tr*  (trAplicar, trSfxPlayhead).
 *   2) Parâmetro INTENSIDADE (0-100):
 *        - opacidade do overlay: propriedade "Opacity" (componente
 *          AE.ADBE Opacity) do clipe colocado, 0-100 direto;
 *        - ganho do SFX: propriedade "Level" (componente Volume) do clipe
 *          colocado — mesma fórmula do editar.jsx:
 *              level = 10^((dB-15)/20)   com   dB = 20*log10(i/100)
 *          (100% = 0 dB = default; abaixo disso atenua).
 *      Intensidade >= 100 não toca em nada (mantém os defaults).
 *   3) Retorno JSON:  "OK {ok, parcial, pontos, falhas, avisos:[]}" |
 *      "ERRO <motivo>". Um corte com falha não desfaz os anteriores.
 *      (sem alert; o painel traduz pro usuário).
 **********************************************************************/
#target premierepro

// =============================== CONFIG ===============================
var TR_BIN = "DECUPA.VIDEO ▸ TRANSIÇÕES";
var TR_TMP_PREFIX = "DECUPA_TR_TMP_";
var TR_TPS = 254016000000;

// Blend mode -> inteiro da propriedade "Modo de mesclagem" do Opacity.
// Enum ALFABÉTICO pelo nome em inglês (0..24) + SUBTRACT/DIVIDE (25/26).
// ÂNCORA confirmada por dump real: Screen = 22.
var TR_BLEND_VAL = {
  "color":0, "color burn":1, "color dodge":2, "darken":3, "darker color":4,
  "difference":5, "dissolve":6, "exclusion":7, "hard light":8, "hard mix":9,
  "hue":10, "lighten":11, "lighter color":12, "linear burn":13, "linear dodge (add)":14,
  "linear light":15, "luminosity":16, "multiply":17, "normal":18, "overlay":19,
  "pin light":20, "saturation":21, "screen":22, "soft light":23, "vivid light":24,
  "subtract":25, "divide":26
};
// =====================================================================


// -------------------- ENTRADA: aplicar transição --------------------
// trAplicar(overlayPath, sfxPath, blendNome, ovFrames, ovCompleto,
//           ovDur, sfxDur, ovW, ovH, sfxAttack, intensidade, modo, sequenceIDEsperada)
$.global.trAplicar = function (overlayPath, sfxPath, blendNome, ovFrames, ovCompleto,
                               ovDur, sfxDur, ovW, ovH, sfxAttack, intensidade, modo,
                               sequenceIDEsperada) {
    var etapa = "início";
    try {
        var seq = _trSequenciaEsperada(sequenceIDEsperada);
        ovDur  = Number(ovDur)  || 1.5;
        sfxDur = Number(sfxDur) || 1.0;
        ovW = Number(ovW) || 0; ovH = Number(ovH) || 0;
        ovFrames = Math.max(1, Math.round(Number(ovFrames) || 8));
        ovCompleto = (ovCompleto === true || String(ovCompleto) === "true" || String(ovCompleto) === "1");
        sfxAttack = Number(sfxAttack) || 0;
        intensidade = Number(intensidade);
        if (!(intensidade > 0)) { intensidade = 100; }
        if (intensidade > 100) { intensidade = 100; }
        modo = String(modo || "ambos").toLowerCase();
        if (modo !== "video" && modo !== "audio") { modo = "ambos"; }
        var querVideo = modo !== "audio";
        // Compatibilidade: chamadas antigas sem SFX já significavam só vídeo.
        var querAudio = modo === "audio" || (modo !== "video" && !!sfxPath);
        var tpf = _trTpf(seq);

        etapa = "coletar seleção";
        var sel  = _trColetarSel(seq);
        var info = _trPontos(sel, tpf);
        if (info.pontos.length === 0) {
            return "ERRO " + (info.motivo || "Selecione 2 takes (lado a lado ou em 2 faixas).");
        }

        etapa = "importar overlay";
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        var ovItem = querVideo ? _trImportar(overlayPath) : null;
        if (querVideo && !ovItem) { return "ERRO [importar] não consegui importar o overlay"; }
        etapa = "importar sfx";
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        var sfxItem = querAudio && sfxPath ? _trImportar(sfxPath) : null;
        if (modo === "audio" && !sfxItem) { return "ERRO [importar] não consegui importar o som"; }

        try { app.enableQE(); } catch (eq) {}

        etapa = "aparar overlay";
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        var placedTicks = querVideo ? _trAparOverlay(ovItem, ovFrames, ovCompleto, tpf, ovDur) : 0;

        var out = { ok: false, parcial: false, pontos: 0, falhas: 0,
                    total: info.pontos.length, avisos: [] };
        if (querAudio && sfxPath && !sfxItem) {
            out.avisos.push("som não importado; apliquei somente os overlays");
        }
        for (var k = 0; k < info.pontos.length; k++) {
            var ponto = info.pontos[k];
            var etapaPonto = querVideo ? "colocar overlay" : "colocar sfx";
            var principalColocado = false;
            try {
                seq = _trSequenciaEsperada(sequenceIDEsperada);
                var r = null;
                if (querVideo) {
                    etapa = etapaPonto;
                    r = _trColocarVideo(seq, ovItem, ponto, placedTicks, info.maxTrack, tpf,
                        sequenceIDEsperada);
                    if (r.erro) {
                        out.falhas++;
                        out.avisos.push("corte " + (k + 1) + ": " + r.erro);
                        continue;
                    }
                    principalColocado = true;
                    out.pontos++;
                }
                if (querVideo && r.clip) {
                    seq = _trSequenciaEsperada(sequenceIDEsperada);
                    if (ovW && ovH) {
                        etapa = etapaPonto = "cover-scale";
                        if (!_trCoverScale(r.clip, seq, ovW, ovH)) {
                            out.avisos.push("não consegui ajustar a escala de 1 overlay");
                        }
                    }
                    etapa = etapaPonto = "blend";
                    if (!_trSetBlend(r.clip, blendNome)) {
                        out.avisos.push("não consegui aplicar o blend de 1 overlay");
                    }
                    if (intensidade < 100) {
                        etapa = etapaPonto = "opacidade";
                        if (!_trSetOpacity(r.clip, intensidade)) {
                            out.avisos.push("não consegui ajustar a opacidade de 1 overlay");
                        }
                    }
                } else if (querVideo) {
                    out.avisos.push("1 overlay colocado sem acabamento (blend/escala)");
                }

                if (querAudio && sfxItem) {
                    etapa = etapaPonto = "colocar sfx";
                    seq = _trSequenciaEsperada(sequenceIDEsperada);
                    var rs = _trColocarAudio(seq, sfxItem, ponto, sfxDur, sfxAttack, tpf,
                        sequenceIDEsperada);
                    if (rs.erro) {
                        out.avisos.push("som no corte " + (k + 1) + ": " + rs.erro);
                        if (querVideo) {
                            out.falhas++;
                            if (r && r.clip) {
                                try {
                                    if (!r.clip.remove) { throw new Error("rollback do overlay indisponível"); }
                                    r.clip.remove(false, false);
                                    if (out.pontos > 0) { out.pontos--; }
                                    principalColocado = false;
                                } catch (eRollbackVideo) {
                                    out.avisos.push("rollback do overlay falhou; resíduo deixado no corte " + (k + 1));
                                }
                            }
                        } else { out.falhas++; }
                    }
                    else if (rs.clip && intensidade < 100) {
                        etapa = etapaPonto = "volume sfx";
                        if (!_trSetGanho(rs.clip, intensidade)) {
                            out.avisos.push("não consegui ajustar o volume de 1 som");
                        }
                    }
                    if (!rs.erro && !querVideo) { principalColocado = true; out.pontos++; }
                }
            } catch (ep) {
                if (!principalColocado) { out.falhas++; }
                out.avisos.push("corte " + (k + 1) + " [" + etapaPonto + "]: " +
                    (ep && ep.message ? ep.message : ep));
            }
        }
        out.parcial = out.pontos > 0 && out.falhas > 0;
        out.ok = out.pontos > 0 && out.falhas === 0;
        if (out.pontos === 0) {
            return "ERRO [" + (querVideo ? "overlay" : "som") + "] " +
                (out.avisos.length ? out.avisos[0] : "nenhum corte foi aplicado");
        }
        return "OK " + _trJson(out);
    } catch (e) {
        return "ERRO [" + etapa + "] " + (e && e.message ? e.message : e);
    }
};


/* Prepara os TrackItems em uma sequência técnica. A sequência do editor só é
   alterada depois, pelo Helper UXP, que clona TODOS os itens em uma única
   executeTransaction. Premiere CEP não possui beginUndoGroup/endUndoGroup. */
$.global.trPrepararAplicacao = function (overlayPath, sfxPath, blendNome, ovFrames, ovCompleto,
                                        ovDur, sfxDur, ovW, ovH, sfxAttack, intensidade, modo,
                                        sequenceIDEsperada, requestId) {
    var etapa = "início", alvo = null;
    var cleanup = {requestId:"", importedNodeIds:[], binCreated:false, binNodeId:"",
        tempSequenceName:"", donorSequenceGuid:"", mutations:[], sourceStates:[],
        inventoryInconclusive:false, sequenceNameExclusive:false};
    function falhar(motivo) {
        if (!_trPreparoMutou(cleanup)) { return "ERRO " + motivo; }
        return _trAbortarPreparacao(etapa, motivo, alvo, sequenceIDEsperada, cleanup);
    }
    try {
        alvo = _trSequenciaEsperada(sequenceIDEsperada);
        requestId = String(requestId || "").replace(/[^A-Za-z0-9_-]/g, "");
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) {
            return "ERRO pedido de transição inválido";
        }
        cleanup.requestId = requestId;
        var nomeTmp = TR_TMP_PREFIX + requestId;
        var colisao = _trSequenciaTecnicaExata(nomeTmp);
        if (!colisao.ok) {
            return "ERRO [preparo] não consegui verificar as sequências técnicas. " +
                "Feche e abra Transições para tentar de novo; nada foi alterado";
        }
        if (colisao.existe) {
            return "ERRO [preparo] já existe uma tentativa técnica com este identificador. " +
                "Feche e abra Transições para gerar um novo pedido; nada foi alterado";
        }
        cleanup.sequenceNameExclusive = true;

        ovDur = Number(ovDur) || 1.5; sfxDur = Number(sfxDur) || 1.0;
        ovW = Number(ovW) || 0; ovH = Number(ovH) || 0;
        ovFrames = Math.max(1, Math.round(Number(ovFrames) || 8));
        ovCompleto = ovCompleto === true || String(ovCompleto) === "true" || String(ovCompleto) === "1";
        sfxAttack = Math.max(0, Number(sfxAttack) || 0);
        intensidade = Number(intensidade); if (!(intensidade > 0)) { intensidade = 100; }
        if (intensidade > 100) { intensidade = 100; }
        modo = String(modo || "ambos").toLowerCase();
        if (modo !== "video" && modo !== "audio") { modo = "ambos"; }
        var querVideo = modo !== "audio";
        var querAudio = modo === "audio" || (modo !== "video" && !!sfxPath);
        var tpf = _trTpf(alvo);

        etapa = "coletar seleção";
        var info = _trPontos(_trColetarSel(alvo), tpf);
        if (!info.pontos.length) {
            return "ERRO " + (info.motivo || "Selecione 2 takes (lado a lado ou em 2 faixas).");
        }
        etapa = "importar overlay";
        var ovItem = querVideo ? _trImportar(overlayPath, cleanup) : null;
        if (querVideo && !ovItem) { return falhar("[importar] não consegui importar o overlay"); }
        etapa = "importar sfx";
        var sfxItem = querAudio && sfxPath ? _trImportar(sfxPath, cleanup) : null;
        if (modo === "audio" && !sfxItem) { return falhar("[importar] não consegui importar o som"); }

        try { app.enableQE(); } catch (eq) {}
        var placedTicks = 0;
        if (querVideo) {
            etapa = "registrar fonte do overlay";
            if (!_trCapturarEstadoFonte(ovItem, cleanup)) {
                return falhar("[preparo] não consegui registrar o estado original do overlay");
            }
            _trRegistrarMutacao(cleanup, "aparar fonte do overlay");
            placedTicks = _trAparOverlay(ovItem, ovFrames, ovCompleto, tpf, ovDur);
        }
        var baseItem = querVideo ? ovItem : sfxItem;
        etapa = "criar preparo técnico";
        cleanup.tempSequenceName = nomeTmp;
        _trRegistrarMutacao(cleanup, "sequência técnica " + nomeTmp);
        var doadora = _trCriarSequenciaTecnica(nomeTmp, baseItem);
        if (!doadora) { return falhar("[preparo] não consegui criar a sequência técnica"); }
        cleanup.donorSequenceGuid = String(doadora.sequenceID || "");
        etapa = "restaurar fonte do overlay";
        var fonteRestaurada = _trRestaurarEstadosFonte(cleanup);
        if (!fonteRestaurada.ok) {
            return falhar("[preparo] não consegui restaurar o estado original do overlay");
        }

        var doadores = [], avisos = [];
        if (querVideo) {
            var video = _trPrimeiroVideo(doadora);
            if (!video) { return falhar("[preparo] o overlay não apareceu na sequência técnica"); }
            _trRegistrarMutacao(cleanup, "escala do overlay");
            if (ovW && ovH && !_trCoverScale(video.clip, alvo, ovW, ovH)) {
                return falhar("[acabamento] não consegui ajustar a escala do overlay");
            }
            _trRegistrarMutacao(cleanup, "blend do overlay");
            if (!_trSetBlend(video.clip, blendNome)) {
                return falhar("[acabamento] não consegui aplicar o blend do overlay");
            }
            if (intensidade < 100) { _trRegistrarMutacao(cleanup, "opacidade do overlay"); }
            if (intensidade < 100 && !_trSetOpacity(video.clip, intensidade)) {
                return falhar("[acabamento] não consegui ajustar a opacidade do overlay");
            }
            doadores.push(_trRefDoador("video", video.track, video.clip, "overlay"));
            var audiosOverlay = _trTodosAudios(doadora);
            for (var ao = 0; ao < audiosOverlay.length; ao++) {
                doadores.push(_trRefDoador("audio", audiosOverlay[ao].track,
                    audiosOverlay[ao].clip, "overlay"));
            }
        }

        var ancoraTicks = querVideo ? Math.round((placedTicks / 2) / tpf) * tpf :
            Math.round(sfxAttack * TR_TPS);
        if (querAudio && sfxItem) {
            var sfxRef = null;
            if (querVideo) {
                etapa = "preparar sfx";
                try { app.project.openSequence(String(doadora.sequenceID)); } catch (eAbrirDoadora) {}
                _trRegistrarMutacao(cleanup, "áudio da transição");
                var rs = _trColocarAudio(doadora, sfxItem, ancoraTicks / TR_TPS,
                    sfxDur, sfxAttack, tpf, String(doadora.sequenceID));
                if (rs.erro || !rs.clip) {
                    var causaSfx = rs.erro ? ": " + String(rs.erro) : "";
                    return falhar("[preparo] não consegui preparar o som da transição" + causaSfx);
                }
                sfxRef = _trLocalizarAudio(doadora, rs.clip);
            } else {
                var soAudios = _trTodosAudios(doadora);
                if (soAudios.length) { sfxRef = soAudios[0]; }
            }
            if (!sfxRef) { return falhar("[preparo] o som não apareceu na sequência técnica"); }
            if (intensidade < 100) { _trRegistrarMutacao(cleanup, "volume do som"); }
            if (intensidade < 100 && !_trSetGanho(sfxRef.clip, intensidade)) {
                return falhar("[acabamento] não consegui ajustar o volume do som");
            }
            doadores.push(_trRefDoador("audio", sfxRef.track, sfxRef.clip, "sfx"));
        } else if (querAudio && sfxPath) {
            avisos.push("som não importado; apliquei somente os overlays");
        }
        if (!doadores.length) { return falhar("[preparo] nenhum item foi preparado"); }

        var origemOverlayTicks = 0;
        for (var oi = 0; oi < doadores.length; oi++) {
            if (doadores[oi].media === "video" && doadores[oi].papel === "overlay") {
                origemOverlayTicks = Number(doadores[oi].donorStartTicks) || 0; break;
            }
        }
        var lanes = _trDistribuirPistas(info.pontos, doadores, ancoraTicks, origemOverlayTicks);
        var porMidia = { video: [], audio: [] }, d;
        for (var di = 0; di < doadores.length; di++) {
            d = doadores[di]; d.ordemMidia = porMidia[d.media].length; porMidia[d.media].push(d);
        }
        var clones = [], videosBase = alvo.videoTracks.numTracks, audiosBase = alvo.audioTracks.numTracks;
        for (var pi = 0; pi < info.pontos.length; pi++) {
            var pontoTicks = Math.round(info.pontos[pi] * TR_TPS), lane = lanes[pi];
            for (var dj = 0; dj < doadores.length; dj++) {
                d = doadores[dj];
                var quantidade = porMidia[d.media].length;
                var origemDoador = d.media === "video" && d.papel === "overlay" ? origemOverlayTicks : 0;
                var alvoInicio = pontoTicks - ancoraTicks + Number(d.donorStartTicks) - origemDoador;
                if (alvoInicio < 0) { alvoInicio = 0; }
                clones.push({media:d.media, papel:d.papel, donorTrack:d.donorTrack,
                    donorStartTicks:d.donorStartTicks,
                    donorProjectItemId:d.donorProjectItemId, donorPath:d.donorPath,
                    targetTrack:(d.media === "video" ? videosBase : audiosBase) + lane * quantidade + d.ordemMidia,
                    targetStartTicks:String(alvoInicio)});
            }
        }
        return "OK " + _trJson({ok:true, schema:1, requestId:requestId, cleanup:cleanup,
            targetSequenceGuid:String(sequenceIDEsperada), donorSequenceGuid:String(doadora.sequenceID),
            expectedVideoTracks:videosBase, expectedAudioTracks:audiosBase,
            pontos:info.pontos.length, clones:clones, avisos:avisos});
    } catch (e) {
        if (_trPreparoMutou(cleanup)) {
            return _trAbortarPreparacao(etapa,
                "[" + etapa + "] " + (e && e.message ? e.message : e),
                alvo, sequenceIDEsperada, cleanup);
        }
        return "ERRO [" + etapa + "] " + (e && e.message ? e.message : e);
    } finally {
        if (alvo) { try { app.project.openSequence(String(alvo.sequenceID)); } catch (eVoltar) {} }
    }
};

/* Snapshot externo ao modelo UXP. O painel exige um antes do trigger e outro
   depois do recibo, vinculados ao mesmo request/plano/sequência. */
$.global.trSnapshotAplicacao = function (sequenceIDEsperada, requestId, planosCsv, overlayPath, sfxPath) {
    try {
        var seq = null;
        requestId = String(requestId || "");
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) { throw new Error("pedido do oracle inválido"); }
        var linhas = String(planosCsv || "") ? String(planosCsv).split(";") : [];
        if (!linhas.length || linhas.length > 128) { throw new Error("plano do oracle inválido"); }
        var grupos = [];
        for (var i = 0; i < linhas.length; i++) {
            var p = linhas[i].split(",");
            if (p.length !== 4 || (p[0] !== "video" && p[0] !== "audio") ||
                (p[1] !== "overlay" && p[1] !== "sfx") ||
                !/^(?:0|[1-9][0-9]*)$/.test(p[2]) ||
                !/^(?:0|[1-9][0-9]*)$/.test(p[3])) {
                throw new Error("plano do oracle inválido");
            }
            var esperado = p[1] === "sfx" ? String(sfxPath || "") : String(overlayPath || "");
            if (!esperado) { throw new Error("origem do oracle inválida"); }
            var chave = p.join("|") + "|" + _trNorm(esperado), grupo = null;
            for (var g = 0; g < grupos.length; g++) {
                if (grupos[g].chave === chave) { grupo = grupos[g]; break; }
            }
            if (!grupo) {
                grupo = {chave:chave, media:p[0], papel:p[1], track:Number(p[2]), ticks:p[3],
                    path:_trNorm(esperado), esperados:0, encontrados:0};
                grupos.push(grupo);
            }
            grupo.esperados++;
        }
        seq = _trSequenciaOracleFresca(sequenceIDEsperada);
        for (var gi = 0; gi < grupos.length; gi++) {
            seq = _trSequenciaProjetoPorId(sequenceIDEsperada);
            if (!seq) { throw new Error("a sequência do oracle deixou de estar disponível"); }
            var atual = grupos[gi], indice = atual.track;
            var faixas = atual.media === "video" ? seq.videoTracks : seq.audioTracks;
            if (!faixas || indice >= Number(faixas.numTracks)) { continue; }
            var clips = faixas[indice].clips;
            for (var j = 0; clips && j < Number(clips.numItems); j++) {
                var clip = clips[j], inicio = "", caminho = "";
                try { inicio = String(clip.start.ticks); } catch (eInicio) {}
                if (inicio !== atual.ticks) { continue; }
                try { caminho = String(clip.projectItem.getMediaPath()); } catch (eCaminho) {}
                if (_trNorm(caminho) === atual.path) { atual.encontrados++; }
            }
        }
        for (var oi = 0; oi < grupos.length; oi++) { delete grupos[oi].chave; }
        return "OK " + _trJson({ok:true, schema:1, requestId:requestId,
            sequenceID:String(sequenceIDEsperada || ""), planos:String(planosCsv),
            grupos:grupos, oracle:"extendscript"});
    } catch (e) { return "ERRO [oracle] " + (e && e.message ? e.message : e); }
};

$.global.trFinalizarPreparacao = function (requestId, sequenceIDEsperada, binCriado, binNodeId,
                                           itensCriadosCsv) {
    try {
        var recibo = _trReciboDeArgs(requestId, binCriado, binNodeId, itensCriadosCsv);
        return "OK " + _trJson(_trLimparPreparacaoRecibo(requestId, sequenceIDEsperada, recibo, false));
    } catch (e) { return "ERRO [limpeza] " + (e && e.message ? e.message : e); }
};

$.global.trCancelarPreparacao = function (requestId, sequenceIDEsperada, binCriado, binNodeId,
                                          itensCriadosCsv, removerMidias) {
    try {
        var recibo = _trReciboDeArgs(requestId, binCriado, binNodeId, itensCriadosCsv);
        return "OK " + _trJson(_trLimparPreparacaoRecibo(requestId, sequenceIDEsperada, recibo,
            String(removerMidias || "1") !== "0"));
    } catch (e) { return "ERRO [limpeza] " + (e && e.message ? e.message : e); }
};


// -------------------- ENTRADA: SFX no playhead (uso livre) --------------------
// trSfxPlayhead(sfxPath, sfxDur, intensidade, sequenceIDEsperada)
$.global.trSfxPlayhead = function (sfxPath, sfxDur, intensidade, sequenceIDEsperada) {
    try {
        var seq = _trSequenciaEsperada(sequenceIDEsperada);
        sfxDur = Number(sfxDur) || 1.0;
        intensidade = Number(intensidade);
        if (!(intensidade > 0)) { intensidade = 100; }
        if (intensidade > 100) { intensidade = 100; }
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        var item = _trImportar(sfxPath);
        if (!item) { return "ERRO não consegui importar o som"; }
        try { app.enableQE(); } catch (eq) {}
        var phTk = 0;
        try { phTk = Math.round(Number(seq.getPlayerPosition().ticks)); } catch (ep) {}
        var fimTk = phTk + Math.round(sfxDur * TR_TPS);
        var idx = _trAudioLivre(seq, phTk, fimTk);
        if (idx === -1) {
            idx = _trAddAudioTrack(sequenceIDEsperada);
            seq = _trSequenciaEsperada(sequenceIDEsperada);
        }
        if (idx === -1) { return "ERRO sem faixa de áudio livre"; }
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        seq.audioTracks[idx].overwriteClip(item, String(phTk));

        var out = { ok: true, track: "A" + (idx + 1), avisos: [] };
        if (intensidade < 100) {
            var cl = _trAcharAudioColocado(seq, idx, phTk);
            if (!cl || !_trSetGanho(cl, intensidade)) {
                out.avisos.push("não consegui ajustar o volume do som");
            }
        }
        return "OK " + _trJson(out);
    } catch (e) { return "ERRO " + (e && e.message ? e.message : e); }
};


// =============================== HELPERS ===============================

function _trSecTicks(s) { return String(Math.round(s * TR_TPS)); }
function _trNorm(p) { return String(p).replace(/\\/g, "/").toLowerCase(); }
function _trSequenciaEsperada(sequenceIDEsperada) {
    var seq = app.project.activeSequence;
    if (!seq) { throw new Error("sem sequência ativa"); }
    var esperada = String(sequenceIDEsperada || "");
    if (esperada && String(seq.sequenceID || "") !== esperada) {
        throw new Error("a sequência ativa mudou. Nada foi alterado nesta sequência");
    }
    return seq;
}

function _trSequenciaProjetoPorId(sequenceIDEsperada) {
    var esperada = String(sequenceIDEsperada || "");
    if (!esperada) { return null; }
    try {
        var sequencias = app.project.sequences;
        var total = Number(sequencias.numSequences);
        for (var i = 0; i < total; i++) {
            var seq = sequencias[i];
            try { if (String(seq.sequenceID || "") === esperada) { return seq; } } catch (eId) {}
        }
    } catch (eColecao) {}
    return null;
}

function _trSequenciaOracleFresca(sequenceIDEsperada) {
    var esperada = String(sequenceIDEsperada || "");
    if (!esperada || !_trSequenciaProjetoPorId(esperada)) {
        throw new Error("a sequência do oracle não foi encontrada");
    }
    var ativa = app.project.activeSequence;
    var ativaId = "";
    try { ativaId = ativa ? String(ativa.sequenceID || "") : ""; } catch (eAtivaAntes) {}
    if (ativaId !== esperada) {
        throw new Error("a sequência ativa mudou. O oracle foi interrompido");
    }
    try { app.project.openSequence(esperada); }
    catch (eAbrir) { throw new Error("não consegui reabrir a sequência para o oracle"); }
    ativa = app.project.activeSequence;
    ativaId = "";
    try { ativaId = ativa ? String(ativa.sequenceID || "") : ""; } catch (eAtiva) {}
    if (ativaId !== esperada) {
        throw new Error("a sequência ativa mudou. O oracle foi interrompido");
    }
    var fresca = _trSequenciaProjetoPorId(esperada);
    if (!fresca) { throw new Error("a sequência do oracle deixou de estar disponível"); }
    return fresca;
}

function _trReciboDeArgs(requestId, binCriado, binNodeId, itensCriadosCsv) {
    var itens = [], bruto = String(itensCriadosCsv || ""), partes = bruto ? bruto.split(",") : [];
    for (var i = 0; i < partes.length; i++) {
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(partes[i])) { throw new Error("recibo de preparo inválido"); }
        itens.push(partes[i]);
    }
    var binId = String(binNodeId || ""), criou = String(binCriado || "0") === "1";
    if (binId && !/^[A-Za-z0-9_-]{1,128}$/.test(binId)) { throw new Error("recibo de preparo inválido"); }
    if (criou && !binId) { throw new Error("recibo de preparo inválido"); }
    return {schema:1, requestId:String(requestId || ""), binCriado:criou,
        binNodeId:binId, itensCriados:itens};
}

function _trFalharPreparo(motivo, requestId, sequenceIDEsperada, recibo) {
    _trLimparPreparacaoRecibo(requestId, sequenceIDEsperada, recibo, true);
    return "ERRO " + motivo;
}

function _trEhBinProjeto(item) {
    try {
        if (typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN) { return true; }
    } catch (e) {}
    try { var t = String(item.type).toUpperCase(); return t === "BIN" || t === "2"; }
    catch (e2) { return false; }
}

function _trItemProjetoPorNodeId(nodeId, parent, profundidade) {
    var wanted = String(nodeId || "");
    if (!wanted || profundidade > 12 || !parent || !parent.children) { return null; }
    var n = 0;
    try { n = Number(parent.children.numItems); } catch (e0) { return null; }
    for (var i = 0; i < n; i++) {
        var item = null;
        try { item = parent.children[i]; } catch (e1) {}
        if (!item) { continue; }
        try { if (String(item.nodeId || "") === wanted) { return item; } } catch (e2) {}
        if (_trEhBinProjeto(item)) {
            var dentro = _trItemProjetoPorNodeId(wanted, item, profundidade + 1);
            if (dentro) { return dentro; }
        }
    }
    return null;
}

function _trProjetoUsaItem(nodeId, nomeTmp) {
    var seqs = null;
    try { seqs = app.project.sequences; } catch (e0) { return true; }
    if (!seqs) { return true; }
    for (var s = 0; s < seqs.numSequences; s++) {
        var seq = seqs[s];
        if (!seq || String(seq.name || "") === String(nomeTmp || "")) { continue; }
        var grupos = [seq.videoTracks, seq.audioTracks];
        for (var g = 0; g < grupos.length; g++) {
            var tracks = grupos[g], nt = 0;
            try { nt = Number(tracks.numTracks); } catch (e1) { return true; }
            for (var t = 0; t < nt; t++) {
                var clips = null, nc = 0;
                try { clips = tracks[t].clips; nc = Number(clips.numItems); } catch (e2) { return true; }
                for (var c = 0; c < nc; c++) {
                    try {
                        if (clips[c].projectItem && String(clips[c].projectItem.nodeId || "") === String(nodeId)) {
                            return true;
                        }
                    } catch (e3) { return true; }
                }
            }
        }
    }
    return false;
}

function _trRemoverItemProjetoExato(item, nodeId) {
    var root = app.project.rootItem, nome = "DECUPA_TR_TRASH_" + String(new Date().getTime()), lixo = null;
    try { lixo = root.createBin(nome); } catch (e0) {}
    if (!lixo) {
        try {
            for (var i = root.children.numItems - 1; i >= 0; i--) {
                if (_trEhBinProjeto(root.children[i]) && String(root.children[i].name || "") === nome) {
                    lixo = root.children[i]; break;
                }
            }
        } catch (e1) {}
    }
    if (!lixo || !_trEhBinProjeto(lixo)) { return false; }
    try { item.moveBin(lixo); } catch (e2) {}
    var moveu = false;
    try {
        for (i = 0; i < lixo.children.numItems; i++) {
            if (String(lixo.children[i].nodeId || "") === String(nodeId)) { moveu = true; break; }
        }
    } catch (e3) {}
    if (!moveu) {
        try { if (lixo.children.numItems === 0) { lixo.deleteBin(); } } catch (e4) {}
        return false;
    }
    try { lixo.deleteBin(); } catch (e5) { return false; }
    try { $.sleep(20); } catch (e6) {}
    return !_trItemProjetoPorNodeId(nodeId, root, 0);
}

function _trRemoverSequenciaPreparada(requestId, sequenceIDEsperada) {
    var nome = TR_TMP_PREFIX + String(requestId), achou = false, aindaExiste = false;
    try {
        var seqs = app.project.sequences;
        for (var i = seqs.numSequences - 1; i >= 0; i--) {
            var seq = seqs[i];
            if (String(seq.sequenceID || "") === String(sequenceIDEsperada || "") ||
                String(seq.name || "") !== nome) { continue; }
            achou = true;
            try { if (seq.close) { seq.close(); } } catch (eClose) {}
            try { app.project.deleteSequence(seq); } catch (eDel) {}
        }
        for (i = 0; i < seqs.numSequences; i++) {
            if (String(seqs[i].sequenceID || "") !== String(sequenceIDEsperada || "") &&
                String(seqs[i].name || "") === nome) { aindaExiste = true; break; }
        }
    } catch (e) { return {ok:false, removidas:0}; }
    return {ok:!aindaExiste, removidas:achou && !aindaExiste ? 1 : 0};
}

function _trLimparPreparacaoRecibo(requestId, sequenceIDEsperada, recibo, removerMidias) {
    var id = String(requestId || ""), root = app.project.rootItem;
    if (!/^[A-Za-z0-9_-]{8,96}$/.test(id) || !recibo || Number(recibo.schema) !== 1 ||
        String(recibo.requestId || "") !== id) { throw new Error("recibo de preparo inválido"); }
    var itens = recibo.itensCriados || [];
    if (typeof itens.length !== "number" || itens.length > 8) { throw new Error("recibo de preparo inválido"); }
    var seq = _trRemoverSequenciaPreparada(id, sequenceIDEsperada);
    var removidos = 0, preservados = 0, falhas = 0, nomeTmp = TR_TMP_PREFIX + id;
    if (removerMidias) {
        for (var i = 0; i < itens.length; i++) {
            var nodeId = String(itens[i] || ""), item = null;
            if (!nodeId) { falhas++; continue; }
            item = _trItemProjetoPorNodeId(nodeId, root, 0);
            if (!item) { continue; }
            if (_trProjetoUsaItem(nodeId, nomeTmp)) { preservados++; continue; }
            if (_trRemoverItemProjetoExato(item, nodeId)) { removidos++; } else { falhas++; }
        }
    }
    var binOk = true;
    if (removerMidias && recibo.binCriado === true && recibo.binNodeId) {
        var bin = _trItemProjetoPorNodeId(String(recibo.binNodeId), root, 0);
        if (bin) {
            try {
                if (!_trEhBinProjeto(bin) || String(bin.name || "") !== TR_BIN || bin.children.numItems !== 0) {
                    binOk = false;
                } else { bin.deleteBin(); }
            } catch (eBin) { binOk = false; }
            if (_trItemProjetoPorNodeId(String(recibo.binNodeId), root, 0)) { binOk = false; }
        }
    }
    try { _trSequenciaEsperada(sequenceIDEsperada); } catch (eVoltar) { seq.ok = false; }
    return {ok:seq.ok && falhas === 0 && binOk, sequenciasRemovidas:seq.removidas,
        midiasRemovidas:removidos, midiasPreservadas:preservados};
}

// Coleta clipes de vídeo SELECIONADOS (null-safe; nodeId set + fallback isSelected).
function _trColetarSel(seq) {
    var selSet = {}, temSet = false;
    try {
        var gs = seq.getSelection();
        if (gs && gs.length) {
            for (var s = 0; s < gs.length; s++) {
                if (gs[s] && gs[s].nodeId != null) { selSet[gs[s].nodeId] = true; temSet = true; }
            }
        }
    } catch (e) {}
    var out = [], vts = seq.videoTracks;
    for (var t = 0; t < vts.numTracks; t++) {
        var cc = vts[t].clips;
        for (var i = 0; i < cc.numItems; i++) {
            var c = cc[i];
            if (!c) { continue; }
            var marcado = false;
            if (temSet && c.nodeId != null && selSet[c.nodeId]) { marcado = true; }
            else { try { if (c.isSelected && c.isSelected()) { marcado = true; } } catch (e2) {} }
            if (marcado) {
                try { out.push({ track: t, startSec: c.start.seconds, endSec: c.end.seconds }); } catch (e3) {}
            }
        }
    }
    return out;
}

// Pontos de transição + faixa de vídeo mais alta selecionada.
function _trPontos(sel, tpf) {
    if (!sel || sel.length !== 2) {
        return { pontos: [], maxTrack: -1, motivo: "Selecione exatamente 2 takes." };
    }
    var tracks = {}, maxTrack = -1, n = 0;
    for (var i = 0; i < sel.length; i++) {
        if (!tracks[sel[i].track]) { tracks[sel[i].track] = true; n++; }
        if (sel[i].track > maxTrack) { maxTrack = sel[i].track; }
    }
    var pontos = [];
    if (n !== 1) {
        return { pontos: [], maxTrack: maxTrack, motivo: "Os 2 takes devem estar na mesma faixa." };
    }
    var ord = sel.slice().sort(function (x, y) { return x.startSec - y.startSec; });
    var tol = (Number(tpf) || Math.round(TR_TPS / 24)) / TR_TPS;
    if (Math.abs(Number(ord[0].endSec) - Number(ord[1].startSec)) > tol) {
        return { pontos: [], maxTrack: maxTrack, motivo: "Os 2 takes devem ser adjacentes, sem gap ou overlap maior que 1 frame." };
    }
    pontos.push(ord[1].startSec);
    return { pontos: pontos, maxTrack: maxTrack, motivo: "" };
}

// importa (ou reusa) um arquivo no bin TR_BIN e devolve o projectItem
function _trImportar(filePath, cleanup) {
    var proj = app.project, fsName = new File(filePath).fsName;
    function ehBin(it) {
        try { if (typeof ProjectItemType !== "undefined" && it.type === ProjectItemType.BIN) { return true; } } catch (e) {}
        var t = String(it.type).toUpperCase();
        return t === "BIN" || t === "2";
    }
    function achaBin(parent, nome) {
        for (var i = 0; i < parent.children.numItems; i++) {
            var it = parent.children[i];
            if (it.name === nome && ehBin(it)) { return it; }
        }
        return null;
    }
    var bin = achaBin(proj.rootItem, TR_BIN);
    var binJaExistia = !!bin;
    if (!bin) {
        _trRegistrarMutacao(cleanup, "criar bin de transições");
        var binCriado = null;
        try { binCriado = proj.rootItem.createBin(TR_BIN); } catch (eCriarBin) {}
        bin = binCriado || achaBin(proj.rootItem, TR_BIN);
        if (!bin && cleanup) { cleanup.inventoryInconclusive = true; }
    }
    if (!bin) { bin = proj.rootItem; }
    if (cleanup && bin !== proj.rootItem) {
        cleanup.binNodeId = String(bin.nodeId || "");
        if (!binJaExistia) { cleanup.binCreated = true; }
    }
    for (var r = 0; r < bin.children.numItems; r++) {
        var ch = bin.children[r];
        try { if (ch.getMediaPath && _trNorm(ch.getMediaPath()) === _trNorm(fsName)) { return ch; } } catch (e) {}
    }
    var antes = {};
    for (var b = 0; b < bin.children.numItems; b++) { antes[bin.children[b].nodeId] = true; }
    _trRegistrarMutacao(cleanup, "importar " + String(fsName || filePath || "mídia"));
    if (!proj.importFiles([fsName], true, bin, false)) { return null; }
    for (var a = 0; a < bin.children.numItems; a++) {
        if (!antes[bin.children[a].nodeId]) {
            var novoId = String(bin.children[a].nodeId || "");
            if (cleanup && novoId) { cleanup.importedNodeIds.push(novoId); }
            if (!novoId) {
                if (cleanup) { cleanup.inventoryInconclusive = true; }
                return null;
            }
            return bin.children[a];
        }
    }
    if (cleanup) { cleanup.inventoryInconclusive = true; }
    return null;
}

function _trRegistrarMutacao(cleanup, nome) {
    if (!cleanup) { return; }
    if (!cleanup.mutations) { cleanup.mutations = []; }
    cleanup.mutations.push(String(nome || "mutação técnica"));
}

function _trPreparoMutou(cleanup) {
    return !!(cleanup && ((cleanup.mutations && cleanup.mutations.length) ||
        (cleanup.importedNodeIds && cleanup.importedNodeIds.length) ||
        cleanup.binCreated || cleanup.tempSequenceName || cleanup.inventoryInconclusive));
}

function _trCapturarEstadoFonte(item, cleanup) {
    if (!item || !cleanup) { return false; }
    var nodeId = "", entrada = null, saida = null, MT = 1;
    try { nodeId = String(item.nodeId || ""); } catch (e0) {}
    if (!nodeId) { return false; }
    try { entrada = item.getInPoint(MT); } catch (e1) {
        try { entrada = item.getInPoint(); } catch (e2) {}
    }
    try { saida = item.getOutPoint(MT); } catch (e3) {
        try { saida = item.getOutPoint(); } catch (e4) {}
    }
    var entradaTicks = "", saidaTicks = "";
    try { entradaTicks = String(entrada && entrada.ticks != null ? entrada.ticks : entrada); } catch (e5) {}
    try { saidaTicks = String(saida && saida.ticks != null ? saida.ticks : saida); } catch (e6) {}
    if (!/^-?[0-9]+$/.test(entradaTicks) || !/^-?[0-9]+$/.test(saidaTicks)) { return false; }
    cleanup.sourceStates.push({nodeId:nodeId, inTicks:entradaTicks, outTicks:saidaTicks});
    return true;
}

function _trRestaurarEstadosFonte(cleanup) {
    var falhas = [], states = cleanup && cleanup.sourceStates ? cleanup.sourceStates : [];
    for (var i = 0; i < states.length; i++) {
        var state = states[i], achado = _trItemPorNodeId(state.nodeId), restaurou = false;
        if (achado.item && !achado.inconclusiva) {
            try {
                try {
                    achado.item.setInPoint(String(state.inTicks), 1);
                    achado.item.setOutPoint(String(state.outTicks), 1);
                } catch (eMT) {
                    achado.item.setInPoint(String(state.inTicks));
                    achado.item.setOutPoint(String(state.outTicks));
                }
                var entrada = null, saida = null;
                try { entrada = achado.item.getInPoint(1); }
                catch (eIn) { entrada = achado.item.getInPoint(); }
                try { saida = achado.item.getOutPoint(1); }
                catch (eOut) { saida = achado.item.getOutPoint(); }
                restaurou = String(entrada && entrada.ticks != null ? entrada.ticks : entrada) === String(state.inTicks) &&
                    String(saida && saida.ticks != null ? saida.ticks : saida) === String(state.outTicks);
            } catch (eRestaurar) { restaurou = false; }
        }
        if (!restaurou) { falhas.push(String(state.nodeId)); }
    }
    return {ok:falhas.length === 0, falhas:falhas};
}

function _trEhBinProjectItem(item) {
    try {
        if (typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN) { return true; }
    } catch (e0) {}
    var tipo = "";
    try { tipo = String(item.type).toUpperCase(); } catch (e1) {}
    return tipo === "BIN" || tipo === "2";
}

function _trItemPorNodeId(nodeId) {
    var procurado = String(nodeId || ""), inconclusiva = false;
    function walk(parent, depth) {
        if (!parent || depth > 40) { inconclusiva = true; return null; }
        var children = null, n = 0;
        try { children = parent.children; n = Number(children.numItems); }
        catch (e0) { inconclusiva = true; return null; }
        for (var i = 0; i < n; i++) {
            var item = null, id = "";
            try { item = children[i]; id = String(item.nodeId || ""); }
            catch (e1) { inconclusiva = true; continue; }
            if (id === procurado) { return item; }
            if (_trEhBinProjectItem(item)) {
                var achado = walk(item, depth + 1);
                if (achado) { return achado; }
            }
        }
        return null;
    }
    var item = walk(app.project.rootItem, 0);
    return {item:item, inconclusiva:inconclusiva};
}

function _trListaTem(lista, valor) {
    for (var i = 0; i < lista.length; i++) {
        if (String(lista[i]) === String(valor)) { return true; }
    }
    return false;
}

function _trAlvoReferenciaItens(seq, ids) {
    var usados = [], inconclusiva = false, t, c, clip, id;
    function ler(faixas) {
        try {
            for (t = 0; t < faixas.numTracks; t++) {
                var clips = faixas[t].clips;
                for (c = 0; c < clips.numItems; c++) {
                    clip = clips[c]; id = "";
                    try { id = String(clip.projectItem.nodeId || ""); }
                    catch (eItem) { inconclusiva = true; }
                    if (id && _trListaTem(ids, id) && !_trListaTem(usados, id)) { usados.push(id); }
                }
            }
        } catch (eFaixas) { inconclusiva = true; }
    }
    if (!seq) { inconclusiva = true; }
    else { ler(seq.videoTracks); ler(seq.audioTracks); }
    return {ids:usados, inconclusiva:inconclusiva};
}

function _trDescartarItemImportado(item, nodeId) {
    if (!item || !nodeId) { return false; }
    var root = app.project.rootItem;
    var nome = "DECUPA_TR_LIXEIRA_" + String(new Date().getTime()) + "_" + String(nodeId);
    var lixeira = null;
    try { lixeira = root.createBin(nome); } catch (e0) {}
    if (!lixeira) {
        try {
            for (var i = root.children.numItems - 1; i >= 0; i--) {
                if (String(root.children[i].name || "") === nome) { lixeira = root.children[i]; break; }
            }
        } catch (e1) {}
    }
    if (!lixeira) { return false; }
    try { item.moveBin(lixeira); } catch (e2) {}
    var moveu = false;
    try {
        for (i = 0; i < lixeira.children.numItems; i++) {
            if (String(lixeira.children[i].nodeId || "") === String(nodeId)) { moveu = true; break; }
        }
    } catch (e3) {}
    if (!moveu) {
        try { if (lixeira.children.numItems === 0) { lixeira.deleteBin(); } } catch (e4) {}
        return false;
    }
    try { lixeira.deleteBin(); } catch (e5) {}
    try { $.sleep(20); } catch (e6) {}
    var depois = _trItemPorNodeId(nodeId);
    return !depois.item && !depois.inconclusiva;
}

function _trAdicionarResiduo(residuos, texto) {
    if (!texto) { return; }
    for (var i = 0; i < residuos.length; i++) {
        if (String(residuos[i]) === String(texto)) { return; }
    }
    residuos.push(String(texto));
}

// A limpeza interna recebe a sequência-alvo capturada antes do preparo. Assim
// o abort local não depende da sequência técnica estar inativa nem de o recibo
// conseguir atravessar a ponte CEP.
function _trDescartarPreparacaoInterna(alvo, sequenceIDEsperada, cleanup) {
    var requestId = String(cleanup && cleanup.requestId || "");
    var ids = cleanup && cleanup.importedNodeIds ? cleanup.importedNodeIds : [];
    var binCreated = !!(cleanup && cleanup.binCreated);
    var binNodeId = String(cleanup && cleanup.binNodeId || "");
    var nomeTmp = String(cleanup && cleanup.tempSequenceName || (TR_TMP_PREFIX + requestId));
    var donorGuid = String(cleanup && cleanup.donorSequenceGuid || "");
    var nomeExclusivo = !!(cleanup && cleanup.sequenceNameExclusive);
    var removidas = 0, removidos = 0, residuos = [], i;
    try {
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) {
            return {ok:false, limpo:false, residuos:["recibo inválido"]};
        }
        try {
            for (i = app.project.sequences.numSequences - 1; i >= 0; i--) {
                var seq = app.project.sequences[i];
                if (String(seq.sequenceID || "") !== String(sequenceIDEsperada) &&
                    String(seq.name || "") === nomeTmp &&
                    ((donorGuid && String(seq.sequenceID || "") === donorGuid) ||
                     (!donorGuid && nomeExclusivo))) {
                    try { seq.close(); } catch (eClose) {}
                    try { if (app.project.deleteSequence(seq)) { removidas++; } } catch (eDelete) {}
                }
            }
        } catch (eSeqs) {}
        var seqRestante = false;
        try {
            for (i = 0; i < app.project.sequences.numSequences; i++) {
                var seqLida = app.project.sequences[i];
                if (String(seqLida.name || "") === nomeTmp &&
                    ((donorGuid && String(seqLida.sequenceID || "") === donorGuid) ||
                     (!donorGuid && nomeExclusivo))) {
                    seqRestante = true; break;
                }
            }
        } catch (eVerSeq) { seqRestante = true; }

        var restauracaoFonte = _trRestaurarEstadosFonte(cleanup);
        var refsAlvo = _trAlvoReferenciaItens(alvo, ids);
        var usadosNoAlvo = refsAlvo && refsAlvo.ids ? refsAlvo.ids : refsAlvo;
        var alvoInconclusivo = !!(refsAlvo && refsAlvo.inconclusiva === true);
        if (!usadosNoAlvo) { usadosNoAlvo = []; alvoInconclusivo = true; }
        if (!usadosNoAlvo.length && !alvoInconclusivo) {
            for (i = 0; i < ids.length; i++) {
                var achado = _trItemPorNodeId(ids[i]);
                if (!achado.item && !achado.inconclusiva) { removidos++; continue; }
                if (achado.item && _trDescartarItemImportado(achado.item, ids[i])) { removidos++; }
            }
        } else {
            if (usadosNoAlvo.length) {
                _trAdicionarResiduo(residuos,
                    "a timeline pode ter recebido " + usadosNoAlvo.length + " item(ns)");
            }
            if (alvoInconclusivo) {
                _trAdicionarResiduo(residuos, "leitura da timeline inconclusiva");
            }
        }
        for (i = 0; i < ids.length; i++) {
            var relido = _trItemPorNodeId(ids[i]);
            if (relido.item || relido.inconclusiva) {
                _trAdicionarResiduo(residuos, "mídia " + ids[i]);
            }
        }
        var binRemovido = false;
        if (binCreated && binNodeId) {
            var binLido = _trItemPorNodeId(binNodeId);
            if (!binLido.item && !binLido.inconclusiva) { binRemovido = true; }
            else if (binLido.item) {
                try { if (binLido.item.children.numItems === 0) { binLido.item.deleteBin(); } } catch (eBin) {}
                try { $.sleep(20); } catch (eSleep) {}
                binLido = _trItemPorNodeId(binNodeId);
                binRemovido = !binLido.item && !binLido.inconclusiva;
            }
            if (!binRemovido) { _trAdicionarResiduo(residuos, "bin de transições"); }
        } else if (binCreated) {
            _trAdicionarResiduo(residuos, "bin de transições sem identificador");
        }
        if (cleanup && cleanup.inventoryInconclusive) {
            _trAdicionarResiduo(residuos, "importação não identificada no inventário");
        }
        if (!restauracaoFonte.ok) {
            for (i = 0; i < restauracaoFonte.falhas.length; i++) {
                if (!_trListaTem(ids, restauracaoFonte.falhas[i])) {
                    _trAdicionarResiduo(residuos,
                        "fonte preexistente " + restauracaoFonte.falhas[i] + " sem restauração confirmada");
                }
            }
        }
        if (seqRestante) { _trAdicionarResiduo(residuos, "sequência técnica " + nomeTmp); }
        try { app.project.openSequence(String(sequenceIDEsperada)); } catch (eVoltar) {}
        return {ok:true, limpo:residuos.length === 0,
            sequenciasRemovidas:removidas, itensRemovidos:removidos,
            binRemovido:binRemovido, timelinePossivelmenteAlterada:usadosNoAlvo.length > 0,
            residuos:residuos};
    } catch (e) {
        try { app.project.openSequence(String(sequenceIDEsperada)); } catch (eVoltar2) {}
        return {ok:false, limpo:false, residuos:[String(e)]};
    }
}

function _trAbortarPreparacao(etapa, motivo, alvo, sequenceIDEsperada, cleanup) {
    var limpeza = _trDescartarPreparacaoInterna(alvo, sequenceIDEsperada, cleanup);
    var limpo = !!(limpeza && limpeza.limpo === true);
    var residuos = limpeza && limpeza.residuos ? limpeza.residuos : ["limpeza sem recibo verificável"];
    return "OK " + _trJson({ok:false, preparoAbortado:true, etapa:String(etapa || "preparo"),
        motivo:String(motivo || "não consegui preparar a transição"), limpo:limpo,
        residuos:residuos,
        acao:limpo ? "abra ou atualize o DECUPA.VIDEO Helper e tente de novo" :
            "feche este projeto sem salvar antes de continuar",
        cleanup:cleanup, limpeza:limpeza});
}

// Remove somente o preparo identificado pelo recibo devolvido ao CEP. Se o
// helper chegou a colocar qualquer item no alvo, preserva as mídias e manda o
// editor usar Desfazer/fechar sem salvar em vez de fingir rollback completo.
$.global.trDescartarPreparacao = function (sequenceIDEsperada, requestId, importedIdsTexto,
                                            binCreated, binNodeId, donorSequenceGuid,
                                            sequenceNameExclusive) {
    var alvo = null;
    try {
        alvo = _trSequenciaEsperada(sequenceIDEsperada);
        var idsBrutos = String(importedIdsTexto || "").split("|");
        var ids = [], i;
        for (i = 0; i < idsBrutos.length; i++) {
            if (/^[A-Za-z0-9_-]{1,128}$/.test(idsBrutos[i])) { ids.push(idsBrutos[i]); }
        }
        var cleanup = {requestId:String(requestId || ""), importedNodeIds:ids,
            binCreated:String(binCreated) === "1", binNodeId:String(binNodeId || ""),
            tempSequenceName:TR_TMP_PREFIX + String(requestId || ""),
            donorSequenceGuid:String(donorSequenceGuid || ""),
            sequenceNameExclusive:String(sequenceNameExclusive) === "1",
            inventoryInconclusive:false};
        return "OK " + _trJson(_trDescartarPreparacaoInterna(alvo, sequenceIDEsperada, cleanup));
    } catch (e) {
        if (alvo) { try { app.project.openSequence(String(sequenceIDEsperada)); } catch (eVoltar) {} }
        return "OK " + _trJson({ok:false, limpo:false, residuos:[String(e)]});
    }
};

// --- faixas livres / criação ---
function _trLivre(track, iniTk, fimTk) {
    var cc = track.clips;
    for (var i = 0; i < cc.numItems; i++) {
        var s = Number(cc[i].start.ticks), e = Number(cc[i].end.ticks);
        if (s < fimTk && e > iniTk) { return false; }
    }
    return true;
}
function _trVideoLivreAcima(seq, minExcl, iniTk, fimTk) {
    var vts = seq.videoTracks;
    for (var i = minExcl + 1; i < vts.numTracks; i++) {
        if (_trLivre(vts[i], iniTk, fimTk)) { return i; }
    }
    return -1;
}
function _trAudioLivre(seq, iniTk, fimTk) {
    var ats = seq.audioTracks;
    for (var i = 0; i < ats.numTracks; i++) {
        if (_trLivre(ats[i], iniTk, fimTk)) { return i; }
    }
    return -1;
}
function _trAddVideoTrack(sequenceIDEsperada) {
    var seq = _trSequenciaEsperada(sequenceIDEsperada);
    var antes = seq.videoTracks.numTracks;
    try {
        app.enableQE();
        var q = qe.project.getActiveSequence();
        try { q.addTracks(1, antes, 0); } catch (e1) { try { q.addTracks(1); } catch (e2) {} }
    } catch (eq) {}
    var depois = _trSequenciaEsperada(sequenceIDEsperada).videoTracks.numTracks;
    return depois > antes ? depois - 1 : -1;
}
var _trAddAudioTrackErro = "";
function _trAddAudioTrack(sequenceIDEsperada) {
    _trAddAudioTrackErro = "";
    var seq = _trSequenciaEsperada(sequenceIDEsperada);
    var antes = seq.audioTracks.numTracks;
    try {
        app.enableQE();
        var q = qe.project.getActiveSequence();
        var qGuid = "", doadoraId = "";
        try { qGuid = q ? String(q.guid || "") : ""; } catch (eGuid) {}
        try { doadoraId = String(seq.sequenceID || ""); } catch (eDoadora) {}
        if (!q || !qGuid || !doadoraId || qGuid !== doadoraId) {
            _trAddAudioTrackErro = "o QE está em outra sequência; nenhuma faixa foi criada";
            return -1;
        }
        // Premiere Pro 2026: addTracks(numV, vIndex, numA, aChannelType,
        // aIndex, numSub, subChannelType, subIndex).
        q.addTracks(0, 0, 1, 1, antes, 0, 1, 0);
    } catch (eq) {
        _trAddAudioTrackErro = "não consegui criar a faixa de áudio: " +
            (eq && eq.message ? eq.message : String(eq));
    }
    var depois = _trSequenciaEsperada(sequenceIDEsperada).audioTracks.numTracks;
    if (depois <= antes && !_trAddAudioTrackErro) {
        _trAddAudioTrackErro = "o Premiere não confirmou a nova faixa de áudio";
    }
    return depois > antes ? depois - 1 : -1;
}

// ticks por frame da sequência ativa (matemática inteira -> frame-exato)
function _trTpf(seq) {
    var t = 0;
    try { t = parseInt(seq.timebase, 10); } catch (e) {}
    if (!t) { try { t = parseInt(seq.getSettings().videoFrameRate.ticks, 10); } catch (e2) {} }
    if (!t) { t = Math.round(TR_TPS / 24); }   // fallback 24fps
    return t;
}

// apara a FONTE (ProjectItem) p/ o trecho do MEIO de N frames (ou inteira). Retorna placedTicks.
function _trAparOverlay(item, frames, completo, tpf, ovDurSec) {
    var MT = 1;
    var overlayTicks = Math.round((Number(ovDurSec) || 1.5) * TR_TPS);
    var wantTicks = Math.max(1, Math.round(frames)) * tpf;
    if (completo || wantTicks >= overlayTicks) {       // overlay INTEIRO
        try { item.clearInPoint(MT); item.clearOutPoint(MT); }
        catch (e) { try { item.clearInPoint(); item.clearOutPoint(); } catch (e2) {} }
        return overlayTicks;
    }
    var half = Math.round(((overlayTicks - wantTicks) / 2) / tpf) * tpf;   // alinhado a frame
    var inT = half, outT = half + wantTicks;
    try { item.clearInPoint(MT); item.clearOutPoint(MT); } catch (e3) {}
    try { item.setInPoint(String(inT), MT); item.setOutPoint(String(outT), MT); }
    catch (e4) { try { item.setInPoint(String(inT)); item.setOutPoint(String(outT)); } catch (e5) {} }
    return wantTicks;
}

function _trOverlayCentrado(cl, pontoTk, tpf) {
    try {
        var ini = Number(cl.start.ticks), fim = Number(cl.end.ticks);
        var centro = (ini + fim) / 2;
        return ini <= pontoTk && fim >= pontoTk && Math.abs(centro - pontoTk) <= tpf;
    } catch (e) { return false; }
}

// Premiere 26 pode aceitar overwriteClip(tick) e inserir o item um trecho
// adiante. Recupera o TrackItem identificado, move pelo delta real e só então
// confirma. A remoção fica reservada para quando mover e ler de volta falham.
function _trRecentrarOverlay(cl, startTk, placedTicks, pontoTk, tpf) {
    var iniAtual, deltaS, durS;
    try {
        iniAtual = Number(cl.start.ticks);
        deltaS = (Number(startTk) - iniAtual) / TR_TPS;
        durS = Number(placedTicks) / TR_TPS;
        try { cl.move(deltaS); }
        catch (eMove) {
            if (typeof Time === "undefined") { return false; }
            var t1 = new Time(), t2 = new Time();
            t1.ticks = String(startTk); t2.ticks = String(Number(startTk) + Number(placedTicks));
            if (deltaS > 0) { cl.end = t2; cl.start = t1; }
            else { cl.start = t1; cl.end = t2; }
        }
        if (_trOverlayCentrado(cl, pontoTk, tpf)) { return true; }
        // Algumas versões movem o início, mas preservam uma duração arredondada
        // errada. Tenta uma vez fixar a janela exata sem inventar novo clipe.
        if (typeof Time !== "undefined") {
            var a = new Time(), b = new Time();
            a.seconds = Number(startTk) / TR_TPS;
            b.seconds = Number(startTk) / TR_TPS + durS;
            cl.start = a; cl.end = b;
        }
        return _trOverlayCentrado(cl, pontoTk, tpf);
    } catch (e) { return false; }
}

// coloca o TRECHO aparado centrado no corte, em faixa de vídeo livre ACIMA; {clip, erro}
function _trColocarVideo(seq, item, pontoSec, placedTicks, maxTrack, tpf, sequenceIDEsperada) {
    seq = _trSequenciaEsperada(sequenceIDEsperada);
    var pontoTk = Math.round(pontoSec * TR_TPS);
    var startTk = pontoTk - Math.round((placedTicks / 2) / tpf) * tpf;   // centra o trecho no corte
    if (startTk < 0) { startTk = 0; }
    var fimTk = startTk + placedTicks;
    var idx = _trVideoLivreAcima(seq, maxTrack, startTk, fimTk);
    if (idx === -1) {
        idx = _trAddVideoTrack(sequenceIDEsperada);
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        if (idx === -1) { return { clip: null, erro: "Não há faixa de vídeo livre acima dos takes. Crie uma faixa vazia acima e rode de novo." }; }
    }
    seq = _trSequenciaEsperada(sequenceIDEsperada);
    var antes = {}, ccAntes = seq.videoTracks[idx].clips;
    for (var a = 0; a < ccAntes.numItems; a++) {
        try { antes[String(ccAntes[a].nodeId)] = true; } catch (eAntes) {}
    }
    seq.videoTracks[idx].overwriteClip(item, String(startTk));
    /* O Premiere 26.2 pode deslocar o TrackItem um trecho inteiro apesar de
       aceitar o tick pedido (S6 real: corte 10.01, início 10.1768). Portanto o
       clipe novo é identificado pelo nodeId que não existia + ProjectItem, não
       pela hipótese falsa de que o corte ficou dentro dele. */
    var cc = seq.videoTracks[idx].clips;
    var melhor = null, melhorDist = Number.MAX_VALUE;
    for (var i = 0; i < cc.numItems; i++) {
        var cl = cc[i], novo = false, mesmoItem = false;
        try { novo = !antes[String(cl.nodeId)]; } catch (eNovo) {}
        try {
            mesmoItem = cl.projectItem === item ||
                (cl.projectItem && item && String(cl.projectItem.nodeId) === String(item.nodeId));
        } catch (eItem) {}
        if (novo && mesmoItem) {
            if (_trOverlayCentrado(cl, pontoTk, tpf)) { return { clip: cl, erro: null }; }
            if (_trRecentrarOverlay(cl, startTk, placedTicks, pontoTk, tpf)) {
                return { clip: cl, erro: null, recuperado: true };
            }
            try { if (!cl.remove) { return { clip: null, erro: "overlay desalinhado; rollback falhou" }; } cl.remove(false, false); }
            catch (eRemove) { return { clip: null, erro: "overlay desalinhado; rollback falhou" }; }
            return { clip: null, erro: "o Premiere não colocou o overlay centrado no cutTick" };
        }
        if (mesmoItem) {
            var dist = Math.abs(Number(cl.start.ticks) - startTk);
            if (dist < melhorDist) { melhor = cl; melhorDist = dist; }
        }
    }
    return { clip: null, erro: "o Premiere não colocou o overlay centrado no cutTick" };
}

// coloca sfx em faixa de áudio livre, PICO no corte (start = corte - attack); {clip, erro}
function _trColocarAudio(seq, item, pontoSec, durSec, attackSec, tpf, sequenceIDEsperada) {
    seq = _trSequenciaEsperada(sequenceIDEsperada);
    var startSec = pontoSec - (Number(attackSec) || 0);
    if (startSec < 0) { startSec = 0; }
    var iniTk = Math.round(startSec * TR_TPS), fimTk = iniTk + Math.round(durSec * TR_TPS);
    var idx = _trAudioLivre(seq, iniTk, fimTk);
    if (idx === -1) {
        idx = _trAddAudioTrack(sequenceIDEsperada);
        seq = _trSequenciaEsperada(sequenceIDEsperada);
    }
    if (idx === -1) {
        return { clip: null, erro: _trAddAudioTrackErro || "sem faixa de áudio livre" };
    }
    var antes = {};
    try {
        var ccAntes = seq.audioTracks[idx].clips;
        for (var a = 0; a < ccAntes.numItems; a++) {
            try { antes[String(ccAntes[a].nodeId)] = true; } catch (eAntes) {}
        }
    } catch (eSnapshotAntes) {}
    try {
        seq = _trSequenciaEsperada(sequenceIDEsperada);
        seq.audioTracks[idx].overwriteClip(item, _trSecTicks(startSec));
    }
    catch (e) { return { clip: null, erro: (e && e.message ? e.message : String(e)) }; }
    var achado = _trAcharAudioColocado(seq, idx, iniTk, item, antes, tpf);
    if (!achado) { return { clip: null, erro: "o Premiere não colocou o SFX alinhado; rollback falhou ou item deslocado" }; }
    return { clip: achado, erro: null };
}

// recupera o clipe de áudio colocado na faixa idx cujo início casa com iniTk
function _trMesmoProjectItemAudio(clip, item) {
    if (!clip || !item) { return false; }
    try { if (clip.projectItem === item) { return true; } } catch (eRef) {}
    try {
        if (clip.projectItem && String(clip.projectItem.nodeId || "") &&
            String(clip.projectItem.nodeId || "") === String(item.nodeId || "")) { return true; }
    } catch (eNode) {}
    try {
        if (clip.projectItem && clip.projectItem.getMediaPath && item.getMediaPath &&
            _trNorm(clip.projectItem.getMediaPath()) === _trNorm(item.getMediaPath())) { return true; }
    } catch (ePath) {}
    return false;
}
function _trAcharAudioColocado(seq, idx, iniTk, item, antes, tpf) {
    var melhor = null, melhorDist = Number.MAX_VALUE;
    try {
        var cc = seq.audioTracks[idx].clips;
        for (var i = 0; i < cc.numItems; i++) {
            var s = Number(cc[i].start.ticks), e = Number(cc[i].end.ticks);
            var nodeId = "";
            try { nodeId = String(cc[i].nodeId || ""); } catch (eId) {}
            if (nodeId && antes && antes[nodeId]) { continue; }
            if (!_trMesmoProjectItemAudio(cc[i], item)) { continue; }
            var dist = Math.abs(s - iniTk);
            if (dist <= (Number(tpf) || Math.round(TR_TPS / 24))) { return cc[i]; }
            if (dist < melhorDist) { melhorDist = dist; melhor = cc[i]; }
        }
    } catch (e2) {}
    if (melhor) {
        try { if (!melhor.remove) { return null; } melhor.remove(false, false); }
        catch (eRemove) { return null; }
        return null;
    }
    return null;
}

function _trSequenciaTecnicaExata(nomeEsperado) {
    try {
        var seqs = app.project.sequences;
        var total = Number(seqs.numSequences);
        if (!(total >= 0)) { return {ok:false, existe:false}; }
        for (var i = 0; i < total; i++) {
            var s = seqs[i];
            if (!s) { return {ok:false, existe:false}; }
            if (String(s.name || "") === String(nomeEsperado || "")) {
                return {ok:true, existe:true, sequenceID:String(s.sequenceID || "")};
            }
        }
        return {ok:true, existe:false};
    } catch (e) { return {ok:false, existe:false}; }
}

function _trCriarSequenciaTecnica(nome, item) {
    if (!item) { return null; }
    var criada = null;
    try { criada = app.project.createNewSequenceFromClips(nome, [item]); } catch (eCriar) {}
    if (criada && criada.sequenceID) { return criada; }
    try {
        var seqs = app.project.sequences;
        for (var i = seqs.numSequences - 1; i >= 0; i--) {
            if (String(seqs[i].name || "") === String(nome)) { return seqs[i]; }
        }
    } catch (eAchar) {}
    return null;
}

function _trPrimeiroVideo(seq) {
    try {
        for (var t = 0; t < seq.videoTracks.numTracks; t++) {
            var cc = seq.videoTracks[t].clips;
            if (cc.numItems) { return {track:t, clip:cc[0]}; }
        }
    } catch (e) {}
    return null;
}

function _trTodosAudios(seq) {
    var out = [];
    try {
        for (var t = 0; t < seq.audioTracks.numTracks; t++) {
            var cc = seq.audioTracks[t].clips;
            for (var i = 0; i < cc.numItems; i++) { out.push({track:t, clip:cc[i]}); }
        }
    } catch (e) {}
    return out;
}

function _trLocalizarAudio(seq, clip) {
    var todos = _trTodosAudios(seq);
    for (var i = 0; i < todos.length; i++) {
        if (todos[i].clip === clip ||
            (todos[i].clip && clip && String(todos[i].clip.nodeId) === String(clip.nodeId))) {
            return todos[i];
        }
    }
    return null;
}

function _trRefDoador(media, track, clip, papel) {
    var item = clip && clip.projectItem ? clip.projectItem : null;
    var id = "", path = "";
    try { id = String(item && item.nodeId || ""); } catch (eId) {}
    try { path = _trNorm(item && item.getMediaPath ? item.getMediaPath() : ""); } catch (ePath) {}
    if (!id || !path) { throw new Error("o doador da transição não tem identidade forte"); }
    return {media:media, papel:papel, donorTrack:Number(track),
        donorStartTicks:String(clip.start.ticks), donorEndTicks:String(clip.end.ticks),
        donorProjectItemId:id, donorPath:path};
}

/* Pontos que se sobrepõem usam outra pista; os demais reutilizam a mesma.
   A janela considera todos os doadores (overlay, áudio casado e SFX). */
function _trDistribuirPistas(pontos, doadores, ancoraTicks, origemOverlayTicks) {
    origemOverlayTicks = Number(origemOverlayTicks) || 0;
    var minRel = 0, maxRel = 0;
    for (var d = 0; d < doadores.length; d++) {
        var origemDoador = doadores[d].media === "video" && doadores[d].papel === "overlay" ? origemOverlayTicks : 0;
        var ini = Number(doadores[d].donorStartTicks) - origemDoador - ancoraTicks;
        var fim = Number(doadores[d].donorEndTicks) - origemDoador - ancoraTicks;
        if (d === 0 || ini < minRel) { minRel = ini; }
        if (d === 0 || fim > maxRel) { maxRel = fim; }
    }
    var fins = [], lanes = [];
    for (var i = 0; i < pontos.length; i++) {
        var centro = Math.round(Number(pontos[i]) * TR_TPS);
        var inicio = centro + minRel, fimAtual = centro + maxRel, lane = -1;
        for (var l = 0; l < fins.length; l++) {
            if (fins[l] <= inicio) { lane = l; break; }
        }
        if (lane < 0) { lane = fins.length; }
        fins[lane] = fimAtual; lanes.push(lane);
    }
    return lanes;
}

// --- blend mode ---
function _trOpacityComp(item) {
    var comps = item.components;
    for (var i = 0; i < comps.numItems; i++) {
        var c = comps[i];
        if (c.matchName === "AE.ADBE Opacity" || c.displayName === "Opacity" || c.displayName === "Opacidade") { return c; }
    }
    return comps[0];
}
function _trBlendParam(item) {  // a 1a prop "Modo de mesclagem" = a GRAVÁVEL/efetiva
    var op = _trOpacityComp(item); if (!op) { return null; }
    var props = op.properties;
    for (var i = 0; i < props.numItems; i++) {
        var d = (props[i].displayName || "").toLowerCase();
        if (d.indexOf("blend") >= 0 || d.indexOf("mescla") >= 0) { return props[i]; }  // a PRIMEIRA
    }
    return props[1] || props[0];
}
function _trSetBlend(item, nome) {
    var n = String(nome || "screen").toLowerCase();
    if (n === "add" || n === "linear dodge") { n = "linear dodge (add)"; }  // aditivo
    var val = TR_BLEND_VAL[n];
    if (typeof val !== "number") { return false; }
    var p = _trBlendParam(item);
    if (!p) { return false; }
    try {
        if (p.isTimeVarying && p.isTimeVarying()) { p.setTimeVarying(false); }
        p.setValue(val, true);
        return true;
    } catch (e) { return false; }
}

// --- INTENSIDADE: opacidade do overlay (0-100 direto na prop "Opacity") ---
function _trSetOpacity(item, pct) {
    var op = _trOpacityComp(item);
    if (!op) { return false; }
    var props = op.properties;
    for (var i = 0; i < props.numItems; i++) {
        var d = (props[i].displayName || "").toLowerCase();
        // a prop de opacidade em si (não o blend / não o mate)
        if ((d.indexOf("opacity") >= 0 || d.indexOf("opacidad") >= 0) &&
            d.indexOf("blend") < 0 && d.indexOf("mescla") < 0) {
            try {
                if (props[i].isTimeVarying && props[i].isTimeVarying()) { props[i].setTimeVarying(false); }
                props[i].setValue(Number(pct), true);
                return true;
            } catch (e) { return false; }
        }
    }
    return false;
}

// --- INTENSIDADE: ganho do SFX via Level (componente Volume) ---
// Mesma fórmula do editar.jsx: level = 10^((dB-15)/20); dB = 20*log10(i/100).
function _trLevelParam(cl) {
    // Mesmo matcher do editar.jsx::_paramLevel: displayName é LOCALIZADO
    // ("Level" en, "Nível" pt-BR, "Nivel" es…) e o Bypass vem com nome vazio
    // no PPro 2026 pt-BR — sem o fallback, o volume do SFX nunca era ajustado
    // em Premiere fora do inglês.
    try {
        for (var i = 0; i < cl.components.numItems; i++) {
            var comp = cl.components[i];
            var dn = "";
            try { dn = comp.displayName; } catch (e) {}
            if (dn && dn.toLowerCase().indexOf("volume") >= 0 &&
                dn.toLowerCase().indexOf("canal") < 0 && dn.toLowerCase().indexOf("channel") < 0) {
                for (var p = 0; p < comp.properties.numItems; p++) {
                    var pr = comp.properties[p];
                    var pdn = "";
                    try { pdn = pr.displayName; } catch (e2) {}
                    if (pdn && /level|n[ií]vel|niveau|pegel|livello/i.test(pdn)) { return pr; }
                }
                if (comp.properties.numItems >= 2) { return comp.properties[1]; }
            }
        }
    } catch (e3) {}
    return null;
}
function _trSetGanho(cl, pct) {
    var pr = _trLevelParam(cl);
    if (!pr) { return false; }
    var i = Number(pct);
    if (!(i > 0)) { i = 100; }
    var db = 20 * (Math.log(i / 100) / Math.LN10);        // 100% -> 0 dB; 50% -> -6 dB
    var level = Math.pow(10, (db - 15) / 20);
    if (level < 0) { level = 0; } if (level > 1) { level = 1; }
    try {
        try { pr.setTimeVarying(false); } catch (eT) {}
        pr.setValue(level, true);
        return true;
    } catch (e) { return false; }
}

// --- cover scale (preenche o frame pelo MAIOR fator) ---
function _trScaleParam(item) {
    var comps = item.components, motion = null;
    for (var i = 0; i < comps.numItems; i++) {
        var c = comps[i];
        if (c.matchName === "AE.ADBE Motion" || c.displayName === "Motion" || c.displayName === "Movimento") { motion = c; break; }
    }
    if (!motion) { return null; }
    var props = motion.properties;
    for (var j = 0; j < props.numItems; j++) {
        var d = (props[j].displayName || "").toLowerCase();
        if (d === "scale" || d === "escala") { return props[j]; }
    }
    return null;
}
function _trCoverScale(item, seq, srcW, srcH) {
    try {
        var st = seq.getSettings();
        var f = Math.max(st.videoFrameWidth / srcW, st.videoFrameHeight / srcH);
        var p = _trScaleParam(item);
        if (!p) { return false; }
        p.setValue(f * 100.0, true);
        return true;
    } catch (e) { return false; }
}

// ---- serializador JSON mínimo (ExtendScript ES3 não tem JSON) ----
function _trEsc(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
        .replace(/\r/g, " ").replace(/\n/g, " ").replace(/\t/g, " ");
}
function _trJson(v) {
    if (v === null || v === undefined) { return "null"; }
    var t = typeof v;
    if (t === "number") { return isFinite(v) ? String(v) : "0"; }
    if (t === "boolean") { return v ? "true" : "false"; }
    if (t === "string") { return '"' + _trEsc(v) + '"'; }
    if (v instanceof Array) {
        var a = []; for (var i = 0; i < v.length; i++) { a.push(_trJson(v[i])); }
        return "[" + a.join(",") + "]";
    }
    var parts = [];
    for (var k in v) { if (v.hasOwnProperty(k)) { parts.push('"' + _trEsc(k) + '":' + _trJson(v[k])); } }
    return "{" + parts.join(",") + "}";
}

"transicoes.jsx carregado";
