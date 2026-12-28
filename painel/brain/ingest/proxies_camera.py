# -*- coding: utf-8 -*-
"""Proxies que a CÂMERA já gravou — separar e casar com os originais.

Motor novo da fatia F4.2 (SPEC-PRODUZIR §2.2 e evidência negativa §6.3: hoje
nada no repo detecta proxy de câmera). Ele NÃO muda a listagem: `listar.py`
continua devolvendo `*_Proxy.mp4` do cartão como mídia normal — de propósito,
porque existe cartão-B composto SÓ desses arquivos (teste vivo
`test_listar_origem_filtra_nao_video_mas_preserva_lote_nomeado_proxy`). Aqui a
listagem é só CLASSIFICADA.

Padrões reconhecidos (conservadores de propósito — casar errado anexa a imagem
ERRADA no original, defeito que `ponte.js:paresDeProxy` já aprendeu a evitar):

  1. sufixo `_Proxy` (com o legado `_Proxy_N`) ao lado do original, no mesmo
     lote — a mesma marca que `acervo_relink._eh_proxy` já conhece;
  2. pasta `SUB` do cartão Sony (XAVC: `PRIVATE/M4ROOT/CLIP/C0001.MP4` com
     `PRIVATE/M4ROOT/SUB/C0001S03.MP4`) — o sufixo `S0N` só vale DENTRO da SUB;
  3. no degrau «apontei outra pasta»: nome-base igual, com ou sem `_Proxy`.

Em qualquer empate (dois originais para o mesmo proxy, dois proxies para o
mesmo original) NADA casa: o par vira «sem candidato» e quem decide é o editor,
na tela de conferência. Proxy sem original no lote continua sendo mídia normal.
"""
from __future__ import annotations

import os
import re

from brain.ingest import listar, manifesto

# `<base>_Proxy.mov` e o legado `<base>_Proxy_1.mov` (AME que não sobrescreve).
_RE_SUFIXO = re.compile(r"^(?P<base>.+?)_proxy(?:_\d+)?$", re.IGNORECASE)
# Sony XAVC: o proxy da SUB é o nome do clipe + S0N, e o original mora na pasta
# irmã CLIP (`PRIVATE/M4ROOT/CLIP` × `PRIVATE/M4ROOT/SUB`).
_RE_SONY_SUB = re.compile(r"^(?P<base>.+?)S\d{2}$")
_PASTA_SUB = "sub"
_PASTA_CLIP = "clip"

# wp9 — o resolvedor ÚNICO de par (dono, 26/08: «o plugin sempre prefere o
# caminho com proxy»). Até aqui a pasta de proxies só era lida se fosse
# exatamente `Proxies/<base>_Proxy.mov` (manifesto.caminho_proxy_de): o `.mp4`
# do Media Encoder e a pasta `Proxy` (singular — caso real da FALA RAFA)
# ficavam invisíveis e o plugin regenerava. Aqui vale o mesmo regex do
# gerar.py (`<base>_Proxy(_N)?.{mov,mp4,m4v,mxf,avi,mkv}`) ao lado do original
# e em TODAS as pastas irmãs que o mercado usa pra proxy.
EXTENSOES_PROXY = ("mov", "mp4", "m4v", "mxf", "avi", "mkv")
# nomes de pasta (minúsculos) que são pasta técnica de proxy — `listar.py` poda
# todas como material e o resolvedor lê todas como candidatas
PASTAS_DE_PROXY = ("proxies", "proxy", "_proxies", "_proxy")
_ORDEM_PASTAS = ("Proxies", "Proxy", "_proxies", "_proxy", "proxies", "PROXY", "PROXIES")


def _regex_candidato(base: str):
    return re.compile(re.escape(base) + r"_Proxy(_\d+)?\.(" + "|".join(EXTENSOES_PROXY) + r")$",
                      re.IGNORECASE)


