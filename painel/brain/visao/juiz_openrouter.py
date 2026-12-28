"""Juiz de visao via OpenRouter: recebe frames de um take e classifica em 3 baldes
(hero/cobertura/lixo) com o PERFIL DO EDITOR. Cache em disco por conteudo dos frames
(re-rodar nao re-cobra). IA MEDE/PROPOE — o editor julga o XML no final."""
import base64
import hashlib
import json
import os
import random
import threading
import time
import urllib.error
import urllib.request

from brain.util.custos import registrar as registrar_custo

API_URL = "https://openrouter.ai/api/v1/chat/completions"
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
_CACHE = os.path.join(_ROOT, ".visao_cache")
_CACHE_MAX_BYTES = 200 * 1024 * 1024
_CACHE_MAX_AGE_S = 30 * 24 * 60 * 60
PROMPT_VER = "v1"

# hook de telemetria opcional (o pipeline seta pra medir tempo/custo por chamada).
# fn(dict) — chamado com {"dt_ms": int, "usage": {...}|None, "modelo": str} apos cada _post OK.
TELEMETRIA = None
# backoff COLETIVO em 429: quando um thread leva 429, TODOS esperam ate _HOLD["ate"]
# antes de mandar a proxima (evita martelar o rate-limit com N conexoes ao mesmo tempo).
_HOLD = {"ate": 0.0}
_HOLD_LOCK = threading.Lock()


def _limpar_cache():
    """Remove cache antigo e depois corta do mais velho ate o teto de disco."""
    try:
        os.makedirs(_CACHE, exist_ok=True)
        agora = time.time()
        itens = []
        for nome in os.listdir(_CACHE):
            path = os.path.join(_CACHE, nome)
            try:
                if not os.path.isfile(path):
                    continue
                mtime = os.path.getmtime(path)
                if agora - mtime > _CACHE_MAX_AGE_S:
                    os.remove(path)
                    continue
                itens.append((path, mtime, os.path.getsize(path)))
            except OSError:
                pass
        total = sum(tamanho for _, _, tamanho in itens)
        if total <= _CACHE_MAX_BYTES:
            return
        for path, _, tamanho in sorted(itens, key=lambda item: item[1]):
            try:
                os.remove(path)
                total -= tamanho
            except OSError:
                pass
            if total <= _CACHE_MAX_BYTES:
                break
    except OSError:
        pass


def _guardar_json_atomico(path, dado):
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(dado, fh)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass

SYS = ("Voce e um assistente de decupagem de video que classifica TAKES de um evento "
       "institucional (jantar de gala) do jeito que um editor experiente faria.")

INSTR = """Voce ve uma sequencia de quadros amostrados ao longo de UM take, em ordem temporal (do inicio ao fim). Classifique o take em UM balde:

- "hero": material de DESTAQUE. Enquadramento fechado/intencional OU profundidade rasa com camadas (foreground desfocado, sujeito nitido / rack-focus) OU movimento MOTIVADO e suave (dolly-in, tracking, tilt-reveal, orbita leve, push) com um foco de interesse CLARO (comida, rosto, detalhe, sujeito em movimento). Pode ser plano aberto SE for estavel e estabelecedor com composicao. ESCURO NAO desqualifica (cozinha escura, palco com luz baixa podem ser hero).
- "cobertura": material OBSERVACIONAL/generico. Camera VAGANDO ou reenquadrando sem foco unico, plano aberto generico da sala/plateia/palco, foreground obstruido, longo e sem "beat" visual. Serve so como respiro.
- "lixo": inutilizavel. Tremor forte sem sujeito, caca-foco perdido, obstrucao total, quadro vazio/erro.

Responda SO com um objeto JSON, sem texto fora dele:
{"balde":"hero|cobertura|lixo","framing":"close|medio|aberto|detalhe","movimento_motivado":true|false,"peak_frac":0.0-1.0,"veto":true|false,"confianca":0.0-1.0,"motivo":"frase curta"}
peak_frac = em que fracao do clipe (0=inicio, 1=fim) esta o melhor momento/pico. veto=true se ha defeito que descarta."""


