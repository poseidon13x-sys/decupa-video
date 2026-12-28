# -*- coding: utf-8 -*-
"""Biblioteca de acervos: decupagem pronta guardada FORA do projeto.

O projeto guarda só uma REFERÊNCIA (caminho absoluto em mem["acervos"]); a
biblioteca guarda o manifesto, o XML e as miniaturas. Mídia bruta NUNCA entra
aqui — a biblioteca é o trabalho de classificação, não o vídeo.

Este módulo só ESCREVE na biblioteca. Quem lista e quem importa é o painel
(ponte.js), que reusa manifestosDeMovimento/nomeDeExibicaoAcervo — a regra do
que é um acervo válido mora num lugar só.

O XML é DERIVADO do manifesto aqui dentro, nunca copiado da origem: o manifesto
é a fonte de verdade e o XML é só a projeção importável dele. Copiar os dois
lados como arquivos independentes deixava eles dessincronizados — medido no
acervo real do editor (evento real), o XML entregava 198 clipes no ouro contra 164
no manifesto: 34 takes que ele DESCARTOU voltariam como ouro na importação.

`brain/xml_acervo` é módulo puro (só stdlib) justamente pra isto: importar
`decupar_ouro`/`reorganizar` arrastaria numpy + brain.of + brain.visao só pra
montar texto.
"""
import argparse
import json
import os
import re
import shutil
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain import acervos as ACV  # noqa: E402
from brain import xml_acervo as XA  # noqa: E402

# a recusa de colisão de `src` vem junto da fusão: quem chama a exportação em
# modo "somar" precisa distinguir "material incompatível" de erro de programação.
ErroDeAcervo = ACV.ErroDeAcervo

PASTA_PADRAO = "DECUPA.VIDEO Acervos"
# o Windows recusa estes no nome de arquivo/pasta; \x00-\x1f idem
_PROIBIDOS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RESERVADOS = set(["con", "prn", "aux", "nul"] +
                  ["com%d" % i for i in range(1, 10)] +
                  ["lpt%d" % i for i in range(1, 10)])


def raiz_padrao():
    """~/Documents/DECUPA.VIDEO Acervos — mesma convenção do "DECUPA.VIDEO Titulos" que já existe
    (titulos.js:112). NÃO fica na pasta da extensão: %APPDATA%\\Adobe\\CEP\\extensions
    é descartável por construção (alvo da sincronização) e some numa reinstalação."""
    return os.path.join(os.path.expanduser("~"), "Documents", PASTA_PADRAO)


def pasta_segura(nome):
    """Nome de PASTA na biblioteca: legível pro editor (a spec pediu o NOME, não o
    slug), sem o que o Windows recusa. Sobrou nada -> slug, que sempre tem letra."""
    txt = _PROIBIDOS.sub(" ", str(nome or ""))
    txt = " ".join(txt.split()).strip(" .")   # espaço duplo e ponto final quebram no Windows
    # NFC: 'Exemplo' digitado (NFC) e colado de outra fonte (NFD) têm bytes
    # diferentes e o NTFS faria DUAS pastas — o slug do arquivo normaliza, a pasta
    # não normalizava, e o 'somar' não achava o anterior. Uma pasta só por nome.
    txt = unicodedata.normalize("NFC", txt)
    if not txt:
        txt = ACV.slug(nome)
    # O Windows reserva CON/AUX/NUL/COM1.../LPT1..., a reserva é case-insensitive
    # e vale pro nome-base ANTES da extensão ('CON.txt' também). O slug não salva
    # ('CON' -> 'con', reservado igual). O sufixo vai no COMPONENTE-BASE, não no
    # fim da string: 'CON.txt' -> 'CON_.txt' (pôr no fim daria 'CON.txt_', cujo
    # base 'CON' o Windows reserva igual). Sem isto o os.makedirs estoura
    # NotADirectoryError [WinError 267] e o painel vê traceback.
    partes = txt.split(".")
    if partes[0].strip().lower() in _RESERVADOS:
        partes[0] = partes[0] + "_"
        txt = ".".join(partes)
    return txt[:80].strip()


