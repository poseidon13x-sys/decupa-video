# -*- coding: utf-8 -*-
"""Relink de acervo: a mídia mudou de lugar e o manifesto guarda o endereço antigo.

Caso real (30/07/2026): o HD dos originais era D: quando o acervo ACERVO LEGADO foi
construído e virou I: — 728 dos 732 originais "sumiram" e o clique no take dava
um erro enganoso ("importei mas não achei o item"). Cenários cobertos: letra de
HD trocada, pasta movida/renomeada no mesmo HD, mídia migrada pra outro HD,
arquivos espalhados em pastas diferentes.

Doutrina (a mesma do acervo legado, scripts/acervo_legado.py): DETECTAR é
automático, RELINK é manual — o editor aponta onde UM arquivo está agora (ou uma
pasta inteira), o motor deduz o resto, mostra a prévia e só grava com
confirmação. Homônimo sem vencedor claro fica `ambiguo` — nunca adivinha.

O caminho antigo é IDENTIDADE (overrides de curadoria, pools, seleção e acervos
derivados casam por ele), então todo remapeamento aplicado vira histórico em
`relinks` no manifesto: [{de, para, quando}]. É isso que deixa um override
gravado com o caminho velho continuar casando (ver `reclassificar.py`), sem
precisar reescrever a memória de todos os projetos que usam o acervo.

Dois gestos, uma prévia:
- exemplo (par antigo→novo): deduz a REGRA DE PREFIXO pelo maior sufixo comum de
  componentes e propaga a todos os caminhos offline com o mesmo prefixo antigo.
  Cobre letra de HD, pasta renomeada e HD trocado com árvore intacta.
- pasta: varre a pasta apontada, casa por stem normalizado (original × proxy
  separados) e desempata homônimos por sufixo de pastas do caminho histórico.
  Cobre material espalhado. Empate = ambiguo (o editor aponta o arquivo exato).

Só entra no plano alvo que EXISTE no disco; aplicar regrava manifesto + XML
juntos (padrão `biblioteca._publicar`), com backup `_anterior/` antes, e propaga
nos acervos DERIVADOS que referenciam este (eles congelam caminho em
`referencias[].orig`).

CLI (o painel chama via rodarPython; protocolo RESUMO {json} em uma linha):
  py -3.12 brain/acervo_relink.py --manifest M --status
  py -3.12 brain/acervo_relink.py --manifest M --exemplo ANTIGO NOVO [--aplicar]
  py -3.12 brain/acervo_relink.py --manifest M --pasta PASTA [--aplicar]
"""
import argparse
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from brain.formatos import EXTENSOES_VIDEO as VIDEO_EXTS


# ---------------------------------------------------------------- normalização
def _fmt(p):
    return str(p or "").replace("\\", "/")


def _canon(p):
    return _fmt(p).lower()


# Copiados de scripts/acervo_legado.py (o runtime não embarca scripts/ —
# o payload do instalador leva só brain/, então a doutrina mora aqui também).
def _norm_stem(nome):
    b = os.path.splitext(os.path.basename(str(nome)))[0].lower()
    return re.sub(r"[_-]?proxy$", "", b)


def _partes(p):
    return [x for x in _canon(p).split("/") if x]


def _sufixo_comum(a, b):
    """Quantos componentes finais de caminho os dois têm em comum (o nome conta
    1, casado por STEM normalizado). Nome diferente = 0, sem exceção."""
    pa, pb = _partes(a), _partes(b)
    if not pa or not pb or _norm_stem(pa[-1]) != _norm_stem(pb[-1]):
        return 0
    n = 1
    while n < len(pa) and n < len(pb) and pa[-1 - n] == pb[-1 - n]:
        n += 1
    return n


def _melhor_por_caminho(alvo, candidatos):
    """Entre homônimos, vence quem compartilha MAIS pastas com o caminho
    histórico. Empate no topo = sem vencedor claro -> None (vira `ambiguo`).
    Só o nome do arquivo em comum não é evidência de nada."""
    if not candidatos:
        return None
    marcados = sorted(((_sufixo_comum(alvo, c), c) for c in candidatos),
                      key=lambda x: (-x[0], x[1]))
    if len(marcados) > 1 and marcados[0][0] == marcados[1][0]:
        return None
    return marcados[0][1] if marcados[0][0] > 1 else None


