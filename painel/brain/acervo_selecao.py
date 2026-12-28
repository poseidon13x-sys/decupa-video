"""Etapas aditivas do acervo criado a partir de uma selecao da timeline (P4)."""
from copy import deepcopy
import hashlib
import json
import os
import tempfile
import argparse
import sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)


class ErroEtapaAcervo(ValueError):
    """A etapa pedida nao pode rodar sobre o estado atual do acervo."""


SEM_MOVIMENTO = "Faça o Movimento primeiro."
MOVIMENTO_VAZIO = ("O Movimento terminou mas não achou take nesta seleção. "
                   "Reveja a seleção ou refaça o Movimento.")


def _ler_json(caminho):
    with open(caminho, encoding="utf-8") as arquivo:
        dado = json.load(arquivo)
    return dado if isinstance(dado, dict) else None


def _caminho(base, valor):
    if not isinstance(valor, str) or not valor.strip():
        return None
    return valor if os.path.isabs(valor) else os.path.join(base, valor)


def fala_do_acervo(manifesto, pasta, decupagens=None, permitir_legado=True):
    """Devolve a fala embutida; somente se ausente consulta o ponteiro legado.

    A funcao deliberadamente nao migra nem grava nada: abrir a Takes/Diretor/Audio
    jamais pode alterar o acervo ou o projeto.
    """
    anotacoes = manifesto.get("anotacoes") if isinstance(manifesto, dict) else None
    fala = anotacoes.get("fala") if isinstance(anotacoes, dict) else None
    if isinstance(fala, dict):
        return deepcopy(fala)
    if not permitir_legado:
        return None
    caminho = _caminho(pasta, (decupagens or {}).get("fala"))
    if not caminho or not os.path.isfile(caminho):
        return None
    return _ler_json(caminho)


def normalizar_fonte(caminho):
    """Identidade portátil de mídia para separar Fala de Imagem.

    Manifestos da biblioteca podem ter sido gravados no Windows e abertos no
    macOS (ou o inverso), por isso a comparação não depende do sistema atual.
    """
    valor = str(caminho or "").strip().replace("\\", "/")
    while "//" in valor and not valor.startswith("//"):
        valor = valor.replace("//", "/")
    return valor.casefold()


def fontes_de_fala(manifesto):
    """Caminhos de arquivos que pertencem à classe Fala neste acervo.

    A fala publicada viaja em ``anotacoes.fala``. O opt-in de Movimento sobre
    Fala carimba o manifesto inteiro com ``origem_takes=fala``. Os dois formatos
    continuam reconhecíveis depois de guardar/importar uma biblioteca.
    """
    if not isinstance(manifesto, dict):
        return set()
    fala = ((manifesto.get("anotacoes") or {}).get("fala")
            if isinstance(manifesto.get("anotacoes"), dict) else None)
    fontes = set()

    def adicionar_de(man):
        if not isinstance(man, dict):
            return set()
        ids = set()
        for src, caminho in (man.get("originais") or {}).items():
            ids.add(src)
            identidade = normalizar_fonte(caminho)
            if identidade:
                fontes.add(identidade)
        for clipe in man.get("clipes") or []:
            if not isinstance(clipe, dict):
                continue
            if clipe.get("src"):
                ids.add(clipe["src"])
            identidade = normalizar_fonte(
                clipe.get("original") or clipe.get("orig") or clipe.get("path"))
            if identidade:
                fontes.add(identidade)
        entrada = man.get("entrada") if isinstance(man.get("entrada"), dict) else {}
        for clipe in entrada.get("fontes") or []:
            if not isinstance(clipe, dict):
                continue
            identidade = normalizar_fonte(clipe.get("original") or clipe.get("orig"))
            if identidade:
                fontes.add(identidade)
        for src in ids:
            identidade = normalizar_fonte((man.get("proxies") or {}).get(src))
            if identidade:
                fontes.add(identidade)
        return ids

    ids_fala = adicionar_de(fala)
    # A anotação embutida pode conter só os ids/fontes; o proxy e o caminho
    # canônico continuam no manifesto pai.
    for src in ids_fala:
        for mapa in (manifesto.get("originais") or {}, manifesto.get("proxies") or {}):
            identidade = normalizar_fonte(mapa.get(src))
            if identidade:
                fontes.add(identidade)
    if str(manifesto.get("origem_takes") or "").casefold() == "fala":
        adicionar_de(manifesto)
    return fontes