def _pastas_candidatas(original: str) -> list[str]:
    """As pastas onde um proxy deste original pode morar, sem repetir no
    Windows (case-insensitive): `Proxies`/`Proxy`/`_proxies`/… irmãs do
    original, o lado do original e, no cartão Sony, a `SUB` irmã da `CLIP`."""
    pai = os.path.dirname(original)
    vistas, out = set(), []

    def por(p):
        k = os.path.normcase(os.path.abspath(p))
        if k not in vistas:
            vistas.add(k)
            out.append(p)

    for nome in _ORDEM_PASTAS:
        por(os.path.join(pai, nome))
    # subpastas reais com nome de proxy (pega `PROXIES`, `Proxy ` etc.)
    try:
        for nome in os.listdir(pai):
            if nome.lower().strip() in PASTAS_DE_PROXY and os.path.isdir(os.path.join(pai, nome)):
                por(os.path.join(pai, nome))
    except OSError:
        pass
    por(pai)
    if _pasta(original) == _PASTA_CLIP:
        por(os.path.join(os.path.dirname(pai), "SUB"))
    return out


def candidatos_de_proxy(original: str) -> list[str]:
    """Todos os proxies existentes (tamanho > 0) deste original, do mais
    recente pro mais antigo — nunca o próprio original."""
    base = _stem(original)
    if not base:
        return []
    padrao = _regex_candidato(base)
    proprio = os.path.normcase(os.path.abspath(original))
    achados = []
    for pasta in _pastas_candidatas(original):
        try:
            nomes = os.listdir(pasta)
        except OSError:
            continue
        eh_sub = os.path.basename(pasta).lower() == _PASTA_SUB
        for nome in nomes:
            ok = bool(padrao.match(nome))
            if not ok and eh_sub:
                m = _RE_SONY_SUB.match(os.path.splitext(nome)[0])
                ok = bool(m and _chave(m.group("base")) == _chave(base) and
                          os.path.splitext(nome)[1].lower().lstrip(".") in EXTENSOES_PROXY)
            if not ok:
                continue
            caminho = os.path.join(pasta, nome)
            if os.path.normcase(os.path.abspath(caminho)) == proprio:
                continue
            try:
                if not os.path.isfile(caminho) or os.path.getsize(caminho) <= 0:
                    continue
            except OSError:
                continue
            achados.append(caminho)
    achados.sort(key=lambda c: os.path.getmtime(c) if os.path.exists(c) else 0, reverse=True)
    return achados


def resolver_proxy_de(original: str):
    """O proxy que já existe no disco para este original — ou None. É a
    porta que `manifesto.gerar_manifest_pasta`, a cobertura do card PROXY e o
    gerador (`gerar.candidatos_existentes`) consultam antes de dizer «sem
    proxy»."""
    cands = candidatos_de_proxy(str(original or ""))
    return cands[0] if cands else None


def _stem(caminho: str) -> str:
    return os.path.splitext(os.path.basename(caminho))[0]


def _pasta(caminho: str) -> str:
    return os.path.basename(os.path.dirname(caminho)).lower()


def _chave(nome: str) -> str:
    return nome.lower()


def _caminho(item) -> str:
    if isinstance(item, dict):
        return str(item.get("caminho") or "")
    return str(item or "")


def base_de_proxy(caminho: str) -> str:
    """Nome-base que este arquivo diz ser de um original — '' se ele não anuncia
    nada. Só o sufixo `_Proxy(_N)`, que é adjacência EXPLÍCITA de nome. O padrão
    Sony da pasta SUB não entra aqui: ele depende da estrutura do cartão, não do
    nome (ver `base_sony_sub`)."""
    m = _RE_SUFIXO.match(_stem(caminho))
    return m.group("base") if m else ""


def base_sony_sub(caminho: str) -> str:
    """Nome-base anunciado pelo padrão XAVC (`C0001S03.MP4` dentro de `SUB`).
    Sozinho ele NÃO basta: só casa com o original da pasta irmã `CLIP` — ver
    `_chave_cartao`."""
    if _pasta(caminho) != _PASTA_SUB:
        return ""
    m = _RE_SONY_SUB.match(_stem(caminho))
    return m.group("base") if m else ""


