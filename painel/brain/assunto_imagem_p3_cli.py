# -*- coding: utf-8 -*-
"""P3: ponte pequena entre a revisão da Takes e os contratos neutros de P2.

O painel só envia arquivos de pedido. Este módulo é o único que altera os
manifestos de origem, sempre por troca atômica; não toca na timeline.
"""
import argparse
import json
import os
import sys
import uuid

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain import acervos as ACV
from brain import assunto_imagem as AI
from brain import assuntos_nomeados as AN


class ErroP3(ValueError):
    pass


def _ler(caminho):
    with open(caminho, encoding="utf-8") as fh:
        dado = json.load(fh)
    if not isinstance(dado, dict):
        raise ErroP3("o pedido da busca está inválido")
    return dado


def _modelo(pedido):
    return {"id": str(pedido.get("modelo") or "qwen/qwen3-vl-32b-instruct"),
            "versao": str(pedido.get("versao") or "1"),
            "preprocessamento": str(pedido.get("preprocessamento") or "sprite-4x3-v1")}


def _assunto_unico(eventos, nome, tipo):
    encontrados = set()
    for descritor in eventos or []:
        try:
            manifesto = descritor.get("man") if isinstance(descritor.get("man"), dict) else _ler(descritor.get("manifesto"))
        except (AttributeError, OSError, ValueError, TypeError):
            continue
        assuntos = ((manifesto.get("anotacoes") or {}).get("assuntos_nomeados") or {})
        for assunto_uuid, assunto in assuntos.items():
            if (isinstance(assunto, dict) and str(assunto.get("nome", "")).strip().casefold() == nome.strip().casefold()
                    and assunto.get("tipo") == tipo):
                encontrados.add(str(assunto_uuid))
    return next(iter(encontrados)) if len(encontrados) == 1 else None


def _decisao_anterior(candidato, assunto_uuid):
    if not assunto_uuid:
        return None
    try:
        manifesto = _ler(candidato.get("manifesto"))
    except (AttributeError, OSError, ValueError, TypeError):
        return None
    assunto = (((manifesto.get("anotacoes") or {}).get("assuntos_nomeados") or {}).get(assunto_uuid) or {})
    identidade = (str(candidato.get("eventoId", "")).casefold(),
                  str(candidato.get("orig", "")).replace("\\", "/").casefold(),
                  int(candidato.get("inFrame", -1)))
    for ocorrencia in assunto.get("ocorrencias") or []:
        atual = (str(ocorrencia.get("eventoIdOrigem", "")).casefold(),
                 str(ocorrencia.get("orig", "")).replace("\\", "/").casefold(),
                 int(ocorrencia.get("inFrame", -2)))
        if atual == identidade:
            return ocorrencia.get("decisao")
    return None


def buscar(pedido):
    """Executa somente o comparador explicitamente escolhido, sem persistir."""
    modo = pedido.get("modo")
    if modo == "pessoa":
        raise ErroP3("A busca por pessoa está bloqueada: ainda faltam os pesos, a licença e a calibração com material real. Não vou trocar por outro tipo de busca.")
    if modo != "parecido":
        raise ErroP3("Escolha se procura uma coisa parecida ou exatamente esta pessoa.")
    eventos = pedido.get("eventos")
    fotos = pedido.get("fotos")
    nome = pedido.get("nome")
    cache = pedido.get("cache_dir")
    achados = AI.buscar_parecido(eventos, fotos, nome, modo="parecido",
                                 modelo=str(pedido.get("modelo") or "qwen/qwen3-vl-32b-instruct"),
                                 versao=str(pedido.get("versao") or "1"),
                                 limiares=pedido.get("limiares"), cache_dir=cache,
                                 preprocessamento=str(pedido.get("preprocessamento") or "sprite-4x3-v1"))
    assunto_uuid = _assunto_unico(eventos, nome, modo)
    achados = [candidato for candidato in achados
               if _decisao_anterior(candidato, assunto_uuid) != "rejeitado"]
    hashes = [AI._sha256_arquivo(foto) for foto in fotos]
    return {"candidatos": achados, "referencias_sha256": hashes, "modelo": _modelo(pedido),
            "assunto_uuid": assunto_uuid}