def _alvo(nome, raiz=None):
    """Onde o acervo `nome` mora (ou moraria) na biblioteca: (destino, manifesto).

    UM lugar só decide isso. `exportar` e `conferir` chamam daqui de propósito:
    se os dois calculassem o alvo por conta, o dia em que a regra de pasta ou de
    slug mudasse a pergunta passaria a dizer "nome livre" na hora exata em que a
    exportação substitui — o defeito 1.1 de volta, agora silencioso."""
    raiz = raiz or raiz_padrao()
    destino = os.path.join(raiz, pasta_segura(nome))
    return destino, os.path.join(destino, ACV.PREFIXO + ACV.slug(nome) + ACV.SUFIXO)


def conferir(nome, raiz=None):
    """"Esse nome já está ocupado na biblioteca?" — sem escrever NADA.

    O painel precisa saber ANTES de exportar, pra perguntar somar × refazer ×
    outro nome (item 1.1 do QA de 20/jul: digitar um nome que já existe
    substituía 567 takes de curadoria sem pergunta). Quem responde é o brain
    porque só ele sabe virar nome de exibição em nome de pasta e de arquivo — o
    painel NUNCA calcula slug.

    `existe` é verdade sobre o ARQUIVO ESTAR LÁ, não sobre ele ser legível: um
    manifesto quebrado no destino vai ser substituído do mesmo jeito, então
    ainda precisa de pergunta. O que fica desconhecido é a contagem — daí
    `ilegivel`."""
    nome = str(nome or "").strip()
    destino, alvo_man = _alvo(nome, raiz)
    out = {"nome": nome, "destino": destino, "manifesto": alvo_man,
           "existe": os.path.exists(alvo_man), "takes": 0, "lixo": 0,
           "ilegivel": False}
    if not out["existe"]:
        return out
    try:
        with open(alvo_man, encoding="utf-8") as fh:
            dados = json.load(fh)
        out["takes"] = len(dados.get("takes") or [])
        out["lixo"] = len(dados.get("lixo") or [])
    except Exception:
        # JSON quebrado, raiz que não é dict, disco que sumiu no meio da leitura:
        # a contagem morre, a pergunta continua de pé.
        out["ilegivel"] = True
    return out


# Onde `consolidar_duplicatas` guarda o que sobra de cada grupo (padrão
# `apagar=False`). Fica FORA de ^ACERVO_.+_manifest\.json$ pra não voltar a
# aparecer como acervo na próxima varredura.
PASTA_DUPLICATAS = "_duplicatas_consolidadas"
_MANIFESTO_BIBLIOTECA = re.compile(r"^ACERVO_.+_manifest\.json$", re.I)


def _assinatura_conteudo_biblioteca(dados):
    """Mesma ideia do lado JS (ponte.js:_assinaturaConteudoBiblioteca): conta
    takes/lixo + lista ORDENADA de caminho ORIGINAL resolvido.

    NÃO usa o `src` cru: é um código CURTO por cartão ("P1", "C0001") que se
    REPETE entre eventos genuinamente diferentes (câmeras diferentes, cartão
    formatado de novo — confirmado no fixture real de
    test_biblioteca_painel_edge.py, que cria 200 acervos com o mesmo `src`).
    Só o caminho de `originais` identifica o arquivo de verdade; sem pelo
    menos um `src` resolvível, a assinatura é `None` — sinal fraco demais pra
    fundir sozinho, e o nome de exibição continua decidindo."""
    if not isinstance(dados, dict):
        return None
    originais = dados.get("originais") or {}
    caminhos = []
    for chave in ("takes", "lixo"):
        for t in (dados.get(chave) or []):
            p = originais.get((t or {}).get("src"))
            if p:
                caminhos.append(str(p).replace("\\", "/").casefold())
    if not caminhos:
        return None
    return (len(dados.get("takes") or []), len(dados.get("lixo") or []), tuple(sorted(caminhos)))