def _chave_cartao(caminho: str, base: str) -> str:
    """Chave que amarra SUB e CLIP ao MESMO pai (`…/M4ROOT/SUB/C0001S03.MP4` e
    `…/M4ROOT/CLIP/C0001.MP4` viram a mesma chave). É isto que impede uma pasta
    `sub` solta de casar com um original de outro ramo da árvore: sem a irmã
    `CLIP`, chave nenhuma bate — e casar errado anexa a imagem ERRADA."""
    pai = os.path.dirname(os.path.dirname(caminho))
    return os.path.normcase(pai) + "|" + _chave(base)


def _indexar(caminhos, chave_de):
    indice: dict[str, list[str]] = {}
    for c in caminhos:
        indice.setdefault(_chave(chave_de(c)), []).append(c)
    return indice


def _indexar_clip(caminhos):
    """Só os originais que estão numa pasta `CLIP`, na chave do cartão."""
    indice: dict[str, list[str]] = {}
    for c in caminhos:
        if _pasta(c) == _PASTA_CLIP:
            indice.setdefault(_chave_cartao(c, _stem(c)), []).append(c)
    return indice


def _casar(por_base, candidatos_por_base, via, usados):
    """Casa 1-para-1. Empate dos dois lados = ninguém casa (regra da casa).
    `por_base` é o índice dos originais já montado por quem chama — a chave
    muda conforme o padrão (nome puro × chave do cartão)."""
    pares = []
    casados = set()
    for base, candidatos in candidatos_por_base.items():
        alvos = por_base.get(base) or []
        if len(alvos) != 1 or len(candidatos) != 1:
            continue                      # ambíguo: o editor decide, não o palpite
        proxy = candidatos[0]
        original = alvos[0]
        if os.path.normcase(proxy) == os.path.normcase(original):
            continue
        if os.path.normcase(proxy) in usados:
            continue
        usados.add(os.path.normcase(proxy))
        casados.add(os.path.normcase(original))
        pares.append({"original": original, "proxy": proxy, "via": via})
    return pares, casados


def separar(itens, proxies=None) -> dict:
    """{originais, proxies, pares, sem_par, camera} para uma listagem.

    `itens` e `proxies` são listas no formato do `listar.listar_origem`
    ([{nome, caminho, ...}]). Com `proxies`, os pares saem do casamento por
    nome-base entre as duas pastas (degrau 2 do fallback); sem ele, só os
    padrões de câmera dentro do próprio lote.
    """
    caminhos = [_caminho(i) for i in (itens or []) if _caminho(i)]

    # 1) quem, no próprio lote, se anuncia como proxy de alguém que está aqui.
    # Dois padrões, duas provas: o sufixo prova pelo NOME; a SUB prova pela
    # ESTRUTURA do cartão (a irmã CLIP com o original dentro).
    anunciados: dict[str, list[str]] = {}
    do_cartao: dict[str, list[str]] = {}
    for c in caminhos:
        base = base_de_proxy(c)
        if base:
            anunciados.setdefault(_chave(base), []).append(c)
            continue
        base = base_sony_sub(c)
        if base:
            do_cartao.setdefault(_chave_cartao(c, base), []).append(c)
    tem_base = {_chave(_stem(c)) for c in caminhos}
    clip = _indexar_clip(caminhos)
    # proxy órfão (o original não está no lote, ou a estrutura do cartão não
    # confere) continua sendo o material
    eh_proxy = set()
    for base, lista in list(anunciados.items()):
        if base not in tem_base:
            del anunciados[base]
            continue
        for c in lista:
            eh_proxy.add(os.path.normcase(c))
    for chave, lista in list(do_cartao.items()):
        if chave not in clip:
            del do_cartao[chave]
            continue
        for c in lista:
            eh_proxy.add(os.path.normcase(c))

    originais = [c for c in caminhos if os.path.normcase(c) not in eh_proxy]
    proxies_do_lote = [c for c in caminhos if os.path.normcase(c) in eh_proxy]

    usados: set[str] = set()
    pares, casados = _casar(_indexar(originais, _stem), anunciados, "camera", usados)
    do_sub, mais = _casar(_indexar_clip(originais), do_cartao, "camera", usados)
    pares.extend(do_sub)
    casados |= mais
    camera = len(pares)

    if proxies is not None:
        de_fora = [_caminho(i) for i in (proxies or []) if _caminho(i)]
        candidatos: dict[str, list[str]] = {}
        for c in de_fora:
            base = base_de_proxy(c) or _stem(c)
            candidatos.setdefault(_chave(base), []).append(c)
        sobrando = [c for c in originais if os.path.normcase(c) not in casados]
        novos, de_pasta = _casar(_indexar(sobrando, _stem), candidatos, "pasta", usados)
        pares.extend(novos)
        casados |= de_pasta
        proxies_do_lote = proxies_do_lote + [p["proxy"] for p in novos]

    sem_par = [c for c in originais if os.path.normcase(c) not in casados]
    return {"pares": pares, "sem_par": sem_par, "originais": originais,
            "proxies": proxies_do_lote, "camera": camera}


