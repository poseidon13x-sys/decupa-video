r"""Gerador do XMEML 4-tracks dos ACERVOS — modulo PURO (so' stdlib + xml_media).

Extraido de `brain/decupar_ouro.py`, que continua REEXPORTANDO todos os nomes
daqui (mesmo padrao do `decupar_pipeline.ErroDeAcervo`): `reorganizar`,
`reclassificar`, `narrativa/pipeline_narrativa` e a suite nao mudaram de import.

Por que a mudanca de casa: a biblioteca de acervos (`brain/biblioteca.py`) e'
deliberadamente leve — so' stdlib + `acervos` — e vai precisar de `gerar_xml`
pra REGERAR o XML a partir do manifesto (a fonte de verdade) em vez de copiar o
XML gravado na decupagem. Importar `decupar_ouro` arrastaria numpy + `brain.of` +
`brain.visao` (0,18 s de import medido) so' pra montar texto.

`_resolucoes` consulta ffprobe so' quando chamada e importa cv2 DENTRO da funcao
apenas como fallback: o modulo continua puro pra quem so' gera XML.

DIVIDA TECNICA CONHECIDA (nao consertada aqui, so' registrada) — `SEQ` e' um
GLOBAL MUTAVEL: `gerar_xml` le' a geometria da sequencia (fps/w/h) do global na
hora de emitir, e tres chamadores fazem `D.SEQ.update(...)` antes de chamar:
  · brain/decupar_pipeline.py:780
  · brain/reorganizar.py (main_args)
  · brain/reclassificar.py (reorganizar_xml)
Isso e' estado compartilhado entre chamadas: duas geracoes na mesma sessao (dois
acervos, geometrias diferentes) contaminam uma a outra, e nada disso e' visivel
na assinatura de `gerar_xml`. O certo seria passar a geometria como parametro. A
reexportacao em `decupar_ouro` preserva a IDENTIDADE do dicionario (`SEQ` e' o
MESMO objeto nos dois modulos), senao os `.update()` dos chamadores parariam de
chegar no gerador.
"""
import json
import os
import re
import subprocess
import unicodedata

from brain import formatos as FMT
from brain.xml_media import dur_frames, pathurl
from brain.util.ffmpeg import resolver_ffprobe

TICKS = 254016000000
SEQ = {"fps": 29.97, "w": 5888, "h": 3312}
# tracks de baixo pra cima (escolha do editor): lixo, duvida, variacoes, ouro
LABELS = {"lixo": "Rose", "duvida": "Cerulean", "variacao": "Magenta", "ouro": "Lavender"}
ORDEM_TRACKS = ("lixo", "duvida", "variacao", "ouro")
SEQ_NOME_LEGADO = "DECUPADO_OURO"


def _xml(s):
    """Escapa texto ARBITRARIO que vai pro corpo do XMEML (mesmo helper de
    gerar_xmeml._xml). Sem isto, um acervo chamado "Casamento Joao & Maria" gera
    um documento mal-formado e o Premiere recusa a importacao INTEIRA — nao so' o
    clipe. O filtro `ord(ch) < 128` de reorganizar.py NAO protege: `&` e' ord 38."""
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _pathurl_xmeml(orig):
    """Mantém uma única barra entre ``localhost`` e um caminho POSIX."""
    url = pathurl(orig)
    prefixo_duplo = "file://localhost//"
    if url.startswith(prefixo_duplo):
        return "file://localhost/" + url[len(prefixo_duplo):]
    return url


