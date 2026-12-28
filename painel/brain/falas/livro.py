# -*- coding: utf-8 -*-
"""O livro de falas — `<pastaTrabalho>/falas/livro.json` (spec FALAS 2026-08-26, D1/D2/D10).

Índice canônico das transcrições do projeto (uma ENTRADA por publicação: lote da
Fila, acervo com `anotacoes.fala`, transcrição legada) + a camada de DECISÕES do
editor com identidade estável (palavras riscadas, pausas cortadas, escolhidos,
ordem, folga de in/out, nomes das pessoas). A transcrição continua onde os
motores a gravam; este arquivo nunca copia `palavras[]`.

Leitura = projeção (transcrição ⊕ decisões) — `trechos(pasta)` devolve o trecho
efetivo que a aba FALAS, o Diretor e os CLIs consomem (§5.2). Escrita = sempre
reler-dentro-da-trava → aplicar patch → gravar atômico com `.bak`, com a MESMA
trava de `acervos.com_trava` que o painel usa (`livro-falas.js::_comTrava`).

Espelho JS: `extension-vibe/js/v4/livro-falas.js` (paridade de ids e projeção
conferida por `brain/tests/test_takes_falas_js.py`).
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import os
import re
import sys
import time

from brain import acervos
from brain.editar import roteiro_fala
from brain.falas import ids as _ids

SCHEMA = 1
SUBPASTA = "falas"
ARQUIVO = "livro.json"
TOL_PALAVRA_S = 0.3
TOL_PAUSA_S = 0.05
FOLGA_MAX_S = 2.0
RECONCILIA_SOBREPOSICAO = 0.5
RECONCILIA_JACCARD = 0.6
CAMPOS_DECISAO = ("palavrasFora", "pausasCortadas", "escolhido", "favorito", "ordem",
                  "folgaIn", "folgaOut", "nota", "ref", "migradaDe", "importadaDe")
RE_AUDIO = re.compile(r"\.(mp3|wav|m4a|aac|flac|ogg|aif|aiff|wma)$", re.I)


# ----------------------------------------------------------------- utilidades
def _agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def _num(v, padrao=0.0):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return padrao
    return n if math.isfinite(n) else padrao


def _caminho(v):
    return str(v or "").replace("\\", "/")


def _basename(v):
    partes = _caminho(v).split("/")
    return partes[-1] if partes and partes[-1] else "arquivo sem nome"


def _arredondar3(v):
    # Math.round do JS arredonda .5 para cima; o epsilon compensa só a
    # representação binária no limite (mesma receita de fala.js::arredondar3)
    return math.floor((_num(v) + 1e-12) * 1000 + 0.5) / 1000.0


def _ler_json(p):
    try:
        with open(p, encoding="utf-8") as fh:
            dado = json.load(fh)
    except Exception:
        return None
    return dado if isinstance(dado, dict) else None


def _tipo_de_midia(p, midias=None, src=None):
    if midias and src and midias.get(src):
        return "audio" if midias.get(src) == "audio" else "video"
    return "audio" if RE_AUDIO.search(_caminho(p)) else "video"


def _absoluto(pasta, valor):
    v = _caminho(valor)
    if not v:
        return ""
    if os.path.isabs(v) or re.match(r"^[a-zA-Z]:/", v) or v.startswith("//"):
        return v
    return _caminho(os.path.join(pasta, v))


# ------------------------------------------------------------------ o arquivo
def caminho(pasta):
    return os.path.join(str(pasta or ""), SUBPASTA, ARQUIVO)


def vazio(projeto_id=""):
    return {"schema": SCHEMA, "projetoId": str(projeto_id or ""), "versao": 0,
            "atualizadoEm": "", "entradas": {},
            "decisoes": {"trechos": {}, "pessoas": {}, "orfas": []}}


def _normalizar(livro):
    base = vazio()
    if not isinstance(livro, dict):
        return base
    out = dict(livro)
    out.setdefault("schema", SCHEMA)
    out.setdefault("projetoId", "")
    out.setdefault("versao", 0)
    out.setdefault("atualizadoEm", "")
    if not isinstance(out.get("entradas"), dict):
        out["entradas"] = {}
    dec = out.get("decisoes")
    if not isinstance(dec, dict):
        dec = out["decisoes"] = {}
    if not isinstance(dec.get("trechos"), dict):
        dec["trechos"] = {}
    if not isinstance(dec.get("pessoas"), dict):
        dec["pessoas"] = {}
    if not isinstance(dec.get("orfas"), list):
        dec["orfas"] = []
    return out


def ler(pasta):
    """Lê o livro; sem arquivo (ou ilegível) devolve o livro vazio. O `.bak`
    vale quando o principal sumiu ou está torto — o livro é precioso."""
    p = caminho(pasta)
    for cand in (p, p + ".bak"):
        dado = _ler_json(cand)
        if dado is not None:
            return _normalizar(dado)
    return vazio()


def _gravar(pasta, livro):
    os.makedirs(os.path.dirname(caminho(pasta)), exist_ok=True)
    livro["schema"] = SCHEMA
    livro["versao"] = int(livro.get("versao") or 0) + 1
    livro["atualizadoEm"] = _agora()
    acervos._escrever(caminho(pasta), livro, guardar_bak=True)


def _transacao(pasta, fn):
    """Reler-dentro-da-trava → fn(livro) muta → gravar se mudou. A trava é a de
    `acervos.com_trava` (arquivo `.lock`, O_EXCL, teto 10 s) sobre o PRÓPRIO
    livro.json, a mesma que o painel usa."""
    os.makedirs(os.path.dirname(caminho(pasta)), exist_ok=True)

    def _fazer():
        livro = ler(pasta)
        antes = json.dumps(livro, sort_keys=True, ensure_ascii=False)
        resultado = fn(livro)
        if json.dumps(livro, sort_keys=True, ensure_ascii=False) != antes:
            _gravar(pasta, livro)
        return resultado

    return acervos.com_trava(caminho(pasta), _fazer)


# ------------------------------------------------------------------ entradas
def id_da_entrada(tipo, acervo="", lote="", manifesto=""):
    tipo = str(tipo or "lote")
    if tipo == "acervo":
        return "acervo:" + str(acervo or "").strip()
    if tipo == "lote":
        return "lote:" + (str(lote or "").strip() or _basename(os.path.dirname(_caminho(manifesto))))
    return "transcricao:" + _basename(manifesto)


def manifesto_de_fala(caminho_manifesto):
    """Lê o arquivo e devolve o manifesto DE FALA: o próprio documento (lote /
    transcrição) ou `anotacoes.fala` quando é um acervo de movimento."""
    doc = _ler_json(caminho_manifesto)
    if doc is None:
        return None
    anot = doc.get("anotacoes")
    if isinstance(anot, dict) and isinstance(anot.get("fala"), dict):
        return anot["fala"]
    return doc


def impressao_do_manifesto(man):
    """Hash do CONJUNTO de takes (src|in|out|texto): muda quando a transcrição
    muda — é o gatilho da reconciliação."""
    takes = (man or {}).get("takes") or []
    linhas = ["%s|%s|%s|%s" % (t.get("src", ""), _num(t.get("in")), _num(t.get("out")),
                               str(t.get("texto") or "")) for t in takes if isinstance(t, dict)]
    return _ids.fnv1a32(str(len(linhas)) + "\n" + "\n".join(linhas))


def _fontes_do_manifesto(man, estado="ok"):
    out = {}
    originais = (man or {}).get("originais") or {}
    midias = (man or {}).get("midias") or {}
    for src, original in originais.items():
        fid = _ids.fonte_id(original)
        out[fid] = {"original": _caminho(original), "arquivo": _basename(original),
                    "src": str(src), "midia": _tipo_de_midia(original, midias, str(src)),
                    "estado": estado}
    return out


def _fonte_por_src(man, fontes):
    por = {}
    for fid, f in (fontes or {}).items():
        if f.get("src"):
            por[str(f["src"])] = fid
    for src, original in ((man or {}).get("originais") or {}).items():
        por.setdefault(str(src), _ids.fonte_id(original))
    return por


def _importar_riscos(livro, man, fonte_por_src):
    """Migração única (D4): `fora`/`cortada` que já existiam no manifesto viram
    decisões com `importadaDe:"manifesto"` — só onde ainda não há decisão."""
    takes = (man or {}).get("takes") or []
    lista = _ids.ids_dos_takes(takes, fonte_por_src)
    dec = livro["decisoes"]["trechos"]
    for i, t in enumerate(takes):
        if not isinstance(t, dict) or lista[i] in dec:
            continue
        d = decisao_do_take(t)
        if not d["palavrasFora"] and not d["pausasCortadas"]:
            continue
        d["importadaDe"] = "manifesto"
        d["atualizadoEm"] = _agora()
        d["ref"] = _ref_do_take(t)
        dec[lista[i]] = d


def _ref_do_take(t):
    return {"in": _num(t.get("in")), "out": _num(t.get("out")), "texto": str(t.get("texto") or "")}


def publicar(pasta, tipo, manifesto, acervo="", lote="", rotulo="", estado="ok",
             erro="", pasta_analise="", importar_riscos=True):
    """Cria/atualiza a entrada do índice. `manifesto` é o CAMINHO do arquivo que
    os motores gravaram (lote: DECUPADO_FALA_manifest.json; acervo: o manifesto
    de movimento com `anotacoes.fala`)."""
    tipo = str(tipo or "lote")
    caminho_man = _caminho(os.path.abspath(manifesto)) if manifesto else ""
    eid = id_da_entrada(tipo, acervo, lote, caminho_man)
    man = manifesto_de_fala(caminho_man) if caminho_man else None
    if man is None and estado == "ok":
        estado = "ausente"

    def _fazer(livro):
        anterior = livro["entradas"].get(eid) or {}
        primeira = not anterior.get("impressao")
        fontes = _fontes_do_manifesto(man, estado) if man is not None else dict(anterior.get("fontes") or {})
        if man is None:
            for f in fontes.values():
                f["estado"] = estado
        nova = {
            "tipo": tipo,
            "rotulo": str(rotulo or anterior.get("rotulo") or acervo or lote or _basename(caminho_man)),
            "manifesto": caminho_man or anterior.get("manifesto", ""),
            "pastaAnalise": _caminho(pasta_analise) or anterior.get("pastaAnalise")
            or (_caminho(os.path.join(os.path.dirname(caminho_man), "analise_fala")) if caminho_man else ""),
            "impressao": impressao_do_manifesto(man) if man is not None else anterior.get("impressao", ""),
            "acervo": str(acervo or anterior.get("acervo") or ""),
            "lote": str(lote or anterior.get("lote") or ""),
            "publicadoEm": str(anterior.get("publicadoEm") or ""),
            "estado": estado,
            "erro": str(erro or ""),
            "fontes": fontes,
        }
        # idempotente: só carimba a hora quando algo de fato mudou
        if json.dumps(nova, sort_keys=True) != json.dumps(anterior, sort_keys=True):
            nova["publicadoEm"] = _agora()
        livro["entradas"][eid] = nova
        if primeira and man is not None and importar_riscos:
            _importar_riscos(livro, man, _fonte_por_src(man, fontes))
        return eid

    return _transacao(pasta, _fazer)


def marcar(pasta, lote, arquivos, estado, erro="", rotulo=""):
    """Estado por fonte ANTES de o manifesto existir (`na_fila`) ou quando o
    pipeline falhou (`erro`). Não apaga fontes/manifesto já publicados."""
    eid = "lote:" + str(lote or "").strip()

    def _fazer(livro):
        ent = livro["entradas"].get(eid) or {
            "tipo": "lote", "rotulo": "", "manifesto": "", "pastaAnalise": "",
            "impressao": "", "acervo": "", "lote": str(lote or ""), "publicadoEm": "",
            "estado": "", "erro": "", "fontes": {}}
        if rotulo:
            ent["rotulo"] = str(rotulo)
        fontes = ent.get("fontes") or {}
        for a in (arquivos or []):
            p = _caminho(a)
            if not p:
                continue
            fid = _ids.fonte_id(p)
            f = fontes.get(fid) or {"original": p, "arquivo": _basename(p), "src": "",
                                    "midia": _tipo_de_midia(p)}
            f["estado"] = str(estado)
            fontes[fid] = f
        ent["fontes"] = fontes
        ent["estado"] = str(estado)
        ent["erro"] = str(erro or "")
        livro["entradas"][eid] = ent
        return eid

    return _transacao(pasta, _fazer)


# ------------------------------------------------------------------ decisões
def _patch_limpo(patch):
    out = {}
    for k, v in (patch or {}).items():
        if k not in CAMPOS_DECISAO:
            continue
        if k in ("palavrasFora", "pausasCortadas"):
            out[k] = copy.deepcopy(list(v or []))
        elif k in ("escolhido", "favorito"):
            out[k] = bool(v)
        elif k == "ordem":
            out[k] = None if v is None else int(v)
        elif k in ("folgaIn", "folgaOut"):
            out[k] = max(-FOLGA_MAX_S, min(FOLGA_MAX_S, round(_num(v), 1)))
        else:
            out[k] = v if isinstance(v, (dict, str)) or v is None else str(v)
    return out


def _aplicar_patch(dec, trecho_id, patch, ref=None):
    d = dec.get(trecho_id) or {}
    d.update(_patch_limpo(patch))
    if d.get("escolhido") is False:
        d["ordem"] = None
    if ref and not d.get("ref"):
        d["ref"] = {"in": _num(ref.get("in")), "out": _num(ref.get("out")),
                    "texto": str(ref.get("texto") or "")}
    d["atualizadoEm"] = _agora()
    dec[trecho_id] = d
    return d


def _ref_de(pasta, trecho_id):
    try:
        t = trecho(pasta, trecho_id)
    except Exception:
        return None
    return {"in": t["in"], "out": t["out"], "texto": t["texto"]} if t else None


def decidir(pasta, trecho_id, patch, ref=None):
    """Merge raso por chave: `{"palavrasFora": […]}` não apaga `escolhido`."""
    ref = ref or _ref_de(pasta, trecho_id)
    return _transacao(pasta, lambda livro: _aplicar_patch(
        livro["decisoes"]["trechos"], str(trecho_id), patch, ref))


def decidir_lote(pasta, itens):
    """Uma transação para vários patches: `[{"id", "patch", "ref"?}]`."""
    itens = list(itens or [])
    refs = {}
    for it in itens:
        if not it.get("ref"):
            refs[str(it["id"])] = _ref_de(pasta, it["id"])

    def _fazer(livro):
        dec = livro["decisoes"]["trechos"]
        for it in itens:
            _aplicar_patch(dec, str(it["id"]), it.get("patch") or {}, it.get("ref") or refs.get(str(it["id"])))
        return len(itens)

    return _transacao(pasta, _fazer)


def reordenar(pasta, ids_na_ordem):
    def _fazer(livro):
        dec = livro["decisoes"]["trechos"]
        for i, tid in enumerate(ids_na_ordem or []):
            d = dec.get(str(tid)) or {}
            d["ordem"] = i
            d["escolhido"] = True
            d["atualizadoEm"] = _agora()
            dec[str(tid)] = d
        return len(ids_na_ordem or [])

    return _transacao(pasta, _fazer)


def renomear_pessoa(pasta, pessoa_id, nome):
    def _fazer(livro):
        nome_limpo = str(nome or "").strip()
        if nome_limpo:
            livro["decisoes"]["pessoas"][str(pessoa_id)] = {"nome": nome_limpo}
        else:
            livro["decisoes"]["pessoas"].pop(str(pessoa_id), None)
        return nome_limpo

    return _transacao(pasta, _fazer)


def esquecer_orfa(pasta, indice):
    def _fazer(livro):
        orfas = livro["decisoes"]["orfas"]
        if 0 <= int(indice) < len(orfas):
            orfas.pop(int(indice))
            return True
        return False

    return _transacao(pasta, _fazer)


# ------------------------------------------------------------------ projeção
def decisao_do_take(take):
    """A decisão que um take JÁ carrega em `fora`/`cortada` (espelho de fala.js)."""
    out = {"palavrasFora": [], "pausasCortadas": []}
    for i, w in enumerate((take or {}).get("palavras") or []):
        if isinstance(w, dict) and w.get("fora"):
            out["palavrasFora"].append({"i": i, "word": str(w.get("word") or "").strip(),
                                        "start": _num(w.get("start"))})
    for p in (take or {}).get("pausas") or []:
        if isinstance(p, dict) and p.get("cortada"):
            out["pausasCortadas"].append({"start": _num(p.get("start")), "end": _num(p.get("end"))})
    return out


def _indice_palavra(palavras, marca):
    try:
        i = int(marca.get("i"))
    except (TypeError, ValueError, AttributeError):
        i = -1
    w = str((marca or {}).get("word") or "").strip()
    if 0 <= i < len(palavras) and (not w or str(palavras[i].get("word") or "").strip() == w):
        return i
    if not w:
        return -1
    melhor, melhor_d = -1, 1e9
    for j, p in enumerate(palavras):
        if str(p.get("word") or "").strip() != w:
            continue
        d = abs(_num(p.get("start")) - _num(marca.get("start")))
        if d <= TOL_PALAVRA_S + 1e-9 and d < melhor_d:
            melhor, melhor_d = j, d
    return melhor


def _indice_pausa(pausas, marca):
    for j, p in enumerate(pausas):
        if (abs(_num(p.get("start")) - _num((marca or {}).get("start"))) <= TOL_PAUSA_S + 1e-9 and
                abs(_num(p.get("end")) - _num((marca or {}).get("end"))) <= TOL_PAUSA_S + 1e-9):
            return j
    return -1


def aplicar_decisao(take, decisao):
    """Cópia do take com `fora`/`cortada` da decisão aplicadas: palavra por `i`
    se o `word` bate, senão pela palavra de mesmo texto com |Δstart| ≤ 0,3 s;
    pausa por start/end ±0,05 s. Espelho exato de `fala.js::aplicarDecisao`."""
    novo = copy.deepcopy(take or {})
    palavras = novo.get("palavras") or []
    pausas = novo.get("pausas") or []
    for w in palavras:
        if isinstance(w, dict):
            w.pop("fora", None)
    for p in pausas:
        if isinstance(p, dict):
            p["cortada"] = False
    d = decisao or {}
    for marca in d.get("palavrasFora") or []:
        k = _indice_palavra(palavras, marca)
        if k >= 0:
            palavras[k]["fora"] = True
    for marca in d.get("pausasCortadas") or []:
        k = _indice_pausa(pausas, marca)
        if k >= 0:
            pausas[k]["cortada"] = True
    return novo


def _pausas_do_vad(take, vad):
    """Espelho de `fala.js::enriquecerComVad` para UM take: VAD fala coordenadas
    da prévia; o manifesto fala coordenadas da fonte. `micro` fica de fora."""
    if not isinstance(vad, dict) or not isinstance(vad.get("vaos"), list):
        return None
    ini_t = _num(take.get("in"))
    local_in = _num(take.get("preview_in"), ini_t) if take.get("preview_in") is not None else ini_t
    duracao = max(0.0, _num(take.get("out")) - ini_t)
    local_out = (_num(take.get("preview_out"), local_in + duracao)
                 if take.get("preview_out") is not None else local_in + duracao)
    desloc = ini_t - local_in
    pausas = []
    for vao in vad["vaos"]:
        if not isinstance(vao, dict) or vao.get("classe") == "micro":
            continue
        try:
            a, b = float(vao.get("start")), float(vao.get("end"))
        except (TypeError, ValueError):
            continue
        if not (math.isfinite(a) and math.isfinite(b)) or b < a:
            continue
        if a >= local_in - 0.001 and b <= local_out + 0.001:
            pausas.append({"start": _arredondar3(a + desloc), "end": _arredondar3(b + desloc),
                           "dur": _arredondar3(b - a), "classe": str(vao.get("classe") or ""),
                           "cortada": False})
    return pausas


def enriquecer_com_vad(man, ler_vad):
    """Take sem `pausas` pede o VAD lazy; `pausas: []` é análise válida."""
    novo = copy.deepcopy(man or {})
    for t in novo.get("takes") or []:
        if not isinstance(t, dict) or "pausas" in t:
            continue
        audio_id = str(t.get("audio_id") or "")
        src = str(t.get("src") or "")

        def tentar(chave):
            if not chave:
                return None
            try:
                return ler_vad(chave)
            except Exception:
                return None

        vad = tentar(audio_id or src)
        if (not isinstance(vad, dict) or not isinstance(vad.get("vaos"), list)) and audio_id and src and audio_id != src:
            vad = tentar(src)
        pausas = _pausas_do_vad(t, vad)
        if pausas is not None:
            t["pausas"] = pausas
    return novo


def _leitor_de_vad(pasta_analise):
    def ler_vad(audio_id):
        p = os.path.join(pasta_analise, "transcripts", str(audio_id) + ".vad.json")
        return _ler_json(p)
    return ler_vad


def runs_do_take(take):
    """Regra ÚNICA dos runs: `roteiro_fala.runs_mantidos` (paridade com
    `fala.js::runsDoBloco`, casos_runs_fala.json) — não reimplementar."""
    bloco = {"in_s": _num(take.get("in")), "out_s": _num(take.get("out")),
             "texto": str(take.get("texto") or ""),
             "palavras": [w for w in (take.get("palavras") or []) if isinstance(w, dict)],
             "pausas": [p for p in (take.get("pausas") or []) if isinstance(p, dict)]}
    return [{"in": r["in_s"], "out": r["out_s"], "texto": r["texto"]}
            for r in roteiro_fala.runs_mantidos(bloco)]


def _aplicar_folga(runs, folga_in, folga_out):
    """Alarga (positivo) ou encolhe (negativo) as PONTAS do primeiro/último run;
    nunca inverte in/out."""
    if not runs:
        return runs
    out = [dict(r) for r in runs]
    fi, fo = _num(folga_in), _num(folga_out)
    if fi:
        novo_in = max(0.0, out[0]["in"] - fi)
        if novo_in < out[0]["out"]:
            out[0]["in"] = round(novo_in, 3)
    if fo:
        novo_out = out[-1]["out"] + fo
        if novo_out > out[-1]["in"]:
            out[-1]["out"] = round(novo_out, 3)
    return out


def texto_efetivo(take):
    palavras = [w for w in (take.get("palavras") or []) if isinstance(w, dict)]
    if not palavras:
        return str(take.get("texto") or "").strip()
    return " ".join(str(w.get("word") or "").strip() for w in palavras if not w.get("fora")).strip()


def _pessoas_da_entrada(man, fonte_por_src):
    """«Pessoa N» por ordem de aparição do `falante` na fonte."""
    por_fonte = {}
    takes = sorted([t for t in (man.get("takes") or []) if isinstance(t, dict)],
                   key=lambda t: _num(t.get("in")))
    for t in takes:
        fid = fonte_por_src.get(str(t.get("src") or ""), "")
        falante = str(t.get("falante") or "")
        lista = por_fonte.setdefault(fid, [])
        if falante and falante not in lista:
            lista.append(falante)
    return por_fonte


def _melhores(pasta):
    return _ler_json(os.path.join(str(pasta or ""), SUBPASTA, "melhores.json")) or {}


def _nota(melhores, tid):
    ia = (melhores.get("ia") or {}).get(tid)
    if isinstance(ia, dict) and ia.get("score") is not None:
        return _num(ia.get("score")), str(ia.get("motivo") or ""), "ia"
    h = (melhores.get("heuristica") or {}).get(tid)
    if isinstance(h, dict) and h.get("score") is not None:
        return _num(h.get("score")), str(h.get("motivo") or ""), "heuristica"
    return None, "", ""


def _carregar_entrada(pasta, ent):
    """Manifesto da entrada com VAD lazy; None quando sumiu (HD desligado)."""
    p = _absoluto(pasta, ent.get("manifesto") or "")
    if not p:
        return None
    man = manifesto_de_fala(p)
    if man is None:
        return None
    pasta_analise = _absoluto(pasta, ent.get("pastaAnalise") or "") or os.path.join(os.path.dirname(p), "analise_fala")
    return enriquecer_com_vad(man, _leitor_de_vad(pasta_analise))


def _infos_dos_takes(man, fonte_por_src):
    takes = [t for t in (man.get("takes") or []) if isinstance(t, dict)]
    lista = _ids.ids_dos_takes(takes, fonte_por_src)
    return [{"id": lista[i], "fonteId": _ids.fonte_do_id(lista[i]), "in": _num(t.get("in")),
             "out": _num(t.get("out")), "texto": str(t.get("texto") or "")}
            for i, t in enumerate(takes)]


def _perfil_limpeza(man):
    """Perfil de vícios com que o motor 2.0 carimbou o manifesto (`limpeza.perfil`);
    "" em manifesto antigo."""
    lim = man.get("limpeza")
    return str(lim.get("perfil") or "") if isinstance(lim, dict) else ""


def _fonte_asr(man, take):
    """Qual ASR transcreveu o take («eleven» | «whisperx» | "" quando não se sabe).
    Ordem: `fonte_asr` do take → `asr.por_audio[audio_id|src]` (texto ou
    `{fonte|motor}`) → `asr.modo` quando é um motor e não «auto»."""
    if take.get("fonte_asr"):
        return str(take["fonte_asr"])
    asr = man.get("asr") if isinstance(man.get("asr"), dict) else {}
    por = asr.get("por_audio") if isinstance(asr.get("por_audio"), dict) else {}
    for chave in (str(take.get("audio_id") or ""), str(take.get("src") or "")):
        v = por.get(chave) if chave else None
        if isinstance(v, str) and v:
            return v
        if isinstance(v, dict):
            for k in ("fonte", "motor"):
                if v.get(k):
                    return str(v[k])
    modo = str(asr.get("modo") or "")
    return modo if modo in ("eleven", "whisperx") else ""


def _copia(v, tipo):
    """Cópia funda quando `v` tem o tipo esperado; senão o vazio do tipo
    (`None` para dict: «sem variante» ≠ variante vazia)."""
    if isinstance(v, tipo):
        return copy.deepcopy(v)
    return [] if tipo is list else None


def _projetar_entrada(livro, eid, ent, man, melhores, pasta=""):
    fontes = ent.get("fontes") or {}
    fonte_por_src = _fonte_por_src(man, fontes)
    pessoas = _pessoas_da_entrada(man, fonte_por_src)
    nomes = livro["decisoes"].get("pessoas") or {}
    dec = livro["decisoes"].get("trechos") or {}
    originais = man.get("originais") or {}
    midias = man.get("midias") or {}
    perfil_limpeza = _perfil_limpeza(man)
    # o sprite é relativo à pasta do manifesto (pipeline_narrativa grava
    # «sprites/fala/<src>_<in>.jpg» ao lado do DECUPADO_FALA_manifest.json)
    man_abs = _absoluto(pasta, ent.get("manifesto") or "")
    dir_man = _caminho(os.path.dirname(man_abs)) if man_abs else ""
    takes = [t for t in (man.get("takes") or []) if isinstance(t, dict)]
    lista = _ids.ids_dos_takes(takes, fonte_por_src)
    out = []
    for i, t in enumerate(takes):
        tid = lista[i]
        src = str(t.get("src") or "")
        fid = fonte_por_src.get(src, "")
        original = _caminho(t.get("source_path") or originais.get(src) or src)
        d = dec.get(tid) or {}
        proj = aplicar_decisao(t, d)
        ini, fim = _num(t.get("in")), _num(t.get("out"), _num(t.get("in")))
        cortes = any(w.get("fora") for w in proj.get("palavras") or []) or \
            any(p.get("cortada") for p in proj.get("pausas") or [])
        # sem risco/corte o bloco vale INTEIRO (in->out, com os handles) - regra de
        # fala.js::planoInsercao, espelhada em livro-falas.js::projetarEntrada
        runs = _aplicar_folga(runs_do_take(proj) if cortes
                              else [{"in": ini, "out": fim, "texto": texto_efetivo(proj)}],
                              d.get("folgaIn"), d.get("folgaOut"))
        dur_cortes = sum(max(0.0, r["out"] - r["in"]) for r in runs) if (cortes or d.get("folgaIn") or d.get("folgaOut")) \
            else max(0.0, fim - ini)
        falante = str(t.get("falante") or "")
        pessoa_id = fid + "::" + (falante or "nao-identificada")
        idx = pessoas.get(fid, []).index(falante) if falante and falante in pessoas.get(fid, []) else -1
        nome = (nomes.get(pessoa_id) or {}).get("nome") or (
            "Pessoa %d" % (idx + 1) if idx >= 0 else "Pessoa não identificada")
        score, motivo, fonte_nota = _nota(melhores, tid)
        f = fontes.get(fid) or {}
        sprite = str(t.get("sprite") or "")
        out.append({
            "id": tid, "entradaId": eid, "fonteId": fid, "src": src,
            "original": original, "arquivo": _basename(original),
            "midia": _tipo_de_midia(original, midias, src),
            "in": ini, "out": fim, "duracao": max(0.0, fim - ini),
            "duracaoAposCortes": round(dur_cortes, 3),
            "texto": str(t.get("texto") or "").strip(),
            "textoEfetivo": texto_efetivo(proj),
            "palavras": proj.get("palavras") or [],
            "pausas": proj.get("pausas") or [],
            "runs": runs,
            "pilha": str(t.get("pilha") or "duvida"), "grupo": t.get("grupo"),
            "falante": falante, "pessoaId": pessoa_id, "pessoa": nome,
            "audioId": str(t.get("audio_id") or src),
            "previewIn": _num(t.get("preview_in"), ini), "previewOut": _num(t.get("preview_out"), fim),
            "sprite": sprite,
            "spriteAbs": (_absoluto(dir_man, sprite) if dir_man else _caminho(sprite)) if sprite else "",
            # motor fala 2.0 (aditivo; manifesto antigo → vazio/None). As palavras
            # já trazem vicio_tipo/marcador: aplicar_decisao copia o take inteiro.
            "unidades": _copia(t.get("unidades"), list),
            "variante": _copia(t.get("variante"), dict),
            "qualidade": _copia(t.get("qualidade"), dict),
            "eventos": _copia(t.get("eventos"), list),
            "motivoPilha": str(t.get("motivo_pilha") or ""),
            "perfilLimpeza": perfil_limpeza,
            "fonteAsr": _fonte_asr(man, t),
            "escolhido": bool(d.get("escolhido")), "favorito": bool(d.get("favorito")),
            "ordem": d.get("ordem"), "folgaIn": _num(d.get("folgaIn")), "folgaOut": _num(d.get("folgaOut")),
            "nota": str(d.get("nota") or ""),
            "estado": str(f.get("estado") or ent.get("estado") or "ok"),
            "score": score, "motivo": motivo, "scoreFonte": fonte_nota,
            "tipo": str(ent.get("tipo") or ""), "acervo": str(ent.get("acervo") or ""),
            "lote": str(ent.get("lote") or ""), "rotulo": str(ent.get("rotulo") or ""),
            "pastaAnalise": _absoluto("", ent.get("pastaAnalise") or ""),
            "decisao": copy.deepcopy(d),
        })
    return out


def _sobreposicao(a_in, a_out, b_in, b_out):
    inter = min(a_out, b_out) - max(a_in, b_in)
    menor = min(a_out - a_in, b_out - b_in)
    if menor <= 1e-9:
        return 0.0
    return max(0.0, inter) / menor


def _jaccard(a, b):
    ta, tb = set(_ids.normalizar_texto(a).split()), set(_ids.normalizar_texto(b).split())
    if not ta and not tb:
        return 1.0
    return len(ta & tb) / float(len(ta | tb) or 1)


def reconciliar(livro, entrada_id, novos):
    """Após re-transcrição (impressão mudou): decisão cujo trecho sumiu procura,
    na mesma fonte, o trecho com sobreposição ≥ 50 % E Jaccard ≥ 0,6 — achou,
    migra (`migradaDe`); não achou, vira órfã com o texto antigo. Decisão cujo
    id ainda existe mas cujo `ref` não sobrepõe mais o trecho (ordinal que
    andou) entra na mesma busca. Nada é apagado sozinho."""
    ent = livro["entradas"].get(entrada_id) or {}
    fontes = set((ent.get("fontes") or {}).keys())
    dec = livro["decisoes"]["trechos"]
    por_id = {n["id"]: n for n in novos}
    por_fonte = {}
    for n in novos:
        por_fonte.setdefault(n["fonteId"], []).append(n)
    fica, procura = set(), []
    for tid, d in list(dec.items()):
        fid = _ids.fonte_do_id(tid)
        if fid not in fontes:
            continue
        ref = d.get("ref") or {}
        atual = por_id.get(tid)
        if atual is not None and (not ref or _sobreposicao(
                _num(ref.get("in")), _num(ref.get("out")), atual["in"], atual["out"]) >= RECONCILIA_SOBREPOSICAO):
            fica.add(tid)
            continue
        procura.append((tid, dec.pop(tid)))
    migradas, orfas = [], []
    ocupados = set(fica)
    for tid, d in procura:
        fid = _ids.fonte_do_id(tid)
        ref = d.get("ref") or {}
        melhor, melhor_nota = None, 0.0
        if ref:
            for n in por_fonte.get(fid, []):
                if n["id"] in ocupados:
                    continue
                sob = _sobreposicao(_num(ref.get("in")), _num(ref.get("out")), n["in"], n["out"])
                jac = _jaccard(ref.get("texto"), n["texto"])
                if sob >= RECONCILIA_SOBREPOSICAO and jac >= RECONCILIA_JACCARD and sob + jac > melhor_nota:
                    melhor, melhor_nota = n, sob + jac
        if melhor is not None:
            novo = dict(d)
            novo["migradaDe"] = tid
            novo["ref"] = {"in": melhor["in"], "out": melhor["out"], "texto": melhor["texto"]}
            novo["atualizadoEm"] = _agora()
            dec[melhor["id"]] = novo
            ocupados.add(melhor["id"])
            migradas.append((tid, melhor["id"]))
        else:
            orfas.append({"trechoId": tid, "fonteId": fid, "textoAntigo": str(ref.get("texto") or ""),
                          "decisao": d, "desde": _agora(), "entradaId": entrada_id})
    livro["decisoes"]["orfas"].extend(orfas)
    return {"migradas": migradas, "orfas": len(orfas)}


def _entradas_no_escopo(livro, escopo):
    escopo = escopo or {}
    out = []
    for eid, ent in livro["entradas"].items():
        if escopo.get("acervo") and str(ent.get("acervo") or "") != str(escopo["acervo"]):
            continue
        if escopo.get("lote") and str(ent.get("lote") or "") != str(escopo["lote"]):
            continue
        if escopo.get("entrada") and eid != str(escopo["entrada"]):
            continue
        out.append((eid, ent))
    return out


def _carregar(pasta, escopo=None):
    """(livro fresco, [(eid, ent, man|None)]) — reconciliando o que mudou."""
    livro = ler(pasta)
    carregados, mudou = [], []
    for eid, ent in _entradas_no_escopo(livro, escopo):
        man = _carregar_entrada(pasta, ent) if ent.get("manifesto") else None
        carregados.append((eid, man))
        if man is None:
            continue
        imp = impressao_do_manifesto(man)
        if ent.get("impressao") and imp != ent["impressao"]:
            fonte_por_src = _fonte_por_src(man, ent.get("fontes") or {})
            mudou.append((eid, imp, _infos_dos_takes(man, fonte_por_src), _fontes_do_manifesto(man)))
    if mudou:
        def _fazer(livro_fresco):
            for eid, imp, novos, fontes in mudou:
                ent = livro_fresco["entradas"].get(eid)
                if not ent or ent.get("impressao") == imp:
                    continue
                reconciliar(livro_fresco, eid, novos)
                ent["impressao"] = imp
                ent["fontes"] = fontes
        _transacao(pasta, _fazer)
        livro = ler(pasta)
    return livro, carregados


def trechos(pasta, filtro=None):
    """Todos os trechos projetados (§5.2), já filtrados por `filtro`."""
    escopo = {k: (filtro or {}).get(k) for k in ("acervo", "lote", "entrada")}
    livro, carregados = _carregar(pasta, escopo)
    melhores = _melhores(pasta)
    out = []
    for eid, man in carregados:
        ent = livro["entradas"].get(eid)
        if not ent:
            continue
        if man is None:
            if ent.get("manifesto") and ent.get("estado") not in ("na_fila", "erro"):
                ent["estado"] = "ausente"
            continue
        out.extend(_projetar_entrada(livro, eid, ent, man, melhores, pasta))
    return filtrar(out, filtro)


def trecho(pasta, trecho_id):
    for t in trechos(pasta):
        if t["id"] == str(trecho_id):
            return t
    return None


def entradas(pasta):
    """Entradas com o estado honesto: manifesto que sumiu vira `ausente`."""
    livro = ler(pasta)
    out = []
    for eid, ent in livro["entradas"].items():
        e = dict(ent)
        e["id"] = eid
        if ent.get("manifesto") and ent.get("estado") not in ("na_fila", "erro"):
            p = _absoluto(pasta, ent["manifesto"])
            if not os.path.exists(p):
                e["estado"] = "ausente"
        out.append(e)
    return out


def orfas(pasta):
    return list(ler(pasta)["decisoes"].get("orfas") or [])


def escolhidos(pasta, filtro=None):
    esc = [t for t in trechos(pasta, filtro) if t["escolhido"]]
    esc.sort(key=lambda t: (t["ordem"] is None, t["ordem"] if t["ordem"] is not None else 0, t["in"]))
    return esc


def filtrar(lista, filtro):
    filtro = filtro or {}
    busca = _ids.normalizar_texto(filtro.get("busca") or "")
    pilhas = filtro.get("pilha")
    if isinstance(pilhas, str):
        pilhas = [pilhas] if pilhas else None
    out = []
    for t in lista:
        if filtro.get("escolhido") is True and not t["escolhido"]:
            continue
        if filtro.get("favorito") is True and not t["favorito"]:
            continue
        if filtro.get("pessoa") and t["pessoaId"] != filtro["pessoa"]:
            continue
        if filtro.get("fonte") and t["fonteId"] != filtro["fonte"] and t["arquivo"] != filtro["fonte"]:
            continue
        if pilhas and t["pilha"] not in pilhas:
            continue
        if filtro.get("dur_min") is not None and t["duracaoAposCortes"] < _num(filtro["dur_min"]):
            continue
        if filtro.get("dur_max") is not None and _num(filtro["dur_max"]) > 0 and t["duracaoAposCortes"] > _num(filtro["dur_max"]):
            continue
        if busca:
            alvo = _ids.normalizar_texto(" ".join([t["texto"], t["arquivo"], t["pessoa"]]))
            if busca not in alvo:
                continue
        out.append(t)
    return out


def agrupar(lista, por="arquivo"):
    grupos, ordem = {}, []
    for t in lista:
        chave = t["pessoaId"] if por == "pessoa" else (t["fonteId"] or t["arquivo"])
        g = grupos.get(chave)
        if g is None:
            g = {"id": chave, "arquivo": t["arquivo"], "original": t["original"], "midia": t["midia"],
                 "pessoa": t["pessoa"], "estado": t["estado"], "entradaId": t["entradaId"],
                 "rotulo": t["rotulo"], "trechos": []}
            grupos[chave] = g
            ordem.append(g)
        g["trechos"].append(t)
    return ordem


# ------------------------------------------------------- consumidores (§5.3)
def _conjunto_de_fontes(v):
    """`escopo["fontes"]` → set de fonteIds, ou None (sem filtro). Aceita
    lista/tupla/set ou um id só; vazio = todas as fontes."""
    if v is None or v == "":
        return None
    if isinstance(v, str):
        v = [v]
    try:
        ids_ = {str(x) for x in v if str(x or "").strip()}
    except TypeError:
        return None
    return ids_ or None


def _somar_custo(out, custo):
    if not isinstance(custo, dict):
        return
    soma = out.setdefault("custo", {})
    for k, v in custo.items():
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            continue
        soma[k] = round(_num(soma.get(k)) + _num(v), 6)


def manifesto_efetivo(pasta, escopo=None):
    """O MESMO shape que `pipeline_narrativa.py` grava, com `takes[]` já
    projetados (+ `trecho_id`, `escolhido`, `favorito`, `ordem`, `score`,
    `texto_efetivo`, `pessoa`, `pessoa_id`).

    `escopo`: `acervo` / `lote` / `entrada` (qual entrada do livro),
    `so_escolhidos` e `fontes` (conjunto de fonteIds; vazio/ausente = todas).
    Os blocos do motor 2.0 no topo (`limpeza`, `asr`, `diarizacao_fonte`) vêm
    da primeira entrada que os tiver, como `modelo_grupos`; `custo` soma."""
    escopo = escopo or {}
    fontes_escopo = _conjunto_de_fontes(escopo.get("fontes"))
    livro, carregados = _carregar(pasta, escopo)
    melhores = _melhores(pasta)
    out = {"sequencia": {}, "originais": {}, "resolucoes": {}, "orientacoes": {},
           "midias": {}, "audios": {}, "takes": [], "livro": True}
    for eid, man in carregados:
        ent = livro["entradas"].get(eid)
        if not ent or man is None:
            continue
        if not out["sequencia"] and isinstance(man.get("sequencia"), dict):
            out["sequencia"] = dict(man["sequencia"])
        for chave in ("originais", "resolucoes", "orientacoes", "midias", "audios"):
            if isinstance(man.get(chave), dict):
                out[chave].update(man[chave])
        for chave in ("modelo_grupos", "diarizacao", "diarizacao_fonte", "limpeza", "asr"):
            if chave in man and chave not in out:
                out[chave] = copy.deepcopy(man[chave])
        _somar_custo(out, man.get("custo"))
        takes = [t for t in (man.get("takes") or []) if isinstance(t, dict)]
        projetados = _projetar_entrada(livro, eid, ent, man, melhores, pasta)
        for t, p in zip(takes, projetados):
            if escopo.get("so_escolhidos") and not p["escolhido"]:
                continue
            if fontes_escopo is not None and p["fonteId"] not in fontes_escopo:
                continue
            take = copy.deepcopy(t)
            take["palavras"] = copy.deepcopy(p["palavras"])
            take["pausas"] = copy.deepcopy(p["pausas"])
            take["trecho_id"] = p["id"]
            take["escolhido"] = p["escolhido"]
            take["favorito"] = p["favorito"]
            take["ordem"] = p["ordem"]
            take["texto_efetivo"] = p["textoEfetivo"]
            take["pessoa"] = p["pessoa"]
            take["pessoa_id"] = p["pessoaId"]
            if p["score"] is not None:
                take["score"] = p["score"]
            out["takes"].append(take)
    if escopo.get("so_escolhidos"):
        out["takes"].sort(key=lambda t: (t["ordem"] is None, t["ordem"] if t["ordem"] is not None else 0,
                                         _num(t.get("in"))))
    return out


def _bloco_do_trecho(t):
    mantidas = [copy.deepcopy(w) for w in t["palavras"] if not w.get("fora")]
    if mantidas:
        bloco = roteiro_fala.bloco_de_palavras(t["src"], mantidas)
    else:
        bloco = {"src": t["src"], "in_s": t["in"], "out_s": t["out"], "palavras": [],
                 "texto": t["textoEfetivo"], "destino": None}
    bloco["pausas"] = copy.deepcopy(t["pausas"])
    bloco["trechoId"] = t["id"]
    return bloco


def roteiro(pasta, teto=30, seed=0, cliente_llm=None, filtro=None):
    """Escolhidos do livro (na ordem) → `costurar_manual`; sem escolhidos →
    `costurar_auto` sobre os melhores (ranking) ou o ouro (D7)."""
    from brain.editar import fala_costura
    lista = trechos(pasta, filtro)
    esc = [t for t in lista if t["escolhido"]]
    esc.sort(key=lambda t: (t["ordem"] is None, t["ordem"] if t["ordem"] is not None else 0, t["in"]))
    if esc:
        return fala_costura.costurar_manual([_bloco_do_trecho(t) for t in esc], float(teto))
    com_palavras = [t for t in lista if any(not w.get("fora") for w in t["palavras"])]
    ranqueados = [t for t in com_palavras if t["score"] is not None]
    if ranqueados:
        ranqueados.sort(key=lambda t: -t["score"])
        candidatos = ranqueados[:12]
    else:
        candidatos = [t for t in com_palavras if t["pilha"] == "ouro"]
    takes = []
    for t in candidatos:
        takes.append({"src": t["src"], "texto": t["textoEfetivo"], "trechoId": t["id"],
                      "palavras": [copy.deepcopy(w) for w in t["palavras"] if not w.get("fora")]})
    return fala_costura.costurar_auto(takes, float(teto), cliente_llm=cliente_llm, seed=int(seed or 0))


# ------------------------------------------------------------ descoberta
def sincronizar(pasta):
    """Projeto antigo aparece inteiro: `decupagens.fala` e cada acervo de
    `mem.acervos` com `anotacoes.fala` viram entradas. Idempotente."""
    _mp, mem, _bak = acervos._ler_mem(pasta)
    criados = []
    ja = {_caminho(e.get("manifesto") or "").casefold(): eid
          for eid, e in ler(pasta)["entradas"].items() if e.get("manifesto")}
    for nome, valor in (mem.get("acervos") or {}).items():
        p = _absoluto(pasta, valor)
        if not p or not os.path.exists(p):
            continue
        doc = _ler_json(p)
        if not doc or not isinstance(doc.get("anotacoes"), dict) or not isinstance(doc["anotacoes"].get("fala"), dict):
            continue
        eid = publicar(pasta, "acervo", p, acervo=str(nome), rotulo=str(nome))
        criados.append(eid)
        ja[p.casefold()] = eid
    dec = mem.get("decupagens") if isinstance(mem.get("decupagens"), dict) else {}
    fala = dec.get("fala")
    if fala:
        p = _absoluto(pasta, fala)
        eid = id_da_entrada("transcricao", manifesto=p)
        # o mesmo arquivo já indexado por um lote da Fila não vira entrada dupla
        if os.path.exists(p) and ja.get(p.casefold()) in (None, eid):
            criados.append(publicar(pasta, "transcricao", p, rotulo="transcrição"))
    return criados


# ------------------------------------------------------------------- CLI
def _cli_publicar(a):
    eid = publicar(a.pasta, a.tipo, a.manifesto, acervo=a.acervo, lote=a.lote, rotulo=a.rotulo,
                   estado=a.estado, erro=a.erro, pasta_analise=a.pasta_analise)
    return {"entrada": eid, "estado": ler(a.pasta)["entradas"][eid]["estado"]}


def _cli_marcar(a):
    arquivos = [x for x in str(a.arquivos or "").split(",") if x.strip()]
    eid = marcar(a.pasta, a.lote, arquivos, a.estado, erro=a.erro, rotulo=a.rotulo)
    return {"entrada": eid, "arquivos": len(arquivos), "estado": a.estado}


def _cli_projetar(a):
    escopo = {"acervo": a.acervo or "", "lote": a.lote or "", "so_escolhidos": bool(a.so_escolhidos)}
    man = manifesto_efetivo(a.pasta, escopo)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)) or ".", exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(man, fh, ensure_ascii=False, indent=1)
    return {"out": a.out, "takes": len(man["takes"])}


def _cli_sincronizar(a):
    criados = sincronizar(a.pasta)
    return {"entradas": criados, "total": len(ler(a.pasta)["entradas"])}


def main(argv=None):
    try:  # o RESUMO leva acento; o console do Windows não é UTF-8 por padrão
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(prog="brain.falas.livro")
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("publicar")
    p.add_argument("--pasta", required=True)
    p.add_argument("--tipo", choices=("lote", "acervo", "transcricao"), default="lote")
    p.add_argument("--manifesto", required=True)
    p.add_argument("--acervo", default="")
    p.add_argument("--lote", default="")
    p.add_argument("--rotulo", default="")
    p.add_argument("--estado", choices=("ok", "erro"), default="ok")
    p.add_argument("--erro", default="")
    p.add_argument("--pasta-analise", dest="pasta_analise", default="")
    p.set_defaults(fn=_cli_publicar)
    m = sub.add_parser("marcar")
    m.add_argument("--pasta", required=True)
    m.add_argument("--lote", required=True)
    m.add_argument("--arquivos", default="")
    m.add_argument("--estado", choices=("na_fila", "erro", "ok"), required=True)
    m.add_argument("--erro", default="")
    m.add_argument("--rotulo", default="")
    m.set_defaults(fn=_cli_marcar)
    pr = sub.add_parser("projetar")
    pr.add_argument("--pasta", required=True)
    pr.add_argument("--acervo", default="")
    pr.add_argument("--lote", default="")
    pr.add_argument("--so-escolhidos", dest="so_escolhidos", action="store_true")
    pr.add_argument("--out", required=True)
    pr.set_defaults(fn=_cli_projetar)
    s = sub.add_parser("sincronizar")
    s.add_argument("--pasta", required=True)
    s.set_defaults(fn=_cli_sincronizar)
    try:
        a = ap.parse_args(argv)
        if not getattr(a, "fn", None):
            raise SystemExit("subcomando: publicar | marcar | projetar | sincronizar")
        resumo = a.fn(a)
    except SystemExit as exc:
        resumo = {"erro": str(exc)}
    except Exception as exc:  # o painel decide o que mostrar
        resumo = {"erro": "%s: %s" % (type(exc).__name__, exc)}
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