def _chave_nome_biblioteca(nome):
    """Compara CONTEÚDO, não bytes — NFC (macOS cola NFD) + casefold, mesmo
    espírito de `acervos._norm_caminho`."""
    return unicodedata.normalize("NFC", str(nome or "")).casefold()


def _candidatos_biblioteca(raiz):
    """Cada pasta de 1º nível da raiz com um `ACERVO_*_manifest.json` dentro
    vira um candidato pra `detectar_duplicatas` agrupar: nome de exibição
    (lido de DENTRO do manifesto, com o mesmo fallback pro nome de arquivo que
    o painel usa), assinatura de conteúdo e `mtime`. Manifesto ilegível entra
    com assinatura `None` — nunca funde por conteúdo com outro ilegível, só um
    nome idêntico agrupa esse caso."""
    out = []
    try:
        subs = sorted(os.listdir(raiz))
    except OSError:
        return out
    for sub in subs:
        if sub == PASTA_DUPLICATAS:
            continue
        pasta = os.path.join(raiz, sub)
        if not os.path.isdir(pasta):
            continue
        try:
            arquivos = sorted(os.listdir(pasta))
        except OSError:
            continue
        for arq in arquivos:
            if not _MANIFESTO_BIBLIOTECA.match(arq):
                continue
            manifesto = os.path.join(pasta, arq)
            nome = re.sub(r"_manifest\.json$", "", re.sub(r"^ACERVO_", "", arq, flags=re.I), flags=re.I)
            assinatura = None
            try:
                with open(manifesto, encoding="utf-8") as fh:
                    dados = json.load(fh)
                if isinstance(dados.get("acervo_nome"), str) and dados["acervo_nome"].strip():
                    nome = dados["acervo_nome"].strip()
                assinatura = _assinatura_conteudo_biblioteca(dados)
            except (OSError, ValueError):
                pass
            try:
                mtime = os.path.getmtime(manifesto)
            except OSError:
                mtime = 0
            out.append({"pasta": pasta, "manifesto": manifesto, "nome": nome,
                        "_chave_nome": _chave_nome_biblioteca(nome), "_assinatura": assinatura,
                        "mtime": mtime})
    return out


def detectar_duplicatas(raiz=None):
    """"Quais pastas da biblioteca são o MESMO acervo?" — sem escrever NADA.

    Agrupa por nome de exibição (NFC+casefold, lido de dentro do manifesto)
    OU por assinatura de conteúdo (contagem de takes/lixo + lista ordenada de
    `src`) — o mesmo par de critérios do `listarBiblioteca` do painel
    (ponte.js). É o conserto do ESTOQUE: `pasta_segura` (acima) já normaliza a
    ESCRITA desde 26c2cf0, mas pastas duplicadas criadas por versões antigas
    (NFC numa vez, NFD noutra — o macOS cola NFD) continuam no disco.

    -> lista de grupos ``{"canonica": {...}, "duplicatas": [{...}, ...]}``,
    só os que têm MAIS de uma pasta. Canônica = a de `mtime` mais recente."""
    raiz = raiz or raiz_padrao()
    candidatos = _candidatos_biblioteca(raiz)
    n = len(candidatos)
    pai = list(range(n))

    def achar(x):
        while pai[x] != x:
            pai[x] = pai[pai[x]]
            x = pai[x]
        return x

    def unir(a, b):
        a, b = achar(a), achar(b)
        if a != b:
            pai[b] = a

    for i in range(n):
        for k in range(i + 1, n):
            if candidatos[i]["_chave_nome"] and candidatos[i]["_chave_nome"] == candidatos[k]["_chave_nome"]:
                unir(i, k)
                continue
            if candidatos[i]["_assinatura"] and candidatos[i]["_assinatura"] == candidatos[k]["_assinatura"]:
                unir(i, k)

    agrupados = {}
    for i in range(n):
        agrupados.setdefault(achar(i), []).append(candidatos[i])

    grupos = []
    for itens in agrupados.values():
        if len(itens) < 2:
            continue
        itens = sorted(itens, key=lambda it: it["mtime"], reverse=True)
        grupos.append({"canonica": itens[0], "duplicatas": itens[1:]})
    grupos.sort(key=lambda g: g["canonica"]["pasta"])
    return grupos