def take_e_fala(manifesto, take, original=None):
    """Verdade única: um take marcado ou vindo de arquivo de Fala é Fala."""
    take = take if isinstance(take, dict) else {}
    if str(take.get("origem") or "").casefold() == "fala":
        return True
    if (isinstance(manifesto, dict) and
            str(manifesto.get("origem_takes") or "").casefold() == "fala"):
        return True
    originais = manifesto.get("originais") if isinstance(manifesto, dict) else {}
    caminho = original or take.get("orig") or (originais or {}).get(take.get("src"))
    return normalizar_fonte(caminho) in fontes_de_fala(manifesto)


def _atomico_json(caminho, dado):
    pasta = os.path.dirname(os.path.abspath(caminho)) or "."
    fd, temporario = tempfile.mkstemp(prefix=".vibe_fala_", suffix=".tmp", dir=pasta)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as arquivo:
            json.dump(dado, arquivo, ensure_ascii=False, indent=1)
            arquivo.flush()
            os.fsync(arquivo.fileno())
        os.replace(temporario, caminho)
    except Exception:
        try:
            os.unlink(temporario)
        except OSError:
            pass
        raise


def publicar_fala(caminho_manifesto, fala):
    """Embute a entrega de fala no mesmo manifesto de movimento, atomicamente."""
    if not isinstance(fala, dict):
        raise ErroEtapaAcervo("a fala produzida não tem formato válido")
    manifesto = _ler_json(caminho_manifesto)
    if manifesto is None:
        raise ErroEtapaAcervo("não consegui ler o acervo para guardar a fala")
    anotacoes = manifesto.get("anotacoes")
    if anotacoes is None:
        anotacoes = {}
    if not isinstance(anotacoes, dict):
        raise ErroEtapaAcervo("as anotações deste acervo não têm formato válido")
    manifesto["anotacoes"] = deepcopy(anotacoes)
    manifesto["anotacoes"]["fala"] = deepcopy(fala)
    _atomico_json(caminho_manifesto, manifesto)
    return manifesto


def validar_assunto(manifesto):
    """Gate Python: a busca nunca deduz Movimento pelo tamanho das listas."""
    movimento = manifesto.get("movimento") if isinstance(manifesto, dict) else None
    if not isinstance(movimento, dict) or movimento.get("estado") != "concluido":
        raise ErroEtapaAcervo(SEM_MOVIMENTO)
    takes = manifesto.get("takes") if isinstance(manifesto.get("takes"), list) else []
    lixo = manifesto.get("lixo") if isinstance(manifesto.get("lixo"), list) else []
    total = len(takes) + len(lixo)
    if not total:
        raise ErroEtapaAcervo(MOVIMENTO_VAZIO)
    return total


def resumo_assunto(nome, examinados, candidatos):
    if not candidatos:
        return "Procurei em %d takes, não achei %s." % (int(examinados), nome)
    return "Encontrei %d candidato(s) para %s." % (int(candidatos), nome)


def _p3():
    from brain import assunto_imagem_p3_cli
    return assunto_imagem_p3_cli


def buscar_assunto(caminho_manifesto, pedido):
    """Porta P4 para P3: valida o Movimento antes de reutilizar o motor existente."""
    manifesto = _ler_json(caminho_manifesto)
    if manifesto is None:
        raise ErroEtapaAcervo("não consegui ler o acervo para procurar o assunto")
    total = validar_assunto(manifesto)
    dado = dict(pedido or {})
    nome = str(dado.get("nome") or "").strip()
    if not nome:
        raise ErroEtapaAcervo("Escreva o nome do assunto que quer procurar.")
    evento_id = os.path.abspath(caminho_manifesto).replace("\\", "/").rstrip("/")
    if sys.platform != "darwin":
        evento_id = evento_id.lower()
    dado["eventos"] = [{"eventoId": evento_id, "manifesto": caminho_manifesto}]
    resultado = _p3().buscar(dado)
    resultado = dict(resultado or {})
    candidatos = resultado.get("candidatos") or []
    if candidatos:
        persistido = _p3().decidir({
            "pastaProjeto": os.path.dirname(os.path.abspath(caminho_manifesto)),
            "nome": nome, "tipo": dado.get("modo") or "parecido",
            "assunto_uuid": resultado.get("assunto_uuid"),
            "candidatos": candidatos, "decisoes": [],
            "referencias_sha256": resultado.get("referencias_sha256") or [],
            "modelo": resultado.get("modelo") or {},
        })
        resultado["assunto_uuid"] = persistido.get("assunto_uuid")
    resultado["mensagem"] = resumo_assunto(nome, total, len(candidatos))
    return resultado