def sujeito_ascii(texto, limite=22):
    r"""Sujeito do take -> pedaco do nome do CLIPE na bin do Premiere.

    Instrucao do editor (20/jul), verbatim: "c cedilha vira c, e sem circunflexo
    til agudo, nao pode quebrar em outras linguas, etc."

    O codigo antigo era `"".join(ch for ch in suj if ord(ch) < 128)`, copiado em
    CINCO lugares (decupar_ouro:340, decupar_pipeline:790, reorganizar:35,
    editar/diretor:108, narrativa/pipeline_narrativa:300). Ele APAGAVA o
    caractere acentuado em vez de rebaixa-lo:
        "cobranca" com cedilha -> "cobrana"   (o 'c' sumia junto)
        "anfitriao" com til    -> "anfitrio"
    Medido no acervo real: 48 dos 567 sujeitos tem acento.

    Aqui a decomposicao NFKD separa a letra do sinal, e so' o SINAL e' descartado
    (categoria "Mn" = mark, nonspacing). Assim a letra base sobrevive.

    O que NAO tem forma decomposta — cirilico, CJK, arabe — e' PRESERVADO, nao
    apagado: com o filtro antigo, um sujeito inteiro em outra lingua virava nome
    VAZIO. Emitir isso no XMEML e' seguro porque o documento e' UTF-8 e o escape
    de `&`/`<`/`>` acontece depois, em `_xml`, na hora da emissao.
    """
    txt = str(texto or "").replace(" ", "-")[:limite]
    return "".join(ch for ch in unicodedata.normalize("NFKD", txt)
                   if unicodedata.category(ch) != "Mn")


def _rate(tb, ntsc):
    return f"<rate><timebase>{tb}</timebase><ntsc>{'TRUE' if ntsc else 'FALSE'}</ntsc></rate>"


def seq_nome_de(manifest_path=None, sufixo=""):
    """Nome da SEQUENCIA derivado do MANIFESTO — nunca uma constante.

    'ACERVO_formatura_manifest.json' + '_TEMA' -> 'ACERVO_formatura_TEMA'
    'DECUPADO_OURO_manifest.json'    + '_TEMA' -> 'DECUPADO_OURO_TEMA'  (legado)
    None/''                          + '_TEMA' -> 'DECUPADO_OURO_TEMA'  (legado)

    Nome fixo punha DUAS timelines homonimas no projeto quando o editor mexia em
    dois acervos: os arquivos saiam certos (ACERVO_a.xml, ACERVO_b.xml) mas a
    sequencia dentro dos dois se chamava igual. Como o painel acha a sequencia por
    PADRAO DE NOME, "trocar pela nova versao" recolhia e apagava a timeline do
    acervo errado, e "ver na timeline" mexia o cursor na sequencia que estivesse
    aberta. Mesma logica que reclassificar.seq_nome_reclass ja usava — agora e'
    uma so', pra todo mundo que emite XML de acervo.

    INVARIANTE: projeto antigo, sem acervo nomeado, mantem o nome de sempre."""
    base = SEQ_NOME_LEGADO
    if manifest_path:
        # Manifesto gravado no Windows chega com "\" — basename POSIX não corta
        # barra invertida, então normaliza antes (no Windows dá no mesmo).
        alvo = str(manifest_path).replace("\\", "/")
        b = os.path.basename(os.path.splitext(alvo)[0]).replace("_manifest", "")
        base = b or SEQ_NOME_LEGADO
    return base + sufixo


def _orig_path(man, src):
    """Caminho do ORIGINAL: prefere o mapa `originais` (caminho real, extensao certa)
    quando presente; senao reconstroi de `originais_dir` + a extensao REAL achada
    no disco (mov/mp4/mxf/...), em vez do antigo chute fixo em .MOV."""
    om = man.get("originais") or {}
    if src in om and om[src]:
        return om[src]
    od = man.get("originais_dir", "")
    return os.path.join(od, FMT.nome_original(od, src))


