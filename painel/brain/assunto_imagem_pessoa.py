"""P2-B: busca local e efêmera de pessoa nos takes já encontrados pelo Movimento.

Este módulo não chama serviços remotos, não baixa pesos e não grava foto ou
embedding. Os pesos OpenCV são uma dependência explícita do computador do editor.
"""
import hashlib
import math
import os

import cv2
import numpy as np

from brain import assunto_imagem as base


ErroAssuntoImagem = base.ErroAssuntoImagem
METODO_PESSOA = "opencv-yunet-sface-local-nao-calibrado"
PREPROCESSAMENTO = "yunet-bgr-sface-aligncrop-v1"
PESOS_YUNET_LICENCA = "nao verificada; exige gate de licenca antes de uso"
PESOS_SFACE_LICENCA = "nao verificada; exige gate de licenca antes de uso"
CALIBRACAO_LIMIAR = "nao calibrado com material real; exige gate de calibracao"
_LIMIARES = {"score_quadro": .65, "quadros_minimos": 3, "consecutivos_minimos": 2}


class BackendOpenCVYuNetSFace:
    """Adapter mínimo, lazy e local para YuNet/SFace já presentes no disco."""
    modelo = "opencv-yunet-sface"
    versao = "opencv-local"
    preprocessamento = PREPROCESSAMENTO

    def __init__(self, peso_yunet, peso_sface, *, licenca_confirmada=False,
                 calibracao_confirmada=False):
        self.peso_yunet = os.fspath(peso_yunet) if peso_yunet else ""
        self.peso_sface = os.fspath(peso_sface) if peso_sface else ""
        self._detector = None
        self._reconhecedor = None
        self.licenca_confirmada = licenca_confirmada is True
        self.calibracao_confirmada = calibracao_confirmada is True
        self.versao = "opencv-" + str(getattr(cv2, "__version__", "desconhecida"))

    def preparar(self):
        if not self.peso_yunet or not os.path.isfile(self.peso_yunet):
            raise ErroAssuntoImagem("pesos YuNet nao encontrados; informe um caminho local existente.")
        if not self.peso_sface or not os.path.isfile(self.peso_sface):
            raise ErroAssuntoImagem("pesos SFace nao encontrados; informe um caminho local existente.")
        if not self.licenca_confirmada:
            raise ErroAssuntoImagem("confirme a licenca dos pesos YuNet/SFace antes de usar reconhecimento de pessoa.")
        if not self.calibracao_confirmada:
            raise ErroAssuntoImagem("calibre e confirme o limiar com material real antes de usar reconhecimento de pessoa.")
        if not hasattr(cv2, "FaceDetectorYN") or not hasattr(cv2, "FaceRecognizerSF"):
            raise ErroAssuntoImagem("esta versao do OpenCV nao possui YuNet/SFace.")
        try:
            self._detector = cv2.FaceDetectorYN.create(self.peso_yunet, "", (320, 320))
            self._reconhecedor = cv2.FaceRecognizerSF.create(self.peso_sface, "")
        except cv2.error as erro:
            raise ErroAssuntoImagem("nao consegui abrir os pesos YuNet/SFace informados.") from erro
        self.versao += "-" + _sha256_arquivo(self.peso_yunet)[:10] + "-" + _sha256_arquivo(self.peso_sface)[:10]
        return self

    def analisar(self, imagem):
        if self._detector is None or self._reconhecedor is None:
            self.preparar()
        if not isinstance(imagem, np.ndarray) or imagem.ndim < 2 or imagem.size == 0:
            return []
        altura, largura = imagem.shape[:2]
        try:
            self._detector.setInputSize((largura, altura))
            _ok, faces = self._detector.detect(imagem)
        except cv2.error as erro:
            raise ErroAssuntoImagem("YuNet nao conseguiu analisar este quadro.") from erro
        if faces is None:
            return []
        saida = []
        for face in faces:
            try:
                alinhado = self._reconhecedor.alignCrop(imagem, face)
                embedding = self._reconhecedor.feature(alinhado).reshape(-1)
            except cv2.error:
                continue
            saida.append({"bbox": [float(face[0]), float(face[1]), float(face[2]), float(face[3])],
                          "embedding": embedding})
        return saida


def _sha256_arquivo(caminho):
    with open(caminho, "rb") as arquivo:
        return hashlib.sha256(arquivo.read()).hexdigest()