def fontes_para_fala(manifesto):
    """Normaliza fontes/janelas da captura P1 sem tocar nos arquivos de mídia."""
    if (isinstance(manifesto, dict)
            and manifesto.get("mode") == "existingTimeline"):
        grupos = {}
        ordem = []
        sequence_id = str(manifesto.get("sequenceId") or "")
        for corte in manifesto.get("cuts") or []:
            if not isinstance(corte, dict):
                continue
            original = corte.get("sourcePath")
            try:
                inicio = float(corte["sourceIn"])
                fim = float(corte["sourceOut"])
                timeline_inicio = float(corte["timelineStart"])
                timeline_fim = float(corte["timelineEnd"])
            except (KeyError, TypeError, ValueError):
                continue
            if (not original or fim <= inicio
                    or timeline_fim <= timeline_inicio):
                continue
            chave = os.path.normcase(os.path.normpath(str(original)))
            grupo = grupos.get(chave)
            if grupo is None:
                fonte_id = "timeline_" + hashlib.sha256(
                    chave.encode("utf-8", errors="replace")).hexdigest()[:12]
                grupo = {
                    "id": fonte_id,
                    "original": str(original),
                    "analise": str(corte.get("proxyPath") or original),
                    "janelas": [],
                }
                grupos[chave] = grupo
                ordem.append(grupo)
            grupo["janelas"].append({
                "in": inicio,
                "out": fim,
                "cutId": str(corte.get("id") or ""),
                "timelineStart": timeline_inicio,
                "timelineEnd": timeline_fim,
                "audioTrack": corte.get("audioTrack"),
                "videoTrack": corte.get("videoTrack"),
                "sequenceId": sequence_id,
            })
        return ordem

    clipes = manifesto.get("clipes") if isinstance(manifesto, dict) else None
    if isinstance(clipes, list) and not any(
            isinstance(clipe, dict) and (clipe.get("fonteId") or clipe.get("janelas"))
            for clipe in clipes):
        # Manifesto legado de fala também usa `clipes`, mas não representa a
        # captura P1. Deixá-lo entrar aqui mudaria IDs/cache e releria o áudio.
        clipes = None
    if not isinstance(clipes, list):
        entrada = manifesto.get("entrada") if isinstance(manifesto, dict) else None
        clipes = entrada.get("fontes") if isinstance(entrada, dict) else None
    saida = []
    for indice, clipe in enumerate(clipes or []):
        if not isinstance(clipe, dict):
            continue
        original = clipe.get("original") or clipe.get("orig")
        if not original:
            continue
        janelas = []
        for janela in clipe.get("janelas") or []:
            try:
                inicio, fim = float(janela["in"]), float(janela["out"])
            except (KeyError, TypeError, ValueError):
                continue
            if fim > inicio:
                normalizada = {"in": inicio, "out": fim}
                for campo in ("cutId", "timelineStart", "timelineEnd",
                              "audioTrack", "videoTrack", "sequenceId"):
                    if campo in janela:
                        normalizada[campo] = janela[campo]
                janelas.append(normalizada)
        saida.append({"id": str(clipe.get("fonteId") or clipe.get("id") or indice),
                      "original": original, "analise": clipe.get("proxy") or original,
                      "janelas": janelas})
    return saida


def main(argv=None):
    ap = argparse.ArgumentParser(description="Etapa Assunto do acervo da seleção.")
    ap.add_argument("acao", choices=("buscar",))
    ap.add_argument("--entrada", required=True)
    args = ap.parse_args(argv)
    pedido = _ler_json(args.entrada)
    if not isinstance(pedido, dict) or not pedido.get("manifesto"):
        raise SystemExit("Informe o acervo para procurar o assunto.")
    try:
        resultado = buscar_assunto(pedido["manifesto"], pedido)
    except (ErroEtapaAcervo, OSError, ValueError) as erro:
        raise SystemExit(str(erro)) from None
    print("RESUMO " + json.dumps(resultado, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
