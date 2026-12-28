"""cena_uid (Onda 2.2) — identidade DETERMINISTICA de cena entre takes.

O problema medido: sosias adjacentes na montagem (926-927, 920-921, 930-931...)
porque a visao etiqueta a MESMA cena com sujeito/tema levemente diferentes
("grupo brindando" vs "grupo bebendo") e o agrupamento por Jaccard nao dispara.

Fusao (janela de |Δ numero do arquivo| <= 4, encadeando transitivamente):
  primaria : `cena` da visao v2 (slug estavel) IGUAL nos dois lados;
  fallback : (manifests antigos, sem `cena`) mesmo local + mesmo tema + sujeito
             parecido (Jaccard >= 0.5 sem stopwords, ou um contem o outro).
Take com `cena` NUNCA funde com take sem `cena` (conservador: re-tag parcial nao
contamina). Todo take sai com `cena_uid` (solitario = uid proprio).

Puro/deterministico: ordena internamente por (numero, in, src) — a MESMA entrada
em QUALQUER ordem da os MESMOS uids.
"""
import re
import unicodedata

STOP = {"pessoas", "pessoa", "convidados", "convidado", "homem", "mulher", "homens",
        "mulheres", "grupo", "evento", "geral", "plano", "vista", "salao", "ambiente",
        "conversando", "sentados", "sentadas", "circulando"}


def _num(src):
    m = re.search(r"(\d+)", str(src or ""))
    return int(m.group(1)) if m else None


def _norm(s):
    s = unicodedata.normalize("NFKD", str(s or ""))
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


def _palavras(sujeito):
    return set(w for w in _norm(sujeito).split() if len(w) > 3 and w not in STOP)


def _parecido(pa, pb):
    if not pa or not pb:
        return False
    if pa <= pb or pb <= pa:
        return True
    return len(pa & pb) / float(len(pa | pb)) >= 0.5


def atribuir_cena_uid(takes, janela=4):
    """Anota `cena_uid` em cada take (in place) e devolve {(src, round(in,1)): uid}.
    takes = dicts com `src` e opcionalmente `in`, `cena`, `local`, `tema`, `sujeito`."""
    ordem = sorted(range(len(takes)),
                   key=lambda i: (_num(takes[i].get("src")) or 0,
                                  float(takes[i].get("in") or 0.0),
                                  str(takes[i].get("src") or "")))
    grupos = []          # {"uid", "cena", "local", "tema", "pal", "nums": [...]}
    for i in ordem:
        t = takes[i]
        num = _num(t.get("src"))
        cena = t.get("cena") or None
        local, tema = _norm(t.get("local")), t.get("tema") or None
        pal = _palavras(t.get("sujeito"))
        achou = None
        if num is not None:
            for g in grupos:
                if not any(abs(num - n) <= janela for n in g["nums"]):
                    continue
                if cena or g["cena"]:
                    if cena and g["cena"] == cena:
                        achou = g
                        break
                    continue                       # cena declarada diverge (ou so um lado tem)
                if (local and g["local"] == local and tema and g["tema"] == tema
                        and _parecido(pal, g["pal"])):
                    achou = g
                    break
        if achou is None:
            chave = cena or (f"{local}-{tema}" if (local and tema and pal) else
                             f"solo-{t.get('src')}-{t.get('in') or 0}")
            achou = {"uid": f"{chave}@{num if num is not None else len(grupos)}",
                     "cena": cena, "local": local, "tema": tema,
                     "pal": set(pal), "nums": []}
            grupos.append(achou)
        else:
            achou["pal"] |= pal                    # vocabulario do grupo cresce (transitivo)
        if num is not None:
            achou["nums"].append(num)
        t["cena_uid"] = achou["uid"]
    return {(t["src"], round(float(t.get("in") or 0.0), 1)): t["cena_uid"] for t in takes}
