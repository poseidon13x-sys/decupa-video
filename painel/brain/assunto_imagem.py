"""P2-A: acha coisas parecidas somente nos takes que o movimento ja delimitou.

Este modulo e' propositalmente neutro: le manifestos e sprites, devolve candidatos,
e usa o transporte OpenRouter que ja existe. Nao escreve manifesto, memoria, acervo
ou timeline. O cache desta busca so existe na pasta explicitamente injetada.
"""
import hashlib
import json
import math
import os
import tempfile

import cv2
import numpy as np

from brain.visao import juiz_openrouter as juiz
from brain.visao.sprite import TILE_COLS, TILE_FRAMES, TILE_ROWS


METODO_PARECIDO = "openrouter_parecido_sprite_4x3"
_N_QUADROS = TILE_FRAMES
_PROMPT = "assunto-parecido-4x3-v1"
_PREPROCESSAMENTO = "sprite-4x3-celulas-jpeg-v1"
_LIMIARES = {"score_quadro": 0.70, "quadros_minimos": 3, "consecutivos_minimos": 2}


class ErroAssuntoImagem(ValueError):
    """Entrada que nao permite uma busca honesta e limitada ao movimento."""


def _sha256_bytes(dado):
    return hashlib.sha256(dado).hexdigest()


def _sha256_arquivo(caminho):
    with open(caminho, "rb") as arquivo:
        return _sha256_bytes(arquivo.read())