def montar_pilhas(man, ordem):
    """MANIFESTO (fonte de verdade) -> as 4 pilhas que `gerar_xml` emite.

    Funcao INVERSA da decupagem: e' por causa dela que o XML de um acervo pode ser
    REGERADO em vez de copiado. Mora aqui, e nao em `reorganizar`, porque a
    biblioteca de acervos (`brain/biblioteca.py`) regera na exportacao e importar
    `reorganizar` arrastaria `decupar_ouro` -> numpy + brain.of + brain.visao.
    `reorganizar` e `reclassificar` continuam chamando pelo nome de sempre.

    -> (pilhas, ordenar_cronologico)

    O manifesto vem DO DISCO — acervo antigo, gravado pela metade, ou editado a
    mao. Nao ha' acesso direto a chave nenhuma: falta de `takes`/`lixo` e' lista
    vazia (acervo pode nao ter lixo), e pilha desconhecida PARA com mensagem pro
    editor. Chutar uma track poria material descartado de volta no ouro."""
    pilhas = {k: [] for k in ORDEM_TRACKS}
    midias = man.get("midias") or {}
    audios = man.get("audios") or {}

    def contrato_da_fonte(item):
        src = item["src"]
        midia = item.get("midia") or midias.get(src) or "video"
        com_audio = (bool(item.get("com_audio")) if "com_audio" in item
                     else bool(audios.get(src)))
        return midia, com_audio

    for t in (man.get("takes") or []):
        p = t.get("pilha")
        if p not in pilhas:
            alvo = "%s@%s" % (t.get("src", "?"), t.get("in", "?"))
            if not p:
                raise ValueError(
                    "este acervo tem take sem pilha (%s): nao da' pra saber se ele "
                    "e' ouro, variacao, duvida ou lixo. Reclassifique o take no "
                    "painel e exporte de novo." % alvo)
            raise ValueError(
                "este acervo tem take numa pilha que nao existe: %r (%s). As pilhas "
                "sao lixo/duvida/variacao/ouro. Reclassifique o take no painel e "
                "exporte de novo." % (p, alvo))
        suj = sujeito_ascii(t.get("sujeito"))
        midia, com_audio = contrato_da_fonte(t)
        pilhas[p].append({
            "orig": _orig_path(man, t["src"]),
            "in": t["in"], "out": t["out"],
            "nome": t["src"] + (f"_{suj}" if suj else ""),
            "midia": midia, "com_audio": com_audio,
            "_grupo": t.get("grupo") or 10 ** 9, "_src": t["src"],
        })
    for l in (man.get("lixo") or []):
        midia, com_audio = contrato_da_fonte(l)
        pilhas["lixo"].append({"orig": _orig_path(man, l["src"]),
                               "in": l["in"], "out": l["out"],
                               "midia": midia, "com_audio": com_audio,
                               "_grupo": 10 ** 9, "_src": l["src"]})
    if ordem == "tema":
        for k in pilhas:
            pilhas[k].sort(key=lambda i: (i["_grupo"], i["_src"], i["in"]))
        # gerar_xml reordena cronologico por padrao; em modo tema preservamos a lista
        return pilhas, False
    return pilhas, True


def _nome_item(it):
    return it.get("nome") or it["orig"].replace("\\", "/").rsplit("/", 1)[-1]


def _layout(pilhas, ordenar_cronologico=True, seq=None):
    """GEOMETRIA da timeline do decupado — fonte UNICA de `gerar_xml` e de
    `plano_nativo`.

    Quem monta o decupado hoje e' o `importFiles(XMEML)`; a rota nativa monta a
    mesma timeline chamando `createSubClip`/`overwriteClip` em cima do master que
    JA' esta no projeto. Se cada lado calculasse a ordem, a track e o lugar do
    clipe por conta propria, os dois decupados divergiriam em silencio na primeira
    vez que a regra de ordenacao mudasse. Entao a geometria e' calculada UMA vez,
    aqui, e as duas projecoes (texto XMEML e dados do plano) so' a escrevem.

    -> {"video": [track, ...4], "audio": [track, ...4]} na ORDEM_TRACKS
       track = {"pilha", "label", "dur_f", "itens": [item, ...]}
       item  = {"orig", "nome", "in", "out", "in_f", "out_f", "start_f", "dur_f"}
    """
    fps = (seq or SEQ)["fps"]
    saida = {"video": [], "audio": []}
    for onde, eh_audio in (("video", False), ("audio", True)):
        for pilha in ORDEM_TRACKS:
            if eh_audio:
                itens = [i for i in pilhas.get(pilha, [])
                         if i.get("midia") == "audio" or i.get("com_audio")]
            else:
                itens = [i for i in pilhas.get(pilha, [])
                         if i.get("midia") != "audio"]
            if ordenar_cronologico:
                itens = sorted(itens, key=lambda i: (i["orig"], i["in"]))
            tl, postos = 0, []
            for it in itens:
                in_f = int(round(it["in"] * fps))
                out_f = int(round(it["out"] * fps))
                d = max(1, out_f - in_f)
                postos.append({"orig": it["orig"], "nome": _nome_item(it),
                               "in": it["in"], "out": it["out"],
                               "in_f": in_f, "out_f": out_f,
                               "start_f": tl, "dur_f": d,
                               "midia": it.get("midia", "video"),
                               "com_audio": bool(it.get("com_audio"))})
                tl += d
            saida[onde].append({"pilha": pilha, "label": LABELS[pilha],
                                "dur_f": tl, "itens": postos})
    return saida