def consolidar_duplicatas(raiz=None, apagar=False):
    """Mescla com segurança os grupos que `detectar_duplicatas` acha.

    Por padrão (`apagar=False`) NUNCA apaga: a duplicata sai do lugar original
    e vai pra `_duplicatas_consolidadas/` na raiz da biblioteca, íntegra — o
    editor recupera se precisar. Só remove de verdade com `apagar=True`.

    Se os manifestos DIVERGIREM (a assinatura de conteúdo não bate — dois
    somares independentes do mesmo evento, por exemplo), a duplicata é
    FUNDIDA na canônica com a identidade de take de `acervos.fundir` ANTES de
    mover: nenhuma curadoria desaparece só porque a pasta era duplicata.
    Colisão que `fundir` recusa (mesmo nome de `src` com arquivo diferente)
    não descarta a duplicata — ela só não funde, e ainda assim sai pra
    quarentena/some conforme o modo."""
    raiz = raiz or raiz_padrao()
    grupos = detectar_duplicatas(raiz)
    resumo = {"grupos": len(grupos), "consolidados": [], "apagados": bool(apagar)}
    for grupo in grupos:
        canonica = grupo["canonica"]
        try:
            with open(canonica["manifesto"], encoding="utf-8") as fh:
                dados_canonica = json.load(fh)
        except (OSError, ValueError):
            dados_canonica = None

        mudou = False
        if dados_canonica is not None:
            for dup in grupo["duplicatas"]:
                if dup["_assinatura"] == canonica["_assinatura"]:
                    continue   # mesmo conteúdo — nada a fundir
                try:
                    with open(dup["manifesto"], encoding="utf-8") as fh:
                        dados_dup = json.load(fh)
                except (OSError, ValueError):
                    continue
                try:
                    dados_canonica, _pulados = ACV.fundir(dados_canonica, dados_dup)
                    mudou = True
                except ErroDeAcervo:
                    # material colidindo (fundir recusa): a duplicata NÃO é
                    # descartada por causa disso, só não funde por aqui.
                    pass

        if mudou and dados_canonica is not None:
            try:
                alvo_xml = _xml_irmao(canonica["manifesto"])
                xml_txt = gerar_xml_do_manifesto(
                    dados_canonica, dados_canonica.get("acervo_nome") or canonica["nome"])
                _publicar(canonica["manifesto"], dados_canonica, alvo_xml, xml_txt)
            except Exception:
                # o XML é DERIVADO — falhar em regerá-lo não pode custar a
                # fusão do manifesto (a curadoria em si); publica só o JSON.
                with open(canonica["manifesto"], "w", encoding="utf-8") as fh:
                    json.dump(dados_canonica, fh, ensure_ascii=False, indent=1)

        for dup in grupo["duplicatas"]:
            if apagar:
                shutil.rmtree(dup["pasta"], ignore_errors=True)
                resumo["consolidados"].append({"pasta": dup["pasta"], "destino": None})
                continue
            destino_raiz = os.path.join(raiz, PASTA_DUPLICATAS)
            os.makedirs(destino_raiz, exist_ok=True)
            alvo = os.path.join(destino_raiz, os.path.basename(dup["pasta"]))
            k = 2
            while os.path.exists(alvo):
                alvo = os.path.join(destino_raiz, os.path.basename(dup["pasta"]) + "_%02d" % k)
                k += 1
            shutil.move(dup["pasta"], alvo)
            resumo["consolidados"].append({"pasta": dup["pasta"], "destino": alvo})
    return resumo