def _eh_proxy(p):
    c = _canon(p)
    return ("_proxy." in c) or ("proxies" in c.split("/"))


# ------------------------------------------------------------ leitura do estado
def caminhos_de_midia(man):
    """Todos os caminhos de mídia que o manifesto referencia, na forma em que
    estão gravados (valores de `originais`/`proxies`, `proxy` por take/lixo,
    CHAVES de `resolucoes`/`orientacoes`, `orig` das ocorrências de assunto e
    `referencias[].orig` de derivado). -> {canon: forma_gravada} (1ª vence)."""
    out = {}

    def add(p):
        if p and _canon(p) not in out:
            out[_canon(p)] = str(p)

    for v in (man.get("originais") or {}).values():
        add(v)
    for v in (man.get("proxies") or {}).values():
        add(v)
    for chave in ("takes", "lixo"):
        for t in (man.get(chave) or []):
            if isinstance(t, dict):
                add(t.get("proxy"))
    for k in (man.get("resolucoes") or {}):
        add(k)
    for k in (man.get("orientacoes") or {}):
        add(k)
    assuntos = ((man.get("anotacoes") or {}).get("assuntos_nomeados") or {})
    for a in assuntos.values():
        for oc in ((a or {}).get("ocorrencias") or []):
            if isinstance(oc, dict):
                add(oc.get("orig"))
    for r in (man.get("referencias") or []):
        if isinstance(r, dict):
            add(r.get("orig"))
    return out


def offline_de(man, existe=os.path.exists):
    """Caminhos referenciados que NÃO existem no disco agora (únicos, na forma
    gravada). `existe` que estoura (drive fantasma) conta como offline."""
    fora = []
    for p in caminhos_de_midia(man).values():
        try:
            vivo = bool(existe(p))
        except OSError:
            vivo = False
        if not vivo:
            fora.append(p)
    return fora


def prefixo_comum(paths):
    """Maior prefixo de componentes comum a todos (comparação canônica), na
    forma do primeiro caminho. '' quando não há nada em comum."""
    if not paths:
        return ""
    listas = [_partes(p) for p in paths]
    n = 0
    while all(len(l) > n for l in listas) and len({l[n] for l in listas}) == 1:
        n += 1
    if not n:
        return ""
    s0 = _fmt(paths[0])
    pref = "/".join(s0.strip("/").split("/")[:n])
    # Devolve a barra inicial do caminho POSIX que o strip come (ver
    # regra_por_exemplo) — no Windows ("D:/...") não muda nada.
    return "/" + pref if s0.startswith("/") else pref


def status(man, existe=os.path.exists):
    origs = list((man.get("originais") or {}).values())
    profs = list((man.get("proxies") or {}).values())

    def vivos(lst):
        n = 0
        for p in lst:
            # proxy gravado como null (decupagem sem proxy pra este take) não é
            # caminho: contar como morto, sem estourar no os.path.exists(None)
            if not p:
                continue
            try:
                n += 1 if existe(p) else 0
            except OSError:
                pass
        return n

    fora = offline_de(man, existe)
    return {
        "originais_total": len(origs), "originais_vivos": vivos(origs),
        "proxies_total": len(profs), "proxies_vivos": vivos(profs),
        "offline": len(fora), "prefixo_offline": prefixo_comum(fora),
    }


# --------------------------------------------------------------------- planos
def regra_por_exemplo(antigo, novo):
    """Deduz (prefixo_antigo, prefixo_novo) do par apontado pelo editor: o maior
    sufixo comum de componentes é o que NÃO mudou; o que sobra de cada lado é o
    prefixo que trocou. Exige o mesmo nome de arquivo (por stem) — apontar outro
    arquivo não é evidência de nada. -> (pa, pn) em forma _fmt, sem barra final."""
    if _norm_stem(antigo) != _norm_stem(novo):
        raise ValueError("o arquivo apontado tem outro nome (%s ≠ %s) — aponte "
                         "o MESMO arquivo no lugar novo."
                         % (os.path.basename(str(antigo)), os.path.basename(str(novo))))
    n = _sufixo_comum(antigo, novo)
    sa, sn = _fmt(antigo), _fmt(novo)
    fa, fn = sa.strip("/").split("/"), sn.strip("/").split("/")
    if n >= len(fa) or n >= len(fn):
        # o caminho inteiro coincide de um dos lados: sem prefixo pra trocar
        raise ValueError("os dois caminhos são o mesmo lugar — nada pra religar.")
    pa, pn = "/".join(fa[:-n]), "/".join(fn[:-n])
    # Caminho POSIX absoluto começa com "/" e o strip acima come essa barra;
    # sem devolvê-la o prefixo nunca casa no Mac. Windows ("D:/...") não passa
    # por aqui — não começa com "/".
    if sa.startswith("/"):
        pa = "/" + pa
    if sn.startswith("/"):
        pn = "/" + pn
    return pa, pn