def _json_estavel(dado):
    return json.dumps(dado, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def _chave(*partes):
    return _sha256_bytes("\n".join(str(parte) for parte in partes).encode("utf-8"))


def _caminho_canonico(caminho):
    return str(caminho or "").replace("\\", "/").rstrip("/").lower()


def _frame(segundos, fps):
    """Mesmo arredondamento positivo de Math.round usado pela Takes."""
    return int(math.floor(float(segundos) * float(fps) + 0.5))


def _ler_json(caminho):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dado = json.load(arquivo)
    except (OSError, ValueError, TypeError) as erro:
        raise ErroAssuntoImagem("manifesto invalido; confira o arquivo selecionado.") from erro
    if not isinstance(dado, dict):
        raise ErroAssuntoImagem("manifesto invalido; esperava um objeto de decupagem.")
    return dado


def _ler_evento(descritor):
    if not isinstance(descritor, dict):
        raise ErroAssuntoImagem("evento invalido; falta a descricao do manifesto.")
    evento_id = descritor.get("eventoId", descritor.get("id"))
    if not isinstance(evento_id, str) or not evento_id:
        raise ErroAssuntoImagem("evento invalido; falta o identificador do evento.")
    origem = descritor.get("manifesto", descritor.get("caminho"))
    if isinstance(origem, dict):
        # Aceita o manifesto ja lido para um chamador que ainda nao possui caminho,
        # sem inventar escrita. O rotulo continua explicito para a saida neutra.
        rotulo = descritor.get("caminho") or descritor.get("manifestoCaminho") or ""
        dados = origem
    elif isinstance(origem, (str, os.PathLike)) and str(origem):
        rotulo = os.fspath(origem)
        dados = _ler_json(rotulo)
    else:
        raise ErroAssuntoImagem("evento invalido; falta o caminho do manifesto.")
    if not isinstance(dados, dict):
        raise ErroAssuntoImagem("manifesto invalido; esperava um objeto de decupagem.")
    return evento_id, rotulo, dados


def _validar_manifesto(manifesto):
    movimento = manifesto.get("movimento")
    if not isinstance(movimento, dict) or movimento.get("estado") != "concluido":
        raise ErroAssuntoImagem("Faca o Movimento primeiro.")
    takes, lixo = manifesto.get("takes"), manifesto.get("lixo")
    if not isinstance(takes, list) or not isinstance(lixo, list):
        raise ErroAssuntoImagem("manifesto invalido; takes ou lixo estao em formato inesperado.")
    if not isinstance(manifesto.get("originais"), dict):
        raise ErroAssuntoImagem("manifesto invalido; mapa de originais ausente ou inesperado.")
    if not takes and not lixo:
        raise ErroAssuntoImagem("O Movimento terminou mas nao achou take nesta selecao.")
    sequencia = manifesto.get("sequencia")
    try:
        fps = float((sequencia or {}).get("fps"))
    except (AttributeError, TypeError, ValueError):
        fps = 0.0
    if not math.isfinite(fps) or fps <= 0:
        raise ErroAssuntoImagem("manifesto invalido; falta fps valido da sequencia.")
    return fps


def _atomico_json(caminho, dado):
    pasta = os.path.dirname(caminho)
    os.makedirs(pasta, exist_ok=True)
    fd, temporario = tempfile.mkstemp(prefix=".tmp-", dir=pasta, text=True)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as arquivo:
            json.dump(dado, arquivo, ensure_ascii=True, separators=(",", ":"))
        os.replace(temporario, caminho)
    finally:
        if os.path.exists(temporario):
            try:
                os.remove(temporario)
            except OSError:
                pass


def _cache_json(caminho):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dado = json.load(arquivo)
        return dado if isinstance(dado, dict) else None
    except (OSError, ValueError, TypeError):
        return None


def _referencias(referencias, cache_dir, modelo, versao):
    if not isinstance(referencias, (list, tuple)) or not referencias:
        raise ErroAssuntoImagem("envie ao menos uma foto de referencia.")
    saida = []
    for referencia in referencias:
        if not isinstance(referencia, (str, os.PathLike)) or not os.path.isfile(referencia):
            raise ErroAssuntoImagem("foto de referencia invalida ou nao encontrada.")
        caminho = os.fspath(referencia)
        conteudo_hash = _sha256_arquivo(caminho)
        chave = _chave(conteudo_hash, modelo, versao)
        cache = os.path.join(cache_dir, "referencias", chave + ".json")
        if _cache_json(cache) is None:
            _atomico_json(cache, {"hash": conteudo_hash, "modelo": modelo, "versao": versao})
        saida.append((caminho, conteudo_hash))
    return saida


def _celulas_do_sprite(sprite, cache_dir, modelo, preprocessamento):
    """Divide o mosaico 4x3 existente; nao cria outro formato de miniatura."""
    try:
        conteudo = open(sprite, "rb").read()
        imagem = cv2.imdecode(np.frombuffer(conteudo, dtype=np.uint8), cv2.IMREAD_COLOR)
    except OSError as erro:
        raise ErroAssuntoImagem("sprite do take nao foi encontrado.") from erro
    if imagem is None or imagem.shape[0] < 3 or imagem.shape[1] < 4:
        raise ErroAssuntoImagem("sprite do take esta invalido.")
    altura, largura = imagem.shape[:2]
    celulas = []
    for indice in range(_N_QUADROS):
        linha, coluna = divmod(indice, TILE_COLS)
        y0, y1 = round(linha * altura / TILE_ROWS), round((linha + 1) * altura / TILE_ROWS)
        x0, x1 = round(coluna * largura / TILE_COLS), round((coluna + 1) * largura / TILE_COLS)
        recorte = imagem[y0:y1, x0:x1]
        ok, codificado = cv2.imencode(".jpg", recorte, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if not ok:
            raise ErroAssuntoImagem("nao consegui separar os quadros do sprite.")
        bruto = codificado.tobytes()
        quadro_hash = _sha256_bytes(bruto)
        chave = _chave(quadro_hash, modelo, preprocessamento)
        destino = os.path.join(cache_dir, "quadros", chave + ".jpg")
        cache_integro = False
        if os.path.isfile(destino):
            try:
                cache_integro = _sha256_arquivo(destino) == quadro_hash
            except OSError:
                cache_integro = False
        if not cache_integro:
            os.makedirs(os.path.dirname(destino), exist_ok=True)
            fd, temporario = tempfile.mkstemp(prefix=".tmp-", suffix=".jpg", dir=os.path.dirname(destino))
            try:
                with os.fdopen(fd, "wb") as arquivo:
                    arquivo.write(bruto)
                os.replace(temporario, destino)
            finally:
                if os.path.exists(temporario):
                    try:
                        os.remove(temporario)
                    except OSError:
                        pass
        celulas.append((destino, quadro_hash))
    return celulas


def _conteudo_parecido(nome, refs, celulas):
    instrucao = (
        "Compare as fotos de referencia com os 12 quadros numerados do mesmo take. "
        "O modo e coisa parecida, nao reconhecimento de pessoa. Responda SOMENTE JSON fechado: "
        '{"quadros":[{"indice":0,"score":0.0},...{"indice":11,"score":0.0}]}. '
        "Use exatamente os indices 0 a 11 uma vez cada e score de 0 a 1."
    )
    conteudo = [{"type": "text", "text": instrucao + " Assunto: " + nome}]
    conteudo.append({"type": "text", "text": "Fotos de referencia:"})
    conteudo.extend(juiz._img_part(caminho) for caminho, _ in refs)
    conteudo.append({"type": "text", "text": "Quadros 0 a 11, em ordem temporal:"})
    conteudo.extend(juiz._img_part(caminho) for caminho, _ in celulas)
    return conteudo


def _texto_da_resposta(resposta):
    try:
        texto = resposta["choices"][0]["message"].get("content")
    except (KeyError, IndexError, TypeError, AttributeError):
        return None
    if isinstance(texto, list):
        texto = " ".join(parte.get("text", "") for parte in texto if isinstance(parte, dict))
    return texto if isinstance(texto, str) else None


def _scores_fechados(resposta):
    texto = _texto_da_resposta(resposta)
    if not texto:
        return None
    try:
        dado = json.loads(texto)
    except (TypeError, ValueError):
        return None
    if not isinstance(dado, dict) or set(dado) != {"quadros"} or not isinstance(dado["quadros"], list):
        return None
    if len(dado["quadros"]) != _N_QUADROS:
        return None
    saida = [None] * _N_QUADROS
    for quadro in dado["quadros"]:
        if not isinstance(quadro, dict) or set(quadro) != {"indice", "score"}:
            return None
        indice, score = quadro.get("indice"), quadro.get("score")
        if isinstance(indice, bool) or not isinstance(indice, int) or not 0 <= indice < _N_QUADROS:
            return None
        if isinstance(score, bool) or not isinstance(score, (int, float)) or not math.isfinite(float(score)):
            return None
        if not 0.0 <= float(score) <= 1.0 or saida[indice] is not None:
            return None
        saida[indice] = float(score)
    return saida if all(score is not None for score in saida) else None


def _agregar(scores, limiares):
    bons = [score >= limiares["score_quadro"] for score in scores]
    indices = [indice for indice, bom in enumerate(bons) if bom]
    if len(indices) < limiares["quadros_minimos"]:
        return None
    melhor_inicio = melhor_fim = atual_inicio = None
    melhor_soma = -1.0
    for indice, bom in enumerate(bons + [False]):
        if bom and atual_inicio is None:
            atual_inicio = indice
        elif not bom and atual_inicio is not None:
            fim = indice - 1
            soma = sum(scores[pos] for pos in range(atual_inicio, fim + 1))
            if (melhor_inicio is None or fim - atual_inicio > melhor_fim - melhor_inicio or
                    (fim - atual_inicio == melhor_fim - melhor_inicio and soma > melhor_soma)):
                melhor_inicio, melhor_fim = atual_inicio, fim
                melhor_soma = soma
            atual_inicio = None
    if melhor_fim - melhor_inicio + 1 < limiares["consecutivos_minimos"]:
        return None
    melhor = max(range(melhor_inicio, melhor_fim + 1), key=lambda indice: scores[indice])
    # A confianca cai quando o assunto aparece em poucos quadros; o pico isolado
    # nunca passa porque a elegibilidade acima exige quantidade e continuidade.
    total_quadros = max(1, len(scores))
    cobertura = len(indices) / float(total_quadros)
    continuidade = (melhor_fim - melhor_inicio + 1) / float(total_quadros)
    score = round((sum(scores[indice] for indice in indices) / len(indices)) * (cobertura + continuidade) / 2, 4)
    return indices, melhor, score


def _janelas(indices, in_frame, out_frame):
    janela = max(out_frame - in_frame, 1)
    grupos, inicio, bons = [], None, set(indices)
    for indice in range(_N_QUADROS + 1):
        if indice < _N_QUADROS and indice in bons:
            if inicio is None:
                inicio = indice
        elif inicio is not None:
            fim = indice - 1
            grupos.append({
                "inFrame": max(in_frame, int(math.floor(in_frame + inicio * janela / _N_QUADROS))),
                "outFrame": min(out_frame, int(math.ceil(in_frame + (fim + 1) * janela / _N_QUADROS))),
            })
            inicio = None
    return [grupo for grupo in grupos if grupo["outFrame"] > grupo["inFrame"]]


def _item_do_manifesto(item, pilha, manifesto, manifesto_path, evento_id, fps, refs, nome,
                        modelo, versao, preprocessamento, limiares, cache_dir):
    if not isinstance(item, dict):
        raise ErroAssuntoImagem("manifesto invalido; take em formato inesperado.")
    src = item.get("src")
    try:
        inicio, fim = float(item.get("in")), float(item.get("out"))
    except (TypeError, ValueError):
        raise ErroAssuntoImagem("manifesto invalido; take sem limites validos.")
    if not isinstance(src, str) or not src or not math.isfinite(inicio) or not math.isfinite(fim) or fim <= inicio:
        raise ErroAssuntoImagem("manifesto invalido; take sem limites validos.")
    orig = item.get("orig") or (manifesto.get("originais") or {}).get(src)
    if not isinstance(orig, str) or not orig:
        raise ErroAssuntoImagem("manifesto invalido; take sem original identificado.")
    sprite = item.get("sprite")
    if not isinstance(sprite, str) or not sprite:
        raise ErroAssuntoImagem("manifesto invalido; take sem sprite 4x3.")
    base_manifesto = os.path.realpath(os.path.dirname(manifesto_path))
    if os.path.isabs(sprite):
        raise ErroAssuntoImagem("manifesto invalido; sprite precisa estar dentro da pasta do acervo.")
    sprite_path = os.path.realpath(os.path.join(base_manifesto, sprite))
    try:
        sprite_no_acervo = os.path.commonpath([base_manifesto, sprite_path]) == base_manifesto
    except ValueError:
        sprite_no_acervo = False
    if not sprite_no_acervo:
        raise ErroAssuntoImagem("manifesto invalido; sprite aponta para fora da pasta do acervo.")
    celulas = _celulas_do_sprite(sprite_path, cache_dir, modelo, preprocessamento)
    refs_hash = [hash_ref for _, hash_ref in refs]
    hashes_quadros = [hash_quadro for _, hash_quadro in celulas]
    resposta_chave = _chave(_json_estavel(refs_hash), _json_estavel(hashes_quadros), modelo, versao,
                            _PROMPT, preprocessamento, nome)
    cache_resposta = os.path.join(cache_dir, "respostas", resposta_chave + ".json")
    resposta = _cache_json(cache_resposta)
    if resposta is not None and _scores_fechados(resposta) is None:
        resposta = None
    if resposta is None:
        conteudo = _conteudo_parecido(nome, refs, celulas)
        # O transporte e o cache-base pertencem ao juiz existente; esta chave deixa
        # o segundo cache dele tambem sensivel a referencias/quadro/modelo/versao.
        resposta = juiz.post_com_cache(modelo, conteudo, resposta_chave.encode("ascii"))
        if _scores_fechados(resposta) is not None:
            _atomico_json(cache_resposta, resposta)
    scores = _scores_fechados(resposta)
    if scores is None:
        raise ErroAssuntoImagem("a resposta da busca veio invalida; a busca nao foi concluida.")
    agregado = _agregar(scores, limiares)
    if agregado is None:
        return None
    indices, melhor, score = agregado
    in_frame, out_frame = _frame(inicio, fps), _frame(fim, fps)
    if out_frame <= in_frame:
        raise ErroAssuntoImagem("manifesto invalido; take menor que um quadro.")
    try:
        fps_origem = float(item.get("fps_origem") if item.get("fps_origem") is not None
                           else (item.get("fps") if item.get("fps") is not None else fps))
    except (TypeError, ValueError):
        fps_origem = fps
    if not math.isfinite(fps_origem) or fps_origem <= 0:
        fps_origem = fps
    janela_in, janela_out = _frame(inicio, fps_origem), _frame(fim, fps_origem)
    return {
        "eventoId": evento_id,
        "manifesto": manifesto_path,
        "orig": orig,
        "src": src,
        "inFrame": in_frame,
        "outFrame": out_frame,
        "pilhaEfetiva": pilha,
        "score": score,
        "quadroJustificativa": {
            "indice": melhor,
            "tempoFonte": round(inicio + ((melhor + .5) / _N_QUADROS) * (fim - inicio), 4),
            "hash": hashes_quadros[melhor],
        },
        "janelasVisiveis": _janelas(indices, janela_in, janela_out),
        "janelasFps": fps_origem,
        "metodo": METODO_PARECIDO,
        "modelo": modelo,
        "versao": versao,
    }


def buscar_parecido(eventos, referencias, nome, modo="parecido", modelo="qwen/qwen3-vl-32b-instruct",
                    versao="1", limiares=None, cache_dir=None, preprocessamento=_PREPROCESSAMENTO):
    """Devolve ocorrencias candidatas; nao persiste qualquer decisao editorial."""
    if modo != "parecido":
        raise ErroAssuntoImagem("este motor so atende o modo parecido; pessoa fica para P2-B.")
    if not isinstance(nome, str) or not nome.strip():
        raise ErroAssuntoImagem("informe o nome do assunto procurado.")
    if not isinstance(eventos, (list, tuple)) or not eventos:
        raise ErroAssuntoImagem("selecione ao menos um evento para fazer a busca.")
    if not isinstance(cache_dir, (str, os.PathLike)) or not str(cache_dir):
        raise ErroAssuntoImagem("informe uma pasta de cache para esta busca.")
    if not isinstance(modelo, str) or not modelo or not isinstance(versao, str) or not versao:
        raise ErroAssuntoImagem("modelo ou versao invalidos.")
    if not isinstance(preprocessamento, str) or not preprocessamento:
        raise ErroAssuntoImagem("pre-processamento invalido.")
    limites = dict(_LIMIARES)
    if limiares is not None:
        if not isinstance(limiares, dict):
            raise ErroAssuntoImagem("limiares invalidos.")
        if set(limiares) - set(_LIMIARES) or any(isinstance(valor, bool) for valor in limiares.values()):
            raise ErroAssuntoImagem("limiares invalidos.")
        limites.update(limiares)
    try:
        limites["score_quadro"] = float(limites["score_quadro"])
        limites["quadros_minimos"] = int(limites["quadros_minimos"])
        limites["consecutivos_minimos"] = int(limites["consecutivos_minimos"])
    except (KeyError, TypeError, ValueError):
        raise ErroAssuntoImagem("limiares invalidos.") from None
    if not 0 <= limites["score_quadro"] <= 1 or not 1 <= limites["quadros_minimos"] <= _N_QUADROS \
            or not 1 <= limites["consecutivos_minimos"] <= _N_QUADROS:
        raise ErroAssuntoImagem("limiares invalidos.")
    cache_dir = os.fspath(cache_dir)
    refs = _referencias(referencias, cache_dir, modelo, versao)
    achados, vistos = [], set()
    for descritor in eventos:
        evento_id, manifesto_path, manifesto = _ler_evento(descritor)
        fps = _validar_manifesto(manifesto)
        for pilha, itens in (("ouro", manifesto["takes"]),):
            for item in itens:
                efetiva = item.get("pilha", "duvida") if isinstance(item, dict) else None
                if efetiva not in ("ouro", "variacao", "duvida"):
                    raise ErroAssuntoImagem("manifesto invalido; pilha de take inesperada.")
                achado = _item_do_manifesto(item, efetiva, manifesto, manifesto_path, evento_id, fps, refs,
                                             nome.strip(), modelo, versao, preprocessamento, limites, cache_dir)
                identidade = (_caminho_canonico(evento_id), _caminho_canonico(achado["orig"]),
                              achado["inFrame"]) if achado else None
                if achado and identidade not in vistos:
                    vistos.add(identidade)
                    achados.append(achado)
        for item in manifesto["lixo"]:
            achado = _item_do_manifesto(item, "descartado", manifesto, manifesto_path, evento_id, fps, refs,
                                         nome.strip(), modelo, versao, preprocessamento, limites, cache_dir)
            identidade = (_caminho_canonico(evento_id), _caminho_canonico(achado["orig"]),
                          achado["inFrame"]) if achado else None
            if achado and identidade not in vistos:
                vistos.add(identidade)
                achados.append(achado)
    return achados