# Subpasta do backup. Fica FORA do padrão ^ACERVO_.+_manifest\.json$ que a
# listagem do painel varre: um backup com nome de acervo apareceria como um
# SEGUNDO acervo na biblioteca — pior do que não ter backup nenhum.
PASTA_ANTERIOR = "_anterior"


def _guardar_anterior(alvo_man, destino):
    """Cópia do manifesto que está prestes a ser trocado. -> (caminho, motivo_da_falha).

    Pedido do editor junto do 1.1. Só o manifesto: ele é a curadoria inteira, e
    o XML é derivável dele. UMA geração só — acumular uma versão a cada
    exportação encheria a biblioteca de lixo que ninguém poda.

    Falhar aqui NÃO derruba a exportação: o editor pediu para substituir, e o
    backup é a rede, não o ato. Mas também não some calado — o motivo volta no
    resumo, que é o que o painel mostra."""
    try:
        pasta = os.path.join(destino, PASTA_ANTERIOR)
        os.makedirs(pasta, exist_ok=True)
        alvo = os.path.join(pasta, os.path.basename(alvo_man))
        shutil.copyfile(alvo_man, alvo)
        return alvo, ""
    except OSError as e:
        return "", str(e)


def _validar_manifesto(dados):
    """O manifesto tem que ser um objeto com takes/lixo de objetos. JSON VÁLIDO
    mas torto (lista na raiz, take que é string — manifesto de outra ferramenta,
    edição à mão) estouraria AttributeError adiante, no gerador de XML ou na
    fusão, e viraria traceback de Python no painel. Recusa em português aqui, que
    a CLI já sabe transformar em saída limpa (só captura ValueError/ErroDeAcervo)."""
    if not isinstance(dados, dict):
        raise ValueError("esse arquivo não é um manifesto de decupagem (esperava "
                         "um objeto). Confira se apontou o arquivo certo.")
    for chave in ("takes", "lixo"):
        itens = dados.get(chave)
        if itens is None:
            continue
        if not isinstance(itens, list):
            raise ValueError("o campo '%s' do manifesto está num formato "
                             "inesperado. Nada foi gravado." % chave)
        for t in itens:
            if not isinstance(t, dict):
                raise ValueError("o manifesto tem um item em '%s' que não é um "
                                 "objeto — provavelmente veio de outra ferramenta "
                                 "ou foi editado à mão. Nada foi gravado." % chave)


def sprites_de(manifest):
    """Caminhos relativos das miniaturas referenciadas por takes E lixo, sem
    repetir e na ordem em que aparecem. O lixo entra: a aba Takes mostra a pilha
    de descarte com miniatura igual."""
    out, vistos = [], set()
    for chave in ("takes", "lixo"):
        for t in (manifest.get(chave) or []):
            s = (t or {}).get("sprite")
            if s and s not in vistos:
                vistos.add(s)
                out.append(s)
    return out


def _xml_irmao(caminho_manifesto):
    """DECUPADO_OURO_manifest.json -> DECUPADO_OURO.xml (mesma regra do painel)."""
    return re.sub(r"_manifest\.json$", ".xml", caminho_manifesto, flags=re.I)


def _apagar(caminho):
    try:
        os.remove(caminho)
    except OSError:
        pass


def gerar_xml_do_manifesto(dados, seq_nome):
    """Manifesto (fonte de verdade) -> texto do XMEML importável.

    `SEQ` é global MUTÁVEL: o gerador lê a geometria da sequência (fps/w/h) dele
    na hora de emitir, então quem gera atualiza antes — mesmo padrão do
    decupar_pipeline, do reorganizar e do reclassificar. (Dívida técnica
    conhecida, documentada no cabeçalho de `brain/xml_acervo.py`.)

    `seq_nome` é o NOME QUE O EDITOR DIGITOU: o painel acha a timeline por padrão
    de nome, e duas sequências homônimas fazem "trocar pela nova versão" apagar a
    do acervo errado."""
    XA.SEQ.update(dados.get("sequencia") or {})
    pilhas, cronologico = XA.montar_pilhas(dados, "cronologica")
    return XA.gerar_xml(pilhas, dados.get("resolucoes") or {},
                        seq_nome=seq_nome, ordenar_cronologico=cronologico,
                        seq=dados.get("sequencia") or None,
                        orientacoes=dados.get("orientacoes") or None)


