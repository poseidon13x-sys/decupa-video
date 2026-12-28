"""Visao EXPANDIDA por take (UMA chamada, prompt combinado) pro navegador de takes
v4. Roda sobre o sprite tile 4x3 (12 frames) do take — o mesmo asset que o pipeline
ja monta — pra manter o custo minimo (1 request por take).

Devolve (normalizado): local, sujeito, framing, balde, movimento_motivado,
peak_frac, tema, gente e subtipo. SEM chave OpenRouter -> o pipeline nao chama e os campos
ficam ausentes/None (modo degradado, como hoje).

`normalizar()` e' PURA (texto/JSON do modelo -> dict) e testavel sem rede.
"""
import json
import re
import unicodedata

MODEL = "qwen/qwen3-vl-32b-instruct"

# enum EXATO dos 8 macro-temas universais (aba TAKES)
TEMAS = ("pessoas", "comida_bebida", "ambiente_decoracao", "objeto_detalhe",
         "natureza_paisagem", "arquitetura_urbano", "palco_apresentacao", "veiculos")
FRAMINGS = ("close", "medio", "aberto", "detalhe")
BALDES = ("hero", "cobertura")
# Onda 2.1 — qualidade de foco e tipo de movimento de camera (enums estritos)
FOCOS = ("nitido", "soft", "cacando")
CAMERAS = ("parada", "pan", "tilt", "orbita", "travelling", "zoom")
SUBTIPOS = ("drone",)

PROMPT_TAKE = """Mosaico de 12 frames de UM take bruto de evento, em ordem temporal (inicio->fim).
Classifique CENARIO, ASSUNTO, ENQUADRAMENTO e QUALIDADE como um editor experiente faria.
Responda APENAS um objeto JSON, sem texto fora dele:
{"local":"<palco|estande|cozinha|salao|mesa|entrada|corredor|orquestra|publico|externo|outro>",
 "sujeito":"<ate 4 palavras>",
 "cena":"<2-4 palavras: local + ANCORA FIXA que identifica ESTA cena (objeto/pessoa/canto que a distingue). Ex: bar-principal, entrada-fonte, mesa-doces, palco-banda. Dois takes do MESMO lugar/momento devem receber a MESMA cena>",
 "framing":"<close|medio|aberto|detalhe>",
 "balde":"<hero|cobertura>",
 "movimento_motivado":true|false,
 "peak_frac":0.0-1.0,
 "tema":"<pessoas|comida_bebida|ambiente_decoracao|objeto_detalhe|natureza_paisagem|arquitetura_urbano|palco_apresentacao|veiculos>",
 "gente":"<0|1|grupo>",
 "foco":"<nitido|soft|cacando>",
 "camera":"<parada|pan|tilt|orbita|travelling|zoom>",
 "subtipo":"<drone ou null>"}
hero = material de DESTAQUE (fechado/intencional, foco claro, movimento motivado e suave);
cobertura = observacional/generico (camera vagando, plano generico, sem beat visual).
peak_frac = fracao do clipe (0=inicio, 1=fim) do melhor momento/pico.
gente = quantidade de pessoas em quadro (0 = nenhuma, 1 = uma, grupo = varias).
foco: nitido = sujeito em foco o take todo; soft = levemente desfocado/dreamy;
cacando = foco PULSANDO/procurando (lente cacando) em qualquer trecho — isso e' defeito.
camera = movimento DOMINANTE da camera no take (parada = tripe/sem movimento).
subtipo = drone SOMENTE quando o ponto de vista e claramente aereo; externo filmado
do chao continua null."""

# aliases -> tema canonico
_TEMA_ALIAS = {
    "comida": "comida_bebida", "bebida": "comida_bebida", "comida_e_bebida": "comida_bebida",
    "prato": "comida_bebida", "pratos": "comida_bebida", "drink": "comida_bebida",
    "ambiente": "ambiente_decoracao", "decoracao": "ambiente_decoracao",
    "ambiente_e_decoracao": "ambiente_decoracao", "mesa_posta": "ambiente_decoracao",
    "objeto": "objeto_detalhe", "detalhe": "objeto_detalhe", "objeto_e_detalhe": "objeto_detalhe",
    "natureza": "natureza_paisagem", "paisagem": "natureza_paisagem",
    "arquitetura": "arquitetura_urbano", "urbano": "arquitetura_urbano",
    "predio": "arquitetura_urbano", "predios": "arquitetura_urbano",
    "palco": "palco_apresentacao", "apresentacao": "palco_apresentacao",
    "show": "palco_apresentacao", "orquestra": "palco_apresentacao",
    "veiculo": "veiculos", "carro": "veiculos", "carros": "veiculos", "carro_veiculo": "veiculos",
    "pessoa": "pessoas", "gente": "pessoas", "convidados": "pessoas", "publico": "pessoas",
}