def plano_nativo(pilhas, resolucoes, seq_nome=SEQ_NOME_LEGADO,
                 ordenar_cronologico=True, seq=None, orientacoes=None):
    """O decupado em DADOS, pra entrar sem re-importar XMEML.

    Mesma projecao que `gerar_xml` (ver `_layout`), mais as duas coisas que o texto
    XMEML dava de graca e o lado nativo precisa receber explicitamente:

      * `seq`    — formato da timeline (o XMEML trazia `<format>` embutido);
      * `midias` — cada master UMA vez, na ordem da primeira aparicao. O jsx
        confere/importa a midia por ARQUIVO, nao por take: 300 takes de 25 arquivos
        sao 25 conferencias. E' esta lista que faz "nada de master novo quando ja'
        existe" ser barato.

    `resolucoes` entra na assinatura por simetria com `gerar_xml` (o chamador tem
    o mesmo dicionario em maos); o lado nativo nao precisa dela, porque o master
    que ele reaproveita ja' esta cadastrado no projeto com a resolucao real.
    `orientacoes` carimba em cada item o MESMO plano de fit/rotação do XMEML,
    para as duas rotas também preservarem o mesmo enquadramento.
    """
    seq_saida = dict(SEQ)
    if isinstance(seq, dict):
        seq_saida.update({k: seq[k] for k in ("fps", "w", "h") if seq.get(k)})
    layout = _layout(pilhas, ordenar_cronologico, seq_saida)
    for track in layout["video"]:
        for item in track["itens"]:
            plano = _plano_enquadramento(item["orig"], orientacoes, seq=seq_saida)
            if plano:
                item["enquadramento"] = plano
    tem_audio = any(t["itens"] for t in layout["audio"])
    midias, vistos = [], set()
    for onde in ("video", "audio"):
        for t in layout[onde]:
            for it in t["itens"]:
                if it["orig"] not in vistos:
                    vistos.add(it["orig"])
                    midias.append(it["orig"])
    return {
        "versao": 1,
        "seq": {"nome": seq_nome, "fps": seq_saida["fps"],
                "w": seq_saida["w"], "h": seq_saida["h"]},
        "midias": midias,
        "video": layout["video"],
        "audio": layout["audio"] if tem_audio else [],
    }


def _orientacao_de(orientacoes, orig):
    """Busca o contrato canônico pelo caminho completo, tolerando separador/case."""
    if not isinstance(orientacoes, dict):
        return None
    if isinstance(orientacoes.get(orig), dict):
        return orientacoes[orig]
    alvo = str(orig).replace("\\", "/").casefold()
    for caminho, meta in orientacoes.items():
        if (str(caminho).replace("\\", "/").casefold() == alvo
                and isinstance(meta, dict)):
            return meta
    return None


def _plano_enquadramento(orig, orientacoes, seq=None):
    """Plano comum ao XMEML e à rota nativa, com a regra única de ajuste."""
    meta = _orientacao_de(orientacoes, orig)
    exibida = meta.get("exibida") if isinstance(meta, dict) else None
    seq_saida = seq if isinstance(seq, dict) else SEQ
    try:
        largura, altura = float(exibida[0]), float(exibida[1])
        seq_w, seq_h = float(seq_saida["w"]), float(seq_saida["h"])
    except (TypeError, ValueError, IndexError, KeyError):
        return None
    if not (largura > 0 and altura > 0 and seq_w > 0 and seq_h > 0):
        return None
    escala = min(seq_w / largura, seq_h / altura)
    rotacao = _rotacao_para_motion(meta)
    if abs(escala * 100.0 - 100.0) < 1e-6 and rotacao == 0:
        return None
    return {
        "politica": "ajustar", "aplicar": True,
        "escala": round(escala * 100.0, 6),
        "rotacao": rotacao,
        "larguraExibida": int(round(largura)),
        "alturaExibida": int(round(altura)),
        "rotacaoMetadado": _normalizar_rotacao(meta.get("rotacaoMetadado", 0)),
        "proveniencia": str(meta.get("proveniencia") or "dimensions"),
        "degradado": bool(meta.get("degradado")),
    }


