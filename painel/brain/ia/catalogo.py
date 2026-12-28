# -*- coding: utf-8 -*-
"""Catálogo de modelos de IA do motor (semente curada + atualização pela API).

Formato (objeto, o painel lê o mesmo):
    {schema, atualizadoEm, fonte,
     recomendados: {grosso, forte, juiz, forte_alternativa, juiz_reserva},
     modelos: [{id, nome, papel[], preco_in, preco_out (US$ por 1M tokens),
                contexto, estruturado, saida ("texto"|"decisions"),
                aceita_temperatura, aceita_seed, cache_explicito,
                raciocinio{obrigatorio, esforcos[], padrao_decupa},
                raciocinio_obrigatorio, esforco_padrao,
                indice_inteligencia, fonte_indice, nota_pt, atualizadoEm}]}

A semente mora em `brain/ia/catalogo_modelos.json` (decisão do dono em 25/09:
grosso GPT-6 Luna, forte Claude Opus 5.5 — alternativa GPT-6 Sol —, juiz Jev
1.13 com reserva Luna). `atualizar()` lê `GET /api/v1/models` da OpenRouter
(preço vem em string US$/token → ×1e6), junta o Jev (`?output_modalities=
decisions`) e grava `.ia_cache/openrouter_modelos.json`. Sem rede, tudo volta
para a semente — nada aqui derruba o motor.

Os `recomendados` NUNCA vêm da API: são decisão do dono e saem da semente.
"""
import copy
import json
import os
import tempfile
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

from brain.ia import chaves

ARQUIVO_SEMENTE = Path(__file__).resolve().with_name("catalogo_modelos.json")
URL_MODELOS = "https://openrouter.ai/api/v1/models"
FILTRO_ESTRUTURADO = "?supported_parameters=structured_outputs"
FILTRO_DECISOES = "?output_modalities=decisions"

ORDEM_ESFORCOS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
PAPEIS = ("grosso", "forte", "juiz")

# Chamada de referência para comparar custo (catalogo-modelos.md): 1000 chamadas
# de 6k tokens de entrada + 800 de saída (+1.500 de raciocínio se obrigatório).
REF_ENTRADA, REF_SAIDA, REF_RACIOCINIO = 6000, 800, 1500
DIAS_EXPIRACAO = 30    # modelo que expira antes disso some do catálogo vivo


def pasta_cache(raiz=None):
    return Path(raiz or chaves.RAIZ) / ".ia_cache"


def arquivo_cache(raiz=None):
    return pasta_cache(raiz) / "openrouter_modelos.json"


# ------------------------------------------------------------------ leitura
def _ler(caminho):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dado = json.load(arquivo)
    except (OSError, ValueError):
        return None
    if isinstance(dado, dict) and isinstance(dado.get("modelos"), list):
        return dado
    return None


_SEMENTE = None


def semente():
    """Cópia da semente embutida (sempre existe no pacote)."""
    global _SEMENTE
    if _SEMENTE is None:
        _SEMENTE = _ler(ARQUIVO_SEMENTE) or {
            "schema": 1, "atualizadoEm": None, "fonte": "vazio",
            "recomendados": {}, "modelos": []}
    return copy.deepcopy(_SEMENTE)


def carregar(preferir_cache=True, raiz=None):
    """O catálogo em uso: o cache vivo (se existir e for válido) ou a semente.
    Os `recomendados` são sempre os da semente."""
    if preferir_cache:
        vivo = _ler(arquivo_cache(raiz))
        if vivo:
            vivo["recomendados"] = semente().get("recomendados") or {}
            return vivo
    return semente()


def _base_id(modelo):
    """`openai/gpt-6-sol:floor` → `openai/gpt-6-sol` (atalhos de roteamento)."""
    texto = str(modelo or "")
    return texto.split(":", 1)[0] if ":" in texto else texto


def achar(modelo, catalogo=None):
    """Entrada do catálogo para o id (ignorando sufixos `:floor`/`:exacto`)."""
    cat = catalogo if catalogo is not None else carregar()
    alvo = str(modelo or "")
    base = _base_id(alvo)
    reserva = None
    for item in cat.get("modelos") or []:
        if not isinstance(item, dict):
            continue
        if item.get("id") == alvo:
            return item
        if item.get("id") == base:
            reserva = item
    return reserva


# --------------------------------------------------------- capacidades por id
def aceita(modelo, parametro, catalogo=None):
    """`temperature`/`seed`: só manda se o catálogo aceita. Modelo fora do
    catálogo = aceita (o chamador legado sempre mandou)."""
    item = achar(modelo, catalogo)
    if item is None:
        return True
    campo = {"temperature": "aceita_temperatura", "seed": "aceita_seed"}.get(parametro)
    if campo is None:
        return True
    return bool(item.get(campo, True))