def com_proxy_do_decupa(caminhos) -> list[dict]:
    """Os proxies que já existem no disco pelo resolvedor único (wp9): a
    convenção do DECUPA (`Proxies/<base>_Proxy.mov`) E as variantes que o
    mercado entrega (`.mp4` do Media Encoder, pasta `Proxy`/`_proxies`/…).
    As pastas de proxy são ignoradas pelo `listar_origem`, então sem isto a
    cobertura pediria de novo o que já está pronto no disco.

    Arquivo de tamanho ZERO não conta: é o rastro de uma geração interrompida,
    e contá-lo dizia ao painel «este original já tem proxy» sobre um proxy que
    não existe de verdade. É a mesma regra que `gerar.py:candidatos_existentes`
    já aplica antes de adotar um candidato.
    """
    pares = []
    for c in caminhos:
        alvo = resolver_proxy_de(c)
        if not alvo:
            continue
        pares.append({"original": c, "proxy": alvo, "via": "decupa"})
    return pares


def cobertura(pasta: str, pasta_proxies: str = "") -> dict:
    """A resposta que o painel consome: varre a pasta do material (e, se houver,
    a pasta de proxies apontada) e devolve a cobertura completa."""
    itens = listar.listar_origem(pasta)
    de_fora = listar.listar_origem(pasta_proxies) if pasta_proxies else None
    r = separar(itens, de_fora)
    return _completar_com_decupa(r)


def _completar_com_decupa(r: dict) -> dict:
    """Quem ficou sem par ainda pode ter o proxy do DECUPA (convenção
    `<dir>/Proxies/<base>_Proxy.mov`) — degrau final do casamento."""
    do_decupa = com_proxy_do_decupa(r["sem_par"])
    if do_decupa:
        casados = {os.path.normcase(p["original"]) for p in do_decupa}
        r["pares"] = r["pares"] + do_decupa
        r["sem_par"] = [c for c in r["sem_par"] if os.path.normcase(c) not in casados]
        r["proxies"] = r["proxies"] + [p["proxy"] for p in do_decupa]
    return r


# -------------------------------------------------------------- wp9 / D7
# Par válido: o «escolher…» do card aceitava qualquer arquivo (até o próprio
# original — gravação de 25/08). Régua: existe, não é o original, tamanho > 0,
# e — quando dá pra sondar — resolução ≤ original (NUNCA maior) e duração
# dentro de ±1 s. Sem sonda (ffprobe indisponível) o par passa só pelo disco,
# e `conferido` diz que a régua fina não foi aplicada.
_TOLERANCIA_DURACAO_S = 1.0