def _dimensoes_codificadas(orig, orientacoes, fallback):
    """Dimensões reais do stream no `<file>`; Motion faz a rotação visual."""
    meta = _orientacao_de(orientacoes, orig)
    codificada = meta.get("codificada") if isinstance(meta, dict) else None
    try:
        largura, altura = int(codificada[0]), int(codificada[1])
    except (TypeError, ValueError, IndexError):
        return fallback
    return [largura, altura] if largura > 0 and altura > 0 else fallback


def _motion_xml(orig, orientacoes, seq=None):
    """Basic Motion no formato único aceito fisicamente nas duas plataformas."""
    plano = _plano_enquadramento(orig, orientacoes, seq=seq)
    if not plano:
        return ""
    escala_txt = ("%.6f" % plano["escala"]).rstrip("0").rstrip(".")
    rotacao_txt = str(plano["rotacao"])
    return (
        '<filter><effect><name>Basic Motion</name><effectid>basic</effectid>'
        '<effectcategory>motion</effectcategory><effecttype>motion</effecttype>'
        '<mediatype>video</mediatype>'
        '<parameter><parameterid>scale</parameterid><name>Scale</name>'
        f'<value>{escala_txt}</value><valuemin>0</valuemin>'
        '<valuemax>1000</valuemax></parameter>'
        '<parameter><parameterid>rotation</parameterid><name>Rotation</name>'
        f'<value>{rotacao_txt}</value><valuemin>-8640</valuemin>'
        '<valuemax>8640</valuemax></parameter></effect></filter>')