def _tema(v):
    if not v:
        return None
    s = re.sub(r"[\s&/,-]+", "_", str(v).strip().lower())
    s = re.sub(r"_+", "_", s).strip("_")
    s = _TEMA_ALIAS.get(s, s)
    return s if s in TEMAS else None


def _gente(v):
    if v is None:
        return None
    s = str(v).strip().lower()
    if s in ("grupo", "multidao", "varias", "varios", "muitos", "muitas", "publico",
             "plateia", "gente", "2+", ">1"):
        return "grupo"
    if s in ("0", "nenhum", "nenhuma", "ninguem", "vazio", "sem", "none", "false", "zero"):
        return "0"
    if s in ("1", "uma", "um", "individual", "solo", "single", "uma_pessoa"):
        return "1"
    m = re.match(r"-?\d+", s)
    if m:
        n = int(m.group())
        return "0" if n <= 0 else ("1" if n == 1 else "grupo")
    return None


def _bool(v):
    if isinstance(v, bool):
        return v
    if v is None:
        return None
    s = str(v).strip().lower()
    if s in ("true", "1", "sim", "yes", "y"):
        return True
    if s in ("false", "0", "nao", "no", "n"):
        return False
    return None


def _clamp01(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return max(0.0, min(1.0, f))


def _enum(v, allowed):
    if v is None:
        return None
    s = str(v).strip().lower()
    return s if s in allowed else None


def _texto(v, maxlen):
    if v is None:
        return None
    s = str(v).strip().lower()
    return s[:maxlen] if s else None


# aliases -> foco/camera canonicos (o modelo escorrega pra sinonimos)
_FOCO_ALIAS = {"desfocado": "soft", "suave": "soft", "sharp": "nitido",
               "focado": "nitido", "hunting": "cacando", "pulsando": "cacando"}
_CAM_ALIAS = {"orbital": "orbita", "orbit": "orbita", "dolly": "travelling",
              "slider": "travelling", "static": "parada", "estatica": "parada",
              "tripe": "parada", "panoramica": "pan", "handheld": "travelling"}


def _slug(v, maxlen=30):
    """`cena` e' CHAVE de fusao entre takes: minusculo, sem acento, pontuacao/
    espacos viram hifen — mesma cena dita de jeitos levemente diferentes colide."""
    if v is None:
        return None
    s = unicodedata.normalize("NFKD", str(v))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:maxlen] if s else None


def _carregar(bruto):
    if isinstance(bruto, dict):
        return bruto
    if not isinstance(bruto, str):
        return {}
    try:
        return json.loads(bruto)
    except Exception:
        i, j = bruto.find("{"), bruto.rfind("}")
        if i >= 0 and j > i:
            try:
                return json.loads(bruto[i:j + 1])
            except Exception:
                return {}
        return {}


def normalizar(bruto):
    """bruto = texto JSON do modelo OU dict. -> dict com os 8 campos; invalidos/ausentes
    viram None (enum estrito). Aceita respostas 'sujas' (texto ao redor do JSON)."""
    obj = _carregar(bruto)
    if not isinstance(obj, dict):
        obj = {}
    foco = _enum(obj.get("foco"), FOCOS) or \
        _enum(_FOCO_ALIAS.get(str(obj.get("foco") or "").strip().lower()), FOCOS)
    cam = _enum(obj.get("camera"), CAMERAS) or \
        _enum(_CAM_ALIAS.get(str(obj.get("camera") or "").strip().lower()), CAMERAS)
    return {
        "local": _texto(obj.get("local"), 20),
        "sujeito": _texto(obj.get("sujeito"), 60),
        "cena": _slug(obj.get("cena")),
        "framing": _enum(obj.get("framing"), FRAMINGS),
        "balde": _enum(obj.get("balde"), BALDES),
        "movimento_motivado": _bool(obj.get("movimento_motivado")),
        "peak_frac": _clamp01(obj.get("peak_frac")),
        "tema": _tema(obj.get("tema")),
        "gente": _gente(obj.get("gente")),
        "foco": foco,
        "camera": cam,
        "subtipo": _enum(obj.get("subtipo"), SUBTIPOS),
    }


def julgar_take(tile_png, model=MODEL):
    """Chamada de rede (o cache por-cid fica no pipeline). -> dict normalizado.
    Reusa o transporte do juiz (post_com_cache/_img_part) e a chave do .env.
    O cache por CONTEUDO (prompt+jpeg) amortece re-runs e torna o A/B deterministico."""
    from brain.visao.juiz_openrouter import _img_part, post_com_cache
    chave = PROMPT_TAKE.encode() + open(tile_png, "rb").read()
    resp = post_com_cache(model, [{"type": "text", "text": PROMPT_TAKE}, _img_part(tile_png)], chave)
    txt = resp["choices"][0]["message"].get("content")
    if isinstance(txt, list):  # modelos de reasoning devolvem content como lista de partes
        txt = " ".join(p.get("text", "") for p in txt if isinstance(p, dict))
    return normalizar(txt or "")