def estruturado(modelo, catalogo=None):
    item = achar(modelo, catalogo)
    return True if item is None else bool(item.get("estruturado", True))


def cache_explicito(modelo, catalogo=None):
    """`cache_control` explícito (Anthropic/Qwen). Fora do catálogo, decide
    pelo autor do id."""
    item = achar(modelo, catalogo)
    if item is None or "cache_explicito" not in item:
        return str(modelo or "").startswith("anthropic/")
    return bool(item.get("cache_explicito"))


def raciocinio(modelo, catalogo=None):
    item = achar(modelo, catalogo)
    if item is None:
        return None
    rac = item.get("raciocinio")
    return rac if isinstance(rac, dict) else None


def esforco_efetivo(modelo, pedido=None, catalogo=None):
    """O `reasoning.effort` que vai para a API (None = não manda `reasoning`).

    - fora do catálogo: manda o que foi pedido;
    - modelo sem raciocínio (lista vazia): não manda nada;
    - pedido None: o padrão do DECUPA para o modelo;
    - pedido fora da lista: o mais próximo aceito (raciocínio obrigatório
      nunca recebe `none` — sobe para o mínimo, ex.: Opus → low)."""
    rac = raciocinio(modelo, catalogo)
    if rac is None:
        return pedido
    esforcos = [e for e in (rac.get("esforcos") or []) if e in ORDEM_ESFORCOS]
    if not esforcos:
        return None
    alvo = pedido if pedido is not None else rac.get("padrao_decupa")
    if alvo is None:
        return None
    if alvo in esforcos:
        return alvo
    if alvo not in ORDEM_ESFORCOS:
        return rac.get("padrao_decupa") or esforcos[0]
    posicao = ORDEM_ESFORCOS.index(alvo)
    return min(esforcos, key=lambda e: (abs(ORDEM_ESFORCOS.index(e) - posicao),
                                        -ORDEM_ESFORCOS.index(e)))


def estimar_usd(modelo, tokens_entrada, tokens_saida, catalogo=None):
    """Custo previsto (US$) pelo preço de tabela; None se o id não é conhecido."""
    item = achar(modelo, catalogo)
    if item is None:
        return None
    try:
        return (float(tokens_entrada or 0) * float(item.get("preco_in") or 0)
                + float(tokens_saida or 0) * float(item.get("preco_out") or 0)) / 1e6
    except (TypeError, ValueError):
        return None


def custo_referencia(item):
    """US$ de 1000 chamadas de referência (6k in + 800 out [+1.500 raciocínio
    se obrigatório]) — a régua do ranking inteligência × custo."""
    saida = REF_SAIDA + (REF_RACIOCINIO if _obrigatorio(item) else 0)
    try:
        return round((REF_ENTRADA * float(item.get("preco_in") or 0)
                      + saida * float(item.get("preco_out") or 0)) / 1e3, 4)
    except (TypeError, ValueError):
        return None


def _obrigatorio(item):
    rac = item.get("raciocinio") if isinstance(item, dict) else None
    return bool(isinstance(rac, dict) and rac.get("obrigatorio"))


# ---------------------------------------------------------------- filtros
def _num(valor, padrao=None):
    try:
        return float(valor)
    except (TypeError, ValueError):
        return padrao


def serve_para(item, papel):
    """Regra por papel (vale para modelos novos que a API trouxer):
    - grosso: texto, estruturado, saída ≤ US$ 4/1M;
    - forte:  texto, estruturado, índice ≥ 40 (ou curado como forte);
    - juiz:   saída `decisions` (Jev) ou estruturado curado como juiz ou
              barato (saída ≤ US$ 1,5/1M) sem raciocínio obrigatório."""
    if not isinstance(item, dict):
        return False
    decisoes = item.get("saida") == "decisions"
    curado = papel in (item.get("papel") or [])
    if papel == "juiz":
        if decisoes:
            return True
        if not item.get("estruturado"):
            return False
        return curado or (_num(item.get("preco_out"), 99) <= 1.5
                          and not _obrigatorio(item))
    if decisoes or not item.get("estruturado"):
        return False
    if papel == "grosso":
        return _num(item.get("preco_out"), 99) <= 4.0
    if papel == "forte":
        return curado or _num(item.get("indice_inteligencia"), 0) >= 40
    return True