def gerar_xml(pilhas, resolucoes, seq_nome=SEQ_NOME_LEGADO,
              ordenar_cronologico=True, seq=None, orientacoes=None):
    seq_saida = dict(SEQ)
    if isinstance(seq, dict):
        seq_saida.update({k: seq[k] for k in ("fps", "w", "h") if seq.get(k)})
    fps = seq_saida["fps"]
    ntsc = abs(fps - round(fps)) > 1e-3
    tb = int(round(fps))
    files, emitted = {}, set()
    layout = _layout(pilhas, ordenar_cronologico, seq_saida)
    tem_audio = any(t["itens"] for t in layout["audio"])

    orientacoes = orientacoes if isinstance(orientacoes, dict) else {}
    orientacoes_norm = {str(k).replace("\\", "/").casefold(): v
                        for k, v in orientacoes.items()}

    def orientacao_de(orig):
        return (orientacoes.get(orig) or
                orientacoes_norm.get(str(orig).replace("\\", "/").casefold()) or {})

    def motion_xml(it):
        return _motion_xml(it["orig"], orientacoes, seq=seq_saida)

    # passe PREVIO: maior `out` de cada arquivo em TODAS as tracks. O <file> e'
    # emitido junto do PRIMEIRO clipitem daquele arquivo — acumular o max ali
    # dentro so' enxergaria os cortes ja' vistos, e o fallback (usado quando a
    # sondagem da midia falha: HD desligado, arquivo movido) truncava o master na
    # bin. Medido no acervo real: 74 dos 91 <file> com duration < maior out.
    max_out_f = {}
    for pilha in ORDEM_TRACKS:
        for it in pilhas.get(pilha, []):
            o = it["orig"]
            max_out_f[o] = max(max_out_f.get(o, 0), int(round(it["out"] * fps)))

    def file_el(orig, out_f, com_audio=False):
        if orig not in files:
            base = orig.replace("\\", "/").rsplit("/", 1)[-1]
            files[orig] = {"id": f"file-{len(files)+1}", "name": base}
        f = files[orig]
        if f["id"] in emitted:
            return f'<file id="{f["id"]}"/>'
        emitted.add(f["id"])
        url = _pathurl_xmeml(orig)
        meta = orientacao_de(orig)
        w, h = (meta.get("codificada") if isinstance(meta, dict) else None) or \
               resolucoes.get(orig, [1920, 1080])
        # duração REAL do master (não o maior out usado); fallback = maior out de
        # TODOS os clipitems deste arquivo (pré-computado acima).
        teto = max(max_out_f.get(orig, 0), out_f)
        dur_f = dur_frames(orig, fps)
        dur_f = max(dur_f, teto) if dur_f else teto
        audio_media = ('<audio><samplecharacteristics><depth>16</depth>'
                       '<samplerate>48000</samplerate></samplecharacteristics>'
                       '<channelcount>2</channelcount></audio>') if com_audio else ""
        return (f'<file id="{f["id"]}"><name>{_xml(f["name"])}</name><pathurl>{url}</pathurl>'
                f'{_rate(tb, ntsc)}<duration>{dur_f}</duration>'
                f'<media><video><samplecharacteristics>{_rate(tb, ntsc)}'
                f'<width>{w}</width><height>{h}</height></samplecharacteristics></video>'
                f'{audio_media}</media></file>')

    def file_el_audio(orig, out_f):
        if orig not in files:
            base = orig.replace("\\", "/").rsplit("/", 1)[-1]
            files[orig] = {"id": f"file-{len(files)+1}", "name": base}
        f = files[orig]
        if f["id"] in emitted:
            return f'<file id="{f["id"]}"/>'
        emitted.add(f["id"])
        teto = max(max_out_f.get(orig, 0), out_f)
        dur_f = dur_frames(orig, fps)
        dur_f = max(dur_f, teto) if dur_f else teto
        return (f'<file id="{f["id"]}"><name>{_xml(f["name"])}</name><pathurl>{_pathurl_xmeml(orig)}</pathurl>'
                f'{_rate(tb, ntsc)}<duration>{dur_f}</duration>'
                '<media><audio><samplecharacteristics><depth>16</depth>'
                '<samplerate>48000</samplerate></samplecharacteristics>'
                '<channelcount>2</channelcount></audio></media></file>')

    counter = [0]

    def track(itens, label):
        out = []
        for it in itens:
            counter[0] += 1
            out.append(
                f'<clipitem id="clipitem-{counter[0]}"><name>{_xml(it["nome"])}</name>'
                f'<duration>{it["dur_f"]}</duration>{_rate(tb, ntsc)}'
                f'<start>{it["start_f"]}</start><end>{it["start_f"] + it["dur_f"]}</end>'
                f'<in>{it["in_f"]}</in><out>{it["out_f"]}</out>'
                f'<pproTicksIn>{round(it["in_f"]/fps*TICKS)}</pproTicksIn>'
                f'<pproTicksOut>{round(it["out_f"]/fps*TICKS)}</pproTicksOut>'
                f'{file_el(it["orig"], it["out_f"], it.get("com_audio", False))}'
                f'{motion_xml(it)}'
                f'<labels><label2>{label}</label2></labels></clipitem>')
        return "".join(out)

    def track_audio(itens, label):
        out = []
        for it in itens:
            counter[0] += 1
            out.append(
                f'<clipitem id="clipitem-{counter[0]}"><name>{_xml(it["nome"])}</name>'
                f'<duration>{it["dur_f"]}</duration>{_rate(tb, ntsc)}'
                f'<start>{it["start_f"]}</start><end>{it["start_f"] + it["dur_f"]}</end>'
                f'<in>{it["in_f"]}</in><out>{it["out_f"]}</out>'
                f'<pproTicksIn>{round(it["in_f"]/fps*TICKS)}</pproTicksIn>'
                f'<pproTicksOut>{round(it["out_f"]/fps*TICKS)}</pproTicksOut>'
                f'{file_el_audio(it["orig"], it["out_f"])}'
                '<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>'
                f'<labels><label2>{label}</label2></labels></clipitem>')
        return "".join(out)

    tracks_xml, durs = [], [1]
    for t in layout["video"]:
        tracks_xml.append(f"<track>{track(t['itens'], t['label'])}</track>")
        durs.append(t["dur_f"])
    audio_xml = ""
    if tem_audio:
        tracks_a = []
        for t in layout["audio"]:
            tracks_a.append(f"<track>{track_audio(t['itens'], t['label'])}</track>")
            durs.append(t["dur_f"])
        audio_xml = ('<audio><format><samplecharacteristics><depth>16</depth>'
                     '<samplerate>48000</samplerate></samplecharacteristics></format>'
                     + "".join(tracks_a) + "</audio>")
    par = "<pixelaspectratio>square</pixelaspectratio>"
    fmt = (f'<format><samplecharacteristics>{_rate(tb, ntsc)}'
           f'<width>{seq_saida["w"]}</width><height>{seq_saida["h"]}</height>{par}'
           f'<fielddominance>none</fielddominance></samplecharacteristics></format>')
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4">'
            f'<sequence id="sequence-1"><name>{_xml(seq_nome)}</name>'
            f'<duration>{max(durs)}</duration>{_rate(tb, ntsc)}'
            f'<media><video>{fmt}{"".join(tracks_xml)}'
            f'</video>{audio_xml}</media></sequence></xmeml>')