def plano_por_exemplo(man, antigo, novo, existe=os.path.exists):
    """Regra de prefixo propagada a todo caminho offline do manifesto.
    -> {pares, sem_candidato, ambiguos: [], fora_da_regra}"""
    try:
        if not existe(novo):
            raise ValueError("não achei o arquivo apontado (%s) — o HD está ligado?" % novo)
    except OSError:
        raise ValueError("não consegui ler o arquivo apontado (%s)." % novo)
    pa, pn = regra_por_exemplo(antigo, novo)
    ca = _canon(pa)
    pares, sem, fora = [], [], []
    for p in offline_de(man, existe):
        f = _fmt(p)
        c = _canon(p)
        if not (c == ca or c.startswith(ca + "/")):
            fora.append(p)
            continue
        cand = pn + f[len(pa):]
        try:
            vivo = bool(existe(cand))
        except OSError:
            vivo = False
        if vivo:
            pares.append({"de": p, "para": cand})
        else:
            sem.append({"de": p, "tentei": cand})
    return {"pares": pares, "sem_candidato": sem, "ambiguos": [],
            "fora_da_regra": fora}


def plano_por_pasta(man, pasta, existe=os.path.exists, walker=os.walk,
                    progresso=None):
    """Varre a pasta apontada e casa cada caminho offline por stem normalizado
    (original × proxy separados), desempatando homônimos pelo caminho histórico.
    Empate = ambiguo. -> {pares, sem_candidato, ambiguos, fora_da_regra: []}"""
    orig_por_stem, proxy_por_stem = {}, {}
    vistos = 0
    for dirpath, _dirs, files in walker(pasta):
        vistos += 1
        if progresso and vistos % 200 == 0:
            progresso("varrendo… %d pastas" % vistos)
        for f in files:
            if not f.lower().endswith(VIDEO_EXTS):
                continue
            p = os.path.join(dirpath, f)
            alvo = proxy_por_stem if _eh_proxy(p) else orig_por_stem
            alvo.setdefault(_norm_stem(f), []).append(_fmt(p))
    pares, sem, amb = [], [], []
    for p in offline_de(man, existe):
        stem = _norm_stem(p)
        cand = (proxy_por_stem if _eh_proxy(p) else orig_por_stem).get(stem, [])
        if not cand:
            sem.append({"de": p, "tentei": ""})
            continue
        if len(cand) == 1:
            pares.append({"de": p, "para": cand[0]})
            continue
        venc = _melhor_por_caminho(p, cand)
        if venc:
            pares.append({"de": p, "para": venc})
        else:
            amb.append({"de": p, "candidatos": sorted(cand)})
    return {"pares": pares, "sem_candidato": sem, "ambiguos": amb,
            "fora_da_regra": []}


# -------------------------------------------------------------------- aplicar
def _traducao(pares):
    return {_canon(x["de"]): str(x["para"]) for x in (pares or [])
            if x.get("de") and x.get("para")}