def filtrar(catalogo=None, papel=None, so_estruturado=True, max_preco_out=None,
            min_indice=None, min_contexto=None, ordem="inteligencia"):
    """Lista de modelos que servem ao papel, ordenada.

    `ordem`: "inteligencia" (índice desc), "custo" (referência asc) ou
    "ipd" (índice por dólar de referência, desc)."""
    cat = catalogo if catalogo is not None else carregar()
    saida = []
    for item in cat.get("modelos") or []:
        if not isinstance(item, dict) or not item.get("id"):
            continue
        if so_estruturado and not item.get("estruturado"):
            continue
        if papel and not serve_para(item, papel):
            continue
        if max_preco_out is not None and _num(item.get("preco_out"), 1e9) > max_preco_out:
            continue
        if min_indice is not None and _num(item.get("indice_inteligencia"), -1) < min_indice:
            continue
        if min_contexto is not None and _num(item.get("contexto"), 0) < min_contexto:
            continue
        saida.append(item)

    def _ipd(item):
        custo = custo_referencia(item) or 0
        indice = _num(item.get("indice_inteligencia"), 0)
        return indice / custo if custo > 0 else 0

    if ordem == "custo":
        saida.sort(key=lambda i: (custo_referencia(i) is None, custo_referencia(i) or 0))
    elif ordem == "ipd":
        saida.sort(key=_ipd, reverse=True)
    else:
        saida.sort(key=lambda i: _num(i.get("indice_inteligencia"), -1), reverse=True)
    return saida


def recomendado(papel, catalogo=None):
    """(id, aviso) do papel. Se o recomendado sumiu do catálogo, devolve o
    próximo por inteligência e um aviso leigo."""
    cat = catalogo if catalogo is not None else carregar()
    alvo = (cat.get("recomendados") or {}).get(papel)
    if alvo and achar(alvo, cat) is not None:
        return alvo, None
    base = {"forte_alternativa": "forte", "juiz_reserva": "grosso"}.get(papel, papel)
    candidatos = filtrar(cat, papel=base if base in PAPEIS else None)
    if not candidatos:
        return alvo, None
    escolhido = candidatos[0]["id"]
    aviso = ("o modelo recomendado (%s) não está no catálogo; usei %s"
             % (alvo or "nenhum", escolhido))
    return escolhido, aviso


# -------------------------------------------------------- API da OpenRouter
def _preco_milhao(valor):
    numero = _num(valor)
    if numero is None or numero < 0:
        return None
    return round(numero * 1e6, 6)


def _expira_logo(item, hoje=None):
    texto = item.get("expiration_date")
    if not texto:
        return False
    try:
        quando = datetime.fromisoformat(str(texto).replace("Z", "+00:00")).date()
    except ValueError:
        try:
            quando = date.fromisoformat(str(texto)[:10])
        except ValueError:
            return False
    return quando <= (hoje or date.today()) + timedelta(days=DIAS_EXPIRACAO)


def descartar(item, hoje=None):
    """Ids que o cliente nunca usa: `:free` (treinam com o dado / somem),
    `:batch`, roteadores `openrouter/*`, preço -1 e quem expira em breve."""
    ident = str(item.get("id") or "")
    if not ident or ident.endswith(":free") or ident.endswith(":batch"):
        return True
    if ident.startswith("openrouter/"):
        return True
    precos = item.get("pricing") or {}
    for campo in ("prompt", "completion"):
        if precos.get(campo) is not None and (_num(precos.get(campo), 0) or 0) < 0:
            return True
    return _expira_logo(item, hoje)


def de_openrouter(item, curado=None, hoje=None):
    """Converte um item de `GET /api/v1/models` para a entrada do catálogo.
    Campos curados da semente (papel, nota_pt, padrão de esforço, nome) valem
    por cima do que a API traz."""
    curado = curado or {}
    sp = set(item.get("supported_parameters") or [])
    precos = item.get("pricing") or {}
    arq = item.get("architecture") or {}
    rac = item.get("reasoning") or {}
    bench = ((item.get("benchmarks") or {}).get("artificial_analysis") or {})
    decisoes = "decisions" in (arq.get("output_modalities") or [])
    esforcos = [e for e in (rac.get("supported_efforts") or []) if e in ORDEM_ESFORCOS]
    if not esforcos and "reasoning" in sp and not decisoes:
        esforcos = list((curado.get("raciocinio") or {}).get("esforcos") or [])
    obrigatorio = bool(rac.get("mandatory"))
    padrao = (curado.get("raciocinio") or {}).get("padrao_decupa")
    if padrao is None and esforcos:
        if obrigatorio:
            padrao = min(esforcos, key=ORDEM_ESFORCOS.index)
        elif "none" in esforcos:
            padrao = "none"
        else:
            padrao = rac.get("default_effort") if rac.get("default_effort") in esforcos else None
    escrita = _num(precos.get("input_cache_write"), 0) or 0
    indice = _num(bench.get("intelligence_index"))
    if indice is None:
        indice = curado.get("indice_inteligencia")
        fonte_indice = curado.get("fonte_indice") or ("n/a" if indice is None else "semente")
    else:
        fonte_indice = "openrouter benchmarks.artificial_analysis"
    top = item.get("top_provider") or {}
    entrada = {
        "id": item.get("id"),
        "nome": curado.get("nome") or item.get("name") or item.get("id"),
        "papel": list(curado.get("papel") or []),
        "preco_in": _preco_milhao(precos.get("prompt")),
        "preco_out": _preco_milhao(precos.get("completion")),
        "contexto": item.get("context_length") or top.get("context_length"),
        "estruturado": bool(decisoes or "structured_outputs" in sp),
        "saida": "decisions" if decisoes else "texto",
        "aceita_temperatura": "temperature" in sp,
        "aceita_seed": "seed" in sp,
        "cache_explicito": bool(curado.get("cache_explicito")) or escrita > 0,
        "raciocinio": {"obrigatorio": obrigatorio, "esforcos": esforcos,
                       "padrao_decupa": padrao},
        "raciocinio_obrigatorio": obrigatorio,
        "esforco_padrao": padrao,
        "indice_inteligencia": indice,
        "fonte_indice": fonte_indice,
        "nota_pt": curado.get("nota_pt") or "",
        "atualizadoEm": (hoje or date.today()).isoformat(),
    }
    if item.get("expiration_date"):
        entrada["expira_em"] = item.get("expiration_date")
    return entrada