def _imagem(caminho, mensagem):
    imagem = cv2.imread(os.fspath(caminho), cv2.IMREAD_COLOR)
    if imagem is None:
        raise ErroAssuntoImagem(mensagem)
    return imagem


def _celulas_ephemeras(sprite):
    """Mesma grade P2-A, porém sem repetir fotos de pessoas no cache persistente."""
    imagem = _imagem(sprite, "sprite do take esta invalido.")
    altura, largura = imagem.shape[:2]
    if altura < base.TILE_ROWS or largura < base.TILE_COLS:
        raise ErroAssuntoImagem("sprite do take esta invalido.")
    saida = []
    for indice in range(base._N_QUADROS):
        linha, coluna = divmod(indice, base.TILE_COLS)
        y0, y1 = round(linha * altura / base.TILE_ROWS), round((linha + 1) * altura / base.TILE_ROWS)
        x0, x1 = round(coluna * largura / base.TILE_COLS), round((coluna + 1) * largura / base.TILE_COLS)
        recorte = imagem[y0:y1, x0:x1]
        ok, codificado = cv2.imencode(".jpg", recorte, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if not ok:
            raise ErroAssuntoImagem("nao consegui separar os quadros do sprite.")
        saida.append((recorte, hashlib.sha256(codificado.tobytes()).hexdigest()))
    return saida


def _hash_quadro(imagem):
    ok, codificado = cv2.imencode(".jpg", imagem, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ok:
        raise ErroAssuntoImagem("nao consegui preparar o quadro ampliado.")
    return hashlib.sha256(codificado.tobytes()).hexdigest()


def _evidencias_ampliadas(imagens):
    imagens = list(imagens or [])[:base._N_QUADROS]
    if not imagens:
        return []
    fracoes = (.2, .5, .8) if len(imagens) == 3 else tuple((i + .5) / len(imagens) for i in range(len(imagens)))
    return [(imagem, _hash_quadro(imagem), fracoes[i]) for i, imagem in enumerate(imagens)]


def _rosto_utilizavel(rosto, minimo):
    if not isinstance(rosto, dict):
        return None
    bbox, embedding = rosto.get("bbox"), rosto.get("embedding")
    if not isinstance(bbox, (list, tuple, np.ndarray)) or len(bbox) != 4:
        return None
    try:
        bbox = [float(valor) for valor in bbox]
        vetor = np.asarray(embedding, dtype=np.float64).reshape(-1)
    except (TypeError, ValueError):
        return None
    if (not all(math.isfinite(valor) for valor in bbox) or bbox[2] < minimo or bbox[3] < minimo or
            vetor.size == 0 or not np.isfinite(vetor).all() or float(np.linalg.norm(vetor)) == 0.0):
        return None
    return {"bbox": bbox, "embedding": vetor}


def _analisar_rosto(backend, imagem, minimo):
    try:
        rostos = backend.analisar(imagem)
    except ErroAssuntoImagem:
        raise
    except Exception as erro:
        raise ErroAssuntoImagem("o comparador local de pessoa falhou neste quadro.") from erro
    if not isinstance(rostos, (list, tuple)):
        raise ErroAssuntoImagem("o comparador local devolveu rostos em formato invalido.")
    return [rosto for rosto in (_rosto_utilizavel(r, minimo) for r in rostos) if rosto]


def _cosseno(a, b):
    if a.shape != b.shape:
        raise ErroAssuntoImagem("embeddings do comparador local sao incompativeis.")
    denominador = float(np.linalg.norm(a) * np.linalg.norm(b))
    if not math.isfinite(denominador) or denominador <= 0:
        raise ErroAssuntoImagem("embedding invalido do comparador local.")
    score = float(np.dot(a, b) / denominador)
    if not math.isfinite(score) or score < -1.000001 or score > 1.000001:
        raise ErroAssuntoImagem("score cosseno invalido do comparador local.")
    return max(-1.0, min(1.0, score))


def _referencias(caminhos, backend, minimo):
    if not isinstance(caminhos, (list, tuple)) or not caminhos:
        raise ErroAssuntoImagem("envie ao menos uma foto de referencia.")
    saida, hashes = [], []
    for caminho in caminhos:
        if not isinstance(caminho, (str, os.PathLike)) or not os.path.isfile(caminho):
            raise ErroAssuntoImagem("foto de referencia invalida ou nao encontrada.")
        rostos = _analisar_rosto(backend, _imagem(caminho, "foto de referencia invalida."), minimo)
        if len(rostos) != 1:
            raise ErroAssuntoImagem("cada foto de referencia precisa ter exatamente um rosto utilizavel.")
        saida.append(rostos[0]["embedding"])
        hashes.append(_sha256_arquivo(caminho))
    return saida, hashes


def _pontuar_quadros(quadros, referencias, backend, minimo):
    scores, vencedores, tem_rosto = [], [], False
    for quadro in quadros:
        imagem = quadro[0]
        rostos = _analisar_rosto(backend, imagem, minimo)
        tem_rosto = tem_rosto or bool(rostos)
        melhor_score, melhor = -1.0, None
        for indice, rosto in enumerate(rostos):
            score = sum(_cosseno(rosto["embedding"], referencia) for referencia in referencias) / len(referencias)
            if score > melhor_score:
                melhor_score, melhor = score, {"indice": indice,
                                                "bbox": [int(round(v)) for v in rosto["bbox"]]}
        scores.append(max(0.0, melhor_score))
        vencedores.append(melhor)
    return scores, vencedores, tem_rosto


def _limiares(limiares):
    limites = dict(_LIMIARES)
    if limiares is not None:
        if not isinstance(limiares, dict) or set(limiares) - set(_LIMIARES):
            raise ErroAssuntoImagem("limiares invalidos.")
        limites.update(limiares)
    try:
        limites["score_quadro"] = float(limites["score_quadro"])
        limites["quadros_minimos"] = int(limites["quadros_minimos"])
        limites["consecutivos_minimos"] = int(limites["consecutivos_minimos"])
    except (TypeError, ValueError):
        raise ErroAssuntoImagem("limiares invalidos.") from None
    if (not 0 <= limites["score_quadro"] <= 1 or not 1 <= limites["quadros_minimos"] <= base._N_QUADROS or
            not 1 <= limites["consecutivos_minimos"] <= base._N_QUADROS):
        raise ErroAssuntoImagem("limiares invalidos.")
    return limites


def _caminho_sprite(item, manifesto_path):
    sprite = item.get("sprite") if isinstance(item, dict) else None
    if not isinstance(sprite, str) or not sprite or os.path.isabs(sprite):
        raise ErroAssuntoImagem("manifesto invalido; take sem sprite 4x3.")
    pasta = os.path.realpath(os.path.dirname(manifesto_path))
    caminho = os.path.realpath(os.path.join(pasta, sprite))
    try:
        dentro = os.path.commonpath([pasta, caminho]) == pasta
    except ValueError:
        dentro = False
    if not dentro:
        raise ErroAssuntoImagem("manifesto invalido; sprite aponta para fora da pasta do acervo.")
    return caminho


def _orig_e_proxy(item, manifesto):
    src = item.get("src") if isinstance(item, dict) else None
    orig = item.get("orig") or (manifesto.get("originais") or {}).get(src)
    if not isinstance(orig, str) or not orig:
        raise ErroAssuntoImagem("manifesto invalido; take sem original identificado.")
    proxies = manifesto.get("proxies", {})
    proxy = item.get("proxy") or (proxies.get(src) if isinstance(proxies, dict) else None)
    return orig, proxy if isinstance(proxy, str) and proxy else None


def _extrair_opencv(caminho, inicio, fim):
    captura = cv2.VideoCapture(caminho)
    if not captura.isOpened():
        raise ErroAssuntoImagem("nao consegui abrir a midia autorizada para conferir o rosto.")
    try:
        fps = float(captura.get(cv2.CAP_PROP_FPS)) or 24.0
        saida = []
        for parte in (.2, .5, .8):
            captura.set(cv2.CAP_PROP_POS_FRAMES, int((inicio + (fim - inicio) * parte) * fps))
            ok, quadro = captura.read()
            if ok and quadro is not None:
                saida.append(quadro)
        return saida
    finally:
        captura.release()


def _inconclusivo(comum, hashes, aviso, precisa_consentimento=True):
    resultado = dict(comum)
    resultado.update({"score": 0.0, "quadroJustificativa": None, "janelasVisiveis": [],
                      "status": "inconclusivo", "aviso": aviso,
                      "referencias": {"quantidade": len(hashes), "hashes": hashes},
                      "rostoVencedor": None,
                      "precisaConsentimentoOriginal": bool(precisa_consentimento)})
    return resultado


def _janelas_ampliadas(indices, evidencias, in_frame, out_frame):
    fracoes = [evidencia[2] for evidencia in evidencias]
    bordas = [0.0]
    for i in range(len(fracoes) - 1):
        bordas.append((fracoes[i] + fracoes[i + 1]) / 2.0)
    bordas.append(1.0)
    grupos, inicio, bons = [], None, set(indices)
    total = max(1, out_frame - in_frame)
    for indice in range(len(fracoes) + 1):
        if indice < len(fracoes) and indice in bons:
            if inicio is None:
                inicio = indice
        elif inicio is not None:
            fim = indice - 1
            grupos.append({"inFrame": max(in_frame, int(math.floor(in_frame + bordas[inicio] * total))),
                           "outFrame": min(out_frame, int(math.ceil(in_frame + bordas[fim + 1] * total)))})
            inicio = None
    return [grupo for grupo in grupos if grupo["outFrame"] > grupo["inFrame"]]


def _cache_neutro(cache_dir, hashes, quadros, backend):
    """Apenas hashes/metadados: nunca vetor facial, recorte ou foto."""
    chave = base._chave("pessoa", hashes, [h for _, h in quadros], backend.modelo, backend.versao,
                        backend.preprocessamento)
    base._atomico_json(os.path.join(cache_dir, "pessoa", chave + ".json"), {
        "referencias_sha256": hashes, "modelo": backend.modelo, "versao": backend.versao,
        "preprocessamento": backend.preprocessamento,
    })


def buscar_pessoa(eventos, referencias, nome, *, modo="pessoa", backend, cache_dir, limiares=None,
                  permitir_originais=False, extrator=None, tamanho_minimo_rosto=16):
    """Retorna somente candidatos neutros; a chamada não altera projeto ou timeline."""
    if modo != "pessoa":
        raise ErroAssuntoImagem("este motor so atende o modo pessoa.")
    if not isinstance(nome, str) or not nome.strip():
        raise ErroAssuntoImagem("informe o nome do assunto procurado.")
    if not isinstance(eventos, (list, tuple)) or not eventos:
        raise ErroAssuntoImagem("selecione ao menos um evento para fazer a busca.")
    if not isinstance(cache_dir, (str, os.PathLike)) or not str(cache_dir):
        raise ErroAssuntoImagem("informe uma pasta de cache para esta busca.")
    if not isinstance(permitir_originais, bool) or not isinstance(tamanho_minimo_rosto, int) or tamanho_minimo_rosto < 1:
        raise ErroAssuntoImagem("opcoes de pessoa invalidas.")
    if not hasattr(backend, "analisar") or not all(isinstance(getattr(backend, campo, None), str) and getattr(backend, campo)
                                                    for campo in ("modelo", "versao", "preprocessamento")):
        raise ErroAssuntoImagem("comparador local de pessoa invalido.")
    if hasattr(backend, "preparar"):
        backend.preparar()
    limites = _limiares(limiares)
    # Valida o escopo inteiro antes de abrir qualquer foto de referência ou mídia.
    # Um manifesto hostil nunca deve ficar mascarado por um backend/foto posterior.
    eventos_lidos = []
    for descritor in eventos:
        evento_id, manifesto_path, manifesto = base._ler_evento(descritor)
        eventos_lidos.append((evento_id, manifesto_path, manifesto, base._validar_manifesto(manifesto)))
    refs, hashes = _referencias(referencias, backend, tamanho_minimo_rosto)
    aviso = ("Limiar ainda nao calibrado com material real; resultado e somente provavel mesma pessoa.")
    if len(hashes) == 1:
        aviso += " Envie 2 fotos de referencia para melhorar a confianca."
    resultados, vistos = [], set()
    for evento_id, manifesto_path, manifesto, fps in eventos_lidos:
        for pilha, itens in (("takes", manifesto["takes"]), ("descartado", manifesto["lixo"])):
            for item in itens:
                if not isinstance(item, dict):
                    raise ErroAssuntoImagem("manifesto invalido; take em formato inesperado.")
                efetiva = item.get("pilha", "duvida") if pilha == "takes" else "descartado"
                if efetiva not in ("ouro", "variacao", "duvida", "descartado"):
                    raise ErroAssuntoImagem("manifesto invalido; pilha de take inesperada.")
                try:
                    inicio, fim = float(item.get("in")), float(item.get("out"))
                except (TypeError, ValueError):
                    raise ErroAssuntoImagem("manifesto invalido; take sem limites validos.") from None
                if not math.isfinite(inicio) or not math.isfinite(fim) or fim <= inicio:
                    raise ErroAssuntoImagem("manifesto invalido; take sem limites validos.")
                orig, proxy = _orig_e_proxy(item, manifesto)
                in_frame, out_frame = base._frame(inicio, fps), base._frame(fim, fps)
                if out_frame <= in_frame:
                    raise ErroAssuntoImagem("manifesto invalido; take menor que um quadro.")
                comum = {"eventoId": evento_id, "manifesto": manifesto_path, "orig": orig, "src": item.get("src"),
                          "inFrame": in_frame, "outFrame": out_frame, "pilhaEfetiva": efetiva,
                          "metodo": METODO_PESSOA, "modelo": backend.modelo, "versao": backend.versao}
                identidade = (base._caminho_canonico(evento_id), base._caminho_canonico(orig), in_frame)
                if identidade in vistos:
                    continue
                quadros = _celulas_ephemeras(_caminho_sprite(item, manifesto_path))
                _cache_neutro(os.fspath(cache_dir), hashes, quadros, backend)
                evidencias = [(imagem, hash_quadro, (i + .5) / base._N_QUADROS)
                              for i, (imagem, hash_quadro) in enumerate(quadros)]
                ampliado = False
                scores, vencedores, tem_rosto = _pontuar_quadros(evidencias, refs, backend, tamanho_minimo_rosto)
                if not tem_rosto:
                    # Proxy é o próximo degrau permitido. Original só entra no caminho
                    # quando o chamador entregou consentimento booleano explícito.
                    evidencias_ampliadas = []
                    if proxy:
                        leitor_proxy = extrator or _extrair_opencv
                        evidencias_ampliadas = _evidencias_ampliadas(
                            imagem for imagem in leitor_proxy(proxy, inicio, fim) if isinstance(imagem, np.ndarray))
                    if evidencias_ampliadas:
                        scores, vencedores, tem_rosto = _pontuar_quadros(
                            evidencias_ampliadas, refs, backend, tamanho_minimo_rosto)
                    if (not evidencias_ampliadas or not tem_rosto) and permitir_originais:
                        leitor = extrator or _extrair_opencv
                        evidencias_ampliadas = _evidencias_ampliadas(
                            imagem for imagem in leitor(orig, inicio, fim) if isinstance(imagem, np.ndarray))
                        if evidencias_ampliadas:
                            scores, vencedores, tem_rosto = _pontuar_quadros(
                                evidencias_ampliadas, refs, backend, tamanho_minimo_rosto)
                    if not evidencias_ampliadas:
                        resultados.append(_inconclusivo(comum, hashes, aviso))
                        vistos.add(identidade)
                        continue
                    if not tem_rosto:
                        resultados.append(_inconclusivo(comum, hashes, aviso,
                                                        precisa_consentimento=not permitir_originais))
                        vistos.add(identidade)
                        continue
                    evidencias = evidencias_ampliadas
                    ampliado = True
                    if len(scores) < limites["quadros_minimos"]:
                        resultados.append(_inconclusivo(comum, hashes, aviso,
                                                        precisa_consentimento=not permitir_originais))
                        vistos.add(identidade)
                        continue
                agregado = base._agregar(scores, limites)
                if agregado is None:
                    continue
                indices, melhor, score = agregado
                if len(hashes) == 1:
                    score = round(score * .85, 4)
                evidencia = evidencias[melhor]
                indice_quadro = min(base._N_QUADROS - 1, int(evidencia[2] * base._N_QUADROS))
                janelas = (_janelas_ampliadas(indices, evidencias, in_frame, out_frame) if ampliado else
                           base._janelas(indices, in_frame, out_frame))
                resultado = dict(comum)
                resultado.update({"score": score, "quadroJustificativa": {"indice": indice_quadro,
                                  "tempoFonte": round(inicio + evidencia[2] * (fim - inicio), 4),
                                  "hash": evidencia[1]}, "janelasVisiveis": janelas,
                                  "status": "provavel_mesma_pessoa", "aviso": aviso,
                                  "referencias": {"quantidade": len(hashes), "hashes": hashes},
                                  "rostoVencedor": vencedores[melhor], "precisaConsentimentoOriginal": False})
                resultados.append(resultado)
                vistos.add(identidade)
    return resultados