def _publicar(alvo_man, dados, alvo_xml, xml_txt):
    """Manifesto e XML viram JUNTOS, ou nenhum dos dois.

    O XML é derivado do manifesto: publicar só um dos dois deixa o acervo
    mentindo — manifesto novo com timeline velha (era o defeito: o manifesto era
    confirmado e o XML trocado depois) ou timeline nova com manifesto velho.

    Tudo que pode falhar — gerar o texto, escrever, encher o disco — acontece
    ANTES da primeira troca; sobram os dois `os.replace`, que na prática só falham
    quando o destino está aberto por outro processo (o Premiere segurando o XML).
    Se ainda assim a segunda troca falhar, a versão anterior do XML volta; num
    acervo novo, o XML órfão é removido — senão a biblioteca listaria um acervo
    que não existe."""
    tmp_man = alvo_man + ".tmp.%d" % os.getpid()
    tmp_xml = alvo_xml + ".tmp.%d" % os.getpid()
    xml_antes = None
    if os.path.exists(alvo_xml):
        with open(alvo_xml, "rb") as fh:
            xml_antes = fh.read()
    trocou_xml = False
    try:
        with open(tmp_man, "w", encoding="utf-8") as fh:
            json.dump(dados, fh, ensure_ascii=False, indent=1)
        with open(tmp_xml, "w", encoding="utf-8") as fh:
            fh.write(xml_txt)
        os.replace(tmp_xml, alvo_xml)
        trocou_xml = True
        os.replace(tmp_man, alvo_man)
    except BaseException:
        # a volta atrás não pode ESCONDER a falha original: o que der errado aqui
        # é engolido, e quem estoura é sempre o erro de verdade.
        if trocou_xml:
            try:
                if xml_antes is None:
                    _apagar(alvo_xml)
                else:
                    with open(tmp_xml, "wb") as fh:
                        fh.write(xml_antes)
                    os.replace(tmp_xml, alvo_xml)
            except OSError:
                pass
        raise
    finally:
        _apagar(tmp_man)
        _apagar(tmp_xml)


