# -*- coding: utf-8 -*-
"""Bancada da fala (F0b / F8) — «antes × depois» com o gabarito do dono.

    py -3.12 brain/bench/fala_bench.py congelar     --livro <_decupar/<id>> --lote <lotes/<lote>> --saida <dir>
    py -3.12 brain/bench/fala_bench.py gabarito     --captura <dir> [--para-rotular <arq.md>]
    py -3.12 brain/bench/fala_bench.py comparar     --gabarito <dir> --celula A1=<dir> [--celula …] --saida <dir>
    py -3.12 brain/bench/fala_bench.py asr          --audio <dir wav> --saida <dir> --celulas … [--confirmo-gpu] [--consentimento-nuvem]
    py -3.12 brain/bench/fala_bench.py comparar-asr --celula <nome>=<dir> [--celula …] --saida <dir>

Regras (ver `docs/qa/bench-fala/README.md`):
- `congelar` só LÊ a origem (projeto do dono): copia só JSON, confere sha256 da
  origem antes e depois e da cópia, e grava `captura.json`. Nunca cria trava,
  nunca chama `livro.trechos(pasta)` (a leitura pelo produto REGRAVA o livro).
- `gabarito` trabalha nas CÓPIAS e só com funções puras do livro
  (`aplicar_decisao`, `_indice_palavra`, `ids.ids_dos_takes`). O gabarito fica
  em COORDENADAS DE TEMPO DA FONTE: ids mudam com outra transcrição.
- `asr` não roda GPU sem `--confirmo-gpu` nem manda áudio para a nuvem sem
  `--consentimento-nuvem` (OK do dono). Os dados ficam fora do git.

Última linha do stdout: `RESUMO {json}`; código 0 quando deu certo, 2 em erro.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import os
import subprocess
import sys
import threading
import time
import wave
from datetime import datetime

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain.acervo_selecao import normalizar_fonte  # noqa: E402
from brain.bench import metricas as M  # noqa: E402
from brain.falas import ids as IDS  # noqa: E402
from brain.falas import livro as LIVRO  # noqa: E402

SCHEMA = 1
MANIFESTO_FALA = "DECUPADO_FALA_manifest.json"
CLASSES = ("vicio", "marcador", "repeticao", "falso_comeco", "retake_interno", "edicao")
# o que um motor de limpeza deveria achar sozinho (edição é gosto do editor)
CLASSES_AUTOCORTE = ("vicio", "marcador", "repeticao", "falso_comeco", "retake_interno")
TIPOS_CASO = ("sintoma", "vicio_nao_pego", "retake_nao_detectado", "versao_errada",
              "vicio_falso", "descarte_errado", "revisado_sem_cortes")
# vicio_tipo do motor 2.0 (plano-motor-fala2 §Contratos) -> classe do gabarito
VICIO_TIPO_PARA_CLASSE = {
    "hesitacao": "vicio", "alongamento": "vicio",
    "marcador": "marcador", "regionalismo": "marcador",
    "repeticao": "repeticao",
    "fragmento": "falso_comeco", "reinicio": "falso_comeco", "reparo": "falso_comeco",
    "pista": "retake_interno",
    "outra_voz": "edicao",
}
# léxicos só para CLASSIFICAR o que o dono riscou (não é o léxico do motor)
HESITACOES = frozenset(("é", "éé", "ééé", "eh", "ehh", "ah", "ahh", "ahn", "ã", "hã", "ãh",
                        "hum", "hmm", "hm", "uh", "uhm", "hein"))
MARCADORES = frozenset(("então", "né", "tá", "sabe", "assim", "bom", "olha", "enfim", "ó",
                        "aí", "daí", "tipo", "entendeu", "ok", "okay", "beleza", "certo",
                        "viu", "pois", "bem"))
# muletas sem ambiguidade para «muletas por 100 palavras» nas transcrições
# («é» sozinho é verbo quase sempre; só conta com reticências)
MULETAS_ASR = frozenset(("éé", "ééé", "eh", "ehh", "ah", "ahh", "ahn", "ã", "hã", "ãh", "hum",
                         "hmm", "hm", "uh", "uhm", "né", "tipo", "entendeu"))
PONTUACAO = ".,!?;:…-—–\"'()«»[]"
FOLGA_SILENCIO_S = 0.08

METAS = {
    "corte_precisao": (">=", 0.95), "corte_recall": (">=", 0.60),
    "perigosos_por_100": ("<=", 5.0), "cortes_em_silencio": (">=", 0.90),
    "retakes_f1": (">=", 0.80), "melhor_versao": (">=", 0.80),
    "lixo_contestado": ("<=", 0), "palavras_perdidas": ("<=", 0),
    "tempo_s": ("<=", 480.0), "custo_usd": ("<=", 0.15),
}


class ErroBancada(Exception):
    pass


class MotorIndisponivel(ErroBancada):
    pass


# ---------------------------------------------------------------- utilidades
def _agora():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _caminho(v):
    return str(v or "").replace("\\", "/")


def _fonte(original):
    return normalizar_fonte(original)


def _arquivo(original):
    partes = _caminho(original).rstrip("/").split("/")
    return partes[-1] if partes and partes[-1] else ""


def _sha256_bytes(dados):
    return hashlib.sha256(dados).hexdigest()


def _sha256(caminho):
    h = hashlib.sha256()
    with open(caminho, "rb") as fh:
        for bloco in iter(lambda: fh.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def _ler_json(p):
    try:
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return None


def _gravar_json(p, dado):
    os.makedirs(os.path.dirname(os.path.abspath(p)), exist_ok=True)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(dado, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, p)


def _cru(palavra):
    """Palavra em minúsculas sem pontuação nas pontas, COM acento («é» ≠ «e»)."""
    return str(palavra or "").strip().lower().strip(PONTUACAO).strip()


def _reticencias(palavra):
    s = str(palavra or "").strip()
    return s.endswith("...") or s.endswith("…") or s.endswith("-") or s.endswith("—")


def _mmss(s, para_cima=False):
    """Minuto:segundo inteiro (o dono procura pelo minuto na timeline)."""
    s = max(0.0, M.num(s))
    s = int(math.ceil(s - 1e-9)) if para_cima else int(math.floor(s + 1e-9))
    return "%d:%02d" % (s // 60, s % 60)


def _dentro_de(caminho, pasta):
    if not pasta:
        return False
    a = os.path.normcase(os.path.abspath(caminho))
    b = os.path.normcase(os.path.abspath(pasta))
    return a == b or a.startswith(b.rstrip("\\/") + os.sep)


# ================================================================= congelar
def arquivos_para_congelar(livro_pasta="", lotes=()):
    """Lista `(origem, destino_relativo)` — só JSON: `falas/livro.json` e
    `falas/melhores.json` da pasta de trabalho; do lote, os `*.json` da raiz
    (manifestos, manifest_fala, corrente.json) e `analise_fala/transcripts/*.json`
    (transcrições, VAD, diarização). Áudio, XML e sprites ficam de fora."""
    itens = []
    if livro_pasta:
        p = os.path.join(livro_pasta, "falas", "livro.json")
        if not os.path.isfile(p):
            raise ErroBancada("não achei o livro: %s" % p)
        itens.append((p, "falas/livro.json"))
        m = os.path.join(livro_pasta, "falas", "melhores.json")
        if os.path.isfile(m):
            itens.append((m, "falas/melhores.json"))
    for lote in lotes or ():
        lote = os.path.abspath(lote)
        if not os.path.isdir(lote):
            raise ErroBancada("não achei o lote: %s" % lote)
        nome = os.path.basename(lote.rstrip("\\/"))
        for f in sorted(os.listdir(lote)):
            p = os.path.join(lote, f)
            if f.lower().endswith(".json") and os.path.isfile(p):
                itens.append((p, nome + "/" + f))
        trd = os.path.join(lote, "analise_fala", "transcripts")
        if os.path.isdir(trd):
            for f in sorted(os.listdir(trd)):
                p = os.path.join(trd, f)
                if f.lower().endswith(".json") and os.path.isfile(p):
                    itens.append((p, nome + "/transcripts/" + f))
    return itens


def _copiar_conferido(origem, destino, tentativas=3, espera_s=0.5):
    """Lê a origem UMA vez (só leitura), grava a cópia e confere: sha256 da
    origem antes = cópia = origem depois, e tamanho/mtime da origem iguais.
    Se o livro estiver sob a trava do painel (`.lock`) ou mudar no meio,
    espera e tenta de novo. Nunca escreve na origem."""
    ultimo = ""
    for n in range(max(1, int(tentativas))):
        if n:
            time.sleep(espera_s)
        if os.path.exists(origem + ".lock"):
            ultimo = "origem sob trava (%s.lock)" % os.path.basename(origem)
            continue
        st0 = os.stat(origem)
        with open(origem, "rb") as fh:
            dados = fh.read()
        sha_o = _sha256_bytes(dados)
        os.makedirs(os.path.dirname(destino), exist_ok=True)
        with open(destino, "wb") as fh:
            fh.write(dados)
        sha_d = _sha256(destino)
        st1 = os.stat(origem)
        sha_o2 = _sha256(origem)
        if (sha_o == sha_d == sha_o2 and st0.st_size == st1.st_size
                and st0.st_mtime_ns == st1.st_mtime_ns and len(dados) == st1.st_size):
            return {"sha256": sha_d, "bytes": len(dados),
                    "mtimeOrigem": datetime.fromtimestamp(st1.st_mtime).astimezone().isoformat(timespec="seconds"),
                    "tentativas": n + 1}
        ultimo = "a origem mudou durante a cópia"
    raise ErroBancada("não consegui congelar %s: %s" % (origem, ultimo))


def congelar(saida, livro_pasta="", lotes=(), rotulo="", tentativas=3, espera_s=0.5):
    """Congela o estado do projeto (só JSON) em `saida` e grava `captura.json`."""
    if not livro_pasta and not lotes:
        raise ErroBancada("diga --livro e/ou --lote")
    saida = os.path.abspath(saida)
    for origem in [livro_pasta] + list(lotes or ()):
        if origem and (_dentro_de(saida, origem) or _dentro_de(origem, saida)):
            raise ErroBancada("a saída não pode ficar dentro da origem (nem o contrário): %s" % origem)
    if os.path.isdir(saida) and os.listdir(saida):
        raise ErroBancada("a saída já existe e não está vazia (não sobrescrevo): %s" % saida)
    itens = arquivos_para_congelar(livro_pasta, lotes)
    arquivos = []
    for origem, rel in itens:
        info = _copiar_conferido(origem, os.path.join(saida, *rel.split("/")), tentativas, espera_s)
        arquivos.append({"origem": _caminho(os.path.abspath(origem)), "destino": rel,
                         "bytes": info["bytes"], "sha256": info["sha256"],
                         "mtimeOrigem": info["mtimeOrigem"]})
    captura = {
        "schema": SCHEMA, "tipo": "captura_fala", "rotulo": str(rotulo or ""),
        "capturadoEm": _agora(),
        "origem": {"livro": _caminho(os.path.abspath(livro_pasta)) if livro_pasta else "",
                   "lotes": [_caminho(os.path.abspath(l)) for l in (lotes or ())]},
        "conferido": True, "origemIntacta": True,
        "total": len(arquivos), "bytes": sum(a["bytes"] for a in arquivos),
        "arquivos": arquivos,
    }
    _gravar_json(os.path.join(saida, "captura.json"), captura)
    return captura


def conferir_captura(pasta):
    """Refaz o sha256 de cada cópia listada em `captura.json`."""
    cap = _ler_json(os.path.join(pasta, "captura.json")) or {}
    erros = []
    for a in cap.get("arquivos") or []:
        p = os.path.join(pasta, *str(a.get("destino") or "").split("/"))
        if not os.path.isfile(p):
            erros.append({"arquivo": a.get("destino"), "erro": "sumiu"})
        elif _sha256(p) != a.get("sha256"):
            erros.append({"arquivo": a.get("destino"), "erro": "sha256 diferente"})
    return {"ok": not erros and bool(cap), "arquivos": len(cap.get("arquivos") or []), "erros": erros}


# ================================================================= gabarito
def localizar_captura(pasta):
    """Acha livro, melhores e lotes numa pasta congelada (layout do `congelar`
    ou o do «antes» de 25/09, com o livro dentro do lote)."""
    pasta = os.path.abspath(pasta)
    lotes = []
    candidatos = [pasta] + [os.path.join(pasta, d) for d in sorted(os.listdir(pasta))
                            if os.path.isdir(os.path.join(pasta, d))]
    for d in candidatos:
        man = os.path.join(d, MANIFESTO_FALA)
        if not os.path.isfile(man):
            continue
        trd = ""
        for sub in ("transcripts", os.path.join("analise_fala", "transcripts")):
            if os.path.isdir(os.path.join(d, sub)):
                trd = os.path.join(d, sub)
                break
        corrente = os.path.join(d, "corrente.json")
        lotes.append({"nome": os.path.basename(d.rstrip("\\/")), "dir": d, "manifesto": man,
                      "transcripts": trd,
                      "corrente": corrente if os.path.isfile(corrente) else ""})

    def _primeiro(nome):
        for base in [os.path.join(pasta, "falas"), pasta] + [l["dir"] for l in lotes]:
            p = os.path.join(base, nome)
            if os.path.isfile(p):
                return p
        return ""

    return {"raiz": pasta, "livro": _primeiro("livro.json"), "melhores": _primeiro("melhores.json"),
            "lotes": lotes, "captura": _ler_json(os.path.join(pasta, "captura.json"))}


def _entrada_do_lote(livro, nome_lote):
    entradas = livro.get("entradas") or {}
    for eid, ent in entradas.items():
        if str(ent.get("lote") or "") == nome_lote or eid == "lote:" + nome_lote:
            return eid, ent
    for eid, ent in entradas.items():
        if ("/" + nome_lote + "/") in _caminho(ent.get("manifesto")):
            return eid, ent
    if len(entradas) == 1:
        eid = list(entradas)[0]
        return eid, entradas[eid]
    return "", {}


def carregar_lote(info, livro):
    """Manifesto do lote (cópia) com VAD lazy da cópia, ids e fontes."""
    man = LIVRO.manifesto_de_fala(info["manifesto"])
    if man is None:
        raise ErroBancada("manifesto ilegível: %s" % info["manifesto"])
    if info.get("transcripts"):
        trd = info["transcripts"]
        man = LIVRO.enriquecer_com_vad(
            man, lambda aid: _ler_json(os.path.join(trd, str(aid) + ".vad.json")))
    eid, ent = _entrada_do_lote(livro, info["nome"])
    fonte_por_src = LIVRO._fonte_por_src(man, ent.get("fontes") or {})
    takes = [t for t in (man.get("takes") or []) if isinstance(t, dict)]
    lista = IDS.ids_dos_takes(takes, fonte_por_src)
    originais = man.get("originais") or {}
    return {"man": man, "takes": takes, "ids": lista, "eid": eid, "ent": ent,
            "fonte_por_src": fonte_por_src, "originais": originais}


def _original_do_take(t, originais):
    return _caminho(t.get("source_path") or originais.get(str(t.get("src") or "")) or t.get("src") or "")


def _decisao_tem_algo(d):
    d = d or {}
    return bool(d.get("palavrasFora") or d.get("pausasCortadas") or d.get("escolhido")
                or d.get("favorito") or M.num(d.get("folgaIn")) or M.num(d.get("folgaOut"))
                or str(d.get("nota") or "").strip())


def classificar_riscadas(palavras):
    """Classe de cada palavra riscada de UM take (`fora: True`), por trecho
    contíguo de riscadas e depois palavra a palavra. Devolve {i: (classe, regra)}.

    - trecho igual às palavras seguintes → `repeticao` («eu fui eu fui»);
    - trecho que termina em «...»/«-», que termina numa palavra cortada que
      reaparece inteira, ou curto (≤ 3) que recomeça igual → `falso_comeco`
      (a não ser que seja todo léxico: aí vale palavra a palavra);
    - trecho de ≥ 3 palavras parecido com o que vem depois → `retake_interno`;
    - palavra do léxico de hesitação → `vicio`; de marcador → `marcador`;
      igual à vizinha → `repeticao`; o resto → `edicao` (gosto do editor).
    """
    ps = [p if isinstance(p, dict) else {} for p in (palavras or [])]
    norm = [M.token(p.get("word")) for p in ps]
    cru = [_cru(p.get("word")) for p in ps]
    fora = [bool(p.get("fora")) for p in ps]
    out = {}
    i = 0
    while i < len(ps):
        if not fora[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(ps) and fora[j + 1]:
            j += 1
        run = list(range(i, j + 1))
        n = len(run)
        r_tok = [norm[k] for k in run if norm[k]]
        seguintes = [norm[k] for k in range(j + 1, len(ps)) if norm[k]]
        todo_lexico = all(cru[k] in HESITACOES or cru[k] in MARCADORES for k in run)
        classe = regra = None
        recomeca = truncada = False
        if r_tok and seguintes:
            recomeca = seguintes[0] == r_tok[0]
            # última riscada é uma palavra cortada que reaparece inteira logo depois
            truncada = len(r_tok[-1]) >= 2 and any(
                s != r_tok[-1] and s.startswith(r_tok[-1]) for s in seguintes[:n + 1])
        if r_tok and seguintes[:len(r_tok)] == r_tok and not todo_lexico:
            classe, regra = "repeticao", "trecho.igual_ao_seguinte"
        elif r_tok and not todo_lexico and (_reticencias(ps[j].get("word")) or truncada
                                            or (recomeca and n <= 3)):
            classe, regra = "falso_comeco", "trecho.recomeco"
        elif n >= 3 and seguintes:
            prox = set(seguintes[:n + 2])
            jac = len(set(r_tok) & prox) / float(len(set(r_tok) | prox) or 1)
            if jac >= 0.5:
                classe, regra = "retake_interno", "trecho.parecido_com_o_seguinte"
        if classe is None and r_tok and not todo_lexico and recomeca:
            classe, regra = "falso_comeco", "trecho.recomeco"
        for k in run:
            if classe is not None:
                out[k] = (classe, regra)
            elif cru[k] in HESITACOES or (_reticencias(ps[k].get("word")) and cru[k] in ("é", "e", "a", "o")):
                out[k] = ("vicio", "lexico.hesitacao")
            elif cru[k] in MARCADORES:
                out[k] = ("marcador", "lexico.marcador")
            elif norm[k] and ((k + 1 < len(ps) and norm[k + 1] == norm[k]) or (k > 0 and norm[k - 1] == norm[k])):
                out[k] = ("repeticao", "palavra.igual_a_vizinha")
            else:
                out[k] = ("edicao", "resto")
        i = j + 1
    return out


def _iv(fonte, arquivo, t, tid, lote, **extra):
    d = {"fonte": fonte, "arquivo": arquivo, "in": round(M.num(t.get("in")), 3),
         "out": round(M.num(t.get("out"), M.num(t.get("in"))), 3), "trechoIdAntes": tid, "lote": lote}
    d.update(extra)
    return d


def extrair_gabarito(pasta_captura):
    """`gabarito.auto.json` a partir das CÓPIAS (nunca do projeto do dono)."""
    loc = localizar_captura(pasta_captura)
    if not loc["lotes"]:
        raise ErroBancada("nenhum %s em %s" % (MANIFESTO_FALA, pasta_captura))
    livro = LIVRO._normalizar(_ler_json(loc["livro"]) if loc["livro"] else None)
    decisoes = livro["decisoes"]["trechos"]
    fontes, trechos, revisados, fora, pausas_cortadas = {}, [], [], [], []
    escolhidos, lixo_contestado, favoritos, pendencias = [], [], [], []
    grupos = {}
    vistos = set()
    for info in loc["lotes"]:
        lote = carregar_lote(info, livro)
        for t, tid in zip(lote["takes"], lote["ids"]):
            vistos.add(tid)
            original = _original_do_take(t, lote["originais"])
            fonte, arquivo = _fonte(original), _arquivo(original)
            fontes.setdefault(fonte, {"arquivo": arquivo, "original": original,
                                      "fonteId": IDS.fonte_do_id(tid), "src": str(t.get("src") or "")})
            d = decisoes.get(tid) or {}
            proj = LIVRO.aplicar_decisao(t, d)
            palavras = [w for w in (proj.get("palavras") or []) if isinstance(w, dict)]
            for marca in d.get("palavrasFora") or []:
                if LIVRO._indice_palavra(t.get("palavras") or [], marca) < 0:
                    pendencias.append({"tipo": "riscada_nao_encontrada", "trechoId": tid, "arquivo": arquivo,
                                       "word": str((marca or {}).get("word") or ""),
                                       "start": M.num((marca or {}).get("start"))})
            classes = classificar_riscadas(palavras)
            n_fora = 0
            for k, w in enumerate(palavras):
                if not w.get("fora"):
                    continue
                n_fora += 1
                a, b = M.num(w.get("start")), M.num(w.get("end"), M.num(w.get("start")))
                classe, regra = classes.get(k, ("edicao", "resto"))
                fora.append({"fonte": fonte, "arquivo": arquivo, "start": round(a, 3), "end": round(b, 3),
                             "meio": round((a + b) / 2.0, 3), "word": str(w.get("word") or "").strip(),
                             "classe": classe, "classeAuto": True, "regra": regra,
                             "trechoIdAntes": tid, "i": k})
            n_pausas = 0
            for p in proj.get("pausas") or []:
                if isinstance(p, dict) and p.get("cortada"):
                    n_pausas += 1
                    pausas_cortadas.append({"fonte": fonte, "arquivo": arquivo, "start": M.num(p.get("start")),
                                            "end": M.num(p.get("end")), "trechoIdAntes": tid})
            pilha = str(t.get("pilha") or "duvida")
            revisado = _decisao_tem_algo(d)
            registro = _iv(fonte, arquivo, t, tid, info["nome"], pilhaMotor=pilha, grupoMotor=t.get("grupo"),
                           revisado=revisado, escolhido=bool(d.get("escolhido")), ordem=d.get("ordem"),
                           favorito=bool(d.get("favorito")), nPalavras=len(palavras), nFora=n_fora,
                           nPausasCortadas=n_pausas)
            trechos.append(registro)
            if revisado:
                revisados.append(_iv(fonte, arquivo, t, tid, info["nome"]))
            if d.get("escolhido"):
                escolhidos.append(_iv(fonte, arquivo, t, tid, info["nome"], ordem=d.get("ordem"), pilhaMotor=pilha))
            motivos = [m for m, v in (("escolhido", d.get("escolhido")), ("estrela", d.get("favorito")),
                                      ("palavras_riscadas", n_fora)) if v]
            if pilha == "lixo" and motivos:
                lixo_contestado.append(_iv(fonte, arquivo, t, tid, info["nome"], motivos=motivos))
            membro = _iv(fonte, arquivo, t, tid, info["nome"], pilhaMotor=pilha, favorito=bool(d.get("favorito")))
            if t.get("grupo") is not None:
                grupos.setdefault("%s#%s" % (info["nome"], t.get("grupo")), []).append(membro)
            elif d.get("favorito"):
                favoritos.append(membro)
    retakes = []
    for chave in sorted(grupos, key=lambda c: (grupos[c][0]["arquivo"], grupos[c][0]["in"])):
        membros = sorted(grupos[chave], key=lambda m: (m["arquivo"], m["in"]))
        estrelas = [m for m in membros if m["favorito"]]
        if len(estrelas) > 1:
            pendencias.append({"tipo": "retake_com_duas_estrelas", "grupo": chave,
                               "trechos": [m["trechoIdAntes"] for m in estrelas]})
        melhor = None
        if len(estrelas) == 1:
            e = estrelas[0]
            melhor = {"fonte": e["fonte"], "arquivo": e["arquivo"], "in": e["in"], "out": e["out"],
                      "trechoIdAntes": e["trechoIdAntes"]}
        retakes.append({"grupo": chave, "membros": membros, "melhor": melhor,
                        "confirmado": len(estrelas) == 1})
    for m in favoritos:
        pendencias.append({"tipo": "estrela_sem_grupo", "trechoId": m["trechoIdAntes"], "arquivo": m["arquivo"],
                           "in": m["in"], "out": m["out"],
                           "detalhe": "★ fora de grupo do motor: perguntar ao dono quais são as outras versões"})
    for tid in sorted(decisoes):
        if tid not in vistos and IDS.fonte_do_id(tid) in {f["fonteId"] for f in fontes.values()}:
            pendencias.append({"tipo": "decisao_sem_trecho", "trechoId": tid})
    for o in livro["decisoes"].get("orfas") or []:
        pendencias.append({"tipo": "orfa", "trechoId": str(o.get("trechoId") or ""),
                           "textoAntigo": str(o.get("textoAntigo") or "")})
    escolhidos.sort(key=lambda e: (e["ordem"] is None, e["ordem"] if e["ordem"] is not None else 0,
                                   e["arquivo"], e["in"]))
    por_classe = {c: sum(1 for f in fora if f["classe"] == c) for c in CLASSES}
    cap = loc["captura"] or {}
    return {
        "schema": SCHEMA, "tipo": "gabarito_fala_auto", "geradoEm": _agora(),
        "captura": {"pasta": _caminho(loc["raiz"]), "capturadoEm": cap.get("capturadoEm", ""),
                    "sha256Livro": _sha256(loc["livro"]) if loc["livro"] else "",
                    "lotes": [l["nome"] for l in loc["lotes"]]},
        "coordenadas": "tempo da fonte, em segundos (ids mudam com outra transcrição)",
        "tolMeioS": M.TOL_MEIO_S,
        "fontes": fontes, "trechos": trechos, "revisados": revisados,
        "fora": fora, "pausasCortadas": pausas_cortadas, "retakes": retakes,
        "favoritosSemGrupo": favoritos, "escolhidos": escolhidos,
        "lixoContestado": lixo_contestado, "pendencias": pendencias,
        "resumo": {"trechos": len(trechos), "revisados": len(revisados), "fora": len(fora),
                   "porClasse": por_classe, "pausasCortadas": len(pausas_cortadas),
                   "escolhidos": len(escolhidos), "retakes": len(retakes),
                   "retakesConfirmados": sum(1 for r in retakes if r["confirmado"]),
                   "lixoContestado": len(lixo_contestado), "pendencias": len(pendencias)},
    }


def gabarito_manual_modelo(auto):
    """Esqueleto do `gabarito.json` (editável à mão; nunca sobrescrito)."""
    return {
        "schema": SCHEMA, "tipo": "gabarito_fala_manual",
        "captura": (auto.get("captura") or {}).get("pasta", ""),
        "leiaMe": ("Edite à mão. Fonte = nome do arquivo (ex.: C0001.MP4) ou caminho; tempos em segundos "
                   "da fonte. casos[].tipo: " + ", ".join(TIPOS_CASO) + ". Ver docs/qa/bench-fala/README.md."),
        "casos": [],
        "revisados": [],
        "correcoes": [],
        "notaQualitativa": {"antes": {"nota": None, "acertos": [], "erros": []},
                            "depois": {"nota": None, "acertos": [], "erros": []}},
    }


def _resolvedor_de_fonte(auto):
    por_arquivo = {}
    for fonte, f in (auto.get("fontes") or {}).items():
        for chave in (str(f.get("arquivo") or "").casefold(),
                      os.path.splitext(str(f.get("arquivo") or ""))[0].casefold(),
                      str(f.get("src") or "").casefold()):
            if chave:
                por_arquivo.setdefault(chave, set()).add(fonte)

    def resolver(item):
        v = str((item or {}).get("fonte") or (item or {}).get("arquivo") or "")
        if not v:
            return ""
        if "/" in v or "\\" in v:
            return _fonte(v)
        achados = por_arquivo.get(v.casefold()) or set()
        return sorted(achados)[0] if len(achados) == 1 else _fonte(v)
    return resolver


def _intervalo_manual(item, resolver):
    ini = item.get("in", item.get("inicio"))
    fim = item.get("out", item.get("fim", ini))
    return {"fonte": resolver(item), "arquivo": str(item.get("arquivo") or _arquivo(item.get("fonte"))),
            "in": M.num(ini), "out": M.num(fim)}


def _palavra_manual(item, resolver, classe_padrao):
    a = M.num(item.get("start", item.get("inicio", item.get("meio"))))
    b = M.num(item.get("end", item.get("fim", a)), a)
    return {"fonte": resolver(item), "arquivo": str(item.get("arquivo") or ""), "start": a, "end": b,
            "meio": (a + b) / 2.0, "word": str(item.get("word") or ""),
            "classe": str(item.get("classe") or classe_padrao), "classeAuto": False, "origem": "manual"}


def gabarito_efetivo(auto, manual=None, tol=M.TOL_MEIO_S):
    """Junta o automático com o `gabarito.json` do dono: correções de classe,
    palavras que a tela não deixa marcar, retakes não detectados, versão
    errada, descarte errado e trechos revisados sem cortes."""
    manual = manual or {}
    resolver = _resolvedor_de_fonte(auto)
    fora = [dict(f) for f in auto.get("fora") or []]
    mantidas, intervalos_vicio, intervalos_mantidos, sintomas = [], [], [], []
    revisados = [dict(r) for r in auto.get("revisados") or []]
    lixo = [dict(l) for l in auto.get("lixoContestado") or []]
    retakes = [copy.deepcopy(r) for r in auto.get("retakes") or [] if r.get("confirmado")]
    avisos = []
    for c in manual.get("correcoes") or []:
        alvo = _palavra_manual(c, resolver, c.get("classe") or "edicao")
        k = -1
        for n, f in enumerate(fora):
            if f["fonte"] == alvo["fonte"] and abs(M.num(f.get("start")) - alvo["start"]) <= LIVRO.TOL_PALAVRA_S + 1e-9 \
                    and (not alvo["word"] or M.token(f.get("word")) == M.token(alvo["word"])):
                k = n
                break
        if c.get("remover"):
            if k >= 0:
                mantidas.append(fora.pop(k))
            else:
                avisos.append("correção sem palavra riscada correspondente: %s" % json.dumps(c, ensure_ascii=False))
        elif c.get("classe") in CLASSES:
            if k >= 0:
                fora[k]["classe"], fora[k]["classeAuto"] = c["classe"], False
            else:
                fora.append(alvo)
        else:
            avisos.append("correção sem classe válida: %s" % json.dumps(c, ensure_ascii=False))
    for r in manual.get("revisados") or []:
        revisados.append(_intervalo_manual(r, resolver))
    for caso in manual.get("casos") or []:
        tipo = str(caso.get("tipo") or "")
        if tipo not in TIPOS_CASO:
            avisos.append("caso com tipo desconhecido: %s" % tipo)
            continue
        if tipo == "sintoma":
            sintomas.append(caso)
        elif tipo == "vicio_nao_pego":
            for p in caso.get("palavras") or []:
                fora.append(_palavra_manual(p, resolver, p.get("classe") or "vicio"))
            if caso.get("inicio") is not None or caso.get("in") is not None:
                iv = _intervalo_manual(caso, resolver)
                iv["classe"] = str(caso.get("classe") or "vicio")
                intervalos_vicio.append(iv)
        elif tipo == "vicio_falso":
            for p in caso.get("palavras") or []:
                mantidas.append(_palavra_manual(p, resolver, "conteudo"))
            if caso.get("inicio") is not None or caso.get("in") is not None:
                intervalos_mantidos.append(_intervalo_manual(caso, resolver))
        elif tipo in ("retake_nao_detectado", "versao_errada"):
            membros = [_intervalo_manual(m, resolver) for m in caso.get("membros") or []]
            melhor = _intervalo_manual(caso["melhor"], resolver) if caso.get("melhor") else None
            if tipo == "versao_errada" and melhor is not None:
                achou = False
                for g in [copy.deepcopy(r) for r in auto.get("retakes") or []]:
                    if any(M.sobrepoe(melhor, m) for m in g["membros"]) or any(
                            M.sobrepoe(a, b) for a in membros for b in g["membros"]):
                        retakes = [r for r in retakes if r.get("grupo") != g.get("grupo")]
                        g["melhor"], g["confirmado"] = melhor, True
                        for m in membros:
                            if not any(M.sobrepoe(m, x) for x in g["membros"]):
                                g["membros"].append(m)
                        retakes.append(g)
                        achou = True
                        break
                if achou:
                    continue
            if len(membros) >= 2:
                retakes.append({"grupo": "manual#%d" % len(retakes), "membros": membros,
                                "melhor": melhor, "confirmado": True, "origem": tipo})
            else:
                avisos.append("%s com menos de 2 membros" % tipo)
        elif tipo == "descarte_errado":
            iv = _intervalo_manual(caso, resolver)
            iv["motivos"] = ["mensagem"]
            lixo.append(iv)
        elif tipo == "revisado_sem_cortes":
            revisados.append(_intervalo_manual(caso, resolver))
    return {"fora": fora, "mantidas": mantidas, "revisados": revisados, "retakes": retakes,
            "escolhidos": [dict(e) for e in auto.get("escolhidos") or []],
            "lixoContestado": lixo, "intervalosVicio": intervalos_vicio,
            "intervalosMantidos": intervalos_mantidos, "sintomas": sintomas,
            "nota": manual.get("notaQualitativa") or {}, "avisos": avisos,
            "fontes": auto.get("fontes") or {}, "tolMeioS": tol}


# ------------------------------------------------------------- para-rotular
def _grupos_de_familias(auto, familias):
    """Famílias de repetição dadas à mão (ex.: as da auditoria, que atravessam
    arquivos) viram grupos da amostra; cada membro pega a pilha do trecho que
    ele cobre. Formato: `[{"membros": [{"arquivo", "in", "out"}], "nota"?,
    "extra"?}]` — sem texto de fala."""
    resolver = _resolvedor_de_fonte(auto)
    trechos = auto.get("trechos") or []
    out = []
    for fam in familias or []:
        membros = []
        for m in fam.get("membros") or []:
            iv = _intervalo_manual(m, resolver)
            k = M.melhor_intervalo(iv, trechos)
            if k >= 0:
                membros.append(dict(trechos[k], **{"in": iv["in"], "out": iv["out"]})
                               if m.get("parcial") else trechos[k])
            else:
                membros.append(dict(iv, pilhaMotor="?", trechoIdAntes=""))
        if membros:
            out.append({"grupo": "familia#%d" % len(out), "membros": membros,
                        "nota": str(fam.get("nota") or ""), "extra": bool(fam.get("extra"))})
    return out


def amostra_para_rotular(auto, n_grupos=5, n_ouro=15, n_lixo=5, familias=None):
    """Amostra mínima para o dono: grupos de repetição (as famílias dadas à
    mão primeiro, depois os grupos do motor com ≥ 2 versões), ouro espalhado
    pelos arquivos (um por arquivo em rodízio, pela ordem no tempo) e o lixo
    mais longo, até 2 por arquivo (é onde mora o falso descarte). Só arquivo e
    minuto — sem texto."""
    trechos = [t for t in auto.get("trechos") or [] if t.get("nPalavras")]
    todas = _grupos_de_familias(auto, familias)
    principais = [g for g in todas if not g["extra"]]
    for g in auto.get("retakes") or []:
        if len(g["membros"]) < 2:
            continue
        ids = {m["trechoIdAntes"] for m in g["membros"]}
        if any(ids <= {m["trechoIdAntes"] for m in f["membros"]} for f in todas):
            continue  # já coberto por uma família
        principais.append(g)
    grupos = principais[:n_grupos]
    extras = [g for g in todas if g["extra"]] + principais[n_grupos:]
    nos_grupos = {m["trechoIdAntes"] for g in grupos + extras for m in g["membros"]}
    por_arquivo = {}
    for t in sorted(trechos, key=lambda t: (t["arquivo"], t["in"])):
        if t["pilhaMotor"] == "ouro" and t["trechoIdAntes"] not in nos_grupos:
            por_arquivo.setdefault(t["arquivo"], []).append(t)
    ouro = []
    while len(ouro) < n_ouro and any(por_arquivo.values()):
        for arq in sorted(por_arquivo):
            if por_arquivo[arq] and len(ouro) < n_ouro:
                ouro.append(por_arquivo[arq].pop(0))
    ouro.sort(key=lambda t: (t["arquivo"], t["in"]))
    lixos = sorted([t for t in trechos if t["pilhaMotor"] == "lixo" and t["trechoIdAntes"] not in nos_grupos],
                   key=lambda t: (-(t["out"] - t["in"]), t["arquivo"], t["in"]))
    lixo, por_arq = [], {}
    for limite in (2, None):  # no máximo 2 por arquivo; completa se faltar
        for t in lixos:
            if len(lixo) < n_lixo and t not in lixo and (limite is None or por_arq.get(t["arquivo"], 0) < limite):
                lixo.append(t)
                por_arq[t["arquivo"]] = por_arq.get(t["arquivo"], 0) + 1
    lixo.sort(key=lambda t: (t["arquivo"], t["in"]))
    return {"grupos": grupos, "extras": extras, "ouro": ouro, "lixo": lixo}


def _linha_trecho(t):
    dur = ("%.1f" % (t["out"] - t["in"])).replace(".", ",")
    return "- [ ] **%s** %s → %s (%s s, pilha %s)" % (
        t["arquivo"], _mmss(t["in"]), _mmss(t["out"], para_cima=True), dur, t.get("pilhaMotor", "?"))


def texto_para_rotular(auto, amostra, titulo="", rotulo_lote="", minutos=35):
    linhas = [
        "# Para rotular: o gabarito do dono%s" % (" (" + titulo + ")" if titulo else ""),
        "",
        "Roteiro de uns %d minutos na aba **Takes › FALAS**. O que você marcar vira o gabarito da bancada: "
        "é contra ele que o motor novo vai ser medido. Não precisa ser perfeito, precisa ser o que você faria "
        "na edição de verdade." % minutos,
        "",
        "## Passo a passo",
        "",
        "1. Em **Takes › FALAS**, filtre %s." % ("«" + rotulo_lote + "»" if rotulo_lote else "o lote da bancada"),
        "2. Em cada trecho da lista abaixo, **clique nas palavras que você cortaria** (vício, muleta, "
        "repetição, começo que não deu certo, pedaço que você tiraria na edição).",
        "3. **Escolher** nos trechos que você usaria no filme, e ponha na ordem com ▲▼.",
        "4. Onde a mesma fala foi dita mais de uma vez, marque **★ na melhor versão**.",
        "5. O que a tela não deixa marcar (hesitação que não aparece escrita, duas pessoas falando, retake "
        "que está em outro arquivo, trecho bom que ficou no lixo) vai **por mensagem**: arquivo, minuto e o quê. "
        "Exemplos: «C0001 1:32 tem um \"éé\" antes da resposta» ou «C0002 0:11 está no lixo e é o melhor "
        "depoimento dessa pessoa».",
        "6. Diga **«terminei»**. Eu congelo tudo (hora + sha256), sem mexer no seu projeto.",
        "7. Dê uma **nota de 1 a 5** ao «antes» e diga o que a IA acertou e errou.",
        "",
        "Não precisa ouvir tudo: a amostra mínima está abaixo. Se sobrar tempo, siga para outros trechos.",
        "",
        "## Amostra mínima",
        "",
        "### %d grupos de repetição (marque ★ na melhor versão de cada um)" % len(amostra["grupos"]),
        "",
    ]
    if not amostra["grupos"]:
        linhas.append("- (o motor não formou grupos neste lote; mande por mensagem as repetições que achar)")

    def _grupo(n, g):
        arquivos = sorted({m["arquivo"] for m in g["membros"]})
        linhas.append("**Grupo %d** (%d %s%s)" % (
            n, len(g["membros"]), "versão" if len(g["membros"]) == 1 else "trechos",
            ", em %d arquivos" % len(arquivos) if len(arquivos) > 1 else ""))
        if g.get("nota"):
            linhas.append("")
            linhas.append("_%s_" % g["nota"])
        linhas.append("")
        linhas.extend(_linha_trecho(m) for m in g["membros"])
        linhas.append("")

    for n, g in enumerate(amostra["grupos"], 1):
        _grupo(n, g)
    linhas += ["### %d trechos do ouro, espalhados (risque, Escolha ou deixe)" % len(amostra["ouro"]), ""]
    linhas.extend(_linha_trecho(t) for t in amostra["ouro"])
    linhas += ["", "### %d trechos do lixo (algum deveria ter ficado?)" % len(amostra["lixo"]), ""]
    linhas.extend(_linha_trecho(t) for t in amostra["lixo"])
    if amostra.get("extras"):
        linhas += ["", "### Se sobrar tempo: mais %d grupos de repetição" % len(amostra["extras"]), ""]
        for n, g in enumerate(amostra["extras"], len(amostra["grupos"]) + 1):
            _grupo(n, g)
    r = auto.get("resumo") or {}
    linhas += ["", "## Para mim (agente)", "",
               "- Tempos em minuto:segundo da fonte. Pilha = a que o motor «antes» deu.",
               "- Lote com %d trechos; amostra = %d grupos, %d ouro, %d lixo (+ %d grupos opcionais)." % (
                   r.get("trechos", 0), len(amostra["grupos"]), len(amostra["ouro"]), len(amostra["lixo"]),
                   len(amostra.get("extras") or [])),
               "- Depois do «terminei»: `fala_bench.py congelar` → `fala_bench.py gabarito` → "
               "passar as mensagens do dono para `gabarito.json`.", ""]
    return "\n".join(linhas)


# ================================================================= comparar
def _tempo_da_corrente(p):
    cor = _ler_json(p) if p else None
    fala = ((cor or {}).get("tempos") or {}).get("fala") or {}
    try:
        a = datetime.fromisoformat(str(fala.get("inicio")))
        b = datetime.fromisoformat(str(fala.get("fim")))
    except (TypeError, ValueError):
        return None
    return max(0.0, (b - a).total_seconds())


def _tempo_dos_tempos(dir_lote):
    """`<lote>/analise_fala/tempos.json` (o pipeline grava ao terminar):
    `total_s` da rodada. Serve quando não há `corrente.json` (rodada avulsa,
    como a bancada «depois») nem `motor.tempo_s` no manifesto."""
    doc = _ler_json(os.path.join(dir_lote, "analise_fala", "tempos.json")) if dir_lote else None
    try:
        total = (doc or {}).get("total_s")
        return None if total is None else max(0.0, float(total))
    except (TypeError, ValueError):
        return None


def _classe_do_motor(w):
    tipo = str(w.get("vicio_tipo") or "")
    if tipo in VICIO_TIPO_PARA_CLASSE:
        return VICIO_TIPO_PARA_CLASSE[tipo]
    if w.get("marcador"):
        return "marcador"
    return "vicio"


def carregar_celula(pasta):
    """O que o motor de uma célula entregou, em tempo da fonte: palavras (com o
    corte automático), takes/unidades (pilha, grupo, papel), transcrições
    (para as palavras perdidas), tempo e custo."""
    loc = localizar_captura(pasta)
    if not loc["lotes"]:
        raise ErroBancada("nenhum %s em %s" % (MANIFESTO_FALA, pasta))
    livro = LIVRO._normalizar(_ler_json(loc["livro"]) if loc["livro"] else None)
    melhores = _ler_json(loc["melhores"]) if loc["melhores"] else None
    palavras, takes, unidades, transcritas = [], [], [], []
    falantes, tempo, custo = set(), 0.0, 0.0
    tem_tempo = tem_custo = False
    for info in loc["lotes"]:
        lote = carregar_lote(info, livro)
        man = lote["man"]
        desloc_por_audio, fonte_por_audio = {}, {}
        for kt, (t, tid) in enumerate(zip(lote["takes"], lote["ids"])):
            original = _original_do_take(t, lote["originais"])
            fonte = _fonte(original)
            aid = str(t.get("audio_id") or t.get("src") or "")
            fonte_por_audio.setdefault(aid, fonte)
            ini = M.num(t.get("in"))
            desloc_por_audio.setdefault(aid, ini - M.num(t.get("preview_in"), ini))
            score = None
            for chave in ("ia", "heuristica"):
                nota = ((melhores or {}).get(chave) or {}).get(tid)
                if isinstance(nota, dict) and nota.get("score") is not None:
                    score = M.num(nota.get("score"))
                    break
            if score is None and t.get("score") is not None:
                score = M.num(t.get("score"))
            var = t.get("variante") if isinstance(t.get("variante"), dict) else {}
            grupo = t.get("grupo") if t.get("grupo") is not None else var.get("grupo")
            takes.append({"fonte": fonte, "arquivo": _arquivo(original), "in": ini,
                          "out": M.num(t.get("out"), ini), "pilha": str(t.get("pilha") or "duvida"),
                          "grupo": None if grupo is None else "%s#%s" % (info["nome"], grupo),
                          "trechoId": tid, "score": score,
                          "vencedora": bool(var.get("escolhida")) or t.get("motivo_pilha") == "vencedora"})
            if t.get("falante"):
                falantes.add(str(t.get("falante")))
            ps = [w for w in (t.get("palavras") or []) if isinstance(w, dict)]
            for k, w in enumerate(ps):
                a = M.num(w.get("start"))
                b = M.num(w.get("end"), a)
                corte = bool(w.get("vicio") or w.get("fora"))
                palavras.append({"fonte": fonte, "start": a, "end": b, "word": str(w.get("word") or ""),
                                 "corte": corte, "marcador": bool(w.get("marcador")),
                                 "classe": _classe_do_motor(w) if (corte or w.get("marcador")) else "",
                                 "take": (info["nome"], kt), "pos": k})
            for u in t.get("unidades") or []:
                if isinstance(u, dict) and u.get("grupo_variante") is not None:
                    unidades.append({"fonte": fonte, "in": M.num(u.get("in")), "out": M.num(u.get("out")),
                                     "grupo": "%s#u%s" % (info["nome"], u.get("grupo_variante")),
                                     "vencedora": u.get("papel") == "escolhida"})
        for f in (man.get("falantes") or []):
            falantes.add(str(f.get("id") if isinstance(f, dict) else f))
        if info.get("transcripts"):
            for f in sorted(os.listdir(info["transcripts"])):
                if not f.endswith(".transcript.json"):
                    continue
                aid = f[:-len(".transcript.json")]
                tr = _ler_json(os.path.join(info["transcripts"], f)) or {}
                fonte = fonte_por_audio.get(aid) or _fonte((lote["originais"] or {}).get(aid) or aid)
                d = desloc_por_audio.get(aid, 0.0)
                for s in tr.get("segmentos") or []:
                    for w in (s or {}).get("words") or []:
                        if isinstance(w, dict) and w.get("start") is not None:
                            a = M.num(w.get("start")) + d
                            transcritas.append({"fonte": fonte, "start": a,
                                                "end": M.num(w.get("end"), a - d) + d,
                                                "word": str(w.get("word") or "")})
        t_lote = _tempo_da_corrente(info.get("corrente"))
        motor = man.get("motor") if isinstance(man.get("motor"), dict) else {}
        if t_lote is None and motor.get("tempo_s") is not None:
            t_lote = M.num(motor.get("tempo_s"))
        if t_lote is None:
            t_lote = _tempo_dos_tempos(info.get("dir"))
        if t_lote is not None:
            tempo += t_lote
            tem_tempo = True
        c = (man.get("custo") or {}).get("usd") if isinstance(man.get("custo"), dict) else motor.get("custo_usd")
        if c is not None:
            custo += M.num(c)
            tem_custo = True
    # a ordem das palavras dentro de cada take é a do manifesto
    return {"pasta": _caminho(os.path.abspath(pasta)), "palavras": palavras, "takes": takes,
            "unidades": unidades, "transcritas": transcritas, "falantes": sorted(falantes),
            "tempo_s": tempo if tem_tempo else None, "custo_usd": custo if tem_custo else None,
            "tem_melhores": melhores is not None}


def _cortes_em_silencio(palavras):
    """Fração dos trechos cortados pelo motor cujas DUAS pontas caem em
    silêncio (vão ≥ 0,08 s até a palavra mantida vizinha, ou ponta do take)."""
    por_take = {}
    for p in palavras:
        por_take.setdefault(p["take"], []).append(p)
    total = bons = 0
    for lista in por_take.values():
        lista.sort(key=lambda p: p["pos"])
        k = 0
        while k < len(lista):
            if not lista[k]["corte"]:
                k += 1
                continue
            j = k
            while j + 1 < len(lista) and lista[j + 1]["corte"]:
                j += 1
            antes = k == 0 or (lista[k]["start"] - lista[k - 1]["end"]) >= FOLGA_SILENCIO_S - 1e-9
            depois = j == len(lista) - 1 or (lista[j + 1]["start"] - lista[j]["end"]) >= FOLGA_SILENCIO_S - 1e-9
            total += 1
            bons += 1 if (antes and depois) else 0
            k = j + 1
    return M.razao(bons, total), total


def _palavras_perdidas(celula, tol):
    """Palavras da transcrição que não chegaram a nenhum take (mesma fonte,
    |Δ meio| ≤ tol, mesmo texto)."""
    if not celula["transcritas"]:
        return None
    _pares, sobra_o, _sp = M.casar(celula["transcritas"], celula["palavras"], tol, usar_texto=True)
    return len(sobra_o)


def _termos(palavras, termos):
    out = {}
    for termo in termos or ():
        alvo = M.token(termo)
        out[termo] = sum(1 for p in palavras if M.token(p.get("word")) == alvo)
    return out


def _avaliar_meta(nome, valor):
    if valor is None or nome not in METAS:
        return None
    op, alvo = METAS[nome]
    return valor >= alvo - 1e-12 if op == ">=" else valor <= alvo + 1e-12


def comparar_celula(gab, celula, tol=M.TOL_MEIO_S, termos=()):
    """Mede UMA célula contra o gabarito efetivo (ver `gabarito_efetivo`)."""
    zona = list(gab["revisados"])
    avisos = []
    # ---- vícios: só dentro dos trechos que o dono revisou (+ o que ele mandou por mensagem)
    zona_corte = zona + [{"fonte": f["fonte"], "in": M.num(f.get("start")), "out": M.num(f.get("end"))}
                         for f in gab["fora"] if f.get("origem") == "manual"]
    pred = [p for p in celula["palavras"] if p["corte"] and M.dentro(p, zona_corte, tol)]
    ouro = [f for f in gab["fora"] if M.dentro(f, zona_corte)]
    if not zona:
        avisos.append("gabarito sem trecho revisado: precisão/recall do corte ficam indefinidos")
        corte = M.prf(0, 0, 0)
        corte.update({"pares": [], "sobra_ouro": [], "sobra_pred": []})
        por_classe = {c: M.prf(0, 0, 0) for c in CLASSES}
    else:
        corte = M.prf_casamento(ouro, pred, tol, classes_recall=CLASSES_AUTOCORTE)
        por_classe = M.prf_por_classe(ouro, pred, CLASSES, tol)
    perigosos = [pred[j] for j in corte["sobra_pred"]]
    perigosos_explicitos = 0
    if gab["mantidas"]:
        _pares, sem_corte, _sp = M.casar(gab["mantidas"], [p for p in celula["palavras"] if p["corte"]], tol)
        perigosos_explicitos = len(gab["mantidas"]) - len(sem_corte)
    silencio, n_trechos_cortados = _cortes_em_silencio(celula["palavras"])
    # ---- vícios invisíveis na transcrição «antes» (mensagens do dono)
    visiveis = marcados = 0
    for iv in gab["intervalosVicio"]:
        dentro = [p for p in celula["palavras"] if p["fonte"] == iv["fonte"]
                  and M.num(iv["in"]) - tol <= M.meio(p) <= M.num(iv["out"]) + tol]
        visiveis += 1 if dentro else 0
        marcados += 1 if any(p["corte"] or p["marcador"] for p in dentro) else 0
    # ---- retakes
    grupos_ouro = [g["membros"] for g in gab["retakes"]]
    zona_retake = zona + [m for g in grupos_ouro for m in g]
    itens = celula["unidades"] or celula["takes"]
    pred_grupos = {}
    for it in itens:
        if it.get("grupo") is not None and any(M.sobrepoe(it, z) for z in zona_retake):
            pred_grupos.setdefault(it["grupo"], []).append(it)
    if grupos_ouro:
        ids_o, ids_p = M.grupos_em_ids(grupos_ouro, list(pred_grupos.values()))
        retakes = M.f1_pares(ids_o, ids_p)
    else:
        retakes = M.prf(0, 0, 0)
        avisos.append("gabarito sem retake confirmado: F1 de pares indefinido")
    acertos = avaliados = 0
    detalhes_melhor = []
    for g in gab["retakes"]:
        if not g.get("melhor"):
            continue
        avaliados += 1
        tocados = [it for it in itens if any(M.sobrepoe(it, m) for m in g["membros"])]
        venc = [it for it in tocados if it.get("vencedora")]
        if not venc:
            ouros = [it for it in tocados if it.get("pilha") == "ouro"]
            venc = ouros if len(ouros) == 1 else []
        ok = bool(venc) and any(M.sobrepoe(v, g["melhor"]) for v in venc)
        acertos += 1 if ok else 0
        detalhes_melhor.append({"grupo": g.get("grupo"), "acertou": ok, "vencedoras": len(venc)})
    # ---- ranking dos melhores contra os escolhidos
    escolhidos = gab["escolhidos"]

    def _ids_ranking(lista):
        out, vistos = [], set()
        for k, t in enumerate(lista):
            e = M.melhor_intervalo(t, escolhidos)
            chave = e if e >= 0 else ("t", k)
            if chave not in vistos:
                vistos.add(chave)
                out.append(chave)
        return out

    rel = set(range(len(escolhidos)))
    base = sorted([t for t in celula["takes"] if t["pilha"] == "ouro"], key=lambda t: (t["arquivo"], t["in"]))
    com_score = [t for t in celula["takes"] if t.get("score") is not None]
    ranking = None
    if escolhidos:
        def _medir(lista):
            ids = _ids_ranking(lista)
            return {"r_precision": M.r_precision(ids, rel), "p_at_5": M.precisao_em_k(ids, rel, 5),
                    "p_at_10": M.precisao_em_k(ids, rel, 10), "ndcg_at_10": M.ndcg(ids, rel, 10),
                    "itens": len(lista)}
        ranking = {"base_ouro_cronologico": _medir(base)}
        if com_score:
            ranking["motor"] = _medir(sorted(com_score, key=lambda t: (-t["score"], t["arquivo"], t["in"])))
    else:
        avisos.append("gabarito sem escolhidos: ranking não medido")
    # ---- lixo contestado que continua no lixo
    lixo_ainda = 0
    for iv in gab["lixoContestado"]:
        k = M.melhor_intervalo(iv, celula["takes"])
        if k >= 0 and celula["takes"][k]["pilha"] == "lixo":
            lixo_ainda += 1
    perdidas = _palavras_perdidas(celula, tol)
    out = {
        "corte": {k: corte[k] for k in ("tp", "fp", "fn", "precisao", "recall", "f1")},
        "corte_por_classe": {c: {k: v for k, v in por_classe[c].items()} for c in CLASSES},
        "cortes_motor_na_zona": len(pred), "riscadas_na_zona": len(ouro),
        "perigosos": len(perigosos), "perigosos_por_100": (100.0 * len(perigosos) / len(pred)) if pred else None,
        "perigosos_explicitos": perigosos_explicitos,
        "cortes_em_silencio": silencio, "trechos_cortados": n_trechos_cortados,
        "vicios_invisiveis": {"total": len(gab["intervalosVicio"]), "motor_enxerga": visiveis,
                              "motor_marca": marcados},
        "retakes": {k: retakes[k] for k in ("tp", "fp", "fn", "precisao", "recall", "f1")},
        "melhor_versao": M.razao(acertos, avaliados), "melhor_versao_detalhe": detalhes_melhor,
        "ranking": ranking,
        "lixo_contestado": lixo_ainda, "lixo_contestado_total": len(gab["lixoContestado"]),
        "palavras_perdidas": perdidas,
        "falantes": len(celula["falantes"]),
        "termos": _termos(celula["transcritas"] or celula["palavras"], termos),
        "tempo_s": celula["tempo_s"], "custo_usd": celula["custo_usd"],
        "avisos": avisos,
    }
    valores = {"corte_precisao": out["corte"]["precisao"], "corte_recall": out["corte"]["recall"],
               "perigosos_por_100": out["perigosos_por_100"], "cortes_em_silencio": silencio,
               "retakes_f1": out["retakes"]["f1"], "melhor_versao": out["melhor_versao"],
               "lixo_contestado": lixo_ainda if gab["lixoContestado"] else None,
               "palavras_perdidas": perdidas, "tempo_s": celula["tempo_s"], "custo_usd": celula["custo_usd"]}
    out["metas"] = {k: {"valor": v, "meta": "%s %s" % METAS[k], "passou": _avaliar_meta(k, v)}
                    for k, v in valores.items()}
    return out


def _fmt(v, pct=False):
    if v is None:
        return "–"
    if isinstance(v, bool):
        return "sim" if v else "não"
    if pct:
        return ("%.1f %%" % (100.0 * v)).replace(".", ",")
    if isinstance(v, float):
        return ("%.2f" % v).replace(".", ",")
    return str(v)


def tabela_md(resultado):
    celulas = resultado["celulas"]
    nomes = list(celulas)
    linhas = ["| métrica | meta | " + " | ".join(nomes) + " |",
              "|---|---|" + "---|" * len(nomes)]
    PCT = {"corte_precisao", "corte_recall", "cortes_em_silencio", "retakes_f1", "melhor_versao"}
    for chave, (op, alvo) in METAS.items():
        cel = []
        for n in nomes:
            m = celulas[n]["metas"].get(chave) or {}
            marca = {True: " ✔", False: " ✘"}.get(m.get("passou"), "")
            cel.append(_fmt(m.get("valor"), chave in PCT) + marca)
        linhas.append("| %s | %s %s | %s |" % (chave, op, _fmt(alvo, chave in PCT), " | ".join(cel)))
    return "\n".join(linhas)


def comparar(pasta_gabarito, celulas, saida="", tol=M.TOL_MEIO_S, termos=()):
    auto = _ler_json(os.path.join(pasta_gabarito, "gabarito.auto.json"))
    if not isinstance(auto, dict):
        raise ErroBancada("sem gabarito.auto.json em %s (rode `gabarito` antes)" % pasta_gabarito)
    manual = _ler_json(os.path.join(pasta_gabarito, "gabarito.json")) or {}
    gab = gabarito_efetivo(auto, manual, tol)
    resultado = {"schema": SCHEMA, "tipo": "resultado_bancada_fala", "geradoEm": _agora(),
                 "gabarito": _caminho(os.path.abspath(pasta_gabarito)), "tolMeioS": tol,
                 "avisosGabarito": gab["avisos"], "nota": gab["nota"], "celulas": {}}
    for nome, pasta in celulas:
        resultado["celulas"][nome] = comparar_celula(gab, carregar_celula(pasta), tol, termos)
        resultado["celulas"][nome]["pasta"] = _caminho(os.path.abspath(pasta))
    if saida:
        _gravar_json(os.path.join(saida, "resultado.json"), resultado)
        with open(os.path.join(saida, "resultado.md"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write("# Bancada da fala — resultado\n\n" + tabela_md(resultado) + "\n")
    return resultado


# ====================================================================== asr
CELULAS_ASR = {
    "whisperx-gpu-fp16": {"motor": "whisperx", "device": "cuda", "compute": "float16"},
    "whisperx-gpu-int8f16": {"motor": "whisperx", "device": "cuda", "compute": "int8_float16"},
    "whisperx-cpu-int8": {"motor": "whisperx", "device": "cpu", "compute": "int8"},
    "eleven-v2": {"motor": "eleven", "modelo": "scribe_v2", "nuvem": True},
}


def _motor_whisperx(wavs, cfg, keyterms, modelo="large-v3"):
    """WhisperX com device/compute da célula; mesmo formato de transcrição do
    pipeline (`segmentos[].words[]`). Carrega o modelo uma vez por célula e
    libera a VRAM no fim."""
    try:
        import torch  # noqa: F401  (o cuBLAS do torch\\lib precisa vir antes do ctranslate2)
        import whisperx
    except Exception as exc:  # pragma: no cover - depende do .venv-narrativa
        raise MotorIndisponivel("WhisperX indisponível neste Python: %s" % exc)
    device, compute = cfg.get("device", "cpu"), cfg.get("compute", "int8")
    opcoes = {"initial_prompt": ", ".join(keyterms)} if keyterms else None
    kw = {"compute_type": compute, "language": "pt", "vad_method": "silero"}
    if opcoes:
        kw["asr_options"] = opcoes
    model = whisperx.load_model(modelo, device, **kw)
    align_model, meta = whisperx.load_align_model(language_code="pt", device=device)
    try:
        for aid, caminho in wavs:
            audio = whisperx.load_audio(caminho)
            res = model.transcribe(audio, batch_size=8, language="pt")
            res = whisperx.align(res["segments"], align_model, meta, audio, device, return_char_alignments=False)
            yield aid, {"fonte": "whisperx", "modelo": modelo, "segmentos": [
                {"start": round(s.get("start", 0), 3), "end": round(s.get("end", 0), 3),
                 "text": s.get("text", "").strip(),
                 "words": [{"word": w.get("word"), "start": round(w["start"], 3), "end": round(w["end"], 3),
                            "score": round(w.get("score", 0), 3)} for w in s.get("words", []) if "start" in w]}
                for s in res["segments"]]}, 0.0
    finally:
        del model, align_model
        try:
            import gc
            import torch
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass


def _motor_eleven(wavs, cfg, keyterms, modelo=""):
    """Eleven `scribe_v2` pelo módulo da F1a (`brain/narrativa/asr_eleven.py`):
    `parametros` → `transcrever_arquivo` → `para_transcript`, custo por
    `custo_usd` e a transcrição apagada na Eleven depois (retenção zero fora
    do plano empresarial). Sem o módulo ou sem chave, a célula falha com
    motivo claro — nada é enviado."""
    try:
        from brain.narrativa import asr_eleven as E
    except Exception as exc:
        raise MotorIndisponivel("asr_eleven.py indisponível (F1a): %s" % exc)
    for nome in ("obter_chave", "parametros", "transcrever_arquivo", "para_transcript", "custo_usd"):
        if not callable(getattr(E, nome, None)):
            raise MotorIndisponivel("asr_eleven.%s não existe (contrato da bancada)" % nome)
    chave = E.obter_chave()
    if not chave:
        raise MotorIndisponivel("sem ELEVENLABS_API_KEY (Ajustes › Chaves ou .env)")
    termos = list(keyterms or ())
    params = E.parametros(termos, idioma="pt", diarizar=True, eventos=True)
    for aid, caminho in wavs:
        bruto = E.transcrever_arquivo(caminho, chave=chave, params=params)
        tr = E.para_transcript(bruto)
        usd = E.custo_usd(M.num(tr.get("dur_s")) or _duracao_wav(caminho), termos)
        if callable(getattr(E, "apagar", None)) and tr.get("transcription_id"):
            E.apagar(tr["transcription_id"], chave=chave)
        yield aid, tr, usd


MOTORES_ASR = {"whisperx": _motor_whisperx, "eleven": _motor_eleven}


class AmostradorVram(object):
    """Pico de VRAM pelo `nvidia-smi` (o `vram_pico_mb` do torch não vê o
    ctranslate2). Sem `nvidia-smi`, fica None."""

    def __init__(self, intervalo_s=0.5, ler=None):
        self.intervalo_s = intervalo_s
        self.ler = ler or self._ler_nvidia_smi
        self.base = self.pico = None
        self._parar = threading.Event()
        self._fio = None

    @staticmethod
    def _ler_nvidia_smi():
        try:
            saida = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                                   capture_output=True, text=True, timeout=5,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            return max(float(x) for x in saida.stdout.split() if x.strip())
        except Exception:
            return None

    def _laco(self):
        while not self._parar.wait(self.intervalo_s):
            v = self.ler()
            if v is not None:
                self.pico = v if self.pico is None else max(self.pico, v)

    def __enter__(self):
        self.base = self.ler()
        self.pico = self.base
        self._fio = threading.Thread(target=self._laco, daemon=True)
        self._fio.start()
        return self

    def __exit__(self, *_):
        self._parar.set()
        self._fio.join(timeout=5)
        v = self.ler()
        if v is not None:
            self.pico = v if self.pico is None else max(self.pico, v)
        return False


def _duracao_wav(p):
    try:
        with wave.open(p, "rb") as w:
            return w.getnframes() / float(w.getframerate() or 1)
    except Exception:
        return 0.0


def rodar_asr(pasta_audio, saida, celulas, confirmo_gpu=False, consentimento_nuvem=False, keyterms=(),
              modelo_whisper="large-v3", motores=None, amostrar_vram=True, registrar_custo=None):
    """Roda cada célula de ASR sobre os WAVs (só leitura) e grava
    `<saida>/<célula>/transcripts/<id>.transcript.json` + `medicao.json`."""
    motores = dict(MOTORES_ASR, **(motores or {}))
    wavs = [(os.path.splitext(f)[0], os.path.join(pasta_audio, f))
            for f in sorted(os.listdir(pasta_audio)) if f.lower().endswith(".wav")]
    if not wavs:
        raise ErroBancada("nenhum .wav em %s" % pasta_audio)
    dur_total = sum(_duracao_wav(p) for _a, p in wavs)
    if _dentro_de(saida, pasta_audio):
        raise ErroBancada("a saída não pode ficar dentro da pasta de áudio")
    medicoes = {}
    for nome in celulas:
        cfg = CELULAS_ASR.get(nome)
        med = {"celula": nome, "iniciadoEm": _agora(), "arquivos": 0, "dur_audio_s": round(dur_total, 3),
               "tempo_s": None, "x_tempo_real": None, "vram_base_mb": None, "vram_pico_mb": None,
               "usd": 0.0, "erros": []}
        medicoes[nome] = med
        if cfg is None:
            med["erros"].append("célula desconhecida (conhecidas: %s)" % ", ".join(sorted(CELULAS_ASR)))
            continue
        med.update({k: v for k, v in cfg.items()})
        if cfg.get("device") == "cuda" and not confirmo_gpu:
            med["erros"].append("GPU só com --confirmo-gpu (o Premiere do dono pode estar usando a placa)")
            continue
        if cfg.get("nuvem") and not consentimento_nuvem:
            med["erros"].append("áudio para a nuvem só com --consentimento-nuvem (OK do dono)")
            continue
        destino = os.path.join(saida, nome, "transcripts")
        os.makedirs(destino, exist_ok=True)
        motor = motores.get(cfg["motor"])
        vram = AmostradorVram() if (amostrar_vram and cfg.get("device") == "cuda") else None
        t0 = time.time()
        try:
            if vram is not None:
                vram.__enter__()
            for aid, tr, usd in motor(wavs, cfg, keyterms, modelo_whisper if cfg["motor"] == "whisperx"
                                      else cfg.get("modelo", "")):
                _gravar_json(os.path.join(destino, aid + ".transcript.json"), tr)
                med["arquivos"] += 1
                med["usd"] += M.num(usd)
        except MotorIndisponivel as exc:
            med["erros"].append(str(exc))
        except Exception as exc:
            med["erros"].append("%s: %s" % (type(exc).__name__, exc))
        finally:
            if vram is not None:
                vram.__exit__(None, None, None)
                med["vram_base_mb"], med["vram_pico_mb"] = vram.base, vram.pico
        med["tempo_s"] = round(time.time() - t0, 3)
        if med["arquivos"] and med["tempo_s"] > 0:
            med["x_tempo_real"] = round(dur_total / med["tempo_s"], 3)
        if med["usd"] > 0:
            reg = registrar_custo
            if reg is None:
                from brain.util import custos
                reg = custos.registrar
            reg("bancada_fala", "%s/%s" % ("elevenlabs" if cfg["motor"] == "eleven" else cfg["motor"],
                                           cfg.get("modelo", modelo_whisper)),
                "usd", round(med["usd"], 6), detalhe={"celula": nome, "arquivos": med["arquivos"],
                                                      "dur_audio_s": med["dur_audio_s"]},
                estimado=True, projeto="bench-fala-" + nome)
        _gravar_json(os.path.join(saida, nome, "medicao.json"), med)
    return medicoes


# ============================================================= comparar-asr
def carregar_transcricoes(pasta):
    """`{id: transcript}` de uma pasta (célula com `transcripts/` ou a própria)."""
    sub = os.path.join(pasta, "transcripts")
    base = sub if os.path.isdir(sub) else pasta
    out = {}
    for f in sorted(os.listdir(base)):
        if f.endswith(".transcript.json"):
            tr = _ler_json(os.path.join(base, f))
            if isinstance(tr, dict):
                out[f[:-len(".transcript.json")]] = tr
    return out


def _palavras_da_transcricao(tr):
    return [w for s in (tr.get("segmentos") or []) for w in ((s or {}).get("words") or []) if isinstance(w, dict)]


def _texto_da_transcricao(tr):
    ws = _palavras_da_transcricao(tr)
    if ws:
        return " ".join(str(w.get("word") or "") for w in ws)
    return " ".join(str((s or {}).get("text") or "") for s in tr.get("segmentos") or [])


def _lacunas_com_voz(tr, vad, minimo=0.15):
    """Vãos entre palavras (e antes da 1ª / depois da última) que o VAD diz
    ter voz por ≥ `minimo` s: hesitação ou fala que o ASR não escreveu."""
    fala = [(M.num(a), M.num(b)) for a, b in ((vad or {}).get("fala") or []) if b is not None]
    if not fala:
        return 0, 0.0
    ws = sorted(((M.num(w.get("start")), M.num(w.get("end"), M.num(w.get("start"))))
                 for w in _palavras_da_transcricao(tr) if w.get("start") is not None))
    fim_audio = max(M.num((vad or {}).get("dur_s")), max(b for _a, b in fala))
    bordas, cursor = [], 0.0
    for a, b in ws:
        if a > cursor:
            bordas.append((cursor, a))
        cursor = max(cursor, b)
    if fim_audio > cursor:
        bordas.append((cursor, fim_audio))
    n, seg = 0, 0.0
    for a, b in bordas:
        voz = sum(max(0.0, min(b, fb) - max(a, fa)) for fa, fb in fala)
        if voz >= minimo - 1e-9:
            n += 1
            seg += voz
    return n, round(seg, 3)


def medir_transcricoes(trs, vads=None, termos=(), vicios=None, fonte_do_id=None, tol=M.TOL_MEIO_S):
    """Números de UMA célula de ASR. `vicios` = palavras/intervalos do
    gabarito em tempo da fonte; `fonte_do_id(id) -> (fonte, deslocamento)`."""
    palavras = com_tempo = muletas = eventos = lacunas = 0
    lacunas_s = 0.0
    todas = []
    for aid, tr in trs.items():
        ws = _palavras_da_transcricao(tr)
        palavras += len(ws)
        com_tempo += sum(1 for w in ws if w.get("start") is not None and w.get("end") is not None)
        muletas += sum(1 for w in ws if _cru(w.get("word")) in MULETAS_ASR
                       or (_reticencias(w.get("word")) and _cru(w.get("word")) == "é"))
        eventos += len(tr.get("eventos") or [])
        if vads and vads.get(aid):
            n, s = _lacunas_com_voz(tr, vads[aid])
            lacunas += n
            lacunas_s += s
        fonte, desloc = fonte_do_id(aid) if fonte_do_id else (aid, 0.0)
        for w in ws:
            if w.get("start") is not None:
                a = M.num(w.get("start")) + desloc
                todas.append({"fonte": fonte, "start": a, "end": M.num(w.get("end"), a - desloc) + desloc,
                              "word": str(w.get("word") or "")})
    out = {"arquivos": len(trs), "palavras": palavras,
           "com_tempo": M.razao(com_tempo, palavras),
           "muletas_por_100": (100.0 * muletas / palavras) if palavras else None,
           "eventos": eventos, "lacunas_com_voz": lacunas if vads else None,
           "lacunas_com_voz_s": round(lacunas_s, 3) if vads else None,
           "termos": _termos(todas, termos)}
    if vicios is not None:
        alvo = [f for f in vicios.get("fora") or [] if f.get("classe") in CLASSES_AUTOCORTE]
        _p, sobra, _sp = M.casar(alvo, todas, tol, usar_texto=False)
        vis_iv = sum(1 for iv in vicios.get("intervalosVicio") or []
                     if any(p["fonte"] == iv["fonte"] and M.num(iv["in"]) - tol <= M.meio(p) <= M.num(iv["out"]) + tol
                            for p in todas))
        total = len(alvo) + len(vicios.get("intervalosVicio") or [])
        out["vicios_visiveis"] = M.razao(len(alvo) - len(sobra) + vis_iv, total)
        out["vicios_do_gabarito"] = total
    return out


def comparar_asr(celulas, saida="", referencia="", pasta_vad="", pasta_gabarito="", termos=(), tol=M.TOL_MEIO_S):
    """Tabela das células de ASR: tempo, ×tempo real, VRAM, US$ (da
    `medicao.json`), palavras, % com tempo, muletas/100, eventos, lacunas com
    voz, termos, % dos vícios do gabarito visíveis e WER contra a referência."""
    trs = {nome: carregar_transcricoes(p) for nome, p in celulas}
    vads = None
    if pasta_vad:
        vads = {}
        for f in sorted(os.listdir(pasta_vad)):
            if f.endswith(".vad.json"):
                vads[f[:-len(".vad.json")]] = _ler_json(os.path.join(pasta_vad, f))
    vicios, fonte_do_id = None, None
    if pasta_gabarito:
        auto = _ler_json(os.path.join(pasta_gabarito, "gabarito.auto.json"))
        if isinstance(auto, dict):
            vicios = gabarito_efetivo(auto, _ler_json(os.path.join(pasta_gabarito, "gabarito.json")) or {}, tol)
            por_src = {str(f.get("src") or "").casefold(): fonte for fonte, f in (auto.get("fontes") or {}).items()}
            fonte_do_id = lambda aid: (por_src.get(str(aid).casefold(), _fonte(aid)), 0.0)  # noqa: E731
    ref = referencia or (celulas[0][0] if celulas else "")
    out = {"schema": SCHEMA, "tipo": "resultado_bancada_asr", "geradoEm": _agora(), "referencia": ref,
           "celulas": {}}
    for nome, pasta in celulas:
        med = _ler_json(os.path.join(pasta, "medicao.json")) or {}
        linha = {k: med.get(k) for k in ("tempo_s", "x_tempo_real", "vram_pico_mb", "usd", "erros")}
        linha.update(medir_transcricoes(trs[nome], vads, termos, vicios, fonte_do_id, tol))
        if nome != ref and ref in trs:
            erros = n_ref = 0
            for aid, tr_ref in trs[ref].items():
                w = M.wer(_texto_da_transcricao(tr_ref), _texto_da_transcricao(trs[nome].get(aid) or {}))
                erros += w["erros"]
                n_ref += w["n_ref"]
            linha["wer_vs_referencia"] = M.razao(erros, n_ref)
        else:
            linha["wer_vs_referencia"] = None
        out["celulas"][nome] = linha
    if saida:
        _gravar_json(os.path.join(saida, "resultado-asr.json"), out)
    return out


# ====================================================================== CLI
def _celulas_arg(valores):
    out = []
    for v in valores or []:
        if "=" not in v:
            raise ErroBancada("célula no formato nome=pasta: %s" % v)
        nome, pasta = v.split("=", 1)
        out.append((nome.strip(), pasta.strip()))
    return out


def _lista(v):
    return [x.strip() for x in str(v or "").replace(";", ",").split(",") if x.strip()]


def main(argv=None):
    ap = argparse.ArgumentParser(description="Bancada da fala (antes × depois).")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("congelar", help="copia só JSON do projeto (só leitura) e confere sha256")
    c.add_argument("--livro", default="", help="pasta de trabalho do projeto (_decupar/<id>)")
    c.add_argument("--lote", action="append", default=[], help="pasta do lote (_decupar/lotes/<lote>)")
    c.add_argument("--saida", required=True)
    c.add_argument("--rotulo", default="")
    g = sub.add_parser("gabarito", help="gabarito.auto.json das cópias + gabarito.json editável")
    g.add_argument("--captura", required=True)
    g.add_argument("--saida", default="", help="onde gravar (padrão: a própria captura)")
    g.add_argument("--para-rotular", default="", help="grava o roteiro do dono neste .md")
    g.add_argument("--titulo", default="")
    g.add_argument("--rotulo-lote", default="")
    g.add_argument("--familias", default="", help="JSON com famílias de repetição dadas à mão (fora do git)")
    k = sub.add_parser("comparar", help="mede células contra o gabarito")
    k.add_argument("--gabarito", required=True)
    k.add_argument("--celula", action="append", default=[], help="nome=pasta congelada (repetível)")
    k.add_argument("--saida", default="")
    k.add_argument("--tol", type=float, default=M.TOL_MEIO_S)
    k.add_argument("--termos", default="")
    a = sub.add_parser("asr", help="roda motores de ASR sobre WAVs (bancada de ASR)")
    a.add_argument("--audio", required=True)
    a.add_argument("--saida", required=True)
    a.add_argument("--celulas", default="whisperx-gpu-fp16,whisperx-gpu-int8f16,eleven-v2")
    a.add_argument("--keyterms", default="")
    a.add_argument("--modelo", default="large-v3")
    a.add_argument("--confirmo-gpu", action="store_true")
    a.add_argument("--consentimento-nuvem", action="store_true")
    r = sub.add_parser("comparar-asr", help="compara pastas de transcrições")
    r.add_argument("--celula", action="append", default=[], help="nome=pasta (repetível)")
    r.add_argument("--referencia", default="")
    r.add_argument("--vad", default="")
    r.add_argument("--gabarito", default="")
    r.add_argument("--termos", default="")
    r.add_argument("--tol", type=float, default=M.TOL_MEIO_S)
    r.add_argument("--saida", default="")
    args = ap.parse_args(argv)
    try:  # console do Windows em cp1252 não imprime ✔/✘ nem «»
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    try:
        if args.cmd == "congelar":
            cap = congelar(args.saida, args.livro, args.lote, args.rotulo)
            resumo = {"ok": True, "arquivos": cap["total"], "bytes": cap["bytes"], "saida": args.saida}
        elif args.cmd == "gabarito":
            destino = args.saida or args.captura
            auto = extrair_gabarito(args.captura)
            _gravar_json(os.path.join(destino, "gabarito.auto.json"), auto)
            manual = os.path.join(destino, "gabarito.json")
            criado = False
            if not os.path.exists(manual):
                _gravar_json(manual, gabarito_manual_modelo(auto))
                criado = True
            if args.para_rotular:
                familias = _ler_json(args.familias) if args.familias else None
                if args.familias and not isinstance(familias, list):
                    raise ErroBancada("--familias precisa ser uma lista JSON: %s" % args.familias)
                amostra = amostra_para_rotular(auto, familias=familias)
                with open(args.para_rotular, "w", encoding="utf-8", newline="\n") as fh:
                    fh.write(texto_para_rotular(auto, amostra, args.titulo, args.rotulo_lote))
            resumo = dict(auto["resumo"], ok=True, gabaritoManualCriado=criado)
        elif args.cmd == "comparar":
            res = comparar(args.gabarito, _celulas_arg(args.celula), args.saida, args.tol, _lista(args.termos))
            resumo = {"ok": True, "celulas": {n: {k: v["valor"] for k, v in c_["metas"].items()}
                                              for n, c_ in res["celulas"].items()}}
            print(tabela_md(res), flush=True)
        elif args.cmd == "asr":
            med = rodar_asr(args.audio, args.saida, _lista(args.celulas), args.confirmo_gpu,
                            args.consentimento_nuvem, _lista(args.keyterms), args.modelo)
            resumo = {"ok": all(not m["erros"] for m in med.values()),
                      "celulas": {n: {"arquivos": m["arquivos"], "tempo_s": m["tempo_s"], "erros": m["erros"]}
                                  for n, m in med.items()}}
        else:
            res = comparar_asr(_celulas_arg(args.celula), args.saida, args.referencia, args.vad,
                               args.gabarito, _lista(args.termos), args.tol)
            resumo = {"ok": True, "celulas": res["celulas"]}
    except ErroBancada as exc:
        print("RESUMO " + json.dumps({"ok": False, "erro": str(exc)}, ensure_ascii=False), flush=True)
        return 2
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0 if resumo.get("ok") else 2


if __name__ == "__main__":
    sys.exit(main())