def remapear_manifesto(man, pares, existe=os.path.exists, quando=None):
    """Aplica os pares em TODAS as seções (valores E chaves), atualiza
    `midia_status` de quem voltou a ter original vivo e registra o histórico em
    `relinks`. Muta `man`. -> nº de valores trocados."""
    tr = _traducao(pares)
    if not tr:
        return 0
    trocas = [0]

    def um(v):
        novo = tr.get(_canon(v))
        if novo is not None and _fmt(v) != _fmt(novo):
            trocas[0] += 1
            return novo
        return v

    for chave in ("originais", "proxies"):
        mapa = man.get(chave)
        if isinstance(mapa, dict):
            for k in list(mapa):
                mapa[k] = um(mapa[k])
    for chave in ("resolucoes", "orientacoes"):
        mapa = man.get(chave)
        if isinstance(mapa, dict):
            novo = {}
            for k, v in mapa.items():
                nk = tr.get(_canon(k))
                if nk is not None and _fmt(nk) != _fmt(k):
                    trocas[0] += 1
                    novo[str(nk)] = v
                else:
                    novo[k] = v
            man[chave] = novo
    origs = man.get("originais") or {}
    for chave in ("takes", "lixo"):
        for t in (man.get(chave) or []):
            if not isinstance(t, dict):
                continue
            if t.get("proxy"):
                t["proxy"] = um(t["proxy"])
            # quem voltou a ter original vivo deixa de ser 'ausente'/'ambiguo'
            if "midia_status" in t:
                o = origs.get(t.get("src"))
                try:
                    if o and existe(o):
                        t["midia_status"] = "original"
                except OSError:
                    pass
    if man.get("originais_dir"):
        man["originais_dir"] = um(man["originais_dir"])
    assuntos = ((man.get("anotacoes") or {}).get("assuntos_nomeados") or {})
    for a in assuntos.values():
        for oc in ((a or {}).get("ocorrencias") or []):
            if isinstance(oc, dict) and oc.get("orig"):
                oc["orig"] = um(oc["orig"])
    for r in (man.get("referencias") or []):
        if isinstance(r, dict) and r.get("orig"):
            r["orig"] = um(r["orig"])
    ts = int(quando if quando is not None else time.time())
    hist = man.get("relinks")
    if not isinstance(hist, list):
        hist = man["relinks"] = []
    for par in pares:
        hist.append({"de": _fmt(par["de"]), "para": _fmt(par["para"]),
                     "quando": ts})
    return trocas[0]


def derivados_de(manifest_path):
    """Manifestos DERIVADOS (na mesma biblioteca) cujas `referencias[]` apontam
    pra este manifesto — eles congelam `orig` e quebrariam com o relink só na mãe."""
    alvo = _canon(os.path.abspath(manifest_path))
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(manifest_path)))
    achados = []
    try:
        subs = sorted(os.listdir(raiz))
    except OSError:
        return achados
    for sub in subs:
        pasta = os.path.join(raiz, sub)
        if not os.path.isdir(pasta) or sub == "_anterior":
            continue
        try:
            arquivos = os.listdir(pasta)
        except OSError:
            continue
        for f in arquivos:
            if not re.match(r"^ACERVO_.+_manifest\.json$", f, re.I):
                continue
            p = os.path.join(pasta, f)
            if _canon(os.path.abspath(p)) == alvo:
                continue
            try:
                with open(p, encoding="utf-8") as fh:
                    dados = json.load(fh)
            except (OSError, ValueError):
                continue
            refs = dados.get("referencias") or []
            if any(isinstance(r, dict) and
                   _canon(os.path.abspath(str(r.get("manifestoOrigem") or ""))) == alvo
                   for r in refs):
                achados.append(p)
    return achados


def _publicar_relinkado(manifest_path, man):
    """Backup `_anterior/` + manifesto e XML regravados JUNTOS (padrão da
    biblioteca: o XML é projeção do manifesto, nunca fica pra trás)."""
    from brain import biblioteca as BIB
    backup, backup_erro = BIB._guardar_anterior(manifest_path,
                                                os.path.dirname(manifest_path))
    nome = man.get("acervo_nome") or \
        re.sub(r"^ACERVO_(.+)_manifest\.json$", r"\1",
               os.path.basename(manifest_path), flags=re.I)
    xml_txt = BIB.gerar_xml_do_manifesto(man, nome)
    BIB._publicar(manifest_path, man, BIB._xml_irmao(manifest_path), xml_txt)
    return backup, backup_erro


def aplicar(manifest_path, pares, existe=os.path.exists, quando=None):
    """Aplica os pares no manifesto (com backup + XML) e propaga nos derivados.
    -> resumo {trocas, backup, derivados: [{manifesto, trocas}], vivos_depois}."""
    with open(manifest_path, encoding="utf-8") as fh:
        man = json.load(fh)
    trocas = remapear_manifesto(man, pares, existe=existe, quando=quando)
    backup, backup_erro = _publicar_relinkado(manifest_path, man)
    der_out = []
    for dp in derivados_de(manifest_path):
        try:
            with open(dp, encoding="utf-8") as fh:
                dman = json.load(fh)
            n = remapear_manifesto(dman, pares, existe=existe, quando=quando)
            if n:
                _publicar_relinkado(dp, dman)
            der_out.append({"manifesto": _fmt(dp), "trocas": n})
        except (OSError, ValueError) as e:
            der_out.append({"manifesto": _fmt(dp), "erro": str(e)})
    st = status(man, existe)
    return {"trocas": trocas, "backup": _fmt(backup), "backup_erro": backup_erro,
            "derivados": der_out, "status": st,
            "mapa": [{"de": _fmt(p["de"]), "para": _fmt(p["para"])} for p in pares]}