def _agrupar_por_manifesto(candidatos, decisoes):
    grupos = {}
    for candidato in candidatos:
        if not isinstance(candidato, dict) or not candidato.get("manifesto"):
            raise ErroP3("um candidato da busca não aponta para seu manifesto de origem")
        grupos.setdefault(os.path.abspath(candidato["manifesto"]), {"candidatos": [], "decisoes": []})["candidatos"].append(candidato)
    # a decisão é roteada pela mesma identidade v2, jamais por basename.
    for decisao in decisoes:
        ch = (str(decisao.get("eventoIdOrigem", decisao.get("eventoId", ""))).casefold(),
              str(decisao.get("orig", "")).replace("\\", "/").casefold(), int(decisao.get("inFrame", -1)))
        achou = None
        for caminho, grupo in grupos.items():
            for candidato in grupo["candidatos"]:
                cc = (str(candidato.get("eventoId", "")).casefold(),
                      str(candidato.get("orig", "")).replace("\\", "/").casefold(), int(candidato.get("inFrame", -2)))
                if cc == ch:
                    achou = grupo
                    break
            if achou:
                break
        if achou is None:
            raise ErroP3("uma decisão não corresponde a um candidato desta busca")
        achou["decisoes"].append(decisao)
    return grupos


def _rotulo_livre(pasta, nome, assunto_uuid):
    mapa = ACV.ler_mapa(pasta)
    base, n = str(nome).strip(), 2
    candidato = base
    while candidato in mapa:
        caminho = mapa[candidato]
        try:
            with open(caminho if os.path.isabs(caminho) else os.path.join(pasta, caminho), encoding="utf-8") as fh:
                antigo = json.load(fh)
            if antigo.get("assunto_uuid") == assunto_uuid:
                return candidato
        except (OSError, ValueError, TypeError):
            pass
        candidato = base + " (" + str(n) + ")"
        n += 1
    return candidato