def exportar(pasta_origem, manifesto, nome, raiz=None, modo="refazer", aoProgresso=None):
    """Guarda UM acervo na biblioteca. Só manifesto + xml + sprites daquele
    manifesto — nunca vibe_projeto.json, analise_fala, DECUPADO_FALA ou rascunho.

    A ORIGEM NUNCA É MODIFICADA: tudo aqui é leitura + cópia pro destino.
    -> dict com o que foi feito (o painel mostra isso ao editor)."""
    raiz = raiz or raiz_padrao()
    src_man = manifesto if os.path.isabs(manifesto) else os.path.join(pasta_origem, manifesto)
    if not os.path.exists(src_man):
        raise ValueError("nao achei o manifesto: " + src_man)
    origem_dir = os.path.dirname(os.path.abspath(src_man))

    with open(src_man, encoding="utf-8") as fh:
        dados = json.load(fh)
    _validar_manifesto(dados)

    nome = str(nome or "").strip()
    # nome que não sobrevive ao saneamento (vazio, só-espaço) viraria `acervo_nome:
    # ''` e cairia na pasta 'acervo' — a MESMA que '..' e '///' produzem, então
    # dois "acervos sem nome" se sobrescreveriam. Recusa antes de escrever.
    if not nome:
        raise ValueError("dê um nome pro acervo — vazio ou só espaço não vale.")
    # o alvo sai de `_alvo`, o MESMO que o `conferir` usa — é o que garante que a
    # pergunta do painel aparece exatamente quando esta linha vai substituir
    destino, alvo_man = _alvo(nome, raiz)
    # destino ocupado por um ARQUIVO solto na raiz (nome de acervo igual ao de um
    # arquivo que já está lá): o os.makedirs adiante estouraria FileExistsError
    # cru. Recusa legível, antes de gerar qualquer coisa.
    if os.path.exists(destino) and not os.path.isdir(destino):
        raise ValueError("já existe um arquivo com esse nome na biblioteca — "
                         "escolha outro nome pro acervo.")
    substituiu = os.path.exists(alvo_man)
    pulados = []
    if substituiu and modo == "somar":
        try:
            with open(alvo_man, encoding="utf-8") as fh:
                velho = json.load(fh)
        except Exception:
            # JSON truncado (lock de antivírus, drive de rede que caiu, Premiere
            # segurando o handle) NÃO pode virar `velho = {}`: a fusão trataria
            # dict vazio como "somar == refazer" e a curadoria de meses seria
            # substituída em silêncio. O pipeline já recusa no mesmo caso — a
            # biblioteca faz igual. Nada é tocado; o editor recupera ou refaz.
            raise ErroDeAcervo(
                "não consegui ler o acervo que já está na biblioteca pra somar — o "
                "arquivo dele está ilegível. Nada foi tocado; recupere ou refaça o acervo.")
        # colisão de `src` entre cartões levanta ErroDeAcervo AQUI, antes de
        # qualquer escrita: o acervo bom que já está na biblioteca fica intacto.
        dados, pulados = ACV.fundir(velho, dados)
    dados["acervo_nome"] = nome

    # o XML é REGERADO do manifesto que vai ficar na biblioteca (já fundido no
    # modo somar), com o nome que o editor digitou na sequência. Copiar o XML da
    # origem entregava a decupagem de UMA das partes com o manifesto de todas.
    # Gerar ANTES de qualquer escrita: manifesto torto (pilha desconhecida) recusa
    # sem deixar meia troca no disco.
    alvo_xml = _xml_irmao(alvo_man)
    xml_txt = gerar_xml_do_manifesto(dados, nome)

    os.makedirs(destino, exist_ok=True)
    # a rede antes do salto: o que está lá vira cópia recuperável ANTES da troca.
    # Vale pro "somar" também — a fusão pode entregar menos do que tinha.
    backup, backup_erro = _guardar_anterior(alvo_man, destino) if substituiu else ("", "")
    _publicar(alvo_man, dados, alvo_xml, xml_txt)

    refs = sprites_de(dados)
    destino_abs = os.path.abspath(destino)
    copiados, faltando = 0, []

    def _dentro(alvo):
        """O alvo do sprite está confinado ao acervo? Um `sprite` com '../..' ou
        caminho absoluto (manifesto de outra máquina/ferramenta, editado à mão)
        faria o os.path.join escrever FORA do destino — no pior caso por cima do
        manifesto de um acervo vizinho. O refresh do refazer (que passou a
        sobrescrever) torna essa rede obrigatória: sem confinar, refazer clobbaria
        o vizinho."""
        a = os.path.abspath(alvo)
        return a == destino_abs or a.startswith(destino_abs + os.sep)

    for i, rel in enumerate(refs):
        alvo = os.path.join(destino, rel.replace("/", os.sep))
        if not _dentro(alvo):
            faltando.append(rel)          # caminho que escapa NÃO é escrito
            continue
        src = os.path.join(origem_dir, rel.replace("/", os.sep))
        # Quando a origem TEM o sprite, sempre copia — não pula pelo `alvo` já
        # existir. O skip-if-exists antigo era otimização de somar, mas no REFAZER
        # deixava uma miniatura velha de mesmo nome sob o manifesto novo (material
        # trocado -> thumbnail errado). `isfile`, não `exists`: um sprite que é uma
        # PASTA (manifesto torto) estouraria no copyfile DEPOIS do manifesto já
        # publicado, deixando o acervo pela metade — fail-soft, cai em `faltando`.
        if not os.path.isfile(src):
            # a origem não tem: no somar, o sprite do acervo antigo vive só na
            # biblioteca (o `alvo` já está lá) e conta como presente; só é
            # faltante quando nem no destino existe.
            if not os.path.exists(alvo):
                faltando.append(rel)
            continue
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        try:
            shutil.copyfile(src, alvo)
            copiados += 1
        except OSError:
            if not os.path.exists(alvo):
                faltando.append(rel)
        if aoProgresso and (i % 50 == 0):
            aoProgresso(i + 1, len(refs))
    if aoProgresso:
        aoProgresso(len(refs), len(refs))

    # o número que o painel mostra é o do ACERVO (miniaturas CONFINADAS presentes
    # no destino), não o da rodada: refazer o mesmo material copiava 0 e dizia "0
    # miniaturas" num acervo de 880. `copiados` vira detalhe separado.
    presentes = sum(1 for rel in refs
                    if _dentro(os.path.join(destino, rel.replace("/", os.sep)))
                    and os.path.exists(os.path.join(destino, rel.replace("/", os.sep))))

    # `xml` nunca mais vem vazio: ele é derivado do manifesto, que sempre existe.
    return {"nome": nome, "destino": destino, "manifesto": alvo_man,
            "xml": alvo_xml, "modo": modo, "substituiu": substituiu,
            "backup": backup, "backup_erro": backup_erro,
            "takes": len(dados.get("takes") or []), "lixo": len(dados.get("lixo") or []),
            "originais": len(dados.get("originais") or {}),
            "proxies": len(dados.get("proxies") or {}),
            "sprites": presentes, "sprites_novos": copiados,
            "sprites_faltando": faltando, "pulados": pulados}