def validar_par(original: str, proxy: str) -> dict:
    """{ok, motivo, conferido} — `motivo` em língua de gente, pro card."""
    o, p = str(original or ""), str(proxy or "")
    if not o or not p:
        return {"ok": False, "motivo": "faltou o original ou o proxy", "conferido": False}
    try:
        if os.path.normcase(os.path.abspath(o)) == os.path.normcase(os.path.abspath(p)):
            return {"ok": False, "motivo": "esse é o próprio original — o proxy é outro arquivo, menor",
                    "conferido": False}
        if not os.path.isfile(p):
            return {"ok": False, "motivo": "esse arquivo não está no disco", "conferido": False}
        if os.path.getsize(p) <= 0:
            return {"ok": False, "motivo": "esse arquivo está vazio (geração interrompida?)",
                    "conferido": False}
    except (OSError, TypeError, ValueError):
        return {"ok": False, "motivo": "não consegui ler esse arquivo", "conferido": False}
    po = manifesto.sondar(o)
    pp = manifesto.sondar(p)
    if not po or not pp:
        return {"ok": True, "motivo": "", "conferido": False}
    wo, ho = int(po.get("largura") or 0), int(po.get("altura") or 0)
    wp, hp = int(pp.get("largura") or 0), int(pp.get("altura") or 0)
    # orientação: compara o lado maior com o lado maior (proxy girado no pixel)
    if wo and ho and wp and hp and (max(wp, hp) > max(wo, ho) or min(wp, hp) > min(wo, ho)):
        return {"ok": False, "conferido": True,
                "motivo": "esse arquivo é maior que o original ({}x{} → {}x{}) — não é o proxy dele".format(
                    wo, ho, wp, hp)}
    do, dp = float(po.get("duracao") or 0), float(pp.get("duracao") or 0)
    if do and dp and abs(do - dp) > _TOLERANCIA_DURACAO_S:
        return {"ok": False, "conferido": True,
                "motivo": "a duração não bate com a do original ({:.1f}s → {:.1f}s)".format(do, dp)}
    return {"ok": True, "motivo": "", "conferido": True}


def cobertura_de_lista(originais, pares_explicitos=None, pasta_proxies: str = "") -> dict:
    """Material que não mora numa pasta — a bin do Premiere (WP4b): os
    originais vêm do projeto e os proxies já anexados chegam como pares
    explícitos. Vale a mesma régua da pasta: par só com arquivo existente,
    nunca o original como proxy dele mesmo, e o padrão de câmera / a pasta
    `Proxies` ao lado de cada original continuam contando. Um original que
    não existe mais no disco sai em `ausentes` (o Premiere pode estar offline
    daquela mídia)."""
    vistos, itens, ausentes = set(), [], []
    for c in originais or []:
        c = str(c or "")
        k = os.path.normcase(c)
        if not c or k in vistos:
            continue
        vistos.add(k)
        if os.path.isfile(c):
            itens.append({"nome": os.path.basename(c), "caminho": c, "bytes": 0, "mtime": ""})
        else:
            ausentes.append(c)
    de_fora = listar.listar_origem(pasta_proxies) if pasta_proxies else None
    r = separar(itens, de_fora)
    # Regra do dono (26/08): 1) o proxy ANEXADO no Premiere vence, 2) depois o
    # da pasta ao lado, 3) só então se pergunta. O par explícito válido
    # substitui o casamento por nome do mesmo original (antes o nome vencia).
    por_original = {}
    ordem = []
    for p in r["pares"]:
        k = os.path.normcase(p["original"])
        por_original[k] = p
        ordem.append(k)
    conhecidos = set(ordem) | {os.path.normcase(c) for c in r["sem_par"]}
    invalidos = []
    for par in pares_explicitos or []:
        if not isinstance(par, dict):
            continue
        o, p = str(par.get("original") or ""), str(par.get("proxy") or "")
        ko = os.path.normcase(o)
        if not o or not p or ko == os.path.normcase(p):
            continue
        if ko not in conhecidos or not os.path.isfile(p):
            continue
        # wp9/D7: o par explícito (anexado no Premiere ou escolhido à mão)
        # passa pela régua do par válido — proxy maior que o original nunca
        veredito = validar_par(o, p)
        if not veredito["ok"]:
            invalidos.append({"original": o, "proxy": p, "motivo": veredito["motivo"]})
            continue
        if ko not in por_original:
            ordem.append(ko)
        por_original[ko] = {"original": o, "proxy": p, "via": "premiere"}
    r["pares"] = [por_original[k] for k in ordem]
    r["proxies"] = [p["proxy"] for p in r["pares"]]
    r["camera"] = sum(1 for p in r["pares"] if p["via"] == "camera")
    casados = set(ordem)
    r["sem_par"] = [c for c in r["sem_par"] if os.path.normcase(c) not in casados]
    r["ausentes"] = ausentes
    r["invalidos"] = invalidos
    return _completar_com_decupa(r)