def decidir(pedido):
    """Registra candidatos/decisões nas origens e cria a visão derivada aprovada."""
    pasta = pedido.get("pastaProjeto")
    nome = str(pedido.get("nome") or "").strip()
    tipo = pedido.get("tipo")
    candidatos = pedido.get("candidatos") or []
    decisoes = pedido.get("decisoes") or []
    if not pasta or not nome or tipo not in ("parecido", "pessoa"):
        raise ErroP3("faltam nome, modo ou pasta do projeto para guardar a revisão")
    if not isinstance(candidatos, list) or not isinstance(decisoes, list):
        raise ErroP3("os candidatos ou as decisões da revisão estão inválidos")
    if not candidatos:
        return {"assunto_uuid": pedido.get("assunto_uuid"), "acervo": None, "ativado": False}
    grupos = _agrupar_por_manifesto(candidatos, decisoes)
    assunto_uuid = str(pedido.get("assunto_uuid") or uuid.uuid4())
    modelo = pedido.get("modelo") if isinstance(pedido.get("modelo"), dict) else _modelo(pedido)
    hashes = pedido.get("referencias_sha256") or []
    aprovadas = []
    for caminho, grupo in grupos.items():
        def _atualizar_origem():
            # A leitura que vale precisa acontecer DENTRO da mesma trava da
            # escrita; senão dois processos partem da mesma versão e o último
            # apaga silenciosamente o assunto gravado pelo primeiro.
            manifesto = _ler(caminho)
            assuntos = ((manifesto.get("anotacoes") or {}).get("assuntos_nomeados") or {})
            if assunto_uuid not in assuntos:
                manifesto, _ = AN.criar_assunto(
                    manifesto, nome, tipo, modelo, hashes,
                    uuid_factory=lambda: assunto_uuid)
            manifesto = AN.registrar_candidatos(
                manifesto, assunto_uuid, grupo["candidatos"], modelo=modelo)
            manifesto = AN.aplicar_decisoes(
                manifesto, assunto_uuid, grupo["decisoes"])
            AI._atomico_json(caminho, manifesto)
            return manifesto["anotacoes"]["assuntos_nomeados"][assunto_uuid]["ocorrencias"]

        ocorrencias = ACV._com_trava(caminho, _atualizar_origem)
        aprovadas.extend([(o, caminho) for o in ocorrencias if o.get("decisao") == "aprovado"])
    if not aprovadas:
        return {"assunto_uuid": assunto_uuid, "acervo": None, "ativado": False}
    rotulo = _rotulo_livre(pasta, nome, assunto_uuid)
    arquivo = ACV.nome_arquivo(rotulo, ACV.ler_mapa(pasta), pasta)
    caminho_derivado = os.path.join(pasta, arquivo)
    referencias, vistas = [], set()
    for o, manifesto_origem in aprovadas:
        chave = (str(o.get("eventoIdOrigem", "")).casefold(), str(o.get("orig", "")).replace("\\", "/").casefold(), o.get("inFrame"))
        if chave in vistas:
            continue
        vistas.add(chave)
        referencias.append({"eventoIdOrigem": o["eventoIdOrigem"], "orig": o["orig"],
                            "inFrame": o["inFrame"], "manifestoOrigem": manifesto_origem})
    derivado = {"schema": 1, "acervo_nome": rotulo, "derivado_assunto": True,
                "assunto_uuid": assunto_uuid, "referencias": referencias, "takes": [], "lixo": []}
    AI._atomico_json(caminho_derivado, derivado)
    ACV.registrar(pasta, rotulo, caminho_derivado, ativar=False)
    return {"assunto_uuid": assunto_uuid, "acervo": {"nome": rotulo, "manifesto": caminho_derivado,
            "referencias": len(referencias)}, "ativado": False}


def ativar(pedido):
    acervo = pedido.get("acervo") or {}
    pasta, nome, manifesto = pedido.get("pastaProjeto"), acervo.get("nome"), acervo.get("manifesto")
    if not pasta or not nome or not manifesto:
        raise ErroP3("não encontrei o acervo que você pediu para usar agora")
    ACV.registrar(pasta, nome, manifesto, ativar=True)
    return {"ativado": True, "nome": nome}


def _referencia_selecionada(pasta, ref):
    """Confere a identidade v2 contra o manifesto, sem analisar nenhum vídeo."""
    if not isinstance(ref, dict):
        return None
    evento_id = str(ref.get("eventoIdOrigem", ref.get("eventoId", ""))).strip()
    original = str(ref.get("orig") or "").strip()
    try:
        in_frame = int(ref.get("inFrame"))
    except (TypeError, ValueError):
        return None
    manifesto_raw = str(ref.get("manifestoOrigem", ref.get("manifesto", ""))).strip()
    if not evento_id or not original or in_frame < 0 or not manifesto_raw:
        return None
    manifesto = manifesto_raw if os.path.isabs(manifesto_raw) else os.path.join(pasta, manifesto_raw)
    try:
        fonte = _ler(manifesto)
    except (OSError, ValueError, TypeError):
        return None
    try:
        fps = float((fonte.get("sequencia") or {}).get("fps") or fonte.get("fps") or 30)
    except (TypeError, ValueError, AttributeError):
        fps = 30.0
    originais = fonte.get("originais") if isinstance(fonte.get("originais"), dict) else {}
    alvo = _seguir_relinks(_canon_caminho(original), _relinks_de(fonte))
    achado = None
    takes = fonte.get("takes") if isinstance(fonte.get("takes"), list) else []
    lixo = fonte.get("lixo") if isinstance(fonte.get("lixo"), list) else []
    for take in takes + lixo:
        if not isinstance(take, dict):
            continue
        atual = str(take.get("orig") or originais.get(take.get("src")) or take.get("src") or "")
        try:
            # o mesmo arredondamento da Takes (Math.round); round() do Python
            # arredonda .5 pro par e recusava take com início em meio quadro
            frame = AI._frame(take.get("in") or 0, fps)
        except (TypeError, ValueError):
            continue
        if _canon_caminho(atual) == alvo and frame == in_frame:
            achado = atual
            break
    if achado is None:
        return None
    # grava o caminho ATUAL do manifesto: o derivado casa por ele ao materializar
    return {"eventoIdOrigem": evento_id, "orig": achado.replace("\\", "/"), "inFrame": in_frame,
            "manifestoOrigem": ACV._valor_caminho(pasta, manifesto)}