def _key():
    k = os.environ.get("OPENROUTER_API_KEY")
    if k and k.strip():
        return k.strip()
    env = os.path.join(_ROOT, ".env")
    if os.path.exists(env):
        for line in open(env, encoding="utf-8"):
            limpa = line.strip()
            if "=" not in limpa or limpa.startswith("#"):
                continue
            nome, valor = limpa.split("=", 1)
            if nome.strip() == "OPENROUTER_API_KEY" and valor.strip():
                return valor.strip()
    raise RuntimeError("OPENROUTER_API_KEY nao encontrada (.env ou variavel de ambiente)")


def _img_part(path):
    b = base64.b64encode(open(path, "rb").read()).decode()
    return {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b}"}}


JITTER_MAX = 0.25   # espera cai em [base, base * 1.25)


def _espera_com_jitter(i):
    """Backoff exponencial da tentativa `i` COM jitter: base * (1 + rand*0.25).

    Sem jitter os N threads da pipeline paralela calculavam a MESMA espera e
    acordavam no mesmo milissegundo — a rajada re-sincronizada batia na
    OpenRouter junto e provocava um novo 429 em cascata. O piso continua sendo a
    espera de antes (`(2 ** i) * 2`), entao nada fica mais agressivo que era: o
    jitter so espalha o despertar dentro de 25% da janela."""
    return (2 ** i) * 2 * (1 + random.random() * JITTER_MAX)


def _esperar_hold():
    """backoff coletivo: segura ate _HOLD['ate'] (setado por quem levou 429)."""
    while True:
        with _HOLD_LOCK:
            falta = _HOLD["ate"] - time.time()
        if falta <= 0:
            return
        time.sleep(min(falta, 1.0))


def _post(model, content, timeout=None, retries=5):
    # timeout menor (default 60s) pra nao pendurar a pipeline paralela numa conexao
    # morta; override via DECUPAR_HTTP_TIMEOUT. retries e corpo do request intocados.
    if timeout is None:
        try:
            timeout = float(os.environ.get("DECUPAR_HTTP_TIMEOUT", "60"))
        except ValueError:
            timeout = 60.0
    body = json.dumps({
        "model": model,
        "messages": [{"role": "system", "content": SYS},
                     {"role": "user", "content": content}],
        "temperature": 0,
        "max_tokens": 500,
        "response_format": {"type": "json_object"},
        "usage": {"include": True},
    }).encode()
    req = urllib.request.Request(API_URL, data=body, headers={
        "Authorization": f"Bearer {_key()}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://decupa.video",
        "X-Title": "DECUPA.VIDEO - Visao",
    })
    for i in range(retries):
        _esperar_hold()
        try:
            t0 = time.time()
            with urllib.request.urlopen(req, timeout=timeout) as r:
                resp = json.loads(r.read())
            usage = resp.get("usage") if isinstance(resp, dict) else None
            custo = usage.get("cost") if isinstance(usage, dict) else None
            try:
                valor_custo = float(custo)
                custo_estimado = False
            except (TypeError, ValueError):
                valor_custo = 0.0
                custo_estimado = True
            registrar_custo("visao", model, "usd", valor_custo,
                            detalhe="juiz / triagem visual",
                            estimado=custo_estimado)
            if TELEMETRIA:
                try:
                    TELEMETRIA({"dt_ms": int((time.time() - t0) * 1000),
                                "modelo": model, "usage": resp.get("usage")})
                except Exception:
                    pass
            return resp
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and i < retries - 1:
                # jitter POR THREAD: cada um sorteia a sua espera, entao o hold
                # coletivo termina em instantes diferentes e a volta e' escalonada
                # em vez de virar uma nova rajada simultanea.
                espera = _espera_com_jitter(i)
                if e.code == 429:   # rate-limit: segura TODOS os threads por 'espera'
                    with _HOLD_LOCK:
                        _HOLD["ate"] = max(_HOLD["ate"], time.time() + espera)
                time.sleep(espera)
                continue
            raise RuntimeError(f"HTTP {e.code}: {e.read()[:300]}")
        except (urllib.error.URLError, TimeoutError):
            if i < retries - 1:
                time.sleep(_espera_com_jitter(i))
                continue
            raise
    raise RuntimeError("falha apos retries")