def main(argv=None):
    # O painel ja injeta PYTHONIOENCODING=utf-8 para todos os CLIs, mas este
    # modulo tambem e usado diretamente (testes e manutencao). No Windows, o
    # padrao cp1252 quebrava leitores que cumprem o contrato UTF-8 do protocolo.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")

    ap = argparse.ArgumentParser(
        description="Guarda uma decupagem pronta na biblioteca de acervos.")
    # --pasta e --manifesto NAO sao obrigatorios no modo --conferir: a pergunta
    # "esse nome ja existe?" acontece antes de o editor escolher o que exportar.
    ap.add_argument("--pasta", default="", help="pasta de trabalho de onde ler")
    ap.add_argument("--manifesto", default="", help="nome (ou caminho) do manifesto de movimento")
    ap.add_argument("--nome", required=True, help="nome de exibicao do acervo")
    ap.add_argument("--raiz", default="", help="raiz da biblioteca; vazio = ~/Documents/DECUPA.VIDEO Acervos")
    ap.add_argument("--modo", choices=("refazer", "somar"), default="refazer",
                    help="nome ja existente na biblioteca: refazer do zero ou somar")
    ap.add_argument("--conferir", action="store_true",
                    help="so responde se o nome ja esta ocupado; NAO escreve nada")
    args = ap.parse_args(argv)

    if args.conferir:
        print("RESUMO " + json.dumps(conferir(args.nome, args.raiz or None),
                                     ensure_ascii=False), flush=True)
        return 0

    if not args.pasta or not args.manifesto:
        sys.stderr.write("exportar precisa de --pasta e --manifesto\n")
        return 2

    def _prog(k, n):
        print("PROGRESS %d/%d copiando as miniaturas" % (k, max(n, 1)), flush=True)

    print("PROGRESS 0/1 lendo a decupagem", flush=True)
    try:
        out = exportar(args.pasta, args.manifesto, args.nome,
                       args.raiz or None, args.modo, aoProgresso=_prog)
    # ErroDeAcervo ja vem escrito PRA O EDITOR ler; deixar escapar como traceback
    # mostraria pilha de Python no painel.
    except (ValueError, ErroDeAcervo) as e:
        sys.stderr.write(str(e) + "\n")
        return 2
    print("RESUMO " + json.dumps(out, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