def _canon_caminho(caminho):
    return str(caminho or "").replace("\\", "/").rstrip("/").casefold()


def _relinks_de(fonte):
    """Histórico `relinks` do manifesto (acervo_relink.py): caminho antigo -> novo.
    Seleção marcada antes de um relink guarda o caminho velho e precisa continuar
    valendo depois dele."""
    tr = {}
    for r in (fonte.get("relinks") if isinstance(fonte.get("relinks"), list) else []):
        if isinstance(r, dict) and r.get("de") and r.get("para"):
            tr[_canon_caminho(r["de"])] = str(r["para"])
    return tr


def _seguir_relinks(caminho_canon, tr):
    """Segue a corrente de relinks (D:→I:→K:→F:) com guarda anti-ciclo."""
    visto = set()
    while caminho_canon in tr and caminho_canon not in visto:
        visto.add(caminho_canon)
        caminho_canon = _canon_caminho(tr[caminho_canon])
    return caminho_canon


def criar_selecao(pedido):
    """Cria uma visão derivada dos cards marcados; não roda visão nem decupagem."""
    pasta = str(pedido.get("pastaProjeto") or "").strip()
    nome = str(pedido.get("nome") or "").strip()
    modo = str(pedido.get("modo") or "refazer").strip().lower()
    recebidas = pedido.get("referencias")
    if not pasta or not nome or not isinstance(recebidas, list) or not recebidas:
        raise ErroP3("marque pelo menos um take e escreva o nome do acervo")
    referencias, vistos, faltantes = [], set(), 0
    for ref in recebidas:
        pronta = _referencia_selecionada(pasta, ref)
        if pronta is None:
            faltantes += 1
            continue
        chave = (pronta["eventoIdOrigem"].casefold(),
                 pronta["orig"].replace("\\", "/").casefold(), pronta["inFrame"])
        if chave not in vistos:
            vistos.add(chave)
            referencias.append(pronta)
    if faltantes:
        raise ErroP3(
            "%d take(s) marcado(s) não estão mais no acervo de origem; nada foi criado"
            % faltantes
        )
    if not referencias:
        raise ErroP3("não encontrei take válido nessa seleção; nada foi criado")
    acervo = ACV.registrar_derivado_selecao(pasta, nome, referencias, modo=modo)
    return {"acervo": acervo, "ativado": False}


def main(argv=None):
    ap = argparse.ArgumentParser(description="Busca e revisão de assunto por imagem da Takes.")
    ap.add_argument("acao", choices=("buscar", "decidir", "ativar", "criar-selecao"))
    ap.add_argument("--entrada", required=True)
    args = ap.parse_args(argv)
    try:
        resultado = {"buscar": buscar, "decidir": decidir, "ativar": ativar,
                     "criar-selecao": criar_selecao}[args.acao](_ler(args.entrada))
    except (ErroP3, ACV.ErroDeAcervo, AI.ErroAssuntoImagem,
            AN.ErroAssuntoNomeado, OSError, ValueError) as e:
        sys.stderr.write(str(e) + "\n")
        return 2
    print("RESUMO " + json.dumps(resultado, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