def migrar_memoria(memoria_path, pares):
    """Identidades gravadas na memória do projeto ABERTO: overrides de curadoria
    e pools do usuário guardam `orig` absoluto (é a chave de casamento do
    reclassificar e da seleção). Migra pelo mesmo mapa do relink, com escrita
    atômica + .bak (acervos._escrever — o mesmo escritor do resto da casa).
    Projetos NÃO abertos ficam cobertos pelo fallback `relinks` do
    reclassificar; a seleção da aba (localStorage) é o painel que migra."""
    tr = _traducao(pares)
    if not tr:
        return {"trocas": 0}
    try:
        with open(memoria_path, encoding="utf-8") as fh:
            mem = json.load(fh)
    except (OSError, ValueError):
        return {"trocas": 0, "erro": "não consegui ler a memória do projeto"}
    n = [0]

    def troca(o):
        if isinstance(o, dict) and o.get("orig"):
            novo = tr.get(_canon(o["orig"]))
            if novo is not None and _fmt(o["orig"]) != _fmt(novo):
                o["orig"] = novo
                n[0] += 1

    for o in ((mem.get("curadoria") or {}).get("overrides") or []):
        troca(o)
    for pool in (mem.get("pools_usuario") or []):
        for o in ((pool or {}).get("takes") or []):
            troca(o)
    if n[0]:
        from brain import acervos as ACV
        ACV._escrever(memoria_path, mem)
    return {"trocas": n[0]}


# ------------------------------------------------------------------------ CLI
def _resumo(obj):
    print("RESUMO " + json.dumps(obj, ensure_ascii=False))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Relink de acervo (mídia que mudou de lugar)")
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--exemplo", nargs=2, metavar=("ANTIGO", "NOVO"))
    ap.add_argument("--pasta")
    ap.add_argument("--aplicar", action="store_true")
    ap.add_argument("--memoria", help="vibe_projeto.json do projeto aberto: "
                                      "migra overrides/pools junto do aplicar")
    args = ap.parse_args(argv)

    try:
        with open(args.manifest, encoding="utf-8") as fh:
            man = json.load(fh)
    except OSError:
        _resumo({"erro": "não consegui abrir esse acervo — confira se o HD da "
                         "biblioteca está ligado."})
        return 0
    except ValueError:
        _resumo({"erro": "esse acervo está corrompido — o arquivo dele não é um "
                         "manifesto válido."})
        return 0

    try:
        if args.exemplo:
            plano = plano_por_exemplo(man, args.exemplo[0], args.exemplo[1])
        elif args.pasta:
            print("PROGRESS 1/2 varrendo a pasta apontada")
            plano = plano_por_pasta(
                man, args.pasta,
                progresso=lambda m: print("PROGRESS 1/2 " + m))
            print("PROGRESS 2/2 comparando com o acervo")
        else:
            _resumo({"status": status(man)})
            return 0
    except ValueError as e:
        _resumo({"erro": str(e)})
        return 0

    if args.aplicar and plano["pares"]:
        resultado = aplicar(args.manifest, plano["pares"])
        resultado["plano"] = {k: plano[k] for k in
                              ("sem_candidato", "ambiguos", "fora_da_regra")}
        if args.memoria:
            resultado["memoria"] = migrar_memoria(args.memoria, plano["pares"])
        _resumo(resultado)
    else:
        plano["contagem"] = {
            "achados": len(plano["pares"]),
            "sem_candidato": len(plano["sem_candidato"]),
            "ambiguos": len(plano["ambiguos"]),
            "fora_da_regra": len(plano["fora_da_regra"]),
        }
        plano["derivados"] = [_fmt(p) for p in derivados_de(args.manifest)]
        _resumo(plano)
    return 0


if __name__ == "__main__":
    sys.exit(main())