def _baixar(url, chave=None, timeout=30):
    """GET JSON. NÃO manda `anthropic-version` (a resposta viraria formato
    Anthropic, sem preço). `urlopen` é buscado na hora (testes trocam)."""
    cabecalhos = {"Accept": "application/json",
                  "HTTP-Referer": "https://decupa.video",
                  "X-Title": "DECUPA.VIDEO - Catálogo de modelos"}
    if chave:
        cabecalhos["Authorization"] = "Bearer %s" % chave
    req = urllib.request.Request(url, headers=cabecalhos)
    with urllib.request.urlopen(req, timeout=timeout) as resposta:
        dado = json.loads(resposta.read())
    lista = dado.get("data") if isinstance(dado, dict) else None
    if not isinstance(lista, list):
        raise ValueError("resposta de /models sem a lista `data`")
    return lista


def gravar_atomico(caminho, dado):
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".cat-", suffix=".tmp", dir=str(caminho.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as arquivo:
            json.dump(dado, arquivo, ensure_ascii=False, indent=1)
            arquivo.write("\n")
        os.replace(tmp, str(caminho))
    except Exception:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def montar(itens_api, base=None, hoje=None):
    """Junta a lista da API com a semente: curados por cima; ids da semente
    que a API não trouxe continuam (marcados `na_api: false`)."""
    base = base or semente()
    curados = {m.get("id"): m for m in base.get("modelos") or [] if isinstance(m, dict)}
    vistos, modelos = set(), []
    for item in itens_api:
        if not isinstance(item, dict) or descartar(item, hoje):
            continue
        ident = item.get("id")
        if ident in vistos:
            continue
        vistos.add(ident)
        modelos.append(de_openrouter(item, curados.get(ident), hoje))
    for ident, curado in curados.items():
        if ident not in vistos:
            entrada = copy.deepcopy(curado)
            entrada["na_api"] = False
            modelos.append(entrada)
    return {
        "schema": base.get("schema", 1),
        "atualizadoEm": (hoje or date.today()).isoformat(),
        "fonte": "openrouter /api/v1/models (structured_outputs + decisions) + semente curada",
        "recomendados": copy.deepcopy(base.get("recomendados") or {}),
        "modelos": modelos,
    }


def atualizar(chave=None, raiz=None, saida=None, gravar=True, timeout=30):
    """Baixa o catálogo vivo; sem rede devolve o que já havia (cache ou
    semente) com `offline: true` e `erro`. Nunca levanta."""
    if chave is None:
        chave = chaves.ler(chaves.OPENROUTER, raiz)
    try:
        itens = _baixar(URL_MODELOS + FILTRO_ESTRUTURADO, chave, timeout)
    except Exception as exc:
        atual = carregar(raiz=raiz)
        atual["offline"] = True
        atual["erro"] = "não consegui ler o catálogo da OpenRouter (%s)" % (
            type(exc).__name__)
        return atual
    try:
        itens = itens + _baixar(URL_MODELOS + FILTRO_DECISOES, chave, timeout)
    except Exception:
        pass    # sem o Jev da API, ele segue pela semente
    catalogo = montar(itens)
    if gravar:
        for destino in [arquivo_cache(raiz)] + ([Path(saida)] if saida else []):
            try:
                gravar_atomico(destino, catalogo)
            except Exception as exc:
                catalogo.setdefault("avisos", []).append(
                    "não consegui gravar %s (%s)" % (destino, type(exc).__name__))
    return catalogo