def post_com_cache(model, content, chave_bytes):
    """Cache por CONTEUDO (mesmo .visao_cache) pro caminho da pipeline — hoje o cache
    so era usado por julgar(). chave = model + bytes (prompt + jpeg do tile). Re-rodar
    e o A/B ficam ~gratis e deterministicos; request idem ao _post (nada muda na 1a vez)."""
    os.makedirs(_CACHE, exist_ok=True)
    _limpar_cache()
    ck = os.path.join(_CACHE, "p_" + hashlib.sha1(model.encode() + chave_bytes).hexdigest()[:20] + ".json")
    if os.path.exists(ck):
        try:
            return json.load(open(ck, encoding="utf-8"))
        except Exception:
            pass
    resp = _post(model, content)
    # so cacheia resposta UTIL: OpenRouter pode devolver 200 com {"error": ...} no
    # corpo (sem "choices") — cachear isso envenenaria o tile pra sempre (KeyError
    # eterno no _visao_json). Erros HTTP reais nunca chegam aqui (_post lanca).
    if isinstance(resp, dict) and resp.get("choices"):
        try:
            _guardar_json_atomico(ck, resp)
        except Exception:
            pass
    return resp


def julgar(frames, model="qwen/qwen3-vl-32b-instruct", extra="", cache=True,
           instr=None, ver=None, fewshot=None):
    """fewshot = lista opcional de (label_texto, [frame_paths]) prepended como exemplos."""
    instr = instr or INSTR
    ver = ver or PROMPT_VER
    os.makedirs(_CACHE, exist_ok=True)
    _limpar_cache()
    hasher = hashlib.sha1((model + ver + instr + extra).encode())
    for lbl, ffs in (fewshot or []):
        hasher.update(lbl.encode())
        for f in ffs:
            hasher.update(open(f, "rb").read())
    for f in frames:
        hasher.update(open(f, "rb").read())
    ck = os.path.join(_CACHE, hasher.hexdigest()[:20] + ".json")
    if cache and os.path.exists(ck):
        return json.load(open(ck, encoding="utf-8"))

    content = [{"type": "text", "text": instr}]
    for lbl, ffs in (fewshot or []):
        content.append({"type": "text", "text": "\nEXEMPLO — " + lbl + ":"})
        content += [_img_part(f) for f in ffs]
    if extra:
        content.append({"type": "text", "text": "\n\nAgora classifique ESTE take. Contexto: " + extra})
    content += [_img_part(f) for f in frames]
    resp = _post(model, content)
    msg = resp["choices"][0]["message"]
    txt = msg.get("content")
    if isinstance(txt, list):  # modelos de reasoning devolvem content como lista de partes
        txt = " ".join(p.get("text", "") for p in txt if isinstance(p, dict))
    txt = txt or ""
    try:
        obj = json.loads(txt)
    except Exception:
        i, j = txt.find("{"), txt.rfind("}")
        obj = json.loads(txt[i:j + 1]) if (i >= 0 and j > i) else {"balde": "?", "_parse_fail": txt[:160]}
    u = resp.get("usage")
    if not isinstance(u, dict):
        u = {}
    obj["_usage"] = {"prompt": u.get("prompt_tokens"), "completion": u.get("completion_tokens"),
                     "cost": u.get("cost")}
    if cache:
        _guardar_json_atomico(ck, obj)
    return obj