def _normalizar_rotacao(valor):
    """Normaliza a orientação para -90/0/90/180 sem transformar -90 em 270."""
    try:
        graus = int(round(float(valor)))
    except (TypeError, ValueError):
        return 0
    normalizada = ((graus + 180) % 360) - 180
    return 180 if normalizada == -180 else normalizada


def _rotacao_para_motion(meta):
    """Graus que o Motion precisa aplicar aos pixels, inclusive manifesto antigo.

    ffprobe descreve a transformação de exibição do contêiner; o sinal observado
    no Premiere é o inverso (A7: metadata +90 ficou em pé com Motion -90).
    Override manual já expressa diretamente a correção desejada pelo editor.
    """
    if not isinstance(meta, dict):
        return 0
    aplicar = _normalizar_rotacao(meta.get("rotacaoAplicar", 0))
    metadado = _normalizar_rotacao(meta.get("rotacaoMetadado", 0))
    proveniencia = str(meta.get("proveniencia") or "dimensions")
    if proveniencia == "manual" or aplicar or not metadado:
        return aplicar
    if proveniencia in ("displaymatrix", "rotate_tag"):
        return _normalizar_rotacao(-metadado)
    return aplicar


def _rotacao_stream_info(stream):
    """(graus, proveniência, declarado) da transformação do contêiner."""
    rotacao = None
    for dado in stream.get("side_data_list") or []:
        if dado.get("rotation") is not None:
            rotacao = dado.get("rotation")
            return _normalizar_rotacao(rotacao), "displaymatrix", True
        matriz = str(dado.get("displaymatrix") or "")
        achou = re.search(r"rotation(?:\s+of)?\s+(-?\d+(?:\.\d+)?)", matriz, re.I)
        if achou:
            return _normalizar_rotacao(achou.group(1)), "displaymatrix", True
    tags = stream.get("tags") or {}
    if tags.get("rotate") is not None:
        return _normalizar_rotacao(tags.get("rotate")), "rotate_tag", True
    return 0, "dimensions", False


def _rotacao_stream(stream):
    """Compatibilidade: devolve só os graus declarados pelo contêiner."""
    return _rotacao_stream_info(stream)[0]


def _valor_override(override):
    if isinstance(override, dict):
        for chave in ("rotacao", "rotation", "rotacaoAplicar"):
            if override.get(chave) is not None:
                return _normalizar_rotacao(override[chave])
        return None
    return _normalizar_rotacao(override) if override is not None else None


def _orientacao_dimensoes(w, h, proveniencia="dimensions", degradado=True):
    """Contrato aditivo persistido no manifesto por caminho ORIGINAL."""
    w, h = int(w or 0), int(h or 0)
    if not w or not h:
        return None
    return {
        "codificada": [w, h], "exibida": [w, h],
        "rotacaoMetadado": 0, "rotacaoAplicar": 0,
        "proveniencia": proveniencia, "degradado": bool(degradado),
    }


def _orientacao_ffprobe(path, override=None, _run=subprocess.run):
    """Resolve dimensões e rotação uma vez, sempre a partir do original.

    O Premiere já honra Display Matrix/rotate ao decodificar. Por isso esses
    metadados alteram a dimensão EXIBIDA, mas `rotacaoAplicar` fica zero: gravar
    os mesmos graus em Motion causaria rotação dupla. Um override manual é uma
    correção explícita do editor e, portanto, vai para Motion.
    """
    try:
        cmd = [resolver_ffprobe(), "-v", "error", "-select_streams", "v:0",
               "-show_entries",
               "stream=width,height:stream_tags=rotate:stream_side_data=rotation,displaymatrix",
               "-of", "json", path]
        proc = _run(cmd, capture_output=True, text=True, check=True, timeout=15)
        dados = json.loads(proc.stdout or "{}")
        streams = dados.get("streams") or []
        if not streams:
            return None
        stream = streams[0] or {}
        w, h = int(stream.get("width") or 0), int(stream.get("height") or 0)
        if not w or not h:
            return None
        rotacao_meta, proveniencia, declarado = _rotacao_stream_info(stream)
        manual = _valor_override(override)
        rotacao_exibicao = manual if manual is not None else rotacao_meta
        dw, dh = (h, w) if abs(rotacao_exibicao) == 90 else (w, h)
        return {
            "codificada": [w, h], "exibida": [dw, dh],
            "rotacaoMetadado": rotacao_meta,
            "rotacaoAplicar": manual if manual is not None else 0,
            "proveniencia": "manual" if manual is not None else proveniencia,
            "degradado": False if manual is not None else not declarado,
        }
    except (OSError, ValueError, TypeError, subprocess.SubprocessError,
            json.JSONDecodeError):
        return None


def _dimensao_exibicao_ffprobe(path, _run=subprocess.run):
    """[largura, altura] como a imagem deve aparecer depois do displaymatrix.

    Câmera que já grava em pé vem 1080x1920 sem rotação e fica intacta. Câmera
    que codifica deitada e declara +/-90 graus tem os eixos trocados. Qualquer
    falha volta None para o fallback legado, sem impedir a decupagem.
    """
    meta = _orientacao_ffprobe(path, _run=_run)
    return list(meta["exibida"]) if meta else None


def _override_de(overrides, path):
    if not isinstance(overrides, dict):
        return None
    if path in overrides:
        return overrides[path]
    alvo = str(path).replace("\\", "/").casefold()
    for chave, valor in overrides.items():
        if str(chave).replace("\\", "/").casefold() == alvo:
            return valor
    return None


def _orientacoes(paths, overrides=None, _run=subprocess.run):
    """Mapa canônico por caminho completo; nunca usa basename como identidade."""
    cv2 = None
    out = {}
    for p in paths:
        if not os.path.exists(p):
            continue
        meta = _orientacao_ffprobe(
            p, override=_override_de(overrides, p), _run=_run)
        if meta:
            out[p] = meta
            continue
        try:
            if cv2 is None:
                import cv2 as _cv2
                cv2 = _cv2
            cap = cv2.VideoCapture(p)
            w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
            cap.release()
            if w and h:
                manual = _valor_override(_override_de(overrides, p))
                meta = _orientacao_dimensoes(w, h, "opencv_dimensions", True)
                if manual is not None:
                    meta["exibida"] = [h, w] if abs(manual) == 90 else [w, h]
                    meta["rotacaoAplicar"] = manual
                    meta["proveniencia"] = "manual"
                    meta["degradado"] = False
                out[p] = meta
        except (ImportError, OSError, ValueError):
            continue
    return out


def _resolucoes(paths, orientacoes=None, _run=subprocess.run):
    """Mapa legado [w,h] projetado do MESMO cache canônico da orientação."""
    metas = orientacoes if isinstance(orientacoes, dict) else _orientacoes(paths, _run=_run)
    normalizadas = {str(k).replace("\\", "/").casefold(): v for k, v in metas.items()}
    out = {}
    for p in paths:
        meta = metas.get(p) or normalizadas.get(str(p).replace("\\", "/").casefold())
        exibida = meta.get("exibida") if isinstance(meta, dict) else None
        if isinstance(exibida, (list, tuple)) and len(exibida) >= 2:
            out[p] = [int(exibida[0]), int(exibida[1])]
    return out
